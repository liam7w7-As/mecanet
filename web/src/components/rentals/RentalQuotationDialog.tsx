import { FileText } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { RentalQuotationSummary } from './RentalQuotationSummary';
import {
  rentalQuotationReservationUrl, useCancelRentalQuotation, useConvertRentalQuotation, useRentalQuotation,
} from '../../hooks/useRentalQuotations';
import { getApiErrorMessage, isApiConflict } from '../../lib/api-error';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';
import { notifySuccess } from '../../stores/toast.store';
import FormDialog from '../common/FormDialog';

import type { RentalQuotation } from '@unithor/shared';

export type RentalQuotationDialogMode = 'detail' | 'cancel' | 'convert';

export default function RentalQuotationDialog({ quote, mode, onClose }: {
  quote: RentalQuotation;
  mode: RentalQuotationDialogMode;
  onClose: () => void;
}) {
  const [reviewed, setReviewed] = useState(quote);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const user = useAuthStore((state) => state.user);
  const canUpdate = Boolean(user && hasUserPermission(user, 'rent_a_car', 'read') && hasUserPermission(user, 'rent_a_car', 'update'));
  const canConvert = canUpdate && Boolean(user && hasUserPermission(user, 'rent_a_car', 'create'));
  const cancel = useCancelRentalQuotation();
  const convert = useConvertRentalQuotation();
  const latest = useRentalQuotation(quote.id, false);
  const navigate = useNavigate();
  const pending = cancel.isPending || convert.isPending;
  const isAction = mode !== 'detail';
  const title = mode === 'convert' ? 'Crear reserva' : mode === 'cancel' ? 'Cancelar cotización' : 'Detalle de cotización';
  const allowed = mode === 'convert' ? canConvert : canUpdate;
  return <FormDialog id="rental-quotation-review" title={title} code={reviewed.codigo}
    context={reviewed.detalle.patente} headerVariant="brand" headerIcon={<FileText aria-hidden="true" />}
    className="rental-dialog rental-quote-dialog rac-quote-dialog rac-quote-review" scrollBody dirty={false} pending={pending} onClose={onClose}
    hideSubmit={!isAction} submitLabel={mode === 'convert' ? 'Confirmar y crear reserva' : 'Confirmar cancelación'}
    statusText={mode === 'convert' ? 'Se creará una reserva pendiente de depósito.' : undefined}
    submitDisabled={!allowed || reviewed.estado !== 'cotizada' || conflict || latest.isFetching}
    onSubmit={async (event) => {
      event.preventDefault();
      if (!isAction || !allowed || pending || reviewed.estado !== 'cotizada' || conflict || latest.isFetching) return;
      setError('');
      try {
        const input = { id: reviewed.id, revision: reviewed.revision };
        if (mode === 'convert') {
          const reservation = await convert.mutateAsync(input);
          notifySuccess(`Reserva ${reservation.codigo} creada. Pendiente de depósito.`);
          onClose();
          navigate(rentalQuotationReservationUrl(reservation.codigo));
        } else {
          await cancel.mutateAsync(input);
          notifySuccess('Cotización cancelada.');
          onClose();
        }
      } catch (cause) {
        setError(getApiErrorMessage(cause, mode === 'convert' ? 'No se pudo crear la reserva.' : 'No se pudo cancelar la cotización.'));
        if (isApiConflict(cause)) setConflict(true);
      }
    }}>
    <div className="rental-quote-summary">
      {error && <p role="alert" className="rental-quote-error">{error}</p>}
      {conflict && <div className="grid gap-2">
        <p className="rental-quote-muted">Revisa la versión actual antes de volver a confirmar.</p>
        <button type="button" className="insights-secondary justify-self-start" disabled={latest.isFetching}
          onClick={async () => {
            const result = await latest.refetch();
            if (result.isError || !result.data) { setError(getApiErrorMessage(result.error, 'No se pudo actualizar la cotización.')); return; }
            setReviewed(result.data); setConflict(false); setError('');
          }}>Actualizar cotización</button>
      </div>}
      {isAction && reviewed.estado !== 'cotizada' && <p role="alert" className="rental-quote-error">La cotización ya no está cotizada.</p>}
      {mode === 'cancel' && <p>Confirma la cancelación de esta cotización.</p>}
      <RentalQuotationSummary quote={reviewed} />
      {reviewed.reservationCodigo && <Link className="insights-secondary justify-self-start"
        to={rentalQuotationReservationUrl(reviewed.reservationCodigo)}>Ver reserva {reviewed.reservationCodigo}</Link>}
    </div>
  </FormDialog>;
}
