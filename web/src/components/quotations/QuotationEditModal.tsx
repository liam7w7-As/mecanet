import { calculateQuotationPricing, updateQuotationSchema } from '@unithor/shared';
import { AlertCircle, FileText } from 'lucide-react';
import { useRef, useState } from 'react';

import QuotationCommercialFields, { createCommercialDraft } from './QuotationCommercialFields';
import QuotationDiscountSummary from './QuotationDiscountSummary';
import { useUpdateQuotationMutation } from '../../hooks/useQuotations';
import { useSalesAccessRecord } from '../../hooks/useSalesAccessRecord';
import { getApiErrorMessage } from '../../lib/api-error';
import { getFieldErrors } from '../../lib/form-errors';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';
import { notifySuccess } from '../../stores/toast.store';
import FormDialog from '../common/FormDialog';
import WorkOrderItemsEditor, { createEmptyWorkOrderItem } from '../work-orders/WorkOrderItemsEditor';

import type { Quotation } from '../../types/entities';
import type { EditableWorkOrderItem } from '../work-orders/WorkOrderItemsEditor';

const toEditableItems = (quotation: Quotation): EditableWorkOrderItem[] =>
  quotation.items?.map((item) => ({
    ...createEmptyWorkOrderItem(),
    id: item.id,
    catalogItemId: item.catalogItemId,
    division: item.division ?? undefined,
    subtipo: item.subtipo ?? undefined,
    descripcion: item.descripcion,
    tipoLinea: item.tipoLinea,
    unidadMedida: item.unidadMedida,
    cantidad: String(item.cantidad),
    precioUnitario: String(item.precioUnitario),
    estadoOperativo: item.estadoOperativo,
    notasOperativas: item.notasOperativas ?? '',
    descuentoTipo: item.descuentoTipo ?? null,
    descuentoValor: String(item.descuentoValor ?? 0),
    ...(item.dpPricingSnapshot ? {
      dpPricing: item.dpPricingSnapshot.selection,
      dpPricingSnapshot: item.dpPricingSnapshot,
    } : {}),
  })) ?? [];

interface QuotationEditModalProps {
  quotation: Quotation;
  onClose: () => void;
  /** Se invoca solo cuando el guardado fue exitoso (antes de cerrar). */
  onSaved?: () => void;
}

export const QuotationEditModal = ({ quotation, onClose, onSaved }: QuotationEditModalProps) => {
  useSalesAccessRecord('quotation', quotation.id, onClose);
  const updateMutation = useUpdateQuotationMutation();
  const user = useAuthStore((state) => state.user);
  const canUpdate = Boolean(user && hasUserPermission(user, quotation.origen === 'dp' ? 'cotizaciones_dp' : 'comercial', 'update'));
  const canEditPricing = canUpdate && quotation.estadoPago !== 'total';
  const canEditItems = canEditPricing
    && quotation.workOrder?.estado !== 'entregada' && quotation.workOrder?.estado !== 'cancelada';
  const [notas, setNotas] = useState(quotation.notas ?? '');
  const [commercial, setCommercial] = useState(() => createCommercialDraft(quotation));
  const [items, setItems] = useState<EditableWorkOrderItem[]>(() => toEditableItems(quotation));
  const snapshot = JSON.stringify({ notas, commercial, items });
  const initialSnapshot = useRef(snapshot);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (!canUpdate || updateMutation.isPending) return;
    updateMutation.reset();
    if (canEditPricing) {
      try { calculateQuotationPricing(canEditItems ? items : toEditableItems(quotation), commercial); } catch (error) {
        setErrors({ descuentoValor: error instanceof Error ? error.message : 'Descuento inválido' });
        return;
      }
    }
    const result = updateQuotationSchema.safeParse({
      formaPago: commercial.formaPago,
      disponibilidadTrabajo: commercial.disponibilidadTrabajo,
      validezDias: commercial.validezDias,
      notas,
      ...(canEditPricing ? {
        descuentoTipo: commercial.descuentoTipo,
        descuentoValor: commercial.descuentoValor,
      } : {}),
      ...(canEditItems ? {
        items: items.map((item) => ({
          id: item.id ?? undefined,
          catalogItemId: item.catalogItemId,
          division: item.division,
          subtipo: item.subtipo,
          ...(item.dpPricing ? { dpPricing: item.dpPricing } : {}),
          descripcion: item.descripcion,
          tipoLinea: item.tipoLinea,
          unidadMedida: item.unidadMedida,
          cantidad: item.cantidad,
          precioUnitario: item.precioUnitario,
          estadoOperativo: item.estadoOperativo,
          notasOperativas: item.notasOperativas,
          descuentoTipo: item.descuentoTipo ?? null,
          descuentoValor: item.descuentoValor ?? 0,
        })),
      } : {}),
    });

    if (!result.success) {
      setErrors(getFieldErrors(result.error.issues));
      return;
    }

    setErrors({});
    updateMutation.mutate({ id: quotation.id, data: result.data }, {
      onSuccess: () => {
        notifySuccess(`Cotización ${quotation.codigo} actualizada correctamente.`);
        onSaved?.();
        onClose();
      },
    });
  };

  const vehicle = quotation.vehicle
    ? [quotation.vehicle.patente, quotation.vehicle.marca, quotation.vehicle.modelo].filter(Boolean).join(' · ')
    : quotation.dpVehicleRef || [quotation.dpBodyTypeId, quotation.dpSizeId].filter(Boolean).join(' · ');

  return (
    <FormDialog id="edit-quotation-title" title="Editar cotización" code={quotation.codigo}
      context={quotation.workOrder?.codigo} submitLabel="Guardar cambios"
      dirty={snapshot !== initialSnapshot.current} pending={updateMutation.isPending}
      submitDisabled={!canUpdate} scrollBody
      onClose={onClose} onSubmit={submit} className="quote-dialog commercial-editor-dialog"
      headerVariant="plain" headerIcon={<FileText aria-hidden="true" />}>
      <fieldset className="commercial-editor-content" disabled={!canUpdate}>
        <dl className="quote-edit-context">
          <div><dt>1&emsp;Cliente</dt><dd>{quotation.client?.nombre ?? 'Sin cliente registrado'}</dd></div>
          <div><dt>2&emsp;Vehículo</dt><dd>{vehicle || 'Sin vehículo registrado'}</dd></div>
          <div><dt>3&emsp;Servicios</dt><dd>{items.length} {items.length === 1 ? 'concepto' : 'conceptos'}</dd></div>
        </dl>
        {!canUpdate && <p role="status">Se requiere permiso de edición comercial para modificar la cotización.</p>}
        {canUpdate && !canEditPricing && (
          <p role="status">La cotización está pagada. Puede actualizar las notas y condiciones comerciales. Los conceptos y descuentos están bloqueados.</p>
        )}
        {canEditPricing && !canEditItems && (
          <p role="status">La OT vinculada está entregada o cancelada. Puede actualizar las condiciones comerciales. Los conceptos están bloqueados.</p>
        )}
        <fieldset className="commercial-editor-items" disabled={!canEditItems}>
          <WorkOrderItemsEditor
            presentation="reception" divisionOrder={['ACC', 'DP', 'MEC']} items={items} onChange={setItems} errors={errors}
            title="Servicios y repuestos" emptyMessage="La cotización quedará sin ítems y con total cero."
            showDiscounts showTotal={false}
            isPriceReadOnly={(item) => user?.role === 'jefe' && quotation.workOrderId !== null && item.id !== undefined && item.tipoLinea !== 'parte'}
          />
        </fieldset>
        {user?.role === 'jefe' && quotation.workOrderId !== null && (
          <p>Los precios de servicios vinculados a una OT se gestionan en Taller → Gestionar trabajo → Precios.</p>
        )}
        <aside className="commercial-create-terms">
          <QuotationCommercialFields value={commercial} onChange={setCommercial} errors={errors} />
          <QuotationDiscountSummary items={canEditItems ? items : toEditableItems(quotation)} value={commercial}
            onChange={setCommercial} testId="quotation-edit-total" readOnly={!canEditPricing} />
          <label className="commercial-notes-field">Notas comerciales
            <textarea rows={4} value={notas} onChange={(event) => setNotas(event.target.value)} />
          </label>
        </aside>
        {updateMutation.isError && (
          <div className="quote-row" role="alert">
            <AlertCircle aria-hidden="true" />{getApiErrorMessage(updateMutation.error)}
          </div>
        )}
      </fieldset>
    </FormDialog>
  );
};

export default QuotationEditModal;
