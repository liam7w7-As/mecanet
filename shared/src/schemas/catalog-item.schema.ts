import { z } from 'zod';

import { paginationSchema } from './pagination.schema.js';
import {
  CATALOG_ACC_SUBCATEGORIES,
  type CatalogAccSubcategory,
} from '../constants/catalog-subcategories.js';
import {
  CATALOG_DIVISIONS,
  CATALOG_SUBTYPES,
  CATALOG_TYPES,
  CATALOG_DIVISION_SUBTYPES,
  resolveCatalogClassification,
  type CatalogClassification,
} from '../constants/catalog-types.js';
import { UNIT_MEASURES } from '../constants/unit-measures.js';

const optionalCodeSchema = z
  .string()
  .trim()
  .max(50, 'El código no puede exceder 50 caracteres')
  .transform((value) => (value === '' ? null : value.toUpperCase()))
  .nullable()
  .optional();

const optionalDescriptionSchema = z
  .string()
  .trim()
  .transform((value) => (value === '' ? null : value))
  .nullable()
  .optional();

const optionalHoursSchema = z.preprocess(
  (value) => (value === '' || value === null || value === undefined ? null : value),
  z.coerce
    .number()
    .min(0, 'Las horas hombre no pueden ser negativas')
    .max(999.99, 'Las horas hombre no pueden superar 999,99')
    .nullable(),
);

const optionalSubcategorySchema = z
  .enum(CATALOG_ACC_SUBCATEGORIES)
  .nullable()
  .optional();

const validateClassification = (
  data: Partial<CatalogClassification> & { subcategoria?: CatalogAccSubcategory | null },
  ctx: z.RefinementCtx,
): void => {
  if (data.division && data.subtipo &&
    !(CATALOG_DIVISION_SUBTYPES[data.division] as readonly string[]).includes(data.subtipo)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['subtipo'],
      message: 'El subtipo no corresponde a la división seleccionada' });
  }
  const resolved = resolveCatalogClassification(data);
  if (data.tipo && (data.division || data.subtipo) && resolved.tipo !== data.tipo) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['tipo'],
      message: 'El tipo no corresponde a la división y subtipo seleccionados' });
  }
  // A subtype-only PATCH must remain valid: the service merges it with the
  // locked row before deciding whether the subcategory belongs to ACC.
  const suppliesClassification = Boolean(data.division || data.subtipo || data.tipo);
  if (data.subcategoria && suppliesClassification && resolved.division !== 'ACC') {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['subcategoria'],
      message: 'La subcategoría solo aplica a la división ACC' });
  }
};

const catalogItemFields = {
  tipo: z.enum(CATALOG_TYPES).optional(),
  division: z.enum(CATALOG_DIVISIONS).optional(),
  subtipo: z.enum(CATALOG_SUBTYPES).optional(),
  subcategoria: optionalSubcategorySchema,
  codigo: optionalCodeSchema,
  nombre: z
    .string()
    .trim()
    .min(2, 'El nombre debe tener al menos 2 caracteres')
    .max(180),
  descripcion: optionalDescriptionSchema,
  unidadMedida: z.enum(UNIT_MEASURES).default('unidad'),
  precio: z.coerce.number().min(0, 'El precio no puede ser negativo').default(0),
  stock: z.coerce.number().int().min(0, 'El stock no puede ser negativo').default(0),
  stockMinimo: z.coerce.number().int().min(0, 'El stock mínimo no puede ser negativo').default(0),
  horasHombreEstandar: optionalHoursSchema.optional(),
  /** Almacén que recibirá el stock inicial de un repuesto ACC en stock. */
  warehouseId: z.coerce.number().int().positive('Almacén inválido').optional(),
};

export const createCatalogItemSchema = z
  .object(catalogItemFields)
  .strict()
  .superRefine(validateClassification)
  .transform((data) => {
    const resolved = resolveCatalogClassification(data);
    return {
      ...data,
      division: resolved.division,
      subtipo: resolved.subtipo,
      tipo: resolved.tipo,
      subcategoria: resolved.division === 'ACC' ? data.subcategoria ?? null : null,
      stock: resolved.division === 'ACC' && resolved.subtipo === 'en_stock' ? data.stock : 0,
    };
  });

export const updateCatalogItemSchema = z
  .object({
    tipo: catalogItemFields.tipo,
    division: catalogItemFields.division,
    subtipo: catalogItemFields.subtipo,
    subcategoria: catalogItemFields.subcategoria,
    codigo: catalogItemFields.codigo,
    nombre: catalogItemFields.nombre.optional(),
    descripcion: catalogItemFields.descripcion,
    unidadMedida: catalogItemFields.unidadMedida.optional(),
    precio: z.coerce.number().min(0, 'El precio no puede ser negativo').optional(),
    stock: z.coerce.number().int().min(0, 'El stock no puede ser negativo').optional(),
    stockMinimo: z.coerce.number().int().min(0, 'El stock mínimo no puede ser negativo').optional(),
    horasHombreEstandar: optionalHoursSchema.optional(),
  })
  .strict()
  .superRefine(validateClassification)
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: 'Debe enviar al menos un campo para actualizar',
  });

export const updateStockSchema = z.object({
  delta: z.coerce.number().int('El ajuste de stock debe ser un número entero'),
  motivo: z
    .string()
    .trim()
    .min(2, 'El motivo debe tener al menos 2 caracteres')
    .max(100, 'El motivo no puede exceder 100 caracteres')
    .optional(),
});

export const catalogItemQuerySchema = paginationSchema.extend({
  search: z.string().trim().optional(),
  tipo: z.enum(CATALOG_TYPES).optional(),
  division: z.enum(CATALOG_DIVISIONS).optional(),
  subtipo: z.enum(CATALOG_SUBTYPES).optional(),
  subcategoria: z.enum(CATALOG_ACC_SUBCATEGORIES).optional(),
  soloConStock: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
});

export type CreateCatalogItemInput = z.infer<typeof createCatalogItemSchema>;
export type UpdateCatalogItemInput = z.infer<typeof updateCatalogItemSchema>;
export type UpdateStockInput = z.infer<typeof updateStockSchema>;
export type CatalogItemQueryInput = z.infer<typeof catalogItemQuerySchema>;
