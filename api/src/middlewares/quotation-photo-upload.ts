import { vehiclePhotoUpload } from './vehicle-photo-upload.js';
import { ApiError } from '../utils/ApiError.js';

import type { RequestHandler } from 'express';

export const quotationPhotoUpload: RequestHandler = (req, res, next) => {
  if (!req.is('multipart/form-data')) return next();

  vehiclePhotoUpload(req, res, (error?: unknown) => {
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
