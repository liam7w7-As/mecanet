import { getRentalPayableAmount, getRentalSurcharge, RENTAL_NO_SHOW_MS, RENTAL_RETURN_GRACE_MS } from '@unithor/shared';
import { RotateCcw, Timer } from 'lucide-react';
import { useState } from 'react';

import { RentalStatusBadge } from './RentalListControls';
import { formatRentalDate, rentalTimeLabel } from '../../hooks/useRentals';
import { formatClp } from '../../lib/formatters';
import FormDialog from '../common/FormDialog';

import type { RentalReservation, RentalState } from '@unithor/shared';

const hourMs = 60 * 60_000;
const clockSteps = [
  { label: '+30 min', duration: hourMs / 2 },
  { label: '+1 h', duration: hourMs },
  { label: '+3 h', duration: 3 * hourMs },
];
const stages = {
  pendiente: { label: 'Simular confirmación de depósito', next: 'confirmada', status: 'pendiente' },
  confirmada: { label: 'Simular entrega', next: 'entregada', status: 'activo' },
  entregada: { label: 'Simular devolución', next: 'devuelta', status: 'activo' },
  devuelta: { label: '', next: 'devuelta', status: 'devuelto' },
} as const;

export default function RentalSimulationDialog({ booking, onClose }: {
  booking: RentalReservation;
  onClose: () => void;
}) {
  const start = Date.parse(booking.createdAt);
  const pickup = Date.parse(booking.retiroAt);
  const plannedReturn = new Date(booking.devolucionAt);
  const [clock, setClock] = useState(start);
  const [stage, setStage] = useState<keyof typeof stages>('pendiente');
  const expired = stage === 'confirmada' && clock >= pickup + RENTAL_NO_SHOW_MS;
  const finished = expired || stage === 'devuelta';
  const canDeliver = stage !== 'confirmada' || clock >= pickup;
  const hasDelivery = stage === 'entregada' || stage === 'devuelta';
  const state: RentalState = expired ? 'vencido' : stages[stage].status;
  const charge = hasDelivery
    ? getRentalSurcharge(plannedReturn, new Date(clock), booking.detalle.precioDiario)
    : null;

  return (
    <FormDialog id="rental-simulation" title="Simular horarios" code={booking.codigo}
      context={booking.detalle.patente} headerVariant="brand" headerIcon={<Timer aria-hidden="true" />}
      className="rental-dialog !w-[720px]" dirty={false} pending={false} scrollBody
      onClose={onClose} submitLabel={stages[stage].label}
      statusText="La simulación queda en este modal."
      hideSubmit={finished} submitDisabled={!canDeliver}
      onSubmit={(event) => {
        event.preventDefault();
        if (!finished && canDeliver) setStage(stages[stage].next);
      }}>
      <div className="grid min-w-0 gap-4 text-sm text-brand-primaryInk">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div aria-live="polite" className="flex flex-wrap items-center gap-2">
            <RentalStatusBadge state={state} />
            {stage === 'entregada' && <span className="text-brand-muted">Entregado</span>}
          </div>
          <button type="button" className="reception-secondary-button" onClick={() => {
            setClock(start);
            setStage('pendiente');
          }}>
            <RotateCcw className="h-4 w-4" aria-hidden="true" /> Reiniciar
          </button>
        </div>
        <dl className="grid gap-3 rounded-xl bg-brand-pale p-4 sm:grid-cols-2">
          <div className="sm:col-span-2" aria-live="polite">
            <dt className="text-brand-muted">Reloj simulado · {rentalTimeLabel}</dt>
            <dd className="text-lg font-bold">{formatRentalDate(new Date(clock).toISOString())}</dd>
          </div>
          <div>
            <dt className="text-brand-muted">Retiro pactado</dt>
            <dd className="font-semibold">{formatRentalDate(booking.retiroAt)}</dd>
          </div>
          <div>
            <dt className="text-brand-muted">Devolución pactada</dt>
            <dd className="font-semibold">{formatRentalDate(booking.devolucionAt)}</dd>
          </div>
        </dl>
        <div role="group" aria-label="Adelantar reloj" className="flex flex-wrap gap-2">
          <button type="button" className="reception-secondary-button" disabled={finished || clock >= pickup}
            onClick={() => setClock(pickup)}>Ir al retiro</button>
          <button type="button" className="reception-secondary-button"
            disabled={stage !== 'entregada' || clock >= plannedReturn.getTime()}
            onClick={() => setClock(plannedReturn.getTime())}>Ir a la devolución</button>
          {clockSteps.map(({ label, duration }) => (
            <button key={duration} type="button" className="reception-secondary-button" disabled={finished}
              onClick={() => setClock((value) => value + duration)}>{label}</button>
          ))}
        </div>
        {charge && (
          <dl aria-label="Resultado simulado" aria-live="polite" className="grid gap-2 rounded-xl border border-brand-line p-4">
            <div className="flex flex-wrap justify-between gap-2">
              <dt>Tolerancia hasta</dt>
              <dd>{formatRentalDate(new Date(plannedReturn.getTime() + RENTAL_RETURN_GRACE_MS).toISOString())}</dd>
            </div>
            <div className="flex flex-wrap justify-between gap-2">
              <dt>{charge.horasCobradas ? `Recargo por atraso · ${charge.horasCobradas} h` : 'Recargo por atraso'}</dt>
              <dd className="font-semibold">{formatClp(getRentalPayableAmount(booking.detalle, booking.detalle.total + charge.recargo) - getRentalPayableAmount(booking.detalle, booking.detalle.total))}</dd>
            </div>
            <div className="flex flex-wrap justify-between gap-2 border-t border-brand-line pt-2 font-bold">
              <dt>Total simulado</dt><dd>{formatClp(getRentalPayableAmount(booking.detalle, booking.detalle.total + charge.recargo))}</dd>
            </div>
          </dl>
        )}
      </div>
    </FormDialog>
  );
}
