import multer, { MulterError } from 'multer';

import { RENTAL_CATEGORY_IMAGE_MAX_MB, RENTAL_CATEGORY_MAX_IMAGES } from '../services/rental-category-image.service.js';
import { ApiError } from '../utils/ApiError.js';

import type { RequestHandler } from 'express';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: RENTAL_CATEGORY_IMAGE_MAX_MB * 1024 * 1024, files: RENTAL_CATEGORY_MAX_IMAGES, fields: 1, parts: RENTAL_CATEGORY_MAX_IMAGES + 1 },
  fileFilter: (_req, file, done) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype.toLowerCase())) {
      done(ApiError.badRequest('Usa imágenes JPG, PNG o WebP.')); return;
    }
    done(null, true);
  },
}).array('files', RENTAL_CATEGORY_MAX_IMAGES);

export const rentalCategoryImageUpload: RequestHandler = (req, res, next) => {
  upload(req, res, (error: unknown) => {
    if (error instanceof MulterError) {
      next(ApiError.badRequest(error.code === 'LIMIT_FILE_SIZE'
        ? `Cada imagen puede pesar hasta ${RENTAL_CATEGORY_IMAGE_MAX_MB} MB.`
        : `Selecciona hasta ${RENTAL_CATEGORY_MAX_IMAGES} imágenes por categoría.`)); return;
    }
    next(error);
  });
};
