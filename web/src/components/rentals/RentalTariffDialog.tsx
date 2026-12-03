import { RENTAL_FEES, RENTAL_FEE_LABELS, rentalTariffSchema } from '@unithor/shared';
import { useState } from 'react';

import { rentalInput } from './rental-style';
import { saveRentalTariff, useRentalMutation } from '../../hooks/useRentals';
import { getApiErrorMessage } from '../../lib/api-error';
import { notifySuccess } from '../../stores/toast.store';
import CurrencyInput from '../common/CurrencyInput';
import FormDialog from '../common/FormDialog';

import type { RentalVehicle } from '@unithor/shared';
import type { FormEvent } from 'react';

const monetaryFields = [
  ['precioDiario', 'Arriendo por 24 horas'],
  ...RENTAL_FEES.map((fee) => [fee, RENTAL_FEE_LABELS[fee]] as const),
] as const;

export default function RentalTariffDialog({ vehicle, onClose }: { vehicle: RentalVehicle; onClose: () => void }) {
  const [tipoVehiculo, setTipoVehiculo] = useState(vehicle.tarifa?.tipoVehiculo ?? '');
  const [amounts, setAmounts] = useState(() => Object.fromEntries(
    monetaryFields.map(([key]) => [key, String(vehicle.tarifa?.[key] ?? '')]),
  ));
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const mutation = useRentalMutation(saveRentalTariff);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    const data = rentalTariffSchema.safeParse({
      tipoVehiculo, ...Object.fromEntries(monetaryFields.map(([key]) => [key, Number(amounts[key])])),
    });
    if (!data.success) { setError(data.error.issues[0]?.message ?? 'Revisa la tarifa.'); return; }
    try {
      await mutation.mutateAsync({ id: vehicle.id, tarifa: data.data });
      notifySuccess('Tarifa guardada.');
      onClose();
    } catch (cause) {
      setError(getApiErrorMessage(cause, 'No se pudo guardar la tarifa.'));
    }
  };
  return (
    <FormDialog id="rental-tariff" title="Tarifa del vehículo" code={vehicle.patente}
      context={[vehicle.marca, vehicle.modelo].filter(Boolean).join(' ')} headerVariant="brand"
      submitLabel="Guardar tarifa" dirty={dirty} pending={mutation.isPending} onClose={onClose} onSubmit={submit}>
      <div className="grid gap-3 p-5 text-sm font-semibold text-brand-primaryInk sm:grid-cols-2" onChange={() => setDirty(true)}>
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800 sm:col-span-2">{error}</p>}
        <label className="grid gap-1">Tipo de vehículo<input required maxLength={80} className={rentalInput}
          value={tipoVehiculo} onChange={(event) => setTipoVehiculo(event.target.value)} /></label>
        {monetaryFields.map(([name, label]) => (
          <label key={name} htmlFor={`rental-tariff-${name}`} className="grid gap-1">{label}
            <CurrencyInput id={`rental-tariff-${name}`} className={rentalInput} value={amounts[name] ?? ''}
              placeholder="0" onChange={(value) => setAmounts({ ...amounts, [name]: value.slice(0, 9) })} />
          </label>
        ))}
      </div>
    </FormDialog>
  );
}
