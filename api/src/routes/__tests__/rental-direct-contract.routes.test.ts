import { randomUUID } from 'node:crypto';

import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { sequelize } from '../../config/database.js';
import { app } from '../../main.js';
import { Client } from '../../models/Client.js';
import { CustomerEmail } from '../../models/CustomerEmail.js';
import { FleetVehicle } from '../../models/FleetVehicle.js';
import { RefreshToken } from '../../models/RefreshToken.js';
import { RentalBooking, RentalVehicleTariff } from '../../models/Rental.js';
import { RentalContract } from '../../models/RentalContract.js';
import { RentalContractEvent } from '../../models/RentalContractFinance.js';
import { RentalQuotation } from '../../models/RentalQuotation.js';
import { Role } from '../../models/Role.js';
import { User } from '../../models/User.js';
import { hashPassword } from '../../utils/password.js';

import type { CreateRentalReservation, RentalContractDetail } from '@unithor/shared';

const endpoint = '/api/rent-a-car/contracts/direct';
describe('Contratos directos Rent a Car (SQL serial)', () => {
  const sessions = new Map<string, string[]>();
  const userIds: number[] = [];
  let vehicle: FleetVehicle;
  let client: Client;
  const as = (call: request.Test, actor = 'admin') => {
    const cookies = sessions.get(actor) ?? [];
    return call.set('Cookie', cookies).set('X-CSRF-Token', cookies.find((value) => value.startsWith('csrf_token='))?.slice(11) ?? '');
  };
  const input = (): CreateRentalReservation => {
    const start = Date.now() + 3 * 86400_000;
    return { requestId: randomUUID(), fleetVehicleId: vehicle.id, clientId: client.id,
      nombre: client.nombre, rut: '', email: 'directo@example.com', telefono: '912345678',
      retiroAt: new Date(start).toISOString(), devolucionAt: new Date(start + 86400_000).toISOString(),
      lugarRetiro: 'Central', lugarDevolucion: 'Central', precioDiario: 45000, cargos: [], notas: 'Contrato directo QA' };
  };
  const create = (arriendo = input()) => as(request(app).post(endpoint)).send({ arriendo });
  beforeAll(async () => {
    if (sequelize.getDatabaseName() !== 'unithor_test') throw new Error('Solo unithor_test');
    const password = 'DirectoQA2026!';
    const passwordHash = await hashPassword(password);
    for (const name of ['admin', 'vendedor']) {
      const role = await Role.findOne({ where: { nombre: name } });
      if (!role) throw new Error('Falta rol de QA');
      const user = await User.create({ nombre: `Directo QA ${name}`, email: `${randomUUID()}@example.com`, roleId: role.id, passwordHash, activo: true });
      userIds.push(user.id);
      const response = await request(app).post('/api/auth/login').send({ email: user.email, password });
      expect(response.status).toBe(200);
      const cookies: unknown = response.headers['set-cookie'];
      sessions.set(name, (Array.isArray(cookies) ? cookies as string[] : []).map((value) => value.split(';')[0]));
    }
    vehicle = await FleetVehicle.create({ patente: 'DIRQ-01', marca: 'Toyota', modelo: 'Hilux', propietario: 'Propietario privado QA', estadoOperativo: 'disponible' });
    await RentalVehicleTariff.create({ fleetVehicleId: vehicle.id, tarifa: { tipoVehiculo: 'Pickup', tamano: 'L', precioDiario: 50000, seguro: 0, extra: 0, entrega: 0, devolucion: 0 } });
    client = await Client.create({ nombre: 'Cliente contrato directo', tipo: 'cliente', email: 'directo@example.com', direccion: 'Dirección de prueba 123' });
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    const bookings = await RentalBooking.findAll({ where: { createdBy: userIds }, attributes: ['id'] });
    const ids = bookings.map((row) => row.id);
    await RentalContractEvent.destroy({ where: { reservationId: ids } });
    await RentalContract.destroy({ where: { reservationId: ids } });
    await CustomerEmail.destroy({ where: { kind: 'rental_reservation', entityId: ids } });
    await RentalBooking.destroy({ where: { id: ids } });
    if (vehicle) { await RentalVehicleTariff.destroy({ where: { fleetVehicleId: vehicle.id } }); await vehicle.destroy({ force: true }); }
    if (client) await client.destroy({ force: true });
    await RefreshToken.destroy({ where: { userId: userIds } });
    await User.destroy({ where: { id: userIds }, force: true });
  });
  it('requiere sesión, CSRF y permisos de creación y edición', async () => {
    expect((await request(app).post(endpoint).set('Cookie', 'csrf_token=qa').set('X-CSRF-Token', 'qa').send({ arriendo: input() })).status).toBe(401);
    expect((await as(request(app).post(endpoint), 'vendedor').send({ arriendo: input() })).status).toBe(403);
    expect((await request(app).post(endpoint).send({ arriendo: input() })).body.error.code).toBe('CSRF_INVALID');
  });
  it('crea contrato y arriendo juntos, precarga cliente/conductor y mantiene el depósito pendiente', async () => {
    const clientsBefore = await Client.count();
    const quotesBefore = await RentalQuotation.count();
    const response = await create();
    expect(response.status).toBe(201);
    const detail = response.body as RentalContractDetail;
    expect(detail).toMatchObject({ revision: 1, reserva: { estado: 'pendiente', detalle: { origen: 'contrato_directo', total: 45000 } },
      campos: { nombre: client.nombre, domicilio: client.direccion, conductor: { nombre: client.nombre } } });
    expect(JSON.stringify(detail)).not.toContain('Propietario privado QA');
    expect(await Client.count()).toBe(clientsBefore);
    expect(await RentalQuotation.count()).toBe(quotesBefore);
    expect(await CustomerEmail.count({ where: { kind: 'rental_reservation', entityId: detail.reserva.id } })).toBe(1);
    const print = await as(request(app).get(`/api/rent-a-car/reservations/${detail.reserva.id}/contract/pdf`));
    expect(print.status).toBe(200); expect(print.headers['content-type']).toContain('application/pdf');
    expect((await as(request(app).post(`/api/rent-a-car/reservations/${detail.reserva.id}/actions/entregar`))).status).toBe(409);
  });
  it('un doble guardado simultáneo reutiliza el mismo contrato sin duplicar correos', async () => {
    const arriendo = input();
    const [first, retry] = await Promise.all([create(arriendo), create(arriendo)]);
    expect(first.status).toBe(201); expect(retry.status).toBe(201);
    expect(retry.body.reserva.id).toBe(first.body.reserva.id);
    expect(await RentalContract.count({ where: { reservationId: first.body.reserva.id } })).toBe(1);
    expect(await CustomerEmail.count({ where: { kind: 'rental_reservation', entityId: first.body.reserva.id } })).toBe(1);
  });
  it('revierte arriendo y correo si falla el guardado del contrato', async () => {
    const arriendo = input();
    const before = await CustomerEmail.count();
    const spy = vi.spyOn(RentalContract, 'create').mockRejectedValueOnce(new Error('QA: fallo de contrato'));
    try { expect((await create(arriendo)).status).toBe(500); }
    finally { spy.mockRestore(); }
    expect(await RentalBooking.findOne({ where: { requestId: arriendo.requestId } })).toBeNull();
    expect(await CustomerEmail.count()).toBe(before);
  });
  it('rechaza campos inválidos y no reutiliza el UUID de una reserva normal', async () => {
    const arriendo = input();
    expect((await as(request(app).post(endpoint)).send({ arriendo, campos: { nombre: '' } })).status).toBe(400);
    expect(await RentalBooking.findOne({ where: { requestId: arriendo.requestId } })).toBeNull();
    const normal = await as(request(app).post('/api/rent-a-car/reservations')).send(arriendo);
    expect(normal.status).toBe(201);
    expect((await create(arriendo)).status).toBe(409);
    expect(await RentalContract.findByPk(normal.body.id)).toBeNull();
  });
  it('mantiene la validación de Flota al abrir un contrato directo', async () => {
    await vehicle.update({ estadoOperativo: 'fuera_de_servicio' });
    const arriendo = input();
    expect((await create(arriendo)).status).toBe(409);
    expect(await RentalBooking.findOne({ where: { requestId: arriendo.requestId } })).toBeNull();
    await vehicle.update({ estadoOperativo: 'disponible' });
  });
});
