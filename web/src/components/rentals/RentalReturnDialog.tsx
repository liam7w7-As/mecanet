import { fromRentalLocalTime, getRentalPayableAmount, getRentalPayableTotal, getRentalSurcharge, RENTAL_RETURN_GRACE_MS, rentalReturnSchema, toRentalLocalTime } from '@unithor/shared';
import { Printer, RotateCcw } from 'lucide-react';
import { useState } from 'react';

import { rentalInput } from './rental-style';
import RentalDateTimeField from './RentalDateTimeField';
import { formatRentalDate, registerReturn, rentalPath, rentalTimeLabel, useRentalMutation } from '../../hooks/useRentals';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp } from '../../lib/formatters';
import { notifySuccess } from '../../stores/toast.store';
import FormDialog from '../common/FormDialog';

import type { RentalReservation } from '@unithor/shared';
import type { FormEvent } from 'react';

import './rental-dialog.css';
import '../../styles/rac-contracts-v38.css';

const describeDelay = (milliseconds: number): string => {
  const seconds = Math.floor(milliseconds / 1000);
  return [`${Math.floor(seconds / 3600)} h`, `${Math.floor(seconds % 3600 / 60)} min`,
    ...(seconds % 60 > 0 ? [`${seconds % 60} s`] : [])].join(' ');
};

export default function RentalReturnDialog({ booking, onClose }: { booking: RentalReservation; onClose: () => void }) {
  const [initial] = useState(() => new Date(Math.floor(Date.now() / 1000) * 1000));
  const defaultValue = toRentalLocalTime(initial);
  const [localTime, setLocalTime] = useState(defaultValue);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [closedBooking, setClosedBooking] = useState(booking.estado === 'devuelto' ? booking : null);
  const request = useRentalMutation(registerReturn);
  const actual = localTime === defaultValue ? initial : fromRentalLocalTime(localTime);
  const entrega = booking.entregadoAt ? Date.parse(booking.entregadoAt) : NaN;
  const timeError = !actual ? 'Indica una fecha y hora de devolución válida.' :
    actual.getTime() > Date.now() ? 'La fecha real de devolución no puede estar en el futuro.' :
      actual.getTime() < entrega ? 'La devolución debe ser posterior a la entrega del vehículo.' : '';
  const planned = new Date(booking.devolucionAt);
  const rate = closedBooking?.cierreDevolucion?.tarifaDiaria ?? booking.detalle.precioDiario;
  const charge = closedBooking ? closedBooking.cierreDevolucion : actual && !timeError
    ? getRentalSurcharge(planned, actual, rate) : null;
  const total = getRentalPayableAmount(booking.detalle, booking.detalle.total + (charge?.recargo ?? 0));
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (closedBooking || timeError || request.isPending || !actual) return;
    const data = rentalReturnSchema.safeParse({ devueltoAt: actual.toISOString(), notas: notes });
    if (!data.success) {
      setError(data.error.issues[0]?.message ?? 'Revisa los datos de devolución.');
      return;
    }
    setError('');
    try {
      const result = await request.mutateAsync({ id: booking.id, input: data.data });
      setClosedBooking(result);
      notifySuccess('Devolución registrada.');
    } catch (cause) {
      setError(getApiErrorMessage(cause, 'No se pudo registrar la devolución.'));
    }
  };
  return (
    <FormDialog id="rental-return" title={closedBooking ? 'Cierre de devolución' : 'Registrar devolución'} code={booking.codigo}
      context={booking.detalle.patente} headerVariant="brand" headerIcon={<RotateCcw aria-hidden="true" />} className="rental-dialog rac-contract-modal rac-contract-return"
      dirty={!closedBooking && (localTime !== defaultValue || Boolean(notes))} pending={request.isPending}
      onClose={onClose} onSubmit={submit} submitLabel="Confirmar devolución" scrollBody
      hideSubmit={Boolean(closedBooking)} submitDisabled={Boolean(closedBooking || timeError)}>
      <div className="rac-contract-content">
        <div className="rac-contract-summary">
          <p className="font-bold">{booking.detalle.nombre} · {booking.detalle.vehiculo || booking.detalle.patente}</p>
          <p>Devolución pactada <strong className="inline-block">{formatRentalDate(booking.devolucionAt)}</strong></p>
          <p>Tolerancia hasta <strong className="inline-block">{formatRentalDate(new Date(planned.getTime() + RENTAL_RETURN_GRACE_MS).toISOString())}</strong></p>
          {closedBooking?.devueltoAt && <p>Recibido el <strong className="inline-block">{formatRentalDate(closedBooking.devueltoAt)}</strong></p>}
          {closedBooking && <p className="text-xs text-brand-muted">{rentalTimeLabel}</p>}
        </div>
        {!closedBooking && <>
          <RentalDateTimeField label="Fecha y hora real de devolución" timeLabel="devolución real"
            required value={localTime} onChange={setLocalTime} error={timeError}
            min={booking.entregadoAt ? toRentalLocalTime(new Date(booking.entregadoAt)) : undefined}
            max={toRentalLocalTime(new Date())} />
          <label className="grid gap-1 font-semibold">Observaciones
            <textarea rows={2} maxLength={500} value={notes} className={`${rentalInput} h-auto py-2`}
              onChange={(event) => setNotes(event.target.value)} />
          </label>
        </>}
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">{error}</p>}
        {charge && (
          <dl aria-label="Cálculo de devolución" className="rac-contract-breakdown">
            <div className="flex justify-between gap-2"><dt>Atraso</dt><dd>{describeDelay(charge.atrasoMs)}</dd></div>
            <div className="flex justify-between gap-2"><dt>Tarifa por 24 h</dt><dd>{formatClp(rate)}</dd></div>
            <div className="flex justify-between gap-2"><dt>Recargo por atraso{charge.horasCobradas ? ` · ${charge.horasCobradas} h` : ''}</dt>
              <dd className="font-bold">{formatClp(getRentalPayableAmount(booking.detalle, booking.detalle.total + charge.recargo) - getRentalPayableAmount(booking.detalle, booking.detalle.total))}</dd></div>
            <div className="flex justify-between gap-2"><dt>Total reservado</dt><dd>{formatClp(getRentalPayableTotal(booking.detalle))}</dd></div>
            <div className="flex justify-between gap-2 border-t border-brand-line pt-2 font-bold"><dt>Total final</dt><dd>{formatClp(total)}</dd></div>
          </dl>
        )}
        {closedBooking?.cierreDevolucion?.notas && <p className="whitespace-pre-wrap break-words">{closedBooking.cierreDevolucion.notas}</p>}
        {closedBooking && <a href={`/api${rentalPath}/reservations/${booking.id}/pdf`} target="_blank" rel="noopener noreferrer"
          className="inline-flex w-fit items-center gap-2 rounded-xl border border-brand-line px-3 py-2 font-semibold hover:bg-brand-pale">
          <Printer className="h-4 w-4" aria-hidden="true" /> Imprimir devolución
        </a>}
      </div>
    </FormDialog>
  );
}
