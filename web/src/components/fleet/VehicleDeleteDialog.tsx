import { formatChilePatente } from '@unithor/shared';
import { Trash2 } from 'lucide-react';
import { createPortal } from 'react-dom';

import { useModalOverlay } from '../../hooks/useModalOverlay';
import { getApiErrorMessage } from '../../lib/api-error';
import ModalHeader from '../common/ModalHeader';

interface VehicleDeleteDialogProps {
  plate: string;
  fleet?: boolean;
  pending: boolean;
  error: unknown;
  onCancel: () => void;
  onConfirm: () => void;
}

export default function VehicleDeleteDialog({
  plate, fleet, pending, error, onCancel, onConfirm,
}: VehicleDeleteDialogProps) {
  const overlay = useModalOverlay({ isOpen: true, onClose: onCancel, isPending: pending });
  return createPortal(
    <div className="reception-edit-overlay reference-modal-overlay">
      <button type="button" className="reception-edit-backdrop" aria-label="Cancelar eliminación"
        tabIndex={-1} disabled={pending} onClick={onCancel} />
      <section className="reception-edit-dialog reference-dialog vehicle-delete-dialog" role="dialog"
        aria-modal="true" ref={overlay} tabIndex={-1} aria-labelledby="delete-vehicle-title">
        <ModalHeader id="delete-vehicle-title" title={`Eliminar vehículo ${formatChilePatente(plate)}`}
          badge={<Trash2 aria-hidden="true" />} tone="warning" variant="plain"
          onClose={onCancel} closeDisabled={pending} />
        <div className="reception-edit-body">
          <p>{fleet
            ? 'El vehículo se ocultará de la flota activa. Sus documentos y versiones se conservan internamente para auditoría.'
            : 'El vehículo se ocultará del parque activo. No podrá eliminarse si mantiene órdenes de trabajo abiertas.'}</p>
          {error != null && <p role="alert" className="mt-3 text-brand-coralInk">
            {getApiErrorMessage(error, 'No se pudo eliminar el vehículo.')}
          </p>}
        </div>
        <footer className="park-delete-actions">
          <button type="button" onClick={onCancel} disabled={pending}>Cancelar</button>
          <button type="button" onClick={onConfirm} disabled={pending}>{pending ? 'Eliminando…' : 'Eliminar'}</button>
        </footer>
      </section>
    </div>,
    document.body,
  );
}
