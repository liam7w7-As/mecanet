import {
  calculateRentalDiscount, describeRentalBlocks, formatRentalUfAmount, fromRentalLocalTime, getQuotationTaxBreakdown,
  getRentalBusinessSchedule, getRentalDays, RENTAL_FEE_LABELS, resolveRentalLocationCharge, resolveRentalLocationId, toRentalLocalTime,
} from '@unithor/shared';

import { rentalInput } from './rental-style';
import RentalDateRangeField from './RentalDateRangeField';
import RentalDiscountEditor from './RentalDiscountEditor';
import RentalLocationScheduleSelect, { RENTAL_SCHEDULE_LABELS } from './RentalLocationScheduleSelect';
import { formatRentalDate, rentalTimeLabel } from '../../hooks/useRentals';
import { formatClp } from '../../lib/formatters';
import CurrencyInput from '../common/CurrencyInput';

import './rental-quotations.css';

import type { ContractPriceWrite } from '../../hooks/useRentalContracts';
import type { RentalConfiguration, RentalDiscount, RentalFee, RentalLocationSchedule, RentalReservation, RentalVehicle } from '@unithor/shared';
import type { RentalRentBreakdown } from '@unithor/shared';

export interface ContractCommercialDraft {
  precioDiario?: string;
  descuento?: RentalDiscount | null;
  lineas: Record<string, { precioUnitario: string; incluido: boolean }>;
}
export interface ContractRentalDraft {
  fleetVehicleId: number; retiro: string; devolucion: string; lugarRetiro: string; lugarDevolucion: string;
  lugarRetiroId?: string | null; lugarDevolucionId?: string | null;
  horarioRetiro?: RentalLocationSchedule; horarioDevolucion?: RentalLocationSchedule;
}
interface CommercialLine {
  id: string; nombre: string; precioUnitario: number; incluido: boolean; cantidad: number; cobro: 'unico' | 'diario';
  renta?: RentalRentBreakdown;
  horario?: RentalLocationSchedule;
}
const field = 'grid min-w-0 gap-1 text-sm font-semibold text-brand-primaryInk';
const locations = [
  { fee: 'entrega', name: 'lugarRetiro', id: 'lugarRetiroId', schedule: 'horarioRetiro', title: 'retiro' },
  { fee: 'devolucion', name: 'lugarDevolucion', id: 'lugarDevolucionId', schedule: 'horarioDevolucion', title: 'devolución' },
] as const;

export const contractRentalDraft = (booking: RentalReservation, offsetMinutes = 0): ContractRentalDraft => ({
  fleetVehicleId: booking.fleetVehicleId,
  retiro: toRentalLocalTime(new Date(Date.parse(booking.retiroAt) + offsetMinutes * 60_000)),
  devolucion: toRentalLocalTime(new Date(Date.parse(booking.devolucionAt) + offsetMinutes * 60_000)),
  lugarRetiro: booking.detalle.lugarRetiro, lugarDevolucion: booking.detalle.lugarDevolucion,
});

export function contractLocationSelection(booking: RentalReservation, draft: ContractRentalDraft, configuration?: RentalConfiguration) {
  const detail = booking.detalle;
  const id = ({ name, id }: typeof locations[number]) => {
    const storedId = draft[id] === undefined && draft[name] === detail[name] ? detail[id] : draft[id];
    return configuration ? resolveRentalLocationId(configuration, storedId, draft[name]) : storedId;
  };
  const schedule = (time: string, saved?: RentalLocationSchedule): RentalLocationSchedule => {
    const date = fromRentalLocalTime(time);
    return configuration?.horario && date ? getRentalBusinessSchedule(configuration.horario, date) : saved ?? 'normal';
  };
  return { lugarRetiroId: id(locations[0]), lugarDevolucionId: id(locations[1]),
    horarioRetiro: schedule(draft.retiro, draft.horarioRetiro ?? detail.horarioRetiro),
    horarioDevolucion: schedule(draft.devolucion, draft.horarioDevolucion ?? detail.horarioDevolucion) };
}

function normalLocationIncluded(booking: RentalReservation, configuration: RentalConfiguration, fee: 'entrega' | 'devolucion') {
  const detail = booking.detalle;
  const tariff = configuration.tarifas.find(({ id }) => id === detail.tarifaId);
  const snapshot = detail.cargosDetalle?.find(({ conceptoId }) => conceptoId === fee);
  return tariff?.incluidos.includes(fee) ?? snapshot?.incluidoHorarioNormal ?? snapshot?.incluido ?? false;
}

export function contractCommercialLines(booking: RentalReservation, configuration?: RentalConfiguration, draft?: ContractRentalDraft): CommercialLine[] {
  const detail = booking.detalle;
  const tariff = configuration?.tarifas.find(({ id }) => id === detail.tarifaId);
  const lines = Object.entries(detail.cargos).map(([key, total]): CommercialLine => {
    const fee = key as RentalFee;
    const concept = configuration?.conceptos.find(({ id }) => id === fee);
    const snapshot = detail.cargosDetalle?.find(({ conceptoId }) => conceptoId === fee);
    const insurance = fee === 'seguro' ? detail.seguro : undefined;
    const cobro = insurance?.cobro ?? snapshot?.cobro ?? concept?.cobro ?? (fee === 'seguro' ? 'diario' : 'unico');
    const included = insurance?.incluido ?? snapshot?.incluido ?? (total === 0 && Boolean(tariff?.incluidos.includes(fee)));
    return { id: fee, nombre: detail.cargoNombres?.[fee] ?? insurance?.nombre ?? snapshot?.nombre ?? RENTAL_FEE_LABELS[fee], cantidad: snapshot?.cantidad ?? 1, cobro,
      incluido: included, precioUnitario: insurance?.precioUnitario ?? (included ? snapshot?.precioReferencia : undefined) ?? snapshot?.precioUnitario ?? (included
        ? tariff?.conceptos[fee] ?? concept?.precio ?? 0 : (total ?? 0) / (cobro === 'diario' ? detail.dias : 1)) };
  });
  for (const extra of detail.adicionales ?? []) {
    const concept = configuration?.conceptos.find(({ id }) => id === extra.conceptoId);
    const included = extra.incluido ?? (extra.total === 0 && Boolean(tariff?.incluidos.includes(extra.conceptoId)));
    lines.push({ id: extra.conceptoId, nombre: extra.nombre, cantidad: extra.cantidad, cobro: extra.cobro,
      renta: extra.renta,
      incluido: included, precioUnitario: included
        ? extra.precioReferencia ?? (extra.precioUnitario || (tariff?.conceptos[extra.conceptoId] ?? concept?.precio ?? 0)) : extra.precioUnitario });
  }
  if (configuration && draft) {
    const selection = contractLocationSelection(booking, draft, configuration);
    const original = contractLocationSelection(booking, contractRentalDraft(booking), configuration);
    for (const { fee, id, name, schedule } of locations) {
      const place = configuration.lugares.find((entry) => entry.id === selection[id] && entry.activo);
      const concept = configuration.conceptos.find((entry) => entry.id === fee && entry.activo);
      if (!concept) continue;
      const index = lines.findIndex((line) => line.id === fee);
      const changedPlace = draft[name] !== detail[name] || selection[id] !== original[id];
      const changedSchedule = selection[schedule] !== (detail[schedule] ?? 'normal');
      const normalIncluded = normalLocationIncluded(booking, configuration, fee);
      if (!place) {
        // Switching to a free address must not carry over the previous location's charge.
        if (changedPlace && original[id] && !selection[id] && index >= 0) {
          if (normalIncluded) lines[index] = { ...lines[index], incluido: true, precioUnitario: tariff?.conceptos[fee] ?? concept.precio };
          else lines.splice(index, 1);
        }
        continue;
      }
      const charge = resolveRentalLocationCharge(place, fee, selection[schedule], normalIncluded);
      if (index >= 0 && !changedPlace && !changedSchedule) {
        // Old drafts could carry the normal automatic inclusion into a special schedule.
        // Keep negotiated prices and any explicit waiver of the special price.
        const snapshot = detail.cargosDetalle?.find(({ conceptoId }) => conceptoId === fee);
        const legacyInclusion = charge.incluidoHorarioNormal && lines[index].incluido
          && detail.cargos[fee] === 0 && snapshot?.incluidoHorarioNormal === undefined;
        if (!legacyInclusion) {
          lines[index].horario = selection[schedule];
          continue;
        }
      }
      if (index < 0 && charge.precioUnitario === 0 && !normalIncluded) continue;
      const line: CommercialLine = { id: fee, nombre: detail.cargoNombres?.[fee] ?? concept.nombre,
        precioUnitario: charge.precioUnitario, incluido: charge.incluido, horario: selection[schedule], cantidad: 1, cobro: concept.cobro };
      if (index >= 0) lines[index] = line;
      else lines.push(line);
    }
  }
  return lines;
}

export function contractLocationPricingChanged(booking: RentalReservation, draft: ContractRentalDraft, configuration?: RentalConfiguration): boolean {
  const before = contractCommercialLines(booking, configuration).filter(({ id }) => id === 'entrega' || id === 'devolucion');
  const after = contractCommercialLines(booking, configuration, draft).filter(({ id }) => id === 'entrega' || id === 'devolucion');
  const amounts = (lines: CommercialLine[]) => lines.map(({ id, precioUnitario, incluido }) => ({ id, precioUnitario, incluido }));
  return JSON.stringify(amounts(before)) !== JSON.stringify(amounts(after));
}

export function contractPriceWrite(draft: ContractCommercialDraft): ContractPriceWrite | undefined {
  if (draft.precioDiario === undefined && draft.descuento === undefined && !Object.keys(draft.lineas).length) return undefined;
  const valid = (value: string, minimum = 0) => value !== '' && Number.isSafeInteger(Number(value)) && Number(value) >= minimum && Number(value) <= 999_999_999;
  if (draft.precioDiario !== undefined && !valid(draft.precioDiario, 1)) throw new Error('Ingresa una tarifa diaria mayor a cero.');
  const lineas = Object.entries(draft.lineas).map(([id, line]) => {
    if (!valid(line.precioUnitario)) throw new Error('Revisa el precio de los servicios.');
    return { id, precioUnitario: Number(line.precioUnitario), incluido: line.incluido };
  });
  return { ...(draft.precioDiario === undefined ? {} : { precioDiario: Number(draft.precioDiario) }),
    ...(draft.descuento === undefined ? {} : { descuento: draft.descuento }), lineas };
}

export default function ContractCommercialEditor({ booking, value, onChange, arriendo: draft, onRentalChange, vehicles, configuration, disabled, monthly }: {
  booking: RentalReservation; value: ContractCommercialDraft; onChange: (value: ContractCommercialDraft) => void;
  arriendo: ContractRentalDraft; onRentalChange: (value: ContractRentalDraft) => void;
  vehicles: RentalVehicle[]; configuration?: RentalConfiguration; disabled: boolean;
  monthly?: { value: number | null | undefined; onChange: (value: number | null) => void };
}) {
  const arriendo = disabled ? contractRentalDraft(booking) : draft;
  const start = fromRentalLocalTime(arriendo.retiro); const end = fromRentalLocalTime(arriendo.devolucion);
  const days = disabled ? booking.detalle.dias : start && end ? getRentalDays(start, end) : 0;
  const catalog = disabled ? undefined : configuration;
  const lines = contractCommercialLines(booking, catalog, disabled ? undefined : arriendo);
  const selection = contractLocationSelection(booking, arriendo, catalog);
  const places = catalog?.lugares.filter(({ activo }) => activo) ?? [];
  const changedVehicle = !disabled && arriendo.fleetVehicleId !== booking.fleetVehicleId;
  const changeRental = (patch: Partial<ContractRentalDraft>) => {
    const next = { ...arriendo, ...patch };
    const selected = contractLocationSelection(booking, next, catalog);
    const lineas = { ...value.lineas };
    for (const { fee, name, id, schedule } of locations) {
      if (selected[id] !== selection[id] || next[name] !== arriendo[name] || selected[schedule] !== selection[schedule]) {
        delete lineas[fee];
      }
      if (next[schedule] === (booking.detalle[schedule] ?? 'normal')) delete next[schedule];
      if (next[id] && next[name] === booking.detalle[name] && next[id] === booking.detalle[id]) delete next[id];
    }
    if (Object.keys(lineas).length !== Object.keys(value.lineas).length) onChange({ ...value, lineas });
    onRentalChange(next);
  };
  const lineValue = (line: CommercialLine) => value.lineas[line.id] ?? { precioUnitario: String(line.precioUnitario), incluido: line.incluido };
  const subtotal = (line: CommercialLine) => {
    const draft = lineValue(line);
    if (line.renta && !line.incluido && !draft.incluido && Number(draft.precioUnitario) === line.precioUnitario && days === booking.detalle.dias)
      return line.renta.subtotal * line.cantidad;
    return draft.incluido ? 0 : Number(draft.precioUnitario) * line.cantidad * (line.cobro === 'diario' ? days : 1);
  };
  const dailyPrice = Number(value.precioDiario ?? booking.detalle.precioDiario);
  const rent = booking.detalle.renta;
  const subtotalRent = rent && days === booking.detalle.dias && dailyPrice === booking.detalle.precioDiario
    ? rent.subtotal : days * dailyPrice;
  const savedDiscount = booking.detalle.descuento;
  const discount = value.descuento === undefined
    ? savedDiscount ? { tipo: savedDiscount.tipo, valor: savedDiscount.valor } : null : value.descuento;
  let discountAmount = 0;
  let discountError = '';
  try { discountAmount = monthly ? 0 : calculateRentalDiscount(subtotalRent, discount); }
  catch (cause) { discountError = cause instanceof Error ? cause.message : 'Revisa el descuento.'; }
  const total = disabled ? booking.detalle.total : subtotalRent - discountAmount + lines.reduce((sum, line) => sum + subtotal(line), 0);
  const tax = disabled && booking.detalle.impuestos ? booking.detalle.impuestos : getQuotationTaxBreakdown(total);
  const taxable = !monthly && (!disabled || Boolean(booking.detalle.impuestos));
  const updateLine = (line: CommercialLine, patch: Partial<ReturnType<typeof lineValue>>) => onChange({
    ...value, lineas: { ...value.lineas, [line.id]: { ...lineValue(line), ...patch } },
  });
  return <fieldset disabled={disabled} className="contract-commercial grid min-w-0 gap-3 border-t border-brand-line pt-3">
    <legend className="font-bold text-brand-primaryInk">Arriendo y precios</legend>
    <div className="grid gap-2 sm:grid-cols-2">
      <label className={field}>Vehículo<select className={rentalInput} value={arriendo.fleetVehicleId}
        onChange={(event) => onRentalChange({ ...arriendo, fleetVehicleId: Number(event.target.value) })}>
        {!vehicles.some(({ id }) => id === arriendo.fleetVehicleId) && <option value={arriendo.fleetVehicleId}>{booking.detalle.patente} · {booking.detalle.vehiculo}</option>}
        {vehicles.map((vehicle) => <option key={vehicle.id} value={vehicle.id} disabled={!vehicle.tarifa}>
          {vehicle.patente} · {[vehicle.marca, vehicle.modelo].filter(Boolean).join(' ')}
        </option>)}
      </select></label>
      {monthly ? <label className={field} htmlFor="contract-monthly-price">Mensualidad pactada
        <CurrencyInput id="contract-monthly-price" className={rentalInput} value={String(monthly.value ?? '')}
          onChange={(value) => monthly.onChange(Number(value.slice(0, 9)) || null)} />
      </label> : <label className={field} htmlFor="contract-daily-price">Precio por 24 horas
        <CurrencyInput id="contract-daily-price" className={rentalInput} value={value.precioDiario ?? String(booking.detalle.precioDiario)}
          onChange={(precioDiario) => onChange({ ...value, precioDiario })} />
      </label>}
    </div>
    <RentalDateRangeField retiro={arriendo.retiro} devolucion={arriendo.devolucion} onChange={changeRental}
      vehicleId={changedVehicle ? arriendo.fleetVehicleId : undefined} showAvailability={changedVehicle}>
      <p className="rental-quote-duration-summary" aria-live="polite">
        <strong>{rentalTimeLabel}</strong>
        {start && end && <span>{formatRentalDate(start.toISOString())} → {formatRentalDate(end.toISOString())}</span>}
      </p>
      {!disabled && days <= 0 && <p role="alert" className="rental-quote-error">La devolución debe ser posterior al retiro.</p>}
      <div className="rental-quote-places">
        {locations.map(({ fee, name, id, schedule, title }) => {
          const placeId = arriendo[id] === null ? '' : selection[id] ?? '';
          const line = lines.find((entry) => entry.id === fee);
          const normalIncluded = catalog && normalLocationIncluded(booking, catalog, fee);
          const manual = catalog && !catalog.horario && selection[id];
          return <div key={id} className="grid min-w-0 gap-1">
            {catalog && <label className={field}>Lugar de {title}
              <select className={rentalInput} value={placeId} onChange={(event) => {
                const place = places.find((entry) => entry.id === event.target.value);
                changeRental({ [id]: place?.id ?? null, [name]: place?.nombre ?? '' });
              }}>
                <option value="">Dirección libre</option>
                {places.map((place) => {
                  const charge = resolveRentalLocationCharge(place, fee, selection[schedule], normalIncluded);
                  return <option key={place.id} value={place.id}>
                    {place.nombre} · {charge.incluido ? 'Incluido' : formatClp(charge.precioUnitario)}
                  </option>;
                })}
                {placeId && !places.some((place) => place.id === placeId) &&
                  <option value={placeId} disabled>{arriendo[name]} · No disponible</option>}
              </select>
            </label>}
            {(!catalog || !placeId) && <label className={field}>{catalog ? 'Dirección' : 'Lugar'} de {title}
              <input required maxLength={180} className={rentalInput} value={arriendo[name]}
                onChange={(event) => changeRental({ [name]: event.target.value, [id]: null })} />
            </label>}
            {manual && <RentalLocationScheduleSelect title={title} value={selection[schedule]}
              onChange={(next) => changeRental({ [schedule]: next })} />}
            <p className="text-xs text-brand-muted" aria-live="polite" aria-label={`Cargo de ${title}`}>
              {!manual && <span>{RENTAL_SCHEDULE_LABELS[selection[schedule]]}</span>}
              {!manual && ' · '}<strong>{formatClp(line ? subtotal(line) : 0)}</strong>
              {line && lineValue(line).incluido && ' · Incluido'}
            </p>
          </div>;
        })}
      </div>
    </RentalDateRangeField>
    {!monthly && <RentalDiscountEditor value={discount} days={days} disabled={disabled}
      tariff={vehicles.find(({ id }) => id === arriendo.fleetVehicleId)?.tarifa ?? undefined}
      onChange={(descuento) => onChange({ ...value, descuento })} />}
    {discountError && <p role="alert" className="text-sm text-red-800">{discountError}</p>}
    {!monthly && discountAmount > 0 && <p className="text-sm text-brand-primaryInk">Descuento del arriendo: −{formatClp(discountAmount)}</p>}
    {lines.length > 0 && <ul className="grid min-w-0 gap-2">
      {lines.map((line) => {
        const draft = lineValue(line);
        if (monthly) return <li key={line.id} className="rounded-xl border border-brand-line p-3 text-sm text-brand-primaryInk">
          {line.nombre}{line.cantidad > 1 && ` × ${line.cantidad}`}
        </li>;
        return <li key={line.id} className="contract-commercial-line rounded-xl border border-brand-line p-3">
          <div className="min-w-0 text-sm text-brand-primaryInk"><p className="font-semibold">{line.nombre}</p>
            <p className="text-xs text-brand-muted">{line.cantidad} × {line.renta ? describeRentalBlocks(line.renta) : line.cobro === 'diario' ? `${days} días` : 'único'}</p>
          </div>
          <label className={field} htmlFor={`contract-line-${line.id}`}>Precio unitario · {line.nombre}
            <CurrencyInput id={`contract-line-${line.id}`} className={rentalInput} value={draft.precioUnitario}
              onChange={(precioUnitario) => updateLine(line, { precioUnitario })} />
          </label>
          <label className="flex items-center gap-2 text-sm text-brand-primaryInk"><input type="checkbox" checked={draft.incluido}
            onChange={(event) => updateLine(line, { incluido: event.target.checked })} />Incluido · {line.nombre}</label>
          <output className="text-sm font-bold text-brand-primaryInk" aria-label={`Subtotal de ${line.nombre}`}>{formatClp(subtotal(line))}</output>
        </li>;
      })}
    </ul>}
    <div className="flex flex-wrap justify-between gap-2 rounded-xl bg-brand-pale p-3 text-sm text-brand-primaryInk">
      {monthly ? <><span>Facturación mensual vencida</span>
        {booking.detalle.tarifaMensual && <strong>Total del contrato · {formatClp(booking.detalle.total)}</strong>}</>
        : <><span>{days} días</span><div className="text-right"><strong>{discountError ? 'Total pendiente' : `Total del arriendo · ${formatClp(taxable ? tax.total : total)}`}</strong>
          {taxable && <span className="block text-xs">Neto {formatClp(tax.neto)} · IVA {formatClp(tax.iva)}</span>}</div></>}
    </div>
    {!monthly && booking.detalle.uf && <p className="text-sm text-brand-muted">
      UF de referencia ({booking.detalle.uf.fecha}): ${formatRentalUfAmount(booking.detalle.uf.valor)}. El monto en pesos se fija con la UF del día de la entrega.
    </p>}
  </fieldset>;
}
