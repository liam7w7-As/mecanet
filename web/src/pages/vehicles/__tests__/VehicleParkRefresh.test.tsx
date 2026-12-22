import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../../../lib/api';
import { useAuthStore } from '../../../stores/auth.store';
import VehiclesPage from '../VehiclesPage';

import type { FleetVehicle, Vehicle } from '../../../types/entities';

vi.mock('../../../lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  getCookie: vi.fn(), setSessionExpiredHandler: vi.fn(),
}));

const workshop: Vehicle = {
  id: 1, patente: 'ABCD12', marca: 'Toyota', modelo: 'Corolla', ano: 2020,
  color: null, vinChasis: null, motor: null, kilometraje: 10000,
  combustible: 'gasolina', transmision: null, clientId: null,
  createdAt: '', updatedAt: '', client: null,
};
const fleet: FleetVehicle = {
  ...workshop, id: 2, patente: 'FLAB12', codigoInterno: null, estadoOperativo: 'disponible',
  sucursal: null, responsable: null, propietario: 'Propietario privado',
  documentSummary: { total: 0, expired: 0, expiringSoon: 0, nextExpiry: null },
};
let workshopModel = 'Corolla';
let disconnected = false;
const requests = (path: string) => vi.mocked(api.get).mock.calls.filter(([url]) => url === path);
const Location = () => <output aria-label="Ruta actual">{useLocation().search}</output>;

function mount(route: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={queryClient}>
    <MemoryRouter initialEntries={[route]}><Routes>
      <Route path="/vehicles" element={<><VehiclesPage /><Location /></>} />
    </Routes></MemoryRouter>
  </QueryClientProvider>);
}

describe('Vehicle park refresh without losing permissions', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    workshopModel = 'Corolla'; disconnected = false;
    useAuthStore.setState({ user: { id: 1, role: 'admin', nombre: 'Administrador', email: 'admin@example.com' } });
    vi.mocked(api.get).mockImplementation(async (url, options) => {
      if (disconnected) throw new Error('Sin conexión');
      if (url === '/fleet-vehicles/rentacar-categories') return { data: { items: [] } };
      if (url === '/search/quick') return { data: { clients: [{ id: 73, nombre: 'Cliente seleccionado', rut: '11111111-1' }], vehicles: [] } };
      const params = options?.params as { page?: number } | undefined;
      if (url === '/vehicles' || url === '/fleet-vehicles') return { data: {
        items: url === '/vehicles' ? [{ ...workshop, modelo: workshopModel }] : [fleet],
        page: params?.page ?? 1, pageSize: 20, total: 40, totalPages: 2,
      } };
      throw new Error(`Ruta inesperada: ${url}`);
    });
  });

  it('refreshes even a fresh cached workshop list on an active Taller click', async () => {
    mount('/vehicles?tab=taller');
    await screen.findByText('Toyota Corolla 2020');
    const before = requests('/vehicles').length;
    workshopModel = 'Corolla actualizado';
    fireEvent.click(screen.getByRole('tab', { name: 'Taller' }));
    await screen.findByText('Toyota Corolla actualizado 2020');
    expect(requests('/vehicles')).toHaveLength(before + 1);
    expect(screen.getByRole('tab', { name: 'Taller' })).toHaveFocus();
    expect(api.patch).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
    expect(api.delete).not.toHaveBeenCalled();
  });

  it.each([['taller', 'ABCD-12'], ['flota', 'FLAB-12']])('cancelar desde la fila de %s conserva el vehículo', async (tab, plate) => {
    mount(`/vehicles?tab=${tab}`);
    fireEvent.click(await screen.findByLabelText(`Desplegar resumen de ${plate}`));
    fireEvent.click(screen.getByRole('button', { name: `Eliminar ${plate}` }));
    const dialog = await screen.findByRole('dialog', { name: `Eliminar vehículo ${plate}` });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(screen.getByText(plate)).toBeInTheDocument();
    expect(api.delete).not.toHaveBeenCalled();
  });

  it('filtra por el ID del cliente elegido y vuelve a la búsqueda de vehículos al escribir', async () => {
    mount('/vehicles?tab=taller');
    await screen.findByText('ABCD-12');
    const input = screen.getByRole('combobox', { name: 'Búsqueda rápida de vehículos y clientes' });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'Cliente' } });
    fireEvent.click(await screen.findByText('Cliente seleccionado'));
    await waitFor(() => expect(requests('/vehicles').at(-1)?.[1]?.params).toEqual({ page: 1, pageSize: 20, clientId: 73 }));
    fireEvent.change(input, { target: { value: 'Corolla' } });
    await waitFor(() => expect(requests('/vehicles').at(-1)?.[1]?.params).toEqual({ page: 1, pageSize: 20, search: 'Corolla' }));
  });

  it('clears workshop search, expanded rows and pagination before refreshing page one', async () => {
    mount('/vehicles?tab=taller');
    await screen.findByText('ABCD-12');
    fireEvent.change(screen.getByRole('combobox', { name: 'Búsqueda rápida de vehículos y clientes' }), { target: { value: 'Toyota' } });
    await waitFor(() => expect(requests('/vehicles').at(-1)?.[1]?.params).toMatchObject({ search: 'Toyota' }));
    fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));
    await waitFor(() => expect(requests('/vehicles').at(-1)?.[1]?.params).toMatchObject({ page: 2 }));
    fireEvent.click(screen.getByText('ABCD-12').closest('summary')!);
    fireEvent.click(screen.getByRole('tab', { name: 'Taller' }));
    expect(screen.getByRole('combobox', { name: 'Búsqueda rápida de vehículos y clientes' })).toHaveValue('');
    expect(screen.getByLabelText('Seleccionar página')).toHaveValue('1');
    expect(screen.getByText('ABCD-12').closest('details')).not.toHaveAttribute('open');
    await waitFor(() => expect(requests('/vehicles').at(-1)?.[1]?.params).toEqual({ page: 1, pageSize: 20, search: undefined }));
    expect(screen.getByLabelText('Ruta actual')).toHaveTextContent('?tab=taller');
    expect(screen.getByLabelText('Ruta actual')).not.toHaveTextContent('search=');
  });

  it('clears fleet search, state, documents and page while returning owner visibility to private', async () => {
    mount('/vehicles?tab=flota');
    await screen.findByText('FLAB-12');
    fireEvent.change(screen.getByLabelText('Buscar en flota'), { target: { value: 'FLAB' } });
    fireEvent.change(screen.getByLabelText('Estado operativo'), { target: { value: 'fuera_de_servicio' } });
    fireEvent.change(screen.getByLabelText('Documentación'), { target: { value: 'vencido' } });
    fireEvent.click(screen.getByLabelText('Mostrar propietario'));
    await waitFor(() => expect(requests('/fleet-vehicles').at(-1)?.[1]?.params).toMatchObject({ search: 'FLAB', estado: 'fuera_de_servicio', vencimiento: 'vencido' }));
    fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));
    await waitFor(() => expect(requests('/fleet-vehicles').at(-1)?.[1]?.params).toMatchObject({ page: 2 }));
    fireEvent.click(screen.getByRole('tab', { name: 'Flota' }));
    expect(screen.getByLabelText('Buscar en flota')).toHaveValue('');
    expect(screen.getByLabelText('Estado operativo')).toHaveValue('');
    expect(screen.getByLabelText('Documentación')).toHaveValue('');
    expect(screen.getByLabelText('Seleccionar página')).toHaveValue('1');
    expect(screen.getByLabelText('Mostrar propietario')).not.toBeChecked();
    expect(screen.queryByText(/Propietario privado/)).not.toBeInTheDocument();
    await waitFor(() => expect(requests('/fleet-vehicles').at(-1)?.[1]?.params).toEqual({
      page: 1, pageSize: 20, search: undefined, estado: undefined, vencimiento: undefined,
    }));
    expect(screen.getByRole('tab', { name: 'Flota' })).toHaveFocus();
  });

  it('does not restore a pending search after switching parks and starts both parks clean', async () => {
    mount('/vehicles?tab=taller');
    await screen.findByText('ABCD-12');
    fireEvent.change(screen.getByRole('combobox', { name: 'Búsqueda rápida de vehículos y clientes' }), { target: { value: 'Borrador' } });
    fireEvent.click(screen.getByRole('tab', { name: 'Flota' }));
    await screen.findByText('FLAB-12');
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 400)); });
    expect(screen.getByLabelText('Buscar en flota')).toHaveValue('');
    expect(screen.getByLabelText('Ruta actual')).toHaveTextContent('?tab=flota');
    expect(screen.getByLabelText('Ruta actual')).not.toHaveTextContent('search=');
    fireEvent.change(screen.getByLabelText('Buscar en flota'), { target: { value: 'Otro filtro' } });
    fireEvent.click(screen.getByRole('tab', { name: 'Taller' }));
    await screen.findByText('ABCD-12');
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 400)); });
    expect(screen.getByRole('combobox', { name: 'Búsqueda rápida de vehículos y clientes' })).toHaveValue('');
    expect(screen.getByLabelText('Ruta actual')).not.toHaveTextContent('search=');
  });

  it.each(['taller', 'flota'] as const)('keeps refresh available with only %s read permission', async (park) => {
    useAuthStore.setState({ user: { id: 7, role: 'vendedor', nombre: 'Solo lectura', email: 'v@example.com', permissions: [
      { modulo: park === 'flota' ? 'flota' : 'taller', accion: 'read' },
    ] } });
    const endpoint = park === 'flota' ? '/fleet-vehicles' : '/vehicles';
    const label = park === 'flota' ? 'Flota' : 'Taller';
    mount(`/vehicles?tab=${park}`);
    await screen.findByText(park === 'flota' ? 'FLAB-12' : 'ABCD-12');
    expect(screen.getAllByRole('tab')).toHaveLength(1);
    const before = requests(endpoint).length;
    fireEvent.click(screen.getByRole('tab', { name: label }));
    await waitFor(() => expect(requests(endpoint)).toHaveLength(before + 1));
    expect(screen.queryByRole('button', { name: /Cambiar estado/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Nuevo vehículo/ })).not.toBeInTheDocument();
    expect(requests(park === 'flota' ? '/vehicles' : '/fleet-vehicles')).toHaveLength(0);
  });

  it('retains an initial search URL until the user explicitly refreshes', async () => {
    mount('/vehicles?tab=flota&search=FLAB');
    await screen.findByText('FLAB-12');
    expect(screen.getByLabelText('Buscar en flota')).toHaveValue('FLAB');
    expect(requests('/fleet-vehicles').at(-1)?.[1]?.params).toMatchObject({ search: 'FLAB' });
    expect(screen.getByLabelText('Ruta actual')).toHaveTextContent('search=FLAB');
  });

  it('retries a failed fleet list through the active Flota button', async () => {
    disconnected = true;
    mount('/vehicles?tab=flota');
    await screen.findByRole('alert');
    disconnected = false;
    fireEvent.click(screen.getByRole('tab', { name: 'Flota' }));
    await screen.findByText('FLAB-12');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
