import { describeRentalBlocks, formatRentalUfAmount, fromRentalLocalTime, getRentalDays, RENTAL_FEE_LABELS, toRentalLocalTime } from '@unithor/shared';

import { rentalInput } from './rental-style';
import { formatClp } from '../../lib/formatters';
import CurrencyInput from '../common/CurrencyInput';

import type { ContractPriceWrite } from '../../hooks/useRentalContracts';
import type { RentalConfiguration, RentalFee, RentalReservation, RentalVehicle } from '@unithor/shared';
import type { RentalRentBreakdown } from '@unithor/shared';

export interface ContractCommercialDraft {
  precioDiario?: string;
  lineas: Record<string, { precioUnitario: string; incluido: boolean }>;
}
export interface ContractRentalDraft {
  fleetVehicleId: number; retiro: string; devolucion: string; lugarRetiro: string; lugarDevolucion: string;
}
interface CommercialLine {
  id: string; nombre: string; precioUnitario: number; incluido: boolean; cantidad: number; cobro: 'unico' | 'diario';
  renta?: RentalRentBreakdown;
}
const field = 'grid min-w-0 gap-1 text-sm font-semibold text-brand-primaryInk';

export const contractRentalDraft = (booking: RentalReservation): ContractRentalDraft => ({
  fleetVehicleId: booking.fleetVehicleId, retiro: toRentalLocalTime(new Date(booking.retiroAt)),
  devolucion: toRentalLocalTime(new Date(booking.devolucionAt)),
  lugarRetiro: booking.detalle.lugarRetiro, lugarDevolucion: booking.detalle.lugarDevolucion,
});

export function contractCommercialLines(booking: RentalReservation, configuration?: RentalConfiguration): CommercialLine[] {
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
  return lines;
}

export function contractPriceWrite(draft: ContractCommercialDraft): ContractPriceWrite | undefined {
  if (draft.precioDiario === undefined && !Object.keys(draft.lineas).length) return undefined;
  const valid = (value: string, minimum = 0) => value !== '' && Number.isSafeInteger(Number(value)) && Number(value) >= minimum && Number(value) <= 999_999_999;
  if (draft.precioDiario !== undefined && !valid(draft.precioDiario, 1)) throw new Error('Ingresa una tarifa diaria mayor a cero.');
  const lineas = Object.entries(draft.lineas).map(([id, line]) => {
    if (!valid(line.precioUnitario)) throw new Error('Revisa el precio de los servicios.');
    return { id, precioUnitario: Number(line.precioUnitario), incluido: line.incluido };
  });
  return { ...(draft.precioDiario === undefined ? {} : { precioDiario: Number(draft.precioDiario) }), lineas };
}

export default function ContractCommercialEditor({ booking, value, onChange, arriendo, onRentalChange, vehicles, configuration, disabled, monthly }: {
  booking: RentalReservation; value: ContractCommercialDraft; onChange: (value: ContractCommercialDraft) => void;
  arriendo: ContractRentalDraft; onRentalChange: (value: ContractRentalDraft) => void;
  vehicles: RentalVehicle[]; configuration?: RentalConfiguration; disabled: boolean;
  monthly?: { value: number | null | undefined; onChange: (value: number | null) => void };
}) {
  const start = fromRentalLocalTime(arriendo.retiro); const end = fromRentalLocalTime(arriendo.devolucion);
  const days = start && end ? getRentalDays(start, end) : 0;
  const lines = contractCommercialLines(booking, configuration);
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
  const total = subtotalRent + lines.reduce((sum, line) => sum + subtotal(line), 0);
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
        <label className={field} key={key}>{label}<input type="datetime-local" required className={rentalInput} value={arriendo[key]}
          onChange={(event) => onRentalChange({ ...arriendo, [key]: event.target.value })} /></label>
      ))}
      {([['lugarRetiro', 'Lugar de retiro'], ['lugarDevolucion', 'Lugar de devolución']] as const).map(([key, label]) => (
        <label className={field} key={key}>{label}<input required maxLength={180} className={rentalInput} value={arriendo[key]}
          onChange={(event) => onRentalChange({ ...arriendo, [key]: event.target.value })} /></label>
      ))}
    </div>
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
        : <><span>{days} días</span><strong>Total del arriendo · {formatClp(total)}</strong></>}
    </div>
    {!monthly && booking.detalle.uf && <p className="text-sm text-brand-muted">
      UF de referencia ({booking.detalle.uf.fecha}): ${formatRentalUfAmount(booking.detalle.uf.valor)}. El monto en pesos se fija con la UF del día de la entrega.
    </p>}
  </fieldset>;
}
