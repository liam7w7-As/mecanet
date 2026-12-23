import { randomUUID } from 'node:crypto';

import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { sequelize } from '../../config/database.js';
import { app } from '../../main.js';
import { CatalogItem } from '../../models/CatalogItem.js';
import { CatalogProductImage } from '../../models/CatalogProductImage.js';
import { Notification } from '../../models/Notification.js';
import { Role } from '../../models/Role.js';
import { StockBalance } from '../../models/StockBalance.js';
import { StockMovement } from '../../models/StockMovement.js';
import { User } from '../../models/User.js';
import { Warehouse } from '../../models/Warehouse.js';
import { WarehouseTransferRequest } from '../../models/WarehouseTransferRequest.js';
import { WorkOrder } from '../../models/WorkOrder.js';
import { WorkOrderEvent } from '../../models/WorkOrderEvent.js';
import { WorkOrderItem } from '../../models/WorkOrderItem.js';
import { WorkOrderRequest } from '../../models/WorkOrderRequest.js';
import { removeStoredFile } from '../../services/file-storage.service.js';
import { signAccessToken } from '../../utils/jwt.js';

describe('Warehouse assignments and scoped product stock (SQL)', () => {
  const tag = `WS-${randomUUID().slice(0, 8)}`;
  const users: User[] = [];
  const items: CatalogItem[] = [];
  const warehouses: Warehouse[] = [];
  const orders: number[] = [];
  const csrf = 'warehouse-scope-qa';
  let admin: User; let keeper: User; let otherKeeper: User; let unassigned: User; let seller: User;
  let own: Warehouse; let other: Warehouse;
  let shared: CatalogItem; let privatePart: CatalogItem; let empty: CatalogItem;
  const auth = (call: request.Test, user = keeper) => call.set('Cookie', [
    `access_token=${signAccessToken({ sub: user.id, role: 'bodeguero' })}`, `csrf_token=${csrf}`,
  ]).set('X-CSRF-Token', csrf);
  const addPart = async (name: string, stock: number) => {
    const item = await CatalogItem.create({ tipo: 'parte', division: 'ACC', subtipo: 'en_stock', nombre: `${tag} ${name}`, codigo: `${tag}-${items.length}`, stock, precio: 1000, stockMinimo: 1 });
    items.push(item); return item;
  };
  beforeAll(async () => {
    if (sequelize.getDatabaseName() !== 'unithor_test') throw new Error('Requires unithor_test');
    admin = (await User.findOne({ where: { email: 'dev@unithor.local' } }))!;
    for (const roleName of ['bodeguero', 'bodeguero', 'bodeguero', 'vendedor']) {
      const role = (await Role.findOne({ where: { nombre: roleName } }))!;
      users.push(await User.create({ nombre: `QA ${tag}`, email: `${tag}-${users.length}@example.com`, roleId: role.id, activo: true, passwordHash: 'unused-test-authentication-by-token' }));
    }
    [keeper, otherKeeper, unassigned, seller] = users;
    own = await Warehouse.create({ codigo: `${tag}-A`, nombre: `${tag} A`, bodegueroUserId: keeper.id });
    other = await Warehouse.create({ codigo: `${tag}-B`, nombre: `${tag} B`, bodegueroUserId: otherKeeper.id });
    warehouses.push(own, other);
    shared = await addPart('Compartido', 10);
    const local = await addPart('Local', 3);
    privatePart = await addPart('Otra bodega', 9);
    empty = await addPart('Sin unidades', 0);
    await StockBalance.bulkCreate([
      { warehouseId: own.id, catalogItemId: shared.id, cantidad: 4 }, { warehouseId: other.id, catalogItemId: shared.id, cantidad: 6 },
      { warehouseId: own.id, catalogItemId: local.id, cantidad: 3 }, { warehouseId: other.id, catalogItemId: privatePart.id, cantidad: 9 },
      { warehouseId: own.id, catalogItemId: empty.id, cantidad: 0 },
    ]);
  });
  afterAll(async () => {
    const ids = items.map(({ id }) => id);
    const where = { workOrderId: orders };
    await Notification.destroy({ where });
    await WarehouseTransferRequest.destroy({ where: { catalogItemId: ids } });
    await WorkOrderEvent.destroy({ where });
    await WorkOrderRequest.destroy({ where });
    await WorkOrderItem.destroy({ where });
    await WorkOrder.destroy({ where: { id: orders }, force: true });
    const images = await CatalogProductImage.findAll({ where: { catalogItemId: ids } });
    await CatalogProductImage.destroy({ where: { catalogItemId: ids } });
    for (const image of images) await removeStoredFile(image.storageKey, false);
    await StockMovement.destroy({ where: { catalogItemId: ids } });
    await StockBalance.destroy({ where: { catalogItemId: ids } });
    await CatalogItem.destroy({ where: { id: ids }, force: true });
    await Warehouse.destroy({ where: { id: warehouses.map(({ id }) => id) } });
    await User.destroy({ where: { id: users.map(({ id }) => id) }, force: true });
  });

  it('shows all balances but keeps the movement ledger scoped', async () => {
    const list = await auth(request(app).get('/api/warehouses')).query({ search: tag, pageSize: 100 });
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    expect(list.body.items.map((row: { id: number }) => row.id)).toEqual([own.id, other.id]);
    expect(list.body.items[0]).toMatchObject({ bodegueroUserId: keeper.id, totalUnidades: 7 });
    expect((await auth(request(app).get(`/api/warehouses/${own.id}/balances`))).body.balances).toHaveLength(3);
    expect((await auth(request(app).get(`/api/warehouses/${other.id}/balances`))).body.balances).toHaveLength(2);
    expect((await auth(request(app).get('/api/warehouses/movements/all')).query({ warehouseId: other.id })).status).toBe(403);
    const missing = await auth(request(app).get('/api/warehouses'), unassigned);
    expect(missing.body.items).toEqual([]); expect(missing.body.total).toBe(0);
  });

  it('shows all parts and per-warehouse stock to assigned keepers without granting writes', async () => {
    const read = (user: User, extra = {}) => auth(request(app).get('/api/catalog'), user).query({ search: tag, pageSize: 100, ...extra });
    const keeperList = await read(keeper);
    expect(keeperList.status, JSON.stringify(keeperList.body)).toBe(200);
    expect(keeperList.body.total).toBe(4);
    expect(keeperList.body.items.find((row: { id: number }) => row.id === shared.id)).toMatchObject({ stock: 10, stockPorAlmacen: [{ warehouseId: own.id, cantidad: 4 }, { warehouseId: other.id, cantidad: 6 }] });
    expect(keeperList.body.items.some((row: { id: number }) => row.id === privatePart.id)).toBe(true);
    expect((await read(keeper, { soloConStock: true })).body.total).toBe(3);
    expect((await read(unassigned)).body.items).toEqual([]);
    const sellerList = await read(seller);
    expect(sellerList.status).toBe(200);
    expect(sellerList.body.items.find((row: { id: number }) => row.id === shared.id)).toMatchObject({ stock: 10 });
    expect(sellerList.body.items.find((row: { id: number }) => row.id === shared.id).stockPorAlmacen).toHaveLength(2);
    expect((await auth(request(app).get(`/api/catalog/${shared.id}`))).body.item.stock).toBe(10);
    expect((await auth(request(app).get(`/api/catalog/${privatePart.id}`))).body.item).toMatchObject({
      stock: 9, stockPorAlmacen: [{ warehouseId: other.id, cantidad: 9 }],
    });
    expect((await auth(request(app).patch(`/api/catalog/${privatePart.id}`)).send({ precio: 12 })).status).toBe(403);
    expect((await auth(request(app).post('/api/warehouses/transfers')).send({
      originWarehouseId: other.id, destinationWarehouseId: own.id, catalogItemId: privatePart.id, cantidad: 1, motivo: 'Sin permiso',
    })).status).toBe(403);
    expect((await auth(request(app).get(`/api/catalog/${shared.id}`), seller)).body.item.stock).toBe(10);
  });

  it('rejects forged movements and reassignment, and applies admin revocation to the existing session', async () => {
    const denied = await auth(request(app).post('/api/warehouses/movements')).send({ warehouseId: other.id, catalogItemId: shared.id, tipo: 'salida', cantidad: 1, motivo: 'QA forbidden' });
    expect(denied.status).toBe(403);
    expect((await shared.reload()).stock).toBe(10);
    expect((await auth(request(app).patch(`/api/warehouses/${own.id}`)).send({ bodegueroUserId: otherKeeper.id })).status).toBe(403);
    expect((await auth(request(app).patch(`/api/warehouses/${own.id}`), admin).send({ bodegueroUserId: seller.id })).status).toBe(400);
    const revoked = await auth(request(app).patch(`/api/warehouses/${own.id}`), admin).send({ bodegueroUserId: null });
    expect(revoked.status, JSON.stringify(revoked.body)).toBe(200);
    expect((await auth(request(app).get(`/api/warehouses/${own.id}/balances`))).status).toBe(403);
    expect((await auth(request(app).get(`/api/catalog/${shared.id}`))).status).toBe(403);
    await Warehouse.update({ bodegueroUserId: keeper.id }, { where: { id: own.id } });
  });

  it('creates a zero-stock product in the selected warehouse and rolls back a forged warehouse', async () => {
    const data = { tipo: 'parte', division: 'ACC', subtipo: 'en_stock', nombre: `${tag} Nuevo`, codigo: `${tag}-NEW`, precio: 1000, stock: 0, warehouseId: own.id };
    const created = await auth(request(app).post('/api/catalog')).send(data);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const record = (await CatalogItem.findByPk(created.body.item.id))!; items.push(record);
    expect(await StockBalance.findOne({ where: { warehouseId: own.id, catalogItemId: record.id } })).toMatchObject({ cantidad: 0 });
    expect((await auth(request(app).get(`/api/catalog/${record.id}`))).status).toBe(200);
    const invalid = await auth(request(app).post('/api/catalog')).send({ ...data, codigo: `${tag}-FORGED`, warehouseId: other.id });
    expect(invalid.status).toBe(403);
    expect(await CatalogItem.findOne({ where: { codigo: `${tag}-FORGED` } })).toBeNull();
  });

  it('stores multiple product images, chooses a main photo, and protects files by warehouse', async () => {
    const png = await sharp({ create: { width: 160, height: 100, channels: 3, background: '#1d3768' } }).png().toBuffer();
    const jpg = await sharp({ create: { width: 100, height: 160, channels: 3, background: '#b3e4d8' } }).jpeg().toBuffer();
    const requestId = randomUUID();
    const send = () => auth(request(app).post(`/api/catalog/${shared.id}/images`))
      .field('requestId', requestId).field('mainIndex', '1')
      .attach('files', png, { filename: 'producto-frente.png', contentType: 'image/png' })
      .attach('files', jpg, { filename: 'producto-lateral.jpg', contentType: 'image/jpeg' });
    const created = await send();
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body.items).toHaveLength(2);
    const [first, second] = created.body.items;
    expect(first.isMain).toBe(false); expect(second.isMain).toBe(true);
    const repeated = await send(); expect(repeated.status).toBe(201);
    expect(await CatalogProductImage.count({ where: { catalogItemId: shared.id, removedAt: null } })).toBe(2);
    const list = await auth(request(app).get('/api/catalog')).query({ search: tag });
    expect(list.body.items.find((row: { id: number }) => row.id === shared.id).imagenPrincipal.id).toBe(second.id);
    const balances = await auth(request(app).get(`/api/warehouses/${own.id}/balances`));
    expect(balances.body.balances.find((row: { catalogItemId: number }) => row.catalogItemId === shared.id).imagenPrincipal.id).toBe(second.id);
    const file = await auth(request(app).get(second.url), seller);
    expect(file.status).toBe(200); expect(file.headers['content-type']).toContain('image/webp');
    expect((await request(app).get(second.url)).status).toBe(401);
    const foreign = await auth(request(app).post(`/api/catalog/${privatePart.id}/images`), otherKeeper)
      .field('requestId', randomUUID()).attach('files', png, { filename: 'foto.png', contentType: 'image/png' });
    expect(foreign.status).toBe(201);
    const photo = foreign.body.items[0];
    expect((await auth(request(app).get(photo.url))).status).toBe(200);
    expect((await auth(request(app).delete(`/api/catalog/${privatePart.id}/images/${photo.id}`))).status).toBe(403);
    expect((await auth(request(app).get(second.url), unassigned)).status).toBe(403);
    const main = await auth(request(app).put(`/api/catalog/${shared.id}/images/${first.id}/main`));
    expect(main.status).toBe(200); expect(main.body.items.filter((image: { isMain: boolean }) => image.isMain)).toEqual([expect.objectContaining({ id: first.id })]);
    const removed = await auth(request(app).delete(`/api/catalog/${shared.id}/images/${first.id}`));
    expect(removed.status).toBe(200); expect(removed.body.items).toEqual([expect.objectContaining({ id: second.id, isMain: true })]);
    expect((await auth(request(app).get(first.url))).status).toBe(404);
  });

  it('keeps approved parts visible without balances, serializes transfers and dispatches locally once', async () => {
    const part = await addPart('Transferencia', 0);
    const order = await WorkOrder.create({ codigo: tag, createdBy: admin.id });
    orders.push(order.id);
    const line = await WorkOrderItem.create({
      workOrderId: order.id, catalogItemId: part.id, tipoLinea: 'parte', division: 'ACC',
      subtipo: 'en_stock', descripcion: part.nombre, cantidad: 2,
    });
    const source = await WorkOrderRequest.create({
      workOrderId: order.id, workOrderItemId: line.id, catalogItemId: part.id, tipo: 'repuesto',
      estado: 'aprobada', cantidad: 2, motivo: tag, requestedBy: admin.id,
    });
    const inbox = async (actor = keeper) => {
      const response = await auth(request(app).get('/api/warehouses/requests'), actor).query({ search: tag, estado: 'aprobada' });
      expect(response.status, JSON.stringify(response.body)).toBe(200);
      return response.body.items.find((row: { id: number }) => row.id === source.id);
    };
    const path = `/api/warehouses/requests/${source.id}`;
    const ask = (actor = keeper) => auth(request(app).post(path + '/transfers'), actor)
      .send({ originWarehouseId: other.id, destinationWarehouseId: own.id });
    const review = (id: number, actor: User, decision = 'approve') =>
      auth(request(app).post(`${path}/transfers/${id}/review`), actor).send({ decision });
    const deliver = (warehouseId: number) => auth(request(app).post(path + '/deliver')).send({ warehouseId });
    expect(await inbox()).toMatchObject({ id: source.id, stockPorAlmacen: [] });
    expect((await ask()).status).toBe(409);
    const stock = await StockBalance.create({ warehouseId: other.id, catalogItemId: part.id, cantidad: 3 });
    await part.update({ stock: 3 });
    expect(await inbox()).toMatchObject({ stockPorAlmacen: [{ warehouseId: other.id, cantidad: 3 }] });
    expect(await inbox(unassigned)).toMatchObject({ id: source.id, catalogItem: { stock: 0 } });
    expect((await deliver(other.id)).status).toBe(403);
    expect((await ask(otherKeeper)).status).toBe(403);
    const attempts = await Promise.all([ask(), ask()]);
    expect(attempts.map((result) => result.status).sort()).toEqual([201, 409]);
    const first = attempts.find((result) => result.status === 201)!.body.transfer;
    expect(await inbox(otherKeeper)).toMatchObject({ transferRequest: { id: first.id, estado: 'pendiente' } });
    expect(await Notification.count({ where: { userId: otherKeeper.id, workOrderId: order.id, tipo: 'traslado_solicitado' } })).toBe(1);
    expect((await review(first.id, keeper)).status).toBe(403);
    expect((await review(first.id, admin, 'reject')).status).toBe(200);
    expect(await StockMovement.count({ where: { catalogItemId: part.id } })).toBe(0);
    await StockBalance.create({ warehouseId: own.id, catalogItemId: part.id, cantidad: 1 });
    await part.update({ stock: 4 });
    const second = (await ask()).body.transfer;
    expect(second.cantidad).toBe(1);
    expect((await review(first.id, otherKeeper)).status).toBe(409);
    await stock.update({ cantidad: 0 });
    expect((await review(second.id, otherKeeper)).status).toBe(400);
    expect(await StockMovement.count({ where: { catalogItemId: part.id } })).toBe(0);
    await stock.update({ cantidad: 3 });
    const approvals = await Promise.all([review(second.id, otherKeeper), review(second.id, admin)]);
    expect(approvals.map((result) => result.status).sort()).toEqual([200, 409]);
    const movements = await StockMovement.findAll({ where: { catalogItemId: part.id }, order: [['id', 'ASC']] });
    expect(movements).toMatchObject([
      { warehouseId: other.id, tipo: 'traslado_salida', cantidad: 1, saldoResultante: 2 },
      { warehouseId: own.id, tipo: 'traslado_ingreso', cantidad: 1, saldoResultante: 2 },
    ]);
    expect(movements[0]!.referencia).toBe(movements[1]!.referencia);
    expect((await part.reload()).stock).toBe(4);
    expect((await ask()).status).toBe(409);
    expect((await deliver(own.id)).status).toBe(200);
    expect((await deliver(own.id)).status).toBe(400);
    expect((await part.reload()).stock).toBe(2);
    expect(await inbox()).toBeUndefined();
  }, 30_000);
});
