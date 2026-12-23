import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { phase2Detail } from './rental-phase2.fixtures.js';
import { readRentalReservationReferenceImages, withRentalCategoryImageSnapshot } from '../rental-category-image.service.js';

import type { Transaction } from 'sequelize';

const db = vi.hoisted(() => ({ all: vi.fn(), one: vi.fn(), read: vi.fn(), configuration: vi.fn(), vehicle: vi.fn() }));
vi.mock('../../config/database.js', () => ({ sequelize: {} }));
vi.mock('../../models/RentalCategoryImage.js', () => ({ RentalCategoryImage: { findAll: db.all, findOne: db.one } }));
vi.mock('../../models/RentalConfiguration.js', () => ({ RentalConfiguration: { findByPk: db.configuration } }));
vi.mock('../../models/FleetVehicle.js', () => ({ FleetVehicle: { findByPk: db.vehicle } }));
vi.mock('../file-storage.service.js', () => ({ readStoredFile: db.read, removeStoredFile: vi.fn(), storeFile: vi.fn() }));

const tx = { LOCK: { UPDATE: 'UPDATE' } } as Transaction;
const image = (id = 'saved', categoryId = 'sedan') => ({ id, categoryId, nombre: id, url: `/api/rent-a-car/category-images/${id}/file` });

beforeEach(() => {
  vi.resetAllMocks(); db.all.mockResolvedValue([]);
  db.one.mockImplementation(async ({ where }: { where: { id: string; categoryId: string } }) => ({ ...where, storageKey: `trusted/${where.id}.webp`, archivedAt: new Date() }));
  db.read.mockImplementation(async () => sharp({ create: { width: 120, height: 60, channels: 4, background: '#315080' } }).webp().toBuffer());
  db.configuration.mockRejectedValue(new Error('Do not load configuration for reference images'));
  db.vehicle.mockRejectedValue(new Error('Do not load Fleet for reference images'));
});

describe('Reservation reference image snapshots, isolated from current prices and Fleet', () => {
  it('captures only the resolved category and does not change amounts or the input snapshot', async () => {
    db.all.mockResolvedValue([image('new')]);
    const detail = phase2Detail(); const before = structuredClone(detail);
    expect(await withRentalCategoryImageSnapshot(detail, undefined, tx)).toEqual({ ...before, imagenesReferenciales: [image('new')] });
    expect(db.all).toHaveBeenCalledWith(expect.objectContaining({ where: { categoryId: 'sedan', archivedAt: null }, transaction: tx }));
    expect(detail).toEqual(before);
  });

  it.each([{ images: [] }, { images: [image('old')] }])('preserves existing same-category images, including empty metadata: %j', async ({ images }) => {
    const previous = phase2Detail({ imagenesReferenciales: images });
    const next = await withRentalCategoryImageSnapshot(phase2Detail({ total: 22222 }), previous, tx);
    expect(next.imagenesReferenciales).toEqual(images);
    expect(next.imagenesReferenciales).not.toBe(images); expect(next.total).toBe(22222);
    expect(db.all).not.toHaveBeenCalled();
  });

  it('uses the new category after a category change, never the previous saved photos', async () => {
    db.all.mockResolvedValue([image('van', 'van')]);
    const result = await withRentalCategoryImageSnapshot(phase2Detail({ categoriaRentacar: 'van' }), phase2Detail({ imagenesReferenciales: [image('old')] }), tx);
    expect(result.imagenesReferenciales).toEqual([image('van', 'van')]);
    expect(db.all).toHaveBeenCalledWith(expect.objectContaining({ where: { categoryId: 'van', archivedAt: null }, transaction: tx }));
  });

  it('keeps quoted reference metadata during conversion without reading the current image catalog', async () => {
    const frozen = phase2Detail({ imagenesReferenciales: [image('quoted')] });
    const result = await withRentalCategoryImageSnapshot(frozen, undefined, tx);
    expect(result).toEqual(frozen); expect(result.imagenesReferenciales).not.toBe(frozen.imagenesReferenciales);
    expect(db.all).not.toHaveBeenCalled();
  });

  it('reads archived snapshot image identifiers from trusted storage and ignores snapshot URLs', async () => {
    const detail = phase2Detail({ imagenesReferenciales: [{ ...image(), url: 'https://untrusted.invalid/image' }] });
    const bytes = await readRentalReservationReferenceImages(detail);
    expect(bytes).toHaveLength(1); expect((await sharp(bytes[0]).metadata()).format).toBe('jpeg');
    expect(db.one).toHaveBeenCalledWith({ where: { id: 'saved', categoryId: 'sedan' } });
    expect(db.read).toHaveBeenCalledWith('trusted/saved.webp', expect.any(String));
    expect(db.all).not.toHaveBeenCalled(); expect(db.configuration).not.toHaveBeenCalled(); expect(db.vehicle).not.toHaveBeenCalled();
  });

  it('falls back only to the saved category for legacy documents missing image metadata', async () => {
    db.all.mockResolvedValue([image('fallback')]);
    expect(await readRentalReservationReferenceImages(phase2Detail())).toHaveLength(1);
    expect(db.all).toHaveBeenCalledWith(expect.objectContaining({ where: { categoryId: 'sedan', archivedAt: null } }));
    expect(db.configuration).not.toHaveBeenCalled(); expect(db.vehicle).not.toHaveBeenCalled();
  });

  it('does not repopulate intentionally empty snapshots or invent images for missing legacy categories', async () => {
    expect(await readRentalReservationReferenceImages(phase2Detail({ imagenesReferenciales: [] }))).toEqual([]);
    expect(await readRentalReservationReferenceImages(phase2Detail({ categoriaRentacar: undefined }))).toEqual([]);
    expect(db.all).not.toHaveBeenCalled(); expect(db.one).not.toHaveBeenCalled();
  });

  it('does not silently substitute another image when a saved image cannot be found', async () => {
    db.one.mockResolvedValue(null);
    await expect(readRentalReservationReferenceImages(phase2Detail({ imagenesReferenciales: [image()] }))).rejects.toMatchObject({ statusCode: 404 });
    expect(db.all).not.toHaveBeenCalled();
  });

  it('keeps the remaining saved images for email when the first is unavailable, without querying the catalog', async () => {
    db.one.mockResolvedValueOnce(null);
    const detail = phase2Detail({ imagenesReferenciales: [image('missing'), image('usable')] });
    const bytes = await readRentalReservationReferenceImages(detail, { allowPartial: true });
    expect(bytes).toHaveLength(1);
    expect(db.read).toHaveBeenCalledWith('trusted/usable.webp', expect.any(String));
    expect(db.all).not.toHaveBeenCalled();
  });
});
