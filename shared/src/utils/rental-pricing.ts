import { getQuotationTaxBreakdown } from './quotation-pricing.js';
import {
  rentalVehicleRateAssignmentSchema,
} from '../schemas/rental-configuration.schema.js';
import { RENTAL_FEES, rentalTariffSchema } from '../schemas/rental.schema.js';

import type {
  RentalConfiguration, RentalRateCard, RentalVehicleRateAssignment,
  RentalVehicleCategory,
} from '../schemas/rental-configuration.schema.js';
import type { RentalBookingDetails, RentalTariff, RentalVehicleSize } from '../schemas/rental.schema.js';

export interface RentalRateGroup {
  tipoVehiculo: string;
  tamano: RentalVehicleSize | null;
  categoriaRentacar?: string | null;
}

const normalizeGroup = (value: string): string =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase('es');

/** True when the card's type/size criteria include this vehicle group. */
export function rentalRateCardApplies(card: RentalRateCard, group: RentalRateGroup): boolean {
  if (card.categoriaRentacar) return card.categoriaRentacar === group.categoriaRentacar;
  return (!card.tipoVehiculo || normalizeGroup(card.tipoVehiculo) === normalizeGroup(group.tipoVehiculo))
    && (!card.tamano || card.tamano === group.tamano);
}

const rateCardScore = (card: RentalRateCard): number =>
  card.categoriaRentacar ? 4 : (card.tipoVehiculo ? 2 : 0) + (card.tamano ? 1 : 0);

/** Most specific active card wins; priority and configured order break ties. */
export function findRentalRateCard(
  cards: readonly RentalRateCard[], group: RentalRateGroup,
): RentalRateCard | null {
  const candidates = cards
    .map((card, index) => ({ card, index }))
    .filter(({ card }) => card.activa && rentalRateCardApplies(card, group));
  candidates.sort((left, right) =>
    rateCardScore(right.card) - rateCardScore(left.card)
    || right.card.prioridad - left.card.prioridad
    || left.index - right.index);
  return candidates[0]?.card ?? null;
}

/** Reads either a legacy single-vehicle tariff or the new assignment JSON. */
export function parseRentalVehicleRate(stored: unknown): RentalTariff | RentalVehicleRateAssignment | null {
  const assignment = rentalVehicleRateAssignmentSchema.safeParse(stored);
  if (assignment.success) return assignment.data;
  const legacy = rentalTariffSchema.safeParse(stored);
  return legacy.success ? legacy.data : null;
}

const catalogPrice = (configuration: RentalConfiguration, id: string): number =>
  configuration.conceptos.find((concept) => concept.id === id)?.precio ?? 0;

/**
 * Resolves the effective price of a vehicle. Historical bookings keep their own
 * snapshot; this only answers what a new quotation should charge today.
 */
export function resolveRentalTariff(
  configuration: RentalConfiguration | null, stored: unknown, categoriaRentacar?: string | null,
): RentalTariff | null {
  const category = configuration?.categorias.find((entry) => entry.id === categoriaRentacar);
  if (!stored && category) stored = {
    version: 2, tipoVehiculo: category.nombre, tamano: null, tarifaId: null, precioDiario: null, conceptos: {}, nota: '',
  };
  const assignment = rentalVehicleRateAssignmentSchema.safeParse(stored);
  if (assignment.success) {
    if (!configuration) return null;
    const data = assignment.data;
    const card = data.tarifaId
      ? configuration.tarifas.find((entry) => entry.id === data.tarifaId) ?? null
      : findRentalRateCard(configuration.tarifas, { ...data, categoriaRentacar });
    if (card?.categoriaRentacar && (card.categoriaRentacar !== categoriaRentacar || !card.activa)) return null;
    if (!card && data.precioDiario === null) return null;
    const basePrice = card?.modoPrecio === 'factor' ? Math.round((card.precioBase ?? 0) * (card.factor ?? 0)) : card?.precioDiario;
    if (data.precioDiario === null && (!basePrice || !Number.isSafeInteger(basePrice) || basePrice > 999_999_999)) return null;
    const prices = { ...(card?.conceptos ?? {}), ...data.conceptos };
    const fixed = Object.fromEntries(RENTAL_FEES.map((fee) => [fee, prices[fee] ?? catalogPrice(configuration, fee)]));
    return {
      tipoVehiculo: data.tipoVehiculo,
      tamano: data.tamano,
      precioDiario: data.precioDiario ?? basePrice!,
      ...(data.precioDiario === null && card?.precioSemanal !== undefined ? { precioSemanal: card.precioSemanal } : {}),
      ...(data.precioDiario === null && card?.precioMensualUF !== undefined ? { precioMensualUF: card.precioMensualUF } : {}),
      seguro: fixed.seguro,
      extra: fixed.extra,
      entrega: fixed.entrega,
      devolucion: fixed.devolucion,
      conceptos: prices,
      tarifaId: card?.id ?? null,
      tarifaNombre: card?.nombre ?? null,
      tarifaNota: data.nota || null,
      tarifaModo: data.tarifaId ? 'fija' : card ? 'auto' : 'propia',
      incluidos: card?.incluidos ?? [],
      esExcepcion: data.precioDiario !== null || Object.keys(data.conceptos).length > 0,
      precioDiarioExcepcion: data.precioDiario !== null,
      conceptosExcepcion: Object.keys(data.conceptos),
      ...(categoriaRentacar !== undefined ? { categoriaRentacar, categoriaRentacarNombre: category?.nombre ?? null } : {}),
      ...(card?.tramos?.length && data.precioDiario === null ? { tramos: card.tramos.map((tier) => ({ ...tier })) } : {}),
      ...(card?.modoPrecio === 'factor' && data.precioDiario === null ? { precioBase: card.precioBase, factor: card.factor } : {}),
      ...(card?.seguroIncluidoId ? { seguroIncluidoId: card.seguroIncluidoId } : {}),
      ...(card?.seguroObligatorio ? { seguroObligatorio: true } : {}),
    };
  }
  const legacy = rentalTariffSchema.safeParse(stored);
  if (!legacy.success) return null;
  return {
    ...legacy.data,
    tarifaModo: 'propia',
    tarifaNota: null,
    incluidos: legacy.data.incluidos ?? [],
    esExcepcion: false,
    precioDiarioExcepcion: false,
    conceptosExcepcion: [],
    ...(categoriaRentacar !== undefined ? { categoriaRentacar, categoriaRentacarNombre: category?.nombre ?? null } : {}),
  };
}

export const rentalRateGroupLabel = (
  card: Pick<RentalRateCard, 'tipoVehiculo' | 'tamano'> & Pick<Partial<RentalRateCard>, 'categoriaRentacar'>,
  categories: readonly RentalVehicleCategory[] = [],
): string => card.categoriaRentacar
  ? categories.find((entry) => entry.id === card.categoriaRentacar)?.nombre ?? 'Categoría asignada'
  : [card.tipoVehiculo || 'Cualquier tipo', card.tamano ?? 'Cualquier tamaño'].join(' · ');

/** Category base/factor is resolved once. Duration tiers apply to the whole rental, with no overlapping brackets. */
export function getRentalDailyPrice(tariff: RentalTariff, days: number): number {
  if (!Number.isInteger(days) || days < 1) throw new Error('Revisa la duración del arriendo');
  return tariff.tramos?.find((tier) => days >= tier.desdeDias && (tier.hastaDias === null || days <= tier.hastaDias))?.precioDiario ?? tariff.precioDiario;
}

export function rentalNeedsUf(
  configuration: RentalConfiguration | undefined, tariff: RentalTariff | undefined, days: number,
  dailyPrice: number, extras: readonly { conceptoId: string }[],
): boolean {
  if (!tariff || days < 30) return false;
  return (dailyPrice === getRentalDailyPrice(tariff, days) && Boolean(tariff.precioMensualUF))
    || extras.some(({ conceptoId }) => configuration?.conceptos.some((entry) =>
      entry.id === conceptoId && entry.activo && entry.categoria === 'extra' && entry.id !== 'extra'
      && entry.cobro === 'diario' && Boolean(entry.precioMensualUF)
      && !tariff.incluidos?.includes(entry.id) && tariff.conceptos?.[entry.id] === undefined));
}
/** Keep stored tariff lines net. The fiscal snapshot explicitly enables IVA for collection. */
export function withRentalTax<T extends RentalBookingDetails>(detail: T): T & { impuestos: { neto: number; iva: number; total: number } } {
  return { ...detail, impuestos: getQuotationTaxBreakdown(detail.total) };
}

/** Historical signed rentals without a fiscal snapshot retain their recorded amounts. */
export function getRentalPayableAmount(detail: Pick<RentalBookingDetails, 'impuestos'>, net: number): number {
  return detail.impuestos ? getQuotationTaxBreakdown(net).total : net;
}

export function getRentalPayableTotal(detail: Pick<RentalBookingDetails, 'impuestos' | 'total'>): number {
  return getRentalPayableAmount(detail, detail.total);
}
