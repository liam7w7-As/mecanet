import { randomUUID } from 'node:crypto';

import { createDefaultRentalConfiguration, fromRentalLocalTime, getRentalDays, getRentalSurcharge, toRentalLocalTime } from '@unithor/shared';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { sequelize } from '../../config/database.js';
import { env } from '../../config/env.js';
import { app } from '../../main.js';
import { CustomerEmail } from '../../models/CustomerEmail.js';
import { FleetVehicle } from '../../models/FleetVehicle.js';
import { Permission } from '../../models/Permission.js';
import { RefreshToken } from '../../models/RefreshToken.js';
import { RentalBooking, RentalVehicleTariff } from '../../models/Rental.js';
import { RentalAct, RentalActPhoto } from '../../models/RentalAct.js';
import { RentalContract, RentalDocument } from '../../models/RentalContract.js';
import { RentalContractEvent } from '../../models/RentalContractFinance.js';
import { RentalResource } from '../../models/RentalResource.js';
import { Role } from '../../models/Role.js';
import { RolePermission } from '../../models/RolePermission.js';
import { User } from '../../models/User.js';
import { processCustomerEmailQueue } from '../../services/customer-email-worker.service.js';
import { removeStoredFile } from '../../services/file-storage.service.js';
import { invalidatePermissionCache } from '../../services/permission.service.js';
import { getRentalConfiguration, updateRentalConfiguration } from '../../services/rental-configuration.service.js';
import { hashPassword } from '../../utils/password.js';

import type { CreateRentalReservation, RentalActDetail, RentalActStage, RentalCalendar, RentalContractDetail, RentalReservation, RentalVehicle } from '@unithor/shared';

const smtp = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('nodemailer', () => ({
  default: { createTransport: () => ({ sendMail: smtp.send, close: vi.fn() }) },
}));
const rentals = '/api/rent-a-car';
const deposits = '/api/finance/rental-deposits';
const actors = ['admin', 'finanzas', 'vendedor'] as const;
const deposit = { monto: 20000, banco: 'BCI', referencia: 'QA-0001' };

describe('Reservas de Rent a Car', () => {
  const cookies = new Map<(typeof actors)[number], string[]>();
  const users: number[] = [];
  const vehicles: number[] = [];
  let availableId: number;
  let retiredId: number;
  const originalEnabled = env.MAIL_ENABLED;
  const originalFrom = env.MAIL_FROM_ADDRESS;

  const as = (call: request.Test, user: (typeof actors)[number] = 'admin') => {
    const session = cookies.get(user) ?? [];
    return call.set('Cookie', session)
      .set('X-CSRF-Token', session.find((cookie) => cookie.startsWith('csrf_token='))?.slice(11) ?? '');
  };
  const payload = (vehicle = availableId): CreateRentalReservation => {
    const start = Date.now() + 86_400_000;
    return {
      requestId: randomUUID(), fleetVehicleId: vehicle, clientId: null,
      nombre: 'Cliente de prueba', rut: '', email: 'rentals@example.com', telefono: '',
      retiroAt: new Date(start).toISOString(), devolucionAt: new Date(start + 86_400_000).toISOString(),
      lugarRetiro: 'Aeropuerto', lugarDevolucion: 'Central', precioDiario: 45000, cargos: ['entrega'], notas: 'Reserva de prueba',
    };
  };

  const signature = async () => `data:image/png;base64,${(await sharp(Buffer.from('<svg width="320" height="100"><rect width="320" height="100" fill="white"/><path d="M20 80 Q60 5 100 60 T170 35 T290 55" fill="none" stroke="#18335c" stroke-width="4"/></svg>')).png().toBuffer()).toString('base64')}`;
  const signContract = async (id: number) => {
    const url = `${rentals}/reservations/${id}/contract`;
    let current = (await as(request(app).get(url))).body as RentalContractDetail;
    expect((await as(request(app).put(url)).send({ revision: current.revision, campos: { ...current.campos,
      montoGarantia: 200000, titularTarjeta: 'Cliente QA', marcaTarjeta: 'Visa', ultimosCuatro: '4242', autorizacion: 'TEST-ONLY' } })).status).toBe(200);
    current = (await as(request(app).get(url))).body as RentalContractDetail;
    expect((await as(request(app).post(`${url}/guarantee/retain`)).send({ revision: current.revision })).status).toBe(200);
    current = (await as(request(app).get(url))).body as RentalContractDetail;
    expect((await as(request(app).post(`${url}/sign`)).send({ revision: current.revision, nombre: 'Cliente QA', firma: await signature() })).status).toBe(200);
  };
  const signAct = async (id: number, stage: RentalActStage, fecha?: string, notas = '') => {
    const url = `${rentals}/reservations/${id}/acts/${stage}`;
    let current = (await as(request(app).get(url))).body as RentalActDetail;
    const saved = await as(request(app).put(url)).send({ revision: current.revision,
      campos: { ...current.campos, fecha: fecha ?? new Date().toISOString(), observaciones: notas }, expectedPhotoSlots: current.expectedPhotoSlots });
    expect(saved.status).toBe(200); current = saved.body as RentalActDetail;
    expect((await as(request(app).post(`${url}/signature`)).send({ revision: current.revision, nombre: 'Cliente QA', firma: await signature() })).status).toBe(200);
  };

  beforeAll(async () => {
    if (sequelize.getDatabaseName() !== 'unithor_test') throw new Error('Las pruebas requieren unithor_test');
    const password = 'ReservaPruebas2026!';
    const passwordHash = await hashPassword(password);
    for (const actor of actors) {
      const role = await Role.findOne({ where: { nombre: actor } });
      if (!role) throw new Error('Falta un rol de pruebas');
      const user = await User.create({
        nombre: 'Rent a Car QA', email: `qa-rental-${actor}-${randomUUID()}@example.com`,
        roleId: role.id, passwordHash, activo: true,
      });
      users.push(user.id);
      const res = await request(app).post('/api/auth/login').send({ email: user.email, password });
      expect(res.status).toBe(200);
      const header: unknown = res.headers['set-cookie'];
      cookies.set(actor, (Array.isArray(header) ? header as string[] : []).map((value) => value.split(';')[0]));
    }
    const available = await FleetVehicle.create({
      patente: 'RACQ-01', marca: 'Toyota', modelo: 'Hilux', propietario: 'Dato privado', estadoOperativo: 'disponible',
    });
    vehicles.push(available.id);
    availableId = available.id;
    const retired = await FleetVehicle.create({ patente: 'RACQ-02', estadoOperativo: 'dado_de_baja' });
    vehicles.push(retired.id);
    retiredId = retired.id;
    const saved = await as(request(app).put(`${rentals}/tariffs/${availableId}`).send({
      tipoVehiculo: 'Pickup', precioDiario: 50000, entrega: 8000, devolucion: 0, seguro: 0, extra: 0,
    }));
    expect(saved.status).toBe(200);
  });

  afterAll(async () => {
    env.MAIL_ENABLED = originalEnabled;
    env.MAIL_FROM_ADDRESS = originalFrom;
    const rentalsCreated = await RentalBooking.findAll({ where: { createdBy: users }, attributes: ['id', 'deposito'] });
    const ids = rentalsCreated.map(({ id }) => id);
    for (const booking of rentalsCreated) {
      if (booking.deposito?.comprobanteStorageKey) await removeStoredFile(booking.deposito.comprobanteStorageKey, false);
    }
    const documents = await RentalDocument.findAll({ where: { reservationId: ids }, attributes: ['storageKey'] });
    await Promise.all(documents.map(({ storageKey }) => removeStoredFile(storageKey, false)));
    for (const row of await RentalContract.findAll({ where: { reservationId: ids } })) if (row.signatureStorageKey) await removeStoredFile(row.signatureStorageKey, false);
    for (const row of await RentalAct.findAll({ where: { reservationId: ids } })) if (row.signatureStorageKey) await removeStoredFile(row.signatureStorageKey, false);
    await RentalDocument.destroy({ where: { reservationId: ids } });
    await RentalContract.destroy({ where: { reservationId: ids } });
    await RentalActPhoto.destroy({ where: { reservationId: ids } });
    await RentalAct.destroy({ where: { reservationId: ids } });
    await RentalContractEvent.destroy({ where: { reservationId: ids } });
    await CustomerEmail.destroy({ where: { kind: 'rental_reservation', requestedBy: users } });
    await RentalBooking.destroy({ where: { createdBy: users } });
    await RentalVehicleTariff.destroy({ where: { fleetVehicleId: vehicles } });
    await FleetVehicle.destroy({ where: { id: vehicles }, force: true });
    await RefreshToken.destroy({ where: { userId: users } });
    await User.destroy({ where: { id: users }, force: true });
  });

  it('protege los accesos y expone solo patentes activas sin datos de propietario', async () => {
    expect((await request(app).get(rentals + '/reservations')).status).toBe(401);
    expect((await as(request(app).get(rentals + '/reservations'), 'vendedor')).status).toBe(403);
    expect((await as(request(app).get(rentals + '/reservations'), 'finanzas')).status).toBe(403);
    expect((await as(request(app).get(deposits), 'vendedor')).status).toBe(403);
    const active = await as(request(app).get(rentals + '/vehicles'));
    expect(active.status).toBe(200);
    expect(active.body).toEqual(expect.arrayContaining([expect.objectContaining({ id: availableId, modelo: 'Hilux' })]));
    expect(active.body).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: retiredId })]));
    expect(JSON.stringify(active.body)).not.toContain('Dato privado');
    expect((await as(request(app).post(rentals + '/reservations').send(payload(retiredId)))).status).toBe(409);
  });

  it('guarda una asignación v2, resuelve su tarifa central y la expone en el listado', async () => {
    const vehicle = await FleetVehicle.create({
      patente: 'RACQ-03', marca: 'Jeep', modelo: 'Compass', estadoOperativo: 'disponible',
    });
    vehicles.push(vehicle.id);
    const original = await getRentalConfiguration();
    let changed = false;
    try {
      const configuration = structuredClone(original.configuration);
      configuration.tarifas = [{
        id: 'suv-l', nombre: 'SUV L', descripcion: '', activa: true, prioridad: 100,
        tipoVehiculo: 'SUV', tamano: 'L', precioDiario: 70000, conceptos: { seguro: 12000 }, incluidos: [],
      }];
      await updateRentalConfiguration({ expectedRevision: original.revision, configuration }, users[0]!);
      changed = true;
      const saved = await as(request(app).put(`${rentals}/tariffs/${vehicle.id}`).send({
        version: 2, tipoVehiculo: 'SUV', tamano: 'L', tarifaId: 'suv-l', precioDiario: 65000,
        conceptos: { extra: 5000 }, nota: 'Excepción comercial',
      }));
      expect(saved.status).toBe(200);
      expect(saved.body).toMatchObject({
        tipoVehiculo: 'SUV', tamano: 'L', tarifaId: 'suv-l', tarifaNombre: 'SUV L', tarifaModo: 'fija',
        precioDiario: 65000, seguro: 12000, conceptos: { seguro: 12000, extra: 5000 },
        tarifaNota: 'Excepción comercial', esExcepcion: true,
      });
      const stored = await RentalVehicleTariff.findByPk(vehicle.id);
      expect(stored?.tarifa).toMatchObject({ version: 2, tarifaId: 'suv-l', nota: 'Excepción comercial' });
      const listed = await as(request(app).get(rentals + '/vehicles'));
      expect(listed.status).toBe(200);
      expect((listed.body as RentalVehicle[]).find((entry) => entry.id === vehicle.id)?.tarifa).toMatchObject({
        tarifaId: 'suv-l', tarifaNombre: 'SUV L', tarifaModo: 'fija', precioDiario: 65000,
      });
    } finally {
      await RentalVehicleTariff.destroy({ where: { fleetVehicleId: vehicle.id } });
      await FleetVehicle.destroy({ where: { id: vehicle.id }, force: true });
      if (changed) {
        const latest = await getRentalConfiguration();
        await updateRentalConfiguration({ expectedRevision: latest.revision, configuration: original.configuration }, users[0]!);
      }
    }
  });

  it('permite consultar con lectura y exige exportación para los PDF de reserva, contrato y actas', async () => {
    const operator = await User.findByPk(users[2]);
    const read = await Permission.findOne({ where: { modulo: 'rent_a_car', accion: 'read' } });
    const exported = await Permission.findOne({ where: { modulo: 'rent_a_car', accion: 'export' } });
    if (!operator || !read || !exported) throw new Error('Faltan permisos de pruebas');
    const where = (permissionId: number) => ({ roleId: operator.roleId, permissionId });
    const originalRead = Boolean(await RolePermission.findOne({ where: where(read.id) }));
    const originalExport = Boolean(await RolePermission.findOne({ where: where(exported.id) }));
    let reservationId: number | undefined;
    try {
      await RolePermission.findOrCreate({ where: where(read.id), defaults: where(read.id) });
      await RolePermission.destroy({ where: where(exported.id) });
      invalidatePermissionCache(operator.roleId);
      const created = await as(request(app).post(`${rentals}/reservations`).send(payload()));
      expect(created.status).toBe(201);
      const id = (created.body as RentalReservation).id;
      reservationId = id;
      expect((await as(request(app).get(`${rentals}/reservations`), 'vendedor')).status).toBe(200);
      for (const suffix of ['pdf', 'contract/pdf', 'acts/entrega/pdf', 'acts/devolucion/pdf']) {
        expect((await as(request(app).get(`${rentals}/reservations/${id}/${suffix}`), 'vendedor')).status).toBe(403);
      }
      expect((await as(request(app).get(`${rentals}/reservations/${id}/pdf`))).status).toBe(200);
    } finally {
      if (reservationId !== undefined) {
        await RentalContract.destroy({ where: { reservationId } });
        await CustomerEmail.destroy({ where: { kind: 'rental_reservation', entityId: reservationId } });
        await RentalBooking.destroy({ where: { id: reservationId } });
      }
      if (!originalRead) await RolePermission.destroy({ where: where(read.id) });
      if (originalExport) await RolePermission.findOrCreate({ where: where(exported.id), defaults: where(exported.id) });
      invalidatePermissionCache(operator.roleId);
    }
  });

  it('guarda el precio editado, encola un solo PDF pendiente y confirma el depósito desde Finanzas', async () => {
    env.MAIL_ENABLED = true;
    env.MAIL_FROM_ADDRESS = 'smtp@example.com';
    smtp.send.mockResolvedValue({ accepted: ['rentals@example.com'] });
    const input = payload();
    const [created, replay] = await Promise.all([
      as(request(app).post(rentals + '/reservations').send(input)),
      as(request(app).post(rentals + '/reservations').send(input)),
    ]);
    expect(created.status).toBe(201);
    expect(replay.status).toBe(201);
    const reservation = created.body as RentalReservation;
    expect(replay.body.id).toBe(reservation.id);
    expect(reservation).toMatchObject({
      estado: 'pendiente', detalle: { dias: 1, precioDiario: 45000, total: 53000, tipoVehiculo: 'Pickup' },
    });
    const models = await as(request(app).get(rentals + '/reservations/models'));
    expect(models.status).toBe(200);
    expect(models.body).toEqual(['Toyota Hilux']);
    const day = toRentalLocalTime(new Date(reservation.createdAt)).slice(0, 10);
    const filters = { modelo: 'Toyota Hilux', fechaDesde: day, fechaHasta: day };
    const filtered = await as(request(app).get(rentals + '/reservations').query(filters));
    expect(filtered.body.items).toEqual([expect.objectContaining({ id: reservation.id })]);
    const workbook = await as(request(app).get(rentals + '/reservations/excel').query(filters));
    expect(workbook.status).toBe(200);
    expect(workbook.headers['content-disposition']).toContain('.xlsx');
    expect(await CustomerEmail.count({ where: { kind: 'rental_reservation', entityId: reservation.id } })).toBe(1);
    expect(await processCustomerEmailQueue()).toBe(1);
    expect(smtp.send).toHaveBeenCalledOnce();
    const [mail] = smtp.send.mock.calls[0] as [{ text: string; attachments: { content: Buffer }[] }];
    expect(mail.text).toContain('se apartará una vez que Finanzas confirme el depósito');
    expect((await PDFDocument.load(mail.attachments[0].content)).getPageCount()).toBeGreaterThan(0);
    const pdf = await as(request(app).get(`${rentals}/reservations/${reservation.id}/pdf`));
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toMatch(/^application\/pdf/);

    const overlap = await as(request(app).post(rentals + '/reservations').send({ ...input, requestId: randomUUID() }));
    expect(overlap.status).toBe(201);
    const alternate = overlap.body as RentalReservation;
    for (const id of [reservation.id, alternate.id]) {
      const reported = await as(request(app).post(`${rentals}/reservations/${id}/deposit`).send(deposit));
      expect(reported.status).toBe(200);
      expect(reported.body.estado).toBe('pendiente');
    }
    const queue = await as(request(app).get(deposits), 'finanzas');
    expect(queue.body.total).toBe(2);
    const approvals = await Promise.all([reservation.id, alternate.id].map((id) =>
      as(request(app).patch(`${deposits}/${id}`).send({ decision: 'confirmar' }), 'finanzas'),
    ));
    expect(approvals.map(({ status }) => status).sort()).toEqual([200, 409]);
    const approved = approvals.find(({ status }) => status === 200)?.body as RentalReservation;
    expect(approved.estado).toBe('activo');

    const expiredAt = new Date(Date.now() - 2 * 3_600_000 - 1_000);
    await RentalBooking.update({ retiroAt: expiredAt }, { where: { id: approved.id } });
    const expired = await as(request(app).get(rentals + '/reservations?estado=vencido'));
    expect(expired.body.items).toEqual([expect.objectContaining({ id: approved.id, estado: 'vencido' })]);
    await RentalBooking.update({ entregadoAt: new Date() }, { where: { id: approved.id } });
    const active = await as(request(app).get(rentals + '/reservations?estado=activo'));
    expect(active.body.items).toEqual([expect.objectContaining({ id: approved.id, estado: 'activo' })]);
    await signAct(approved.id, 'devolucion');
    const returned = await as(request(app).post(`${rentals}/reservations/${approved.id}/actions/devolver`));
    expect(returned.body.estado).toBe('devuelto');
    const other = approved.id === reservation.id ? alternate.id : reservation.id;
    await RentalBooking.update({ retiroAt: expiredAt }, { where: { id: other } });
    const lateReview = await as(request(app).patch(`${deposits}/${other}`).send({ decision: 'confirmar' }), 'finanzas');
    expect(lateReview.body).toMatchObject({ estado: 'vencido', depositoConfirmadoAt: expect.any(String) });
  });

  it('adjunta una foto al informar el depósito y la entrega solo a Finanzas', async () => {
    const start = Date.now() + 45 * 86400000;
    const response = await as(request(app).post(`${rentals}/reservations`)).send({
      ...payload(), retiroAt: new Date(start).toISOString(), devolucionAt: new Date(start + 86400000).toISOString(),
    });
    expect(response.status).toBe(201);
    const id = response.body.id;
    const report = (bytes: Buffer) => as(request(app).post(`${rentals}/reservations/${id}/deposit`))
      .field('monto', String(deposit.monto)).field('banco', deposit.banco).field('referencia', deposit.referencia)
      .attach('file', bytes, { filename: 'comprobante.png', contentType: 'image/png' });
    expect((await report(Buffer.from('no es una foto'))).status).toBe(400);
    const bytes = await sharp({ create: { width: 200, height: 120, channels: 3, background: 'white' } }).png().toBuffer();
    const saved = await report(bytes);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body).toMatchObject({ deposito: deposit, depositoTieneComprobante: true });
    expect(saved.body.deposito).not.toHaveProperty('comprobanteStorageKey');
    expect((await as(request(app).get(`${deposits}/${id}/receipt`), 'vendedor')).status).toBe(403);
    const photo = await as(request(app).get(`${deposits}/${id}/receipt`), 'finanzas');
    expect(photo.status).toBe(200);
    expect(photo.headers['content-type']).toContain('image/webp');
    expect((await sharp(photo.body as Buffer).metadata()).width).toBe(200);
    await as(request(app).patch(`${deposits}/${id}`).send({ decision: 'rechazar', motivo: 'Prueba' }), 'finanzas');
  });

  it('calcula bloques de 24 horas con la hora de Santiago', () => {
    const start = fromRentalLocalTime('2026-12-03T09:00');
    const end = fromRentalLocalTime('2026-12-04T09:00');
    expect(start?.toISOString()).toBe('2026-12-03T12:00:00.000Z');
    expect(start && end && getRentalDays(start, end)).toBe(1);
    expect(fromRentalLocalTime('2026-09-06T00:00')).toBeNull();
  });

  it('resuelve extras y lugares en el servidor y conserva la reserva cuando cambian las tarifas', async () => {
    const original = await getRentalConfiguration();
    const configuration = createDefaultRentalConfiguration();
    configuration.conceptos.push({ id: 'silla_bebe', nombre: 'Silla de bebé', categoria: 'extra', cobro: 'diario', precio: 3000, activo: true });
    configuration.lugares.push({ id: 'aeropuerto', nombre: 'Aeropuerto configurado', entrega: 12000, devolucion: 14000, activo: true });
    try {
      const saved = await updateRentalConfiguration({ expectedRevision: original.revision, configuration }, users[0]);
      const input = { ...payload(), cargos: [], configurationRevision: saved.revision,
        extras: [{ conceptoId: 'silla_bebe', cantidad: 2 }], lugarRetiroId: 'aeropuerto', lugarDevolucionId: 'central',
        lugarRetiro: 'Texto manipulado', devolucionAt: new Date(Date.now() + 3 * 86400_000).toISOString() };
      // Two full 24-hour blocks; exact instants prevent millisecond rounding into a third.
      input.devolucionAt = new Date(Date.parse(input.retiroAt) + 2 * 86400_000).toISOString();
      const created = await as(request(app).post(`${rentals}/reservations`).send(input));
      expect(created.status).toBe(201);
      const booking = created.body as RentalReservation;
      expect(booking.detalle).toMatchObject({ dias: 2, precioDiario: 45000, total: 114000,
        lugarRetiro: 'Aeropuerto configurado', cargos: { entrega: 12000 },
        adicionales: [{ conceptoId: 'silla_bebe', cantidad: 2, precioUnitario: 3000, total: 12000, nombre: 'Silla de bebé' }],
      });
      const before = await RentalBooking.findByPk(booking.id);
      const snapshot = JSON.stringify(before?.detalle);
      configuration.conceptos.find((entry) => entry.id === 'silla_bebe')!.precio = 10000;
      const updated = await updateRentalConfiguration({ expectedRevision: saved.revision, configuration }, users[0]);
      expect(JSON.stringify((await RentalBooking.findByPk(booking.id))?.detalle)).toBe(snapshot);
      const stale = await as(request(app).post(`${rentals}/reservations`).send({ ...input, requestId: randomUUID() }));
      expect(stale.status).toBe(409);
      expect(stale.body.error.code).toBe('RENTAL_CONFIGURATION_CHANGED');
      const unknown = await as(request(app).post(`${rentals}/reservations`).send({ ...input, requestId: randomUUID(), configurationRevision: updated.revision,
        extras: [{ conceptoId: 'inexistente', cantidad: 1 }] }));
      expect(unknown.status).toBe(422);
    } finally {
      const current = await getRentalConfiguration();
      await updateRentalConfiguration({ expectedRevision: current.revision, configuration: original.configuration }, users[0]);
    }
  });

  it('encola documentos genéricos por etapa con claves inmutables, sin copiar documentos privados', async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage();
    const bytes = Buffer.from(await pdf.save());
    const metadata = { nombre: 'Guía de retiro QA', categoria: 'manual', envios: ['confirmacion'], activo: true };
    const resource = await as(request(app).post(`${rentals}/resources`).field('metadata', JSON.stringify(metadata))
      .attach('file', bytes, { filename: 'guia.pdf', contentType: 'application/pdf' }));
    expect(resource.status).toBe(201);
    const resourceId = Number(resource.body.id);
    const stored = await RentalResource.findByPk(resourceId);
    expect(stored).not.toBeNull();
    const immutableKey = stored!.storageKey;
    const input = payload();
    const created = await as(request(app).post(`${rentals}/reservations`).send(input));
    expect(created.status).toBe(201);
    const bookingId = Number(created.body.id);
    try {
      await as(request(app).post(`${rentals}/reservations/${bookingId}/deposit`).send(deposit));
      const reviewed = await as(request(app).patch(`${deposits}/${bookingId}`).send({ decision: 'confirmar' }), 'finanzas');
      expect(reviewed.status).toBe(200);
      const confirmation = await CustomerEmail.findOne({ where: { dedupeKey: `rental:confirmacion:${bookingId}` } });
      expect(confirmation?.payload).toMatchObject({ rentalStage: 'confirmacion', rentalState: 'activo', rentalResources: [
        { storageKey: immutableKey, filename: 'guia.pdf', mimeType: 'application/pdf' },
      ] });
      const replaced = await as(request(app).put(`${rentals}/resources/${resourceId}`).field('metadata', JSON.stringify({ ...metadata, activo: false }))
        .field('revision', String(resource.body.revision)).attach('file', bytes, { filename: 'nueva.pdf', contentType: 'application/pdf' }));
      expect(replaced.status).toBe(200);
      const oldJob = await CustomerEmail.findByPk(confirmation!.id);
      expect(oldJob?.payload.rentalResources?.[0].storageKey).toBe(immutableKey);
      await RentalBooking.update({ retiroAt: new Date(Date.now() - 1000) }, { where: { id: bookingId } });
      await signContract(bookingId);
      await signAct(bookingId, 'entrega');
      const delivered = await as(request(app).post(`${rentals}/reservations/${bookingId}/actions/entregar`));
      expect(delivered.status).toBe(200);
      const delivery = await CustomerEmail.findOne({ where: { dedupeKey: `rental:entrega:${bookingId}` } });
      expect(delivery?.payload.rentalResources).toEqual([]);
      expect(delivery?.payload.rentalState).toBe('activo');
      expect(await CustomerEmail.count({ where: { dedupeKey: `rental:confirmacion:${bookingId}` } })).toBe(1);
      const { loadRentalResourceAttachments } = await import('../../services/rental-resource.service.js');
      const attachments = await loadRentalResourceAttachments(oldJob!.payload.rentalResources ?? []);
      expect(attachments[0].content.equals(bytes)).toBe(true);
    } finally {
      await RentalBooking.update({ canceladoAt: new Date() }, { where: { id: bookingId } });
      const current = await RentalResource.findByPk(resourceId);
      if (current) await removeStoredFile(current.storageKey, false);
      await removeStoredFile(immutableKey, false);
      await RentalResource.destroy({ where: { id: resourceId } });
    }
  });

  it.each([
    [-60_000, 0, 0],
    [3600_000, 0, 0],
    [3601_000, 12, 22501],
    [3 * 3600_000, 12, 22501],
    [3 * 3600_000 + 1000, 24, 45001],
    [29 * 3600_000, 24, 45001],
  ])('aplica el tramo correcto con %i ms de diferencia', (delay, hours, amount) => {
    const due = new Date('2026-12-04T12:00:00Z');
    const actual = new Date(due.getTime() + delay);
    expect(getRentalSurcharge(due, actual, 45001)).toEqual({
      atrasoMs: Math.max(0, delay), horasCobradas: hours, recargo: amount,
    });
  });

  it('prellena, guarda e imprime un contrato editable y protege las capturas de identidad', async () => {
    env.MAIL_ENABLED = false;
    const created = await as(request(app).post(rentals + '/reservations').send(payload()));
    expect(created.status).toBe(201);
    const booking = created.body as RentalReservation;
    const url = `${rentals}/reservations/${booking.id}`;
    const first = await as(request(app).get(url + '/contract'));
    expect(first.status).toBe(200);
    const detail = first.body as RentalContractDetail;
    expect(detail).toMatchObject({
      revision: 0, campos: { nombre: booking.detalle.nombre, email: booking.detalle.email },
      reserva: { detalle: { vehiculo: 'Toyota Hilux', total: 53000 } },
    });
    const draft = await as(request(app).get(url + '/contract/pdf'));
    expect(draft.status).toBe(200);
    expect(draft.headers['content-disposition']).toContain('CTR-');
    const campos = { ...detail.campos, domicilio: 'Av. de prueba 120', ultimosCuatro: '1234', condiciones: 'Condiciones de prueba' };
    const saved = await as(request(app).put(url + '/contract').send({ revision: 0, campos }));
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ revision: 1, campos: { domicilio: campos.domicilio } });
    const stale = await as(request(app).put(url + '/contract').send({ revision: 0, campos }));
    expect(stale.status).toBe(409);
    const card = await as(request(app).put(url + '/contract')
      .send({ revision: 1, campos: { ...campos, ultimosCuatro: '1111222233334444' } }));
    expect(card.status).toBe(400);
    const current = await as(request(app).get(url + '/contract'));
    expect(current.body).toMatchObject({ revision: 1, campos, reserva: { detalle: { total: 53000 } } });

    const photo = await sharp({ create: { width: 24, height: 24, channels: 3, background: 'blue' } }).png().toBuffer();
    const fileUrl = url + '/documents/ci_frente';
    const original = await as(request(app).put(fileUrl)).field('revision', '0').attach('file', photo, 'ci.png');
    expect(original.status).toBe(200);
    expect(original.body).toMatchObject({ tipo: 'ci_frente', revision: 1, mimeType: 'image/jpeg' });
    expect(original.body).not.toHaveProperty('storageKey');
    const replaced = await as(request(app).put(fileUrl)).field('revision', '1').attach('file', photo, 'ci.png');
    expect(replaced.status).toBe(200);
    expect(replaced.body.revision).toBe(2);
    const document = await as(request(app).get(fileUrl));
    expect(document.headers['cache-control']).toContain('no-store');
    expect(document.headers['content-type']).toBe('image/jpeg');
    expect((await request(app).get(fileUrl)).status).toBe(401);

    const permission = await Permission.findOne({ where: { modulo: 'rent_a_car', accion: 'read' } });
    const sellerRole = await Role.findOne({ where: { nombre: 'vendedor' } });
    if (!permission || !sellerRole) throw new Error('Falta permiso de prueba');
    const grant = await RolePermission.create({ roleId: sellerRole.id, permissionId: permission.id });
    invalidatePermissionCache(sellerRole.id);
    try {
      const limited = await as(request(app).get(url + '/contract'), 'vendedor');
      expect(limited.status).toBe(200);
      expect(limited.body.documentos).toEqual([]);
      expect((await as(request(app).get(fileUrl), 'vendedor')).status).toBe(403);
      expect((await as(request(app).put(url + '/contract').send({ revision: 1, campos }), 'vendedor')).status).toBe(403);
    } finally {
      await grant.destroy();
      invalidatePermissionCache(sellerRole.id);
    }

    const beforePickup = await as(request(app).get(rentals + '/documents'));
    expect(beforePickup.body.items).toEqual([]);
    await RentalBooking.update({ depositoConfirmadoAt: new Date(), entregadoAt: new Date() }, { where: { id: booking.id } });
    const delivered = await as(request(app).get(rentals + '/documents'));
    expect(delivered.body.items).toEqual([expect.objectContaining({ id: booking.id })]);
  });

  it('registra un solo recargo con la tarifa histórica y lo expone a Finanzas', async () => {
    const deliveryDate = new Date(Date.now() + 5 * 86_400_000);
    const created = await as(request(app).post(rentals + '/reservations').send({
      ...payload(), retiroAt: deliveryDate.toISOString(), devolucionAt: new Date(+deliveryDate + 86_400_000).toISOString(),
    }));
    expect(created.status).toBe(201);
    const booking = created.body as RentalReservation;
    const url = `${rentals}/reservations/${booking.id}`;
    const returnUrl = url + '/actions/devolver';
    expect((await as(request(app).post(returnUrl))).status).toBe(409);
    expect((await as(request(app).post(returnUrl), 'vendedor')).status).toBe(403);
    expect((await as(request(app).post(url + '/deposit').send(deposit))).status).toBe(200);
    expect((await as(request(app).patch(`${deposits}/${booking.id}`).send({ decision: 'confirmar' }), 'finanzas')).status).toBe(200);

    const actual = new Date(Math.floor(Date.now() / 1000) * 1000 - 300_000);
    const planned = new Date(+actual - 2 * 3600_000);
    const pickup = new Date(+planned - 86_400_000);
    await RentalBooking.update({ retiroAt: pickup, entregadoAt: pickup, devolucionAt: planned }, { where: { id: booking.id } });
    const newTariff = await as(request(app).put(`${rentals}/tariffs/${availableId}`).send({
      tipoVehiculo: 'Pickup', precioDiario: 88000, entrega: 8000, devolucion: 0, seguro: 0, extra: 0,
    }));
    expect(newTariff.status).toBe(200);
    const beforePickup = new Date(+pickup - 1000).toISOString();
    expect((await as(request(app).post(returnUrl).send({ devueltoAt: beforePickup }))).status).toBe(422);
    const future = new Date(Date.now() + 60_000).toISOString();
    expect((await as(request(app).post(returnUrl).send({ devueltoAt: future }))).status).toBe(422);

    const data = { devueltoAt: actual.toISOString(), notas: 'Recibido en la sucursal' };
    await signAct(booking.id, 'devolucion', data.devueltoAt, data.notas);
    const [closed, retry] = await Promise.all([
      as(request(app).post(returnUrl).send(data)),
      as(request(app).post(returnUrl).send(data)),
    ]);
    expect(closed.status).toBe(200);
    expect(retry.status).toBe(200);
    expect(closed.body).toMatchObject({
      estado: 'devuelto', devueltoAt: data.devueltoAt, detalle: { total: 53000 },
      cierreDevolucion: { atrasoMs: 7200_000, horasCobradas: 12, recargo: 22500, tarifaDiaria: 45000, notas: data.notas },
    });
    expect(retry.body.cierreDevolucion).toEqual(closed.body.cierreDevolucion);
    const finance = await as(request(app).get(deposits).query({ view: 'surcharges' }), 'finanzas');
    expect(finance.status).toBe(200);
    expect(finance.body.items).toEqual([expect.objectContaining({ id: booking.id, cierreDevolucion: closed.body.cierreDevolucion })]);
    const printed = await as(request(app).get(url + '/pdf'));
    expect(printed.status).toBe(200);
    expect(printed.headers['content-type']).toMatch(/^application\/pdf/);
    const inUse = await as(request(app).get(rentals + '/documents').query({ q: booking.codigo }));
    expect(inUse.body.items).toEqual([]);
  });

  it('muestra las reservas que cruzan el mes, sus devoluciones reales y los pendientes opcionales', async () => {
    const today = toRentalLocalTime(new Date()).slice(0, 7);
    const first = new Date(`${today}-01T12:00:00Z`);
    first.setUTCMonth(first.getUTCMonth() + 2);
    const month = first.toISOString().slice(0, 7);
    const start = fromRentalLocalTime(`${month}-01T00:00`)!;
    const oneDay = 86_400_000;
    const now = new Date();
    const booking = (from: Date, to: Date, extra: { devueltoAt?: Date; canceladoAt?: Date; pending?: boolean } = {}) =>
      RentalBooking.create({
        requestId: randomUUID(), fleetVehicleId: availableId, clientId: null, createdBy: users[0],
        patente: 'RACQ-01', nombre: 'Cliente calendario', retiroAt: from, devolucionAt: to,
        depositoConfirmadoAt: extra.pending ? null : now, devueltoAt: extra.devueltoAt, canceladoAt: extra.canceladoAt,
        detalle: {
          nombre: 'Cliente calendario', email: 'calendario@example.com', rut: '', telefono: '',
          patente: 'RACQ-01', vehiculo: 'Toyota Hilux', tipoVehiculo: 'Pickup', precioDiario: 50000, dias: 1,
          total: 50000, cargos: {}, lugarRetiro: 'Central', lugarDevolucion: 'Central', notas: '',
        },
      });
    const from = new Date(+start - oneDay);
    const to = new Date(+start + oneDay);
    const confirmed = await booking(from, to);
    await booking(from, start);
    await booking(from, to, { canceladoAt: now });
    await booking(from, to, { devueltoAt: new Date(+start - oneDay / 2) });
    const returned = await booking(from, to, { devueltoAt: new Date(+start + oneDay / 2) });
    const pending = await booking(from, to, { pending: true });
    const endpoint = rentals + '/calendar';
    expect((await request(app).get(endpoint).query({ mes: month })).status).toBe(401);
    expect((await as(request(app).get(endpoint).query({ mes: month }), 'finanzas')).status).toBe(403);
    expect((await as(request(app).get(endpoint).query({ mes: '2026-13' }))).status).toBe(400);
    const regular = await as(request(app).get(endpoint).query({ mes: month }));
    expect(regular.status).toBe(200);
    const body = regular.body as RentalCalendar;
    expect(body.reservas.map(({ id }) => id)).toEqual([confirmed.id, returned.id]);
    expect(body.reservas[1]).toMatchObject({ estado: 'devuelto', finOcupacionAt: returned.devueltoAt?.toISOString() });
    expect(body.vehiculos.map(({ id }) => id)).toEqual([availableId]);
    expect(body.reservas[0]).not.toHaveProperty('email');
    const withPending = await as(request(app).get(endpoint).query({ mes: month, pendientes: '1' }));
    expect(withPending.body.reservas).toEqual(expect.arrayContaining([expect.objectContaining({ id: pending.id, estado: 'pendiente' })]));
  });
});
