import {
  isPrivateRentalDocument, RENTAL_DOCUMENT_TYPES, rentalContractWriteSchema, rentalGuaranteeScanInputSchema, rentalIdentityScanInputSchema, rentalReservationQuerySchema, rentalSignatureInputSchema,
} from '@unithor/shared';
import { Router } from 'express';
import { z } from 'zod';

import { env } from '../config/env.js';
import { authorize } from '../middlewares/authorize.js';
import { fleetDocumentUpload } from '../middlewares/fleet-document-upload.js';
import { validate } from '../middlewares/validate.js';
import { hasPermission } from '../services/permission.service.js';
import { buildRentalContractPdf } from '../services/rental-contract-pdf.service.js';
import {
  getRentalContract, readRentalContractSignature, readRentalDocument, releaseRentalContractGuarantee,
  retainRentalContractGuarantee, saveRentalContract, saveRentalDocument, signRentalContract,
} from '../services/rental-contract.service.js';
import {
  recordRentalGuaranteeVoucherScan, rememberRentalGuaranteeVoucherScan, transferRentalGuaranteeVoucherScan,
} from '../services/rental-guarantee-voucher.service.js';
import { rentalIdentityScannerConfigured, scanRentalGuarantee, scanRentalIdentity } from '../services/rental-identity-scan.service.js';
import { getRentalBooking, listRentalBookings } from '../services/rental.service.js';
import { ApiError } from '../utils/ApiError.js';
import { logger } from '../utils/logger.js';

import type { RentalContractWrite, RentalReservationQuery, RentalSignatureInput } from '@unithor/shared';

const params = z.object({ id: z.coerce.number().int().positive() });
const fileParams = params.extend({ tipo: z.enum(RENTAL_DOCUMENT_TYPES) });
const uploadFields = z.object({ revision: z.coerce.number().int().nonnegative(), masked: z.literal('1').optional() });
const contractRevision = z.object({ revision: z.number().int().nonnegative() }).strict();
const guaranteeRelease = contractRevision.extend({ referencia: z.string().trim().min(1).max(100) }).strict();

// Mounted under the authenticated Rent a Car router.
export const rentalContractRouter = Router();
rentalContractRouter.get('/contracts/identity/scanner', authorize('rent_a_car', 'create'), (_req, res) => {
  res.set('Cache-Control', 'private, no-store').json({ configured: rentalIdentityScannerConfigured(), maxFileSizeMb: env.MAX_FLEET_DOCUMENT_SIZE_MB });
});
rentalContractRouter.post('/contracts/identity/scan', authorize('rent_a_car', 'create'),
  fleetDocumentUpload, validate({ body: rentalIdentityScanInputSchema }), async (req, res) => {
    const { tipo } = rentalIdentityScanInputSchema.parse(req.body);
    res.set('Cache-Control', 'private, no-store').json(await scanRentalIdentity(req.file, tipo, req.user!.id));
  });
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
rentalContractRouter.post('/contracts/guarantee/scan', authorize('rent_a_car', 'create'), authorize('rent_a_car', 'update'),
  fleetDocumentUpload, validate({ body: rentalGuaranteeScanInputSchema }), async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!req.file?.buffer.length || !req.file.mimetype.startsWith('image/')) throw ApiError.badRequest('Selecciona una foto de la garantía.');
    const { tipo } = rentalGuaranteeScanInputSchema.parse(req.body);
    const result = await scanRentalGuarantee(req.file, tipo, req.user!.id);
    if (tipo === 'voucher' && !res.destroyed) rememberRentalGuaranteeVoucherScan(req.file, result, req.user!.id);
    res.json(result);
  });
rentalContractRouter.post('/reservations/:id/guarantee/scan', authorize('rent_a_car', 'update'), validate({ params }),
  fleetDocumentUpload, validate({ body: rentalGuaranteeScanInputSchema }), async (req, res) => {
    await getRentalBooking(Number(req.params.id));
    const { tipo } = rentalGuaranteeScanInputSchema.parse(req.body);
    const result = await scanRentalGuarantee(req.file, tipo, req.user!.id);
    if (tipo === 'voucher') await recordRentalGuaranteeVoucherScan(Number(req.params.id), req.file, tipo, result, req.user!.id);
    res.set('Cache-Control', 'private, no-store').json(result);
  });
rentalContractRouter.get('/reservations/:id/contract', validate({ params }), async (req, res) => {
  const privateDocuments = await hasPermission(req.user!.id, 'rent_a_car', 'update');
  res.set('Cache-Control', 'private, no-store').json(await getRentalContract(Number(req.params.id), privateDocuments));
});
rentalContractRouter.put('/reservations/:id/contract', authorize('rent_a_car', 'update'),
  validate({ params, body: rentalContractWriteSchema }), async (req, res) => {
    res.set('Cache-Control', 'private, no-store').json(await saveRentalContract(Number(req.params.id), req.body as RentalContractWrite, req.user!.id));
  },
);
rentalContractRouter.post('/reservations/:id/contract/guarantee/retain', authorize('rent_a_car', 'update'),
  validate({ params, body: contractRevision }), async (req, res) => {
    res.set('Cache-Control', 'private, no-store').json(await retainRentalContractGuarantee(Number(req.params.id), req.body.revision as number, req.user!.id));
  },
);
rentalContractRouter.post('/reservations/:id/contract/guarantee/release', authorize('rent_a_car', 'update'),
  validate({ params, body: guaranteeRelease }), async (req, res) => {
    const { revision, referencia } = req.body as z.infer<typeof guaranteeRelease>;
    res.set('Cache-Control', 'private, no-store').json(await releaseRentalContractGuarantee(Number(req.params.id), revision, referencia, req.user!.id));
  },
);
rentalContractRouter.post('/reservations/:id/contract/sign', authorize('rent_a_car', 'update'),
  validate({ params, body: rentalSignatureInputSchema }), async (req, res) => {
    res.set('Cache-Control', 'private, no-store').json(await signRentalContract(Number(req.params.id), req.body as RentalSignatureInput, req.user!.id));
  },
);
rentalContractRouter.get('/reservations/:id/contract/signature', authorize('rent_a_car', 'update'), validate({ params }), async (req, res) => {
  const { bytes, mimeType } = await readRentalContractSignature(Number(req.params.id));
  res.set({ 'Content-Type': mimeType, 'Content-Disposition': 'inline; filename="firma.png"',
    'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }).send(bytes);
});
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
    const { revision, masked } = req.body as z.infer<typeof uploadFields>;
    const saved = await saveRentalDocument(id, tipo, revision, req.file, req.user!.id, masked);
    if (tipo === 'garantia_voucher' && req.file.mimetype.startsWith('image/')) {
      try {
        await transferRentalGuaranteeVoucherScan(id, req.file, saved.revision, req.user!.id);
      } catch {
        // The upload already committed. Keep its revision and let the server report pending verification.
        logger.warn('No se pudo registrar la lectura previa del voucher de garantía.');
      }
    }
    res.set('Cache-Control', 'private, no-store').json(saved);
  },
);
