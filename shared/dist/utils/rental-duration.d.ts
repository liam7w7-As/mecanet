/** UF snapshot frozen with each quotation, reservation or signed contract. */
export interface RentalUfSnapshot {
    /** Chilean civil date (YYYY-MM-DD) used to look up the UF. */
    fecha: string;
    /** Pesos per UF, with the two decimals published by the source. */
    valor: number;
    fuente?: string;
}
export interface RentalRentBreakdown {
    meses: number;
    semanas: number;
    dias: number;
    precioDiario: number;
    precioSemanal: number | null;
    precioMensualUF: number | null;
    uf: RentalUfSnapshot | null;
    subtotal: number;
}
/**
 * New rentals use daily pricing. Optional duration prices remain readable in
 * historical snapshots, but never reduce a new rental automatically.
 */
export declare function calculateRentalRent(input: {
    days: number;
    dailyPrice: number;
    weeklyPrice?: number | null;
    monthlyUf?: number | null;
    uf?: RentalUfSnapshot | null;
    useBlocks?: boolean;
}): RentalRentBreakdown;
/** Formats the stored UF amount without losing the configured decimals. */
export declare function formatRentalUfAmount(value: number): string;
export declare function describeRentalBlocks(rent: RentalRentBreakdown): string;
