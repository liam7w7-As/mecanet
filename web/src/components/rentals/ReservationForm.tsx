import {
  calculateRentalCharges, createDefaultRentalConfiguration, createRentalReservationSchema, fromRentalLocalTime, getRentalDays, RENTAL_FEES,
  toRentalLocalTime,
} from '@unithor/shared';
import axios from 'axios';
import { CalendarPlus, Search } from 'lucide-react';
import { useRef, useState } from 'react';

import { rentalInput } from './rental-style';
import { useRentalConfiguration } from '../../hooks/useRentalConfiguration';
import { createReservation, useRentalClientSearch, useRentalMutation } from '../../hooks/useRentals';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp } from '../../lib/formatters';
import { notifySuccess } from '../../stores/toast.store';
import CurrencyInput from '../common/CurrencyInput';
import FormDialog from '../common/FormDialog';
import { SearchableSelect } from '../common/SearchableSelect';

import type { CreateRentalReservation, RentalExtraSelection, RentalFee, RentalVehicle } from '@unithor/shared';
import type { FormEvent } from 'react';

import './rental-dialog.css';

const field = 'grid min-w-0 gap-1 text-sm font-semibold text-brand-primaryInk';
const labelVehicle = (vehicle: RentalVehicle) => [vehicle.marca, vehicle.modelo].filter(Boolean).join(' ');
const plateKey = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, '');
const defaultContact = { clientId: null as number | null, nombre: '', rut: '', email: '', telefono: '' };
const defaultConfiguration = createDefaultRentalConfiguration();

export default function ReservationForm({ vehicles, onClose, submitHandler, onCreated,
  title = 'Nueva reserva', submitLabel = 'Guardar reserva',
  successMessage = 'Reserva guardada. Pendiente de depósito.',
  errorMessage = 'No se pudo guardar la reserva.', subject = 'reserva',
}: {
  vehicles: RentalVehicle[];
  onClose: () => void;
  submitHandler?: (input: CreateRentalReservation) => Promise<void>;
  onCreated?: () => void;
  title?: string;
  submitLabel?: string;
  successMessage?: string;
  errorMessage?: string;
  subject?: 'reserva' | 'contrato';
}) {
  const [requestId] = useState(() => crypto.randomUUID());
  const [vehicleId, setVehicleId] = useState('');
  const [price, setPrice] = useState('');
  const [fees, setFees] = useState<RentalFee[]>([]);
  const [extras, setExtras] = useState<RentalExtraSelection[]>([]);
  const [places, setPlaces] = useState({ lugarRetiroId: '', lugarDevolucionId: '' });
  const [contact, setContact] = useState(defaultContact);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [configurationChanged, setConfigurationChanged] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [trip, setTrip] = useState(() => {
    const now = Math.ceil((Date.now() + 45 * 60_000) / 900_000) * 900_000;
    return {
      retiro: toRentalLocalTime(new Date(now)), devolucion: toRentalLocalTime(new Date(now + 86_400_000)),
      lugarRetiro: 'Central', lugarDevolucion: 'Central', notas: '',
    };
  });
  const submitting = useRef(false);
  const mutation = useRentalMutation(async (input: CreateRentalReservation) => {
    if (submitHandler) await submitHandler(input);
    else await createReservation(input);
  });
  const configurationQuery = useRentalConfiguration();
  const configuration = configurationQuery.data?.configuration ?? defaultConfiguration;
  const clients = useRentalClientSearch(search);
  const vehicle = vehicles.find(({ id }) => String(id) === vehicleId);
  const tariff = vehicle?.tarifa;
  const start = fromRentalLocalTime(trip.retiro);
  const end = fromRentalLocalTime(trip.devolucion);
  const days = start && end ? getRentalDays(start, end) : 0;
  const autoFees: RentalFee[] = [];
  if (configuration.lugares.some((place) => place.id === places.lugarRetiroId && place.activo && place.entrega > 0)) autoFees.push('entrega');
  if (configuration.lugares.some((place) => place.id === places.lugarDevolucionId && place.activo && place.devolucion > 0)) autoFees.push('devolucion');
  const selectedFees = [...new Set([...fees, ...autoFees])];
  const selection = { cargos: selectedFees, extras,
    ...(places.lugarRetiroId ? { lugarRetiroId: places.lugarRetiroId } : {}),
    ...(places.lugarDevolucionId ? { lugarDevolucionId: places.lugarDevolucionId } : {}),
  };
  let charges = 0;
  let chargeError = '';
  try {
    for (const id of Object.values(places).filter(Boolean)) {
      if (!configuration.lugares.some((place) => place.id === id && place.activo)) throw new Error('El lugar seleccionado ya no está disponible. Selecciona otro lugar.');
    }
    if (tariff && days > 0) charges = calculateRentalCharges(configuration, tariff, days, selection).total;
  } catch (cause) { chargeError = cause instanceof Error ? cause.message : 'Revisa los cargos seleccionados.'; }
  const total = days * Number(price) + charges;
  const selectPlace = (key: keyof typeof places, id: string) => {
    const fee = key === 'lugarRetiroId' ? 'entrega' : 'devolucion';
    setPlaces((current) => ({ ...current, [key]: id }));
    setFees((current) => current.filter((item) => item !== fee));
    const place = configuration.lugares.find((item) => item.id === id);
    if (place) setTrip((current) => ({ ...current, [key === 'lugarRetiroId' ? 'lugarRetiro' : 'lugarDevolucion']: place.nombre }));
  };
  const setTripField = (key: keyof typeof trip, value: string) => {
    if (key === 'retiro') {
      const nextStart = fromRentalLocalTime(value);
      const nextEnd = nextStart && new Date(nextStart.getTime() + (days || 1) * 86_400_000);
      setTrip({ ...trip, retiro: value, devolucion: nextEnd ? toRentalLocalTime(nextEnd) : trip.devolucion });
    } else setTrip({ ...trip, [key]: value });
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current) return;
    setError('');
    if (configurationChanged || configurationQuery.isFetching) return;
    if (!configurationQuery.data?.revision || configurationQuery.isError) {
      setError(`Carga la configuración antes de guardar ${subject === 'contrato' ? 'el' : 'la'} ${subject}.`); return;
    }
    if (chargeError) { setError(chargeError); return; }
    if (!start || !end) {
      setError('Revisa la fecha y hora de retiro y devolución.');
      return;
    }
    const data = createRentalReservationSchema.safeParse({
      ...contact, requestId, fleetVehicleId: Number(vehicleId), precioDiario: Number(price), ...selection,
      configurationRevision: configurationQuery.data.revision,
      retiroAt: start.toISOString(), devolucionAt: end.toISOString(),
      lugarRetiro: trip.lugarRetiro, lugarDevolucion: trip.lugarDevolucion, notas: trip.notas,
    });
    if (!data.success) {
      setError(data.error.issues[0]?.message ?? `Revisa los datos ${subject === 'contrato' ? 'del' : 'de la'} ${subject}.`);
      return;
    }
    try {
      submitting.current = true;
      await mutation.mutateAsync(data.data);
      notifySuccess(successMessage);
      if (onCreated) onCreated();
      else onClose();
    } catch (cause) {
      if (axios.isAxiosError<{ error?: { code?: string } }>(cause) && cause.response?.data?.error?.code === 'RENTAL_CONFIGURATION_CHANGED')
        setConfigurationChanged(true);
      setError(getApiErrorMessage(cause, errorMessage));
    } finally {
      submitting.current = false;
    }
  };
  return (
    <FormDialog id="rental-create" title={title} code="Rent a Car" headerVariant="brand" className="rental-dialog"
      headerIcon={<CalendarPlus aria-hidden="true" />} dirty={dirty} pending={mutation.isPending} scrollBody
      onClose={onClose} onSubmit={submit} submitLabel={submitLabel}
      submitDisabled={!tariff || !configurationQuery.data?.revision || configurationQuery.isError || configurationQuery.isFetching || configurationChanged || Boolean(chargeError)}>
      <div className="grid gap-5 p-4 sm:p-6" onChange={() => setDirty(true)}>
        {error && <p className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800" role="alert">{error}</p>}
        {configurationChanged && <button type="button" className="justify-self-start text-sm font-semibold text-brand-primaryInk underline"
          disabled={configurationQuery.isFetching} onClick={async () => {
            const refreshed = await configurationQuery.refetch();
            if (refreshed.isError || !refreshed.data) return;
            setConfigurationChanged(false);
            setError('');
            notifySuccess('Servicios actualizados. Revisa el total antes de guardar.');
          }}>Actualizar servicios y total</button>}
        {configurationQuery.isError && <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
          <p>{getApiErrorMessage(configurationQuery.error, 'No se pudo cargar la configuración de arriendos.')}</p>
          <button type="button" className="mt-2 font-semibold underline" onClick={() => void configurationQuery.refetch()}>Reintentar configuración</button>
        </div>}
        {configurationQuery.isPending && <p role="status" className="text-sm text-brand-muted">Cargando configuración…</p>}
        {chargeError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{chargeError}</p>}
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
                  setExtras([]);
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
            ] as const).map(([key, title, type, length]) => (
              <label key={key} className={field}>{title}<input type={type} required value={trip[key]}
                maxLength={length || undefined} className={rentalInput}
                onChange={(event) => setTripField(key, event.target.value)} /></label>
            ))}
            {([['lugarRetiroId', 'lugarRetiro', 'Lugar de retiro', 'entrega'], ['lugarDevolucionId', 'lugarDevolucion', 'Lugar de devolución', 'devolucion']] as const).map(([idKey, nameKey, title, fee]) => (
              <div key={idKey} className="grid gap-2">
                <label className={field}>{title} configurado<select className={rentalInput} value={places[idKey]} onChange={(event) => selectPlace(idKey, event.target.value)}>
                  <option value="">Dirección libre</option>
                  {configuration.lugares.filter((place) => place.activo).map((place) => <option key={place.id} value={place.id}>{place.nombre} · {formatClp(place[fee])}</option>)}
                  {places[idKey] && !configuration.lugares.some((place) => place.id === places[idKey] && place.activo) && <option value={places[idKey]}>Lugar no disponible</option>}
                </select></label>
                {!places[idKey] && <label className={field}>{title}<input required maxLength={180} className={rentalInput} value={trip[nameKey]}
                  onChange={(event) => setTripField(nameKey, event.target.value)} /></label>}
              </div>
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
          {tariff && <div className="grid gap-2 sm:grid-cols-2">
            {configuration.conceptos.filter((concept) => concept.activo).map((concept) => {
              const legacy = RENTAL_FEES.find((fee) => fee === concept.id);
              const selected = legacy ? selectedFees.includes(legacy) : extras.some((extra) => extra.conceptoId === concept.id);
              const automatic = legacy && autoFees.includes(legacy);
              const quantity = extras.find((extra) => extra.conceptoId === concept.id)?.cantidad ?? 1;
              let amount = 0;
              try { amount = calculateRentalCharges(configuration, tariff, days || 1, { ...selection, cargos: legacy ? [legacy] : [], extras: legacy ? [] : [{ conceptoId: concept.id, cantidad: quantity }] }).total; }
              catch { /* A selected unavailable place is reported above. */ }
              return <div key={concept.id} className="grid content-start gap-1 text-sm text-brand-primaryInk">
                <label className="flex items-center gap-2"><input type="checkbox" className="accent-brand-primary" checked={selected} disabled={Boolean(automatic)}
                  onChange={(event) => {
                    if (legacy) setFees(event.target.checked ? [...fees, legacy] : fees.filter((item) => item !== legacy));
                    else setExtras(event.target.checked ? [...extras, { conceptoId: concept.id, cantidad: 1 }] : extras.filter((item) => item.conceptoId !== concept.id));
                  }} />{concept.nombre} · {formatClp(amount)}{concept.cobro === 'diario' ? ` · ${days || 1} días` : ''}{automatic ? ' · Incluido por lugar' : ''}
                </label>
                {!legacy && selected && <label className="flex items-center gap-2 text-xs">Cantidad de {concept.nombre}<input type="number" min={1} max={99} step={1}
                  className={`${rentalInput} !w-20`} value={quantity} onChange={(event) => setExtras(extras.map((extra) => extra.conceptoId === concept.id
                    ? { ...extra, cantidad: Number(event.target.value) } : extra))} /></label>}
              </div>;
            })}
            {fees.filter((fee) => !configuration.conceptos.some((concept) => concept.id === fee && concept.activo)).map((fee) => <button type="button" key={fee} className="text-left text-sm underline"
              onClick={() => setFees(fees.filter((item) => item !== fee))}>Quitar cargo no disponible: {fee}</button>)}
            {extras.filter((extra) => !configuration.conceptos.some((concept) => concept.id === extra.conceptoId && concept.activo)).map((extra) => <button type="button" key={extra.conceptoId} className="text-left text-sm underline"
              onClick={() => setExtras(extras.filter((item) => item.conceptoId !== extra.conceptoId))}>Quitar extra no disponible: {extra.conceptoId}</button>)}
          </div>}
        </section>
      </div>
    </FormDialog>
  );
}
