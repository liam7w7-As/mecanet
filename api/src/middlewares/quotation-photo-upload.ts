import { QUOTATION_MAX_PHOTOS } from '@unithor/shared';
import multer, { MulterError } from 'multer';

import { ApiError } from '../utils/ApiError.js';

import type { RequestHandler } from 'express';

const allowedMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
const incompleteUploadErrors = new Set([
  'Unexpected end of form',
  'Unexpected end of file',
  'Multipart: Boundary not found',
  'Malformed part header',
  'Request aborted',
]);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: QUOTATION_MAX_PHOTOS, fields: 1 },
  fileFilter: (_req, file, callback) => {
    if (!allowedMimeTypes.has(file.mimetype.toLowerCase())) {
      return callback(ApiError.badRequest('Formato de imagen no permitido. Usa JPG, PNG o WebP'));
    }
    callback(null, true);
  },
}).array('foto', QUOTATION_MAX_PHOTOS);

export const quotationPhotoUpload: RequestHandler = (req, res, next) => {
  if (!req.is('multipart/form-data')) return next();

  upload(req, res, (error: unknown) => {
    if (error instanceof MulterError) {
      if (error.code === 'LIMIT_FILE_COUNT') {
        return next(ApiError.badRequest(`Cada cotización admite hasta ${QUOTATION_MAX_PHOTOS} fotos`));
      }
      if (error.code === 'LIMIT_FILE_SIZE') {
        return next(ApiError.badRequest('Una de las fotos supera el límite de 8 MB'));
      }
      return next(ApiError.badRequest('No se pudieron leer las fotos o los datos de la cotización'));
    }
    if (error instanceof Error && incompleteUploadErrors.has(error.message)) {
      return next(ApiError.badRequest(
        'La carga de fotos llegó incompleta. El borrador se conserva para reintentar.',
        undefined,
        'INCOMPLETE_QUOTATION_UPLOAD',
      ));
    }
    if (error) return next(error);
    const payload: unknown = req.body?.payload;
    if (typeof payload !== 'string') {
      return next(ApiError.badRequest('Faltan los datos de la cotización'));
    }
    try {
      req.body = JSON.parse(payload) as unknown;
    } catch {
      return next(ApiError.badRequest('Los datos de la cotización no contienen un JSON válido'));
    }
    next();
  });
};
