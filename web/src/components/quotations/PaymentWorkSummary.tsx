import { CheckCircle2, Clock3, PackageCheck, Wrench } from 'lucide-react';

import { formatClp } from '../../lib/formatters';

import type { Quotation, QuotationItem, QuotationPaymentSummary } from '../../types/entities';

interface Props {
  quotation: Quotation;
  summary: QuotationPaymentSummary;
  pendingAmount: number;
}

const WorkLine = ({ item, completed }: { item: QuotationItem; completed: boolean }) => (
  <li>
    {item.tipoLinea === 'parte' ? <PackageCheck aria-hidden="true" /> : <Wrench aria-hidden="true" />}
    <div>
      <strong>{item.descripcion}</strong>
      <p>
        {item.cantidad} × {formatClp(item.precioUnitario, 2)} ·{' '}
        {completed
          ? item.tipoLinea === 'parte' ? 'Utilizado' : 'Terminado'
          : item.estadoOperativo === 'en_proceso' ? 'En proceso' : 'Pendiente'}
      </p>
    </div>
    <span>{formatClp(item.subtotal, 2)} neto</span>
  </li>
);

export const PaymentWorkSummary = ({ quotation, summary, pendingAmount }: Props) => {
  const items = quotation.items ?? [];
  const completed = items.filter((item) => item.estadoOperativo === 'completado');
  const pending = items.filter(
    (item) => item.estadoOperativo === 'pendiente' || item.estadoOperativo === 'en_proceso',
  );
  const completedValue = completed.reduce((total, item) => total + Number(item.subtotal), 0);

  return (
    <section className="quote-work" aria-label="Resumen de trabajos y cobros">
      <div>
        <p>Cliente</p>
        <strong>{quotation.client?.nombre ?? 'Sin cliente asignado'}</strong>
        {quotation.vehicle
          ? <p>{[quotation.vehicle.patente, quotation.vehicle.marca, quotation.vehicle.modelo].filter(Boolean).join(' · ')}</p>
          : quotation.dpVehicleRef && <p>{quotation.dpVehicleRef}</p>}
        <p>{quotation.workOrder?.codigo ?? 'Cotización sin OT'}</p>
      </div>
      <dl>
        <div>
          <dt>Total cotizado</dt>
          <dd data-testid="payment-quotation-total">{formatClp(summary.total, 2)}<small>IVA (19%) incluido</small></dd>
        </div>
        <div>
          <dt>Pagos confirmados</dt>
          <dd data-testid="payment-confirmed">{formatClp(summary.pagado, 2)}</dd>
        </div>
        {pendingAmount > 0 && (
          <div>
            <dt>Abonos en verificación</dt>
            <dd>{formatClp(pendingAmount, 2)}</dd>
          </div>
        )}
      </dl>
      <div>
        <h3><CheckCircle2 aria-hidden="true" />Trabajos completados <span>{completed.length}</span></h3>
        {completed.length > 0 ? (
          <>
            <ul aria-label="Trabajos completados">
              {completed.map((item) => <WorkLine key={item.id} item={item} completed />)}
            </ul>
            <dl>
              <div>
                <dt>Valor neto de trabajos completados<small>Antes del descuento general y del IVA</small></dt>
                <dd data-testid="payment-completed-total">{formatClp(completedValue, 2)}</dd>
              </div>
            </dl>
          </>
        ) : <p>Aún no hay trabajos marcados como terminados.</p>}
      </div>
      {pending.length > 0 && (
        <details>
          <summary><Clock3 aria-hidden="true" />Trabajos pendientes ({pending.length})</summary>
          <ul aria-label="Trabajos pendientes">
            {pending.map((item) => <WorkLine key={item.id} item={item} completed={false} />)}
          </ul>
        </details>
      )}
    </section>
  );
};

export default PaymentWorkSummary;
