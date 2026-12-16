import { calculateRentalDiscount, describeRentalBlocks, formatRentalUfAmount, fromRentalLocalTime, getQuotationTaxBreakdown, getRentalBusinessSchedule, getRentalDays, getRentalLocationPrice, RENTAL_FEE_LABELS, resolveRentalLocationId, toRentalLocalTime } from '@unithor/shared';

import { rentalInput } from './rental-style';
import RentalDiscountEditor from './RentalDiscountEditor';
import { formatClp } from '../../lib/formatters';
import CurrencyInput from '../common/CurrencyInput';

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
}
interface CommercialLine {
  id: string; nombre: string; precioUnitario: number; incluido: boolean; cantidad: number; cobro: 'unico' | 'diario';
  renta?: RentalRentBreakdown;
  horario?: RentalLocationSchedule;
}
const field = 'grid min-w-0 gap-1 text-sm font-semibold text-brand-primaryInk';

export const contractRentalDraft = (booking: RentalReservation): ContractRentalDraft => ({
  fleetVehicleId: booking.fleetVehicleId, retiro: toRentalLocalTime(new Date(booking.retiroAt)),
  devolucion: toRentalLocalTime(new Date(booking.devolucionAt)),
  lugarRetiro: booking.detalle.lugarRetiro, lugarDevolucion: booking.detalle.lugarDevolucion,
});

export function contractLocationSelection(booking: RentalReservation, draft: ContractRentalDraft, configuration?: RentalConfiguration) {
  const detail = booking.detalle;
  const id = (key: 'lugarRetiro' | 'lugarDevolucion') => {
    const storedId = draft[key] === detail[key] ? detail[key === 'lugarRetiro' ? 'lugarRetiroId' : 'lugarDevolucionId'] : null;
    return configuration ? resolveRentalLocationId(configuration, storedId, draft[key]) : storedId;
  };
  const schedule = (time: string, saved?: RentalLocationSchedule): RentalLocationSchedule => {
    const date = fromRentalLocalTime(time);
    return configuration?.horario && date ? getRentalBusinessSchedule(configuration.horario, date) : saved ?? 'normal';
  };
  return { lugarRetiroId: id('lugarRetiro'), lugarDevolucionId: id('lugarDevolucion'),
    horarioRetiro: schedule(draft.retiro, detail.horarioRetiro), horarioDevolucion: schedule(draft.devolucion, detail.horarioDevolucion) };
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
      incluido: included, precioUnitario: insurance?.precioUnitario ?? snapshot?.precioReferencia ?? snapshot?.precioUnitario ?? (included
        ? tariff?.conceptos[fee] ?? concept?.precio ?? 0 : (total ?? 0) / (cobro === 'diario' ? detail.dias : 1)) };
  });
  for (const extra of detail.adicionales ?? []) {
    const concept = configuration?.conceptos.find(({ id }) => id === extra.conceptoId);
    const included = extra.incluido ?? (extra.total === 0 && Boolean(tariff?.incluidos.includes(extra.conceptoId)));
    lines.push({ id: extra.conceptoId, nombre: extra.nombre, cantidad: extra.cantidad, cobro: extra.cobro,
      renta: extra.renta,
      incluido: included, precioUnitario: extra.precioReferencia ?? (extra.precioUnitario || (included ? tariff?.conceptos[extra.conceptoId] ?? concept?.precio ?? 0 : 0)) });
  }
  if (configuration && draft) {
    const selection = contractLocationSelection(booking, draft, configuration);
    const original = contractRentalDraft(booking);
    for (const [fee, id, horario, previousSchedule, placeKey] of [
      ['entrega', selection.lugarRetiroId, selection.horarioRetiro, detail.horarioRetiro, 'lugarRetiro'],
      ['devolucion', selection.lugarDevolucionId, selection.horarioDevolucion, detail.horarioDevolucion, 'lugarDevolucion'],
    ] as const) {
      const place = configuration.lugares.find((entry) => entry.id === id && entry.activo);
      const concept = configuration.conceptos.find((entry) => entry.id === fee && entry.activo);
      if (!place || !concept) continue;
      const index = lines.findIndex((line) => line.id === fee);
      const current = index >= 0 ? lines[index] : undefined;
      const price = getRentalLocationPrice(place, fee, horario);
      const changed = draft[placeKey] !== original[placeKey] || horario !== (previousSchedule ?? 'normal');
      if (!changed && current) { lines[index] = { ...current, horario }; continue; }
      if (!current && price === 0 && !tariff?.incluidos.includes(fee)) continue;
      const line: CommercialLine = { id: fee, nombre: detail.cargoNombres?.[fee] ?? concept.nombre,
        precioUnitario: price, incluido: current?.incluido ?? tariff?.incluidos.includes(fee) ?? false,
        cantidad: 1, cobro: concept.cobro, horario };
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

export default function ContractCommercialEditor({ booking, value, onChange, arriendo, onRentalChange, vehicles, configuration, disabled, monthly }: {
  booking: RentalReservation; value: ContractCommercialDraft; onChange: (value: ContractCommercialDraft) => void;
  arriendo: ContractRentalDraft; onRentalChange: (value: ContractRentalDraft) => void;
  vehicles: RentalVehicle[]; configuration?: RentalConfiguration; disabled: boolean;
  monthly?: { value: number | null | undefined; onChange: (value: number | null) => void };
}) {
  const start = fromRentalLocalTime(arriendo.retiro); const end = fromRentalLocalTime(arriendo.devolucion);
  const days = start && end ? getRentalDays(start, end) : 0;
  const lines = contractCommercialLines(booking, configuration, disabled ? undefined : arriendo);
  const schedules = contractLocationSelection(booking, arriendo, configuration);
  const scheduleLabel = (schedule: RentalLocationSchedule) => ({ normal: 'Horario normal', fueraHorario: 'Fuera de horario', feriado: 'Feriado' })[schedule];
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
  const total = subtotalRent - discountAmount + lines.reduce((sum, line) => sum + subtotal(line), 0);
  const tax = getQuotationTaxBreakdown(total);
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
      {([['retiro', 'Fecha y hora de retiro'], ['devolucion', 'Fecha y hora de devolución']] as const).map(([key, label]) => (
        <label className={field} key={key}>{label}<input aria-label={label} type="datetime-local" required className={rentalInput} value={arriendo[key]}
          onChange={(event) => onRentalChange({ ...arriendo, [key]: event.target.value })} />
          {(configuration?.horario || booking.detalle[key === 'retiro' ? 'horarioRetiro' : 'horarioDevolucion']) &&
            <span className="text-xs text-brand-muted">{scheduleLabel(schedules[key === 'retiro' ? 'horarioRetiro' : 'horarioDevolucion'])}</span>}
        </label>
      ))}
      {([['lugarRetiro', 'Lugar de retiro'], ['lugarDevolucion', 'Lugar de devolución']] as const).map(([key, label]) => (
        <label className={field} key={key}>{label}<input required maxLength={180} className={rentalInput} value={arriendo[key]}
          onChange={(event) => onRentalChange({ ...arriendo, [key]: event.target.value })} /></label>
      ))}
    </div>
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
            {line.horario && line.horario !== 'normal' && <p className="text-xs text-brand-muted">{scheduleLabel(line.horario)}</p>}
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
