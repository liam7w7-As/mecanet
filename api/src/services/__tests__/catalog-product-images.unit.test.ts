import { createHash } from 'node:crypto';

import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  product: vi.fn(), access: vi.fn(), all: vi.fn(), one: vi.fn(), create: vi.fn(), update: vi.fn(),
  store: vi.fn(), read: vi.fn(), remove: vi.fn(), transaction: vi.fn(),
}));
vi.mock('../../config/database.js', () => ({ sequelize: { transaction: mocks.transaction } }));
vi.mock('../../models/CatalogItem.js', () => ({ CatalogItem: { findByPk: mocks.product } }));
vi.mock('../../models/CatalogProductImage.js', () => ({ CatalogProductImage: {
  findAll: mocks.all, findOne: mocks.one, create: mocks.create, update: mocks.update,
} }));
vi.mock('../warehouse-access.service.js', () => ({ assertCatalogWarehouseAccess: mocks.access }));
vi.mock('../file-storage.service.js', () => ({ storeFile: mocks.store, readStoredFile: mocks.read, removeStoredFile: mocks.remove }));

import { addCatalogProductImages, catalogProductMainImages, listCatalogProductImages, readCatalogProductImage, removeCatalogProductImage, setCatalogProductMainImage } from '../catalog-product-image.service.js';

type Row = {
  id: string; catalogItemId: number; requestId: string; position: number; requestMainIndex: number | null;
  nombre: string; storageKey: string; sha256: string; createdBy: number; isMain: boolean; removedAt: Date | null;
  update: ReturnType<typeof vi.fn>;
};
let rows: Row[];
const tx = { LOCK: { UPDATE: 'UPDATE' } };
const requestId = 'a63bc3b9-cf78-410a-9a63-4cc4270653b3';
const file = async (color = 'red') => {
  const buffer = await sharp({ create: { width: 12, height: 10, channels: 3, background: color } }).png().toBuffer();
  return { buffer, size: buffer.length, originalname: `${color}.png`, mimetype: 'image/png' } as Express.Multer.File;
};
const row = (data: Partial<Row> = {}): Row => {
  const image = { id: 'old-image', catalogItemId: 7, requestId: 'old-request', position: 0, requestMainIndex: null,
    nombre: 'Foto', storageKey: 'catalog/old.webp', sha256: 'hash', createdBy: 9, isMain: true, removedAt: null, ...data,
    update: vi.fn(async (patch: object) => Object.assign(image, patch)),
  } as Row;
  return image;
};

describe('private product gallery without SQL', () => {
  beforeEach(() => {
    vi.resetAllMocks(); rows = [];
    mocks.product.mockResolvedValue({ id: 7, division: 'ACC', tipo: 'parte' });
    mocks.transaction.mockImplementation(async (_options, work: (transaction: typeof tx) => Promise<unknown>) => work(tx));
    mocks.all.mockImplementation(async ({ where }: { where: Record<string, unknown> }) => rows.filter((image) => Object.entries(where).every(([key, value]) => image[key as keyof Row] === value)));
    mocks.one.mockImplementation(async ({ where }: { where: Record<string, unknown> }) => rows.find((image) => Object.entries(where).every(([key, value]) => image[key as keyof Row] === value)) ?? null);
    mocks.create.mockImplementation(async (data: Partial<Row>) => { const image = row(data); rows.push(image); return image; });
    mocks.update.mockImplementation(async (patch: object, { where }: { where: Record<string, unknown> }) => {
      rows.filter((image) => Object.entries(where).every(([key, value]) => image[key as keyof Row] === value)).forEach((image) => Object.assign(image, patch));
    });
  });

  it('encodes actual bytes as WebP, stores privately and selects exactly one main under the product lock', async () => {
    const result = await addCatalogProductImages(7, requestId, [await file(), await file('blue')], 9, 1);
    expect(result.items.map(({ isMain }) => isMain)).toEqual([false, true]);
    expect(result.items[0]).toMatchObject({ catalogItemId: 7, url: `/api/catalog/7/images/${result.items[0]!.id}/file` });
    expect(result.items[0]).not.toHaveProperty('storageKey');
    expect(mocks.product).toHaveBeenLastCalledWith(7, { transaction: tx, lock: 'UPDATE' });
    expect(mocks.access).toHaveBeenCalledWith(7, 9, tx, 'write');
    for (const [, bytes, mime] of mocks.store.mock.calls) {
      expect(mime).toBe('image/webp'); expect((await sharp(bytes as Buffer).metadata()).format).toBe('webp');
    }
  });

  it('makes small quotation thumbnails with the same access check and leaves the original unchanged', async () => {
    rows.push(row());
    const original = await sharp({ create: { width: 320, height: 200, channels: 3, background: 'red' } }).webp().toBuffer();
    mocks.read.mockResolvedValue(original);
    const preview = await readCatalogProductImage(7, 'old-image', 9, true);
    expect(mocks.access).toHaveBeenCalledWith(7, 9, undefined, 'read');
    expect(await sharp(preview).metadata()).toMatchObject({ width: 80, height: 50, format: 'webp' });
    expect(await readCatalogProductImage(7, 'old-image', 9)).toEqual(original);
    mocks.access.mockRejectedValueOnce(new Error('Sin acceso'));
    await expect(readCatalogProductImage(7, 'old-image', 9, true)).rejects.toThrow('Sin acceso');
    expect(mocks.read).toHaveBeenCalledTimes(2);
  });

  it('replays an identical request without storing duplicates or changing a later main selection', async () => {
    const files = [await file(), await file('blue')];
    await addCatalogProductImages(7, requestId, files, 9, 1);
    await setCatalogProductMainImage(7, rows[0]!.id, 9);
    await addCatalogProductImages(7, requestId, files, 9, 1);
    expect(mocks.store).toHaveBeenCalledTimes(2);
    expect(rows.filter((image) => image.isMain)).toEqual([rows[0]]);
  });

  it('rejects receipt reuse for changed bytes, actor, product or main choice', async () => {
    const original = await file();
    await addCatalogProductImages(7, requestId, [original], 9, 0);
    await expect(addCatalogProductImages(7, requestId, [await file('blue')], 9, 0)).rejects.toMatchObject({ statusCode: 409 });
    await expect(addCatalogProductImages(7, requestId, [original], 10, 0)).rejects.toMatchObject({ statusCode: 409 });
    await expect(addCatalogProductImages(8, requestId, [original], 9, 0)).rejects.toMatchObject({ statusCode: 409 });
    await expect(addCatalogProductImages(7, requestId, [original], 9)).rejects.toMatchObject({ statusCode: 409 });
    expect(rows[0]!.sha256).toBe(createHash('sha256').update(original.buffer).digest('hex'));
  });

  it('checks the six-image cap after locking and before writing storage', async () => {
    rows = Array.from({ length: 6 }, (_, index) => row({ id: String(index), isMain: index === 0 }));
    await expect(addCatalogProductImages(7, requestId, [await file()], 9)).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.store).not.toHaveBeenCalled();
  });

  it('cleans every attempted object if storage fails inside the transaction', async () => {
    mocks.store.mockRejectedValueOnce(new Error('storage unavailable'));
    await expect(addCatalogProductImages(7, requestId, [await file()], 9)).rejects.toThrow('storage unavailable');
    expect(mocks.remove).toHaveBeenCalledWith(expect.stringMatching(/^catalog\/product-images\/7\//), false);
  });

  it('rejects spoofed bytes, oversized buffers and animated images before storage', async () => {
    await expect(addCatalogProductImages(7, requestId, [{ buffer: Buffer.from('<svg/>'), size: 6, originalname: 'fake.png' } as Express.Multer.File], 9)).rejects.toMatchObject({ statusCode: 400 });
    await expect(addCatalogProductImages(7, requestId, [{ buffer: Buffer.alloc(8 * 1024 * 1024 + 1), size: 1 } as Express.Multer.File], 9)).rejects.toMatchObject({ statusCode: 400 });
    const gif = await sharp({ create: { width: 2, height: 2, channels: 3, background: 'red' } }).gif().toBuffer();
    await expect(addCatalogProductImages(7, requestId, [{ buffer: gif, size: gif.length, originalname: 'image.png' } as Express.Multer.File], 9)).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.store).not.toHaveBeenCalled();
  });

  it('promotes a remaining image and makes deletion retryable while retaining the receipt', async () => {
    rows = [row(), row({ id: 'second', isMain: false })];
    const result = await removeCatalogProductImage(7, 'old-image', 9);
    expect(result.items).toHaveLength(1); expect(result.items[0]!.isMain).toBe(true);
    await removeCatalogProductImage(7, 'old-image', 9);
    expect(rows[0]!.update).toHaveBeenCalledOnce();
    expect(rows[0]!.removedAt).toBeInstanceOf(Date);
    await expect(readCatalogProductImage(7, 'old-image', 9)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('rejects gallery reads, writes and protected files before accessing images when warehouse scope denies', async () => {
    mocks.access.mockRejectedValue(Object.assign(new Error('scope denied'), { statusCode: 403 }));
    for (const task of [() => listCatalogProductImages(7, 9), () => readCatalogProductImage(7, 'x', 9), () => addCatalogProductImages(7, requestId, [], 9), () => setCatalogProductMainImage(7, 'x', 9), () => removeCatalogProductImage(7, 'x', 9)]) {
      await expect(task()).rejects.toMatchObject({ statusCode: 403 });
    }
    expect(mocks.product).not.toHaveBeenCalled(); expect(mocks.all).not.toHaveBeenCalled(); expect(mocks.one).not.toHaveBeenCalled(); expect(mocks.read).not.toHaveBeenCalled(); expect(mocks.store).not.toHaveBeenCalled();
  });

  it('keeps files scoped to their product and rejects non-ACC galleries', async () => {
    rows = [row()];
    await expect(readCatalogProductImage(8, 'old-image', 9)).rejects.toMatchObject({ statusCode: 404 });
    mocks.product.mockResolvedValue({ id: 7, division: 'MEC', tipo: 'estandar' });
    await expect(listCatalogProductImages(7, 9)).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it('projects main image metadata in a single batched query without reading files', async () => {
    expect(await catalogProductMainImages([])).toEqual(new Map());
    expect(mocks.all).not.toHaveBeenCalled();
    mocks.all.mockResolvedValue([row()]);
    const result = await catalogProductMainImages([7, 8, 7]);
    expect(mocks.all).toHaveBeenCalledOnce();
    expect(mocks.all).toHaveBeenCalledWith(expect.objectContaining({ attributes: ['id', 'catalogItemId', 'nombre'], where: expect.objectContaining({ removedAt: null, isMain: true }) }));
    expect(result.get(7)).toEqual({ id: 'old-image', nombre: 'Foto', url: '/api/catalog/7/images/old-image/file' });
    expect(mocks.read).not.toHaveBeenCalled(); expect(mocks.access).not.toHaveBeenCalled();
  });
});
