import { createHash, randomUUID } from 'node:crypto';

import { Transaction } from 'sequelize';
import sharp from 'sharp';

import { readStoredFile, removeStoredFile, storeFile } from './file-storage.service.js';
import { sequelize } from '../config/database.js';
import { env } from '../config/env.js';
import { RentalCategoryImage } from '../models/RentalCategoryImage.js';
import { RentalConfiguration } from '../models/RentalConfiguration.js';
import { ApiError } from '../utils/ApiError.js';

import type { RentalBookingDetails, RentalCategoryReferenceImage } from '@unithor/shared';

export const RENTAL_CATEGORY_MAX_IMAGES = 6;
export const RENTAL_CATEGORY_IMAGE_MAX_MB = env.MAX_INSPECTION_PHOTO_SIZE_MB;
const isolation = { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED };
const serialize = (image: RentalCategoryImage): RentalCategoryReferenceImage => ({
  id: image.id, categoryId: image.categoryId, nombre: image.nombre,
  url: `/api/rent-a-car/category-images/${image.id}/file`,
});

export const rentalCategoryImageSnapshot = async (categoryId: string | null | undefined, transaction?: Transaction) =>
  categoryId ? (await RentalCategoryImage.findAll({
    where: { categoryId, archivedAt: null }, order: [['createdAt', 'ASC'], ['requestId', 'ASC'], ['position', 'ASC']], transaction,
  })).map(serialize) : [];

/** Preserve same-category historical snapshots, including an intentionally empty array. */
export async function withRentalCategoryImageSnapshot(detail: RentalBookingDetails, previous?: RentalBookingDetails,
  transaction?: Transaction): Promise<RentalBookingDetails> {
  const images = previous?.categoriaRentacar === detail.categoriaRentacar && previous?.imagenesReferenciales !== undefined
    ? previous.imagenesReferenciales
    : detail.imagenesReferenciales ?? await rentalCategoryImageSnapshot(detail.categoriaRentacar, transaction);
  return { ...detail, imagenesReferenciales: structuredClone(images) };
}

export const listRentalCategoryImages = async (transaction?: Transaction) => ({
  items: (await RentalCategoryImage.findAll({
    where: { archivedAt: null }, order: [['createdAt', 'ASC'], ['requestId', 'ASC'], ['position', 'ASC']], transaction,
  })).map(serialize),
  maxImages: RENTAL_CATEGORY_MAX_IMAGES, maxFileSizeMb: RENTAL_CATEGORY_IMAGE_MAX_MB,
});

async function lockCategory(categoryId: string, transaction: Transaction) {
  // The same lock serializes configuration edits, additions and removals of images.
  const config = await RentalConfiguration.findByPk(1, { transaction, lock: transaction.LOCK.UPDATE });
  if (!config?.configuration.categorias.some(({ id }) => id === categoryId)) {
    throw ApiError.notFound('Guarda la categoría antes de añadir imágenes.');
  }
}

export async function addRentalCategoryImages(categoryId: string, requestId: string, files: Express.Multer.File[], actor: number) {
  if (!files.length || files.length > RENTAL_CATEGORY_MAX_IMAGES) throw ApiError.badRequest('Selecciona entre 1 y 6 imágenes.');
  // Decode real image bytes, reject animated/unsafe content and strip metadata before storage.
  const prepared = await Promise.all(files.map(async (file) => {
    if (file.size > RENTAL_CATEGORY_IMAGE_MAX_MB * 1024 * 1024) {
      throw ApiError.badRequest(`Cada imagen puede pesar hasta ${RENTAL_CATEGORY_IMAGE_MAX_MB} MB.`);
    }
    let bytes: Buffer;
    try {
      const image = sharp(file.buffer, { limitInputPixels: 40_000_000, failOn: 'error' });
      const info = await image.metadata();
      if (!['jpeg', 'png', 'webp'].includes(info.format ?? '') || (info.pages ?? 1) > 1) throw new Error('format');
      bytes = await image.rotate().resize({ width: 1600, height: 1200, fit: 'inside', withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
    } catch {
      throw ApiError.badRequest(`«${file.originalname.slice(0, 100)}» no es una imagen válida. Usa JPG, PNG o WebP.`);
    }
    return {
      bytes, sha256: createHash('sha256').update(file.buffer).digest('hex'),
      nombre: [...file.originalname].filter((character) => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127 && !'/\\'.includes(character)).join('').slice(0, 150) || 'Imagen referencial',
    };
  }));
  const stored: string[] = [];
  try {
    return await sequelize.transaction(isolation, async (transaction) => {
      await lockCategory(categoryId, transaction);
      const previous = await RentalCategoryImage.findAll({ where: { requestId }, order: [['position', 'ASC']], transaction });
      if (previous.length) {
        if (previous.length !== prepared.length || previous.some((image, index) =>
          image.categoryId !== categoryId || image.createdBy !== actor || image.archivedAt || image.sha256 !== prepared[index]!.sha256)) {
          throw ApiError.conflict('La solicitud de imágenes ya fue utilizada. Selecciona las imágenes nuevamente.');
        }
        return listRentalCategoryImages(transaction);
      }
      const count = await RentalCategoryImage.count({ where: { categoryId, archivedAt: null }, transaction });
      if (count + prepared.length > RENTAL_CATEGORY_MAX_IMAGES) throw ApiError.conflict('Puedes guardar hasta 6 imágenes por categoría.');
      for (const [position, image] of prepared.entries()) {
        const id = randomUUID();
        const storageKey = `rentals/category-images/${id}.webp`;
        await storeFile(storageKey, image.bytes, 'image/webp');
        stored.push(storageKey);
        await RentalCategoryImage.create({
          id, categoryId, requestId, position, nombre: image.nombre, sha256: image.sha256, storageKey, createdBy: actor, archivedAt: null,
        }, { transaction });
      }
      return listRentalCategoryImages(transaction);
    });
  } catch (error) {
    await Promise.all(stored.map((key) => removeStoredFile(key, false)));
    throw error;
  }
}

export const archiveRentalCategoryImage = (categoryId: string, id: string) => sequelize.transaction(isolation, async (transaction) => {
  await lockCategory(categoryId, transaction);
  const image = await RentalCategoryImage.findOne({ where: { id, categoryId }, transaction });
  if (!image) throw ApiError.notFound('No se encontró la imagen referencial.');
  if (!image.archivedAt) await image.update({ archivedAt: new Date() }, { transaction });
  return listRentalCategoryImages(transaction);
});

export async function readRentalCategoryImage(id: string) {
  const image = await RentalCategoryImage.findByPk(id);
  if (!image) throw ApiError.notFound('No se encontró la imagen referencial.');
  return readStoredFile(image.storageKey, 'No se encontró la imagen referencial en el almacenamiento.');
}

/** Stored image identifiers are server generated; never fetch snapshot URLs or arbitrary paths. */
async function readReferenceImage({ id, categoryId }: RentalCategoryReferenceImage) {
  const image = await RentalCategoryImage.findOne({ where: { id, categoryId } });
  if (!image) throw ApiError.notFound('No se encontró una imagen referencial de la cotización.');
  const bytes = await readStoredFile(image.storageKey, 'No se encontró una imagen referencial de la cotización.');
  return sharp(bytes).flatten({ background: '#ffffff' }).jpeg({ quality: 90 }).toBuffer();
}

export async function readRentalQuotationReferenceImages(images: readonly RentalCategoryReferenceImage[]) {
  return Promise.all(images.slice(0, RENTAL_CATEGORY_MAX_IMAGES).map(readReferenceImage));
}

/** Legacy fallback reads images by the saved category ID, never current Fleet/configuration. */
export async function readRentalReservationReferenceImages(detail: RentalBookingDetails, { allowPartial = false } = {}) {
  const images = detail.imagenesReferenciales ?? await rentalCategoryImageSnapshot(detail.categoriaRentacar);
  if (!allowPartial) return readRentalQuotationReferenceImages(images);
  // For the request email, keep usable photos in their original order even if a file is missing.
  const results = await Promise.allSettled(images.slice(0, RENTAL_CATEGORY_MAX_IMAGES).map(readReferenceImage));
  return results.flatMap((result) => result.status === 'fulfilled' ? [result.value] : []);
}
