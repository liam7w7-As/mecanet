import { closeCashDaySchema, createCashMovementSchema, verifyPaymentSchema, voidCashMovementSchema } from '@unithor/shared';
import {
  AlertCircle,
  Banknote,
  ChevronDown,
  LoaderCircle,
  LockKeyhole,
  ReceiptText,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import CurrencyInput from '../../components/common/CurrencyInput';
import FormDialog from '../../components/common/FormDialog';
import ListExportButtons from '../../components/common/ListExportButtons';
import FinanceAnalyticsDashboard from '../../components/finance/FinanceAnalyticsDashboard';
import FinancePayments from '../../components/finance/FinancePayments';
import PaymentReceiptLink from '../../components/finance/PaymentReceiptLink';
import RentalDepositReview from '../../components/rentals/RentalDepositReview';
import {
  useCashMovements,
  useCloseCashDayMutation,
  useCreateCashMovementMutation,
  useDailyCashSummary,
  useFinanceSummary,
  useVerifyPaymentMutation,
  useVoidCashMovementMutation,
} from '../../hooks/useFinance';
import { useRentalDeposits } from '../../hooks/useRentals';
import { useSalesAccessRecord } from '../../hooks/useSalesAccessRecord';
import { getApiErrorMessage, getApiFieldErrors } from '../../lib/api-error';
import { formatClp, formatDateTime } from '../../lib/formatters';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';
import { notifyError, notifySuccess } from '../../stores/toast.store';

import type { CashMovement } from '../../hooks/useFinance';
import type { Payment } from '../../types/entities';
import type { CashMovementCategory, CashMovementType, PaymentMethod } from '@unithor/shared';
import type { ReactNode } from 'react';

const methodLabels: Record<string, string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia',
  tarjeta_debito: 'Tarjeta de débito',
  tarjeta_credito: 'Tarjeta de crédito',
  cheque: 'Cheque',
  otro: 'Otro',
};

const categoryLabels: Record<CashMovementCategory, string> = {
  apertura_caja: 'Apertura de caja',
  gasto_operativo: 'Gasto operativo',
  compra_repuesto: 'Compra de repuesto',
  pago_proveedor: 'Pago a proveedor',
  devolucion: 'Devolución',
  retiro: 'Retiro de caja',
  ajuste: 'Ajuste contable',
  otro: 'Otro',
};

const defaultMovementForm = (fecha: string) => ({
  tipo: 'egreso' as CashMovementType,
  categoria: 'gasto_operativo' as CashMovementCategory,
  monto: '',
  metodo: 'efectivo' as PaymentMethod,
  descripcion: '',
  referencia: '',
  fecha: `${fecha}T12:00`,
});

interface MetricProps {
  label: string;
  value: string;
  detail: string;
  children?: ReactNode;
}

const Metric = ({ label, value, detail, children }: MetricProps) => (
  <article title={detail}>
    <span>{label}</span>
    <div><strong>{value}</strong>{children}</div>
    <small>{detail}</small>
  </article>
);

interface ReviewState {
  payment: Payment;
  decision: 'aprobar' | 'rechazar';
}

const todayIso = (): string => new Date().toISOString().slice(0, 10);

export const FinancePage = () => {
  const user = useAuthStore((state) => state.user);
  const canCreate = Boolean(user && hasUserPermission(user, 'finanzas', 'create'));
  const canReview = Boolean(user && hasUserPermission(user, 'finanzas', 'update'));
  const canVoid = Boolean(user && hasUserPermission(user, 'finanzas', 'delete'));
  const pendingRentalDeposits = useRentalDeposits(1, 'pending', Boolean(user && hasUserPermission(user, 'finanzas', 'read')));
  const rentalDepositCount = pendingRentalDeposits.data?.total ?? 0;
  const [financeParams, setFinanceParams] = useSearchParams();
  const [metricsExpanded, setMetricsExpanded] = useState(false);
  const requestedTab = financeParams.get('tab');
  const activeTab =
    requestedTab === 'cash' || requestedTab === 'analytics' || requestedTab === 'rental-deposits'
      ? requestedTab : 'payments';
  const summaryQuery = useFinanceSummary();
  const verifyMutation = useVerifyPaymentMutation();
  const closeDayMutation = useCloseCashDayMutation();
  const createMovementMutation = useCreateCashMovementMutation();
  const voidMovementMutation = useVoidCashMovementMutation();
  const [cashDate, setSelectedDate] = useState(todayIso);
  const selectedDate = activeTab === 'cash' ? cashDate : todayIso();
  const dailyQuery = useDailyCashSummary(selectedDate, activeTab === 'cash');
  const movementsQuery = useCashMovements(selectedDate, activeTab === 'cash');
  const [review, setReview] = useState<ReviewState | null>(null);
  useSalesAccessRecord('quotation', review?.payment.quotationId ?? 0, () => setReview(null));
  const [comment, setComment] = useState('');
  const [showClosure, setShowClosure] = useState(false);
  const [declaredCash, setDeclaredCash] = useState('');
  const [closureNotes, setClosureNotes] = useState('');
  const [showMovement, setShowMovement] = useState(false);
  const [movementForm, setMovementForm] = useState(() => defaultMovementForm(todayIso()));
  const [voidTarget, setVoidTarget] = useState<CashMovement | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [formError, setFormError] = useState('');
  const submissionInFlight = useRef(false);
  const summary = summaryQuery.data;
  const daily = dailyQuery.data;
  const cashType = financeParams.get('cashType') ?? '';
  const cashSearch = financeParams.get('cashSearch') ?? '';
  const visibleMovements = movementsQuery.data?.filter((movement) => {
    const text = [
      movement.descripcion,
      movement.referencia,
      categoryLabels[movement.categoria],
      methodLabels[movement.metodo],
      movement.creator?.nombre,
      movement.fecha,
      formatDateTime(movement.fecha),
      movement.voidReason,
    ]
      .join(' ')
      .toLocaleLowerCase();
    return (
      (!['ingreso', 'egreso'].includes(cashType) || movement.tipo === cashType) &&
      text.includes(cashSearch.trim().toLocaleLowerCase())
    );
  });
  const setDirectoryFilter = (key: string, value: string): void => {
    setFinanceParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (key === 'paymentSearch') {
          if (current.get('tab') === 'verifications' && !current.has('paymentStatus'))
            next.set('paymentStatus', 'por_verificar');
          next.set('tab', 'payments');
          next.delete('paymentPage');
        }
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  };

  const openReview = (payment: Payment, decision: ReviewState['decision']): void => {
    if (!canReview || payment.estado !== 'por_verificar') return;
    setFormError('');
    verifyMutation.reset();
    setComment('');
    setReview({ payment, decision });
  };

  const submitReview = (): void => {
    if (!review || !canReview || review.payment.estado !== 'por_verificar' || verifyMutation.isPending || submissionInFlight.current) return;
    const parsed = verifyPaymentSchema.safeParse({ decision: review.decision, comentario: comment.trim() || undefined });
    if (!parsed.success) { setFormError(parsed.error.issues[0]?.message ?? 'Revisa los datos de la revisión.'); return; }
    setFormError('');
    submissionInFlight.current = true;
    verifyMutation.mutate(
      {
        paymentId: review.payment.id,
        data: parsed.data,
      },
      {
        onSettled: () => { submissionInFlight.current = false; },
        onSuccess: () => {
          notifySuccess(
            review.decision === 'aprobar'
              ? 'Abono confirmado y saldo actualizado.'
              : 'Abono rechazado sin afectar el monto pagado.',
          );
          setReview(null);
        },
        onError: (error) => notifyError(getApiErrorMessage(error, 'No se pudo revisar el pago.')),
      },
    );
  };

  const openClosure = (): void => {
    if (!canCreate || !daily || dailyQuery.isError || daily.isClosed || daily.totals.pendingTransferCount > 0) return;
    setFormError('');
    closeDayMutation.reset();
    setDeclaredCash(String(daily?.totals.expectedCash ?? 0));
    setClosureNotes('');
    setShowClosure(true);
  };

  const openMovement = async (): Promise<void> => {
    if (!canCreate || !selectedDate || dailyQuery.isFetching) return;
    // Las otras pestañas consultan la caja únicamente al solicitar el registro.
    if (activeTab !== 'cash') {
      const result = await dailyQuery.refetch();
      if (result.isError || !result.data) {
        notifyError(getApiErrorMessage(result.error, 'No se pudo comprobar el estado de la caja.'));
        return;
      }
      if (result.data.isClosed) {
        notifyError('La caja de hoy está cerrada.');
        return;
      }
    } else if (!daily || dailyQuery.isError || daily.isClosed) return;
    setFormError('');
    createMovementMutation.reset();
    setMovementForm(defaultMovementForm(selectedDate));
    setShowMovement(true);
  };

  const submitMovement = (): void => {
    if (!canCreate || !daily || dailyQuery.isError || daily.isClosed || createMovementMutation.isPending || submissionInFlight.current) return;
    const date = new Date(movementForm.fecha);
    const parsed = createCashMovementSchema.safeParse({
        tipo: movementForm.tipo,
        categoria: movementForm.categoria,
        monto: Number(movementForm.monto),
        metodo: movementForm.metodo,
        descripcion: movementForm.descripcion.trim(),
        referencia: movementForm.referencia.trim() || undefined,
        fecha: Number.isFinite(date.getTime()) ? date.toISOString() : movementForm.fecha,
    });
    if (!parsed.success) { setFormError(parsed.error.issues[0]?.message ?? 'Revisa los datos del movimiento.'); return; }
    setFormError('');
    submissionInFlight.current = true;
    createMovementMutation.mutate(
      parsed.data,
      {
        onSettled: () => { submissionInFlight.current = false; },
        onSuccess: () => {
          notifySuccess('Movimiento registrado correctamente.');
          setShowMovement(false);
        },
        onError: (error) =>
          notifyError(getApiErrorMessage(error, 'No se pudo registrar el movimiento.')),
      },
    );
  };

  const submitVoidMovement = (): void => {
    if (!voidTarget || !canVoid || !daily || voidTarget.voidedAt || dailyQuery.isError || daily?.isClosed || voidMovementMutation.isPending || submissionInFlight.current) return;
    const parsed = voidCashMovementSchema.safeParse({ motivo: voidReason });
    if (!parsed.success) { setFormError(parsed.error.issues[0]?.message ?? 'Indica el motivo de anulación.'); return; }
    setFormError('');
    submissionInFlight.current = true;
    voidMovementMutation.mutate(
      { id: voidTarget.id, data: parsed.data },
      {
        onSettled: () => { submissionInFlight.current = false; },
        onSuccess: () => {
          notifySuccess('Movimiento anulado y saldo recalculado.');
          setVoidTarget(null);
          setVoidReason('');
        },
        onError: (error) =>
          notifyError(getApiErrorMessage(error, 'No se pudo anular el movimiento.')),
      },
    );
  };

  const submitClosure = (): void => {
    if (!canCreate || !daily || dailyQuery.isError || daily.isClosed || daily.totals.pendingTransferCount > 0 || closeDayMutation.isPending || declaredCash === '' || submissionInFlight.current) return;
    const parsed = closeCashDaySchema.safeParse({ fecha: selectedDate, efectivoDeclarado: declaredCash, observaciones: closureNotes.trim() || undefined });
    if (!parsed.success) { setFormError(parsed.error.issues[0]?.message ?? 'Revisa el cierre de caja.'); return; }
    setFormError('');
    submissionInFlight.current = true;
    closeDayMutation.mutate(
      parsed.data,
      {
        onSettled: () => { submissionInFlight.current = false; },
        onSuccess: () => {
          notifySuccess(`Caja del ${selectedDate} cerrada correctamente.`);
          setShowClosure(false);
        },
        onError: (error) => notifyError(getApiErrorMessage(error, 'No se pudo cerrar la caja.')),
      },
    );
  };
  const search = (
    <label className="fin-search">
      <span className="sr-only">
        {activeTab === 'cash' ? 'Buscar movimientos de caja' : 'Buscar abonos'}
      </span>
      <input
        type="search"
        maxLength={100}
        value={activeTab === 'cash' ? cashSearch : (financeParams.get('paymentSearch') ?? '')}
        onChange={(event) =>
          setDirectoryFilter(
            activeTab === 'cash' ? 'cashSearch' : 'paymentSearch',
            event.target.value,
          )
        }
        placeholder={
          activeTab === 'cash'
            ? 'Concepto, referencia o fecha'
            : 'Cotización, cliente o transacción'
        }
      />
    </label>
  );

  return (
    <div className="finance-reference-page fin-v38">
      <h1>Finanzas y Contabilidad</h1>
      {summaryQuery.isError && (
        <div className="finance-alert" role="alert">
          <AlertCircle aria-hidden="true" />
          {getApiErrorMessage(
            summaryQuery.error,
            'No fue posible cargar el panel financiero.',
          )}
        </div>
      )}
      {summaryQuery.isPending && (
        <div className="fin-indicators" aria-label="Cargando panel financiero">
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="fin-skeleton animate-pulse" />
          ))}
        </div>
      )}
      {summary && (
        <div className="fin-overview">
          <section
            id="finance-indicators"
            className={'fin-indicators' + (metricsExpanded ? ' is-expanded' : '')}
            aria-label="Indicadores financieros"
          >
            <Metric
              label="Abonos confirmados"
              value={formatClp(summary.metrics.revenueMonth)}
              detail="Mes actual · pagos confirmados desde el día 1"
            >
              {summary.metrics.pendingTransferCount > 0 && (
                <button
                  type="button"
                  className="fin-pending"
                  onClick={() =>
                    setFinanceParams(
                      (current) => {
                        const next = new URLSearchParams(current);
                        next.set('tab', 'payments');
                        next.set('paymentStatus', 'por_verificar');
                        [
                          'paymentPage',
                          'paymentSearch',
                          'paymentMethod',
                          'paymentFrom',
                          'paymentTo',
                        ].forEach((key) => next.delete(key));
                        return next;
                      },
                      { replace: true },
                    )
                  }
                >
                  {summary.metrics.pendingTransferCount} {summary.metrics.pendingTransferCount === 1 ? 'abono' : 'abonos'} por verificar
                </button>
              )}
            </Metric>
            <Metric
              label="Neto de caja hoy"
              value={formatClp(summary.metrics.netCashToday)}
              detail="Ingresos confirmados y manuales menos egresos"
            />
            <Metric
              label="Por cobrar"
              value={formatClp(summary.metrics.receivableTotal)}
              detail={`${summary.metrics.receivableCount} cotización(es) con saldo`}
            >
              <button
                type="button"
                className="fin-toggle"
                aria-expanded={metricsExpanded}
                aria-controls="finance-indicators"
                onClick={() => setMetricsExpanded((current) => !current)}
              >
                {metricsExpanded ? 'Menos indicadores' : 'Más indicadores'}
                <ChevronDown aria-hidden="true" />
              </button>
            </Metric>
            {metricsExpanded && (
              <>
                <Metric
                  label="Recaudación de hoy"
                  value={formatClp(summary.metrics.revenueToday)}
                  detail="Pagos confirmados durante la jornada"
                />
                <Metric
                  label="Egresos de hoy"
                  value={formatClp(summary.metrics.expensesToday)}
                  detail={`${formatClp(summary.metrics.expensesMonth)} acumulados en el mes`}
                />
                <Metric
                  label="Abonos pendientes"
                  value={String(summary.metrics.pendingTransferCount)}
                  detail={`${formatClp(summary.metrics.pendingTransferAmount)} por verificar`}
                />
              </>
            )}
          </section>
        </div>
      )}
      <div className="finance-section-toolbar">
        <div className="fin-tabs" role="tablist" aria-label="Sección de finanzas">
          {(
            [
              { id: 'payments', label: 'Abonos' },
              { id: 'cash', label: 'Caja' },
              { id: 'analytics', label: 'Análisis' },
              { id: 'rental-deposits', label: 'Depósitos Rent a Car' },
            ] as const
          ).map(({ id, label }) => (
            <button
              type="button"
              id={'finance-tab-' + id}
              key={id}
              role="tab"
              aria-selected={activeTab === id}
              aria-controls={'finance-panel-' + id}
              aria-description={id === 'rental-deposits' && rentalDepositCount > 0 ? `${rentalDepositCount} por verificar` : undefined}
              onClick={() =>
                setFinanceParams(
                  (current) => {
                    const next = new URLSearchParams(current);
                    next.set('tab', id);
                    return next;
                  },
                  { replace: true },
                )
              }
            >
              {label}
              {id === 'rental-deposits' && rentalDepositCount > 0 && <span aria-hidden="true"
                className="fin-count">{rentalDepositCount}</span>}
            </button>
          ))}
        </div>
        {activeTab === 'cash' && (
          <label className="fin-date">
            <span>Día de caja</span>
            <input
              type="date"
              value={selectedDate}
              max={todayIso()}
              onChange={(event) => setSelectedDate(event.target.value)}
              className="h-10 min-w-0 w-full rounded-lg border border-brand-line px-3 font-normal outline-none focus:border-brand-primary sm:w-auto"
              aria-label="Fecha del arqueo"
            />
          </label>
        )}
        <Link className="fin-pill" to="/reports?section=finance">
          Reportes
        </Link>
        {canCreate && (
          <button
            type="button"
            className="fin-pill fin-primary"
            onClick={openMovement}
            disabled={!selectedDate || dailyQuery.isFetching || (activeTab === 'cash' && (!daily || dailyQuery.isError || daily.isClosed))}
          >
            Movimiento de caja
          </button>
        )}
      </div>
      {activeTab === 'rental-deposits' && (
        <div id="finance-panel-rental-deposits" role="tabpanel" aria-labelledby="finance-tab-rental-deposits">
          <RentalDepositReview canReview={canReview} />
        </div>
      )}
      {activeTab === 'payments' && (
        <div
          id="finance-panel-payments"
          role="tabpanel"
          aria-labelledby="finance-tab-payments"
          className="fin-payments"
        >
          <FinancePayments search={search} canReview={canReview} onReview={openReview} />
          {summary && (
            <aside className="fin-box">
              <h2>Cobranza pendiente</h2>
              {summary.pendingQuotations.length === 0 ? (
                <p>No hay saldos pendientes.</p>
              ) : (
                <div className="fin-receivables">
                  {summary.pendingQuotations.map((quotation) => (
                    <Link key={quotation.id} to={`/quotations/${quotation.id}`}>
                      <span>{quotation.codigo}</span> · {quotation.client?.nombre ?? 'Sin cliente'}
                      <strong>{formatClp(quotation.saldoPendiente)} pendiente</strong>
                    </Link>
                  ))}
                </div>
              )}
            </aside>
          )}
        </div>
      )}
      {activeTab === 'cash' && (
        <div
          id="finance-panel-cash"
          role="tabpanel"
          aria-labelledby="finance-tab-cash"
          className="fin-cash"
        >
          <section aria-labelledby="cash-count-title" className="fin-cash">
            <div className="fin-line">
              {search}
              <div
                className="fin-types"
                role="group"
                aria-label="Filtrar movimientos por tipo"
              >
                {(
                  [
                    { value: '', label: 'Todos' },
                    { value: 'ingreso', label: 'Ingresos' },
                    { value: 'egreso', label: 'Egresos' },
                  ] as const
                ).map(({ value, label }) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={
                      cashType === value || (!value && !['ingreso', 'egreso'].includes(cashType))
                    }
                    onClick={() => setDirectoryFilter('cashType', value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div
                className="fin-day-export"
                title="Exporta la caja completa del día seleccionado; los filtros del directorio manual no se aplican al arqueo."
              >
                <span className="sr-only">Exportar caja completa del día</span>
                <ListExportButtons
                  target="cash-day"
                  filters={{ fecha: selectedDate }}
                  disabled={
                    dailyQuery.isPending ||
                    dailyQuery.isError ||
                    movementsQuery.isPending ||
                    movementsQuery.isError ||
                    !selectedDate
                  }
                />
              </div>
              {(cashSearch || cashType) && (
                <button
                  type="button"
                  className="fin-pill"
                  onClick={() => {
                    setFinanceParams(
                      (current) => {
                        const next = new URLSearchParams(current);
                        next.delete('cashType');
                        next.delete('cashSearch');
                        return next;
                      },
                      { replace: true },
                    );
                  }}
                >
                  Limpiar filtros de caja
                </button>
              )}
            </div>
            <div className="fin-box">
              <div className="fin-line">
                <h2 id="cash-count-title">Arqueo y cierre diario</h2>
                {daily && !dailyQuery.isError && (
                  <span className="fin-badge">{daily.isClosed ? 'Caja cerrada' : 'Caja abierta'}</span>
                )}
              </div>
            {dailyQuery.isError ? (
              <div className="finance-alert m-4" role="alert">
                <AlertCircle aria-hidden="true" />
                {getApiFieldErrors(dailyQuery.error).fecha ??
                  getApiErrorMessage(dailyQuery.error, 'No fue posible cargar el arqueo.')}
              </div>
            ) : dailyQuery.isPending ? (
              <div className="flex min-h-36 items-center justify-center">
                <LoaderCircle
                  className="h-6 w-6 animate-spin text-brand-primaryInk"
                  aria-label="Cargando arqueo"
                />
              </div>
            ) : (
              daily && (
                <>
                  <dl className="fin-balance">
                    <div><dt>Pagos confirmados</dt><dd>{formatClp(daily.totals.confirmedTotal)}</dd></div>
                    <div><dt>Ingresos manuales</dt><dd>+ {formatClp(daily.totals.manualIncomeTotal)}</dd></div>
                    <div><dt>Egresos</dt><dd>− {formatClp(daily.totals.expenseTotal)}</dd></div>
                    <div><dt>Efectivo esperado</dt><dd>{formatClp(daily.totals.expectedCash)}</dd></div>
                    <div><dt>Resultado neto</dt><dd>{formatClp(daily.totals.netTotal)}</dd></div>
                  </dl>
                  <div className="fin-methods">
                    {Object.entries(daily.totals.byMethod).map(([method, amount]) => (
                      <span key={method}>{methodLabels[method] ?? method} <b>{formatClp(amount)}</b></span>
                    ))}
                    {daily.totals.pendingTransferCount > 0 && (
                      <div className="fin-warning">
                        <strong>{daily.totals.pendingTransferCount}</strong> abono(s) por{' '}
                        {formatClp(daily.totals.pendingTransferAmount)} impiden cerrar la jornada.
                      </div>
                    )}
                    {daily.closure ? (
                      <div className="fin-closed">
                        {Boolean(daily.postClosureExpenses?.count) && (
                          <p role="status" className="rounded-lg bg-brand-goldPale px-3 py-2 text-brand-goldInk">
                            {daily.postClosureExpenses?.count} egreso(s) posteriores al cierre: {formatClp(daily.postClosureExpenses?.total ?? 0)}.
                            {' '}Incluidos en los movimientos del día. El cierre original se conserva sin cambios.
                          </p>
                        )}
                        <div className="flex justify-between">
                          <span className="text-brand-muted">Efectivo declarado</span>
                          <strong>{formatClp(daily.closure.efectivoDeclarado)}</strong>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-brand-muted">Diferencia</span>
                          <strong
                            className={
                              daily.closure.diferenciaEfectivo === 0
                                ? 'text-brand-mintInk'
                                : 'text-brand-coralInk'
                            }
                          >
                            {formatClp(daily.closure.diferenciaEfectivo)}
                          </strong>
                        </div>
                        <p className="pt-2 text-xs text-brand-muted">
                          Cerrada por {daily.closure.closer?.nombre ?? 'usuario eliminado'} ·{' '}
                          {formatDateTime(daily.closure.closedAt)}
                        </p>
                      </div>
                    ) : canCreate ? (
                      <button
                        type="button"
                        className="fin-pill fin-primary"
                        disabled={daily.totals.pendingTransferCount > 0}
                        onClick={openClosure}
                      >
                        <LockKeyhole className="h-4 w-4" aria-hidden="true" />
                        Cerrar caja del día
                      </button>
                    ) : null}
                  </div>
                </>
              )
            )}
            </div>
          </section>
          <section className="fin-ledger" aria-label="Ingresos y egresos manuales" aria-busy={movementsQuery.isFetching}>
              {movementsQuery.isPending ? (
                <div className="finance-empty">
                  <LoaderCircle className="animate-spin" aria-label="Cargando movimientos" />
                </div>
              ) : movementsQuery.isError ? (
                <div className="finance-alert" role="alert">
                  {getApiFieldErrors(movementsQuery.error).fecha ?? getApiErrorMessage(
                    movementsQuery.error,
                    'No se pudieron cargar los movimientos.',
                  )}
                  <button type="button" onClick={() => void movementsQuery.refetch()}>
                    Reintentar
                  </button>
                </div>
              ) : !visibleMovements?.length ? (
                <div className="finance-empty">
                  <Banknote aria-hidden="true" />
                  <p>
                    {movementsQuery.data?.length
                      ? 'No hay movimientos para estos filtros.'
                      : 'No hay movimientos manuales registrados para esta fecha.'}
                  </p>
                </div>
              ) : (
                <>
                  <table>
                    <thead>
                      <tr>
                        <th>Referencia</th><th>Concepto</th><th>Fecha</th><th>Estado</th>
                        <th>Monto</th><th><span className="sr-only">Acciones</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleMovements.map((movement) => (
                        <tr key={movement.id}>
                          <td>{movement.referencia || '—'}<small>{movement.creator?.nombre ?? 'Usuario eliminado'}</small></td>
                          <td>
                            {movement.descripcion}
                            <small>{categoryLabels[movement.categoria]}</small>
                            {movement.voidedAt && <small>Anulado: {movement.voidReason}</small>}
                          </td>
                          <td>{formatDateTime(movement.fecha)}</td>
                          <td>
                            <span className="fin-badge">
                              {movement.voidedAt ? 'Anulado' : movement.tipo === 'ingreso' ? 'Ingreso' : 'Egreso'}
                            </span>
                            <small>{methodLabels[movement.metodo]}</small>
                          </td>
                          <td className={movement.voidedAt ? 'line-through' : undefined}>
                            {movement.tipo === 'ingreso' ? '+' : '−'} {formatClp(movement.monto)}
                          </td>
                          <td>
                            {canVoid && !movement.voidedAt && daily && !daily.isClosed && !dailyQuery.isError && (
                              <button type="button" title="Anular movimiento" onClick={() => {
                                voidMovementMutation.reset();
                                setFormError('');
                                setVoidReason('');
                                setVoidTarget(movement);
                              }}>
                                Anular
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p role="status">{visibleMovements.length} {visibleMovements.length === 1 ? 'registro' : 'registros'}</p>
                </>
              )}
          </section>
        </div>
      )}
      {activeTab === 'analytics' && (
        <div id="finance-panel-analytics" role="tabpanel" aria-labelledby="finance-tab-analytics">
          <FinanceAnalyticsDashboard />
        </div>
      )}

      {showMovement && daily && (
        <FormDialog
          id="cash-movement-title"
          title="Registrar movimiento de caja"
          code={selectedDate}
          submitLabel="Registrar movimiento"
          dirty={JSON.stringify(movementForm) !== JSON.stringify(defaultMovementForm(selectedDate))}
          pending={createMovementMutation.isPending}
          onClose={() => setShowMovement(false)}
          onSubmit={(event) => {
            event.preventDefault();
            submitMovement();
          }}
          headerVariant="plain"
          scrollBody
          headerIcon={<ReceiptText aria-hidden="true" />}
          className="finance-form fin-pay-dialog fin-dialog-v38 fin-movement-dialog reference-form-dialog"
          submitDisabled={
            !canCreate ||
            dailyQuery.isError ||
            daily.isClosed ||
            Number(movementForm.monto) <= 0 ||
            movementForm.descripcion.trim().length < 2 ||
            !movementForm.fecha
          }
        >
          {formError && <p role="alert" className="finance-alert">{formError}</p>}
          {!canCreate && <p role="status">Tu permiso actual no permite guardar el movimiento. Conservamos los datos ingresados.</p>}
          <fieldset disabled={!canCreate || dailyQuery.isError || daily.isClosed} className="finance-form-fields finance-movement-fields min-w-0">
            <label className="mt-4 block text-sm font-semibold text-brand-ink">
              Descripción
              <input
                value={movementForm.descripcion}
                maxLength={255}
                onChange={(event) =>
                  setMovementForm((current) => ({ ...current, descripcion: event.target.value }))
                }
                className="mt-2 h-10 w-full rounded-lg border border-brand-line px-3 font-normal outline-none focus:border-brand-primary"
                placeholder="Ej. Compra de insumos"
              />
            </label>
            <label>
              Tipo de movimiento
              <select
                value={movementForm.tipo}
                onChange={(event) => {
                  const tipo = event.target.value as CashMovementType;
                  setMovementForm((current) => ({
                    ...current, tipo, categoria: tipo === 'ingreso' ? 'apertura_caja' : 'gasto_operativo',
                  }));
                }}
              >
                <option value="ingreso">Ingreso</option>
                <option value="egreso">Egreso</option>
              </select>
            </label>
            <label className="text-sm font-semibold text-brand-ink">
              Fecha y hora
              <input
                type="datetime-local"
                value={movementForm.fecha}
                max={`${todayIso()}T23:59`}
                onChange={(event) =>
                  setMovementForm((current) => ({ ...current, fecha: event.target.value }))
                }
                className="mt-2 h-10 w-full rounded-lg border border-brand-line px-3 font-normal outline-none focus:border-brand-primary"
              />
            </label>
            <label className="text-sm font-semibold text-brand-ink">
              Monto
              <CurrencyInput
                value={movementForm.monto}
                onChange={(value) => setMovementForm((current) => ({ ...current, monto: value }))}
                className="mt-2 h-10 w-full rounded-lg border border-brand-line px-3 font-normal outline-none focus:border-brand-primary"
                aria-label="Monto"
              />
            </label>
            <label className="text-sm font-semibold text-brand-ink">
              Categoría
              <select
                value={movementForm.categoria}
                onChange={(event) =>
                  setMovementForm((current) => ({
                    ...current,
                    categoria: event.target.value as CashMovementCategory,
                  }))
                }
                className="mt-2 h-10 w-full rounded-lg border border-brand-line px-3 font-normal outline-none focus:border-brand-primary"
              >
                {Object.entries(categoryLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm font-semibold text-brand-ink">
              Referencia opcional
              <input
                value={movementForm.referencia}
                maxLength={120}
                onChange={(event) =>
                  setMovementForm((current) => ({ ...current, referencia: event.target.value }))
                }
                className="mt-2 h-10 w-full rounded-lg border border-brand-line px-3 font-normal outline-none focus:border-brand-primary"
                placeholder="Documento o proveedor"
              />
            </label>
            <label className="text-sm font-semibold text-brand-ink">
              Método
              <select
                value={movementForm.metodo}
                onChange={(event) =>
                  setMovementForm((current) => ({
                    ...current,
                    metodo: event.target.value as PaymentMethod,
                  }))
                }
                className="mt-2 h-10 w-full rounded-lg border border-brand-line px-3 font-normal outline-none focus:border-brand-primary"
              >
                {Object.entries(methodLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {createMovementMutation.isError && (
              <p className="finance-alert" role="alert">
                {getApiErrorMessage(createMovementMutation.error)}
              </p>
            )}
          </fieldset>
        </FormDialog>
      )}
      {voidTarget && (
        <FormDialog
          id="void-movement-title"
          title="Anular movimiento"
          code={formatClp(voidTarget.monto)}
          context={voidTarget.descripcion}
          submitLabel="Confirmar anulación"
          dirty={voidReason !== ''}
          pending={voidMovementMutation.isPending}
          onClose={() => setVoidTarget(null)}
          onSubmit={(event) => {
            event.preventDefault();
            submitVoidMovement();
          }}
          headerVariant="plain"
          scrollBody
          headerIcon={<ReceiptText aria-hidden="true" />}
          className="finance-form fin-pay-dialog fin-dialog-v38 finance-form--destructive reference-form-dialog"
          submitDisabled={!canVoid || voidReason.trim().length < 2 || !daily || daily.isClosed || dailyQuery.isError || Boolean(voidTarget.voidedAt)}
        >
          {formError && <p role="alert" className="finance-alert">{formError}</p>}
          {!canVoid && <p role="status">Tu permiso actual no permite anular el movimiento. Conservamos el motivo ingresado.</p>}
          <fieldset disabled={!canVoid || dailyQuery.isError || !daily || daily.isClosed || Boolean(voidTarget.voidedAt)} className="finance-form-fields min-w-0">
            <p className="mt-2 text-sm leading-6 text-brand-muted">
              Se anulará {voidTarget.descripcion} por {formatClp(voidTarget.monto)}. El registro
              permanecerá visible para auditoría.
            </p>
            <label className="mt-4 block text-sm font-semibold text-brand-ink">
              Motivo de anulación
              <textarea
                value={voidReason}
                onChange={(event) => setVoidReason(event.target.value)}
                maxLength={500}
                rows={3}
                className="mt-2 w-full rounded-lg border border-brand-line px-3 py-2 font-normal outline-none focus:border-brand-primary"
              />
            </label>
            {voidMovementMutation.isError && (
              <p className="finance-alert" role="alert">
                {getApiErrorMessage(voidMovementMutation.error)}
              </p>
            )}
          </fieldset>
        </FormDialog>
      )}
      {review && (
        <FormDialog
          id="review-payment-title"
          title={
            review.decision === 'aprobar' ? 'Confirmar abono' : 'Rechazar abono'
          }
          code={review.payment.quotation?.codigo ?? 'COT #' + review.payment.quotationId}
          context={formatClp(review.payment.monto)}
          submitLabel={review.decision === 'aprobar' ? 'Confirmar pago' : 'Rechazar pago'}
          dirty={comment !== ''}
          pending={verifyMutation.isPending}
          onClose={() => setReview(null)}
          onSubmit={(event) => {
            event.preventDefault();
            submitReview();
          }}
          headerVariant="plain"
          scrollBody
          headerIcon={<ReceiptText aria-hidden="true" />}
          className={
            'finance-form fin-pay-dialog fin-dialog-v38 reference-form-dialog' +
            (review.decision === 'rechazar' ? ' finance-form--destructive' : '')
          }
          submitDisabled={!canReview || review.payment.estado !== 'por_verificar'}
        >
          {formError && <p role="alert" className="finance-alert">{formError}</p>}
          {!canReview && <p role="status">Tu permiso actual no permite revisar el pago. Conservamos el comentario ingresado.</p>}
          <fieldset disabled={!canReview || review.payment.estado !== 'por_verificar'} className="finance-form-fields min-w-0">
            <p className="mt-2 text-sm leading-6 text-brand-muted">
              {review.decision === 'aprobar'
                ? `Se sumarán ${formatClp(review.payment.monto)} al monto pagado de la cotización.`
                : 'El monto dejará de reservar saldo y no se sumará como pago.'}
            </p>
            <dl className="my-4 grid grid-cols-2 gap-3 border-y border-brand-line py-3 text-sm">
              <div className="min-w-0">
                <dt className="text-xs text-brand-muted">Método de pago</dt>
                <dd className="mt-1 break-words font-semibold text-brand-ink">
                  {methodLabels[review.payment.metodo as PaymentMethod] ?? 'No registrado'}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs text-brand-muted">Banco de procedencia</dt>
                <dd className="mt-1 break-words font-semibold text-brand-ink">
                  {review.payment.bancoOrigen || 'No registrado'}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs text-brand-muted">Número de transacción</dt>
                <dd className="mt-1 break-words font-semibold text-brand-ink">
                  {review.payment.numeroTransaccion || 'No registrado'}
                </dd>
              </div>
            </dl>
            <PaymentReceiptLink payment={review.payment} />
            <label className="mt-4 block text-sm font-semibold text-brand-ink">
              Comentario de revisión
              <textarea
                value={comment}
                onChange={(event) => setComment(event.target.value)}
                maxLength={1000}
                rows={3}
                className="mt-2 w-full rounded-lg border border-brand-line px-3 py-2 font-normal outline-none focus:border-brand-primary"
                placeholder="Referencia del pago, motivo del rechazo u observación"
              />
            </label>
            {verifyMutation.isError && (
              <p className="finance-alert" role="alert">
                {getApiErrorMessage(verifyMutation.error)}
              </p>
            )}
          </fieldset>
        </FormDialog>
      )}
      {showClosure && daily && (
        <FormDialog
          id="close-cash-title"
          title={'Cerrar caja del ' + selectedDate}
          code="Arqueo diario"
          context={formatClp(daily.totals.expectedCash) + ' de efectivo esperado'}
          submitLabel="Confirmar cierre"
          dirty={declaredCash !== String(daily.totals.expectedCash) || closureNotes !== ''}
          pending={closeDayMutation.isPending}
          onClose={() => setShowClosure(false)}
          onSubmit={(event) => {
            event.preventDefault();
            submitClosure();
          }}
          headerVariant="plain"
          scrollBody
          headerIcon={<ReceiptText aria-hidden="true" />}
          className="finance-form fin-pay-dialog fin-dialog-v38 reference-form-dialog"
          submitDisabled={
            !canCreate ||
            dailyQuery.isError ||
            daily.isClosed ||
            daily.totals.pendingTransferCount > 0 ||
            declaredCash === '' ||
            !Number.isFinite(Number(declaredCash)) ||
            Number(declaredCash) < 0
          }
        >
          {formError && <p role="alert" className="finance-alert">{formError}</p>}
          {!canCreate && <p role="status">Tu permiso actual no permite cerrar la caja. Conservamos el arqueo ingresado.</p>}
          <fieldset disabled={!canCreate || dailyQuery.isError || daily.isClosed || daily.totals.pendingTransferCount > 0} className="finance-form-fields min-w-0">
            <p className="mt-2 text-sm leading-6 text-brand-muted">
              Una vez cerrado el día no aceptará movimientos con esta fecha.
            </p>
            <label className="mt-4 block text-sm font-semibold text-brand-ink">
              Efectivo contado
              <CurrencyInput
                value={declaredCash}
                onChange={setDeclaredCash}
                className="mt-2 h-10 w-full rounded-lg border border-brand-line px-3 font-normal outline-none focus:border-brand-primary"
                aria-label="Efectivo contado"
              />
            </label>
            <div className="mt-3 flex items-center justify-between bg-brand-line/40 px-3 py-2 text-sm">
              <span className="text-brand-muted">Diferencia proyectada</span>
              <strong
                className={
                  Number(declaredCash) === daily.totals.expectedCash
                    ? 'text-brand-mintInk'
                    : 'text-brand-coralInk'
                }
              >
                {formatClp(Number(declaredCash || 0) - daily.totals.expectedCash)}
              </strong>
            </div>
            <label className="mt-4 block text-sm font-semibold text-brand-ink">
              Observaciones
              <textarea
                value={closureNotes}
                onChange={(event) => setClosureNotes(event.target.value)}
                maxLength={1000}
                rows={3}
                className="mt-2 w-full rounded-lg border border-brand-line px-3 py-2 font-normal outline-none focus:border-brand-primary"
                placeholder="Diferencias, depósitos o notas del arqueo"
              />
            </label>
            {closeDayMutation.isError && (
              <p className="finance-alert" role="alert">
                {getApiErrorMessage(closeDayMutation.error)}
              </p>
            )}
          </fieldset>
        </FormDialog>
      )}
    </div>
  );
};

export default FinancePage;
