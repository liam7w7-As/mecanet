import { RENTAL_FEES, rentalTariffSchema } from '../schemas/rental.schema.js';
import {
  rentalVehicleRateAssignmentSchema,
} from '../schemas/rental-configuration.schema.js';

import type {
  RentalConfiguration, RentalRateCard, RentalVehicleRateAssignment,
} from '../schemas/rental-configuration.schema.js';
import type { RentalTariff, RentalVehicleSize } from '../schemas/rental.schema.js';

export interface RentalRateGroup {
  tipoVehiculo: string;
  tamano: RentalVehicleSize | null;
}

const normalizeGroup = (value: string): string =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase('es');

/** True when the card's type/size criteria include this vehicle group. */
export function rentalRateCardApplies(card: RentalRateCard, group: RentalRateGroup): boolean {
  return (!card.tipoVehiculo || normalizeGroup(card.tipoVehiculo) === normalizeGroup(group.tipoVehiculo))
    && (!card.tamano || card.tamano === group.tamano);
}

const rateCardScore = (card: RentalRateCard): number =>
  (card.tipoVehiculo ? 2 : 0) + (card.tamano ? 1 : 0);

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
  configuration: RentalConfiguration | null, stored: unknown,
): RentalTariff | null {
  const assignment = rentalVehicleRateAssignmentSchema.safeParse(stored);
  if (assignment.success) {
    if (!configuration) return null;
    const data = assignment.data;
    const card = data.tarifaId
      ? configuration.tarifas.find((entry) => entry.id === data.tarifaId) ?? null
      : findRentalRateCard(configuration.tarifas, data);
    if (!card && data.precioDiario === null) return null;
    const prices = { ...(card?.conceptos ?? {}), ...data.conceptos };
    const fixed = Object.fromEntries(RENTAL_FEES.map((fee) => [fee, prices[fee] ?? catalogPrice(configuration, fee)]));
    return {
      tipoVehiculo: data.tipoVehiculo,
      tamano: data.tamano,
      precioDiario: data.precioDiario ?? card!.precioDiario,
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
  };
}

export const rentalRateGroupLabel = (card: Pick<RentalRateCard, 'tipoVehiculo' | 'tamano'>): string =>
  [card.tipoVehiculo || 'Cualquier tipo', card.tamano ?? 'Cualquier tamaño'].join(' · ');
