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
const MAX_UF_AMOUNT = 99_999.99;
const MAX_UF_VALUE = 1_000_000;

const validAmount = (value: number): boolean =>
  Number.isSafeInteger(value) && value >= 0 && value <= MAX_AMOUNT;

const validUfAmount = (value: number): boolean =>
  Number.isFinite(value) && value >= 0 && value <= MAX_UF_AMOUNT
  && Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;

const validUfValue = (value: number): boolean =>
  Number.isFinite(value) && value > 0 && value < MAX_UF_VALUE;

/**
 * Charges complete 30-day months in UF, then complete weeks and finally days.
 * A manual daily override bypasses the blocks so an operator can keep a custom price.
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
  const weeklyPrice = input.weeklyPrice ?? null;
  const useBlocks = input.useBlocks !== false;
  const monthlyUf = useBlocks ? input.monthlyUf ?? null : null;
  if (weeklyPrice !== null && !validAmount(weeklyPrice)) throw new Error('Revisa el precio semanal del arriendo');
  if (monthlyUf !== null && !validUfAmount(monthlyUf)) throw new Error('Revisa el precio mensual en UF');
  const uf = input.uf ?? null;
  if (uf && !validUfValue(uf.valor)) throw new Error('El valor de la UF no es válido');

  const monthlyActive = useBlocks && Boolean(monthlyUf && monthlyUf > 0);
  const weeklyActive = useBlocks && Boolean(weeklyPrice && weeklyPrice > 0);
  const meses = monthlyActive ? Math.floor(days / 30) : 0;
  if (meses && !uf) throw new Error('No se pudo obtener el valor de la UF para la renta mensual');
  const remainder = days - meses * 30;
  const semanas = weeklyActive ? Math.floor(remainder / 7) : 0;
  const dias = remainder - semanas * 7;
  const monthlySubtotal = monthlyActive && uf ? Math.round(meses * monthlyUf! * uf.valor) : 0;
  const subtotal = monthlySubtotal + semanas * (weeklyPrice ?? 0) + dias * dailyPrice;

  if (!validAmount(subtotal)) throw new Error('El importe de la renta supera el máximo permitido');
  return {
    meses, semanas, dias,
    precioDiario: dailyPrice,
    precioSemanal: useBlocks ? weeklyPrice : null,
    precioMensualUF: monthlyUf,
    uf: meses ? uf : null,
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
