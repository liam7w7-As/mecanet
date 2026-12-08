import ExcelJS from 'exceljs';
import { PDFDocument, PDFPage } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { importFleetVehicles, previewFleetImport } from '../../import/fleet-import.service.js';
import { FLEET_IMPORT_COLUMNS } from '../../import/import-columns.js';
import { buildImportTemplate } from '../../import/import-template.service.js';
import { buildDirectoryExport } from '../directory-export.service.js';
import { generateListExportExcel, generateListExportPdf } from '../export-renderer.service.js';

import type { ExportDataset } from '../export-types.js';

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  records: [] as Record<string, unknown>[],
  create: vi.fn(),
  update: vi.fn(),
  transaction: { LOCK: { UPDATE: 'UPDATE' } },
}));
vi.mock('../../../config/database.js', () => ({
  sequelize: {
    transaction: async (run: (transaction: object) => Promise<unknown>) => run(mocks.transaction),
    query: async () => [],
  },
}));
vi.mock('../../../config/env.js', () => ({ env: { JWT_ACCESS_SECRET: 'fleet-category-export-test' } }));
vi.mock('../../../models/Client.js', () => ({ Client: {} }));
vi.mock('../../../models/Vehicle.js', () => ({ Vehicle: { findAll: async () => [] } }));
vi.mock('../../../models/FleetVehicle.js', () => ({
  FleetVehicle: { findAll: async () => mocks.records, create: mocks.create },
}));
vi.mock('../../catalog.service.js', () => ({ listCatalogItems: vi.fn() }));
vi.mock('../../client.service.js', () => ({ listClients: vi.fn() }));
vi.mock('../../fleet-vehicle.service.js', () => ({ listFleetVehicles: mocks.list }));
vi.mock('../../permission.service.js', () => ({
  getRolePermissions: vi.fn(), listAllPermissions: vi.fn(), listAllRoles: vi.fn(),
  hasPermission: async () => true,
}));
vi.mock('../../user.service.js', () => ({ listUsers: vi.fn() }));
vi.mock('../../vehicle.service.js', () => ({ listVehicles: vi.fn() }));
vi.mock('../../warehouse.service.js', () => ({
  getWarehouseBalances: vi.fn(), listMovements: vi.fn(), listWarehouses: vi.fn(), listWorkOrderRequests: vi.fn(),
}));
vi.mock('../../rental-configuration.service.js', () => ({ getRentalConfiguration: async () => ({
  configuration: { categorias: [
    { id: 'sedan', nombre: 'Sedán', activo: true },
    { id: 'retirada', nombre: 'Categoría histórica', activo: false },
  ] },
}) }));
vi.mock('../../reports/report-branding.js', () => ({
  getReportBranding: async () => ({
    companyName: 'UNITHOR', legalName: 'Empresa de prueba', rut: null, address: '', contact: '', logoPng: null,
  }),
  applyReportWorkbookBranding: async () => undefined,
}));

const actor = { id: 41, role: 'admin' };
const item = (overrides: Record<string, unknown> = {}) => ({
  id: 7, patente: 'AB-CD-12', codigoInterno: 'FL-007', marca: 'Toyota', modelo: 'Corolla',
  ano: 2024, color: null, vinChasis: null, motor: null, kilometraje: 1200,
  combustible: null, transmision: null, sucursal: null, responsable: null,
  propietario: 'Propietario privado', estadoOperativo: 'disponible',
  categoriaRentacar: 'sedan', categoriaRentacarNombre: 'Sedán',
  motivoBaja: null, fechaBaja: null, deletedAt: null,
  createdAt: new Date('2026-12-01T12:00:00Z'), updatedAt: new Date('2026-12-01T12:00:00Z'),
  documentSummary: { total: 0, expired: 0, expiringSoon: 0, nextExpiry: null },
  ...overrides,
});
const load = async (bytes: Buffer) => {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(bytes as unknown as ExcelJS.Buffer);
  return book;
};
const build = async (query: Record<string, unknown> = {}, role = 'admin') =>
  await buildDirectoryExport('fleet-vehicles', query, { ...actor, role }) as ExportDataset;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.records = [];
  mocks.list.mockResolvedValue({ items: [item()], total: 1, totalPages: 1 });
});
afterEach(() => vi.restoreAllMocks());

describe('Exportación de categoría Rent a Car en flota, sin DB', () => {
  it('comparte el encabezado de la plantilla y exporta el nombre como texto', async () => {
    const result = await build();
    const column = result.tables[0].columns.find((entry) => entry.key === 'categoriaRentacar')!;
    expect(column).toMatchObject({ header: 'Categoría Rent a Car', kind: 'text', pdf: true });
    expect(result.tables[0].rows[0].categoriaRentacar).toBe('Sedán');
    const book = await load(await generateListExportExcel(result));
    const template = await load(await buildImportTemplate('fleet-vehicles'));
    const expectedHeaders = FLEET_IMPORT_COLUMNS.filter((entry) => entry.key !== 'propietario')
      .map((entry) => entry.header);
    const headers = book.getWorksheet('Datos')!.getRow(1).values as ExcelJS.CellValue[];
    expect(headers.filter((header) => expectedHeaders.includes(String(header)))).toEqual(expectedHeaders);
    expect(template.getWorksheet('Datos')!.getRow(1).values).toEqual([undefined, ...expectedHeaders]);
    const index = headers.indexOf('Categoría Rent a Car');
    expect(book.getWorksheet('Datos')!.getCell(2, index).value).toBe('Sedán');
    expect(book.getWorksheet('Datos')!.getCell(2, index).formula).toBeUndefined();
  });

  it.each([
    { categoriaRentacar: 'retirada', categoriaRentacarNombre: 'Categoría histórica', expected: 'Categoría histórica' },
    { categoriaRentacar: null, categoriaRentacarNombre: null, expected: null },
    { categoriaRentacar: 'desconocida', categoriaRentacarNombre: null, expected: null },
  ])('exporta solo la etiqueta disponible para $categoriaRentacar', async ({ expected, ...category }) => {
    mocks.list.mockResolvedValue({ items: [item(category)], total: 1, totalPages: 1 });
    const result = await build();
    expect(result.tables[0].rows[0].categoriaRentacar).toBe(expected);
  });

  it.each(['sedan', 'sin_categoria'])('envía todos los filtros y páginas al listado (%s)', async (category) => {
    mocks.list
      .mockResolvedValueOnce({ items: [item()], total: 2, totalPages: 2 })
      .mockResolvedValueOnce({ items: [item({ id: 8 })], total: 2, totalPages: 2 });
    const filters = {
      categoriaRentacar: category, search: 'Toyota', estado: 'disponible', vencimiento: 'vencido',
      page: 9, pageSize: 1,
    };
    const result = await build(filters);
    expect(mocks.list.mock.calls).toEqual([1, 2].map((page) => [{
      categoriaRentacar: category, search: 'Toyota', estado: 'disponible', vencimiento: 'vencido',
      page, pageSize: 100,
    }, undefined]));
    expect(result.tables[0].rows).toHaveLength(2);
    expect(result.filters).toMatchObject({
      categoriaRentacar: category === 'sin_categoria' ? 'sin_categoria' : 'Sedán',
      search: 'Toyota', estado: 'disponible', vencimiento: 'vencido',
    });
    expect(result.filters).not.toHaveProperty('page');
    expect(result.filters).not.toHaveProperty('pageSize');
  });

  it.each([
    ['admin', true, true], ['desarrollador', 'true', true],
    ['admin', false, false], ['admin', undefined, false],
    ['asesor', true, false], ['encargado', 'true', false],
  ])('respeta propietario privado para %s con includeOwner=%s', async (role, includeOwner, allowed) => {
    const result = await build({ includeOwner }, String(role));
    const table = result.tables[0];
    expect(table.columns.some((column) => column.key === 'propietario')).toBe(allowed);
    expect(Object.hasOwn(table.rows[0], 'propietario')).toBe(allowed);
    expect(mocks.list).toHaveBeenCalledWith(expect.anything(), allowed ? role : undefined);
    expect(table.rows[0].categoriaRentacar).toBe('Sedán');
  });

  it('incluye categoría y filtro legible en el PDF sin filtrar propietario privado', async () => {
    const result = await build({ categoriaRentacar: 'sedan', includeOwner: true }, 'asesor');
    const draw = vi.spyOn(PDFPage.prototype, 'drawText');
    const bytes = await generateListExportPdf(result);
    const text = draw.mock.calls.map(([value]) => value).join(' ');
    expect(text).toContain('Categoría Rent a Car');
    expect(text).toContain('Sedán');
    expect(text).not.toContain('Propietario privado');
    expect(text).not.toContain('propietario');
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(0);
  });

  it('presenta Sin categoría en el resumen y el PDF para ese filtro', async () => {
    mocks.list.mockResolvedValue({ items: [], total: 0, totalPages: 1 });
    const result = await build({ categoriaRentacar: 'sin_categoria' });
    const book = await load(await generateListExportExcel(result));
    expect(book.getWorksheet('Resumen')!.getCell('B5').value)
      .toContain('Categoría Rent a Car: Sin categoría');
    const draw = vi.spyOn(PDFPage.prototype, 'drawText');
    await generateListExportPdf(result);
    expect(draw.mock.calls.map(([value]) => value).join(' '))
      .toContain('Categoría Rent a Car: Sin categoría');
  });

  it('no expone un ID sin nombre en el resumen de un filtro desconocido', async () => {
    mocks.list.mockResolvedValue({ items: [], total: 0, totalPages: 1 });
    const result = await build({ categoriaRentacar: 'desconocida' });
    expect(result.filters.categoriaRentacar).toBe('Categoría no disponible');
  });

  it.each([
    ['sedan', 'Sedán'], ['retirada', 'Categoría histórica'], [null, null],
  ])('reimporta el Excel exportado sin cambiar la categoría %s', async (id, nombre) => {
    const data = item({ categoriaRentacar: id, categoriaRentacarNombre: nombre });
    mocks.list.mockResolvedValue({ items: [data], total: 1, totalPages: 1 });
    mocks.records = [{ ...data, get: () => ({ ...data }), update: mocks.update }];
    const bytes = await generateListExportExcel(await build());
    const importActor = { userId: actor.id, role: actor.role };
    const preview = await previewFleetImport(bytes, 'flota.xlsx', importActor);
    expect(preview).toMatchObject({ unchangedRows: 1, errorRows: 0, conflictRows: 0 });
    expect(preview.rows[0].values.categoriaRentacar).toBe(id);
    const result = await importFleetVehicles(bytes, 'flota.xlsx', false, {
      ...importActor, previewToken: preview.previewToken,
    });
    expect(result).toMatchObject({ unchanged: 1, created: 0, updated: 0 });
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
