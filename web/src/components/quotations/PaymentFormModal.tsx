import { PAYMENT_BANKS, PAYMENT_METHODS, createPaymentSchema } from '@unithor/shared';
import { AlertCircle, Banknote, ChevronDown, Pencil, Upload, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';

import PaymentWorkSummary from './PaymentWorkSummary';
import { useCreatePaymentMutation, useQuotationPayments } from '../../hooks/usePayments';
import { useQuotation } from '../../hooks/useQuotations';
import { useSalesAccessRecord } from '../../hooks/useSalesAccessRecord';
import { getApiErrorMessage } from '../../lib/api-error';
import { getFieldErrors } from '../../lib/form-errors';
import { formatClp, formatDateTime } from '../../lib/formatters';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';
import { notifyError, notifySuccess } from '../../stores/toast.store';
import CurrencyInput from '../common/CurrencyInput';
import FormDialog from '../common/FormDialog';

import type { PaymentBank, PaymentMethod } from '@unithor/shared';

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia',
  tarjeta_debito: 'Tarjeta de débito',
  tarjeta_credito: 'Tarjeta de crédito',
  cheque: 'Cheque',
  otro: 'Otro',
};

// El taller no opera con tarjetas: el selector solo ofrece efectivo,
// transferencia, cheque u otro. Las etiquetas se conservan para seguir
// mostrando abonos históricos con tarjeta.
const AVAILABLE_METHODS = PAYMENT_METHODS.filter(
  (method) => method !== 'tarjeta_debito' && method !== 'tarjeta_credito',
);

const toLocalDateTime = (date: Date): string => {
  const localTime = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return localTime.toISOString().slice(0, 16);
};

interface PaymentFormModalProps {
  quotationId: number;
  codigo: string;
  saldoPendiente: number;
  onClose: () => void;
}

export const PaymentFormModal = ({
  quotationId,
  codigo,
  saldoPendiente,
  onClose,
}: PaymentFormModalProps) => {
  const user = useAuthStore((state) => state.user);
  const canCreate = Boolean(user && (hasUserPermission(user, 'comercial', 'create') || hasUserPermission(user, 'finanzas', 'create')));
  const submissionInFlight = useRef(false);
  useSalesAccessRecord('quotation', quotationId, onClose);
  const createMutation = useCreatePaymentMutation();
  const quotationQuery = useQuotation(quotationId);
  const paymentsQuery = useQuotationPayments(quotationId);
  const [monto, setMonto] = useState('');
  const [metodo, setMetodo] = useState<PaymentMethod>('efectivo');
  const [fecha, setFecha] = useState(() => toLocalDateTime(new Date()));
  const [editingDate, setEditingDate] = useState(false);
  const [referencia, setReferencia] = useState('');
  const [bancoOrigen, setBancoOrigen] = useState<PaymentBank>('Banco de Chile');
  const [numeroTransaccion, setNumeroTransaccion] = useState('');
  const [comprobantePago, setComprobantePago] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const summary = paymentsQuery.data;
  const pendingAmount = (summary?.payments ?? []).reduce(
    (total, payment) =>
      payment.estado === 'por_verificar' ? total + Number(payment.monto) : total,
    0,
  );
  const availableBalance = Math.round(100 * (summary
    ? Math.max(0, summary.saldoPendiente - pendingAmount)
    : saldoPendiente)) / 100;
  const numericAmount = Number(monto) || 0;
  const validAmount = numericAmount > 0 && numericAmount <= availableBalance;
  const projectedBalance = Math.round(100 * Math.max(0, (summary?.saldoPendiente ?? saldoPendiente) - numericAmount)) / 100;
  const loadingSummary = quotationQuery.isPending || paymentsQuery.isPending;
  const summaryError = quotationQuery.isError || paymentsQuery.isError;

  const submit = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (!canCreate || loadingSummary || summaryError || createMutation.isPending || submissionInFlight.current) return;
    createMutation.reset();
    const numericAmount = Number(monto);

    if (numericAmount > availableBalance) {
      setErrors({
        monto: `El abono no puede superar el saldo pendiente de ${formatClp(availableBalance, 2)}.`,
      });
      return;
    }

    const paymentDate = new Date(fecha);
    if (Number.isNaN(paymentDate.getTime())) {
      setErrors({ fecha: 'Ingrese una fecha y hora válidas.' });
      return;
    }

    const result = createPaymentSchema.safeParse({
      quotationId,
      monto,
      metodo,
      referencia: metodo === 'transferencia' ? referencia : undefined,
      bancoOrigen: metodo === 'transferencia' ? bancoOrigen : undefined,
      numeroTransaccion: numeroTransaccion || undefined,
      comprobantePago: comprobantePago || undefined,
      fecha: paymentDate.toISOString(),
    });

    if (!result.success) {
      setErrors(getFieldErrors(result.error.issues));
      return;
    }

    setErrors({});
    const paymentPayload = receiptFile ? new FormData() : result.data;

    if (paymentPayload instanceof FormData && receiptFile) {
      Object.entries(result.data).forEach(([key, value]) => {
        if (value !== undefined && value !== null) {
          paymentPayload.append(key, String(value));
        }
      });
      paymentPayload.set('comprobantePago', receiptFile);
    }

    submissionInFlight.current = true;
    createMutation.mutate(paymentPayload, {
      onSettled: () => { submissionInFlight.current = false; },
      onSuccess: () => {
        notifySuccess(
          `Abono de ${formatClp(numericAmount, 2)} enviado a verificación de Finanzas.`,
        );
        onClose();
      },
      onError: (error) => notifyError(getApiErrorMessage(error, 'No se pudo registrar el abono.')),
    });
  };

  const initialDate = useRef(fecha);
  const [summaryExpanded, setSummaryExpanded] = useState(false);
  const summaryId = useId();
  const receiptId = useId();
  const receiptInput = useRef<HTMLInputElement>(null);
  const [receiptPreview, setReceiptPreview] = useState('');
  useEffect(() => {
    if (!receiptFile?.type.startsWith('image/') || typeof URL.createObjectURL !== 'function') { setReceiptPreview(''); return; }
    const url = URL.createObjectURL(receiptFile);
    setReceiptPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [receiptFile]);
  const dirty = Boolean(monto || metodo !== 'efectivo' || fecha !== initialDate.current || referencia || bancoOrigen !== 'Banco de Chile' || numeroTransaccion || receiptFile);

  return (
    <FormDialog id="payment-modal-title" title="Registrar abono" code={codigo}
      context={quotationQuery.data?.client?.nombre ?? 'Cotización'} submitLabel="Registrar abono"
      dirty={dirty} pending={createMutation.isPending} onClose={onClose} onSubmit={submit}
      className="quote-dialog quote-payment-dialog" headerVariant="plain" headerIcon={<Banknote aria-hidden="true" />}
      submitDisabled={!canCreate || loadingSummary || summaryError || availableBalance <= 0}
      statusText="Sujeto a verificación de Finanzas" scrollBody>
      {!canCreate && <p role="status">Tu permiso actual no permite registrar abonos. Conservamos los datos y el comprobante ingresados.</p>}
      <fieldset disabled={!canCreate} className="quote-payment-grid">
        <div className="quote-payment-work">
          {loadingSummary ? (
            <p role="status">Cargando trabajos y saldo…</p>
          ) : summaryError ? (
            <div role="alert">
              <p>No se pudieron cargar los trabajos y el saldo actualizado.</p>
              <button type="button" className="quote-button" onClick={() => {
                void quotationQuery.refetch();
                void paymentsQuery.refetch();
              }}>Reintentar</button>
            </div>
          ) : quotationQuery.data && summary && (
            <>
              <button type="button" className="quote-work-toggle" data-inline-panel
                aria-expanded={summaryExpanded} aria-controls={summaryId}
                onClick={() => setSummaryExpanded((current) => !current)}>
                <Banknote aria-hidden="true" />Trabajos y saldo<ChevronDown aria-hidden="true" />
              </button>
              <div id={summaryId} className={summaryExpanded ? 'quote-work-body is-expanded' : 'quote-work-body'}>
                <PaymentWorkSummary quotation={quotationQuery.data} summary={summary} pendingAmount={pendingAmount} />
              </div>
            </>
          )}
        </div>
        <div className="quote-payment-fields">
          <div className="quote-toolbar quote-available">
            <div>
              <p>Disponible para abonar</p>
              <strong data-testid="payment-available-balance">
                {loadingSummary || summaryError ? '—' : formatClp(availableBalance, 2)}
              </strong>
            </div>
            <button type="button" className="quote-button"
              disabled={loadingSummary || summaryError || availableBalance <= 0}
              onClick={() => {
                setMonto(String(availableBalance));
                setErrors({});
              }}>
              Completar saldo
            </button>
          </div>
          <label>Monto del abono
            <CurrencyInput aria-label="Monto del abono" allowDecimals value={monto} onChange={setMonto}
              placeholder="0" aria-invalid={Boolean(errors.monto)} />
            {errors.monto && <span role="alert">{errors.monto}</span>}
          </label>
          <label>Método de pago
            <select value={metodo} onChange={(event) => setMetodo(event.target.value as PaymentMethod)}>
              {AVAILABLE_METHODS.map((method) => (
                <option key={method} value={method}>{PAYMENT_METHOD_LABELS[method]}</option>
              ))}
            </select>
          </label>
          {validAmount && summary && (
            <div className="quote-toolbar" aria-live="polite">
              <span>Saldo al confirmar este abono</span>
              <strong data-testid="payment-projected-balance">{formatClp(projectedBalance, 2)}</strong>
            </div>
          )}
          {metodo === 'transferencia' && (
            <label>Banco de procedencia
              <select aria-label="Banco de procedencia" value={bancoOrigen} aria-invalid={Boolean(errors.bancoOrigen)}
                onChange={(event) => setBancoOrigen(event.target.value as PaymentBank)}>
                {PAYMENT_BANKS.map((bank) => <option key={bank} value={bank}>{bank}</option>)}
              </select>
              {errors.bancoOrigen && <span role="alert">{errors.bancoOrigen}</span>}
            </label>
          )}
          <label className={metodo !== 'transferencia' ? 'quote-payment-wide' : undefined}>Número de transacción
            <input value={numeroTransaccion} aria-label="Número de transacción"
              onChange={(event) => setNumeroTransaccion(event.target.value)} maxLength={80}
              aria-required={metodo === 'transferencia'} aria-invalid={Boolean(errors.numeroTransaccion)}
              placeholder="Ej. TRX-123456" />
            {errors.numeroTransaccion && <span role="alert">{errors.numeroTransaccion}</span>}
          </label>
          <div className="quote-receipt">
            <label htmlFor={receiptId}><Upload aria-hidden="true" />Comprobante de pago</label>
            <input id={receiptId} ref={receiptInput} type="file" accept="image/jpeg,image/png,image/webp,application/pdf"
              aria-describedby={`${receiptId}-hint`} aria-required={metodo === 'transferencia'}
              aria-invalid={Boolean(errors.comprobantePago)}
              onChange={(event) => {
                const file = event.target.files?.[0] ?? null;
                setReceiptFile(file);
                setComprobantePago(file?.name ?? '');
              }} />
            <span id={`${receiptId}-hint`}>Adjunte una imagen JPG, PNG, WebP o un PDF.</span>
            {errors.comprobantePago && <span role="alert">{errors.comprobantePago}</span>}
            {receiptFile && (
              <div className="quote-receipt-preview">
                {receiptPreview && <img src={receiptPreview} alt="Vista previa del comprobante" />}
                <div>
                  <strong>{receiptFile.name}</strong>
                  <small>{Math.max(1, Math.round(receiptFile.size / 1024))} KB · {receiptFile.type === 'application/pdf' ? 'PDF' : 'Imagen'}</small>
                </div>
                <button type="button" className="quote-icon" aria-label="Quitar comprobante" onClick={() => {
                  setReceiptFile(null);
                  setComprobantePago('');
                  if (receiptInput.current) receiptInput.current.value = '';
                }}><X aria-hidden="true" /></button>
              </div>
            )}
            {metodo !== 'transferencia' && <p>Número y comprobante opcionales para este método de pago.</p>}
          </div>
          {metodo === 'transferencia' && (
            <label className="quote-payment-wide">Referencia interna opcional
              <input value={referencia} onChange={(event) => setReferencia(event.target.value)} maxLength={120}
                placeholder="Observación corta para caja o finanzas" />
            </label>
          )}
          {editingDate ? (
            <label className="quote-date">Fecha del abono
              <input type="datetime-local" value={fecha} onChange={(event) => setFecha(event.target.value)}
                required aria-invalid={Boolean(errors.fecha)} />
              {errors.fecha && <span role="alert">{errors.fecha}</span>}
            </label>
          ) : (
            <div className="quote-toolbar quote-date">
              <div>
                <p>Fecha del abono</p>
                <time dateTime={fecha}>{formatDateTime(fecha)}</time>
              </div>
              <button type="button" className="quote-icon" onClick={() => setEditingDate(true)}
                title="Cambiar fecha del abono" aria-label="Cambiar fecha del abono">
                <Pencil aria-hidden="true" />
              </button>
            </div>
          )}
          {createMutation.isError && (
            <div className="quote-row" role="alert">
              <AlertCircle aria-hidden="true" />{getApiErrorMessage(createMutation.error)}
            </div>
          )}
        </div>
      </fieldset>
    </FormDialog>
  );
};

export default PaymentFormModal;
