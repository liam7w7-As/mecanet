import { randomUUID } from 'node:crypto';

import { toRentalLocalTime } from '@unithor/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { sequelize } from '../../config/database.js';
import { up as ensurePricing } from '../../database/migrations/084-rental-category-pricing.js';
import { up as ensureUf } from '../../database/migrations/089-rental-uf-and-reference-tariffs.js';
import { app } from '../../main.js';
import { CustomerEmail } from '../../models/CustomerEmail.js';
import { FleetVehicle } from '../../models/FleetVehicle.js';
import { RefreshToken } from '../../models/RefreshToken.js';
import { RentalBooking, RentalVehicleTariff } from '../../models/Rental.js';
import { RentalQuotation } from '../../models/RentalQuotation.js';
import { Role } from '../../models/Role.js';
import { UfRate } from '../../models/UfRate.js';
import { User } from '../../models/User.js';
import { hashPassword } from '../../utils/password.js';

import type { CreateRentalReservation, RentalConfigurationRecord, RentalQuotation as QuotationDto, RentalVehicle } from '@unithor/shared';

let userId = 0;
let cookies: string[] = [];
const vehicles: number[] = [];
let quote: QuotationDto;
let bookingId = 0;
const get = (path: string) => request(app).get(`/api/rent-a-car${path}`).set('Cookie', cookies);
const write = (method: 'post' | 'put', path: string, data: object) => request(app)[method](`/api/rent-a-car${path}`)
  .set('Cookie', cookies).set('X-CSRF-Token', cookies.find((cookie) => cookie.startsWith('csrf_token='))?.slice(11) ?? '').send(data);
const configuration = async () => (await get('/configuration')).body as RentalConfigurationRecord;
const input = async (vehicleId = vehicles[0], patch: Partial<CreateRentalReservation> = {}): Promise<CreateRentalReservation> => {
  const vehicle = ((await get('/vehicles')).body as RentalVehicle[]).find((entry) => entry.id === vehicleId);
  const start = Math.ceil((Date.now() + 2 * 86400000) / 60000) * 60000;
  return { requestId: randomUUID(), fleetVehicleId: vehicleId, clientId: null, nombre: 'Cliente de prueba de tarifas',
    rut: '', email: 'category-insurance@example.test', telefono: '', retiroAt: new Date(start).toISOString(),
    devolucionAt: new Date(start + 3 * 86400000).toISOString(), lugarRetiro: 'Central', lugarDevolucion: 'Central',
    precioDiario: 32000, cargos: [], seguroId: 'basico', notas: '', configurationRevision: (await configuration()).revision,
    ...(vehicle?.tariffRevision ? { tariffRevision: vehicle.tariffRevision } : {}), ...patch };
};

beforeAll(async () => {
  if (sequelize.getDatabaseName() !== 'unithor_test') throw new Error('Only unithor_test is allowed');
  const role = await Role.findOne({ where: { nombre: 'admin' } });
  if (!role) throw new Error('Missing role');
  const password = 'RentalCategoryInsurance2026!';
  const user = await User.create({ nombre: 'QA Seguros', email: 'qa-category-insurance@example.test', roleId: role.id,
    passwordHash: await hashPassword(password), activo: true });
  userId = user.id;
  const login = await request(app).post('/api/auth/login').send({ email: user.email, password });
  expect(login.status).toBe(200);
  const raw: unknown = login.headers['set-cookie'];
  cookies = (Array.isArray(raw) ? raw as string[] : []).map((cookie) => cookie.split(';')[0]);
  for (const patente of ['TP8401', 'TP8402', 'TP8403']) {
    vehicles.push((await FleetVehicle.create({ patente, marca: 'Toyota', modelo: 'Yaris', categoriaRentacar: 'sedan', estadoOperativo: 'disponible' })).id);
  }
});

afterAll(async () => {
  if (userId) {
    await CustomerEmail.destroy({ where: { requestedBy: userId } });
    // Email jobs do not own reservations; only this test's linked bookings are removed.
    await RentalQuotation.destroy({ where: { createdBy: userId } });
    await RentalBooking.destroy({ where: { createdBy: userId } });
  }
  if (vehicles.length) {
    await RentalVehicleTariff.destroy({ where: { fleetVehicleId: vehicles } });
    await FleetVehicle.destroy({ where: { id: vehicles }, force: true });
  }
  if (userId) { await RefreshToken.destroy({ where: { userId } }); await User.destroy({ where: { id: userId }, force: true }); }
});

describe('Category pricing and insurance across quotation, reservation and documents', () => {
  it('configures factor and duration tiers plus types of insurance without individual vehicle rates', async () => {
    const record = await configuration();
    record.configuration.tarifas = [{ id: 'sedan-plan', nombre: 'Plan Sedán', descripcion: '', activa: true, prioridad: 100,
      tipoVehiculo: '', tamano: null, categoriaRentacar: 'sedan', modoPrecio: 'factor', precioBase: 30000, factor: 1.2,
      precioDiario: 1, conceptos: {}, incluidos: [], seguroObligatorio: true,
      tramos: [{ desdeDias: 3, hastaDias: null, precioDiario: 32000 }] }];
    record.configuration.seguros = [
      { id: 'basico', nombre: 'Seguro de prueba', descripcion: 'Cobertura pactada original', activo: true, precio: 5000, cobro: 'diario', deducible: 'Deducible pactado' },
      { id: 'suv', nombre: 'Seguro exclusivo SUV', descripcion: '', activo: true, precio: 9000, cobro: 'unico', categorias: ['suv-l'] },
    ];
    expect((await write('put', '/configuration', { expectedRevision: record.revision, configuration: record.configuration })).status).toBe(200);
    const rates = (await get('/vehicles')).body as RentalVehicle[];
    expect(rates.find((entry) => entry.id === vehicles[0])).toMatchObject({ categoriaRentacar: 'sedan', categoriaRentacarNombre: 'SEDAN',
      tarifa: { precioDiario: 36000, seguroObligatorio: true, tarifaNombre: 'Plan Sedán', tramos: [{ desdeDias: 3, hastaDias: null, precioDiario: 32000 }] } });
    expect(await RentalVehicleTariff.count({ where: { fleetVehicleId: vehicles } })).toBe(0);
  });
  it('quotes the selected insurance, stores its conditions and preserves editable rental prices', async () => {
    const response = await write('post', '/quotations', await input());
    expect(response.status).toBe(201); quote = response.body as QuotationDto;
    expect(quote.input.seguroId).toBe('basico');
    expect(quote.detalle).toMatchObject({ categoriaRentacar: 'sedan', categoriaRentacarNombre: 'SEDAN', precioDiario: 32000, total: 111000,
      cargos: { seguro: 15000 }, seguro: { id: 'basico', nombre: 'Seguro de prueba', descripcion: 'Cobertura pactada original', total: 15000, deducible: 'Deducible pactado' } });
    expect((await write('post', '/quotations', await input(vehicles[1], { precioDiario: 35000 }))).body.detalle.total).toBe(120000);
  });
  it('rejects invalid, missing, duplicate or inapplicable insurance without creating a quote', async () => {
    const count = await RentalQuotation.count({ where: { createdBy: userId } });
    for (const patch of [{ seguroId: null }, { seguroId: 'inexistente' }, { seguroId: 'suv' }, { seguroId: 'basico', cargos: ['seguro'] as const }]) {
      const result = await write('post', '/quotations', await input(vehicles[0], { ...patch, cargos: patch.cargos ? [...patch.cargos] : [] }));
      expect(result.status).toBe(422);
    }
    expect(await RentalQuotation.count({ where: { createdBy: userId } })).toBe(count);
  });
  it('applies the included insurance automatically with a zero surcharge', async () => {
    const record = await configuration(); record.configuration.tarifas[0].seguroIncluidoId = 'basico';
    expect((await write('put', '/configuration', { expectedRevision: record.revision, configuration: record.configuration })).status).toBe(200);
    const result = await write('post', '/quotations', await input(vehicles[2], { seguroId: null }));
    expect(result.status).toBe(201);
    expect(result.body.detalle).toMatchObject({ total: 96000, cargos: { seguro: 0 }, seguro: { id: 'basico', incluido: true, total: 0 } });
  });
  it('keeps the accepted quote immutable after a category rename and insurance deactivation', async () => {
    const record = await configuration();
    record.configuration.categorias.find((entry) => entry.id === 'sedan')!.nombre = 'SEDÁN NUEVO';
    record.configuration.tarifas[0].precioBase = 99999;
    record.configuration.seguros[0].nombre = 'Seguro nuevo'; record.configuration.seguros[0].precio = 90000;
    record.configuration.seguros[0].descripcion = 'Condiciones nuevas'; record.configuration.seguros[0].activo = false;
    expect((await write('put', '/configuration', { expectedRevision: record.revision, configuration: record.configuration })).status).toBe(200);
    const stored = await get(`/quotations/${quote.id}`);
    expect(stored.body.detalle).toEqual(quote.detalle);
    const converted = await write('post', `/quotations/${quote.id}/reservation`, { revision: quote.revision });
    expect(converted.status).toBe(201); bookingId = converted.body.id as number;
    expect(converted.body.detalle).toEqual(quote.detalle);
    expect((await write('post', '/quotations', await input(vehicles[2]))).status).toBe(422);
    await ensurePricing(sequelize.getQueryInterface());
    expect((await configuration()).configuration.seguros[0].activo).toBe(false);
  });
  it('serves valid stored quotation, reservation and contract PDFs after catalog changes', async () => {
    for (const path of [`/quotations/${quote.id}/pdf`, `/reservations/${bookingId}/pdf`, `/reservations/${bookingId}/contract/pdf`]) {
      const response = await get(path);
      expect(response.status).toBe(200); expect(response.headers['content-type']).toContain('application/pdf');
      expect(Buffer.isBuffer(response.body)).toBe(true);
    }
    expect((await get(`/reservations/${bookingId}/contract`)).body.reserva.detalle.seguro.nombre).toBe('Seguro de prueba');
  });
  it('filters stored quotations, reservations and calendar entries by category ID after a rename', async () => {
    const month = toRentalLocalTime(new Date(quote.input.retiroAt)).slice(0, 7);
    for (const [path, field, id] of [
      ['/quotations?', 'items', quote.id],
      ['/reservations?', 'items', bookingId],
      [`/calendar?mes=${month}&pendientes=1&`, 'reservas', bookingId],
    ] as const) {
      const matching = await get(`${path}categoriaRentacar=sedan`);
      expect(matching.status).toBe(200);
      expect(matching.body[field]).toContainEqual(expect.objectContaining({ id }));
      for (const category of ['suv-l', 'sin_categoria']) {
        const result = await get(`${path}categoriaRentacar=${category}`);
        expect(result.status).toBe(200);
        expect(result.body[field]).not.toContainEqual(expect.objectContaining({ id }));
      }
    }
  });
  it('uses the cached Chilean UF in a 45-day quote and its reservation, including the selected schedule', async () => {
    await ensureUf(sequelize.getQueryInterface());
    const fecha = toRentalLocalTime(new Date()).slice(0, 10);
    await UfRate.upsert({ fecha, valor: 41_509.95 });
    try {
      const record = await configuration();
      Object.assign(record.configuration.tarifas[0], {
        precioBase: 40_000, factor: 1, precioSemanal: 200_000, precioMensualUF: 40,
        tramos: [], seguroIncluidoId: null, seguroObligatorio: false,
      });
      record.configuration.lugares[0].entregaFueraHorario = 30_000;
      expect((await write('put', '/configuration', { expectedRevision: record.revision, configuration: record.configuration })).status).toBe(200);
      const arriendo = await input(vehicles[2], { precioDiario: 40_000, seguroId: null, fechaUfPresupuesto: fecha,
        lugarRetiroId: record.configuration.lugares[0].id, horarioRetiro: 'fueraHorario' });
      arriendo.devolucionAt = new Date(Date.parse(arriendo.retiroAt) + 45 * 86_400_000).toISOString();
      const monthly = await write('post', '/quotations', arriendo);
      expect(monthly.status).toBe(201);
      expect(monthly.body.detalle).toMatchObject({
        renta: { meses: 1, semanas: 2, dias: 1, subtotal: 2_100_398 },
        uf: { fecha, valor: 41_509.95 }, cargos: { entrega: 30_000 }, total: 2_130_398,
      });
      const reservation = await write('post', `/quotations/${monthly.body.id}/reservation`, { revision: monthly.body.revision });
      expect(reservation.status).toBe(201);
      expect(reservation.body.detalle).toEqual(monthly.body.detalle);
    } finally {
      await UfRate.destroy({ where: { fecha } });
    }
  });
});
