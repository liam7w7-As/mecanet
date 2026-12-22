import { getRentalPayableAmount, rentalDepositDecisionSchema } from '@unithor/shared';
import { Check, X } from 'lucide-react';
import { useState } from 'react';

import { rentalInput } from './rental-style';
import RentalDepositReceiptDialog from './RentalDepositReceiptDialog';
import { RentalPagination, RentalStatusBadge } from './RentalListControls';
import { formatRentalDate, rentalTimeLabel, reviewRentalDeposit, useRentalDeposits, useRentalMutation } from '../../hooks/useRentals';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp } from '../../lib/formatters';
import { notifySuccess } from '../../stores/toast.store';
import FormDialog from '../common/FormDialog';

import type { RentalDepositView, RentalReservation } from '@unithor/shared';
import type { FormEvent } from 'react';

import './rental-dialog.css';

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
    <section className="grid min-w-0 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-brand-primaryInk">{view === 'surcharges' ? 'Recargos de Rent a Car' : 'Depósitos de Rent a Car'}</h2>
          <p className="text-xs text-brand-muted">{rentalTimeLabel}</p>
        </div>
        <div className="insights-tabs" role="group" aria-label="Mostrar movimientos de Rent a Car">
          {([{ value: 'pending', label: 'Por verificar' }, { value: 'history', label: 'Revisados' }, { value: 'surcharges', label: 'Recargos' }] as const)
            .map(({ value, label }) => <button type="button" key={value} aria-current={view === value ? 'page' : undefined}
              onClick={() => { setPage(1); setView(value); }}>{label}</button>)}
        </div>
      </div>
      <div className="min-w-0 rounded-2xl border border-brand-line bg-white">
        {query.isPending ? <p role="status" className="p-5 text-sm text-brand-muted">Cargando {view === 'surcharges' ? 'recargos' : 'depósitos'}…</p> :
          query.isError ? <div role="alert" className="flex flex-wrap items-center gap-2 p-5 text-sm">
            {getApiErrorMessage(query.error, 'No se pudo cargar la lista de Rent a Car.')}
            <button type="button" className="insights-secondary" onClick={() => { void query.refetch(); }}>Reintentar</button>
          </div> : (
            <>
              {!query.data.items.length && <p className="p-5 text-center text-sm text-brand-muted">
                {view === 'pending' ? 'No hay depósitos por verificar' :
                  view === 'history' ? 'Aún no hay depósitos revisados' : 'Aún no hay recargos registrados'}
              </p>}
              <ul className="divide-y divide-brand-line">
                {query.data.items.map((booking) => (
                  <li key={booking.id} className="grid gap-3 p-4 text-sm text-brand-primaryInk md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] md:items-center">
                    <div className="min-w-0 break-words">
                      <p className="font-bold">{booking.codigo} · {booking.detalle.patente}</p>
                      <p>{booking.detalle.nombre}</p>
                      <p className="text-xs text-brand-muted">{view === 'surcharges' && booking.devueltoAt
                        ? `Devolución ${formatRentalDate(booking.devueltoAt)}`
                        : `Retiro ${formatRentalDate(booking.retiroAt)}`}</p>
                    </div>
                    {view === 'surcharges' && booking.cierreDevolucion ? (
                      <div className="min-w-0 break-words md:col-span-2">
                        <p className="font-bold">Recargo de {booking.cierreDevolucion.horasCobradas} h · {formatClp(getRentalPayableAmount(booking.detalle,
                          booking.detalle.total + booking.cierreDevolucion.recargo) - getRentalPayableAmount(booking.detalle, booking.detalle.total))}</p>
                        {booking.cierreDevolucion.exoneracion && <p className="text-xs">Exonerado por Administración · {formatClp(booking.cierreDevolucion.exoneracion.monto)}</p>}
                        <p className="text-xs">Total final {formatClp(getRentalPayableAmount(booking.detalle, booking.detalle.total + booking.cierreDevolucion.recargo - (booking.cierreDevolucion.exoneracion?.monto ?? 0)))}</p>
                      </div>
                    ) : <div className="min-w-0 break-words">
                      <p className="font-bold">{formatClp(booking.deposito?.monto ?? 0)}</p>
                      <p className="text-xs">{booking.deposito?.banco} · {booking.deposito?.referencia}</p>
                      {booking.depositoTieneComprobante && <button type="button" onClick={() => setReceipt(booking)}
                        className="text-xs font-semibold underline">Ver comprobante</button>}
                    </div>}
                    {view === 'history' ? <div>
                      {booking.depositoConfirmadoAt ? <RentalStatusBadge state={booking.estado} /> :
                        <p className="text-sm font-semibold text-red-800">Rechazado</p>}
                      {booking.depositoRechazado && <p className="max-w-64 break-words text-xs text-brand-muted">{booking.depositoRechazado}</p>}
                    </div> : view === 'pending' && canReview && <div className="flex flex-wrap gap-2">
                      <button type="button" className="insights-secondary" onClick={() => open(booking, 'rechazar')}><X aria-hidden="true" /> Rechazar</button>
                      <button type="button" className="insights-primary" onClick={() => open(booking, 'confirmar')}><Check aria-hidden="true" /> Confirmar depósito</button>
                    </div>}
                  </li>
                ))}
              </ul>
              <RentalPagination page={page} total={query.data.total} pageSize={query.data.pageSize} onPage={setPage} />
            </>
          )}
      </div>
      {review && canReview && !receipt && (
        <FormDialog id="rental-finance-review" title={review.decision === 'confirmar' ? 'Confirmar depósito' : 'Rechazar depósito'}
          code={review.booking.codigo} context={review.booking.detalle.patente} headerVariant="brand" className="rental-dialog"
          submitLabel={review.decision === 'confirmar' ? 'Confirmar depósito' : 'Rechazar depósito'} dirty={Boolean(motivo)}
          pending={mutation.isPending} onClose={() => setReview(null)} onSubmit={submit} scrollBody>
          <div className="grid gap-3 p-5 text-sm text-brand-primaryInk">
            <p className="font-semibold">{review.booking.detalle.nombre} · {formatClp(review.booking.deposito?.monto ?? 0)}</p>
            <p>{review.booking.deposito?.banco} · {review.booking.deposito?.referencia}</p>
            {review.booking.depositoTieneComprobante && <button type="button" onClick={() => setReceipt(review.booking)}
              className="justify-self-start font-semibold underline">Ver comprobante</button>}
            {review.decision === 'confirmar' ? <p className="text-brand-muted">Confirma cuando hayas verificado la transferencia.</p> :
              <label className="grid gap-1 font-semibold">Motivo del rechazo
                <textarea className={`${rentalInput} h-auto py-2`} rows={2} required maxLength={300}
                  value={motivo} onChange={(event) => setMotivo(event.target.value)} />
              </label>}
            {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">{error}</p>}
          </div>
        </FormDialog>
      )}
      {receipt && <RentalDepositReceiptDialog booking={receipt} onClose={() => setReceipt(null)} />}
    </section>
  );
}
