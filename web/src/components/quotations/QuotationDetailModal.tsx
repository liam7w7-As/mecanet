import {
  getQuotationGrossTotal,
  type CatalogType,
  type ItemOperationalStatus,
  type QuotationItemInput,
} from '@unithor/shared';
import { Boxes, Check, CheckCircle2, ChevronDown, ChevronUp, Clock, DollarSign, Download, LoaderCircle, Lock, Pencil, Plus, ThumbsDown, ThumbsUp, Wrench, X, Zap } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';

import PaymentFormModal from './PaymentFormModal';
import PaymentStatusBadge from './PaymentStatusBadge';
import QuotationStatusBadge from './QuotationStatusBadge';
import { useCatalogItems } from '../../hooks/useCatalog';
import { useModalOverlay } from '../../hooks/useModalOverlay';
import { useQuotationPayments } from '../../hooks/usePayments';
import { useQuotation, useUpdateQuotationMutation } from '../../hooks/useQuotations';
import { useSalesAccessRecord } from '../../hooks/useSalesAccessRecord';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp, formatDate, formatDateTime } from '../../lib/formatters';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';
import { notifyError, notifySuccess } from '../../stores/toast.store';
import CurrencyInput from '../common/CurrencyInput';
import CustomerEmailPanel from '../common/CustomerEmailPanel';
import ModalHeader from '../common/ModalHeader';
import PdfPreviewModal from '../common/PdfPreviewModal';

import type { CatalogItem, QuotationItem } from '../../types/entities';



export type ItemApprovalStatus = 'aprobado' | 'pendiente' | 'rechazado' | 'normal';

export const parseItemApproval = (notas: string | null | undefined): ItemApprovalStatus => {
  if (!notas) return 'normal';
  if (notas.includes('[Sugerido: Pendiente]')) return 'pendiente';
  if (notas.includes('[Sugerido: Aprobado]')) return 'aprobado';
  if (notas.includes('[Sugerido: Rechazado]')) return 'rechazado';
  return 'normal';
};

export const cleanItemNote = (notas: string | null | undefined): string => {
  if (!notas) return '';
  return notas
    .replace(/\[Sugerido: (Pendiente|Aprobado|Rechazado)\]\s*/g, '')
    .trim();
};

const formatItemNoteWithApproval = (
  status: 'aprobado' | 'pendiente' | 'rechazado',
  rawNote: string,
): string => {
  const clean = cleanItemNote(rawNote);
  const tag =
    status === 'pendiente'
      ? '[Sugerido: Pendiente]'
      : status === 'aprobado'
        ? '[Sugerido: Aprobado]'
        : '[Sugerido: Rechazado]';
  return clean ? `${tag} ${clean}` : tag;
};

const getInitials = (name?: string | null): string => {
  if (!name) return 'CL';
  const clean = name.trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'CL';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
};

// Keep commercial line identity so OT synchronization preserves labor and timers.
const toItemInput = (item: QuotationItem): QuotationItemInput => ({
  id: item.id,
  catalogItemId: item.catalogItemId,
  descripcion: item.descripcion,
  tipoLinea: item.tipoLinea,
  division: item.division ?? undefined,
  subtipo: item.subtipo ?? undefined,
  unidadMedida: item.unidadMedida,
  cantidad: Number(item.cantidad),
  precioUnitario: Number(item.precioUnitario),
  descuentoTipo: item.descuentoTipo ?? null,
  descuentoValor: Number(item.descuentoValor ?? 0),
  estadoOperativo: item.estadoOperativo,
  notasOperativas: item.notasOperativas,
});

interface QuotationDetailModalProps {
  quotationId: number;
  onClose: () => void;
}

export const QuotationDetailModal = ({
  quotationId,
  onClose,
}: QuotationDetailModalProps) => {
  useSalesAccessRecord('quotation', quotationId, onClose);
  const user = useAuthStore((state) => state.user);
  const quotationQuery = useQuotation(quotationId);
  const paymentsQuery = useQuotationPayments(quotationId);
  const updateMutation = useUpdateQuotationMutation();
  const navigate = useNavigate();
  const [leaveAction, setLeaveAction] = useState<string | null>(null);

  // Filter tabs: 'todos', 'DP', 'ACC', 'MEC'
  const [activeCategory, setActiveCategory] = useState<'todos' | 'DP' | 'ACC' | 'MEC'>('todos');

  // Inline editing state for service price
  const [editingPriceIndex, setEditingPriceIndex] = useState<number | null>(null);
  const [newPriceValue, setNewPriceValue] = useState<string>('');

  // Sub-modal triggers
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showPdfModal, setShowPdfModal] = useState(false);
  const [showAddSuggestedForm, setShowAddSuggestedForm] = useState(false);
  const [showPaymentsHistory, setShowPaymentsHistory] = useState(false);

  // Suggested item form state
  const [suggestedType, setSuggestedType] = useState<CatalogType>('parte');
  const [suggestedCatalogItemId, setSuggestedCatalogItemId] = useState<number | null>(null);
  const [suggestedDescripcion, setSuggestedDescripcion] = useState('');
  const [suggestedCantidad, setSuggestedCantidad] = useState('1');
  const [suggestedPrecio, setSuggestedPrecio] = useState('');
  const [suggestedMotivo, setSuggestedMotivo] = useState('');
  const [catalogSearch, setCatalogSearch] = useState('');

  // Catalog search for suggesting items
  const catalogQuery = useCatalogItems({
    search: catalogSearch || undefined,
    tipo: suggestedType,
    pageSize: 8,
  });

  const quotation = quotationQuery.data;
  const summary = paymentsQuery.data;

  // Permissions
  const canUpdate = Boolean(user && hasUserPermission(user, 'comercial', 'update'));
  const canPay = Boolean(user && (hasUserPermission(user, 'comercial', 'create') || hasUserPermission(user, 'finanzas', 'create')));
  const canViewWorkOrder = Boolean(user && hasUserPermission(user, 'taller', 'read'));
  const canManageWork = canViewWorkOrder && Boolean(user && ['desarrollador', 'admin', 'jefe'].includes(user.role));
  // All four actions replace items through PATCH /quotations/:id.
  const canEditItems = canUpdate && Boolean(quotation) && quotation?.estadoPago !== 'total'
    && quotation?.workOrder?.estado !== 'entregada' && quotation?.workOrder?.estado !== 'cancelada';
  const canCheckDelivery = canEditItems;
  const canEditPrice = canEditItems;
  const canSuggest = canEditItems;
  const canApprove = canEditItems;
  const canConvert = Boolean(
    user && (hasUserPermission(user, 'comercial', 'update') || hasUserPermission(user, 'taller', 'create')),
  );

  const rawItems = quotation?.items ?? [];

  // Categorize items
  const categorizedItems = useMemo(() => {
    return rawItems.map((item, index) => {
      const tipo = item.tipoLinea ?? item.catalogItem?.tipo ?? 'parte';
      const division = item.division ?? (tipo === 'parte' ? 'ACC' : 'MEC');
      const approval = parseItemApproval(item.notasOperativas);
      const cleanNote = cleanItemNote(item.notasOperativas);
      return {
        ...item,
        originalIndex: index,
        computedType: tipo,
        computedDivision: division as 'DP' | 'ACC' | 'MEC',
        approval,
        cleanNote,
      };
    });
  }, [rawItems]);

  const filteredItems = useMemo(() => {
    if (activeCategory === 'todos') return categorizedItems;
    return categorizedItems.filter((item) => item.computedDivision === activeCategory);
  }, [categorizedItems, activeCategory]);

  // Counts
  const counts = useMemo(() => {
    return {
      todos: categorizedItems.length,
      DP: categorizedItems.filter((i) => i.computedDivision === 'DP').length,
      ACC: categorizedItems.filter((i) => i.computedDivision === 'ACC').length,
      MEC: categorizedItems.filter((i) => i.computedDivision === 'MEC').length,
      pendientesAprobacion: categorizedItems.filter((i) => i.approval === 'pendiente').length,
    };
  }, [categorizedItems]);

  // Financial calculations
  const total = summary?.total ?? getQuotationGrossTotal(Number(quotation?.total ?? 0));
  const paid = Number(summary?.pagado ?? quotation?.pagado ?? 0);
  const balance = summary?.saldoPendiente ?? Math.max(0, total - paid);
  const paidPercent = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;

  // Toggle delivery / application on vehicle
  const handleToggleDelivered = (itemIndex: number) => {
    if (!quotation || !canCheckDelivery || updateMutation.isPending) return;
    const currentStatus = rawItems[itemIndex]?.estadoOperativo;
    const nextStatus: ItemOperationalStatus = currentStatus === 'completado' ? 'pendiente' : 'completado';

    const updatedItems = rawItems.map((item, idx) => ({
      ...toItemInput(item),
      ...(idx === itemIndex ? { estadoOperativo: nextStatus } : {}),
    }));

    updateMutation.mutate(
      { id: quotation.id, data: { items: updatedItems } },
      {
        onSuccess: () => {
          notifySuccess(
            nextStatus === 'completado'
              ? 'Concepto marcado como entregado / aplicado al vehículo.'
              : 'Concepto marcado como pendiente.',
          );
        },
        onError: (err) => notifyError(getApiErrorMessage(err, 'No fue posible actualizar el estado.')),
      },
    );
  };

  // Adjust prices with the same commercial permission required by the endpoint.
  const handleSavePrice = (itemIndex: number) => {
    if (!quotation || !canEditPrice || updateMutation.isPending) return;
    const numericPrice = Number(newPriceValue);
    if (isNaN(numericPrice) || numericPrice < 0) {
      notifyError('El precio ingresado debe ser válido y mayor o igual a 0.');
      return;
    }

    const updatedItems = rawItems.map((item, idx) => ({
      ...toItemInput(item),
      ...(idx === itemIndex ? { precioUnitario: numericPrice } : {}),
    }));

    updateMutation.mutate(
      { id: quotation.id, data: { items: updatedItems } },
      {
        onSuccess: () => {
          notifySuccess(`Precio actualizado a ${formatClp(numericPrice)} correctamente.`);
          setEditingPriceIndex(null);
        },
        onError: (err) => notifyError(getApiErrorMessage(err, 'No fue posible actualizar el precio.')),
      },
    );
  };

  // Customer approval decision for suggested items
  const handleCustomerApproval = (itemIndex: number, decision: 'aprobado' | 'rechazado') => {
    if (!quotation || !canApprove || updateMutation.isPending) return;
    const target = rawItems[itemIndex];
    if (!target) return;

    const newNote = formatItemNoteWithApproval(decision, target.notasOperativas ?? '');

    const updatedItems: QuotationItemInput[] = rawItems.map((item, idx) => ({
      ...toItemInput(item),
      ...(idx === itemIndex ? {
        notasOperativas: newNote,
        // Keep a rejected suggestion for traceability, without a charge.
        ...(decision === 'rechazado' ? {
          precioUnitario: 0,
          descuentoTipo: null,
          descuentoValor: 0,
          estadoOperativo: 'omitido' as const,
        } : {}),
      } : {}),
    }));

    updateMutation.mutate(
      { id: quotation.id, data: { items: updatedItems } },
      {
        onSuccess: () => {
          notifySuccess(
            decision === 'aprobado'
              ? 'Ítem aprobado por el cliente e integrado al presupuesto.'
              : 'Ítem marcado como rechazado por el cliente (sin cobro).',
          );
        },
        onError: (err) => notifyError(getApiErrorMessage(err, 'No fue posible registrar la decisión.')),
      },
    );
  };

  // Add suggested item from workshop
  const handleAddSuggestedItem = (event: React.FormEvent) => {
    event.preventDefault();
    if (!quotation || !canSuggest || updateMutation.isPending) return;

    if (!suggestedDescripcion.trim()) {
      notifyError('Ingrese una descripción para el concepto.');
      return;
    }
    const qty = Number(suggestedCantidad);
    const price = Number(suggestedPrecio);
    if (isNaN(qty) || !Number.isInteger(qty) || qty <= 0) {
      notifyError('La cantidad debe ser mayor a 0.');
      return;
    }
    if (isNaN(price) || price < 0) {
      notifyError('El precio debe ser un número válido.');
      return;
    }

    const note = formatItemNoteWithApproval(
      'pendiente',
      suggestedMotivo ? `Diagnóstico: ${suggestedMotivo.trim()}` : '',
    );

    const newItem: QuotationItemInput = {
      catalogItemId: suggestedCatalogItemId,
      descripcion: suggestedDescripcion.trim(),
      tipoLinea: suggestedType,
      unidadMedida: 'unidad',
      cantidad: qty,
      precioUnitario: price,
      estadoOperativo: 'pendiente',
      notasOperativas: note,
    };

    const updatedItems: QuotationItemInput[] = [
      ...rawItems.map(toItemInput),
      newItem,
    ];

    updateMutation.mutate(
      { id: quotation.id, data: { items: updatedItems } },
      {
        onSuccess: () => {
          notifySuccess('Concepto sugerido agregado. Queda pendiente de aprobación del cliente.');
          setShowAddSuggestedForm(false);
          setSuggestedCatalogItemId(null);
          setSuggestedDescripcion('');
          setSuggestedCantidad('1');
          setSuggestedPrecio('');
          setSuggestedMotivo('');
          setCatalogSearch('');
          setSuggestedType('parte');
        },
        onError: (err) => notifyError(getApiErrorMessage(err, 'No fue posible agregar el concepto.')),
      },
    );
  };

  const handleSelectCatalogItem = (item: CatalogItem) => {
    setSuggestedCatalogItemId(item.id);
    setSuggestedDescripcion(item.nombre);
    setSuggestedPrecio(String(item.precio));
    setSuggestedType(item.tipo);
  };

  const dirty = (editingPriceIndex !== null && newPriceValue !== String(rawItems[editingPriceIndex]?.precioUnitario ?? ''))
    || Boolean(suggestedCatalogItemId || suggestedDescripcion || suggestedPrecio || suggestedMotivo || catalogSearch || suggestedCantidad !== '1' || suggestedType !== 'parte');
  const leave = (action: string): void => {
    onClose();
    if (action !== 'close') navigate(action);
  };
  const requestLeave = (action: string): void => {
    if (updateMutation.isPending || showPaymentModal || showPdfModal) return;
    if (dirty) setLeaveAction(action);
    else leave(action);
  };
  const close = (): void => requestLeave('close');
  useEffect(() => {
    if (!dirty && !updateMutation.isPending) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, updateMutation.isPending]);
  const setPanelNode = useModalOverlay({ isOpen: true, onClose: close, isPending: updateMutation.isPending });
  return createPortal(
    <div className="reference-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 md:p-6">
      {/* Backdrop */}
      <button
        type="button"
        className="fixed inset-0 bg-[#18273c55] backdrop-blur-sm transition-opacity"
        aria-label="Cerrar modal de detalle"
        onClick={close} disabled={updateMutation.isPending}
      />

      {/* Modal Dialog */}
      <motion.section
        initial={{ opacity: 0, scale: 0.97, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 16 }}
        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
        className="reference-dialog commercial-detail-dialog relative z-10 flex max-h-[92vh] w-full max-w-[850px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl border border-brand-line"
        role="dialog"
        tabIndex={-1}
        ref={setPanelNode}
        aria-modal={!showPaymentModal && !showPdfModal}
        aria-hidden={showPaymentModal || showPdfModal || undefined}
        aria-labelledby={quotation ? 'quotation-detail-code' : 'quotation-detail-title'}
      >
        <ModalHeader id="quotation-detail-title" title="Detalle de cotización" onClose={close} closeLabel="Cerrar cotización" closeDisabled={updateMutation.isPending} />

        {/* Modal Scrollable Body */}
        <div className="commercial-detail-body min-h-0 flex-1 overflow-y-auto p-5 space-y-5">
          {quotationQuery.isPending && (
            <div className="flex min-h-64 items-center justify-center">
              <LoaderCircle className="h-8 w-8 animate-spin text-brand-primaryInk" aria-label="Cargando datos" />
            </div>
          )}

          {quotationQuery.isError && (
            <div className="rounded-xl border border-brand-coral/30 bg-brand-coralPale p-4 text-sm text-brand-coralInk">
              <p className="font-bold">Error al cargar la cotización</p>
              <p className="mt-1">{getApiErrorMessage(quotationQuery.error, 'No fue posible cargar el detalle.')}</p>
            </div>
          )}

          {quotation && (
            <>
              <div className="commercial-detail-hero" data-payment-status={quotation.estadoPago}>
                <div><span>Cotización</span><h3 id="quotation-detail-code">{quotation.codigo}</h3><small>Emitida el {formatDate(quotation.createdAt)}</small></div>
                <QuotationStatusBadge status={quotation.estadoPago} />
                {quotation.workOrder && (canViewWorkOrder ? <Link to={`/work-orders/${quotation.workOrder.id}`} onClick={(event) => { event.preventDefault(); requestLeave(`/work-orders/${quotation.workOrder!.id}`); }}><Wrench aria-hidden="true" /><span>OT · {quotation.workOrder.codigo}</span></Link> : <span>OT · {quotation.workOrder.codigo}</span>)}
              </div>
              <div className="commercial-detail-identity">
                <div><span className="commercial-client-avatar">{getInitials(quotation.client?.nombre)}</span><div><small>Cliente</small><strong>{quotation.client?.nombre ?? 'Sin cliente registrado'}</strong><span>{quotation.client?.rut || quotation.client?.telefono || 'Sin identificación'}</span></div></div>
                {quotation.vehicle ? (
                  <div><div><small>Vehículo</small><strong>{quotation.vehicle.patente}</strong><span>{[quotation.vehicle.marca, quotation.vehicle.modelo].filter(Boolean).join(' · ')}</span></div></div>
                ) : (quotation.dpBodyTypeId || quotation.dpVehicleRef) ? (
                  <div><div><small>Referencia del vehículo</small><strong>{quotation.dpVehicleRef || [quotation.dpBodyTypeId, quotation.dpSizeId].filter(Boolean).join(' · ')}</strong></div></div>
                ) : null}
              </div>
              <div className="commercial-detail-metrics" aria-label="Resumen financiero">
                <div><span>Total cotizado</span><strong>{formatClp(total)}</strong></div>
                <div><span>Abonado</span><strong>{formatClp(paid)}</strong><small>{paidPercent}% confirmado</small></div>
                <div><span>Saldo pendiente</span><strong>{formatClp(balance)}</strong></div>
              </div>

              {/* Items Management Section */}
              <div className="rounded-xl border border-brand-line bg-white overflow-hidden shadow-2xs">
                {/* Tabs & Add Action */}
                <div className="commercial-concepts-toolbar">
                  {/* Filter category pills */}
                  <div className="commercial-category-filters" role="group" aria-label="Tipo de concepto">
                    <button
                      type="button"
                      aria-pressed={activeCategory === 'todos'} onClick={() => setActiveCategory('todos')}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-semibold transition-colors ${
                        activeCategory === 'todos'
                          ? 'bg-brand-primaryInk text-white shadow-2xs'
                          : 'bg-white text-brand-muted hover:bg-brand-pale border border-brand-line'
                      }`}
                    >
                      <Boxes className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Todos</span>
              {/* El badge usaba `bg-black/10`, que sobre blanco da un gris
                  medio y dejaba el número en 4.37:1. Va con el `--line` del
                  diseño y el texto en tinta. */}
              <span className="ml-1 rounded-full bg-brand-line/80 px-1.5 py-0.2 text-[10px] text-brand-ink">
                        {counts.todos}
                      </span>
                    </button>

                    <button
                      type="button"
                      aria-pressed={activeCategory === 'DP'} onClick={() => setActiveCategory('DP')}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-semibold transition-colors ${
                        activeCategory === 'DP'
                          ? 'bg-blue-600 text-white shadow-2xs'
                          : 'bg-white text-brand-muted hover:bg-brand-pale border border-brand-line'
                      }`}
                    >
                      <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>D&amp;P · Carrocería</span>
                      <span className="ml-1 rounded-full bg-brand-line/80 px-1.5 py-0.2 text-[10px] text-brand-ink">
                        {counts.DP}
                      </span>
                    </button>

                    <button
                      type="button"
                      aria-pressed={activeCategory === 'ACC'} onClick={() => setActiveCategory('ACC')}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-semibold transition-colors ${
                        activeCategory === 'ACC'
                          ? 'bg-amber-500 text-white shadow-2xs'
                          : 'bg-white text-brand-muted hover:bg-brand-pale border border-brand-line'
                      }`}
                    >
                      <Boxes className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>ACC · Repuestos</span>
                      <span className="ml-1 rounded-full bg-brand-line/80 px-1.5 py-0.2 text-[10px] text-brand-ink">
                        {counts.ACC}
                      </span>
                    </button>

                    <button
                      type="button"
                      aria-pressed={activeCategory === 'MEC'} onClick={() => setActiveCategory('MEC')}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-semibold transition-colors ${
                        activeCategory === 'MEC'
                          ? 'bg-emerald-600 text-white shadow-2xs'
                          : 'bg-white text-brand-muted hover:bg-brand-pale border border-brand-line'
                      }`}
                    >
                      <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>MEC · Mecánica</span>
                      <span className="ml-1 rounded-full bg-brand-line/80 px-1.5 py-0.2 text-[10px] text-brand-ink">
                        {counts.MEC}
                      </span>
                    </button>
                  </div>

                  {/* Suggest Item Button */}
                  {canSuggest && (
                    <button
                      type="button"
                      onClick={() => setShowAddSuggestedForm(!showAddSuggestedForm)}
                          disabled={updateMutation.isPending}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-brand-pale text-brand-primary px-3 py-1.5 text-xs font-bold shadow-xs hover:bg-brand-primary hover:text-white transition-colors"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Sugerir Repuesto / Servicio</span>
                    </button>
                  )}
                </div>

                {/* Add Suggested Item Drawer Form */}
                <AnimatePresence>
                  {showAddSuggestedForm && canSuggest && (
                    <motion.form
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      onSubmit={handleAddSuggestedItem}
                      className="border-b border-brand-line bg-brand-goldPale/40 p-4 overflow-hidden"
                    >
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                          <Wrench className="h-4 w-4 text-brand-primaryInk" aria-hidden="true" />
                          <h3 className="text-sm font-bold text-brand-ink">
                            Sugerir nuevo concepto técnico (Hallazgo en taller)
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowAddSuggestedForm(false)}
                          className="text-xs text-brand-muted hover:text-brand-ink"
                        >
                          Cancelar
                        </button>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                        <div>
                          <label className="block text-[11px] font-bold uppercase text-brand-muted">Tipo</label>
                          <select
                            value={suggestedType}
                            onChange={(e) => {
                              setSuggestedType(e.target.value as CatalogType);
                              setSuggestedCatalogItemId(null);
                            }}
                            className="mt-1 h-9 w-full rounded-lg border border-brand-line bg-white px-2 text-xs font-medium outline-none focus:border-brand-primary"
                          >
                            <option value="parte">Repuesto / Accesorio</option>
                            <option value="estandar">Servicio Estándar</option>
                            <option value="especifico">Servicio Específico</option>
                          </select>
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-bold uppercase text-brand-muted">
                            Buscar en catálogo o escribir descripción
                          </label>
                          <input
                            type="text"
                            value={suggestedDescripcion}
                            onChange={(e) => {
                              setSuggestedDescripcion(e.target.value);
                              setCatalogSearch(e.target.value);
                            }}
                            placeholder="Ej. Pastillas de freno delanteras..."
                            className="mt-1 h-9 w-full rounded-lg border border-brand-line px-3 text-xs outline-none focus:border-brand-primary"
                          />
                          {/* Quick catalog match results dropdown */}
                          {catalogSearch && catalogQuery.data && catalogQuery.data.items.length > 0 && (
                            <div className="mt-1 max-h-32 overflow-y-auto rounded-lg border border-brand-line bg-white p-1 shadow-md text-xs">
                              {catalogQuery.data.items.map((catItem) => (
                                <button
                                  key={catItem.id}
                                  type="button"
                                  onClick={() => handleSelectCatalogItem(catItem)}
                                  className="w-full text-left px-2 py-1.5 hover:bg-brand-pale rounded flex items-center justify-between"
                                >
                                  <span className="font-semibold text-brand-ink">{catItem.nombre}</span>
                                  <span className="font-mono text-brand-mintInk">{formatClp(catItem.precio)}</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold uppercase text-brand-muted">Cantidad</label>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={suggestedCantidad}
                            onChange={(e) => setSuggestedCantidad(e.target.value)}
                            className="mt-1 h-9 w-full rounded-lg border border-brand-line px-3 text-xs outline-none focus:border-brand-primary"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold uppercase text-brand-muted">Precio Unitario</label>
                           <CurrencyInput
                             value={suggestedPrecio}
                             onChange={setSuggestedPrecio}
                             placeholder="0"
                             className="mt-1 h-9 w-full rounded-lg border border-brand-line px-3 text-xs outline-none focus:border-brand-primary"
                             aria-label="Precio unitario"
                           />
                        </div>

                        <div className="sm:col-span-3">
                          <label className="block text-[11px] font-bold uppercase text-brand-muted">
                            Motivo / Diagnóstico técnico del taller (Justificación)
                          </label>
                          <input
                            type="text"
                            value={suggestedMotivo}
                            onChange={(e) => setSuggestedMotivo(e.target.value)}
                            placeholder="Ej. Desgaste 90%, riesgo de rotura inminente detectado en inspección..."
                            className="mt-1 h-9 w-full rounded-lg border border-brand-line px-3 text-xs outline-none focus:border-brand-primary"
                          />
                        </div>

                        <div className="sm:col-span-4 flex justify-end gap-2 pt-2">
                          <button
                            type="button"
                            onClick={() => setShowAddSuggestedForm(false)}
                            className="rounded-lg border border-brand-line px-3 py-1.5 text-xs font-semibold text-brand-muted hover:bg-brand-pale"
                          >
                            Cancelar
                          </button>
                          <button
                            type="submit"
                            disabled={updateMutation.isPending}
                            className="rounded-lg bg-brand-primaryInk px-4 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-brand-primaryInkHover disabled:opacity-50"
                          >
                            {updateMutation.isPending ? 'Guardando...' : 'Agregar como Sugerido'}
                          </button>
                        </div>
                      </div>
                    </motion.form>
                  )}
                </AnimatePresence>

                {/* Items Table */}
                <div className="max-w-full overflow-x-auto overscroll-x-contain">
                  <table className="commercial-concepts-table w-full text-left text-xs">
                    <thead className="bg-brand-line/40 text-[11px] uppercase font-bold text-brand-muted border-b border-brand-line">
                      <tr>
                        <th className="px-3.5 py-2.5 w-10 text-center">Aplicado</th>
                        <th className="px-3.5 py-2.5">Concepto / Categoría</th>
                        <th className="px-3.5 py-2.5">Estado Aprobación Cliente</th>
                        <th className="px-3.5 py-2.5 text-center">Cant.</th>
                        <th className="px-3.5 py-2.5 text-right">Precio Unitario</th>
                        <th className="px-3.5 py-2.5 text-right">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-brand-line">
                      {filteredItems.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-brand-muted">
                            No hay conceptos en esta categoría.
                          </td>
                        </tr>
                      ) : (
                        filteredItems.map((item) => {
                          const isDelivered = item.estadoOperativo === 'completado';
                          const isSuggested = item.approval !== 'normal';
                          const isPendingApproval = item.approval === 'pendiente';
                          const isApproved = item.approval === 'aprobado' || item.approval === 'normal';
                          const isRejected = item.approval === 'rechazado';
                          const isService = item.computedDivision === 'DP' || item.computedDivision === 'MEC';
                          const isEditingPrice = canEditPrice && editingPriceIndex === item.originalIndex;

                          return (
                            <tr
                              key={item.id ?? item.originalIndex}
                              className={`transition-colors ${
                                isRejected
                                  ? 'bg-brand-line/60 opacity-60'
                                  : isPendingApproval
                                    ? 'bg-brand-goldPale/40 hover:bg-brand-goldPale/70'
                                    : 'hover:bg-brand-pale/60'
                              }`}
                            >
                              {/* 1. Check de Entrega / Aplicación al Vehículo */}
                              <td data-label="Aplicado" className="px-3.5 py-3 text-center">
                                {canCheckDelivery && !isRejected ? (
                                  <button
                                    type="button"
                                    onClick={() => handleToggleDelivered(item.originalIndex)}
                                    disabled={updateMutation.isPending}
                                    title={
                                      isDelivered
                                        ? 'Marcar como pendiente'
                                        : 'Marcar como aplicado / entregado al vehículo'
                                    }
                                    className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border transition-all ${
                                      isDelivered
                                        ? 'border-brand-mintInk bg-brand-mintInk text-white shadow-2xs hover:bg-brand-mintInk'
                                        : 'border-brand-line bg-white text-brand-muted/40 hover:border-brand-primary hover:text-brand-primary'
                                    }`}
                                  >
                                    <Check className="h-4 w-4 stroke-[2.5]" aria-hidden="true" />
                                  </button>
                                ) : (
                                  <span className="inline-flex h-6 w-6 items-center justify-center text-brand-muted/40">
                                    -
                                  </span>
                                )}
                              </td>

                              {/* 2. Concept Description & Category Badge */}
                              <td data-label="Concepto" className="px-3.5 py-3">
                                <div className="flex flex-col gap-1">
                                  <div className="flex items-center gap-2">
                                    <span className="font-semibold text-brand-ink">{item.descripcion}</span>
                                    {/* Category badge */}
                                    {item.computedDivision === 'DP' ? (
                                      <span className="inline-flex items-center gap-1 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700 ring-1 ring-inset ring-blue-200">
                                        <Wrench className="h-2.5 w-2.5" />
                                        D&amp;P
                                      </span>
                                    ) : item.computedDivision === 'ACC' ? (
                                      <>
                                        <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 ring-1 ring-inset ring-amber-200">
                                          <Boxes className="h-2.5 w-2.5" />
                                          ACC
                                        </span>
                                        {item.subtipo === 'a_pedido' && (
                                          <span className="inline-flex items-center gap-1 rounded bg-orange-50 px-1.5 py-0.5 text-[10px] font-bold text-orange-700 ring-1 ring-inset ring-orange-200">
                                            A pedido
                                          </span>
                                        )}
                                      </>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-inset ring-emerald-200">
                                        <Zap className="h-2.5 w-2.5" />
                                        MEC{item.subtipo === 'especifico' ? ' · Específico' : ''}
                                      </span>
                                    )}

                                    {/* Physical delivery status pill */}
                                    {isDelivered && (
                                      <span className="inline-flex items-center gap-1 rounded bg-brand-mintPale px-1.5 py-0.5 text-[10px] font-bold text-brand-mintInk ring-1 ring-inset ring-brand-line">
                                        <CheckCircle2 className="h-2.5 w-2.5" />
                                        Aplicado
                                      </span>
                                    )}
                                  </div>

                                  {item.dpPricingSnapshot && (
                                    <p className="text-[11px] text-purple-800">
                                      {item.dpPricingSnapshot.pieceLabel
                                        ? `${item.dpPricingSnapshot.pieceLabel}${item.dpPricingSnapshot.positionLabel ? ` · ${item.dpPricingSnapshot.positionLabel}` : ''}`
                                        : 'Vehículo completo'}
                                      {item.dpPricingSnapshot.damageLabel ? ` (${item.dpPricingSnapshot.damageLabel})` : ''}
                                      {' — '}
                                      {item.dpPricingSnapshot.lines.map((line) => line.label).join(' + ')}
                                    </p>
                                  )}

                                  {/* Custom Note or Justification */}
                                  {item.cleanNote && (
                                    <p className="text-[11px] text-brand-muted italic">
                                      <span className="font-semibold not-italic text-brand-muted">Nota:</span> {item.cleanNote}
                                    </p>
                                  )}
                                </div>
                              </td>

                              {/* 3. Customer Approval Status & Decision Actions */}
                              <td data-label="Aprobación" className="px-3.5 py-3">
                                {isPendingApproval ? (
                                  <div className="flex flex-col gap-1.5">
                                    <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 font-bold text-amber-700 border border-amber-200">
                                      <Clock className="h-3 w-3 text-amber-600" />
                                      Pendiente Aprobación Cliente
                                    </span>
                                    {canApprove && (
                                      <div className="flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => handleCustomerApproval(item.originalIndex, 'aprobado')}
                                          disabled={updateMutation.isPending}
                                          className="inline-flex items-center gap-1 rounded bg-brand-mintInk px-2 py-0.5 text-[10px] font-bold text-white shadow-2xs hover:bg-brand-mintInk transition-colors"
                                          title="Registrar que el cliente aprobó este concepto"
                                        >
                                          <ThumbsUp className="h-2.5 w-2.5" />
                                          Aprobar
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleCustomerApproval(item.originalIndex, 'rechazado')}
                                          disabled={updateMutation.isPending}
                                          className="inline-flex items-center gap-1 rounded bg-brand-coralPale px-2 py-0.5 text-[10px] font-bold text-brand-coralInk hover:bg-brand-coralPale transition-colors"
                                          title="Registrar que el cliente rechazó este concepto"
                                        >
                                          <ThumbsDown className="h-2.5 w-2.5" />
                                          Rechazar
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                ) : isApproved && isSuggested ? (
                                  <span className="inline-flex items-center gap-1 rounded bg-brand-mintPale px-2 py-0.5 font-bold text-brand-mintInk ring-1 ring-inset ring-brand-line">
                                    <CheckCircle2 className="h-3 w-3 text-brand-mintInk" />
                                    Aprobado por Cliente
                                  </span>
                                ) : isRejected ? (
                                  <span className="inline-flex items-center gap-1 rounded bg-brand-line px-2 py-0.5 font-semibold text-brand-muted line-through">
                                    Rechazado por Cliente
                                  </span>
                                ) : (
                                  <span className="text-brand-muted font-medium">Cotizado original</span>
                                )}
                              </td>

                              {/* 4. Quantity */}
                              <td data-label="Cantidad" className="px-3.5 py-3 text-center font-mono font-medium text-brand-ink">
                                {item.cantidad}
                              </td>

                              {/* 5. Unit Price & Jefe de Taller Adjustment */}
                              <td data-label="Precio unitario" className="px-3.5 py-3 text-right">
                                {isEditingPrice ? (
                                  <div className="flex items-center justify-end gap-1">
                                     <CurrencyInput
                                       value={newPriceValue}
                                       onChange={setNewPriceValue}
                                       className="h-7 w-24 rounded border border-brand-primaryInk px-1.5 text-right font-mono text-xs font-bold outline-none"
                                       autoFocus
                                       aria-label={`Nuevo precio unitario ${item.originalIndex + 1}`}
                                     />
                                    <button
                                      type="button"
                                      onClick={() => handleSavePrice(item.originalIndex)}
                                      disabled={updateMutation.isPending}
                                      className="flex h-7 w-7 items-center justify-center rounded bg-brand-mintInk text-white hover:bg-brand-mintInk"
                                      title="Guardar precio"
                                    >
                                      <Check className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingPriceIndex(null)}
                                      className="flex h-7 w-7 items-center justify-center rounded bg-brand-line text-brand-muted hover:bg-brand-line"
                                      title="Cancelar"
                                    >
                                      <X className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                ) : (
                                  <div className="flex items-center justify-end gap-1.5 font-mono">
                                    <span className="font-semibold text-brand-ink">
                                      {formatClp(item.precioUnitario)}
                                    </span>
                                    {canEditPrice && !isRejected && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingPriceIndex(item.originalIndex);
                                          setNewPriceValue(String(item.precioUnitario));
                                        }}
                                        className="flex h-6 w-6 items-center justify-center rounded text-brand-muted hover:bg-brand-pale hover:text-brand-primaryInk transition-colors"
                                        disabled={updateMutation.isPending}
                                        title={isService ? 'Ajustar precio de servicio' : 'Ajustar precio de repuesto'}
                                      >
                                        <Pencil className="h-3 w-3" />
                                      </button>
                                    )}
                                    {!canEditPrice && (
                                      <span
                                        className="text-brand-muted/50"
                                        title="Precio no editable"
                                      >
                                        <Lock className="h-3 w-3" />
                                      </span>
                                    )}
                                  </div>
                                )}
                              </td>

                              {/* 6. Subtotal */}
                              <td data-label="Subtotal" className="px-3.5 py-3 text-right font-mono font-bold text-brand-ink">
                                {formatClp(item.subtotal)}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Payments History Toggle & Quick Action */}
              <div className="rounded-xl border border-brand-line bg-white overflow-hidden shadow-2xs">
                <button
                  type="button"
                  onClick={() => setShowPaymentsHistory(!showPaymentsHistory)}
                  className="flex w-full items-center justify-between p-3.5 text-xs font-bold text-brand-ink hover:bg-brand-pale transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <DollarSign className="h-4 w-4 text-brand-mintInk" aria-hidden="true" />
                    <span>Historial de Abonos y Pagos ({summary?.payments.length ?? 0})</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-brand-mintInk font-bold">
                      Abonado: {formatClp(paid)}
                    </span>
                    {showPaymentsHistory ? (
                      <ChevronUp className="h-4 w-4 text-brand-muted" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-brand-muted" />
                    )}
                  </div>
                </button>

                {showPaymentsHistory && (
                  <div className="border-t border-brand-line p-3.5 bg-brand-line/60">
                    {summary?.payments && summary.payments.length > 0 ? (
                      <div className="divide-y divide-brand-line text-xs">
                        {summary.payments.map((p) => (
                          <div key={p.id} className="py-2 flex items-center justify-between">
                            <div>
                              <p className="font-semibold text-brand-ink">
                                {formatClp(p.monto)} · <span className="capitalize">{p.metodo}</span>
                              </p>
                              <p className="text-[11px] text-brand-muted">
                                {formatDateTime(p.fecha)} por {p.creator?.nombre ?? 'Sistema'}
                              </p>
                            </div>
                            <PaymentStatusBadge status={p.estado ?? 'confirmado'} />
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-center py-4 text-xs text-brand-muted">
                        Aún no hay abonos registrados para esta cotización.
                      </p>
                    )}
                  </div>
                )}
              </div>
              {quotation.notas && <section className="commercial-detail-notes"><h3>Observaciones</h3><p>{quotation.notas}</p></section>}
              {quotation.fotoUrl && (
                <a href={quotation.fotoUrl} target="_blank" rel="noopener noreferrer" className="inline-block text-sm font-semibold text-brand-primaryInk underline">
                  Ver foto adjunta
                </a>
              )}
              <div className="commercial-correspondence"><CustomerEmailPanel kind="quotation" id={quotation.id} /></div>
            </>
          )}
        </div>

        {/* Modal Sticky Footer Actions */}
        {leaveAction && <div role="alertdialog" aria-label="Descartar edición de cotización" className="reception-discard m-4">
          <p>Hay cambios sin guardar en esta cotización.</p>
          <button type="button" disabled={updateMutation.isPending} onClick={() => setLeaveAction(null)}>Seguir editando</button>
          <button type="button" disabled={updateMutation.isPending} onClick={() => leave(leaveAction)}>Descartar cambios</button>
        </div>}
        <div className="commercial-detail-footer">
          {/* Left Actions: Abono & Convertir */}
          <div className="flex items-center gap-2">
            {canPay && balance > 0 && (
              <button
                type="button"
                onClick={() => setShowPaymentModal(true)}
                disabled={updateMutation.isPending}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-mintInk px-3 py-2 text-xs font-bold text-white shadow-xs hover:bg-brand-mintInk transition-colors"
              >
                <DollarSign className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Registrar Abono</span>
              </button>
            )}

            {quotation && canConvert && quotation.workOrderId === null && !quotation.archivedAt && (
              <Link
                to={`/quotations/${quotation.id}/convert-to-ot`}
                onClick={(event) => { event.preventDefault(); requestLeave(`/quotations/${quotation.id}/convert-to-ot`); }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-primary px-3 py-2 text-xs font-bold text-white shadow-xs hover:bg-brand-primaryHover transition-colors"
              >
                <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Convertir a OT</span>
              </Link>
            )}
            {quotation?.workOrder && canManageWork && <Link
              to={`/work-orders?manage=${quotation.workOrder.id}`}
              onClick={(event) => { event.preventDefault(); requestLeave(`/work-orders?manage=${quotation.workOrder!.id}`); }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-primary px-3 py-2 text-xs font-bold text-white"
            ><Wrench className="h-3.5 w-3.5" aria-hidden="true" />Gestionar trabajo</Link>}
          </div>

          {/* Right Actions: PDF & Close */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPdfModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-brand-line bg-white px-3 py-2 text-xs font-semibold text-brand-ink hover:bg-brand-pale transition-colors"
            >
              <Download className="h-3.5 w-3.5 text-brand-primaryInk" aria-hidden="true" />
              <span>Ver PDF / Imprimir</span>
            </button>

            <button
              type="button"
              onClick={close}
              disabled={updateMutation.isPending}
              className="rounded-lg bg-brand-line px-4 py-2 text-xs font-bold text-brand-ink hover:bg-brand-line transition-colors"
            >
              Cerrar
            </button>
          </div>
        </div>
      </motion.section>

      {/* Sub-Modals */}
      {showPaymentModal && quotation && (
        <PaymentFormModal
          quotationId={quotation.id}
          codigo={quotation.codigo}
          saldoPendiente={balance}
          onClose={() => setShowPaymentModal(false)}
        />
      )}


      {showPdfModal && quotation && (
        <PdfPreviewModal
          type="quotation"
          quotation={quotation}
          onClose={() => setShowPdfModal(false)}
        />
      )}
    </div>
  , document.body);
};

export default QuotationDetailModal;
