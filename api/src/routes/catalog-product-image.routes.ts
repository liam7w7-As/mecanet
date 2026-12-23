import { Router } from 'express';
import { z } from 'zod';

import { catalogProductImageUpload } from '../middlewares/catalog-product-image-upload.js';
import { validate } from '../middlewares/validate.js';
import { addCatalogProductImages, listCatalogProductImages, readCatalogProductImage, removeCatalogProductImage, setCatalogProductMainImage } from '../services/catalog-product-image.service.js';
import { hasPermission } from '../services/permission.service.js';
import { assertCatalogWarehouseAccess } from '../services/warehouse-access.service.js';
import { ApiError } from '../utils/ApiError.js';

import type { RequestHandler } from 'express';

const params = z.object({ id: z.coerce.number().int().positive() });
const imageParams = params.extend({ imageId: z.string().uuid().transform((id) => id.toLowerCase()) });
const allow = (actions: Array<'read' | 'create' | 'update'>): RequestHandler => async (req, _res, next) => {
  try {
    if (!req.user) throw ApiError.unauthorized();
    const permissions = actions.flatMap((action) => (action === 'read' ? ['taller', 'comercial', 'almacen'] : action === 'update' ? ['taller', 'admin', 'almacen'] : ['taller', 'admin']).map((module) => hasPermission(req.user!.id, module, action)));
    const warehouseCreate = actions.includes('create') && await hasPermission(req.user.id, 'almacen', 'read') && await hasPermission(req.user.id, 'almacen', 'create');
    if (!(await Promise.all(permissions)).some(Boolean) && !warehouseCreate) throw ApiError.forbidden('No tienes permiso para esta acción');
    next();
  } catch (error) { next(error); }
};
// Mounted after catalog authentication. Scope is checked before accepting multipart bytes, and in every service.
const scope: RequestHandler = async (req, _res, next) => {
  try { await assertCatalogWarehouseAccess(Number(req.params.id), req.user!.id); next(); } catch (error) { next(error); }
};
export const catalogProductImageRouter = Router();
catalogProductImageRouter.get('/:id/images', allow(['read']), validate({ params }), async (req, res) => {
  res.set('Cache-Control', 'private, no-store').json(await listCatalogProductImages(Number(req.params.id), req.user!.id));
});
catalogProductImageRouter.post('/:id/images', allow(['create', 'update']), validate({ params }), scope, catalogProductImageUpload,
  validate({ body: z.object({ requestId: z.string().uuid().transform((id) => id.toLowerCase()), mainIndex: z.coerce.number().int().min(0).max(5).optional() }).strict() }), async (req, res) => {
    res.set('Cache-Control', 'private, no-store').status(201).json(await addCatalogProductImages(Number(req.params.id), req.body.requestId as string, (req.files as Express.Multer.File[] | undefined) ?? [], req.user!.id, req.body.mainIndex as number | undefined));
  });
catalogProductImageRouter.put('/:id/images/:imageId/main', allow(['update']), validate({ params: imageParams }), async (req, res) => {
  res.set('Cache-Control', 'private, no-store').json(await setCatalogProductMainImage(Number(req.params.id), String(req.params.imageId), req.user!.id));
});
catalogProductImageRouter.delete('/:id/images/:imageId', allow(['update']), validate({ params: imageParams }), async (req, res) => {
  res.set('Cache-Control', 'private, no-store').json(await removeCatalogProductImage(Number(req.params.id), String(req.params.imageId), req.user!.id));
});
catalogProductImageRouter.get('/:id/images/:imageId/file', allow(['read']), validate({ params: imageParams }), async (req, res) => {
  const bytes = await readCatalogProductImage(Number(req.params.id), String(req.params.imageId), req.user!.id, req.query.size === 'thumbnail');
  res.set({ 'Content-Type': 'image/webp', 'Content-Length': String(bytes.length),
    'Content-Disposition': 'inline; filename="producto.webp"', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }).end(bytes);
});
