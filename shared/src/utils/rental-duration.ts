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

const MAX_AMOUNT = 999_999_999;

const validAmount = (value: number): boolean =>
  Number.isSafeInteger(value) && value >= 0 && value <= MAX_AMOUNT;

/**
 * New rentals use daily pricing. Optional duration prices remain readable in
 * historical snapshots, but never reduce a new rental automatically.
 */
export function calculateRentalRent(input: {
  days: number;
  dailyPrice: number;
  weeklyPrice?: number | null;
  monthlyUf?: number | null;
  uf?: RentalUfSnapshot | null;
  useBlocks?: boolean;
}): RentalRentBreakdown {
  const { days, dailyPrice } = input;
  if (!Number.isInteger(days) || days < 1) throw new Error('Revisa la duración del arriendo');
  if (!validAmount(dailyPrice)) throw new Error('Revisa el precio diario del arriendo');
  const subtotal = days * dailyPrice;

  if (!validAmount(subtotal)) throw new Error('El importe de la renta supera el máximo permitido');
  return {
    meses: 0, semanas: 0, dias: days,
    precioDiario: dailyPrice,
    precioSemanal: null,
    precioMensualUF: null,
    uf: null,
    subtotal,
  };
}

/** Formats the stored UF amount without losing the configured decimals. */
export function formatRentalUfAmount(value: number): string {
  return value.toLocaleString('es-CL', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export function describeRentalBlocks(rent: RentalRentBreakdown): string {
  const parts = [];
  if (rent.meses) parts.push(`${rent.meses} ${rent.meses === 1 ? 'mes' : 'meses'} × ${formatRentalUfAmount(rent.precioMensualUF!)} UF`);
  if (rent.semanas) parts.push(`${rent.semanas} ${rent.semanas === 1 ? 'semana' : 'semanas'}`);
  if (rent.dias) parts.push(`${rent.dias} ${rent.dias === 1 ? 'día' : 'días'}`);
  return parts.join(' + ');
}
