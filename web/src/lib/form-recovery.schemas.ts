import {
  CATALOG_TYPES,
  CATALOG_DIVISIONS,
  CATALOG_SUBTYPES,
  dpQuoteInputSchema,
  dpStageDefinitionSchema,
  FUEL_LEVELS,
  ITEM_OPERATIONAL_STATUS,
  QUOTATION_PAYMENT_METHODS,
  TIRE_CONDITIONS,
  UNIT_MEASURES,
  VEHICLE_INVENTORY_ITEMS,
  WORK_ORDER_INSPECTION_PHOTO_SLOTS,
} from '@unithor/shared';
import { z } from 'zod';

const optionalText = z
  .string()
  .nullish()
  .transform((value) => value ?? null);
const client = z.object({
  id: z.number().int().positive(),
  nombre: z.string(),
  rut: optionalText,
  tipo: z.enum(['cliente', 'empresa']),
  telefono: optionalText,
  email: optionalText,
  direccion: optionalText,
  region: optionalText.optional(),
  comuna: optionalText.optional(),
});
const item = z.object({
  division: z.enum(CATALOG_DIVISIONS).optional(),
  subtipo: z.enum(CATALOG_SUBTYPES).optional(),
  esAPedido: z.boolean().optional(),
  dpPricing: dpQuoteInputSchema.optional(),
  dpPricingSnapshot: z.object({
    configurationRevision: z.number(),
    selection: dpQuoteInputSchema,
    bodyTypeLabel: z.string(), sizeLabel: z.string(), pieceLabel: z.string().nullable(),
    positionLabel: z.string().nullable(), damageLabel: z.string().nullable(), vehicleFactor: z.number(),
    lines: z.array(z.object({
      operationId: z.string(), label: z.string(), tableId: z.string(),
      formula: z.enum(['painting', 'repair', 'dismantling', 'fixed']),
      basePrice: z.number(), vehicleFactor: z.number(), pieceFactor: z.number(),
      damageIncrement: z.number(), multiplier: z.number(), bruto: z.number(),
      descuentoMonto: z.number(), subtotal: z.number(),
    })),
    subtotal: z.number(), descuentoOperaciones: z.number(), precioUnitario: z.number(),
    neto: z.number(), iva: z.number(), total: z.number(),
    stages: z.array(dpStageDefinitionSchema),
  }).nullable().optional(),
  key: z.string(),
  id: z.number().nullable().optional(),
  catalogItemId: z.number().nullable(),
  catalogTipo: z.enum(CATALOG_TYPES).nullable(),
  catalogStock: z.number().nullable(),
  descripcion: z.string(),
  tipoLinea: z.enum(CATALOG_TYPES),
  unidadMedida: z.enum(UNIT_MEASURES),
  cantidad: z.string(),
  precioUnitario: z.string(),
  horasHombreEstimadas: z.string(),
  estadoOperativo: z.enum(ITEM_OPERATIONAL_STATUS),
  notasOperativas: z.string(),
  assignedUserId: z.number().int().positive().nullable().optional(),
  teamMembers: z.array(z.object({ userId: z.number().int().nonnegative(), specialtyId: z.number().nullable().optional(), estimatedHours: z.number().nullable() })).optional(),
  descuentoTipo: z.enum(['porcentaje', 'fijo']).nullable().optional(),
  descuentoValor: z.string().optional(),
});
const photo = z.object({
  slot: z.enum(WORK_ORDER_INSPECTION_PHOTO_SLOTS),
  name: z.string(),
  lastModified: z.number(),
  file: z.custom<Blob>(
    (value) =>
      value instanceof Blob ||
      (typeof value === 'object' &&
        value !== null &&
        'size' in value &&
        typeof value.size === 'number' &&
        'type' in value &&
        typeof value.type === 'string' &&
        'slice' in value &&
        typeof value.slice === 'function'),
  ),
});
export const workOrderRecoverySchema = z.object({
  activeStep: z.number().int().min(0).max(4),
  /** Version 2 stores the four-step reception indexes. */
  stepVersion: z.literal(2).optional(),
  attachedDpQuotationId: z.number().int().positive().nullable().optional(),
  client: client.nullable(),
  contactClient: client.nullable(),
  billingClient: client.nullable(),
  billingDetails: client.nullable().optional(),
  vehicle: z
    .object({
      id: z.number().int().positive(),
      dpBodyTypeId: optionalText.optional(),
      dpSizeId: optionalText.optional(),
      patente: z.string(),
      marca: optionalText,
      modelo: optionalText,
      ano: z
        .number()
        .nullish()
        .transform((value) => value ?? null),
      client: z.object({ id: z.number(), nombre: z.string(), rut: optionalText }).nullable(),
    })
    .nullable(),
  assignedMechanicId: z.number().nullable(),
  kilometrajeIngreso: z.string(),
  descripcion: z.string(),
  fechaIngreso: z.string(),
  fechaEntrega: z.string(),
  items: z.array(item),
  discount: z.object({
    descuentoTipo: z.enum(['porcentaje', 'fijo']).nullable(),
    descuentoValor: z.string(),
  }).default({ descuentoTipo: null, descuentoValor: '0' }),
  inspection: z.object({
    nivelCombustible: z.union([z.enum(FUEL_LEVELS), z.literal('')]),
    llantaDelanteraIzquierda: z.union([z.enum(TIRE_CONDITIONS), z.literal('')]),
    llantaDelanteraDerecha: z.union([z.enum(TIRE_CONDITIONS), z.literal('')]),
    llantaTraseraIzquierda: z.union([z.enum(TIRE_CONDITIONS), z.literal('')]),
    llantaTraseraDerecha: z.union([z.enum(TIRE_CONDITIONS), z.literal('')]),
    inventario: z.array(z.enum(VEHICLE_INVENTORY_ITEMS)),
    objetosValor: z.string(),
    observaciones: z.string(),
  }),
  photos: z.array(photo).max(9),
  createdOrder: z.object({ id: z.number().int().positive(), codigo: z.string() }).nullable(),
  uploadedSlots: z.array(z.enum(WORK_ORDER_INSPECTION_PHOTO_SLOTS)),
});
export type WorkOrderRecovery = z.infer<typeof workOrderRecoverySchema>;
export const quotationRecoverySchema = z.object({
  activeStep: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
  vehicle: workOrderRecoverySchema.shape.vehicle.optional(),
  client: z
    .object({ id: z.number().int().positive(), nombre: z.string(), rut: optionalText })
    .nullable(),
  notas: z.string(),
  items: z.array(item),
  commercial: z.object({
    formaPago: z.enum(QUOTATION_PAYMENT_METHODS),
    disponibilidadTrabajo: z.string(),
    validezDias: z.string(),
    descuentoTipo: z.enum(['porcentaje', 'fijo']).nullable(),
    descuentoValor: z.string(),
  }),
  createdQuotationId: z.number().int().positive().nullable(),
});
export type QuotationRecovery = z.infer<typeof quotationRecoverySchema>;
