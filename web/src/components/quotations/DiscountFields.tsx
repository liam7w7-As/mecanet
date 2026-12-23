import CurrencyInput from '../common/CurrencyInput';

import type { DiscountDraft } from './QuotationDiscountSummary';
import type { DiscountInput } from '@unithor/shared';

interface Props {
  base: number;
  value: DiscountInput;
  onChange: (discount: DiscountDraft) => void;
  label: string;
  general?: boolean;
  invalid?: boolean;
  disabled?: boolean;
}

// Only the last edited field is authoritative. Never round-trip a fixed amount through its percentage.
export default function DiscountFields({ base, value, onChange, label, general, invalid, disabled }: Props) {
  const cents = Number.isFinite(base) ? Math.round((base + Number.EPSILON) * 100) : 0;
  const raw = String(value.descuentoValor ?? '');
  const number = Number(raw) || 0;
  const percentage = value.descuentoTipo === 'porcentaje' ? raw
    : String(cents > 0 ? Math.round(number * 1000000 / cents) / 100 : 0);
  const amount = value.descuentoTipo === 'fijo' ? raw
    : String(Math.round(cents * number / 100) / 100);
  const change = (type: DiscountDraft['descuentoTipo'], input: string) =>
    onChange({ descuentoTipo: input === '' ? null : type, descuentoValor: input });

  return <div role="group" aria-label={label}
    className={`grid min-w-0 grid-cols-2 gap-3 ${general ? 'quotation-discount-paired-fields' : 'acc-discount-fields'}`}>
    <label className="service-field"><span>{general ? 'Monto' : 'Descuento $'}</span>
      <span className="discount-input-affix">
        <span aria-hidden="true">$</span><CurrencyInput disabled={disabled} allowDecimals aria-label={`${label} en pesos`}
          aria-invalid={invalid} value={amount} onChange={(next) => change('fijo', next)} />
      </span>
    </label>
    <label className="service-field"><span>{general ? 'Porcentaje' : 'Descuento %'}</span>
      <span className="discount-input-affix discount-input-percentage">
        <input disabled={disabled} type="number" inputMode="decimal" min={0} max={100} step="0.01" aria-label={`${label} en porcentaje`}
          aria-invalid={invalid} value={percentage} onChange={(event) => change('porcentaje', event.target.value)} />
        <span aria-hidden="true">%</span>
      </span>
    </label>
  </div>;
}
