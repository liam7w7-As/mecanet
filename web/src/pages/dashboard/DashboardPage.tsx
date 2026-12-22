import {
  AlertCircle,
  ArrowRight,
  Coins,
  Clock3,
  ClipboardCheck,
  FilePlus2,
  FileText,
  PackageX,
  PackageCheck,
  ReceiptText,
  UserPlus,
  Users,
  Wrench,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { Stagger, StaggerItem } from '../../components/animate-ui';
import StockAdjustmentModal from '../../components/catalog/StockAdjustmentModal';
import ClientFormModal from '../../components/clients/ClientFormModal';
import { useCompanyBranding } from '../../components/common/BrandingContext';
import BrandLogo from '../../components/common/BrandLogo';
import QuickVehicleSearch from '../../components/common/QuickVehicleSearch';
import KpiCard from '../../components/dashboard/DashboardKpi';
import OperationalInbox from '../../components/dashboard/OperationalInbox';
import WorkshopTeamSummary from '../../components/dashboard/WorkshopTeamSummary';
import { WORK_ORDER_STATUS_LABELS } from '../../components/work-orders/WorkOrderStatusBadge';
import { useDashboardSummary } from '../../hooks/useDashboard';
import { useWorkshopDailyReport } from '../../hooks/useWorkOrderLabor';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp, formatDate, toLocalDateInput } from '../../lib/formatters';
import { hasUserPermission } from '../../lib/permissions';
import { cn } from '../../lib/utils';
import { useAuthStore } from '../../stores/auth.store';

import type { DashboardSummary } from '@unithor/shared';

const DashboardSkeleton = () => (
  <div className="space-y-5" aria-label="Cargando resumen del dashboard">
    <div className="dashboard-metrics">
      {Array.from({ length: 6 }, (_, index) => <div key={index} className="dashboard-kpi animate-pulse"><div className="dashboard-kpi-icon bg-slate-100" /><div className="h-3 w-20 rounded bg-slate-100" /><div className="mt-2 h-7 w-24 rounded bg-slate-100" /><div className="mt-2 h-3 w-28 rounded bg-slate-100" /></div>)}
    </div>
    <div className="grid gap-5 xl:grid-cols-[3fr_2fr]"><div className="h-80 animate-pulse rounded-lg border border-brand-line bg-white" /><div className="h-80 animate-pulse rounded-lg border border-brand-line bg-white" /></div>
  </div>
);

const formatCurrentDate = (): string => {
  return new Intl.DateTimeFormat('es-CL', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());
};

export const DashboardPage = () => {
  const user = useAuthStore((state) => state.user);
  const dashboardQuery = useDashboardSummary(user);
  const isWorkshopChief = user?.role === 'jefe' && hasUserPermission(user, 'taller', 'read');
  const isWarehouse = user?.role === 'bodeguero';
  const isFinance = user?.role === 'finanzas';
  const isSeller = user?.role === 'vendedor';
  const canReadWorkshop = Boolean(user && hasUserPermission(user, 'taller', 'read'));
  const canReadCommercial = Boolean(user && hasUserPermission(user, 'comercial', 'read'));
  const canReadFinance = Boolean(user && hasUserPermission(user, 'finanzas', 'read'));
  const canReadWarehouse = Boolean(user && hasUserPermission(user, 'almacen', 'read'));
  const todayQuery = useWorkshopDailyReport(toLocalDateInput(new Date()), isWorkshopChief);
  const navigate = useNavigate();
  const [showClientForm, setShowClientForm] = useState(false);
  const [stockItem, setStockItem] = useState<DashboardSummary['lowStockItems'][number] | null>(null);
  const company = useCompanyBranding();
  const firstName = user?.nombre.trim().split(/\s+/)[0] ?? 'usuario';
  const canCreateWorkOrder = Boolean(user && hasUserPermission(user, 'taller', 'create'));
  const canCreateQuotation = Boolean(user && hasUserPermission(user, 'comercial', 'create'));
  const canCreateClient = Boolean(user && (hasUserPermission(user, 'comercial', 'create') || hasUserPermission(user, 'taller', 'create')));
  const canAdjustStock = Boolean(user && hasUserPermission(user, 'almacen', 'create'));
  const quickActionCount = Number(canCreateWorkOrder) + Number(canCreateQuotation) + Number(canCreateClient) + (isWarehouse ? Number(canReadWarehouse) * 2 : isFinance ? Number(canReadFinance) * 2 : 0);
  const summary = dashboardQuery.data;

  return (
    <div className="workspace-dashboard">
      <header className="dashboard-heading">
        <h1>
          <span className="dashboard-welcome">Bienvenido de vuelta, <strong>{company.razonSocial?.trim() || company.nombreComercial || firstName}</strong></span>
          <span className="dashboard-welcome-mobile">Bienvenido de vuelta, {firstName}</span>
        </h1>
        <BrandLogo className="dashboard-heading-logo" />
        <p className="dashboard-date">{formatCurrentDate()}</p>
      </header>

      <section className="dashboard-panel dashboard-shortcuts" aria-labelledby="quick-actions-title">
        <h2 id="quick-actions-title">Acciones rápidas</h2>
        <div className="dashboard-quick-actions" data-action-count={quickActionCount}>
          {isWarehouse && canReadWarehouse && <><Link to="/warehouses"><PackageX aria-hidden="true" />Almacenes</Link><Link to="/warehouses?tab=requests"><PackageCheck aria-hidden="true" />Despachos pendientes</Link></>}
          {isFinance && canReadFinance && <><Link to="/finance?tab=payments"><ReceiptText aria-hidden="true" />Revisar abonos</Link><Link to="/finance?tab=cash"><Coins aria-hidden="true" />Caja del día</Link></>}
          {canCreateWorkOrder && (
            <Link to="/work-orders/new" aria-label="Ingresar vehículo / Nueva OT">
              <Wrench className="h-4 w-4" aria-hidden="true" />
              Nueva OT
            </Link>
          )}
          {canCreateQuotation && (
            <Link to="/quotations/new" aria-label="Nueva cotización">
              <FilePlus2 className="h-4 w-4" aria-hidden="true" />
              Cotización
            </Link>
          )}
          {canCreateClient && (
            <button type="button" aria-label="Dar de alta cliente" onClick={() => setShowClientForm(true)}>
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              Cliente
            </button>
          )}
          <div className="dashboard-quick-search">
            <QuickVehicleSearch
              presentation="dashboard"
              placeholder="Patente, RUT o cliente"
              onSelectVehicle={(vehicle) => navigate(`/vehicles?search=${encodeURIComponent(vehicle.patente)}`)}
              onSelectClient={(client) => navigate(`/clients?search=${encodeURIComponent(client.rut ?? client.nombre)}`)}
            />
          </div>
        </div>
      </section>

      {dashboardQuery.isError && <div className="flex items-center justify-between gap-4 border border-brand-coral/30 bg-brand-coralPale p-4 text-sm text-brand-coralInk" role="alert"><span className="flex items-start gap-2"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{getApiErrorMessage(dashboardQuery.error, 'No fue posible cargar el resumen operativo')}</span><button type="button" className="shrink-0 font-semibold underline" onClick={() => void dashboardQuery.refetch()}>Reintentar</button></div>}

      {dashboardQuery.isPending ? <DashboardSkeleton /> : summary && (
        <>
          <Stagger className="dashboard-metrics" data-metric-count={isFinance || isWarehouse ? 3 : 6} aria-label="Indicadores principales">
            {isFinance ? <>
              <StaggerItem className="dashboard-kpi dashboard-kpi-green"><KpiCard title="Recaudación del mes" value={formatClp(summary.metrics.monthlyRevenue)} detail="Pagos registrados desde el día 1" icon={Coins} testId="monthly-revenue" to={canReadFinance && '/finance'} /></StaggerItem>
              <StaggerItem className="dashboard-kpi"><KpiCard title="Saldos por cobrar" value={formatClp(summary.metrics.pendingBalance)} detail={`${summary.metrics.pendingQuotations} cotización(es) pendientes`} icon={ReceiptText} testId="pending-balance" to={canReadCommercial && '/quotations'} /></StaggerItem>
              <StaggerItem className="dashboard-kpi dashboard-kpi-amber"><KpiCard title="Abonos por verificar" value={String(summary.operationalInbox.counts.paymentVerifications)} detail="Pagos pendientes de revisión" icon={ClipboardCheck} testId="finance-verifications" to={canReadFinance && '/finance?tab=payments'} /></StaggerItem>
            </> : isWarehouse ? <>
              <StaggerItem className="dashboard-kpi"><KpiCard title="Por despachar" value={String(summary.operationalInbox.counts.warehouseDeliveries)} detail="Solicitudes aprobadas por entregar" icon={PackageCheck} testId="warehouse-deliveries" to={canReadWarehouse && '/warehouses?tab=requests'} /></StaggerItem>
              <StaggerItem className="dashboard-kpi dashboard-kpi-amber"><KpiCard title="Esperando repuestos" value={String(summary.metrics.waitingForParts)} detail="Vehículos detenidos por piezas" icon={PackageX} testId="waiting-for-parts" to={canReadWorkshop && '/work-orders'} /></StaggerItem>
              <StaggerItem className={cn('dashboard-kpi', summary.lowStockCount > 0 ? 'dashboard-kpi-coral' : 'dashboard-kpi-green')}><KpiCard title="Alerta de stock" value={String(summary.lowStockCount)} detail="Repuestos entre 0 y 5 unidades" icon={PackageX} testId="low-stock-count" to={canReadWarehouse && '/warehouses'} /></StaggerItem>
            </> : <>
            <StaggerItem className="dashboard-kpi"><KpiCard title="OTs en taller" value={String(summary.metrics.activeWorkOrders)} detail={isSeller ? 'Órdenes disponibles según tu acceso' : 'Iniciadas o esperando repuesto'} icon={Wrench} testId="active-work-orders" to={canReadWorkshop && '/work-orders'} /></StaggerItem>
            <StaggerItem className="dashboard-kpi dashboard-kpi-amber"><KpiCard title="Esperando repuestos" value={String(summary.metrics.waitingForParts)} detail="Vehículos detenidos por piezas" icon={PackageX} testId="waiting-for-parts" to={canReadWorkshop && '/work-orders'} /></StaggerItem>
            {isWorkshopChief ? <>
              <StaggerItem className="dashboard-kpi"><KpiCard title="Solicitudes por aprobar" value={String(summary.operationalInbox.counts.approvals)} detail="Repuestos y revisiones del taller" icon={ClipboardCheck} testId="workshop-approvals" to={'/work-orders'} /></StaggerItem>
              <StaggerItem className="dashboard-kpi"><KpiCard title="Horas de hoy" value={todayQuery.data ? `${new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 }).format(todayQuery.data.totalHoras)} h` : '—'} detail={todayQuery.isError ? 'Actividad no disponible · reintenta abajo' : 'Tiempo registrado por el equipo'} icon={Clock3} testId="workshop-today-hours" to={'/work-orders/daily-report'} /></StaggerItem>
            </> : <>
              <StaggerItem className="dashboard-kpi dashboard-kpi-green"><KpiCard title="Recaudación del mes" value={formatClp(summary.metrics.monthlyRevenue)} detail={isSeller ? 'Cobros de las cotizaciones disponibles' : 'Pagos registrados desde el día 1'} icon={Coins} testId="monthly-revenue" to={canReadFinance && '/finance'} /></StaggerItem>
              <StaggerItem className="dashboard-kpi"><KpiCard title="Saldos por cobrar" value={formatClp(summary.metrics.pendingBalance)} detail={`${summary.metrics.pendingQuotations} cotización(es) pendientes`} icon={ReceiptText} testId="pending-balance" to={canReadCommercial && '/quotations'} /></StaggerItem>
            </>}
            <StaggerItem className={cn('dashboard-kpi', summary.lowStockCount > 0 ? 'dashboard-kpi-coral' : 'dashboard-kpi-green')}><KpiCard title="Alerta de stock" value={String(summary.lowStockCount)} detail="Repuestos entre 0 y 5 unidades" icon={PackageX} testId="low-stock-count" to={canReadWarehouse && '/warehouses'} /></StaggerItem>
            {isWorkshopChief ? <StaggerItem className="dashboard-kpi"><KpiCard title="Equipo en curso" value={todayQuery.data ? String(todayQuery.data.usuarios.filter((person) => person.enCurso).length) : '—'} detail="Personas con cronómetro activo" icon={Users} testId="workshop-running-team" to={'/work-orders/daily-report'} /></StaggerItem> : <StaggerItem className="dashboard-kpi"><KpiCard title="COT sin OT" value={String(summary.metrics.quotationsWithoutWorkOrder)} detail="Pendientes de convertir a orden" icon={FileText} testId="quotations-without-work-order" to={canReadCommercial && '/quotations'} /></StaggerItem>}
            </>}
          </Stagger>

          <OperationalInbox inbox={summary.operationalInbox} />

          <section className="dashboard-content-grid" aria-label="Resumen operativo">
            {canReadWorkshop ? <section className="dashboard-panel">
              <div className="dashboard-panel-heading">
                <h2>Últimos trabajos en taller</h2>
                <Link to="/work-orders">Ver todas <ArrowRight aria-hidden="true" /></Link>
              </div>
              {summary.recentWorkOrders.length === 0 && <p>Aún no hay órdenes de trabajo registradas.</p>}
              {summary.recentWorkOrders.map((order) => (
                <Link key={order.id} to={`/work-orders/${order.id}`} className="dashboard-entry" aria-label={`Ver ${order.codigo}`}>
                  <span>
                    <span>{order.vehicle?.patente ?? 'Sin vehículo'}</span> <ArrowRight aria-hidden="true" />
                    <small><span>{order.codigo}</span> · <span>{order.client?.nombre ?? 'Sin cliente'}</span></small>
                  </span>
                  <span>{WORK_ORDER_STATUS_LABELS[order.estado]}<small>{formatDate(order.fechaIngreso)}</small></span>
                </Link>
              ))}
            </section> : <div className="dashboard-panel"><h2>Gestión de cobros</h2><div className="dashboard-finance-links">{canReadFinance && <><Link to="/finance?tab=payments"><ClipboardCheck aria-hidden="true" /><span><strong>Verificación de abonos</strong><small>{summary.operationalInbox.counts.paymentVerifications} pendiente(s)</small></span><ArrowRight aria-hidden="true" /></Link><Link to="/finance?tab=cash"><Coins aria-hidden="true" /><span><strong>Caja del día</strong><small>Ingresos, egresos y cierre diario</small></span><ArrowRight aria-hidden="true" /></Link></>}{canReadCommercial && <><Link to="/quotations"><ReceiptText aria-hidden="true" /><span><strong>Cotizaciones y saldos</strong><small>{summary.metrics.pendingQuotations} con cobro pendiente</small></span><ArrowRight aria-hidden="true" /></Link><Link to={canReadFinance ? '/reports?section=finance' : '/reports?section=commercial'}><FileText aria-hidden="true" /><span><strong>{canReadFinance ? 'Reportes financieros' : 'Reportes comerciales'}</strong></span><ArrowRight aria-hidden="true" /></Link></>}</div></div>}

            {!isFinance && (
              <section className="dashboard-panel">
                <div className="dashboard-panel-heading">
                  <h2>Inventario crítico</h2>
                  {(canReadWorkshop || canReadCommercial || canReadWarehouse) && (
                    <Link to={canReadWorkshop || canReadCommercial ? '/catalog' : '/warehouses'} aria-label="Revisar inventario">Revisar <ArrowRight aria-hidden="true" /></Link>
                  )}
                </div>
                {summary.lowStockItems.length === 0 && <p>No hay repuestos con stock crítico.</p>}
                {summary.lowStockItems.map((item) => {
                  const description = <>
                    <span>{item.nombre} {canAdjustStock && <ArrowRight aria-hidden="true" />}<small>{item.codigo ?? 'Sin código'}</small></span>
                    <span>{item.stock} {item.stock === 1 ? 'unidad' : 'unidades'}</span>
                  </>;
                  return canAdjustStock
                    ? <button type="button" key={item.id} className="dashboard-entry" aria-label="Ajustar" title={`Ajustar stock de ${item.nombre}`} onClick={() => setStockItem(item)}>{description}</button>
                    : <div key={item.id} className="dashboard-entry">{description}</div>;
                })}
              </section>
            )}

            {isWorkshopChief ? <WorkshopTeamSummary report={todayQuery.data} pending={todayQuery.isPending} failed={todayQuery.isError} onRetry={() => void todayQuery.refetch()} /> : !isWarehouse && canReadCommercial && (
              <section className="dashboard-panel">
                <h2>COT sin OT</h2>
                {summary.unlinkedQuotations.length === 0 && <p>No hay cotizaciones pendientes de vincular.</p>}
                {summary.unlinkedQuotations.map((quote) => (
                  <Link key={quote.id} className="dashboard-entry" to={`/quotations/${quote.id}`}>
                    <span>{quote.client?.nombre ?? 'Sin cliente asignado'} <ArrowRight aria-hidden="true" /><small>{quote.codigo}</small></span>
                    <span>{formatClp(quote.total)}</span>
                  </Link>
                ))}
              </section>
            )}
          </section>
        </>
      )}

      {showClientForm && <ClientFormModal onClose={() => setShowClientForm(false)} />}
      {stockItem && <StockAdjustmentModal item={stockItem} onClose={() => setStockItem(null)} />}
    </div>
  );
};

export default DashboardPage;
