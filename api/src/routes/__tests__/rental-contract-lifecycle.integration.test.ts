import { randomUUID } from 'node:crypto';

import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { sequelize } from '../../config/database.js';
import { up as ensureLifecycle } from '../../database/migrations/085-rental-contract-lifecycle.js';
import { up as ensureUf } from '../../database/migrations/089-rental-uf-and-reference-tariffs.js';
import { app } from '../../main.js';
import { Client } from '../../models/Client.js';
import { FleetVehicle } from '../../models/FleetVehicle.js';
import { RentalBooking, RentalVehicleTariff } from '../../models/Rental.js';
import { RentalAct, RentalActPhoto } from '../../models/RentalAct.js';
import { RentalAgreementBillingPayment } from '../../models/RentalAgreementBilling.js';
import { RentalContract, RentalDocument } from '../../models/RentalContract.js';
import { RentalContractEvent } from '../../models/RentalContractFinance.js';
import { Role } from '../../models/Role.js';
import { UfRate } from '../../models/UfRate.js';
import { User } from '../../models/User.js';
import { removeStoredFile } from '../../services/file-storage.service.js';
import { processRentalNoShows } from '../../services/rental-no-show.service.js';
import { hashPassword } from '../../utils/password.js';

import type { RentalActDetail, RentalActStage, RentalContractDetail } from '@unithor/shared';

/** SQL tests are run serially in unithor_test; no real terminal, email, or card is used. */
describe('Contratos: borrador, garantía, tres firmas, cobro y cierre', () => {
  const users = new Map<string, User>(); const cookies = new Map<string, string[]>();
  const password = 'LifecycleTests2026!';
  const prefix = '/api/rent-a-car'; let vehicleId = 0; let id = 0; let signature = ''; let blank = ''; let snapshot: unknown;
  const keys = new Set<string>();
  const login = async (actor = 'admin') => {
    const response = await request(app).post('/api/auth/login').send({ email: users.get(actor)!.email, password });
    expect(response.status).toBe(200);
    cookies.set(actor, (response.headers['set-cookie'] as unknown as string[]).map((cookie) => cookie.split(';')[0]));
  };
  const call = (method: 'get' | 'post' | 'put', path: string, data?: object, actor = 'admin') => {
    const session = cookies.get(actor) ?? [];
    const req = request(app)[method](`${prefix}${path}`).set('Cookie', session)
      .set('X-CSRF-Token', session.find((cookie) => cookie.startsWith('csrf_token='))?.slice(11) ?? '');
    return data ? req.send(data) : req;
  };
  const contractPath = () => `/reservations/${id}/contract`;
  const read = async (): Promise<RentalContractDetail> => {
    const response = await call('get', contractPath()); expect(response.status).toBe(200); return response.body as RentalContractDetail;
  };
  const actPath = (stage: RentalActStage) => `/reservations/${id}/acts/${stage}`;
  const act = async (stage: RentalActStage): Promise<RentalActDetail> => {
    const response = await call('get', actPath(stage)); expect(response.status).toBe(200); return response.body as RentalActDetail;
  };
  const saveAct = async (stage: RentalActStage, slots: number[] = []) => {
    const current = await act(stage);
    const response = await call('put', actPath(stage), { revision: current.revision,
      campos: { ...current.campos, kilometraje: stage === 'entrega' ? 1000 : 1100, estadoGeneral: 'Vehículo revisado',
        recibidoPor: 'Cliente QA', entregadoPor: 'Operador QA', ...(stage === 'devolucion' ? { fecha: new Date().toISOString() } : {}) }, expectedPhotoSlots: slots });
    expect(response.status).toBe(200); return response.body as RentalActDetail;
  };
  const signAct = async (stage: RentalActStage) => {
    const current = await act(stage);
    const response = await call('post', `${actPath(stage)}/signature`, { revision: current.revision, nombre: 'Cliente QA', firma: signature });
    expect(response.status).toBe(200); return response.body as RentalActDetail;
  };
  const newBooking = async (direct = true, days = 1, start = Math.ceil((Date.now() + 60000) / 60000) * 60000) => {
    const arriendo = { requestId: randomUUID(), fleetVehicleId: vehicleId, clientId: null, nombre: 'Cliente QA contratos', rut: '', email: 'lifecycle@example.test',
      telefono: '', retiroAt: new Date(start).toISOString(), devolucionAt: new Date(start + days * 86400000).toISOString(),
      lugarRetiro: 'Central', lugarDevolucion: 'Central', precioDiario: 45000, cargos: [], notas: '' };
    const response = await call('post', direct ? '/contracts/direct' : '/reservations', direct ? { arriendo, tipo: 'normal' } : arriendo);
    expect(response.status).toBe(201); return direct ? response.body.reserva.id as number : response.body.id as number;
  };

  beforeAll(async () => {
    if (sequelize.getDatabaseName() !== 'unithor_test') throw new Error('Only unithor_test is allowed');
    for (const actor of ['admin', 'vendedor', 'mecanico', 'finanzas']) {
      const role = await Role.findOne({ where: { nombre: actor } }); if (!role) throw new Error('Missing role');
      const user = await User.create({ nombre: `QA Contratos ${actor}`, email: `qa-lifecycle-${actor}-${randomUUID()}@example.test`,
        roleId: role.id, passwordHash: await hashPassword(password), activo: true });
      users.set(actor, user); await login(actor);
    }
    vehicleId = (await FleetVehicle.create({ patente: 'QAC-085', marca: 'Toyota', modelo: 'QA', estadoOperativo: 'disponible', categoriaRentacar: 'sedan' })).id;
    await RentalVehicleTariff.create({ fleetVehicleId: vehicleId, tarifa: { tipoVehiculo: 'Sedán', precioDiario: 45000, seguro: 0, extra: 0, entrega: 0, devolucion: 0 } });
    const svg = Buffer.from('<svg width="400" height="130"><rect width="400" height="130" fill="white"/><path d="M30 95 Q60 10 105 78 T170 48 Q205 5 220 75 T350 55" fill="none" stroke="#122840" stroke-width="4"/></svg>');
    signature = `data:image/png;base64,${(await sharp(svg).png().toBuffer()).toString('base64')}`;
    blank = `data:image/png;base64,${(await sharp({ create: { width: 400, height: 130, channels: 3, background: 'white' } }).png().toBuffer()).toString('base64')}`;
  });
  afterAll(async () => {
    vi.useRealTimers();
    for (const row of await RentalContract.findAll({ where: { updatedBy: [...users.values()].map((user) => user.id) } })) if (row.signatureStorageKey) keys.add(row.signatureStorageKey);
    for (const row of await RentalAct.findAll()) if (row.signatureStorageKey) keys.add(row.signatureStorageKey);
    for (const row of await RentalActPhoto.findAll()) keys.add(row.storageKey);
    for (const row of await RentalDocument.findAll()) keys.add(row.storageKey);
    for (const row of await RentalAgreementBillingPayment.findAll()) keys.add(row.proofStorageKey);
    for (const key of keys) await removeStoredFile(key, false);
  });

  it('creates a normal draft and filters the contract directory by category/date only', async () => {
    id = await newBooking();
    expect(await read()).toMatchObject({ estado: 'borrador', tipo: 'normal', garantia: { estado: 'pendiente' }, balance: { total: 45000, pagado: 0, saldo: 45000 } });
    expect((await call('get', '/contracts?categoriaRentacar=sedan')).body.items.some((row: { id: number }) => row.id === id)).toBe(true);
    expect((await call('get', '/contracts?categoriaRentacar=suv-l')).body.items).toEqual([]);
    expect((await call('get', '/contracts?categoriaRentacar=sedan&q=QAC-085')).body.items).toContainEqual(expect.objectContaining({ id }));
    expect((await call('get', '/contracts?categoriaRentacar=sedan&q=sin-coincidencias')).body.items).toEqual([]);
    expect((await call('get', '/contracts?estado=activo')).status).toBe(400);
    expect((await call('get', contractPath(), undefined, 'mecanico')).status).toBe(403);
  });

  it('allows preparing delivery before the date, signature, and deposit; keeps multiple photos and invalidates their old signature', async () => {
    let current = await saveAct('entrega', [1, 2]);
    for (const slot of [1, 2]) {
      const session = cookies.get('admin')!;
      const response = await request(app).put(`${prefix}${actPath('entrega')}/photos/${slot}`).set('Cookie', session)
        .set('X-CSRF-Token', session.find((entry) => entry.startsWith('csrf_token='))!.slice(11)).field('revision', String(current.revision))
        .attach('file', await sharp({ create: { width: 60, height: 80, channels: 3, background: '#345678' } }).png().toBuffer(), 'auto.png');
      expect(response.status).toBe(200); current = response.body as RentalActDetail;
    }
    expect(current.fotos).toHaveLength(2);
    expect((await call('post', `${actPath('entrega')}/confirm`, { revision: current.revision })).status).toBe(409);
    expect((await read()).reserva.entregadoAt).toBeNull();
  });

  it('requires retained guarantee, saved card metadata and a nonblank signature; never counts the guarantee as payment', async () => {
    let current = await read();
    const cardImage = await sharp({ create: { width: 180, height: 110, channels: 3, background: '#224466' } }).jpeg().toBuffer();
    const cardUpload = (masked: boolean) => {
      const session = cookies.get('admin')!;
      const req = request(app).put(`${prefix}/reservations/${id}/documents/tarjeta_credito`).set('Cookie', session)
        .set('X-CSRF-Token', session.find((entry) => entry.startsWith('csrf_token='))!.slice(11)).field('revision', '0');
      if (masked) req.field('masked', '1');
      return req.attach('file', cardImage, 'tarjeta-enmascarada.jpg');
    };
    expect((await cardUpload(false)).status).toBe(400);
    expect((await cardUpload(true)).status).toBe(200);
    expect((await call('get', `/reservations/${id}/documents/tarjeta_credito`, undefined, 'mecanico')).status).toBe(403);
    expect((await call('get', `/reservations/${id}/documents/tarjeta_credito`)).status).toBe(200);
    expect((await call('post', `${contractPath()}/sign`, { revision: current.revision, nombre: 'Cliente QA', firma: signature })).status).toBe(409);
    expect((await call('post', `${contractPath()}/guarantee/retain`, { revision: current.revision })).status).toBe(422);
    const fields = { ...current.campos, montoGarantia: 300000, titularTarjeta: 'Cliente QA', marcaTarjeta: 'Visa', bancoTarjeta: 'Banco QA', ultimosCuatro: '4242', autorizacion: 'QA-085' };
    expect((await call('put', contractPath(), { revision: current.revision, campos: fields })).status).toBe(200);
    current = await read();
    expect((await call('post', `${contractPath()}/guarantee/retain`, { revision: current.revision })).status).toBe(200);
    current = await read();
    expect(current.balance).toMatchObject({ pagado: 0, saldo: 45000 });
    expect((await call('post', `${contractPath()}/sign`, { revision: current.revision, nombre: 'Cliente QA', firma: blank })).status).toBe(400);
    expect((await read()).firma).toBeNull();
    expect((await call('post', `${contractPath()}/sign`, { revision: current.revision, nombre: 'Cliente QA', firma: signature })).status).toBe(200);
    current = await read(); snapshot = current.signedSnapshot;
    expect(current).toMatchObject({ estado: 'activo', firma: { nombre: 'Cliente QA' }, garantia: { estado: 'retenida' } });
    expect((await call('put', contractPath(), { revision: current.revision, campos: fields })).status).toBe(409);
  });

  it('embeds the actual signature in the original signed PDF and requires a separate delivery signature', async () => {
    const response = await call('get', `${contractPath()}/pdf`); expect(response.status).toBe(200);
    const pdf = await PDFDocument.load(response.body as Uint8Array);
    expect(pdf.context.enumerateIndirectObjects().some(([, entry]) => entry instanceof PDFRawStream && entry.dict.get(PDFName.of('Subtype'))?.toString() === '/Image')).toBe(true);
    const booking = await RentalBooking.findByPk(id); if (!booking) throw new Error('Missing booking');
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(booking.retiroAt.getTime() + 60000); await login();
    expect((await call('post', `/reservations/${id}/actions/entregar`)).status).toBe(422);
    let delivery = await signAct('entrega');
    // A saved edit invalidates the previous act signature, while uploaded photos survive.
    delivery = await saveAct('entrega', [1, 2]); expect(delivery.firma).toBeFalsy(); expect(delivery.fotos).toHaveLength(2);
    expect((await call('post', `${actPath('entrega')}/confirm`, { revision: delivery.revision })).status).toBe(422);
    delivery = await signAct('entrega');
    expect((await call('post', `${actPath('entrega')}/confirm`, { revision: delivery.revision })).status).toBe(200);
    expect((await read()).reserva.entregadoAt).toBeTruthy();
  });

  it('requires a return signature, preserves the surcharge, and only the administrator can waive company delay', async () => {
    const current = await read(); vi.setSystemTime(Date.parse(current.reserva.devolucionAt) + 2 * 3600000);
    await login(); await login('vendedor');
    expect((await call('post', `/reservations/${id}/actions/devolver`, { notas: '' })).status).toBe(422);
    await saveAct('devolucion'); const returned = await signAct('devolucion');
    expect((await call('post', `${actPath('devolucion')}/confirm`, { revision: returned.revision })).status).toBe(200);
    expect(await read()).toMatchObject({ estado: 'devuelto_por_cobrar', reserva: { cierreDevolucion: { recargo: 22500 } }, balance: { total: 67500, saldo: 67500 } });
    expect((await call('post', `${contractPath()}/waive-delay`, { motivo: 'Retraso de la empresa' }, 'vendedor')).status).toBe(403);
    expect((await call('post', `${contractPath()}/waive-delay`, { motivo: 'Retraso de la empresa' })).status).toBe(200);
    expect(await read()).toMatchObject({ reserva: { cierreDevolucion: { recargo: 22500, exoneracion: { monto: 22500 } } }, balance: { total: 45000 } });
    expect((await read()).signedSnapshot).toEqual(snapshot);
  });

  it('requires payment before releasing guarantee and finalizing, with idempotent payments and terminal locks', async () => {
    let current = await read();
    expect((await call('post', `${contractPath()}/guarantee/release`, { revision: current.revision, referencia: 'LIB-085' })).status).toBe(409);
    const payment = { requestId: randomUUID(), monto: 45000, metodo: 'tarjeta', referencia: 'PAGO-085', notas: '' };
    expect((await call('post', `${contractPath()}/payments`, { ...payment, monto: 45001 })).status).toBe(422);
    payment.requestId = randomUUID();
    expect((await call('post', `${contractPath()}/payments`, payment)).status).toBe(200);
    expect((await call('post', `${contractPath()}/payments`, payment)).status).toBe(200);
    current = await read(); expect(current.balance).toMatchObject({ saldo: 0, pagado: 45000 }); expect(current.balance!.pagos).toHaveLength(1);
    expect((await call('post', `${contractPath()}/finalize`, { revision: current.revision })).status).toBe(409);
    expect((await call('post', `${contractPath()}/guarantee/release`, { revision: current.revision, referencia: 'LIB-085' })).status).toBe(200);
    current = await read(); expect(current.estado).toBe('devuelto_por_cobrar');
    expect((await call('post', `${contractPath()}/finalize`, { revision: current.revision })).status).toBe(200);
    current = await read(); expect(current.estado).toBe('finalizado');
    expect((await call('post', `${contractPath()}/charges`, { requestId: randomUUID(), nombre: 'Cambio tardío', monto: 1000 })).status).toBe(409);
    expect((await call('put', contractPath(), { revision: current.revision, campos: current.campos })).status).toBe(409);
  });

  it('automatically forfeits a confirmed no-show deposit exactly once after two hours, but leaves unpaid drafts intact', async () => {
    vi.useRealTimers(); await login();
    const unpaid = await newBooking(false); const confirmed = await newBooking(false);
    const past = new Date(Date.now() - 2 * 3600000 - 1000);
    await RentalBooking.update({ retiroAt: past }, { where: { id: [unpaid, confirmed] } });
    await RentalBooking.update({ deposito: { monto: 10000, banco: 'QA', referencia: 'DEP' }, depositoConfirmadoAt: new Date(), depositoInformadoAt: new Date() }, { where: { id: confirmed } });
    const originalId = id; id = unpaid;
    expect((await read()).estado).toBe('borrador');
    expect(await processRentalNoShows()).toBe(1); expect(await processRentalNoShows()).toBe(0);
    id = confirmed; expect(await read()).toMatchObject({ estado: 'anulado', reserva: { estado: 'vencido', deposito: { monto: 10000 } }, balance: { total: 10000, pagado: 10000, saldo: 0 } });
    expect((await read()).reserva.depositoPerdidoAt).toBeTruthy();
    expect(await RentalContractEvent.count({ where: { reservationId: confirmed, kind: 'no_presentacion' } })).toBe(1);
    await ensureLifecycle(sequelize.getQueryInterface());
    expect((await read()).reserva.depositoPerdidoAt).toBeTruthy(); id = originalId;
  });

  it('requires distinct approvals and bills a signed annual convenio in twelve monthly periods', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-15T11:50:00Z'));
    await login();
    await login('finanzas');
    await login('vendedor');
    const company = { nombre: `Empresa QA Convenio ${randomUUID()}`, rut: '76.521.653-7', email: 'convenio@example.test' };
    const registered = await call('post', '/agreements', company, 'finanzas');
    expect(registered.status, JSON.stringify(registered.body)).toBe(201);
    const agreementClientId = registered.body.clientId as number;
    expect(await Client.findOne({ where: { nombre: company.nombre } })).toBeNull();
    expect((await call('post', '/agreements', { ...company, rut: '765216537' }, 'finanzas')).status).toBe(409);
    const path = `/agreements/${agreementClientId}`;
    const draft = { tipo: 'convenio', agreementClientId, tarifaMensual: 195000, arriendo: {
      requestId: randomUUID(), fleetVehicleId: vehicleId, clientId: null,
      nombre: company.nombre, rut: company.rut, email: company.email, telefono: '',
      retiroAt: '2027-01-15T12:00:00Z', devolucionAt: '2028-01-15T12:00:00Z',
      lugarRetiro: 'Central', lugarDevolucion: 'Central', precioDiario: 45000, cargos: [], notas: '',
    } };
    const decision = (etapa: string, actor: string) => call('post', `${path}/decisions`, { etapa, decision: 'aprobar', motivo: 'Antecedentes revisados' }, actor);
    expect((await decision('admin', 'admin')).status).toBe(409);
    expect((await decision('finanzas', 'admin')).status).toBe(403);
    expect((await decision('finanzas', 'finanzas')).status).toBe(200);
    expect((await call('post', '/contracts/direct', draft)).status).toBe(409);
    expect((await call('get', '/agreements/clients?q=Empresa%20QA')).body.items).toEqual([]);
    expect((await decision('admin', 'admin')).status).toBe(200);
    expect((await call('get', `${path}/eligibility`)).body).toEqual({ aprobado: true });
    expect((await call('get', `${path}/eligibility`, undefined, 'vendedor')).status).toBe(403);
    expect((await call('get', path, undefined, 'vendedor')).status).toBe(403);
    expect((await call('get', '/agreements/clients?q=Empresa%20QA')).body.items).toEqual([
      expect.objectContaining({ clientId: agreementClientId, nombre: company.nombre }),
    ]);
    const created = await call('post', '/contracts/direct', draft);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    id = created.body.reserva.id;
    expect(await RentalBooking.findByPk(id)).toMatchObject({ agreementClientId, clientId: null });
    let current = await read();
    const campos = { ...current.campos, montoGarantia: 300000, titularTarjeta: 'Representante',
      marcaTarjeta: 'Visa', ultimosCuatro: '4242', autorizacion: 'TERMINAL-QA' };
    expect((await call('put', contractPath(), { revision: current.revision, campos })).status).toBe(200);
    current = await read();
    expect((await call('post', `${contractPath()}/sign`, { revision: current.revision, nombre: 'Representante', firma: signature })).status).toBe(409);
    expect((await call('post', `${contractPath()}/guarantee/retain`, { revision: current.revision })).status).toBe(200);
    current = await read();
    const signed = await call('post', `${contractPath()}/sign`, { revision: current.revision, nombre: 'Representante', firma: signature });
    expect(signed.status, JSON.stringify(signed.body)).toBe(200);
    expect(await read()).toMatchObject({ estado: 'activo', balance: { total: 2340000, pagado: 0, depositoAplicado: 0 } });
    const billingPath = `${path}/billing`;
    const schedule = (await call('get', billingPath, undefined, 'finanzas')).body.items;
    expect(schedule).toHaveLength(12);
    expect(schedule[0]).toMatchObject({ desde: '2027-01-15', hasta: '2027-02-15', facturarAt: '2027-02-15', monto: 195000 });
    expect(schedule[11]).toMatchObject({ desde: '2027-12-15', hasta: '2028-01-15', facturarAt: '2028-01-15' });

    vi.setSystemTime(new Date('2027-01-15T12:01:00Z'));
    await saveAct('entrega');
    const delivery = await signAct('entrega');
    expect((await call('post', `${actPath('entrega')}/confirm`, { revision: delivery.revision })).status).toBe(200);
    const first = `${billingPath}/${schedule[0].id}`;
    const invoice = () => call('post', `${first}/invoice`, undefined, 'finanzas').field('folio', 'F-100').field('fecha', '2027-02-15');
    expect((await invoice()).status).toBe(409);
    vi.setSystemTime(new Date('2027-02-15T12:01:00Z'));
    await login();
    await login('finanzas');
    expect((await invoice()).status).toBe(200);
    const payment = (requestId: string, monto: number) => call('post', `${first}/payments`, undefined, 'finanzas')
      .field('requestId', requestId).field('fecha', '2027-02-15').field('metodo', 'transferencia').field('monto', String(monto))
      .field('referencia', 'ABONO QA').attach('file', Buffer.from(signature.split(',')[1]!, 'base64'), 'comprobante.png');
    const paymentId = randomUUID();
    expect((await payment(paymentId, 50000)).status).toBe(200);
    expect((await payment(paymentId, 50000)).status).toBe(200);
    const paid = await payment(randomUUID(), 145000);
    expect(paid.status).toBe(200);
    expect(paid.body).toMatchObject({ saldo: 0, estado: 'pagado' });
    expect(paid.body.pagos).toHaveLength(2);
    expect(await read()).toMatchObject({ balance: { pagado: 195000, saldo: 2145000 } });
  });

  it('fixes the actual delivery-day UF without modifying the signed contract or double-charging on retry', async () => {
    const reservationDate = '2027-04-01';
    const deliveryDate = '2027-04-02';
    vi.useRealTimers();
    await ensureUf(sequelize.getQueryInterface());
    await UfRate.bulkCreate([{ fecha: reservationDate, valor: 40_000 }, { fecha: deliveryDate, valor: 41_000 }]);
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vehicleId = (await FleetVehicle.create({ patente: 'QA089U', estadoOperativo: 'disponible', categoriaRentacar: 'sedan' })).id;
      await RentalVehicleTariff.create({ fleetVehicleId: vehicleId, tarifa: {
        tipoVehiculo: 'Sedán', precioDiario: 45_000, precioMensualUF: 40, seguro: 0, extra: 0, entrega: 0, devolucion: 0,
      } });
      vi.setSystemTime(new Date(`${reservationDate}T16:00:00Z`));
      await login();
      const deliveryAt = Date.parse(`${deliveryDate}T16:00:00Z`);
      id = await newBooking(true, 30, deliveryAt);
      let current = await read();
      expect(current.reserva.detalle.total).toBe(1_600_000);
      const campos = { ...current.campos, montoGarantia: 300_000, titularTarjeta: 'Cliente QA',
        marcaTarjeta: 'Visa', ultimosCuatro: '4242', autorizacion: 'UF-QA' };
      expect((await call('put', contractPath(), { revision: current.revision, campos })).status).toBe(200);
      current = await read();
      expect((await call('post', `${contractPath()}/guarantee/retain`, { revision: current.revision })).status).toBe(200);
      current = await read();
      expect((await call('post', `${contractPath()}/sign`, { revision: current.revision, nombre: 'Cliente QA', firma: signature })).status).toBe(200);
      const signed = (await read()).signedSnapshot;

      vi.setSystemTime(deliveryAt);
      await login();
      await saveAct('entrega');
      const delivery = await signAct('entrega');
      const confirm = () => call('post', `${actPath('entrega')}/confirm`, { revision: delivery.revision });
      const confirmed = await confirm();
      expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
      expect((await confirm()).status).toBe(200);
      expect(await act('entrega')).toMatchObject({ estado: 'confirmada', snapshot: { total: 1_600_000 } });
      current = await read();
      expect(current.reserva.detalle).toMatchObject({
        uf: { fecha: deliveryDate, valor: 41_000 },
        ufReserva: { fecha: reservationDate, valor: 40_000 },
        renta: { meses: 1, subtotal: 1_640_000 }, total: 1_640_000,
      });
      expect(current.balance?.total).toBe(1_640_000);
      expect(current.signedSnapshot).toEqual(signed);
    } finally {
      vi.useRealTimers();
      await UfRate.destroy({ where: { fecha: [reservationDate, deliveryDate] } });
    }
  });
});
