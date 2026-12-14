import multer, { MulterError } from 'multer';

import { ApiError } from '../utils/ApiError.js';

import type { NextFunction, Request, RequestHandler, Response } from 'express';

const allowedMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
const maxSizeMb = 8;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: maxSizeMb * 1024 * 1024,
    files: 1,
    fields: 8,
  },
  fileFilter: (_req, file, callback) => {
    if (!allowedMimeTypes.has(file.mimetype.toLowerCase())) {
      callback(ApiError.badRequest('Formato no permitido. Usa una foto JPG, PNG o WebP'));
      return;
    }
    callback(null, true);
  },
}).single('imagen');

/** Foto de etiqueta o recibo para el escaneo mágico del catálogo. */
export const catalogImageUpload: RequestHandler = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  upload(req, res, (error: unknown) => {
    if (error instanceof MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        next(ApiError.badRequest(`La imagen supera el límite de ${maxSizeMb} MB`));
        return;
      }
      next(ApiError.badRequest('Imagen de catálogo inválida'));
      return;
    }
    if (error) {
      next(error);
      return;
    }
    next();
  });
};
