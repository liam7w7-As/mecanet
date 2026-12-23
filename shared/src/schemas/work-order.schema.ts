import { z } from 'zod';

import { chilePhoneSchema, createClientSchema, rutSchema } from './client.schema.js';
import { dpQuoteInputSchema } from './dp-configuration.schema.js';
import { paginationSchema } from './pagination.schema.js';
import {
  CATALOG_DIVISIONS,
  CATALOG_SUBTYPES,
  CATALOG_TYPES,
} from '../constants/catalog-types.js';
import { ITEM_OPERATIONAL_STATUS } from '../constants/item-operational-status.js';
import { UNIT_MEASURES } from '../constants/unit-measures.js';
import { WORK_ORDER_DELIVERY_CHECKLIST } from '../constants/work-order-delivery.js';
import { WORK_ORDER_ENTRY_TYPES } from '../constants/work-order-entry-type.js';
import {
  FUEL_LEVELS,
  WORK_ORDER_INSPECTION_PHOTO_SLOTS,
  TIRE_CONDITIONS,
  VEHICLE_INVENTORY_ITEMS,
} from '../constants/work-order-inspection.js';
import {
  WORK_ORDER_PRICE_SUGGESTION_SCOPES,
} from '../constants/work-order-labor.js';
import { WORK_ORDER_STATUS } from '../constants/work-order-status.js';
import { DISCOUNT_TYPES } from '../utils/quotation-pricing.js';

const optionalText = (maxLength?: number) => {
  const schema = z.string().trim();
  return (maxLength ? schema.max(maxLength) : schema)
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional();
};

const nullablePositiveId = z.coerce.number().int().positive().nullable().optional();

// Cross-field pricing is validated transactionally against the mirrored COT,
// including discounts omitted by operational editors. Keep these schemas extendable.
const discountFields = {
  descuentoTipo: z.enum(DISCOUNT_TYPES).nullable().optional(),
  descuentoValor: z.coerce.number().finite().min(0).max(9999999999.99).multipleOf(0.01).optional(),
};

const optionalHoursSchema = z.preprocess(
  (value) => (value === '' || value === null || value === undefined ? null : value),
  z.coerce
    .number()
    .min(0, 'Las horas hombre no pueden ser negativas')
    .max(999.99, 'Las horas hombre no pueden superar 999,99')
    .nullable(),
);

const inventorySchema = z
  .array(z.enum(VEHICLE_INVENTORY_ITEMS))
  .max(50)
  .refine((items) => new Set(items).size === items.length, {
    message: 'El inventario no puede contener elementos duplicados',
  });

const inspectionFields = {
  nivelCombustible: z.enum(FUEL_LEVELS).nullable().optional(),
  llantaDelanteraIzquierda: z.enum(TIRE_CONDITIONS).nullable().optional(),
  llantaDelanteraDerecha: z.enum(TIRE_CONDITIONS).nullable().optional(),
  llantaTraseraIzquierda: z.enum(TIRE_CONDITIONS).nullable().optional(),
  llantaTraseraDerecha: z.enum(TIRE_CONDITIONS).nullable().optional(),
  objetosValor: optionalText(1000),
  observaciones: optionalText(2000),
};

export const workOrderInspectionSchema = z.object({
  ...inspectionFields,
  inventario: inventorySchema.default([]),
});

export const updateWorkOrderInspectionSchema = z
  .object({
    ...inspectionFields,
    inventario: inventorySchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Debe enviar al menos un campo de inspección',
  });

export const workOrderItemInputSchema = z.object({
  ...discountFields,
  dpPricing: dpQuoteInputSchema.optional(),
  id: z.coerce.number().int().positive().optional(),
  catalogItemId: z.coerce.number().int().positive().nullable().optional(),
  tipoLinea: z.enum(CATALOG_TYPES).default('estandar'),
  division: z.enum(CATALOG_DIVISIONS).optional(),
  subtipo: z.enum(CATALOG_SUBTYPES).optional(),
  esAPedido: z.boolean().optional(),
  descripcion: z.string().trim().min(2, 'La descripción debe tener al menos 2 caracteres').max(255),
  cantidad: z.coerce.number().int().min(1, 'La cantidad debe ser un número entero mayor a 0').default(1),
  unidadMedida: z.enum(UNIT_MEASURES).default('unidad'),
  precioUnitario: z.coerce.number().min(0, 'El precio no puede ser negativo').default(0),
  horasHombreEstimadas: optionalHoursSchema.optional(),
  estadoOperativo: z.enum(ITEM_OPERATIONAL_STATUS).default('pendiente'),
  notasOperativas: optionalText(1000),
});

export const workOrderTeamMemberSchema = z.object({
  userId: z.number().int().positive(),
  specialtyId: z.number().int().positive().nullable().optional(),
  estimatedHours: z.number().min(0).max(9999).nullable(),
}).strict();
export const workOrderTeamMembersSchema = z.array(workOrderTeamMemberSchema).max(30)
  .refine((members) => new Set(members.map((m) => m.userId)).size === members.length, 'No se puede repetir un trabajador');

export const createWorkOrderSchema = z.object({
  ...discountFields,
  emailPhotoSlots: z.array(z.enum(WORK_ORDER_INSPECTION_PHOTO_SLOTS)).max(9).refine((slots) => new Set(slots).size === slots.length, 'No se pueden repetir fotos').optional(),
  clientId: nullablePositiveId,
  contactClientId: nullablePositiveId,
  billingClientId: nullablePositiveId,
  billing: createClientSchema.omit({ notas: true }).optional(),
  vehicleId: z.coerce.number().int().positive('Seleccione el vehículo que ingresa al taller'),
  assignedMechanicId: nullablePositiveId,
  kilometrajeIngreso: z.coerce.number().int().min(0).nullable().optional(),
  descripcion: optionalText(),
  fechaIngreso: z
    .string()
    .datetime({ message: 'fechaIngreso debe ser una fecha ISO 8601 válida' })
    .nullable()
    .optional(),
  fechaEntrega: z
    .string()
    .datetime({ message: 'fechaEntrega debe ser una fecha ISO 8601 válida' })
    .nullable()
    .optional(),
  items: z.array(workOrderItemInputSchema.extend({ assignedUserId: nullablePositiveId, teamMembers: workOrderTeamMembersSchema.optional() })).default([]),
  inspection: workOrderInspectionSchema.optional(),
});

export const updateWorkOrderSchema = z
  .object({
    ...discountFields,
    clientId: nullablePositiveId,
    contactClientId: nullablePositiveId,
    billingClientId: nullablePositiveId,
    vehicleId: z.coerce.number().int().positive('La OT debe conservar un vehículo').optional(),
    kilometrajeIngreso: z.coerce.number().int().min(0).nullable().optional(),
    descripcion: optionalText(),
    fechaIngreso: z
      .string()
      .datetime({ message: 'fechaIngreso debe ser una fecha ISO 8601 válida' })
      .nullable()
      .optional(),
    fechaEntrega: z
      .string()
      .datetime({ message: 'fechaEntrega debe ser una fecha ISO 8601 válida' })
      .nullable()
      .optional(),
    items: z.array(workOrderItemInputSchema).optional(),
    inspection: updateWorkOrderInspectionSchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Debe enviar al menos un campo para actualizar',
  });

export const workOrderQuerySchema = paginationSchema.extend({
  search: z.string().trim().optional(),
  estado: z.enum(WORK_ORDER_STATUS).optional(),
  clientId: z.coerce.number().int().positive().optional(),
  vehicleId: z.coerce.number().int().positive().optional(),
  fechaDesde: z.string().date('fechaDesde debe ser una fecha YYYY-MM-DD válida').optional(),
  fechaHasta: z.string().date('fechaHasta debe ser una fecha YYYY-MM-DD válida').optional(),
});

export const changeWorkOrderStatusSchema = z.object({
  nuevoEstado: z.enum(WORK_ORDER_STATUS),
  motivo: optionalText(500),
});

const deliveryChecklistSchema = z
  .array(z.enum(WORK_ORDER_DELIVERY_CHECKLIST))
  .length(
    WORK_ORDER_DELIVERY_CHECKLIST.length,
    'Debe completar todos los controles de entrega',
  )
  .refine((items) => new Set(items).size === items.length, {
    message: 'El checklist de entrega no puede contener controles duplicados',
  })
  .refine(
    (items) => WORK_ORDER_DELIVERY_CHECKLIST.every((required) => items.includes(required)),
    { message: 'Debe completar todos los controles de entrega' },
  );

export const deliverWorkOrderSchema = z.object({
  kilometrajeSalida: z.coerce.number().int().min(0),
  receptorNombre: z.string().trim().min(2).max(180),
  receptorRut: rutSchema,
  receptorTelefono: chilePhoneSchema,
  checklist: deliveryChecklistSchema,
  conformidad: z.literal(true, {
    errorMap: () => ({ message: 'El receptor debe aceptar la conformidad de entrega' }),
  }),
  firmaRecepcion: z.string().trim().min(2, 'Debe registrar la firma nominativa').max(180),
  observaciones: optionalText(2000),
});

export const createWorkOrderReentrySchema = z.object({
  tipoIngreso: z.enum([WORK_ORDER_ENTRY_TYPES[1], WORK_ORDER_ENTRY_TYPES[2]]),
  motivo: z.string().trim().min(2, 'Debe indicar el motivo del reingreso').max(2000),
  kilometrajeIngreso: z.coerce.number().int().min(0).nullable().optional(),
  fechaIngreso: z
    .string()
    .datetime({ message: 'fechaIngreso debe ser una fecha ISO 8601 válida' })
    .optional(),
  copiarItems: z.coerce.boolean().default(false),
  coberturaGarantia: z.coerce.boolean().optional(),
});

export const assignWorkOrderMechanicSchema = z.object({
  mechanicId: z.coerce.number().int().positive().nullable(),
});

export const workOrderProgressReportSchema = z.object({
  porcentaje: z.coerce.number().int().min(0).max(100),
  comentario: z.string().trim().min(2).max(2000),
  bloqueos: optionalText(2000),
});

export const updateWorkOrderExecutionSchema = z
  .object({
    items: z
      .array(
        z.object({
          id: z.coerce.number().int().positive(),
          estadoOperativo: z.enum(ITEM_OPERATIONAL_STATUS),
          notasOperativas: optionalText(1000),
        }),
      )
      .max(200)
      .optional(),
    reporte: workOrderProgressReportSchema.optional(),
  })
  .refine((data) => data.items !== undefined || data.reporte !== undefined, {
    message: 'Debe actualizar trabajos o registrar un reporte de avance',
  });

const requestReason = z.string().trim().min(2, 'Debe indicar el motivo').max(2000);

export const createWorkOrderRequestSchema = z.discriminatedUnion('tipo', [
  z.object({
    tipo: z.literal('repuesto'),
    sourceWorkOrderItemId: z.coerce.number().int().positive().optional(),
    catalogItemId: z.coerce.number().int().positive(),
    cantidad: z.coerce.number().int().positive().max(9999),
    motivo: requestReason,
  }),
  z.object({
    tipo: z.literal('aumento_precio'),
    workOrderItemId: z.coerce.number().int().positive(),
    precioSugerido: z.coerce.number().positive().max(999999999),
    motivo: requestReason,
  }),
]);

export const reviewWorkOrderRequestSchema = z.object({
  decision: z.enum(['aprobar', 'rechazar']),
  precioAprobado: z.coerce.number().min(0).max(999999999).optional(),
  comentario: optionalText(2000),
});

export const assignWorkOrderItemSchema = z.object({
  assignedUserId: z.coerce.number().int().positive().nullable(),
});

export const assignWorkOrderTeamSchema = z.object({
  members: workOrderTeamMembersSchema,
  motivo: z.string().trim().min(2, 'Indica el motivo de la asignación o cambio').max(1000),
}).strict();
export type AssignWorkOrderTeamInput = z.infer<typeof assignWorkOrderTeamSchema>;

export const updateWorkOrderItemEstimateSchema = z.object({
  horasHombreEstimadas: optionalHoursSchema,
  motivo: z.string().trim().min(2).max(1000).optional(),
});

export const completeWorkOrderItemSchema = z.object({
  notasOperativas: optionalText(1000),
});

export const adjustWorkOrderItemHoursSchema = z.object({
  minutos: z.coerce
    .number()
    .int('El ajuste debe ser en minutos enteros')
    .min(-1440, 'El ajuste mínimo es -1440 minutos')
    .max(1440, 'El ajuste máximo es 1440 minutos'),
  motivo: z.string().trim().min(2, 'Debe indicar el motivo del ajuste').max(500),
});

export const validateWorkOrderItemHoursSchema = z.object({
  comentario: optionalText(500),
});

export const createWorkOrderObservationSchema = z.object({
  texto: optionalText(2000),
  workOrderItemId: z.preprocess(
    (value) => (value === '' || value === undefined ? null : value),
    z.coerce.number().int().positive().nullable(),
  ),
  progressReportId: z.preprocess(
    (value) => (value === '' || value === undefined ? null : value),
    z.coerce.number().int().positive().nullable(),
  ),
});

export const createWorkOrderPriceSuggestionSchema = z.object({
  workOrderItemId: z.coerce.number().int().positive(),
  precioSugerido: z.coerce.number().min(0).max(999999999),
  alcance: z.enum(WORK_ORDER_PRICE_SUGGESTION_SCOPES),
  motivo: z.string().trim().min(2, 'Debe indicar el motivo').max(2000),
});

export const reviewWorkOrderPriceSuggestionSchema = z.object({
  decision: z.enum(['aprobar', 'rechazar']),
  comentario: optionalText(2000),
});

export const workshopDailyReportQuerySchema = z.object({
  fecha: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener formato YYYY-MM-DD')
    .optional(),
});

export type WorkOrderItemInput = z.infer<typeof workOrderItemInputSchema>;
export type WorkOrderInspectionInput = z.infer<typeof workOrderInspectionSchema>;
export type UpdateWorkOrderInspectionInput = z.infer<typeof updateWorkOrderInspectionSchema>;
export type CreateWorkOrderInput = z.infer<typeof createWorkOrderSchema>;
export type UpdateWorkOrderInput = z.infer<typeof updateWorkOrderSchema>;
export type WorkOrderQueryInput = z.infer<typeof workOrderQuerySchema>;
export type ChangeWorkOrderStatusInput = z.infer<typeof changeWorkOrderStatusSchema>;
export type DeliverWorkOrderInput = z.infer<typeof deliverWorkOrderSchema>;
export type CreateWorkOrderReentryInput = z.infer<typeof createWorkOrderReentrySchema>;
export type AssignWorkOrderMechanicInput = z.infer<typeof assignWorkOrderMechanicSchema>;
export type WorkOrderProgressReportInput = z.infer<typeof workOrderProgressReportSchema>;
export type UpdateWorkOrderExecutionInput = z.infer<typeof updateWorkOrderExecutionSchema>;
export type CreateWorkOrderRequestInput = z.infer<typeof createWorkOrderRequestSchema>;
export type ReviewWorkOrderRequestInput = z.infer<typeof reviewWorkOrderRequestSchema>;
export type AssignWorkOrderItemInput = z.infer<typeof assignWorkOrderItemSchema>;
export type UpdateWorkOrderItemEstimateInput = z.infer<
  typeof updateWorkOrderItemEstimateSchema
>;
export type CompleteWorkOrderItemInput = z.infer<typeof completeWorkOrderItemSchema>;
export type AdjustWorkOrderItemHoursInput = z.infer<typeof adjustWorkOrderItemHoursSchema>;
export type ValidateWorkOrderItemHoursInput = z.infer<
  typeof validateWorkOrderItemHoursSchema
>;
export type CreateWorkOrderObservationInput = z.infer<
  typeof createWorkOrderObservationSchema
>;
export type CreateWorkOrderPriceSuggestionInput = z.infer<
  typeof createWorkOrderPriceSuggestionSchema
>;
export type ReviewWorkOrderPriceSuggestionInput = z.infer<
  typeof reviewWorkOrderPriceSuggestionSchema
>;
export type WorkshopDailyReportQueryInput = z.infer<
  typeof workshopDailyReportQuerySchema
>;
