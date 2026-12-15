import type { RentalConfiguration, RentalRateCard, RentalVehicleRateAssignment, RentalVehicleCategory } from '../schemas/rental-configuration.schema.js';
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
/** Category base/factor is resolved once. Duration tiers apply to the whole rental, with no overlapping brackets. */
export declare function getRentalDailyPrice(tariff: RentalTariff, days: number): number;
export declare function rentalNeedsUf(configuration: RentalConfiguration | undefined, tariff: RentalTariff | undefined, days: number, dailyPrice: number, extras: readonly {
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
