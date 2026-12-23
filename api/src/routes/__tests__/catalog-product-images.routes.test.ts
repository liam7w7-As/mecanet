import { randomUUID } from 'node:crypto';

import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { sequelize } from '../../config/database.js';
import { app } from '../../main.js';
import { CatalogItem } from '../../models/CatalogItem.js';
import { CatalogProductImage } from '../../models/CatalogProductImage.js';
import { Role } from '../../models/Role.js';
import { StockBalance } from '../../models/StockBalance.js';
import { StockMovement } from '../../models/StockMovement.js';
import { User } from '../../models/User.js';
import { Warehouse } from '../../models/Warehouse.js';
import { signAccessToken } from '../../utils/jwt.js';

// Real SQL, HTTP, authentication, image decoding and row locks; no remote storage writes.
const objects = vi.hoisted(() => new Map<string, Buffer>());
vi.mock('../../services/file-storage.service.js', async () => {
  const { ApiError } = await import('../../utils/ApiError.js');
  return {
    initializeFileStorage: async () => {},
    storeFile: async (key: string, bytes: Buffer) => { objects.set(key, bytes); },
    readStoredFile: async (key: string, message: string) => {
      const bytes = objects.get(key); if (!bytes) throw ApiError.notFound(message); return bytes;
    },
    removeStoredFile: async (key: string) => { objects.delete(key); },
  };
});

interface ImageMetadata { id: string; nombre: string; isMain: boolean; url: string }
describe('Catalog product gallery routes (SQL; storage isolated)', () => {
  const tag = `CG-${randomUUID().slice(0, 8)}`;
  const csrf = 'catalog-gallery-csrf';
  const users: User[] = [];
  const products: CatalogItem[] = [];
  const warehouses: Warehouse[] = [];
  let keeper: User; let outsider: User; let seller: User; let finance: User;
  let own: Warehouse; let other: Warehouse;
  let product: CatalogItem;
  let png: Buffer;
  const auth = (call: request.Test, user = keeper) => call.set('Cookie', [
    `access_token=${signAccessToken({ sub: user.id, role: 'bodeguero' })}`, `csrf_token=${csrf}`,
  ]).set('X-CSRF-Token', csrf);
  const upload = (count: number, requestId: string = randomUUID(), mainIndex?: number, user = keeper) => {
    let call = auth(request(app).post(`/api/catalog/${product.id}/images`), user).field('requestId', requestId);
    if (mainIndex !== undefined) call = call.field('mainIndex', String(mainIndex));
    for (let index = 0; index < count; index++) call = call.attach('files', png, { filename: `foto-${index}.png`, contentType: 'image/png' });
    return call;
  };

  beforeAll(async () => {
    if (sequelize.getDatabaseName() !== 'unithor_test') throw new Error('Requires unithor_test');
    for (const roleName of ['bodeguero', 'bodeguero', 'vendedor', 'finanzas']) {
      const role = (await Role.findOne({ where: { nombre: roleName } }))!;
      users.push(await User.create({ nombre: `QA ${tag}`, email: `${tag}-${users.length}@example.com`, roleId: role.id, activo: true, passwordHash: 'unused-authentication-by-token' }));
    }
    [keeper, outsider, seller, finance] = users;
    own = await Warehouse.create({ codigo: `${tag}-A`, nombre: `${tag} A`, bodegueroUserId: keeper.id });
    other = await Warehouse.create({ codigo: `${tag}-B`, nombre: `${tag} B`, bodegueroUserId: outsider.id });
    warehouses.push(own, other);
    png = await sharp({ create: { width: 16, height: 12, channels: 3, background: 'blue' } }).png().toBuffer();
  });
  beforeEach(async () => {
    const result = await auth(request(app).post('/api/catalog')).send({
      division: 'ACC', tipo: 'parte', subtipo: 'en_stock', nombre: `${tag} Producto ${products.length}`, codigo: `${tag}-${products.length}`,
      warehouseId: own.id, stock: 0, precio: 1000,
    });
    expect(result.status, JSON.stringify(result.body)).toBe(201);
    product = (await CatalogItem.findByPk(result.body.item.id))!; products.push(product);
    expect(await StockBalance.findOne({ where: { warehouseId: own.id, catalogItemId: product.id } })).toMatchObject({ cantidad: 0 });
  });
  afterAll(async () => {
    const ids = products.map(({ id }) => id);
    await CatalogProductImage.destroy({ where: { catalogItemId: ids } });
    await StockMovement.destroy({ where: { catalogItemId: ids } });
    await StockBalance.destroy({ where: { catalogItemId: ids } });
    await CatalogItem.destroy({ where: { id: ids }, force: true });
    await Warehouse.destroy({ where: { id: warehouses.map(({ id }) => id) } });
    await User.destroy({ where: { id: users.map(({ id }) => id) }, force: true });
    objects.clear();
  });

  it('uploads, replays, serves a protected WebP, switches main and promotes after deletion', async () => {
    const requestId = randomUUID();
    const added = await upload(2, requestId, 1);
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    const images = added.body.items as ImageMetadata[];
    expect(images).toHaveLength(2); expect(images[1]!.isMain).toBe(true);
    expect(images[0]).not.toHaveProperty('storageKey');
    const replay = await upload(2, requestId, 1);
    expect(replay.status, JSON.stringify(replay.body)).toBe(201);
    expect(replay.body.items.map((image: ImageMetadata) => image.id)).toEqual(images.map(({ id }) => id));
    expect(await CatalogProductImage.count({ where: { catalogItemId: product.id } })).toBe(2);
    const file = await auth(request(app).get(images[1]!.url));
    expect(file.status).toBe(200); expect(file.headers['content-type']).toMatch(/^image\/webp/);
    expect(file.headers['cache-control']).toBe('private, no-store');
    expect((await sharp(file.body as Buffer).metadata()).format).toBe('webp');
    const main = await auth(request(app).put(`/api/catalog/${product.id}/images/${images[0]!.id}/main`));
    expect(main.status, JSON.stringify(main.body)).toBe(200);
    const detail = await auth(request(app).get(`/api/catalog/${product.id}`));
    expect(detail.body.item.imagenPrincipal).toMatchObject({ id: images[0]!.id, url: images[0]!.url });
    const listing = await auth(request(app).get('/api/catalog')).query({ search: product.codigo, division: 'ACC' });
    expect(listing.body.items.find((item: { id: number }) => item.id === product.id).imagenPrincipal.id).toBe(images[0]!.id);
    const deleted = await auth(request(app).delete(`/api/catalog/${product.id}/images/${images[0]!.id}`));
    expect(deleted.status).toBe(200); expect(deleted.body.items).toHaveLength(1); expect(deleted.body.items[0].isMain).toBe(true);
    expect((await auth(request(app).delete(`/api/catalog/${product.id}/images/${images[0]!.id}`))).status).toBe(200);
    expect((await auth(request(app).get(images[0]!.url))).status).toBe(404);
    expect((await upload(2, requestId, 1)).status).toBe(409);
    expect(await CatalogProductImage.count({ where: { catalogItemId: product.id, removedAt: null, isMain: true } })).toBe(1);
  });

  it('protects metadata, file and every mutation by warehouse scope and RBAC, including revocation', async () => {
    const added = await upload(1);
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    const image = added.body.items[0] as ImageMetadata;
    expect((await request(app).get(image.url)).status).toBe(401);
    expect((await auth(request(app).get(image.url), seller)).status).toBe(200);
    // A keeper assigned to another warehouse can inspect stock and photos to request transfers.
    expect((await auth(request(app).get(`/api/catalog/${product.id}/images`), outsider)).status).toBe(200);
    expect((await auth(request(app).get(image.url), outsider)).status).toBe(200);
    const thumbnail = image.url + '?size=thumbnail';
    expect((await request(app).get(thumbnail)).status).toBe(401);
    expect((await auth(request(app).get(thumbnail), seller)).status).toBe(200);
    expect((await auth(request(app).get(thumbnail), outsider)).status).toBe(200);
    expect((await upload(1, randomUUID(), undefined, outsider)).status).toBe(403);
    for (const user of [outsider, finance]) {
      expect((await auth(request(app).put(`/api/catalog/${product.id}/images/${image.id}/main`), user)).status).toBe(403);
      expect((await auth(request(app).delete(`/api/catalog/${product.id}/images/${image.id}`), user)).status).toBe(403);
    }
    expect((await upload(1, randomUUID(), undefined, finance)).status).toBe(403);
    await own.update({ bodegueroUserId: null });
    try {
      expect((await auth(request(app).get(image.url))).status).toBe(403);
      expect((await auth(request(app).get(thumbnail))).status).toBe(403);
      expect((await auth(request(app).get(`/api/catalog/${product.id}/images`))).status).toBe(403);
      expect((await upload(1)).status).toBe(403);
    } finally { await own.update({ bodegueroUserId: keeper.id }); }
  });

  it('rejects malformed receipts and spoofed bytes, then serializes concurrent uploads at the six-image cap', async () => {
    expect((await upload(1, 'invalid-uuid')).status).toBe(400);
    const invalid = await auth(request(app).post(`/api/catalog/${product.id}/images`)).field('requestId', randomUUID())
      .attach('files', Buffer.from('<svg/>'), { filename: 'fake.png', contentType: 'image/png' });
    expect(invalid.status).toBe(400);
    expect(await CatalogProductImage.count({ where: { catalogItemId: product.id } })).toBe(0);
    const concurrent = await Promise.all([upload(5), upload(2)]);
    expect(concurrent.map(({ status }) => status).sort()).toEqual([201, 409]);
    const count = await CatalogProductImage.count({ where: { catalogItemId: product.id, removedAt: null } });
    expect([2, 5]).toContain(count);
    expect(await CatalogProductImage.count({ where: { catalogItemId: product.id, removedAt: null, isMain: true } })).toBe(1);
  });
});
