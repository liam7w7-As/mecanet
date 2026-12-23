import { RENTAL_RESERVATION_DEPOSIT, rentalDepositSchema } from '@unithor/shared';
import { Camera, Coins, ImagePlus, X } from 'lucide-react';
import { useEffect, useState } from 'react';

import { rentalInput } from './rental-style';
import { changeReservation, formatRentalDate, rentalTimeLabel, submitRentalDeposit, useRentalMutation } from '../../hooks/useRentals';
import { getApiErrorMessage } from '../../lib/api-error';
import { INSPECTION_PHOTO_ACCEPT } from '../../lib/inspection-photos';
import { notifySuccess } from '../../stores/toast.store';
import CurrencyInput from '../common/CurrencyInput';
import FormDialog from '../common/FormDialog';

import type { RentalReservation } from '@unithor/shared';
import type { FormEvent } from 'react';

import './rental-dialog.css';

export const ACTION_LABELS = {
  deposito: 'Informar depósito',
  cancelar: 'Cancelar reserva',
  entregar: 'Registrar entrega',
  devolver: 'Registrar devolución',
} as const;
export type RentalAction = keyof typeof ACTION_LABELS;

export default function RentalActionDialog({ booking, action, onClose }: {
  booking: RentalReservation; action: Exclude<RentalAction, 'devolver'>; onClose: () => void;
}) {
  const depositMutation = useRentalMutation(submitRentalDeposit);
  const actionMutation = useRentalMutation(changeReservation);
  const [error, setError] = useState('');
  const initialAmount = action === 'deposito' ? String(booking.deposito?.monto ?? RENTAL_RESERVATION_DEPOSIT) : '';
  const [form, setForm] = useState({ monto: initialAmount, banco: '', referencia: '' });
  const [receipt, setReceipt] = useState<File>();
  const [preview, setPreview] = useState('');
  const pending = depositMutation.isPending || actionMutation.isPending;
  useEffect(() => {
    if (!receipt) { setPreview(''); return; }
    const url = URL.createObjectURL(receipt);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [receipt]);
  const pickReceipt = (file?: File) => {
    if (!file) return;
    if (!file.size || !INSPECTION_PHOTO_ACCEPT.split(',').includes(file.type.toLowerCase())) {
      setError('Selecciona una imagen JPG, PNG o WebP.'); return;
    }
    setError('');
    setReceipt(file);
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    try {
      if (action === 'deposito') {
        const result = rentalDepositSchema.safeParse({ ...form, monto: Number(form.monto) });
        if (!result.success) { setError(result.error.issues[0]?.message ?? 'Revisa el depósito'); return; }
        await depositMutation.mutateAsync({ id: booking.id, deposito: result.data, receipt });
        notifySuccess('Depósito enviado a Finanzas.');
      } else {
        await actionMutation.mutateAsync({ id: booking.id, action });
        notifySuccess(action === 'cancelar' ? 'Reserva cancelada.' : 'Entrega registrada.');
      }
      onClose();
    } catch (cause) {
      setError(getApiErrorMessage(cause, 'No se pudo actualizar la reserva.'));
    }
  };
  return (
    <FormDialog id="rental-action" title={ACTION_LABELS[action]} code={booking.codigo} context={booking.detalle.patente}
      headerVariant="brand" headerIcon={action === 'deposito' ? <Coins aria-hidden="true" /> : <X aria-hidden="true" />} className="rental-dialog" dirty={Boolean(form.monto !== initialAmount || form.banco || form.referencia || receipt)} pending={pending} scrollBody
      onClose={onClose} onSubmit={submit} submitLabel={action === 'deposito' ? 'Enviar a Finanzas' : 'Confirmar'}>
      <div className="grid gap-3 p-5 text-sm text-brand-primaryInk">
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">{error}</p>}
        {action === 'deposito' ? (
          <>
            {booking.depositoRechazado && <p className="rounded-xl bg-amber-50 p-3 text-amber-900">{booking.depositoRechazado}</p>}
            <label className="grid gap-1 font-semibold" htmlFor="rental-deposit-amount">Monto recibido
              <CurrencyInput id="rental-deposit-amount" className={rentalInput} value={form.monto}
                onChange={(monto) => setForm({ ...form, monto: monto.slice(0, 9) })} />
            </label>
            <label className="grid gap-1 font-semibold">Banco de depósito
              <input required maxLength={80} className={rentalInput} value={form.banco}
                onChange={(event) => setForm({ ...form, banco: event.target.value })} />
            </label>
            <label className="grid gap-1 font-semibold">Número de transacción
              <input required maxLength={100} className={rentalInput} value={form.referencia}
                onChange={(event) => setForm({ ...form, referencia: event.target.value })} />
            </label>
            <fieldset className="grid gap-2 rounded-xl border border-brand-line p-3">
              <legend className="px-1 font-semibold">Comprobante de pago</legend>
              <div className="flex flex-wrap gap-2">
                <label className="insights-secondary relative cursor-pointer focus-within:ring-2">
                  <Camera aria-hidden="true" /> Tomar foto
                  <input type="file" className="sr-only" accept={INSPECTION_PHOTO_ACCEPT} capture="environment"
                    onChange={(event) => { pickReceipt(event.currentTarget.files?.[0]); event.currentTarget.value = ''; }} />
                </label>
                <label className="insights-secondary relative cursor-pointer focus-within:ring-2">
                  <ImagePlus aria-hidden="true" /> Elegir imagen
                  <input type="file" className="sr-only" accept={INSPECTION_PHOTO_ACCEPT}
                    onChange={(event) => { pickReceipt(event.currentTarget.files?.[0]); event.currentTarget.value = ''; }} />
                </label>
              </div>
              {receipt && <div className="flex flex-wrap items-center gap-3">
                {preview && <img src={preview} alt="Vista previa del comprobante" className="h-24 w-24 rounded-md border border-brand-line object-contain" />}
                <span className="break-all">{receipt.name}</span>
                <button type="button" className="text-sm font-semibold underline" onClick={() => setReceipt(undefined)}>Quitar comprobante</button>
              </div>}
            </fieldset>
          </>
        ) : (
          <div className="rounded-xl bg-brand-pale p-3">
            <p className="font-semibold">{booking.detalle.nombre} · {booking.detalle.patente}</p>
            <p className="mt-1 text-brand-muted">
              {action === 'cancelar' ? 'Al cancelar, el horario quedará disponible.' :
                `Retiro pactado · ${formatRentalDate(booking.retiroAt)} · ${rentalTimeLabel}`}
            </p>
            {action === 'cancelar' && booking.depositoConfirmadoAt && <p className="mt-2 font-semibold text-amber-900">El depósito seguirá registrado en Finanzas.</p>}
          </div>
        )}
      </div>
    </FormDialog>
  );
}
