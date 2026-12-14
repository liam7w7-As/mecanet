import ExcelJS from 'exceljs';
import { Op, Sequelize } from 'sequelize';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getDashboardSummary } from '../dashboard.service.js';
import {
  generateCatalogReportExcel,
  generateCatalogReportPdf,
  generateInventoryReportExcel,
  generateInventoryReportPdf,
  getCatalogReportPreview,
  getInventoryReportPreview,
} from '../operational-report.service.js';

const mocks = vi.hoisted(() => {
  const model = () => ({
    findAll: vi.fn(), findOne: vi.fn(), findByPk: vi.fn(), count: vi.fn(),
    sum: vi.fn(), findAndCountAll: vi.fn(),
  });
  return {
    scope: vi.fn(), salesScope: vi.fn(), catalog: model(), balance: model(),
    movement: model(), warehouse: model(), user: model(), quotation: model(),
    quotedItem: model(), workOrder: model(), workItem: model(), request: model(),
    payment: model(), document: model(), suggestion: model(),
    pdf: { section: vi.fn(), table: vi.fn(), keyValues: vi.fn(), finalize: vi.fn() },
  };
});
vi.mock('../../config/database.js', async () => ({ sequelize: { literal: (await import('sequelize')).literal } }));
vi.mock('../../models/CatalogItem.js', () => ({ CatalogItem: mocks.catalog }));
vi.mock('../../models/StockBalance.js', () => ({ StockBalance: mocks.balance }));
vi.mock('../../models/StockMovement.js', () => ({ StockMovement: mocks.movement }));
vi.mock('../../models/Warehouse.js', () => ({ Warehouse: mocks.warehouse }));
vi.mock('../../models/User.js', () => ({ User: mocks.user }));
vi.mock('../../models/Quotation.js', () => ({ Quotation: mocks.quotation }));
vi.mock('../../models/QuotationItem.js', () => ({ QuotationItem: mocks.quotedItem }));
vi.mock('../../models/WorkOrder.js', () => ({ WorkOrder: mocks.workOrder }));
vi.mock('../../models/WorkOrderItem.js', () => ({ WorkOrderItem: mocks.workItem }));
vi.mock('../../models/WorkOrderRequest.js', () => ({ WorkOrderRequest: mocks.request }));
vi.mock('../../models/Payment.js', () => ({ Payment: mocks.payment }));
vi.mock('../../models/FleetDocument.js', () => ({ FleetDocument: mocks.document }));
vi.mock('../../models/WorkOrderPriceSuggestion.js', () => ({ WorkOrderPriceSuggestion: mocks.suggestion }));
vi.mock('../../models/Role.js', () => ({ Role: {} }));
vi.mock('../../models/Permission.js', () => ({ Permission: {} }));
vi.mock('../../models/Client.js', () => ({ Client: {} }));
vi.mock('../../models/Vehicle.js', () => ({ Vehicle: {} }));
vi.mock('../../models/FleetVehicle.js', () => ({ FleetVehicle: {} }));
vi.mock('../../models/RefreshToken.js', () => ({ RefreshToken: {} }));
vi.mock('../../models/WorkOrderProgressReport.js', () => ({ WorkOrderProgressReport: {} }));
vi.mock('../warehouse-access.service.js', async (original) => ({
  ...await original<typeof import('../warehouse-access.service.js')>(),
  getWarehouseScope: mocks.scope,
}));
vi.mock('../permission.service.js', () => ({ hasPermission: vi.fn().mockResolvedValue(false) }));
vi.mock('../work-order-team-access.js', () => ({ getAssignedOrderIds: vi.fn().mockResolvedValue([]) }));
vi.mock('../sales-access.service.js', () => ({
  getSalesScope: mocks.salesScope,
  salesScopeFromFilters: (filters: { salesUserId?: number }) => filters.salesUserId,
  quotationWhere: (userId?: number) => userId ? { createdBy: userId } : {},
  workOrderWhere: (userId?: number) => userId ? { createdBy: userId } : {},
  scopeSalesAssociations: vi.fn(),
}));
vi.mock('../reports/report-branding.js', () => ({
  getReportBranding: vi.fn().mockResolvedValue({ companyName: 'UNITHOR', address: '', contact: '', logoPng: null }),
  applyReportWorkbookBranding: vi.fn(),
}));
vi.mock('../reports/report-layout.js', () => ({
  ReportDocument: { create: vi.fn().mockImplementation(async () => mocks.pdf) },
}));

const filters = { fechaDesde: '2026-12-01', fechaHasta: '2026-12-14', stock: 'todos' as const };
const warehouses = [
  { id: 7, codigo: 'OWN', nombre: 'Assigned', activo: true },
  { id: 9, codigo: 'OTHER', nombre: 'Private warehouse', activo: true },
];
const item = { id: 12, codigo: 'P12', nombre: 'Shared part', tipo: 'parte', precio: 100, stock: 4, stockMinimo: 5, createdAt: new Date(), updatedAt: new Date() };
const balances = warehouses.map((warehouse) => ({
  warehouseId: warehouse.id, catalogItemId: item.id, cantidad: warehouse.id === 7 ? 4 : 96,
  catalogItem: item, warehouse,
}));
const movements = balances.map((balance, index) => ({
  ...balance, id: index + 1, tipo: 'transferencia_salida', cantidad: balance.cantidad,
  saldoResultante: balance.cantidad, motivo: 'Transfer', referencia: 'TR-1', fecha: new Date(),
}));
const inWarehouse = (id: number, condition: number | { [Op.in]: number[] } | undefined) =>
  condition === undefined || (typeof condition === 'number' ? condition === id : condition[Op.in].includes(id));
// Compile real Sequelize predicates without opening a connection.
const dialect = new Sequelize('mysql://unused:unused@localhost/unused', { logging: false });
const sql = (where: object): string => {
  const generator = dialect.getQueryInterface().queryGenerator as unknown as { whereItemsQuery(value: object): string };
  return generator.whereItemsQuery(where);
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.scope.mockResolvedValue([7]);
  mocks.salesScope.mockResolvedValue(undefined);
  for (const value of Object.values(mocks)) {
    if (value && typeof value === 'object' && 'findAll' in value) {
      value.findAll.mockResolvedValue([]);
      value.findOne.mockResolvedValue(null);
      value.findByPk.mockResolvedValue(null);
      value.count.mockResolvedValue(0);
      value.sum.mockResolvedValue(0);
      value.findAndCountAll.mockResolvedValue({ count: 0, rows: [] });
    }
  }
  mocks.warehouse.findAll.mockImplementation(async ({ where }: { where: { id?: { [Op.in]: number[] } } }) => warehouses.filter((row) => inWarehouse(row.id, where.id)));
  mocks.balance.findAll.mockImplementation(async ({ where }: { where: { warehouseId?: { [Op.in]: number[] } } }) => balances.filter((row) => inWarehouse(row.warehouseId, where.warehouseId)));
  mocks.movement.findAll.mockImplementation(async ({ where }: { where: { warehouseId?: { [Op.in]: number[] } } }) => movements.filter((row) => inWarehouse(row.warehouseId, where.warehouseId)));
  mocks.catalog.findAll.mockResolvedValue([item]);
  mocks.user.findByPk.mockResolvedValue({ role: { nombre: 'bodeguero' } });
  mocks.pdf.section.mockReturnValue(mocks.pdf);
  mocks.pdf.table.mockReturnValue(mocks.pdf);
  mocks.pdf.keyValues.mockReturnValue(mocks.pdf);
  mocks.pdf.finalize.mockResolvedValue(new Uint8Array([1, 2, 3]));
});

describe('Warehouse isolation in inventory previews and exports without a database', () => {
  it('scopes warehouse options, balances and both sides of movements before preview totals', async () => {
    const result = await getInventoryReportPreview({ ...filters, warehouseIds: [9] } as typeof filters, 21);
    expect(mocks.scope).toHaveBeenCalledWith(21);
    expect(result.warehouses.map((row) => row.id)).toEqual([7]);
    expect(result.balances).toMatchObject({ total: 1, items: [{ warehouseId: 7, cantidad: 4 }] });
    expect(result).toMatchObject({ total: 1, items: [{ warehouseId: 7 }] });
    expect(mocks.balance.findAll.mock.calls[0][0].where.warehouseId[Op.in]).toEqual([7]);
    expect(mocks.movement.findAll.mock.calls[0][0].where.warehouseId[Op.in]).toEqual([7]);
    expect(mocks.balance.findAll.mock.calls[0][0].include[1].attributes).not.toContain('stock');
  });

  it.each([getInventoryReportPreview, generateInventoryReportExcel, generateInventoryReportPdf])(
    'rejects a forged explicit warehouse before reading report data (%#)', async (report) => {
      await expect(report({ ...filters, warehouseId: 9 }, 21)).rejects.toMatchObject({ statusCode: 403 });
      expect(mocks.warehouse.findAll).not.toHaveBeenCalled();
      expect(mocks.balance.findAll).not.toHaveBeenCalled();
      expect(mocks.movement.findAll).not.toHaveBeenCalled();
    },
  );

  it('keeps a selected assigned warehouse and all assigned selector options', async () => {
    mocks.scope.mockResolvedValue([7, 9]);
    const result = await getInventoryReportPreview({ ...filters, warehouseId: 7 }, 21);
    expect(result.warehouses).toHaveLength(2);
    expect(result.items.map((row) => row.warehouseId)).toEqual([7]);
  });

  it('returns empty inventory and catalog for no assignments without querying data', async () => {
    mocks.scope.mockResolvedValue([]);
    expect(await getInventoryReportPreview(filters, 21)).toMatchObject({ total: 0, warehouses: [], items: [], balances: { total: 0, items: [] } });
    expect(await getCatalogReportPreview(filters, 21)).toEqual({ total: 0, items: [] });
    expect(mocks.catalog.findAll).not.toHaveBeenCalled();
    expect(mocks.balance.findAll).not.toHaveBeenCalled();
  });

  it('keeps vendor stock reads unrestricted across all warehouses', async () => {
    mocks.scope.mockResolvedValue(null);
    const result = await getInventoryReportPreview(filters, 22);
    expect(result.warehouses).toHaveLength(2);
    expect(result.balances.total).toBe(2);
    expect(result.total).toBe(2);
    expect(mocks.movement.findAll.mock.calls[0][0].where.warehouseId).toBeUndefined();
  });

  it('writes only accessible quantities and warehouses to Excel and PDF summaries', async () => {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(await generateInventoryReportExcel(filters, 21) as unknown as ExcelJS.Buffer);
    const values = JSON.stringify(book.worksheets.map((sheet) => sheet.getSheetValues()));
    expect(values).toContain('Assigned');
    expect(values).not.toContain('Private warehouse');
    expect(values).not.toContain('OTHER');
    await generateInventoryReportPdf(filters, 21);
    expect(mocks.pdf.keyValues).toHaveBeenCalledWith(expect.arrayContaining([['Unidades totales', '4']]));
    expect(JSON.stringify(mocks.pdf.table.mock.calls)).not.toContain('OTHER');
  });
});

describe('Catalog reports and dashboard use assigned stock in SQL', () => {
  it.each(['todos', 'con_stock', 'sin_stock', 'critico'] as const)('scopes rows, usage joins, search and %s filtering', async (stock) => {
    const result = await getCatalogReportPreview({ ...filters, stock, search: 'Shared' }, 21);
    expect(result.items[0].stock).toBe(4);
    const query = mocks.catalog.findAll.mock.calls[0][0];
    const predicate = sql(query.where);
    expect(predicate).toContain('warehouse_id IN (7)');
    expect(predicate).toContain('Shared');
    if (stock !== 'todos') expect(predicate).toContain('SUM(scoped_balance.cantidad)');
    expect(query.attributes.exclude).toContain('stock');
    expect(query.attributes.include[0][0].val).toContain('scoped_balance.warehouse_id IN (7)');
    for (const model of [mocks.quotedItem, mocks.workItem]) {
      const include = model.findAll.mock.calls[0][0].include[1];
      expect(include.required).toBe(true);
      expect(sql(include.where)).toContain('warehouse_id IN (7)');
      if (stock !== 'todos') expect(sql(include.where)).toContain('`catalogItem`.`id`');
    }
  });

  it('preserves unrestricted catalog stock and separate vendor commercial scope', async () => {
    mocks.scope.mockResolvedValue(null);
    await getCatalogReportPreview({ ...filters, salesUserId: 22 }, 22);
    expect(mocks.catalog.findAll.mock.calls[0][0].attributes).toBeUndefined();
    expect(sql(mocks.catalog.findAll.mock.calls[0][0].where)).not.toContain('stock_balances');
    expect(mocks.quotedItem.findAll.mock.calls[0][0].include[0].where.createdBy).toBe(22);
    expect(mocks.workItem.findAll.mock.calls[0][0].include[0].where.createdBy).toBe(22);
  });

  it.each([generateCatalogReportExcel, generateCatalogReportPdf])('uses scoped SQL for catalog downloads (%#)', async (report) => {
    await report(filters, 21);
    expect(mocks.catalog.findAll.mock.calls[0][0].attributes.include[0][0].val).toContain('warehouse_id IN (7)');
  });

  it('scopes stock alert counts, ordering, projected quantities and delivery rows before LIMIT', async () => {
    const result = await getDashboardSummary(21);
    const count = mocks.catalog.count.mock.calls[0][0];
    const rows = mocks.catalog.findAll.mock.calls[0][0];
    expect(sql(count.where)).toContain('warehouse_id IN (7)');
    expect(sql(count.where)).toContain('SUM(scoped_balance.cantidad)');
    expect(rows.limit).toBe(5);
    expect(rows.order[0][0].val).toContain('warehouse_id IN (7)');
    expect(rows.attributes.find((attribute: unknown) => Array.isArray(attribute) && attribute[1] === 'stock')[0].val).toContain('warehouse_id IN (7)');
    expect(sql(mocks.request.findAndCountAll.mock.calls[0][0].where)).toContain('warehouse_id IN (7)');
    expect(mocks.request.findAndCountAll).toHaveBeenCalledTimes(1);
    expect(mocks.request.findAndCountAll.mock.calls[0][0].where.estado).toBe('aprobada');
    expect(result.operationalInbox.counts.approvals).toBe(0);
  });

  it('preserves pending workshop approval permissions for supervisors', async () => {
    mocks.scope.mockResolvedValue(null);
    mocks.user.findByPk.mockResolvedValue({ role: { nombre: 'jefe' } });
    await getDashboardSummary(23);
    expect(mocks.request.findAndCountAll).toHaveBeenCalledTimes(1);
    expect(mocks.request.findAndCountAll.mock.calls[0][0].where).toEqual({ estado: 'pendiente' });
  });

  it('uses an empty SQL scope for an unassigned warehouse operator', async () => {
    mocks.scope.mockResolvedValue([]);
    mocks.catalog.findAll.mockResolvedValue([]);
    expect(await getDashboardSummary(21)).toMatchObject({ lowStockCount: 0, lowStockItems: [] });
    expect(sql(mocks.catalog.count.mock.calls[0][0].where)).toContain('warehouse_id IN (NULL)');
    expect(sql(mocks.request.findAndCountAll.mock.calls[0][0].where)).toContain('warehouse_id IN (NULL)');
  });

  it('preserves unrestricted vendor dashboard stock', async () => {
    mocks.scope.mockResolvedValue(null);
    mocks.user.findByPk.mockResolvedValue({ role: { nombre: 'vendedor' } });
    await getDashboardSummary(22);
    expect(sql(mocks.catalog.count.mock.calls[0][0].where)).not.toContain('stock_balances');
    expect(mocks.catalog.findAll.mock.calls[0][0].order[0][0].col).toBe('CatalogItem.stock');
  });
});
