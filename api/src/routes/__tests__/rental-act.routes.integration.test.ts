// SQL integration: the coordinating agent runs this file serially with vitest.config.ts.
// It is deliberately excluded from vitest.rental-act.config.ts (the no-DB harness).
import { randomUUID } from 'node:crypto';

import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { sequelize } from '../../config/database.js';
import { env } from '../../config/env.js';
import { up as ensureRentalActs } from '../../database/migrations/082-rental-acts.js';
import { app } from '../../main.js';
import { CustomerEmail } from '../../models/CustomerEmail.js';
import { FleetVehicle } from '../../models/FleetVehicle.js';
import { RefreshToken } from '../../models/RefreshToken.js';
import { RentalBooking, RentalVehicleTariff } from '../../models/Rental.js';
import { RentalAct, RentalActPhoto } from '../../models/RentalAct.js';
import { RentalContract, RentalDocument } from '../../models/RentalContract.js';
import { RentalContractChargeEntry, RentalContractEvent, RentalContractPaymentEntry } from '../../models/RentalContractFinance.js';
import { RentalResource } from '../../models/RentalResource.js';
import { Role } from '../../models/Role.js';
import { User } from '../../models/User.js';
import { processCustomerEmailQueue } from '../../services/customer-email-worker.service.js';
import { readStoredFile, removeStoredFile } from '../../services/file-storage.service.js';
import { hashPassword } from '../../utils/password.js';

import type { CreateRentalReservation, RentalActDetail, RentalActStage, RentalActWrite, RentalContractDetail, RentalContractFields, RentalReservation } from '@unithor/shared';

const smtp = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail: smtp.send, close: vi.fn() }) } }));
const rentals = '/api/rent-a-car';
const imageCount = (pdf: PDFDocument): number => pdf.context.enumerateIndirectObjects().filter(([, value]) =>
  value instanceof PDFRawStream && value.dict.get(PDFName.of('Subtype'))?.toString() === '/Image').length;

describe('Actas Rent a Car — integración SQL serial', () => {
  const cookies = new Map<string, string[]>(); const users: number[] = []; const vehicles: number[] = [];
  const resources: number[] = []; const retainedKeys = new Set<string>();
  const originalMail = { enabled: env.MAIL_ENABLED, from: env.MAIL_FROM_ADDRESS };
  let vehicleId: number; let signature = '';
  const as = (call: request.Test, actor = 'admin') => {
    const session = cookies.get(actor) ?? [];
    return call.set('Cookie', session).set('X-CSRF-Token', session.find((entry) => entry.startsWith('csrf_token='))?.slice(11) ?? '');
  };
  const reservationPath = (id: number) => `${rentals}/reservations/${id}`;
  const actPath = (id: number, stage: RentalActStage = 'entrega') => `${reservationPath(id)}/acts/${stage}`;
  const read = async (id: number, stage: RentalActStage = 'entrega'): Promise<RentalActDetail> => {
    const response = await as(request(app).get(actPath(id, stage))); expect(response.status).toBe(200); return response.body as RentalActDetail;
  };
  const input = (act: RentalActDetail, patch: Partial<RentalActWrite> = {}): RentalActWrite => ({
    revision: act.revision, campos: act.campos, expectedPhotoSlots: act.expectedPhotoSlots, ...patch,
  });
  const save = (act: RentalActDetail, patch: Partial<RentalActWrite> = {}) =>
    as(request(app).put(actPath(act.reservationId, act.stage))).send(input(act, patch));
  const confirm = (act: RentalActDetail) => as(request(app).post(`${actPath(act.reservationId, act.stage)}/confirm`)).send({ revision: act.revision });
  const upload = (act: RentalActDetail, slot: number, bytes: Buffer, mime = 'image/png') =>
    as(request(app).put(`${actPath(act.reservationId, act.stage)}/photos/${slot}`))
      .field('revision', String(act.revision)).attach('file', bytes, { filename: 'vehiculo.png', contentType: mime });
  const photo = async (portrait = false) => sharp({ create: {
    width: portrait ? 40 : 90, height: portrait ? 90 : 40, channels: 3, background: portrait ? '#225577' : '#7799aa',
  } }).png().toBuffer();
  const readyContract = async (id: number, patch: Partial<RentalContractFields> = {}) => {
    const path = `${reservationPath(id)}/contract`;
    const current = await as(request(app).get(path)); expect(current.status).toBe(200);
    const contract = current.body as RentalContractDetail;
    const fields: RentalContractFields = { ...contract.campos, montoGarantia: 300000, titularTarjeta: contract.campos.nombre,
      marcaTarjeta: 'Visa', bancoTarjeta: 'Banco QA', ultimosCuatro: '4242', autorizacion: 'QA-ACTAS', ...patch };
    const saved = await as(request(app).put(path)).send({ revision: contract.revision, campos: fields }); expect(saved.status).toBe(200);
    const retained = await as(request(app).post(`${path}/guarantee/retain`)).send({ revision: saved.body.revision }); expect(retained.status).toBe(200);
    const signed = await as(request(app).post(`${path}/sign`)).send({ revision: retained.body.revision, firma: signature, nombre: fields.nombre });
    expect(signed.status).toBe(200); expect(signed.body.firma.nombre).toBe(fields.nombre);
    const result = await as(request(app).get(path)); expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ estado: 'activo', garantia: { estado: 'retenida' } });
    return result.body as RentalContractDetail;
  };
  const signAct = async (act: RentalActDetail): Promise<RentalActDetail> => {
    const response = await as(request(app).post(`${actPath(act.reservationId, act.stage)}/signature`))
      .send({ revision: act.revision, firma: signature, nombre: 'Cliente actas QA' });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ revision: act.revision + 1, campos: act.campos,
      firma: { nombre: 'Cliente actas QA', sha256: expect.stringMatching(/^[a-f0-9]{64}$/) } });
    return response.body as RentalActDetail;
  };
  const create = async (): Promise<RentalReservation> => {
    const start = Date.now() + 86400000;
    const payload: CreateRentalReservation = {
      requestId: randomUUID(), fleetVehicleId: vehicleId, clientId: null, nombre: 'Cliente actas QA', rut: '123', email: 'actas@example.com', telefono: '123',
      retiroAt: new Date(start).toISOString(), devolucionAt: new Date(start + 86400000).toISOString(),
      lugarRetiro: 'Central', lugarDevolucion: 'Central', precioDiario: 45000, cargos: [], notas: 'Inspección QA',
    };
    const response = await as(request(app).post(`${rentals}/reservations`)).send(payload); expect(response.status).toBe(201);
    const booking = response.body as RentalReservation;
    await RentalBooking.update({
      retiroAt: new Date(Date.now() - 5 * 60000), devolucionAt: new Date(Date.now() + 86400000), depositoConfirmadoAt: new Date(),
      detalle: { ...booking.detalle, adicionales: [{ conceptoId: 'silla', nombre: 'Silla QA', categoria: 'extra', cantidad: 2, cobro: 'unico', precioUnitario: 0, total: 0 }] },
    }, { where: { id: booking.id } });
    return booking;
  };

  beforeAll(async () => {
    if (sequelize.getDatabaseName() !== 'unithor_test') throw new Error('Esta suite requiere unithor_test');
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="130"><rect width="400" height="130" fill="white"/><path d="M30 95 Q60 10 105 78 T170 48 Q205 5 220 75 T350 55" fill="none" stroke="#122840" stroke-width="4"/></svg>');
    signature = `data:image/png;base64,${(await sharp(svg).png().toBuffer()).toString('base64')}`;
    const password = 'ActasPruebas2026!'; const passwordHash = await hashPassword(password);
    for (const actor of ['admin', 'vendedor']) {
      const role = await Role.findOne({ where: { nombre: actor } }); if (!role) throw new Error('Falta rol de pruebas');
      const user = await User.create({ nombre: 'Actas QA', email: `qa-acts-${actor}-${randomUUID()}@example.com`, roleId: role.id, passwordHash, activo: true });
      users.push(user.id);
      const login = await request(app).post('/api/auth/login').send({ email: user.email, password }); expect(login.status).toBe(200);
      const header: unknown = login.headers['set-cookie'];
      cookies.set(actor, (Array.isArray(header) ? header as string[] : []).map((value) => value.split(';')[0]));
    }
  });
  beforeEach(async () => {
    env.MAIL_ENABLED = false; smtp.send.mockReset(); smtp.send.mockResolvedValue({ accepted: ['actas@example.com'] });
    const vehicle = await FleetVehicle.create({ patente: `ACT-${randomUUID().slice(0, 8)}`, marca: 'Toyota', modelo: 'Hilux QA', propietario: 'DATO PRIVADO QA', estadoOperativo: 'disponible' });
    vehicleId = vehicle.id; vehicles.push(vehicleId);
    await RentalVehicleTariff.upsert({ fleetVehicleId: vehicleId, tarifa: { tipoVehiculo: 'Pickup', precioDiario: 45000, extra: 0, seguro: 0, entrega: 0, devolucion: 0 } });
  });
  afterAll(async () => {
    env.MAIL_ENABLED = originalMail.enabled; env.MAIL_FROM_ADDRESS = originalMail.from;
    const bookings = await RentalBooking.findAll({ where: { createdBy: users }, attributes: ['id'] }); const ids = bookings.map(({ id }) => id);
    for (const row of await RentalActPhoto.findAll({ where: { reservationId: ids }, attributes: ['storageKey'] })) retainedKeys.add(row.storageKey);
    for (const row of await RentalAct.findAll({ where: { reservationId: ids }, attributes: ['signatureStorageKey'] })) if (row.signatureStorageKey) retainedKeys.add(row.signatureStorageKey);
    for (const row of await RentalContract.findAll({ where: { reservationId: ids }, attributes: ['signatureStorageKey'] })) if (row.signatureStorageKey) retainedKeys.add(row.signatureStorageKey);
    for (const row of await RentalDocument.findAll({ where: { reservationId: ids }, attributes: ['storageKey'] })) retainedKeys.add(row.storageKey);
    for (const row of await RentalResource.findAll({ where: { id: resources }, attributes: ['storageKey'] })) retainedKeys.add(row.storageKey);
    await RentalActPhoto.destroy({ where: { reservationId: ids } }); await RentalAct.destroy({ where: { reservationId: ids } });
    await RentalDocument.destroy({ where: { reservationId: ids } }); await RentalContract.destroy({ where: { reservationId: ids } });
    await RentalContractEvent.destroy({ where: { reservationId: ids } });
    await RentalContractPaymentEntry.destroy({ where: { reservationId: ids } }); await RentalContractChargeEntry.destroy({ where: { reservationId: ids } });
    await RentalResource.destroy({ where: { id: resources } }); await CustomerEmail.destroy({ where: { requestedBy: users } });
    await RentalBooking.destroy({ where: { createdBy: users } }); await RentalVehicleTariff.destroy({ where: { fleetVehicleId: vehicles } });
    await FleetVehicle.destroy({ where: { id: vehicles }, force: true }); await RefreshToken.destroy({ where: { userId: users } });
    await User.destroy({ where: { id: users }, force: true });
    for (const key of retainedKeys) await removeStoredFile(key, false);
  });

  it('mantiene la migración idempotente, PK compuesta y FK de fotos sin tocar reservas ni permisos', async () => {
    await ensureRentalActs(sequelize.getQueryInterface()); await ensureRentalActs(sequelize.getQueryInterface());
    const columns = await sequelize.getQueryInterface().describeTable('rental_act_photos');
    expect(columns.reservation_id.primaryKey).toBe(true); expect(columns.stage.primaryKey).toBe(true); expect(columns.slot.primaryKey).toBe(true);
    const booking = await create(); // Valid booking, missing parent act: exercises the composite FK itself.
    await expect(RentalActPhoto.create({ reservationId: booking.id, stage: 'entrega', slot: 1, revision: 1,
      storageKey: 'rental-acts/invalid.webp', mimeType: 'image/webp', sizeBytes: 1, uploadedBy: users[0] })).rejects.toThrow();
  });

  it('protege rutas con permisos padre y devuelve prefills sin persistir acta ni filtrar claves', async () => {
    const booking = await create(); const url = actPath(booking.id);
    for (const path of [url, `${url}/pdf`, `${url}/photos/1`, `${url}/signature`]) {
      expect((await request(app).get(path)).status).toBe(401); expect((await as(request(app).get(path), 'vendedor')).status).toBe(403);
    }
    expect((await as(request(app).post(`${url}/confirm`), 'vendedor').send({ revision: 0 })).status).toBe(403);
    expect((await as(request(app).post(`${url}/signature`), 'vendedor').send({ revision: 0, firma: signature, nombre: 'Cliente' })).status).toBe(403);
    const act = await read(booking.id); expect(act).toMatchObject({ revision: 0, estado: 'pendiente', snapshot: null, maxPhotos: 9, expectedPhotoSlots: [], campos: { kilometraje: null } });
    expect(act.campos.extras).toEqual([{ id: 'silla', nombre: 'Silla QA', cantidad: 2, estado: 'entregado', notas: '' }]);
    expect(JSON.stringify(act)).not.toMatch(/storageKey|DATO PRIVADO|uploadedBy|licencia/);
    expect(await RentalAct.count({ where: { reservationId: booking.id } })).toBe(0);
    await RentalBooking.update({ depositoConfirmadoAt: null }, { where: { id: booking.id } });
    expect((await save(act)).status).toBe(200); // Draft preparation does not require a confirmed deposit.
  });

  it('resuelve escritores concurrentes por revisión padre y permite eliminar una selección fallida', async () => {
    const booking = await create(); const initial = await read(booking.id);
    const saves = await Promise.all([save(initial, { expectedPhotoSlots: [1, 2] }), save(initial, { expectedPhotoSlots: [1, 2] })]);
    expect(saves.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(saves.find((response) => response.status === 409)?.body.error.code).toBe('RENTAL_ACT_REVISION');
    const act = await read(booking.id); const bytes = await photo();
    const uploads = await Promise.all([upload(act, 1, bytes), upload(act, 1, bytes)]);
    expect(uploads.map((response) => response.status).sort()).toEqual([200, 409]);
    const current = await read(booking.id); expect(current.revision).toBe(2); expect(current.expectedPhotoSlots).toEqual([1, 2]);
    expect(await RentalActPhoto.count({ where: { reservationId: booking.id } })).toBe(1);
    const deleted = await as(request(app).delete(`${actPath(booking.id)}/photos/2`)).send({ revision: current.revision });
    expect(deleted.status).toBe(200); expect(deleted.body).toMatchObject({ revision: 3, expectedPhotoSlots: [1] });
  });

  it('impide cierre con fotos incompletas por confirm y endpoint antiguo, preserva borrador y revierte entrega/cola', async () => {
    const booking = await create(); await readyContract(booking.id);
    const act = (await save(await read(booking.id), { expectedPhotoSlots: [1, 9] })).body as RentalActDetail;
    const before = await CustomerEmail.count({ where: { entityId: booking.id, kind: 'rental_reservation' } });
    for (const response of [await confirm(act), await as(request(app).post(`${reservationPath(booking.id)}/actions/entregar`))]) {
      expect(response.status).toBe(422); expect(response.body.error.code).toBe('RENTAL_ACT_PHOTOS_PENDING');
    }
    expect((await RentalBooking.findByPk(booking.id))!.entregadoAt).toBeNull(); expect(await read(booking.id)).toEqual(act);
    expect(await CustomerEmail.count({ where: { entityId: booking.id, kind: 'rental_reservation' } })).toBe(before);
    const bytes = await photo(); let current = (await upload(act, 1, bytes)).body as RentalActDetail;
    current = (await upload(current, 9, bytes)).body;
    current = await signAct(current);
    expect((await confirm(current)).status).toBe(200);
    const sealed = await read(booking.id); expect(sealed.estado).toBe('confirmada');
    expect(sealed.campos.fecha).toBe(current.campos.fecha); expect(sealed.firma).toEqual(current.firma);
    expect((await RentalBooking.findByPk(booking.id))!.entregadoAt).not.toBeNull();
    expect((await confirm(current)).status).toBe(200); expect(await read(booking.id)).toEqual(sealed);
  });

  it('convierte fotos reales a WebP privado y congela originales, manifiesto y snapshot de contrato', async () => {
    const booking = await create(); const contractPath = `${reservationPath(booking.id)}/contract`;
    const contract = await readyContract(booking.id, { nombre: 'Cliente contrato congelado', kilometrajeSalida: 1200, combustibleSalida: '3/4' });
    const campos = contract.campos;
    const prefill = await read(booking.id); expect(prefill.campos).toMatchObject({ kilometraje: 1200, combustible: '3/4', recibidoPor: campos.nombre });
    let act = (await save(prefill, { expectedPhotoSlots: [1], campos: { ...prefill.campos, fecha: '2025-01-01T00:00:00.000Z' } })).body as RentalActDetail;
    const bytes = await photo(true); act = (await upload(act, 1, bytes)).body;
    const photoRow = await RentalActPhoto.findOne({ where: { reservationId: booking.id, stage: 'entrega', slot: 1 } });
    expect(photoRow!.storageKey).toMatch(new RegExp(`^rental-acts/${booking.id}/entrega/[a-f0-9-]+\\.webp$`));
    const stored = await readStoredFile(photoRow!.storageKey, 'Foto QA'); expect((await sharp(stored).metadata()).format).toBe('webp');
    act = await signAct(act);
    expect((await confirm(act)).status).toBe(200); const sealed = await read(booking.id);
    expect(sealed.snapshot?.cliente).toBe(campos.nombre); expect(sealed.campos.fecha).toBe(act.campos.fecha);
    expect((await as(request(app).put(contractPath)).send({ revision: contract.revision, campos: { ...campos, nombre: 'Otro nombre' } })).status).toBe(409);
    expect((await save(act)).body.error.code).toBe('RENTAL_ACT_CONFIRMED');
    expect((await upload(act, 1, bytes)).body.error.code).toBe('RENTAL_ACT_CONFIRMED');
    expect((await as(request(app).delete(`${actPath(booking.id)}/photos/1`)).send({ revision: 0 })).body.error.code).toBe('RENTAL_ACT_CONFIRMED');
    expect(await read(booking.id)).toEqual(sealed); expect(await readStoredFile(photoRow!.storageKey, 'Foto QA')).toEqual(stored);
    const response = await as(request(app).get(`${actPath(booking.id)}/photos/1`)); expect(response.status).toBe(200);
    expect(response.headers).toMatchObject({ 'content-type': 'image/webp', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
  });

  it('conserva extras y km de entrega, permite km nulo y sella recargo sin enviar un correo nuevo de devolución', async () => {
    const booking = await create(); await readyContract(booking.id); const initial = await read(booking.id);
    const delivery = await signAct((await save(initial, { campos: { ...initial.campos, kilometraje: 1000 } })).body as RentalActDetail);
    expect((await confirm(delivery)).status).toBe(200);
    const emailsBefore = await CustomerEmail.count({ where: { entityId: booking.id, kind: 'rental_reservation' } });
    const due = new Date(Date.now() - 90 * 60000); const returned = new Date(Math.floor(Date.now() / 1000) * 1000);
    await RentalBooking.update({ entregadoAt: new Date(due.getTime() - 86400000), devolucionAt: due }, { where: { id: booking.id } });
    const act = await read(booking.id, 'devolucion'); expect(act.campos.extras[0]).toMatchObject({ id: 'silla', nombre: 'Silla QA', cantidad: 2, estado: 'devuelto' });
    expect((await save(act, { campos: { ...act.campos, extras: [] } })).status).toBe(422);
    expect((await save(act, { campos: { ...act.campos, extras: [{ ...act.campos.extras[0], cantidad: 1 }] } })).status).toBe(422);
    expect((await save(act, { campos: { ...act.campos, kilometraje: 999 } })).status).toBe(422);
    const saved = await signAct((await save(act, { campos: { ...act.campos, kilometraje: null, fecha: returned.toISOString(), extras: [{ ...act.campos.extras[0], estado: 'faltante', notas: 'Pendiente de reposición' }] } })).body as RentalActDetail);
    expect((await confirm(saved)).status).toBe(200);
    const sealed = await read(booking.id, 'devolucion'); expect(sealed.campos.kilometraje).toBeNull();
    expect(sealed.snapshot).toMatchObject({ recargo: 22500, totalFinal: booking.detalle.total + 22500 });
    expect(sealed.campos.fecha).toBe(returned.toISOString()); expect((await confirm(saved)).status).toBe(200);
    expect(await CustomerEmail.count({ where: { entityId: booking.id, kind: 'rental_reservation' } })).toBe(emailsBefore);
  });

  it('rechaza bypass legacy sin firmas de contrato y de cada acta, y bloquea confirmación histórica sin evidencia', async () => {
    const booking = await create();
    const unsignedContract = await as(request(app).post(`${reservationPath(booking.id)}/actions/entregar`));
    expect(unsignedContract.status).toBe(409); expect(unsignedContract.body.error.code).toBe('RENTAL_CONTRACT_SIGNATURE_REQUIRED');
    expect((await RentalBooking.findByPk(booking.id))!.entregadoAt).toBeNull();
    await readyContract(booking.id);
    const unsignedDelivery = await as(request(app).post(`${reservationPath(booking.id)}/actions/entregar`));
    expect(unsignedDelivery.status).toBe(422); expect(unsignedDelivery.body.error.code).toBe('RENTAL_ACT_SIGNATURE_REQUIRED');
    const draftDelivery = (await save(await read(booking.id))).body as RentalActDetail;
    expect((await confirm(draftDelivery)).body.error.code).toBe('RENTAL_ACT_SIGNATURE_REQUIRED');
    await signAct(draftDelivery);
    expect((await as(request(app).post(`${reservationPath(booking.id)}/actions/entregar`))).status).toBe(200);
    const delivery = await read(booking.id); expect(delivery).toMatchObject({ estado: 'confirmada', expectedPhotoSlots: [], fotos: [], campos: { kilometraje: null } });
    const unsignedReturn = await as(request(app).post(`${reservationPath(booking.id)}/actions/devolver`)).send({});
    expect(unsignedReturn.status).toBe(422); expect(unsignedReturn.body.error.code).toBe('RENTAL_ACT_SIGNATURE_REQUIRED');
    expect((await RentalBooking.findByPk(booking.id))!.devueltoAt).toBeNull();
    const returnPrefill = await read(booking.id, 'devolucion');
    const draftReturn = (await save(returnPrefill, { campos: { ...returnPrefill.campos, fecha: new Date(Math.floor(Date.now() / 1000) * 1000).toISOString() } })).body as RentalActDetail;
    expect((await confirm(draftReturn)).body.error.code).toBe('RENTAL_ACT_SIGNATURE_REQUIRED');
    const signedReturn = await signAct(draftReturn);
    expect((await as(request(app).post(`${reservationPath(booking.id)}/actions/devolver`)).send({ devueltoAt: signedReturn.campos.fecha })).status).toBe(200);
    expect((await read(booking.id, 'devolucion')).estado).toBe('confirmada');
    for (const row of await RentalAct.findAll({ where: { reservationId: booking.id } })) if (row.signatureStorageKey) retainedKeys.add(row.signatureStorageKey);
    await RentalAct.destroy({ where: { reservationId: booking.id } }); // Simulate a historic record predating phase 5.
    const oldDelivery = await read(booking.id); const oldReturn = await read(booking.id, 'devolucion');
    expect(oldDelivery.estado).toBe('pendiente'); expect(oldReturn.estado).toBe('pendiente');
    expect((await confirm(oldDelivery)).status).toBe(409); expect((await confirm(oldReturn)).status).toBe(409);
    expect(await RentalAct.count({ where: { reservationId: booking.id } })).toBe(0);
  });

  it('envía el contrato firmado, el acta y solo los recursos seleccionados, sin los adjuntos privados', async () => {
    const booking = await create(); const image = await photo(true);
    for (const tipo of ['ci_frente', 'licencia_frente', 'licencia_extra_1', 'pasaporte', 'contrato_firmado']) {
      const response = await as(request(app).put(`${reservationPath(booking.id)}/documents/${tipo}`)).field('revision', '0').attach('file', image, 'privado.png');
      expect(response.status).toBe(200);
    }
    const resourcePdf = await PDFDocument.create(); resourcePdf.addPage().drawText('Guia publica QA'); const resourceBytes = Buffer.from(await resourcePdf.save());
    const resource = await as(request(app).post(`${rentals}/resources`))
      .field('metadata', JSON.stringify({ nombre: 'Guía pública QA', categoria: 'manual', envios: [], activo: true }))
      .attach('file', resourceBytes, { filename: 'guia-publica.pdf', contentType: 'application/pdf' });
    expect(resource.status).toBe(201); resources.push(Number(resource.body.id));
    const automatic = await as(request(app).post(`${rentals}/resources`))
      .field('metadata', JSON.stringify({ nombre: 'Guía automática no seleccionada', categoria: 'manual', envios: ['entrega'], activo: true }))
      .attach('file', resourceBytes, { filename: 'guia-automatica.pdf', contentType: 'application/pdf' });
    expect(automatic.status).toBe(201); resources.push(Number(automatic.body.id));
    await readyContract(booking.id, { documentosCliente: [Number(resource.body.id)] });
    let act = (await save(await read(booking.id), { expectedPhotoSlots: [1, 2, 3] })).body as RentalActDetail;
    for (const slot of [1, 2, 3]) act = (await upload(act, slot, await photo(slot !== 2))).body;
    act = await signAct(act);
    expect((await confirm(act)).status).toBe(200); const sealed = await read(booking.id);
    const deliveryEmail = await CustomerEmail.findOne({ where: { dedupeKey: `rental:entrega:${booking.id}` } });
    expect(deliveryEmail).not.toBeNull(); expect(deliveryEmail!.payload.rentalAct).toEqual({ stage: 'entrega', revision: sealed.revision });
    expect(deliveryEmail!.payload.rentalSignedContract).toBe(true);
    // Creation jobs were disabled. Only this delivery job is eligible for the mocked SMTP worker.
    await deliveryEmail!.update({ status: 'pending', nextAttemptAt: new Date() }); env.MAIL_ENABLED = true; env.MAIL_FROM_ADDRESS = 'qa@example.com';
    expect(await processCustomerEmailQueue(10)).toBe(1); expect(smtp.send).toHaveBeenCalledOnce();
    const mail = smtp.send.mock.calls[0][0] as { attachments: Array<{ filename: string; content: Buffer; contentType: string }> };
    expect(mail.attachments).toHaveLength(3); const actAttachment = mail.attachments[1];
    expect(actAttachment.filename).toMatch(/-acta-entrega\.pdf$/); expect(actAttachment.contentType).toBe('application/pdf');
    expect(actAttachment.content.length).toBeLessThanOrEqual(2 * 1024 * 1024);
    const parsed = await PDFDocument.load(actAttachment.content); expect(parsed.getPageCount()).toBeGreaterThanOrEqual(2); expect(imageCount(parsed)).toBeGreaterThanOrEqual(3);
    expect(mail.attachments[2].filename).toBe('guia-publica.pdf'); expect(mail.attachments[2].content).toEqual(resourceBytes);
    expect(mail.attachments.map(({ filename }) => filename).join(' ')).not.toMatch(/ci_frente|licencia|pasaporte|contrato_firmado|privado|guia-automatica/);
    for (const document of await RentalDocument.findAll({ where: { reservationId: booking.id } })) {
      const privateBytes = await readStoredFile(document.storageKey, 'Documento QA');
      expect(mail.attachments.some(({ content }) => content.equals(privateBytes))).toBe(false);
    }
    expect(mail.attachments.reduce((sum, attachment) => sum + attachment.content.length, 0)).toBeLessThan(18 * 1024 * 1024);
    expect((await deliveryEmail!.reload()).status).toBe('sent');
    expect((await confirm(act)).status).toBe(200); expect(await processCustomerEmailQueue(10)).toBe(0); expect(smtp.send).toHaveBeenCalledOnce();
  });
});
