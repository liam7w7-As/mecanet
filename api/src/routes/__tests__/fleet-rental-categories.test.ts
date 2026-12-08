import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { sequelize } from '../../config/database.js';
import { up as ensureCategories } from '../../database/migrations/083-fleet-rental-categories.js';
import { app } from '../../main.js';
import { FleetVehicle } from '../../models/FleetVehicle.js';
import { RefreshToken } from '../../models/RefreshToken.js';
import { Role } from '../../models/Role.js';
import { User } from '../../models/User.js';
import { hashPassword } from '../../utils/password.js';

import type { RentalConfigurationRecord } from '@unithor/shared';

const prefix = 'category-phase1';
const users: number[] = [];
const auth = new Map<string, string[]>();
const csrf = (role: string) => auth.get(role)?.find((cookie) => cookie.startsWith('csrf_token='))?.slice(11) ?? '';
const get = (path: string, role = 'admin') => request(app).get(`/api${path}`).set('Cookie', auth.get(role) ?? []);
const write = (method: 'post' | 'patch' | 'put', path: string, data: object, role = 'admin') =>
  request(app)[method](`/api${path}`).set('Cookie', auth.get(role) ?? []).set('X-CSRF-Token', csrf(role)).send(data);
const configuration = async () => (await get('/rent-a-car/configuration')).body as RentalConfigurationRecord;
let vehicleId = 0;

beforeAll(async () => {
  if (sequelize.getDatabaseName() !== 'unithor_test') throw new Error('Only unithor_test is allowed');
  const password = 'CategoryTest2026!';
  const passwordHash = await hashPassword(password);
  for (const name of ['admin', 'jefe', 'mecanico']) {
    const role = await Role.findOne({ where: { nombre: name } });
    if (!role) throw new Error('Missing role');
    const user = await User.create({ nombre: `Category ${name}`, email: `${prefix}-${name}@example.test`, passwordHash, roleId: role.id, activo: true });
    users.push(user.id);
    const login = await request(app).post('/api/auth/login').send({ email: user.email, password });
    expect(login.status).toBe(200);
    const raw: unknown = login.headers['set-cookie'];
    auth.set(name, (Array.isArray(raw) ? raw as string[] : []).map((cookie) => cookie.split(';')[0]));
  }
});

afterAll(async () => {
  await FleetVehicle.destroy({ where: { id: vehicleId || -1 }, force: true });
  if (users.length) { await RefreshToken.destroy({ where: { userId: users } }); await User.destroy({ where: { id: users }, force: true }); }
});

describe('Fleet categories and rental configuration integration', () => {
  it('exposes only the category lookup with Fleet read permission', async () => {
    const lookup = await get('/fleet-vehicles/rentacar-categories', 'jefe');
    expect(lookup.status).toBe(200);
    expect(Object.keys(lookup.body)).toEqual(['items']);
    expect(lookup.body.items).toHaveLength(8);
    expect(lookup.body.items[0]).toEqual({ id: 'sedan', nombre: 'SEDAN', activo: true });
    expect((await get('/fleet-vehicles/rentacar-categories', 'mecanico')).status).toBe(403);
    expect((await request(app).get('/api/fleet-vehicles/rentacar-categories')).status).toBe(401);
    expect((await write('post', '/fleet-vehicles', { patente: 'RC8302' }, 'jefe')).status).toBe(403);
  });
  it('persists the category ID and returns its label without exposing the owner', async () => {
    const saved = await write('post', '/fleet-vehicles', { patente: 'RC8301', categoriaRentacar: 'pickup-24', propietario: 'Titular privado' });
    expect(saved.status).toBe(201);
    vehicleId = saved.body.fleetVehicle.id as number;
    expect(saved.body.fleetVehicle).toMatchObject({ categoriaRentacar: 'pickup-24', categoriaRentacarNombre: 'PICKUP 2.4' });
    expect((await FleetVehicle.findByPk(vehicleId))?.categoriaRentacar).toBe('pickup-24');
    const list = await get('/fleet-vehicles?categoriaRentacar=pickup-24', 'jefe');
    expect(list.status).toBe(200);
    expect(list.body.items.map((entry: { id: number }) => entry.id)).toContain(vehicleId);
    expect(list.body.items[0]).not.toHaveProperty('propietario');
    expect((await get('/fleet-vehicles?categoriaRentacar=sedan')).body.total).toBe(0);
  });
  it('rejects unconfigured IDs and edits without the right permissions', async () => {
    expect((await write('patch', `/fleet-vehicles/${vehicleId}`, { categoriaRentacar: 'inventada' })).status).toBe(400);
    expect((await write('patch', `/fleet-vehicles/${vehicleId}`, { categoriaRentacar: 'sedan' }, 'jefe')).status).toBe(403);
    expect((await FleetVehicle.findByPk(vehicleId))?.categoriaRentacar).toBe('pickup-24');
  });
  it('renames, reorders and deactivates without changing assignments or prices', async () => {
    const record = await configuration();
    const previousPrices = structuredClone({ tarifas: record.configuration.tarifas, conceptos: record.configuration.conceptos });
    record.configuration.categorias.find((entry) => entry.id === 'pickup-24')!.nombre = 'PICKUP 2.4 RENOVADA';
    record.configuration.categorias.find((entry) => entry.id === 'pickup-24')!.activo = false;
    record.configuration.categorias.reverse();
    const response = await write('put', '/rent-a-car/configuration', { expectedRevision: record.revision, configuration: record.configuration });
    expect(response.status).toBe(200);
    expect(response.body.configuration).toMatchObject(previousPrices);
    const detail = await get(`/fleet-vehicles/${vehicleId}`);
    expect(detail.body.fleetVehicle).toMatchObject({ categoriaRentacar: 'pickup-24', categoriaRentacarNombre: 'PICKUP 2.4 RENOVADA' });
    expect((await write('patch', `/fleet-vehicles/${vehicleId}`, { categoriaRentacar: 'pickup-24', responsable: 'Nuevo encargado' })).status).toBe(200);
    expect((await write('post', '/fleet-vehicles', { patente: 'RC8303', categoriaRentacar: 'pickup-24' })).status).toBe(400);
    await ensureCategories(sequelize.getQueryInterface());
    expect((await configuration()).revision).toBe(record.revision + 1);
    expect((await configuration()).configuration.categorias).toEqual(response.body.configuration.categorias);
  });
  it('retains category on unrelated updates and supports clearing and the unclassified filter', async () => {
    expect((await write('patch', `/fleet-vehicles/${vehicleId}`, { color: 'Azul' })).body.fleetVehicle.categoriaRentacar).toBe('pickup-24');
    const clear = await write('patch', `/fleet-vehicles/${vehicleId}`, { categoriaRentacar: null });
    expect(clear.status).toBe(200);
    expect(clear.body.fleetVehicle).toMatchObject({ categoriaRentacar: null, categoriaRentacarNombre: null });
    expect((await get('/fleet-vehicles?categoriaRentacar=sin_categoria')).body.items.map((entry: { id: number }) => entry.id)).toContain(vehicleId);
  });
  it('protects categories from deletion, duplicate names and stale configuration writes', async () => {
    const record = await configuration();
    const missing = structuredClone(record.configuration); missing.categorias.pop();
    expect((await write('put', '/rent-a-car/configuration', { expectedRevision: record.revision, configuration: missing })).status).toBe(400);
    const duplicate = structuredClone(record.configuration); duplicate.categorias.push({ id: 'dup', nombre: ' sEdÁn ', activo: true });
    expect((await write('put', '/rent-a-car/configuration', { expectedRevision: record.revision, configuration: duplicate })).status).toBe(400);
    const custom = structuredClone(record.configuration); custom.categorias.push({ id: 'electrico-xl', nombre: 'Eléctrico XL', activo: true });
    expect((await write('put', '/rent-a-car/configuration', { expectedRevision: record.revision, configuration: custom })).status).toBe(200);
    expect((await write('put', '/rent-a-car/configuration', { expectedRevision: record.revision, configuration: custom })).status).toBe(409);
    expect((await write('patch', `/fleet-vehicles/${vehicleId}`, { categoriaRentacar: 'electrico-xl' })).body.fleetVehicle.categoriaRentacarNombre).toBe('Eléctrico XL');
  });
});
