import {
  findRentalRateCard, RENTAL_FEES, RENTAL_FEE_LABELS, RENTAL_VEHICLE_SIZES, rentalRateGroupLabel, rentalTariffSchema,
  rentalVehicleRateAssignmentSchema, resolveRentalTariff,
} from '@unithor/shared';
import { useState } from 'react';

import { rentalInput } from './rental-style';
import RentalDiscountRulesEditor from './RentalDiscountRulesEditor';
import { useRentalConfiguration } from '../../hooks/useRentalConfiguration';
import { saveRentalTariff, useRentalMutation } from '../../hooks/useRentals';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp } from '../../lib/formatters';
import { notifySuccess } from '../../stores/toast.store';
import CurrencyInput from '../common/CurrencyInput';
import FormDialog from '../common/FormDialog';

import type { RentalDiscountRule, RentalVehicle, RentalVehicleRateAssignment, RentalVehicleSize } from '@unithor/shared';
import type { FormEvent } from 'react';

import './rental-dialog.css';

const monetaryFields = [
  ['precioDiario', 'Arriendo por 24 horas'],
  ...RENTAL_FEES.map((fee) => [fee, RENTAL_FEE_LABELS[fee]] as const),
] as const;
type RateMode = 'propia' | 'auto' | 'fija';

export default function RentalTariffDialog({ vehicle, onClose }: { vehicle: RentalVehicle; onClose: () => void }) {
  const initialMode: RateMode = vehicle.tarifa?.tarifaModo === 'auto' || vehicle.tarifa?.tarifaModo === 'fija'
    ? vehicle.tarifa.tarifaModo : !vehicle.tarifa && vehicle.categoriaRentacar ? 'auto' : 'propia';
  const [tipoVehiculo, setTipoVehiculo] = useState(vehicle.tarifa?.tipoVehiculo ?? '');
  const [tamano, setTamano] = useState<RentalVehicleSize | ''>(vehicle.tarifa?.tamano ?? '');
  const [mode, setMode] = useState<RateMode>(initialMode);
  const [selectedCardId, setSelectedCardId] = useState(vehicle.tarifa?.tarifaId ?? '');
  const [precioExcepcion, setPrecioExcepcion] = useState(
    vehicle.tarifa?.precioDiarioExcepcion ? String(vehicle.tarifa.precioDiario) : '',
  );
  const [conceptExceptions, setConceptExceptions] = useState<Record<string, string>>(() => Object.fromEntries(
    (vehicle.tarifa?.conceptosExcepcion ?? []).map((id) => [id, String(vehicle.tarifa?.conceptos?.[id] ?? '')]),
  ));
  const [nota, setNota] = useState(vehicle.tarifa?.tarifaNota ?? '');
  const [amounts, setAmounts] = useState(() => Object.fromEntries(
    monetaryFields.map(([key]) => [key, String((key !== 'precioDiario' ? vehicle.tarifa?.conceptos?.[key] : undefined) ?? vehicle.tarifa?.[key] ?? '')]),
  ));
  const [dirty, setDirty] = useState(false);
  const [discounts, setDiscounts] = useState<RentalDiscountRule[] | undefined>(vehicle.tarifa?.descuentos);
  const [overrides, setOverrides] = useState<Record<string, string>>(() => Object.fromEntries(
    Object.entries(vehicle.tarifa?.conceptos ?? {}).map(([key, value]) => [key, String(value)]),
  ));
  const configurationQuery = useRentalConfiguration();
  const configuration = configurationQuery.data?.configuration;
  const cards = configuration?.tarifas ?? [];
  const hasInsurances = Boolean(configuration?.seguros.length);
  const visibleConcepts = configuration?.conceptos.filter((concept) => !hasInsurances || concept.categoria !== 'seguro' && concept.id !== 'seguro') ?? [];
  const visibleMonetaryFields = monetaryFields.filter(([key]) => !hasInsurances || key !== 'seguro');
  const dynamicConcepts = visibleConcepts.filter((concept) => concept.activo && !RENTAL_FEES.some((fee) => fee === concept.id));
  const fleetCategoryName = vehicle.categoriaRentacarNombre ?? configuration?.categorias.find((category) => category.id === vehicle.categoriaRentacar)?.nombre;
  const effectiveType = tipoVehiculo.trim() || (fleetCategoryName ?? vehicle.categoriaRentacar ?? '').slice(0, 80);
  const group = { tipoVehiculo: effectiveType, tamano: tamano || null, categoriaRentacar: vehicle.categoriaRentacar };
  const matchedCard = findRentalRateCard(cards, group);
  const selectedCard = cards.find((card) => card.id === selectedCardId);
  const previewCard = mode === 'fija' ? selectedCard : matchedCard;
  const centralAssignment = (): RentalVehicleRateAssignment => ({
    version: 2,
    tipoVehiculo: effectiveType,
    tamano: tamano || null,
    tarifaId: mode === 'fija' ? selectedCardId || null : null,
    precioDiario: precioExcepcion.trim() === '' ? null : Number(precioExcepcion),
    conceptos: Object.fromEntries(Object.entries(conceptExceptions).filter(([, value]) => value !== '').map(([id, value]) => [id, Number(value)])),
    nota: nota.trim(),
  });
  const previewTariff = configuration && mode !== 'propia' && effectiveType
    && !(mode === 'fija' && !selectedCardId)
    ? resolveRentalTariff(configuration, centralAssignment(), vehicle.categoriaRentacar)
    : null;
  const showModes = mode !== 'propia' || cards.length > 0 || Boolean(vehicle.categoriaRentacar);
  const [error, setError] = useState('');
  const mutation = useRentalMutation(saveRentalTariff);

  const changeMode = (next: RateMode) => {
    setMode(next);
    setError('');
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    if (!effectiveType) { setError('Indica el tipo de vehículo.'); return; }
    if (mode !== 'propia') {
      if (!configuration || configurationQuery.isError || configurationQuery.isFetching) return;
      if (mode === 'fija' && !selectedCard) { setError('Selecciona una tarifa central.'); return; }
      if (mode === 'fija' && selectedCard && !selectedCard.activa) {
        setError('La tarifa central seleccionada está inactiva. Actívala o elige otra.');
        return;
      }
      if (mode === 'fija' && selectedCard?.categoriaRentacar && selectedCard.categoriaRentacar !== vehicle.categoriaRentacar) {
        setError('La tarifa central no corresponde a la categoría de Flota. Elige otra tarifa.'); return;
      }
      const parsed = rentalVehicleRateAssignmentSchema.safeParse(centralAssignment());
      if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? 'Revisa la tarifa.'); return; }
      const card = parsed.data.tarifaId ? cards.find((entry) => entry.id === parsed.data.tarifaId)
        : findRentalRateCard(cards, { ...parsed.data, categoriaRentacar: vehicle.categoriaRentacar });
      if (!card && parsed.data.precioDiario === null) {
        setError('No hay una tarifa central para este grupo. Indica una excepción de precio o crea una tarifa.');
        return;
      }
      try {
        await mutation.mutateAsync({ id: vehicle.id, tarifa: parsed.data });
        notifySuccess('Tarifa guardada.');
        onClose();
      } catch (cause) {
        setError(getApiErrorMessage(cause, 'No se pudo guardar la tarifa.'));
      }
      return;
    }
    const discountRanges = [...(discounts ?? [])].sort((a, b) => a.desdeDias - b.desdeDias);
    if (discountRanges.some((rule, index) => (rule.hastaDias !== null && rule.hastaDias < rule.desdeDias)
      || (index > 0 && (discountRanges[index - 1].hastaDias === null || rule.desdeDias <= discountRanges[index - 1].hastaDias!)))) {
      setError('Los rangos de descuento deben ser válidos y no superponerse'); return;
    }
    const data = rentalTariffSchema.safeParse({
      tipoVehiculo: effectiveType, ...(tamano ? { tamano } : {}), ...Object.fromEntries(monetaryFields.map(([key]) => [key,
        key !== 'precioDiario' && vehicle.tarifa?.conceptos?.[key] !== undefined ? vehicle.tarifa[key] : Number(amounts[key]),
      ])),
      categoriaRentacar: vehicle.categoriaRentacar, categoriaRentacarNombre: fleetCategoryName,
      ...(vehicle.tarifa ? { seguroIncluidoId: vehicle.tarifa.seguroIncluidoId, seguroObligatorio: vehicle.tarifa.seguroObligatorio,
        ...(initialMode === 'propia' ? { tramos: vehicle.tarifa.tramos, precioSemanal: vehicle.tarifa.precioSemanal,
          precioMensualUF: vehicle.tarifa.precioMensualUF } : {}),
      } : {}),
      ...(discounts !== undefined ? { descuentos: discounts } : {}),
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
      submitLabel="Guardar tarifa" dirty={dirty} pending={mutation.isPending} onClose={onClose} onSubmit={submit} scrollBody
      submitDisabled={mode !== 'propia' && (!configuration || configurationQuery.isError || configurationQuery.isFetching)}>
      <div className="grid gap-3 p-5 text-sm font-semibold text-brand-primaryInk sm:grid-cols-2" onChange={() => setDirty(true)}>
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800 sm:col-span-2">{error}</p>}
        {configurationQuery.isError && <div role="alert" className="rounded-xl bg-red-50 p-3 text-red-800 sm:col-span-2">
          <p>{getApiErrorMessage(configurationQuery.error, 'No se pudieron cargar las tarifas centrales.')}</p>
          <button type="button" className="mt-2 underline" onClick={() => void configurationQuery.refetch()}>Reintentar configuración</button>
        </div>}
        {configurationQuery.isPending && <p role="status" className="text-xs font-normal text-brand-muted sm:col-span-2">
          Cargando tarifas centrales…
        </p>}
        {vehicle.categoriaRentacar && <label className="grid gap-1 sm:col-span-2">Categoría de Flota
          <input className={`${rentalInput} bg-slate-50`} readOnly value={fleetCategoryName ?? vehicle.categoriaRentacar} />
        </label>}
        {showModes && <section className="grid gap-2 rounded-xl border border-brand-line bg-brand-pale/40 p-3 sm:col-span-2">
          <label className="grid gap-1">Modo de tarifa
            <select className={rentalInput} aria-label="Modo de tarifa" value={mode}
              onChange={(event) => changeMode(event.target.value as RateMode)}>
              <option value="propia">Precio propio del vehículo</option>
              <option value="auto">{vehicle.categoriaRentacar ? 'Heredar tarifa de categoría' : 'Automática por tipo y tamaño'}</option>
              <option value="fija">Tarifa central específica</option>
            </select>
          </label>
          {mode === 'fija' && <label className="grid gap-1">Tarifa central
            <select className={rentalInput} aria-label="Tarifa central" value={selectedCardId}
              onChange={(event) => setSelectedCardId(event.target.value)}>
              <option value="">Selecciona una tarifa</option>
              {cards.filter((card) => card.id === selectedCardId || card.activa && (!card.categoriaRentacar || card.categoriaRentacar === vehicle.categoriaRentacar)).map((card) => <option key={card.id} value={card.id}>
                {card.nombre} · {formatClp(card.precioDiario)} / 24 h{card.activa ? '' : ' · Inactiva'}
              </option>)}
            </select>
          </label>}
          {mode !== 'propia' && previewCard && <p className="text-xs font-normal text-brand-muted">
            Tarifa aplicada: <strong>{previewCard.nombre}</strong> · {rentalRateGroupLabel(previewCard, configuration?.categorias)}
            {!previewCard.activa && ' · Inactiva'}
            {previewTariff && <> · {formatClp(previewTariff.precioDiario)} / 24 h</>}
          </p>}
          {mode === 'auto' && !configurationQuery.isPending && !configurationQuery.isError && !matchedCard && <p role="status" className="text-xs font-normal text-amber-900">
            No hay una tarifa central activa para {vehicle.categoriaRentacar ? 'esta categoría' : 'este tipo y tamaño'}. Puedes indicar una excepción de precio.
          </p>}
          {mode === 'fija' && !selectedCardId && <p role="status" className="text-xs font-normal text-brand-muted">
            Selecciona la tarifa central que usará este vehículo o vuelve a la asignación automática.
          </p>}
          {mode !== 'propia' && <label className="grid gap-1">Nota interna de la asignación
            <input className={rentalInput} maxLength={300} value={nota} placeholder="Ej. Tarifa comercial hasta fin de mes"
              aria-label="Nota interna de la asignación"
              onChange={(event) => setNota(event.target.value)} />
          </label>}
        </section>}
        {!vehicle.categoriaRentacar && <><label className="grid gap-1">Tipo de vehículo<input required maxLength={80} className={rentalInput}
          value={tipoVehiculo} onChange={(event) => setTipoVehiculo(event.target.value)} /></label>
        <label className="grid gap-1">Tamaño<select className={rentalInput} value={tamano}
          onChange={(event) => setTamano(RENTAL_VEHICLE_SIZES.find((size) => size === event.target.value) ?? '')}>
          <option value="">Sin definir</option>
          {RENTAL_VEHICLE_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}
        </select></label></>}
        {mode === 'propia' ? <>
          {visibleMonetaryFields.map(([name, label]) => (
            <label key={name} htmlFor={`rental-tariff-${name}`} className="grid gap-1">
              {configuration?.conceptos.find((concept) => concept.id === name)?.nombre ?? label}
              <CurrencyInput id={`rental-tariff-${name}`} className={rentalInput} value={amounts[name] ?? ''}
                aria-label={configuration?.conceptos.find((concept) => concept.id === name)?.nombre ?? label}
                placeholder={name !== 'precioDiario' && vehicle.tarifa?.conceptos?.[name] !== undefined ? `Predeterminado: ${vehicle.tarifa[name]}` : '0'}
                onChange={(value) => {
                  const next = value.slice(0, 9);
                  setAmounts({ ...amounts, [name]: next });
                  if (name !== 'precioDiario' && vehicle.tarifa?.conceptos?.[name] !== undefined) setOverrides({ ...overrides, [name]: next });
                }} />
              {name !== 'precioDiario' && vehicle.tarifa?.conceptos?.[name] !== undefined && <span className="text-xs font-normal text-brand-muted">Precio específico · vacío restaura {vehicle.tarifa[name]}</span>}
            </label>
          ))}
          <div className="rental-config sm:col-span-2">
            <RentalDiscountRulesEditor rules={discounts} legacyTiers={vehicle.tarifa?.tramos} dailyPrice={Number(amounts.precioDiario)}
              tariffLabel="la tarifa del vehículo" disabled={mutation.isPending}
              onChange={(rules) => { setDiscounts(rules); setDirty(true); }} />
          </div>
          {(configurationQuery.isPending || dynamicConcepts.length > 0) && <section className="grid gap-3 border-t border-brand-line pt-3 sm:col-span-2">
            <h3>Precios por concepto</h3>
            {configurationQuery.isPending && <p role="status" className="text-xs text-brand-muted">Cargando conceptos…</p>}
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
        </> : <section className="grid gap-3 border-t border-brand-line pt-3 sm:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3>Excepciones del vehículo</h3>
            <button type="button" className="text-xs font-semibold underline"
              onClick={() => { setPrecioExcepcion(''); setConceptExceptions({}); setDirty(true); }}>Quitar excepciones</button>
          </div>
          <p className="text-xs font-normal text-brand-muted">
            Deja los valores vacíos para heredar la tarifa central. Una excepción sólo cambia este vehículo.
          </p>
          <label className="grid gap-1 sm:max-w-xs">Excepción de precio por 24 horas
            <CurrencyInput className={rentalInput} value={precioExcepcion} placeholder={previewCard ? `Predeterminado: ${previewCard.precioDiario}` : 'Obligatorio sin tarifa'}
              aria-label="Excepción de precio por 24 horas"
              onChange={(value) => setPrecioExcepcion(value.slice(0, 9))} />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            {visibleConcepts.filter((concept) => concept.activo).map((concept) => {
              const included = previewTariff?.incluidos?.includes(concept.id) ?? false;
              const inherited = previewTariff?.conceptos?.[concept.id] ?? concept.precio;
              return <label key={concept.id} className="grid gap-1">
                {concept.nombre} · {included ? 'Incluido' : concept.cobro === 'diario' ? 'Diario' : 'Único'}
                <CurrencyInput className={rentalInput} disabled={included}
                  value={included ? '' : conceptExceptions[concept.id] ?? ''}
                  placeholder={included ? 'Incluido en la tarifa' : `Predeterminado: ${inherited}`}
                  aria-label={`Excepción de ${concept.nombre}`}
                  onChange={(value) => setConceptExceptions({ ...conceptExceptions, [concept.id]: value.slice(0, 9) })} />
              </label>;
            })}
          </div>
        </section>}
      </div>
    </FormDialog>
  );
}
