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
import { authorizeQuotation } from '../middlewares/authorize-quotation.js';
import { authorizeRoles } from '../middlewares/authorize-roles.js';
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
  validate({ query: quotationQuerySchema }),
  getQuotationsHandler,
);

quotationRouter.get(
  '/:id/payments',
  validate({ params: idParamSchema }),
  authorizeQuotation('read', [{ modulo: 'finanzas', accion: 'read' }]),
  getQuotationPaymentsHandler,
);

quotationRouter.get(
  '/:id/inspection/photos/:slot',
  validate({ params: idParamSchema.extend({ slot: z.enum(WORK_ORDER_INSPECTION_PHOTO_SLOTS) }) }),
  authorizeQuotation('read', [{ modulo: 'finanzas', accion: 'read' }]),
  getQuotationInspectionPhotoHandler,
);

quotationRouter.get(
  ['/:id/foto', '/:id/fotos/:photoNumber'],
  validate({ params: idParamSchema.extend({
    photoNumber: z.coerce.number().int().min(1).max(QUOTATION_MAX_PHOTOS).optional(),
  }) }),
  authorizeQuotation('read', [{ modulo: 'finanzas', accion: 'read' }, { modulo: 'comercial', accion: 'update' }],
    [{ modulo: 'finanzas', accion: 'read' }, { modulo: 'cotizaciones_dp', accion: 'update' }]),
  getQuotationPhotoHandler,
);

quotationRouter.get(
  '/:id',
  validate({ params: idParamSchema }),
  authorizeQuotation('read', [{ modulo: 'finanzas', accion: 'read' }, { modulo: 'taller', accion: 'create' }, { modulo: 'comercial', accion: 'update' }],
    [{ modulo: 'finanzas', accion: 'read' }, { modulo: 'cotizaciones_dp', accion: 'update' }]),
  getQuotationByIdHandler,
);

quotationRouter.post(
  '/',
  authorizeAny([{ modulo: 'comercial', accion: 'create' }, { modulo: 'cotizaciones_dp', accion: 'create' }]),
  quotationPhotoUpload,
  validate({ body: createQuotationSchema }),
  createQuotationHandler,
);

quotationRouter.post(
  '/:id/convert-to-ot',
  authorizeAny([{ modulo: 'comercial', accion: 'update' }, { modulo: 'cotizaciones_dp', accion: 'update' }, { modulo: 'taller', accion: 'create' }]),
  validate({ params: idParamSchema, body: convertQuotationToWorkOrderSchema }),
  authorizeQuotation('update', [{ modulo: 'taller', accion: 'create' }]),
  convertToWorkOrderHandler,
);

quotationRouter.patch(
  '/:id/archive',
  validate({ params: idParamSchema }),
  authorizeQuotation('update'),
  archiveQuotationHandler,
);

quotationRouter.patch(
  '/:id/unarchive',
  validate({ params: idParamSchema }),
  authorizeQuotation('update'),
  unarchiveQuotationHandler,
);

quotationRouter.patch(
  '/:id',
  validate({ params: idParamSchema, body: updateQuotationSchema }),
  authorizeQuotation('update'),
  updateQuotationHandler,
);

quotationRouter.delete(
  '/:id',
  validate({ params: idParamSchema }),
  authorizeQuotation('delete'),
  deleteQuotationHandler,
);
