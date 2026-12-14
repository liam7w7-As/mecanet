import { Router } from 'express';
import { z } from 'zod';

import { authorize } from '../middlewares/authorize.js';
import { rentalCategoryImageUpload } from '../middlewares/rental-category-image-upload.js';
import { validate } from '../middlewares/validate.js';
import { addRentalCategoryImages, archiveRentalCategoryImage, listRentalCategoryImages, readRentalCategoryImage } from '../services/rental-category-image.service.js';

const category = z.string().min(1).max(60).regex(/^[a-z0-9_-]+$/);
export const rentalCategoryImageRouter = Router();
rentalCategoryImageRouter.get('/category-images', async (_req, res) => {
  res.set('Cache-Control', 'private, no-store').json(await listRentalCategoryImages());
});
rentalCategoryImageRouter.post('/categories/:categoryId/images', authorize('rent_a_car', 'update'),
  validate({ params: z.object({ categoryId: category }) }), rentalCategoryImageUpload,
  validate({ body: z.object({ requestId: z.string().uuid() }).strict() }), async (req, res) => {
    const result = await addRentalCategoryImages(String(req.params.categoryId), req.body.requestId as string, (req.files as Express.Multer.File[] | undefined) ?? [], req.user!.id);
    res.set('Cache-Control', 'private, no-store').status(201).json(result);
  });
rentalCategoryImageRouter.delete('/categories/:categoryId/images/:imageId', authorize('rent_a_car', 'update'),
  validate({ params: z.object({ categoryId: category, imageId: z.string().uuid() }) }), async (req, res) => {
    res.set('Cache-Control', 'private, no-store').json(await archiveRentalCategoryImage(String(req.params.categoryId), String(req.params.imageId)));
  });
rentalCategoryImageRouter.get('/category-images/:imageId/file',
  validate({ params: z.object({ imageId: z.string().uuid() }) }), async (req, res) => {
    const bytes = await readRentalCategoryImage(String(req.params.imageId));
    res.set({ 'Content-Type': 'image/webp', 'Content-Length': String(bytes.length),
      'Content-Disposition': 'inline; filename="imagen-referencial.webp"',
      'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }).end(bytes);
  });
