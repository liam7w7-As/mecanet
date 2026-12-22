import {
  getQuotationGrossTotal,
  type CatalogDivision,
  type CatalogType,
  type PaymentMethod,
  type ItemOperationalStatus,
  type QuotationItemInput,
} from '@unithor/shared';
import { Check, FileText, LoaderCircle, Pencil, ThumbsDown, ThumbsUp, Trash2, Wrench, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';

import PaymentFormModal, { PAYMENT_METHOD_LABELS } from './PaymentFormModal';
import PaymentStatusBadge from './PaymentStatusBadge';
import QuotationPhotoGallery from './QuotationPhotoGallery';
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

import type { CatalogItem, Payment, Quotation, QuotationItem } from '../../types/entities';
import type { ReactNode } from 'react';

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

const divisionLabels = {
  DP: 'D&P · Carrocería y pintura',
  ACC: 'ACC · Accesorios y repuestos',
  MEC: 'MEC · Mecánica',
};

const paymentMethodLabel = (method: string | null) => method && method in PAYMENT_METHOD_LABELS
  ? PAYMENT_METHOD_LABELS[method as PaymentMethod] : method ?? 'Sin método';

const discountLabel = (item: Pick<QuotationItem, 'descuentoTipo' | 'descuentoValor'>) => {
  if (!item.descuentoTipo || !Number(item.descuentoValor)) return formatClp(0);
  return item.descuentoTipo === 'porcentaje'
    ? `${Number(item.descuentoValor).toLocaleString('es-CL')}%`
    : formatClp(Number(item.descuentoValor), 2);
};

export function QuotationAmounts({ total, paid, balance, pending }: {
  total: number;
  paid: number;
  balance: number;
  pending: number;
}) {
  const paidPercent = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;
  return (
    <dl className="quote-amounts" aria-label="Resumen financiero">
      <div>
        <dt>Total cotizado</dt>
        <dd>{formatClp(total, 2)}<small>IVA (19%) incluido</small></dd>
      </div>
      <div>
        <dt>Abonado</dt>
        <dd>
          <span data-testid="quotation-paid">{formatClp(paid, 2)}</span>
          <small>{paidPercent}% confirmado</small>
          {pending > 0 && <small>{formatClp(pending, 2)} en verificación</small>}
        </dd>
      </div>
      <div>
        <dt>Saldo pendiente</dt>
        <dd>
          <span data-testid="quotation-balance">{formatClp(balance, 2)}</span>
          {pending > 0 && <small>Disponible para nuevos abonos: {formatClp(Math.max(0, balance - pending), 2)}</small>}
        </dd>
      </div>
    </dl>
  );
}

export function QuotationHistory({ payments, onVoid }: {
  payments: Payment[];
  onVoid?: (payment: Payment) => void;
}) {
  if (!payments.length) return <p className="quote-empty">Aún no hay abonos registrados</p>;
  return (
    <table className="quote-table quote-history" aria-label="Pagos de la cotización">
      <thead>
        <tr>
          <th scope="col">Fecha</th>
          <th scope="col">Método</th>
          <th scope="col">Estado</th>
          <th scope="col">Usuario receptor</th>
          <th scope="col" className="quote-number">Monto</th>
          {onVoid && <th scope="col" className="quote-number">Acción</th>}
        </tr>
      </thead>
      <tbody>
        {payments.map((payment) => {
          const status = payment.estado ?? 'confirmado';
          const method = payment.metodo;
          return (
            <tr key={payment.id}>
              <td data-label="Fecha">{formatDateTime(payment.fecha)}</td>
              <td data-label="Método">
                {paymentMethodLabel(method)}
                {payment.numeroTransaccion && <small>{payment.numeroTransaccion}</small>}
              </td>
              <td data-label="Estado"><span className="quote-payment-status" data-status={status}>
                <PaymentStatusBadge status={status} />
              </span></td>
              <td data-label="Usuario receptor">{payment.creator?.nombre ?? 'Sin registro'}</td>
              <td data-label="Monto" className="quote-number"><strong>{formatClp(payment.monto, 2)}</strong></td>
              {onVoid && <td data-label="Acción" className="quote-number">
                <button type="button" className="quote-icon quote-danger"
                  onClick={() => onVoid(payment)}
                  aria-label={`Anular pago de ${formatClp(payment.monto, 2)}`} title="Anular pago">
                  <Trash2 aria-hidden="true" />
                </button>
              </td>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

interface ConceptActions {
  pending: boolean;
  onToggleDelivered: (index: number) => void;
  onApproval: (index: number, decision: 'aprobado' | 'rechazado') => void;
  onEditPrice: (index: number) => void;
  editingPriceIndex: number | null;
  priceEditor: ReactNode;
}

export function QuotationConcepts({ quotation, actions, toolbar, children }: {
  quotation: Quotation;
  actions?: ConceptActions;
  toolbar?: ReactNode;
  children?: ReactNode;
}) {
  const [active, setActive] = useState<'todos' | CatalogDivision>('todos');
  // Keep the original PATCH indices even when the visible rows are grouped or filtered.
  const groups = useMemo(() => {
    const result = new Map<CatalogDivision, { item: QuotationItem; index: number }[]>();
    quotation.items?.forEach((item, index) => {
      const type = item.tipoLinea ?? item.catalogItem?.tipo ?? 'parte';
      const division = item.division ?? (type === 'parte' ? 'ACC' : 'MEC');
      if (!result.has(division)) result.set(division, []);
      result.get(division)!.push({ item, index });
    });
    return result;
  }, [quotation.items]);
  const visible = [...groups].filter(([division]) => active === 'todos' || division === active);

  return (
    <section className="quote-concepts" aria-label="Conceptos cotizados">
      <div role="group" aria-label="Tipo de concepto" className="quote-filters">
        {(['todos', 'DP', 'ACC', 'MEC'] as const).map((key) => {
          const count = key === 'todos' ? quotation.items?.length ?? 0 : groups.get(key)?.length ?? 0;
          return (
            <button type="button" key={key} aria-pressed={active === key} onClick={() => setActive(key)}
              title={`${key === 'todos' ? 'Todos' : divisionLabels[key]} (${count})`}>
              {key === 'todos' ? 'Todos' : key === 'DP' ? 'D&P' : key}
            </button>
          );
        })}
      </div>
      {visible.length === 0 ? (
        <p className="quote-empty">{active === 'todos' ? 'Sin conceptos cotizados.' : 'No hay conceptos en esta categoría.'}</p>
      ) : (
        <div className="quote-scroll" role="region" aria-label="Detalle de conceptos" tabIndex={0}>
          <table className="quote-table quote-lines" aria-label="Servicios y repuestos">
            <thead><tr>
              <th scope="col">#</th>
              <th scope="col">Concepto</th>
              <th scope="col" className="quote-number">Cant.</th>
              <th scope="col" className="quote-number">Precio</th>
              <th scope="col" className="quote-number">Dto.</th>
              <th scope="col" className="quote-number">Importe</th>
            </tr></thead>
            {visible.map(([division, rows]) => (
              <tbody key={division}>
                <tr className="quote-group">
                  <th scope="rowgroup" colSpan={6}>{divisionLabels[division]}</th>
                </tr>
                {rows.map(({ item, index }) => {
                  const delivered = item.estadoOperativo === 'completado';
                  const approval = parseItemApproval(item.notasOperativas);
                  const note = cleanItemNote(item.notasOperativas);
                  const snapshot = item.dpPricingSnapshot;
                  const editable = actions && approval !== 'rechazado';
                  const deliveryLabel = delivered ? 'Marcar como pendiente' : 'Marcar como aplicado / entregado al vehículo';
                  return (
                    <tr key={item.id ?? index} className="quote-line">
                      <td data-label="#" className="quote-line-index">{index + 1}</td>
                      <td data-label="Concepto" className="quote-description">
                        <strong>{item.descripcion}</strong>
                        {item.subtipo === 'a_pedido' && <small>A pedido</small>}
                        {item.subtipo === 'especifico' && <small>Específico</small>}
                        {snapshot && <small>
                          {snapshot.pieceLabel
                            ? [snapshot.pieceLabel, snapshot.positionLabel].filter(Boolean).join(' · ')
                            : 'Vehículo completo'}
                          {snapshot.damageLabel ? ` (${snapshot.damageLabel})` : ''}
                          {' — '}{snapshot.lines.map((line) => line.label).join(' + ')}
                        </small>}
                        {note && <small>Nota: {note}</small>}
                        <div className="quote-line-actions">
                          {editable ? (
                            <button type="button" className="quote-delivery" aria-pressed={delivered}
                              onClick={() => actions.onToggleDelivered(index)}
                              title={deliveryLabel} aria-label={`${deliveryLabel} · ${item.descripcion}`}
                              disabled={actions.pending}>
                              <Check aria-hidden="true" />{delivered ? 'Aplicado' : 'Marcar aplicado'}
                            </button>
                          ) : delivered && <span>Aplicado</span>}
                          {editable && approval === 'normal' && <span>Cotizado original</span>}
                          {approval === 'aprobado' && <span>Aprobado por Cliente</span>}
                          {approval === 'rechazado' && <span className="quote-rejected">Rechazado por Cliente</span>}
                          {approval === 'pendiente' && <>
                            <span>Pendiente Aprobación Cliente</span>
                            {actions && <>
                              <button type="button" disabled={actions.pending} className="quote-button quote-primary"
                                title="Registrar que el cliente aprobó este concepto" onClick={() => actions.onApproval(index, 'aprobado')}>
                                <ThumbsUp aria-hidden="true" />Aprobar
                              </button>
                              <button type="button" disabled={actions.pending} className="quote-button quote-danger"
                                title="Registrar que el cliente rechazó este concepto" onClick={() => actions.onApproval(index, 'rechazado')}>
                                <ThumbsDown aria-hidden="true" />Rechazar
                              </button>
                            </>}
                          </>}
                        </div>
                      </td>
                      <td data-label="Cantidad" className="quote-number">{item.cantidad}</td>
                      <td data-label="Precio unitario" className="quote-number quote-price">
                        {editable && actions.editingPriceIndex === index ? actions.priceEditor : (
                          <div>
                            {formatClp(item.precioUnitario, 2)}
                            {editable && <button type="button" className="quote-icon" disabled={actions.pending}
                              title={division === 'ACC' ? 'Ajustar precio de repuesto' : 'Ajustar precio de servicio'}
                              onClick={() => actions.onEditPrice(index)}>
                              <Pencil aria-hidden="true" />
                            </button>}
                          </div>
                        )}
                      </td>
                      <td data-label="Descuento" className="quote-number">{discountLabel(item)}</td>
                      <td data-label="Importe" className="quote-number">{formatClp(item.subtotal, 2)}</td>
                    </tr>
                  );
                })}
                <tr className="quote-subtotal">
                  <th scope="row" colSpan={5}>Subtotal {division === 'DP' ? 'D&P' : division} (neto)</th>
                  <td>{formatClp(rows.reduce((sum, { item }) => sum + Number(item.subtotal), 0), 2)}</td>
                </tr>
              </tbody>
            ))}
          </table>
        </div>
      )}
      {Number(quotation.descuentoValor) > 0 && <p className="quote-general-discount">
        Descuento general sobre la cotización <strong>{discountLabel(quotation)}</strong>
      </p>}
      {toolbar}
      {children}
    </section>
  );
}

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
  const canUpdate = Boolean(user && quotation && hasUserPermission(user, quotation.origen === 'dp' ? 'cotizaciones_dp' : 'comercial', 'update'));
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
    user && (canUpdate || hasUserPermission(user, 'taller', 'create')),
  );

  const rawItems = quotation?.items ?? [];

  // Financial calculations
  const total = summary?.total ?? getQuotationGrossTotal(Number(quotation?.total ?? 0));
  const paid = Number(summary?.pagado ?? quotation?.pagado ?? 0);
  const balance = summary?.saldoPendiente ?? Math.max(0, total - paid);
  const pendingAmount = (summary?.payments ?? []).reduce(
    (sum, payment) => payment.estado === 'por_verificar' ? sum + Number(payment.monto) : sum, 0,
  );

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
    <div className="reference-modal-overlay fixed inset-0 z-50 flex items-center justify-center">
      <button type="button" tabIndex={-1} className="fixed inset-0" aria-label="Cerrar modal de detalle"
        onClick={close} disabled={updateMutation.isPending} />
      <section
        className="reference-dialog quote-dialog quote-record quote-detail-dialog relative bg-white"
        role="dialog"
        tabIndex={-1}
        ref={setPanelNode}
        aria-modal={!showPaymentModal && !showPdfModal}
        aria-hidden={showPaymentModal || showPdfModal || undefined}
        aria-labelledby={quotation ? 'quotation-detail-code' : 'quotation-detail-title'}
      >
        <ModalHeader id="quotation-detail-title"
          title={<>Detalle de cotización{quotation && <> · <span id="quotation-detail-code">{quotation.codigo}</span></>}</>}
          badge={<FileText aria-hidden="true" />} onClose={close} closeLabel="Cerrar cotización"
          closeDisabled={updateMutation.isPending} />
        <div className="quote-body">
          {quotationQuery.isPending && (
            <div className="flex min-h-64 items-center justify-center">
              <LoaderCircle className="h-8 w-8 animate-spin" aria-label="Cargando datos" />
            </div>
          )}
          {quotationQuery.isError && (
            <div role="alert">
              <p>Error al cargar la cotización</p>
              <p>{getApiErrorMessage(quotationQuery.error, 'No fue posible cargar el detalle.')}</p>
            </div>
          )}
          {quotation && (
            <>
              <h3 className="quote-customer">
                <span>{quotation.client?.nombre ?? 'Sin cliente registrado'}</span> ·{' '}
                <QuotationStatusBadge className="quote-status" status={summary?.estadoPago ?? quotation.estadoPago} />
              </h3>
              <p className="quote-totals" aria-label="Resumen financiero">
                <span>Total cotizado {formatClp(total, 2)}</span>
                <span>Abonado {formatClp(paid, 2)}</span>
                <span>Saldo {formatClp(balance, 2)}</span>
                {pendingAmount > 0 && <span>{formatClp(pendingAmount, 2)} en verificación</span>}
              </p>
              <QuotationConcepts quotation={quotation}
                actions={canEditItems ? {
                  pending: updateMutation.isPending,
                  onToggleDelivered: handleToggleDelivered,
                  onApproval: handleCustomerApproval,
                  onEditPrice: (index) => {
                    setEditingPriceIndex(index);
                    setNewPriceValue(String(rawItems[index].precioUnitario));
                  },
                  editingPriceIndex,
                  priceEditor: editingPriceIndex !== null && (
                    <div className="quote-price-editor">
                      <CurrencyInput value={newPriceValue} onChange={setNewPriceValue} autoFocus
                        aria-label={`Nuevo precio unitario ${editingPriceIndex + 1}`} />
                      <button type="button" className="quote-icon quote-primary" title="Guardar precio"
                        onClick={() => handleSavePrice(editingPriceIndex)} disabled={updateMutation.isPending}>
                        <Check aria-hidden="true" />
                      </button>
                      <button type="button" className="quote-icon" title="Cancelar"
                        onClick={() => setEditingPriceIndex(null)} disabled={updateMutation.isPending}>
                        <X aria-hidden="true" />
                      </button>
                    </div>
                  ),
                } : undefined}
                toolbar={(
                  <div className="quote-actions">
                    {canSuggest && (
                      <button type="button" className="quote-button" disabled={updateMutation.isPending}
                        aria-label="Sugerir Repuesto / Servicio" aria-expanded={showAddSuggestedForm}
                        onClick={() => setShowAddSuggestedForm(!showAddSuggestedForm)}>
                        Sugerir repuesto / servicio
                      </button>
                    )}
                    <button className="quote-button" type="button" aria-expanded={showPaymentsHistory}
                      aria-label="Historial de Abonos y Pagos" onClick={() => setShowPaymentsHistory(!showPaymentsHistory)}>
                      Historial
                    </button>
                  </div>
                )}
              >
                {showAddSuggestedForm && canSuggest && (
                  <form className="quote-suggest" onSubmit={handleAddSuggestedItem}>
                    <h3>Sugerir nuevo concepto técnico (Hallazgo en taller)</h3>
                    <label>Tipo
                      <select value={suggestedType} onChange={(event) => {
                        setSuggestedType(event.target.value as CatalogType);
                        setSuggestedCatalogItemId(null);
                      }}>
                        <option value="parte">Repuesto / Accesorio</option>
                        <option value="estandar">Servicio Estándar</option>
                        <option value="especifico">Servicio Específico</option>
                      </select>
                    </label>
                    <div className="quote-suggest-search">
                      <label>Buscar en catálogo o escribir descripción
                        <input value={suggestedDescripcion} onChange={(event) => {
                          setSuggestedDescripcion(event.target.value);
                          setCatalogSearch(event.target.value);
                        }} placeholder="Ej. Pastillas de freno delanteras..." />
                      </label>
                      {catalogSearch && catalogQuery.data && catalogQuery.data.items.length > 0 && (
                        <div className="quote-matches">
                          {catalogQuery.data.items.map((item) => (
                            <button type="button" key={item.id} onClick={() => handleSelectCatalogItem(item)}>
                              <span>{item.nombre}</span><span>{formatClp(item.precio)}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <label>Cantidad
                      <input type="number" min="1" step="1" value={suggestedCantidad}
                        onChange={(event) => setSuggestedCantidad(event.target.value)} />
                    </label>
                    <label>Precio unitario
                      <CurrencyInput value={suggestedPrecio} onChange={setSuggestedPrecio} placeholder="0" aria-label="Precio unitario" />
                    </label>
                    <label className="quote-suggest-note">Motivo o diagnóstico del taller
                      <input value={suggestedMotivo} onChange={(event) => setSuggestedMotivo(event.target.value)}
                        placeholder="Ej. Desgaste detectado en la inspección" />
                    </label>
                    <div className="quote-row">
                      <button type="button" className="quote-button" onClick={() => setShowAddSuggestedForm(false)}>Cancelar</button>
                      <button type="submit" className="quote-button quote-primary" disabled={updateMutation.isPending}>
                        {updateMutation.isPending ? 'Guardando…' : 'Agregar como sugerido'}
                      </button>
                    </div>
                  </form>
                )}
              </QuotationConcepts>
              <section className="quote-payments">
                <h3>Historial de abonos y pagos</h3>
                {paymentsQuery.isError && <p role="alert">No se pudo consultar el historial de pagos.</p>}
                {paymentsQuery.isPending && <p role="status">Cargando pagos…</p>}
                {summary && (showPaymentsHistory ? <QuotationHistory payments={summary.payments} /> : (
                  summary.payments.length ? summary.payments.map((payment) => (
                    <p key={payment.id}>
                      {formatDate(payment.fecha)} · {paymentMethodLabel(payment.metodo)} ·{' '}
                      {payment.numeroTransaccion && <>{payment.numeroTransaccion} · </>}
                      <span>{formatClp(payment.monto, 2)}</span> · <PaymentStatusBadge status={payment.estado ?? 'confirmado'} />
                    </p>
                  )) : <p>Aún no hay abonos registrados para esta cotización.</p>
                ))}
              </section>
            </>
          )}
          <div className="quote-actions">
            {leaveAction && <div role="alertdialog" aria-label="Descartar edición de cotización" className="reception-discard">
              <p>Hay cambios sin guardar en esta cotización.</p>
              <button type="button" autoFocus disabled={updateMutation.isPending} onClick={() => setLeaveAction(null)}>Seguir editando</button>
              <button type="button" disabled={updateMutation.isPending} onClick={() => leave(leaveAction)}>Descartar cambios</button>
            </div>}
            {quotation && canPay && balance > 0 && (
              <button type="button" className="quote-button" aria-label="Registrar Abono" onClick={() => setShowPaymentModal(true)} disabled={updateMutation.isPending}>
                Registrar abono
              </button>
            )}
            {quotation && canConvert && quotation.workOrderId === null && !quotation.archivedAt && (
              <Link className="quote-button" to={`/quotations/${quotation.id}/convert-to-ot`}
                onClick={(event) => { event.preventDefault(); requestLeave(`/quotations/${quotation.id}/convert-to-ot`); }}>
                Convertir a OT
              </Link>
            )}
            {quotation?.workOrder && canManageWork && (
              <Link className="quote-button" to={`/work-orders?manage=${quotation.workOrder.id}`}
                onClick={(event) => { event.preventDefault(); requestLeave(`/work-orders?manage=${quotation.workOrder!.id}`); }}>
                Gestionar trabajo
              </Link>
            )}
            <button type="button" className="quote-button quote-primary" disabled={!quotation} onClick={() => setShowPdfModal(true)}>
              Ver PDF / Imprimir
            </button>
            <button type="button" className="quote-button" onClick={close} disabled={updateMutation.isPending}>Cerrar</button>
          </div>
          {quotation && <>
            <div className="quote-identity">
              <p>{quotation.client?.rut || quotation.client?.telefono || 'Sin identificación'}</p>
              {quotation.vehicle ? (
                <p><strong>{quotation.vehicle.patente}</strong> · {[quotation.vehicle.marca, quotation.vehicle.modelo].filter(Boolean).join(' ')}</p>
              ) : (quotation.dpBodyTypeId || quotation.dpVehicleRef) ? (
                <p>Referencia del vehículo · <strong>{quotation.dpVehicleRef || [quotation.dpBodyTypeId, quotation.dpSizeId].filter(Boolean).join(' · ')}</strong></p>
              ) : null}
              <div className="quote-row">
                <span>Emitida el {formatDate(quotation.createdAt)}</span>
                {quotation.workOrder && (canViewWorkOrder ? (
                  <Link to={`/work-orders/${quotation.workOrder.id}`} onClick={(event) => {
                    event.preventDefault();
                    requestLeave(`/work-orders/${quotation.workOrder!.id}`);
                  }}><Wrench aria-hidden="true" />OT · {quotation.workOrder.codigo}</Link>
                ) : <span>OT · {quotation.workOrder.codigo}</span>)}
              </div>
              <span>{total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0}% confirmado</span>
            </div>
            {quotation.notas && <section className="quote-notes"><h3>Observaciones</h3><p>{quotation.notas}</p></section>}
            <QuotationPhotoGallery quotation={quotation} />
            <CustomerEmailPanel kind="quotation" id={quotation.id} />
          </>}
        </div>
      </section>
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
