import 'reflect-metadata';

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import cookieParser from 'cookie-parser';
import express from 'express';
import { PDFDocument } from 'pdf-lib';
import { Transaction } from 'sequelize';
import sharp from 'sharp';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { errorHandler } from '../../middlewares/error-handler.js';
import { buildRentalActPdf } from '../../services/rental-act-pdf.service.js';
import { assertRentalActRevision, assertRentalActSigned, finalizeRentalActForBooking } from '../../services/rental-act.service.js';
import { hashRentalSignedSnapshot } from '../../services/rental-signature.service.js';
import { signAccessToken } from '../../utils/jwt.js';
import { rentalRouter } from '../rental.routes.js';

import type { RentalBooking } from '../../models/Rental.js';
import type { RentalActDetail, RentalActFields, RentalActSnapshot, RentalActStage, RentalActWrite, RentalBookingDetails, RentalContractFields } from '@unithor/shared';

interface BookingData {
  id: number; createdAt: Date; detalle: RentalBookingDetails; patente: string; retiroAt: Date; devolucionAt: Date;
  entregadoAt: Date | null; devueltoAt: Date | null; canceladoAt: Date | null; cierreDevolucion: { recargo: number; notas: string } | null;
  noShowAt?: Date | null; depositoConfirmadoAt?: Date | null;
}
interface ActData {
  reservationId: number; stage: RentalActStage; revision: number; estado: 'pendiente' | 'confirmada'; campos: RentalActFields;
  expectedPhotoSlots: number[]; snapshot: RentalActSnapshot | null; confirmedAt: Date | null; confirmedBy: number | null; updatedBy: number | null;
  signedAt: Date | null; signerName: string | null; signatureStorageKey: string | null; signatureSha256: string | null;
}
interface PhotoData {
  reservationId: number; stage: RentalActStage; slot: number; revision: number; storageKey: string; mimeType: string; sizeBytes: number; uploadedBy: number;
}
type ActRow = ActData & { update: (patch: Partial<ActData>) => Promise<ActRow> };
type PhotoRow = PhotoData & { update: (patch: Partial<PhotoData>) => Promise<PhotoRow>; destroy: () => Promise<void> };
const state = vi.hoisted(() => ({
  acts: new Map<string, ActRow>(), photos: new Map<string, PhotoRow>(), files: new Map<string, Buffer>(),
  booking: null as BookingData | null, contract: null as { campos: RentalContractFields } | null,
  transaction: vi.fn(), bookingFind: vi.fn(), actFind: vi.fn(), actCreate: vi.fn(), photoOne: vi.fn(), photoAll: vi.fn(), photoCreate: vi.fn(),
  contractFind: vi.fn(), permission: vi.fn(), user: vi.fn(), branding: vi.fn(), store: vi.fn(), remove: vi.fn(), read: vi.fn(), confirm: vi.fn(),
  operations: [] as string[], tail: Promise.resolve(), failUpdate: false, inTransaction: false,
}));
vi.mock('../../config/database.js', () => ({ sequelize: { transaction: state.transaction } }));
vi.mock('../../config/env.js', () => ({ env: {
  NODE_ENV: 'test', LOG_LEVEL: 'silent', MAX_INSPECTION_PHOTO_SIZE_MB: 1,
  JWT_ACCESS_SECRET: 'isolated-rental-acts-secret-32-characters', JWT_ACCESS_EXPIRES: '15m',
} }));
vi.mock('../../models/Rental.js', () => ({ RentalBooking: { findByPk: state.bookingFind } }));
vi.mock('../../models/RentalAct.js', () => ({
  RentalAct: { findOne: state.actFind, create: state.actCreate },
  RentalActPhoto: { findOne: state.photoOne, findAll: state.photoAll, create: state.photoCreate },
}));
vi.mock('../../models/RentalContract.js', () => ({ RentalContract: { findByPk: state.contractFind } }));
vi.mock('../../models/User.js', () => ({ User: { findOne: state.user } }));
vi.mock('../../models/Role.js', () => ({ Role: class {} }));
vi.mock('../../services/permission.service.js', () => ({ hasPermission: state.permission }));
vi.mock('../../services/rental.service.js', () => ({ confirmRentalAct: state.confirm }));
vi.mock('../../services/file-storage.service.js', () => ({ storeFile: state.store, removeStoredFile: state.remove, readStoredFile: state.read }));
vi.mock('../../services/reports/report-branding.js', () => ({ getReportBranding: state.branding }));
vi.mock('../../services/rental-pdf.service.js', () => ({ buildRentalPdf: vi.fn() }));
vi.mock('../rental-configuration.routes.js', async () => ({ rentalConfigurationRouter: (await import('express')).Router() }));
vi.mock('../rental-contract.routes.js', async () => ({ rentalContractRouter: (await import('express')).Router() }));
vi.mock('../rental-contract-finance.routes.js', async () => ({ rentalContractFinanceRouter: (await import('express')).Router() }));
vi.mock('../rental-direct-contract.routes.js', async () => ({ rentalDirectContractRouter: (await import('express')).Router() }));
vi.mock('../rental-quotation.routes.js', async () => ({ rentalQuotationRouter: (await import('express')).Router() }));

const app = express(); app.use(express.json(), cookieParser()); app.use('/rentals', rentalRouter); app.use(errorHandler);
const base = '/rentals/reservations/1/acts';
const as = (call: request.Test, actor = 1) => call.set('Cookie', `access_token=${signAccessToken({ sub: actor, role: 'tester' })}`);
const get = (stage: RentalActStage = 'entrega', actor = 1) => as(request(app).get(`${base}/${stage}`), actor);
const save = (data: RentalActWrite, stage: RentalActStage = 'entrega') => as(request(app).put(`${base}/${stage}`)).send(data);
const input = (act: RentalActDetail, patch: Partial<RentalActWrite> = {}): RentalActWrite => ({
  revision: act.revision, campos: act.campos, expectedPhotoSlots: act.expectedPhotoSlots, ...patch,
});
const upload = (slot: number, revision: number, bytes: Buffer, mime = 'image/png', stage: RentalActStage = 'entrega') =>
  as(request(app).put(`${base}/${stage}/photos/${slot}`)).field('revision', String(revision)).attach('file', bytes, { filename: 'vehicle.png', contentType: mime });
const signatureImage = async () => `data:image/png;base64,${(await sharp(Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="90"><rect width="240" height="90" fill="white"/><path d="M20 70 Q45 10 60 50 T120 40 L160 65 L210 20" fill="none" stroke="#152239" stroke-width="4"/></svg>',
)).png().toBuffer()).toString('base64')}`;
const sign = (revision: number, firma: string, stage: RentalActStage = 'entrega', nombre = ' Cliente ') =>
  as(request(app).post(`${base}/${stage}/signature`)).send({ revision, firma, nombre });
const signCurrent = async (stage: RentalActStage = 'entrega') => {
  const response = await sign((await get(stage)).body.revision, await signatureImage(), stage);
  expect(response.status).toBe(200);
  return response;
};
const key = ({ reservationId, stage }: { reservationId: number; stage: RentalActStage }) => `${reservationId}/${stage}`;
const photoKey = (data: PhotoData) => `${key(data)}/${data.slot}`;
const actRow = (data: ActData): ActRow => ({ ...data, async update(patch) {
  if (state.failUpdate) throw new Error('DB_WRITE_FAILED');
  Object.assign(this, patch); return this;
} });
const photoRow = (data: PhotoData): PhotoRow => ({ ...data, async update(patch) { Object.assign(this, patch); return this; },
  async destroy() { state.photos.delete(photoKey(this)); },
});
const copyAct = (row: ActRow) => { const { update: _update, ...data } = row; return actRow(structuredClone(data)); };
const copyPhoto = (row: PhotoRow) => { const { update: _update, destroy: _destroy, ...data } = row; return photoRow(structuredClone(data)); };
const tx = { LOCK: Transaction.LOCK } as Transaction;
const transact = (callback: (transaction: Transaction) => Promise<unknown>) => state.transaction(callback);
const seal = (stage: RentalActStage = 'entrega', actor: number | null = 1) => transact(async (transaction) => {
  if (stage === 'entrega') state.booking!.entregadoAt = new Date('2026-12-06T14:03:00Z');
  else { state.booking!.devueltoAt = new Date('2026-12-08T17:00:00Z'); state.booking!.cierreDevolucion = { recargo: 25000, notas: 'Atraso registrado' }; }
  return finalizeRentalActForBooking(state.booking as unknown as RentalBooking, stage, actor, transaction);
}) as Promise<RentalActDetail>;

beforeEach(() => {
  vi.clearAllMocks(); state.acts.clear(); state.photos.clear(); state.files.clear(); state.operations = [];
  state.tail = Promise.resolve(); state.failUpdate = false; state.inTransaction = false; state.contract = null;
  state.booking = {
    id: 1, patente: 'ACTA-01', createdAt: new Date('2026-12-01T12:00:00Z'), retiroAt: new Date('2026-12-06T14:00:00Z'),
    devolucionAt: new Date('2026-12-08T14:00:00Z'), entregadoAt: null, devueltoAt: null, canceladoAt: null, cierreDevolucion: null,
    detalle: { nombre: 'Cliente original', rut: '123', email: 'cliente@example.com', telefono: '123', patente: 'ACTA-01', vehiculo: 'Toyota Hilux',
      tipoVehiculo: 'Pickup', lugarRetiro: 'Central', lugarDevolucion: 'Central', precioDiario: 50000, dias: 2, total: 105000,
      cargos: { extra: 5000 }, notas: 'Observación inicial', adicionales: [
        { conceptoId: 'silla', nombre: 'Silla infantil', cantidad: 2, categoria: 'extra', cobro: 'unico', precioUnitario: 0, total: 0 },
      ] },
  };
  state.transaction.mockImplementation((callback: (transaction: Transaction) => Promise<unknown>) => {
    const run = state.tail.then(async () => {
      const acts = new Map([...state.acts].map(([id, row]) => [id, copyAct(row)]));
      const photos = new Map([...state.photos].map(([id, row]) => [id, copyPhoto(row)]));
      const booking = structuredClone(state.booking);
      state.inTransaction = true;
      try { const result = await callback(tx); state.inTransaction = false; state.operations.push('commit'); return result; }
      catch (error: unknown) {
        state.acts = acts; state.photos = photos; state.booking = booking; state.inTransaction = false; state.operations.push('rollback'); throw error;
      }
    });
    state.tail = run.then(() => undefined, () => undefined); return run;
  });
  state.bookingFind.mockImplementation(async (id: number, options?: { lock?: unknown }) => {
    if (options?.lock) state.operations.push('booking-lock'); return id === state.booking?.id ? state.booking : null;
  });
  state.actFind.mockImplementation(async (options: { where: { reservationId: number; stage: RentalActStage }; lock?: unknown }) => {
    if (options.lock) state.operations.push('act-lock'); return state.acts.get(key(options.where)) ?? null;
  });
  state.actCreate.mockImplementation(async (data: ActData) => { const row = actRow(data); state.acts.set(key(row), row); return row; });
  state.photoOne.mockImplementation(async ({ where }: { where: PhotoData }) => state.photos.get(photoKey(where)) ?? null);
  state.photoAll.mockImplementation(async ({ where }: { where: { reservationId: number; stage: RentalActStage } }) =>
    [...state.photos.values()].filter((row) => key(row) === key(where)).sort((a, b) => a.slot - b.slot));
  state.photoCreate.mockImplementation(async (data: PhotoData) => { const row = photoRow(data); state.photos.set(photoKey(row), row); return row; });
  state.contractFind.mockImplementation(async () => state.contract);
  state.user.mockImplementation(async ({ where }: { where: { id: number } }) => ({ id: where.id, nombre: 'QA', email: 'qa@example.com', role: { nombre: 'tester' } }));
  state.permission.mockImplementation(async (actor: number, _module: string, action: string) => actor === 1 || (actor === 2 && action === 'read') || (actor === 3 && action !== 'export'));
  state.branding.mockResolvedValue({ companyName: 'UNITHOR QA', rut: '76.123.456-7', address: 'Central 123', contact: 'contacto@example.com | +56 123', logoPng: null });
  state.store.mockImplementation(async (storageKey: string, bytes: Buffer) => { state.files.set(storageKey, bytes); });
  state.remove.mockImplementation(async (storageKey: string) => { expect(state.inTransaction).toBe(false); state.files.delete(storageKey); state.operations.push('remove'); });
  state.read.mockImplementation(async (storageKey: string) => { const bytes = state.files.get(storageKey); if (!bytes) throw new Error('Missing file'); return bytes; });
  state.confirm.mockResolvedValue({ id: 1, estado: 'activo' });
});

describe('Rental acts: isolated routes and persistence', () => {
  it('inherits authentication/read and restricts update/export without exposing storage keys', async () => {
    expect((await request(app).get(`${base}/entrega`)).status).toBe(401);
    expect((await get('entrega', 4)).status).toBe(403);
    const act = (await get('entrega', 2)).body as RentalActDetail;
    expect((await as(request(app).put(`${base}/entrega`), 2).send(input(act))).status).toBe(403);
    expect((await as(request(app).post(`${base}/entrega/confirm`), 2).send({ revision: 0 })).status).toBe(403);
    expect((await as(request(app).get(`${base}/entrega/pdf`), 3)).status).toBe(403);
    expect((await as(request(app).get(`${base}/entrega/photos/1`), 4)).status).toBe(403);
    expect(JSON.stringify(act)).not.toMatch(/storageKey|uploadedBy|licencia|ultimosCuatro/);
  });

  it('prefills contract fields, selected extras and legacy extra without creating rows or requiring a deposit', async () => {
    state.contract = { campos: { nombre: 'Nombre contrato', kilometrajeSalida: 1234, combustibleSalida: '3/4' } as RentalContractFields };
    const response = await get(); expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ revision: 0, estado: 'pendiente', snapshot: null, expectedPhotoSlots: [], maxPhotos: 9, maxFileSizeMb: 1,
      campos: { kilometraje: 1234, combustible: '3/4', recibidoPor: 'Nombre contrato', extras: [
        { id: 'silla', nombre: 'Silla infantil', cantidad: 2, estado: 'entregado' }, { id: 'extra', cantidad: 1, estado: 'entregado' },
      ] } });
    expect(state.acts.size).toBe(0);
    const written = await save(input(response.body)); expect(written.status).toBe(200); expect(written.body.revision).toBe(1);
    expect(state.booking?.entregadoAt).toBeNull();
  });

  it('rejects malformed manifests, stage states, duplicates, invalid paths and unexpected body properties', async () => {
    const act = (await get()).body as RentalActDetail;
    for (const slots of [[1, 1], [0], [10], Array.from({ length: 10 }, (_, i) => i + 1)]) {
      expect((await save(input(act, { expectedPhotoSlots: slots }))).status).toBe(400);
    }
    expect((await save(input(act, { campos: { ...act.campos, extras: [...act.campos.extras, act.campos.extras[0]] } }))).status).toBe(400);
    expect((await save(input(act, { campos: { ...act.campos, extras: [{ ...act.campos.extras[0], estado: 'devuelto' }] } }))).status).toBe(422);
    expect((await as(request(app).put(`${base}/entrega`)).send({ ...input(act), snapshot: {} })).status).toBe(400);
    expect((await as(request(app).get(`${base}/invalid`))).status).toBe(400);
    expect((await as(request(app).get(`${base}/entrega/photos/10`))).status).toBe(400);
  });

  it('serializes concurrent saves and compares the parent act revision under booking then act locks', async () => {
    const act = (await get()).body as RentalActDetail; state.operations = [];
    const replies = await Promise.all([save(input(act)), save(input(act))]);
    expect(replies.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(replies.find((r) => r.status === 409)?.body.error.code).toBe('RENTAL_ACT_REVISION');
    expect(state.operations.slice(0, 2)).toEqual(['booking-lock', 'act-lock']); expect(state.acts.get('1/entrega')?.revision).toBe(1);
  });

  it('retains all nine planned slots across sequential uploads and blocks finalization until complete', async () => {
    const bytes = await sharp({ create: { width: 40, height: 80, channels: 3, background: '#223355' } }).png().toBuffer();
    const slots = Array.from({ length: 9 }, (_, i) => i + 1);
    let act = (await save(input((await get()).body, { expectedPhotoSlots: slots }))).body as RentalActDetail;
    const rejected = await upload(1, 0, bytes); expect(rejected.status).toBe(409); expect(state.files.size).toBe(0);
    act = (await upload(1, act.revision, bytes)).body as RentalActDetail;
    expect(act).toMatchObject({ revision: 2, expectedPhotoSlots: slots, fotos: [{ slot: 1, revision: 2, mimeType: 'image/webp' }] });
    await expect(seal()).rejects.toMatchObject({ statusCode: 422, code: 'RENTAL_ACT_PHOTOS_PENDING' });
    expect(state.booking?.entregadoAt).toBeNull(); expect((await get()).body.revision).toBe(2);
    for (let slot = 2; slot <= 9; slot++) { const response = await upload(slot, act.revision, bytes); expect(response.status).toBe(200); act = response.body; }
    await signCurrent();
    const sealed = await seal(); expect(sealed.estado).toBe('confirmada'); expect(sealed.fotos).toHaveLength(9); expect(sealed.revision).toBe(11);
  });

  it('sniffs real bytes, limits size/pixels, normalizes supported formats to <=1600 WebP and cleans failed writes', async () => {
    const act = (await save(input((await get()).body, { expectedPhotoSlots: [1] }))).body as RentalActDetail;
    expect((await upload(1, act.revision, Buffer.from('not a photo'))).status).toBe(400);
    expect((await upload(1, act.revision, Buffer.alloc(1024 * 1024 + 1))).status).toBe(400);
    const large = await sharp({ create: { width: 6001, height: 6000, channels: 3, background: '#123456' } }).png().toBuffer();
    expect((await upload(1, act.revision, large)).status).toBe(400);
    const photo = await sharp({ create: { width: 2000, height: 1000, channels: 3, background: '#123456' } }).png().toBuffer();
    expect((await upload(1, act.revision, photo, 'image/jpeg')).status).toBe(400);
    state.failUpdate = true; expect((await upload(1, act.revision, photo)).status).toBe(500); expect(state.files.size).toBe(0); expect(state.photos.size).toBe(0);
    state.failUpdate = false;
    let revision = act.revision;
    for (const format of ['jpeg', 'png', 'webp'] as const) {
      const image = await sharp(photo)[format]().toBuffer();
      const response = await upload(1, revision, image, `image/${format}`); expect(response.status).toBe(200); revision = response.body.revision;
      const stored = [...state.files.values()][0]; const metadata = await sharp(stored).metadata();
      expect(metadata).toMatchObject({ format: 'webp', width: 1600, height: 800 }); expect(state.files.size).toBe(1);
    }
  });

  it('deletes uploaded or failed planned slots only in draft, with cleanup after commit', async () => {
    const bytes = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#123456' } }).png().toBuffer();
    let act = (await save(input((await get()).body, { expectedPhotoSlots: [1, 2] }))).body as RentalActDetail;
    act = (await upload(1, act.revision, bytes)).body;
    const response = await as(request(app).get(`${base}/entrega/photos/1`)); expect(response.status).toBe(200);
    expect(response.headers).toMatchObject({ 'content-type': 'image/webp', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
    act = (await as(request(app).delete(`${base}/entrega/photos/2`)).send({ revision: act.revision })).body;
    expect(act.expectedPhotoSlots).toEqual([1]);
    act = (await save(input(act, { expectedPhotoSlots: [] }))).body;
    expect(act.fotos).toEqual([]); expect(state.files.size).toBe(0);
    expect(state.operations.at(-2)).toBe('commit'); expect(state.operations.at(-1)).toBe('remove');
  });

  it('freezes the signed fields, contract snapshot and photos, is idempotent, and rejects even stale writes after confirmation', async () => {
    Object.assign(state.booking!.detalle, { categoriaRentacar: 'pickup-28', categoriaRentacarNombre: 'PICKUP 2.8' });
    state.contract = { campos: { nombre: 'Contrato final', rut: 'RUT FINAL', email: 'final@example.com', telefono: '987', kilometrajeSalida: null } as RentalContractFields };
    let act = (await get()).body as RentalActDetail;
    act = (await save(input(act, { campos: { ...act.campos, fecha: '2025-01-01T00:00:00.000Z' } }))).body;
    await signCurrent();
    const confirmed = await seal(); expect(confirmed.campos.fecha).toBe('2025-01-01T00:00:00.000Z');
    expect(confirmed.snapshot).toMatchObject({ cliente: 'Contrato final', email: 'final@example.com', totalFinal: 105000,
      categoriaRentacar: 'pickup-28', categoriaRentacarNombre: 'PICKUP 2.8' });
    state.contract.campos.nombre = 'Modificado después'; state.booking!.detalle.total = 999;
    state.booking!.detalle.categoriaRentacarNombre = 'Categoría posterior';
    expect(await seal()).toEqual(confirmed);
    expect((await save(input(act))).body.error.code).toBe('RENTAL_ACT_CONFIRMED');
    const bytes = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#123456' } }).png().toBuffer();
    expect((await upload(1, 0, bytes)).body.error.code).toBe('RENTAL_ACT_CONFIRMED');
    expect((await as(request(app).delete(`${base}/entrega/photos/1`)).send({ revision: 0 })).body.error.code).toBe('RENTAL_ACT_CONFIRMED');
    expect((await sign(confirmed.revision, await signatureImage())).body.error.code).toBe('RENTAL_ACT_CONFIRMED');
  });

  it('keeps the original signature binding while freezing category metadata, including after confirmation', async () => {
    Object.assign(state.booking!.detalle, { categoriaRentacar: 'pickup-28', categoriaRentacarNombre: 'PICKUP 2.8' });
    await save(input((await get()).body as RentalActDetail));
    await signCurrent();
    const row = state.acts.get('1/entrega')!;
    const originalBinding = hashRentalSignedSnapshot({
      reservationId: 1, stage: 'entrega', header: {
        codigo: 'RAC-26-1', patente: 'ACTA-01', vehiculo: 'Toyota Hilux', cliente: 'Cliente original',
        rut: '123', email: 'cliente@example.com', telefono: '123', retiroAt: '2026-12-06T14:00:00.000Z',
        devolucionAt: '2026-12-08T14:00:00.000Z', precioDiario: 50000, total: 105000,
      }, campos: row.campos, expectedPhotoSlots: [], fotos: [],
    });
    expect(row.signatureStorageKey).toContain(`/signatures/${row.revision}/${originalBinding}/`);
    await expect(transact((transaction) => assertRentalActSigned(1, 'entrega', transaction))).resolves.toBeUndefined();
    const confirmed = await seal();
    expect(confirmed.snapshot).toMatchObject({ categoriaRentacar: 'pickup-28', categoriaRentacarNombre: 'PICKUP 2.8' });
    await expect(transact((transaction) => assertRentalActSigned(1, 'entrega', transaction))).resolves.toBeUndefined();
  });

  it('allows historical delivery preparation without repeating the actual delivery and rejects premature return/cancelled writes', async () => {
    const act = (await get()).body as RentalActDetail;
    expect((await save(input(act), 'devolucion')).status).toBe(409);
    state.booking!.canceladoAt = new Date(); expect((await save(input(act))).status).toBe(409);
    state.booking!.canceladoAt = null; state.booking!.entregadoAt = new Date();
    expect((await get()).body).toMatchObject({ estado: 'pendiente', revision: 0 });
    await expect(transact((transaction) => assertRentalActRevision(1, 'entrega', 0, transaction))).rejects.toMatchObject({ code: 'RENTAL_ACT_LIFECYCLE' });
    expect((await save(input(act))).status).toBe(200);
    state.booking!.devueltoAt = new Date();
    await expect(transact((transaction) => assertRentalActRevision(1, 'devolucion', 0, transaction))).rejects.toMatchObject({ code: 'RENTAL_ACT_LIFECYCLE' });
  });

  it('prefills return extras as devuelto, preserves immutable delivered identity/quantity, allows additions and validates nullable km', async () => {
    const delivery = (await get()).body as RentalActDetail;
    expect((await save(input(delivery, { campos: { ...delivery.campos, kilometraje: 2000 } }))).status).toBe(200);
    await signCurrent();
    await seal();
    const act = (await get('devolucion')).body as RentalActDetail;
    expect(act.campos.extras.map(({ estado }) => estado)).toEqual(['devuelto', 'devuelto']); expect(act.campos.kilometraje).toBeNull();
    for (const extras of [act.campos.extras.slice(1), [{ ...act.campos.extras[0], nombre: 'Changed' }, act.campos.extras[1]], [{ ...act.campos.extras[0], cantidad: 1 }, act.campos.extras[1]]]) {
      expect((await save(input(act, { campos: { ...act.campos, extras } }), 'devolucion')).body.error.code).toBe('RENTAL_ACT_EXTRAS');
    }
    expect((await save(input(act, { campos: { ...act.campos, kilometraje: 1999 } }), 'devolucion')).body.error.code).toBe('RENTAL_ACT_KILOMETRAJE');
    const saved = await save(input(act, { campos: { ...act.campos, kilometraje: null, extras: [...act.campos.extras, { id: 'llave', nombre: 'Llave', cantidad: 1, estado: 'observado', notas: 'Agregada' }] } }), 'devolucion');
    expect(saved.status).toBe(200);
    await signCurrent('devolucion');
    const sealed = await seal('devolucion'); expect(sealed.snapshot).toMatchObject({ total: 105000, recargo: 25000, totalFinal: 130000 });
  });

  it('uses saved contract km for legacy return when there was no delivery act', async () => {
    state.booking!.entregadoAt = new Date();
    state.contract = { campos: { kilometrajeSalida: 3000 } as RentalContractFields };
    const act = (await get('devolucion')).body as RentalActDetail;
    expect((await save(input(act, { campos: { ...act.campos, kilometraje: 2999 } }), 'devolucion')).status).toBe(422);
    expect((await save(input(act), 'devolucion')).status).toBe(200);
    await signCurrent('devolucion');
    expect((await seal('devolucion', null)).confirmedBy).toBeNull();
  });

  it('delegates confirmation to main using the expected revision and actor', async () => {
    const response = await as(request(app).post(`${base}/entrega/confirm`)).send({ revision: 4 });
    expect(response.status).toBe(200); expect(state.confirm).toHaveBeenCalledWith(1, 'entrega', 4, 1);
  });

  it('requires a saved complete act and a visible PNG, never manufacturing a signature', async () => {
    const png = await signatureImage();
    expect((await sign(0, png)).body.error.code).toBe('RENTAL_ACT_SAVE_REQUIRED');
    expect(state.files.size).toBe(0);
    let act = (await save(input((await get()).body, { expectedPhotoSlots: [1] }))).body as RentalActDetail;
    expect((await sign(act.revision, png)).body.error.code).toBe('RENTAL_ACT_PHOTOS_PENDING');
    expect(state.files.size).toBe(0);
    act = (await save(input(act, { expectedPhotoSlots: [] }))).body;
    for (const background of ['#ffffff', '#000000', { r: 0, g: 0, b: 0, alpha: 0 }]) {
      const blank = await sharp({ create: { width: 240, height: 90, channels: 4, background } }).png().toBuffer();
      const response = await sign(act.revision, `data:image/png;base64,${blank.toString('base64')}`);
      expect(response.status).toBe(400); expect(response.body.error.code).toBe('RENTAL_SIGNATURE_INVALID');
    }
    expect((await sign(act.revision, 'data:image/jpeg;base64,AAAA')).status).toBe(400);
    expect((await sign(act.revision, png, 'entrega', ' ')).status).toBe(400);
    expect(state.files.size).toBe(0); expect((await get()).body).not.toHaveProperty('firma');
  });

  it.each(['returned', 'cancelled', 'no-show', 'expired'])('forbids preparation after %s while leaving unsigned drafts editable otherwise', async (stateName) => {
    const act = (await save(input((await get()).body))).body as RentalActDetail;
    if (stateName === 'returned') state.booking!.devueltoAt = new Date();
    if (stateName === 'cancelled') state.booking!.canceladoAt = new Date();
    if (stateName === 'no-show') state.booking!.noShowAt = new Date();
    if (stateName === 'expired') { state.booking!.retiroAt = new Date('2000-01-01T00:00:00Z'); state.booking!.depositoConfirmadoAt = new Date('2000-01-01T00:00:00Z'); }
    expect((await save(input(act))).body.error.code).toBe('RENTAL_ACT_LIFECYCLE');
    expect((await sign(act.revision, await signatureImage())).body.error.code).toBe('RENTAL_ACT_LIFECYCLE');
    const bytes = await sharp({ create: { width: 30, height: 20, channels: 3, background: '#223355' } }).png().toBuffer();
    expect((await upload(1, act.revision, bytes)).body.error.code).toBe('RENTAL_ACT_LIFECYCLE');
    expect((await as(request(app).delete(`${base}/entrega/photos/1`)).send({ revision: act.revision })).body.error.code).toBe('RENTAL_ACT_LIFECYCLE');
    expect(state.files.size).toBe(0);
  });

  it('signs before the clock with no contract or deposit, protects reads and binds the returned revision', async () => {
    state.booking!.retiroAt = new Date('2099-01-01T00:00:00Z');
    const act = (await save(input((await get()).body))).body as RentalActDetail;
    const signature = await signatureImage();
    expect((await as(request(app).post(`${base}/entrega/signature`), 2).send({ revision: act.revision, firma: signature, nombre: 'Cliente' })).status).toBe(403);
    const signed = await sign(act.revision, signature);
    expect(signed.status).toBe(200); expect(signed.body).toMatchObject({ revision: act.revision + 1, estado: 'pendiente', firma: { nombre: 'Cliente', sha256: expect.stringMatching(/^[a-f0-9]{64}$/) } });
    expect(signed.body.campos).toEqual(act.campos); expect(signed.body.fotos).toEqual(act.fotos);
    expect(JSON.stringify(signed.body)).not.toContain('signatureStorageKey');
    expect(state.store).toHaveBeenLastCalledWith(expect.stringMatching(/^rental-acts\/1\/entrega\/signatures\/2\/[a-f0-9]{64}\/.+\.png$/), expect.any(Buffer), 'image/png');
    expect(state.booking!.entregadoAt).toBeNull(); expect(state.contract).toBeNull();
    expect((await request(app).get(`${base}/entrega/signature`)).status).toBe(401);
    expect((await as(request(app).get(`${base}/entrega/signature`), 4)).status).toBe(403);
    const read = await as(request(app).get(`${base}/entrega/signature`), 2);
    expect(read.status).toBe(200); expect(read.headers).toMatchObject({ 'content-type': 'image/png', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
    expect(read.body).toEqual([...state.files.values()][0]);
    await expect(transact((tx) => assertRentalActRevision(1, 'entrega', act.revision, tx))).rejects.toMatchObject({ code: 'RENTAL_ACT_REVISION' });
    await expect(transact((tx) => assertRentalActSigned(1, 'entrega', tx))).resolves.toBeUndefined();
    const persisted = state.acts.get('1/entrega')!;
    state.files.set(persisted.signatureStorageKey!, Buffer.from('tampered'));
    await expect(transact((tx) => assertRentalActSigned(1, 'entrega', tx))).rejects.toMatchObject({ code: 'RENTAL_ACT_SIGNATURE_INVALID' });
    expect((await as(request(app).get(`${base}/entrega/signature`))).status).toBe(409);
  });

  it('cleans losing concurrent signatures and failed commits while keeping the winning signed revision', async () => {
    const act = (await save(input((await get()).body))).body as RentalActDetail;
    const png = await signatureImage();
    const replies = await Promise.all([sign(act.revision, png), sign(act.revision, png)]);
    expect(replies.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(state.files.size).toBe(1);
    const winner = (await get()).body as RentalActDetail;
    state.failUpdate = true;
    expect((await sign(winner.revision, png)).status).toBe(500);
    expect(state.files.size).toBe(1); expect((await get()).body).toEqual(winner);
    state.failUpdate = false;
    expect((await sign(winner.revision, png)).status).toBe(200); expect(state.files.size).toBe(1);
  });

  it.each(['client', 'dates', 'vehicle', 'price', 'contract-client', 'fields', 'photo'])('rejects stale signed preparation if %s changes outside act revision', async (changed) => {
    let act = (await save(input((await get()).body))).body as RentalActDetail;
    act = (await signCurrent()).body;
    if (changed === 'client') state.booking!.detalle.nombre = 'Otro cliente';
    if (changed === 'dates') state.booking!.devolucionAt = new Date('2026-12-20T14:00:00Z');
    if (changed === 'vehicle') state.booking!.patente = 'OTRO-01';
    if (changed === 'price') state.booking!.detalle.total += 5000;
    if (changed === 'contract-client') state.contract = { campos: { nombre: 'Otro arrendatario' } as RentalContractFields };
    if (changed === 'fields') state.acts.get('1/entrega')!.campos.observaciones = 'Cambio fuera del servicio';
    if (changed === 'photo') {
      const photo = photoRow({ reservationId: 1, stage: 'entrega', slot: 1, revision: 1, storageKey: 'unexpected.webp', mimeType: 'image/webp', sizeBytes: 3, uploadedBy: 1 });
      state.photos.set(photoKey(photo), photo); state.acts.get('1/entrega')!.expectedPhotoSlots = [1];
    }
    expect((await get()).body).not.toHaveProperty('firma');
    await expect(transact((tx) => assertRentalActSigned(1, 'entrega', tx))).rejects.toMatchObject({ code: 'RENTAL_ACT_SIGNATURE_STALE' });
    await expect(seal()).rejects.toMatchObject({ code: 'RENTAL_ACT_SIGNATURE_STALE' });
    expect(state.booking!.entregadoAt).toBeNull(); expect((await get()).body.revision).toBe(act.revision);
    const signed = await signCurrent();
    expect(signed.body.firma.nombre).toBe('Cliente');
    await expect(transact((tx) => assertRentalActSigned(1, 'entrega', tx))).resolves.toBeUndefined();
  });

  it('invalidates and cleans signatures after fields, manifest, photo replacement and deletion', async () => {
    const photo = await sharp({ create: { width: 30, height: 20, channels: 3, background: '#223355' } }).png().toBuffer();
    let act = (await save(input((await get()).body, { expectedPhotoSlots: [1] }))).body as RentalActDetail;
    act = (await upload(1, act.revision, photo)).body;
    for (const mutation of ['fields', 'manifest', 'replace', 'delete']) {
      act = (await signCurrent()).body;
      const oldKey = state.acts.get('1/entrega')!.signatureStorageKey!;
      expect(state.files.has(oldKey)).toBe(true);
      if (mutation === 'fields') act = (await save(input(act, { campos: { ...act.campos, observaciones: 'Cambio firmado' } }))).body;
      if (mutation === 'manifest') act = (await save(input(act, { expectedPhotoSlots: [1, 2] }))).body;
      if (mutation === 'replace') act = (await upload(1, act.revision, photo)).body;
      if (mutation === 'delete') act = (await as(request(app).delete(`${base}/entrega/photos/1`)).send({ revision: act.revision })).body;
      expect(act).not.toHaveProperty('firma'); expect(state.files.has(oldKey)).toBe(false);
      expect(state.acts.get('1/entrega')).toMatchObject({ signedAt: null, signerName: null, signatureStorageKey: null, signatureSha256: null });
      await expect(transact((tx) => assertRentalActSigned(1, 'entrega', tx))).rejects.toMatchObject({ code: mutation === 'manifest' ? 'RENTAL_ACT_PHOTOS_PENDING' : 'RENTAL_ACT_SIGNATURE_REQUIRED' });
      if (mutation === 'manifest') act = (await save(input(act, { expectedPhotoSlots: [1] }))).body;
    }
  });

  it('requires the client signature independently on delivery and return and rolls back unsigned finalization', async () => {
    await save(input((await get()).body));
    await expect(seal()).rejects.toMatchObject({ code: 'RENTAL_ACT_SIGNATURE_REQUIRED' });
    expect(state.booking!.entregadoAt).toBeNull();
    await signCurrent();
    await seal();
    const act = (await get('devolucion')).body as RentalActDetail;
    expect(act).not.toHaveProperty('firma');
    await save(input(act), 'devolucion');
    await expect(transact((tx) => assertRentalActSigned(1, 'devolucion', tx))).rejects.toMatchObject({ code: 'RENTAL_ACT_SIGNATURE_REQUIRED' });
    await expect(seal('devolucion')).rejects.toMatchObject({ code: 'RENTAL_ACT_SIGNATURE_REQUIRED' });
    expect(state.booking!.devueltoAt).toBeNull();
    const signed = (await signCurrent('devolucion')).body as RentalActDetail;
    await expect(transact((tx) => assertRentalActSigned(1, 'devolucion', tx))).resolves.toBeUndefined();
    const finalized = await seal('devolucion');
    expect(finalized).toMatchObject({ estado: 'confirmada', revision: signed.revision, campos: signed.campos, firma: signed.firma });
    expect((await save(input(finalized), 'devolucion')).body.error.code).toBe('RENTAL_ACT_CONFIRMED');
    state.booking!.detalle.nombre = 'Cliente actualizado después';
    state.booking!.detalle.total += 9000;
    state.booking!.devolucionAt = new Date('2027-01-01T14:00:00Z');
    state.contract = { campos: { nombre: 'Contrato actualizado después' } as RentalContractFields };
    await expect(transact((tx) => assertRentalActSigned(1, 'entrega', tx))).resolves.toBeUndefined();
    await expect(transact((tx) => assertRentalActSigned(1, 'devolucion', tx))).resolves.toBeUndefined();
    state.acts.get('1/devolucion')!.campos.observaciones = 'Alteración de evidencia congelada';
    await expect(transact((tx) => assertRentalActSigned(1, 'devolucion', tx))).rejects.toMatchObject({ code: 'RENTAL_ACT_SIGNATURE_STALE' });
  });

  it('builds branded pending/confirmed PDFs with all nine contained portrait/horizontal photos, long Unicode notes and <=2MiB', async () => {
    const logo = await sharp({ create: { width: 160, height: 48, channels: 3, background: '#5c87ff' } }).png().toBuffer();
    state.branding.mockResolvedValue({ companyName: 'UNITHOR QA', rut: '76.123.456-7', address: 'Central 123', contact: 'contacto@example.com | +56 123', logoPng: logo });
    const slots = Array.from({ length: 9 }, (_, i) => i + 1);
    let act = (await get()).body as RentalActDetail;
    act = (await save(input(act, { expectedPhotoSlots: slots, campos: { ...act.campos,
      estadoGeneral: 'Estado 🛻 sin daños. '.repeat(80).slice(0, 1900), observaciones: 'Observación áéíóú € 漢字\n'.repeat(150).slice(0, 3900),
      extras: Array.from({ length: 60 }, (_, i) => ({ id: `extra_${i}`, nombre: `Extra ${i}`, cantidad: 1, estado: 'entregado', notas: 'N'.repeat(500) })),
    } }))).body;
    for (const slot of slots) {
      const bytes = await sharp({ create: { width: slot % 2 ? 250 : 700, height: slot % 2 ? 700 : 250, channels: 3, background: `rgb(${slot * 20},50,90)` } }).png().toBuffer();
      const response = await upload(slot, act.revision, bytes); expect(response.status).toBe(200); act = response.body;
    }
    const pending = await buildRentalActPdf(1, 'entrega'); expect(pending.content.length).toBeLessThanOrEqual(2 * 1024 * 1024);
    await signCurrent();
    await seal(); const finalized = await buildRentalActPdf(1, 'entrega');
    const parsed = await PDFDocument.load(finalized.content); expect(parsed.getPageCount()).toBeGreaterThan(6); expect(parsed.getTitle()).toContain('Acta de entrega');
    expect(finalized).toMatchObject({ contentType: 'application/pdf' });
    // El archivo lleva número de arriendo, cliente y fecha/hora de emisión.
    expect(finalized.filename).toMatch(/^RAC-26-1-.*-acta-entrega\.pdf$/);
    expect(finalized.content.length).toBeLessThanOrEqual(2 * 1024 * 1024);
    const endpoint = await as(request(app).get(`${base}/entrega/pdf`)); expect(endpoint.status).toBe(200); expect(endpoint.headers['cache-control']).toBe('private, no-store');
    if (process.env.RENTAL_ACT_PDF_QA_DIR) {
      await mkdir(process.env.RENTAL_ACT_PDF_QA_DIR, { recursive: true });
      await writeFile(path.join(process.env.RENTAL_ACT_PDF_QA_DIR, 'rental-act-pending.pdf'), pending.content);
      await writeFile(path.join(process.env.RENTAL_ACT_PDF_QA_DIR, 'rental-act-confirmed.pdf'), finalized.content);
    }
  }, 30000);
});
