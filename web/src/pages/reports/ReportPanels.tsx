import {
  CATALOG_TYPES,
  commercialReportQuerySchema,
  financialReportQuerySchema,
  getQuotationGrossTotal,
  PAYMENT_METHODS,
  QUOTATION_STATUS,
  STOCK_MOVEMENT_TYPES,
  WORK_ORDER_STATUS,
  WORK_ORDER_STATUS_LABELS,
} from '@unithor/shared';
import { LoaderCircle } from 'lucide-react';
import { Link } from 'react-router-dom';

import { useFinancialAnalytics } from '../../hooks/useFinance';
import { useQuotations } from '../../hooks/useQuotations';
import { useReportDownload, useReportPreview } from '../../hooks/useReports';
import { useRoles } from '../../hooks/useUsers';
import { useMechanics, useWorkOrders } from '../../hooks/useWorkOrders';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp, formatDate, formatDateTime } from '../../lib/formatters';

import type { AdminUser } from '../../hooks/useUsers';
import type { CatalogItem, Client, StockBalance, StockMovement, Vehicle, Warehouse } from '../../types/entities';
import type {
  CatalogType,
  FinancialReportFilters,
  PaymentMethod,
  QuotationStatus,
  StockMovementType,
  WorkOrderStatus,
} from '@unithor/shared';

export interface ReportPanelProps {
  from: string;
  to: string;
  search: string;
  searchValue: string;
  setSearch: (value: string) => void;
  params: URLSearchParams;
  setFilter: (key: string, value: string) => void;
}

interface ReportSample<T> { items: T[]; total: number }
interface InventoryPreview extends ReportSample<StockMovement> {
  warehouses: Array<Pick<Warehouse, 'id' | 'codigo' | 'nombre' | 'activo'>>;
  balances: ReportSample<Pick<StockBalance, 'warehouseId' | 'catalogItemId' | 'codigo' | 'nombre' | 'cantidad'> & { warehouseCodigo: string; warehouseNombre: string }>;
}

const isValidRange = (from: string, to: string): boolean => commercialReportQuerySchema.safeParse({ fechaDesde: from, fechaHasta: to }).success;

const label = (value: string): string =>
  value === 'en_progreso'
    ? WORK_ORDER_STATUS_LABELS.en_progreso
    : value.replaceAll('_', ' ').replace(/^./, (letter) => letter.toUpperCase());

const DateFilters = ({
  from,
  to,
  setFilter,
}: Pick<ReportPanelProps, 'from' | 'to' | 'setFilter'>) => (
  <>
    <label className="text-xs font-semibold text-brand-muted">
      Desde
      <input
        type="date"
        aria-label="Fecha desde"
        value={from}
        max={to}
        onChange={(event) => setFilter('from', event.target.value)}
        className="mt-1 h-10 w-full rounded-md border border-brand-line px-3 text-sm text-brand-ink"
      />
    </label>
    <label className="text-xs font-semibold text-brand-muted">
      Hasta
      <input
        type="date"
        aria-label="Fecha hasta"
        value={to}
        min={from}
        onChange={(event) => setFilter('to', event.target.value)}
        className="mt-1 h-10 w-full rounded-md border border-brand-line px-3 text-sm text-brand-ink"
      />
    </label>
  </>
);

const SearchFilter = ({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) => (
  <label className="report-filter-search">
    Buscar
    <input
      aria-label="Buscar"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      className="h-10 w-full rounded-md border border-brand-line pl-9 pr-3 text-sm text-brand-ink"
    />
  </label>
);

const PanelHeader = ({
  title,
  controls,
  canExport,
  disabled,
  report,
  onOpenPdf,
  onDownloadExcel,
}: {
  title: string;
  controls?: React.ReactNode;
  canExport: boolean;
  disabled: boolean;
  report: ReturnType<typeof useReportDownload>;
  onOpenPdf: () => void;
  onDownloadExcel: () => void;
}) => {
  const pending = report.isPending ? report.variables?.format : undefined;
  return (
    <div className="report-panel-heading">
      <h2>{title}</h2>
      {controls}
      {canExport && (
        <div className="report-export-actions">
          <button
            type="button"
            className="secondary-button"
            aria-busy={pending === 'pdf'}
            disabled={disabled || report.isPending}
            onClick={onOpenPdf}
          >
            {pending === 'pdf' && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {pending === 'pdf' ? 'Generando PDF…' : 'Abrir PDF'}
          </button>
          <button
            type="button"
            className="primary-button"
            aria-busy={pending === 'excel'}
            disabled={disabled || report.isPending}
            onClick={onDownloadExcel}
          >
            {pending === 'excel' && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {pending === 'excel' ? 'Generando Excel…' : 'Excel'}
          </button>
        </div>
      )}
    </div>
  );
};

const ReportTable = ({ children }: { children: React.ReactNode }) => (
  <div className="report-scroll">
    <table>{children}</table>
  </div>
);

const Empty = () => (
  <p className="py-8 text-center text-sm text-brand-muted">
    Sin registros para los filtros seleccionados.
  </p>
);
const QueryError = ({ error }: { error: unknown }) => (
  <p role="alert" className="rounded-md bg-brand-coralPale px-4 py-3 text-sm text-brand-coralInk">
    {getApiErrorMessage(error, 'No se pudieron cargar los datos.')}
  </p>
);

const SummaryAmount = ({ value }: { value: number }) => {
  const amount = formatClp(value);
  // Ajusta solo los importes que no caben a 20 px en el ancho útil del indicador.
  const fontSize = `clamp(12px, calc(100cqi / ${amount.length * 0.58}), 20px)`;
  return <span style={{ fontSize }}>{amount}</span>;
};

export const FinanceReportPanel = ({
  from,
  to,
  params,
  setFilter,
  canExport,
}: ReportPanelProps & { canExport: boolean }) => {
  const rawGrouping = params.get('financeGrouping');
  const agruparPor: FinancialReportFilters['agruparPor'] =
    rawGrouping === 'semana' || rawGrouping === 'mes' ? rawGrouping : 'dia';
  const rawStatus = params.get('financeStatus');
  const estadoPago = QUOTATION_STATUS.find((status) => status === rawStatus) as
    QuotationStatus | undefined;
  const rawMethod = params.get('financeMethod');
  const metodo = PAYMENT_METHODS.find((method) => method === rawMethod) as
    PaymentMethod | undefined;
  const asesorId = Number(params.get('financeAdvisor')) || undefined;
  const clientId = Number(params.get('financeClient')) || undefined;
  const comparar = params.get('financeCompare') !== 'false';
  const filters: FinancialReportFilters = {
    fechaDesde: from,
    fechaHasta: to,
    agruparPor,
    asesorId,
    clientId,
    estadoPago,
    metodo,
    comparar,
  };
  const rangeValidation = financialReportQuerySchema.safeParse(filters);
  const validRange = rangeValidation.success;
  const analytics = useFinancialAnalytics(filters, validRange);
  const report = useReportDownload();
  const data = analytics.data;

  return (
    <section className="report-area" aria-label="Reporte financiero">
      <PanelHeader
        title="Informe financiero ejecutivo"
        controls={
          <div className="report-finance-options">
            <label>
              Agrupar
              <select
                aria-label="Agrupar finanzas"
                value={agruparPor}
                onChange={(event) => setFilter('financeGrouping', event.target.value)}
              >
                <option value="dia">Por día</option>
                <option value="semana">Por semana</option>
                <option value="mes">Por mes</option>
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                checked={comparar}
                onChange={(event) => setFilter('financeCompare', String(event.target.checked))}
              />
              Comparar período
            </label>
          </div>
        }
        canExport={canExport}
        report={report}
        disabled={!validRange}
        onOpenPdf={() => report.openPdf('finance', filters)}
        onDownloadExcel={() => report.downloadExcel('finance', filters)}
      />
      <div className="report-filters">
        <DateFilters from={from} to={to} setFilter={setFilter} />
        <label className="text-xs font-semibold text-brand-muted">
          Vendedor
          <select
            aria-label="Vendedor financiero"
            value={asesorId ?? ''}
            onChange={(event) => setFilter('financeAdvisor', event.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-brand-line bg-white px-3 text-sm text-brand-ink"
          >
            <option value="">Todos</option>
            {data?.filterOptions.advisors.map((advisor) => (
              <option key={advisor.id} value={advisor.id}>
                {advisor.nombre}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-brand-muted">
          Cliente
          <select
            aria-label="Cliente financiero"
            value={clientId ?? ''}
            onChange={(event) => setFilter('financeClient', event.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-brand-line bg-white px-3 text-sm text-brand-ink"
          >
            <option value="">Todos</option>
            {data?.filterOptions.clients.map((client) => (
              <option key={client.id} value={client.id}>
                {client.nombre}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-brand-muted">
          Estado de pago
          <select
            aria-label="Estado financiero"
            value={estadoPago ?? ''}
            onChange={(event) => setFilter('financeStatus', event.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-brand-line bg-white px-3 text-sm text-brand-ink"
          >
            <option value="">Todos</option>
            {QUOTATION_STATUS.map((status) => (
              <option key={status} value={status}>
                {label(status)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-brand-muted">
          Método de pago
          <select
            aria-label="Método financiero"
            value={metodo ?? ''}
            onChange={(event) => setFilter('financeMethod', event.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-brand-line bg-white px-3 text-sm text-brand-ink"
          >
            <option value="">Todos</option>
            {PAYMENT_METHODS.map((method) => (
              <option key={method} value={method}>
                {label(method)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!validRange && (
        <p role="alert" className="text-sm text-brand-coralInk">
          {from > to ? 'La fecha desde debe ser anterior o igual a la fecha hasta.' : !rangeValidation.success && rangeValidation.error.issues[0]?.message}
        </p>
      )}
      {(analytics.isError || report.isError) && (
        <QueryError error={analytics.error ?? report.error} />
      )}
      {validRange &&
        (analytics.isPending ? (
          <div
            role="status"
            className="h-52 animate-pulse rounded-lg bg-brand-line/40"
            aria-label="Cargando reporte financiero"
          />
        ) : (
          data && (
            <>
              <div className="report-summary-panel">
                <table role="table">
                  <thead
                    role="rowgroup"
                    className="bg-brand-primaryInk text-xs uppercase text-white"
                  >
                    <tr role="row">
                      <th role="columnheader" className="px-4 py-3">
                        Ventas
                      </th>
                      <th role="columnheader" className="px-4 py-3">
                        Recaudado
                      </th>
                      <th role="columnheader" className="px-4 py-3">
                        Egresos
                      </th>
                      <th role="columnheader" className="px-4 py-3">
                        Flujo neto
                      </th>
                      <th role="columnheader" className="px-4 py-3">
                        Por cobrar
                      </th>
                      <th role="columnheader" className="px-4 py-3">
                        Ticket promedio
                      </th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    <tr role="row" className="font-bold text-brand-primaryInk">
                      <td role="cell" data-label="Ventas" className="px-4 py-3">
                        <SummaryAmount value={data.kpis.grossSales} />
                      </td>
                      <td role="cell" data-label="Recaudado" className="px-4 py-3">
                        <SummaryAmount value={data.kpis.collected} />
                      </td>
                      <td role="cell" data-label="Egresos" className="px-4 py-3">
                        <SummaryAmount value={data.kpis.expenses} />
                      </td>
                      <td role="cell" data-label="Flujo neto" className="px-4 py-3">
                        <SummaryAmount value={data.kpis.netCash} />
                      </td>
                      <td role="cell" data-label="Por cobrar" className="px-4 py-3">
                        <SummaryAmount value={data.kpis.receivable} />
                      </td>
                      <td role="cell" data-label="Ticket promedio" className="px-4 py-3">
                        <SummaryAmount value={data.kpis.averageTicket} />
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div className="report-preview-grid">
                <div className="report-table-panel">
                  <div className="border-b border-brand-line px-4 py-3">
                    <h3 className="font-bold text-brand-primaryInk">Vista previa por vendedor</h3>
                  </div>
                  <ReportTable>
                    <thead
                      role="rowgroup"
                      className="bg-brand-line/40 text-xs uppercase text-brand-muted"
                    >
                      <tr role="row">
                        <th role="columnheader" className="px-4 py-2.5">
                          Vendedor
                        </th>
                        <th role="columnheader" className="px-3 py-2.5 text-right">
                          COT
                        </th>
                        <th role="columnheader" className="px-4 py-2.5 text-right">
                          Venta
                        </th>
                        <th role="columnheader" className="px-4 py-2.5 text-right">
                          Cobrado
                        </th>
                      </tr>
                    </thead>
                    <tbody role="rowgroup" className="divide-y divide-brand-line">
                      {data.topSellers.slice(0, 8).map((seller) => (
                        <tr role="row" key={seller.id ?? seller.nombre}>
                          <td
                            role="cell"
                            data-label="Vendedor"
                            className="px-4 py-2.5 font-semibold"
                          >
                            {seller.nombre}
                          </td>
                          <td role="cell" data-label="COT" className="px-3 py-2.5 text-right">
                            {seller.quotationCount}
                          </td>
                          <td role="cell" data-label="Venta" className="px-4 py-2.5 text-right">
                            {formatClp(seller.grossSales)}
                          </td>
                          <td role="cell" data-label="Cobrado" className="px-4 py-2.5 text-right">
                            {formatClp(seller.collected)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </ReportTable>
                  {data.topSellers.length === 0 && <Empty />}
                </div>
                <div className="report-table-panel">
                  <div className="border-b border-brand-line px-4 py-3">
                    <h3 className="font-bold text-brand-primaryInk">
                      Vista previa de productos y servicios
                    </h3>
                  </div>
                  <ReportTable>
                    <thead
                      role="rowgroup"
                      className="bg-brand-line/40 text-xs uppercase text-brand-muted"
                    >
                      <tr role="row">
                        <th role="columnheader" className="px-4 py-2.5">
                          Ítem
                        </th>
                        <th role="columnheader" className="px-3 py-2.5">
                          Tipo
                        </th>
                        <th role="columnheader" className="px-3 py-2.5 text-right">
                          Cantidad
                        </th>
                        <th role="columnheader" className="px-4 py-2.5 text-right">
                          Venta neta
                        </th>
                      </tr>
                    </thead>
                    <tbody role="rowgroup" className="divide-y divide-brand-line">
                      {data.topItems.slice(0, 8).map((item) => (
                        <tr role="row" key={`${item.catalogItemId ?? 'libre'}-${item.nombre}`}>
                          <td role="cell" data-label="Ítem" className="px-4 py-2.5 font-semibold">
                            {item.nombre}
                          </td>
                          <td role="cell" data-label="Tipo" className="px-3 py-2.5">
                            {label(item.tipo)}
                          </td>
                          <td role="cell" data-label="Cantidad" className="px-3 py-2.5 text-right">
                            {item.quantity.toLocaleString('es-CL')}
                          </td>
                          <td role="cell" data-label="Venta neta" className="px-4 py-2.5 text-right">
                            {formatClp(item.revenue)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </ReportTable>
                  {data.topItems.length === 0 && <Empty />}
                </div>
              </div>
            </>
          )
        ))}
    </section>
  );
};

export const CommercialReportPanel = ({
  from,
  to,
  search,
  searchValue,
  setSearch,
  params,
  setFilter,
  canExport,
}: ReportPanelProps & { canExport: boolean }) => {
  const rawStatus = params.get('quotationStatus');
  const estadoPago = QUOTATION_STATUS.find((status) => status === rawStatus) as
    QuotationStatus | undefined;
  const rawLinked = params.get('quotationLinked');
  const workOrderLinked = rawLinked === 'true' ? true : rawLinked === 'false' ? false : undefined;
  const validRange = isValidRange(from, to);
  const filters = { fechaDesde: from, fechaHasta: to, estadoPago, workOrderLinked, search };
  const query = useQuotations({ page: 1, pageSize: 8, ...filters }, validRange);
  const report = useReportDownload();

  return (
    <section className="report-area" aria-label="Reporte comercial">
      <PanelHeader
        title="Reporte comercial de cotizaciones"
        canExport={canExport}
        report={report}
        disabled={!validRange || searchValue !== search}
        onOpenPdf={() => report.openPdf('commercial', filters)}
        onDownloadExcel={() => report.downloadExcel('commercial', filters)}
      />
      <div className="report-filters">
        <SearchFilter
          value={searchValue}
          onChange={setSearch}
          placeholder="COT, nota o referencia"
        />
        <DateFilters from={from} to={to} setFilter={setFilter} />
        <label className="text-xs font-semibold text-brand-muted">
          Estado de pago
          <select
            aria-label="Estado de pago"
            value={estadoPago ?? ''}
            onChange={(event) => setFilter('quotationStatus', event.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-brand-line bg-white px-3 text-sm text-brand-ink"
          >
            <option value="">Todos</option>
            {QUOTATION_STATUS.map((status) => (
              <option key={status} value={status}>
                {label(status)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-brand-muted">
          Orden de trabajo
          <select
            aria-label="Vínculo con OT"
            value={rawLinked ?? ''}
            onChange={(event) => setFilter('quotationLinked', event.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-brand-line bg-white px-3 text-sm text-brand-ink"
          >
            <option value="">Todas</option>
            <option value="true">Con OT</option>
            <option value="false">Sin OT</option>
          </select>
        </label>
      </div>
      {!validRange && (
        <p role="alert" className="text-sm text-brand-coralInk">
          La fecha desde debe ser anterior o igual a la fecha hasta.
        </p>
      )}
      {(query.isError || report.isError) && <QueryError error={query.error ?? report.error} />}
      {validRange &&
        (query.isPending ? (
          <div
            role="status"
            className="h-44 animate-pulse bg-brand-line/40"
            aria-label="Cargando cotizaciones"
          />
        ) : (
          <>
            <div className="report-table-panel">
              <h3>Vista previa · {query.data?.total ?? 0} cotizaciones en el período</h3>
              <ReportTable>
                <thead
                  role="rowgroup"
                  className="border-b border-brand-line text-xs uppercase text-brand-muted"
                >
                  <tr role="row">
                    <th role="columnheader" className="py-3 pr-4">
                      COT
                    </th>
                    <th role="columnheader" className="py-3 pr-4">
                      Cliente
                    </th>
                    <th role="columnheader" className="py-3 pr-4">
                      Estado
                    </th>
                    <th role="columnheader" className="py-3 pr-4">
                      Emisión
                    </th>
                    <th role="columnheader" className="py-3 text-right">
                      Total
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {query.data?.items.map((item) => (
                    <tr
                      role="row"
                      key={item.id}
                      className="border-b border-brand-line last:border-0"
                    >
                      <td role="cell" data-label="COT" className="py-3 pr-4">
                        <Link
                          to={`/quotations/${item.id}`}
                          className="font-mono font-semibold text-brand-primaryInk hover:underline"
                        >
                          {item.codigo}
                        </Link>
                      </td>
                      <td role="cell" data-label="Cliente" className="py-3 pr-4">
                        {item.client?.nombre ?? 'Sin cliente'}
                      </td>
                      <td role="cell" data-label="Estado" className="py-3 pr-4">
                        {label(item.estadoPago)}
                      </td>
                      <td role="cell" data-label="Emisión" className="py-3 pr-4">
                        {formatDate(item.createdAt)}
                      </td>
                      <td role="cell" data-label="Total" className="py-3 text-right font-semibold">
                        {formatClp(getQuotationGrossTotal(Number(item.total)))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </ReportTable>
              {query.data?.items.length === 0 && <Empty />}
            </div>
          </>
        ))}
    </section>
  );
};

export const WorkshopReportPanel = ({
  from,
  to,
  search,
  searchValue,
  setSearch,
  params,
  setFilter,
  canExport,
}: ReportPanelProps & { canExport: boolean }) => {
  const rawStatus = params.get('workStatus');
  const estado = WORK_ORDER_STATUS.find((status) => status === rawStatus) as
    WorkOrderStatus | undefined;
  const mechanicId = Number(params.get('mechanicId')) || undefined;
  const validRange = isValidRange(from, to);
  const filters = {
    fechaDesde: from,
    fechaHasta: to,
    estado,
    mechanicId,
    search: search || undefined,
  };
  const query = useWorkOrders({ page: 1, pageSize: 8, ...filters }, validRange);
  const mechanics = useMechanics();
  const report = useReportDownload();

  return (
    <section className="report-area" aria-label="Reporte de taller">
      <PanelHeader
        title="Reporte de taller y progreso de OT"
        canExport={canExport}
        report={report}
        disabled={!validRange || searchValue !== search}
        onOpenPdf={() => report.openPdf('workshop', filters)}
        onDownloadExcel={() => report.downloadExcel('workshop', filters)}
      />
      <div className="report-filters">
        <SearchFilter
          value={searchValue}
          onChange={setSearch}
          placeholder="OT, cliente o patente"
        />
        <DateFilters from={from} to={to} setFilter={setFilter} />
        <label className="text-xs font-semibold text-brand-muted">
          Estado
          <select
            aria-label="Estado de OT"
            value={estado ?? ''}
            onChange={(event) => setFilter('workStatus', event.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-brand-line bg-white px-3 text-sm text-brand-ink"
          >
            <option value="">Todos</option>
            {WORK_ORDER_STATUS.map((status) => (
              <option key={status} value={status}>
                {label(status)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-brand-muted">
          Mecánico
          <select
            aria-label="Mecánico"
            value={mechanicId ?? ''}
            onChange={(event) => setFilter('mechanicId', event.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-brand-line bg-white px-3 text-sm text-brand-ink"
          >
            <option value="">Todos</option>
            {mechanics.data?.map((mechanic) => (
              <option key={mechanic.id} value={mechanic.id}>
                {mechanic.nombre}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!validRange && (
        <p role="alert" className="text-sm text-brand-coralInk">
          La fecha desde debe ser anterior o igual a la fecha hasta.
        </p>
      )}
      {(query.isError || mechanics.isError || report.isError) && (
        <QueryError error={query.error ?? mechanics.error ?? report.error} />
      )}
      {validRange &&
        (query.isPending ? (
          <div
            role="status"
            className="h-44 animate-pulse bg-brand-line/40"
            aria-label="Cargando órdenes"
          />
        ) : (
          <>
            <div className="report-table-panel">
              <h3>Vista previa · {query.data?.total ?? 0} órdenes en el período</h3>
              <ReportTable>
                <thead
                  role="rowgroup"
                  className="border-b border-brand-line text-xs uppercase text-brand-muted"
                >
                  <tr role="row">
                    <th role="columnheader" className="py-3 pr-4">
                      OT
                    </th>
                    <th role="columnheader" className="py-3 pr-4">
                      Vehículo
                    </th>
                    <th role="columnheader" className="py-3 pr-4">
                      Cliente
                    </th>
                    <th role="columnheader" className="py-3 pr-4">
                      Estado
                    </th>
                    <th role="columnheader" className="py-3">
                      Ingreso
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {query.data?.items.map((item) => (
                    <tr
                      role="row"
                      key={item.id}
                      className="border-b border-brand-line last:border-0"
                    >
                      <td role="cell" data-label="OT" className="py-3 pr-4">
                        <Link
                          to={`/work-orders/${item.id}`}
                          className="font-mono font-semibold text-brand-primaryInk hover:underline"
                        >
                          {item.codigo}
                        </Link>
                      </td>
                      <td role="cell" data-label="Vehículo" className="py-3 pr-4">
                        {item.vehicle?.patente ?? 'Sin vehículo'}
                      </td>
                      <td role="cell" data-label="Cliente" className="py-3 pr-4">
                        {item.client?.nombre ?? 'Sin cliente'}
                      </td>
                      <td role="cell" data-label="Estado" className="py-3 pr-4">
                        {label(item.estado)}
                      </td>
                      <td role="cell" data-label="Ingreso" className="py-3">
                        {formatDate(item.fechaIngreso)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </ReportTable>
              {query.data?.items.length === 0 && <Empty />}
            </div>
          </>
        ))}
    </section>
  );
};

export const InventoryReportPanel = ({
  from,
  to,
  search,
  searchValue,
  setSearch,
  params,
  setFilter,
  canExport,
}: ReportPanelProps & { canExport: boolean }) => {
  const rawType = params.get('movementType');
  const tipo = STOCK_MOVEMENT_TYPES.find((value) => value === rawType) as
    StockMovementType | undefined;
  const warehouseId = Number(params.get('warehouseId')) || undefined;
  const rawStock = params.get('stock');
  const stock =
    rawStock === 'con_stock' || rawStock === 'sin_stock' || rawStock === 'critico'
      ? rawStock
      : undefined;
  const validRange = isValidRange(from, to);
  const filters = { fechaDesde: from, fechaHasta: to, tipo, warehouseId, stock, search };
  const movements = useReportPreview<InventoryPreview>('inventory', filters, validRange);
  const report = useReportDownload();

  return (
    <section className="report-area" aria-label="Reporte de almacenes">
      <PanelHeader
        title="Reporte de almacenes, stock y transferencias"
        canExport={canExport}
        report={report}
        disabled={!validRange || searchValue !== search}
        onOpenPdf={() => report.openPdf('inventory', filters)}
        onDownloadExcel={() => report.downloadExcel('inventory', filters)}
      />
      <div className="report-filters">
        <SearchFilter
          value={searchValue}
          onChange={setSearch}
          placeholder="Repuesto, código o referencia"
        />
        <DateFilters from={from} to={to} setFilter={setFilter} />
        <label className="text-xs font-semibold text-brand-muted">
          Movimiento
          <select
            aria-label="Tipo de movimiento"
            value={tipo ?? ''}
            onChange={(event) => setFilter('movementType', event.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-brand-line bg-white px-3 text-sm text-brand-ink"
          >
            <option value="">Todos</option>
            {STOCK_MOVEMENT_TYPES.map((value) => (
              <option key={value} value={value}>
                {label(value)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-brand-muted">
          Almacén
          <select
            aria-label="Almacén"
            value={warehouseId ?? ''}
            onChange={(event) => setFilter('warehouseId', event.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-brand-line bg-white px-3 text-sm text-brand-ink"
          >
            <option value="">Todos</option>
            {movements.data?.warehouses?.map((item) => (
              <option key={item.id} value={item.id}>
                {item.codigo} · {item.nombre}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-brand-muted">
          Stock
          <select
            aria-label="Estado de stock"
            value={stock ?? ''}
            onChange={(event) => setFilter('stock', event.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-brand-line bg-white px-3 text-sm text-brand-ink"
          >
            <option value="">Todos</option>
            <option value="con_stock">Con stock</option>
            <option value="sin_stock">Sin stock</option>
            <option value="critico">Crítico</option>
          </select>
        </label>
      </div>
      {!validRange && (
        <p role="alert" className="text-sm text-brand-coralInk">
          La fecha desde debe ser anterior o igual a la fecha hasta.
        </p>
      )}
      {(movements.isError || report.isError) && (
        <QueryError error={movements.error ?? report.error} />
      )}
      {validRange &&
        (movements.isPending ? (
          <div
            role="status"
            className="h-44 animate-pulse bg-brand-line/40"
            aria-label="Cargando movimientos"
          />
        ) : (
          <>
            <section className="report-table-panel" aria-label="Vista previa de existencias">
              <h3 className="border-b border-brand-line px-4 py-3 font-bold text-brand-primaryInk">Existencias actuales · {movements.data?.balances?.total ?? 0}</h3>
              <ReportTable>
                <thead className="border-b border-brand-line text-xs uppercase text-brand-muted"><tr><th className="px-4 py-3">Almacén</th><th className="px-4 py-3">Repuesto</th><th className="px-4 py-3">Código</th><th className="px-4 py-3 text-right">Unidades</th></tr></thead>
                <tbody>{movements.data?.balances?.items.map((item) => <tr key={`${item.warehouseId}:${item.catalogItemId}`} className="border-b border-brand-line last:border-0"><td className="px-4 py-3" data-label="Almacén">{item.warehouseNombre}</td><td className="px-4 py-3" data-label="Repuesto">{item.nombre}</td><td className="px-4 py-3 font-mono" data-label="Código">{item.codigo ?? '—'}</td><td className="px-4 py-3 text-right font-semibold" data-label="Unidades">{item.cantidad.toLocaleString('es-CL')}</td></tr>)}</tbody>
              </ReportTable>
              {!movements.data?.balances?.items.length && <Empty />}
            </section>
            <div className="report-table-panel">
              <h3>Vista previa · {movements.data?.total ?? 0} movimientos en el período</h3>
              <ReportTable>
                <thead
                  role="rowgroup"
                  className="border-b border-brand-line text-xs uppercase text-brand-muted"
                >
                  <tr role="row">
                    <th role="columnheader" className="py-3 pr-4">
                      Fecha
                    </th>
                    <th role="columnheader" className="py-3 pr-4">
                      Repuesto
                    </th>
                    <th role="columnheader" className="py-3 pr-4">
                      Almacén
                    </th>
                    <th role="columnheader" className="py-3 pr-4">
                      Tipo
                    </th>
                    <th role="columnheader" className="py-3 text-right">
                      Unidades
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {movements.data?.items.map((item) => (
                    <tr
                      role="row"
                      key={item.id}
                      className="border-b border-brand-line last:border-0"
                    >
                      <td role="cell" data-label="Fecha" className="py-3 pr-4">
                        {formatDateTime(item.fecha)}
                      </td>
                      <td role="cell" data-label="Repuesto" className="py-3 pr-4">
                        {item.nombre}
                      </td>
                      <td role="cell" data-label="Almacén" className="py-3 pr-4">
                        {item.warehouseCodigo}
                      </td>
                      <td role="cell" data-label="Tipo" className="py-3 pr-4">
                        {label(item.tipo)}
                      </td>
                      <td
                        role="cell"
                        data-label="Unidades"
                        className="py-3 text-right font-semibold"
                      >
                        {item.cantidad}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </ReportTable>
              {movements.data?.items.length === 0 && <Empty />}
            </div>
          </>
        ))}
    </section>
  );
};

export const CatalogReportPanel = ({
  from,
  to,
  search,
  searchValue,
  setSearch,
  params,
  setFilter,
  canExport,
}: ReportPanelProps & { canExport: boolean }) => {
  const rawType = params.get('catalogType');
  const tipo = CATALOG_TYPES.find((value) => value === rawType) as CatalogType | undefined;
  const rawStock = params.get('catalogStock');
  const stock =
    rawStock === 'con_stock' || rawStock === 'sin_stock' || rawStock === 'critico'
      ? rawStock
      : undefined;
  const validRange = isValidRange(from, to);
  const filters = { fechaDesde: from, fechaHasta: to, tipo, stock, search };
  const items = useReportPreview<ReportSample<CatalogItem>>('catalog', filters, validRange);
  const report = useReportDownload();

  return (
    <section className="report-area" aria-label="Reporte de catálogo">
      <PanelHeader
        title="Reporte de catálogo, servicios y repuestos"
        canExport={canExport}
        report={report}
        disabled={!validRange || searchValue !== search}
        onOpenPdf={() => report.openPdf('catalog', filters)}
        onDownloadExcel={() => report.downloadExcel('catalog', filters)}
      />
      <div className="report-filters">
        <SearchFilter
          value={searchValue}
          onChange={setSearch}
          placeholder="Servicio, repuesto o código"
        />
        <DateFilters from={from} to={to} setFilter={setFilter} />
        <label className="text-xs font-semibold text-brand-muted">
          Tipo
          <select
            aria-label="Tipo de catálogo"
            value={tipo ?? ''}
            onChange={(event) => setFilter('catalogType', event.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-brand-line bg-white px-3 text-sm text-brand-ink"
          >
            <option value="">Todos</option>
            {CATALOG_TYPES.map((value) => (
              <option key={value} value={value}>
                {label(value)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-brand-muted">
          Stock
          <select
            aria-label="Stock de catálogo"
            value={stock ?? ''}
            onChange={(event) => setFilter('catalogStock', event.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-brand-line bg-white px-3 text-sm text-brand-ink"
          >
            <option value="">Todos</option>
            <option value="con_stock">Con stock</option>
            <option value="sin_stock">Sin stock</option>
            <option value="critico">Crítico</option>
          </select>
        </label>
      </div>
      {!validRange && (
        <p role="alert" className="text-sm text-brand-coralInk">
          La fecha desde debe ser anterior o igual a la fecha hasta.
        </p>
      )}
      {(items.isError || report.isError) && <QueryError error={items.error ?? report.error} />}
      {validRange &&
        (items.isPending ? (
          <div
            role="status"
            className="h-44 animate-pulse bg-brand-line/40"
            aria-label="Cargando catálogo"
          />
        ) : (
          <>
            <div className="report-table-panel">
              <h3>Vista previa · {items.data?.total ?? 0} ítems filtrados</h3>
              <ReportTable>
                <thead
                  role="rowgroup"
                  className="border-b border-brand-line text-xs uppercase text-brand-muted"
                >
                  <tr role="row">
                    <th role="columnheader" className="py-3 pr-4">
                      Código
                    </th>
                    <th role="columnheader" className="py-3 pr-4">
                      Nombre
                    </th>
                    <th role="columnheader" className="py-3 pr-4">
                      Tipo
                    </th>
                    <th role="columnheader" className="py-3 text-right">
                      Precio
                    </th>
                    <th role="columnheader" className="py-3 text-right">
                      Stock
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {items.data?.items.map((item) => (
                    <tr
                      role="row"
                      key={item.id}
                      className="border-b border-brand-line last:border-0"
                    >
                      <td
                        role="cell"
                        data-label="Código"
                        className="py-3 pr-4 font-mono font-semibold"
                      >
                        {item.codigo ?? '-'}
                      </td>
                      <td
                        role="cell"
                        data-label="Nombre"
                        className="py-3 pr-4 font-semibold text-brand-primaryInk"
                      >
                        {item.nombre}
                      </td>
                      <td role="cell" data-label="Tipo" className="py-3 pr-4">
                        {label(item.tipo)}
                      </td>
                      <td role="cell" data-label="Precio" className="py-3 text-right">
                        {formatClp(item.precio)}
                      </td>
                      <td role="cell" data-label="Stock" className="py-3 text-right font-semibold">
                        {item.tipo === 'parte' ? item.stock : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </ReportTable>
              {items.data?.items.length === 0 && <Empty />}
            </div>
          </>
        ))}
    </section>
  );
};

export const FleetReportPanel = ({
  from,
  to,
  search,
  searchValue,
  setSearch,
  params,
  setFilter,
  canExport,
}: ReportPanelProps & { canExport: boolean }) => {
  const type = params.get('clientType');
  const clientType = type === 'cliente' || type === 'empresa' ? type : undefined;
  const rawScope = params.get('fleetScope');
  const scope = rawScope === 'clients' || rawScope === 'vehicles' ? rawScope : 'all';
  const onlyWithHistory = params.get('onlyWithHistory') === 'true' ? true : undefined;
  const validRange = isValidRange(from, to);
  const filters = {
    fechaDesde: from,
    fechaHasta: to,
    scope,
    clientType,
    onlyWithHistory,
    search: search || undefined,
  };
  const preview = useReportPreview<{ clients: ReportSample<Client>; vehicles: ReportSample<Vehicle> }>('fleet', filters, validRange);
  const clients = { ...preview, data: preview.data?.clients };
  const vehicles = { ...preview, data: preview.data?.vehicles };
  const report = useReportDownload();

  return (
    <section className="report-area" aria-label="Reporte de clientes y vehículos">
      <PanelHeader
        title="Reporte de clientes, vehículos e historial"
        canExport={canExport}
        report={report}
        disabled={!validRange || searchValue !== search}
        onOpenPdf={() => report.openPdf('fleet', filters)}
        onDownloadExcel={() => report.downloadExcel('fleet', filters)}
      />
      <div className="report-filters">
        <SearchFilter
          value={searchValue}
          onChange={setSearch}
          placeholder="Cliente, RUT o patente"
        />
        <DateFilters from={from} to={to} setFilter={setFilter} />
        <label className="text-xs font-semibold text-brand-muted">
          Contenido del reporte
          <select
            aria-label="Contenido del reporte"
            value={scope}
            onChange={(event) => setFilter('fleetScope', event.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-brand-line bg-white px-3 text-sm text-brand-ink"
          >
            <option value="all">Clientes y vehículos</option>
            <option value="clients">Solo clientes</option>
            <option value="vehicles">Solo vehículos</option>
          </select>
        </label>
        <label className="text-xs font-semibold text-brand-muted">
          Tipo de cliente
          <select
            aria-label="Tipo de cliente"
            value={clientType ?? ''}
            onChange={(event) => setFilter('clientType', event.target.value)}
            disabled={scope === 'vehicles'}
            className="mt-1 h-10 w-full rounded-md border border-brand-line bg-white px-3 text-sm text-brand-ink disabled:bg-brand-line/50"
          >
            <option value="">Todos</option>
            <option value="cliente">Persona</option>
            <option value="empresa">Empresa</option>
          </select>
        </label>
        <label className="text-xs font-semibold text-brand-muted">
          Historial
          <select
            aria-label="Historial vinculado"
            value={onlyWithHistory ? 'true' : ''}
            onChange={(event) => setFilter('onlyWithHistory', event.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-brand-line bg-white px-3 text-sm text-brand-ink"
          >
            <option value="">Todos los registros</option>
            <option value="true">Solo con OT/COT</option>
          </select>
        </label>
      </div>
      {!validRange && (
        <p role="alert" className="text-sm text-brand-coralInk">
          La fecha desde debe ser anterior o igual a la fecha hasta.
        </p>
      )}
      {(clients.isError || vehicles.isError || report.isError) && (
        <QueryError error={clients.error ?? vehicles.error ?? report.error} />
      )}
      {validRange && <div className={`report-fleet-grid grid gap-4 ${scope === 'all' ? 'xl:grid-cols-2' : ''}`}>
        {scope !== 'vehicles' && (
          <div className="report-table-panel">
            <div className="flex items-center justify-between border-b border-brand-line px-4 py-3">
              <h3 className="font-bold text-brand-primaryInk">
                Vista previa de clientes · {clients.data?.total ?? 0}
              </h3>
            </div>
            {clients.isPending ? (
              <p role="status" className="py-8 text-center text-brand-muted">
                Cargando...
              </p>
            ) : (
              <>
                <ReportTable>
                  <thead
                    role="rowgroup"
                    className="bg-brand-line/40 text-xs uppercase text-brand-muted"
                  >
                    <tr role="row">
                      <th role="columnheader" className="px-4 py-2.5">
                        Cliente
                      </th>
                      <th role="columnheader" className="px-3 py-2.5">
                        RUT
                      </th>
                      <th role="columnheader" className="px-3 py-2.5">
                        Tipo
                      </th>
                      <th role="columnheader" className="px-3 py-2.5">
                        Contacto
                      </th>
                      <th role="columnheader" className="px-4 py-2.5 text-right">
                        Vehículos
                      </th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup" className="divide-y divide-brand-line">
                    {clients.data?.items.map((item) => (
                      <tr role="row" key={item.id}>
                        <td
                          role="cell"
                          data-label="Cliente"
                          className="px-4 py-2.5 font-semibold text-brand-primaryInk"
                        >
                          {item.nombre}
                        </td>
                        <td role="cell" data-label="RUT" className="px-3 py-2.5">
                          {item.rut ?? '-'}
                        </td>
                        <td role="cell" data-label="Tipo" className="px-3 py-2.5">
                          {item.tipo === 'empresa' ? 'Empresa' : 'Persona'}
                        </td>
                        <td role="cell" data-label="Contacto" className="px-3 py-2.5">
                          {item.telefono ?? item.email ?? '-'}
                        </td>
                        <td role="cell" data-label="Vehículos" className="px-4 py-2.5 text-right">
                          {item.vehiclesCount ?? item.vehicles?.length ?? 0}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </ReportTable>
                {clients.data?.items.length === 0 && <Empty />}
              </>
            )}
          </div>
        )}
        {scope !== 'clients' && (
          <div className="report-table-panel">
            <div className="flex items-center justify-between border-b border-brand-line px-4 py-3">
              <h3 className="font-bold text-brand-primaryInk">
                Vista previa de vehículos · {vehicles.data?.total ?? 0}
              </h3>
            </div>
            {vehicles.isPending ? (
              <p role="status" className="py-8 text-center text-brand-muted">
                Cargando...
              </p>
            ) : (
              <>
                <ReportTable>
                  <thead
                    role="rowgroup"
                    className="bg-brand-line/40 text-xs uppercase text-brand-muted"
                  >
                    <tr role="row">
                      <th role="columnheader" className="px-4 py-2.5">
                        Patente
                      </th>
                      <th role="columnheader" className="px-3 py-2.5">
                        Vehículo
                      </th>
                      <th role="columnheader" className="px-3 py-2.5">
                        Año
                      </th>
                      <th role="columnheader" className="px-3 py-2.5">
                        Dueño
                      </th>
                      <th role="columnheader" className="px-4 py-2.5 text-right">
                        Kilometraje
                      </th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup" className="divide-y divide-brand-line">
                    {vehicles.data?.items.map((item) => (
                      <tr role="row" key={item.id}>
                        <td
                          role="cell"
                          data-label="Patente"
                          className="px-4 py-2.5 font-mono font-bold text-brand-primaryInk"
                        >
                          {item.patente}
                        </td>
                        <td role="cell" data-label="Vehículo" className="px-3 py-2.5">
                          {[item.marca, item.modelo].filter(Boolean).join(' ') || '-'}
                        </td>
                        <td role="cell" data-label="Año" className="px-3 py-2.5">
                          {item.ano ?? '-'}
                        </td>
                        <td role="cell" data-label="Dueño" className="px-3 py-2.5">
                          {item.client?.nombre ?? 'Sin dueño'}
                        </td>
                        <td role="cell" data-label="Kilometraje" className="px-4 py-2.5 text-right">
                          {item.kilometraje?.toLocaleString('es-CL') ?? '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </ReportTable>
                {vehicles.data?.items.length === 0 && <Empty />}
              </>
            )}
          </div>
        )}
      </div>}
    </section>
  );
};

export const AdministrationReportPanel = ({
  from,
  to,
  search,
  searchValue,
  setSearch,
  params,
  setFilter,
  canExport,
}: ReportPanelProps & { canExport: boolean }) => {
  const roles = useRoles();
  const roleId = Number(params.get('roleId')) || undefined;
  const status = params.get('active');
  const activo = status === 'true' ? true : status === 'false' ? false : undefined;
  const includeDeleted = params.get('includeDeleted') === 'true';
  const validRange = isValidRange(from, to);
  const filters = {
    fechaDesde: from,
    fechaHasta: to,
    search: search || undefined,
    roleId,
    activo,
    includeDeleted,
  };
  const users = useReportPreview<{ data: Array<AdminUser & { deletedAt?: string | null }>; meta: { total: number } }>('administration', filters, validRange);
  const report = useReportDownload();

  return (
    <section className="report-area" aria-label="Reporte de cuentas">
      <PanelHeader
        title="Cuentas, roles y accesos"
        canExport={canExport}
        report={report}
        disabled={!validRange || searchValue !== search}
        onOpenPdf={() => report.openPdf('administration', filters)}
        onDownloadExcel={() => report.downloadExcel('administration', filters)}
      />
      <div className="report-filters">
        <SearchFilter
          value={searchValue}
          onChange={setSearch}
          placeholder="Nombre, usuario o correo"
        />
        <DateFilters from={from} to={to} setFilter={setFilter} />
        <label className="text-xs font-semibold text-brand-muted">
          Rol
          <select
            aria-label="Rol"
            value={roleId ?? ''}
            onChange={(event) => setFilter('roleId', event.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-brand-line bg-white px-3 text-sm text-brand-ink"
          >
            <option value="">Todos</option>
            {roles.data?.map((role) => (
              <option key={role.id} value={role.id}>
                {label(role.nombre)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-brand-muted">
          Acceso
          <select
            aria-label="Acceso"
            value={status ?? ''}
            onChange={(event) => setFilter('active', event.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-brand-line bg-white px-3 text-sm text-brand-ink"
          >
            <option value="">Todos</option>
            <option value="true">Activos</option>
            <option value="false">Inactivos</option>
          </select>
        </label>
        <label className="text-xs font-semibold text-brand-muted">
          Eliminados
          <select
            aria-label="Cuentas eliminadas"
            value={includeDeleted ? 'true' : ''}
            onChange={(event) => setFilter('includeDeleted', event.target.value)}
            className="mt-1 h-10 w-full rounded-md border border-brand-line bg-white px-3 text-sm text-brand-ink"
          >
            <option value="">Ocultar</option>
            <option value="true">Incluir</option>
          </select>
        </label>
      </div>
      {!validRange && (
        <p role="alert" className="text-sm text-brand-coralInk">
          La fecha desde debe ser anterior o igual a la fecha hasta.
        </p>
      )}
      {(users.isError || roles.isError || report.isError) && (
        <QueryError error={users.error ?? roles.error ?? report.error} />
      )}
      {validRange && (users.isPending ? (
        <div
          role="status"
          className="h-44 animate-pulse bg-brand-line/40"
          aria-label="Cargando cuentas"
        />
      ) : (
        <>
          <div className="report-table-panel">
            <h3>Vista previa · {users.data?.meta.total ?? 0} cuentas</h3>
            <ReportTable>
              <thead
                role="rowgroup"
                className="border-b border-brand-line text-xs uppercase text-brand-muted"
              >
                <tr role="row">
                  <th role="columnheader" className="py-3 pr-4">
                    Nombre
                  </th>
                  <th role="columnheader" className="py-3 pr-4">
                    Usuario
                  </th>
                  <th role="columnheader" className="py-3 pr-4">
                    Rol
                  </th>
                  <th role="columnheader" className="py-3">
                    Estado
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {users.data?.data.map((item) => (
                  <tr role="row" key={item.id} className="border-b border-brand-line last:border-0">
                    <td role="cell" data-label="Nombre" className="py-3 pr-4 font-semibold">
                      {item.nombre}
                    </td>
                    <td role="cell" data-label="Usuario" className="py-3 pr-4">
                      {item.username}
                    </td>
                    <td role="cell" data-label="Rol" className="py-3 pr-4">
                      {label(item.role.nombre)}
                    </td>
                    <td role="cell" data-label="Estado" className="py-3">
                      {item.deletedAt ? 'Eliminado' : item.activo ? 'Activo' : 'Inactivo'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </ReportTable>
            {users.data?.data.length === 0 && <Empty />}
          </div>
        </>
      ))}
    </section>
  );
};
