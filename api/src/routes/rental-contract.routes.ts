import {
  isPrivateRentalDocument, RENTAL_DOCUMENT_TYPES, rentalContractWriteSchema, rentalIdentityScanInputSchema, rentalReservationQuerySchema,
} from '@unithor/shared';
import { Router } from 'express';
import { z } from 'zod';

import { env } from '../config/env.js';
import { authorize } from '../middlewares/authorize.js';
import { fleetDocumentUpload } from '../middlewares/fleet-document-upload.js';
import { validate } from '../middlewares/validate.js';
import { hasPermission } from '../services/permission.service.js';
import { buildRentalContractPdf } from '../services/rental-contract-pdf.service.js';
import { getRentalContract, readRentalDocument, saveRentalContract, saveRentalDocument } from '../services/rental-contract.service.js';
import { rentalIdentityScannerConfigured, scanRentalIdentity } from '../services/rental-identity-scan.service.js';
import { getRentalBooking, listRentalBookings } from '../services/rental.service.js';
import { ApiError } from '../utils/ApiError.js';

import type { RentalContractWrite, RentalReservationQuery } from '@unithor/shared';

const params = z.object({ id: z.coerce.number().int().positive() });
const fileParams = params.extend({ tipo: z.enum(RENTAL_DOCUMENT_TYPES) });
const uploadFields = z.object({ revision: z.coerce.number().int().nonnegative() });

// Mounted under the authenticated Rent a Car router.
export const rentalContractRouter = Router();
rentalContractRouter.get('/reservations/:id/identity/scanner', authorize('rent_a_car', 'update'), validate({ params }), async (req, res) => {
  await getRentalBooking(Number(req.params.id));
  res.set('Cache-Control', 'private, no-store').json({ configured: rentalIdentityScannerConfigured(), maxFileSizeMb: env.MAX_FLEET_DOCUMENT_SIZE_MB });
});
rentalContractRouter.post('/reservations/:id/identity/scan', authorize('rent_a_car', 'update'), validate({ params }),
  fleetDocumentUpload, validate({ body: rentalIdentityScanInputSchema }), async (req, res) => {
    await getRentalBooking(Number(req.params.id));
    const { tipo } = rentalIdentityScanInputSchema.parse(req.body);
    res.set('Cache-Control', 'private, no-store').json(await scanRentalIdentity(req.file, tipo, req.user!.id));
  },
);
rentalContractRouter.get('/documents', validate({ query: rentalReservationQuerySchema }), async (_req, res) => {
  res.json(await listRentalBookings(res.locals.validatedQuery as RentalReservationQuery, true));
});
rentalContractRouter.get('/reservations/:id/contract', validate({ params }), async (req, res) => {
  const privateDocuments = await hasPermission(req.user!.id, 'rent_a_car', 'update');
  res.set('Cache-Control', 'private, no-store').json(await getRentalContract(Number(req.params.id), privateDocuments));
});
rentalContractRouter.put('/reservations/:id/contract', authorize('rent_a_car', 'update'),
  validate({ params, body: rentalContractWriteSchema }), async (req, res) => {
    res.json(await saveRentalContract(Number(req.params.id), req.body as RentalContractWrite, req.user!.id));
  },
);
rentalContractRouter.get('/reservations/:id/contract/pdf', authorize('rent_a_car', 'export'), validate({ params }), async (req, res) => {
  const file = await buildRentalContractPdf(await getRentalContract(Number(req.params.id), false));
  res.set({
    'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${file.filename}"`,
    'Cache-Control': 'private, no-store',
  }).send(file.content);
});
rentalContractRouter.get('/reservations/:id/documents/:tipo', validate({ params: fileParams }), async (req, res) => {
  const { id, tipo } = fileParams.parse(req.params);
  if (isPrivateRentalDocument(tipo) && !(await hasPermission(req.user!.id, 'rent_a_car', 'update'))) {
    throw ApiError.forbidden('No tienes permiso para consultar este documento');
  }
  const { bytes, name, mimeType } = await readRentalDocument(id, tipo);
  res.set({
    'Content-Type': mimeType, 'Content-Disposition': `inline; filename="${name}"`,
    'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
  }).send(bytes);
});
rentalContractRouter.put('/reservations/:id/documents/:tipo', authorize('rent_a_car', 'update'),
  validate({ params: fileParams }), fleetDocumentUpload, validate({ body: uploadFields }),
  async (req, res) => {
    if (!req.file) throw ApiError.badRequest('Selecciona una foto o un archivo PDF');
    const { id, tipo } = fileParams.parse(req.params);
    const { revision } = req.body as z.infer<typeof uploadFields>;
    res.json(await saveRentalDocument(id, tipo, revision, req.file, req.user!.id));
  },
);
