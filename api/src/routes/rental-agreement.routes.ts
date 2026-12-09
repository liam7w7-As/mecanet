import { rutSchema } from '@unithor/shared';
import { Router } from 'express';
import multer, { MulterError } from 'multer';
import { z } from 'zod';

import { authenticate } from '../middlewares/authenticate.js';
import { authorizeRoles } from '../middlewares/authorize-roles.js';
import { authorize } from '../middlewares/authorize.js';
import { validate } from '../middlewares/validate.js';
import {
  decideRentalAgreement,
  findRentalAgreementClients,
  getRentalAgreement,
  getRentalAgreementState,
  listRentalAgreements,
  MAX_RENTAL_AGREEMENT_DOCUMENT_BYTES,
  readRentalAgreementDocument,
  registerRentalAgreement,
  revokeRentalAgreement,
  saveRentalAgreementDocument,
} from '../services/rental-agreement.service.js';
import { ApiError } from '../utils/ApiError.js';

import type { RequestHandler } from 'express';

const clientId = z.number().int().positive().max(2_147_483_647);
const pathId = z.string().regex(/^\d+$/).transform(Number).pipe(clientId);
const params = z.object({ clientId: pathId });
const documentParams = params.extend({ documentId: pathId });
const search = z.object({ q: z.string().trim().max(180).default('') });
const registration = z.object({
  nombre: z.string().trim().min(1).max(180),
  rut: rutSchema.pipe(z.string({ invalid_type_error: 'Ingresa el RUT de la empresa.', required_error: 'Ingresa el RUT de la empresa.' })),
  email: z.string().trim().email().max(180),
  telefono: z.string().trim().max(30).optional(),
  direccion: z.string().trim().max(220).optional(),
}).strict();
const decision = z.object({
  etapa: z.enum(['finanzas', 'admin']),
  decision: z.enum(['aprobar', 'rechazar']),
  motivo: z.string().trim().max(500).nullish(),
}).strict();
const revocation = z.object({ motivo: z.string().trim().min(1).max(500) }).strict();
const documentFields = z.object({ nombre: z.string().trim().min(1).max(180) }).strict();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_RENTAL_AGREEMENT_DOCUMENT_BYTES, files: 1, fields: 1, fieldSize: 1024 },
}).single('file');
const documentUpload: RequestHandler = (req, res, next) => {
  upload(req, res, (error: unknown) => {
    if (!error) return next();
    const message = error instanceof MulterError && error.code === 'LIMIT_FILE_SIZE'
      ? 'El documento supera el límite de 10 MB.'
      : 'Envía un documento con los campos nombre y file.';
    next(ApiError.badRequest(message));
  });
};

const privateResponse: RequestHandler = (_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
};

export const rentalAgreementRouter = Router();
rentalAgreementRouter.get('/agreements/clients',
  privateResponse, authenticate, authorize('rent_a_car', 'read'), validate({ query: search }),
  async (_req, res) => {
    res.json(await findRentalAgreementClients(res.locals.validatedQuery.q));
  },
);
rentalAgreementRouter.get('/agreements/:clientId/eligibility',
  privateResponse, authenticate, authorize('rent_a_car', 'read'), validate({ params }),
  async (req, res) => {
    const state = await getRentalAgreementState(Number(req.params.clientId));
    res.json({ aprobado: state === 'aprobado' });
  },
);

const oversight = Router();
const oversightAccess = [privateResponse, authenticate, authorizeRoles('finanzas', 'admin', 'desarrollador'), authorize('finanzas', 'read')];
const reviewRole = authorizeRoles('finanzas', 'admin');
rentalAgreementRouter.use('/agreements', oversight);

oversight.get('/', ...oversightAccess, validate({ query: search }), async (_req, res) => {
  res.json(await listRentalAgreements(res.locals.validatedQuery.q));
});

oversight.post('/', ...oversightAccess, reviewRole, authorize('finanzas', 'create'), validate({ body: registration }), async (req, res) => {
  res.status(201).json(await registerRentalAgreement(req.body as z.infer<typeof registration>, req.user!.id));
});

oversight.get('/:clientId', ...oversightAccess, validate({ params }), async (req, res) => {
  res.json(await getRentalAgreement(Number(req.params.clientId)));
});

oversight.post('/:clientId/decisions', ...oversightAccess, reviewRole,
  authorize('finanzas', 'update'), validate({ params, body: decision }), async (req, res) => {
    res.json(await decideRentalAgreement(Number(req.params.clientId), req.body as z.infer<typeof decision>, req.user!));
  },
);

oversight.post('/:clientId/revoke', ...oversightAccess,
  authorizeRoles('admin'), authorize('finanzas', 'update'), validate({ params, body: revocation }), async (req, res) => {
    const body = req.body as z.infer<typeof revocation>;
    res.json(await revokeRentalAgreement(Number(req.params.clientId), body.motivo, req.user!));
  },
);

oversight.post('/:clientId/documents', ...oversightAccess, reviewRole, authorize('finanzas', 'create'),
  validate({ params }), documentUpload, validate({ body: documentFields }), async (req, res) => {
    const { nombre } = req.body as z.infer<typeof documentFields>;
    if (!req.file) throw ApiError.badRequest('Selecciona un documento.');
    res.status(201).json(await saveRentalAgreementDocument(
      Number(req.params.clientId), nombre, req.file.buffer, req.user!.id,
    ));
  },
);

oversight.get('/:clientId/documents/:documentId', ...oversightAccess, validate({ params: documentParams }), async (req, res) => {
  const file = await readRentalAgreementDocument(Number(req.params.clientId), Number(req.params.documentId));
  res.attachment(file.filename).set({
    'Content-Type': file.mimeType,
    'X-Content-Type-Options': 'nosniff',
  }).send(file.bytes);
});
