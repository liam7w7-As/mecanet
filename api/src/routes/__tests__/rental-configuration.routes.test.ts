import 'reflect-metadata';

import { createDefaultRentalConfiguration } from '@unithor/shared';
import cookieParser from 'cookie-parser';
import express from 'express';
import { PDFDocument } from 'pdf-lib';
import { Transaction } from 'sequelize';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { authenticate } from '../../middlewares/authenticate.js';
import { authorize } from '../../middlewares/authorize.js';
import { errorHandler } from '../../middlewares/error-handler.js';
import { loadRentalResourceAttachments, snapshotRentalResources } from '../../services/rental-resource.service.js';
import { ApiError } from '../../utils/ApiError.js';
import { signAccessToken } from '../../utils/jwt.js';
import { rentalConfigurationRouter } from '../rental-configuration.routes.js';

import type { RentalConfiguration, RentalResourceInput } from '@unithor/shared';

interface ConfigRow {
  id: number; revision: number; configuration: RentalConfiguration; updatedBy: number | null;
  updatedAt: Date; update: ReturnType<typeof vi.fn>;
}
interface ResourceRow extends RentalResourceInput {
  id: number; revision: number; filename: string; storageKey: string; mimeType: string; sizeBytes: number;
  updatedBy: number | null; sampleKey: string | null; updatedAt: Date; update: ReturnType<typeof vi.fn>;
}
const state = vi.hoisted(() => ({
  config: null as ConfigRow | null,
  rows: new Map<number, ResourceRow>(), files: new Map<string, Buffer>(), nextId: 1,
  tail: Promise.resolve(), transaction: vi.fn(), configFind: vi.fn(), find: vi.fn(), findAll: vi.fn(), create: vi.fn(),
  put: vi.fn(), read: vi.fn(), remove: vi.fn(), user: vi.fn(), permission: vi.fn(), branding: vi.fn(),
}));

// Nothing in this harness initializes Sequelize or reads .env.test.
vi.mock('../../config/database.js', () => ({ sequelize: { transaction: state.transaction } }));
vi.mock('../../config/env.js', () => ({ env: {
  NODE_ENV: 'test', LOG_LEVEL: 'silent', MAX_FLEET_DOCUMENT_SIZE_MB: 10, MAX_INSPECTION_PHOTO_SIZE_MB: 8,
  JWT_ACCESS_SECRET: 'isolated-rental-test-secret-minimum-32-characters', JWT_ACCESS_EXPIRES: '15m',
} }));
vi.mock('../../models/RentalConfiguration.js', () => ({ RentalConfiguration: { findByPk: state.configFind } }));
vi.mock('../../models/RentalResource.js', () => ({ RentalResource: {
  findByPk: state.find, findAll: state.findAll, create: state.create,
} }));
vi.mock('../../models/User.js', () => ({ User: { findOne: state.user } }));
vi.mock('../../models/Role.js', () => ({ Role: class {} }));
vi.mock('../../services/permission.service.js', () => ({ hasPermission: state.permission }));
vi.mock('../../services/file-storage.service.js', () => ({ storeFile: state.put, readStoredFile: state.read, removeStoredFile: state.remove }));
vi.mock('../../services/reports/report-branding.js', () => ({ getReportBranding: state.branding }));

const app = express();
app.use(express.json(), cookieParser());
app.use('/rentals', authenticate, authorize('rent_a_car', 'read'), rentalConfigurationRouter);
app.use(errorHandler);
const cookie = (id = 1) => `access_token=${signAccessToken({ sub: id, role: 'tester' })}`;
const metadata = (patch: Partial<RentalResourceInput> = {}): RentalResourceInput => ({
  nombre: 'Manual del vehículo', categoria: 'manual', envios: ['confirmacion'], activo: true, ...patch,
});
const PDF = Buffer.from('%PDF-1.7\noriginal educational document');
const create = (input = metadata(), bytes = PDF, name = 'manual.pdf', contentType = 'application/pdf') =>
  request(app).post('/rentals/resources').set('Cookie', cookie())
    .field('metadata', JSON.stringify(input)).attach('file', bytes, { filename: name, contentType });
const update = (id: number, revision: number, input = metadata()) =>
  request(app).put(`/rentals/resources/${id}`).set('Cookie', cookie())
    .field('revision', String(revision)).field('metadata', JSON.stringify(input));
const get = (path: string, user = 1) => request(app).get(`/rentals${path}`).set('Cookie', cookie(user));
const sample = () => request(app).post('/rentals/resources/samples').set('Cookie', cookie());
const MiB = 1024 * 1024;
const sizedPdf = (size: number) => { const bytes = Buffer.alloc(size, 32); PDF.copy(bytes); return bytes; };
const tx = {} as Transaction;

function configRow(data: Omit<ConfigRow, 'update'>): ConfigRow {
  const row = { ...data, update: vi.fn() };
  row.update.mockImplementation(async (patch: Partial<ConfigRow>) => Object.assign(row, patch, { updatedAt: new Date() }));
  return row;
}
function resourceRow(data: Omit<ResourceRow, 'update'>): ResourceRow {
  const row = { ...data, update: vi.fn() };
  row.update.mockImplementation(async (patch: Partial<ResourceRow>) => Object.assign(row, patch, { updatedAt: new Date() }));
  return row;
}

beforeEach(() => {
  vi.resetAllMocks();
  state.rows.clear(); state.files.clear(); state.nextId = 1; state.tail = Promise.resolve();
  state.config = configRow({ id: 1, revision: 1, configuration: createDefaultRentalConfiguration(), updatedBy: null, updatedAt: new Date() });
  state.configFind.mockImplementation(async () => state.config);
  state.find.mockImplementation(async (id: number) => state.rows.get(id) ?? null);
  state.findAll.mockImplementation(async (options?: { where?: { activo?: boolean } }) =>
    [...state.rows.values()].filter((row) => options?.where?.activo === undefined || row.activo === options.where.activo));
  state.create.mockImplementation(async (data: Omit<ResourceRow, 'id' | 'update' | 'updatedAt'>) => {
    const row = resourceRow({ ...data, sampleKey: data.sampleKey ?? null, id: state.nextId++, updatedAt: new Date() });
    state.rows.set(row.id, row); return row;
  });
  // Serialize callbacks and roll back rows, while storage remains external to the transaction.
  state.transaction.mockImplementation(async (callback: (transaction: Transaction) => Promise<unknown>) => {
    const previous = state.tail;
    let release!: () => void;
    state.tail = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    const config = state.config ? configRow({ ...state.config, configuration: structuredClone(state.config.configuration) }) : null;
    const rows = new Map([...state.rows].map(([id, row]) => [id, resourceRow({ ...row, envios: [...row.envios] })]));
    try { return await callback(tx); }
    catch (error) { state.config = config; state.rows = rows; throw error; }
    finally { release(); }
  });
  state.put.mockImplementation(async (key: string, bytes: Buffer) => { state.files.set(key, Buffer.from(bytes)); });
  state.read.mockImplementation(async (key: string) => {
    const bytes = state.files.get(key);
    if (!bytes) throw ApiError.notFound('Archivo no encontrado');
    return Buffer.from(bytes);
  });
  state.remove.mockImplementation(async (key: string) => { state.files.delete(key); });
  state.user.mockImplementation(async ({ where }: { where: { id: number } }) => where.id > 0 && where.id <= 4
    ? { id: where.id, nombre: 'Tester', email: 'tester@example.com', role: { nombre: 'tester' } } : null);
  state.permission.mockImplementation(async (id: number, module: string, action: string) =>
    module === 'rent_a_car' && (id === 1 || (id === 2 && action === 'read') || (id === 4 && action === 'update')));
  state.branding.mockResolvedValue({ companyName: 'Empresa de Prueba', legalName: 'Empresa de Prueba SpA', rut: null, address: '', contact: 'contacto@example.com', logoPng: null });
});

describe('RentACar configuration and resource HTTP contract (isolated)', () => {
  const endpoints = [
    ['get', '/configuration'], ['put', '/configuration'], ['get', '/resources'],
    ['post', '/resources'], ['put', '/resources/1'], ['post', '/resources/samples'], ['get', '/resources/1/file'],
    ['get', '/category-images'], ['post', '/categories/sedan/images'],
    ['delete', '/categories/sedan/images/28a03683-6067-45a9-bf31-f04914db0110'],
    ['get', '/category-images/28a03683-6067-45a9-bf31-f04914db0110/file'],
  ] as const;
  it.each(endpoints)('rejects anonymous %s %s with 401', async (method, path) => {
    expect((await request(app)[method](`/rentals${path}`)).status).toBe(401);
    expect(state.configFind).not.toHaveBeenCalled(); expect(state.findAll).not.toHaveBeenCalled();
    expect(state.put).not.toHaveBeenCalled();
  });
  it.each(endpoints)('rejects a user without read permission for %s %s', async (method, path) => {
    expect((await request(app)[method](`/rentals${path}`).set('Cookie', cookie(3))).status).toBe(403);
  });
  it.each(endpoints.filter(([method]) => method !== 'get'))('requires update permission before parsing %s %s', async (method, path) => {
    expect((await request(app)[method](`/rentals${path}`).set('Cookie', cookie(2))).status).toBe(403);
    expect(state.put).not.toHaveBeenCalled(); expect(state.transaction).not.toHaveBeenCalled();
  });
  it('rejects invalid JWTs, inactive users, and update-only access to the read parent', async () => {
    expect((await request(app).get('/rentals/configuration').set('Cookie', 'access_token=invalid')).status).toBe(401);
    expect((await get('/configuration', 9)).status).toBe(401);
    expect((await get('/configuration', 4)).status).toBe(403);
  });
  it('returns shared defaults and saves a revision under an exclusive row lock', async () => {
    const initial = await get('/configuration', 2);
    expect(initial.body).toMatchObject({ revision: 1, configuration: createDefaultRentalConfiguration(), updatedBy: null });
    const configuration = createDefaultRentalConfiguration(); configuration.lugares[0].entrega = 2500;
    const response = await request(app).put('/rentals/configuration').set('Cookie', cookie()).send({ expectedRevision: 1, configuration });
    expect(response.status).toBe(200); expect(response.body).toMatchObject({ revision: 2, configuration, updatedBy: 1 });
    expect(state.configFind).toHaveBeenCalledWith(1, { transaction: tx, lock: Transaction.LOCK.UPDATE });
    const stale = await request(app).put('/rentals/configuration').set('Cookie', cookie()).send({ expectedRevision: 1, configuration });
    expect(stale.status).toBe(409); expect(stale.body.error.code).toBe('RENTAL_CONFIGURATION_CHANGED');
    expect((await get('/configuration')).body.revision).toBe(2);
  });
  it('does not replace a customized saved configuration with defaults on read', async () => {
    state.config!.configuration.lugares[0].nombre = 'Sucursal personalizada'; state.config!.revision = 14;
    const response = await get('/configuration');
    expect(response.body.revision).toBe(14); expect(response.body.configuration.lugares[0].nombre).toBe('Sucursal personalizada');
    expect(state.config!.update).not.toHaveBeenCalled();
  });
  it('exposes legacy guarantee defaults, persists edits and preserves the table for older clients', async () => {
    delete state.config!.configuration.garantias;
    const initial = await get('/configuration');
    expect(initial.status).toBe(200);
    expect(initial.body.configuration.garantias[0]).toMatchObject({ id: 'seguro-a', montosPorCategoria: { sedan: 400000, 'suv-l': 1200000 } });
    expect(state.config!.update).not.toHaveBeenCalled();
    const configuration: RentalConfiguration = initial.body.configuration;
    configuration.garantias![0].montosPorCategoria.sedan = 450000;
    const saved = await request(app).put('/rentals/configuration').set('Cookie', cookie()).send({ expectedRevision: 1, configuration });
    expect(saved.status).toBe(200);
    expect(state.config!.configuration.garantias![0].montosPorCategoria.sedan).toBe(450000);
    const { garantias: _guarantees, ...oldClient } = configuration;
    const legacy = await request(app).put('/rentals/configuration').set('Cookie', cookie()).send({ expectedRevision: 2, configuration: oldClient });
    expect(legacy.status).toBe(200);
    expect(legacy.body.configuration.garantias[0].montosPorCategoria.sedan).toBe(450000);
    expect((await get('/configuration')).body.revision).toBe(3);
  });
  it('rejects deleting an existing guarantee table and leaves its revision intact', async () => {
    const configuration = { ...state.config!.configuration, garantias: [] };
    const result = await request(app).put('/rentals/configuration').set('Cookie', cookie()).send({ expectedRevision: 1, configuration });
    expect(result.status).toBe(400);
    expect(state.config!.revision).toBe(1);
    expect(state.config!.configuration.garantias).toHaveLength(1);
  });
  it.each([
    {}, { expectedRevision: 0, configuration: createDefaultRentalConfiguration() },
    { expectedRevision: 1, configuration: { conceptos: [], lugares: [] } },
  ])('validates configuration input %#', async (body) => {
    expect((await request(app).put('/rentals/configuration').set('Cookie', cookie()).send(body)).status).toBe(400);
    expect(state.transaction).not.toHaveBeenCalled();
  });
  it('requires a file on create and valid JSON metadata on both writes', async () => {
    expect((await request(app).post('/rentals/resources').set('Cookie', cookie()).field('metadata', JSON.stringify(metadata()))).status).toBe(400);
    for (const value of ['{broken', 'null', JSON.stringify({ ...metadata(), activo: 'true' }), JSON.stringify({ ...metadata(), envios: ['entrega', 'entrega'] })]) {
      expect((await request(app).post('/rentals/resources').set('Cookie', cookie()).field('metadata', value).attach('file', PDF, 'manual.pdf')).status).toBe(400);
    }
    expect(state.put).not.toHaveBeenCalled();
  });
  it('returns safe metadata and a private inline download to read-only users', async () => {
    const created = await create(); expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ revision: 1, filename: 'manual.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length });
    const list = await get('/resources', 2);
    expect(list.body).toEqual({ items: [created.body], maxFileSizeMb: 10 });
    expect(JSON.stringify(list.body)).not.toMatch(/storageKey|sampleKey|https?:\/\//);
    const file = await get(`/resources/${created.body.id}/file`, 2);
    expect(file.status).toBe(200); expect(file.body).toEqual(PDF);
    expect(file.headers['cache-control']).toBe('private, no-store');
    expect(file.headers['content-disposition']).toContain('inline; filename="manual.pdf"');
    expect(file.headers['x-content-type-options']).toBe('nosniff');
  });
  it.each([
    [Buffer.from('<script>alert(1)</script>'), 'application/pdf'],
    [PDF, 'image/png'], [PDF, 'text/html'],
  ])('rejects forged content/MIME before storing %#', async (bytes, mime) => {
    expect((await create(metadata(), bytes, 'document.pdf', mime)).status).toBe(400);
    expect(state.put).not.toHaveBeenCalled(); expect(state.rows.size).toBe(0);
  });
  it('enforces upload size and safe filenames', async () => {
    expect((await create(metadata(), sizedPdf(10 * MiB + 1))).status).toBe(400);
    const created = await create(metadata(), PDF, 'my"manual.pdf');
    expect(created.status).toBe(201); expect(created.body.filename).toBe('mymanual.pdf');
  });
  it('requires the current resource revision and checks it before uploading replacements', async () => {
    const { body } = await create();
    const noRevision = await request(app).put(`/rentals/resources/${body.id}`).set('Cookie', cookie()).field('metadata', JSON.stringify(metadata()));
    expect(noRevision.status).toBe(400);
    expect((await update(body.id, 1, metadata({ nombre: 'Nuevo nombre', activo: false }))).body.revision).toBe(2);
    state.put.mockClear();
    const stale = await update(body.id, 1).attach('file', PDF, 'replacement.pdf');
    expect(stale.status).toBe(409); expect(stale.body.error.code).toBe('RENTAL_RESOURCE_CHANGED');
    expect(state.put).not.toHaveBeenCalled();
    expect(state.find).toHaveBeenCalledWith(body.id, { transaction: tx, lock: Transaction.LOCK.UPDATE });
  });
  it('returns 404 for absent resources and 400 for malformed identifiers', async () => {
    expect((await get('/resources/999/file')).status).toBe(404);
    expect((await update(999, 1)).status).toBe(404);
    expect((await get('/resources/not-a-number/file')).status).toBe(400);
    expect((await get('/resources/0/file')).status).toBe(400);
  });
  it('cleans up even a partially successful storage PUT and propagates 503', async () => {
    state.put.mockImplementationOnce(async (key: string, bytes: Buffer) => {
      state.files.set(key, bytes); throw new ApiError(503, 'STORAGE_UNAVAILABLE', 'Storage unavailable');
    });
    const response = await create();
    expect(response.status).toBe(503); expect(response.body.error.code).toBe('STORAGE_UNAVAILABLE');
    expect(state.rows.size).toBe(0); expect(state.files.size).toBe(0);
    expect(state.remove).toHaveBeenCalledWith(expect.stringMatching(/^rental-resources\//), false);
  });
  it('cleans new objects on database failure without deleting the previous version', async () => {
    const { body } = await create(); const original = state.rows.get(body.id)!.storageKey;
    state.rows.get(body.id)!.update.mockRejectedValueOnce(new Error('Database failed'));
    const failed = await update(body.id, 1).attach('file', Buffer.from('%PDF-1.7\nnew version'), 'new.pdf');
    expect(failed.status).toBe(500); expect(state.files.size).toBe(1); expect(state.files.has(original)).toBe(true);
    expect(state.rows.get(body.id)!.revision).toBe(1);
    state.create.mockRejectedValueOnce(new Error('Insert failed'));
    expect((await create()).status).toBe(500); expect(state.files.size).toBe(1);
  });
  it('propagates download storage failures without exposing a URL', async () => {
    const { body } = await create();
    state.read.mockRejectedValueOnce(new ApiError(503, 'STORAGE_UNAVAILABLE', 'Unavailable'));
    expect((await get(`/resources/${body.id}/file`)).status).toBe(503);
  });
});

describe('Immutable rental email snapshots', () => {
  it('filters active resources by stage and preserves bytes/filename after replacement and deactivation', async () => {
    const original = await create();
    await create(metadata({ envios: ['entrega'] }), PDF, 'entrega.pdf');
    await create(metadata({ activo: false }), PDF, 'inactivo.pdf');
    const snapshots = await snapshotRentalResources('confirmacion', tx);
    expect(snapshots).toHaveLength(1); expect(snapshots[0].filename).toBe('manual.pdf');
    expect(state.findAll).toHaveBeenCalledWith(expect.objectContaining({ transaction: tx, lock: Transaction.LOCK.SHARE }));
    const changed = await update(original.body.id, 1, metadata({ activo: false, nombre: 'Actualizado' }))
      .attach('file', Buffer.from('%PDF-1.7\nreplacement bytes'), 'replacement.pdf');
    expect(changed.status).toBe(200); expect(changed.body.filename).toBe('replacement.pdf');
    expect(await snapshotRentalResources('confirmacion', tx)).toEqual([]);
    expect(await loadRentalResourceAttachments(snapshots)).toEqual([{ filename: 'manual.pdf', content: PDF, contentType: 'application/pdf' }]);
    expect(state.files.has(snapshots[0].storageKey)).toBe(true); expect(state.remove).not.toHaveBeenCalled();
  });
  it('supports both stages and an empty snapshot without reading current database rows', async () => {
    await create(metadata({ envios: ['confirmacion', 'entrega'] }));
    const confirm = await snapshotRentalResources('confirmacion', tx);
    expect(await snapshotRentalResources('entrega', tx)).toEqual(confirm);
    state.findAll.mockClear(); state.find.mockClear();
    expect(await loadRentalResourceAttachments([])).toEqual([]);
    await loadRentalResourceAttachments(confirm);
    expect(state.find).not.toHaveBeenCalled(); expect(state.findAll).not.toHaveBeenCalled();
  });
  it('rejects private-document references and changed MIME signatures', async () => {
    await expect(loadRentalResourceAttachments([{ storageKey: 'rental-documents/client/passport.pdf', filename: 'id.pdf', mimeType: 'application/pdf' }])).rejects.toMatchObject({ statusCode: 400 });
    expect(state.read).not.toHaveBeenCalled();
    await create(); const snapshots = await snapshotRentalResources('confirmacion', tx);
    await expect(loadRentalResourceAttachments([{ ...snapshots[0], mimeType: 'image/png' }])).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('Transactional per-stage mail budget', () => {
  it('allows exactly 16 MiB, rejects larger active totals with 422 before writing, and counts stages separately', async () => {
    expect((await create(metadata(), sizedPdf(8 * MiB))).status).toBe(201);
    expect((await create(metadata(), sizedPdf(8 * MiB))).status).toBe(201);
    state.put.mockClear();
    const rejected = await create();
    expect(rejected.status).toBe(422); expect(rejected.body.error.code).toBe('RENTAL_RESOURCE_BUDGET_EXCEEDED');
    expect(rejected.body.error.message).toMatch(/16 MiB.*2 MiB/); expect(state.put).not.toHaveBeenCalled();
    expect((await create(metadata({ envios: ['entrega'] }), sizedPdf(8 * MiB))).status).toBe(201);
    expect((await create(metadata({ activo: false }), sizedPdf(8 * MiB))).status).toBe(201);
    expect(state.configFind).toHaveBeenCalledWith(1, { transaction: tx, lock: Transaction.LOCK.UPDATE });
  });
  it('excludes the current file on replacement and rejects activation, stage changes, or oversized replacement totals', async () => {
    const first = await create(metadata(), sizedPdf(8 * MiB));
    await create(metadata(), sizedPdf(8 * MiB));
    const inactive = await create(metadata({ activo: false }));
    expect((await update(inactive.body.id, 1)).status).toBe(422);
    expect((await update(first.body.id, 1).attach('file', sizedPdf(8 * MiB), 'same-size.pdf')).status).toBe(200);
    expect((await update(first.body.id, 2).attach('file', sizedPdf(8 * MiB + 1), 'larger.pdf')).status).toBe(422);
    const delivery = await create(metadata({ envios: ['entrega'] }));
    expect((await update(delivery.body.id, 1, metadata({ envios: ['confirmacion', 'entrega'] }))).status).toBe(422);
    expect((await update(first.body.id, 2, metadata({ activo: false }))).status).toBe(200);
    expect((await update(inactive.body.id, 1)).status).toBe(200);
  });
  it('uses the serialized singleton gate so concurrent creates cannot overfill a stage', async () => {
    const responses = await Promise.all([create(metadata(), sizedPdf(9 * MiB)), create(metadata(), sizedPdf(9 * MiB))]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 422]);
    expect(state.rows.size).toBe(1); expect(state.files.size).toBe(1);
    expect(state.configFind.mock.calls.every(([, options]) => options.lock === Transaction.LOCK.UPDATE)).toBe(true);
  });
});

describe('Branded educational samples', () => {
  it('creates four inactive real PDFs idempotently and preserves subsequent edits/activation', async () => {
    const first = await sample(); expect(first.status).toBe(201);
    expect(first.body.items).toHaveLength(4);
    expect(first.body.items.map((item: ResourceRow) => item.categoria)).toEqual(['manual', 'seguro', 'emergencia', 'contactos']);
    for (const item of first.body.items as ResourceRow[]) {
      expect(item).toMatchObject({ activo: false, envios: [], revision: 1 }); expect(item.nombre).toMatch(/^Ejemplo/);
      const bytes = state.files.get(state.rows.get(item.id)!.storageKey)!;
      expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
    }
    expect(state.branding).toHaveBeenCalledTimes(1);
    const id = first.body.items[0].id;
    expect((await update(id, 1, metadata({ nombre: 'Manual aprobado' }))).status).toBe(200);
    const second = await sample();
    expect(second.body.items).toHaveLength(4); expect(state.files.size).toBe(4);
    expect(second.body.items[0]).toMatchObject({ nombre: 'Manual aprobado', activo: true, revision: 2 });
    expect(state.branding).toHaveBeenCalledTimes(1);
  });
  it('serializes simultaneous sample requests and cleans all new files when generation storage fails', async () => {
    const results = await Promise.all([sample(), sample()]);
    expect(results.every((response) => response.status === 201)).toBe(true); expect(state.rows.size).toBe(4);
    state.rows.clear(); state.files.clear(); state.remove.mockClear();
    state.put.mockImplementationOnce(async (key: string, bytes: Buffer) => { state.files.set(key, bytes); })
      .mockImplementationOnce(async (key: string, bytes: Buffer) => {
        state.files.set(key, bytes); throw new ApiError(503, 'STORAGE_UNAVAILABLE', 'Unavailable');
      });
    expect((await sample()).status).toBe(503); expect(state.rows.size).toBe(0); expect(state.files.size).toBe(0);
    expect(state.remove).toHaveBeenCalledTimes(2);
  });
});
