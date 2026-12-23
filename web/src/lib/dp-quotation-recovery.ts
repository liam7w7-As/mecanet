import { CATALOG_DIVISIONS, CATALOG_SUBTYPES, CATALOG_TYPES, dpQuoteInputSchema, QUOTATION_MAX_PHOTOS, UNIT_MEASURES } from '@unithor/shared';
import { z } from 'zod';

import { quotationRecoverySchema } from './form-recovery.schemas';

const discountType = z.enum(['porcentaje', 'fijo']).nullable();
const photoSchema = z.object({
  name: z.string(),
  file: z.instanceof(Blob),
});
const selectedPhotoSchema = photoSchema.extend({ id: z.string() });

export const dpQuotationLineSchema = z.object({
  key: z.string(),
  division: z.enum(CATALOG_DIVISIONS),
  subtipo: z.enum(CATALOG_SUBTYPES),
  tipoLinea: z.enum(CATALOG_TYPES),
  catalogItemId: z.number().int().positive().nullable(),
  descripcion: z.string(),
  unidadMedida: z.enum(UNIT_MEASURES),
  cantidad: z.string(),
  precioUnitario: z.string(),
  descuentoTipo: discountType,
  descuentoValor: z.string(),
  esAPedido: z.boolean().optional(),
  dpPricing: dpQuoteInputSchema.optional(),
  dpPricingSnapshot: quotationRecoverySchema.shape.items.element.shape.dpPricingSnapshot,
});

// Store form fields explicitly; session credentials and API response extras are excluded.
export const dpQuotationRecoverySchema = z.object({
  selectedVehicle: z.object({
    id: z.number().int().positive(),
    patente: z.string(),
    marca: z.string().nullable(),
    modelo: z.string().nullable(),
    ano: z.number().nullable(),
    dpBodyTypeId: z.string().nullish(),
    dpSizeId: z.string().nullish(),
  }).nullable(),
  bodyTypeId: z.string(),
  sizeId: z.string(),
  plateReference: z.string().default(''),
  // Older drafts stored their only image under `photo`.
  photo: photoSchema.nullish(),
  photos: z.array(selectedPhotoSchema).max(QUOTATION_MAX_PHOTOS).default([]),
  items: z.array(dpQuotationLineSchema),
  commercial: quotationRecoverySchema.shape.commercial,
  notas: z.string(),
  workspaceMode: z.enum(['piece', 'global', 'acc']).nullable(),
  selectedPieceKey: z.string().nullable(),
  editingLineKey: z.string().nullable(),
  opIds: z.array(z.string()),
  damageLevelId: z.string(),
  pieceDiscountType: discountType.optional(),
  pieceDiscountValue: z.string().optional(),
  accSearch: z.string(),
  accSubtype: z.enum(['all', 'en_stock', 'a_pedido']),
  createdQuotationId: z.number().int().positive().nullable(),
});

export type DpQuotationLine = z.infer<typeof dpQuotationLineSchema>;
export type DpQuotationRecovery = z.infer<typeof dpQuotationRecoverySchema>;
export type DpQuotationPhoto = z.infer<typeof selectedPhotoSchema>;
