import { useIsMutating } from '@tanstack/react-query';
import { UNIT_MEASURE_LABELS } from '@unithor/shared';
import {
  AlertCircle,
  ArrowUpRight,
  Building2,
  CalendarClock,
  Car,
  ClipboardCheck,
  Download,
  BadgeDollarSign,
  FileText,
  Gauge,
  ListChecks,
  LoaderCircle,
  PackageSearch,
  Phone,
  UserCog,
  UserRound,
  Wrench,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';

import WorkOrderMechanicPanel from './WorkOrderMechanicPanel';
import WorkOrderReceptionInspectionModal from './WorkOrderReceptionInspectionModal';
import WorkOrderStatusBadge from './WorkOrderStatusBadge';
import { useManagedWorkOrder } from '../../hooks/useManagedWorkOrder';
import { useModalOverlay } from '../../hooks/useModalOverlay';
import { useSalesAccessRecord } from '../../hooks/useSalesAccessRecord';
import { useDownloadWorkOrderReceptionPdf } from '../../hooks/useWorkOrders';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp, formatDate, formatDateTime } from '../../lib/formatters';
import { hasUserPermission } from '../../lib/permissions';
import { getWorkOrderAssigneeLabel } from '../../lib/work-order-assignees';
import { getWorkOrderPricing, getWorkOrderTotal } from '../../lib/work-order-pricing';
import {
  PROGRESS_TIER_STYLES,
  getElapsedInfo,
  getWorkOrderProgress,
} from '../../lib/work-order-progress';
import { useAuthStore } from '../../stores/auth.store';
import CustomerEmailPanel from '../common/CustomerEmailPanel';
import ModalHeader from '../common/ModalHeader';
import { QUOTATION_STATUS_LABELS } from '../quotations/QuotationStatusBadge';

import type { WorkOrder } from '../../types/entities';
import type { CatalogType, ItemOperationalStatus } from '@unithor/shared';

const TYPE_LABELS: Record<CatalogType, string> = {
  parte: 'Repuestos',
  estandar: 'Estándar',
  especifico: 'Específicos',
};

const TYPE_ORDER: CatalogType[] = ['parte', 'estandar', 'especifico'];

const STATUS_LABELS: Record<ItemOperationalStatus, string> = {
  pendiente: 'Pendiente',
  en_proceso: 'En proceso',
  completado: 'Completado',
  omitido: 'Omitido',
};

const ENTRY_TYPE_LABELS: Record<string, string> = {
  primera: 'Primera visita',
  garantia: 'Garantía',
  reingreso: 'Reingreso',
};

interface WorkOrderQuickDetailModalProps {
  workOrderId: number;
  onClose: () => void;
  onPreviewPdf: (workOrder: WorkOrder) => void;
  initialView?: 'summary' | 'execution' | 'prices';
}

type LeaveAction = 'close' | 'pdf' | 'detail';

const SummaryRow = ({
  icon,
  label,
  value,
  hint,
  kind,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  hint?: string | null;
  kind?: 'vehicle' | 'delivery';
}) => (
  <div className={`workshop-summary-fact ${kind ? `workshop-summary-fact--${kind}` : ''} flex items-start gap-3`}>
    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-pale text-brand-muted">
      {icon}
    </span>
    <div className="min-w-0">
      <p className="text-[10px] font-bold uppercase tracking-wide text-brand-muted">{label}</p>
      <p className="text-sm font-semibold text-brand-ink">{value}</p>
      {hint && <p className="text-xs text-brand-muted">{hint}</p>}
    </div>
  </div>
);

const MetricTile = ({ label, value, hint, tone = 'text-brand-ink' }: {
  label: string;
  value: string;
  hint?: string;
  tone?: string;
}) => (
  <div className="rounded-lg border border-brand-line bg-brand-line/40 px-3 py-2">
    <p className="text-[10px] font-bold uppercase tracking-wide text-brand-muted">{label}</p>
    <p className={`mt-0.5 text-base font-bold leading-tight ${tone}`}>{value}</p>
    {hint && <p className="truncate text-[11px] text-brand-muted">{hint}</p>}
  </div>
);

export const WorkOrderQuickDetailModal = ({
  workOrderId,
  onClose,
  onPreviewPdf,
  initialView = 'summary',
}: WorkOrderQuickDetailModalProps) => {
  useSalesAccessRecord('work_order', workOrderId, onClose);
  const [view, setView] = useState<'summary' | 'execution' | 'requests' | 'prices'>(initialView);
  const [priceRequest, setPriceRequest] = useState<{ itemId: number }>();
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [view]);
  const user = useAuthStore((state) => state.user);
  const navigate = useNavigate();
  const [hasOpenedExecution, setOpenedExecution] = useState(initialView !== 'summary');
  const [hasDirtyChanges, setDirtyChanges] = useState(false);
  const [panelPending, setSavePending] = useState(false);
  const activeLaborMutations = useIsMutating({ mutationKey: ['work-order-labor', 'mutation'], predicate: (mutation) => {
    const variables = mutation.state.variables;
    return typeof variables === 'object' && variables !== null && 'id' in variables && variables.id === workOrderId;
  } });
  const savePending = panelPending || activeLaborMutations > 0;
  const [leaveAction, setLeaveAction] = useState<LeaveAction | null>(null);
  const showFinancials = user?.role !== 'mecanico';
  const canSuggestPrices = Boolean(user && ['desarrollador', 'admin', 'jefe', 'mecanico'].includes(user.role));
  useEffect(() => { if (view === 'prices' && !canSuggestPrices) setView('execution'); }, [view, canSuggestPrices]);
  const workOrderQuery = useManagedWorkOrder(workOrderId);
  const workOrder = workOrderQuery.data;
  const canOperate = Boolean(user && workOrder && (
    ['desarrollador', 'admin', 'jefe'].includes(user.role)
    || user.role === 'mecanico'
  ));
  const performLeave = (action: LeaveAction): void => {
    if (action === 'pdf' && workOrder) { onPreviewPdf(workOrder); return; }
    onClose();
    if (action === 'detail') navigate(`/work-orders/${workOrderId}`);
  };
  const requestLeave = (action: LeaveAction): void => {
    if (savePending) return;
    if (hasDirtyChanges) { setLeaveAction(action); return; }
    performLeave(action);
  };
  const setPanelNode = useModalOverlay({ isOpen: true, onClose: () => requestLeave('close'), isPending: savePending });
  useEffect(() => {
    if (!hasDirtyChanges && !savePending) return;
    const warn = (event: BeforeUnloadEvent): void => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasDirtyChanges, savePending]);
  const now = Date.now();

  const pricing = useMemo(() => workOrder ? getWorkOrderPricing(workOrder) : null, [workOrder]);
  const grouped = useMemo(() => {
    const items = (workOrder?.items ?? []).map((item, index) => ({ item, price: pricing!.lines[index]! }));
    return TYPE_ORDER
      .map((type) => ({ type, items: items.filter(({ item }) => item.tipoLinea === type) }))
      .filter((group) => group.items.length > 0);
  }, [workOrder?.items, pricing]);

  const progress = workOrder ? getWorkOrderProgress(workOrder) : null;
  const tier = progress ? PROGRESS_TIER_STYLES[progress.tier] : null;
  const elapsed = workOrder ? getElapsedInfo(workOrder, now) : null;
  const [editReception, setEditReception] = useState(false);
  const [showInspection, setShowInspection] = useState(false);
  const receipt = useDownloadWorkOrderReceptionPdf();
  const canEditReception = user && showFinancials && hasUserPermission(user, 'taller', 'update')
    && workOrder && !['entregada', 'cancelada'].includes(workOrder.estado);
  const inspectionPhotos = workOrder?.inspection?.photos ?? [];
  const photo = showFinancials ? inspectionPhotos[0] : undefined;
  const estimatedTotal = workOrder ? getWorkOrderTotal(workOrder) : 0;

  return createPortal(
    <div className="workshop-dialog-overlay fixed inset-0 z-50 flex items-start justify-center overflow-y-auto px-4 py-4 sm:items-center sm:py-6">
      <button type="button" className="fixed inset-0 bg-[#18273c55] backdrop-blur-sm transition-opacity" aria-label="Cerrar detalle" onClick={() => requestLeave('close')} disabled={savePending} />
      <motion.section
        initial={{ opacity: 0, scale: 0.96, y: 14 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 380, damping: 32 }}
        ref={setPanelNode}
        tabIndex={-1}
        className="workshop-dialog workshop-manage-dialog relative max-h-full w-full max-w-[1080px] overflow-y-auto rounded-2xl border border-brand-line bg-white shadow-2xl outline-none"
        role="dialog"
        aria-modal="true"
        aria-labelledby="work-order-quick-detail-title"
        data-work-view={view}
      >
        <header className="workshop-dialog-header">
          <ModalHeader
            id="work-order-quick-detail-title"
            title={workOrder ? <>{view === 'summary' ? 'Orden de trabajo' : 'Gestionar trabajos'} · <span>{workOrder.codigo}</span></> : 'Cargando detalle...'}
            variant="plain"
            badge={<ClipboardCheck aria-hidden="true" />}
            description={workOrder && ENTRY_TYPE_LABELS[workOrder.tipoIngreso ?? '']}
            actions={workOrder && view !== 'summary' ? <>
              {showFinancials && <div className="workshop-header-tools" role="group" aria-label="Documentos y detalle de la orden">
                <button type="button" disabled={savePending} aria-label="Vista previa PDF" onClick={() => requestLeave('pdf')}><Download aria-hidden="true" /><span className="workshop-tool-label">Vista previa PDF</span><span className="workshop-tool-compact" aria-hidden="true">PDF</span></button>
                <Link to={`/work-orders/${workOrder.id}`} onClick={(event) => { event.preventDefault(); requestLeave('detail'); }} aria-label="Abrir detalle completo">Detalle completo<ArrowUpRight aria-hidden="true" /></Link>
              </div>}
              <WorkOrderStatusBadge className="workshop-header-status" status={workOrder.estado} />
            </> : undefined}
            onClose={() => requestLeave('close')}
            closeDisabled={savePending}
          />
        </header>
        {workOrder && canOperate && (
          <div className="workshop-dialog-tabs" role="group" aria-label="Vista de la orden">
            {([{ value: 'summary', label: 'Resumen', icon: ClipboardCheck }, { value: 'execution', label: 'Trabajos', icon: ListChecks }, { value: 'requests', label: 'Solicitudes', icon: PackageSearch }] as const).map((option) => (
              <button key={option.value} type="button" disabled={savePending} aria-pressed={view === option.value} onClick={() => { setView(option.value); if (option.value !== 'summary') setOpenedExecution(true); }}>
                <option.icon aria-hidden="true" />{option.label}
                {option.value === 'requests' && workOrder.requests?.some((request) => request.estado === 'pendiente') && <span>{workOrder.requests.filter((request) => request.estado === 'pendiente').length}</span>}
              </button>
            ))}
            {canSuggestPrices && <button type="button" disabled={savePending} aria-pressed={view === 'prices'} onClick={() => { setView('prices'); setOpenedExecution(true); }}><BadgeDollarSign aria-hidden="true" />Precios</button>}
          </div>
        )}
        <div ref={bodyRef} className="workshop-dialog-body">

        {workOrder && canOperate && hasOpenedExecution && (
          <div className="workshop-execution-view p-4 sm:p-6" hidden={view === 'summary'}><WorkOrderMechanicPanel compactWorkRows workOrder={workOrder} active={view !== 'summary'} section={view === 'prices' ? 'prices' : view === 'requests' ? 'requests' : 'execution'} priceRequest={priceRequest} onSuggestPrice={(itemId) => { setPriceRequest({ itemId }); setView('prices'); }} onNavigateSection={(section) => { if (!savePending) setView(section); }} onDirtyChange={setDirtyChanges} onPendingChange={setSavePending} /></div>
        )}

        {workOrderQuery.isPending && (
          <div className="flex min-h-72 items-center justify-center text-brand-primaryInk" role="status">
            <LoaderCircle className="h-7 w-7 animate-spin" aria-hidden="true" />
            <span className="sr-only">Cargando detalle de la orden</span>
          </div>
        )}

        {workOrderQuery.isError && (
          <div className="m-6 flex items-start gap-2 rounded-lg border border-brand-coral/30 bg-brand-coralPale p-4 text-sm text-brand-coralInk" role="alert">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {getApiErrorMessage(workOrderQuery.error, 'No fue posible cargar el detalle de la orden')}
          </div>
        )}

        {workOrder && progress && tier && elapsed && (
          <div className="workshop-summary p-5 sm:p-6" hidden={view !== 'summary' && canOperate}>
            <div className="ot-overview">
              <SummaryRow
                kind="vehicle"
                icon={photo ? <img src={photo.url} alt="" /> : <Car aria-hidden="true" />}
                label="Vehículo"
                value={workOrder.vehicle?.patente ?? 'Sin patente'}
                hint={[workOrder.vehicle?.marca, workOrder.vehicle?.modelo].filter(Boolean).join(' ') || 'Sin datos'}
              />
              {showFinancials && <SummaryRow
                icon={<UserRound aria-hidden="true" />}
                label="Cliente"
                value={workOrder.client?.nombre ?? 'Sin cliente'}
                hint={workOrder.client?.telefono ?? workOrder.client?.rut ?? null}
              />}
              <div><p>Estado</p><WorkOrderStatusBadge status={workOrder.estado} /><small>Ingreso · {formatDate(workOrder.fechaIngreso)}</small></div>
              <MetricTile
                label="Avance"
                value={progress.total === 0 ? '—' : `${progress.percent}%`}
                hint={`${progress.completed}/${progress.total} tareas`}
                tone={progress.percent === 100 ? 'text-brand-mintInk' : 'text-brand-primaryInk'}
              />
            </div>
            {showFinancials && <div className="ot-summary-links" role="group" aria-label="Acciones de la orden">
              {canOperate && <button type="button" disabled={savePending} onClick={() => { setView('execution'); setOpenedExecution(true); }}>Gestionar trabajos</button>}
              {canEditReception && <button type="button" disabled={savePending || hasDirtyChanges} onClick={() => setEditReception(true)}>Editar recepción</button>}
              <button type="button" onClick={() => setShowInspection(!showInspection)} aria-expanded={showInspection}>Inspección y fotos</button>
              <button type="button" disabled={savePending} className="ot-summary-pdf" aria-label="Vista previa PDF" onClick={() => requestLeave('pdf')}>OT / PDF</button>
              <button type="button" disabled={receipt.isPending || savePending} onClick={() => receipt.downloadPdf(workOrder.id, workOrder.codigo)}>{receipt.isPending ? 'Descargando…' : 'Comprobante de recepción'}</button>
              <Link to={`/work-orders/${workOrder.id}`} onClick={(event) => { event.preventDefault(); requestLeave('detail'); }} aria-label="Abrir detalle completo">Detalle completo<ArrowUpRight aria-hidden="true" /></Link>
            </div>}
            {showFinancials && showInspection && <section className="ot-inspection-preview">
              <h3>Inspección de ingreso</h3>
              <p>{workOrder.inspection?.observaciones || 'Sin observaciones'}</p>
              {inspectionPhotos.length ? <div>{inspectionPhotos.map((image) => <a key={image.id} href={image.url} target="_blank" rel="noreferrer"><img loading="lazy" src={image.url} alt={`Foto de ingreso · ${image.slot}`} /></a>)}</div> : <p>Sin fotos de ingreso</p>}
            </section>}
            <h3>Resumen de la orden</h3>
            <div className="ot-summary-data">
              {showFinancials && <SummaryRow
                icon={<UserCog aria-hidden="true" />}
                label="Mecánico responsable"
                value={getWorkOrderAssigneeLabel(workOrder)}
                hint={workOrder.items?.some((item) => item.assignedUserId) ? 'Asignaciones por servicio' : null}
              />}
              {showFinancials && <SummaryRow
                icon={<Building2 aria-hidden="true" />}
                label="Facturación"
                value={workOrder.billing?.nombre ?? workOrder.billingClient?.nombre ?? 'Cliente de la orden'}
                hint={workOrder.billing?.rut ?? workOrder.billingClient?.rut ?? null}
              />}
              <SummaryRow
                kind="delivery"
                icon={<CalendarClock aria-hidden="true" />}
                label={workOrder.delivery ? 'Entrega registrada' : 'Entrega prometida'}
                value={workOrder.delivery ? formatDateTime(workOrder.delivery.deliveredAt) : workOrder.fechaEntrega ? formatDateTime(workOrder.fechaEntrega) : 'Sin fecha prometida'}
              />
            </div>
            {showFinancials && workOrder.vehicleOwner && workOrder.vehicleOwner.nombre !== workOrder.client?.nombre && (
              <div className="workshop-owner-note flex items-start gap-2 rounded-lg border border-brand-line bg-brand-goldPale px-4 py-3 text-sm text-brand-ink">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Vehículo de <strong>{workOrder.vehicleOwner.nombre}</strong>
                  {workOrder.vehicleOwner.rut ? ` (${workOrder.vehicleOwner.rut})` : ''}, distinto del cliente de la orden.
                </span>
              </div>
            )}

            <div className="workshop-summary-metrics grid gap-3 sm:grid-cols-4">
              <MetricTile
                label="Tiempo en taller"
                value={elapsed.running ? elapsed.text.replace('En taller ', '') : elapsed.text.replace('Duración total: ', '')}
                hint={elapsed.overdue ? 'Entrega vencida' : workOrder.fechaEntrega ? `Entrega ${formatDate(workOrder.fechaEntrega)}` : 'Sin entrega prometida'}
                tone={elapsed.overdue ? 'text-brand-coralInk' : 'text-brand-ink'}
              />
              <MetricTile
                label="Kilometraje"
                value={workOrder.kilometrajeIngreso === null ? '—' : `${Number(workOrder.kilometrajeIngreso).toLocaleString('es-CL')} km`}
                hint="Kilometraje de ingreso"
              />
              {showFinancials && <MetricTile
                label="Total estimado (IVA incluido)"
                value={formatClp(estimatedTotal)}
                hint={workOrder.quotation ? `COT ${QUOTATION_STATUS_LABELS[workOrder.quotation.estadoPago]}` : 'Sin cotización espejo'}
                tone="text-brand-primaryInk"
              />}
            </div>

            <div className="workshop-summary-columns">
              <div className="workshop-summary-work">
                {progress.total > 0 && (
                  <div className="workshop-summary-progress">
                    <div className="flex items-center justify-between gap-2">
                      <p className="flex items-center gap-1.5 text-sm font-semibold text-brand-ink">
                        <Gauge className="h-4 w-4" aria-hidden="true" /> Avance operativo
                      </p>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${tier.chip}`}>
                        {tier.label}
                      </span>
                    </div>
                    <div
                      className="mt-2 h-2 w-full overflow-hidden rounded-full bg-brand-pale"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={progress.percent}
                      aria-label={`Avance de ${workOrder.codigo}`}
                    >
                      <div className={`h-full rounded-full ${tier.bar}`} style={{ width: `${progress.percent}%` }} />
                    </div>
                  </div>
                )}

                {grouped.length > 0 && (
                  <div className="workshop-summary-items">
                    <p className="flex items-center gap-1.5 text-sm font-semibold text-brand-ink">
                      <ListChecks className="h-4 w-4" aria-hidden="true" />
                      Trabajos y repuestos ({workOrder.items?.length ?? 0})
                    </p>
                    <div className="ot-lines-scroll">
                      <table className="ot-lines">
                        <thead><tr><th>Trabajo o repuesto</th><th>Cant.</th><th>Estado</th>{showFinancials && <th>Subtotal neto</th>}</tr></thead>
                        {grouped.map((group) => (
                          <tbody key={group.type}>
                            {group.items.map(({ item, price }) => (
                              <tr key={item.id}>
                                <td>
                                  {item.descripcion}
                                  <small>{item.division === 'DP' ? 'D&P' : item.division || (group.type === 'parte' ? 'ACC' : 'MEC')} {item.catalogItem?.codigo}</small>
                                  {item.notasOperativas && <small>{item.notasOperativas}</small>}
                                </td>
                                <td>{item.cantidad} {UNIT_MEASURE_LABELS[item.unidadMedida]?.toLowerCase() ?? item.unidadMedida}</td>
                                <td>{STATUS_LABELS[item.estadoOperativo]}</td>
                                {showFinancials && <td>
                                  {formatClp(price.subtotal)} neto
                                  <small>{formatClp(item.precioUnitario)} c/u</small>
                                  {price.descuentoMonto > 0 && <small>Dto. −{formatClp(price.descuentoMonto)}</small>}
                                </td>}
                              </tr>
                            ))}
                            {showFinancials && <tr className="ot-group-total"><td colSpan={3}>{TYPE_LABELS[group.type]}</td><td>{formatClp(group.items.reduce((sum, { price }) => sum + price.subtotal, 0))} neto</td></tr>}
                          </tbody>
                        ))}
                      </table>
                    </div>
                    {showFinancials && pricing && <dl className="mt-3 space-y-1 text-xs text-brand-muted">
                      {pricing.descuentoTotal > 0 && <div className="flex justify-between gap-3"><dt>Subtotal bruto</dt><dd>{formatClp(pricing.subtotal)}</dd></div>}
                      {pricing.descuentoLineas > 0 && <div className="flex justify-between gap-3"><dt>Descuentos por ítem</dt><dd>−{formatClp(pricing.descuentoLineas)}</dd></div>}
                      {pricing.descuentoGeneral > 0 && <div className="flex justify-between gap-3"><dt>Dto. general{workOrder.descuentoTipo === 'porcentaje' ? ` (${workOrder.descuentoValor}%)` : ''}</dt><dd>−{formatClp(pricing.descuentoGeneral)}</dd></div>}
                      <div className="flex justify-between gap-3"><dt>Neto</dt><dd>{formatClp(pricing.neto)}</dd></div>
                      <div className="flex justify-between gap-3"><dt>IVA (19%)</dt><dd>{formatClp(pricing.iva)}</dd></div>
                    </dl>}
                    {showFinancials && <div className="workshop-summary-total mt-3 flex items-center justify-between border-t-2 border-brand-primaryInk pt-2 text-sm font-bold text-brand-primaryInk">
                      <span>Total estimado (IVA incluido)</span>
                      <span>{formatClp(estimatedTotal)}</span>
                    </div>}
                  </div>
                )}
              </div>

            <aside className="workshop-summary-sidebar">
            {workOrder.descripcion && <section className="workshop-description"><h3>Motivo de ingreso</h3><p>{workOrder.descripcion}</p></section>}
            <div className="workshop-summary-context grid gap-3">
              {showFinancials && <div className="rounded-lg border border-brand-line px-3 py-3">
                <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-brand-muted">
                  <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" /> Inspección
                </p>
                <p className="mt-1 text-sm font-semibold text-brand-ink">
                  {workOrder.inspection ? 'Registrada' : 'Pendiente'}
                </p>
                {workOrder.inspection?.observaciones && (
                  <p className="mt-0.5 line-clamp-2 text-xs text-brand-muted">{workOrder.inspection.observaciones}</p>
                )}
              </div>}
              {showFinancials && <div className="rounded-lg border border-brand-line px-3 py-3">
                <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-brand-muted">
                  <FileText className="h-3.5 w-3.5" aria-hidden="true" /> Cotización
                </p>
                <p className="mt-1 text-sm font-semibold text-brand-ink">
                  {workOrder.quotation?.codigo ?? 'Sin cotización'}
                </p>
                {showFinancials && workOrder.quotation && (
                  <p className="mt-0.5 text-xs text-brand-muted">
                    {QUOTATION_STATUS_LABELS[workOrder.quotation.estadoPago]} · saldo {formatClp(workOrder.quotation.saldoPendiente)}
                  </p>
                )}
              </div>}
              <div className="rounded-lg border border-brand-line px-3 py-3">
                <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-brand-muted">
                  <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" /> Entrega
                </p>
                <p className="mt-1 text-sm font-semibold text-brand-ink">
                  {workOrder.fechaEntrega ? formatDateTime(workOrder.fechaEntrega) : 'Sin fecha prometida'}
                </p>
                {workOrder.delivery && (
                  <p className="mt-0.5 text-xs text-brand-muted">
                    Entregada {formatDateTime(workOrder.delivery.deliveredAt)}
                  </p>
                )}
              </div>
            </div>

            {workOrder.inspection?.inventario && workOrder.inspection.inventario.length > 0 && (
              <div className="workshop-summary-inventory flex flex-wrap items-center gap-1.5">
                <Wrench className="h-3.5 w-3.5 text-brand-muted" aria-hidden="true" />
                {workOrder.inspection.inventario.map((entry) => (
                  <span key={entry} className="rounded-full bg-brand-pale px-2 py-0.5 text-[11px] font-semibold text-brand-muted">
                    {entry}
                  </span>
                ))}
              </div>
            )}

            {workOrder.contact?.telefono && (
              <p className="workshop-summary-contact flex items-center gap-2 text-sm text-brand-muted">
                <Phone className="h-4 w-4 text-brand-muted" aria-hidden="true" />
                Contacto: {workOrder.contact.nombre} · {workOrder.contact.telefono}
              </p>
            )}
            {showFinancials && <div className="workshop-communication"><CustomerEmailPanel kind="work_order" id={workOrder.id} /></div>}
            </aside>
            </div>
          </div>
        )}
        </div>
        {workOrder && <footer className="workshop-dialog-footer">
          {leaveAction && <div role="alertdialog" aria-label="Cambios sin guardar" className="workshop-discard-confirmation">
            <p>Tienes cambios sin guardar en esta orden. ¿Deseas descartarlos?</p>
            <button type="button" onClick={() => setLeaveAction(null)}>Seguir editando</button>
            <button type="button" disabled={savePending} onClick={() => performLeave(leaveAction)}>Descartar cambios</button>
          </div>}
          <span className="workshop-save-state" role="status">{savePending ? 'Guardando cambios…' : hasDirtyChanges ? 'Cambios sin guardar' : 'Sin cambios pendientes'}</span>
          <div className="workshop-dialog-footer-actions">
            <button type="button" className="workshop-secondary-action" onClick={() => requestLeave('close')} disabled={savePending}>Listo</button>
          </div>
        </footer>}
      </motion.section>
      {editReception && canEditReception && <WorkOrderReceptionInspectionModal workOrder={workOrder} onClose={() => setEditReception(false)} />}
    </div>,
    document.body,
  );
};

export default WorkOrderQuickDetailModal;
