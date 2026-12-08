import { z } from 'zod';

import { RENTAL_FEES, RENTAL_FEE_LABELS, RENTAL_VEHICLE_SIZES } from './rental.schema.js';

import type { RentalFee, RentalTariff } from './rental.schema.js';

const key = z.string().trim().min(1).max(60).regex(/^[a-z0-9_-]+$/, 'Usa letras minúsculas, números o guiones');
const money = z.number().int().min(0).max(999_999_999);
const conceptPrices = z.record(key, money)
  .refine((prices) => Object.keys(prices).length <= 60, 'Una tarifa admite hasta 60 conceptos');
export const RENTAL_CHARGE_MODES = ['unico', 'diario'] as const;
export const rentalConceptSchema = z.object({
  id: key, nombre: z.string().trim().min(1).max(100), categoria: z.enum(RENTAL_FEES),
  cobro: z.enum(RENTAL_CHARGE_MODES), precio: money, activo: z.boolean(),
}).strict();
export const rentalLocationSchema = z.object({
  id: key, nombre: z.string().trim().min(1).max(180), entrega: money, devolucion: money, activo: z.boolean(),
}).strict();
/** Named central rate card. Empty type and null size make it a fallback for any vehicle. */
export const rentalRateCardSchema = z.object({
  id: key,
  nombre: z.string().trim().min(1, 'Indica el nombre de la tarifa').max(120),
  descripcion: z.string().trim().max(300).default(''),
  activa: z.boolean().default(true),
  prioridad: z.number().int().min(0).max(999).default(100),
  tipoVehiculo: z.string().trim().max(80).default(''),
  tamano: z.enum(RENTAL_VEHICLE_SIZES).nullable().default(null),
  precioDiario: money.min(1, 'Ingresa una tarifa diaria mayor a cero'),
  conceptos: conceptPrices.default({}),
  incluidos: z.array(key).max(60).default([]),
}).strict();
/** Stored per-vehicle assignment. A null card means automatic matching by type and size. */
export const rentalVehicleRateAssignmentSchema = z.object({
  version: z.literal(2),
  tipoVehiculo: z.string().trim().min(1, 'Indica el tipo de vehículo').max(80),
  tamano: z.enum(RENTAL_VEHICLE_SIZES).nullable().default(null),
  tarifaId: key.nullable().default(null),
  precioDiario: money.min(1, 'Ingresa una tarifa diaria mayor a cero').nullable().default(null),
  conceptos: conceptPrices.default({}),
  nota: z.string().trim().max(300).default(''),
}).strict();
export const rentalConfigurationSchema = z.object({
  conceptos: z.array(rentalConceptSchema).min(4).max(60),
  lugares: z.array(rentalLocationSchema).min(1).max(100),
  tarifas: z.array(rentalRateCardSchema).max(60).default([]),
}).strict().superRefine((value, ctx) => {
  for (const field of ['conceptos', 'lugares', 'tarifas'] as const) {
    if (new Set(value[field].map((entry) => entry.id)).size !== value[field].length)
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message: 'Hay identificadores repetidos' });
  }
  for (const id of RENTAL_FEES) {
    if (!value.conceptos.some((entry) => entry.id === id && entry.categoria === id))
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['conceptos'], message: `Conserva el concepto ${RENTAL_FEE_LABELS[id]}; puedes desactivarlo` });
  }
  if (!value.lugares.some((entry) => entry.activo))
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['lugares'], message: 'Mantén al menos un lugar activo' });
  const names = value.tarifas.map((card) => card.nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase());
  if (new Set(names).size !== names.length)
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['tarifas'], message: 'Hay nombres de tarifa repetidos' });
  const conceptIds = new Set(value.conceptos.map((entry) => entry.id));
  value.tarifas.forEach((card, index) => {
    for (const id of [...Object.keys(card.conceptos), ...card.incluidos]) {
      if (!conceptIds.has(id))
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['tarifas', index, 'conceptos'], message: `El concepto ${id} ya no existe en el catálogo` });
    }
    if (new Set(card.incluidos).size !== card.incluidos.length)
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['tarifas', index, 'incluidos'], message: 'No repitas conceptos incluidos' });
  });
});
export const updateRentalConfigurationSchema = z.object({
  expectedRevision: z.number().int().positive(), configuration: rentalConfigurationSchema,
}).strict();
export type RentalConcept = z.infer<typeof rentalConceptSchema>;
export type RentalRateCard = z.infer<typeof rentalRateCardSchema>;
export type RentalVehicleRateAssignment = z.infer<typeof rentalVehicleRateAssignmentSchema>;
export type RentalConfiguration = z.infer<typeof rentalConfigurationSchema>;
export type UpdateRentalConfiguration = z.infer<typeof updateRentalConfigurationSchema>;
export interface RentalConfigurationRecord {
  revision: number; configuration: RentalConfiguration; updatedAt: string; updatedBy: number | null;
}
export const createDefaultRentalConfiguration = (): RentalConfiguration => ({
  conceptos: RENTAL_FEES.map((id) => ({ id, nombre: RENTAL_FEE_LABELS[id], categoria: id, cobro: 'unico', precio: 0, activo: true })),
  lugares: [{ id: 'central', nombre: 'Central', entrega: 0, devolucion: 0, activo: true }],
  tarifas: [],
});

export const RENTAL_RESOURCE_CATEGORIES = ['manual', 'seguro', 'emergencia', 'contactos', 'advertencias', 'otro'] as const;
export const RENTAL_RESOURCE_TRIGGERS = ['confirmacion', 'entrega'] as const;
export type RentalResourceTrigger = (typeof RENTAL_RESOURCE_TRIGGERS)[number];
export const rentalResourceInputSchema = z.object({
  nombre: z.string().trim().min(1).max(150), categoria: z.enum(RENTAL_RESOURCE_CATEGORIES),
  envios: z.array(z.enum(RENTAL_RESOURCE_TRIGGERS)).max(2).refine((entries) => new Set(entries).size === entries.length, 'No repitas un momento de envío'),
  activo: z.boolean(),
}).strict();
export type RentalResourceInput = z.infer<typeof rentalResourceInputSchema>;
export interface RentalResource extends RentalResourceInput {
  id: number; revision: number; filename: string; mimeType: string; sizeBytes: number; updatedAt: string;
}
export interface RentalResourceList { items: RentalResource[]; maxFileSizeMb: number }
export interface RentalResourceAttachment { storageKey: string; filename: string; mimeType: string }
export const rentalExtraSelectionSchema = z.object({ conceptoId: key, cantidad: z.number().int().min(1).max(99) }).strict();
export type RentalExtraSelection = z.infer<typeof rentalExtraSelectionSchema>;
export interface RentalAdditionalCharge {
  conceptoId: string; nombre: string; categoria: RentalFee; cobro: 'unico' | 'diario';
  cantidad: number; precioUnitario: number; total: number;
}

/** Resolves current charges; saved reservations retain the resulting amounts and labels. */
export function calculateRentalCharges(configuration: RentalConfiguration, tariff: RentalTariff, days: number, selection: {
  cargos: readonly RentalFee[]; extras?: readonly RentalExtraSelection[];
  lugarRetiroId?: string | null; lugarDevolucionId?: string | null;
}): { cargos: Partial<Record<RentalFee, number>>; cargoNombres: Partial<Record<RentalFee, string>>; adicionales: RentalAdditionalCharge[]; total: number } {
  if (!Number.isInteger(days) || days < 1) throw new Error('Revisa la duración del arriendo');
  const concepts = new Map(configuration.conceptos.map((entry) => [entry.id, entry]));
  const resolve = (id: string, cantidad: number): RentalAdditionalCharge => {
    const concept = concepts.get(id);
    if (!concept?.activo) throw new Error('Cambió un cargo seleccionado. Revisa los servicios de la reserva');
    const included = tariff.incluidos?.includes(id) ?? false;
    const legacy = RENTAL_FEES.find((fee) => fee === id);
    let price = included ? 0 : tariff.conceptos?.[id] ?? (legacy ? tariff[legacy] : concept.precio);
    const locationId = id === 'entrega' ? selection.lugarRetiroId : id === 'devolucion' ? selection.lugarDevolucionId : null;
    if (!included && locationId) {
      const place = configuration.lugares.find((entry) => entry.id === locationId && entry.activo);
      if (!place) throw new Error('El lugar seleccionado ya no está disponible');
      price = id === 'entrega' ? place.entrega : place.devolucion;
    }
    const total = price * cantidad * (concept.cobro === 'diario' ? days : 1);
    if (!Number.isSafeInteger(total) || total > 999_999_999) throw new Error('El importe de los cargos supera el máximo permitido');
    return { conceptoId: id, nombre: concept.nombre, categoria: concept.categoria, cobro: concept.cobro, cantidad, precioUnitario: price, total };
  };
  const cargos: Partial<Record<RentalFee, number>> = {};
  const cargoNombres: Partial<Record<RentalFee, string>> = {};
  for (const fee of selection.cargos) {
    const resolved = resolve(fee, 1);
    cargos[fee] = resolved.total; cargoNombres[fee] = resolved.nombre;
  }
  const seen = new Set<string>(selection.cargos);
  const adicionales = (selection.extras ?? []).map((entry) => {
    if (seen.has(entry.conceptoId) || RENTAL_FEES.some((fee) => fee === entry.conceptoId))
      throw new Error('No repitas cargos de la reserva');
    seen.add(entry.conceptoId);
    return resolve(entry.conceptoId, entry.cantidad);
  });
  const total = Object.values(cargos).reduce((sum, value) => sum + (value ?? 0), 0) + adicionales.reduce((sum, entry) => sum + entry.total, 0);
  if (!Number.isSafeInteger(total) || total > 999_999_999) throw new Error('El importe de los cargos supera el máximo permitido');
  return { cargos, cargoNombres, adicionales, total };
}
