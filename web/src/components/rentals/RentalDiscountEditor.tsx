import { getRentalDiscountSuggestion } from '@unithor/shared';
import { useId, useState } from 'react';

import { rentalInput } from './rental-style';
import { formatClp } from '../../lib/formatters';
import CurrencyInput from '../common/CurrencyInput';

import type { RentalDiscount, RentalTariff } from '@unithor/shared';

import './rental-discount.css';

/** Reset only when the selected vehicle or its resolved tariff changes, never on duration changes. */
export function useRentalDiscount(vehicleId: number | string, tariff?: RentalTariff, initial?: RentalDiscount | null) {
  const signature = tariff ? JSON.stringify(tariff) : null;
  const [state, setState] = useState(() => ({ vehicleId, signature, discount: initial ? { tipo: initial.tipo, valor: initial.valor } : null }));
  const changed = state.vehicleId !== vehicleId || state.signature !== null && state.signature !== signature;
  if (changed || state.signature !== signature) {
    setState({ vehicleId, signature, discount: changed ? null : state.discount });
  }
  const discount = changed ? null : state.discount;
  const setDiscount = (value: RentalDiscount | null) => setState({ vehicleId, signature, discount: value });
  return [discount, setDiscount] as const;
}

export default function RentalDiscountEditor({ value, onChange, tariff, days, disabled = false }: {
  value: RentalDiscount | null; onChange: (value: RentalDiscount) => void;
  tariff?: RentalTariff; days: number; disabled?: boolean;
}) {
  const id = useId();
  const discount = value ?? { tipo: 'porcentaje', valor: 0 };
  const suggestion = tariff && days > 0 ? getRentalDiscountSuggestion(tariff, days) : null;
  return <fieldset className="rental-discount" disabled={disabled}>
    <legend>Descuento del arriendo</legend>
    <div className="rental-discount-controls">
      <label htmlFor={`${id}-type`}><span className="sr-only">Tipo de descuento</span>
        <select id={`${id}-type`} className={rentalInput} value={discount.tipo}
          onChange={(event) => onChange({ tipo: event.target.value as RentalDiscount['tipo'], valor: 0 })}>
          <option value="porcentaje">%</option><option value="monto">Monto $</option>
        </select>
      </label>
      <label htmlFor={`${id}-value`}><span className="sr-only">Valor del descuento</span>
        {discount.tipo === 'monto'
          ? <CurrencyInput id={`${id}-value`} className={rentalInput} value={String(discount.valor)}
            onChange={(amount) => onChange({ ...discount, valor: Number(amount) })} />
          : <input id={`${id}-value`} className={rentalInput} type="number" min={0} max={100} step="0.01" value={discount.valor}
            onChange={(event) => onChange({ ...discount, valor: Number(event.target.value) })} />}
      </label>
      {suggestion && <span className="rental-discount-suggestion">
        <span>Sugerido: {suggestion.tipo === 'porcentaje' ? `${suggestion.valor}%` : formatClp(suggestion.valor)}</span>
        <button type="button" onClick={() => onChange({ ...suggestion })}>Aplicar sugerencia</button>
      </span>}
    </div>
    <small>Solo sobre el arriendo neto, antes de IVA.</small>
  </fieldset>;
}
