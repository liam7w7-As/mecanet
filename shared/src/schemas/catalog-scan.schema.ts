import { z } from 'zod';

import { CATALOG_ACC_SUBCATEGORIES } from '../constants/catalog-subcategories.js';
import { UNIT_MEASURES } from '../constants/unit-measures.js';

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable();

/**
 * Resultado de leer una foto de etiqueta o recibo. No crea nada por sí solo:
 * la UI lo muestra editable y solo después se envía el alta masiva.
 */
export const catalogScanItemSchema = z.object({
  nombre: z.string().trim().min(1).max(180),
  codigo: optionalText(50),
  descripcion: optionalText(500),
  precio: z.number().min(0).max(99_999_999).nullable(),
  cantidad: z.number().int().min(0).max(99_999).nullable(),
  aPedido: z.boolean(),
  subcategoria: z.enum(CATALOG_ACC_SUBCATEGORIES).nullable(),
  unidadMedida: z.enum(UNIT_MEASURES),
});

export const catalogScanResultSchema = z.object({
  documento: z.enum(['etiqueta', 'recibo', 'desconocido']),
  proveedorNombre: optionalText(180),
  items: z.array(catalogScanItemSchema).max(30),
  advertencias: z.array(z.string().max(300)).max(10),
});

const bulkItemSchema = z
  .object({
    nombre: z.string().trim().min(2, 'El nombre debe tener al menos 2 caracteres').max(180),
    codigo: z.string().trim().max(50).nullable().optional(),
    descripcion: z.string().trim().max(1000).nullable().optional(),
    precio: z.coerce.number().min(0, 'El precio no puede ser negativo').default(0),
    cantidad: z.coerce.number().int().min(0, 'La cantidad no puede ser negativa').default(0),
    aPedido: z.boolean().default(false),
    subcategoria: z.enum(CATALOG_ACC_SUBCATEGORIES).nullable().optional(),
    unidadMedida: z.enum(UNIT_MEASURES).default('unidad'),
  })
  .strict();

export const createCatalogItemsBulkSchema = z
  .object({
    /** Destino del stock inicial. Si falta se usa el almacén por defecto. */
    warehouseId: z.coerce.number().int().positive('Almacén inválido').optional(),
    items: z.array(bulkItemSchema).min(1, 'Agrega al menos un producto').max(50),
  })
  .strict();

export type CatalogScanItem = z.infer<typeof catalogScanItemSchema>;
export type CatalogScanResult = z.infer<typeof catalogScanResultSchema>;
export type CreateCatalogItemsBulkInput = z.infer<typeof createCatalogItemsBulkSchema>;
