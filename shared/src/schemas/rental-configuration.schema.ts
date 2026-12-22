import { z } from 'zod';

import { rentalDiscountRuleSchema } from './rental-discount.schema.js';
import { RENTAL_FEES, RENTAL_FEE_LABELS, RENTAL_VEHICLE_SIZES, rentalUfAmountSchema, toRentalLocalTime } from './rental.schema.js';

import type { RentalFee, RentalLocationSchedule, RentalTariff } from './rental.schema.js';
import type { RentalRentBreakdown, RentalUfSnapshot } from '../utils/rental-duration.js';

const key = z.string().trim().min(1).max(60).regex(/^[a-z0-9_-]+$/, 'Usa letras minúsculas, números o guiones');
const money = z.number().int().min(0).max(999_999_999);
export const normalizeRentalCategoryName = (value: string): string =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('es');
export const rentalVehicleCategorySchema = z.object({
  id: key.refine((value) => value !== 'sin_categoria', 'Este identificador está reservado'),
  nombre: z.string().trim().min(1, 'Indica el nombre de la categoría').max(100)
    .transform((value) => value.replace(/\s+/g, ' ')),
  activo: z.boolean(),
}).strict();
export type RentalVehicleCategory = z.infer<typeof rentalVehicleCategorySchema>;
export const createDefaultRentalVehicleCategories = (): RentalVehicleCategory[] => [
  ['sedan', 'SEDAN'], ['hatchback', 'HATCHBACK'], ['pickup-24', 'PICKUP 2.4'], ['pickup-28', 'PICKUP 2.8'],
  ['suv-m', 'SUV M'], ['suv-l', 'SUV L'], ['van', 'VAN'], ['pickup-maxus', 'PICK UP MAXUS'],
].map(([id, nombre]) => ({ id, nombre, activo: true }));
const conceptPrices = z.record(key, money)
  .refine((prices) => Object.keys(prices).length <= 60, 'Una tarifa admite hasta 60 conceptos');
export const RENTAL_CHARGE_MODES = ['unico', 'diario'] as const;
export const rentalConceptSchema = z.object({
  id: key, nombre: z.string().trim().min(1).max(100), categoria: z.enum(RENTAL_FEES),
  cobro: z.enum(RENTAL_CHARGE_MODES), precio: money, activo: z.boolean(),
  precioSemanal: money.nullable().optional(), precioMensualUF: rentalUfAmountSchema.nullable().optional(),
  precioMensual: money.nullable().optional(), // Historical CLP field.
}).strict();
export const rentalLocationSchema = z.object({
  id: key, nombre: z.string().trim().min(1).max(180), entrega: money, devolucion: money, activo: z.boolean(),
  entregaFueraHorario: money.nullable().optional(), devolucionFueraHorario: money.nullable().optional(),
  entregaFeriado: money.nullable().optional(), devolucionFeriado: money.nullable().optional(),
}).strict();
export const rentalInsuranceTypeSchema = z.object({
  id: key, nombre: z.string().trim().min(1, 'Indica el nombre del seguro').max(100),
  descripcion: z.string().trim().max(500), activo: z.boolean(), precio: money,
  cobro: z.enum(RENTAL_CHARGE_MODES), categorias: z.array(key).max(200).optional(),
  preciosPorCategoria: z.record(key, money).optional(), deducible: z.string().trim().max(200).optional(),
}).strict();
export type RentalInsuranceType = z.infer<typeof rentalInsuranceTypeSchema>;
export const rentalGuaranteeScheduleSchema = z.object({
  id: key, nombre: z.string().trim().min(1, 'Indica el nombre de la garantía').max(100),
  seguroId: key.nullable().optional(), activo: z.boolean(),
  montosPorCategoria: z.record(key, money)
    .refine((amounts) => Object.keys(amounts).length <= 200, 'Revisa las categorías de la garantía'),
}).strict();
export type RentalGuaranteeSchedule = z.infer<typeof rentalGuaranteeScheduleSchema>;
const defaultGuaranteeAmounts: Record<string, number> = {
  sedan: 400_000, hatchback: 400_000, 'pickup-24': 1_000_000, 'pickup-28': 1_200_000,
  'suv-m': 1_000_000, 'suv-l': 1_200_000, van: 800_000, 'pickup-maxus': 800_000,
};
export function createDefaultRentalGuarantees(categories = createDefaultRentalVehicleCategories()): RentalGuaranteeSchedule[] {
  const ids = new Set(categories.map(({ id }) => id));
  return [{ id: 'seguro-a', nombre: 'Seguro A', seguroId: null, activo: true,
    montosPorCategoria: Object.fromEntries(Object.entries(defaultGuaranteeAmounts).filter(([id]) => ids.has(id))) }];
}
export const rentalRateTierSchema = z.object({
  desdeDias: z.number().int().min(1).max(3650), hastaDias: z.number().int().min(1).max(3650).nullable(),
  precioDiario: money.min(1),
}).strict();
export type RentalRateTier = z.infer<typeof rentalRateTierSchema>;
/** Named central rate card. Empty type and null size make it a fallback for any vehicle. */
export const rentalRateCardSchema = z.object({
  id: key,
  nombre: z.string().trim().min(1, 'Indica el nombre de la tarifa').max(120),
  descripcion: z.string().trim().max(300).default(''),
  activa: z.boolean().default(true),
  prioridad: z.number().int().min(0).max(999).default(100),
  tipoVehiculo: z.string().trim().max(80).default(''),
  tamano: z.enum(RENTAL_VEHICLE_SIZES).nullable().default(null),
  categoriaRentacar: key.nullable().optional(),
  modoPrecio: z.enum(['fijo', 'factor']).optional(),
  precioBase: money.min(1).optional(), factor: z.number().positive().max(100).optional(),
  tramos: z.array(rentalRateTierSchema).max(30).optional(),
  descuentos: z.array(rentalDiscountRuleSchema).max(30).optional(),
  seguroIncluidoId: key.nullable().optional(), seguroObligatorio: z.boolean().optional(),
  precioDiario: money.min(1, 'Ingresa una tarifa diaria mayor a cero'),
  precioSemanal: money.nullable().optional(),
  precioMensualUF: rentalUfAmountSchema.nullable().optional(),
  precioMensual: money.nullable().optional(), // Historical CLP field.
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
export const RENTAL_BUSINESS_DAYS = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'] as const;
const businessTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const businessPeriod = z.object({ desde: businessTime, hasta: businessTime })
  .refine(({ desde, hasta }) => desde < hasta, 'La hora de cierre debe ser posterior a la apertura');
const businessHoursSchema = z.object({
  dias: z.record(z.enum(RENTAL_BUSINESS_DAYS), businessPeriod.nullable()),
  feriados: z.array(z.string().date()).max(366).refine((days) => new Set(days).size === days.length, 'Hay feriados repetidos'),
}).strict();
export type RentalBusinessHours = z.infer<typeof businessHoursSchema>;

export function getRentalBusinessSchedule(hours: RentalBusinessHours | undefined, date: Date): RentalLocationSchedule {
  if (!hours || !Number.isFinite(date.getTime())) return 'normal';
  const [day, time] = toRentalLocalTime(date).split('T');
  if (hours.feriados.includes(day)) return 'feriado';
  const weekday = RENTAL_BUSINESS_DAYS[(new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7];
  const period = hours.dias[weekday];
  return period && time >= period.desde && time < period.hasta ? 'normal' : 'fueraHorario';
}

export const rentalConfigurationSchema = z.object({
  categorias: z.array(rentalVehicleCategorySchema).max(200).default(createDefaultRentalVehicleCategories),
  seguros: z.array(rentalInsuranceTypeSchema).max(100).default([]),
  garantias: z.array(rentalGuaranteeScheduleSchema).max(60).optional(),
  conceptos: z.array(rentalConceptSchema).min(4).max(60),
  lugares: z.array(rentalLocationSchema).min(1).max(100),
  tarifas: z.array(rentalRateCardSchema).max(60).default([]),
  horario: businessHoursSchema.optional(),
}).strict().superRefine((value, ctx) => {
  for (const field of ['conceptos', 'lugares', 'tarifas', 'categorias', 'seguros'] as const) {
    if (new Set(value[field].map((entry) => entry.id)).size !== value[field].length)
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message: 'Hay identificadores repetidos' });
  }
  if (new Set(value.categorias.map((category) => normalizeRentalCategoryName(category.nombre))).size !== value.categorias.length)
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['categorias'], message: 'Hay nombres de categoría repetidos' });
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
  const categoryIds = new Set(value.categorias.map((entry) => entry.id));
  const insuranceIds = new Set(value.seguros.map((entry) => entry.id));
  if (new Set(value.seguros.map((entry) => normalizeRentalCategoryName(entry.nombre))).size !== value.seguros.length)
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['seguros'], message: 'Hay nombres de seguro repetidos' });
  const guarantees = value.garantias ?? [];
  if (new Set(guarantees.map(({ id }) => id)).size !== guarantees.length)
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['garantias'], message: 'Hay identificadores de garantía repetidos' });
  if (new Set(guarantees.map(({ nombre }) => normalizeRentalCategoryName(nombre))).size !== guarantees.length)
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['garantias'], message: 'Hay nombres de garantía repetidos' });
  guarantees.forEach((guarantee, index) => {
    if (guarantee.seguroId && !insuranceIds.has(guarantee.seguroId))
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['garantias', index, 'seguroId'], message: 'El tipo de seguro ya no existe' });
    if (Object.keys(guarantee.montosPorCategoria).some((id) => !categoryIds.has(id)))
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['garantias', index, 'montosPorCategoria'], message: 'La categoría de la garantía ya no existe' });
  });
  value.seguros.forEach((insurance, index) => {
    const groups = insurance.categorias ?? [];
    if (new Set(groups).size !== groups.length || [...groups, ...Object.keys(insurance.preciosPorCategoria ?? {})].some((id) => !categoryIds.has(id)))
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['seguros', index, 'categorias'], message: 'Revisa las categorías del seguro' });
    if (groups.length && Object.keys(insurance.preciosPorCategoria ?? {}).some((id) => !groups.includes(id)))
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['seguros', index, 'preciosPorCategoria'], message: 'El precio corresponde a una categoría no habilitada para este seguro' });
  });
  value.tarifas.forEach((card, index) => {
    const issue = (field: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['tarifas', index, field], message });
    if (card.categoriaRentacar && !categoryIds.has(card.categoriaRentacar)) issue('categoriaRentacar', 'La categoría ya no existe');
    if (card.modoPrecio === 'factor' && (!card.precioBase || !card.factor || Math.round(card.precioBase * card.factor) < 1 || Math.round(card.precioBase * card.factor) > 999_999_999))
      issue('precioBase', 'Revisa el precio base y el factor de la tarifa');
    if (card.seguroIncluidoId && !insuranceIds.has(card.seguroIncluidoId)) issue('seguroIncluidoId', 'El tipo de seguro ya no existe');
    const included = value.seguros.find((entry) => entry.id === card.seguroIncluidoId);
    if (included && card.categoriaRentacar && (included.categorias?.length ?? 0) > 0 && !included.categorias!.includes(card.categoriaRentacar))
      issue('seguroIncluidoId', 'El seguro incluido no aplica a esta categoría');
    const tiers = [...(card.tramos ?? [])].sort((a, b) => a.desdeDias - b.desdeDias);
    for (let i = 0; i < tiers.length; i++) {
      if ((tiers[i].hastaDias !== null && tiers[i].hastaDias! < tiers[i].desdeDias) ||
        (i > 0 && (tiers[i - 1].hastaDias === null || tiers[i].desdeDias <= tiers[i - 1].hastaDias!))) {
        issue('tramos', 'Los tramos de días deben ser válidos y no superponerse'); break;
      }
    }
    const discounts = [...(card.descuentos ?? [])].sort((a, b) => a.desdeDias - b.desdeDias);
    for (let i = 0; i < discounts.length; i++) {
      if ((discounts[i].hastaDias !== null && discounts[i].hastaDias! < discounts[i].desdeDias) ||
        (i > 0 && (discounts[i - 1].hastaDias === null || discounts[i].desdeDias <= discounts[i - 1].hastaDias!))) {
        issue('descuentos', 'Los rangos de descuento deben ser válidos y no superponerse'); break;
      }
    }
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
/** Legacy free-text locations are matched only when one active location has that exact name. */
export function resolveRentalLocationId(configuration: Pick<RentalConfiguration, 'lugares'>,
  id: string | null | undefined, name: string): string | null {
  if (id) return id;
  const normalized = normalizeRentalCategoryName(name);
  if (!normalized) return null;
  const matches = configuration.lugares.filter((place) => place.activo && normalizeRentalCategoryName(place.nombre) === normalized);
  return matches.length === 1 ? matches[0].id : null;
}
export type UpdateRentalConfiguration = z.infer<typeof updateRentalConfigurationSchema>;
export interface RentalConfigurationRecord {
  revision: number; configuration: RentalConfiguration; updatedAt: string; updatedBy: number | null;
}
export const createDefaultRentalConfiguration = (): RentalConfiguration => ({
  categorias: createDefaultRentalVehicleCategories(),
  seguros: [],
  garantias: createDefaultRentalGuarantees(),
  conceptos: RENTAL_FEES.map((id) => ({ id, nombre: RENTAL_FEE_LABELS[id], categoria: id, cobro: 'unico', precio: 0, activo: true })),
  lugares: [{ id: 'central', nombre: 'Central', entrega: 0, devolucion: 0, activo: true }],
  tarifas: [],
});

/** Missing tables are legacy configurations; an explicitly empty table stays empty. */
export function getRentalGuaranteeSchedules(configuration: Pick<RentalConfiguration, 'categorias' | 'garantias'>): RentalGuaranteeSchedule[] {
  return configuration.garantias ?? createDefaultRentalGuarantees(configuration.categorias);
}
export interface RentalGuaranteeSelection {
  id: string; nombre: string; categoriaRentacar: string; categoriaNombre: string; monto: number;
}
export function resolveRentalGuarantee(configuration: RentalConfiguration, categoryId?: string | null,
  insuranceId?: string | null, scheduleId?: string | null): RentalGuaranteeSelection | null {
  const category = configuration.categorias.find(({ id, activo }) => id === categoryId && activo);
  if (!category) return null;
  const choices = getRentalGuaranteeSchedules(configuration).filter((schedule) => schedule.activo
    && (!schedule.seguroId || schedule.seguroId === insuranceId)
    && Object.prototype.hasOwnProperty.call(schedule.montosPorCategoria, category.id));
  const selected = scheduleId ? choices.find(({ id }) => id === scheduleId)
    : choices.find(({ seguroId }) => seguroId && seguroId === insuranceId) ?? choices.find(({ seguroId }) => !seguroId);
  return selected ? { id: selected.id, nombre: selected.nombre, categoriaRentacar: category.id,
    categoriaNombre: category.nombre, monto: selected.montosPorCategoria[category.id] } : null;
}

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
  precioSemanal?: number | null; precioMensualUF?: number | null; renta?: RentalRentBreakdown;
  incluido?: boolean; precioReferencia?: number;
  /** Normal inclusion before a special location price and any subsequent commercial edits. */
  incluidoHorarioNormal?: boolean;
}
export interface RentalInsuranceSnapshot {
  id: string; nombre: string; descripcion: string; cobro: 'unico' | 'diario';
  precioUnitario: number; total: number; incluido: boolean; deducible?: string;
}

export function rentalInsuranceApplies(insurance: RentalInsuranceType, categoriaRentacar?: string | null): boolean {
  return !insurance.categorias?.length || Boolean(categoriaRentacar && insurance.categorias.includes(categoriaRentacar));
}

/** The unit price remains available for commercial edits even when the service is included. */
export function resolveRentalLocationCharge(place: z.infer<typeof rentalLocationSchema>,
  fee: 'entrega' | 'devolucion', schedule?: RentalLocationSchedule, normalIncluded = false) {
  const special = schedule === 'feriado' ? place[`${fee}Feriado`]
    : schedule === 'fueraHorario' ? place[`${fee}FueraHorario`] : undefined;
  return { precioUnitario: special ?? place[fee], incluido: normalIncluded && special == null,
    ...(special == null ? {} : { incluidoHorarioNormal: normalIncluded }) };
}

export function getRentalLocationPrice(place: z.infer<typeof rentalLocationSchema> | undefined,
  fee: 'entrega' | 'devolucion', schedule?: RentalLocationSchedule): number {
  return place ? resolveRentalLocationCharge(place, fee, schedule).precioUnitario : 0;
}

/** Resolves current charges; saved reservations retain the resulting amounts and labels. */
export function calculateRentalCharges(configuration: RentalConfiguration, tariff: RentalTariff, days: number, selection: {
  cargos: readonly RentalFee[]; extras?: readonly RentalExtraSelection[];
  lugarRetiroId?: string | null; lugarDevolucionId?: string | null;
  horarioRetiro?: RentalLocationSchedule; horarioDevolucion?: RentalLocationSchedule;
  useDurationRates?: boolean;
  seguroId?: string | null;
}, _uf?: RentalUfSnapshot | null): { cargos: Partial<Record<RentalFee, number>>; cargoNombres: Partial<Record<RentalFee, string>>; cargosDetalle: RentalAdditionalCharge[]; adicionales: RentalAdditionalCharge[]; total: number; seguro?: RentalInsuranceSnapshot } {
  if (!Number.isInteger(days) || days < 1) throw new Error('Revisa la duración del arriendo');
  const concepts = new Map(configuration.conceptos.map((entry) => [entry.id, entry]));
  const locationCharge = (fee: 'entrega' | 'devolucion', id?: string | null, schedule?: RentalLocationSchedule) => {
    if (!id) return undefined;
    const place = configuration.lugares.find((entry) => entry.id === id && entry.activo);
    if (!place) throw new Error('El lugar seleccionado ya no está disponible');
    return resolveRentalLocationCharge(place, fee, schedule, tariff.incluidos?.includes(fee));
  };
  const pickup = locationCharge('entrega', selection.lugarRetiroId, selection.horarioRetiro);
  const dropoff = locationCharge('devolucion', selection.lugarDevolucionId, selection.horarioDevolucion);
  const resolve = (id: string, cantidad: number): RentalAdditionalCharge => {
    const concept = concepts.get(id);
    if (!concept?.activo) throw new Error('Cambió un cargo seleccionado. Revisa los servicios de la reserva');
    const location = id === 'entrega' ? pickup : id === 'devolucion' ? dropoff : undefined;
    const tariffIncluded = tariff.incluidos?.includes(id) ?? false;
    const included = location?.incluido ?? tariffIncluded;
    const legacy = RENTAL_FEES.find((fee) => fee === id);
    const reference = location?.precioUnitario ?? tariff.conceptos?.[id] ?? (legacy ? tariff[legacy] : concept.precio);
    const unitPrice = included ? 0 : reference;
    const total = unitPrice * (concept.cobro === 'diario' ? days : 1) * cantidad;
    if (!Number.isSafeInteger(total) || total > 999_999_999) throw new Error('El importe de los cargos supera el máximo permitido');
    return { conceptoId: id, nombre: concept.nombre, categoria: concept.categoria, cobro: concept.cobro, cantidad, precioUnitario: unitPrice, total,
      ...(included ? { incluido: true, precioReferencia: reference } : {}),
      ...(location?.incluidoHorarioNormal === undefined ? {} : { incluido: false, incluidoHorarioNormal: location.incluidoHorarioNormal }) };
  };
  const cargos: Partial<Record<RentalFee, number>> = {};
  const cargoNombres: Partial<Record<RentalFee, string>> = {};
  const cargosDetalle: RentalAdditionalCharge[] = [];
  const insuranceId = selection.seguroId ?? tariff.seguroIncluidoId ?? null;
  let seguro: RentalInsuranceSnapshot | undefined;
  if (insuranceId) {
    const insurance = configuration.seguros.find((entry) => entry.id === insuranceId && entry.activo);
    if (!insurance || !rentalInsuranceApplies(insurance, tariff.categoriaRentacar)) throw new Error('El seguro seleccionado ya no está disponible para esta categoría');
    if (selection.cargos.includes('seguro')) throw new Error('Selecciona un solo tipo de seguro');
    const included = insurance.id === tariff.seguroIncluidoId;
    const price = tariff.categoriaRentacar ? insurance.preciosPorCategoria?.[tariff.categoriaRentacar] ?? insurance.precio : insurance.precio;
    const total = included ? 0 : price * (insurance.cobro === 'diario' ? days : 1);
    if (!Number.isSafeInteger(total) || total > 999_999_999) throw new Error('El importe del seguro supera el máximo permitido');
    seguro = { id: insurance.id, nombre: insurance.nombre, descripcion: insurance.descripcion, cobro: insurance.cobro,
      precioUnitario: price, total, incluido: included, ...(insurance.deducible ? { deducible: insurance.deducible } : {}) };
    cargos.seguro = total; cargoNombres.seguro = insurance.nombre;
  } else if (tariff.seguroObligatorio) throw new Error('Selecciona el tipo de seguro obligatorio');
  const selectedFees = new Set(selection.cargos);
  if (pickup?.precioUnitario) selectedFees.add('entrega');
  if (dropoff?.precioUnitario) selectedFees.add('devolucion');
  const selectedExtras = [...(selection.extras ?? [])];
  for (const id of tariff.incluidos ?? []) {
    if (id === 'seguro' && configuration.seguros.length) continue;
    const fee = RENTAL_FEES.find((entry) => entry === id);
    if (fee) selectedFees.add(fee);
    else if (!selectedExtras.some((entry) => entry.conceptoId === id)) selectedExtras.push({ conceptoId: id, cantidad: 1 });
  }
  for (const fee of selectedFees) {
    if (fee === 'seguro' && configuration.seguros.length) throw new Error('Selecciona el tipo de seguro');
    const resolved = resolve(fee, 1);
    cargosDetalle.push(resolved);
    cargos[fee] = resolved.total; cargoNombres[fee] = resolved.nombre;
  }
  const seen = new Set<string>(selectedFees);
  const adicionales = selectedExtras.map((entry) => {
    if (configuration.seguros.length && concepts.get(entry.conceptoId)?.categoria === 'seguro') throw new Error('Selecciona un solo tipo de seguro desde el desplegable');
    if (seen.has(entry.conceptoId) || RENTAL_FEES.some((fee) => fee === entry.conceptoId))
      throw new Error('No repitas cargos de la reserva');
    seen.add(entry.conceptoId);
    return resolve(entry.conceptoId, entry.cantidad);
  });
  const total = Object.values(cargos).reduce((sum, value) => sum + (value ?? 0), 0) + adicionales.reduce((sum, entry) => sum + entry.total, 0);
  if (!Number.isSafeInteger(total) || total > 999_999_999) throw new Error('El importe de los cargos supera el máximo permitido');
  return { cargos, cargoNombres, cargosDetalle, adicionales, total, ...(seguro ? { seguro } : {}) };
}
