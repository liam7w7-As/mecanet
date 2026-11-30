import {
  convertQuotationToWorkOrderSchema,
  createQuotationSchema,
  QUOTATION_MAX_PHOTOS,
  quotationQuerySchema,
  updateQuotationSchema,
  WORK_ORDER_INSPECTION_PHOTO_SLOTS,
  createRecordSalesAccessGrantSchema,
  salesAccessGrantParamsSchema,
} from '@unithor/shared';
import { Router } from 'express';
import { z } from 'zod';

import { getQuotationPaymentsHandler } from '../controllers/payment.controller.js';
import {
  archiveQuotationHandler,
  convertToWorkOrderHandler,
  createQuotationHandler,
  deleteQuotationHandler,
  getQuotationByIdHandler,
  getQuotationInspectionPhotoHandler,
  getQuotationPhotoHandler,
  getQuotationsHandler,
  unarchiveQuotationHandler,
  updateQuotationHandler,
} from '../controllers/quotation.controller.js';
import {
  createQuotationSalesAccessHandler,
  listQuotationSalesAccessHandler,
  revokeQuotationSalesAccessHandler,
} from '../controllers/sales-access.controller.js';
import { authenticate } from '../middlewares/authenticate.js';
import { authorizeAny } from '../middlewares/authorize-any.js';
import { authorizeRoles } from '../middlewares/authorize-roles.js';
import { authorize } from '../middlewares/authorize.js';
import { quotationPhotoUpload } from '../middlewares/quotation-photo-upload.js';
import { salesRecordAccess } from '../middlewares/sales-record-access.js';
import { validate } from '../middlewares/validate.js';

export const quotationRouter = Router();

const idParamSchema = z.object({
  id: z.coerce.number().int().positive('ID de cotización inválido'),
});

quotationRouter.use(authenticate);
quotationRouter.use(salesRecordAccess('quotation'));

quotationRouter.get(
  '/:id/access',
  authorizeRoles('desarrollador', 'admin'),
  validate({ params: idParamSchema }),
  listQuotationSalesAccessHandler,
);
quotationRouter.post(
  '/:id/access',
  authorizeRoles('desarrollador', 'admin'),
  validate({ params: idParamSchema, body: createRecordSalesAccessGrantSchema }),
  createQuotationSalesAccessHandler,
);
quotationRouter.delete(
  '/:id/access/:grantId',
  authorizeRoles('desarrollador', 'admin'),
  validate({ params: salesAccessGrantParamsSchema }),
  revokeQuotationSalesAccessHandler,
);

quotationRouter.get(
  '/',
  authorizeAny([{ modulo: 'comercial', accion: 'read' }, { modulo: 'finanzas', accion: 'read' }]),
  validate({ query: quotationQuerySchema }),
  getQuotationsHandler,
);

quotationRouter.get(
  '/:id/payments',
  authorizeAny([{ modulo: 'comercial', accion: 'read' }, { modulo: 'finanzas', accion: 'read' }]),
  validate({ params: idParamSchema }),
  getQuotationPaymentsHandler,
);

quotationRouter.get(
  '/:id/inspection/photos/:slot',
  authorizeAny([{ modulo: 'comercial', accion: 'read' }, { modulo: 'finanzas', accion: 'read' }]),
  validate({ params: idParamSchema.extend({ slot: z.enum(WORK_ORDER_INSPECTION_PHOTO_SLOTS) }) }),
  getQuotationInspectionPhotoHandler,
);

quotationRouter.get(
  ['/:id/foto', '/:id/fotos/:photoNumber'],
  authorizeAny([{ modulo: 'comercial', accion: 'read' }, { modulo: 'finanzas', accion: 'read' }, { modulo: 'comercial', accion: 'update' }]),
  validate({ params: idParamSchema.extend({
    photoNumber: z.coerce.number().int().min(1).max(QUOTATION_MAX_PHOTOS).optional(),
  }) }),
  getQuotationPhotoHandler,
);

quotationRouter.get(
  '/:id',
  authorizeAny([{ modulo: 'comercial', accion: 'read' }, { modulo: 'finanzas', accion: 'read' }, { modulo: 'taller', accion: 'create' }, { modulo: 'comercial', accion: 'update' }]),
  validate({ params: idParamSchema }),
  getQuotationByIdHandler,
);

quotationRouter.post(
  '/',
  authorize('comercial', 'create'),
  quotationPhotoUpload,
  validate({ body: createQuotationSchema }),
  createQuotationHandler,
);

quotationRouter.post(
  '/:id/convert-to-ot',
  authorizeAny([
    { modulo: 'comercial', accion: 'update' },
    { modulo: 'taller', accion: 'create' },
  ]),
  validate({ params: idParamSchema, body: convertQuotationToWorkOrderSchema }),
  convertToWorkOrderHandler,
);

quotationRouter.patch(
  '/:id/archive',
  authorize('comercial', 'update'),
  validate({ params: idParamSchema }),
  archiveQuotationHandler,
);

quotationRouter.patch(
  '/:id/unarchive',
  authorize('comercial', 'update'),
  validate({ params: idParamSchema }),
  unarchiveQuotationHandler,
);

quotationRouter.patch(
  '/:id',
  authorize('comercial', 'update'),
  validate({ params: idParamSchema, body: updateQuotationSchema }),
  updateQuotationHandler,
);

quotationRouter.delete(
  '/:id',
  authorize('comercial', 'delete'),
  validate({ params: idParamSchema }),
  deleteQuotationHandler,
);
