import multer, { MulterError } from 'multer';

import { ApiError } from '../utils/ApiError.js';

import type { RequestHandler } from 'express';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 6, fields: 2, fieldSize: 100, parts: 8 },
  fileFilter: (_req, file, callback) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype.toLowerCase())) {
      callback(ApiError.badRequest('Usa imágenes JPG, PNG o WebP.'));
    } else callback(null, true);
  },
}).array('files', 6);

export const catalogProductImageUpload: RequestHandler = (req, res, next) => {
  upload(req, res, (error: unknown) => {
    if (error instanceof MulterError) {
      next(ApiError.badRequest(error.code === 'LIMIT_FILE_SIZE'
        ? 'Cada imagen puede pesar hasta 8 MB.' : 'Selecciona hasta 6 imágenes JPG, PNG o WebP.'));
    } else next(error);
  });
};
