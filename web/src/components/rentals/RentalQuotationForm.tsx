import {
  calculateRentalCharges, calculateRentalRent, createRentalQuotationSchema, formatRentalUfAmount, fromRentalLocalTime, getRentalDailyPrice, getRentalDays, getRentalLocationPrice, rentalNeedsUf, RENTAL_FEES, RENTAL_VEHICLE_SIZES,
  toRentalLocalTime,
} from '@unithor/shared';
import axios from 'axios';
import { CalendarDays, CarFront, Check, FileText, PackagePlus, Search, UserRound } from 'lucide-react';
import { useState } from 'react';

import { rentalInput } from './rental-style';
import RentalInsuranceSelect from './RentalInsuranceSelect';
import RentalLocationScheduleSelect from './RentalLocationScheduleSelect';
import { RentalQuotationBudget } from './RentalQuotationSummary';
import { useRentalConfiguration, useRentalUf } from '../../hooks/useRentalConfiguration';
import { useCreateRentalQuotation, useUpdateRentalQuotation } from '../../hooks/useRentalQuotations';
import { useRentalClientSearch, useRentalVehicles } from '../../hooks/useRentals';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp } from '../../lib/formatters';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';
import { notifySuccess } from '../../stores/toast.store';
import CurrencyInput from '../common/CurrencyInput';
import FormDialog from '../common/FormDialog';

import './rental-quotations.css';
import './rental-dialog.css';

import type { RentalBookingDetails, RentalExtraSelection, RentalFee, RentalLocationSchedule, RentalQuotation, RentalVehicle } from '@unithor/shared';
import type { FormEvent } from 'react';

const field = 'grid min-w-0 gap-1 text-sm font-semibold text-brand-primaryInk';
const vehicleName = (vehicle: RentalVehicle) => [vehicle.marca, vehicle.modelo].filter(Boolean).join(' ');
const searchable = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase();
const durationOptions = [[1, '1 día'], [7, '1 semana'], [30, '30 días']] as const;
const quoteSections = [
  ['vehiculo', 'Vehículo', CarFront], ['viaje', 'Fechas y lugares', CalendarDays],
  ['servicios', 'Servicios', PackagePlus], ['cliente', 'Cliente', UserRound],
] as const;
const tripLegs = [
  ['retiro', 'lugarRetiroId', 'lugarRetiro', 'Retiro', 'Lugar de retiro', 'Fecha y hora de retiro', 'entrega'],
  ['devolucion', 'lugarDevolucionId', 'lugarDevolucion', 'Devolución', 'Lugar de devolución', 'Fecha y hora de devolución', 'devolucion'],
] as const;

// Only use the protected fleet photo supplied by the API, never remote pictures.
function photoUrl(vehicle: RentalVehicle) {
  if (!vehicle.fotoUrl) return null;
  try {
    const url = new URL(vehicle.fotoUrl, window.location.origin);
    return url.origin === window.location.origin && url.pathname === `/api/rent-a-car/vehicles/${vehicle.id}/photo`
      ? `${url.pathname}${url.search}` : null;
  } catch { return null; }
}

function VehiclePhoto({ vehicle, onExpand }: { vehicle: RentalVehicle; onExpand: (vehicle: RentalVehicle) => void }) {
  const [failed, setFailed] = useState(false);
  const src = photoUrl(vehicle);
  return src && !failed
    ? <button type="button" className="rental-quote-thumb" aria-label={`Ampliar foto de ${vehicle.patente}`} onClick={() => onExpand(vehicle)}>
      <img src={src} alt={`${vehicleName(vehicle)} · ${vehicle.patente}`} loading="lazy" onError={() => setFailed(true)} />
    </button>
    : <span className="rental-quote-thumb rental-quote-no-photo"><CarFront aria-hidden="true" /><span>Sin foto</span></span>;
}

export default function RentalQuotationForm({ vehicles, quote, onClose, onSaved }: {
  vehicles: RentalVehicle[];
  quote?: RentalQuotation;
  onClose: () => void;
  onSaved?: (quote: RentalQuotation) => void;
}) {
  const [sourceQuote] = useState(quote);
  const input = sourceQuote?.input;
  const [requestId] = useState(() => input?.requestId ?? crypto.randomUUID());
  const [initialRevision] = useState(quote?.revision);
  const [vehicleId, setVehicleId] = useState(input?.fleetVehicleId ?? 0);
  const [priceOverride, setPriceOverride] = useState<string | null>(input ? String(input.precioDiario) : null);
  const [seguroId, setSeguroId] = useState<string | null>(input?.seguroId ?? null);
  const [fees, setFees] = useState<RentalFee[]>(() => [...(input?.cargos ?? [])]);
  const [extras, setExtras] = useState<RentalExtraSelection[]>(() => (input?.extras ?? []).map((extra) => ({ ...extra })));
  const [places, setPlaces] = useState({ lugarRetiroId: input?.lugarRetiroId ?? '', lugarDevolucionId: input?.lugarDevolucionId ?? '' });
  const [schedules, setSchedules] = useState<Record<keyof typeof places, RentalLocationSchedule>>({
    lugarRetiroId: input?.horarioRetiro ?? 'normal', lugarDevolucionId: input?.horarioDevolucion ?? 'normal',
  });
  const [contact, setContact] = useState({ clientId: input?.clientId ?? null, nombre: input?.nombre ?? '', rut: input?.rut ?? '', email: input?.email ?? '', telefono: input?.telefono ?? '' });
  const [trip, setTrip] = useState(() => {
    const now = Math.ceil((Date.now() + 45 * 60_000) / 900_000) * 900_000;
    return {
      retiro: toRentalLocalTime(new Date(input?.retiroAt ?? now)),
      devolucion: toRentalLocalTime(new Date(input?.devolucionAt ?? now + 86_400_000)),
      lugarRetiro: input?.lugarRetiro ?? 'Central', lugarDevolucion: input?.lugarDevolucion ?? 'Central', notas: input?.notas ?? '',
    };
  });
  const [search, setSearch] = useState('');
  const [vehicleFilters, setVehicleFilters] = useState({ q: '', tipo: '', tamano: '' });
  const [expanded, setExpanded] = useState<RentalVehicle | null>(null);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [configurationChanged, setConfigurationChanged] = useState(false);
  const [tariffChanged, setTariffChanged] = useState(false);
  const [revisionConflict, setRevisionConflict] = useState(false);
  const create = useCreateRentalQuotation();
  const update = useUpdateRentalQuotation();
  const configurationQuery = useRentalConfiguration();
  const vehiclesQuery = useRentalVehicles(false);
  const currentVehicles = vehiclesQuery.data ?? vehicles;
  const configuration = configurationQuery.data?.configuration;
  const insurances = configuration?.seguros ?? [];
  const hasInsurances = insurances.length > 0;
  const clients = useRentalClientSearch(search);
  const user = useAuthStore((state) => state.user);
  const allowed = Boolean(user && hasUserPermission(user, 'rent_a_car', 'read') && hasUserPermission(user, 'rent_a_car', quote ? 'update' : 'create'))
    && (!quote || quote.estado === 'cotizada');
  const pending = create.isPending || update.isPending;
  const vehicle = currentVehicles.find(({ id }) => id === vehicleId);
  const tariff = vehicle?.tarifa ? { ...vehicle.tarifa,
    categoriaRentacar: vehicle.categoriaRentacar === undefined ? vehicle.tarifa.categoriaRentacar : vehicle.categoriaRentacar,
    categoriaRentacarNombre: vehicle.categoriaRentacar === null ? null : vehicle.categoriaRentacarNombre ?? vehicle.tarifa.categoriaRentacarNombre,
  } : undefined;
  const start = fromRentalLocalTime(trip.retiro);
  const end = fromRentalLocalTime(trip.devolucion);
  const days = start && end ? getRentalDays(start, end) : 0;
  const price = priceOverride ?? (tariff ? String(getRentalDailyPrice(tariff, days || 1)) : '');
  const effectiveSeguroId = seguroId ?? tariff?.seguroIncluidoId ?? null;
  const visibleConcepts = configuration?.conceptos.filter((concept) => !hasInsurances || concept.categoria !== 'seguro' && concept.id !== 'seguro') ?? [];
  const selectedExtras = extras.filter((extra) => !hasInsurances || !configuration?.conceptos.some((concept) => concept.id === extra.conceptoId && concept.categoria === 'seguro'));
  const autoFees: RentalFee[] = [];
  if (getRentalLocationPrice(configuration?.lugares.find((place) => place.id === places.lugarRetiroId && place.activo), 'entrega', schedules.lugarRetiroId) > 0) autoFees.push('entrega');
  if (getRentalLocationPrice(configuration?.lugares.find((place) => place.id === places.lugarDevolucionId && place.activo), 'devolucion', schedules.lugarDevolucionId) > 0) autoFees.push('devolucion');
  const selection = {
    cargos: [...new Set([...fees, ...autoFees])].filter((fee) => !hasInsurances || fee !== 'seguro'), extras: selectedExtras,
    ...(hasInsurances || effectiveSeguroId ? { seguroId } : {}),
    ...(places.lugarRetiroId ? { lugarRetiroId: places.lugarRetiroId } : {}),
    ...(places.lugarDevolucionId ? { lugarDevolucionId: places.lugarDevolucionId } : {}),
    ...(places.lugarRetiroId && schedules.lugarRetiroId !== 'normal' ? { horarioRetiro: schedules.lugarRetiroId } : {}),
    ...(places.lugarDevolucionId && schedules.lugarDevolucionId !== 'normal' ? { horarioDevolucion: schedules.lugarDevolucionId } : {}),
  };
  const needsUf = rentalNeedsUf(configuration, tariff, days, Number(price), selectedExtras);
  const ufQuery = useRentalUf(needsUf);
  const uf = needsUf ? ufQuery.data ?? null : null;
  let budget: RentalBookingDetails | null = null;
  let chargeError = '';
  try {
    if (configuration) {
      for (const id of Object.values(places).filter(Boolean)) {
        if (!configuration.lugares.some((place) => place.id === id && place.activo)) throw new Error('El lugar seleccionado ya no está disponible. Selecciona otro lugar.');
      }
      if (needsUf && !uf) throw new Error(ufQuery.isError
        ? 'No se pudo obtener el valor de la UF. Reintenta antes de guardar.'
        : 'Cargando el valor de la UF…');
      if (tariff && days > 0 && Number.isInteger(Number(price)) && Number(price) > 0) {
        const charges = calculateRentalCharges(configuration, tariff, days, selection, uf);
        const renta = calculateRentalRent({
          days, dailyPrice: Number(price), weeklyPrice: tariff.precioSemanal, monthlyUf: tariff.precioMensualUF,
          uf, useBlocks: Number(price) === getRentalDailyPrice(tariff, days),
        });
        const total = renta.subtotal + charges.total;
        if (!Number.isSafeInteger(total) || total > 999_999_999) throw new Error('El total supera el máximo permitido.');
        budget = { ...contact, ...trip, precioDiario: Number(price), patente: vehicle!.patente, vehiculo: vehicleName(vehicle!),
          tipoVehiculo: tariff.tipoVehiculo, tamano: tariff.tamano, dias: days,
          ...(renta.meses || renta.semanas ? { renta } : {}), ...(uf ? { uf } : {}),
          categoriaRentacar: tariff.categoriaRentacar, categoriaRentacarNombre: tariff.categoriaRentacarNombre,
          tarifaId: tariff.tarifaId, tarifaNombre: tariff.tarifaNombre, ...charges, total };
      }
    }
  } catch (cause) { chargeError = cause instanceof Error ? cause.message : 'Revisa los cargos seleccionados.'; }
  const modes = Object.fromEntries((configuration?.conceptos ?? []).map((concept) => [concept.id, concept.cobro]));
  const availableVehicles = currentVehicles.filter((item) => item.tarifa);
  const visibleVehicles = availableVehicles.filter((item) =>
    (!vehicleFilters.tipo || item.tarifa?.tipoVehiculo === vehicleFilters.tipo)
    && (!vehicleFilters.tamano || item.tarifa?.tamano === vehicleFilters.tamano)
    && searchable([item.patente, item.marca, item.modelo, item.sucursal, item.tarifa?.tipoVehiculo].join(' ')).includes(searchable(vehicleFilters.q.trim())),
  );
  const disabled = !allowed || !budget || !configurationQuery.data?.revision || configurationQuery.isError
    || configurationQuery.isFetching || vehiclesQuery.isFetching || vehiclesQuery.isError || configurationChanged || tariffChanged || revisionConflict || Boolean(chargeError);
  const selectPlace = (key: keyof typeof places, id: string) => {
    setPlaces((current) => ({ ...current, [key]: id }));
    setFees((current) => current.filter((fee) => fee !== (key === 'lugarRetiroId' ? 'entrega' : 'devolucion')));
    const place = configuration?.lugares.find((item) => item.id === id);
    if (place) setTrip((current) => ({ ...current, [key === 'lugarRetiroId' ? 'lugarRetiro' : 'lugarDevolucion']: place.nombre }));
    setDirty(true);
  };
  const setDuration = (duration: number) => {
    if (!start) return;
    setTrip((current) => ({
      ...current, devolucion: toRentalLocalTime(new Date(start.getTime() + duration * 86_400_000)),
    }));
    setDirty(true);
  };
  const copyPickup = () => {
    setPlaces((current) => ({ ...current, lugarDevolucionId: current.lugarRetiroId }));
    setTrip((current) => ({ ...current, lugarDevolucion: current.lugarRetiro }));
    setFees((current) => current.filter((fee) => fee !== 'devolucion'));
    setDirty(true);
  };
  const goTo = (section: string) => {
    const target = document.getElementById(`rental-quote-${section}`);
    target?.scrollIntoView?.({ block: 'start' });
    target?.focus({ preventScroll: true });
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending || disabled || !start || !end || !configurationQuery.data) return;
    setError('');
    const parsed = createRentalQuotationSchema.safeParse({
      ...contact, requestId, fleetVehicleId: vehicleId, precioDiario: Number(price), ...selection,
      configurationRevision: configurationQuery.data.revision,
      ...(uf ? { fechaUfPresupuesto: uf.fecha } : {}),
      ...(vehicle?.tariffRevision ? { tariffRevision: vehicle.tariffRevision } : {}),
      retiroAt: start.toISOString(), devolucionAt: end.toISOString(),
      lugarRetiro: trip.lugarRetiro, lugarDevolucion: trip.lugarDevolucion, notas: trip.notas,
    });
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? 'Revisa los datos de la cotización.'); return; }
    try {
      const saved = quote
        ? await update.mutateAsync({ id: quote.id, revision: initialRevision!, input: parsed.data })
        : await create.mutateAsync(parsed.data);
      notifySuccess(quote ? 'Cotización actualizada.' : 'Cotización guardada.');
      onSaved?.(saved);
      onClose();
    } catch (cause) {
      const code = axios.isAxiosError<{ error?: { code?: string } }>(cause) ? cause.response?.data?.error?.code : undefined;
      if (code === 'RENTAL_CONFIGURATION_CHANGED') {
        setConfigurationChanged(true);
      } else if (code === 'RENTAL_TARIFF_CHANGED') { setTariffChanged(true); }
      else if (code === 'RENTAL_UF_CHANGED') { void ufQuery.refetch(); }
      else if (code === 'RENTAL_QUOTATION_REVISION' || code === 'RENTAL_QUOTATION_CLOSED') { setRevisionConflict(true); }
      setError(getApiErrorMessage(cause, 'No se pudo guardar la cotización.'));
    }
  };
  return <>
    <FormDialog id="rental-quotation-form" title={quote ? 'Editar cotización' : 'Nueva cotización'} code={quote?.codigo ?? 'Rent a Car'}
      headerVariant="brand" headerIcon={<FileText aria-hidden="true" />} className="rental-dialog rental-quote-dialog" scrollBody
      dirty={dirty} pending={pending} onClose={onClose} onSubmit={submit}
      submitLabel={quote ? 'Guardar cambios' : 'Guardar cotización'} submitDisabled={disabled}>
      <div className="rental-quote-form" onChange={() => setDirty(true)}>
        {error && <p role="alert" className="rental-quote-error">{error}</p>}
        {needsUf && ufQuery.isError && <button type="button" onClick={() => void ufQuery.refetch()}>Reintentar consulta UF</button>}
        {revisionConflict && <p role="alert" className="rental-quote-error">La cotización cambió. Conservamos tus campos; cierra y abre la versión actual para revisarla antes de editar.</p>}
        {!allowed && <p role="alert" className="rental-quote-error">Esta cotización no se puede editar.</p>}
        {vehiclesQuery.isFetching && <p role="status" className="rental-quote-muted">Cargando vehículos…</p>}
        {vehiclesQuery.isError && !tariffChanged && <div role="alert" className="rental-quote-error">
          <p>No se pudieron cargar los vehículos.</p>
          <button type="button" className="font-semibold underline" onClick={() => void vehiclesQuery.refetch()}>Reintentar vehículos</button>
        </div>}
        {tariffChanged && <button type="button" className="insights-secondary" disabled={vehiclesQuery.isFetching}
          onClick={async () => {
            const result = await vehiclesQuery.refetch();
            if (result.isError || !result.data) {
              setError(getApiErrorMessage(result.error, 'No se pudo actualizar la tarifa. Conservamos tus datos.')); return;
            }
            setTariffChanged(false); setError('');
            notifySuccess('Tarifa actualizada. Revisa el presupuesto y vuelve a guardar.');
          }}>Actualizar tarifa y presupuesto</button>}
        {configurationChanged && <button type="button" className="insights-secondary" disabled={configurationQuery.isFetching}
          onClick={async () => {
            const result = await configurationQuery.refetch();
            if (result.isError || !result.data) return;
            setConfigurationChanged(false); setError('');
            notifySuccess('Servicios actualizados. Revisa el total y vuelve a guardar.');
          }}>Actualizar servicios y total</button>}
        {configurationQuery.isError && <div role="alert" className="rental-quote-error">
          <p>{getApiErrorMessage(configurationQuery.error, 'No se pudo cargar la configuración de arriendos.')}</p>
          <button type="button" className="font-semibold underline" onClick={() => void configurationQuery.refetch()}>Reintentar configuración</button>
        </div>}
        {configurationQuery.isPending && <p role="status" className="rental-quote-muted">Cargando configuración…</p>}
        {chargeError && <p role="alert" className="rental-quote-error">{chargeError}</p>}
         <nav className="rental-quote-jump" aria-label="Secciones de la cotización">
           <div className="rental-quote-jump-links">
             {quoteSections.map(([id, label, Icon]) => <button key={id} type="button" onClick={() => goTo(id)}>
               <Icon aria-hidden="true" />{label}
             </button>)}
           </div>
           <button type="button" className="rental-quote-preview-link" onClick={() => goTo('presupuesto')}>
             <FileText aria-hidden="true" />{budget ? `Total ${formatClp(budget.total)}` : 'Presupuesto'}
           </button>
         </nav>
         <div className="rental-quote-layout">
         <div className="rental-quote-fields">
         <section className="rental-quote-section" id="rental-quote-vehiculo" tabIndex={-1} aria-labelledby="rental-quote-vehicle-heading">
           <div className="rental-quote-section-title">
             <h3 id="rental-quote-vehicle-heading">Vehículo</h3>
             <span className="rental-quote-muted">{visibleVehicles.length} de {availableVehicles.length} con tarifa</span>
           </div>
          <div className="rental-quote-vehicle-filters">
            <label className={field}>Buscar vehículo<input type="search" className={rentalInput} maxLength={100} placeholder="Patente o modelo"
              value={vehicleFilters.q} onChange={(event) => setVehicleFilters({ ...vehicleFilters, q: event.target.value })} /></label>
            <label className={field}>Tipo<select className={rentalInput} value={vehicleFilters.tipo}
              onChange={(event) => setVehicleFilters({ ...vehicleFilters, tipo: event.target.value })}>
              <option value="">Todos</option>{[...new Set(availableVehicles.map((item) => item.tarifa!.tipoVehiculo))].sort().map((type) => <option key={type}>{type}</option>)}
            </select></label>
            <label className={field}>Tamaño<select className={rentalInput} value={vehicleFilters.tamano}
              onChange={(event) => setVehicleFilters({ ...vehicleFilters, tamano: event.target.value })}>
              <option value="">Todos</option>{RENTAL_VEHICLE_SIZES.map((size) => <option key={size}>{size}</option>)}
            </select></label>
          </div>
           {vehicle && <p className="rental-quote-selected"><Check aria-hidden="true" /> <strong>{vehicle.patente} · {vehicleName(vehicle)}</strong>
            {tariff && <> · {tariff.tipoVehiculo}{tariff.tamano ? ` · ${tariff.tamano}` : ''}
              {tariff.tarifaNombre ? ` · Tarifa ${tariff.tarifaNombre}` : ' · Precio propio'}</>}</p>}
          {vehicle?.categoriaRentacarNombre && <p className="rental-quote-muted">Categoría de Flota: {vehicle.categoriaRentacarNombre}</p>}
          {vehicleId > 0 && !tariff && <p role="alert" className="rental-quote-error">El vehículo guardado ya no está activo con tarifa. Selecciona otro para guardar.</p>}
          <div className="rental-quote-vehicles" role="group" aria-label="Vehículos con tarifa">
            {visibleVehicles.map((item) => <article key={item.id} className={`rental-quote-vehicle ${vehicleId === item.id ? 'is-selected' : ''}`}>
              <VehiclePhoto vehicle={item} onExpand={setExpanded} />
              <button type="button" className="rental-quote-vehicle-select" aria-pressed={vehicleId === item.id}
                aria-label={`Seleccionar ${item.patente} · ${vehicleName(item)}`} onClick={() => {
                  if (vehicleId !== item.id) { setVehicleId(item.id); setDirty(true); }
                }}>
                <strong>{item.patente}</strong><span>{vehicleName(item)}</span>
                <small>{item.tarifa!.tipoVehiculo}{item.tarifa!.tamano ? ` · ${item.tarifa!.tamano}` : ''}
                  {item.tarifa!.tarifaNombre ? ` · ${item.tarifa!.tarifaNombre}` : ''}</small>
                 <span className="font-semibold">{formatClp(getRentalDailyPrice(item.tarifa!, days || 1))} / 24 h</span>
                 {Boolean(item.tarifa?.precioSemanal) && <small>{formatClp(item.tarifa!.precioSemanal!)} / semana</small>}
                 {Boolean(item.tarifa?.precioMensualUF) && <small>{formatRentalUfAmount(item.tarifa!.precioMensualUF!)} UF / 30 días</small>}
              </button>
            </article>)}
          </div>
          {!visibleVehicles.length && !vehiclesQuery.isFetching && !vehiclesQuery.isError && <p role="status" className="rental-quote-muted">Sin vehículos activos con tarifa para estos filtros.</p>}
          <label className={field} htmlFor="rental-quote-price">Precio por 24 horas
            <CurrencyInput id="rental-quote-price" className={rentalInput} value={price} disabled={!tariff}
              onChange={(value) => { setPriceOverride(value.slice(0, 9)); setDirty(true); }} />
          </label>
          {tariff && <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-brand-primaryInk">
            <span>{priceOverride === null ? 'Precio de tarifa según duración' : 'Precio editado'}</span>
            <button type="button" className="font-semibold underline" onClick={() => { setPriceOverride(null); setDirty(true); }}>Usar precio de tarifa</button>
          </div>}
        </section>
         <section className="rental-quote-section" id="rental-quote-viaje" tabIndex={-1} aria-labelledby="rental-quote-trip-heading">
           <h3 id="rental-quote-trip-heading">Retiro y devolución <span className="rental-quote-muted">· Hora de Chile</span></h3>
           <div className="rental-quote-durations" role="group" aria-label="Duración rápida">
             {durationOptions.map(([duration, label]) => <button type="button" key={duration} disabled={!start}
               aria-pressed={Boolean(start && end && end.getTime() - start.getTime() === duration * 86_400_000)}
               onClick={() => setDuration(duration)}>{label}</button>)}
             {days > 0 && <span>{days} {days === 1 ? 'bloque' : 'bloques'} de 24 h</span>}
           </div>
           <div className="rental-quote-grid">
             {tripLegs.map(([dateKey, idKey, nameKey, leg, title, dateLabel, fee]) =>
               <fieldset key={idKey} className="rental-quote-leg">
                 <legend>{leg}</legend>
                 <label className={field}>{dateLabel}<input required type="datetime-local" className={rentalInput} value={trip[dateKey]}
                   onChange={(event) => setTrip({ ...trip, [dateKey]: event.target.value })} /></label>
                <label className={field}>{title} configurado<select className={rentalInput} value={places[idKey]} onChange={(event) => selectPlace(idKey, event.target.value)}>
                  <option value="">Dirección libre</option>
                   {configuration?.lugares.filter((place) => place.activo).map((place) => <option key={place.id} value={place.id}>{place.nombre} · {formatClp(getRentalLocationPrice(place, fee, schedules[idKey]))}</option>)}
                  {places[idKey] && !configuration?.lugares.some((place) => place.id === places[idKey] && place.activo) && <option value={places[idKey]}>Lugar no disponible</option>}
                 </select></label>
                 {places[idKey] && <RentalLocationScheduleSelect title={title} value={schedules[idKey]}
                   onChange={(value) => setSchedules((current) => ({ ...current, [idKey]: value }))} />}
                {!places[idKey] && <label className={field}>{title}<input required maxLength={180} className={rentalInput} value={trip[nameKey]}
                  onChange={(event) => setTrip({ ...trip, [nameKey]: event.target.value })} /></label>}
                 {idKey === 'lugarDevolucionId' && <button type="button" className="rental-quote-copy-place" onClick={copyPickup}>
                   Usar lugar de retiro
                 </button>}
               </fieldset>)}
          </div>
          {start && end && days <= 0 && <p role="alert" className="rental-quote-error">La devolución debe ser posterior al retiro.</p>}
        </section>
         <section className="rental-quote-section" id="rental-quote-servicios" tabIndex={-1} aria-labelledby="rental-quote-services-heading">
           <h3 id="rental-quote-services-heading">Servicios y extras</h3>
          <RentalInsuranceSelect id="rental-quote-insurance" insurances={insurances} tariff={tariff}
            categoriaRentacar={tariff?.categoriaRentacar} value={seguroId} days={days}
            onChange={(value) => { setSeguroId(value); setDirty(true); }} />
          <div className="rental-quote-grid">
            {visibleConcepts.filter((concept) => concept.activo).map((concept) => {
              const legacy = RENTAL_FEES.find((fee) => fee === concept.id);
              const selected = legacy ? selection.cargos.includes(legacy) : extras.some((extra) => extra.conceptoId === concept.id);
              const automatic = Boolean(legacy && autoFees.includes(legacy));
              const quantity = extras.find((extra) => extra.conceptoId === concept.id)?.cantidad ?? 1;
              let unit: number | undefined;
              if (tariff && configuration) {
                try {
                  const result = calculateRentalCharges(configuration, tariff, 1, { ...selection,
                    cargos: legacy ? [legacy] : [], extras: legacy ? [] : [{ conceptoId: concept.id, cantidad: 1 }] });
                  unit = legacy ? result.cargos[legacy] ?? 0 : result.adicionales[0]?.total;
                } catch { /* The invalid selection is shown above and blocks saving. */ }
              }
               return <div key={concept.id} className={`rental-quote-extra${selected ? ' is-selected' : ''}`}>
                <label><input type="checkbox" checked={selected} disabled={automatic || !tariff}
                  onChange={(event) => {
                    if (legacy) setFees(event.target.checked ? [...fees, legacy] : fees.filter((fee) => fee !== legacy));
                    else setExtras(event.target.checked ? [...extras, { conceptoId: concept.id, cantidad: 1 }] : extras.filter((extra) => extra.conceptoId !== concept.id));
                  }} /><span>{concept.nombre}<small>{unit === undefined ? '—' : formatClp(unit)} · {concept.cobro === 'diario' ? 'Diario' : 'Cobro único'}{tariff?.incluidos?.includes(concept.id) ? ' · Incluido' : ''}{automatic ? ' · Por lugar' : ''}</small></span></label>
                {!legacy && selected && <label className="rental-quote-quantity">Cantidad de {concept.nombre}<input type="number" min={1} max={99} step={1}
                  className={rentalInput} value={quantity} onChange={(event) => setExtras(extras.map((extra) => extra.conceptoId === concept.id
                    ? { ...extra, cantidad: Number(event.target.value) } : extra))} /></label>}
              </div>;
            })}
            {selection.cargos.filter((fee) => configuration && !configuration.conceptos.some((concept) => concept.id === fee && concept.activo)).map((fee) =>
              <button type="button" key={fee} className="text-left text-sm underline" onClick={() => { setFees(fees.filter((item) => item !== fee)); setDirty(true); }}>Quitar cargo no disponible: {fee}</button>)}
            {selectedExtras.filter((extra) => configuration && !configuration.conceptos.some((concept) => concept.id === extra.conceptoId && concept.activo)).map((extra) =>
              <button type="button" key={extra.conceptoId} className="text-left text-sm underline" onClick={() => { setExtras(extras.filter((item) => item.conceptoId !== extra.conceptoId)); setDirty(true); }}>Quitar extra no disponible: {extra.conceptoId}</button>)}
          </div>
           <label className={field}>Observaciones<textarea rows={2} maxLength={2000} className={`${rentalInput} h-auto py-2`}
             value={trip.notas} onChange={(event) => setTrip({ ...trip, notas: event.target.value })} /></label>
         </section>
         <section className="rental-quote-section" id="rental-quote-cliente" tabIndex={-1} aria-labelledby="rental-quote-client-heading">
           <h3 id="rental-quote-client-heading">Cliente</h3>
           <div className="relative">
             <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-brand-muted" aria-hidden="true" />
             <input type="search" aria-label="Buscar cliente por nombre o RUT" placeholder="Buscar cliente por nombre o RUT" maxLength={100}
               className={`${rentalInput} pl-9`} value={search} onChange={(event) => setSearch(event.target.value)} />
             {search.trim().length >= 2 && <div className="rental-quote-client-results">
               {clients.data?.map((client) => <button type="button" key={client.id} onClick={() => {
                 setContact({ clientId: client.id, nombre: client.nombre, rut: client.rut ?? '', email: client.email ?? '', telefono: client.telefono ?? '' });
                 setSearch(''); setDirty(true);
               }}>{client.nombre}{client.rut ? ` · ${client.rut}` : ''}</button>)}
               {!clients.data?.length && <p role="status">{clients.isError ? 'No se pudo buscar. Puedes ingresar los datos.' : clients.isFetching ? 'Buscando…' : 'Sin coincidencias'}</p>}
             </div>}
           </div>
           <div className="rental-quote-grid">
             <label className={field}>Nombre completo<input required maxLength={180} className={rentalInput} value={contact.nombre}
               onChange={(event) => setContact({ ...contact, nombre: event.target.value, clientId: null })} /></label>
             <label className={field}>RUT / documento<input maxLength={20} className={rentalInput} value={contact.rut}
               onChange={(event) => setContact({ ...contact, rut: event.target.value, clientId: null })} /></label>
             <label className={field}>Correo<input required type="email" maxLength={180} className={rentalInput} value={contact.email}
               onChange={(event) => setContact({ ...contact, email: event.target.value })} /></label>
             <label className={field}>Teléfono<input type="tel" maxLength={30} className={rentalInput} value={contact.telefono}
               onChange={(event) => setContact({ ...contact, telefono: event.target.value })} /></label>
           </div>
         </section>
         </div>
         <aside className="rental-quote-preview" id="rental-quote-presupuesto" tabIndex={-1} aria-label="Resumen de la cotización">
         {budget && !chargeError ? <div>
           <RentalQuotationBudget detail={budget} title={quote ? 'Total actual al guardar' : 'Presupuesto'} modes={modes} />
           <span className="sr-only" role="status">Total de la cotización: {formatClp(budget.total)}</span>
         </div> : <section className="rental-quote-budget">
           <h3>Presupuesto</h3>
           <p className="rental-quote-muted">{chargeError ? 'Total pendiente.' : 'Selecciona un vehículo y fechas válidas para calcular el total.'}</p>
         </section>}
         {sourceQuote && <details className="rental-quote-source"><summary>Presupuesto guardado · {formatClp(sourceQuote.detalle.total)}</summary>
           <RentalQuotationBudget detail={sourceQuote.detalle} title="Precios originales" /></details>}
         </aside>
         </div>
      </div>
    </FormDialog>
    {expanded && <FormDialog id="rental-quote-photo" title="Foto del vehículo" code={expanded.patente} headerVariant="brand"
      className="rental-quote-photo-dialog" dirty={false} pending={false} onClose={() => setExpanded(null)} hideSubmit scrollBody
      submitLabel="Cerrar" onSubmit={(event) => event.preventDefault()}>
      <img className="rental-quote-expanded-photo" src={photoUrl(expanded) ?? ''} alt={`${vehicleName(expanded)} · ${expanded.patente}`} />
    </FormDialog>}
  </>;
}
