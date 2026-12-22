import { FileText } from 'lucide-react';

import type { Payment } from '../../types/entities';

export default function PaymentReceiptLink({
  payment,
  compact = false,
}: {
  payment: Payment;
  compact?: boolean;
}) {
  return payment.comprobantePago ? (
    <a
      href={'/api/payments/' + payment.id + '/receipt'}
      target="_blank"
      rel="noopener noreferrer"
      className={compact ? 'fin-pay-receipt is-compact' : 'fin-pay-receipt'}
      title="Ver comprobante en una nueva pestaña"
    >
      <FileText aria-hidden="true" />
      <span className={compact ? 'sr-only' : undefined}>Ver comprobante</span>
    </a>
  ) : (
    <span className="fin-pay-no-receipt">Sin comprobante adjunto</span>
  );
}
