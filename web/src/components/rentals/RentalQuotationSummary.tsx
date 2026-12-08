import { RENTAL_FEES, RENTAL_FEE_LABELS } from '@unithor/shared';

import { formatRentalDate } from '../../hooks/useRentals';
import { formatClp } from '../../lib/formatters';

import type { RentalBookingDetails, RentalFee, RentalQuotation } from '@unithor/shared';

export function RentalQuotationBudget({ detail, title = 'Presupuesto', modes }: {
  detail: RentalBookingDetails;
  title?: string;
  modes?: Partial<Record<RentalFee, 'unico' | 'diario'>>;
}) {
  return <section className="rental-quote-budget" aria-label={title}>
    <h3>{title}</h3>
    <dl>
      <div><dt>Arriendo · {formatClp(detail.precioDiario)} × {detail.dias} {detail.dias === 1 ? 'día' : 'días'}</dt>
        <dd>{formatClp(detail.precioDiario * detail.dias)}</dd></div>
      {RENTAL_FEES.filter((fee) => detail.cargos[fee] !== undefined).map((fee) => <div key={fee}>
        <dt>{detail.cargoNombres?.[fee] ?? RENTAL_FEE_LABELS[fee]}
          {modes?.[fee] && <small>{modes[fee] === 'diario' ? `Diario · ${detail.dias} días` : 'Cobro único'}</small>}</dt>
        <dd>{formatClp(detail.cargos[fee] ?? 0)}</dd>
      </div>)}
      {detail.adicionales?.map((extra) => <div key={extra.conceptoId}>
        <dt>{extra.nombre}<small>{formatClp(extra.precioUnitario)} × {extra.cantidad}
          {extra.cobro === 'diario' ? ` × ${detail.dias} días · Diario` : ' · Cobro único'}</small></dt>
        <dd>{formatClp(extra.total)}</dd>
      </div>)}
      <div className="rental-quote-total"><dt>Total</dt><dd>{formatClp(detail.total)}</dd></div>
    </dl>
  </section>;
}

export function RentalQuotationSummary({ quote }: { quote: RentalQuotation }) {
  const detail = quote.detalle;
  return <div className="rental-quote-summary">
    <dl className="rental-quote-facts">
      <div><dt>Vehículo</dt><dd>{detail.patente} · {detail.vehiculo}</dd>
        <dd className="rental-quote-muted">{detail.tipoVehiculo}{detail.tamano ? ` · ${detail.tamano}` : ''}</dd>
        <dd className="rental-quote-muted">{detail.tarifaNombre ? `Tarifa: ${detail.tarifaNombre}` : 'Precio propio del vehículo'}</dd></div>
      <div><dt>Cliente</dt><dd>{detail.nombre}</dd><dd>{detail.email}</dd>
        {detail.telefono && <dd>{detail.telefono}</dd>}{detail.rut && <dd>{detail.rut}</dd>}</div>
      <div><dt>Retiro · Hora de Chile</dt><dd>{formatRentalDate(quote.input.retiroAt)}</dd><dd>{detail.lugarRetiro}</dd></div>
      <div><dt>Devolución · Hora de Chile</dt><dd>{formatRentalDate(quote.input.devolucionAt)}</dd><dd>{detail.lugarDevolucion}</dd></div>
    </dl>
    <RentalQuotationBudget detail={detail} title="Presupuesto guardado" />
    {detail.notas && <p className="rental-quote-notes">{detail.notas}</p>}
  </div>;
}
