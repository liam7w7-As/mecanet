import {
  createRentalReservationSchema, rentalCalendarQuerySchema, rentalDepositDecisionSchema, rentalDepositSchema,
  rentalReservationQuerySchema, rentalReturnSchema, rentalTariffSchema, rentalVehicleRateAssignmentSchema,
} from '@unithor/shared';
import { Router } from 'express';
import { z } from 'zod';

import { rentalActRouter } from './rental-act.routes.js';
import { rentalConfigurationRouter } from './rental-configuration.routes.js';
import { rentalContractRouter } from './rental-contract.routes.js';
import { rentalContractFinanceRouter } from './rental-contract-finance.routes.js';
import { rentalDirectContractRouter } from './rental-direct-contract.routes.js';
import { rentalQuotationRouter } from './rental-quotation.routes.js';
import { authenticate } from '../middlewares/authenticate.js';
import { authorize } from '../middlewares/authorize.js';
import { validate } from '../middlewares/validate.js';
import { buildRentalPdf } from '../services/rental-pdf.service.js';
import {
  changeRentalLifecycle, createRentalBooking, exportRentalBookings, findRentalClients, getRentalBooking, getRentalCalendar, getRentalVehiclePhoto,
  listRentalBookings, listRentalDeposits, listRentalModels, listRentalVehicles, registerRentalReturn, reportRentalDeposit,
  reviewRentalDeposit, setRentalTariff,
} from '../services/rental.service.js';

import type {
  CreateRentalReservation, RentalCalendarQuery, RentalDeposit, RentalDepositDecision, RentalReservationQuery, RentalReturnInput, RentalTariff, RentalVehicleRateAssignment,
} from '@unithor/shared';

const params = z.object({ id: z.coerce.number().int().positive() });
const transitionParams = params.extend({ action: z.enum(['cancelar', 'entregar']) });
const lookupQuery = z.object({ q: z.string().trim().min(2).max(100) });
const tariffBody = z.union([rentalVehicleRateAssignmentSchema, rentalTariffSchema]);
const financeQuery = rentalReservationQuerySchema.pick({ page: true }).extend({
  view: z.enum(['pending', 'history', 'surcharges']).default('pending'),
});
export const rentalRouter = Router();
rentalRouter.use(authenticate, authorize('rent_a_car', 'read'));
rentalRouter.use(rentalConfigurationRouter);
rentalRouter.use(rentalActRouter);
rentalRouter.use(rentalContractRouter);
rentalRouter.use(rentalContractFinanceRouter);
rentalRouter.use(rentalDirectContractRouter);
rentalRouter.use(rentalQuotationRouter);

rentalRouter.get('/calendar', validate({ query: rentalCalendarQuerySchema }), async (_req, res) => {
  res.set('Cache-Control', 'private, no-store').json(await getRentalCalendar(res.locals.validatedQuery as RentalCalendarQuery));
});
rentalRouter.get('/reservations', validate({ query: rentalReservationQuerySchema }), async (_req, res) => {
  res.json(await listRentalBookings(res.locals.validatedQuery as RentalReservationQuery));
});
rentalRouter.get('/reservations/models', async (_req, res) => {
  res.json(await listRentalModels());
});
rentalRouter.get('/reservations/excel', authorize('rent_a_car', 'export'),
  validate({ query: rentalReservationQuerySchema }), async (_req, res) => {
    const file = await exportRentalBookings(res.locals.validatedQuery as RentalReservationQuery);
    res.attachment('reservas-rent-a-car.xlsx').set('Cache-Control', 'private, no-store').send(file);
  },
);
rentalRouter.post('/reservations', authorize('rent_a_car', 'create'), validate({ body: createRentalReservationSchema }),
  async (req, res) => {
    res.status(201).json(await createRentalBooking(req.body as CreateRentalReservation, req.user!.id));
  },
);
rentalRouter.get('/vehicles', async (_req, res) => {
  res.json(await listRentalVehicles());
});
rentalRouter.get('/vehicles/:id/photo', validate({ params }), async (req, res) => {
  const photo = await getRentalVehiclePhoto(Number(req.params.id));
  res.set({
    'Content-Type': photo.mimeType, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
  }).send(photo.bytes);
});
rentalRouter.get('/clients', authorize('rent_a_car', 'create'), validate({ query: lookupQuery }), async (_req, res) => {
  const { q } = res.locals.validatedQuery as z.infer<typeof lookupQuery>;
  res.json(await findRentalClients(q));
});
rentalRouter.put('/tariffs/:id', authorize('rent_a_car', 'update'), validate({ params, body: tariffBody }),
  async (req, res) => {
    res.json(await setRentalTariff(Number(req.params.id), req.body as RentalTariff | RentalVehicleRateAssignment));
  },
);
rentalRouter.get('/reservations/:id/pdf', authorize('rent_a_car', 'export'), validate({ params }), async (req, res) => {
  const file = await buildRentalPdf(await getRentalBooking(Number(req.params.id)));
  res.set({
    'Content-Type': file.contentType, 'Content-Disposition': `inline; filename="${file.filename}"`,
    'Cache-Control': 'private, no-store',
  }).send(file.content);
});
rentalRouter.post('/reservations/:id/deposit', authorize('rent_a_car', 'update'), validate({ params, body: rentalDepositSchema }),
  async (req, res) => {
    res.json(await reportRentalDeposit(Number(req.params.id), req.body as RentalDeposit));
  },
);
rentalRouter.post('/reservations/:id/actions/devolver', authorize('rent_a_car', 'update'),
  validate({ params, body: rentalReturnSchema }), async (req, res) => {
    res.json(await registerRentalReturn(Number(req.params.id), req.body as RentalReturnInput, req.user!.id));
  },
);
rentalRouter.post('/reservations/:id/actions/:action', authorize('rent_a_car', 'update'),
  validate({ params: transitionParams }), async (req, res) => {
    const { id, action } = transitionParams.parse(req.params);
    res.json(await changeRentalLifecycle(id, action, req.user!.id));
  },
);

export const financeRentalRouter = Router();
financeRentalRouter.use(authenticate, authorize('finanzas', 'read'));
financeRentalRouter.get('/', validate({ query: financeQuery }), async (_req, res) => {
  const { page, view } = res.locals.validatedQuery as z.infer<typeof financeQuery>;
  res.json(await listRentalDeposits(page, view));
});
financeRentalRouter.patch('/:id', authorize('finanzas', 'update'), validate({ params, body: rentalDepositDecisionSchema }),
  async (req, res) => {
    res.json(await reviewRentalDeposit(Number(req.params.id), req.body as RentalDepositDecision, req.user!.id));
  },
);
