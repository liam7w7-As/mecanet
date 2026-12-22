import { financialReportQuerySchema } from '@unithor/shared';
import { ArrowDownRight, ArrowUpRight, LoaderCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import {
  type FinancialAnalytics,
  useDownloadFinancialReport,
  useFinancialAnalytics,
} from '../../hooks/useFinance';
import { formatClp } from '../../lib/formatters';
import { hasUserPermission } from '../../lib/permissions';
import { PAYMENT_METHOD_LABELS } from '../../lib/purchase-labels';
import { useAuthStore } from '../../stores/auth.store';
import { notifyError } from '../../stores/toast.store';
import { QUOTATION_STATUS_LABELS } from '../quotations/QuotationStatusBadge';

import type { CashMovementCategory, FinancialReportFilters } from '@unithor/shared';

const todayIso = (): string => new Date().toISOString().slice(0, 10);

const initialFilters = (): FinancialReportFilters => {
  const today = todayIso();
  return {
    fechaDesde: `${today.slice(0, 8)}01`,
    fechaHasta: today,
    agruparPor: 'dia',
    comparar: true,
  };
};

const filterKeys: Array<keyof FinancialReportFilters> = [
  'fechaDesde',
  'fechaHasta',
  'agruparPor',
  'asesorId',
  'clientId',
  'estadoPago',
  'metodo',
  'catalogType',
  'movimientoTipo',
  'movimientoCategoria',
  'comparar',
];

const filtersFromUrl = (params: URLSearchParams): FinancialReportFilters => {
  const values = Object.fromEntries(
    filterKeys.flatMap((key) => {
      const value = params.get(`f_${key}`);
      return value === null ? [] : [[key, value]];
    }),
  );
  const parsed = financialReportQuerySchema.safeParse(values);
  return parsed.success ? parsed.data : initialFilters();
};

const humanize = (value: string): string =>
  value
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');

const percent = (value: number): string =>
  `${new Intl.NumberFormat('es-CL', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value)}%`;

interface ExecutiveMetricProps {
  label: string;
  value: string;
  detail: string;
  comparison?: number | null;
  inverseComparison?: boolean;
}

const ExecutiveMetric = ({
  label,
  value,
  detail,
  comparison,
  inverseComparison = false,
}: ExecutiveMetricProps) => {
  const change = comparison ?? 0;
  const Arrow = change >= 0 ? ArrowUpRight : ArrowDownRight;
  const favorable = inverseComparison ? change <= 0 : change >= 0;
  return (
    <article className="fa-metric">
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{detail}</small>
      {comparison === null ? (
        <small>Sin base comparable</small>
      ) : comparison !== undefined && (
        <small className={favorable ? 'fa-positive' : 'fa-negative'}>
          <Arrow size={14} aria-hidden="true" />
          {change > 0 ? '+' : ''}{percent(change)} vs. período anterior
        </small>
      )}
    </article>
  );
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

const AnalyticsSkeleton = () => (
  <div className="fa-metrics" role="status" aria-label="Cargando analítica financiera">
    {Array.from({ length: 8 }, (_, index) => (
      <div key={index} className="fa-metric animate-pulse" />
    ))}
  </div>
);

const EmptyRows = ({ label }: { label: string }) => <p className="fa-empty">{label}</p>;

const trendSeries = [
  ['grossSales', 'Ventas'],
  ['collected', 'Cobros'],
  ['expenses', 'Egresos'],
] as const;

const TrendChart = ({ trend }: Pick<FinancialAnalytics, 'trend'>) => {
  const maximum = useMemo(
    () => Math.max(1, ...trend.flatMap((point) => trendSeries.map(([key]) => point[key]))),
    [trend],
  );

  return (
    <section className="fa-box">
      <h3>Evolución del período</h3>
      {trend.length === 0 ? (
        <EmptyRows label="No hay actividad en este período." />
      ) : (
        <div className="fa-trend" role="region" aria-label="Evolución del período" tabIndex={0}>
          {trend.map((point) => (
            <div key={point.key} className="fa-trend-point">
              <div className="fa-period">
                <strong>{point.label}</strong>
                <span className={point.netCash >= 0 ? 'fa-positive' : 'fa-negative'}>
                  Neto {formatClp(point.netCash)}
                </span>
              </div>
              {trendSeries.map(([key, label]) => (
                <div key={key} className="fa-series">
                  <span>{label}</span>
                  <span className="fa-track" aria-hidden="true">
                    <span
                      className={`fa-fill fa-${key}`}
                      style={{ width: `${Math.max(0, point[key] / maximum) * 100}%` }}
                    />
                  </span>
                  <span className="fa-amount">{formatClp(point[key])}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

const PaymentBreakdown = ({ paymentMethods: methods }: Pick<FinancialAnalytics, 'paymentMethods'>) => (
  <section className="fa-box">
    <h3>Composición de cobros</h3>
    {methods.length === 0 ? (
      <EmptyRows label="No hay pagos confirmados." />
    ) : (
      methods.map((method) => (
        <div key={method.metodo} className="fa-payment">
          <div className="fa-line">
            <span>{method.metodo === 'sin_metodo' ? 'Sin método' : PAYMENT_METHOD_LABELS[method.metodo]}</span>
            <strong>{formatClp(method.amount)}</strong>
          </div>
          <div className="fa-track" aria-hidden="true">
            <div
              data-testid={`payment-share-${method.metodo}`}
              className="fa-fill"
              style={{ width: `${Math.min(100, Math.max(0, method.share))}%` }}
            />
          </div>
          <small>{method.count} operaciones · {percent(method.share)}</small>
        </div>
      ))
    )}
  </section>
);

const SalesRankings = ({ topSellers, topItems }: Pick<FinancialAnalytics, 'topSellers' | 'topItems'>) => (
  <div className="fa-pair">
    <section className="fa-box">
      <h3>Quién vendió más</h3>
      {topSellers.length === 0 ? (
        <EmptyRows label="No hay vendedores para este filtro." />
      ) : (
        <table className="fa-table" aria-label="Ventas por vendedor">
          <thead>
            <tr>
              <th scope="col">Vendedor</th>
              <th scope="col">COT</th>
              <th scope="col">Venta</th>
              <th scope="col">Cobrado</th>
            </tr>
          </thead>
          <tbody>
            {topSellers.slice(0, 8).map((seller, index) => (
              <tr key={seller.id ?? seller.nombre}>
                <td>
                  <span className="fa-rank">{index + 1}</span>
                  {seller.nombre}
                </td>
                <td data-label="COT">{seller.quotationCount}</td>
                <td data-label="Venta">{formatClp(seller.grossSales)}</td>
                <td data-label="Cobrado">{formatClp(seller.collected)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
    <section className="fa-box">
      <h3>Productos y servicios con mayor salida</h3>
      {topItems.length === 0 ? (
        <EmptyRows label="No hay ítems vendidos." />
      ) : (
        <table className="fa-table" aria-label="Productos y servicios">
          <thead>
            <tr>
              <th scope="col">Ítem</th>
              <th scope="col">Cantidad</th>
              <th scope="col">Venta</th>
            </tr>
          </thead>
          <tbody>
            {topItems.slice(0, 8).map((item) => (
              <tr key={`${item.catalogItemId ?? 'libre'}-${item.nombre}`}>
                <td>
                  {item.nombre}
                  <small>{item.codigo ?? humanize(item.tipo)}</small>
                </td>
                <td data-label="Cantidad">{item.quantity.toLocaleString('es-CL')}</td>
                <td data-label="Venta">{formatClp(item.revenue)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  </div>
);

const AccountBreakdown = ({
  topClients,
  quotationStatuses: statuses,
  movementCategories: categories,
}: Pick<FinancialAnalytics, 'topClients' | 'quotationStatuses' | 'movementCategories'>) => (
  <div className="fa-pair">
    <section className="fa-box">
      <h3>Clientes principales</h3>
      {topClients.length === 0 ? (
        <EmptyRows label="No hay clientes para este filtro." />
      ) : (
        topClients.slice(0, 8).map((client) => (
          <div key={client.id ?? client.nombre} className="fa-row">
            <div className="fa-line">
              <span>{client.nombre}</span>
              <strong>{formatClp(client.grossSales)}</strong>
            </div>
            <div className="fa-line">
              <small>{client.rut ?? 'Sin identificación'} · {client.quotationCount} COT</small>
              <small>Por cobrar <strong>{formatClp(client.receivable)}</strong></small>
            </div>
          </div>
        ))
      )}
    </section>
    <div className="fa-stack">
      <section className="fa-box">
        <h3>Estado de cotizaciones</h3>
        {statuses.length === 0 ? (
          <EmptyRows label="No hay cotizaciones para este filtro." />
        ) : (
          statuses.map((status) => (
            <div key={status.estado} className="fa-row fa-line">
              <span>{QUOTATION_STATUS_LABELS[status.estado]} ({status.count})</span>
              <strong>{formatClp(status.amount)}</strong>
            </div>
          ))
        )}
      </section>
      <section className="fa-box">
        <h3>Egresos e ingresos por categoría</h3>
        {categories.length === 0 ? (
          <EmptyRows label="No hay movimientos manuales." />
        ) : (
          categories.map((movement) => (
            <div key={`${movement.tipo}-${movement.categoria}`} className="fa-row fa-line">
              <span>
                {categoryLabels[movement.categoria]} ({movement.count})
                <small>{humanize(movement.tipo)}</small>
              </span>
              <strong className={movement.tipo === 'ingreso' ? 'fa-positive' : 'fa-negative'}>
                {formatClp(movement.amount)}
              </strong>
            </div>
          ))
        )}
      </section>
    </div>
  </div>
);

export const FinanceAnalyticsDashboard = () => {
  const [urlParams, setUrlParams] = useSearchParams();
  const [filters, setFilters] = useState<FinancialReportFilters>(() => filtersFromUrl(urlParams));
  const user = useAuthStore((state) => state.user);
  const canExport = Boolean(user && hasUserPermission(user, 'finanzas', 'export'));
  const validation = financialReportQuerySchema.safeParse(filters);
  const analyticsQuery = useFinancialAnalytics(filters, validation.success);
  const downloadMutation = useDownloadFinancialReport();
  const data = analyticsQuery.data;

  const setFilter = <Key extends keyof FinancialReportFilters>(
    key: Key,
    value: FinancialReportFilters[Key],
  ): void => {
    setFilters((current) => ({ ...current, [key]: value }));
    setUrlParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value === undefined || value === null || value === '') next.delete(`f_${key}`);
        else next.set(`f_${key}`, String(value));
        return next;
      },
      { replace: true },
    );
  };

  const resetFilters = (): void => {
    setFilters(initialFilters());
    setUrlParams(
      (current) => {
        const next = new URLSearchParams(current);
        filterKeys.forEach((key) => next.delete(`f_${key}`));
        return next;
      },
      { replace: true },
    );
  };

  const exportReport = (format: 'pdf' | 'excel'): void => {
    if (!canExport || !validation.success || downloadMutation.isPending) return;
    const previewWindow = format === 'pdf' ? window.open('about:blank', '_blank') : undefined;
    if (format === 'pdf' && !previewWindow) {
      notifyError('Permite abrir pestañas emergentes para visualizar el PDF.');
      return;
    }
    if (previewWindow) previewWindow.opener = null;
    downloadMutation.mutate({ format, filters, previewWindow });
  };

  return (
    <section className="fin-analysis" aria-labelledby="financial-analytics-title">
      <div className="fa-box fa-controls">
        <div className="fa-heading">
          <h2 id="financial-analytics-title">Rendimiento financiero y comercial</h2>
          {canExport && (
            <div className="fa-exports" aria-busy={downloadMutation.isPending}>
              {(['pdf', 'excel'] as const).map((format) => (
                <button
                  key={format}
                  type="button"
                  onClick={() => exportReport(format)}
                  disabled={!validation.success || downloadMutation.isPending}
                >
                  {downloadMutation.isPending && downloadMutation.variables?.format === format && (
                    <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
                  )}
                  {format === 'pdf' ? 'PDF ejecutivo' : 'Excel detallado'}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="fa-filters" role="group" aria-label="Filtros del análisis y reportes">
          <label>
            Desde
            <input
              aria-label="Fecha desde"
              type="date"
              value={filters.fechaDesde}
              max={filters.fechaHasta}
              onChange={(event) => setFilter('fechaDesde', event.target.value)}
            />
          </label>
          <label>
            Hasta
            <input
              aria-label="Fecha hasta"
              type="date"
              value={filters.fechaHasta}
              min={filters.fechaDesde}
              max={todayIso()}
              onChange={(event) => setFilter('fechaHasta', event.target.value)}
            />
          </label>
          <label>
            Vendedor
            <select
              aria-label="Filtrar por vendedor"
              value={filters.asesorId ?? ''}
              onChange={(event) =>
                setFilter('asesorId', event.target.value ? Number(event.target.value) : undefined)
              }
            >
              <option value="">Todos</option>
              {data?.filterOptions.advisors.map((advisor) => (
                <option key={advisor.id} value={advisor.id}>
                  {advisor.nombre}
                </option>
              ))}
            </select>
          </label>
          <label>
            Cliente
            <select
              aria-label="Filtrar por cliente"
              value={filters.clientId ?? ''}
              onChange={(event) =>
                setFilter('clientId', event.target.value ? Number(event.target.value) : undefined)
              }
            >
              <option value="">Todos</option>
              {data?.filterOptions.clients.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.nombre}
                  {client.rut ? ` · ${client.rut}` : ''}
                </option>
              ))}
            </select>
          </label>
          <label>
            Estado de pago
            <select
              aria-label="Filtrar por estado de pago"
              value={filters.estadoPago ?? ''}
              onChange={(event) =>
                setFilter(
                  'estadoPago',
                  (event.target.value || undefined) as FinancialReportFilters['estadoPago'],
                )
              }
            >
              <option value="">Todos</option>
              {Object.entries(QUOTATION_STATUS_LABELS).map(([status, label]) => (
                <option key={status} value={status}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Método de pago
            <select
              aria-label="Filtrar por método de pago"
              value={filters.metodo ?? ''}
              onChange={(event) =>
                setFilter(
                  'metodo',
                  (event.target.value || undefined) as FinancialReportFilters['metodo'],
                )
              }
            >
              <option value="">Todos</option>
              {Object.entries(PAYMENT_METHOD_LABELS).map(([method, label]) => (
                <option key={method} value={method}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Agrupar
            <select
              aria-label="Agrupar tendencia"
              value={filters.agruparPor}
              onChange={(event) =>
                setFilter('agruparPor', event.target.value as FinancialReportFilters['agruparPor'])
              }
            >
              <option value="dia">Por día</option>
              <option value="semana">Por semana</option>
              <option value="mes">Por mes</option>
            </select>
          </label>
          <label>
            Tipo de ítem
            <select
              aria-label="Filtrar por tipo de catálogo"
              value={filters.catalogType ?? ''}
              onChange={(event) =>
                setFilter(
                  'catalogType',
                  (event.target.value || undefined) as FinancialReportFilters['catalogType'],
                )
              }
            >
              <option value="">Todos</option>
              <option value="parte">Repuestos</option>
              <option value="estandar">Servicios estándar</option>
              <option value="especifico">Servicios específicos</option>
            </select>
          </label>
          <label>
            Tipo de movimiento
            <select
              aria-label="Filtrar por tipo de movimiento"
              value={filters.movimientoTipo ?? ''}
              onChange={(event) =>
                setFilter(
                  'movimientoTipo',
                  (event.target.value || undefined) as FinancialReportFilters['movimientoTipo'],
                )
              }
            >
              <option value="">Todos</option>
              <option value="ingreso">Ingreso</option>
              <option value="egreso">Egreso</option>
            </select>
          </label>
          <label>
            Categoría de caja
            <select
              aria-label="Filtrar por categoría de caja"
              value={filters.movimientoCategoria ?? ''}
              onChange={(event) =>
                setFilter(
                  'movimientoCategoria',
                  (event.target.value ||
                    undefined) as FinancialReportFilters['movimientoCategoria'],
                )
              }
            >
              <option value="">Todas</option>
              {Object.entries(categoryLabels).map(([category, label]) => (
                <option key={category} value={category}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="fa-compare">
            <input
              type="checkbox"
              checked={filters.comparar}
              onChange={(event) => setFilter('comparar', event.target.checked)}
            />
            Comparar período anterior
          </label>
          <button type="button" onClick={resetFilters}>Restablecer</button>
        </div>
        {!validation.success && (
          <p className="fa-error" role="alert">
            {!filters.fechaDesde || !filters.fechaHasta
              ? 'Selecciona ambas fechas para consultar el período.'
              : filters.fechaDesde > filters.fechaHasta
                ? 'La fecha inicial no puede ser posterior a la final.'
                : validation.error.issues[0]?.message}
          </p>
        )}
      </div>

      {analyticsQuery.isLoading && <AnalyticsSkeleton />}
      {analyticsQuery.isError && (
        <div className="fa-box fa-error fa-line" role="alert">
          No se pudo cargar el análisis financiero.
          <button type="button" onClick={() => void analyticsQuery.refetch()}>
            Reintentar
          </button>
        </div>
      )}

      {data && (
        <>
          <div className="fa-metrics">
            <ExecutiveMetric
              label="Ventas emitidas"
              value={formatClp(data.kpis.grossSales)}
              detail={`${data.kpis.quotationCount} cotizaciones en el período`}
              comparison={data.comparison?.grossSales.variationPercent}
            />
            <ExecutiveMetric
              label="Recaudación"
              value={formatClp(data.kpis.collected)}
              detail={`Tasa de cobro ${percent(data.kpis.collectionRate)}`}
              comparison={data.comparison?.collected.variationPercent}
            />
            <ExecutiveMetric
              label="Egresos"
              value={formatClp(data.kpis.expenses)}
              detail="Movimientos activos de caja"
              comparison={data.comparison?.expenses.variationPercent}
              inverseComparison
            />
            <ExecutiveMetric
              label="Flujo neto"
              value={formatClp(data.kpis.netCash)}
              detail={`Incluye ${formatClp(data.kpis.manualIncome)} en ingresos manuales`}
              comparison={data.comparison?.netCash.variationPercent}
            />
            <ExecutiveMetric
              label="Saldo por cobrar"
              value={formatClp(data.kpis.receivable)}
              detail="Cartera pendiente del período"
            />
            <ExecutiveMetric
              label="Ticket promedio"
              value={formatClp(data.kpis.averageTicket)}
              detail="Promedio por cotización emitida"
            />
            <ExecutiveMetric
              label="Conversión a OT"
              value={percent(data.kpis.conversionRate)}
              detail={`${data.kpis.workOrderConversionCount} cotizaciones convertidas`}
            />
            <ExecutiveMetric
              label="Cotizaciones pagadas"
              value={String(data.kpis.paidQuotationCount)}
              detail={`${data.kpis.quotationCount} emitidas en total`}
            />
          </div>
          <div className="fa-pair fa-charts">
            <TrendChart trend={data.trend} />
            <PaymentBreakdown paymentMethods={data.paymentMethods} />
          </div>
          <SalesRankings topSellers={data.topSellers} topItems={data.topItems} />
          <AccountBreakdown
            topClients={data.topClients}
            quotationStatuses={data.quotationStatuses}
            movementCategories={data.movementCategories}
          />
        </>
      )}
    </section>
  );
};

export default FinanceAnalyticsDashboard;
