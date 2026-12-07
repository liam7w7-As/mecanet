import { createDirectRentalContractSchema } from '@unithor/shared';
import { Router } from 'express';

import { authorize } from '../middlewares/authorize.js';
import { validate } from '../middlewares/validate.js';
import { createDirectRentalContract } from '../services/rental-direct-contract.service.js';

import type { CreateDirectRentalContract } from '@unithor/shared';

export const rentalDirectContractRouter = Router();
rentalDirectContractRouter.post('/contracts/direct', authorize('rent_a_car', 'create'), authorize('rent_a_car', 'update'),
  validate({ body: createDirectRentalContractSchema }), async (req, res) => {
    res.set('Cache-Control', 'private, no-store').status(201)
      .json(await createDirectRentalContract(req.body as CreateDirectRentalContract, req.user!.id));
  },
);
