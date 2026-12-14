import { rentalResourceInputSchema, updateRentalConfigurationSchema } from '@unithor/shared';
import { Router } from 'express';
import { z } from 'zod';

import { rentalCategoryImageRouter } from './rental-category-image.routes.js';
import { authorize } from '../middlewares/authorize.js';
import { fleetDocumentUpload } from '../middlewares/fleet-document-upload.js';
import { validate } from '../middlewares/validate.js';
import { getRentalConfiguration, updateRentalConfiguration } from '../services/rental-configuration.service.js';
import {
  createRentalResource, createRentalResourceSamples, listRentalResources, readRentalResourceFile, updateRentalResource,
} from '../services/rental-resource.service.js';
import { getRentalUf } from '../services/rental-uf.service.js';
import { ApiError } from '../utils/ApiError.js';

import type { RentalResourceInput, UpdateRentalConfiguration } from '@unithor/shared';

const params = z.object({ id: z.coerce.number().int().positive().safe() });
const metadata = z.string().transform((value, ctx) => {
  try { return JSON.parse(value) as unknown; }
  catch {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'metadata debe ser JSON válido' });
    return z.NEVER;
  }
}).pipe(rentalResourceInputSchema);
const createFields = z.object({ metadata }).strict();
const updateFields = createFields.extend({ revision: z.coerce.number().int().positive().safe() });

// Main mounts this under authenticate + authorize('rent_a_car', 'read').
export const rentalConfigurationRouter = Router();
rentalConfigurationRouter.use(rentalCategoryImageRouter);
rentalConfigurationRouter.get('/uf', async (_req, res) => {
  res.set('Cache-Control', 'private, no-store').json(await getRentalUf());
});
rentalConfigurationRouter.get('/configuration', async (_req, res) => {
  res.set('Cache-Control', 'private, no-store').json(await getRentalConfiguration());
});
rentalConfigurationRouter.put('/configuration', authorize('rent_a_car', 'update'),
  validate({ body: updateRentalConfigurationSchema }), async (req, res) => {
    res.json(await updateRentalConfiguration(req.body as UpdateRentalConfiguration, req.user!.id));
  },
);
rentalConfigurationRouter.get('/resources', async (_req, res) => {
  res.set('Cache-Control', 'private, no-store').json(await listRentalResources());
});
rentalConfigurationRouter.post('/resources/samples', authorize('rent_a_car', 'update'), async (req, res) => {
  res.status(201).json(await createRentalResourceSamples(req.user!.id));
});
rentalConfigurationRouter.post('/resources', authorize('rent_a_car', 'update'), fleetDocumentUpload,
  validate({ body: createFields }), async (req, res) => {
    if (!req.file) throw ApiError.badRequest('Adjunta un archivo en el campo file');
    const input = req.body as { metadata: RentalResourceInput };
    res.status(201).json(await createRentalResource(input.metadata, req.file, req.user!.id));
  },
);
rentalConfigurationRouter.put('/resources/:id', authorize('rent_a_car', 'update'), validate({ params }),
  fleetDocumentUpload, validate({ body: updateFields }), async (req, res) => {
    const input = req.body as { metadata: RentalResourceInput; revision: number };
    res.json(await updateRentalResource(Number(req.params.id), input.metadata, input.revision, req.file, req.user!.id));
  },
);
rentalConfigurationRouter.get('/resources/:id/file', validate({ params }), async (req, res) => {
  const file = await readRentalResourceFile(Number(req.params.id));
  const asciiName = file.filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '').slice(0, 120) || 'documento';
  res.set({
    'Content-Type': file.mimeType, 'Content-Length': String(file.bytes.length),
    'Content-Disposition': `inline; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
    'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
  }).end(file.bytes);
});
