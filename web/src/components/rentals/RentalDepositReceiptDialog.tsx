import { FileText, ZoomIn, ZoomOut } from 'lucide-react';
import { useState } from 'react';

import { rentalDepositReceiptUrl } from '../../hooks/useRentals';
import FormDialog from '../common/FormDialog';

import type { RentalReservation } from '@unithor/shared';

export default function RentalDepositReceiptDialog({ booking, onClose }: {
  booking: RentalReservation;
  onClose: () => void;
}) {
  const [zoom, setZoom] = useState(100);
  const [failed, setFailed] = useState(false);
  const src = rentalDepositReceiptUrl(booking.id);
  return <FormDialog id="rental-deposit-receipt" title="Comprobante de depósito" code={booking.codigo}
    className="fin-pay-dialog fin-pay-viewer" headerVariant="plain" headerIcon={<FileText aria-hidden="true" />} hideSubmit scrollBody dirty={false} pending={false}
    onClose={onClose} submitLabel="Cerrar" onSubmit={(event) => event.preventDefault()} statusText={booking.deposito?.referencia}>
    <div className="fin-pay-preview">
      {failed ? <p role="alert" className="fin-pay-message">No se pudo abrir el comprobante. <button type="button" onClick={() => setFailed(false)}>Reintentar</button></p> : <>
        <div className="fin-pay-zoom" role="group" aria-label="Zoom del comprobante">
          <button type="button" disabled={zoom <= 100}
            aria-label="Reducir zoom" onClick={() => setZoom((level) => level - 50)}><ZoomOut aria-hidden="true" /></button>
          <output className="min-w-12 text-center tabular-nums">{zoom}%</output>
          <button type="button" disabled={zoom >= 300}
            aria-label="Aumentar zoom" onClick={() => setZoom((level) => level + 50)}><ZoomIn aria-hidden="true" /></button>
          <button type="button" disabled={zoom === 100} onClick={() => setZoom(100)}>Restablecer</button>
          <a href={src} target="_blank" rel="noopener noreferrer">Abrir imagen</a>
        </div>
        <div tabIndex={0} role="region" aria-label="Imagen del comprobante"
          className="fin-pay-image">
          <img src={src} alt={`Comprobante de depósito de ${booking.codigo}`} onError={() => setFailed(true)}
            style={zoom === 100 ? { maxHeight: '55dvh', width: '100%', objectFit: 'contain' } : { width: `${zoom}%`, maxWidth: 'none' }} />
        </div>
      </>}
    </div>
  </FormDialog>;
}
