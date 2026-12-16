import { describeRentalBlocks, RENTAL_FEES, RENTAL_FEE_LABELS } from '@unithor/shared';

import type { RentalPdfDocument } from './rental-pdf-document.js';
import type { RentalBookingDetails, RentalRentBreakdown } from '@unithor/shared';

const money = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP' });
type PriceLine = { concept: string; days?: number; dailyPrice?: number; subtotal: number };
type Schedules = Pick<RentalBookingDetails, 'horarioRetiro' | 'horarioDevolucion'>;

/** Display the applied snapshot amount; detail.total already includes this discount. */
export function rentalPdfDiscount(detail: RentalBookingDetails): { label: string; amount: number } | undefined {
  const discount = detail.descuento;
  if (!discount || !(discount.monto > 0)) return undefined;
  return {
    label: `Descuento de arriendo${discount.tipo === 'porcentaje' ? ` (${discount.valor.toLocaleString('es-CL')}%)` : ''}`,
    amount: -discount.monto,
  };
}

function priceLines(concept: string, quantity: number, days: number | undefined, unitPrice: number,
  subtotal: number, rent?: RentalRentBreakdown): PriceLine[] {
  const label = quantity > 1 ? `${concept} (${quantity} unidades)` : concept;
  if (!rent?.meses && !rent?.semanas) {
    return [{ concept: label, days, dailyPrice: days === undefined ? undefined : unitPrice * quantity, subtotal }];
  }
  const dailySubtotal = rent.dias * rent.precioDiario * quantity;
  return [
    { concept: `${label} · ${describeRentalBlocks({ ...rent, dias: 0 })}`,
      days: rent.meses * 30 + rent.semanas * 7, subtotal: subtotal - dailySubtotal },
    ...(rent.dias ? [{ concept: `${label} · días adicionales`, days: rent.dias,
      dailyPrice: rent.precioDiario * quantity, subtotal: dailySubtotal }] : []),
  ];
}

/** Presentation of frozen amounts only; never resolves or changes contract prices. */
export function rentalPdfPrices(pdf: RentalPdfDocument, detail: RentalBookingDetails, title: string, fallback: Schedules = {}): void {
  const discount = rentalPdfDiscount(detail);
  const charges = RENTAL_FEES.flatMap((fee) => {
    const subtotal = detail.cargos[fee];
    if (subtotal === undefined) return [];
    const charge = fee === 'seguro' && detail.seguro ? detail.seguro
      : detail.cargosDetalle?.find(({ conceptoId }) => conceptoId === fee);
    const schedule = fee === 'entrega' ? detail.horarioRetiro ?? fallback.horarioRetiro
      : fee === 'devolucion' ? detail.horarioDevolucion ?? fallback.horarioDevolucion : undefined;
    const name = charge?.nombre ?? detail.cargoNombres?.[fee] ?? RENTAL_FEE_LABELS[fee];
    const concept = schedule === 'fueraHorario' ? `${name} · fuera de horario`
      : schedule === 'feriado' ? `${name} · feriado` : name;
    return priceLines(concept, 1, charge?.cobro === 'diario' ? detail.dias : undefined,
      charge?.incluido ? 0 : charge?.precioUnitario ?? subtotal, subtotal);
  });
  const lines: PriceLine[] = [
    ...priceLines('Arriendo del vehículo', 1, detail.dias, detail.precioDiario,
      detail.renta?.subtotal ?? detail.precioDiario * detail.dias, detail.renta),
    ...charges,
    ...(detail.adicionales ?? []).flatMap((charge) => priceLines(charge.nombre, charge.cantidad,
      charge.cobro === 'diario' ? detail.dias : undefined, charge.precioUnitario, charge.total, charge.renta)),
    ...(discount ? [{ concept: discount.label, subtotal: discount.amount }] : []),
  ];
  pdf.section(title);
  pdf.table([
    { key: 'index', header: 'N.º', width: 30, align: 'center' },
    { key: 'concept', header: 'Concepto', width: 265 },
    { key: 'days', header: 'Días', width: 40, align: 'center' },
    { key: 'dailyPrice', header: 'Precio por día', width: 85, align: 'right' },
    { key: 'subtotal', header: 'Subtotal', width: 95, align: 'right' },
  ], lines.map(({ concept, days, dailyPrice, subtotal }, index) => ({
    index: index + 1, concept, days, dailyPrice: dailyPrice === undefined ? undefined : money.format(dailyPrice),
    subtotal: money.format(subtotal),
  })));
}
