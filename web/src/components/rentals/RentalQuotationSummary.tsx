import { describeRentalBlocks, formatRentalUfAmount, getQuotationTaxBreakdown, RENTAL_FEES, RENTAL_FEE_LABELS } from '@unithor/shared';

import RentalReferenceImages from './RentalReferenceImages';
import { formatRentalDate, rentalTimeLabel } from '../../hooks/useRentals';
import { formatClp } from '../../lib/formatters';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';

import type { RentalBookingDetails, RentalFee, RentalQuotation } from '@unithor/shared';

export function RentalQuotationBudget({ detail, title = 'Presupuesto', modes }: {
  detail: RentalBookingDetails;
  title?: string;
  modes?: Partial<Record<RentalFee, 'unico' | 'diario'>>;
}) {
  const tax = getQuotationTaxBreakdown(detail.total);
  return <section className="rental-quote-budget" aria-label={title}>
    <h3>{title}</h3>
    <dl>
      <div><dt>Arriendo · {detail.renta ? describeRentalBlocks(detail.renta) : `${formatClp(detail.precioDiario)} × ${detail.dias} ${detail.dias === 1 ? 'día' : 'días'}`}</dt>
        <dd>{formatClp(detail.renta?.subtotal ?? detail.precioDiario * detail.dias)}</dd></div>
      {detail.descuento && detail.descuento.monto > 0 && <div>
        <dt>Descuento del arriendo{detail.descuento.tipo === 'porcentaje' ? ` · ${detail.descuento.valor}%` : ''}</dt>
        <dd>−{formatClp(detail.descuento.monto)}</dd>
      </div>}
      {detail.uf && <div><dt>UF de referencia · {detail.uf.fecha}
        <small>Se actualiza al reservar y se fija con la UF de la entrega.</small></dt>
        <dd>${formatRentalUfAmount(detail.uf.valor)}</dd></div>}
      {RENTAL_FEES.filter((fee) => detail.cargos[fee] !== undefined && !(fee === 'seguro' && detail.seguro)).map((fee) => <div key={fee}>
        <dt>{detail.cargoNombres?.[fee] ?? RENTAL_FEE_LABELS[fee]}
          {modes?.[fee] && <small>{modes[fee] === 'diario' ? `Diario · ${detail.dias} días` : 'Cobro único'}</small>}</dt>
        <dd>{formatClp(detail.cargos[fee] ?? 0)}</dd>
      </div>)}
      {detail.seguro && <div>
        <dt>{detail.seguro.nombre}
          <small>{detail.seguro.incluido ? 'Incluido en la tarifa' : `${formatClp(detail.seguro.precioUnitario)}${detail.seguro.cobro === 'diario'
            ? ` × ${detail.dias} días · Diario` : ' · Cobro único'}`}</small>
          {detail.seguro.descripcion && <small className="whitespace-pre-line break-words">{detail.seguro.descripcion}</small>}
          {detail.seguro.deducible && <small className="break-words">Deducible: {detail.seguro.deducible}</small>}
        </dt>
        <dd>{formatClp(detail.seguro.total)}</dd>
      </div>}
      {detail.adicionales?.map((extra) => <div key={extra.conceptoId}>
        <dt>{extra.nombre}<small>{extra.renta ? `${extra.cantidad} × (${describeRentalBlocks(extra.renta)})`
          : `${formatClp(extra.precioUnitario)} × ${extra.cantidad}${extra.cobro === 'diario' ? ` × ${detail.dias} días · Diario` : ' · Cobro único'}`}</small></dt>
        <dd>{formatClp(extra.total)}</dd>
      </div>)}
      <div><dt>Neto</dt><dd>{formatClp(tax.neto)}</dd></div>
      <div><dt>IVA</dt><dd>{formatClp(tax.iva)}</dd></div>
      <div className="rental-quote-total"><dt>Total</dt><dd>{formatClp(tax.total)}</dd></div>
    </dl>
  </section>;
}

export function RentalQuotationSummary({ quote }: { quote: RentalQuotation }) {
  const detail = quote.detalle;
  const actor = useAuthStore((state) => state.user);
  const canRead = Boolean(actor && hasUserPermission(actor, 'rent_a_car', 'read'));
  const referenceImages = detail.imagenesReferenciales ?? [];
  return <div className="rental-quote-summary">
    <dl className="rental-quote-facts">
      <div><dt>Vehículo</dt><dd>{detail.patente} · {detail.vehiculo}</dd>
        <dd className="rental-quote-muted">{detail.tipoVehiculo}{detail.tamano ? ` · ${detail.tamano}` : ''}</dd>
        {detail.categoriaRentacarNombre && <dd className="rental-quote-muted">Categoría: {detail.categoriaRentacarNombre}</dd>}
        <dd className="rental-quote-muted">{detail.tarifaNombre ? `Tarifa: ${detail.tarifaNombre}` : 'Precio propio del vehículo'}</dd></div>
      <div><dt>Cliente</dt><dd>{detail.nombre}</dd><dd>{detail.email}</dd>
        {detail.telefono && <dd>{detail.telefono}</dd>}{detail.rut && <dd>{detail.rut}</dd>}</div>
      <div><dt>Retiro · {rentalTimeLabel}</dt><dd>{formatRentalDate(quote.input.retiroAt)}</dd><dd>{detail.lugarRetiro}</dd></div>
      <div><dt>Devolución · {rentalTimeLabel}</dt><dd>{formatRentalDate(quote.input.devolucionAt)}</dd><dd>{detail.lugarDevolucion}</dd></div>
    </dl>
    {canRead && <RentalReferenceImages images={referenceImages} />}
    <RentalQuotationBudget detail={detail} title="Presupuesto guardado" />
    {detail.notas && <p className="rental-quote-notes">{detail.notas}</p>}
  </div>;
}
