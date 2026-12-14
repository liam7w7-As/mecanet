import {
  convertRentalQuotationSchema, createRentalQuotationClientSchema, createRentalQuotationSchema, rentalQuotationQuerySchema, updateRentalQuotationSchema,
} from '@unithor/shared';
import { Router } from 'express';
import { z } from 'zod';

import { authorize } from '../middlewares/authorize.js';
import { authorizeAny } from '../middlewares/authorize-any.js';
import { validate } from '../middlewares/validate.js';
import { buildRentalQuotationPdf, buildRentalQuotationsPdf } from '../services/rental-quotation-pdf.service.js';
import {
  cancelRentalQuotation, convertRentalQuotation, createRentalQuotation, exportRentalQuotations,
  createRentalQuotationClient, getRentalQuotation, getRentalQuotationsForExport, listRentalQuotations, searchRentalQuotationClients, updateRentalQuotation,
} from '../services/rental-quotation.service.js';

import type { ConvertRentalQuotation, CreateRentalQuotation, RentalQuotationQuery, UpdateRentalQuotation } from '@unithor/shared';

const params = z.object({ id: z.coerce.number().int().positive().max(2_147_483_647) });

// Mounted under authenticate + rent_a_car.read. No public links or SMTP for quotes.
export const rentalQuotationRouter = Router();
rentalQuotationRouter.use('/quotations', (_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
rentalQuotationRouter.get('/quotations/clients', validate({ query: z.object({ q: z.string().trim().max(100) }) }), async (_req, res) => {
  res.json(await searchRentalQuotationClients(res.locals.validatedQuery.q));
});
rentalQuotationRouter.post('/quotations/clients', authorizeAny([
  { modulo: 'rent_a_car', accion: 'create' }, { modulo: 'rent_a_car', accion: 'update' },
]), validate({ body: createRentalQuotationClientSchema }), async (req, res) => {
  res.status(201).json(await createRentalQuotationClient(req.body));
});
rentalQuotationRouter.get('/quotations', validate({ query: rentalQuotationQuerySchema }), async (_req, res) => {
  res.json(await listRentalQuotations(res.locals.validatedQuery as RentalQuotationQuery));
});
rentalQuotationRouter.get('/quotations/excel', authorize('rent_a_car', 'export'),
  validate({ query: rentalQuotationQuerySchema }), async (_req, res) => {
    res.attachment('cotizaciones-rent-a-car.xlsx').send(await exportRentalQuotations(res.locals.validatedQuery as RentalQuotationQuery));
  },
);
rentalQuotationRouter.get('/quotations/pdf', authorize('rent_a_car', 'export'),
  validate({ query: rentalQuotationQuerySchema }), async (_req, res) => {
    const query = res.locals.validatedQuery as RentalQuotationQuery;
    const pdf = await buildRentalQuotationsPdf(await getRentalQuotationsForExport(query), query);
    res.set({ 'Content-Type': pdf.contentType, 'Content-Disposition': `inline; filename="${pdf.filename}"` }).send(pdf.content);
  },
);
rentalQuotationRouter.post('/quotations', authorize('rent_a_car', 'create'), validate({ body: createRentalQuotationSchema }),
  async (req, res) => { res.status(201).json(await createRentalQuotation(req.body as CreateRentalQuotation, req.user!.id)); },
);
rentalQuotationRouter.get('/quotations/:id', validate({ params }), async (req, res) => {
  res.json(await getRentalQuotation(Number(req.params.id)));
});
rentalQuotationRouter.put('/quotations/:id', authorize('rent_a_car', 'update'), validate({ params, body: updateRentalQuotationSchema }),
  async (req, res) => { res.json(await updateRentalQuotation(Number(req.params.id), req.body as UpdateRentalQuotation)); },
);
rentalQuotationRouter.post('/quotations/:id/cancel', authorize('rent_a_car', 'update'), validate({ params, body: convertRentalQuotationSchema }),
  async (req, res) => { res.json(await cancelRentalQuotation(Number(req.params.id), (req.body as ConvertRentalQuotation).revision)); },
);
rentalQuotationRouter.post('/quotations/:id/reservation', authorize('rent_a_car', 'create'), authorize('rent_a_car', 'update'),
  validate({ params, body: convertRentalQuotationSchema }), async (req, res) => {
    res.status(201).json(await convertRentalQuotation(Number(req.params.id), (req.body as ConvertRentalQuotation).revision, req.user!.id));
  },
);
rentalQuotationRouter.get('/quotations/:id/pdf', authorize('rent_a_car', 'export'), validate({ params }), async (req, res) => {
  const pdf = await buildRentalQuotationPdf(await getRentalQuotation(Number(req.params.id)));
  res.set({ 'Content-Type': pdf.contentType, 'Content-Disposition': `inline; filename="${pdf.filename}"` }).send(pdf.content);
});
