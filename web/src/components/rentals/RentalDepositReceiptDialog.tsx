import { ZoomIn, ZoomOut } from 'lucide-react';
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
    className="rental-dialog" headerVariant="brand" hideSubmit scrollBody dirty={false} pending={false}
    onClose={onClose} submitLabel="Cerrar" onSubmit={(event) => event.preventDefault()} statusText={booking.deposito?.referencia}>
    <div className="grid min-w-0 gap-3 p-4">
      {failed ? <p role="alert" className="text-sm text-red-800">No se pudo abrir el comprobante.</p> : <>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Zoom del comprobante">
          <button type="button" className="insights-secondary" disabled={zoom <= 100}
            aria-label="Reducir zoom" onClick={() => setZoom((level) => level - 50)}><ZoomOut aria-hidden="true" /></button>
          <output className="min-w-12 text-center tabular-nums">{zoom}%</output>
          <button type="button" className="insights-secondary" disabled={zoom >= 300}
            aria-label="Aumentar zoom" onClick={() => setZoom((level) => level + 50)}><ZoomIn aria-hidden="true" /></button>
          <button type="button" className="insights-secondary" disabled={zoom === 100} onClick={() => setZoom(100)}>Restablecer</button>
          <a href={src} target="_blank" rel="noreferrer" className="insights-secondary">Abrir imagen</a>
        </div>
        <div tabIndex={0} role="region" aria-label="Imagen del comprobante"
          className="max-h-[55dvh] overflow-auto rounded-lg border border-brand-line bg-brand-pale">
          <img src={src} alt={`Comprobante de depósito de ${booking.codigo}`} onError={() => setFailed(true)}
            style={zoom === 100 ? { maxHeight: '55dvh', width: '100%', objectFit: 'contain' } : { width: `${zoom}%`, maxWidth: 'none' }} />
        </div>
      </>}
    </div>
  </FormDialog>;
}
