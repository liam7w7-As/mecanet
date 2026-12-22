import { useQuery } from '@tanstack/react-query';
import {
  calculateRentalCharges, calculateRentalDiscount, calculateRentalRent, createRentalQuotationSchema, describeRentalBlocks, formatRentalUfAmount, fromRentalLocalTime,
  getQuotationGrossTotal, getRentalBusinessSchedule, getRentalDailyPrice, getRentalDays, getRentalLocationPrice, normalizeRentalCategoryName, rentalNeedsUf, RENTAL_FEES,
  resolveRentalLocationCharge, resolveRentalLocationId, toRentalLocalTime,
} from '@unithor/shared';
import axios from 'axios';
import { ArrowLeft, ArrowRight, CalendarDays, CarFront, Check, FileText, Minus, PackagePlus, Plus, Search, UserRound, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';

import { rentalInput } from './rental-style';
import RentalDateRangeField from './RentalDateRangeField';
import RentalDiscountEditor, { useRentalDiscount } from './RentalDiscountEditor';
import { matchesRentalCategory, RentalCategorySelect } from './RentalFiltersPanel';
import RentalInsuranceSelect from './RentalInsuranceSelect';
import RentalLocationScheduleSelect, { RENTAL_SCHEDULE_LABELS } from './RentalLocationScheduleSelect';
import RentalQuotationClientDialog, { rentalQuotationClientsKey, rentalQuotationClientsPath } from './RentalQuotationClientDialog';
import { RentalQuotationBudget } from './RentalQuotationSummary';
import RentalReferenceImages from './RentalReferenceImages';
import { useRentalCategoryImages } from '../../hooks/useRentalCategoryImages';
import { useRentalConfiguration, useRentalUf, useUpdateRentalConfiguration } from '../../hooks/useRentalConfiguration';
import { useCreateRentalQuotation, useUpdateRentalQuotation } from '../../hooks/useRentalQuotations';
import { useRentalClientSearch, useRentalVehicles } from '../../hooks/useRentals';
import { api } from '../../lib/api';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp } from '../../lib/formatters';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';
import { notifySuccess } from '../../stores/toast.store';
import CurrencyInput from '../common/CurrencyInput';
import FormDialog from '../common/FormDialog';

import './rental-quotations.css';
import './rental-dialog.css';
import '../../styles/rac-quotes-v38.css';

import type {
  RentalBookingDetails, RentalConfiguration, RentalExtraSelection, RentalFee, RentalLocationSchedule, RentalQuotation, RentalQuotationClient, RentalVehicle,
} from '@unithor/shared';
import type { FormEvent } from 'react';

const field = 'grid min-w-0 gap-1 text-sm font-semibold text-brand-primaryInk';
const vehicleName = (vehicle: RentalVehicle) => [vehicle.marca, vehicle.modelo].filter(Boolean).join(' ');
const searchable = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase();
const durationOptions = [[1, '1 día'], [7, '1 semana'], [30, '30 días']] as const;
const quoteSections = [
  ['vehiculo', 'Vehículo', CarFront], ['viaje', 'Fechas y lugares', CalendarDays],
  ['servicios', 'Servicios', PackagePlus], ['cliente', 'Cliente', UserRound],
] as const;
const placeFields = [
  ['lugarRetiroId', 'retiro', 'entrega'],
  ['lugarDevolucionId', 'devolución', 'devolucion'],
] as const;
const formatLocalDateTime = (value: string): string => {
  const [date, time = ''] = value.split('T');
  const [year, month, day] = date.split('-');
  return `${day}/${month}/${year}${time ? ` ${time.slice(0, 5)}` : ''}`;
};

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

export default function RentalQuotationForm({ vehicles, quote, onClose, onSaved, layout = 'dialog' }: {
  vehicles: RentalVehicle[];
  quote?: RentalQuotation;
  onClose: () => void;
  onSaved?: (quote: RentalQuotation) => void;
  layout?: 'dialog' | 'page';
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
  const [manualSchedules, setSchedules] = useState<Record<keyof typeof places, RentalLocationSchedule>>({
    lugarRetiroId: input?.horarioRetiro ?? 'normal', lugarDevolucionId: input?.horarioDevolucion ?? 'normal',
  });
  const [placeEditor, setPlaceEditor] = useState<{
    target: typeof placeFields[number][0]; nombre: string; entrega: string; devolucion: string;
  } | null>(null);
  const defaultsApplied = useRef(false);
  const [contact, setContact] = useState({ clientId: input?.clientId ?? null, rentalClientId: input?.rentalClientId ?? null,
    nombre: input?.nombre ?? '', rut: input?.rut ?? '', email: input?.email ?? '', telefono: input?.telefono ?? '' });
  const [trip, setTrip] = useState(() => {
    const now = Math.ceil((Date.now() + 45 * 60_000) / 900_000) * 900_000;
    return {
      retiro: toRentalLocalTime(new Date(input?.retiroAt ?? now)),
      devolucion: toRentalLocalTime(new Date(input?.devolucionAt ?? now + 86_400_000)),
      lugarRetiro: input?.lugarRetiro ?? 'Central', lugarDevolucion: input?.lugarDevolucion ?? 'Central', notas: input?.notas ?? '',
    };
  });
  const [search, setSearch] = useState('');
  const [addingExtra, setAddingExtra] = useState(false);
  const [addingClient, setAddingClient] = useState(false);
  const [vehicleFilters, setVehicleFilters] = useState({ q: '', categoria: '' });
  const [expanded, setExpanded] = useState<RentalVehicle | null>(null);
  const [step, setStep] = useState('vehiculo');
  const activeStep = useRef<HTMLButtonElement>(null);
  const previousStep = useRef(step);
  useEffect(() => {
    const changed = previousStep.current !== step;
    previousStep.current = step;
    if (layout !== 'page' || !changed) return;
    activeStep.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    // The previous step's bottom controls can be far below the next heading on a phone.
    const target = document.getElementById(`rental-quote-${step}`);
    target?.scrollIntoView?.({ block: 'start' });
    target?.focus({ preventScroll: true });
  }, [layout, step]);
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
  const rentalClients = useQuery({
    queryKey: [...rentalQuotationClientsKey, search.trim()],
    enabled: layout === 'page' && search.trim().length >= 2,
    queryFn: async ({ signal }) => (await api.get<RentalQuotationClient[]>(rentalQuotationClientsPath, { params: { q: search.trim() }, signal })).data,
  });
  const user = useAuthStore((state) => state.user);
  const canEditConfiguration = Boolean(user && hasUserPermission(user, 'rent_a_car', 'update'));
  const savePlace = useUpdateRentalConfiguration();
  const allowed = Boolean(user && hasUserPermission(user, 'rent_a_car', 'read') && hasUserPermission(user, 'rent_a_car', quote ? 'update' : 'create'))
    && (!quote || quote.estado === 'cotizada');
  const applyRentalClient = (client: RentalQuotationClient) => {
    setContact({ clientId: null, rentalClientId: client.id, nombre: client.nombre, rut: client.rut ?? '', email: client.email, telefono: client.telefono });
    setSearch(''); setDirty(true); setAddingClient(false);
  };
  const pending = create.isPending || update.isPending;
  const vehicle = currentVehicles.find(({ id }) => id === vehicleId);
  const tariff = vehicle?.tarifa ? { ...vehicle.tarifa,
    categoriaRentacar: vehicle.categoriaRentacar === undefined ? vehicle.tarifa.categoriaRentacar : vehicle.categoriaRentacar,
    categoriaRentacarNombre: vehicle.categoriaRentacar === null ? null : vehicle.categoriaRentacarNombre ?? vehicle.tarifa.categoriaRentacarNombre,
  } : undefined;
  const referenceCategoryId = vehicle
    ? (vehicle.categoriaRentacar === undefined ? vehicle.tarifa?.categoriaRentacar : vehicle.categoriaRentacar)
    : vehicleFilters.categoria;
  const frozenImages = sourceQuote && vehicleId === sourceQuote.fleetVehicleId && referenceCategoryId === sourceQuote.detalle.categoriaRentacar
    ? sourceQuote.detalle.imagenesReferenciales : undefined;
  const canReadImages = Boolean(user && hasUserPermission(user, 'rent_a_car', 'read'));
  const categoryImages = useRentalCategoryImages(frozenImages === undefined && canReadImages);
  const referenceImages = frozenImages ?? (categoryImages.data?.items ?? []).filter((image) => image.categoryId === referenceCategoryId);
  const referenceGallery = canReadImages && (referenceCategoryId || frozenImages !== undefined) ? <>
    {frozenImages === undefined && categoryImages.isPending && <p role="status" className="rental-quote-muted">Cargando imágenes referenciales…</p>}
    {frozenImages === undefined && categoryImages.isError && <div role="alert" className="rental-quote-error">
      <span>No se pudieron cargar las imágenes referenciales. </span>
      <button type="button" className="font-semibold underline" onClick={() => void categoryImages.refetch()}>Reintentar imágenes</button>
    </div>}
    <RentalReferenceImages images={referenceImages} />
  </> : null;
  const [discount, setDiscount] = useRentalDiscount(vehicleId, tariff, input?.descuento ?? sourceQuote?.detalle.descuento);
  const start = fromRentalLocalTime(trip.retiro);
  const end = fromRentalLocalTime(trip.devolucion);
  const hours = configuration?.horario;
  const schedules = hours ? {
    lugarRetiroId: start ? getRentalBusinessSchedule(hours, start) : 'normal' as const,
    lugarDevolucionId: end ? getRentalBusinessSchedule(hours, end) : 'normal' as const,
  } : manualSchedules;
  const days = start && end ? getRentalDays(start, end) : 0;
  // Only new quotes default to the first active location. Respect legacy names on edits.
  useEffect(() => {
    if (defaultsApplied.current || !configuration?.lugares.length) return;
    defaultsApplied.current = true;
    if (input) {
      setPlaces({
        lugarRetiroId: resolveRentalLocationId(configuration, input.lugarRetiroId ?? sourceQuote?.detalle.lugarRetiroId, input.lugarRetiro) ?? '',
        lugarDevolucionId: resolveRentalLocationId(configuration, input.lugarDevolucionId ?? sourceQuote?.detalle.lugarDevolucionId, input.lugarDevolucion) ?? '',
      });
      return;
    }
    const first = configuration.lugares.find((place) => place.activo);
    if (!first) return;
    setPlaces({ lugarRetiroId: first.id, lugarDevolucionId: first.id });
    setTrip((current) => ({ ...current, lugarRetiro: first.nombre, lugarDevolucion: first.nombre }));
  }, [configuration, input, sourceQuote]);
  const price = priceOverride ?? (tariff ? String(getRentalDailyPrice(tariff, days || 1)) : '');
  const effectiveSeguroId = seguroId ?? tariff?.seguroIncluidoId ?? null;
  const visibleConcepts = configuration?.conceptos.filter((concept) => !hasInsurances || concept.categoria !== 'seguro' && concept.id !== 'seguro') ?? [];
  const extraOptions = visibleConcepts.filter((concept) => concept.activo
    && !RENTAL_FEES.some((fee) => fee === concept.id) && !extras.some((extra) => extra.conceptoId === concept.id));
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
  let rentaSummary: ReturnType<typeof calculateRentalRent> | null = null;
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
        const renta = calculateRentalRent({ days, dailyPrice: Number(price) });
        const discountAmount = calculateRentalDiscount(renta.subtotal, discount);
        const total = renta.subtotal - discountAmount + charges.total;
        if (!Number.isSafeInteger(total) || total > 999_999_999) throw new Error('El total supera el máximo permitido.');
        rentaSummary = renta;
        budget = { ...contact, ...trip, precioDiario: Number(price), patente: vehicle!.patente, vehiculo: vehicleName(vehicle!),
          tipoVehiculo: tariff.tipoVehiculo, tamano: tariff.tamano, dias: days,
          ...(discount ? { descuento: { ...discount, monto: discountAmount } } : {}),
          ...(renta.meses || renta.semanas ? { renta } : {}), ...(uf ? { uf } : {}),
          categoriaRentacar: tariff.categoriaRentacar, categoriaRentacarNombre: tariff.categoriaRentacarNombre,
          tarifaId: tariff.tarifaId, tarifaNombre: tariff.tarifaNombre, ...charges, total };
      }
    }
  } catch (cause) { chargeError = cause instanceof Error ? cause.message : 'Revisa los cargos seleccionados.'; }
  const modes = Object.fromEntries((configuration?.conceptos ?? []).map((concept) => [concept.id, concept.cobro]));
  const availableVehicles = currentVehicles.filter((item) => item.tarifa);
  const visibleVehicles = availableVehicles.filter((item) =>
    matchesRentalCategory(item, vehicleFilters.categoria)
    && searchable([item.patente, item.marca, item.modelo, item.sucursal, item.tarifa?.tipoVehiculo].join(' ')).includes(searchable(vehicleFilters.q.trim())),
  );
  const disabled = !allowed || !budget || !configurationQuery.data?.revision || configurationQuery.isError
    || configurationQuery.isFetching || vehiclesQuery.isFetching || vehiclesQuery.isError || configurationChanged || tariffChanged || revisionConflict || Boolean(chargeError);
  const selectPlace = (key: keyof typeof places, id: string) => {
    setPlaces((current) => ({ ...current, [key]: id }));
    setFees((current) => current.filter((fee) => fee !== (key === 'lugarRetiroId' ? 'entrega' : 'devolucion')));
    const place = configuration?.lugares.find((item) => item.id === id);
    setTrip((current) => ({ ...current, [key === 'lugarRetiroId' ? 'lugarRetiro' : 'lugarDevolucion']: place?.nombre ?? '' }));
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
  const submitPlace = async () => {
    if (!placeEditor || !configurationQuery.data) return;
    const nombre = placeEditor.nombre.trim();
    const current = configurationQuery.data.configuration;
    if (!nombre) { setError('Indica el nombre del lugar.'); return; }
    if (current.lugares.some((place) => normalizeRentalCategoryName(place.nombre) === normalizeRentalCategoryName(nombre))) {
      setError('Ya existe un lugar con ese nombre.'); return;
    }
    const entrega = Number(placeEditor.entrega || 0);
    const devolucion = Number(placeEditor.devolucion || 0);
    if (!Number.isSafeInteger(entrega) || !Number.isSafeInteger(devolucion)) { setError('Revisa los precios del lugar.'); return; }
    const place: RentalConfiguration['lugares'][number] = {
      id: `lugar-${crypto.randomUUID()}`, nombre, entrega, devolucion, activo: true,
    };
    try {
      await savePlace.mutateAsync({
        expectedRevision: configurationQuery.data.revision,
        configuration: { ...current, lugares: [...current.lugares, place] },
      });
      setPlaces((value) => ({ ...value, [placeEditor.target]: place.id }));
      setTrip((value) => ({
        ...value, [placeEditor.target === 'lugarRetiroId' ? 'lugarRetiro' : 'lugarDevolucion']: place.nombre,
      }));
      setPlaceEditor(null);
      notifySuccess('Lugar agregado a la configuración.');
    } catch (cause) {
      setError(getApiErrorMessage(cause, 'No se pudo agregar el lugar.'));
      if ((cause as { response?: { data?: { error?: { code?: string } } } }).response?.data?.error?.code === 'RENTAL_CONFIGURATION_CHANGED')
        void configurationQuery.refetch();
    }
  };
  const goTo = (section: typeof quoteSections[number][0] | 'presupuesto') => {
    if (section !== 'presupuesto') {
      setStep(section);
      if (layout === 'page') return;
    }
    const target = document.getElementById(`rental-quote-${section}`);
    target?.scrollIntoView?.({ block: 'start' });
    target?.focus({ preventScroll: true });
  };
  const completedSections = {
    vehiculo: Boolean(vehicle), viaje: Boolean(start && days > 0),
    servicios: Boolean(effectiveSeguroId || selectedExtras.length), cliente: Boolean(contact.nombre && contact.email),
  };
  const stepIndex = quoteSections.findIndex(([id]) => id === step);
  const moveStep = (offset: number) => {
    const next = quoteSections[stepIndex + offset];
    if (next) goTo(next[0]);
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending || disabled || !start || !end || !configurationQuery.data) return;
    setError('');
    const parsed = createRentalQuotationSchema.safeParse({
      ...contact, rentalClientId: contact.rentalClientId ?? undefined, requestId, fleetVehicleId: vehicleId, precioDiario: Number(price), descuento: discount, ...selection,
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
  const requestClose = () => {
    if (pending) return;
    if (dirty && !window.confirm('Tienes cambios sin guardar. ¿Volver sin guardar?')) return;
    onClose();
  };
  const body = <div className="rental-quote-form" onChange={() => setDirty(true)}>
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
             {quoteSections.map(([id, label, Icon], index) => <button key={id} type="button" ref={step === id ? activeStep : null} onClick={() => goTo(id)}
               aria-current={step === id ? 'step' : undefined} aria-controls={`rental-quote-${id}`} data-complete={completedSections[id]}>
               <span className="rental-quote-jump-index" aria-hidden="true">{index + 1}</span>
               <Icon aria-hidden="true" />{label}
               {completedSections[id] && <Check className="rental-quote-jump-check" aria-hidden="true" />}
             </button>)}
           </div>
           <button type="button" className="rental-quote-preview-link" onClick={() => goTo('presupuesto')}>
             <FileText aria-hidden="true" />{budget ? `Total ${formatClp(getQuotationGrossTotal(budget.total))}` : 'Presupuesto'}
           </button>
         </nav>
         <div className="rental-quote-layout">
         <div className="rental-quote-fields">
         <section className="rental-quote-section" id="rental-quote-vehiculo" data-quote-section="vehiculo" data-active={step === 'vehiculo'} tabIndex={-1} aria-labelledby="rental-quote-vehicle-heading">
           <div className="rental-quote-vehicle-header">
             <div className="rental-quote-section-title">
               <h3 id="rental-quote-vehicle-heading">Vehículo</h3>
               <span className="rental-quote-muted">{visibleVehicles.length} de {availableVehicles.length} con tarifa</span>
             </div>
             <div className="rental-quote-vehicle-filters">
               <RentalCategorySelect categories={configuration?.categorias ?? []} value={vehicleFilters.categoria}
                 onChange={(categoria) => setVehicleFilters({ ...vehicleFilters, categoria })} />
               <label className={field}>Buscar vehículo<input type="search" className={rentalInput} maxLength={100} placeholder="Patente o modelo"
                 value={vehicleFilters.q} onChange={(event) => setVehicleFilters({ ...vehicleFilters, q: event.target.value })} /></label>
             </div>
           </div>
          {vehicleId > 0 && !tariff && <p role="alert" className="rental-quote-error">El vehículo guardado ya no está activo con tarifa. Selecciona otro para guardar.</p>}
          {layout === 'dialog' && <div className="rental-quote-vehicle-rate">
            <label className={field} htmlFor="rental-quote-price">Precio por 24 horas
              <CurrencyInput id="rental-quote-price" className={rentalInput} value={price} disabled={!tariff}
                onChange={(value) => { setPriceOverride(value.slice(0, 9)); setDirty(true); }} />
            </label>
            {tariff && priceOverride !== null && <button type="button" className="rental-quote-rate-reset"
              onClick={() => { setPriceOverride(null); setDirty(true); }}>Usar precio de tarifa</button>}
          </div>}
          <div className="rental-quote-vehicles" role="group" aria-label="Vehículos con tarifa">
            {visibleVehicles.map((item) => <article key={item.id} className={`rental-quote-vehicle ${vehicleId === item.id ? 'is-selected' : ''}`}>
              <VehiclePhoto vehicle={item} onExpand={setExpanded} />
              <button type="button" className="rental-quote-vehicle-select" aria-pressed={vehicleId === item.id}
                aria-label={`Seleccionar ${item.patente} · ${vehicleName(item)}`} onClick={() => {
                  if (vehicleId !== item.id) {
                    setVehicleId(item.id); setDirty(true);
                    if (layout === 'page') {
                      setPriceOverride(item.id === input?.fleetVehicleId ? String(input.precioDiario) : null);
                      setStep('viaje');
                    }
                  }
                }}>
                <strong>{item.patente}</strong><span>{vehicleName(item)}</span>
                <small>{item.categoriaRentacarNombre ?? item.tarifa!.tipoVehiculo}{item.tarifa!.tamano ? ` · ${item.tarifa!.tamano}` : ''}</small>
                <span className="rental-quote-vehicle-price">{formatClp(getRentalDailyPrice(item.tarifa!, days || 1))}<small> / 24 h</small></span>
              </button>
            </article>)}
          </div>
          {!visibleVehicles.length && !vehiclesQuery.isFetching && !vehiclesQuery.isError && <p role="status" className="rental-quote-muted">Sin vehículos activos con tarifa para estos filtros.</p>}
          {layout === 'dialog' && referenceGallery}
        </section>
          <section className="rental-quote-section" id="rental-quote-viaje" data-quote-section="viaje" data-active={step === 'viaje'} tabIndex={-1} aria-labelledby="rental-quote-trip-heading">
            <div className="rental-quote-section-title">
              <h3 id="rental-quote-trip-heading">Retiro y devolución <span className="rental-quote-muted">· Hora de Chile</span></h3>
              <div className="rental-quote-durations" role="group" aria-label="Duración rápida">
                {durationOptions.map(([duration, label]) => <button type="button" key={duration} disabled={!start}
                  aria-pressed={Boolean(start && end && end.getTime() - start.getTime() === duration * 86_400_000)}
                  onClick={() => setDuration(duration)}>{label}</button>)}
              </div>
            </div>
            <RentalDateRangeField retiro={trip.retiro} devolucion={trip.devolucion}
              vehicleId={vehicleId || undefined} showAvailability={layout === 'page'}
              onChange={({ retiro, devolucion }) => setTrip((current) => ({ ...current, retiro, devolucion }))}>
            {start && end && days > 0 && <div className="rental-quote-duration-summary" aria-live="polite">
              <strong>{days} {days === 1 ? 'día' : 'días'} de arriendo</strong>
              <span>{formatLocalDateTime(trip.retiro)} → {formatLocalDateTime(trip.devolucion)}</span>
              {rentaSummary && <span>{describeRentalBlocks(rentaSummary)} · {formatClp(rentaSummary.subtotal)}</span>}
            </div>}
            {start && end && days <= 0 && <p role="alert" className="rental-quote-error">La devolución debe ser posterior al retiro.</p>}
            {!placeEditor && <div className="rental-quote-places">
              {placeFields.map(([idKey, title, fee]) =>
                <fieldset key={idKey} className="rental-quote-leg">
                  <legend>Lugar de {title}</legend>
                  <label className={field}>Lugar de {title}
                    <select required className={rentalInput} value={places[idKey]} onChange={(event) => {
                      if (event.target.value === '__new') {
                        setPlaceEditor({ target: idKey, nombre: '', entrega: '0', devolucion: '0' });
                        return;
                      }
                      selectPlace(idKey, event.target.value);
                    }}>
                      <option value="">Selecciona un lugar</option>
                      {configuration?.lugares.filter((place) => place.activo).map((place) => {
                        const charge = resolveRentalLocationCharge(place, fee, schedules[idKey], tariff?.incluidos?.includes(fee));
                        return <option key={place.id} value={place.id}>{place.nombre} · {charge.incluido ? 'Incluido' : formatClp(charge.precioUnitario)}</option>;
                      })}
                      {places[idKey] && !configuration?.lugares.some((place) => place.id === places[idKey] && place.activo) &&
                        <option value={places[idKey]}>Lugar no disponible</option>}
                      {canEditConfiguration && <option value="__new">+ Agregar lugar…</option>}
                    </select>
                  </label>
                  {places[idKey] && (hours
                    ? <p className="rental-quote-muted" aria-live="polite" aria-label={`Cargo de ${title}`}>
                      <span>{RENTAL_SCHEDULE_LABELS[schedules[idKey]]}</span>
                      {budget && <> · <strong>{formatClp(budget.cargos[fee] ?? 0)}</strong>
                        {budget.cargosDetalle?.find((line) => line.conceptoId === fee)?.incluido && ' · Incluido'}
                      </>}
                    </p>
                    : <RentalLocationScheduleSelect title={title} value={schedules[idKey]}
                      onChange={(value) => { setSchedules((current) => ({ ...current, [idKey]: value })); setDirty(true); }} />)}
                  {idKey === 'lugarDevolucionId' && places.lugarRetiroId &&
                    <button type="button" className="rental-quote-copy-place" onClick={copyPickup}>Usar lugar de retiro</button>}
                </fieldset>)}
            </div>}
            {placeEditor && <fieldset className="rental-quote-new-place" disabled={savePlace.isPending}>
              <legend>Nuevo lugar · {placeEditor.target === 'lugarRetiroId' ? 'retiro' : 'devolución'}</legend>
              <label className={field}>Nombre
                <input autoFocus maxLength={180} value={placeEditor.nombre} placeholder="Oficina, aeropuerto u hotel"
                  onChange={(event) => setPlaceEditor({ ...placeEditor, nombre: event.target.value })} />
              </label>
              <label className={field}>Entrega
                <CurrencyInput value={placeEditor.entrega}
                  onChange={(value) => setPlaceEditor({ ...placeEditor, entrega: value })} />
              </label>
              <label className={field}>Devolución
                <CurrencyInput value={placeEditor.devolucion}
                  onChange={(value) => setPlaceEditor({ ...placeEditor, devolucion: value })} />
              </label>
              <div className="rental-quote-new-place-actions">
                <button type="button" className="insights-secondary" onClick={() => setPlaceEditor(null)}>Cancelar</button>
                <button type="button" className="insights-primary" onClick={() => void submitPlace()}>
                  {savePlace.isPending ? 'Guardando…' : 'Agregar lugar'}
                </button>
              </div>
              {savePlace.isError && <p role="alert" className="rental-quote-error">
                {getApiErrorMessage(savePlace.error, 'No se pudo agregar el lugar.')}
              </p>}
            </fieldset>}
            </RentalDateRangeField>
          </section>
         <section className="rental-quote-section" id="rental-quote-servicios" data-quote-section="servicios" data-active={step === 'servicios'} tabIndex={-1} aria-labelledby="rental-quote-services-heading">
           <h3 id="rental-quote-services-heading">Servicios y extras</h3>
          {(hasInsurances || effectiveSeguroId) && <div className="rental-quote-insurance">
            <RentalInsuranceSelect id="rental-quote-insurance" insurances={insurances} tariff={tariff}
              categoriaRentacar={tariff?.categoriaRentacar} value={seguroId} days={days}
              onChange={(value) => { setSeguroId(value); setDirty(true); }} />
          </div>}
          <div className="rental-quote-grid rental-quote-extras">
            {visibleConcepts.filter((concept) => concept.activo).map((concept) => {
              const legacy = RENTAL_FEES.find((fee) => fee === concept.id);
              const automatic = Boolean(legacy && autoFees.includes(legacy));
              const location = legacy === 'entrega' || legacy === 'devolucion';
              const fixed = automatic || (location && Boolean(tariff?.incluidos?.includes(legacy)));
              const selected = legacy ? fixed || selection.cargos.includes(legacy) : extras.some((extra) => extra.conceptoId === concept.id);
              const quantity = extras.find((extra) => extra.conceptoId === concept.id)?.cantidad ?? 1;
              let unit: number | undefined;
              let included = tariff?.incluidos?.includes(concept.id);
              if (tariff && configuration) {
                try {
                  const result = calculateRentalCharges(configuration, tariff, 1, { ...selection,
                    cargos: legacy ? [legacy] : [], extras: legacy ? [] : [{ conceptoId: concept.id, cantidad: 1 }] });
                  unit = legacy ? result.cargos[legacy] ?? 0 : result.adicionales[0]?.total;
                  if (location) included = result.cargosDetalle.find(({ conceptoId }) => conceptoId === legacy)?.incluido;
                } catch { /* The invalid selection is shown above and blocks saving. */ }
              }
              if (layout === 'page' && (legacy ? !selected && !unit : !selected)) return null;
              return <div key={concept.id} className={`rental-quote-extra${selected ? ' is-selected' : ''}`}>
                <label>{(layout === 'dialog' || legacy) && <input type="checkbox" checked={selected} disabled={fixed || !tariff}
                  onChange={(event) => {
                    if (legacy) setFees(event.target.checked ? [...fees, legacy] : fees.filter((fee) => fee !== legacy));
                    else setExtras(event.target.checked ? [...extras, { conceptoId: concept.id, cantidad: 1 }] : extras.filter((extra) => extra.conceptoId !== concept.id));
                  }} />}<span>{concept.nombre}<small>{unit === undefined ? '—' : formatClp(unit)} · {concept.cobro === 'diario' ? 'Diario' : 'Cobro único'}{included ? ' · Incluido' : automatic ? ' · Por lugar' : ''}</small></span></label>
                {!legacy && selected && <label className="rental-quote-quantity">Cantidad de {concept.nombre}<input type="number" min={1} max={99} step={1}
                  className={rentalInput} value={quantity} onChange={(event) => setExtras(extras.map((extra) => extra.conceptoId === concept.id
                    ? { ...extra, cantidad: Number(event.target.value) } : extra))} /></label>}
                {layout === 'page' && !legacy && <button type="button" className="justify-self-start text-xs underline"
                  onClick={() => { setExtras(extras.filter((item) => item.conceptoId !== concept.id)); setDirty(true); }}>Quitar extra</button>}
              </div>;
            })}
            {selection.cargos.filter((fee) => configuration && !configuration.conceptos.some((concept) => concept.id === fee && concept.activo)).map((fee) =>
              <button type="button" key={fee} className="text-left text-sm underline" onClick={() => { setFees(fees.filter((item) => item !== fee)); setDirty(true); }}>Quitar cargo no disponible: {fee}</button>)}
            {selectedExtras.filter((extra) => configuration && !configuration.conceptos.some((concept) => concept.id === extra.conceptoId && concept.activo)).map((extra) =>
              <button type="button" key={extra.conceptoId} className="text-left text-sm underline" onClick={() => { setExtras(extras.filter((item) => item.conceptoId !== extra.conceptoId)); setDirty(true); }}>Quitar extra no disponible: {extra.conceptoId}</button>)}
          </div>
          {layout === 'page' && (addingExtra ? <div className="flex flex-wrap items-end gap-2">
            <label className={field}>Extra
              <select autoFocus className={rentalInput} value="" onChange={(event) => {
                const id = event.target.value;
                if (!extraOptions.some((concept) => concept.id === id)) return;
                setExtras((current) => [...current, { conceptoId: id, cantidad: 1 }]); setAddingExtra(false); setDirty(true);
              }}>
                <option value="">Selecciona un extra</option>
                {extraOptions.map((concept) => <option key={concept.id} value={concept.id}>{concept.nombre}</option>)}
              </select>
            </label>
            <button type="button" className="insights-secondary" onClick={() => setAddingExtra(false)}>Cancelar</button>
          </div> : <button type="button" className="insights-secondary justify-self-start" disabled={!tariff || !extraOptions.length}
            onClick={() => setAddingExtra(true)}><Plus aria-hidden="true" /> Agregar extra</button>)}
           <label className={field}>Observaciones<textarea rows={2} maxLength={2000} className={`${rentalInput} h-auto py-2`}
             value={trip.notas} onChange={(event) => setTrip({ ...trip, notas: event.target.value })} /></label>
         </section>
         <section className="rental-quote-section" id="rental-quote-cliente" data-quote-section="cliente" data-active={step === 'cliente'} tabIndex={-1} aria-labelledby="rental-quote-client-heading">
           <div className="rental-quote-section-title">
             <h3 id="rental-quote-client-heading">Cliente</h3>
             {layout === 'page' && allowed && <button type="button" className="insights-secondary"
               onClick={() => setAddingClient(true)}><Plus aria-hidden="true" /> Agregar cliente</button>}
           </div>
           <div className="rental-quote-client-lookup">
             <label className={field}>Buscar cliente por nombre o RUT
               <span className="rental-quote-client-search">
                 <Search aria-hidden="true" />
                 <input type="search" placeholder="Nombre o RUT" maxLength={100}
                   className={rentalInput} value={search} onChange={(event) => setSearch(event.target.value)} />
               </span>
             </label>
             {search.trim().length >= 2 && <div className="rental-quote-client-results">
               {Array.isArray(rentalClients.data) && rentalClients.data.map((client) => <button type="button" key={`rental-${client.id}`}
                 onClick={() => applyRentalClient(client)}>{client.nombre}{client.rut ? ` · ${client.rut}` : ''} · Rent a Car</button>)}
               {Array.isArray(clients.data) && clients.data.map((client) => <button type="button" key={client.id} onClick={() => {
                 setContact({ clientId: client.id, rentalClientId: null, nombre: client.nombre, rut: client.rut ?? '', email: client.email ?? '', telefono: client.telefono ?? '' });
                 setSearch(''); setDirty(true);
               }}>{client.nombre}{client.rut ? ` · ${client.rut}` : ''}</button>)}
               {!clients.data?.length && !rentalClients.data?.length && <p role="status">{clients.isError || rentalClients.isError
                 ? 'No se pudo completar la búsqueda.' : clients.isFetching || rentalClients.isFetching ? 'Buscando…' : 'Sin coincidencias'}</p>}
             </div>}
           </div>
           <div className="rental-quote-grid rental-quote-contact">
             <label className={field}>Nombre completo<input required maxLength={180} className={rentalInput} value={contact.nombre}
               onChange={(event) => setContact({ ...contact, nombre: event.target.value, clientId: null, rentalClientId: null })} /></label>
             <label className={field}>RUT / documento<input maxLength={20} className={rentalInput} value={contact.rut}
               onChange={(event) => setContact({ ...contact, rut: event.target.value, clientId: null, rentalClientId: null })} /></label>
             <label className={field}>Correo<input required type="email" maxLength={180} className={rentalInput} value={contact.email}
               onChange={(event) => setContact({ ...contact, email: event.target.value })} /></label>
             <label className={field}>Teléfono<input type="tel" maxLength={30} className={rentalInput} value={contact.telefono}
               onChange={(event) => setContact({ ...contact, telefono: event.target.value })} /></label>
           </div>
         </section>
         <nav className="rental-quote-step-nav" aria-label="Pasos de la cotización">
           <button type="button" className="insights-secondary" onClick={() => moveStep(-1)} disabled={stepIndex <= 0}>
             <ArrowLeft aria-hidden="true" /> Atrás
           </button>
           {stepIndex < quoteSections.length - 1
             ? <button type="button" className="insights-primary" onClick={() => moveStep(1)}>
               Continuar <ArrowRight aria-hidden="true" />
             </button>
             : <span className="rental-quote-muted">Revisa la selección y guarda la cotización.</span>}
         </nav>
         </div>
         <aside className="rental-quote-preview" id="rental-quote-presupuesto" tabIndex={-1} aria-label="Resumen de la cotización">
          <div className="rental-quote-total-card" aria-live="polite">
            <strong>{budget && !chargeError ? `Total ${formatClp(getQuotationGrossTotal(budget.total))}` : 'Total pendiente'}</strong>
            <small>{days > 0 ? `${days} ${days === 1 ? 'día' : 'días'} de arriendo` : 'Selecciona vehículo y fechas'}
              {uf ? ` · UF ${formatRentalUfAmount(uf.valor)}` : ''}</small>
          </div>
          {layout === 'page' && <label className={field} htmlFor="rental-quote-page-price">Precio por 24 horas
            <CurrencyInput id="rental-quote-page-price" className={rentalInput} value={price} disabled={!tariff}
              onChange={(value) => { setPriceOverride(value.slice(0, 9)); setDirty(true); }} />
          </label>}
          <RentalDiscountEditor value={discount} tariff={tariff} days={days} disabled={!tariff}
            onChange={(value) => { setDiscount(value); setDirty(true); }} />
          <section className="rental-quote-selected-panel" aria-label="Selección actual">
            <h3>Selección actual</h3>
            <AnimatePresence initial={false}>
              {vehicle ? <motion.div key="vehicle" layout initial={{ opacity: 0, x: 18 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.22 }}
                className="rental-quote-selected-item">
                <VehiclePhoto vehicle={vehicle} onExpand={setExpanded} />
                <div><strong>{vehicle.patente} · {vehicleName(vehicle)}</strong>
                  <small>{vehicle.categoriaRentacarNombre ?? tariff?.categoriaRentacarNombre ?? ''}{tariff ? ` · ${formatClp(Number(price))} / 24 h` : ''}</small></div>
                <button type="button" aria-label={`Quitar vehículo ${vehicle.patente}`} onClick={() => { setVehicleId(0); setPriceOverride(null); setDirty(true); }}><X aria-hidden="true" /></button>
              </motion.div> : <p key="vehicle-empty" className="rental-quote-muted">Sin vehículo seleccionado.</p>}
              {contact.nombre && <motion.div key="client" layout initial={{ opacity: 0, x: 18 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} className="rental-quote-selected-item">
                <div><strong>{contact.nombre}</strong><small>{contact.email}</small></div>
                <button type="button" aria-label="Quitar cliente" onClick={() => { setContact({ clientId: null, rentalClientId: null, nombre: '', rut: '', email: '', telefono: '' }); setDirty(true); }}><X aria-hidden="true" /></button>
              </motion.div>}
              {days > 0 && <motion.div key="dates" layout initial={{ opacity: 0, x: 18 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} className="rental-quote-selected-item">
                <div><strong>{trip.retiro.replace('T', ' ')} → {trip.devolucion.replace('T', ' ')}</strong>
                  <small>{trip.lugarRetiro} → {trip.lugarDevolucion} · {days} {days === 1 ? 'día' : 'días'}</small></div>
              </motion.div>}
              {effectiveSeguroId && <motion.div key="insurance" layout initial={{ opacity: 0, x: 18 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} className="rental-quote-selected-item">
                <div><strong>{budget?.seguro?.nombre ?? insurances.find((entry) => entry.id === effectiveSeguroId)?.nombre ?? 'Seguro'}</strong>
                  <small>{budget?.seguro ? formatClp(budget.seguro.total) : ''}</small></div>
                <button type="button" aria-label="Quitar seguro" onClick={() => { setSeguroId(null); setDirty(true); }}><X aria-hidden="true" /></button>
              </motion.div>}
              {selectedExtras.map((extra) => {
                const concept = configuration?.conceptos.find((entry) => entry.id === extra.conceptoId);
                return <motion.div key={extra.conceptoId} layout initial={{ opacity: 0, x: 18 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.22 }} className="rental-quote-selected-item">
                  <div><strong>{concept?.nombre ?? extra.conceptoId}</strong><small>Cantidad</small></div>
                  <div className="rental-quote-qty">
                    <button type="button" aria-label={`Disminuir cantidad de ${concept?.nombre ?? extra.conceptoId}`} disabled={extra.cantidad <= 1}
                      onClick={() => setExtras(extras.map((entry) => entry.conceptoId === extra.conceptoId ? { ...entry, cantidad: entry.cantidad - 1 } : entry))}><Minus aria-hidden="true" /></button>
                    <span>{extra.cantidad}</span>
                    <button type="button" aria-label={`Aumentar cantidad de ${concept?.nombre ?? extra.conceptoId}`} disabled={extra.cantidad >= 99}
                      onClick={() => setExtras(extras.map((entry) => entry.conceptoId === extra.conceptoId ? { ...entry, cantidad: entry.cantidad + 1 } : entry))}><Plus aria-hidden="true" /></button>
                  </div>
                  <button type="button" aria-label={`Quitar ${concept?.nombre ?? extra.conceptoId}`} onClick={() => setExtras(extras.filter((entry) => entry.conceptoId !== extra.conceptoId))}><X aria-hidden="true" /></button>
                </motion.div>;
              })}
            </AnimatePresence>
          </section>
         {layout === 'page' && referenceGallery}
         {budget && !chargeError ? <details className="rental-quote-breakdown">
           <summary>Desglose del presupuesto</summary>
           <RentalQuotationBudget detail={budget} title={quote ? 'Total actual al guardar' : 'Presupuesto'} modes={modes} />
           <span className="sr-only" role="status">Total de la cotización: {formatClp(getQuotationGrossTotal(budget.total))}</span>
         </details> : <section className="rental-quote-budget">
           <h3>Presupuesto</h3>
           <p className="rental-quote-muted">{chargeError ? 'Total pendiente.' : 'Selecciona un vehículo y fechas válidas para calcular el total.'}</p>
         </section>}
         {sourceQuote && <details className="rental-quote-source"><summary>Presupuesto guardado · {formatClp(getQuotationGrossTotal(sourceQuote.detalle.total))}</summary>
           <RentalQuotationBudget detail={sourceQuote.detalle} title="Precios originales" /></details>}
         </aside>
         </div>
      </div>;
  const photoDialog = expanded ? <FormDialog id="rental-quote-photo" title="Foto del vehículo" code={expanded.patente} headerVariant="brand"
      headerIcon={<CarFront aria-hidden="true" />} className="rental-dialog rental-quote-photo-dialog rac-quote-dialog" dirty={false} pending={false} onClose={() => setExpanded(null)} hideSubmit scrollBody
      submitLabel="Cerrar" onSubmit={(event) => event.preventDefault()}>
      <img className="rental-quote-expanded-photo" src={photoUrl(expanded) ?? ''} alt={`${vehicleName(expanded)} · ${expanded.patente}`} />
    </FormDialog> : null;

  if (layout === 'page') return <form className="rental-quote-page rac-quote-editor" onSubmit={submit}>
    <header className="rental-quote-page-head">
      <button type="button" className="insights-secondary" onClick={requestClose} disabled={pending}>
        <ArrowLeft aria-hidden="true" /> Volver
      </button>
      <div className="rac-quote-title">
        <span className="rac-quote-icon"><FileText aria-hidden="true" /></span>
        <h1>{quote ? 'Editar cotización' : 'Nueva cotización'}</h1>
        <p>{quote?.codigo ?? 'Rent a Car'}</p>
      </div>
      <span aria-live="polite">{budget ? `Total ${formatClp(getQuotationGrossTotal(budget.total))}` : ''}</span>
    </header>
    {body}
    {stepIndex === quoteSections.length - 1 && <footer className="rental-quote-page-foot">
      <span>{pending ? 'Guardando…' : ''}</span>
      <div>
        <button type="button" className="insights-secondary" onClick={requestClose} disabled={pending}>Cancelar</button>
        <button type="submit" className="insights-primary" disabled={disabled || pending}>
          {pending ? 'Guardando…' : quote ? 'Guardar cambios' : 'Guardar cotización'}
        </button>
      </div>
    </footer>}
    {photoDialog}
    {addingClient && <RentalQuotationClientDialog className="rental-dialog rac-quote-dialog rac-quote-client" initial={{ nombre: contact.nombre || search.trim(), rut: contact.rut,
      email: contact.email, telefono: contact.telefono }} onClose={() => setAddingClient(false)} onCreated={applyRentalClient} />}
  </form>;

  return <>
    <FormDialog id="rental-quotation-form" title={quote ? 'Editar cotización' : 'Nueva cotización'} code={quote?.codigo ?? 'Rent a Car'}
      headerVariant="brand" headerIcon={<FileText aria-hidden="true" />} className="rental-dialog rental-quote-dialog rac-quote-dialog rac-quote-editor" scrollBody
      dirty={dirty} pending={pending} onClose={onClose} onSubmit={submit}
      submitLabel={quote ? 'Guardar cambios' : 'Guardar cotización'} submitDisabled={disabled}>
      {body}
    </FormDialog>
    {photoDialog}
  </>;
}
