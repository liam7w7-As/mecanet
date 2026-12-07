import { RENTAL_FEES, RENTAL_FEE_LABELS, RENTAL_VEHICLE_SIZES, rentalTariffSchema } from '@unithor/shared';
import { useState } from 'react';

import { rentalInput } from './rental-style';
import { useRentalConfiguration } from '../../hooks/useRentalConfiguration';
import { saveRentalTariff, useRentalMutation } from '../../hooks/useRentals';
import { getApiErrorMessage } from '../../lib/api-error';
import { notifySuccess } from '../../stores/toast.store';
import CurrencyInput from '../common/CurrencyInput';
import FormDialog from '../common/FormDialog';

import type { RentalVehicle } from '@unithor/shared';
import type { FormEvent } from 'react';

import './rental-dialog.css';

const monetaryFields = [
  ['precioDiario', 'Arriendo por 24 horas'],
  ...RENTAL_FEES.map((fee) => [fee, RENTAL_FEE_LABELS[fee]] as const),
] as const;

export default function RentalTariffDialog({ vehicle, onClose }: { vehicle: RentalVehicle; onClose: () => void }) {
  const [tipoVehiculo, setTipoVehiculo] = useState(vehicle.tarifa?.tipoVehiculo ?? '');
  const [tamano, setTamano] = useState(vehicle.tarifa?.tamano ?? '');
  const [amounts, setAmounts] = useState(() => Object.fromEntries(
    monetaryFields.map(([key]) => [key, String((key !== 'precioDiario' ? vehicle.tarifa?.conceptos?.[key] : undefined) ?? vehicle.tarifa?.[key] ?? '')]),
  ));
  const [dirty, setDirty] = useState(false);
  const [overrides, setOverrides] = useState<Record<string, string>>(() => Object.fromEntries(
    Object.entries(vehicle.tarifa?.conceptos ?? {}).map(([key, value]) => [key, String(value)]),
  ));
  const configuration = useRentalConfiguration();
  const dynamicConcepts = configuration.data?.configuration?.conceptos.filter((concept) => concept.activo && !RENTAL_FEES.some((fee) => fee === concept.id)) ?? [];
  const [error, setError] = useState('');
  const mutation = useRentalMutation(saveRentalTariff);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    const data = rentalTariffSchema.safeParse({
      tipoVehiculo, ...(tamano ? { tamano } : {}), ...Object.fromEntries(monetaryFields.map(([key]) => [key,
        key !== 'precioDiario' && vehicle.tarifa?.conceptos?.[key] !== undefined ? vehicle.tarifa[key] : Number(amounts[key]),
      ])),
      conceptos: Object.fromEntries(Object.entries(overrides).filter(([, value]) => value !== '').map(([key, value]) => [key, Number(value)])),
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
      context={[vehicle.marca, vehicle.modelo].filter(Boolean).join(' ')} headerVariant="brand" className="rental-dialog"
      submitLabel="Guardar tarifa" dirty={dirty} pending={mutation.isPending} onClose={onClose} onSubmit={submit} scrollBody>
      <div className="grid gap-3 p-5 text-sm font-semibold text-brand-primaryInk sm:grid-cols-2" onChange={() => setDirty(true)}>
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800 sm:col-span-2">{error}</p>}
        <label className="grid gap-1">Tipo de vehículo<input required maxLength={80} className={rentalInput}
          value={tipoVehiculo} onChange={(event) => setTipoVehiculo(event.target.value)} /></label>
        <label className="grid gap-1">Tamaño<select className={rentalInput} value={tamano}
          onChange={(event) => setTamano(RENTAL_VEHICLE_SIZES.find((size) => size === event.target.value) ?? '')}>
          <option value="">Sin definir</option>
          {RENTAL_VEHICLE_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}
        </select></label>
        {monetaryFields.map(([name, label]) => (
          <label key={name} htmlFor={`rental-tariff-${name}`} className="grid gap-1">
            {configuration.data?.configuration?.conceptos.find((concept) => concept.id === name)?.nombre ?? label}
            <CurrencyInput id={`rental-tariff-${name}`} className={rentalInput} value={amounts[name] ?? ''}
              aria-label={configuration.data?.configuration?.conceptos.find((concept) => concept.id === name)?.nombre ?? label}
              placeholder={name !== 'precioDiario' && vehicle.tarifa?.conceptos?.[name] !== undefined ? `Predeterminado: ${vehicle.tarifa[name]}` : '0'}
              onChange={(value) => {
                const next = value.slice(0, 9);
                setAmounts({ ...amounts, [name]: next });
                if (name !== 'precioDiario' && vehicle.tarifa?.conceptos?.[name] !== undefined) setOverrides({ ...overrides, [name]: next });
              }} />
            {name !== 'precioDiario' && vehicle.tarifa?.conceptos?.[name] !== undefined && <span className="text-xs font-normal text-brand-muted">Precio específico · vacío restaura {vehicle.tarifa[name]}</span>}
          </label>
        ))}
        {(configuration.isPending || configuration.isError || dynamicConcepts.length > 0) && <section className="grid gap-3 border-t border-brand-line pt-3 sm:col-span-2">
          <h3>Precios por concepto</h3>
          {configuration.isPending && <p role="status" className="text-xs text-brand-muted">Cargando conceptos…</p>}
          {configuration.isError && <div role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">
            <p>{getApiErrorMessage(configuration.error, 'No se pudieron cargar los conceptos.')}</p>
            <button type="button" className="mt-2 underline" onClick={() => void configuration.refetch()}>Reintentar configuración</button>
          </div>}
          <div className="grid gap-3 sm:grid-cols-2">
            {dynamicConcepts.map((concept) => {
              const defaultPrice = concept.precio;
              return <label key={concept.id} className="grid gap-1" htmlFor={`rental-override-${concept.id}`}>
                {concept.nombre} · {concept.cobro === 'diario' ? 'Diario' : 'Único'}
                <CurrencyInput id={`rental-override-${concept.id}`} className={rentalInput} value={overrides[concept.id] ?? ''}
                  placeholder={`Predeterminado: ${defaultPrice}`} onChange={(value) => setOverrides({ ...overrides, [concept.id]: value.slice(0, 9) })} />
              </label>;
            })}
          </div>
        </section>}
      </div>
    </FormDialog>
  );
}
