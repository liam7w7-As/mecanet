import {
  AlertCircle,
  Check,
  ClipboardPen,
  PackagePlus,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { assignedToService } from './work-order-part-access';
import WorkOrderAlertsPanel from './WorkOrderAlertsPanel';
import WorkOrderExecutionHistory from './WorkOrderExecutionHistory';
import WorkOrderHistoryPanel from './WorkOrderHistoryPanel';
import WorkOrderLaborBoard from './WorkOrderLaborBoard';
import WorkOrderOperationalOverview from './WorkOrderOperationalOverview';
import WorkOrderPriceSuggestions from './WorkOrderPriceSuggestions';
import WorkOrderQualityPanel from './WorkOrderQualityPanel';
import WorkOrderTimeDetails from './WorkOrderTimeDetails';
import './workshop-management.css';
import { useWorkOrderWorksheet } from '../../hooks/useWorkOrderLabor';
import {
  useCatalogItems,
  useCreateWorkOrderRequestMutation,
  useReviewWorkOrderRequestMutation,
  useUpdateWorkOrderExecutionMutation,
} from '../../hooks/useWorkOrders';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp, formatDateTime } from '../../lib/formatters';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';
import { notifyError, notifySuccess } from '../../stores/toast.store';

import type { ExecutionFocus } from './WorkOrderOperationalOverview';
import type { WorkOrder } from '../../types/entities';

const requestStatusStyles = {
  pendiente: 'bg-brand-goldPale text-brand-goldInk',
  aprobada: 'bg-brand-mintPale text-brand-mintInk',
  entregada: 'bg-brand-pale text-brand-primaryInk',
  rechazada: 'bg-brand-coralPale text-brand-coralInk',
  cancelada: 'bg-brand-pale text-brand-muted',
} as const;

interface Props {
  compactWorkRows?: boolean;
  workOrder: WorkOrder;
  section?: 'all' | 'execution' | 'requests' | 'prices';
  priceRequest?: { itemId: number };
  onSuggestPrice?: (itemId: number) => void;
  onDirtyChange?: (dirty: boolean) => void;
  onPendingChange?: (pending: boolean) => void;
  onNavigateSection?: (section: 'execution' | 'requests' | 'prices') => void;
  active?: boolean;
}

export const WorkOrderMechanicPanel = ({ workOrder, section = 'all', priceRequest, onSuggestPrice, onDirtyChange, onPendingChange, onNavigateSection, active = true, compactWorkRows = false }: Props) => {
  const user = useAuthStore((state) => state.user);
  const isSupervisor = Boolean(
    user && ['desarrollador', 'admin', 'jefe'].includes(user.role),
  );


  const worksheet = useWorkOrderWorksheet(workOrder.id);
  const sheet = worksheet.data;
  const isClosed = [workOrder.estado, sheet?.workOrder.estado].some((status) => status === 'entregada' || status === 'cancelada');
  const services = (sheet?.items ?? []).filter((item) => item.tipoLinea !== 'parte' && item.division !== 'ACC');
  const coordinator = sheet ? sheet.workOrder.assignedMechanicId : workOrder.assignedMechanicId;
  const requestable = services.filter((item) =>
    !['completado', 'omitido'].includes(item.estadoOperativo) && item.qualityStatus !== 'aprobado' &&
    (isSupervisor || (user?.role === 'mecanico' && item.canWork !== false && assignedToService(item, user.id, coordinator, true))),
  );
  const canExecute = !isClosed && Boolean(
    user && hasUserPermission(user, 'taller', 'update') && (isSupervisor || (user.role === 'mecanico' && (
      coordinator === user.id || requestable.length > 0 ||
      workOrder.items?.some((item) => item.assignments?.some((a) => a.active && a.userId === user.id) || item.assignedUserId === user.id)
    ))),
  );
  const canRequest = canExecute && worksheet.isSuccess && (!services.length || requestable.length > 0);
  const canReviewRequests = canExecute && isSupervisor;
  const executionMutation = useUpdateWorkOrderExecutionMutation();
  const requestMutation = useCreateWorkOrderRequestMutation();
  const reviewMutation = useReviewWorkOrderRequestMutation();
  const [partSearch, setPartSearch] = useState('');
  const [executionFocus, setExecutionFocus] = useState<ExecutionFocus>('all');
  const [localSection, setLocalSection] = useState<'all' | 'execution' | 'requests' | 'prices'>('all');
  const [followUpOpen, setFollowUpOpen] = useState(false);
  const currentSection = section === 'all' ? localSection : section;
  const showingExecution = currentSection === 'all' || currentSection === 'execution';
  const showingRequests = currentSection === 'all' || currentSection === 'requests';
  const showingPrices = isSupervisor && (currentSection === 'all' || currentSection === 'prices');
  const navigateSection = (next: 'execution' | 'requests' | 'prices'): void => {
    if (onNavigateSection) onNavigateSection(next);
    else setLocalSection(next);
  };
  const [sourceId, setSourceId] = useState('');
  const requestForm = useRef<HTMLDetailsElement>(null);
  const source = requestable.find((item) => item.id === Number(sourceId));
  const partsQuery = useCatalogItems(partSearch, 'parte', 1, undefined, showingRequests && canRequest);
  const parts = partsQuery.data?.items?.filter((part) => part.tipo === 'parte') ?? [];
  const openPartRequest = (itemId: number) => {
    if (!canRequest || !requestable.some((item) => item.id === itemId)) return;
    setSourceId(String(itemId));
    if (requestForm.current) requestForm.current.open = true;
    navigateSection('requests');
  };
  const [priceDirty, setPriceDirty] = useState(false);
  const [pricePending, setPricePending] = useState(false);
  const [workDirty, setWorkDirty] = useState(false);
  const [workPending, setWorkPending] = useState(false);
  const [timeDirty, setTimeDirty] = useState(false);
  const [timePending, setTimePending] = useState(false);
  const onTimeState = useCallback((dirty: boolean, pending: boolean) => { setTimeDirty(dirty); setTimePending(pending); }, []);
  const [qualityDirty, setQualityDirty] = useState(false);
  const [qualityPending, setQualityPending] = useState(false);
  const onQualityState = useCallback((dirty: boolean, pending: boolean) => { setQualityDirty(dirty); setQualityPending(pending); }, []);
  const [historyDirty, setHistoryDirty] = useState(false);
  const onHistoryState = useCallback((dirty: boolean) => setHistoryDirty(dirty), []);
  const [progress, setProgress] = useState('');
  const [comment, setComment] = useState('');
  const [blockers, setBlockers] = useState('');
  const [localPriceRequest, setLocalPriceRequest] = useState<{ itemId: number }>();
  const pricePanelRef = useRef<HTMLDivElement>(null);
  const openPrices = (itemId: number): void => {
    setLocalPriceRequest({ itemId });
    onSuggestPrice?.(itemId);
    if (!onSuggestPrice) { navigateSection('prices'); pricePanelRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
  };
  const [catalogItemId, setCatalogItemId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [reason, setReason] = useState('');
  const isPending = qualityPending || timePending || pricePending || workPending || executionMutation.isPending || requestMutation.isPending || reviewMutation.isPending;
  const isDirty = historyDirty || qualityDirty || timeDirty || priceDirty || workDirty || Boolean(progress || comment.trim() || blockers.trim() || partSearch.trim() || sourceId || catalogItemId || quantity !== '1' || reason.trim());
  useEffect(() => onDirtyChange?.(isDirty), [onDirtyChange, isDirty]);
  useEffect(() => onPendingChange?.(isPending), [onPendingChange, isPending]);
  const validProgress = progress !== '' && Number.isInteger(Number(progress)) && Number(progress) >= 0 && Number(progress) <= 100 && comment.trim().length >= 2;
  const validRequest = canRequest && (services.length ? Boolean(source) : !sourceId) &&
    reason.trim().length >= 2 && parts.some((part) => part.id === Number(catalogItemId)) &&
    Number.isInteger(Number(quantity)) && Number(quantity) > 0 && Number(quantity) <= 9999;
  const pendingRequests = useMemo(
    () =>
      (workOrder.requests ?? []).filter(
        (request) =>
          request.estado === 'pendiente' &&
          (isSupervisor || request.tipo !== 'aumento_precio' || request.requester?.id === user?.id),
      ),
    [workOrder.requests, isSupervisor, user?.id],
  );
  const visibleRequests = useMemo(
    () =>
      (workOrder.requests ?? []).filter(
        (request) => isSupervisor || request.tipo !== 'aumento_precio' || request.requester?.id === user?.id,
      ).sort((a, b) => Number(b.estado === 'pendiente') - Number(a.estado === 'pendiente') || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [workOrder.requests, isSupervisor, user?.id],
  );

  const submitProgress = (): void => {
    if (!canExecute || !validProgress) return;
    executionMutation.mutate(
      {
        id: workOrder.id,
        data: {
          reporte: {
            porcentaje: Number(progress),
            comentario: comment,
            bloqueos: blockers || null,
          },
        },
      },
      {
        onSuccess: () => {
          setProgress('');
          setComment('');
          setBlockers('');
          notifySuccess('Avance registrado en la bitácora.');
        },
        onError: (error) => notifyError(getApiErrorMessage(error, 'No se pudo registrar el avance.')),
      },
    );
  };

  const submitRequest = (): void => {
    if (isPending || !validRequest) return;
    const data = {
      tipo: 'repuesto' as const, catalogItemId: Number(catalogItemId), cantidad: Number(quantity), motivo: reason,
      ...(source && { sourceWorkOrderItemId: source.id }),
    };
    requestMutation.mutate(
      { id: workOrder.id, data },
      {
        onSuccess: () => {
          setSourceId('');
          setReason('');
          setCatalogItemId('');
          setQuantity('1');
          setPartSearch('');
          notifySuccess('Solicitud enviada al jefe de taller.');
        },
        onError: (error) => notifyError(getApiErrorMessage(error, 'No se pudo crear la solicitud.')),
      },
    );
  };

  const review = (requestId: number, decision: 'aprobar' | 'rechazar'): void => {
    if (!canReviewRequests || isPending) return;
    reviewMutation.mutate(
      { id: workOrder.id, requestId, data: { decision } },
      {
        onSuccess: () => notifySuccess(`Solicitud ${decision === 'aprobar' ? 'aprobada' : 'rechazada'}.`),
        onError: (error) => notifyError(getApiErrorMessage(error, 'No se pudo revisar la solicitud.')),
      },
    );
  };

  const mutationError =
    executionMutation.error ?? requestMutation.error ?? reviewMutation.error;

  const progressHistory = (
    <div className="workshop-progress-history border-t border-brand-line p-5 sm:p-6" hidden={section === 'requests' || section === 'prices'}>
      <h3 className="text-sm font-bold text-brand-ink">Bitácora de avances reportados</h3>
      <div className="mt-3 space-y-2.5">
        {workOrder.progressReports?.map((report) => (
          <div
            key={report.id}
            className="grid gap-2 rounded-xl border border-brand-line bg-[#fbfcfd] p-3.5 sm:grid-cols-[5rem_1fr_auto] sm:items-center"
          >
            <strong className="text-base font-black text-brand-primary">{report.porcentaje}%</strong>
            <div>
              <p className="text-xs font-semibold text-brand-ink sm:text-sm">{report.comentario}</p>
              {report.bloqueos && (
                <p className="mt-0.5 text-xs text-brand-goldInk">Bloqueo: {report.bloqueos}</p>
              )}
            </div>
            <span className="text-xs text-brand-muted">
              {report.mechanic?.nombre ?? 'Usuario'} · {formatDateTime(report.createdAt)}
            </span>
          </div>
        ))}
        {(workOrder.progressReports?.length ?? 0) === 0 && (
          <p className="py-5 text-center text-sm text-brand-muted">Aún no se han reportado avances.</p>
        )}
      </div>
    </div>
  );

  return (
    <section className="workshop-mechanic-panel min-w-0 overflow-hidden rounded-2xl border border-brand-line bg-white shadow-xs" data-workshop-role={user?.role} data-section={currentSection} aria-label="Gestión operativa de esta OT">
      <div hidden={!showingExecution}><WorkOrderOperationalOverview workOrder={workOrder} focus={executionFocus} pending={isPending} onFocus={setExecutionFocus} onRequests={() => navigateSection('requests')} onPrice={openPrices} /></div>
      {!onNavigateSection && currentSection !== 'all' && currentSection !== 'execution' && <button type="button" className="secondary-button" disabled={isPending} onClick={() => setLocalSection('execution')}>Volver a trabajos</button>}
      <div className="workshop-mechanic-heading" hidden={!showingRequests}><div><h2 id="mechanic-panel-title">Solicitudes del taller</h2></div></div>

      {mutationError && (
        <div className="flex items-center gap-2 border-b border-brand-coral/30 bg-brand-coralPale px-5 py-3 text-sm text-brand-coralInk" role="alert">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          {getApiErrorMessage(mutationError)}
        </div>
      )}

        <fieldset disabled={isPending} className={`workshop-edit-fields ${section === 'all' ? 'grid divide-y divide-brand-line xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] xl:divide-x xl:divide-y-0' : ''}`}>
          <div className="workshop-execution-columns" hidden={!showingExecution}>
            <div hidden={executionFocus === 'quality'}><WorkOrderLaborBoard compact={compactWorkRows} workOrder={workOrder} focus={executionFocus === 'unassigned' ? 'unassigned' : 'all'} onFocusChange={setExecutionFocus} onSuggestPrice={isSupervisor ? openPrices : undefined}
              requestableIds={canRequest && !isSupervisor ? requestable.map((item) => item.id) : []}
              onRequestPart={openPartRequest} onDirtyChange={setWorkDirty} onPendingChange={setWorkPending} /></div>
            {isSupervisor && <div hidden={executionFocus !== 'quality'}><WorkOrderQualityPanel workOrder={workOrder} onState={onQualityState} active={active && showingExecution && executionFocus === 'quality'} focused={executionFocus === 'quality'} /></div>}
          </div>

          {canExecute && !canRequest && showingRequests && <p className="p-5 text-sm text-brand-muted" role="status">
            {worksheet.isError ? <>No se pudieron comprobar los trabajos. <button type="button" className="underline" onClick={() => void worksheet.refetch()}>Reintentar</button></>
              : worksheet.isPending ? 'Cargando trabajos…' : 'No tienes trabajos activos asignados para solicitar repuestos.'}
          </p>}
          {canRequest && <>
          {/* Solicitudes de repuestos / aumentos */}
          <div className="workshop-request-form min-w-0 p-5 sm:p-6" hidden={!showingRequests}>
            <details ref={requestForm} open={!isSupervisor}>
            <summary>Solicitar un repuesto</summary>
            <div className="rounded-2xl border border-brand-line bg-[#fbfcfd] p-5">
              <p className="mt-0.5 text-xs text-brand-muted">
                El jefe de taller revisará la solicitud antes de autorizar su entrega.{' '}
                {services.length > 0 ? 'Al aprobarla, solo este trabajo quedará bloqueado hasta confirmar la recepción física en taller.' : 'Solicitud general para esta OT sin servicios.'}
              </p>
                <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_7rem]">
                  {services.length > 0 && <label className="grid min-w-0 gap-1 text-xs font-semibold text-brand-muted sm:col-span-2">
                    Trabajo que necesita el repuesto
                    <select className="form-control w-full min-w-0" required value={source ? sourceId : ''} onChange={(event) => setSourceId(event.target.value)}>
                      <option value="">Seleccionar trabajo</option>
                      {requestable.map((item) => <option key={item.id} value={item.id}>
                        {item.division === 'DP' ? 'D&P' : 'MEC'} · {item.descripcion} (#{item.id})
                      </option>)}
                    </select>
                  </label>}
                  {sourceId && !source && <p role="alert" className="text-xs text-brand-coralInk sm:col-span-2">
                    El trabajo seleccionado ya no está disponible. <button type="button" className="underline" onClick={() => setSourceId('')}>Quitar selección</button>
                  </p>}
                  <label className="grid min-w-0 gap-1 text-xs font-semibold text-brand-muted sm:col-span-2">
                    Buscar repuesto
                    <input
                      className="h-10 w-full min-w-0 rounded-xl border border-brand-line bg-white px-3 text-sm text-brand-ink outline-none focus:border-brand-primary"
                      value={partSearch}
                      placeholder="Nombre o código del repuesto..."
                      onChange={(event) => {
                        setPartSearch(event.target.value);
                        setCatalogItemId('');
                      }}
                    />
                  </label>
                  {partsQuery.isError && (
                    <p className="text-sm text-brand-coralInk sm:col-span-2" role="alert">
                      No se pudo cargar los repuestos.{' '}
                      <button type="button" className="underline" onClick={() => void partsQuery.refetch()}>
                        Reintentar
                      </button>
                    </p>
                  )}
                  {partsQuery.isFetching && (
                    <p className="text-xs text-brand-muted sm:col-span-2" role="status">
                      Buscando repuestos...
                    </p>
                  )}
                  <label className="grid min-w-0 gap-1 text-xs font-semibold text-brand-muted">
                    Repuesto
                    <select
                      className="h-10 w-full min-w-0 rounded-xl border border-brand-line bg-white px-3 text-sm text-brand-ink outline-none focus:border-brand-primary"
                      value={catalogItemId}
                      onChange={(event) => setCatalogItemId(event.target.value)}
                    >
                      <option value="">Seleccionar repuesto</option>
                      {parts.map((part) => (
                        <option key={part.id} value={part.id}>
                          {part.codigo ? `${part.codigo} · ` : ''}{part.nombre} ({part.stock})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="grid gap-1 text-xs font-semibold text-brand-muted">
                    Cantidad
                    <input
                      type="number"
                      min="1"
                      className="h-10 rounded-xl border border-brand-line bg-white px-3 text-sm font-bold text-brand-ink outline-none focus:border-brand-primary"
                      value={quantity}
                      onChange={(event) => setQuantity(event.target.value)}
                    />
                  </label>
                </div>
              <label className="mt-3 grid gap-1 text-xs font-semibold text-brand-muted">
                Justificación
                <textarea
                  className="min-h-24 resize-none rounded-xl border border-brand-line bg-white p-3 text-sm text-brand-ink outline-none focus:border-brand-primary"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Explique la necesidad o complejidad encontrada..."
                />
              </label>
              <button
                type="button"
                className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-brand-primary px-4 text-xs font-bold text-white shadow-xs hover:bg-brand-primaryHover transition disabled:opacity-50"
                onClick={submitRequest}
                disabled={requestMutation.isPending || !validRequest}
              >
                <PackagePlus className="h-4 w-4" aria-hidden="true" />
                Enviar solicitud
              </button>
            </div>
            </details>
          </div></>}
        </fieldset>
      {!canExecute && (
        <p className="px-5 py-6 text-sm text-brand-muted">
          {isClosed
            ? 'Orden cerrada. El seguimiento está disponible solo para consulta.'
            : 'El seguimiento está disponible solo para consulta con tus permisos actuales.'}
        </p>
      )}

      {/* Lista de Solicitudes Registradas */}
      <div className="workshop-request-history border-t border-brand-line p-5 sm:p-6" data-priority-first={isSupervisor && currentSection === 'requests'} hidden={!showingRequests}>
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-brand-ink">Historial de Solicitudes</h3>
          {pendingRequests.length > 0 && (
            <span className="rounded-full bg-brand-goldPale px-2.5 py-0.5 text-xs font-bold text-brand-goldInk">
              {pendingRequests.length} pendiente(s)
            </span>
          )}
        </div>
        <div className="mt-3 divide-y divide-brand-line rounded-2xl border border-brand-line bg-[#fbfcfd]">
          {visibleRequests.map((request) => (
            <div key={request.id} className="grid gap-3 p-4 lg:grid-cols-[1fr_auto] lg:items-center">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-brand-ink">
                    {request.tipo === 'repuesto'
                      ? request.catalogItem?.nombre ?? 'Repuesto'
                      : request.workOrderItem?.descripcion ?? 'Aumento de precio'}
                  </span>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${requestStatusStyles[request.tipo === 'aumento_precio' && request.estado === 'aprobada' && (request.pendingPriceApproval ?? request.precioAprobado === null) ? 'pendiente' : request.estado]}`}>
                    {request.tipo === 'repuesto' && request.estado === 'entregada' ? 'Entregado por bodega'
                      : request.tipo === 'aumento_precio' && request.estado === 'aprobada' && (request.pendingPriceApproval ?? request.precioAprobado === null) ? 'Pendiente de administración' : request.estado}
                  </span>
                </div>
                {request.tipo === 'repuesto' && <p className="mt-1 text-xs font-semibold text-brand-ink">
                  {request.sourceWorkOrderItemId
                    ? `Trabajo: ${request.sourceWorkOrderItem?.descripcion ?? services.find((item) => item.id === request.sourceWorkOrderItemId)?.descripcion ?? 'Servicio'} (#${request.sourceWorkOrderItemId})`
                    : 'Solicitud general de la OT'}
                </p>}
                <p className="mt-1 text-xs text-brand-muted">{request.motivo}</p>
                <p className="mt-1 text-[11px] text-brand-muted">
                  Solicita {request.requester?.nombre ?? 'Usuario'} · {formatDateTime(request.createdAt)}
                  {request.tipo === 'repuesto'
                    ? ` · Cantidad ${request.cantidad ?? 0}`
                    : isSupervisor
                      ? ` · Sugerido ${formatClp(request.precioSugerido ?? 0)}`
                      : ''}
                </p>
              </div>
              {canReviewRequests && request.estado === 'pendiente' && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="inline-flex h-9 items-center gap-1 rounded-xl bg-brand-mint px-3 text-xs font-bold text-white hover:bg-brand-mint/90 transition shadow-xs disabled:opacity-50"
                    onClick={() => review(request.id, 'aprobar')}
                    disabled={isPending}
                  >
                    <Check className="h-4 w-4" aria-hidden="true" />
                    Aprobar
                  </button>
                  <button
                    type="button"
                    className="inline-flex h-9 items-center gap-1 rounded-xl border border-brand-coral/40 bg-white px-3 text-xs font-bold text-brand-coralInk hover:bg-brand-coralPale transition disabled:opacity-50"
                    onClick={() => review(request.id, 'rechazar')}
                    disabled={isPending}
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                    Rechazar
                  </button>
                </div>
              )}
            </div>
          ))}
          {visibleRequests.length === 0 && (
            <p className="py-6 text-center text-sm text-brand-muted">No hay solicitudes registradas.</p>
          )}
        </div>
      </div>

      {isSupervisor && <div ref={pricePanelRef} className="workshop-price-review-container" hidden={!showingPrices}>
        <WorkOrderPriceSuggestions workOrder={workOrder} requestedItem={priceRequest ?? localPriceRequest} onDirtyChange={setPriceDirty} onPendingChange={setPricePending} />
      </div>}
      {(isSupervisor || user?.role === 'mecanico') && <details className="workshop-follow-up" open={followUpOpen} hidden={!showingExecution} onToggle={(event) => setFollowUpOpen(event.currentTarget.open)}>
        <summary onClick={(event) => { event.preventDefault(); setFollowUpOpen((current) => !current); }}>Horas, alertas e historial</summary>
        <div className="workshop-follow-up-body">
          <WorkOrderExecutionHistory workOrder={workOrder} active={active && showingExecution && followUpOpen} />
          <WorkOrderTimeDetails workOrderId={workOrder.id} onState={onTimeState} />
          {user?.role === 'mecanico' && <WorkOrderQualityPanel workOrder={workOrder} onState={onQualityState} active={active && showingExecution && followUpOpen} />}
          {canExecute && <fieldset disabled={isPending}>
            <details className="workshop-progress-form"><summary>Reportar avance</summary><div>
              <div className="mt-4 grid gap-3 sm:grid-cols-[8rem_1fr]">
                <label className="grid gap-1 text-xs font-semibold text-brand-muted">Avance %<input type="number" min="0" max="100" className="form-control" value={progress} onChange={(event) => setProgress(event.target.value)} /></label>
                <label className="grid gap-1 text-xs font-semibold text-brand-muted">Comentario<input className="form-control" value={comment} onChange={(event) => setComment(event.target.value)} placeholder="Resumen del trabajo realizado" /></label>
              </div>
              <label className="mt-3 grid gap-1 text-xs font-semibold text-brand-muted">Bloqueos o novedades<textarea className="form-control min-h-20 resize-none" value={blockers} onChange={(event) => setBlockers(event.target.value)} placeholder="Inconvenientes técnicos, falta de repuestos..." /></label>
              <button type="button" className="primary-button mt-4 inline-flex h-10 items-center gap-2 rounded-xl px-5 text-xs font-bold text-white disabled:opacity-50" onClick={submitProgress} disabled={isPending || !validProgress}><ClipboardPen className="h-4 w-4" aria-hidden="true" />Registrar avance</button>
            </div></details>
          </fieldset>}
          <details className="workshop-progress-log"><summary>Ver reportes de avance</summary>{progressHistory}</details>
          <WorkOrderAlertsPanel workOrder={workOrder} active={active && showingExecution && followUpOpen} />
          {isSupervisor && <WorkOrderHistoryPanel workOrder={workOrder} active={active && showingExecution && followUpOpen} onState={onHistoryState} />}
        </div>
      </details>}

    </section>
  );
};

export default WorkOrderMechanicPanel;
