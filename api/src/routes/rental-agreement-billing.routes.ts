import { Router } from 'express';
import multer, { MulterError } from 'multer';
import { z } from 'zod';

import { env } from '../config/env.js';
import { authenticate } from '../middlewares/authenticate.js';
import { authorizeRoles } from '../middlewares/authorize-roles.js';
import { authorize } from '../middlewares/authorize.js';
import { validate } from '../middlewares/validate.js';
import {
  AGREEMENT_BILLING_BASE, listAgreementBilling, MAX_AGREEMENT_BILLING_AMOUNT, readAgreementInvoiceFile,
  readAgreementPaymentProof, recordAgreementBillingPayment, registerAgreementInvoice,
} from '../services/rental-agreement-billing.service.js';
import { ApiError } from '../utils/ApiError.js';
import { isIncompleteMultipartError } from '../utils/upload-errors.js';

import type { RequestHandler, Response } from 'express';

const pathId = z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().positive().max(2_147_483_647));
const client = z.object({ clientId: pathId });
const period = client.extend({ periodId: pathId });
const payment = period.extend({ paymentId: pathId });
const invoiceFields = z.object({ folio: z.string().trim().min(1).max(100), fecha: z.string().date() }).strict();
const paymentFields = z.object({
  requestId: z.string().uuid(),
  monto: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().positive().max(MAX_AGREEMENT_BILLING_AMOUNT)),
  fecha: z.string().date(),
  metodo: z.enum(['efectivo', 'transferencia', 'tarjeta']),
  referencia: z.string().trim().min(1).max(100),
}).strict();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_FLEET_DOCUMENT_SIZE_MB * 1024 * 1024, files: 1, fields: 5, fieldSize: 1024 },
}).single('file');

const multipart: RequestHandler = (req, res, next) => {
  if (!req.is('multipart/form-data')) return next(ApiError.badRequest('Envía los datos como formulario multipart.'));
  upload(req, res, (error: unknown) => {
    if (error instanceof MulterError) {
      return next(ApiError.badRequest(error.code === 'LIMIT_FILE_SIZE'
        ? `El archivo supera el límite de ${env.MAX_FLEET_DOCUMENT_SIZE_MB} MB.`
        : 'El formulario o el archivo adjunto no es válido.'));
    }
    if (isIncompleteMultipartError(error)) return next(ApiError.badRequest('El formulario está incompleto.'));
    next(error);
  });
};

const privateResponse: RequestHandler = (_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
};
const read = [privateResponse, authenticate, authorizeRoles('finanzas', 'admin', 'desarrollador'), authorize('finanzas', 'read')];
const write = [privateResponse, authenticate, authorizeRoles('finanzas', 'admin'), authorize('finanzas', 'read'), authorize('finanzas', 'update')];
const base = AGREEMENT_BILLING_BASE;
const invoicePath = `${base}/:periodId/invoice`;
const paymentsPath = `${base}/:periodId/payments`;

function sendFile(res: Response, file: { bytes: Buffer; mimeType: string; filename: string }) {
  res.attachment(file.filename).set({ 'Content-Type': file.mimeType, 'X-Content-Type-Options': 'nosniff' }).send(file.bytes);
}

export const rentalAgreementBillingRouter = Router();
rentalAgreementBillingRouter.get(base, ...read, validate({ params: client }), async (req, res) => {
  res.json(await listAgreementBilling(Number(req.params.clientId)));
});
rentalAgreementBillingRouter.post(invoicePath, ...write, validate({ params: period }), multipart,
  validate({ body: invoiceFields }), async (req, res) => {
    res.json(await registerAgreementInvoice(
      Number(req.params.clientId), Number(req.params.periodId), req.body as z.infer<typeof invoiceFields>, req.user!.id, req.file?.buffer,
    ));
  });
rentalAgreementBillingRouter.post(paymentsPath, ...write, validate({ params: period }), multipart,
  validate({ body: paymentFields }), async (req, res) => {
    if (!req.file) throw ApiError.badRequest('Adjunta el comprobante del pago.');
    res.json(await recordAgreementBillingPayment(
      Number(req.params.clientId), Number(req.params.periodId), req.body as z.infer<typeof paymentFields>, req.user!.id, req.file.buffer,
    ));
  });
rentalAgreementBillingRouter.get(invoicePath, ...read, validate({ params: period }), async (req, res) => {
  sendFile(res, await readAgreementInvoiceFile(Number(req.params.clientId), Number(req.params.periodId)));
});
rentalAgreementBillingRouter.get(`${paymentsPath}/:paymentId`, ...read, validate({ params: payment }), async (req, res) => {
  sendFile(res, await readAgreementPaymentProof(Number(req.params.clientId), Number(req.params.periodId), Number(req.params.paymentId)));
});
