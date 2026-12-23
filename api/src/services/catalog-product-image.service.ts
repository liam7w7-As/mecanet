import { createHash, randomUUID } from 'node:crypto';

import { Op, Transaction, UniqueConstraintError } from 'sequelize';
import sharp from 'sharp';

import { readStoredFile, removeStoredFile, storeFile } from './file-storage.service.js';
import { assertCatalogWarehouseAccess } from './warehouse-access.service.js';
import { sequelize } from '../config/database.js';
import { CatalogItem } from '../models/CatalogItem.js';
import { CatalogProductImage } from '../models/CatalogProductImage.js';
import { ApiError } from '../utils/ApiError.js';

export const CATALOG_PRODUCT_MAX_IMAGES = 6;
export const CATALOG_PRODUCT_IMAGE_MAX_MB = 8;
const isolation = { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED };
const serialize = (image: CatalogProductImage) => ({
  id: image.id, catalogItemId: image.catalogItemId, nombre: image.nombre, isMain: image.isMain,
  url: `/api/catalog/${image.catalogItemId}/images/${image.id}/file`,
});

export interface CatalogProductMainImage { id: string; nombre: string; url: string }

/** Internal batched projection: callers pass only IDs from their already scoped catalog/stock rows. */
export async function catalogProductMainImages(ids: number[]): Promise<Map<number, CatalogProductMainImage>> {
  if (!ids.length) return new Map();
  const images = await CatalogProductImage.findAll({
    where: { catalogItemId: { [Op.in]: [...new Set(ids)] }, removedAt: null, isMain: true },
    attributes: ['id', 'catalogItemId', 'nombre'],
  });
  return new Map(images.map((image) => [image.catalogItemId, {
    id: image.id, nombre: image.nombre, url: `/api/catalog/${image.catalogItemId}/images/${image.id}/file`,
  }]));
}

async function assertProduct(id: number, actor: number, mode: 'read' | 'write', transaction?: Transaction) {
  await assertCatalogWarehouseAccess(id, actor, transaction, mode);
  const item = await CatalogItem.findByPk(id, { transaction, ...(transaction ? { lock: transaction.LOCK.UPDATE } : {}) });
  if (!item) throw ApiError.notFound('No se encontró el producto.');
  if (item.division !== 'ACC' || item.tipo !== 'parte') throw ApiError.badRequest('La galería corresponde a productos ACC.');
}

const activeImages = (catalogItemId: number, transaction?: Transaction) => CatalogProductImage.findAll({
  where: { catalogItemId, removedAt: null }, order: [['createdAt', 'ASC'], ['requestId', 'ASC'], ['position', 'ASC']], transaction,
});
async function snapshot(catalogItemId: number, transaction?: Transaction) {
  return {
    items: (await activeImages(catalogItemId, transaction)).map(serialize),
    maxImages: CATALOG_PRODUCT_MAX_IMAGES, maxFileSizeMb: CATALOG_PRODUCT_IMAGE_MAX_MB,
  };
}

export async function listCatalogProductImages(id: number, actor: number) {
  await assertProduct(id, actor, 'read');
  return snapshot(id);
}

export async function addCatalogProductImages(id: number, requestId: string, files: Express.Multer.File[], actor: number, mainIndex: number | null = null) {
  await assertProduct(id, actor, 'write');
  if (!files.length || files.length > CATALOG_PRODUCT_MAX_IMAGES) throw ApiError.badRequest('Selecciona entre 1 y 6 imágenes.');
  if (mainIndex !== null && (!Number.isInteger(mainIndex) || mainIndex < 0 || mainIndex >= files.length)) throw ApiError.badRequest('Imagen principal inválida.');
  const prepared = await Promise.all(files.map(async (file) => {
    if (!file.buffer.length || file.buffer.length > CATALOG_PRODUCT_IMAGE_MAX_MB * 1024 * 1024 || file.size > CATALOG_PRODUCT_IMAGE_MAX_MB * 1024 * 1024) {
      throw ApiError.badRequest('Cada imagen puede pesar hasta 8 MB.');
    }
    let bytes: Buffer;
    try {
      const image = sharp(file.buffer, { limitInputPixels: 40_000_000, failOn: 'error' });
      const info = await image.metadata();
      if (!['jpeg', 'png', 'webp'].includes(info.format ?? '') || (info.pages ?? 1) > 1) throw new Error('format');
      bytes = await image.rotate().resize({ width: 1800, height: 1800, fit: 'inside', withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
    } catch {
      throw ApiError.badRequest('Imagen inválida. Usa una foto JPG, PNG o WebP.');
    }
    return {
      bytes, sha256: createHash('sha256').update(file.buffer).digest('hex'),
      nombre: [...file.originalname].filter((char) => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127 && !'/\\'.includes(char)).join('').slice(0, 150) || 'Imagen del producto',
    };
  }));
  const stored: string[] = [];
  try {
    return await sequelize.transaction(isolation, async (transaction) => {
      // Every gallery writer takes the product lock, including removal and main selection.
      await assertProduct(id, actor, 'write', transaction);
      const previous = await CatalogProductImage.findAll({ where: { requestId }, order: [['position', 'ASC']], transaction });
      if (previous.length) {
        if (previous.length !== prepared.length || previous.some((image, index) =>
          image.catalogItemId !== id || image.createdBy !== actor || image.removedAt || image.requestMainIndex !== mainIndex || image.sha256 !== prepared[index]!.sha256)) {
          throw ApiError.conflict('La solicitud ya fue utilizada con otras imágenes.');
        }
        return snapshot(id, transaction);
      }
      const current = await activeImages(id, transaction);
      if (current.length + prepared.length > CATALOG_PRODUCT_MAX_IMAGES) throw ApiError.conflict('Puedes guardar hasta 6 imágenes por producto.');
      const selectedIndex = mainIndex ?? (current.length === 0 ? 0 : null);
      if (selectedIndex !== null) await CatalogProductImage.update({ isMain: false }, { where: { catalogItemId: id, removedAt: null }, transaction });
      for (const [position, image] of prepared.entries()) {
        const imageId = randomUUID();
        const storageKey = `catalog/product-images/${id}/${imageId}.webp`;
        stored.push(storageKey);
        await storeFile(storageKey, image.bytes, 'image/webp');
        await CatalogProductImage.create({
          id: imageId, catalogItemId: id, requestId, position, requestMainIndex: mainIndex,
          nombre: image.nombre, sha256: image.sha256, storageKey, createdBy: actor,
          isMain: position === selectedIndex, removedAt: null,
        }, { transaction });
      }
      return snapshot(id, transaction);
    });
  } catch (error) {
    await Promise.all(stored.map(async (key) => {
      try {
        // A lost COMMIT acknowledgement must not delete files whose rows did commit.
        if (!await CatalogProductImage.findOne({ where: { storageKey: key } })) await removeStoredFile(key, false);
      } catch { /* Preserve uncertain objects for the existing storage audit. */ }
    }));
    if (error instanceof UniqueConstraintError) throw ApiError.conflict('La solicitud de imágenes ya fue utilizada.');
    throw error;
  }
}

export const setCatalogProductMainImage = (id: number, imageId: string, actor: number) => sequelize.transaction(isolation, async (transaction) => {
  await assertProduct(id, actor, 'write', transaction);
  const images = await activeImages(id, transaction);
  const selected = images.find((image) => image.id === imageId);
  if (!selected) throw ApiError.notFound('No se encontró la imagen.');
  await CatalogProductImage.update({ isMain: false }, { where: { catalogItemId: id, removedAt: null }, transaction });
  await selected.update({ isMain: true }, { transaction });
  return snapshot(id, transaction);
});

export async function removeCatalogProductImage(id: number, imageId: string, actor: number) {
  let storageKey: string | undefined;
  const result = await sequelize.transaction(isolation, async (transaction) => {
    await assertProduct(id, actor, 'write', transaction);
    const image = await CatalogProductImage.findOne({ where: { id: imageId, catalogItemId: id }, transaction });
    if (!image) throw ApiError.notFound('No se encontró la imagen.');
    storageKey = image.storageKey;
    if (!image.removedAt) {
      await image.update({ isMain: false, removedAt: new Date() }, { transaction });
      const remaining = await activeImages(id, transaction);
      if (remaining.length && !remaining.some((entry) => entry.isMain)) await remaining[0]!.update({ isMain: true }, { transaction });
    }
    return snapshot(id, transaction);
  });
  if (storageKey) await removeStoredFile(storageKey);
  return result;
}

export async function readCatalogProductImage(id: number, imageId: string, actor: number, thumbnail = false) {
  await assertProduct(id, actor, 'read');
  const image = await CatalogProductImage.findOne({ where: { id: imageId, catalogItemId: id, removedAt: null } });
  if (!image) throw ApiError.notFound('No se encontró la imagen.');
  const bytes = await readStoredFile(image.storageKey, 'No se encontró la imagen en el almacenamiento.');
  return thumbnail
    ? sharp(bytes).resize(80, 80, { fit: 'inside', withoutEnlargement: true }).webp().toBuffer()
    : bytes;
}
