import { beforeEach, describe, expect, it, vi } from 'vitest';

import { buildDirectoryExport } from '../directory-export.service.js';

const mocks = vi.hoisted(() => ({
  catalog: vi.fn(), warehouses: vi.fn(), balances: vi.fn(), movements: vi.fn(),
  requests: vi.fn(), scope: vi.fn(),
}));
vi.mock('../../catalog.service.js', () => ({ listCatalogItems: mocks.catalog }));
vi.mock('../../warehouse.service.js', () => ({
  listWarehouses: mocks.warehouses, getWarehouseBalances: mocks.balances,
  listMovements: mocks.movements, listWorkOrderRequests: mocks.requests,
}));
vi.mock('../../warehouse-access.service.js', () => ({ getWarehouseScope: mocks.scope }));
vi.mock('../../../models/Client.js', () => ({ Client: {} }));
vi.mock('../../client.service.js', () => ({ listClients: vi.fn() }));
vi.mock('../../fleet-vehicle.service.js', () => ({ listFleetVehicles: vi.fn() }));
vi.mock('../../permission.service.js', () => ({ getRolePermissions: vi.fn(), listAllPermissions: vi.fn(), listAllRoles: vi.fn() }));
vi.mock('../../rental-category.service.js', () => ({ listRentalVehicleCategories: vi.fn() }));
vi.mock('../../user.service.js', () => ({ listUsers: vi.fn() }));
vi.mock('../../vehicle.service.js', () => ({ listVehicles: vi.fn() }));

const actor = { id: 21, role: 'bodeguero' };
beforeEach(() => {
  vi.resetAllMocks();
  mocks.scope.mockResolvedValue([7]);
  for (const method of [mocks.catalog, mocks.warehouses, mocks.movements, mocks.requests]) {
    method.mockResolvedValue({ items: [], total: 0, totalPages: 0 });
  }
  mocks.balances.mockResolvedValue([]);
});

describe('Warehouse export adapters preserve the authenticated actor', () => {
  it.each([
    ['catalog', mocks.catalog],
    ['warehouses', mocks.warehouses],
    ['stock-movements', mocks.movements],
    ['warehouse-requests', mocks.requests],
  ] as const)('passes actor ID on every page of %s and strips forged scope', async (target, list) => {
    list
      .mockResolvedValueOnce({ items: [], total: 0, totalPages: 2 })
      .mockResolvedValueOnce({ items: [], total: 0, totalPages: 2 });
    const result = await buildDirectoryExport(target, {
      actorUserId: 99, userId: 99, warehouseIds: [9], warehouseScope: null,
      page: 50, pageSize: 100000,
    }, actor);
    expect(result).not.toBeNull();
    expect(list).toHaveBeenCalledTimes(2);
    for (const [query, userId] of list.mock.calls) {
      expect(userId).toBe(actor.id);
      expect(query.pageSize).toBe(100);
      expect(query).not.toHaveProperty('actorUserId');
      expect(query).not.toHaveProperty('warehouseIds');
      expect(query).not.toHaveProperty('warehouseScope');
    }
    expect(list.mock.calls.map(([query]) => query.page)).toEqual([1, 2]);
  });

  it('authorizes balance reads with the actor, including explicit warehouse IDs', async () => {
    await buildDirectoryExport('stock-balances', { warehouseId: '7', actorUserId: 99 }, actor);
    expect(mocks.balances).toHaveBeenCalledWith(7, actor.id);
  });

  it('propagates rejection of a forged balance warehouse without rendering rows', async () => {
    mocks.balances.mockRejectedValue({ statusCode: 403 });
    await expect(buildDirectoryExport('stock-balances', { warehouseId: 9 }, actor)).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.balances).toHaveBeenCalledWith(9, actor.id);
  });

  it('labels the accessible stock sum and preserves the blank reimport stock column', async () => {
    mocks.catalog.mockResolvedValue({
      items: [{ id: 12, nombre: 'Assigned part', stock: 4, stockMinimo: 5 }], total: 1, totalPages: 1,
    });
    const result = await buildDirectoryExport('catalog', {}, actor);
    expect(result?.tables[0].columns.find((column) => column.key === 'stockGlobal')?.header).toBe('Stock de almacenes asignados (consulta)');
    expect(result?.tables[0].rows[0]).toMatchObject({ stock: null, stockGlobal: 4 });
    expect(mocks.scope).toHaveBeenCalledWith(actor.id);
  });

  it('preserves global stock for vendors', async () => {
    mocks.scope.mockResolvedValue(null);
    mocks.catalog.mockResolvedValue({
      items: [{ id: 12, nombre: 'All warehouse part', stock: 100 }], total: 1, totalPages: 1,
    });
    const result = await buildDirectoryExport('catalog', {}, { id: 22, role: 'vendedor' });
    expect(mocks.catalog).toHaveBeenCalledWith(expect.any(Object), 22);
    expect(result?.tables[0].rows[0].stockGlobal).toBe(100);
    expect(result?.tables[0].columns.find((column) => column.key === 'stockGlobal')?.header).toBe('Stock global (consulta)');
  });

  it.each(['catalog', 'warehouses', 'stock-movements', 'warehouse-requests'] as const)('exports no rows from empty scoped %s listings', async (target) => {
    mocks.scope.mockResolvedValue([]);
    const result = await buildDirectoryExport(target, {}, actor);
    expect(result?.tables[0].rows).toEqual([]);
  });
});
