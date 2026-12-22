import { Plus, Trash2 } from 'lucide-react';

import { formatClp } from '../../lib/formatters';
import CurrencyInput from '../common/CurrencyInput';

import type { RentalDiscountRule, RentalRateCard } from '@unithor/shared';

import './rental-configuration.css';

interface Props {
  rules?: RentalDiscountRule[];
  legacyTiers?: RentalRateCard['tramos'];
  dailyPrice: number;
  tariffLabel: string;
  onChange: (rules: RentalDiscountRule[]) => void;
  disabled?: boolean;
}

export default function RentalDiscountRulesEditor({ rules: explicitRules, legacyTiers, dailyPrice, tariffLabel, onChange, disabled = false }: Props) {
  const rules = explicitRules ?? [];
  const legacy = explicitRules === undefined ? legacyTiers ?? [] : [];
  const change = (index: number, values: Partial<RentalDiscountRule>) =>
    onChange(rules.map((rule, position) => position === index ? { ...rule, ...values } : rule));

  return <details className="rental-rate-card-concepts rental-rate-discounts">
    <summary>Descuentos sugeridos <span>{legacy.length
      ? `${legacy.length} ${legacy.length === 1 ? 'heredada' : 'heredadas'}`
      : `${rules.length} ${rules.length === 1 ? 'regla' : 'reglas'}`}</span></summary>
    <fieldset disabled={disabled} className="rental-config-fields">
      {legacy.length > 0 ? <>
        <div className="rental-config-table-wrap">
          <table className="rental-config-table rental-rate-discounts-table" aria-label={`Sugerencias heredadas de ${tariffLabel}`}>
            <thead><tr><th scope="col">Desde día</th><th scope="col">Hasta día</th><th scope="col">Descuento por día</th></tr></thead>
            <tbody>{legacy.map((tier, index) => <tr key={index}>
              <td data-label="Desde día">{tier.desdeDias}</td><td data-label="Hasta día">{tier.hastaDias ?? 'Sin límite'}</td>
              <td data-label="Descuento por día">{tier.precioDiario < dailyPrice ? formatClp(dailyPrice - tier.precioDiario) : 'Sin descuento'}</td>
            </tr>)}</tbody>
          </table>
        </div>
        {!disabled && <button type="button" className="rental-config-button" aria-label={`Reemplazar sugerencias heredadas de ${tariffLabel}`}
          disabled={!Number.isSafeInteger(dailyPrice) || dailyPrice <= 0}
          onClick={() => onChange(legacy.filter((tier) => tier.precioDiario < dailyPrice).map((tier) => ({
            desdeDias: tier.desdeDias, hastaDias: tier.hastaDias, tipo: 'porcentaje',
            valor: Math.round(10000 * (dailyPrice - tier.precioDiario) / dailyPrice) / 100,
          })))}><Plus aria-hidden="true" />Reemplazar sugerencias heredadas</button>}
      </> : <>
      <div className="rental-config-table-wrap">
        <table className="rental-config-table rental-rate-discounts-table" aria-label={`Descuentos de ${tariffLabel}`}>
          <thead><tr>
            <th scope="col">Desde día</th><th scope="col">Hasta día</th><th scope="col">Tipo</th><th scope="col">Valor</th>
            {!disabled && <th scope="col">Acción</th>}
          </tr></thead>
          <tbody>{rules.map((rule, index) => {
            const label = `descuento ${index + 1} de ${tariffLabel}`;
            return <tr key={index}>
              <td data-label="Desde día"><input type="number" min={1} max={3650} step={1} aria-label={`Desde día del ${label}`} value={rule.desdeDias}
                onChange={(event) => change(index, { desdeDias: Number(event.target.value) })} /></td>
              <td data-label="Hasta día"><input type="number" min={1} max={3650} step={1} aria-label={`Hasta día del ${label}`} value={rule.hastaDias ?? ''}
                placeholder="Sin límite" onChange={(event) => change(index, { hastaDias: event.target.value === '' ? null : Number(event.target.value) })} /></td>
              <td data-label="Tipo"><select aria-label={`Tipo del ${label}`} value={rule.tipo}
                onChange={(event) => change(index, { tipo: event.target.value as RentalDiscountRule['tipo'] })}>
                <option value="porcentaje">%</option><option value="monto">Monto</option>
              </select></td>
              <td data-label="Valor">{rule.tipo === 'porcentaje'
                ? <input type="number" min={0} max={100} step="0.01" aria-label={`Valor del ${label}`} value={rule.valor}
                  onChange={(event) => change(index, { valor: Number(event.target.value) })} />
                : <CurrencyInput aria-label={`Valor del ${label}`} value={String(rule.valor)} placeholder="0"
                  onChange={(value) => change(index, { valor: Number(value.slice(0, 9)) })} />}</td>
              {!disabled && <td><button type="button" className="rental-config-button" aria-label={`Eliminar ${label}`}
                onClick={() => onChange(rules.filter((_, position) => position !== index))}><Trash2 aria-hidden="true" />Eliminar</button></td>}
            </tr>;
          })}</tbody>
        </table>
      </div>
      {!disabled && <button type="button" className="rental-config-button" aria-label={`Añadir descuento a ${tariffLabel}`} disabled={rules.length >= 30}
        onClick={() => {
          const last = rules.at(-1);
          onChange([...rules, { desdeDias: last ? (last.hastaDias ?? last.desdeDias) + 1 : 1, hastaDias: null, tipo: 'porcentaje', valor: 0 }]);
        }}><Plus aria-hidden="true" />Añadir descuento</button>}
      </>}
    </fieldset>
  </details>;
}
