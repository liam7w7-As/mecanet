import {
  catalogItemQuerySchema,
  createCatalogItemSchema,
  createCatalogItemsBulkSchema,
  importRequestQuerySchema,
  updateCatalogItemSchema,
  updateStockSchema,
} from '@unithor/shared';
import { Router } from 'express';
import { z } from 'zod';

import { catalogProductImageRouter } from './catalog-product-image.routes.js';
import { dpCatalogRouter } from './dp-configuration.routes.js';
import {
  adjustStockHandler,
  createCatalogItemHandler,
  createCatalogItemsBulkHandler,
  deleteCatalogItemHandler,
  getCatalogItemByIdHandler,
  getCatalogEventsHandler,
  getCatalogItemsHandler,
  scanCatalogHandler,
  updateCatalogItemHandler,
} from '../controllers/catalog.controller.js';
import {
  downloadImportTemplateHandler,
  importSpreadsheetHandler,
} from '../controllers/import.controller.js';
import { authenticate } from '../middlewares/authenticate.js';
import { catalogImageUpload } from '../middlewares/catalog-image-upload.js';
import { spreadsheetUpload } from '../middlewares/spreadsheet-upload.js';
import { validate } from '../middlewares/validate.js';
import { hasPermission } from '../services/permission.service.js';
import { ApiError } from '../utils/ApiError.js';

import type { NextFunction, Request, RequestHandler, Response } from 'express';

export const catalogRouter = Router();

const idParamSchema = z.object({
  id: z.coerce.number().int().positive('ID de item de catálogo inválido'),
});

const authorizeAny = (
  permissions: Array<{ modulo: string; accion: string }>,
): RequestHandler => {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        throw ApiError.internal('Error de programación: authorizeAny requiere authenticate previo');
      }

      const userId = req.user.id;
      const checks = await Promise.all(
        permissions.map((permission) =>
          hasPermission(userId, permission.modulo, permission.accion),
        ),
      );

      if (!checks.some(Boolean)) {
        throw ApiError.forbidden('No tienes permiso para esta acción');
      }

      next();
    } catch (error) {
      next(error);
    }
  };
};

catalogRouter.use(authenticate);
catalogRouter.use(catalogProductImageRouter);
catalogRouter.use('/dp', authorizeAny([
  { modulo: 'taller', accion: 'read' },
  { modulo: 'comercial', accion: 'read' },
  { modulo: 'cotizaciones_dp', accion: 'create' },
]), dpCatalogRouter);

catalogRouter.get(
  '/events',
  authorizeAny([
    { modulo: 'taller', accion: 'read' },
    { modulo: 'comercial', accion: 'read' },
  ]),
  getCatalogEventsHandler,
);

catalogRouter.get(
  '/',
  validate({ query: catalogItemQuerySchema }),
  (req, res, next) => authorizeAny([
    { modulo: 'taller', accion: 'read' },
    { modulo: 'comercial', accion: 'read' },
    ...(res.locals.validatedQuery.division === 'ACC' ? [{ modulo: 'cotizaciones_dp', accion: 'create' }] : []),
  ])(req, res, next),
  getCatalogItemsHandler,
);

catalogRouter.post(
  '/',
  authorizeAny([
    { modulo: 'taller', accion: 'create' },
    { modulo: 'admin', accion: 'create' },
    { modulo: 'almacen', accion: 'create' },
  ]),
  validate({ body: createCatalogItemSchema }),
  createCatalogItemHandler,
);

catalogRouter.post(
  '/scan',
  authorizeAny([
    { modulo: 'taller', accion: 'create' },
    { modulo: 'admin', accion: 'create' },
  ]),
  catalogImageUpload,
  scanCatalogHandler,
);

catalogRouter.post(
  '/bulk',
  authorizeAny([
    { modulo: 'taller', accion: 'create' },
    { modulo: 'admin', accion: 'create' },
  ]),
  validate({ body: createCatalogItemsBulkSchema }),
  createCatalogItemsBulkHandler,
);

catalogRouter.get(
  '/import/template',
  authorizeAny([
    { modulo: 'taller', accion: 'import' },
    { modulo: 'admin', accion: 'import' },
  ]),
  downloadImportTemplateHandler('catalog'),
);

catalogRouter.post(
  '/import',
  authorizeAny([
    { modulo: 'taller', accion: 'import' },
    { modulo: 'admin', accion: 'import' },
  ]),
  validate({ query: importRequestQuerySchema }),
  spreadsheetUpload,
  importSpreadsheetHandler('catalog'),
);

catalogRouter.post(
  '/:id/stock',
  authorizeAny([
    { modulo: 'taller', accion: 'update' },
    { modulo: 'admin', accion: 'update' },
  ]),
  validate({ params: idParamSchema, body: updateStockSchema }),
  adjustStockHandler,
);

catalogRouter.get(
  '/:id',
  authorizeAny([
    { modulo: 'taller', accion: 'read' },
    { modulo: 'comercial', accion: 'read' },
  ]),
  validate({ params: idParamSchema }),
  getCatalogItemByIdHandler,
);

catalogRouter.patch(
  '/:id',
  authorizeAny([
    { modulo: 'taller', accion: 'update' },
    { modulo: 'admin', accion: 'update' },
  ]),
  validate({ params: idParamSchema, body: updateCatalogItemSchema }),
  updateCatalogItemHandler,
);

catalogRouter.delete(
  '/:id',
  authorizeAny([
    { modulo: 'taller', accion: 'delete' },
    { modulo: 'admin', accion: 'delete' },
  ]),
  validate({ params: idParamSchema }),
  deleteCatalogItemHandler,
);
