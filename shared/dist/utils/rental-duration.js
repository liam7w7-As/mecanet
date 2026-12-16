const MAX_AMOUNT = 999_999_999;
const validAmount = (value) => Number.isSafeInteger(value) && value >= 0 && value <= MAX_AMOUNT;
/**
 * New rentals use daily pricing. Optional duration prices remain readable in
 * historical snapshots, but never reduce a new rental automatically.
 */
export function calculateRentalRent(input) {
    const { days, dailyPrice } = input;
    if (!Number.isInteger(days) || days < 1)
        throw new Error('Revisa la duración del arriendo');
    if (!validAmount(dailyPrice))
        throw new Error('Revisa el precio diario del arriendo');
    const subtotal = days * dailyPrice;
    if (!validAmount(subtotal))
        throw new Error('El importe de la renta supera el máximo permitido');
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
export function formatRentalUfAmount(value) {
    return value.toLocaleString('es-CL', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}
export function describeRentalBlocks(rent) {
    const parts = [];
    if (rent.meses)
        parts.push(`${rent.meses} ${rent.meses === 1 ? 'mes' : 'meses'} × ${formatRentalUfAmount(rent.precioMensualUF)} UF`);
    if (rent.semanas)
        parts.push(`${rent.semanas} ${rent.semanas === 1 ? 'semana' : 'semanas'}`);
    if (rent.dias)
        parts.push(`${rent.dias} ${rent.dias === 1 ? 'día' : 'días'}`);
    return parts.join(' + ');
}
