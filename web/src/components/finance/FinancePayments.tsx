import { ListFilter } from 'lucide-react';
import { useSearchParams, Link } from 'react-router-dom';

import PaymentReceiptLink from './PaymentReceiptLink';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useFinancePayments } from '../../hooks/useFinance';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp, formatDateTime } from '../../lib/formatters';
import ListExportButtons from '../common/ListExportButtons';
import Pagination from '../common/Pagination';

import type { Payment } from '../../types/entities';
import type { PaymentMethod, PaymentQueryInput, PaymentStatus } from '@unithor/shared';
import type { ReactNode } from 'react';

const statusLabels = {
  confirmado: 'Confirmado',
  por_verificar: 'Por verificar',
  rechazado: 'Rechazado',
};
const methods: Record<string, string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia',
  tarjeta_debito: 'Tarjeta de débito',
  tarjeta_credito: 'Tarjeta de crédito',
  cheque: 'Cheque',
  otro: 'Otro',
};
const statuses = [
  { value: '', label: 'Todos' },
  { value: 'confirmado', label: 'Confirmados' },
  { value: 'por_verificar', label: 'Pendientes' },
  { value: 'rechazado', label: 'Rechazados' },
] as const;

export default function FinancePayments({
  canReview,
  onReview,
  search: searchControl,
}: {
  search?: ReactNode;
  canReview: boolean;
  onReview: (payment: Payment, decision: 'aprobar' | 'rechazar') => void;
}) {
  const [params, setParams] = useSearchParams();
  const rawStatus =
    params.get('paymentStatus') ?? (params.get('tab') === 'verifications' ? 'por_verificar' : '');
  const status =
    rawStatus === 'confirmado' || rawStatus === 'por_verificar' || rawStatus === 'rechazado'
      ? rawStatus
      : '';
  const method = Object.keys(methods).find((value) => value === params.get('paymentMethod')) as
    PaymentMethod | undefined;
  const search = params.get('paymentSearch') ?? '';
  const requestedPage = Number(params.get('paymentPage'));
  const page = Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const from = params.get('paymentFrom') ?? '';
  const to = params.get('paymentTo') ?? '';
  const validRange = !from || !to || from <= to;
  const queryParams: Partial<PaymentQueryInput> = {
    page,
    pageSize: 20,
    search: useDebouncedValue(search, 300) || undefined,
    estado: status || undefined,
    metodo: method,
    fechaDesde: from || undefined,
    fechaHasta: to || undefined,
  };
  const query = useFinancePayments(queryParams, validRange);
  const setFilter = (key: string, value: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.set('tab', 'payments');
        if (status && !next.has('paymentStatus') && key !== 'paymentStatus')
          next.set('paymentStatus', status);
        if (value) next.set(key, value);
        else next.delete(key);
        if (key !== 'paymentPage') next.delete('paymentPage');
        return next;
      },
      { replace: true },
    );
  const clear = () =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.set('tab', 'payments');
        [
          'paymentStatus',
          'paymentMethod',
          'paymentSearch',
          'paymentFrom',
          'paymentTo',
          'paymentPage',
        ].forEach((key) => next.delete(key));
        return next;
      },
      { replace: true },
    );

  return (
    <section className="fin-pay-list" aria-label="Listado de abonos">
      <div className="fin-pay-filters">
        {searchControl}
        <div className="fin-pay-options" role="group" aria-label="Filtrar abonos por estado">
          {statuses.map(({ value, label }) => (
            <button
              type="button"
              key={value}
              aria-pressed={status === value}
              onClick={() => setFilter('paymentStatus', value)}
            >
              {label}
            </button>
          ))}
        </div>
        <ListExportButtons
          target="payments"
          filters={queryParams}
          className="fin-pay-export"
          disabled={query.isPending || query.isError || !validRange}
        />
        <details className="fin-pay-more" open={Boolean(method || from || to) || undefined}>
          <summary title="Método y período">
            <ListFilter aria-hidden="true" />
            <span>Método y período</span>
          </summary>
          <div className="fin-pay-range">
            <label className="fin-pay-field">
              Método
              <select
                aria-label="Método de los abonos"
                value={method ?? ''}
                onChange={(event) => setFilter('paymentMethod', event.target.value)}
              >
                <option value="">Todos los métodos</option>
                {Object.entries(methods).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="fin-pay-field">
              Desde
              <input
                aria-label="Abonos desde"
                type="date"
                value={from}
                max={to || undefined}
                onChange={(event) => setFilter('paymentFrom', event.target.value)}
              />
            </label>
            <label className="fin-pay-field">
              Hasta
              <input
                aria-label="Abonos hasta"
                type="date"
                value={to}
                min={from || undefined}
                onChange={(event) => setFilter('paymentTo', event.target.value)}
              />
            </label>
          </div>
        </details>
        {(search || status || method || from || to) && (
          <button type="button" onClick={clear}>Limpiar filtros</button>
        )}
      </div>
      {!validRange && (
        <p role="alert" className="fin-pay-message">
          La fecha desde debe ser anterior o igual a la fecha hasta.
        </p>
      )}
      {query.isError && (
        <div className="fin-pay-message" role="alert">
          {getApiErrorMessage(query.error, 'No se pudieron cargar los abonos.')}
          <button type="button" onClick={() => void query.refetch()}>Reintentar</button>
        </div>
      )}
      {validRange && !query.isError && (
        <div className="fin-pay-box" aria-busy={query.isFetching}>
          <div className="fin-pay-scroll" role="region" aria-label="Tabla de abonos" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th scope="col">Referencia</th>
                  <th scope="col">Concepto</th>
                  <th scope="col">Fecha</th>
                  <th scope="col">Estado</th>
                  <th scope="col">Monto</th>
                  <th scope="col"><span className="sr-only">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {query.isPending && (
                  <tr><td colSpan={6}><p className="fin-pay-message" role="status">Cargando abonos…</p></td></tr>
                )}
                {query.data?.items.map((payment) => {
                  const state: PaymentStatus = payment.estado ?? 'confirmado';
                  return (
                    <tr key={payment.id}>
                      <td>
                        {payment.referencia || payment.numeroTransaccion || 'Sin referencia'}
                        {payment.bancoOrigen && (
                          <small>{payment.bancoOrigen} · {payment.numeroTransaccion ?? 'Sin N°'}</small>
                        )}
                      </td>
                      <td>
                        <Link to={'/quotations/' + payment.quotationId}>
                          {payment.quotation?.codigo ?? 'COT #' + payment.quotationId}
                        </Link>
                        {' · '}{payment.quotation?.client?.nombre ?? 'Sin cliente'}
                      </td>
                      <td>{formatDateTime(payment.fecha)}</td>
                      <td>
                        <span className="fin-pay-badge">{statusLabels[state]}</span>
                        <small>{payment.metodo ? (methods[payment.metodo] ?? payment.metodo) : 'Sin método'}</small>
                      </td>
                      <td className="fin-pay-money">{formatClp(payment.monto)}</td>
                      <td>
                        <div className="fin-pay-actions">
                          {state === 'por_verificar' && canReview && (
                            <>
                              <button
                                type="button"
                                aria-label="Aprobar"
                                title="Aprobar abono"
                                onClick={() => onReview(payment, 'aprobar')}
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                title="Rechazar abono"
                                onClick={() => onReview(payment, 'rechazar')}
                              >
                                Rechazar
                              </button>
                            </>
                          )}
                          <PaymentReceiptLink payment={payment} compact />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {query.data?.items.length === 0 && (
            <p className="fin-pay-message">No hay abonos para estos filtros</p>
          )}
          {query.data && (
            <div className="fin-pay-count">
              {query.data.totalPages > 1 || page > 1 ? (
                <Pagination
                  page={page}
                  totalPages={query.data.totalPages}
                  total={query.data.total}
                  onPageChange={(next) => setFilter('paymentPage', String(next))}
                />
              ) : (
                <span role="status">{query.data.total} {query.data.total === 1 ? 'registro' : 'registros'}</span>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
