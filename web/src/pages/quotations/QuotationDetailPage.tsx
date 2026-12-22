import { getQuotationGrossTotal, QUOTATION_PAYMENT_LABELS } from '@unithor/shared';
import { AlertCircle, ArrowLeft, Coins, FileDown, LoaderCircle, Pencil, ReceiptText, Wrench } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';

import CustomerEmailPanel from '../../components/common/CustomerEmailPanel';
import FormDialog from '../../components/common/FormDialog';
import PdfPreviewModal from '../../components/common/PdfPreviewModal';
import PaymentFormModal from '../../components/quotations/PaymentFormModal';
import { QuotationAmounts, QuotationConcepts, QuotationHistory } from '../../components/quotations/QuotationDetailModal';
import QuotationEditModal from '../../components/quotations/QuotationEditModal';
import QuotationPhotoGallery from '../../components/quotations/QuotationPhotoGallery';
import QuotationStatusBadge from '../../components/quotations/QuotationStatusBadge';
import { useDeletePaymentMutation, useQuotationPayments } from '../../hooks/usePayments';
import { useQuotation } from '../../hooks/useQuotations';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp, formatDate, formatDateTime } from '../../lib/formatters';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';

import type { Payment } from '../../types/entities';

export const QuotationDetailPage = () => {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const canViewWorkOrder = Boolean(user && hasUserPermission(user, 'taller', 'read'));
  const canManageWork = canViewWorkOrder && Boolean(user && ['desarrollador', 'admin', 'jefe'].includes(user.role));
  const quotationId = Number(id);
  const quotationQuery = useQuotation(quotationId);
  const paymentsQuery = useQuotationPayments(quotationId);
  const deletePaymentMutation = useDeletePaymentMutation();
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const paymentLinkHandled = useRef(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const editLinkHandled = useRef(false);
  const [showPdfModal, setShowPdfModal] = useState(false);
  const [paymentToDelete, setPaymentToDelete] = useState<Payment | null>(null);
  const quotation = quotationQuery.data;
  const canEdit = Boolean(user && quotation && hasUserPermission(user, quotation.origen === 'dp' ? 'cotizaciones_dp' : 'comercial', 'update'));
  const canConvert = Boolean(user && (canEdit || hasUserPermission(user, 'taller', 'create')));
  const summary = paymentsQuery.data;
  const total = summary?.total ?? getQuotationGrossTotal(quotation?.total ?? 0);
  const paid = summary?.pagado ?? quotation?.pagado ?? 0;
  const balance = summary?.saldoPendiente ?? Math.max(0, total - paid);
  const pendingTransferAmount = summary?.payments
    .filter((payment) => payment.estado === 'por_verificar')
    .reduce((sum, payment) => sum + payment.monto, 0) ?? 0;
  const availableBalance = Math.max(0, balance - pendingTransferAmount);
  const canCreatePayment = Boolean(user && (hasUserPermission(user, 'comercial', 'create') || hasUserPermission(user, 'finanzas', 'create')));
  const canDeletePayment = Boolean(user && (hasUserPermission(user, 'comercial', 'delete') || hasUserPermission(user, 'finanzas', 'delete')));
  const canRegisterPayment = canCreatePayment && Boolean(summary) && !paymentsQuery.isError && !quotation?.archivedAt && availableBalance > 0;

  useEffect(() => {
    if (paymentLinkHandled.current || quotationQuery.isPending || paymentsQuery.isPending) return;
    paymentLinkHandled.current = true;
    if (searchParams.get('payment') === 'true' && quotation && canRegisterPayment) setShowPaymentModal(true);
  }, [searchParams, quotationQuery.isPending, paymentsQuery.isPending, quotation, canRegisterPayment]);

  useEffect(() => {
    if (editLinkHandled.current || !quotation) return;
    editLinkHandled.current = true;
    if (searchParams.get('edit') === 'true' && canEdit) setShowEditModal(true);
  }, [searchParams, quotation, canEdit]);

  if (quotationQuery.isPending) {
    return <div className="quote-record quote-empty"><LoaderCircle className="animate-spin" aria-label="Cargando cotización" /></div>;
  }

  if (quotationQuery.isError || !quotation) {
    return (
      <div className="quote-record">
        <div role="alert">
          <strong>No fue posible cargar la cotización</strong>
          <p>{getApiErrorMessage(quotationQuery.error, 'Cotización no encontrada.')}</p>
        </div>
        <Link to="/quotations" className="quote-button">Volver al listado</Link>
      </div>
    );
  }

  const vehicleReference = quotation.dpVehicleRef || [quotation.dpBodyTypeId, quotation.dpSizeId].filter(Boolean).join(' · ');

  return (
    <>
      <div className="quote-record quote-page">
        <header className="quote-toolbar">
          <div className="quote-row">
            <Link to={quotation.origen === 'dp' ? '/quotations/dp' : '/quotations'}
              className="quote-icon" aria-label="Volver a cotizaciones">
              <ArrowLeft aria-hidden="true" />
            </Link>
            <div>
              <p>Detalle de cotización · {formatDate(quotation.createdAt)}</p>
              <div className="quote-row">
                <h1>{quotation.codigo}</h1>
                <QuotationStatusBadge className="quote-status" status={summary?.estadoPago ?? quotation.estadoPago} />
              </div>
            </div>
          </div>
          <div className="quote-row quote-page-actions">
            {canRegisterPayment && (
              <button type="button" className="quote-button" onClick={() => setShowPaymentModal(true)}>
                <Coins aria-hidden="true" />Registrar Abono
              </button>
            )}
            {canEdit && (
              <button type="button" className="quote-button" onClick={() => setShowEditModal(true)}>
                <Pencil aria-hidden="true" />Editar cotización
              </button>
            )}
            {canConvert && quotation.workOrderId === null && !quotation.archivedAt && (
              <Link to={`/quotations/${quotation.id}/convert-to-ot`} className="quote-button">
                <Wrench aria-hidden="true" />Convertir a OT
              </Link>
            )}
            {quotation.workOrder && canManageWork && (
              <Link to={`/work-orders?manage=${quotation.workOrder.id}`} className="quote-button">
                <Wrench aria-hidden="true" />Gestionar trabajo
              </Link>
            )}
            <button type="button" className="quote-button quote-primary" onClick={() => setShowPdfModal(true)}>
              <FileDown aria-hidden="true" />Ver PDF / Imprimir
            </button>
          </div>
        </header>

        {(paymentsQuery.isError || deletePaymentMutation.isError) && (
          <div role="alert" className="quote-row">
            <AlertCircle aria-hidden="true" />
            {getApiErrorMessage(paymentsQuery.error ?? deletePaymentMutation.error)}
          </div>
        )}
        <section aria-labelledby="quotation-info-title">
          <h2 id="quotation-info-title">Información comercial</h2>
          <dl className="quote-info">
            <div>
              <dt>Cliente</dt>
              <dd><strong>{quotation.client?.nombre ?? 'Sin cliente'}</strong></dd>
              <dd>{quotation.client?.rut ?? 'Sin identificación'}</dd>
            </div>
            {quotation.vehicle ? (
              <div>
                <dt>Vehículo</dt>
                <dd><strong>{quotation.vehicle.patente ?? 'Sin vehículo'}</strong></dd>
                <dd>{[quotation.vehicle.marca, quotation.vehicle.modelo].filter(Boolean).join(' ') || 'Sin datos técnicos'}</dd>
              </div>
            ) : vehicleReference && (
              <div>
                <dt>Referencia del vehículo</dt>
                <dd>{vehicleReference}</dd>
              </div>
            )}
            <div>
              <dt>Referencia</dt>
              <dd>Asesor: <strong>{quotation.asesor?.nombre ?? 'Sin registro'}</strong></dd>
              <dd>OT: {quotation.workOrder ? canViewWorkOrder
                ? <Link to={`/work-orders/${quotation.workOrder.id}`}>{quotation.workOrder.codigo}</Link>
                : quotation.workOrder.codigo : 'No vinculada'}</dd>
            </div>
          </dl>
          <QuotationAmounts total={total} paid={paid} balance={balance} pending={pendingTransferAmount} />
        </section>

        <QuotationConcepts quotation={quotation} />

        <section aria-labelledby="payments-title">
          <h2 id="payments-title">Historial de pagos y abonos</h2>
          {paymentsQuery.isPending && <LoaderCircle className="animate-spin" aria-label="Cargando pagos" />}
          {summary && <QuotationHistory payments={summary.payments}
            onVoid={canDeletePayment ? (payment) => {
              deletePaymentMutation.reset();
              setPaymentToDelete(payment);
            } : undefined}
          />}
        </section>

        <section aria-labelledby="quotation-conditions-title">
          <h2 id="quotation-conditions-title">Condiciones de la cotización</h2>
          <dl className="quote-info">
            <div><dt>Forma de pago</dt><dd>{QUOTATION_PAYMENT_LABELS[quotation.formaPago ?? 'transferencia']}</dd></div>
            <div><dt>Disponibilidad del trabajo</dt><dd>{quotation.disponibilidadTrabajo?.trim() || 'Sin disponibilidad registrada.'}</dd></div>
            <div><dt>Validez</dt><dd>{quotation.validezDias ?? 5} días</dd></div>
            <div className="quote-notes"><dt>Notas comerciales</dt><dd>{quotation.notas ?? 'Sin notas registradas.'}</dd></div>
          </dl>
        </section>
        <QuotationPhotoGallery quotation={quotation} />
        <CustomerEmailPanel kind="quotation" id={quotation.id} />
      </div>

      {showPaymentModal && <PaymentFormModal quotationId={quotation.id} codigo={quotation.codigo}
        saldoPendiente={availableBalance} onClose={() => setShowPaymentModal(false)} />}
      {showEditModal && <QuotationEditModal quotation={quotation} onClose={() => setShowEditModal(false)}
        onSaved={() => navigate(quotation.origen === 'dp' ? '/quotations/dp' : '/quotations')} />}
      {paymentToDelete && canDeletePayment && (
        <FormDialog id="void-payment-title" title="Anular pago" code={quotation.codigo}
          context={formatClp(paymentToDelete.monto, 2)} submitLabel="Anular pago" dirty={false}
          pending={deletePaymentMutation.isPending} onClose={() => setPaymentToDelete(null)}
          className="quote-dialog quote-void-dialog" headerVariant="plain" headerIcon={<ReceiptText aria-hidden="true" />}
          statusText="La anulación recalculará el saldo"
          onSubmit={(event) => {
            event.preventDefault();
            deletePaymentMutation.mutate({ paymentId: paymentToDelete.id, quotationId: quotation.id }, {
              onSuccess: () => setPaymentToDelete(null),
            });
          }}>
          <p>¿Anular el pago de {formatClp(paymentToDelete.monto, 2)} del {formatDateTime(paymentToDelete.fecha)}?</p>
          {deletePaymentMutation.isError && <p role="alert">{getApiErrorMessage(deletePaymentMutation.error)}</p>}
        </FormDialog>
      )}
      {showPdfModal && (
        <PdfPreviewModal
          type="quotation"
          quotation={quotation}
          onClose={() => setShowPdfModal(false)}
        />
      )}
    </>
  );
};

export default QuotationDetailPage;
