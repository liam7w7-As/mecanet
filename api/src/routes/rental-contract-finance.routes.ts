import { rentalContractChargeSchema, rentalContractDirectoryQuerySchema, rentalContractExtensionSchema, rentalContractPaymentSchema } from '@unithor/shared';
import { Router } from 'express';
import { z } from 'zod';

import { authorize } from '../middlewares/authorize.js';
import { validate } from '../middlewares/validate.js';
import { extendRentalContract, finalizeRentalContract, listRentalContracts, recordRentalContractCharge, recordRentalContractPayment, waiveRentalCompanyDelay } from '../services/rental-contract-finance.service.js';
import { ApiError } from '../utils/ApiError.js';

import type { RentalContractChargeInput, RentalContractDirectoryQuery, RentalContractExtensionInput, RentalContractPaymentInput } from '@unithor/shared';

const params = z.object({ id: z.coerce.number().int().positive() });
const revision = z.object({ revision: z.number().int().nonnegative() }).strict();
export const rentalContractFinanceRouter = Router();
rentalContractFinanceRouter.get('/contracts', validate({ query: rentalContractDirectoryQuerySchema }), async (_req, res) => {
  res.set('Cache-Control', 'private, no-store').json(await listRentalContracts(res.locals.validatedQuery as RentalContractDirectoryQuery));
});
rentalContractFinanceRouter.post('/reservations/:id/contract/payments', authorize('rent_a_car', 'update'),
  validate({ params, body: rentalContractPaymentSchema }), async (req, res) => {
    res.set('Cache-Control', 'private, no-store').json(await recordRentalContractPayment(Number(req.params.id), req.body as RentalContractPaymentInput, req.user!.id));
  });
rentalContractFinanceRouter.post('/reservations/:id/contract/charges', authorize('rent_a_car', 'update'),
  validate({ params, body: rentalContractChargeSchema }), async (req, res) => {
    res.set('Cache-Control', 'private, no-store').json(await recordRentalContractCharge(Number(req.params.id), req.body as RentalContractChargeInput, req.user!.id));
  });
rentalContractFinanceRouter.post('/reservations/:id/contract/extend', authorize('rent_a_car', 'update'),
  validate({ params, body: rentalContractExtensionSchema }), async (req, res) => {
    res.set('Cache-Control', 'private, no-store').json(await extendRentalContract(Number(req.params.id), req.body as RentalContractExtensionInput, req.user!.id));
  });
rentalContractFinanceRouter.post('/reservations/:id/contract/waive-delay', authorize('rent_a_car', 'update'),
  validate({ params, body: z.object({ motivo: z.string().trim().min(1).max(500) }).strict() }), async (req, res) => {
    if (!['admin', 'desarrollador'].includes(req.user!.role)) throw ApiError.forbidden('Solo Administración puede autorizar no cobrar un atraso de la empresa.');
    res.set('Cache-Control', 'private, no-store').json(await waiveRentalCompanyDelay(Number(req.params.id), req.body.motivo as string, req.user!.id));
  });
rentalContractFinanceRouter.post('/reservations/:id/contract/finalize', authorize('rent_a_car', 'update'),
  validate({ params, body: revision }), async (req, res) => {
    res.set('Cache-Control', 'private, no-store').json(await finalizeRentalContract(Number(req.params.id), req.body.revision as number, req.user!.id));
  });
