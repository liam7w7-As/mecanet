import { assertQuotationPermission, scopeQuotationList } from '../middlewares/authorize-quotation.js';
import * as quotationService from '../services/quotation.service.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

import type {
  ConvertQuotationInput,
  CreateQuotationInput,
  QuotationQueryInput,
  UpdateQuotationInput,
  WorkOrderInspectionPhotoSlot,
} from '@unithor/shared';
import type { Request, Response } from 'express';

const getParamId = (req: Request): number => Number(req.params.id);

const getCurrentUserId = (req: Request): number => {
  if (!req.user) {
    throw ApiError.internal('Error de programación: controlador requiere authenticate previo');
  }

  return req.user.id;
};

export const getQuotationsHandler = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const query = res.locals.validatedQuery as QuotationQueryInput;
    const userId = getCurrentUserId(req);
    const result = await quotationService.listQuotations(await scopeQuotationList(userId, query), userId);
    res.status(200).json(result);
  },
);

export const getQuotationByIdHandler = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const quotation = await quotationService.getQuotationById(getParamId(req), getCurrentUserId(req));
    res.status(200).json({ quotation });
  },
);

export const getQuotationInspectionPhotoHandler = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { photo, bytes } = await quotationService.getQuotationInspectionPhoto(
      getParamId(req),
      req.params.slot as WorkOrderInspectionPhotoSlot,
      getCurrentUserId(req),
    );
    res.setHeader('Content-Type', photo.mimeType);
    res.setHeader('Content-Length', String(bytes.length));
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `inline; filename="inspeccion-${photo.slot}"`);
    res.end(bytes);
  },
);

export const getQuotationPhotoHandler = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const photoNumber = Number(req.params.photoNumber ?? 1);
    const bytes = await quotationService.getQuotationPhoto(getParamId(req), getCurrentUserId(req), photoNumber);
    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('Content-Length', String(bytes.length));
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `inline; filename="foto-cotizacion-${photoNumber}.webp"`);
    res.end(bytes);
  },
);

export const createQuotationHandler = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const input = req.body as CreateQuotationInput;
    const userId = getCurrentUserId(req);
    await assertQuotationPermission(userId, input.origen ?? 'general', 'create');
    const quotation = await quotationService.createQuotation(
      input,
      userId,
      Array.isArray(req.files) ? req.files : [],
    );
    res.status(201).json({ quotation });
  },
);

export const updateQuotationHandler = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const quotation = await quotationService.updateQuotation(
      getParamId(req),
      req.body as UpdateQuotationInput,
      getCurrentUserId(req),
    );
    res.status(200).json({ quotation });
  },
);

export const convertToWorkOrderHandler = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const result = await quotationService.convertQuotationToWorkOrder(
      getParamId(req),
      getCurrentUserId(req),
      req.body as ConvertQuotationInput,
    );
    res.status(201).json(result);
  },
);

export const deleteQuotationHandler = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    await quotationService.deleteQuotation(getParamId(req));
    res.status(204).send();
  },
);

export const archiveQuotationHandler = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const quotation = await quotationService.archiveQuotation(getParamId(req), getCurrentUserId(req));
    res.status(200).json({ quotation });
  },
);

export const unarchiveQuotationHandler = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const quotation = await quotationService.unarchiveQuotation(getParamId(req), getCurrentUserId(req));
    res.status(200).json({ quotation });
  },
);
