import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../../../lib/api';
import { useAuthStore } from '../../../stores/auth.store';
import { SettingsPage } from '../SettingsPage';

import type { PublicBranding } from '@unithor/shared';
import type { AxiosResponse } from 'axios';

vi.mock('../../../lib/api', () => ({
  api: { get: vi.fn(), patch: vi.fn(), post: vi.fn(), delete: vi.fn() },
  getCookie: vi.fn(),
  setSessionExpiredHandler: vi.fn(),
}));

const branding: PublicBranding = {
  razonSocial: 'UNITHOR SERVICIOS INTEGRALES SPA',
  nombreComercial: 'UNITHOR',
  rut: '77.374.788-1',
  direccion: 'Arturo Fernández 2101',
  region: 'Tarapacá',
  comuna: 'Iquique',
  telefono: '+56 9 2375 7478',
  email: 'contacto@unithor.cl',
  sitioWeb: 'unithor.cl',
  tieneLogo: false,
  logoUrl: null,
  logoUpdatedAt: null,
};

const companyResponse = {
  ...branding,
  giro: 'Mantenimiento vehicular',
  logo: {
    tieneLogo: false,
    logoUrl: null,
    mimeType: null,
    sizeBytes: null,
    updatedAt: null,
  },
  updatedAt: '2026-09-28T10:00:00.000Z',
  lastEditor: { id: 1, nombre: 'Desarrollador UNITHOR' },
};

const renderPage = () => {
  const queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

describe('SettingsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({
      user: { id: 1, nombre: 'Desarrollador UNITHOR', email: 'dev@unithor.local', role: 'desarrollador' },
      isAuthenticated: true,
      isLoading: false,
    });
    vi.mocked(api.get).mockImplementation((url) => {
      if (url === '/settings/branding') {
        return Promise.resolve({ data: branding } as AxiosResponse<PublicBranding>);
      }
      if (url === '/settings/company') {
        return Promise.resolve({ data: companyResponse } as AxiosResponse<typeof companyResponse>);
      }
      return Promise.reject(new Error(`URL inesperada: ${url}`));
    });
  });

  it('carga la identidad de la empresa', async () => {
    renderPage();

    expect(await screen.findByDisplayValue('UNITHOR SERVICIOS INTEGRALES SPA')).toBeInTheDocument();
    expect(screen.getByDisplayValue('77.374.788-1')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Arturo Fernández 2101')).toBeInTheDocument();
    expect(screen.getByText(/Última edición: Desarrollador UNITHOR/)).toBeInTheDocument();
  });

  it('bloquea el acceso a roles sin permisos de administración', async () => {
    useAuthStore.setState({
      user: { id: 9, nombre: 'Jefe', email: 'jefe@unithor.local', role: 'jefe', permissions: [] },
      isAuthenticated: true,
      isLoading: false,
    });
    renderPage();

    expect(
      await screen.findByText(/No tienes permiso para ver la configuración/i),
    ).toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalledWith('/settings/company', expect.anything());
  });

  it('permite consultar la configuración con admin:read sin habilitar su edición ni el logo', async () => {
    useAuthStore.getState().setUser({ id: 9, nombre: 'Jefe', email: 'jefe@unithor.local', role: 'jefe',
      permissions: [{ modulo: 'admin', accion: 'read' }] });
    renderPage();
    expect(await screen.findByLabelText('Razón social *')).toHaveValue(companyResponse.razonSocial);
    expect(screen.getByLabelText('Razón social *')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Subir logo' })).toBeDisabled();
    fireEvent.submit(screen.getByRole('button', { name: 'Guardar cambios' }).closest('form')!);
    expect(api.patch).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('abre Mi menú sin descartar la edición de empresa y confirma antes de salir de un menú modificado', async () => {
    renderPage();
    const name = await screen.findByLabelText('Razón social *');
    fireEvent.change(name, { target: { value: 'Edición local' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mi menú' }));
    const menu = within(screen.getByRole('dialog', { name: 'Mi menú' }));
    fireEvent.change(menu.getByLabelText('Nombre del bloque 1'), { target: { value: 'Ventas' } });
    fireEvent.click(menu.getByRole('button', { name: 'Cancelar' }));
    expect(menu.getByRole('alertdialog')).toBeInTheDocument();
    fireEvent.click(menu.getByRole('button', { name: 'Descartar cambios' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(name).toHaveValue('Edición local');
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('no ofrece accesos personales ni de taller sin los permisos correspondientes', async () => {
    useAuthStore.getState().setUser({ id: 11, nombre: 'Consulta', email: 'consulta@unithor.local', role: 'jefe',
      permissions: [{ modulo: 'admin', accion: 'read' }] });
    renderPage();
    await screen.findByLabelText('Razón social *');
    expect(screen.queryByRole('button', { name: 'Mi menú' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Personal y jornadas' })).not.toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalledWith('/workshop-personnel/config', expect.anything());
  });

  it('abre personal a demanda y permite volver del horario al equipo sin modificar la jornada', async () => {
    const baseGet = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation((url, config) => url === '/workshop-personnel/config'
      ? Promise.resolve({ data: {
        workers: [{ id: 5, nombre: 'Mecánico de prueba', role: 'mecanico', activo: true }],
        specialties: [], rates: [], profiles: [], exceptions: [], schedule: { weekly: [], timezone: 'America/Santiago' },
      } } as AxiosResponse)
      : baseGet(url, config));
    renderPage();
    const open = await screen.findByRole('button', { name: 'Personal y jornadas' });
    expect(api.get).not.toHaveBeenCalledWith('/workshop-personnel/config', expect.anything());
    fireEvent.click(open);
    const personnel = within(screen.getByRole('dialog', { name: 'Personal y jornadas del taller' }));
    expect(await personnel.findByText('Mecánico de prueba')).toBeVisible();
    fireEvent.click(personnel.getByRole('button', { name: 'Horario' }));
    fireEvent.click(personnel.getByRole('button', { name: 'Configurar horario' }));
    const schedule = within(screen.getByRole('dialog', { name: 'Horario semanal del taller' }));
    fireEvent.click(schedule.getByRole('button', { name: 'Cancelar' }));
    fireEvent.click(personnel.getByRole('button', { name: 'Equipo' }));
    expect(personnel.getByText('Mecánico de prueba')).toBeVisible();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('retiene la edición y bloquea las mutaciones si se retira admin:update', async () => {
    const actor = { id: 9, nombre: 'Jefe', email: 'jefe@unithor.local', role: 'jefe' as const,
      permissions: [{ modulo: 'admin' as const, accion: 'read' as const }, { modulo: 'admin' as const, accion: 'update' as const }] };
    useAuthStore.getState().setUser(actor);
    renderPage();
    const input = await screen.findByLabelText('Razón social *');
    fireEvent.change(input, { target: { value: 'CONSERVAR IDENTIDAD' } });
    await act(async () => useAuthStore.getState().setUser({ ...actor, permissions: actor.permissions.slice(0, 1) }));
    expect(input).toHaveValue('CONSERVAR IDENTIDAD');
    expect(input).toBeDisabled();
    const save = screen.getByRole('button', { name: 'Guardar cambios' });
    expect(save).toBeDisabled();
    fireEvent.submit(save.closest('form')!);
    fireEvent.change(screen.getByLabelText('Seleccionar logo'), { target: { files: [new File(['logo'], 'logo.png', { type: 'image/png' })] } });
    expect(api.patch).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
    await act(async () => useAuthStore.getState().setUser(actor));
    expect(input).toBeEnabled();
    expect(input).toHaveValue('CONSERVAR IDENTIDAD');
  });

  it('guarda la identidad normalizando el RUT y el teléfono tal como se ingresa', async () => {
    vi.mocked(api.patch).mockResolvedValue({ data: companyResponse } as AxiosResponse<typeof companyResponse>);
    renderPage();

    const razonSocial = await screen.findByDisplayValue('UNITHOR SERVICIOS INTEGRALES SPA');
    fireEvent.change(razonSocial, { target: { value: 'SERVICIOS PREMIUM LTDA' } });
    expect(screen.getByText('Hay cambios sin guardar')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith('/settings/company', {
        razonSocial: 'SERVICIOS PREMIUM LTDA',
        nombreComercial: 'UNITHOR',
        // El schema normaliza el RUT sin puntos ni guion; el teléfono se guarda tal cual.
        rut: '773747881',
        giro: 'Mantenimiento vehicular',
        direccion: 'Arturo Fernández 2101',
        region: 'Tarapacá',
        comuna: 'Iquique',
        telefono: '+56 9 2375 7478',
        email: 'contacto@unithor.cl',
        sitioWeb: 'unithor.cl',
      });
    });
  });

  it('envía el RUT aunque el dígito verificador no sea el calculado', async () => {
    vi.mocked(api.patch).mockResolvedValue({ data: companyResponse } as AxiosResponse<typeof companyResponse>);
    renderPage();

    const rut = await screen.findByDisplayValue('77.374.788-1');
    fireEvent.change(rut, { target: { value: '77.374.788-9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith(
        '/settings/company',
        expect.objectContaining({ rut: '773747889' }),
      ),
    );
  });

  it('no envía nada si el RUT no tiene formato de números con dígito verificador o K', async () => {
    renderPage();

    const rut = await screen.findByDisplayValue('77.374.788-1');
    fireEvent.change(rut, { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    expect(await screen.findByText(/Ingresa el RUN\/RUT completo/i)).toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('permite restaurar el logo original cuando hay uno configurado', async () => {
    vi.mocked(api.get).mockImplementation((url) => {
      if (url === '/settings/branding') {
        return Promise.resolve({
          data: { ...branding, tieneLogo: true, logoUrl: '/api/settings/company/logo', logoUpdatedAt: '2026-09-28T10:00:00.000Z' },
        } as AxiosResponse<PublicBranding>);
      }
      if (url === '/settings/company') {
        return Promise.resolve({
          data: {
            ...companyResponse,
            logo: { tieneLogo: true, logoUrl: '/api/settings/company/logo', mimeType: 'image/png', sizeBytes: 1024, updatedAt: '2026-09-28T10:00:00.000Z' },
          },
        } as unknown as AxiosResponse<typeof companyResponse>);
      }
      return Promise.reject(new Error(`URL inesperada: ${url}`));
    });
    vi.mocked(api.delete).mockResolvedValue({ data: companyResponse } as AxiosResponse<typeof companyResponse>);

    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Restaurar logo original' }));
    expect(api.delete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Restaurar logo' }));

    await waitFor(() => {
      expect(api.delete).toHaveBeenCalledWith('/settings/company/logo');
    });
  });

  it('muestra el logo original cuando no hay uno configurado', async () => {
    renderPage();

    expect(await screen.findByText('Logo original del sistema')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Restaurar logo original' })).not.toBeInTheDocument();
  });

  it('conserva la identidad en edición cuando se sube el logo y se refresca la configuración', async () => {
    const logoResponse = { ...companyResponse, logo: { ...companyResponse.logo, tieneLogo: true, updatedAt: '2026-11-04T10:00:00.000Z' } };
    vi.mocked(api.post).mockResolvedValue({ data: logoResponse } as AxiosResponse);
    renderPage();
    const name = await screen.findByLabelText('Razón social *');
    fireEvent.change(name, { target: { value: 'IDENTIDAD SIN GUARDAR' } });
    fireEvent.change(screen.getByLabelText('Seleccionar logo'), { target: { files: [new File(['logo'], 'empresa.png', { type: 'image/png' })] } });
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/settings/company/logo', expect.any(FormData)));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Subir logo' })).toBeEnabled());
    expect(name).toHaveValue('IDENTIDAD SIN GUARDAR');
    expect(screen.getByText('Hay cambios sin guardar')).toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('conserva los datos tras un error y bloquea ediciones y envíos duplicados durante el reintento', async () => {
    let resolveSave!: (response: AxiosResponse) => void;
    vi.mocked(api.patch).mockImplementationOnce(() => Promise.reject(new Error('Sin conexión')))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveSave = resolve; }));
    renderPage();
    const name = await screen.findByLabelText('Razón social *');
    fireEvent.change(name, { target: { value: 'DATOS CONSERVADOS SPA' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(name).toHaveValue('DATOS CONSERVADOS SPA');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(2));
    expect(name).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Subir logo' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Descartar' })).toBeDisabled();
    fireEvent.submit(screen.getByRole('button', { name: 'Guardar cambios' }).closest('form')!);
    expect(api.patch).toHaveBeenCalledTimes(2);
    const updated = { ...companyResponse, razonSocial: 'DATOS CONSERVADOS SPA' };
    vi.mocked(api.get).mockImplementation((url) => Promise.resolve({ data: url === '/settings/company' ? updated : branding } as AxiosResponse));
    await act(async () => resolveSave({ data: updated } as AxiosResponse));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled());
    expect(name).toHaveValue('DATOS CONSERVADOS SPA');
  });

  it('rechaza archivos que no son imágenes y permite descartar la edición sin enviar cambios', async () => {
    renderPage();
    const name = await screen.findByLabelText('Razón social *');
    fireEvent.change(screen.getByLabelText('Seleccionar logo'), { target: { files: [new File(['pdf'], 'archivo.pdf', { type: 'application/pdf' })] } });
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.change(name, { target: { value: 'Cambio temporal' } });
    const leave = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }));
    expect(name).toHaveValue(companyResponse.razonSocial);
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled();
    expect(api.patch).not.toHaveBeenCalled();
  });
});
