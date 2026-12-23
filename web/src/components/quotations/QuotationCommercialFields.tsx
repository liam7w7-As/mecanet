import type { Quotation } from '../../types/entities';
import type { DiscountType, QuotationPaymentMethod } from '@unithor/shared';

export interface CommercialDraft {
  formaPago: QuotationPaymentMethod;
  disponibilidadTrabajo: string;
  validezDias: string;
  descuentoTipo: DiscountType | null;
  descuentoValor: string;
}

export const createCommercialDraft = (quotation?: Quotation): CommercialDraft => ({
  formaPago: quotation?.formaPago ?? 'transferencia',
  disponibilidadTrabajo: quotation?.disponibilidadTrabajo ?? '',
  validezDias: String(quotation?.validezDias ?? 5),
  descuentoTipo: quotation?.descuentoTipo ?? null,
  descuentoValor: String(quotation?.descuentoValor ?? 0),
});

const fieldClass = 'mt-1 h-10 w-full min-w-0 rounded-lg border border-brand-line bg-white px-3 text-sm font-normal outline-none focus:border-brand-primary';

export default function QuotationCommercialFields({ value, onChange, errors = {} }: {
  value: CommercialDraft;
  onChange: (value: CommercialDraft) => void;
  errors?: Record<string, string>;
}) {
  return <div className="quotation-commercial-fields max-w-48">
    <label className="min-w-0 text-sm font-semibold text-brand-ink">Validez (días)
      <input type="number" min={1} max={365} step={1} className={fieldClass} value={value.validezDias} aria-invalid={Boolean(errors.validezDias)} onChange={(event) => onChange({ ...value, validezDias: event.target.value })} />
    </label>
    {errors.validezDias && <p role="alert" className="text-sm text-brand-coralInk">{errors.validezDias}</p>}
  </div>;
}
