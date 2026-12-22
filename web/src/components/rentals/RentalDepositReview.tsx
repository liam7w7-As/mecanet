import { getRentalPayableAmount, rentalDepositDecisionSchema } from '@unithor/shared';
import { FileText } from 'lucide-react';
import { useState } from 'react';

import RentalDepositReceiptDialog from './RentalDepositReceiptDialog';
import { RentalPagination, RentalStatusBadge } from './RentalListControls';
import { formatRentalDate, rentalTimeLabel, reviewRentalDeposit, useRentalDeposits, useRentalMutation } from '../../hooks/useRentals';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp } from '../../lib/formatters';
import { notifySuccess } from '../../stores/toast.store';
import FormDialog from '../common/FormDialog';

import type { RentalDepositView, RentalReservation } from '@unithor/shared';
import type { FormEvent } from 'react';

const views = [
  { value: 'pending', label: 'Por verificar' },
  { value: 'history', label: 'Revisados' },
  { value: 'surcharges', label: 'Recargos' },
] as const;

export default function RentalDepositReview({ canReview }: { canReview: boolean }) {
  const [page, setPage] = useState(1);
  const [view, setView] = useState<RentalDepositView>('pending');
  const query = useRentalDeposits(page, view);
  const [review, setReview] = useState<{ booking: RentalReservation; decision: 'confirmar' | 'rechazar' } | null>(null);
  const [receipt, setReceipt] = useState<RentalReservation | null>(null);
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  const mutation = useRentalMutation(reviewRentalDeposit);
  const open = (booking: RentalReservation, decision: 'confirmar' | 'rechazar') => {
    setMotivo('');
    setError('');
    setReview({ booking, decision });
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!review || !canReview) return;
    const data = rentalDepositDecisionSchema.safeParse({ decision: review.decision, motivo });
    if (!data.success) { setError('Indica el motivo del rechazo.'); return; }
    setError('');
    try {
      const reservation = await mutation.mutateAsync({ id: review.booking.id, decision: data.data });
      notifySuccess(review.decision === 'rechazar' ? 'Depósito rechazado.' :
        reservation.estado === 'vencido' ? 'Depósito confirmado. La reserva está vencida.' : 'Depósito confirmado. Reserva activa.');
      setReview(null);
    } catch (cause) {
      setError(getApiErrorMessage(cause, 'No se pudo revisar el depósito.'));
    }
  };
  return (
    <section className="fin-pay-list" aria-label="Movimientos de Rent a Car">
      <div className="fin-pay-filters">
        <div className="fin-pay-options" role="group" aria-label="Mostrar movimientos de Rent a Car">
          {views.map(({ value, label }) => (
            <button
              type="button"
              key={value}
              aria-current={view === value ? 'page' : undefined}
              onClick={() => { setPage(1); setView(value); }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="fin-pay-time">
          <h2>{view === 'surcharges' ? 'Recargos de Rent a Car' : 'Depósitos de Rent a Car'}</h2>
          <span>{rentalTimeLabel}</span>
        </div>
      </div>
      <div className="fin-pay-box" aria-busy={query.isFetching}>
        {query.isPending ? (
          <p role="status" className="fin-pay-message">
            Cargando {view === 'surcharges' ? 'recargos' : 'depósitos'}…
          </p>
        ) : query.isError ? (
          <div role="alert" className="fin-pay-message">
            {getApiErrorMessage(query.error, 'No se pudo cargar la lista de Rent a Car.')}
            <button type="button" onClick={() => void query.refetch()}>Reintentar</button>
          </div>
        ) : (
          <>
            <div className="fin-pay-scroll" role="region" aria-label="Tabla de Rent a Car" tabIndex={0}>
              <table>
                <thead>
                  <tr>
                    <th scope="col">Referencia</th>
                    <th scope="col">Concepto</th>
                    <th scope="col">Fecha</th>
                    {view === 'surcharges' ? (
                      <>
                        <th scope="col">Recargo</th>
                        <th scope="col">Total final</th>
                      </>
                    ) : (
                      <>
                        <th scope="col">Estado</th>
                        <th scope="col">Monto</th>
                        <th scope="col"><span className="sr-only">Acciones</span></th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {query.data.items.map((booking) => {
                    const closure = view === 'surcharges' ? booking.cierreDevolucion : null;
                    const { detalle, deposito } = booking;
                    const receiptButton = booking.depositoTieneComprobante && (
                      <button
                        type="button"
                        className="fin-pay-receipt is-compact"
                        title="Ver comprobante"
                        aria-label="Ver comprobante"
                        onClick={() => setReceipt(booking)}
                      >
                        <FileText aria-hidden="true" />
                      </button>
                    );
                    return (
                      <tr key={booking.id}>
                        <td>
                          {view === 'surcharges' ? booking.codigo : deposito?.referencia || 'Sin referencia'}
                          {view !== 'surcharges' && deposito?.banco && <small>{deposito.banco}</small>}
                        </td>
                        <td>
                          {view !== 'surcharges' && <>{booking.codigo} · </>}{detalle.patente}
                          <small>{detalle.nombre}</small>
                        </td>
                        <td>
                          {view === 'surcharges' && booking.devueltoAt
                            ? `Devolución ${formatRentalDate(booking.devueltoAt)}`
                            : `Retiro ${formatRentalDate(booking.retiroAt)}`}
                        </td>
                        {view === 'surcharges' ? (
                          closure ? (
                            <>
                              <td>
                                Recargo de {closure.horasCobradas} h · {formatClp(
                                  getRentalPayableAmount(detalle, detalle.total + closure.recargo) -
                                  getRentalPayableAmount(detalle, detalle.total),
                                )}
                                {closure.exoneracion && (
                                  <small>Exonerado por Administración · {formatClp(closure.exoneracion.monto)}</small>
                                )}
                              </td>
                              <td className="fin-pay-money">
                                {formatClp(getRentalPayableAmount(
                                  detalle, detalle.total + closure.recargo - (closure.exoneracion?.monto ?? 0),
                                ))}
                              </td>
                            </>
                          ) : (
                            <td colSpan={2}>
                              Sin datos de devolución
                              {deposito && (
                                <small>Depósito {formatClp(deposito.monto)} · {deposito.banco} · {deposito.referencia}</small>
                              )}
                              {receiptButton}
                            </td>
                          )
                        ) : (
                          <>
                            <td>
                              {view === 'history' && booking.depositoConfirmadoAt ? (
                                <RentalStatusBadge state={booking.estado} />
                              ) : (
                                <span className="fin-pay-badge">{view === 'history' ? 'Rechazado' : 'Pendiente'}</span>
                              )}
                              {view === 'history' && booking.depositoRechazado && <small>{booking.depositoRechazado}</small>}
                            </td>
                            <td className="fin-pay-money">{formatClp(deposito?.monto ?? 0)}</td>
                            <td>
                              <div className="fin-pay-actions">
                                {view === 'pending' && canReview && (
                                  <>
                                    <button type="button" aria-label="Confirmar depósito" onClick={() => open(booking, 'confirmar')}>
                                      Confirmar
                                    </button>
                                    <button type="button" onClick={() => open(booking, 'rechazar')}>Rechazar</button>
                                  </>
                                )}
                                {receiptButton}
                              </div>
                            </td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {!query.data.items.length && (
              <p className="fin-pay-message">
                {view === 'pending' ? 'No hay depósitos por verificar' :
                  view === 'history' ? 'Aún no hay depósitos revisados' : 'Aún no hay recargos registrados'}
              </p>
            )}
            <div className="fin-pay-count">
              <RentalPagination page={page} total={query.data.total} pageSize={query.data.pageSize} onPage={setPage} />
            </div>
          </>
        )}
      </div>
      {review && canReview && !receipt && (
        <FormDialog id="rental-finance-review" title={review.decision === 'confirmar' ? 'Confirmar depósito' : 'Rechazar depósito'}
          code={review.booking.codigo} context={review.booking.detalle.patente} headerVariant="plain"
          className="fin-pay-dialog" headerIcon={<FileText aria-hidden="true" />}
          submitLabel={review.decision === 'confirmar' ? 'Confirmar depósito' : 'Rechazar depósito'} dirty={Boolean(motivo)}
          pending={mutation.isPending} onClose={() => setReview(null)} onSubmit={submit} scrollBody>
          <div className="fin-pay-review">
            <p className="fin-pay-amount">{review.booking.detalle.nombre} · {formatClp(review.booking.deposito?.monto ?? 0)}</p>
            <p>{review.booking.deposito?.banco} · {review.booking.deposito?.referencia}</p>
            {review.booking.depositoTieneComprobante && <button type="button" onClick={() => setReceipt(review.booking)}
              className="fin-pay-receipt"><FileText aria-hidden="true" /> Ver comprobante</button>}
            {review.decision === 'confirmar' ? <p className="text-brand-muted">Confirma cuando hayas verificado la transferencia.</p> :
              <label className="fin-pay-field">Motivo del rechazo
                <textarea rows={2} required maxLength={300}
                  value={motivo} onChange={(event) => setMotivo(event.target.value)} />
              </label>}
            {error && <p role="alert" className="fin-pay-message">{error}</p>}
          </div>
        </FormDialog>
      )}
      {receipt && <RentalDepositReceiptDialog booking={receipt} onClose={() => setReceipt(null)} />}
    </section>
  );
}
