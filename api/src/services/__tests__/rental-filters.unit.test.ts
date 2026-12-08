import { fromRentalLocalTime, rentalCalendarQuerySchema, rentalQuotationQuerySchema, rentalReservationQuerySchema } from '@unithor/shared';
import { Sequelize } from 'sequelize';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getRentalQuotationsForExport, listRentalQuotations } from '../rental-quotation.service.js';
import { exportRentalBookings, getRentalCalendar, listRentalBookings } from '../rental.service.js';

import type { WhereOptions } from 'sequelize';

const db = vi.hoisted(() => ({
  bookingPage: vi.fn(), bookingAll: vi.fn(), quotePage: vi.fn(), quoteAll: vi.fn(),
  vehicleAll: vi.fn(), tariffAll: vi.fn(), exportExcel: vi.fn(),
}));
vi.mock('../../config/database.js', async () => {
  const { Sequelize: Sql } = await vi.importActual<typeof import('sequelize')>('sequelize');
  return { sequelize: { literal: Sql.literal, where: Sql.where } };
});
vi.mock('../../models/Rental.js', () => ({
  RentalBooking: { findAndCountAll: db.bookingPage, findAll: db.bookingAll },
  RentalVehicleTariff: { findAll: db.tariffAll },
}));
vi.mock('../../models/RentalQuotation.js', () => ({ RentalQuotation: { findAndCountAll: db.quotePage, findAll: db.quoteAll } }));
vi.mock('../../models/FleetVehicle.js', () => ({ FleetVehicle: { findAll: db.vehicleAll } }));
vi.mock('../../models/Client.js', () => ({ Client: {} }));
vi.mock('../customer-email-queue.service.js', () => ({ enqueueCustomerEmail: vi.fn() }));
vi.mock('../file-storage.service.js', () => ({ readStoredFile: vi.fn() }));
vi.mock('../rental-configuration.service.js', () => ({ getRentalConfiguration: vi.fn() }));
vi.mock('../rental-resource.service.js', () => ({ snapshotRentalResources: vi.fn() }));
vi.mock('../exports/export-renderer.service.js', () => ({ generateListExportExcel: db.exportExcel }));
vi.mock('../workshop-personnel.service.js', () => ({ getCivilDayRange: (day: string) => {
  const next = new Date(`${day}T12:00:00Z`); next.setUTCDate(next.getUTCDate() + 1);
  return { start: fromRentalLocalTime(`${day}T00:00`)!, end: fromRentalLocalTime(`${next.toISOString().slice(0, 10)}T00:00`)! };
} }));

// Query generation only; this Sequelize instance never authenticates or executes SQL.
const dialect = new Sequelize('mysql://unused:unused@127.0.0.1/never_connected', { logging: false, timezone: '+00:00' });
const render = (where: WhereOptions): string => (dialect.getQueryInterface() as unknown as {
  queryGenerator: { getWhereConditions: (where: WhereOptions) => string };
}).queryGenerator.getWhereConditions(where);
const filters = {
  tamano: 'XL', tipoVehiculo: "SUV' OR 1=1 --", estado: 'activo', etapa: 'en_arriendo',
  fechaDesde: '2026-12-01', fechaHasta: '2026-12-02',
  retiroDesde: '2026-12-03', retiroHasta: '2026-12-04',
  devolucionDesde: '2026-12-05', devolucionHasta: '2026-12-06', page: '3',
};

beforeEach(() => {
  vi.resetAllMocks();
  db.bookingPage.mockResolvedValue({ count: 0, rows: [] }); db.bookingAll.mockResolvedValue([]);
  db.quotePage.mockResolvedValue({ count: 0, rows: [] }); db.quoteAll.mockResolvedValue([]);
  db.tariffAll.mockResolvedValue([]); db.vehicleAll.mockResolvedValue([]);
});

describe('Rental filter contracts', () => {
  it('keeps legacy defaults, dates and optional filters compatible', () => {
    expect(rentalReservationQuerySchema.parse({})).toEqual({ page: 1 });
    expect(rentalReservationQuerySchema.parse(filters)).toMatchObject({ tamano: 'XL', page: 3, etapa: 'en_arriendo' });
    expect(rentalQuotationQuerySchema.parse({ ...filters, estado: 'cotizada' })).toMatchObject({ tipoVehiculo: filters.tipoVehiculo });
    expect(rentalQuotationQuerySchema.parse({ ...filters, estado: 'cotizada' })).not.toHaveProperty('etapa');
    expect(rentalReservationQuerySchema.safeParse({ retiroDesde: '2026-02-30' }).success).toBe(false);
    expect(rentalReservationQuerySchema.safeParse({ tamano: 'XXL' }).success).toBe(false);
    expect(rentalCalendarQuerySchema.parse({ mes: '2026-12', tamano: 'M', tipoVehiculo: 'SUV', estado: 'devuelto' })).toMatchObject({ pendientes: false });
  });

  it('uses snapshot size/type and all date ranges before SQL pagination; exports share the predicate', async () => {
    const query = rentalReservationQuerySchema.parse(filters);
    await listRentalBookings(query);
    expect(db.bookingPage.mock.calls[0]![0]).toMatchObject({ limit: 20, offset: 40 });
    const sql = render(db.bookingPage.mock.calls[0]![0].where);
    expect(sql).toContain("JSON_EXTRACT(detalle, '$.tamano')");
    expect(sql).toContain("JSON_EXTRACT(detalle, '$.tipoVehiculo')");
    expect(sql).toContain("SUV\\' OR 1=1 --");
    expect(sql).toContain('`createdAt`'); expect(sql).toContain('`retiroAt`'); expect(sql).toContain('`devolucionAt`');
    expect(sql).toContain('2026-12-03 03:00:00'); expect(sql).toContain('2026-12-05 03:00:00');
    expect(sql).toContain('`devueltoAt` IS NULL'); expect(sql).toContain('`entregadoAt` IS NOT NULL');
    await exportRentalBookings(query);
    expect(render(db.bookingAll.mock.calls[0]![0].where)).toBe(sql);
  });

  it.each(['retiro', 'devolucion'] as const)('rejects reversed %s bounds before querying', (key) => {
    expect(() => listRentalBookings(rentalReservationQuerySchema.parse({ [`${key}Desde`]: '2026-12-02', [`${key}Hasta`]: '2026-12-01' }))).toThrow();
    expect(db.bookingPage).not.toHaveBeenCalled();
  });

  it('adds quotation type and operating dates to both paged and export queries', async () => {
    const query = rentalQuotationQuerySchema.parse({ ...filters, estado: 'cotizada' });
    await listRentalQuotations(query); await getRentalQuotationsForExport(query);
    const sql = render(db.quotePage.mock.calls[0]![0].where);
    expect(sql).toContain("JSON_EXTRACT(detalle, '$.tipoVehiculo')");
    expect(sql).toContain("JSON_EXTRACT(input, '$.retiroAt')"); expect(sql).toContain("JSON_EXTRACT(input, '$.devolucionAt')");
    expect(sql).toContain('2026-12-05T03:00:00.000Z');
    expect(render(db.quoteAll.mock.calls[0]![0].where)).toBe(sql);
    expect(db.quotePage.mock.calls[0]![0]).toMatchObject({ limit: 20, offset: 40 });
  });

  it('keeps documents constrained to confirmed rentals in use', async () => {
    await listRentalBookings(rentalReservationQuerySchema.parse({ tamano: 'M', tipoVehiculo: 'Sedán' }), true);
    const sql = render(db.bookingPage.mock.calls[0]![0].where);
    expect(sql).toContain('`depositoConfirmadoAt` IS NOT NULL');
    expect(sql).toContain('`entregadoAt` IS NOT NULL'); expect(sql).toContain('`devueltoAt` IS NULL');
    expect(sql).toContain("JSON_EXTRACT(detalle, '$.tamano')");
  });

  it.each(['retiro', 'devolucion'] as const)('rejects reversed quotation %s bounds without a query', async (key) => {
    await expect(listRentalQuotations(rentalQuotationQuerySchema.parse({ [`${key}Desde`]: '2026-12-02', [`${key}Hasta`]: '2026-12-01' }))).rejects.toThrow();
    expect(db.quotePage).not.toHaveBeenCalled();
  });

  it('filters calendar bookings and current fleet in SQL, retaining historical matching vehicles', async () => {
    db.bookingAll.mockResolvedValue([{
      id: 10, fleetVehicleId: 7, createdAt: new Date('2026-12-01T12:00:00Z'), retiroAt: new Date('2026-12-03T12:00:00Z'),
      devolucionAt: new Date('2026-12-06T12:00:00Z'), devueltoAt: new Date('2026-12-05T12:00:00Z'),
      detalle: { nombre: 'Historical', tamano: 'XL', tipoVehiculo: 'SUV', total: 1 },
    }]);
    db.tariffAll.mockResolvedValue([{ fleetVehicleId: 8, tarifa: { tamano: 'XL', tipoVehiculo: 'SUV' } }]);
    db.vehicleAll.mockResolvedValue([{ id: 7, patente: 'OLD', estadoOperativo: 'vendido', deletedAt: new Date() }]);
    const result = await getRentalCalendar(rentalCalendarQuerySchema.parse({ mes: '2026-12', tamano: 'XL', tipoVehiculo: 'SUV' }));
    expect(render(db.bookingAll.mock.calls[0]![0].where)).toContain("JSON_EXTRACT(detalle, '$.tamano')");
    expect(render(db.tariffAll.mock.calls[0]![0].where)).toContain("JSON_EXTRACT(tarifa, '$.tipoVehiculo')");
    const vehicleSql = render(db.vehicleAll.mock.calls[0]![0].where);
    expect(vehicleSql).toContain('IN (8)'); expect(vehicleSql).toContain('IN (7)');
    expect(result.vehiculos[0]).toMatchObject({ id: 7, tamano: 'XL', tipoVehiculo: 'SUV', disponibleEnFlota: false });
  });

  it('explicit calendar state restricts vehicle rows and enables pending bookings', async () => {
    await getRentalCalendar(rentalCalendarQuerySchema.parse({ mes: '2026-12', estado: 'pendiente' }));
    expect(render(db.bookingAll.mock.calls[0]![0].where)).toContain('`depositoConfirmadoAt` IS NULL');
    expect(db.vehicleAll.mock.calls[0]![0].where).toEqual({ id: [] });
  });
});
