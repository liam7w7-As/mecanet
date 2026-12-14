import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findByPk: vi.fn(), findOne: vi.fn(), findAndCountAll: vi.fn(), create: vi.fn(),
  balance: vi.fn(), balances: vi.fn(), notify: vi.fn(), update: vi.fn(), movement: vi.fn(),
  warehouseByPk: vi.fn(), warehouseCount: vi.fn(), warehouseCreate: vi.fn(),
  defaultWarehouse: vi.fn(),
}));
vi.mock('../../config/database.js', () => ({ sequelize: {
  transaction: async (work: (transaction: object) => Promise<unknown>) => {
    const committed: Array<() => void> = [];
    const result = await work({ afterCommit: (callback: () => void) => { committed.push(callback); } });
    for (const callback of committed) callback();
    return result;
  },
} }));
vi.mock('../../models/CatalogItem.js', () => ({ CatalogItem: {
  findByPk: mocks.findByPk, findOne: mocks.findOne, findAndCountAll: mocks.findAndCountAll,
  create: mocks.create,
} }));
vi.mock('../../models/StockBalance.js', () => ({
  StockBalance: { findOne: mocks.balance, findAll: mocks.balances, findOrCreate: async () => [{ cantidad: 0 }, true] },
}));
vi.mock('../../models/Warehouse.js', () => ({ Warehouse: {
  findByPk: mocks.warehouseByPk, count: mocks.warehouseCount, create: mocks.warehouseCreate,
} }));
vi.mock('../permission.service.js', () => ({ hasPermission: async () => true }));
vi.mock('../warehouse-access.service.js', () => ({
  getWarehouseScope: async () => null,
  assertCatalogWarehouseAccess: async () => undefined,
  assertWarehouseAccess: async () => undefined,
}));
vi.mock('../catalog-events.service.js', () => ({ publishCatalogChange: mocks.notify }));
vi.mock('../catalog-product-image.service.js', () => ({ catalogProductMainImages: async () => new Map() }));
vi.mock('../warehouse.service.js', () => ({
  getDefaultWarehouse: mocks.defaultWarehouse, registerMovement: mocks.movement,
}));

import {
  createCatalogItem,
  createCatalogItemsBulk,
  listCatalogItems,
  updateCatalogItem,
} from '../catalog.service.js';

const fixture = (changes: Record<string, unknown> = {}) => {
  const item = {
    id: 7, tipo: 'parte', division: 'ACC', subtipo: 'en_stock', subcategoria: null,
    codigo: 'FILTRO-7', nombre: 'Filtro', descripcion: null, unidadMedida: 'unidad', stock: 0,
    stockMinimo: 0, precio: 15000, horasHombreEstandar: null, createdAt: new Date(),
    updatedAt: new Date(),
    ...changes,
    update: vi.fn(async (patch: object, options?: object) => {
      mocks.update(patch, options);
      Object.assign(item, patch);
    }),
    reload: vi.fn(async () => item),
  };
  return item;
};

describe('catalog metadata PATCH and committed invalidation, no application database', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findOne.mockResolvedValue(null);
    mocks.balance.mockResolvedValue(null);
    mocks.balances.mockResolvedValue([]);
    mocks.findAndCountAll.mockResolvedValue({ rows: [], count: 0 });
    mocks.create.mockImplementation(async (data: Record<string, unknown>) => fixture(data));
    mocks.defaultWarehouse.mockResolvedValue({ id: 1, activo: true });
    mocks.warehouseByPk.mockResolvedValue({ id: 9, activo: true });
    mocks.warehouseCount.mockResolvedValue(1);
    mocks.warehouseCreate.mockImplementation(async (data: Record<string, unknown>) => ({
      id: 99,
      ...data,
    }));
  });

  it('merges subtype-only PATCH against the current locked ACC item', async () => {
    mocks.findByPk.mockResolvedValue(fixture());
    const item = await updateCatalogItem(7, { subtipo: 'a_pedido' });
    expect(item).toMatchObject({ tipo: 'parte', division: 'ACC', subtipo: 'a_pedido', precio: 15000 });
    expect(mocks.findByPk).toHaveBeenCalledWith(7, expect.objectContaining({ lock: 'UPDATE', transaction: expect.anything() }));
    expect(mocks.notify).toHaveBeenCalledOnce();
  });

  it('preserves DP and hours on a price-only or unchanged-legacy-type PATCH', async () => {
    mocks.findByPk.mockResolvedValue(fixture({ tipo: 'estandar', division: 'DP', subtipo: 'servicio_dp', horasHombreEstandar: 3.5 }));
    expect(await updateCatalogItem(7, { precio: 0, tipo: 'estandar' }))
      .toMatchObject({ division: 'DP', subtipo: 'servicio_dp', precio: 0, horasHombreEstandar: 3.5 });
  });

  it('rejects incompatible subtype instead of silently moving a DP to another division', async () => {
    mocks.findByPk.mockResolvedValue(fixture({ tipo: 'estandar', division: 'DP', subtipo: 'servicio_dp' }));
    await expect(updateCatalogItem(7, { subtipo: 'a_pedido' })).rejects.toThrow('subtipo');
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it('blocks changing a stocked part to a_pedido without discarding warehouse inventory', async () => {
    mocks.findByPk.mockResolvedValue(fixture({ stock: 4 }));
    await expect(updateCatalogItem(7, { subtipo: 'a_pedido' })).rejects.toThrow('existencias');
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it('keeps the rule that stock changes require warehouse movements', async () => {
    mocks.findByPk.mockResolvedValue(fixture({ stock: 4 }));
    await expect(updateCatalogItem(7, { stock: 5 })).rejects.toThrow('movimientos de almacén');
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it('normalizes legacy service calls and only notifies successful committed creations', async () => {
    expect(await createCatalogItem({
      tipo: 'parte', nombre: 'Filtro', precio: 0, stock: 0, stockMinimo: 0, unidadMedida: 'unidad',
    })).toMatchObject({ tipo: 'parte', division: 'ACC', subtipo: 'en_stock' });
    expect(mocks.notify).toHaveBeenCalledOnce();
    mocks.notify.mockClear();
    mocks.create.mockRejectedValueOnce(new Error('Fallo de inserción'));
    await expect(createCatalogItem({
      tipo: 'estandar', nombre: 'Puerta', precio: 0, stock: 0, stockMinimo: 0, unidadMedida: 'servicio',
    })).rejects.toThrow('Fallo de inserción');
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it('sends initial ACC stock to the selected warehouse and keeps the subcategory', async () => {
    const item = await createCatalogItem({
      tipo: 'parte', division: 'ACC', subtipo: 'en_stock', subcategoria: 'insumos',
      nombre: 'Filtro', codigo: 'F-9', precio: 12000, stock: 3, stockMinimo: 1,
      unidadMedida: 'unidad', warehouseId: 9,
    }, 42);

    expect(item).toMatchObject({ division: 'ACC', subcategoria: 'insumos' });
    expect(mocks.warehouseByPk).toHaveBeenCalledWith(
      9,
      expect.objectContaining({ lock: 'UPDATE', transaction: expect.anything() }),
    );
    expect(mocks.movement).toHaveBeenCalledWith(
      expect.objectContaining({ warehouseId: 9, tipo: 'ingreso', cantidad: 3 }),
      42,
      expect.objectContaining({ transaction: expect.anything() }),
    );
  });

  it('creates Almacén Central only when the installation has no warehouse at all', async () => {
    mocks.defaultWarehouse.mockRejectedValue(new Error('No hay almacenes'));
    mocks.warehouseCount.mockResolvedValue(0);

    await createCatalogItem({
      tipo: 'parte', division: 'ACC', subtipo: 'en_stock', nombre: 'Filtro', codigo: 'F-99',
      precio: 1000, stock: 2, stockMinimo: 0, unidadMedida: 'unidad',
    }, 42);

    expect(mocks.warehouseCreate).toHaveBeenCalledWith(
      expect.objectContaining({ codigo: 'CENTRAL', nombre: 'Almacén Central', activo: true }),
      expect.objectContaining({ transaction: expect.anything() }),
    );
    expect(mocks.movement).toHaveBeenCalledWith(
      expect.objectContaining({ warehouseId: 99, cantidad: 2 }),
      42,
      expect.objectContaining({ transaction: expect.anything() }),
    );
  });

  it('bulk-creates scanned products with one warehouse and only moves stock for en stock rows', async () => {
    const items = await createCatalogItemsBulk({
      warehouseId: 9,
      items: [
        {
          nombre: 'Filtro escaneado', codigo: 'BULK-1', precio: 5000, cantidad: 4,
          aPedido: false, subcategoria: 'insumos', unidadMedida: 'unidad',
        },
        {
          nombre: 'Snorkel escaneado', codigo: 'BULK-2', precio: 90000, cantidad: 0,
          aPedido: true, subcategoria: 'accesorios', unidadMedida: 'unidad',
        },
      ],
    }, 42);

    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ division: 'ACC', subtipo: 'en_stock', subcategoria: 'insumos' });
    expect(items[1]).toMatchObject({ division: 'ACC', subtipo: 'a_pedido', stock: 0 });
    expect(mocks.movement).toHaveBeenCalledOnce();
    expect(mocks.movement).toHaveBeenCalledWith(
      expect.objectContaining({ warehouseId: 9, cantidad: 4 }),
      42,
      expect.objectContaining({ transaction: expect.anything() }),
    );
    expect(mocks.notify).toHaveBeenCalledOnce();
  });

  it('persists a subcategory-only PATCH without reclassifying the part', async () => {
    mocks.findByPk.mockResolvedValue(fixture({ subcategoria: 'insumos' }));

    const item = await updateCatalogItem(7, { subcategoria: 'aros' });

    expect(item).toMatchObject({
      tipo: 'parte', division: 'ACC', subtipo: 'en_stock', subcategoria: 'aros',
    });
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({ subcategoria: 'aros', division: 'ACC', subtipo: 'en_stock' }),
      expect.objectContaining({ transaction: expect.anything() }),
    );
  });

  it('returns positive stock per warehouse in the catalog list', async () => {
    mocks.findAndCountAll.mockResolvedValue({ rows: [fixture({ id: 7 })], count: 1 });
    mocks.balances.mockResolvedValue([
      {
        catalogItemId: 7, warehouseId: 1, cantidad: 3,
        warehouse: { id: 1, codigo: 'CENTRAL', nombre: 'Almacén Central' },
      },
      {
        catalogItemId: 7, warehouseId: 2, cantidad: 2,
        warehouse: { id: 2, codigo: 'TALLER', nombre: 'Taller' },
      },
    ]);

    const page = await listCatalogItems({ page: 1, pageSize: 20 });

    expect(page.items[0].stockPorAlmacen).toEqual([
      { warehouseId: 1, codigo: 'CENTRAL', nombre: 'Almacén Central', cantidad: 3 },
      { warehouseId: 2, codigo: 'TALLER', nombre: 'Taller', cantidad: 2 },
    ]);
  });
});
