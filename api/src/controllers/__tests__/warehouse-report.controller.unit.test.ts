import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  getCatalogReportExcelHandler, getCatalogReportPdfHandler, getCatalogReportPreviewHandler,
  getInventoryReportExcelHandler, getInventoryReportPdfHandler, getInventoryReportPreviewHandler,
} from '../report.controller.js';

import type { ErrorRequestHandler } from 'express';

const mocks = vi.hoisted(() => ({
  catalogPreview: vi.fn(), catalogExcel: vi.fn(), catalogPdf: vi.fn(),
  inventoryPreview: vi.fn(), inventoryExcel: vi.fn(), inventoryPdf: vi.fn(), salesScope: vi.fn(),
}));
vi.mock('../../services/operational-report.service.js', () => ({
  getCatalogReportPreview: mocks.catalogPreview,
  generateCatalogReportExcel: mocks.catalogExcel,
  generateCatalogReportPdf: mocks.catalogPdf,
  getInventoryReportPreview: mocks.inventoryPreview,
  generateInventoryReportExcel: mocks.inventoryExcel,
  generateInventoryReportPdf: mocks.inventoryPdf,
  getAdministrationReportPreview: vi.fn(), getFleetReportPreview: vi.fn(),
  generateAdministrationReportExcel: vi.fn(), generateAdministrationReportPdf: vi.fn(),
  generateCommercialReportPdf: vi.fn(), generateDetailedCommercialReportExcel: vi.fn(),
  generateFleetReportExcel: vi.fn(), generateFleetReportPdf: vi.fn(),
  generateWorkshopReportExcel: vi.fn(), generateWorkshopReportPdf: vi.fn(),
}));
vi.mock('../../services/sales-access.service.js', () => ({ getSalesScope: mocks.salesScope }));
vi.mock('../../services/exports/operations-export.service.js', () => ({ buildOperationsExport: vi.fn() }));
vi.mock('../../services/exports/export-renderer.service.js', () => ({ generateListExportExcel: vi.fn(), generateListExportPdf: vi.fn() }));
vi.mock('../../services/financial-report.service.js', () => ({ generateFinancialReportExcel: vi.fn(), generateFinancialReportPdf: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.salesScope.mockResolvedValue(undefined);
  mocks.catalogPreview.mockResolvedValue({ total: 0, items: [] });
  mocks.inventoryPreview.mockResolvedValue({ total: 0, items: [], warehouses: [] });
  for (const method of [mocks.catalogExcel, mocks.catalogPdf, mocks.inventoryExcel, mocks.inventoryPdf]) {
    method.mockResolvedValue(Buffer.from('report'));
  }
});

describe('Report controllers separate authenticated identity from client filters', () => {
  it.each([
    [getInventoryReportPreviewHandler, mocks.inventoryPreview],
    [getInventoryReportExcelHandler, mocks.inventoryExcel],
    [getInventoryReportPdfHandler, mocks.inventoryPdf],
    [getCatalogReportPreviewHandler, mocks.catalogPreview],
    [getCatalogReportExcelHandler, mocks.catalogExcel],
    [getCatalogReportPdfHandler, mocks.catalogPdf],
  ] as const)('forwards the actor to preview/PDF/Excel handler %#', async (handler, service) => {
    const app = express();
    app.get('/report', (req, res, next) => {
      req.user = { id: 21, role: 'bodeguero', nombre: 'Operator', email: 'operator@example.test' };
      // Deliberately retain malicious fields here: scope must never use them.
      res.locals.validatedQuery = { ...req.query, fechaDesde: '2026-12-01', fechaHasta: '2026-12-14', stock: 'todos' };
      next();
    }, handler);
    await request(app).get('/report').query({ actorUserId: 99, warehouseIds: '9', warehouseScope: 'all' }).expect(200);
    expect(service).toHaveBeenCalledWith(expect.objectContaining({ actorUserId: '99' }), 21);
  });

  it('retains vendor commercial scope alongside unrestricted warehouse identity', async () => {
    mocks.salesScope.mockResolvedValue({ userId: 22, workOrderIds: [31], quotationIds: [41] });
    const app = express();
    app.get('/report', (req, res, next) => {
      req.user = { id: 22, role: 'vendedor', nombre: 'Sales', email: 'sales@example.test' };
      res.locals.validatedQuery = { asesorId: 99, salesUserId: 99 };
      next();
    }, getCatalogReportPreviewHandler);
    await request(app).get('/report').expect(200);
    expect(mocks.catalogPreview).toHaveBeenCalledWith({
      asesorId: undefined, salesUserId: 22, grantedWorkOrderIds: [31], grantedQuotationIds: [41],
    }, 22);
  });

  it.each([getInventoryReportPreviewHandler, getCatalogReportPreviewHandler])('rejects a missing authenticated actor instead of using unrestricted scope (%#)', async (handler) => {
    const app = express();
    app.get('/report', (_req, res, next) => { res.locals.validatedQuery = {}; next(); }, handler);
    const errors: ErrorRequestHandler = (error, _req, res, _next) => { res.status(error.statusCode).json({}); };
    app.use(errors);
    await request(app).get('/report').expect(401);
    expect(mocks.inventoryPreview).not.toHaveBeenCalled();
    expect(mocks.catalogPreview).not.toHaveBeenCalled();
  });
});
