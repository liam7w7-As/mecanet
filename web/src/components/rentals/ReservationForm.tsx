import {
  createRentalReservationSchema, fromRentalLocalTime, getRentalDays, RENTAL_FEES, RENTAL_FEE_LABELS,
  toRentalLocalTime,
} from '@unithor/shared';
import { CalendarPlus, Search } from 'lucide-react';
import { useState } from 'react';

import { rentalInput } from './rental-style';
import { createReservation, useRentalClientSearch, useRentalMutation } from '../../hooks/useRentals';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp } from '../../lib/formatters';
import { notifySuccess } from '../../stores/toast.store';
import CurrencyInput from '../common/CurrencyInput';
import FormDialog from '../common/FormDialog';
import { SearchableSelect } from '../common/SearchableSelect';

import type { RentalFee, RentalVehicle } from '@unithor/shared';
import type { FormEvent } from 'react';

const field = 'grid min-w-0 gap-1 text-sm font-semibold text-brand-primaryInk';
const labelVehicle = (vehicle: RentalVehicle) => [vehicle.marca, vehicle.modelo].filter(Boolean).join(' ');
const plateKey = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, '');
const defaultContact = { clientId: null as number | null, nombre: '', rut: '', email: '', telefono: '' };

export default function ReservationForm({ vehicles, onClose }: {
  vehicles: RentalVehicle[];
  onClose: () => void;
}) {
  const [requestId] = useState(() => crypto.randomUUID());
  const [vehicleId, setVehicleId] = useState('');
  const [price, setPrice] = useState('');
  const [fees, setFees] = useState<RentalFee[]>([]);
  const [contact, setContact] = useState(defaultContact);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [dirty, setDirty] = useState(false);
  const [trip, setTrip] = useState(() => {
    const now = Math.ceil((Date.now() + 45 * 60_000) / 900_000) * 900_000;
    return {
      retiro: toRentalLocalTime(new Date(now)), devolucion: toRentalLocalTime(new Date(now + 86_400_000)),
      lugarRetiro: 'Central', lugarDevolucion: 'Central', notas: '',
    };
  });
  const mutation = useRentalMutation(createReservation);
  const clients = useRentalClientSearch(search);
  const vehicle = vehicles.find(({ id }) => String(id) === vehicleId);
  const tariff = vehicle?.tarifa;
  const start = fromRentalLocalTime(trip.retiro);
  const end = fromRentalLocalTime(trip.devolucion);
  const days = start && end ? getRentalDays(start, end) : 0;
  const total = days * Number(price) + fees.reduce((sum, fee) => sum + (tariff?.[fee] ?? 0), 0);
  const setTripField = (key: keyof typeof trip, value: string) => {
    if (key === 'retiro') {
      const nextStart = fromRentalLocalTime(value);
      const nextEnd = nextStart && new Date(nextStart.getTime() + (days || 1) * 86_400_000);
      setTrip({ ...trip, retiro: value, devolucion: nextEnd ? toRentalLocalTime(nextEnd) : trip.devolucion });
    } else setTrip({ ...trip, [key]: value });
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    if (!start || !end) {
      setError('Revisa la fecha y hora de retiro y devolución.');
      return;
    }
    const data = createRentalReservationSchema.safeParse({
      ...contact, requestId, fleetVehicleId: Number(vehicleId), precioDiario: Number(price), cargos: fees,
      retiroAt: start.toISOString(), devolucionAt: end.toISOString(),
      lugarRetiro: trip.lugarRetiro, lugarDevolucion: trip.lugarDevolucion, notas: trip.notas,
    });
    if (!data.success) {
      setError(data.error.issues[0]?.message ?? 'Revisa los datos de la reserva.');
      return;
    }
    try {
      await mutation.mutateAsync(data.data);
      notifySuccess('Reserva guardada. Pendiente de depósito.');
      onClose();
    } catch (cause) {
      setError(getApiErrorMessage(cause, 'No se pudo guardar la reserva.'));
    }
  };
  return (
    <FormDialog id="rental-create" title="Nueva reserva" code="Rent a Car" headerVariant="brand"
      headerIcon={<CalendarPlus aria-hidden="true" />} dirty={dirty} pending={mutation.isPending} scrollBody
      onClose={onClose} onSubmit={submit} submitLabel="Guardar reserva" submitDisabled={!tariff}>
      <div className="grid gap-5 p-4 sm:p-6" onChange={() => setDirty(true)}>
        {error && <p className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800" role="alert">{error}</p>}
        <section className="grid gap-3">
          <h3 className="font-bold text-brand-primaryInk">Vehículo</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className={field}>
              <label htmlFor="rental-plate">Patente</label>
              <SearchableSelect id="rental-plate" value={vehicleId} listLabel="Patentes de flota"
                clearLabel="Quitar patente" placeholder="Buscar patente" className={rentalInput}
                exactMatch={(option, query) => plateKey(option.label) === plateKey(query)}
                options={vehicles.map((item) => ({
                  value: String(item.id), label: item.patente, description: item.tarifa
                    ? labelVehicle(item) : 'Sin tarifa configurada',
                  keywords: [plateKey(item.patente), labelVehicle(item)],
                }))}
                onChange={(value) => {
                  setDirty(true);
                  setVehicleId(value);
                  setFees([]);
                  const next = vehicles.find(({ id }) => String(id) === value);
                  setPrice(next?.tarifa ? String(next.tarifa.precioDiario) : '');
                }} />
            </div>
            <label className={field}>Tipo de vehículo<input className={`${rentalInput} bg-slate-50`} readOnly value={tariff?.tipoVehiculo ?? ''} /></label>
            <label className={field}>Modelo<input className={`${rentalInput} bg-slate-50`} readOnly value={vehicle ? labelVehicle(vehicle) : ''} /></label>
          </div>
          {vehicle && !tariff && <p role="status" className="text-sm text-amber-800">Configura la tarifa de esta patente en Tarifas.</p>}
          {!vehicles.length && <p role="status" className="text-sm text-brand-muted">Aún no hay vehículos disponibles en Flota.</p>}
        </section>
        <section className="grid gap-3 border-t border-brand-line pt-4">
          <h3 className="font-bold text-brand-primaryInk">Cliente</h3>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-brand-muted" aria-hidden="true" />
            <input type="search" aria-label="Buscar cliente por nombre o RUT" placeholder="Buscar cliente por nombre o RUT"
              className={`${rentalInput} pl-9`} value={search} onChange={(event) => setSearch(event.target.value)} maxLength={100} />
            {search.trim().length >= 2 && (
              <div className="mt-1 max-h-36 overflow-y-auto rounded-xl border border-brand-line bg-white">
                {clients.data?.map((client) => (
                  <button type="button" key={client.id} className="block w-full px-3 py-2 text-left text-sm text-brand-primaryInk hover:bg-brand-pale"
                    onClick={() => {
                      setContact({ clientId: client.id, nombre: client.nombre, rut: client.rut ?? '', email: client.email ?? '', telefono: client.telefono ?? '' });
                      setSearch('');
                      setDirty(true);
                    }}>{client.nombre}{client.rut ? ` · ${client.rut}` : ''}</button>
                ))}
                {!clients.data?.length && <p className="p-2 text-sm text-brand-muted">
                  {clients.isError ? 'No se pudo buscar. Puedes ingresar los datos.' : clients.isFetching ? 'Buscando…' : 'Sin coincidencias'}
                </p>}
              </div>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={field}>Nombre completo<input required maxLength={180} className={rentalInput}
              value={contact.nombre} onChange={(event) => setContact({ ...contact, nombre: event.target.value, clientId: null })} /></label>
            <label className={field}>RUT / documento<input maxLength={20} className={rentalInput}
              value={contact.rut} onChange={(event) => setContact({ ...contact, rut: event.target.value, clientId: null })} /></label>
            <label className={field}>Correo<input type="email" required maxLength={180} className={rentalInput}
              value={contact.email} onChange={(event) => setContact({ ...contact, email: event.target.value })} /></label>
            <label className={field}>Teléfono<input type="tel" maxLength={30} className={rentalInput}
              value={contact.telefono} onChange={(event) => setContact({ ...contact, telefono: event.target.value })} /></label>
          </div>
        </section>
        <section className="grid gap-3 border-t border-brand-line pt-4">
          <h3 className="font-bold text-brand-primaryInk">Retiro y devolución <span className="text-xs font-normal text-brand-muted">· Hora de Chile</span></h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {([
              ['retiro', 'Fecha y hora de retiro', 'datetime-local', 0],
              ['devolucion', 'Fecha y hora de devolución', 'datetime-local', 0],
              ['lugarRetiro', 'Lugar de retiro', 'text', 180],
              ['lugarDevolucion', 'Lugar de devolución', 'text', 180],
            ] as const).map(([key, title, type, length]) => (
              <label key={key} className={field}>{title}<input type={type} required value={trip[key]}
                maxLength={length || undefined} className={rentalInput}
                onChange={(event) => setTripField(key, event.target.value)} /></label>
            ))}
          </div>
          <label className={field}>Observaciones<textarea className={`${rentalInput} h-auto py-2`} rows={2}
            maxLength={2000} value={trip.notas} onChange={(event) => setTripField('notas', event.target.value)} /></label>
        </section>
        <section className="grid gap-3 rounded-2xl bg-brand-pale p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={field} htmlFor="rental-price">Precio por 24 horas
              <CurrencyInput id="rental-price" className={rentalInput} value={price} disabled={!tariff}
                onChange={(value) => { setPrice(value.slice(0, 9)); setDirty(true); }} />
            </label>
            <div className="flex items-end justify-between gap-3 text-brand-primaryInk">
              <span className="text-sm">{days} {days === 1 ? 'bloque' : 'bloques'} de 24 h</span>
              <div className="text-right"><span className="block text-xs">Total de la reserva</span><strong className="text-xl">{formatClp(total)}</strong></div>
            </div>
          </div>
          {tariff && RENTAL_FEES.some((fee) => tariff[fee] > 0) && (
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {RENTAL_FEES.filter((fee) => tariff[fee] > 0).map((fee) => (
                <label key={fee} className="flex items-center gap-2 text-sm text-brand-primaryInk">
                  <input type="checkbox" className="accent-brand-primary" checked={fees.includes(fee)}
                    onChange={(event) => setFees(event.target.checked ? [...fees, fee] : fees.filter((item) => item !== fee))} />
                  {RENTAL_FEE_LABELS[fee]} · {formatClp(tariff[fee])}
                </label>
              ))}
            </div>
          )}
        </section>
      </div>
    </FormDialog>
  );
}
