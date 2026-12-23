import type { RentalConfiguration, RentalRateCard, RentalVehicleRateAssignment, RentalVehicleCategory } from '../schemas/rental-configuration.schema.js';
import type { RentalDiscount } from '../schemas/rental-discount.schema.js';
import type { RentalBookingDetails, RentalTariff, RentalVehicleSize } from '../schemas/rental.schema.js';
export interface RentalRateGroup {
    tipoVehiculo: string;
    tamano: RentalVehicleSize | null;
    categoriaRentacar?: string | null;
}
/** True when the card's type/size criteria include this vehicle group. */
export declare function rentalRateCardApplies(card: RentalRateCard, group: RentalRateGroup): boolean;
/** Most specific active card wins; priority and configured order break ties. */
export declare function findRentalRateCard(cards: readonly RentalRateCard[], group: RentalRateGroup): RentalRateCard | null;
/** Reads either a legacy single-vehicle tariff or the new assignment JSON. */
export declare function parseRentalVehicleRate(stored: unknown): RentalTariff | RentalVehicleRateAssignment | null;
/**
 * Resolves the effective price of a vehicle. Historical bookings keep their own
 * snapshot; this only answers what a new quotation should charge today.
 */
export declare function resolveRentalTariff(configuration: RentalConfiguration | null, stored: unknown, categoriaRentacar?: string | null): RentalTariff | null;
export declare const rentalRateGroupLabel: (card: Pick<RentalRateCard, "tipoVehiculo" | "tamano"> & Pick<Partial<RentalRateCard>, "categoriaRentacar">, categories?: readonly RentalVehicleCategory[]) => string;
/** Daily prices never change automatically with the duration. */
export declare function getRentalDailyPrice(tariff: RentalTariff, days: number): number;
/** Legacy reduced daily tiers are suggestions only, until explicitly applied by the operator. */
export declare function getRentalDiscountSuggestion(tariff: RentalTariff, days: number): RentalDiscount | null;
/** Discounts affect only the net rent, never insurance, extras or logistics. */
export declare function calculateRentalDiscount(base: number, discount?: RentalDiscount | null): number;
export declare function rentalNeedsUf(_configuration: RentalConfiguration | undefined, _tariff: RentalTariff | undefined, _days: number, _dailyPrice: number, _extras: readonly {
    conceptoId: string;
}[]): boolean;
/** Keep stored tariff lines net. The fiscal snapshot explicitly enables IVA for collection. */
export declare function withRentalTax<T extends RentalBookingDetails>(detail: T): T & {
    impuestos: {
        neto: number;
        iva: number;
        total: number;
    };
};
/** Historical signed rentals without a fiscal snapshot retain their recorded amounts. */
export declare function getRentalPayableAmount(detail: Pick<RentalBookingDetails, 'impuestos'>, net: number): number;
export declare function getRentalPayableTotal(detail: Pick<RentalBookingDetails, 'impuestos' | 'total'>): number;
export declare const RENTAL_RESERVATION_DEPOSIT = 40000;
/** Estimate for a pending reservation. Finance credits only the actual, confirmed deposit. */
export declare function getRentalReservationPayment(net: number): {
    abono: number;
    saldo: number;
    neto: number;
    iva: number;
    total: number;
};
