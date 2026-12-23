import { useQueryClient } from '@tanstack/react-query';
import {
  calculateRentalCharges, calculateRentalDiscount, calculateRentalRent, createDefaultRentalConfiguration, createRentalReservationSchema, fromRentalLocalTime, getRentalBusinessSchedule, getRentalDailyPrice, getRentalDays, getRentalLocationPrice, rentalNeedsUf, RENTAL_FEES,
  getRentalReservationPayment, resolveRentalLocationCharge, resolveRentalLocationId, toRentalLocalTime,
} from '@unithor/shared';
import axios from 'axios';
import { CalendarPlus, Plus, Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { rentalInput } from './rental-style';
import RentalDateRangeField from './RentalDateRangeField';
import RentalDiscountEditor, { useRentalDiscount } from './RentalDiscountEditor';
import { matchesRentalCategory, RentalCategorySelect } from './RentalFiltersPanel';
import RentalInsuranceSelect from './RentalInsuranceSelect';
import RentalLocationScheduleSelect, { RENTAL_SCHEDULE_LABELS } from './RentalLocationScheduleSelect';
import RentalQuotationClientDialog from './RentalQuotationClientDialog';
import { useRentalConfiguration, useRentalUf } from '../../hooks/useRentalConfiguration';
import { createReservation, useRentalClientSearch, useRentalMutation, useRentalVehicles } from '../../hooks/useRentals';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp } from '../../lib/formatters';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';
import { notifySuccess } from '../../stores/toast.store';
import CurrencyInput from '../common/CurrencyInput';
import FormDialog from '../common/FormDialog';
import { SearchableSelect } from '../common/SearchableSelect';

import type { CreateRentalReservation, RentalExtraSelection, RentalFee, RentalLocationSchedule, RentalQuotationClient, RentalVehicle } from '@unithor/shared';
import type { FormEvent } from 'react';

import './rental-dialog.css';
import './rental-quotations.css';

const field = 'grid min-w-0 gap-1 text-sm font-semibold text-brand-primaryInk';
const labelVehicle = (vehicle: RentalVehicle) => [vehicle.marca, vehicle.modelo].filter(Boolean).join(' ');
const plateKey = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, '');
const defaultContact = { clientId: null as number | null, nombre: '', rut: '', email: '', telefono: '' };
const defaultConfiguration = createDefaultRentalConfiguration();
const durationOptions = [[1, '1 día'], [7, '1 semana'], [30, '30 días']] as const;
const rentalClientsKey = ['rent-a-car', 'clients'] as const;
type SearchClient = NonNullable<ReturnType<typeof useRentalClientSearch>['data']>[number];
const clientMatches = (client: SearchClient, search: string) =>
  [client.nombre, client.rut, client.email, client.telefono].some((value) =>
    value?.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));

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
  const [categoryFilter, setCategoryFilter] = useState('');
  const [priceOverride, setPriceOverride] = useState<string | null>(null);
  const [seguroId, setSeguroId] = useState<string | null>(null);
  const [fees, setFees] = useState<RentalFee[]>([]);
  const [extras, setExtras] = useState<RentalExtraSelection[]>([]);
  const [places, setPlaces] = useState({ lugarRetiroId: '', lugarDevolucionId: '' });
  const [manualSchedules, setManualSchedules] = useState<Record<keyof typeof places, RentalLocationSchedule>>({
    lugarRetiroId: 'normal', lugarDevolucionId: 'normal',
  });
  const [contact, setContact] = useState(defaultContact);
  const [search, setSearch] = useState('');
  const [addingClient, setAddingClient] = useState(false);
  const [createdClients, setCreatedClients] = useState<SearchClient[]>([]);
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const canAddClient = Boolean(user && hasUserPermission(user, 'rent_a_car', 'read') && hasUserPermission(user, 'rent_a_car', 'create'));
  const [error, setError] = useState('');
  const [configurationChanged, setConfigurationChanged] = useState(false);
  const [tariffChanged, setTariffChanged] = useState(false);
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
  const vehiclesQuery = useRentalVehicles(false);
  const currentVehicles = vehiclesQuery.data ?? vehicles;
  const configuration = configurationQuery.data?.configuration ?? defaultConfiguration;
  const initialPlacesSet = useRef(false);
  useEffect(() => {
    if (!configurationQuery.data || initialPlacesSet.current) return;
    const active = configurationQuery.data.configuration.lugares.filter((place) => place.activo);
    const initial = active.find((place) => place.id === 'central') ?? active[0];
    if (!initial) return;
    initialPlacesSet.current = true;
    setPlaces({ lugarRetiroId: initial.id, lugarDevolucionId: initial.id });
    setTrip((current) => ({ ...current, lugarRetiro: initial.nombre, lugarDevolucion: initial.nombre }));
  }, [configurationQuery.data]);
  const insurances = configuration.seguros;
  const hasInsurances = insurances.length > 0;
  const clients = useRentalClientSearch(search, true);
  const localClients = createdClients.filter((client) => clientMatches(client, search));
  const clientResults = [...localClients, ...(Array.isArray(clients.data) ? clients.data : []).filter((client) =>
    !localClients.some((local) => local.id === client.id && local.origen === client.origen))];
  const selectClient = (client: SearchClient) => {
    setContact({ clientId: client.origen === 'rent_a_car' ? null : client.id,
      nombre: client.nombre, rut: client.rut ?? '', email: client.email ?? '', telefono: client.telefono ?? '' });
    setSearch(''); setDirty(true);
  };
  const applyCreatedClient = (created: RentalQuotationClient) => {
    const client: SearchClient = { ...created, origen: 'rent_a_car' };
    setCreatedClients((current) => [client, ...current.filter(({ id }) => id !== client.id)]);
    queryClient.setQueriesData<SearchClient[]>({ queryKey: rentalClientsKey,
      predicate: ({ queryKey }) => queryKey[3] === true && typeof queryKey[2] === 'string'
        && queryKey[2].trim().length >= 2 && clientMatches(client, queryKey[2]),
    }, (current) => [client, ...(current ?? []).filter((item) => item.id !== client.id || item.origen !== 'rent_a_car')]);
    void queryClient.invalidateQueries({ queryKey: rentalClientsKey });
    selectClient(client); setAddingClient(false);
  };
  const vehicle = currentVehicles.find(({ id }) => String(id) === vehicleId);
  const tariff = vehicle?.tarifa ? { ...vehicle.tarifa,
    categoriaRentacar: vehicle.categoriaRentacar === undefined ? vehicle.tarifa.categoriaRentacar : vehicle.categoriaRentacar,
    categoriaRentacarNombre: vehicle.categoriaRentacar === null ? null : vehicle.categoriaRentacarNombre ?? vehicle.tarifa.categoriaRentacarNombre,
  } : undefined;
  const [discount, setDiscount] = useRentalDiscount(vehicleId, tariff);
  const start = fromRentalLocalTime(trip.retiro);
  const end = fromRentalLocalTime(trip.devolucion);
  const days = start && end ? getRentalDays(start, end) : 0;
  const hours = configuration.horario;
  const schedules = hours ? {
    lugarRetiroId: start ? getRentalBusinessSchedule(hours, start) : 'normal' as const,
    lugarDevolucionId: end ? getRentalBusinessSchedule(hours, end) : 'normal' as const,
  } : manualSchedules;
  const price = priceOverride ?? (tariff ? String(getRentalDailyPrice(tariff, days || 1)) : '');
  const effectiveSeguroId = seguroId ?? tariff?.seguroIncluidoId ?? null;
  const visibleConcepts = configuration.conceptos.filter((concept) => !hasInsurances || concept.categoria !== 'seguro' && concept.id !== 'seguro');
  const selectedExtras = extras.filter((extra) => !hasInsurances || !configuration.conceptos.some((concept) => concept.id === extra.conceptoId && concept.categoria === 'seguro'));
  const resolvedPlaces = {
    lugarRetiroId: resolveRentalLocationId(configuration, places.lugarRetiroId, trip.lugarRetiro),
    lugarDevolucionId: resolveRentalLocationId(configuration, places.lugarDevolucionId, trip.lugarDevolucion),
  };
  const autoFees: RentalFee[] = [];
  if (getRentalLocationPrice(configuration.lugares.find((place) => place.id === resolvedPlaces.lugarRetiroId && place.activo), 'entrega', schedules.lugarRetiroId) > 0) autoFees.push('entrega');
  if (getRentalLocationPrice(configuration.lugares.find((place) => place.id === resolvedPlaces.lugarDevolucionId && place.activo), 'devolucion', schedules.lugarDevolucionId) > 0) autoFees.push('devolucion');
  const selectedFees = [...new Set([...fees, ...autoFees])].filter((fee) => !hasInsurances || fee !== 'seguro');
  const selection = { cargos: selectedFees, extras: selectedExtras,
    ...(hasInsurances || effectiveSeguroId ? { seguroId } : {}),
    ...(resolvedPlaces.lugarRetiroId ? { lugarRetiroId: resolvedPlaces.lugarRetiroId } : {}),
    ...(resolvedPlaces.lugarDevolucionId ? { lugarDevolucionId: resolvedPlaces.lugarDevolucionId } : {}),
    ...(resolvedPlaces.lugarRetiroId && schedules.lugarRetiroId !== 'normal' ? { horarioRetiro: schedules.lugarRetiroId } : {}),
    ...(resolvedPlaces.lugarDevolucionId && schedules.lugarDevolucionId !== 'normal' ? { horarioDevolucion: schedules.lugarDevolucionId } : {}),
  };
  const needsUf = rentalNeedsUf(configuration, tariff, days, Number(price), selectedExtras);
  const ufQuery = useRentalUf(needsUf);
  const uf = needsUf ? ufQuery.data : undefined;
  let total = 0;
  let charges: ReturnType<typeof calculateRentalCharges> | undefined;
  let chargeError = '';
  try {
    for (const id of Object.values(places).filter(Boolean)) {
      if (!configuration.lugares.some((place) => place.id === id && place.activo)) throw new Error('El lugar seleccionado ya no está disponible. Selecciona otro lugar.');
    }
    if (needsUf && !uf) throw new Error(ufQuery.isError ? 'No se pudo obtener la UF de hoy.' : 'Cargando el valor de la UF…');
    if (tariff && days > 0 && Number(price) > 0) {
      const rent = calculateRentalRent({ days, dailyPrice: Number(price) });
      const discountAmount = calculateRentalDiscount(rent.subtotal, discount);
      charges = calculateRentalCharges(configuration, tariff, days, selection, uf);
      total = rent.subtotal - discountAmount + charges.total;
      if (total > 999_999_999) throw new Error('El total supera el máximo permitido.');
    }
  } catch (cause) { chargeError = cause instanceof Error ? cause.message : 'Revisa los cargos seleccionados.'; }
  const budget = getRentalReservationPayment(total);
  const selectPlace = (key: keyof typeof places, id: string) => {
    initialPlacesSet.current = true;
    const fee = key === 'lugarRetiroId' ? 'entrega' : 'devolucion';
    setPlaces((current) => ({ ...current, [key]: id }));
    setFees((current) => current.filter((item) => item !== fee));
    const place = configuration.lugares.find((item) => item.id === id);
    setTrip((current) => ({ ...current, [key === 'lugarRetiroId' ? 'lugarRetiro' : 'lugarDevolucion']: place?.nombre ?? '' }));
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current || addingClient) return;
    setError('');
    if (configurationChanged || tariffChanged || configurationQuery.isFetching || vehiclesQuery.isFetching || vehiclesQuery.isError) return;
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
      descuento: discount,
      configurationRevision: configurationQuery.data.revision,
      ...(uf ? { fechaUfPresupuesto: uf.fecha } : {}),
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
      const code = axios.isAxiosError<{ error?: { code?: string } }>(cause) ? cause.response?.data?.error?.code : undefined;
      if (code === 'RENTAL_CONFIGURATION_CHANGED') setConfigurationChanged(true);
      if (code === 'RENTAL_TARIFF_CHANGED') setTariffChanged(true);
      if (code === 'RENTAL_UF_CHANGED') void ufQuery.refetch();
      setError(getApiErrorMessage(cause, errorMessage));
    } finally {
      submitting.current = false;
    }
  };
  return <>
    <FormDialog id="rental-create" title={title} code="Rent a Car" headerVariant="brand"
      className={`rental-dialog rental-quote-dialog rac-reservation-form${addingClient ? ' [&_.reception-primary-button>svg]:hidden [&_.reception-edit-scroll]:!overflow-hidden' : ''}`}
      headerIcon={<CalendarPlus aria-hidden="true" />} dirty={dirty} pending={mutation.isPending || addingClient} scrollBody
      pendingText={addingClient ? '' : undefined}
      onClose={onClose} onSubmit={submit} submitLabel={submitLabel}
      submitDisabled={!tariff || !configurationQuery.data?.revision || configurationQuery.isError || configurationQuery.isFetching || vehiclesQuery.isFetching || vehiclesQuery.isError || configurationChanged || tariffChanged || Boolean(chargeError)}>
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
        {tariffChanged && <button type="button" className="justify-self-start text-sm font-semibold text-brand-primaryInk underline"
          disabled={vehiclesQuery.isFetching} onClick={async () => {
            const refreshed = await vehiclesQuery.refetch();
            if (refreshed.isError || !refreshed.data) {
              setError(getApiErrorMessage(refreshed.error, 'No se pudo actualizar la tarifa. Conservamos tus datos.')); return;
            }
            setTariffChanged(false); setError('');
            notifySuccess('Tarifa actualizada. Revisa el total antes de guardar.');
          }}>Actualizar tarifa y presupuesto</button>}
        {vehiclesQuery.isError && !tariffChanged && <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
          <p>No se pudieron cargar los vehículos.</p>
          <button type="button" className="mt-2 font-semibold underline" onClick={() => void vehiclesQuery.refetch()}>Reintentar vehículos</button>
        </div>}
        {configurationQuery.isError && <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
          <p>{getApiErrorMessage(configurationQuery.error, 'No se pudo cargar la configuración de arriendos.')}</p>
          <button type="button" className="mt-2 font-semibold underline" onClick={() => void configurationQuery.refetch()}>Reintentar configuración</button>
        </div>}
        {configurationQuery.isPending && <p role="status" className="text-sm text-brand-muted">Cargando configuración…</p>}
        {chargeError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{chargeError}</p>}
        {needsUf && ufQuery.isError && <button type="button" onClick={() => void ufQuery.refetch()}>Reintentar consulta UF</button>}
        <section className="grid gap-3">
          <h3 className="font-bold text-brand-primaryInk">Vehículo</h3>
           <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
             <RentalCategorySelect categories={configuration.categorias} value={categoryFilter} onChange={setCategoryFilter} />
            <div className={field}>
              <label htmlFor="rental-plate">Patente</label>
              <SearchableSelect id="rental-plate" value={vehicleId} listLabel="Patentes de flota"
                clearLabel="Quitar patente" placeholder="Buscar patente" className={rentalInput}
                exactMatch={(option, query) => plateKey(option.label) === plateKey(query)}
                 options={currentVehicles.filter((item) => String(item.id) === vehicleId || matchesRentalCategory(item, categoryFilter)).map((item) => ({
                  value: String(item.id), label: item.patente, description: item.tarifa
                    ? labelVehicle(item) : 'Sin tarifa configurada',
                  keywords: [plateKey(item.patente), labelVehicle(item)],
                }))}
                onChange={(value) => {
                  setDirty(true);
                  setVehicleId(value);
                  setFees([]);
                  setExtras([]);
                }} />
            </div>
            <label className={field}>Tipo de vehículo<input className={`${rentalInput} bg-slate-50`} readOnly value={tariff?.tipoVehiculo ?? ''} /></label>
            <label className={field}>Modelo<input className={`${rentalInput} bg-slate-50`} readOnly value={vehicle ? labelVehicle(vehicle) : ''} /></label>
          </div>
          {vehicle?.categoriaRentacarNombre && <p className="text-sm text-brand-muted">Categoría de Flota: {vehicle.categoriaRentacarNombre}</p>}
           {vehicle && !tariff && <p role="status" className="text-sm text-amber-800">Revisa la categoría en Flota y su precio en Tarifas.</p>}
          {!currentVehicles.length && <p role="status" className="text-sm text-brand-muted">Aún no hay vehículos disponibles en Flota.</p>}
        </section>
        <section className="grid gap-3 border-t border-brand-line pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold text-brand-primaryInk">Cliente</h3>
            {canAddClient && <button type="button" className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-brand-line bg-white px-3 py-2 text-sm font-semibold text-brand-primaryInk hover:bg-brand-pale disabled:opacity-50" onClick={() => setAddingClient(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" /> Agregar cliente
            </button>}
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-brand-muted" aria-hidden="true" />
             <input type="search" aria-label="Buscar cliente" placeholder="Nombre, RUT, correo, teléfono o dirección"
              className={`${rentalInput} pl-9`} value={search} onChange={(event) => setSearch(event.target.value)} maxLength={100} />
            {search.trim().length >= 2 && (
              <div className="mt-1 max-h-36 overflow-y-auto rounded-xl border border-brand-line bg-white">
                {clientResults.map((client) => (
                   <button type="button" key={`${client.origen ?? 'general'}-${client.id}`} className="block w-full px-3 py-2 text-left text-sm text-brand-primaryInk hover:bg-brand-pale"
                     onClick={() => selectClient(client)}>
                     <span className="block font-semibold">{client.nombre}{client.origen === 'rent_a_car' ? ' · Rent a Car' : ''}</span>
                     <span className="block break-words text-xs text-brand-muted">{[client.rut, client.email, client.telefono].filter(Boolean).join(' · ')}</span>
                   </button>
                ))}
                {!clientResults.length && <p className="p-2 text-sm text-brand-muted">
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
          <div className="rental-quote-durations" role="group" aria-label="Duración rápida">
            {durationOptions.map(([duration, label]) => <button type="button" key={duration} disabled={!start}
              aria-pressed={Boolean(start && end && end.getTime() - start.getTime() === duration * 86_400_000)}
              onClick={() => {
                if (!start) return;
                setTrip((current) => ({ ...current, devolucion: toRentalLocalTime(new Date(start.getTime() + duration * 86_400_000)) }));
                setDirty(true);
              }}>{label}</button>)}
          </div>
          <RentalDateRangeField retiro={trip.retiro} devolucion={trip.devolucion} vehicleId={vehicle?.id}
            showAvailability={Boolean(configurationQuery.data)}
            onChange={(range) => { setTrip((current) => ({ ...current, ...range })); setDirty(true); }}>
            {days > 0 && <p className="rental-quote-duration-summary" aria-live="polite">{days} {days === 1 ? 'día' : 'días'} de arriendo</p>}
            {start && end && days <= 0 && <p role="alert" className="rental-quote-error">La devolución debe ser posterior al retiro.</p>}
            <div className="rental-quote-places">
              {([['lugarRetiroId', 'lugarRetiro', 'retiro', 'entrega'], ['lugarDevolucionId', 'lugarDevolucion', 'devolución', 'devolucion']] as const).map(([idKey, nameKey, label, fee]) => (
                <div key={idKey} className="rental-quote-leg">
                  <label className={field}>Lugar de {label}<select className={rentalInput} value={places[idKey]} onChange={(event) => selectPlace(idKey, event.target.value)}>
                    <option value="">Dirección libre</option>
                    {configuration.lugares.filter((place) => place.activo).map((place) => {
                      const charge = resolveRentalLocationCharge(place, fee, schedules[idKey], tariff?.incluidos?.includes(fee));
                      return <option key={place.id} value={place.id}>{place.nombre} · {charge.incluido ? 'Incluido' : formatClp(charge.precioUnitario)}</option>;
                    })}
                    {places[idKey] && !configuration.lugares.some((place) => place.id === places[idKey] && place.activo) && <option value={places[idKey]}>Lugar no disponible</option>}
                  </select></label>
                   {hours ? <p className="rental-quote-muted" aria-live="polite" aria-label={`Cargo de ${label}`}>
                     <span>{RENTAL_SCHEDULE_LABELS[schedules[idKey]]}</span>
                     {charges && resolvedPlaces[idKey] && <> · <strong>{formatClp(charges.cargos[fee] ?? 0)}</strong>
                       {charges.cargosDetalle.find((line) => line.conceptoId === fee)?.incluido && ' · Incluido'}
                     </>}
                   </p>
                     : resolvedPlaces[idKey] && <RentalLocationScheduleSelect title={label} value={schedules[idKey]}
                       onChange={(value) => { setManualSchedules((current) => ({ ...current, [idKey]: value })); setDirty(true); }} />}
                  {!places[idKey] && <label className={`${field} col-span-full`}>Dirección de {label}<input required maxLength={180} className={rentalInput} value={trip[nameKey]}
                    onChange={(event) => setTrip({ ...trip, [nameKey]: event.target.value })} /></label>}
                </div>
              ))}
            </div>
          </RentalDateRangeField>
          <label className={field}>Observaciones<textarea className={`${rentalInput} h-auto py-2`} rows={2}
            maxLength={2000} value={trip.notas} onChange={(event) => setTrip({ ...trip, notas: event.target.value })} /></label>
        </section>
        <section className="grid gap-3 rounded-2xl bg-brand-pale p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={field} htmlFor="rental-price">Precio por 24 horas
              <CurrencyInput id="rental-price" className={rentalInput} value={price} disabled={!tariff}
                onChange={(value) => { setPriceOverride(value.slice(0, 9)); setDirty(true); }} />
            </label>
            <div className="flex items-end justify-between gap-3 text-brand-primaryInk">
              <span className="text-sm">{days} {days === 1 ? 'bloque' : 'bloques'} de 24 h</span>
              <div className="text-right" role="group" aria-label="Total de la reserva">
                <dl className="mb-1 grid gap-1 text-xs font-normal">
                  <div className="flex justify-between gap-4"><dt>Neto</dt><dd>{formatClp(budget.neto)}</dd></div>
                  <div className="flex justify-between gap-4"><dt>IVA (19%)</dt><dd>{formatClp(budget.iva)}</dd></div>
                </dl>
                <span className="block text-xs">Total de la reserva</span><strong className="text-xl">{formatClp(budget.total)}</strong>
              </div>
            </div>
          </div>
          {subject === 'reserva' && charges && !chargeError && (
            <dl className="grid gap-2 border-t border-brand-line pt-3 text-sm text-brand-primaryInk sm:grid-cols-2">
              <div className="flex flex-wrap justify-between gap-x-2"><dt>Abono requerido</dt><dd className="font-semibold">{formatClp(budget.abono)}</dd></div>
              <div className="flex flex-wrap justify-between gap-x-2"><dt>Saldo después del abono</dt><dd className="font-semibold">{formatClp(budget.saldo)}</dd></div>
            </dl>
          )}
          {tariff && <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-brand-primaryInk">
            <span>{priceOverride === null ? 'Precio diario de tarifa' : 'Precio editado'}</span>
            <button type="button" className="font-semibold underline" onClick={() => { setPriceOverride(null); setDirty(true); }}>Usar precio de tarifa</button>
          </div>}
          <RentalDiscountEditor value={discount} tariff={tariff} days={days} disabled={!tariff}
            onChange={(value) => { setDiscount(value); setDirty(true); }} />
          <RentalInsuranceSelect id="rental-insurance" insurances={insurances} tariff={tariff}
            categoriaRentacar={tariff?.categoriaRentacar} value={seguroId} days={days}
            onChange={(value) => { setSeguroId(value); setDirty(true); }} />
          {tariff && <div className="grid gap-2 sm:grid-cols-2">
            {visibleConcepts.filter((concept) => concept.activo).map((concept) => {
              const legacy = RENTAL_FEES.find((fee) => fee === concept.id);
              const automatic = Boolean(legacy && autoFees.includes(legacy));
              const location = legacy === 'entrega' || legacy === 'devolucion';
              const fixed = automatic || (location && Boolean(tariff.incluidos?.includes(legacy)));
              const selected = legacy ? fixed || selectedFees.includes(legacy) : extras.some((extra) => extra.conceptoId === concept.id);
              const quantity = extras.find((extra) => extra.conceptoId === concept.id)?.cantidad ?? 1;
              let amount = 0;
              let included = false;
              try {
                const result = calculateRentalCharges(configuration, tariff, days || 1, { ...selection, cargos: legacy ? [legacy] : [], extras: legacy ? [] : [{ conceptoId: concept.id, cantidad: quantity }] }, uf);
                amount = legacy ? result.cargos[legacy] ?? 0 : result.adicionales[0]?.total ?? 0;
                if (location) included = Boolean(result.cargosDetalle.find(({ conceptoId }) => conceptoId === legacy)?.incluido);
              }
              catch { /* A selected unavailable place is reported above. */ }
              return <div key={concept.id} className="grid content-start gap-1 text-sm text-brand-primaryInk">
                <label className="flex items-center gap-2"><input type="checkbox" className="accent-brand-primary" checked={selected} disabled={fixed}
                  onChange={(event) => {
                    if (legacy) setFees(event.target.checked ? [...fees, legacy] : fees.filter((item) => item !== legacy));
                    else setExtras(event.target.checked ? [...extras, { conceptoId: concept.id, cantidad: 1 }] : extras.filter((item) => item.conceptoId !== concept.id));
                  }} />{concept.nombre} · {formatClp(amount)}{concept.cobro === 'diario' ? ` · ${days || 1} días` : ''}{included ? ' · Incluido' : automatic ? ' · Por lugar' : ''}
                </label>
                {!legacy && selected && <label className="flex items-center gap-2 text-xs">Cantidad de {concept.nombre}<input type="number" min={1} max={99} step={1}
                  className={`${rentalInput} !w-20`} value={quantity} onChange={(event) => setExtras(extras.map((extra) => extra.conceptoId === concept.id
                    ? { ...extra, cantidad: Number(event.target.value) } : extra))} /></label>}
              </div>;
            })}
            {selectedFees.filter((fee) => !configuration.conceptos.some((concept) => concept.id === fee && concept.activo)).map((fee) => <button type="button" key={fee} className="text-left text-sm underline"
              onClick={() => setFees(fees.filter((item) => item !== fee))}>Quitar cargo no disponible: {fee}</button>)}
            {selectedExtras.filter((extra) => !configuration.conceptos.some((concept) => concept.id === extra.conceptoId && concept.activo)).map((extra) => <button type="button" key={extra.conceptoId} className="text-left text-sm underline"
              onClick={() => setExtras(extras.filter((item) => item.conceptoId !== extra.conceptoId))}>Quitar extra no disponible: {extra.conceptoId}</button>)}
          </div>}
        </section>
      </div>
    </FormDialog>
    {addingClient && <RentalQuotationClientDialog initial={{ nombre: contact.nombre || search.trim(), rut: contact.rut,
      email: contact.email, telefono: contact.telefono }} onClose={() => setAddingClient(false)} onCreated={applyCreatedClient} />}
  </>;
}
