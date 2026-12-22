import {
  calculateRentalCharges, calculateRentalDiscount, calculateRentalRent, createDefaultRentalConfiguration, createRentalReservationSchema, rentalContractFieldsSchema, resolveRentalGuarantee, RENTAL_DOCUMENT_LABELS, fromRentalLocalTime, getRentalBusinessSchedule, getRentalDailyPrice, getRentalDays, getRentalLocationPrice, rentalNeedsUf, RENTAL_FEES,
  DEFAULT_RENTAL_CONTRACT_CONDITIONS, getQuotationTaxBreakdown, rentalPersonNameMismatch, resolveRentalLocationCharge, resolveRentalLocationId, toRentalLocalTime,
} from '@unithor/shared';
import axios from 'axios';
import { CalendarPlus, Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { ContractDrivers, ContractGuarantee, ContractTerms } from './ContractFormSections';
import { rentalInput } from './rental-style';
import { rentalGuaranteeFields } from './RentalContractGuaranteeSelect';
import RentalDateRangeField from './RentalDateRangeField';
import RentalDiscountEditor, { useRentalDiscount } from './RentalDiscountEditor';
import { RentalDocumentPicker } from './RentalDocumentsEditor';
import { matchesRentalCategory, RentalCategorySelect } from './RentalFiltersPanel';
import RentalIdentityScanner, { rentalIdentityAttachment, rentalIdentityCaptureForDocument } from './RentalIdentityScanner';
import RentalInsuranceSelect from './RentalInsuranceSelect';
import RentalLocationScheduleSelect, { RENTAL_SCHEDULE_LABELS } from './RentalLocationScheduleSelect';
import { useRentalAgreementCompanies } from '../../hooks/useRentalAgreements';
import { useRentalConfiguration, useRentalUf } from '../../hooks/useRentalConfiguration';
import { createDirectRentalContract, uploadRentalDocument } from '../../hooks/useRentalContracts';
import { useRentalIdentityScan } from '../../hooks/useRentalIdentityScan';
import { useRentalClientSearch, useRentalMutation, useRentalVehicles } from '../../hooks/useRentals';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp } from '../../lib/formatters';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';
import { notifySuccess } from '../../stores/toast.store';
import CurrencyInput from '../common/CurrencyInput';
import FormDialog from '../common/FormDialog';
import { SearchableSelect } from '../common/SearchableSelect';

import type { ContractFiles } from './ContractFormSections';
import type { RentalIdentityCapture } from './RentalIdentityScanner';
import type { CreateRentalReservation, RentalContractDetail, RentalContractFields, RentalDocumentType, RentalExtraSelection, RentalFee, RentalLocationSchedule, RentalVehicle } from '@unithor/shared';
import type { FormEvent } from 'react';

import './rental-dialog.css';
import './rental-contract.css';
import './rental-quotations.css';

const field = 'grid min-w-0 gap-1 text-sm font-semibold text-brand-primaryInk';
const labelVehicle = (vehicle: RentalVehicle) => [vehicle.marca, vehicle.modelo].filter(Boolean).join(' ');
const plateKey = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, '');
const defaultContact = { clientId: null as number | null, nombre: '', rut: '', email: '', telefono: '' };
const emptyFields: RentalContractFields = {
  nombre: '', rut: '', email: '', telefono: '', domicilio: '', conductor: { nombre: '', licencia: '', clase: '', vencimiento: '' },
  conductoresAdicionales: [], kilometrajeSalida: null, combustibleSalida: '', montoGarantia: null,
  ultimosCuatro: '', autorizacion: '', notas: '', condiciones: DEFAULT_RENTAL_CONTRACT_CONDITIONS,
};
const defaultConfiguration = createDefaultRentalConfiguration();
const pendingReviewMessage = 'Revisa la lectura del documento antes de guardar. Puedes aplicar los datos o descartar la lectura.';
const durationOptions = [[1, '1 día'], [7, '1 semana'], [30, '30 días']] as const;

function DirectContractReservationForm({ vehicles, onClose, onCreated }: {
  vehicles: RentalVehicle[]; onClose: () => void; onCreated: (detail: RentalContractDetail, pendingFiles?: ContractFiles, toSignature?: boolean) => void;
}) {
  const title = 'Nuevo contrato'; const submitLabel = 'Guardar como borrador';
  const successMessage = 'Contrato creado'; const errorMessage = 'No se pudo crear el contrato.';
  const subject = 'contrato';
  const [requestId] = useState(() => crypto.randomUUID());
  const [vehicleId, setVehicleId] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [priceOverride, setPriceOverride] = useState<string | null>(null);
  const [seguroId, setSeguroId] = useState<string | null>(null);
  const [fees, setFees] = useState<RentalFee[]>([]);
  const [extras, setExtras] = useState<RentalExtraSelection[]>([]);
  const [placeChoice, setPlaces] = useState<{ lugarRetiroId?: string; lugarDevolucionId?: string }>({});
  const [manualSchedules, setManualSchedules] = useState<Record<keyof typeof placeChoice, RentalLocationSchedule>>({ lugarRetiroId: 'normal', lugarDevolucionId: 'normal' });
  const [contact, setContact] = useState(defaultContact);
  const [draft, setDraft] = useState(emptyFields);
  const [files, setFiles] = useState<ContractFiles>({});
  const [incoming, setIncoming] = useState<RentalIdentityCapture>();
  const [reviewedVoucher, setReviewedVoucher] = useState<File>();
  const [fileErrors, setFileErrors] = useState<Partial<Record<RentalDocumentType, string>>>({});
  const maxFileSize = useRentalIdentityScan().data?.maxFileSizeMb ?? 10;
  const [scanning, setScanning] = useState(false);
  const [reviewPending, setReviewPending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [contractType, setContractType] = useState<'normal' | 'convenio'>('normal');
  const [monthlyPrice, setMonthlyPrice] = useState('');
  const isAgreement = contractType === 'convenio';
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const alertRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error) alertRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [error]);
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
    const tariffRevision = (vehiclesQuery.data ?? vehicles).find(({ id }) => id === input.fleetVehicleId)?.tariffRevision;
    return createDirectRentalContract({
      tipo: contractType, ...(isAgreement ? { tarifaMensual: Number(monthlyPrice), agreementClientId: contact.clientId ?? undefined } : {}),
      arriendo: { ...input, clientId: isAgreement ? null : input.clientId, ...(tariffRevision ? { tariffRevision } : {}) },
      ...(draft !== emptyFields ? { campos: rentalContractFieldsSchema.parse({
        ...fields, nombre: input.nombre, rut: input.rut, email: input.email, telefono: input.telefono,
        conductor: { ...fields.conductor, nombre: fields.conductor.nombre.trim() || (isAgreement ? '' : input.nombre) },
        notas: input.notas,
      }) } : {}),
    });
  });
  const configurationQuery = useRentalConfiguration();
  const vehiclesQuery = useRentalVehicles(false);
  const currentVehicles = vehiclesQuery.data ?? vehicles;
  const configuration = configurationQuery.data?.configuration ?? defaultConfiguration;
  const preferredPlace = resolveRentalLocationId(configuration, null, 'Central') ?? '';
  const places = {
    lugarRetiroId: placeChoice.lugarRetiroId ?? preferredPlace,
    lugarDevolucionId: placeChoice.lugarDevolucionId ?? preferredPlace,
  };
  const insurances = configuration.seguros;
  const hasInsurances = insurances.length > 0;
  const generalClients = useRentalClientSearch(isAgreement ? '' : search);
  const agreementClients = useRentalAgreementCompanies(isAgreement && search.trim().length >= 2 ? search.trim() : '');
  const clients = isAgreement ? agreementClients : generalClients;
  const clientOptions = isAgreement ? (agreementClients.data ?? []).map((item) => ({ ...item, id: item.clientId })) : generalClients.data;
  const vehicle = currentVehicles.find(({ id }) => String(id) === vehicleId);
  const tariff = vehicle?.tarifa ? { ...vehicle.tarifa,
    categoriaRentacar: vehicle.categoriaRentacar === undefined ? vehicle.tarifa.categoriaRentacar : vehicle.categoriaRentacar,
    categoriaRentacarNombre: vehicle.categoriaRentacar === null ? null : vehicle.categoriaRentacarNombre ?? vehicle.tarifa.categoriaRentacarNombre,
  } : undefined;
  const [discount, setDiscount] = useRentalDiscount(vehicleId, tariff);
  const start = fromRentalLocalTime(trip.retiro);
  const end = fromRentalLocalTime(trip.devolucion);
  const hours = configuration.horario;
  const schedules = hours ? {
    lugarRetiroId: start ? getRentalBusinessSchedule(hours, start) : 'normal' as const,
    lugarDevolucionId: end ? getRentalBusinessSchedule(hours, end) : 'normal' as const,
  } : manualSchedules;
  const days = start && end ? getRentalDays(start, end) : 0;
  const price = priceOverride ?? (tariff ? String(getRentalDailyPrice(tariff, days || 1)) : '');
  const effectiveSeguroId = seguroId ?? tariff?.seguroIncluidoId ?? null;
  const guaranteeCategory = tariff?.categoriaRentacar;
  const guarantee = resolveRentalGuarantee(configuration, guaranteeCategory, effectiveSeguroId, draft.garantiaTarifaId)
    ?? resolveRentalGuarantee(configuration, guaranteeCategory, effectiveSeguroId);
  const fields: RentalContractFields = { ...draft, nombre: contact.nombre, rut: contact.rut, email: contact.email, telefono: contact.telefono, ...rentalGuaranteeFields(guarantee) };
  const updateDraft = (patch: Partial<RentalContractFields>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setDirty(true);
  };
  const edit = <K extends keyof RentalContractFields>(key: K, value: RentalContractFields[K]) => updateDraft({ [key]: value });
  const pick = (type: RentalDocumentType, file: File) => {
    if (!file.size || file.size > maxFileSize * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(file.type)) {
      setFileErrors((current) => ({ ...current, [type]: `Elige un PDF, JPG, PNG o WebP de hasta ${maxFileSize} MB.` }));
      return;
    }
    setFileErrors((current) => ({ ...current, [type]: undefined }));
    setFiles((current) => ({ ...current, [type]: file }));
    setDirty(true);
  };
  const clear = (type: RentalDocumentType) => {
    setFiles((current) => ({ ...current, [type]: undefined }));
    setFileErrors((current) => ({ ...current, [type]: undefined }));
    if (incoming && rentalIdentityAttachment(incoming) === type) setIncoming(undefined);
  };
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
  const needsUf = !isAgreement && rentalNeedsUf(configuration, tariff, days, Number(price), selectedExtras);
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
      const discountAmount = calculateRentalDiscount(rent.subtotal, isAgreement ? null : discount);
      charges = calculateRentalCharges(configuration, tariff, days, { ...selection, useDurationRates: !isAgreement }, uf);
      total = rent.subtotal - discountAmount + charges.total;
      if (total > 999_999_999) throw new Error('El total supera el máximo permitido.');
    }
  } catch (cause) { chargeError = cause instanceof Error ? cause.message : 'Revisa los cargos seleccionados.'; }
  const tax = getQuotationTaxBreakdown(total);
  const selectPlace = (key: keyof typeof places, id: string) => {
    const fee = key === 'lugarRetiroId' ? 'entrega' : 'devolucion';
    setPlaces((current) => ({ ...current, [key]: id }));
    setFees((current) => current.filter((item) => item !== fee));
    const place = configuration.lugares.find((item) => item.id === id);
    setTrip((current) => ({ ...current, [key === 'lugarRetiroId' ? 'lugarRetiro' : 'lugarDevolucion']: place?.nombre ?? '' }));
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
    if (submitting.current || scanning) return;
    const toSignature = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'sign';
    setError('');
    if (reviewPending) {
      setError(pendingReviewMessage); return;
    }
    if (isAgreement && (!contact.clientId || Number(monthlyPrice) <= 0)) {
      setError('Selecciona una empresa de convenio aprobada e indica la mensualidad.'); return;
    }
    if (configurationChanged || tariffChanged || configurationQuery.isFetching || vehiclesQuery.isFetching || vehiclesQuery.isError) return;
    if (!configurationQuery.data?.revision || configurationQuery.isError) {
      setError(`Carga la configuración antes de guardar ${subject === 'contrato' ? 'el' : 'la'} ${subject}.`); return;
    }
    if (files.garantia_voucher?.type.startsWith('image/') && files.garantia_voucher !== reviewedVoucher) {
      setError('Confirma que el voucher oculta el número completo y el código de seguridad.'); return;
    }
    const validated = rentalContractFieldsSchema.safeParse(fields);
    if (draft !== emptyFields && !validated.success) {
      setError(validated.error.issues[0]?.message ?? 'Revisa los datos del contrato.'); return;
    }
    if (chargeError) { setError(chargeError); return; }
    if (!start || !end) {
      setError('Revisa la fecha y hora de retiro y devolución.');
      return;
    }
    const data = createRentalReservationSchema.safeParse({
      ...contact, requestId, fleetVehicleId: Number(vehicleId), precioDiario: Number(price), ...selection,
      ...(!isAgreement ? { descuento: discount } : {}),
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
      setSaving(true);
      const created = await mutation.mutateAsync(data.data);
      const pending: ContractFiles = {};
      for (const [type, file] of Object.entries(files) as [RentalDocumentType, File | undefined][]) {
        if (!file || created.documentos.some(({ tipo }) => tipo === type)) continue;
        try {
          created.documentos.push(await uploadRentalDocument(created.reserva.id, type, 0, file));
        } catch {
          // The contract exists. Keep only failed uploads for retry, without creating another booking.
          pending[type] = file;
        }
      }
      if (Object.keys(pending).length) onCreated(created, pending);
      else {
        notifySuccess(successMessage);
        if (toSignature) onCreated(created, undefined, true);
        else onCreated(created);
      }
    } catch (cause) {
      const code = axios.isAxiosError<{ error?: { code?: string } }>(cause) ? cause.response?.data?.error?.code : undefined;
      if (code === 'RENTAL_CONFIGURATION_CHANGED') setConfigurationChanged(true);
      if (code === 'RENTAL_TARIFF_CHANGED') setTariffChanged(true);
      if (code === 'RENTAL_UF_CHANGED') void ufQuery.refetch();
      setError(getApiErrorMessage(cause, errorMessage));
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  };
  return (
    <FormDialog id="rental-create" title={title} code="Rent a Car" headerVariant="brand" className="rental-dialog rental-contract-dialog contract-workspace" pendingText={scanning ? 'Leyendo documento…' : undefined}
      headerIcon={<CalendarPlus aria-hidden="true" />} dirty={dirty} pending={saving || scanning} scrollBody
      onClose={onClose} onSubmit={submit} submitLabel={submitLabel}
      submitDisabled={!tariff || !configurationQuery.data?.revision || configurationQuery.isError || configurationQuery.isFetching || vehiclesQuery.isFetching || vehiclesQuery.isError || configurationChanged || tariffChanged || Boolean(chargeError)}>
      <div className="contract-create-body grid gap-4" onChange={() => setDirty(true)}>
        {error && <p ref={alertRef} className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800" role="alert">{error}</p>}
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
        <label className="contract-type">Tipo de contrato<select className={rentalInput} value={contractType} onChange={(event) => {
          setContractType(event.target.value === 'convenio' ? 'convenio' : 'normal'); setDirty(true);
           setContact(defaultContact); setSearch('');
          setDraft(emptyFields); setFiles({}); setIncoming(undefined); setReviewedVoucher(undefined); setFileErrors({});
        }}>
          <option value="normal">Normal</option><option value="convenio">Convenio</option>
        </select></label>
        <div className="contract-columns">
          <div className="contract-column">
        <section className="grid gap-3">
          <h3 className="font-bold text-brand-primaryInk">{isAgreement ? 'Empresa' : 'Arrendatario'}</h3>
          {isAgreement && <p className="text-sm text-brand-muted">{contact.clientId ? 'Convenio aprobado' : 'Busca una empresa aprobada en Clientes de convenio.'}</p>}
          <RentalIdentityScanner key={contractType} fields={fields} disabled={saving}
            incomingCapture={incoming} conductorOnly={isAgreement}
            documentTypes={isAgreement ? ['licencia'] : ['ci', 'pasaporte', 'licencia']} attachByDefault autoFill
            onBusyChange={setScanning} onDirtyChange={(changed) => {
              setReviewPending(changed);
              if (changed) setDirty(true);
              else setError((previous) => previous === pendingReviewMessage ? '' : previous);
            }}
            onApply={(next, photo, reading) => {
              if (!isAgreement) setContact((current) => ({ ...current, nombre: next.nombre, rut: next.rut,
                ...(current.nombre !== next.nombre || current.rut !== next.rut ? { clientId: null } : {}) }));
              updateDraft({ domicilio: next.domicilio, conductor: next.conductor,
                ...(reading?.nombre && reading.documento !== 'licencia' && !isAgreement ? { nombreDocumentoIdentidad: reading.nombre } : {}) });
              if (photo) pick(rentalIdentityAttachment(photo), photo.file);
            }} />
          {rentalPersonNameMismatch(fields.nombreDocumentoIdentidad ?? '', contact.nombre) && <p role="alert" className="text-amber-900">
            El nombre del documento difiere del arrendatario.
          </p>}
          <details className="contract-attachments">
            <summary>Adjuntos de identidad ({Object.keys(files).filter((type) => files[type as RentalDocumentType] &&
              !['tarjeta_credito', 'garantia_voucher'].includes(type)).length})</summary>
            {(['ci_frente', 'ci_reverso', 'pasaporte', 'licencia_frente', 'licencia_reverso'] as const)
              .filter((type) => !isAgreement || type.startsWith('licencia')).map((type) => (
              <div className="contract-attachment" key={type}>
                <span>{RENTAL_DOCUMENT_LABELS[type]}</span>
                <RentalDocumentPicker type={type} file={files[type]} existing={false} disabled={saving || scanning}
                  onPick={(file) => {
                    pick(type, file);
                    if (file.size <= maxFileSize * 1024 * 1024) setIncoming(rentalIdentityCaptureForDocument(type, file));
                  }} />
                {files[type] && <button className="contract-remove-file" type="button" onClick={() => clear(type)}>
                  Quitar {files[type]?.name}
                </button>}
                {fileErrors[type] && <span role="alert">{fileErrors[type]}</span>}
              </div>
            ))}
          </details>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-brand-muted" aria-hidden="true" />
            <input type="search" aria-label="Buscar cliente por nombre o RUT" placeholder="Buscar por nombre o RUT"
              className={`${rentalInput} pl-9`} value={search} onChange={(event) => setSearch(event.target.value)} maxLength={100} />
            {search.trim().length >= 2 && (
              <div className="mt-1 max-h-36 overflow-y-auto rounded-xl border border-brand-line bg-white">
                {clientOptions?.map((client) => (
                  <button type="button" key={client.id} className="block w-full px-3 py-2 text-left text-sm text-brand-primaryInk hover:bg-brand-pale"
                    onClick={() => {
                      setContact({ clientId: client.id, nombre: client.nombre, rut: client.rut ?? '', email: client.email ?? '', telefono: client.telefono ?? '' });
                      setSearch('');
                      setDirty(true);
                    }}>{client.nombre}{client.rut ? ` · ${client.rut}` : ''}</button>
                ))}
                {!clientOptions?.length && <p className="p-2 text-sm text-brand-muted">
                  {clients.isError ? 'No se pudo buscar.' : clients.isFetching ? 'Buscando…' : 'Sin coincidencias'}
                </p>}
              </div>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={field}>{isAgreement ? 'Razón social' : 'Nombre completo'}<input required readOnly={isAgreement} maxLength={180} className={rentalInput}
              value={contact.nombre} onChange={(event) => setContact({ ...contact, nombre: event.target.value, clientId: null })} /></label>
            <label className={field}>RUT / documento<input readOnly={isAgreement} maxLength={20} className={rentalInput}
              value={contact.rut} onChange={(event) => setContact({ ...contact, rut: event.target.value, clientId: null })} /></label>
            <label className={field}>Correo<input type="email" required maxLength={180} className={rentalInput}
              value={contact.email} onChange={(event) => setContact({ ...contact, email: event.target.value })} /></label>
            <label className={field}>Teléfono<input type="tel" maxLength={30} className={rentalInput}
              value={contact.telefono} onChange={(event) => setContact({ ...contact, telefono: event.target.value })} /></label>
            <label className={`${field} sm:col-span-2`}>Domicilio<input className={rentalInput} maxLength={220} value={draft.domicilio}
              onChange={(event) => edit('domicilio', event.target.value)} /></label>
          </div>
        </section>

        <ContractDrivers fields={fields} edit={edit} files={files} busy={scanning || saving} onBusy={setScanning}
          pick={pick} clear={clear} draftEditable onError={setError} />
        <section className="grid min-w-0 gap-2 border-t border-brand-line pt-3">
          <h3 className="font-bold text-brand-primaryInk">Garantía</h3>
          <ContractGuarantee fields={fields} edit={edit} files={files} busy={scanning || saving} onBusy={setScanning}
            pick={pick} configuration={configuration} isAgreement={isAgreement} guaranteeCategory={guaranteeCategory}
            guaranteeCategoryName={tariff?.categoriaRentacarNombre} guaranteeInsurance={effectiveSeguroId}
            locked={false} fileErrors={fileErrors} onChange={updateDraft} onVoucherReviewed={setReviewedVoucher} />
          {(['tarjeta_credito', 'garantia_voucher'] as const).map((type) => files[type] &&
            <button type="button" className="contract-remove-file" key={type} onClick={() => clear(type)}>Quitar {RENTAL_DOCUMENT_LABELS[type]}</button>)}
        </section>
          </div>
          <div className="contract-column">
        <section className="grid gap-3">
          <h3 className="font-bold text-brand-primaryInk">Vehículo</h3>
           <div className="contract-vehicle-data grid gap-3 sm:grid-cols-2">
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
                  setVehicleId(value); setPriceOverride(null); setSeguroId(null);
                  setFees([]);
                  setExtras([]);
                }} />
            </div>
            <label className={field}>Tipo de vehículo<input className={`${rentalInput} bg-slate-50`} readOnly value={tariff?.tipoVehiculo ?? ''} /></label>
            <label className={field}>Modelo<input className={`${rentalInput} bg-slate-50`} readOnly value={vehicle ? labelVehicle(vehicle) : ''} /></label>
          </div>
           {vehicle && !tariff && <p role="status" className="text-sm text-amber-800">Revisa la categoría en Flota y su precio en Tarifas.</p>}
          {!currentVehicles.length && <p role="status" className="text-sm text-brand-muted">Aún no hay vehículos disponibles en Flota.</p>}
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
            {([['lugarRetiroId', 'lugarRetiro', 'retiro', 'entrega'], ['lugarDevolucionId', 'lugarDevolucion', 'devolución', 'devolucion']] as const).map(([idKey, nameKey, title, fee]) => (
              <div key={idKey} className="rental-quote-leg">
                <label className={field}>Lugar de {title}<select className={rentalInput} value={places[idKey]} onChange={(event) => selectPlace(idKey, event.target.value)}>
                  <option value="">Dirección libre</option>
                  {configuration.lugares.filter((place) => place.activo).map((place) => {
                    const charge = resolveRentalLocationCharge(place, fee, schedules[idKey], tariff?.incluidos?.includes(fee));
                    return <option key={place.id} value={place.id}>{place.nombre} · {charge.incluido ? 'Incluido' : formatClp(charge.precioUnitario)}</option>;
                  })}
                  {places[idKey] && !configuration.lugares.some((place) => place.id === places[idKey] && place.activo) && <option value={places[idKey]}>Lugar no disponible</option>}
                 </select></label>
                 {hours ? <p className="rental-quote-muted" aria-label={`Cargo de ${title}`} aria-live="polite">
                   <span>{RENTAL_SCHEDULE_LABELS[schedules[idKey]]}</span>
                   {!isAgreement && charges && resolvedPlaces[idKey] && <>
                     {' · '}<strong>{formatClp(charges.cargos[fee] ?? 0)}</strong>
                     {charges.cargosDetalle.find((line) => line.conceptoId === fee)?.incluido && ' · Incluido'}
                   </>}
                   {!resolvedPlaces[idKey] && schedules[idKey] !== 'normal' && <span className="block text-amber-800">Dirección sin tarifa de lugar</span>}
                 </p>
                   : places[idKey] && <RentalLocationScheduleSelect title={title} value={schedules[idKey]}
                      onChange={(value) => { setManualSchedules((current) => ({ ...current, [idKey]: value })); setDirty(true); }} />}
                {!places[idKey] && <label className={field}>Dirección de {title}<input required maxLength={180} className={rentalInput} value={trip[nameKey]}
                  onChange={(event) => setTripField(nameKey, event.target.value)} /></label>}
              </div>
            ))}
            </div>
          </RentalDateRangeField>
        </section>
        <section className="contract-costs grid gap-3 rounded-2xl bg-brand-pale p-4">
          <h3 className="font-bold text-brand-primaryInk">Tarifa y servicios</h3>
          {isAgreement && <div className="grid gap-1 sm:max-w-xs">
            <label className={field} htmlFor="rental-monthly-price">Mensualidad pactada
              <CurrencyInput id="rental-monthly-price" className={rentalInput} value={monthlyPrice}
                onChange={(value) => { setMonthlyPrice(value.slice(0, 9)); setDirty(true); }} />
            </label>
            <p className="text-xs text-brand-muted">Facturación mensual vencida. Incluye los conceptos seleccionados.</p>
          </div>}
          {!isAgreement && <div className="grid gap-3 sm:grid-cols-2">
            <label className={field} htmlFor="rental-price">Precio por 24 horas
              <CurrencyInput id="rental-price" className={rentalInput} value={price} disabled={!tariff}
                onChange={(value) => { setPriceOverride(value.slice(0, 9)); setDirty(true); }} />
            </label>
            <div className="flex flex-wrap items-end justify-between gap-2 text-brand-primaryInk">
              <span className="whitespace-nowrap text-xs">{days} {days === 1 ? 'día' : 'días'}</span>
              <div className="text-right"><span className="block text-xs">Total del contrato</span><strong className="text-xl">{formatClp(isAgreement ? total : tax.total)}</strong>
                {!isAgreement && <span className="block text-xs">Neto {formatClp(tax.neto)} · IVA {formatClp(tax.iva)}</span>}</div>
            </div>
          </div>}
          {!isAgreement && tariff && <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-brand-primaryInk">
            <span>{priceOverride === null ? 'Precio diario de tarifa' : 'Precio editado'}</span>
            <button type="button" className="font-semibold underline" onClick={() => { setPriceOverride(null); setDirty(true); }}>Usar precio de tarifa</button>
          </div>}
          {!isAgreement && <RentalDiscountEditor value={discount} tariff={tariff} days={days} disabled={!tariff}
            onChange={(value) => { setDiscount(value); setDirty(true); }} />}
          <RentalInsuranceSelect id="rental-insurance" insurances={insurances} tariff={tariff}
            categoriaRentacar={tariff?.categoriaRentacar} value={seguroId} days={days}
            onChange={(value) => { setSeguroId(value); setDirty(true); }} />
          {tariff && <div className="grid gap-2 sm:grid-cols-2">
            {visibleConcepts.filter((concept) => concept.activo).map((concept) => {
              const legacy = RENTAL_FEES.find((fee) => fee === concept.id);
              const included = tariff.incluidos?.includes(concept.id);
              const selected = Boolean(included || (legacy ? selectedFees.includes(legacy) : extras.some((extra) => extra.conceptoId === concept.id)));
              const automatic = legacy && autoFees.includes(legacy);
              const quantity = extras.find((extra) => extra.conceptoId === concept.id)?.cantidad ?? 1;
              let amount = 0;
              try {
                 const result = calculateRentalCharges(configuration, tariff, days || 1, { ...selection, useDurationRates: !isAgreement, cargos: legacy ? [legacy] : [], extras: legacy ? [] : [{ conceptoId: concept.id, cantidad: quantity }] }, uf);
                amount = legacy ? result.cargos[legacy] ?? 0 : result.adicionales[0]?.total ?? 0;
              }
              catch { /* A selected unavailable place is reported above. */ }
              const description = automatic && legacy === 'devolucion' ? 'Devolución' : automatic && legacy === 'entrega' ? 'Retiro' : concept.nombre;
              return <div key={concept.id} className="grid content-start gap-1 text-sm text-brand-primaryInk">
                <label className="flex items-center gap-2"><input type="checkbox" className="accent-brand-primary" checked={selected} disabled={Boolean(automatic || included)}
                  onChange={(event) => {
                    if (legacy) setFees(event.target.checked ? [...fees, legacy] : fees.filter((item) => item !== legacy));
                    else setExtras(event.target.checked ? [...extras, { conceptoId: concept.id, cantidad: 1 }] : extras.filter((item) => item.conceptoId !== concept.id));
                  }} />{description}{!isAgreement && ` · ${formatClp(amount)}`}{!isAgreement && concept.cobro === 'diario' ? ` · ${days || 1} días` : ''}{included && !amount ? ' · Incluido' : automatic ? ' · Según lugar' : ''}
                </label>
                {!legacy && selected && !included && <label className="flex items-center gap-2 text-xs">Cantidad de {concept.nombre}<input type="number" min={1} max={99} step={1}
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
          <label className={field}>Observaciones<textarea className={`${rentalInput} h-auto py-2`} rows={2}
            maxLength={2000} value={trip.notas} onChange={(event) => setTripField('notas', event.target.value)} /></label>
        <ContractTerms value={draft.condiciones} onChange={(value) => edit('condiciones', value)} />
          </div>
        </div>
        {files.garantia_voucher?.type.startsWith('image/') && <button className="insights-primary justify-self-end" type="submit" value="sign"
          disabled={!tariff || !fields.montoGarantia || Boolean(chargeError)}>Guardar y pasar a firma</button>}
      </div>
    </FormDialog>
  );
}

export default function DirectRentalContractForm(props: {
  vehicles: RentalVehicle[]; onClose: () => void; onCreated: (detail: RentalContractDetail, pendingFiles?: ContractFiles, toSignature?: boolean) => void;
}) {
  const user = useAuthStore((state) => state.user);
  if (!user || !(['read', 'create', 'update'] as const).every((action) => hasUserPermission(user, 'rent_a_car', action))) return null;
  return <DirectContractReservationForm {...props} />;
}
