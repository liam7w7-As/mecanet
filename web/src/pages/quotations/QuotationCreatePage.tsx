import { calculateQuotationPricing, createQuotationSchema, getQuotationTaxBreakdown, QUOTATION_PAYMENT_LABELS } from '@unithor/shared';
import { FileText, LoaderCircle, ReceiptText, X } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';

import ClientFormModal from '../../components/clients/ClientFormModal';
import FormRecoveryBanner from '../../components/common/FormRecoveryBanner';
import ModalHeader from '../../components/common/ModalHeader';
import QuickVehicleSearch from '../../components/common/QuickVehicleSearch';
import SavingOverlay from '../../components/common/SavingOverlay';
import QuotationCommercialFields, { createCommercialDraft } from '../../components/quotations/QuotationCommercialFields';
import QuotationDiscountSummary from '../../components/quotations/QuotationDiscountSummary';
import VehicleFormModal from '../../components/vehicles/VehicleFormModal';
import WorkOrderItemsEditor from '../../components/work-orders/WorkOrderItemsEditor';
import { useFormRecovery } from '../../hooks/useFormRecovery';
import { useModalOverlay } from '../../hooks/useModalOverlay';
import { useCreateQuotationMutation } from '../../hooks/useQuotations';
import { useVehicle } from '../../hooks/useVehicles';
import { getApiErrorMessage } from '../../lib/api-error';
import { getFieldErrors } from '../../lib/form-errors';
import { quotationRecoverySchema } from '../../lib/form-recovery.schemas';
import { formatClp } from '../../lib/formatters';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';

import type { CommercialDraft } from '../../components/quotations/QuotationCommercialFields';
import type { EditableWorkOrderItem } from '../../components/work-orders/WorkOrderItemsEditor';
import type { QuotationRecovery } from '../../lib/form-recovery.schemas';
import type { QuickSearchClient, QuickSearchVehicle } from '../../types/entities';
import type { CreateQuotationInput } from '@unithor/shared';

const quotationSteps = ['Cliente', 'Vehículo', 'Servicios'] as const;

const QuotationCreateForm = () => {
  const navigate = useNavigate();
  const createMutation = useCreateQuotationMutation();
  const mounted = useRef(true);
  const submissionInFlight = useRef(false);
  const requestPending = useRef(false);
  useEffect(() => {
    mounted.current = true;
    const warn = (event: BeforeUnloadEvent) => { if (requestPending.current) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => { mounted.current = false; window.removeEventListener('beforeunload', warn); };
  }, []);
  const [client, setClient] = useState<Pick<QuickSearchClient, 'id' | 'nombre' | 'rut'> | null>(null);
  const [activeStep, setActiveStep] = useState<0 | 1 | 2>(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const setWizardPanel = useModalOverlay({
    isOpen: true,
    isPending: createMutation.isPending,
    onClose: () => navigate('/quotations'),
  });
  useEffect(() => {
    const panel = heading.current?.closest('[role="dialog"]');
    if (panel) panel.scrollTop = 0;
    heading.current?.focus({ preventScroll: true });
  }, [activeStep]);
  const [vehicle, setVehicle] = useState<QuickSearchVehicle | null>(null);
  const [showVehicleModal, setShowVehicleModal] = useState(false);
  const vehicleQuery = useVehicle(vehicle?.id ?? null);
  const [showClientModal, setShowClientModal] = useState(false);
  const [notas, setNotas] = useState('');
  const [commercial, setCommercial] = useState(() => createCommercialDraft());
  const [items, setItems] = useState<EditableWorkOrderItem[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmData, setConfirmData] = useState<CreateQuotationInput | null>(null);
  const user = useAuthStore((state) => state.user);
  const userId = user?.id;
  const canCreateClient = Boolean(user && hasUserPermission(user, 'comercial', 'create'));
  const canCreateVehicle = Boolean(user && (hasUserPermission(user, 'taller', 'create') || hasUserPermission(user, 'comercial', 'create')));
  const draftValue = useMemo(() => ({ activeStep, vehicle, client, notas, commercial, items, createdQuotationId: null }), [activeStep, vehicle, client, notas, commercial, items]);
  const recovery = useFormRecovery<QuotationRecovery>({
    userId, form: 'quotation:new', schema: quotationRecoverySchema, value: draftValue, paused: submissionInFlight.current,
    hasContent: Boolean(client || vehicle || notas || items.some((item) => item.descripcion || item.catalogItemId) || JSON.stringify(commercial) !== JSON.stringify(createCommercialDraft())),
    onRestore: (draft): void => {
      if (draft.createdQuotationId) { void recovery.clear(); navigate('/quotations/' + draft.createdQuotationId); return; }
      setClient(draft.client); setNotas(draft.notas); setCommercial(draft.commercial); setItems(draft.items.map((item) => ({ ...item, key: "recovered-" + crypto.randomUUID() })));
      setVehicle(draft.vehicle ?? null);
      setActiveStep(draft.client ? draft.activeStep ?? 2 : 0);
    },
  });

  const closeConfirm = (): void => {
    if (!createMutation.isPending) setConfirmData(null);
  };

  const matchesDpVehicle = (candidate: { dpBodyTypeId?: string | null; dpSizeId?: string | null } | null): boolean =>
    items.every((item) => {
      const selection = item.dpPricing ?? item.dpPricingSnapshot?.selection;
      return !selection || (selection.bodyTypeId === candidate?.dpBodyTypeId && selection.sizeId === candidate?.dpSizeId);
    });

  const selectVehicle = (candidate: QuickSearchVehicle | null): void => {
    if (!matchesDpVehicle(candidate)) {
      setErrors({ _form: 'Los trabajos D&P corresponden a otra carrocería o tamaño. Quita esos trabajos antes de cambiar el vehículo.' });
      return;
    }
    setVehicle(candidate);
    setErrors({});
  };

  const goStep = (step: 0 | 1 | 2): void => {
    if (createMutation.isPending || !recovery.ready) return;
    if (step > 0 && !client) {
      setErrors({ _form: 'Seleccione un cliente para emitir la cotización.' });
      return;
    }
    setActiveStep(step);
    setErrors({});
  };

  const submit = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    createMutation.reset();
    if (!recovery.ready || createMutation.isPending) return;
    if (!client) {
      setActiveStep(0);
      setErrors({ _form: 'Seleccione un cliente para emitir la cotización.' });
      return;
    }
    if (!matchesDpVehicle(vehicleQuery.data ?? vehicle)) {
      setErrors({ _form: 'Revisa el vehículo de los trabajos D&P: la carrocería y el tamaño deben coincidir con lo cotizado.' });
      return;
    }
    const result = createQuotationSchema.safeParse({
      ...commercial,
      clientId: client.id,
      vehicleId: vehicle?.id ?? null,
      notas,
      items: items.map((item) => ({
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
    });

    if (!result.success) {
      setErrors(getFieldErrors(result.error.issues));
      return;
    }

    setErrors({});
    // No se crea de inmediato: primero un resumen de confirmación.
    setConfirmData(result.data);
  };

  const confirmCreate = (): void => {
    if (!confirmData || createMutation.isPending || submissionInFlight.current) return;
    submissionInFlight.current = true;
    requestPending.current = true;
    const payload = confirmData;
    void (async () => {
      try {
        const quotation = await createMutation.mutateAsync(payload);
        await recovery.persist({ ...draftValue, createdQuotationId: quotation.id });
        requestPending.current = false;
        await recovery.clear();
        if (mounted.current) { setConfirmData(null); navigate('/quotations/' + quotation.id); }
      } catch {
        requestPending.current = false;
        submissionInFlight.current = false;
        if (mounted.current) setConfirmData(null);
      }
    })();
  };

  const wizard = (
    <div className="quotation-wizard" data-step={activeStep} role="dialog" aria-modal="true"
      aria-labelledby="quotation-create-title" aria-busy={createMutation.isPending} tabIndex={-1} ref={setWizardPanel}>
      <header className="quotation-wizard-header">
        <span className="quotation-wizard-badge"><FileText aria-hidden="true" /></span>
        <h1 id="quotation-create-title" ref={heading} tabIndex={-1}>Nuevo registro · Cotización</h1>
        <Link to="/quotations" aria-label="Volver a cotizaciones" title="Cerrar">
          <X aria-hidden="true" />
        </Link>
        <FormRecoveryBanner
          candidateAt={recovery.candidate?.updatedAt ?? null}
          ready={recovery.ready}
          saving={recovery.saving}
          savedAt={recovery.savedAt}
          error={recovery.error}
          onRecover={recovery.recover}
          onDiscard={() => void recovery.discard()}
          onRetry={() => void recovery.retry()}
        />
      </header>
      <form onSubmit={(event) => {
        if (activeStep < 2) { event.preventDefault(); goStep(activeStep === 0 ? 1 : 2); }
        else submit(event);
      }}>
        <fieldset disabled={!recovery.ready || createMutation.isPending} className="min-w-0">
          <nav className="quotation-wizard-steps" aria-label="Etapas de cotización">
            <ol>
              {quotationSteps.map((label, index) => (
                <li key={label}>
                  <button type="button" aria-label={`${index + 1}. ${label}`}
                    aria-current={activeStep === index ? 'step' : undefined}
                    onClick={() => goStep(index as 0 | 1 | 2)}>
                    <span>{index + 1}</span>{label}
                  </button>
                </li>
              ))}
            </ol>
          </nav>
          {activeStep === 0 && <section>
            <div className="quotation-wizard-search">
              {canCreateClient && <button type="button" onClick={() => setShowClientModal(true)}>
                <span aria-hidden="true">+</span> Nuevo cliente
              </button>}
              <div>
                <h2>Cliente *</h2>
                <QuickVehicleSearch mode="clients" allowCreateClient={canCreateClient}
                  placeholder={client ? 'Buscar otro cliente' : 'Nombre, RUT o teléfono'}
                  onSelectClient={(selectedClient) => { setClient(selectedClient); setErrors({}); }} />
              </div>
            </div>
            {client && <div className="quotation-wizard-detail" role="status">
              <div>
                <strong>{client.nombre}</strong>
                {client.rut && <p>{client.rut}</p>}
              </div>
              <button type="button" onClick={() => setClient(null)}>Cambiar cliente</button>
            </div>}
          </section>}
          {activeStep === 1 && <section>
            <div className="quotation-wizard-search">
              {canCreateVehicle && <button type="button" onClick={() => setShowVehicleModal(true)}>
                <span aria-hidden="true">+</span> Nuevo vehículo
              </button>}
              <p className="quotation-wizard-hint">Puedes cotizar repuestos sin vehículo.</p>
              <div>
                <h2>Vehículo</h2>
                <QuickVehicleSearch mode="vehicles" suggestedClient={client} allowCreateVehicle={canCreateVehicle}
                  placeholder={vehicle ? 'Buscar otro vehículo' : 'Patente'}
                  onSelectVehicle={selectVehicle} />
              </div>
            </div>
            {vehicle && <div className="quotation-wizard-detail" role="status">
              <div>
                <strong>{vehicle.patente}</strong>
                <p>{[vehicle.marca, vehicle.modelo, vehicle.ano].filter(Boolean).join(' · ')}</p>
              </div>
              <button type="button" onClick={() => selectVehicle(null)}>Quitar vehículo</button>
            </div>}
          </section>}
          {activeStep === 2 && <section aria-label="Servicios de la cotización">
            <WorkOrderItemsEditor presentation="reception" serviceWorkspace divisionOrder={['ACC', 'DP', 'MEC']}
              vehicle={vehicleQuery.data ?? vehicle} items={items} onChange={setItems} errors={errors}
              title="Servicios y repuestos" emptyMessage=""
              showExecution={false} showDiscounts showTotal={false}
              selectionFooter={<>
                {!items.length && <p className="quotation-wizard-hint">Sin servicios ni repuestos seleccionados.</p>}
                <QuotationDiscountSummary variant="controls" items={items} value={commercial} onChange={setCommercial} />
                <QuotationCommercialFields value={commercial} onChange={setCommercial} errors={errors} />
                <label className="quotation-wizard-notes">Notas comerciales o garantía
                  <textarea rows={2} value={notas} onChange={(event) => setNotas(event.target.value)} />
                </label>
                <h2>Resumen de importes</h2>
                <QuotationDiscountSummary variant="totals" items={items} value={commercial} onChange={setCommercial} />
              </>}
            />
          </section>}
          {errors._form && <p role="alert" className="mt-3 text-sm text-brand-coralInk">{errors._form}</p>}
          {Object.entries(errors).filter(([key]) => key !== '_form').map(([key, message]) => (
            <p key={key} role="alert" className="mt-2 text-sm text-brand-coralInk">{message}</p>
          ))}
          {createMutation.isError && <p role="alert" className="mt-3 text-sm text-brand-coralInk">{getApiErrorMessage(createMutation.error)}</p>}
          <footer className="quotation-wizard-actions">
            <Link to="/quotations">Cancelar</Link>
            {activeStep > 0 && <button type="button" onClick={() => goStep(activeStep === 2 ? 1 : 0)}>Anterior</button>}
            <button type="submit">
              {createMutation.isPending && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {activeStep === 2 ? 'Crear cotización' : activeStep === 1 && !vehicle ? 'Continuar sin vehículo' : 'Siguiente'}
            </button>
          </footer>
        </fieldset>
      </form>
    </div>
  );

  return createPortal(
    <>
      <div className="quotation-wizard-overlay">{wizard}</div>
      {createMutation.isPending && <SavingOverlay message="Guardando cotización…" detail="El correo se preparará automáticamente después de guardar." />}
      {showClientModal && (
        <ClientFormModal
          onClose={() => setShowClientModal(false)}
          onSaved={(saved) => {
            setClient({ id: saved.id, nombre: saved.nombre, rut: saved.rut });
            setErrors({});
            setShowClientModal(false);
          }}
        />
      )}
      {showVehicleModal && canCreateVehicle && <VehicleFormModal suggestedClient={client}
        onClose={() => setShowVehicleModal(false)}
        onSaved={(saved) => {
          selectVehicle({
            id: saved.id, patente: saved.patente, marca: saved.marca, modelo: saved.modelo, ano: saved.ano,
            dpBodyTypeId: saved.dpBodyTypeId, dpSizeId: saved.dpSizeId,
            client: saved.client ? { id: saved.client.id, nombre: saved.client.nombre, rut: saved.client.rut } : null,
          });
          setShowVehicleModal(false);
        }} />}
      {confirmData && client && (
        <QuotationCreateConfirm
          clientName={client.nombre}
          vehicle={vehicle}
          items={items}
          commercial={commercial}
          notas={notas}
          isPending={createMutation.isPending}
          onClose={closeConfirm}
          onConfirm={confirmCreate}
        />
      )}
    </>,
    document.body,
  );
};

export const QuotationCreatePage = () => {
  const userId = useAuthStore((state) => state.user?.id);
  return <QuotationCreateForm key={userId ?? 'no-session'} />;
};

export default QuotationCreatePage;

const QuotationCreateConfirm = ({
  clientName,
  vehicle,
  items,
  commercial,
  notas,
  isPending,
  onClose,
  onConfirm,
}: {
  clientName: string;
  vehicle: QuickSearchVehicle | null;
  items: EditableWorkOrderItem[];
  commercial: CommercialDraft;
  notas: string;
  isPending: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) => {
  const setPanelNode = useModalOverlay({ isOpen: true, onClose, isPending });
  const pricing = calculateQuotationPricing(items, commercial);
  const tax = getQuotationTaxBreakdown(pricing.total);
  const discounts = pricing.descuentoTotal;

  return createPortal(
    <div className="reference-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6">
      <button
        type="button"
        className="fixed inset-0 bg-[#18273c55] backdrop-blur-sm transition-opacity"
        aria-label="Volver a la cotización"
        onClick={onClose}
        disabled={isPending}
        tabIndex={-1}
      />
      <motion.section
        initial={{ opacity: 0, scale: 0.98, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 380, damping: 32 }}
        tabIndex={-1}
        className="reference-dialog commercial-confirm-dialog quotation-create-confirm relative w-full overflow-hidden bg-white"
        role="dialog"
        ref={setPanelNode}
        aria-modal="true"
        aria-labelledby="confirm-quotation-title"
      >
        <ModalHeader
          id="confirm-quotation-title"
          badge={<ReceiptText className="h-6 w-6" aria-hidden="true" />}
          tone="primary"
          variant="brand"
          eyebrow="Nueva cotización"
          title="Confirmar emisión"
          description="Revisa el resumen antes de crear la cotización."
          onClose={onClose}
          closeDisabled={isPending}
          closeLabel="Volver"
        />
        <div className="commercial-confirm-body">
        <dl className="commercial-confirm-summary tabular-nums">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-brand-muted">Cliente</dt>
            <dd className="min-w-0 break-words font-semibold text-brand-ink">{clientName}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-brand-muted">Vehículo</dt>
            <dd className="font-semibold text-brand-ink">{vehicle?.patente ?? 'Sin vehículo'}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-brand-muted">Conceptos</dt>
            <dd className="font-semibold text-brand-ink">{items.length}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-brand-muted">Importe sin descuentos</dt>
            <dd className="font-semibold text-brand-ink">{formatClp(pricing.subtotal)}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-brand-muted">Descuentos</dt>
            <dd className="font-semibold text-brand-mintInk">{discounts > 0 ? `- ${formatClp(discounts)}` : '$0'}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-brand-muted">Subtotal neto</dt>
            <dd className="font-semibold text-brand-ink">{formatClp(tax.neto)}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-brand-muted">IVA (19%)</dt>
            <dd className="font-semibold text-brand-ink">{formatClp(tax.iva)}</dd>
          </div>
          <div className="flex items-center justify-between gap-3 border-t-2 border-brand-primaryInk pt-3 text-base font-bold text-brand-primaryInk">
            <dt>Total con IVA</dt>
            <dd data-testid="quotation-confirm-total">{formatClp(tax.total)}</dd>
          </div>
        </dl>
        <section className="commercial-confirm-items" aria-label="Conceptos a emitir">
          <h3>Servicios y repuestos</h3>
          {items.length ? <ul>{items.map((item) => <li key={item.key}>
            <span>{item.descripcion}<small>{item.cantidad} × {formatClp(Number(item.precioUnitario))}</small></span>
            <strong>{formatClp(calculateQuotationPricing([item]).total)}</strong>
          </li>)}</ul> : <p>Sin conceptos. Total cero.</p>}
        </section>
        <dl className="commercial-confirm-conditions">
          <div><dt>Forma de pago</dt><dd>{QUOTATION_PAYMENT_LABELS[commercial.formaPago]}</dd></div>
          <div><dt>Validez</dt><dd>{commercial.validezDias} días</dd></div>
          {commercial.disponibilidadTrabajo && <div><dt>Disponibilidad del trabajo</dt><dd>{commercial.disponibilidadTrabajo}</dd></div>}
          {notas && <div><dt>Notas comerciales o garantía</dt><dd>{notas}</dd></div>}
        </dl>
        </div>
        <footer className="reference-dialog-footer flex justify-end gap-2 px-5 py-4 sm:px-7">
          <button type="button" className="secondary-button" onClick={onClose} disabled={isPending}>
            Volver
          </button>
          <button type="button" className="primary-button" onClick={onConfirm} disabled={isPending}>
            {isPending && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {isPending ? 'Creando...' : 'Confirmar y crear'}
          </button>
        </footer>
      </motion.section>
    </div>
  , document.body);
};
