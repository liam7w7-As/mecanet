import { getQuotationGrossTotal, QUOTATION_ARCHIVE_DAYS } from '@unithor/shared';
import { Archive, ArchiveRestore, CalendarDays, Coins, Eye, FileDown, FileText, LoaderCircle, Pencil, Wrench, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';

import { AnimateIcon, AnimatedTableRow } from '../../components/animate-ui';
import ListExportButtons from '../../components/common/ListExportButtons';
import ModalHeader from '../../components/common/ModalHeader';
import Pagination from '../../components/common/Pagination';
import PdfPreviewModal from '../../components/common/PdfPreviewModal';
import PaymentFormModal from '../../components/quotations/PaymentFormModal';
import QuotationDateFilter from '../../components/quotations/QuotationDateFilter';
import QuotationDetailModal from '../../components/quotations/QuotationDetailModal';
import QuotationEditModal from '../../components/quotations/QuotationEditModal';
import QuotationStatusBadge from '../../components/quotations/QuotationStatusBadge';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useModalOverlay } from '../../hooks/useModalOverlay';
import { useArchiveQuotationMutation, useQuotation, useQuotations, useUnarchiveQuotationMutation } from '../../hooks/useQuotations';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp, formatDate, formatTime } from '../../lib/formatters';
import { hasUserPermission } from '../../lib/permissions';
import { getQuotationAttention } from '../../lib/quotation-attention';
import { useAuthStore } from '../../stores/auth.store';

import type { Quotation } from '../../types/entities';
import type { QuotationOrigin, QuotationStatus } from '@unithor/shared';

type StatusFilter = QuotationStatus | 'all' | 'sin_ot' | 'archived';
const MOBILE_QUERY = '(max-width: 1023px)';

const STATUS_FILTERS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'all', label: 'Todas' },
  { value: 'sin_ot', label: 'Sin OT' },
  { value: 'por_pagar', label: 'Por pagar' },
  { value: 'parcial', label: 'Abono parcial' },
  { value: 'total', label: 'Pagadas total' },
  { value: 'por_verificar', label: 'Por verificar' },
  { value: 'archived', label: 'Archivadas' },
];

const QuotationSkeleton = () => (
  <>
    {Array.from({ length: 6 }, (_, index) => (
      <tr key={index} className="commercial-skeleton" aria-hidden="true">
        {Array.from({ length: 7 }, (_, cell) => (
          <td key={cell}><div className="h-4 animate-pulse rounded bg-brand-pale" /></td>
        ))}
      </tr>
    ))}
  </>
);

const QuotationEditLoadDialog = ({ loading, error, onClose, onRetry }: {
  loading: boolean;
  error: unknown;
  onClose: () => void;
  onRetry: () => void;
}) => {
  const setOverlayNode = useModalOverlay({ isOpen: true, onClose });

  return createPortal(
    <div className="reception-edit-overlay reference-modal-overlay">
      <button type="button" className="reception-edit-backdrop" onClick={onClose}
        aria-label="Cerrar carga de cotización" tabIndex={-1} />
      <section role="dialog" aria-modal="true" aria-labelledby="quotation-edit-load-title"
        aria-busy={loading} tabIndex={-1} ref={setOverlayNode}
        className="reception-edit-dialog reference-dialog commercial-form-dialog">
        <ModalHeader id="quotation-edit-load-title" title="Editar cotización" onClose={onClose} />
        <div className="reception-edit-body">
          {loading ? (
            <p role="status" className="flex items-center gap-2 text-sm text-brand-muted">
              <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
              Cargando cotización para editar…
            </p>
          ) : (
            <p role="alert" className="text-sm text-brand-coralInk">
              {getApiErrorMessage(error, 'No fue posible cargar la cotización para editar.')}
            </p>
          )}
        </div>
        <footer className="reception-edit-footer">
          <div>
            <button type="button" className="reception-secondary-button" onClick={onClose}>Cancelar</button>
            {!loading && <button type="button" className="reception-primary-button" onClick={onRetry}>Reintentar</button>}
          </div>
        </footer>
      </section>
    </div>,
    document.body,
  );
};

const ArchiveConfirmation = ({ quotation, onClose }: { quotation: Quotation; onClose: () => void }) => {
  const archive = useArchiveQuotationMutation();
  const restore = useUnarchiveQuotationMutation();
  const restoring = Boolean(quotation.archivedAt);
  const action = restoring ? restore : archive;
  const Icon = restoring ? ArchiveRestore : Archive;
  const setOverlayNode = useModalOverlay({ isOpen: true, onClose, isPending: action.isPending });

  return createPortal(
    <div className="reception-edit-overlay reference-modal-overlay">
      <button type="button" className="reception-edit-backdrop" tabIndex={-1} aria-label="Cerrar confirmación"
        disabled={action.isPending} onClick={onClose} />
      <section role="dialog" aria-modal="true" aria-labelledby="archive-quotation-title" tabIndex={-1}
        ref={setOverlayNode} className="reference-dialog commercial-archive-dialog">
        <ModalHeader id="archive-quotation-title" badge={<Icon aria-hidden="true" />}
          title={`¿${restoring ? 'Desarchivar' : 'Archivar'} ${quotation.codigo}?`}
          description={restoring ? 'Volverá al listado de cotizaciones activas.' : 'Se moverá a Archivadas sin eliminar sus datos.'}
          onClose={onClose} closeDisabled={action.isPending} />
        {action.isError && <p role="alert" className="px-5 text-sm text-brand-coralInk">{getApiErrorMessage(action.error)}</p>}
        <footer className="reference-dialog-footer">
          <button type="button" className="secondary-button" disabled={action.isPending} onClick={onClose}>Cancelar</button>
          <button type="button" className="primary-button" disabled={action.isPending}
            onClick={() => action.mutate(quotation.id, { onSuccess: onClose })}>
            {action.isPending && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {restoring ? 'Confirmar desarchivo' : 'Confirmar archivo'}
          </button>
        </footer>
      </section>
    </div>,
    document.body,
  );
};

export const QuotationsPage = ({ origin = 'general' }: { origin?: QuotationOrigin }) => {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const isDp = origin === 'dp';
  const quoteModule = isDp ? 'cotizaciones_dp' : 'comercial';
  const [isMobile, setIsMobile] = useState(() => window.matchMedia(MOBILE_QUERY).matches);
  const showFilters = !isDp || !isMobile;
  const [search, setSearch] = useState('');
  const [selectedStatus, setStatus] = useState<StatusFilter>('all');
  const status = showFilters ? selectedStatus : 'all';
  const [page, setPage] = useState(1);
  const [fechaDesde, setFechaDesde] = useState('');
  const [fechaHasta, setFechaHasta] = useState('');
  const [previewQuotationId, setPreviewQuotationId] = useState<number | null>(null);
  const [paymentQuotation, setPaymentQuotation] = useState<{ id: number; codigo: string; saldoPendiente: number } | null>(null);
  const [detailQuotationId, setDetailQuotationId] = useState<number | null>(null);
  const [editQuotationId, setEditQuotationId] = useState<number | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<Quotation | null>(null);
  const debouncedSearch = useDebouncedValue(search, 350);
  const filters = {
    origen: origin,
    page,
    pageSize: 20,
    search: (showFilters && debouncedSearch) || undefined,
    estadoPago: status === 'all' || status === 'sin_ot' || status === 'archived' ? undefined : status,
    workOrderLinked: status === 'sin_ot' ? false : undefined,
    archiveStatus: status === 'archived' ? 'archived' : 'active',
    fechaDesde: (showFilters && fechaDesde) || undefined,
    fechaHasta: (showFilters && fechaHasta) || undefined,
  } satisfies Parameters<typeof useQuotations>[0];
  const quotationsQuery = useQuotations(filters);
  // Detalle completo para la vista previa: la lista no trae ítems,
  // el diseño de vista previa necesita ítems y totales completos.
  const previewQuery = useQuotation(previewQuotationId ?? 0);
  // Detalle completo para edición: igual que previewQuery, la lista no incluye ítems.
  const editQuery = useQuotation(editQuotationId ?? 0);
  const canCreate = Boolean(user && hasUserPermission(user, quoteModule, 'create'));
  const canPay = Boolean(user && (hasUserPermission(user, 'comercial', 'create') || hasUserPermission(user, 'finanzas', 'create')));
  const canEdit = Boolean(user && hasUserPermission(user, quoteModule, 'update'));
  const canConvert = Boolean(user && (canEdit || hasUserPermission(user, 'taller', 'create')));
  const pageTotal = quotationsQuery.data?.items.reduce((sum, quotation) => sum + getQuotationGrossTotal(Number(quotation.total)), 0);

  useEffect(() => {
    if (!isDp) return;
    const media = window.matchMedia(MOBILE_QUERY);
    const update = () => setIsMobile(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [isDp]);

  useEffect(() => setPage(1), [debouncedSearch, fechaDesde, fechaHasta, showFilters, status]);

  return (
    <div className="commercial-board">
      <header className="commercial-heading">
        <h1>{isDp ? 'Cotizaciones D&P' : 'Comercial y Cotizaciones'}</h1>
        {!isDp && user && hasUserPermission(user, 'cotizaciones_dp', 'read') && (
          <Link to="/quotations/dp">Cotizaciones D&amp;P</Link>
        )}
      </header>
      {(showFilters || canCreate) && (
        <div className="commercial-toolbar">
          {showFilters && (
            <div className="commercial-search">
              <input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
                aria-label="Buscar cotizaciones" placeholder="COT o nombre del cliente" />
              {search && (
                <button type="button" aria-label="Limpiar búsqueda" onClick={() => setSearch('')}>
                  <X aria-hidden="true" />
                </button>
              )}
              <QuotationDateFilter from={fechaDesde} to={fechaHasta} onApply={(from, to) => {
                setFechaDesde(from); setFechaHasta(to); setPage(1);
              }} />
            </div>
          )}
          {canCreate && (
            <Link to={isDp ? '/quotations/new-dp' : '/quotations/new'} className="commercial-new">
              Nueva Cotización
            </Link>
          )}
        </div>
      )}
      {showFilters && (
        <div className="commercial-status-filters" role="tablist" aria-label="Filtrar cotizaciones por estado">
          {STATUS_FILTERS.map(({ value, label }) => (
            <button key={value} type="button" role="tab" aria-selected={status === value}
              title={value === 'archived' ? 'Archivadas manualmente o con vigencia vencida, sin OT ni abonos' : label}
              tabIndex={value === status ? 0 : -1}
              onKeyDown={(event) => {
                const tabs = event.currentTarget.parentElement?.querySelectorAll('button');
                if (!tabs) return;
                const index = STATUS_FILTERS.findIndex((item) => item.value === value);
                const offset = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
                if (!offset && event.key !== 'Home' && event.key !== 'End') return;
                event.preventDefault();
                const target = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
                  : (index + offset + tabs.length) % tabs.length;
                tabs[target].focus();
                setStatus(STATUS_FILTERS[target].value);
              }}
              onClick={() => setStatus(value)}>
              {label}
            </button>
          ))}
        </div>
      )}
      {showFilters && (fechaDesde || fechaHasta) && <div className="commercial-date-context"><CalendarDays aria-hidden="true" /><span>{fechaDesde ? formatDate(fechaDesde + 'T12:00:00') : 'Desde el inicio'} — {fechaHasta ? formatDate(fechaHasta + 'T12:00:00') : 'Sin fecha final'}</span><button type="button" aria-label="Quitar filtro de fechas" onClick={() => { setFechaDesde(''); setFechaHasta(''); }}><X aria-hidden="true" /></button></div>}
      <div className="commercial-results-context">
        <span><strong>{quotationsQuery.data?.total ?? 0}</strong> cotizaciones{showFilters && ` · ${STATUS_FILTERS.find((filter) => filter.value === status)?.label}`}</span>
        <div className="commercial-results-actions">
          {pageTotal !== undefined && !quotationsQuery.isError && !quotationsQuery.isPlaceholderData && <span className="commercial-view-total">{quotationsQuery.data?.total === quotationsQuery.data?.items.length ? 'Total cotizado' : 'Total de esta página'} <b>{formatClp(pageTotal)}</b></span>}
          <ListExportButtons
            target="quotations"
            filters={filters}
            disabled={quotationsQuery.isPending || quotationsQuery.isError}
          />
        </div>
      </div>
      <section className="commercial-register" aria-label="Listado de cotizaciones">
        {(quotationsQuery.isError || previewQuery.isError) && <div className="border-b border-brand-coral/30 bg-brand-coralPale px-4 py-3 text-sm text-brand-coralInk" role="alert">{getApiErrorMessage(quotationsQuery.error ?? previewQuery.error, 'No fue posible completar la operación.')}</div>}

        {canEdit && archiveTarget && (
          <ArchiveConfirmation quotation={archiveTarget} onClose={() => setArchiveTarget(null)} />
        )}
        <div className="commercial-table-frame">
          <table className="commercial-table" aria-label="Cotizaciones">
            <thead className="sr-only">
              <tr>
                <th>N°</th><th>Código COT</th><th>Cliente</th><th>Estado pago</th><th>Emitida</th>
                <th>Total</th><th>Abonado</th><th>Saldo</th><th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {quotationsQuery.isPending ? <QuotationSkeleton /> : quotationsQuery.data?.items.map((quotation, index) => {
                const total = getQuotationGrossTotal(Number(quotation.total));
                const balance = Math.max(0, total - Number(quotation.pagado));
                const rowNumber = (page - 1) * (quotationsQuery.data?.pageSize ?? 20) + index + 1;
                const vehicle = quotation.vehicle;
                const plate = vehicle?.patente ?? (isDp ? quotation.dpVehicleRef : undefined);
                const description = [vehicle?.marca, vehicle?.modelo].filter(Boolean).join(' · ');
                const date = formatDate(quotation.createdAt);
                const time = formatTime(quotation.createdAt);
                const advisor = quotation.asesor?.nombre;
                const attention = status === 'archived' ? null : getQuotationAttention(quotation);
                return (
                  <AnimatedTableRow
                    key={quotation.id}
                    delay={index * 0.02}
                    enableHover={false}
                    tabIndex={0}
                    aria-label={`Cotización ${quotation.codigo}`}
                    onClick={(event) => { if (event.target instanceof Element && !event.target.closest('button, a, input, select')) setDetailQuotationId(quotation.id); }}
                    onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); setDetailQuotationId(quotation.id); } }}
                    data-attention={attention?.kind}
                  >
                    <td className="sr-only">{rowNumber}</td>
                    <td className="commercial-identity">
                      <Link to={`/quotations/${quotation.id}`} title={`${quotation.codigo} · N° ${rowNumber}`}
                        onClick={(event) => {
                          if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
                            event.preventDefault();
                            setDetailQuotationId(quotation.id);
                          }
                        }}>
                        {quotation.codigo}
                      </Link>
                      <span className="commercial-secondary" title={[`${date} ${time}`, advisor].filter(Boolean).join(' · ')}>
                        <time dateTime={quotation.createdAt}>{date}</time>{advisor && ` · ${advisor}`}
                      </span>
                      {quotation.workOrder ? (
                        <Link to={`/work-orders/${quotation.workOrder.id}`} className="commercial-linked-order" title={quotation.workOrder.codigo}>
                          {quotation.workOrder.codigo}
                        </Link>
                      ) : quotation.workOrderId === null && <span>Sin OT</span>}
                      {status === 'archived' ? (
                        <span className="commercial-alert">{quotation.archivedAt ? 'Archivada manualmente' : 'Vigencia vencida'}</span>
                      ) : attention && (
                        <span className="commercial-alert">
                          {attention.kind === 'linked' ? `OT sin actividad: ${attention.days} días` : attention.kind === 'fading' ? `Se archivará en ${(quotation.validezDias ?? QUOTATION_ARCHIVE_DAYS) - attention.days} días` : `Sin OT: ${attention.days} días`}
                        </span>
                      )}
                    </td>
                    <td className="commercial-identity">
                      <span title={quotation.client?.nombre}>{quotation.client?.nombre ?? 'Sin cliente'}</span>
                      <span title={quotation.client?.rut ?? undefined}>{quotation.client?.rut ?? 'Sin identificación'}</span>
                      {plate && (
                        <span className="commercial-secondary" title={[plate, description].filter(Boolean).join(' · ')}>
                          <span>{plate}</span>{description && ` · ${description}`}
                        </span>
                      )}
                    </td>
                    <td data-payment-status={quotation.estadoPago}>
                      <QuotationStatusBadge status={quotation.estadoPago} />
                    </td>
                    <td className="sr-only">{date} {time}</td>
                    <td data-label="Total">{formatClp(total)}</td>
                    <td data-label="Abonado">{formatClp(quotation.pagado)}</td>
                    <td data-label="Saldo">{formatClp(balance)}</td>
                    <td className="commercial-actions">
                      <div>
                        {canEdit && status === 'archived' && quotation.archivedAt && (
                          <button type="button" title="Desarchivar cotización" aria-label={`Desarchivar ${quotation.codigo}`} onClick={() => setArchiveTarget(quotation)}>
                            <ArchiveRestore className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                        {canEdit && status !== 'archived' && quotation.workOrderId === null && Number(quotation.pagado) === 0 && quotation.estadoPago === 'por_pagar' && (
                          <button type="button" title="Archivar cotización" aria-label={`Archivar ${quotation.codigo}`} onClick={() => setArchiveTarget(quotation)}>
                            <Archive className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                        {canPay && balance > 0 && status !== 'archived' && (
                          <button
                            type="button"
                            onClick={() => setPaymentQuotation({ id: quotation.id, codigo: quotation.codigo, saldoPendiente: balance })}
                            aria-label={`Abonar a ${quotation.codigo}`}
                            title="Registrar abono"
                          >
                            <AnimateIcon variant="bounce" animateOnHover>
                              <Coins className="h-4 w-4" aria-hidden="true" />
                            </AnimateIcon>
                          </button>
                        )}
                        {canEdit && (
                          quotation.estadoPago === 'total' ? (
                            <button
                              type="button"
                              disabled
                              aria-label={`Editar ${quotation.codigo} deshabilitado`}
                              title="Cotización pagada"
                            >
                              <Pencil className="h-4 w-4" aria-hidden="true" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              aria-label={`Editar ${quotation.codigo}`}
                              title="Editar"
                              onClick={() => setEditQuotationId(quotation.id)}
                              disabled={editQuery.isPending && editQuotationId === quotation.id}
                            >
                              {editQuery.isPending && editQuotationId === quotation.id
                                ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                                : <AnimateIcon variant="wiggle" animateOnHover><Pencil className="h-4 w-4" aria-hidden="true" /></AnimateIcon>
                              }
                            </button>
                          )
                        )}
                        {canConvert && quotation.workOrderId === null && !quotation.archivedAt && (
                          <button type="button" onClick={() => navigate(`/quotations/${quotation.id}/convert-to-ot`)} aria-label={`Convertir ${quotation.codigo} a OT`} title="Convertir a OT">
                            <AnimateIcon variant="spin" animateOnHover><Wrench className="h-4 w-4" aria-hidden="true" /></AnimateIcon>
                          </button>
                        )}
                        <button type="button" onClick={() => setPreviewQuotationId(quotation.id)} disabled={previewQuery.isPending && previewQuotationId === quotation.id} aria-label={`Vista previa PDF de ${quotation.codigo}`} title="Vista previa / Descargar PDF (mismo diseño)">
                          {previewQuery.isPending && previewQuotationId === quotation.id ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : <AnimateIcon variant="bounce" animateOnHover><FileDown className="h-4 w-4" aria-hidden="true" /></AnimateIcon>}
                        </button>
                        <button type="button" onClick={() => setDetailQuotationId(quotation.id)} aria-label={`Ver detalle de ${quotation.codigo}`} title="Ver detalle">
                          <AnimateIcon variant="hover-lift" animateOnHover>
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          </AnimateIcon>
                        </button>
                      </div>
                    </td>
                  </AnimatedTableRow>
                );
              })}
            </tbody>
          </table>
        </div>
        {!quotationsQuery.isPending && quotationsQuery.data?.items.length === 0 && <div className="flex min-h-56 flex-col items-center justify-center px-4 text-center"><FileText className="h-10 w-10 text-brand-muted/40" aria-hidden="true" /><p className="mt-3 font-semibold text-brand-ink">{status === 'archived' ? 'No hay cotizaciones archivadas' : 'No se encontraron cotizaciones'}</p>{showFilters && <><p className="mt-1 text-sm text-brand-muted">Cambie los filtros o emita el primer presupuesto.</p><button type="button" className="commercial-reset" onClick={() => { setSearch(''); setStatus('all'); setFechaDesde(''); setFechaHasta(''); }}>Limpiar filtros</button></>}</div>}
        <Pagination page={page} totalPages={quotationsQuery.data?.totalPages ?? 0} total={quotationsQuery.data?.total ?? 0} onPageChange={setPage} />
      </section>


      {editQuotationId !== null && !editQuery.data && (
        <QuotationEditLoadDialog
          loading={editQuery.isPending || editQuery.isFetching}
          error={editQuery.error}
          onClose={() => setEditQuotationId(null)}
          onRetry={() => void editQuery.refetch()}
        />
      )}
      {editQuotationId !== null && editQuery.data && (
        <QuotationEditModal
          quotation={editQuery.data}
          onClose={() => setEditQuotationId(null)}
        />
      )}

      {paymentQuotation && (
        <PaymentFormModal
          quotationId={paymentQuotation.id}
          codigo={paymentQuotation.codigo}
          saldoPendiente={paymentQuotation.saldoPendiente}
          onClose={() => setPaymentQuotation(null)}
        />
      )}

      {detailQuotationId !== null && (
        <QuotationDetailModal
          quotationId={detailQuotationId}
          onClose={() => setDetailQuotationId(null)}
        />
      )}

      {previewQuotationId !== null && previewQuery.data && (
        <PdfPreviewModal
          type="quotation"
          quotation={previewQuery.data}
          onClose={() => setPreviewQuotationId(null)}
        />
      )}
    </div>
  );
};

export default QuotationsPage;
