import { RENTAL_ACT_STAGES, rentalActConfirmSchema, rentalActSignatureSchema, rentalActWriteSchema } from '@unithor/shared';
import { Router } from 'express';
import multer, { MulterError } from 'multer';
import { z } from 'zod';

import { env } from '../config/env.js';
import { authorize } from '../middlewares/authorize.js';
import { validate } from '../middlewares/validate.js';
import { User } from '../models/User.js';
import { buildRentalActPdf } from '../services/rental-act-pdf.service.js';
import {
  deleteRentalActPhoto, getRentalAct, readRentalActPhoto, readRentalActSignature,
  saveRentalAct, saveRentalActPhoto, saveRentalActSignature,
} from '../services/rental-act.service.js';
import { confirmRentalAct } from '../services/rental.service.js';
import { ApiError } from '../utils/ApiError.js';

import type { RentalActWrite } from '@unithor/shared';
import type { RequestHandler } from 'express';

const params = z.object({ id: z.coerce.number().int().positive(), stage: z.enum(RENTAL_ACT_STAGES) });
const photoParams = params.extend({ slot: z.coerce.number().int().min(1).max(9) });
// Multipart revisions are text; JSON writes deliberately keep the shared strict number schema.
const uploadFields = z.object({ revision: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().nonnegative()) }).strict();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_INSPECTION_PHOTO_SIZE_MB * 1024 * 1024, files: 1, fields: 1, parts: 2, fieldSize: 32 },
  fileFilter: (_req, file, callback) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype.toLowerCase())) {
      callback(ApiError.badRequest('Selecciona una foto JPEG, PNG o WebP.'));
    } else callback(null, true);
  },
}).single('file');
const photoUpload: RequestHandler = (req, res, next) => {
  upload(req, res, (error: unknown) => {
    if (error instanceof MulterError) {
      next(ApiError.badRequest(error.code === 'LIMIT_FILE_SIZE'
        ? `La foto supera el límite de ${env.MAX_INSPECTION_PHOTO_SIZE_MB} MB.` : 'Archivo de foto inválido.'));
    } else next(error);
  });
};

// Authentication and rent_a_car:read are inherited from rentalRouter.
export const rentalActRouter = Router();
rentalActRouter.get('/act-staff', authorize('rent_a_car', 'update'), async (_req, res) => {
  const staff = await User.findAll({
    where: { activo: true, rentalStaff: true },
    attributes: ['id', 'nombre'],
    order: [['nombre', 'ASC'], ['id', 'ASC']],
  });
  res.set('Cache-Control', 'private, no-store').json(staff.map(({ id, nombre }) => ({ id, nombre })));
});
const base = '/reservations/:id/acts/:stage';
rentalActRouter.get(base, validate({ params }), async (req, res) => {
  const { id, stage } = params.parse(req.params);
  res.set('Cache-Control', 'private, no-store').json(await getRentalAct(id, stage));
});
rentalActRouter.put(base, authorize('rent_a_car', 'update'), validate({ params, body: rentalActWriteSchema }), async (req, res) => {
  const { id, stage } = params.parse(req.params);
  res.set('Cache-Control', 'private, no-store').json(await saveRentalAct(id, stage, req.body as RentalActWrite, req.user!.id));
});
rentalActRouter.post(`${base}/confirm`, authorize('rent_a_car', 'update'), validate({ params, body: rentalActConfirmSchema }), async (req, res) => {
  const { id, stage } = params.parse(req.params);
  const { revision } = rentalActConfirmSchema.parse(req.body);
  res.set('Cache-Control', 'private, no-store').json(await confirmRentalAct(id, stage, revision, req.user!.id));
});
rentalActRouter.post(`${base}/signature`, authorize('rent_a_car', 'update'), validate({ params, body: rentalActSignatureSchema }), async (req, res) => {
  const { id, stage } = params.parse(req.params);
  res.set('Cache-Control', 'private, no-store').json(await saveRentalActSignature(id, stage, rentalActSignatureSchema.parse(req.body), req.user!.id));
});
rentalActRouter.get(`${base}/signature`, validate({ params }), async (req, res) => {
  const { id, stage } = params.parse(req.params);
  const signature = await readRentalActSignature(id, stage);
  res.set({
    'Content-Type': signature.mimeType, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
  }).send(signature.bytes);
});
rentalActRouter.get(`${base}/pdf`, authorize('rent_a_car', 'export'), validate({ params }), async (req, res) => {
  const { id, stage } = params.parse(req.params);
  const file = await buildRentalActPdf(id, stage);
  res.set({
    'Content-Type': file.contentType, 'Content-Disposition': `inline; filename="${file.filename}"`,
    'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
  }).send(file.content);
});
rentalActRouter.put(`${base}/photos/:slot`, authorize('rent_a_car', 'update'), validate({ params: photoParams }),
  photoUpload, validate({ body: uploadFields }), async (req, res) => {
    if (!req.file) throw ApiError.badRequest('Selecciona una foto.');
    const { id, stage, slot } = photoParams.parse(req.params);
    const { revision } = req.body as z.infer<typeof uploadFields>;
    res.set('Cache-Control', 'private, no-store').json(await saveRentalActPhoto(id, stage, slot, revision, req.file, req.user!.id));
  },
);
rentalActRouter.delete(`${base}/photos/:slot`, authorize('rent_a_car', 'update'),
  validate({ params: photoParams, body: rentalActConfirmSchema }), async (req, res) => {
    const { id, stage, slot } = photoParams.parse(req.params);
    const { revision } = rentalActConfirmSchema.parse(req.body);
    res.set('Cache-Control', 'private, no-store').json(await deleteRentalActPhoto(id, stage, slot, revision, req.user!.id));
  },
);
rentalActRouter.get(`${base}/photos/:slot`, validate({ params: photoParams }), async (req, res) => {
  const { id, stage, slot } = photoParams.parse(req.params);
  const photo = await readRentalActPhoto(id, stage, slot);
  res.set({
    'Content-Type': photo.mimeType, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
  }).send(photo.bytes);
});
