import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { createDefaultRentalConfiguration, fromRentalLocalTime } from '@unithor/shared';
import cookieParser from 'cookie-parser';
import ExcelJS from 'exceljs';
import express from 'express';
import { PDFDocument } from 'pdf-lib';
import { Sequelize, Transaction, UniqueConstraintError } from 'sequelize';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { errorHandler } from '../../middlewares/error-handler.js';
import { RentalPdfDocument } from '../../services/rental-pdf-document.js';
import { rentalTariffRevision } from '../../services/rental.service.js';
import { signAccessToken } from '../../utils/jwt.js';
import { rentalRouter } from '../rental.routes.js';

import type { CreateRentalQuotation, RentalBookingDetails, RentalConfigurationRecord, RentalTariff } from '@unithor/shared';
import type { FindOptions, WhereOptions } from 'sequelize';

interface QuoteRow {
  id: number; requestId: string; revision: number; fleetVehicleId: number; clientId: number | null; createdBy: number;
  input: CreateRentalQuotation; detalle: RentalBookingDetails; reservationId: number | null; cancelledAt: Date | null;
  createdAt: Date; updatedAt: Date; update: ReturnType<typeof vi.fn>;
}
interface BookingRow {
  id: number; requestId: string; fleetVehicleId: number; clientId: number | null; createdBy: number;
  patente: string; nombre: string; retiroAt: Date; devolucionAt: Date; detalle: RentalBookingDetails;
  createdAt: Date; canceladoAt: Date | null; depositoConfirmadoAt: Date | null;
}
const state = vi.hoisted(() => ({
  quotes: new Map<number, QuoteRow>(), bookings: new Map<number, BookingRow>(), emails: [] as unknown[], tail: Promise.resolve(),
  config: null as RentalConfigurationRecord | null, tariff: null as RentalTariff | null,
  vehicle: { id: 1, patente: 'QAAB-01', marca: 'Toyota', modelo: 'Hilux', estadoOperativo: 'disponible', fotoStorageKey: 'private/photo.webp', propietario: 'PRIVATE OWNER' },
  clientExists: true, conflict: false,
  transaction: vi.fn(), quoteFind: vi.fn(), quoteOne: vi.fn(), quotePage: vi.fn(), quoteAll: vi.fn(), quoteCreate: vi.fn(),
  bookingFind: vi.fn(), bookingOne: vi.fn(), bookingAll: vi.fn(), bookingCreate: vi.fn(),
  vehicleFind: vi.fn(), clientFind: vi.fn(), tariffFind: vi.fn(), configFind: vi.fn(), enqueue: vi.fn(),
  user: vi.fn(), permission: vi.fn(), branding: vi.fn(), readFile: vi.fn(),
}));

// This harness never initializes the app's Sequelize, reads .env.test, or opens a DB connection.
vi.mock('../../config/database.js', async () => {
  const { Sequelize: Sql } = await vi.importActual<typeof import('sequelize')>('sequelize');
  return { sequelize: { transaction: state.transaction, literal: Sql.literal, where: Sql.where } };
});
vi.mock('../../config/env.js', () => ({ env: {
  NODE_ENV: 'test', LOG_LEVEL: 'silent', JWT_ACCESS_SECRET: 'isolated-rental-quotes-test-secret-32-characters', JWT_ACCESS_EXPIRES: '15m',
  MAX_INSPECTION_PHOTO_SIZE_MB: 8,
} }));
vi.mock('../../models/RentalQuotation.js', () => ({ RentalQuotation: {
  findByPk: state.quoteFind, findOne: state.quoteOne, findAndCountAll: state.quotePage, findAll: state.quoteAll, create: state.quoteCreate,
} }));
vi.mock('../../models/Rental.js', () => ({
  RentalBooking: { findByPk: state.bookingFind, findOne: state.bookingOne, findAll: state.bookingAll, create: state.bookingCreate },
  RentalVehicleTariff: { findByPk: state.tariffFind },
}));
vi.mock('../../models/FleetVehicle.js', () => ({ FleetVehicle: { findByPk: state.vehicleFind } }));
vi.mock('../../models/Client.js', () => ({ Client: { findByPk: state.clientFind } }));
vi.mock('../../models/User.js', () => ({ User: { findOne: state.user } }));
vi.mock('../../models/Role.js', () => ({ Role: class {} }));
vi.mock('../../services/permission.service.js', () => ({ hasPermission: state.permission }));
vi.mock('../../services/rental-configuration.service.js', () => ({ getRentalConfiguration: state.configFind }));
vi.mock('../../services/rental-resource.service.js', () => ({ snapshotRentalResources: vi.fn() }));
vi.mock('../../services/customer-email-queue.service.js', () => ({ enqueueCustomerEmail: state.enqueue }));
vi.mock('../../services/file-storage.service.js', () => ({ readStoredFile: state.readFile }));
vi.mock('../../services/reports/report-branding.js', () => ({ getReportBranding: state.branding, applyReportWorkbookBranding: vi.fn() }));
vi.mock('../rental-configuration.routes.js', async () => ({ rentalConfigurationRouter: (await import('express')).Router() }));
vi.mock('../rental-contract.routes.js', async () => ({ rentalContractRouter: (await import('express')).Router() }));
vi.mock('../../services/workshop-personnel.service.js', () => ({
  getCivilDayRange: (date: string) => {
    const next = new Date(`${date}T12:00:00Z`); next.setUTCDate(next.getUTCDate() + 1);
    return { start: fromRentalLocalTime(`${date}T00:00`)!, end: fromRentalLocalTime(`${next.toISOString().slice(0, 10)}T00:00`)! };
  },
}));

const app = express();
app.use(express.json(), cookieParser()); app.use('/rentals', rentalRouter); app.use(errorHandler);
const base = '/rentals/quotations';
const cookie = (id = 1) => `access_token=${signAccessToken({ sub: id, role: 'tester' })}`;
const as = (call: request.Test, id = 1) => call.set('Cookie', cookie(id));
const input = (patch: Partial<CreateRentalQuotation> = {}): CreateRentalQuotation => {
  const start = Date.now() + 86_400_000;
  return {
  requestId: randomUUID(), fleetVehicleId: 1, clientId: null, nombre: 'ClienteQA', rut: '12345', email: 'cliente@example.com', telefono: '',
  retiroAt: new Date(start).toISOString(), devolucionAt: new Date(start + 2 * 86_400_000).toISOString(),
  lugarRetiro: 'Central', lugarDevolucion: 'Central', precioDiario: 45000, cargos: ['seguro'], notas: 'Oferta guardada',
  configurationRevision: 1, ...patch,
  };
};
const create = (data = input(), actor = 1) => as(request(app).post(base), actor).send(data);
const get = (path = '', actor = 1) => as(request(app).get(`${base}${path}`), actor);
const convert = (id: number, revision = 1, actor = 1) => as(request(app).post(`${base}/${id}/reservation`), actor).send({ revision });
const edit = (id: number, revision: number, data: CreateRentalQuotation, actor = 1) => as(request(app).put(`${base}/${id}`), actor).send({ revision, input: data });
const cancel = (id: number, revision = 1, actor = 1) => as(request(app).post(`${base}/${id}/cancel`), actor).send({ revision });
const tx = { LOCK: Transaction.LOCK } as Transaction;
const sql = new Sequelize('mysql://unused:unused@127.0.0.1/never_connected', { logging: false, timezone: '+00:00' });
const sqlWhere = (where: WhereOptions) => {
  const dialect = sql.getQueryInterface() as unknown as { queryGenerator: { getWhereConditions: (where: WhereOptions) => string } };
  return dialect.queryGenerator.getWhereConditions(where);
};
const quoteRow = (data: Omit<QuoteRow, 'update'>): QuoteRow => {
  const row = { ...data, update: vi.fn() };
  row.update.mockImplementation(async (patch: Partial<QuoteRow>) => Object.assign(row, patch, { updatedAt: new Date() }));
  return row;
};
const copyQuote = (row: QuoteRow) => {
  const { update: _update, ...data } = row;
  return quoteRow(structuredClone(data));
};

beforeEach(() => {
  vi.restoreAllMocks(); vi.resetAllMocks();
  state.quotes.clear(); state.bookings.clear(); state.emails = []; state.tail = Promise.resolve();
  state.clientExists = true; state.conflict = false;
  state.vehicle.estadoOperativo = 'disponible'; state.vehicle.fotoStorageKey = 'private/photo.webp';
  state.config = { revision: 1, configuration: createDefaultRentalConfiguration(), updatedAt: new Date().toISOString(), updatedBy: null };
  state.config.configuration.conceptos.push({ id: 'silla', nombre: 'Silla infantil', categoria: 'extra', cobro: 'diario', precio: 2500, activo: true });
  state.tariff = { tipoVehiculo: 'Pickup', tamano: 'L', precioDiario: 50000, seguro: 5000, extra: 0, entrega: 8000, devolucion: 0 };
  state.configFind.mockImplementation(async () => state.config);
  state.tariffFind.mockImplementation(async () => state.tariff ? { tarifa: state.tariff } : null);
  state.clientFind.mockImplementation(async () => state.clientExists ? { id: 1 } : null);
  state.vehicleFind.mockImplementation(async (id: number) => id === state.vehicle.id ? state.vehicle : null);
  state.quoteFind.mockImplementation(async (id: number) => state.quotes.get(id) ?? null);
  state.quoteOne.mockImplementation(async ({ where }: { where: { requestId: string } }) => [...state.quotes.values()].find((row) => row.requestId === where.requestId) ?? null);
  state.quotePage.mockImplementation(async ({ limit, offset }: FindOptions) => {
    const rows = [...state.quotes.values()].sort((a, b) => b.id - a.id);
    return { count: rows.length, rows: rows.slice(offset, (offset ?? 0) + (limit ?? 20)) };
  });
  state.quoteAll.mockImplementation(async () => [...state.quotes.values()].sort((a, b) => b.id - a.id));
  state.quoteCreate.mockImplementation(async (data: Omit<QuoteRow, 'id' | 'update' | 'createdAt' | 'updatedAt'>) => {
    const row = quoteRow({ ...structuredClone(data), id: state.quotes.size + 1, createdAt: new Date(), updatedAt: new Date() });
    state.quotes.set(row.id, row); return row;
  });
  state.bookingFind.mockImplementation(async (id: number) => state.bookings.get(id) ?? null);
  state.bookingOne.mockImplementation(async ({ where }: { where: { requestId?: string } }) => where.requestId
    ? [...state.bookings.values()].find((row) => row.requestId === where.requestId) ?? null
    : state.conflict ? { id: 99 } : null);
  state.bookingAll.mockImplementation(async ({ where }: { where: { id: number[] } }) => [...state.bookings.values()].filter((row) => where.id.includes(row.id)));
  state.bookingCreate.mockImplementation(async (data: Omit<BookingRow, 'id' | 'createdAt' | 'canceladoAt' | 'depositoConfirmadoAt'>) => {
    const row = { ...structuredClone(data), id: state.bookings.size + 1, createdAt: new Date(), canceladoAt: null, depositoConfirmadoAt: null };
    state.bookings.set(row.id, row); return row;
  });
  state.enqueue.mockImplementation(async (data: unknown) => { state.emails.push(data); });
  // The test gate models row-lock exclusion and rollback; DB lock semantics are covered in the integration file.
  state.transaction.mockImplementation(async (_options: unknown, callback: (transaction: Transaction) => Promise<unknown>) => {
    const previous = state.tail; let release!: () => void;
    state.tail = new Promise<void>((resolve) => { release = resolve; }); await previous;
    const quotes = new Map([...state.quotes].map(([id, row]) => [id, copyQuote(row)]));
    const bookings = structuredClone(state.bookings); const emails = structuredClone(state.emails);
    try { return await callback(tx); }
    catch (error) { state.quotes = quotes; state.bookings = bookings; state.emails = emails; throw error; }
    finally { release(); }
  });
  state.user.mockImplementation(async ({ where }: { where: { id: number; activo: boolean } }) => where.activo && where.id >= 1 && where.id <= 6
    ? { id: where.id, nombre: 'Tester', email: 'tester@example.com', role: { nombre: 'tester' } } : null);
  state.permission.mockImplementation(async (id: number, module: string, action: string) => module === 'rent_a_car' &&
    (id === 1 || (id !== 3 && action === 'read') || (id === 4 && action === 'create') || (id === 5 && action === 'update') || (id === 6 && action === 'export')));
  state.branding.mockResolvedValue({ companyName: 'Empresa QA', legalName: 'Empresa QA SpA', rut: '12345', address: 'Santiago', contact: 'contacto@example.com', logoPng: null });
  state.readFile.mockResolvedValue(Buffer.from('RIFFtestWEBP'));
});

describe('Cotizaciones Rent a Car: autenticación y permisos aislados', () => {
  const endpoints = [
    ['get', ''], ['post', ''], ['get', '/1'], ['put', '/1'], ['post', '/1/cancel'], ['post', '/1/reservation'],
    ['get', '/1/pdf'], ['get', '/excel'], ['get', '/pdf'],
  ] as const;
  it.each(endpoints)('rechaza anónimos %s %s con 401', async (method, path) => {
    expect((await request(app)[method](`${base}${path}`)).status).toBe(401);
    expect(state.transaction).not.toHaveBeenCalled(); expect(state.quoteFind).not.toHaveBeenCalled();
  });
  it.each(endpoints)('exige lectura antes de %s %s', async (method, path) => {
    expect((await as(request(app)[method](`${base}${path}`), 3)).status).toBe(403);
  });
  it('exige create para crear, update para editar/cancelar y ambos para convertir', async () => {
    const { body } = await create();
    expect((await create(input(), 2)).status).toBe(403);
    expect((await edit(body.id, 1, body.input, 4)).status).toBe(403);
    expect((await cancel(body.id, 1, 4)).status).toBe(403);
    for (const actor of [2, 4, 5, 6]) expect((await convert(body.id, 1, actor)).status).toBe(403);
    for (const path of ['/excel', '/pdf', '/1/pdf']) expect((await get(path, 2)).status).toBe(403);
    expect(state.bookingCreate).not.toHaveBeenCalled(); expect(state.enqueue).not.toHaveBeenCalled();
  });
  it('rechaza JWT inválidos y usuarios inactivos', async () => {
    expect((await request(app).get(base).set('Cookie', 'access_token=invalid')).status).toBe(401);
    expect((await get('', 7)).status).toBe(401);
  });
});

describe('Cotizaciones Rent a Car: CRUD y precios congelados', () => {
  it('crea el detalle en servidor sin reservar, comprobar disponibilidad ni encolar correo', async () => {
    state.conflict = true;
    const response = await create({ ...input({ extras: [{ conceptoId: 'silla', cantidad: 2 }] }), detalle: { total: 1 }, total: 1, tamano: 'S' } as CreateRentalQuotation);
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ revision: 1, estado: 'cotizada', reservationId: null, reservationCodigo: null, detalle: { dias: 2, total: 105000, tamano: 'L' } });
    expect(response.body.codigo).toMatch(/^COT-RAC-\d{2}-1$/);
    expect(response.body.input).not.toHaveProperty('detalle'); expect(response.body.input).not.toHaveProperty('total'); expect(response.body.input).not.toHaveProperty('tamano');
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(state.bookingOne).not.toHaveBeenCalled(); expect(state.bookingCreate).not.toHaveBeenCalled(); expect(state.enqueue).not.toHaveBeenCalled();
    expect(JSON.stringify(response.body)).not.toMatch(/PRIVATE OWNER|storageKey|createdBy|fotoStorageKey/);
    const detail = await get('/1', 2); expect(detail.body).toEqual(response.body);
    const page = await get('', 2); expect(page.body).toMatchObject({ items: [response.body], total: 1, page: 1, pageSize: 20 });
  });
  it('repite creación sin recalcular ni duplicar; bloquea reutilización por otro actor', async () => {
    const data = input(); const first = await create(data);
    state.tariff!.seguro = 9999;
    expect((await create(data)).body).toEqual(first.body); expect(state.quoteCreate).toHaveBeenCalledTimes(1);
    expect((await create(data, 4)).status).toBe(409);
  });
  it('resuelve el INSERT único concurrente después de rollback sin sobrescribir el precio', async () => {
    const data = input(); const first = await create(data);
    state.quoteOne.mockResolvedValueOnce(null);
    state.quoteCreate.mockRejectedValueOnce(new UniqueConstraintError({ message: 'duplicate request' }));
    state.tariff!.seguro = 99000;
    const retry = await create(data); expect(retry.status).toBe(201); expect(retry.body).toEqual(first.body);
    expect(state.quotes.size).toBe(1); expect(state.enqueue).not.toHaveBeenCalled();
  });
  it('genera el año de código desde Santiago aun después del año nuevo UTC', async () => {
    await create(); state.quotes.get(1)!.createdAt = new Date('2027-01-01T01:00:00Z');
    expect((await get('/1')).body.codigo).toBe('COT-RAC-26-1');
  });
  it('actualiza explícitamente recalculando y cancela suavemente con revisión', async () => {
    const { body } = await create(); state.tariff!.seguro = 8000;
    const updated = await edit(body.id, 1, { ...body.input, precioDiario: 47000 });
    expect(updated.status).toBe(200); expect(updated.body).toMatchObject({ revision: 2, detalle: { precioDiario: 47000, total: 102000 } });
    expect((await edit(body.id, 1, body.input)).status).toBe(409);
    expect((await cancel(body.id, 1)).status).toBe(409);
    const cancelled = await cancel(body.id, 2); expect(cancelled.body).toMatchObject({ revision: 3, estado: 'cancelada' });
    expect(state.quotes.size).toBe(1); expect((await get('/1')).body.estado).toBe('cancelada');
    expect((await edit(body.id, 3, body.input)).status).toBe(409); expect((await convert(body.id, 3)).status).toBe(409);
    expect((await request(app).delete(`${base}/1`).set('Cookie', cookie())).status).toBe(404);
    expect(state.enqueue).not.toHaveBeenCalled();
  });
  it('conserva precio, nombres y tamaño al leer/exportar/convertir aunque cambien tarifas/configuración', async () => {
    const token = rentalTariffRevision(state.tariff!);
    const { body } = await create(input({ tariffRevision: token, extras: [{ conceptoId: 'silla', cantidad: 2 }] }));
    state.tariff = { ...state.tariff!, seguro: 99000, tamano: 'XL', tipoVehiculo: 'Nuevo tipo' };
    expect((await edit(body.id, 1, body.input)).body.error.code).toBe('RENTAL_TARIFF_CHANGED');
    expect((await get('/1')).body.detalle).toEqual(body.detalle);
    state.config!.revision = 2; state.config!.configuration.conceptos[0].nombre = 'Otro seguro';
    const reservation = await convert(body.id); expect(reservation.status).toBe(201); expect(reservation.body.detalle).toEqual(body.detalle);
    expect(state.configFind).toHaveBeenCalledTimes(1);
    const linked = await get('/1'); expect(linked.body).toMatchObject({ revision: 2, estado: 'reservada', reservationId: reservation.body.id, reservationCodigo: reservation.body.codigo });
    expect((await edit(1, 2, body.input)).status).toBe(409); expect((await cancel(1, 2)).status).toBe(409);
  });
  it('resuelve una tarifa central con excepción y congela su nombre en la cotización', async () => {
    state.config!.configuration.tarifas = [{
      id: 'suv-l', nombre: 'SUV L', descripcion: '', activa: true, prioridad: 100,
      tipoVehiculo: 'SUV', tamano: 'L', precioDiario: 70000, conceptos: { seguro: 12000 }, incluidos: [],
    }];
    state.tariffFind.mockResolvedValueOnce({ tarifa: {
      version: 2, tipoVehiculo: 'SUV', tamano: 'L', tarifaId: 'suv-l', precioDiario: 65000,
      conceptos: { silla: 5000 }, nota: 'Excepción comercial',
    } });
    const { body } = await create(input({ extras: [{ conceptoId: 'silla', cantidad: 2 }] }));
    expect(body.detalle).toMatchObject({
      tipoVehiculo: 'SUV', tamano: 'L', tarifaId: 'suv-l', tarifaNombre: 'SUV L', precioDiario: 45000,
      cargos: { seguro: 12000 }, total: 45000 * 2 + 12000 + 2 * 2 * 5000,
    });
    expect(JSON.stringify(body.detalle)).not.toContain('Excepción comercial');
    expect(state.configFind).toHaveBeenCalledTimes(1);
  });
  it('rechaza datos inválidos, revisiones obsoletas, flota inactiva, clientes ausentes y fechas pasadas', async () => {
    for (const patch of [{ email: '' }, { email: 'bad' }, { retiroAt: 'bad' }, { fleetVehicleId: 0 }, { cargos: ['desconocido'] }]) {
      expect((await create({ ...input(), ...patch } as CreateRentalQuotation)).status).toBe(400);
    }
    expect((await create(input({ retiroAt: new Date(Date.now() - 86400000).toISOString() }))).status).toBe(422);
    expect((await create(input({ configurationRevision: 99 }))).body.error.code).toBe('RENTAL_CONFIGURATION_CHANGED');
    state.clientExists = false; expect((await create(input({ clientId: 1 }))).status).toBe(404);
    state.vehicle.estadoOperativo = 'dado_de_baja'; expect((await create()).status).toBe(409);
    state.vehicle.estadoOperativo = 'disponible'; state.tariff = null; expect((await create()).status).toBe(422);
    expect((await get('/999')).status).toBe(404); expect((await convert(999)).status).toBe(404);
    expect((await get('/invalid')).status).toBe(400); expect((await get('/0')).status).toBe(400);
    expect((await as(request(app).post(`${base}/1/reservation`)).send({ revision: 0 })).status).toBe(400);
    expect(state.quotes.size).toBe(0); expect(state.emails).toHaveLength(0);
  });
});

describe('Conversión transaccional de cotizaciones', () => {
  it('serializa la carrera y crea una sola reserva y un solo correo con UUID interno', async () => {
    const { body } = await create();
    const results = await Promise.all([convert(body.id), convert(body.id)]);
    expect(results.map((response) => response.status)).toEqual([201, 201]); expect(results[0].body).toEqual(results[1].body);
    expect(state.bookings.size).toBe(1); expect(state.emails).toHaveLength(1); expect(state.bookingCreate).toHaveBeenCalledTimes(1);
    expect(state.bookingCreate.mock.calls[0][0].requestId).not.toBe(body.input.requestId);
    expect(state.quotes.get(1)!.input).toEqual(body.input);
    expect((await as(request(app).post(`${base}/1/reservation`)).send({ revision: 1, detalle: { total: 1 } })).status).toBe(400);
    expect(state.quoteFind).toHaveBeenCalledWith(1, { transaction: tx, lock: Transaction.LOCK.UPDATE });
    expect(state.enqueue).toHaveBeenCalledWith(expect.objectContaining({ kind: 'rental_reservation', dedupeKey: 'created:rental_reservation:1' }), tx);
    state.vehicle.estadoOperativo = 'dado_de_baja';
    expect((await convert(body.id, 99)).body.id).toBe(1); expect(state.emails).toHaveLength(1);
  });
  it('rechaza revisión obsoleta, flota deshabilitada y reserva confirmada que ocupa el horario', async () => {
    const { body } = await create();
    expect((await convert(body.id, 2)).body.error.code).toBe('RENTAL_QUOTATION_REVISION');
    state.vehicle.estadoOperativo = 'en_mantencion'; expect((await convert(body.id)).status).toBe(409);
    state.vehicle.estadoOperativo = 'disponible'; state.conflict = true; expect((await convert(body.id)).status).toBe(409);
    state.conflict = false; state.quotes.get(1)!.input.clientId = 9; state.clientExists = false;
    expect((await convert(body.id)).status).toBe(404);
    expect(state.bookings.size).toBe(0); expect(state.emails).toHaveLength(0); expect((await get('/1')).body.reservationId).toBeNull();
  });
  it('orienta a editar fechas vencidas y revierte reserva/correo si falla el vínculo', async () => {
    const { body } = await create();
    const row = state.quotes.get(body.id)!; const originalDate = row.input.retiroAt;
    row.input.retiroAt = new Date(Date.now() - 86400000).toISOString();
    const past = await convert(body.id); expect(past.status).toBe(422); expect(past.body.error.message).toMatch(/Edita las fechas/);
    state.quotes.get(body.id)!.input.retiroAt = originalDate;
    state.quotes.get(body.id)!.update.mockRejectedValueOnce(new Error('link failed'));
    expect((await convert(body.id)).status).toBe(500);
    expect(state.bookings.size).toBe(0); expect(state.emails).toHaveLength(0); expect(state.quotes.get(body.id)!.reservationId).toBeNull();
  });
});

describe('Consultas SQL, exportaciones y PDF de cotizaciones', () => {
  it('aplica filtros y paginación en SQL con JSON congelado, colación y límites civiles de Santiago', async () => {
    await get('?q=clienteqa&estado=cotizada&tamano=L&fechaDesde=2026-12-01&fechaHasta=2026-12-07&page=3');
    const options = state.quotePage.mock.calls[0][0]; const where = sqlWhere(options.where);
    expect(options).toMatchObject({ limit: 20, offset: 40, order: [['id', 'DESC']] });
    expect(where).toContain('JSON_EXTRACT(detalle, \'$.tamano\')'); expect(where).toContain("= 'L'");
    expect(where).toContain('COLLATE utf8mb4_unicode_ci'); expect(where).toContain("LIKE '%clienteqa%'");
    expect(where).toContain('`reservationId` IS NULL'); expect(where).toContain('`cancelledAt` IS NULL');
    expect(where).toContain('2026-12-01 03:00:00'); expect(where).toContain('2026-12-08 03:00:00');
    expect(where).not.toContain('fleet_vehicles');
    await get('?q=COT-RAC-26-8&estado=reservada');
    expect(sqlWhere(state.quotePage.mock.calls[1][0].where)).toContain('`id` = 8');
    await get('?estado=cancelada&q=%25_%5C');
    expect(sqlWhere(state.quotePage.mock.calls[2][0].where)).toContain('`cancelledAt` IS NOT NULL');
    expect(sqlWhere(state.quotePage.mock.calls[2][0].where)).not.toContain('LIKE');
    expect((await get('?fechaDesde=2026-12-08&fechaHasta=2026-12-01')).status).toBe(400);
    for (const query of ['page=0', 'estado=activo', 'tamano=XXL', 'fechaDesde=2026-02-30']) expect((await get(`?${query}`)).status).toBe(400);
  });
  it('devuelve todas las filas filtradas al exportar aunque la página solicitada sea posterior', async () => {
    await create(); const query = '?q=qaab&tamano=L&estado=cotizada&page=20';
    await get(query); const listSql = sqlWhere(state.quotePage.mock.calls[0][0].where);
    const excel = await get(`/excel${query}`, 6).buffer(true).parse((response, done) => {
      const chunks: Buffer[] = []; response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('end', () => done(null, Buffer.concat(chunks)));
    });
    expect(excel.status).toBe(200); expect(excel.headers['content-disposition']).toMatch(/^attachment/);
    const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(excel.body);
    expect(workbook.getWorksheet('Datos')!.getRow(2).getCell(1).value).toMatch(/^COT-RAC-/);
    const pdf = await get(`/pdf${query}`, 6); expect(pdf.status).toBe(200); expect(pdf.headers['content-disposition']).toMatch(/^inline/);
    expect((await PDFDocument.load(pdf.body)).getPageCount()).toBeGreaterThan(0);
    for (const [options] of state.quoteAll.mock.calls) {
      expect(options.limit).toBe(10001); expect(options.offset).toBeUndefined(); expect(sqlWhere(options.where)).toBe(listSql);
    }
    state.quoteAll.mockResolvedValueOnce(Array.from({ length: 10001 }, () => state.quotes.get(1)!));
    expect((await get('/pdf')).status).toBe(422);
  });
  it('genera un PDF formal con branding, precios y extras guardados y condición de depósito', async () => {
    const { body } = await create(input({ extras: [{ conceptoId: 'silla', cantidad: 2 }], notas: 'Observación extensa '.repeat(100) }));
    const paragraphs = vi.spyOn(RentalPdfDocument.prototype, 'paragraph');
    const tables = vi.spyOn(RentalPdfDocument.prototype, 'table');
    const totals = vi.spyOn(RentalPdfDocument.prototype, 'totals');
    const creation = vi.spyOn(RentalPdfDocument, 'create');
    const result = await get(`/${body.id}/pdf`, 6); expect(result.status).toBe(200);
    expect(result.headers).toMatchObject({ 'content-type': 'application/pdf', 'cache-control': 'private, no-store' });
    expect(result.headers['content-disposition']).toMatch(/^inline/);
    expect(creation).toHaveBeenCalledWith(expect.objectContaining({ title: 'Cotización de arriendo', company: 'Empresa QA' }));
    const text = paragraphs.mock.calls.map(([value]) => value).join('\n');
    expect(tables.mock.calls[0][1]).toEqual(expect.arrayContaining([
      expect.objectContaining({ concept: 'Seguro' }),
      { index: 3, concept: 'Silla infantil (2 unidades)', days: 2, dailyPrice: '$5.000', subtotal: '$10.000' },
    ]));
    expect(JSON.stringify(totals.mock.calls)).toContain('105.000');
    expect(text).toContain('no bloquea'); expect(text).toContain('Finanzas confirme el depósito');
    expect(text).toContain('Observación extensa');
    expect((await PDFDocument.load(result.body)).getPageCount()).toBeGreaterThan(0);
    expect(state.enqueue).not.toHaveBeenCalled();
  });
});

describe('Fotos privadas del parque Rent a Car', () => {
  const path = '/rentals/vehicles/1/photo';
  it('protege con 401/403 y sirve WebP sin exponer propietarios ni claves', async () => {
    expect((await request(app).get(path)).status).toBe(401);
    expect((await as(request(app).get(path), 3)).status).toBe(403);
    const photo = await as(request(app).get(path), 2); expect(photo.status).toBe(200);
    expect(photo.headers).toMatchObject({ 'content-type': 'image/webp', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
    expect(photo.body).toEqual(Buffer.from('RIFFtestWEBP'));
    expect(state.vehicleFind).toHaveBeenCalledWith(1, { attributes: ['id', 'estadoOperativo', 'fotoStorageKey'] });
  });
  it('retorna 404 para flota inactiva o sin foto y valida id', async () => {
    state.vehicle.estadoOperativo = 'dado_de_baja'; expect((await as(request(app).get(path))).status).toBe(404);
    state.vehicle.estadoOperativo = 'disponible'; state.vehicle.fotoStorageKey = ''; expect((await as(request(app).get(path))).status).toBe(404);
    expect((await as(request(app).get('/rentals/vehicles/999/photo'))).status).toBe(404);
    expect((await as(request(app).get('/rentals/vehicles/no/photo'))).status).toBe(400);
    expect(state.readFile).not.toHaveBeenCalled();
  });
});
