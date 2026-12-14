// DB integration: run only serially and only after the coordinating agent authorizes it.
import { randomUUID } from 'node:crypto';

import { createDefaultRentalConfiguration, toRentalLocalTime } from '@unithor/shared';
import ExcelJS from 'exceljs';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { sequelize } from '../../config/database.js';
import { env } from '../../config/env.js';
import { app } from '../../main.js';
import { Client } from '../../models/Client.js';
import { CustomerEmail } from '../../models/CustomerEmail.js';
import { FleetVehicle } from '../../models/FleetVehicle.js';
import { RefreshToken } from '../../models/RefreshToken.js';
import { RentalBooking, RentalVehicleTariff } from '../../models/Rental.js';
import { RentalCategoryImage } from '../../models/RentalCategoryImage.js';
import { RentalConfiguration } from '../../models/RentalConfiguration.js';
import { RentalCustomer } from '../../models/RentalCustomer.js';
import { RentalQuotation } from '../../models/RentalQuotation.js';
import { Role } from '../../models/Role.js';
import { User } from '../../models/User.js';
import { removeStoredFile, storeFile } from '../../services/file-storage.service.js';
import { rentalTariffRevision } from '../../services/rental.service.js';
import { hashPassword } from '../../utils/password.js';

import type { CreateRentalQuotation, RentalQuotation as RentalQuotationDto, RentalTariff } from '@unithor/shared';

const smtp = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail: smtp.send, close: vi.fn() }) } }));
const base = '/api/rent-a-car/quotations';
const tariff: RentalTariff = { tipoVehiculo: 'Pickup QA', tamano: 'L', precioDiario: 50000, seguro: 5000, extra: 0, entrega: 8000, devolucion: 0 };

describe('Cotizaciones Rent a Car — integración SQL serial', () => {
  const users: number[] = []; const vehicles: number[] = []; const clients: number[] = []; const files: string[] = [];
  const rentalCustomers: number[] = [];
  const cookies = new Map<string, string[]>();
  const originalMail = { enabled: env.MAIL_ENABLED, from: env.MAIL_FROM_ADDRESS };
  let vehicleId: number;
  let tag: string;
  const as = (call: request.Test, actor = 'admin') => {
    const session = cookies.get(actor) ?? [];
    return call.set('Cookie', session).set('X-CSRF-Token', session.find((entry) => entry.startsWith('csrf_token='))?.slice(11) ?? '');
  };
  const payload = (patch: Partial<CreateRentalQuotation> = {}): CreateRentalQuotation => {
    const start = Date.now() + 2 * 86400000;
    return {
      requestId: randomUUID(), fleetVehicleId: vehicleId, clientId: null, nombre: `ClienteQA ${tag}`, rut: '', email: 'qa@example.com', telefono: '',
      retiroAt: new Date(start).toISOString(), devolucionAt: new Date(start + 2 * 86400000).toISOString(),
      lugarRetiro: 'Central', lugarDevolucion: 'Central', precioDiario: 45000, cargos: ['seguro'], notas: 'Cotización QA',
      configurationRevision: 1, tariffRevision: rentalTariffRevision(tariff), ...patch,
    };
  };
  const create = (input = payload()) => as(request(app).post(base)).send(input);
  const get = (path = '') => as(request(app).get(`${base}${path}`));
  const edit = (quote: RentalQuotationDto, input = quote.input, revision = quote.revision) =>
    as(request(app).put(`${base}/${quote.id}`)).send({ revision, input });
  const convert = (quote: RentalQuotationDto, revision = quote.revision) =>
    as(request(app).post(`${base}/${quote.id}/reservation`)).send({ revision });

  beforeAll(async () => {
    if (sequelize.getDatabaseName() !== 'unithor_test') throw new Error('Las pruebas requieren unithor_test');
    env.MAIL_ENABLED = true; env.MAIL_FROM_ADDRESS = 'rentals@example.com';
    const password = 'RentalQuoteQA2026!'; const passwordHash = await hashPassword(password);
    for (const actor of ['admin', 'vendedor']) {
      const role = await Role.findOne({ where: { nombre: actor } });
      if (!role) throw new Error('Falta el rol de pruebas');
      const user = await User.create({ nombre: 'QA cotizaciones RAC', email: `qa-cot-${randomUUID()}@example.com`, roleId: role.id, passwordHash, activo: true });
      users.push(user.id);
      const login = await request(app).post('/api/auth/login').send({ email: user.email, password }); expect(login.status).toBe(200);
      const header = login.headers['set-cookie'] as unknown;
      cookies.set(actor, (Array.isArray(header) ? header as string[] : []).map((value) => value.split(';')[0]));
    }
  });
  beforeEach(async () => {
    tag = randomUUID().slice(0, 8);
    const vehicle = await FleetVehicle.create({ patente: `QAAB-${tag}`, marca: 'Toyota', modelo: 'Hilux QA', propietario: 'PROPIETARIO PRIVADO QA', estadoOperativo: 'disponible' });
    vehicleId = vehicle.id; vehicles.push(vehicleId);
    await RentalVehicleTariff.upsert({ fleetVehicleId: vehicleId, tarifa: tariff });
    const configuration = createDefaultRentalConfiguration();
    configuration.conceptos.push({ id: 'silla', nombre: 'Silla infantil QA', categoria: 'extra', cobro: 'diario', precio: 2500, activo: true });
    await RentalConfiguration.update({ revision: 1, configuration }, { where: { id: 1 } });
  });
  afterAll(async () => {
    env.MAIL_ENABLED = originalMail.enabled; env.MAIL_FROM_ADDRESS = originalMail.from;
    // FK order is intentional: quotations reference bookings, clients, fleet and creators.
    await RentalQuotation.destroy({ where: { createdBy: users } });
    const references = await RentalCategoryImage.findAll({ where: { createdBy: users } });
    files.push(...references.map((image) => image.storageKey));
    await RentalCategoryImage.destroy({ where: { createdBy: users } });
    await CustomerEmail.destroy({ where: { kind: 'rental_reservation', requestedBy: users } });
    await RentalBooking.destroy({ where: { createdBy: users } });
    await RentalVehicleTariff.destroy({ where: { fleetVehicleId: vehicles } });
    await FleetVehicle.destroy({ where: { id: vehicles }, force: true });
    await Client.destroy({ where: { id: clients }, force: true });
    await RentalCustomer.destroy({ where: { id: rentalCustomers } });
    await RefreshToken.destroy({ where: { userId: users } }); await User.destroy({ where: { id: users }, force: true });
    for (const key of files) await removeStoredFile(key, false);
  });

  it('uploads category references atomically, retries safely and preserves the saved PDF after removing an image', async () => {
    await FleetVehicle.update({ categoriaRentacar: 'sedan' }, { where: { id: vehicleId } });
    const image1 = await sharp({ create: { width: 260, height: 120, channels: 3, background: '#123b71' } }).png().toBuffer();
    const image2 = await sharp({ create: { width: 90, height: 220, channels: 3, background: '#b3e4d8' } }).jpeg().toBuffer();
    const imageBase = '/api/rent-a-car';
    const send = (requestId: string, second = image2) => as(request(app).post(`${imageBase}/categories/sedan/images`))
      .field('requestId', requestId)
      .attach('files', image1, { filename: 'referencia-horizontal.png', contentType: 'image/png' })
      .attach('files', second, { filename: 'referencia-vertical.jpg', contentType: 'image/jpeg' });
    const invalid = await send(randomUUID(), Buffer.from('not an image'));
    expect(invalid.status).toBe(400);
    expect(await RentalCategoryImage.count()).toBe(0);
    const batch = randomUUID();
    const upload = await send(batch);
    expect(upload.status, JSON.stringify(upload.body)).toBe(201);
    expect(upload.body).toMatchObject({ maxImages: 6, items: [
      { categoryId: 'sedan', nombre: 'referencia-horizontal.png' }, { categoryId: 'sedan', nombre: 'referencia-vertical.jpg' },
    ] });
    expect(JSON.stringify(upload.body)).not.toContain('storageKey');
    const repeat = await send(batch);
    expect(repeat.status).toBe(201); expect(repeat.body.items).toEqual(upload.body.items);
    expect(await RentalCategoryImage.count()).toBe(2);
    expect((await request(app).get(`${imageBase}/category-images`)).status).toBe(401);
    expect((await as(request(app).get(`${imageBase}/category-images`), 'vendedor')).status).toBe(403);
    expect((await as(request(app).delete(`${imageBase}/categories/sedan/images/${upload.body.items[0].id}`), 'vendedor')).status).toBe(403);
    expect((await as(request(app).get(upload.body.items[0].url))).headers['content-type']).toContain('image/webp');
    const available = await as(request(app).get(`${imageBase}/vehicles`));
    expect(available.status).toBe(200);
    const liveTariffRevision = available.body.find((vehicle: { id: number }) => vehicle.id === vehicleId).tariffRevision;
    const created = await create(payload({ tariffRevision: liveTariffRevision }));
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const quote = created.body as RentalQuotationDto;
    expect(quote.detalle.imagenesReferenciales).toEqual(upload.body.items);
    expect((await send(randomUUID())).status).toBe(201);
    expect((await send(randomUUID())).status).toBe(201);
    expect((await send(randomUUID())).status).toBe(409);
    expect(await RentalCategoryImage.count({ where: { categoryId: 'sedan', archivedAt: null } })).toBe(6);
    const removed = await as(request(app).delete(`${imageBase}/categories/sedan/images/${upload.body.items[0].id}`));
    expect(removed.status).toBe(200); expect(removed.body.items).toHaveLength(5);
    expect((await get(`/${quote.id}`)).body.detalle.imagenesReferenciales).toHaveLength(2);
    const edited = await edit(quote, { ...quote.input, notas: 'Observación editada sin reemplazar imágenes' });
    expect(edited.status, JSON.stringify(edited.body)).toBe(200);
    expect(edited.body.detalle.imagenesReferenciales).toEqual(quote.detalle.imagenesReferenciales);
    const pdf = await get(`/${quote.id}/pdf`);
    expect(pdf.status, JSON.stringify(pdf.body)).toBe(200);
    const document = await PDFDocument.load(pdf.body);
    const imageObjects = document.context.enumerateIndirectObjects().filter(([, value]) => value.toString().includes('/Subtype /Image'));
    expect(imageObjects.length).toBeGreaterThanOrEqual(2);
    expect((await as(request(app).get(upload.body.items[0].url))).status).toBe(200);
    expect((await send(batch)).status).toBe(409);
    files.push(...(await RentalCategoryImage.findAll({ where: { createdBy: users } })).map((image) => image.storageKey));
    await RentalCategoryImage.destroy({ where: { createdBy: users } });
  });

  it('registers and finds a private rental customer and derives charges from the schedule', async () => {
    const name = `Cliente exclusivo ${tag}`;
    const email = `exclusivo_${tag}@example.com`;
    const phone = '+56 9 1234-5678';
    const customer = await as(request(app).post(`${base}/clients`)).send({
      nombre: name, rut: '', email, telefono: phone,
    });
    expect(customer.status, JSON.stringify(customer.body)).toBe(201);
    rentalCustomers.push(customer.body.id);
    expect(await Client.findOne({ where: { nombre: name } })).toBeNull();
    expect((await get(`/clients?q=${tag}`)).body).toEqual([expect.objectContaining({ id: customer.body.id, nombre: name })]);
    const lookup = '/api/rent-a-car/clients';
    for (const q of [email, '912345678']) {
      const results = await as(request(app).get(lookup)).query({ q, incluir: 'rent_a_car' });
      expect(results.status, JSON.stringify(results.body)).toBe(200);
      expect(results.body).toContainEqual({ id: customer.body.id, nombre: name, email, rut: null, telefono: phone, origen: 'rent_a_car' });
      expect((await as(request(app).get(`${base}/clients`)).query({ q })).body)
        .toContainEqual(expect.objectContaining({ id: customer.body.id, nombre: name }));
    }
    const input = payload({ rentalClientId: customer.body.id, lugarRetiroId: 'central', lugarDevolucionId: 'central',
      horarioRetiro: 'normal', horarioDevolucion: 'normal', cargos: [] });
    const configuration = createDefaultRentalConfiguration();
    configuration.horario = { dias: {}, feriados: [toRentalLocalTime(new Date(input.devolucionAt)).slice(0, 10)] };
    configuration.lugares[0].entregaFueraHorario = 12000;
    configuration.lugares[0].devolucionFueraHorario = 15000;
    configuration.lugares[0].devolucionFeriado = 18000;
    await RentalConfiguration.update({ configuration }, { where: { id: 1 } });
    const response = await create(input);
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    expect(response.body).toMatchObject({
      clientId: null,
      input: { rentalClientId: customer.body.id, horarioRetiro: 'fueraHorario', horarioDevolucion: 'feriado' },
      detalle: { nombre: name, cargos: { entrega: 12000, devolucion: 18000 }, total: 120000 },
    });
    configuration.horario.feriados = [];
    await RentalConfiguration.update({ configuration }, { where: { id: 1 } });
    const reservation = await as(request(app).post('/api/rent-a-car/reservations')).send({
      ...payload({ lugarRetiroId: 'central', lugarDevolucionId: 'central', cargos: [] }), nombre: name, email, telefono: phone,
    });
    expect(reservation.status, JSON.stringify(reservation.body)).toBe(201);
    expect(reservation.body.detalle).toMatchObject({
      horarioRetiro: 'fueraHorario', horarioDevolucion: 'fueraHorario',
      cargos: { entrega: 12000, devolucion: 15000 }, total: 117000,
    });
  });

  it('protege lecturas/escrituras/exportaciones y fotos sin conceder permisos', async () => {
    const calls = [
      ['get', ''], ['post', ''], ['get', '/1'], ['put', '/1'], ['post', '/1/cancel'], ['post', '/1/reservation'],
      ['get', '/excel'], ['get', '/pdf'], ['get', '/1/pdf'],
    ] as const;
    for (const [method, path] of calls) {
      const anonymous = await request(app)[method](`${base}${path}`);
      expect(anonymous.status).toBe(method === 'get' ? 401 : 403);
      if (method !== 'get') expect(anonymous.body.error.code).toBe('CSRF_INVALID');
      expect((await as(request(app)[method](`${base}${path}`), 'vendedor')).status).toBe(403);
    }
    const photo = `/api/rent-a-car/vehicles/${vehicleId}/photo`;
    expect((await request(app).get(photo)).status).toBe(401); expect((await as(request(app).get(photo), 'vendedor')).status).toBe(403);
  });

  it('crea, lee, edita y cancela sin crear reserva, correo o bloqueo de inventario', async () => {
    const bookingsBefore = await RentalBooking.count(); const emailsBefore = await CustomerEmail.count();
    const data = { ...payload({ extras: [{ conceptoId: 'silla', cantidad: 2 }] }), detalle: { total: 1 }, total: 1, tamano: 'S' };
    const response = await create(data); expect(response.status).toBe(201);
    const quote = response.body as RentalQuotationDto;
    expect(quote).toMatchObject({ revision: 1, estado: 'cotizada', reservationId: null, detalle: { total: 105000, tamano: 'L', dias: 2 } });
    expect(quote.input).not.toHaveProperty('detalle'); expect(quote.input).not.toHaveProperty('total'); expect(quote.input).not.toHaveProperty('tamano');
    expect((await get(`/${quote.id}`)).body).toEqual(quote);
    expect((await create(quote.input)).body.id).toBe(quote.id);
    const updated = await edit(quote, { ...quote.input, precioDiario: 47000 }); expect(updated.status).toBe(200); expect(updated.body.revision).toBe(2);
    expect((await edit(quote)).body.error.code).toBe('RENTAL_QUOTATION_REVISION');
    const cancelled = await as(request(app).post(`${base}/${quote.id}/cancel`)).send({ revision: 2 });
    expect(cancelled.status).toBe(200); expect(cancelled.body).toMatchObject({ revision: 3, estado: 'cancelada' });
    expect(await RentalQuotation.findByPk(quote.id)).not.toBeNull();
    expect((await convert(cancelled.body)).status).toBe(409);
    expect((await as(request(app).delete(`${base}/${quote.id}`))).status).toBe(404);
    expect(await RentalBooking.count()).toBe(bookingsBefore); expect(await CustomerEmail.count()).toBe(emailsBefore); expect(smtp.send).not.toHaveBeenCalled();
  });

  it('preserva precios/etiquetas/tamaño históricos y rechaza token tarifario y configuración obsoletos al editar', async () => {
    const quote = (await create(payload({ extras: [{ conceptoId: 'silla', cantidad: 2 }] }))).body as RentalQuotationDto;
    await RentalVehicleTariff.update({ tarifa: { ...tariff, seguro: 99000, tipoVehiculo: 'Nuevo tipo', tamano: 'XL' } }, { where: { fleetVehicleId: vehicleId } });
    const staleTariff = await edit(quote); expect(staleTariff.status).toBe(409); expect(staleTariff.body.error.code).toBe('RENTAL_TARIFF_CHANGED');
    const record = await RentalConfiguration.findByPk(1); const configuration = structuredClone(record!.configuration);
    configuration.conceptos[0].nombre = 'Seguro actualizado'; await record!.update({ revision: 2, configuration });
    const staleConfig = await edit(quote, { ...quote.input, tariffRevision: undefined });
    expect(staleConfig.status).toBe(409); expect(staleConfig.body.error.code).toBe('RENTAL_CONFIGURATION_CHANGED');
    expect((await get(`/${quote.id}`)).body.detalle).toEqual(quote.detalle);
    const reservation = await convert(quote); expect(reservation.status).toBe(201); expect(reservation.body.detalle).toEqual(quote.detalle);
    expect((await edit({ ...quote, revision: 2 })).status).toBe(409);
    expect((await as(request(app).post(`${base}/${quote.id}/cancel`)).send({ revision: 2 })).status).toBe(409);
  });

  it('convierte concurrentemente una sola vez con un correo, incluso reintentando revisión anterior', async () => {
    const quote = (await create()).body as RentalQuotationDto;
    const emailsBefore = await CustomerEmail.count(); const bookingsBefore = await RentalBooking.count();
    const replies = await Promise.all([convert(quote), convert(quote)]);
    expect(replies.map((response) => response.status)).toEqual([201, 201]); expect(replies[0].body.id).toBe(replies[1].body.id);
    expect(await RentalBooking.count()).toBe(bookingsBefore + 1); expect(await CustomerEmail.count()).toBe(emailsBefore + 1);
    const linked = (await get(`/${quote.id}`)).body as RentalQuotationDto;
    expect(linked).toMatchObject({ estado: 'reservada', revision: 2, reservationId: replies[0].body.id, reservationCodigo: replies[0].body.codigo });
    expect((await RentalBooking.findByPk(linked.reservationId!))!.requestId).not.toBe(quote.input.requestId);
    expect((await convert(quote, 1)).body.id).toBe(linked.reservationId); expect(await CustomerEmail.count()).toBe(emailsBefore + 1);
    expect(smtp.send).not.toHaveBeenCalled();
  });

  it('no reutiliza otra reserva que tenga el UUID de la solicitud de cotización', async () => {
    const data = payload();
    const independent = await as(request(app).post('/api/rent-a-car/reservations')).send(data); expect(independent.status).toBe(201);
    const quote = (await create(data)).body as RentalQuotationDto;
    const converted = await convert(quote); expect(converted.status).toBe(201); expect(converted.body.id).not.toBe(independent.body.id);
  });

  it('rechaza flota deshabilitada, cliente eliminado, retiro pasado y ocupación confirmada al convertir', async () => {
    const quote = (await create()).body as RentalQuotationDto;
    expect((await convert(quote, 9)).body.error.code).toBe('RENTAL_QUOTATION_REVISION');
    await FleetVehicle.update({ estadoOperativo: 'en_mantencion' }, { where: { id: vehicleId } });
    expect((await convert(quote)).status).toBe(409);
    await FleetVehicle.update({ estadoOperativo: 'disponible' }, { where: { id: vehicleId } });
    const independent = await as(request(app).post('/api/rent-a-car/reservations')).send(payload()); expect(independent.status).toBe(201);
    await RentalBooking.update({ depositoConfirmadoAt: new Date() }, { where: { id: independent.body.id } });
    const conflict = await convert(quote); expect(conflict.status).toBe(409);
    expect((await get(`/${quote.id}`)).body.reservationId).toBeNull();
    await RentalBooking.update({ canceladoAt: new Date() }, { where: { id: independent.body.id } });
    const client = await Client.create({ nombre: 'Cliente cotización QA', email: 'qa@example.com', rut: null, telefono: null, direccion: null }); clients.push(client.id);
    const withClient = (await create(payload({ clientId: client.id }))).body as RentalQuotationDto;
    await client.destroy(); expect((await convert(withClient)).status).toBe(404);
    await RentalQuotation.update({ input: { ...quote.input, retiroAt: new Date(Date.now() - 86400000).toISOString() } }, { where: { id: quote.id } });
    const past = await convert(quote); expect(past.status).toBe(422); expect(past.body.error.message).toContain('Edita las fechas');
  });

  it('valida input, correo obligatorio, revisiones, identificadores y flota activa', async () => {
    expect((await create({ ...payload(), email: '' })).status).toBe(400);
    const invalid = payload(); invalid.devolucionAt = invalid.retiroAt;
    expect((await create(invalid)).status).toBe(400);
    expect((await create(payload({ configurationRevision: 99 }))).status).toBe(409);
    await FleetVehicle.update({ estadoOperativo: 'dado_de_baja' }, { where: { id: vehicleId } });
    expect((await create()).status).toBe(409);
    expect((await get('/0')).status).toBe(400); expect((await get('/invalid')).status).toBe(400); expect((await get('/2147483647')).status).toBe(404);
    expect((await as(request(app).post(`${base}/1/reservation`)).send({ revision: 0 })).status).toBe(400);
  });

  it('filtra con SQL por nombre/patente sin mayúsculas, estado, tamaño histórico y día civil Santiago', async () => {
    const quotes: RentalQuotationDto[] = [];
    for (let index = 0; index < 3; index++) quotes.push((await create()).body as RentalQuotationDto);
    for (const [index, instant] of ['2026-12-07T03:00:00Z', '2026-12-08T02:59:59Z', '2026-12-08T03:00:00Z'].entries()) {
      // Raw SQL replacements escape Date in the host zone; store explicit UTC as the ORM does.
      await sequelize.query('UPDATE rental_quotations SET created_at = :instant WHERE id = :id', {
        replacements: { instant: new Date(instant).toISOString().slice(0, 19).replace('T', ' '), id: quotes[index].id },
      });
    }
    await RentalVehicleTariff.update({ tarifa: { ...tariff, tamano: 'S' } }, { where: { fleetVehicleId: vehicleId } });
    const query = `?q=${encodeURIComponent(`clienteqa ${tag}`)}&estado=cotizada&tamano=L&fechaDesde=2026-12-07&fechaHasta=2026-12-07`;
    const filtered = await get(query); expect(filtered.status).toBe(200); expect(filtered.body.total).toBe(2);
    expect(filtered.body.items.map((quote: RentalQuotationDto) => quote.id).sort()).toEqual(quotes.slice(0, 2).map((quote) => quote.id).sort());
    const plateSearch = await get(`?q=qaab-${tag}`); expect(plateSearch.body.total).toBe(3);
    expect((await get(`?q=${quotes[0].codigo}`)).body.items[0].id).toBe(quotes[0].id);
    await as(request(app).post(`${base}/${quotes[0].id}/cancel`)).send({ revision: 1 });
    expect((await get(`?q=${tag}&estado=cancelada`)).body.total).toBe(1);
    const reserved = await convert(quotes[1]); expect(reserved.status).toBe(201);
    expect((await get(`?q=${tag}&estado=reservada`)).body.items[0].reservationId).toBe(reserved.body.id);
    expect((await get('?fechaDesde=2026-12-08&fechaHasta=2026-12-07')).status).toBe(400);
  });

  it('pagina en SQL y exporta todas las páginas filtradas; PDF en línea y Excel adjunto', async () => {
    for (let index = 0; index < 22; index++) expect((await create()).status).toBe(201);
    const first = await get(`?q=${tag}`); expect(first.body).toMatchObject({ total: 22, page: 1, pageSize: 20 }); expect(first.body.items).toHaveLength(20);
    const second = await get(`?q=${tag}&page=2`); expect(second.body.items).toHaveLength(2);
    const excel = await get(`/excel?q=${tag}&page=2`).buffer(true).parse((response, done) => {
      const chunks: Buffer[] = []; response.on('data', (chunk: Buffer) => chunks.push(chunk)); response.on('end', () => done(null, Buffer.concat(chunks)));
    });
    expect(excel.status).toBe(200); expect(excel.headers['content-disposition']).toMatch(/^attachment/);
    const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(excel.body); expect(workbook.getWorksheet('Datos')!.rowCount).toBe(23);
    for (const path of [`/pdf?q=${tag}&page=2`, `/${first.body.items[0].id}/pdf`]) {
      const pdf = await get(path); expect(pdf.status).toBe(200); expect(pdf.headers['content-disposition']).toMatch(/^inline/);
      expect(pdf.headers['cache-control']).toBe('private, no-store'); expect((await PDFDocument.load(pdf.body)).getPageCount()).toBeGreaterThan(0);
    }
    expect(JSON.stringify(first.body)).not.toMatch(/PROPIETARIO PRIVADO|storageKey|createdBy/);
  });

  it('sirve la foto WebP privada y responde 404 para flota inactiva, borrada o sin foto', async () => {
    const key = `fleet-photos/${vehicleId}/quote-qa.webp`; files.push(key);
    const bytes = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#112233' } }).webp().toBuffer();
    await storeFile(key, bytes, 'image/webp'); await FleetVehicle.update({ fotoStorageKey: key }, { where: { id: vehicleId } });
    const path = `/api/rent-a-car/vehicles/${vehicleId}/photo`;
    const photo = await as(request(app).get(path)); expect(photo.status).toBe(200); expect(photo.body).toEqual(bytes);
    expect(photo.headers).toMatchObject({ 'content-type': 'image/webp', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
    await FleetVehicle.update({ estadoOperativo: 'en_mantencion' }, { where: { id: vehicleId } }); expect((await as(request(app).get(path))).status).toBe(404);
    await FleetVehicle.update({ estadoOperativo: 'disponible', fotoStorageKey: null }, { where: { id: vehicleId } }); expect((await as(request(app).get(path))).status).toBe(404);
    await FleetVehicle.destroy({ where: { id: vehicleId } }); expect((await as(request(app).get(path))).status).toBe(404);
  });
});
