import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { updateSidebarLayoutSchema } from '@unithor/shared';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getSidebarGroups } from '../../../components/layout/navigation';
import { api } from '../../../lib/api';
import { useAuthStore } from '../../../stores/auth.store';
import SidebarSettingsPage from '../SidebarSettingsPage';

import type { UserPublic } from '../../../stores/auth.store';
import type { PermissionDefinition } from '@unithor/shared';

vi.mock('../../../lib/api', () => ({
  api: { patch: vi.fn() },
  setSessionExpiredHandler: vi.fn(),
}));

const admin: UserPublic = { id: 4, role: 'admin', nombre: 'Daniel', email: 'admin@example.test' };
const renderPage = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}>
    <MemoryRouter><SidebarSettingsPage /></MemoryRouter>
  </QueryClientProvider>,
);

describe('Mi menú', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    useAuthStore.getState().setUser(admin);
    vi.mocked(api.patch).mockImplementation(async (_path, body) => {
      const { layout } = updateSidebarLayoutSchema.parse(body);
      return { data: { layout } };
    });
  });

  it('crea un bloque, mueve Finanzas al inicio y guarda los accesos ocultos', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo bloque' }));
    const title = screen.getByDisplayValue('Nuevo bloque');
    fireEvent.change(title, { target: { value: 'Mis finanzas' } });
    const blockId = title.id.slice('sidebar-'.length);
    fireEvent.change(screen.getByRole('combobox', { name: 'Mover Finanzas / Contabilidad a otro bloque' }), { target: { value: blockId } });
    expect(within(screen.getByRole('region', { name: 'Mis finanzas' })).getByText('Finanzas / Contabilidad')).toBeInTheDocument();
    const moveUp = screen.getByRole('button', { name: 'Subir bloque Mis finanzas' });
    for (let i = 0; i < 5; i++) fireEvent.click(moveUp);
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar Reportes' }));
    expect(screen.getByRole('button', { name: 'Mostrar Reportes' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Guardar menú' }));
    await waitFor(() => expect(getSidebarGroups(useAuthStore.getState().user)[0].heading).toBe('Mis finanzas'));
    expect(vi.mocked(api.patch)).toHaveBeenCalledWith('/settings/sidebar', {
      accountId: admin.id,
      layout: expect.objectContaining({ hidden: ['/reports'] }),
    });
    expect(getSidebarGroups(useAuthStore.getState().user).flatMap((group) => group.items).map((item) => item.path)).not.toContain('/reports');

    fireEvent.click(screen.getByRole('button', { name: 'Restaurar menú original' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar menú' }));
    await waitFor(() => expect(useAuthStore.getState().user?.sidebarLayout).toBeUndefined());
    expect(getSidebarGroups(useAuthStore.getState().user)[0].heading).toBe('Principal');
  });

  it('muestra únicamente accesos autorizados y agrega los nuevos del rol', () => {
    const viewer: UserPublic = {
      ...admin, role: 'vendedor',
      permissions: [{ modulo: 'comercial', accion: 'read' }, { modulo: 'cotizaciones_dp', accion: 'read' }],
      sidebarLayout: { groups: [{ id: 'mio', title: 'Mi bloque', items: ['/finance', '/quotations'] }], hidden: ['/reports'] },
    };
    expect(getSidebarGroups(viewer)[0].items.map((item) => item.path)).toEqual(['/quotations']);
    const paths = getSidebarGroups(viewer).flatMap((group) => group.items.map((item) => item.path));
    expect(paths).toContain('/quotations/dp');
    expect(paths).not.toContain('/finance');
    expect(paths).not.toContain('/reports');
  });

  it('guarda los nuevos accesos Rent a Car sin mover la reserva heredada de Comercial', async () => {
    useAuthStore.getState().setUser({
      ...admin, role: 'vendedor', permissions: [
        { modulo: 'rent_a_car', accion: 'read' },
        { modulo: 'mi_menu', accion: 'read' }, { modulo: 'mi_menu', accion: 'update' },
      ],
      sidebarLayout: { groups: [{ id: 'comercial', title: 'Comercial', items: ['/rent-a-car'] }], hidden: [] },
    });
    renderPage();
    const rentals = within(screen.getByRole('region', { name: 'Rent a Car' }));
    expect(rentals.getByText('Configuración')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Comercial' })).getByText('Reservas')).toBeInTheDocument();
    fireEvent.change(rentals.getByRole('combobox', { name: 'Mover Vehículos a otro bloque' }), { target: { value: 'comercial' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar Documentos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar menú' }));

    const layout = {
      groups: [
        { id: 'comercial', title: 'Comercial', items: ['/rent-a-car', '/rent-a-car/vehicles'] },
        { id: 'rent-a-car', title: 'Rent a Car', items: [
          '/rent-a-car/quotations', '/rent-a-car/contracts', '/rent-a-car/tariffs', '/rent-a-car/calendar', '/rent-a-car/settings',
        ] },
      ],
      hidden: ['/rent-a-car/documents'],
    };
    expect(updateSidebarLayoutSchema.safeParse({ accountId: admin.id, layout }).success).toBe(true);
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/settings/sidebar', { accountId: admin.id, layout }));
    await waitFor(() => expect(useAuthStore.getState().user?.sidebarLayout).toEqual(layout));
    expect(getSidebarGroups(useAuthStore.getState().user).flatMap(({ items }) => items.map(({ path }) => path)))
      .not.toContain('/rent-a-car/documents');
  });

  it('guarda el orden y ocultación de Cotizaciones RAC sin modificar Cotizaciones comercial', async () => {
    useAuthStore.getState().setUser({
      ...admin, role: 'vendedor', permissions: [
        { modulo: 'rent_a_car', accion: 'read' }, { modulo: 'comercial', accion: 'read' },
        { modulo: 'mi_menu', accion: 'read' }, { modulo: 'mi_menu', accion: 'update' },
      ],
      sidebarLayout: {
        groups: [
          { id: 'personal', title: 'Mis arriendos', items: ['/rent-a-car/tariffs', '/rent-a-car/quotations', '/rent-a-car'] },
          { id: 'ventas', title: 'Ventas', items: ['/quotations'] },
        ],
        hidden: ['/rent-a-car/documents'],
      },
    });
    renderPage();
    fireEvent.click(within(screen.getByRole('region', { name: 'Mis arriendos' })).getByRole('button', { name: 'Subir Cotizaciones' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar menú' }));
    await waitFor(() => expect(useAuthStore.getState().user?.sidebarLayout?.groups[0].items)
      .toEqual(['/rent-a-car/quotations', '/rent-a-car/tariffs', '/rent-a-car']));
    expect(useAuthStore.getState().user?.sidebarLayout?.hidden).toEqual(['/rent-a-car/documents']);

    fireEvent.click(within(screen.getByRole('region', { name: 'Mis arriendos' })).getByRole('button', { name: 'Ocultar Cotizaciones' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar menú' }));
    await waitFor(() => expect(useAuthStore.getState().user?.sidebarLayout?.hidden)
      .toEqual(['/rent-a-car/documents', '/rent-a-car/quotations']));
    expect(getSidebarGroups(useAuthStore.getState().user).find(({ id }) => id === 'ventas')?.items.map(({ path }) => path))
      .toEqual(['/quotations']);
    expect(getSidebarGroups(useAuthStore.getState().user).flatMap(({ items }) => items.map(({ path }) => path)))
      .not.toContain('/rent-a-car/quotations');
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar Cotizaciones' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar menú' }));
    await waitFor(() => expect(useAuthStore.getState().user?.sidebarLayout?.groups[0].items)
      .toEqual(['/rent-a-car/tariffs', '/rent-a-car', '/rent-a-car/quotations']));
    expect(useAuthStore.getState().user?.sidebarLayout?.hidden).toEqual(['/rent-a-car/documents']);
    expect(getSidebarGroups(useAuthStore.getState().user).find(({ id }) => id === 'ventas')?.items.map(({ path }) => path))
      .toEqual(['/quotations']);
    expect(useAuthStore.getState().user?.permissions).toEqual([
      { modulo: 'rent_a_car', accion: 'read' }, { modulo: 'comercial', accion: 'read' },
      { modulo: 'mi_menu', accion: 'read' }, { modulo: 'mi_menu', accion: 'update' },
    ]);
  });

  it('permite consultar los accesos Rent a Car con Mi menú de solo lectura', () => {
    useAuthStore.getState().setUser({
      ...admin, role: 'vendedor', permissions: [
        { modulo: 'rent_a_car', accion: 'read' }, { modulo: 'mi_menu', accion: 'read' },
      ],
    });
    renderPage();
    const rentals = within(screen.getByRole('region', { name: 'Rent a Car' }));
    expect(rentals.getByText('Configuración')).toBeInTheDocument();
    expect(rentals.getByRole('button', { name: 'Ocultar Reservas' })).toBeDisabled();
    expect(rentals.getByRole('button', { name: 'Ocultar Cotizaciones' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Guardar menú' })).not.toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled();
  });

  it.each(['admin', 'vendedor'] as const)('conserva la clave /quotations al ordenar Cotizaciones para %s', async (role) => {
    useAuthStore.getState().setUser({
      ...admin, role,
      sidebarLayout: { groups: [{ id: 'ventas', title: 'Ventas', items: ['/clients', '/quotations'] }], hidden: [] },
    });
    renderPage();
    fireEvent.click(within(screen.getByRole('region', { name: 'Ventas' })).getByRole('button', { name: 'Subir Cotizaciones' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar menú' }));

    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/settings/sidebar', {
      accountId: admin.id,
      layout: expect.objectContaining({
        groups: expect.arrayContaining([{ id: 'ventas', title: 'Ventas', items: ['/quotations', '/clients'] }]),
      }),
    }));
    await waitFor(() => expect(getSidebarGroups(useAuthStore.getState().user)[0].items.map((item) => item.path))
      .toEqual(['/quotations', '/clients']));
  });

  it('guarda y restaura el acceso al wizard con la clave existente sin mezclar permisos D&P', async () => {
    const permissions: PermissionDefinition[] = [
      { modulo: 'comercial', accion: 'create' },
      { modulo: 'cotizaciones_dp', accion: 'create' },
      { modulo: 'mi_menu', accion: 'read' },
      { modulo: 'mi_menu', accion: 'update' },
    ];
    useAuthStore.getState().setUser({
      ...admin, role: 'vendedor', permissions,
      sidebarLayout: { groups: [{ id: 'ventas', title: 'Ventas', items: ['/quotations/dp', '/quotations'] }], hidden: [] },
    });
    renderPage();
    expect(getSidebarGroups(useAuthStore.getState().user)[0].items.map((item) => item.path))
      .toEqual(['/quotations/new-dp', '/quotations/new']);
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar Nueva cotización' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar menú' }));

    const hiddenLayout = {
      groups: [{ id: 'ventas', title: 'Ventas', items: ['/quotations/dp'] }],
      hidden: ['/quotations'],
    };
    await waitFor(() => expect(useAuthStore.getState().user?.sidebarLayout).toEqual(hiddenLayout));
    expect(api.patch).toHaveBeenLastCalledWith('/settings/sidebar', { accountId: admin.id, layout: hiddenLayout });
    expect(getSidebarGroups(useAuthStore.getState().user)[0].items.map((item) => item.path))
      .toEqual(['/quotations/new-dp']);

    // Adding read access must keep the saved quotation shortcut hidden.
    const hiddenUser = useAuthStore.getState().user!;
    expect(getSidebarGroups({ ...hiddenUser, permissions: [...permissions, { modulo: 'comercial', accion: 'read' }] })
      .flatMap((group) => group.items.map((item) => item.path))).not.toContain('/quotations');

    fireEvent.click(screen.getByRole('button', { name: 'Mostrar Nueva cotización' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar menú' }));
    await waitFor(() => expect(useAuthStore.getState().user?.sidebarLayout).toEqual({
      groups: [{ id: 'ventas', title: 'Ventas', items: ['/quotations/dp', '/quotations'] }],
      hidden: [],
    }));
    const restoredUser = useAuthStore.getState().user!;
    expect(getSidebarGroups(restoredUser)[0].items.map((item) => item.path))
      .toEqual(['/quotations/new-dp', '/quotations/new']);

    // A saved layout cannot retain wizard access after comercial.create is revoked.
    expect(getSidebarGroups({ ...restoredUser, permissions: permissions.filter(({ modulo }) => modulo !== 'comercial') })[0]
      .items.map((item) => item.path)).toEqual(['/quotations/new-dp']);
  });
});
