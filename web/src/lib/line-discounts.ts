import { notifyError } from '../stores/toast.store';

import type { DiscountInput } from '@unithor/shared';

type Line = DiscountInput & { division?: string | null; tipoLinea: string };

export const isAccessory = (line: Line) => line.division === 'ACC' || (!line.division && line.tipoLinea === 'parte');

// Only for unsaved drafts. A conversion must retain the accepted quotation's prices.
export function recoverNewLines<T extends Line>(lines: T[], pendingPieceDiscount?: string): T[] {
  let changed = Number(pendingPieceDiscount) > 0;
  const result = lines.map((line) => {
    if (isAccessory(line) || !Number(line.descuentoValor)) return line;
    changed = true;
    return { ...line, descuentoTipo: null, descuentoValor: '0' };
  });
  if (changed) notifyError('Solo ACC admite descuentos individuales. Se retiraron los descuentos de servicios del borrador. Revisa el total.');
  return result;
}
