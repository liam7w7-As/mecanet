import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../../../lib/api';
import { useAuthStore } from '../../../stores/auth.store';
import WarehouseProductModal from '../WarehouseProductModal';

import type { AxiosResponse } from 'axios';

vi.mock('../../../lib/api', () => ({
  api: { get: vi.fn(), patch: vi.fn() },
  getCookie: vi.fn(),
  setSessionExpiredHandler: vi.fn(),
}));

const item = {
  id: 7, division: 'ACC', tipo: 'parte', subtipo: 'en_stock', nombre: 'Filtro de aceite',
  codigo: 'ACC-7', unidadMedida: 'unidad', precio: 15000, stock: 8, stockMinimo: 2,
};

function openProduct() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <WarehouseProductModal id={item.id} warehouseId={1} onClose={onClose} />
    </QueryClientProvider>,
  );
  return onClose;
}

describe('Ficha de producto en Almacenes', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(api.get).mockImplementation(async (url) => {
      const data = url === '/catalog/7' ? { item }
        : url === '/warehouses' ? { items: [{ id: 1, nombre: 'Central', activo: true }] }
        : url.endsWith('/balances') ? { balances: [] }
        : { items: [], maxImages: 6, maxFileSizeMb: 8 };
      return { data } as AxiosResponse;
    });
  });

  it('abre el editor sin cerrar el producto y permite volver a la ficha', async () => {
    useAuthStore.setState({ user: { id: 1, nombre: 'Admin', role: 'admin', email: 'admin@example.test' } });
    const onClose = openProduct();
    fireEvent.click(await screen.findByRole('button', { name: 'Editar ítem' }));
    const editor = within(await screen.findByRole('dialog', { name: 'Editar item' }));
    expect(editor.getByDisplayValue(item.nombre)).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(editor.getByRole('button', { name: 'Cancelar' }));
    await screen.findByRole('dialog', { name: item.nombre });
    expect(onClose).not.toHaveBeenCalled();
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('mantiene la ficha de consulta sin acciones de edición ni ajuste', async () => {
    useAuthStore.setState({ user: {
      id: 2, nombre: 'Consulta', role: 'vendedor', email: 'consulta@example.test',
      permissions: [{ modulo: 'almacen', accion: 'read' }],
    } });
    openProduct();
    const profile = within(await screen.findByRole('dialog', { name: item.nombre }));
    expect(profile.queryByRole('button', { name: 'Editar ítem' })).not.toBeInTheDocument();
    expect(profile.queryByRole('button', { name: 'Ajustar stock' })).not.toBeInTheDocument();
  });
});
