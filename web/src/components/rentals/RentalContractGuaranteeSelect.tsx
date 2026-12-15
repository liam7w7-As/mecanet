import { getRentalGuaranteeSchedules, resolveRentalGuarantee } from '@unithor/shared';

import { rentalInput } from './rental-style';
import { formatClp } from '../../lib/formatters';

import type { RentalConfiguration, RentalContractFields, RentalGuaranteeSelection } from '@unithor/shared';

export const rentalGuaranteeFields = (selection: RentalGuaranteeSelection | null): Pick<RentalContractFields,
  'garantiaTarifaId' | 'garantiaCategoriaId' | 'garantiaNombre' | 'montoGarantia'> => ({
  garantiaTarifaId: selection?.id ?? null, garantiaCategoriaId: selection?.categoriaRentacar ?? null,
  garantiaNombre: selection?.nombre ?? null, montoGarantia: selection?.monto ?? null,
});

export default function RentalContractGuaranteeSelect({ configuration, categoryId, categoryName, insuranceId, fields, onSelect, disabled }: {
  configuration?: RentalConfiguration; categoryId?: string | null; categoryName?: string | null; insuranceId?: string | null;
  fields: RentalContractFields; onSelect: (selection: RentalGuaranteeSelection | null) => void; disabled: boolean;
}) {
  const choices = configuration ? getRentalGuaranteeSchedules(configuration)
    .flatMap(({ id }) => {
      const selection = resolveRentalGuarantee(configuration, categoryId, insuranceId, id);
      return selection ? [selection] : [];
    }) : [];
  const registeredOnly = fields.garantiaTarifaId && (disabled || !choices.some(({ id }) => id === fields.garantiaTarifaId));
  return <label className="grid min-w-0 gap-1 text-sm font-semibold text-brand-primaryInk">
    <span>Garantía{categoryName ? ` · ${categoryName}` : ''}</span>
    <select aria-label="Garantía por categoría" className={rentalInput} value={fields.garantiaTarifaId ?? ''}
      disabled={disabled || !configuration} onChange={(event) => onSelect(choices.find(({ id }) => id === event.target.value) ?? null)}>
      <option value="" disabled>{disabled && !fields.garantiaTarifaId && fields.montoGarantia !== null
        ? `Garantía registrada · ${formatClp(fields.montoGarantia)}` : choices.length ? 'Seleccionar garantía' : 'Garantía sin configurar'}</option>
      {registeredOnly && <option value={fields.garantiaTarifaId!} disabled>{fields.garantiaNombre || 'Garantía registrada'}{fields.montoGarantia !== null ? ` · ${formatClp(fields.montoGarantia)}` : ''}</option>}
      {choices.filter(({ id }) => !registeredOnly || id !== fields.garantiaTarifaId)
        .map((selection) => <option key={selection.id} value={selection.id}>{selection.nombre} · {formatClp(selection.monto)}</option>)}
    </select>
  </label>;
}
