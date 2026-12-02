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
    for (let i = 0; i < 4; i++) fireEvent.click(moveUp);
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
});
