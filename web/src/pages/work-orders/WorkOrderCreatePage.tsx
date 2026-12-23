import {
  calculateQuotationPricing,
  createWorkOrderSchema,
  convertQuotationToWorkOrderSchema,
  getQuotationGrossTotal,
  formatRut,
  normalizeChilePatente,
  FUEL_LEVELS,
  TIRE_CONDITIONS,
  UNIT_MEASURE_LABELS,
  VEHICLE_INVENTORY_ITEMS,
} from '@unithor/shared';
import {
  AlertCircle,
  ClipboardList,
  Building2,
  Camera,
  Car,
  Check,
  CircleDot,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  LoaderCircle,
  NotebookPen,
  PackageCheck,
  Pencil,
  Plus,
  Save,
  Search,
  UserRound,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';

import WorkOrdersPage from './WorkOrdersPage';
import { AnimateIcon } from '../../components/animate-ui';
import ClientFormModal from '../../components/clients/ClientFormModal';
import DatePicker from '../../components/common/DatePicker';
import FormRecoveryBanner from '../../components/common/FormRecoveryBanner';
import QuickVehicleSearch from '../../components/common/QuickVehicleSearch';
import SavingOverlay from '../../components/common/SavingOverlay';
import QuotationDiscountSummary from '../../components/quotations/QuotationDiscountSummary';
import VehicleDpDetailsModal from '../../components/vehicles/VehicleDpDetailsModal';
import VehicleFormModal from '../../components/vehicles/VehicleFormModal';
import PendingInspectionPhotos from '../../components/work-orders/PendingInspectionPhotos';
import { RECEPTION_PHOTO_GUIDES } from '../../components/work-orders/reception-photo-guides';
import ReceptionBillingFields from '../../components/work-orders/ReceptionBillingFields';
import ReceptionDpQuotations from '../../components/work-orders/ReceptionDpQuotations';
import ReceptionPhotoCard from '../../components/work-orders/ReceptionPhotoCard';
import WorkOrderItemsEditor from '../../components/work-orders/WorkOrderItemsEditor';
import WorkOrderPrefillModal from '../../components/work-orders/WorkOrderPrefillModal';
import WorkOrderReceptionNavigation, {
  WORK_ORDER_RECEPTION_STEPS as steps,
} from '../../components/work-orders/WorkOrderReceptionNavigation';
import WorkOrderReceptionReview from '../../components/work-orders/WorkOrderReceptionReview';
import { useClient, useClients } from '../../hooks/useClients';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useFormRecovery } from '../../hooks/useFormRecovery';
import { useModalOverlay } from '../../hooks/useModalOverlay';
import { useConvertToWorkOrderMutation, useQuotation } from '../../hooks/useQuotations';
import { useVehicle } from '../../hooks/useVehicles';
import {
  useCreateWorkOrderMutation,
  useMechanics,
  useUploadWorkOrderInspectionPhotosMutation,
} from '../../hooks/useWorkOrders';
import { getApiErrorMessage } from '../../lib/api-error';
import { getFieldErrors } from '../../lib/form-errors';
import { workOrderRecoverySchema } from '../../lib/form-recovery.schemas';
import { formatClp } from '../../lib/formatters';
import { validateInspectionFile } from '../../lib/inspection-photos';
import { recoverNewLines } from '../../lib/line-discounts';
import { canUploadWorkOrderInspectionPhotos, hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';
import { notifyError, notifySuccess } from '../../stores/toast.store';

import type { DiscountDraft } from '../../components/quotations/QuotationDiscountSummary';
import type { PhotoTransferState } from '../../components/work-orders/PendingInspectionPhotos';
import type { EditableWorkOrderItem } from '../../components/work-orders/WorkOrderItemsEditor';
import type { WorkOrderPrefillData } from '../../components/work-orders/WorkOrderPrefillModal';
import type { ReceptionStep as StepIndex } from '../../components/work-orders/WorkOrderReceptionNavigation';
import type { WorkOrderRecovery } from '../../lib/form-recovery.schemas';
import type { Client, QuickSearchClient, QuickSearchVehicle, Quotation, Vehicle } from '../../types/entities';
import type {
  FuelLevel,
  TireCondition,
  VehicleInventoryItem,
  WorkOrderInspectionPhotoSlot,
} from '@unithor/shared';
import type { ReactNode } from 'react';

type ClientOption = Pick<
  Client,
  'id' | 'rut' | 'nombre' | 'tipo' | 'telefono' | 'email' | 'direccion'
> &
  Partial<Pick<Client, 'region' | 'comuna'>>;
type ClientModalTarget = 'primary' | 'contact' | 'billing';

const quotationReceptionItems = (quotation: Quotation): EditableWorkOrderItem[] =>
  (quotation.items ?? []).map((item) => ({
    key: `quotation-item-${item.id}`,
    id: item.id,
    catalogItemId: item.catalogItemId,
    catalogTipo: item.tipoLinea,
    catalogStock: null,
    division: item.division ?? undefined,
    subtipo: item.subtipo ?? undefined,
    descripcion: item.descripcion,
    tipoLinea: item.tipoLinea,
    unidadMedida: item.unidadMedida,
    cantidad: String(item.cantidad),
    precioUnitario: String(item.precioUnitario),
    descuentoTipo: item.descuentoTipo ?? null,
    descuentoValor: String(item.descuentoValor ?? 0),
    horasHombreEstimadas: '',
    estadoOperativo: item.estadoOperativo,
    notasOperativas: item.notasOperativas ?? '',
    ...(item.dpPricingSnapshot
      ? {
          dpPricing: item.dpPricingSnapshot.selection,
          dpPricingSnapshot: item.dpPricingSnapshot,
        }
      : {}),
  }));

interface InspectionDraft {
  nivelCombustible: FuelLevel | '';
  llantaDelanteraIzquierda: TireCondition | '';
  llantaDelanteraDerecha: TireCondition | '';
  llantaTraseraIzquierda: TireCondition | '';
  llantaTraseraDerecha: TireCondition | '';
  inventario: VehicleInventoryItem[];
  objetosValor: string;
  observaciones: string;
}

interface InspectionPhotoDraft {
  slot: WorkOrderInspectionPhotoSlot;
  file: File;
  previewUrl: string;
}

const fuelLabels: Record<FuelLevel, string> = {
  vacio: 'Vacío',
  cuarto: '1/4',
  medio: '1/2',
  tres_cuartos: '3/4',
  lleno: 'Lleno',
};

/** Drafts created before identity and billing were merged stored five step indexes. */
const LEGACY_STEP_MAP: Record<number, StepIndex> = { 0: 0, 1: 0, 2: 1, 3: 2, 4: 3 };

const tireLabels: Record<TireCondition, string> = {
  no_revisado: 'No revisado',
  bueno: 'Bueno',
  regular: 'Regular',
  desgaste_severo: 'Desgaste severo',
  baja_presion: 'Baja presión',
};

const inventoryLabels: Record<VehicleInventoryItem, string> = {
  botiquin: 'Botiquín',
  chaleco_reflectante: 'Chaleco reflectante',
  extintor: 'Extintor',
  triangulo: 'Triángulo',
  control_remoto: 'Control remoto',
  manual: 'Manual',
  radio: 'Radio',
  usb: 'USB',
  rueda_repuesto: 'Rueda de repuesto',
  llave_ruedas: 'Llave de ruedas',
  gata: 'Gata',
  herramientas: 'Herramientas',
  perno_seguridad: 'Perno de seguridad',
  enganche: 'Enganche',
  antena: 'Antena',
  tapa_combustible: 'Tapa combustible',
  tapas_ruedas: 'Tapas de ruedas',
  limpiaparabrisas: 'Limpiaparabrisas',
};

const photoSlotLabels: Record<WorkOrderInspectionPhotoSlot, string> = {
  frontal: 'Frontal',
  trasera: 'Trasera',
  lateral_izquierdo: 'Lateral izquierdo',
  lateral_derecho: 'Lateral derecho',
  frontal_izquierdo: 'Frontal izq.',
  frontal_derecho: 'Frontal der.',
  trasero_izquierdo: 'Trasero izq.',
  trasero_derecho: 'Trasero der.',
  interior: 'Interior',
};

const inputClassName =
  'mt-2 h-10 w-full rounded-lg border border-brand-line bg-white px-3 text-sm font-normal outline-none transition focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15 aria-[invalid=true]:border-brand-coralInk';

const toLocalDateTime = (date: Date): string => {
  const localTime = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return localTime.toISOString().slice(0, 16);
};

const toIsoDateTime = (value: string): string | null =>
  value ? new Date(value).toISOString() : null;

const toClientOption = (client: Client | QuickSearchClient): ClientOption => ({
  id: client.id,
  rut: client.rut,
  nombre: client.nombre,
  tipo: client.tipo,
  telefono: client.telefono,
  email: client.email,
  direccion: 'direccion' in client ? client.direccion : null,
  region: 'region' in client ? client.region : null,
  comuna: 'comuna' in client ? client.comuna : null,
});

const toQuickVehicle = (
  vehicle: Vehicle,
  fallbackClient: ClientOption | null,
): QuickSearchVehicle => ({
  dpBodyTypeId: vehicle.dpBodyTypeId,
  dpSizeId: vehicle.dpSizeId,
  id: vehicle.id,
  patente: vehicle.patente,
  marca: vehicle.marca,
  modelo: vehicle.modelo,
  ano: vehicle.ano,
  client: vehicle.client
    ? { id: vehicle.client.id, nombre: vehicle.client.nombre, rut: vehicle.client.rut }
    : fallbackClient
      ? { id: fallbackClient.id, nombre: fallbackClient.nombre, rut: fallbackClient.rut }
      : null,
});

const clientSubtitle = (client: ClientOption): string =>
  [client.rut ? formatRut(client.rut) : 'Sin RUT', client.telefono ?? 'Sin teléfono'].join(' · ');

const clientInitials = (name: string): string => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return `${first}${last}`.toUpperCase();
};

interface SelectedClientCardProps {
  title: string;
  client: ClientOption | null;
  onClear?: () => void;
  onChange?: () => void;
}

const SelectedClientCard = ({ title, client, onClear, onChange }: SelectedClientCardProps) => (
  <div className="reception-client-card" data-selected={Boolean(client)}>
    <span className="reception-client-avatar" aria-hidden="true">
      {client ? clientInitials(client.nombre) : <UserRound />}
    </span>
    <div className="reception-client-card-main">
      <p className="reception-client-kicker">{title}</p>
      {client ? (
        <>
          <p className="reception-client-name">{client.nombre}</p>
          <p className="reception-client-meta">{clientSubtitle(client)}</p>
          {client.email && <p className="reception-client-meta">{client.email}</p>}
        </>
      ) : (
        <p className="reception-client-name">Sin selección</p>
      )}
    </div>
    {client && (
      <div className="reception-client-card-actions">
        {onChange && (
          <button
            type="button"
            className="reception-change-action"
            onClick={onChange}
            aria-label={`Cambiar ${title.toLowerCase()}`}
          >
            <Pencil aria-hidden="true" /> Cambiar
          </button>
        )}
        {onClear && (
          <button
            type="button"
            className="reception-client-clear"
            onClick={onClear}
            aria-label={`Quitar ${title.toLowerCase()}`}
            title="Quitar"
          >
            <X aria-hidden="true" />
          </button>
        )}
      </div>
    )}
  </div>
);

interface ClientSearchPickerProps {
  label: string;
  selectedClient: ClientOption | null;
  onSelect: (client: ClientOption) => void;
  onCreate?: () => void;
  placeholder?: string;
  autoFocus?: boolean;
}

const ClientSearchPicker = ({
  label,
  selectedClient,
  onSelect,
  onCreate,
  placeholder = 'Buscar por nombre, RUT o teléfono',
  autoFocus = false,
}: ClientSearchPickerProps) => {
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(true);
  const debouncedSearch = useDebouncedValue(search.trim(), 250);
  const clientsQuery = useClients({ page: 1, pageSize: 12, search: debouncedSearch || undefined });
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const resultsId = useId();
  const clients = clientsQuery.data?.items ?? [];
  const visibleClients = search.trim() ? clients : clients.slice(0, 4);

  useEffect(() => {
    if (!autoFocus) return;
    inputRef.current?.focus();
    setOpen(true);
  }, [autoFocus]);

  return (
    <section
      className="reception-client-picker"
      aria-label={label}
      data-open={open}
    >
      <div className="reception-client-picker-head">
        <div>
          <h3>{label}</h3>
          <p className="reception-client-picker-hint">Escribe un nombre, RUT o teléfono.</p>
        </div>
        {onCreate && (
          <button type="button" className="reception-client-picker-create" onClick={onCreate}>
            <Plus aria-hidden="true" /> Crear cliente
          </button>
        )}
      </div>

      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-brand-muted"
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && open) {
              event.preventDefault();
              setOpen(false);
              return;
            }
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setOpen(true);
              window.requestAnimationFrame(() => {
                resultsRef.current
                  ?.querySelector<HTMLButtonElement>('[data-client-result]')
                  ?.focus();
              });
            }
          }}
          className={`${inputClassName} pl-9`}
          placeholder={placeholder}
          aria-label={label}
          aria-expanded={open}
          data-inline-panel=""
          aria-controls={resultsId}
          autoComplete="off"
        />
      </div>

      <div
        ref={resultsRef}
        id={resultsId}
        className="reception-client-results"
        aria-busy={clientsQuery.isFetching}
        onKeyDown={(event) => {
          const results = Array.from(
            resultsRef.current?.querySelectorAll<HTMLButtonElement>('[data-client-result]') ?? [],
          );
          const index = results.indexOf(document.activeElement as HTMLButtonElement);
          if (event.key === 'Escape') {
            event.preventDefault();
            inputRef.current?.focus();
            setOpen(false);
          } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            results[Math.min(index + 1, results.length - 1)]?.focus();
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            if (index <= 0) inputRef.current?.focus();
            else results[index - 1]?.focus();
          }
        }}
      >
        {open && !search.trim() && clients.length > 0 && (
          <p className="reception-client-results-label">Clientes recientes</p>
        )}
        {clientsQuery.isFetching && (
          <p className="reception-client-results-message">Buscando clientes...</p>
        )}
        {!clientsQuery.isFetching && clients.length === 0 && (
          <p className="reception-client-results-message">
            {search.trim()
              ? 'No se encontraron clientes'
              : 'Aún no hay clientes registrados. Crea el primero.'}
          </p>
        )}
        {clientsQuery.isError && (
          <p
            role="alert"
            className="reception-client-results-message reception-client-results-error"
          >
            No se pudo cargar la lista.{' '}
            <button type="button" className="underline" onClick={() => void clientsQuery.refetch()}>
              Reintentar
            </button>
          </p>
        )}
        {visibleClients.map((client) => {
          const selected = selectedClient?.id === client.id;
          return (
            <button
              key={client.id}
              type="button"
              data-client-result
              aria-pressed={selected}
              aria-label={`${client.nombre} ${clientSubtitle(client)}`}
              onClick={() => {
                setOpen(false);
                onSelect(toClientOption(client));
              }}
            >
              <span className="reception-client-result-avatar" aria-hidden="true">
                {clientInitials(client.nombre)}
              </span>
              <span className="reception-client-result-copy">
                <span className="reception-client-result-name">{client.nombre}</span>
                <span className="reception-client-result-meta">{clientSubtitle(client)}</span>
              </span>
              {selected && <Check className="reception-client-result-check" aria-hidden="true" />}
            </button>
          );
        })}
        {open && !search.trim() && clients.length > visibleClients.length && (
          <p className="reception-client-results-more">
            Escribe para buscar entre todos los clientes.
          </p>
        )}
      </div>
    </section>
  );
};

const ClientChoicePanel = ({
  title,
  label,
  selectedClient,
  onSelect,
  onCreate,
  responsible,
  copyLabel,
  renderSelected,
}: {
  title: string;
  label: string;
  selectedClient: ClientOption | null;
  onSelect: (client: ClientOption) => void;
  onCreate?: () => void;
  responsible?: ClientOption | null;
  copyLabel?: string;
  renderSelected?: (onChange: () => void) => ReactNode;
}) => {
  const [choosing, setChoosing] = useState(false);
  useEffect(() => setChoosing(false), [selectedClient?.id]);
  return (
    <div className="reception-person-panel">
      {selectedClient && !choosing ? (
        renderSelected ? (
          renderSelected(() => setChoosing(true))
        ) : (
          <SelectedClientCard
            title={title}
            client={selectedClient}
            onChange={() => setChoosing(true)}
          />
        )
      ) : (
        <>
          {selectedClient && (
            <div className="reception-choice-context">
              <span>{selectedClient.nombre}</span>
              <button type="button" onClick={() => setChoosing(false)}>
                Conservar selección
              </button>
            </div>
          )}
          <ClientSearchPicker
            label={label}
            selectedClient={selectedClient}
            autoFocus={Boolean(selectedClient)}
            onSelect={(next) => {
              onSelect(next);
              setChoosing(false);
            }}
            onCreate={onCreate}
          />
          {responsible && copyLabel && (
            <button
              type="button"
              className="reception-copy-action"
              onClick={() => {
                onSelect(responsible);
                setChoosing(false);
              }}
            >
              {copyLabel}
            </button>
          )}
        </>
      )}
    </div>
  );
};

const InspectionDisclosure = ({
  kind,
  title,
  summary = 'Opcional',
  initiallyOpen = false,
  children,
}: {
  kind: 'tires' | 'photos' | 'inventory' | 'notes';
  title: string;
  summary?: string;
  initiallyOpen?: boolean;
  children: ReactNode;
}) => {
  const [open, setOpen] = useState(initiallyOpen);
  const Icon = { tires: CircleDot, photos: Camera, inventory: PackageCheck, notes: NotebookPen }[
    kind
  ];
  return (
    <details
      className="reception-disclosure"
      data-inspection-section={kind}
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <span className="reception-disclosure-icon" aria-hidden="true">
          <Icon />
        </span>
        <span>{title}</span>
        <small>{summary}</small>
        <ChevronDown aria-hidden="true" />
      </summary>
      <div className="reception-disclosure-body">{children}</div>
    </details>
  );
};

const WorkOrderCreateForm = ({ overlay }: { overlay: boolean }) => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { quotationId: quotationIdParam } = useParams();
  const [attachedDpQuotationId, setAttachedDpQuotationId] = useState<number | null>(null);
  const isConversionRoute = quotationIdParam !== undefined;
  const quotationId = Number(quotationIdParam ?? attachedDpQuotationId ?? 0);
  const isConversion = isConversionRoute || attachedDpQuotationId !== null;
  const quotationQuery = useQuotation(quotationId);
  const conversionMutation = useConvertToWorkOrderMutation();
  const requestedVehicleId = Number(searchParams.get('vehicleId'));
  const requestedClientId = Number(searchParams.get('clientId'));
  const preselectedClientId = isConversionRoute
    ? (quotationQuery.data?.clientId ?? null)
    : Number.isInteger(requestedClientId) && requestedClientId > 0
      ? requestedClientId
      : null;
  const preselectedVehicleId = isConversionRoute
    ? (quotationQuery.data?.vehicleId ?? null)
    : Number.isInteger(requestedVehicleId) && requestedVehicleId > 0
      ? requestedVehicleId
      : null;
  const createMutation = useCreateWorkOrderMutation();
  const uploadPhotosMutation = useUploadWorkOrderInspectionPhotosMutation();
  const user = useAuthStore((state) => state.user);
  const canAssignMechanic = Boolean(user && ['desarrollador', 'admin', 'jefe'].includes(user.role));
  const canUploadPhotos = canUploadWorkOrderInspectionPhotos(user);
  const canReadWorkOrders = Boolean(user && hasUserPermission(user, 'taller', 'read'));
  const canReadQuotations = Boolean(user && hasUserPermission(user, 'cotizaciones_dp', 'read'));
  const mechanicsQuery = useMechanics(canAssignMechanic);
  const [assignedMechanicId, setAssignedMechanicId] = useState<number | null>(null);
  const [discount, setDiscount] = useState<DiscountDraft>({
    descuentoTipo: null,
    descuentoValor: '0',
  });
  const [activeStep, setActiveStep] = useState<StepIndex>(0);
  const [client, setClient] = useState<ClientOption | null>(null);
  const [contactClient, setContactClient] = useState<ClientOption | null>(null);
  const [billingClient, setBillingClient] = useState<ClientOption | null>(null);
  const [billingDetails, setBillingDetails] = useState<ClientOption | null>(null);
  const [billingEditing, setBillingEditing] = useState(false);
  const [contactEditing, setContactEditing] = useState(false);
  const effectiveBillingClient =
    billingDetails?.id === billingClient?.id ? billingDetails : billingClient;
  const billingUsesResponsible = Boolean(
    client &&
      billingClient?.id === client.id &&
      (!billingDetails || billingDetails.id !== billingClient?.id),
  );
  const [vehicle, setVehicle] = useState<QuickSearchVehicle | null>(null);
  const [clientModalTarget, setClientModalTarget] = useState<ClientModalTarget | null>(null);
  const [vehicleModalOpen, setVehicleModalOpen] = useState(false);
  const [candidateVehicleId, setCandidateVehicleId] = useState<number | null>(null);
  const [prefillOpen, setPrefillOpen] = useState(false);
  const [pendingPrefill, setPendingPrefill] = useState<WorkOrderPrefillData | null>(null);
  const [choosingVehicle, setChoosingVehicle] = useState(false);
  const [kilometrajeIngreso, setKilometrajeIngreso] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [fechaIngreso, setFechaIngreso] = useState(toLocalDateTime(new Date()));
  const [fechaEntrega, setFechaEntrega] = useState('');
  const [items, setItems] = useState<EditableWorkOrderItem[]>([]);
  const attachedQuotation = attachedDpQuotationId === null ? undefined : quotationQuery.data;
  const attachedPlateMatches = Boolean(vehicle && attachedQuotation?.vehicleId === null && attachedQuotation.dpVehicleRef
    && normalizeChilePatente(attachedQuotation.dpVehicleRef) === normalizeChilePatente(vehicle.patente));
  const attachedLoading = attachedDpQuotationId !== null && quotationQuery.isPending;
  const attachedError = attachedDpQuotationId === null || attachedLoading ? '' :
    !attachedQuotation || quotationQuery.isError ? 'No se pudo cargar la cotización D&P.' :
    attachedQuotation.workOrderId !== null || attachedQuotation.archivedAt
      ? 'Esta cotización D&P ya no está disponible.' :
    attachedQuotation.origen !== 'dp' || (attachedQuotation.vehicleId !== vehicle?.id && !attachedPlateMatches)
      ? 'La cotización D&P corresponde a otro vehículo o listado.' : '';
  const receiptItems = useMemo(() => attachedQuotation ? quotationReceptionItems(attachedQuotation) : items, [attachedQuotation, items]);
  const receiptDiscount = attachedQuotation ? {
    descuentoTipo: attachedQuotation.descuentoTipo ?? null,
    descuentoValor: String(attachedQuotation.descuentoValor ?? 0),
  } : discount;
  const [inspection, setInspection] = useState<InspectionDraft>({
    nivelCombustible: '',
    llantaDelanteraIzquierda: 'no_revisado',
    llantaDelanteraDerecha: 'no_revisado',
    llantaTraseraIzquierda: 'no_revisado',
    llantaTraseraDerecha: 'no_revisado',
    inventario: [],
    objetosValor: '',
    observaciones: '',
  });
  const [photos, setPhotos] = useState<InspectionPhotoDraft[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [createdOrderId, setCreatedOrderId] = useState<number | null>(null);
  const [showConfirm, setShowConfirm] = useState(false);
  const prefillApplied = useRef(false);
  const submissionInFlight = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const preselectedVehicleQuery = useVehicle(preselectedVehicleId);
  const initialClientId = preselectedClientId ?? preselectedVehicleQuery.data?.clientId ?? null;
  const preselectedClientQuery = useClient(initialClientId);

  const [createdOrderCode, setCreatedOrderCode] = useState('');
  const [uploadedSlots, setUploadedSlots] = useState<WorkOrderInspectionPhotoSlot[]>([]);
  const [photoTransfers, setPhotoTransfers] = useState<
    Partial<Record<WorkOrderInspectionPhotoSlot, PhotoTransferState>>
  >({});
  const pageMounted = useRef(true);
  const requestPending = useRef(false);
  const uploadController = useRef<AbortController | null>(null);
  const currentPhotos = useRef(photos);
  currentPhotos.current = photos;
  useEffect(() => {
    pageMounted.current = true;
    const warn = (event: BeforeUnloadEvent) => {
      if (requestPending.current) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      pageMounted.current = false;
      uploadController.current?.abort();
      currentPhotos.current.forEach((photo) => URL.revokeObjectURL(photo.previewUrl));
    };
  }, []);
  const draftValue = useMemo<WorkOrderRecovery>(
    () => ({
      activeStep,
      stepVersion: 2,
      attachedDpQuotationId,
      client,
      contactClient,
      billingClient,
      billingDetails,
      vehicle,
      assignedMechanicId,
      kilometrajeIngreso,
      descripcion,
      fechaIngreso,
      fechaEntrega,
      items,
      discount,
      inspection,
      photos: photos.map((photo) => ({
        slot: photo.slot,
        file: photo.file,
        name: photo.file.name,
        lastModified: photo.file.lastModified,
      })),
      createdOrder: createdOrderId ? { id: createdOrderId, codigo: createdOrderCode } : null,
      uploadedSlots,
    }),
    [
      activeStep,
      attachedDpQuotationId,
      client,
      contactClient,
      billingClient,
      billingDetails,
      vehicle,
      assignedMechanicId,
      kilometrajeIngreso,
      descripcion,
      fechaIngreso,
      fechaEntrega,
      items,
      discount,
      inspection,
      photos,
      createdOrderId,
      createdOrderCode,
      uploadedSlots,
    ],
  );
  const recovery = useFormRecovery<WorkOrderRecovery>({
    userId: user?.id,
    form: isConversionRoute ? 'work-order:convert:' + quotationId : 'work-order:new',
    schema: workOrderRecoverySchema,
    value: draftValue,
    paused: submissionInFlight.current || createdOrderId !== null,
    hasContent: Boolean(
      client ||
      vehicle ||
      descripcion ||
      kilometrajeIngreso ||
      photos.length ||
      activeStep ||
      items.length ||
      discount.descuentoTipo ||
      inspection.nivelCombustible ||
      inspection.inventario.length ||
      inspection.objetosValor ||
      inspection.observaciones ||
      assignedMechanicId ||
      createdOrderId ||
      fechaEntrega ||
      [
        inspection.llantaDelanteraIzquierda,
        inspection.llantaDelanteraDerecha,
        inspection.llantaTraseraIzquierda,
        inspection.llantaTraseraDerecha,
      ].some((value) => value !== 'no_revisado'),
    ),
    onRestore: (draft): void => {
      prefillApplied.current = true;
      setAttachedDpQuotationId(draft.attachedDpQuotationId ?? null);
      setActiveStep(
        draft.stepVersion === 2
          ? (Math.min(draft.activeStep, 3) as StepIndex)
          : (LEGACY_STEP_MAP[draft.activeStep] ?? 0),
      );
      setClient(draft.client);
      setContactClient(draft.contactClient);
      setBillingClient(draft.billingClient);
      setBillingDetails(draft.billingDetails ?? null);
      setBillingEditing(Boolean(draft.billingDetails));
      setVehicle(draft.vehicle);
      setAssignedMechanicId(canAssignMechanic ? draft.assignedMechanicId : null);
      setKilometrajeIngreso(draft.kilometrajeIngreso);
      setDescripcion(draft.descripcion);
      setFechaIngreso(draft.fechaIngreso);
      setFechaEntrega(draft.fechaEntrega);
      setItems(
        (isConversionRoute || draft.attachedDpQuotationId ? draft.items : recoverNewLines(draft.items)).map((item) => {
          const sourceId =
            item.id ?? (isConversionRoute ? Number(item.key.replace('quotation-item-', '')) : null);
          return {
            ...item,
            id: sourceId && Number.isSafeInteger(sourceId) ? sourceId : null,
            key: 'recovered-' + crypto.randomUUID(),
          };
        }),
      );
      setDiscount(draft.discount);
      setInspection(draft.inspection);
      setPhotos(
        draft.photos.map((photo) => {
          const file = new File([photo.file], photo.name, {
            type: photo.file.type,
            lastModified: photo.lastModified,
          });
          return { slot: photo.slot, file, previewUrl: URL.createObjectURL(file) };
        }),
      );
      setCreatedOrderId(draft.createdOrder?.id ?? null);
      setCreatedOrderCode(draft.createdOrder?.codigo ?? '');
      setUploadedSlots(draft.uploadedSlots);
    },
  });

  const isSubmitting =
    submitting ||
    createMutation.isPending ||
    conversionMutation.isPending ||
    uploadPhotosMutation.isPending;
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const billingPanelRef = useRef<HTMLDivElement>(null);
  const billingToggleRef = useRef<HTMLButtonElement>(null);
  const contactToggleRef = useRef<HTMLButtonElement>(null);
  const identityId = useId();
  const wizardRef = useModalOverlay({
    isOpen: overlay,
    isPending: isSubmitting,
    onClose: () => navigate('/work-orders', { replace: true }),
  });
  const setConfirmPanel = useModalOverlay({
    isOpen: showConfirm,
    onClose: () => setShowConfirm(false),
    isPending: isSubmitting,
  });
  useEffect(() => {
    const heading = stepHeadingRef.current;
    heading?.focus({ preventScroll: overlay });
    const dialog = heading?.closest('.ot-reception[role="dialog"]');
    if (dialog) dialog.scrollTop = 0;
  }, [activeStep, overlay]);
  useEffect(() => {
    if (!billingEditing) return;
    billingPanelRef.current?.focus({ preventScroll: true });
  }, [billingEditing]);
  const submissionError = isConversion ? conversionMutation.error : createMutation.error;
  const returnPath = isConversionRoute ? `/quotations/${quotationId}` : '/work-orders';
  const vehicleOwnerIsDifferent = Boolean(
    client && vehicle?.client && vehicle.client.id !== client.id,
  );

  const setPrimaryClient = (selectedClient: ClientOption): void => {
    setClient((previousClient) => {
      setContactClient((current) =>
        current === null || current.id === previousClient?.id ? selectedClient : current,
      );
      setBillingClient((current) =>
        current === null || current.id === previousClient?.id ? selectedClient : current,
      );
      return selectedClient;
    });
    setBillingEditing(false);
    setContactEditing(false);
    setErrors((current) => {
      const next = { ...current };
      delete next.clientId;
      return next;
    });
  };

  const useResponsibleForBilling = (): void => {
    if (!client) return;
    setBillingClient(client);
    setBillingDetails(null);
    setBillingEditing(false);
    setErrors((current) => {
      const next = { ...current };
      delete next.billing;
      for (const key of Object.keys(next)) {
        if (key.startsWith('billing.')) delete next[key];
      }
      return next;
    });
  };

  useEffect(() => {
    if (
      !recovery.ready ||
      createdOrderId ||
      prefillApplied.current ||
      (!isConversionRoute && preselectedClientId === null && preselectedVehicleId === null)
    )
      return;
    if (isConversionRoute && !quotationQuery.data) return;
    if (preselectedVehicleId !== null && preselectedVehicleQuery.isPending) return;
    if (initialClientId !== null && preselectedClientQuery.isPending) return;
    const selectedVehicle = preselectedVehicleQuery.data;

    const selectedResponsible = preselectedClientQuery.data
      ? toClientOption(preselectedClientQuery.data)
      : null;
    if (selectedResponsible) {
      setClient(selectedResponsible);
      setContactClient(selectedResponsible);
      setBillingClient(selectedResponsible);
    }
    if (selectedVehicle) {
      if (selectedVehicle.dpBodyTypeId && selectedVehicle.dpSizeId)
        setVehicle(toQuickVehicle(selectedVehicle, null));
      else setCandidateVehicleId(selectedVehicle.id);
      if (selectedVehicle.kilometraje !== null) {
        setKilometrajeIngreso(String(selectedVehicle.kilometraje));
      }
    }
    if (isConversionRoute && quotationQuery.data) {
      setDescripcion(quotationQuery.data.notas ?? '');
      setDiscount({
        descuentoTipo: quotationQuery.data.descuentoTipo ?? null,
        descuentoValor: String(quotationQuery.data.descuentoValor ?? 0),
      });
      setItems(quotationReceptionItems(quotationQuery.data));
      setActiveStep(selectedResponsible ? 1 : 0);
    }
    prefillApplied.current = true;
  }, [
    recovery.ready,
    createdOrderId,
    isConversionRoute,
    quotationQuery.data,
    initialClientId,
    preselectedClientId,
    preselectedVehicleId,
    preselectedClientQuery.data,
    preselectedClientQuery.isPending,
    preselectedVehicleQuery.data,
    preselectedVehicleQuery.isPending,
  ]);

  const handleClientSaved = (savedClient: Client): void => {
    const selectedClient = toClientOption(savedClient);
    if (clientModalTarget === 'primary') {
      setPrimaryClient(selectedClient);
    }
    if (clientModalTarget === 'contact') {
      setContactClient(selectedClient);
      setContactEditing(false);
    }
    if (clientModalTarget === 'billing') {
      setBillingClient(selectedClient);
      setBillingDetails(null);
    }
  };

  const selectVehicle = (selectedVehicle: QuickSearchVehicle): void => {
    if (selectedVehicle.dpBodyTypeId && selectedVehicle.dpSizeId) commitVehicle(selectedVehicle);
    else setCandidateVehicleId(selectedVehicle.id);
  };

  const commitVehicle = (
    selectedVehicle: QuickSearchVehicle,
    kilometraje?: number | null,
  ): void => {
    if (vehicle?.id !== selectedVehicle.id)
      setKilometrajeIngreso(kilometraje == null ? '' : String(kilometraje));
    setVehicle(selectedVehicle);
    setErrors((current) => {
      const next = { ...current };
      delete next.vehicleId;
      return next;
    });
  };

  const applyPrefill = (data: WorkOrderPrefillData): void => {
    setClient(toClientOption(data.client));
    setContactClient(toClientOption(data.contact));
    setBillingClient(toClientOption(data.billing));
    const savedBilling = data.order.billing;
    setBillingDetails(
      savedBilling
        ? {
            ...toClientOption(data.billing),
            nombre: savedBilling.nombre ?? data.billing.nombre,
            rut: savedBilling.rut,
            telefono: savedBilling.telefono,
            email: savedBilling.email,
            tipo: savedBilling.tipo ?? data.billing.tipo,
            direccion: savedBilling.direccion,
            region: savedBilling.region,
            comuna: savedBilling.comuna,
          }
        : null,
    );
    setBillingEditing(false);
    commitVehicle(toQuickVehicle(data.vehicle, null), data.vehicle.kilometraje);
    setPendingPrefill(null);
    setErrors({});
    notifySuccess(
      `Datos cargados desde ${data.order.codigo}. Revisa la recepción antes de continuar.`,
    );
  };

  const updateInspection = <K extends keyof InspectionDraft>(
    key: K,
    value: InspectionDraft[K],
  ): void => {
    setInspection((current) => ({ ...current, [key]: value }));
  };

  const toggleInventory = (item: VehicleInventoryItem): void => {
    setInspection((current) => ({
      ...current,
      inventario: current.inventario.includes(item)
        ? current.inventario.filter((selected) => selected !== item)
        : [...current.inventario, item],
    }));
  };

  const setInspectionPhoto = (slot: WorkOrderInspectionPhotoSlot, file: File | null): void => {
    if (file) {
      const validationError = validateInspectionFile(file);
      if (validationError) {
        notifyError(`${photoSlotLabels[slot]}: ${validationError}`);
        return;
      }
    }
    const nextPhoto = file ? { slot, file, previewUrl: URL.createObjectURL(file) } : null;
    setPhotos((current) => {
      const previous = current.find((photo) => photo.slot === slot);
      if (previous) {
        URL.revokeObjectURL(previous.previewUrl);
      }
      const withoutSlot = current.filter((photo) => photo.slot !== slot);
      if (!nextPhoto) {
        return withoutSlot;
      }
      return [...withoutSlot, nextPhoto];
    });
  };

  const replacePendingPhoto = (slot: WorkOrderInspectionPhotoSlot, file: File): void => {
    if (submissionInFlight.current || uploadedSlots.includes(slot)) return;
    const validationError = validateInspectionFile(file);
    if (validationError) {
      notifyError(validationError);
      return;
    }
    setInspectionPhoto(slot, file);
    setPhotoTransfers((current) => ({ ...current, [slot]: { percent: 0 } }));
    void recovery.persist({
      ...draftValue,
      photos: [
        ...draftValue.photos.filter((photo) => photo.slot !== slot),
        { slot, file, name: file.name, lastModified: file.lastModified },
      ],
    });
  };

  const photoMap = useMemo(() => new Map(photos.map((photo) => [photo.slot, photo])), [photos]);

  const validateStep = (step: StepIndex): boolean => {
    if (step === 0 && !client) {
      setErrors({ clientId: 'Seleccione o cree el responsable que entrega el vehículo.' });
      return false;
    }
    if (step === 0 && (!contactClient || !billingClient)) {
      setContactEditing(!contactClient);
      setBillingEditing(Boolean(contactClient && !billingClient));
      setErrors({ billing: 'Seleccione datos de contacto y facturación.' });
      return false;
    }
    if (step === 0 && billingDetails && billingDetails.id === billingClient?.id) {
      const validation = createWorkOrderSchema.shape.billing.safeParse(billingDetails);
      if (!validation.success) {
        setBillingEditing(true);
        setContactEditing(false);
        setErrors(
          getFieldErrors(
            validation.error.issues.map((issue) => ({
              ...issue,
              path: ['billing', ...issue.path],
            })),
          ),
        );
        return false;
      }
    }
    if (step === 1 && !vehicle) {
      setErrors({ vehicleId: 'Seleccione o cree el vehículo que ingresa al taller.' });
      return false;
    }
    if (step === 1 && vehicle && (!vehicle.dpBodyTypeId || !vehicle.dpSizeId)) {
      setCandidateVehicleId(vehicle.id);
      setErrors({ vehicleId: 'Completa carrocería y tamaño antes de continuar.' });
      return false;
    }
    setErrors({});
    return true;
  };

  const estimatedDelivery = (
    <label className="mt-3 block min-w-0 text-sm font-semibold text-brand-ink">
      Entrega estimada
      <DatePicker label="Entrega estimada" value={fechaEntrega} onChange={setFechaEntrega} includeTime />
      {errors.fechaEntrega && <span role="alert" className="mt-1 block text-xs text-brand-coralInk">{errors.fechaEntrega}</span>}
    </label>
  );

  const goToStep = (nextStep: StepIndex): void => {
    if (nextStep > activeStep) {
      for (const step of steps.filter((step) => step.id < nextStep)) {
        if (!validateStep(step.id)) {
          setActiveStep(step.id);
          return;
        }
      }
    }
    setActiveStep(nextStep);
  };

  const goNext = (): void => {
    // Avance explícito 3 Inspección -> 4 Servicios. validateStep(2) siempre
    // permite avanzar (la inspección es opcional), se usa update funcional
    // para evitar cierre stale.
    if (activeStep >= 3 || !validateStep(activeStep)) {
      return;
    }
    setActiveStep((previous) => (previous < 3 ? ((previous + 1) as StepIndex) : previous));
  };

  const buildPayload = (): ReturnType<typeof createWorkOrderSchema.safeParse> => {
    if (!client || !contactClient || !billingClient || !vehicle) {
      return createWorkOrderSchema.safeParse({});
    }

    return createWorkOrderSchema.safeParse({
      ...(!isConversion ? discount : {}),
      emailPhotoSlots: photos.map((photo) => photo.slot),
      clientId: client.id,
      contactClientId: contactClient.id,
      billingClientId: billingClient.id,
      ...(billingDetails?.id === billingClient.id ? { billing: billingDetails } : {}),
      vehicleId: vehicle.id,
      assignedMechanicId,

      kilometrajeIngreso: kilometrajeIngreso === '' ? null : kilometrajeIngreso,
      descripcion,
      fechaIngreso: toIsoDateTime(fechaIngreso),
      fechaEntrega: toIsoDateTime(fechaEntrega),
      inspection: {
        nivelCombustible: inspection.nivelCombustible || null,
        llantaDelanteraIzquierda: inspection.llantaDelanteraIzquierda || null,
        llantaDelanteraDerecha: inspection.llantaDelanteraDerecha || null,
        llantaTraseraIzquierda: inspection.llantaTraseraIzquierda || null,
        llantaTraseraDerecha: inspection.llantaTraseraDerecha || null,
        inventario: inspection.inventario,
        objetosValor: inspection.objetosValor,
        observaciones: inspection.observaciones,
      },
      items: receiptItems
        .filter((item) => item.descripcion.trim().length > 0)
        .map((item) => ({
          catalogItemId: item.catalogItemId,
          division: item.division,
          subtipo: item.subtipo,
          esAPedido: item.esAPedido,
          ...(item.dpPricing ? { dpPricing: item.dpPricing } : {}),
          ...(canAssignMechanic
            ? { assignedUserId: item.assignedUserId ?? null, teamMembers: item.teamMembers }
            : {}),
          descripcion: item.descripcion,
          tipoLinea: item.tipoLinea,
          unidadMedida: item.unidadMedida,
          cantidad: item.cantidad,
          precioUnitario: item.precioUnitario,
          ...(!isConversion
            ? {
                descuentoTipo: item.descuentoTipo ?? null,
                descuentoValor: item.descuentoValor ?? 0,
              }
            : {}),
          horasHombreEstimadas: item.horasHombreEstimadas,
          estadoOperativo: item.estadoOperativo,
          notasOperativas: item.notasOperativas,
        })),
    });
  };

  const handleOpenConfirm = (): void => {
    if (createdOrderId) {
      navigate(isConversion && !canReadWorkOrders ? returnPath : `/work-orders/${createdOrderId}`);
      return;
    }
    if (attachedLoading || attachedError) {
      setActiveStep(3);
      return;
    }
    // Validar pasos base antes de mostrar el resumen
    for (const step of [0, 1] as const) {
      if (!validateStep(step)) {
        setActiveStep(step);
        return;
      }
    }
    const result = buildPayload();
    const invalidVehiclePricing = receiptItems.findIndex(
      (item) =>
        item.dpPricing &&
        (item.dpPricing.bodyTypeId !== vehicle?.dpBodyTypeId ||
          item.dpPricing.sizeId !== vehicle?.dpSizeId),
    );
    if (invalidVehiclePricing >= 0) {
      setActiveStep(3);
      setErrors({
        [`items.${invalidVehiclePricing}.dpPricing`]:
          'El vehículo cambió. Edita este servicio D&P para recalcular su tarifa.',
      });
      return;
    }
    if (!result.success) {
      setErrors(getFieldErrors(result.error.issues));
      return;
    }
    if (!isConversion) {
      try {
        calculateQuotationPricing(result.data.items, discount);
      } catch (error) {
        setErrors({
          descuentoValor: error instanceof Error ? error.message : 'Descuento inválido',
        });
        setActiveStep(3);
        return;
      }
    }
    setErrors({});
    setShowConfirm(true);
  };

  const uploadPendingPhotos = async (snapshot: WorkOrderRecovery): Promise<void> => {
    const order = snapshot.createdOrder;
    if (!order) return;
    const completed = new Set(snapshot.uploadedSlots);
    const pending = snapshot.photos.filter((photo) => !completed.has(photo.slot));
    const controller = new AbortController();
    uploadController.current = controller;
    try {
      if (pending.length > 0) {
        await uploadPhotosMutation.mutateAsync({
          id: order.id,
          photos: pending.map((photo) => ({
            slot: photo.slot,
            file: new File([photo.file], photo.name, {
              type: photo.file.type,
              lastModified: photo.lastModified,
            }),
          })),
          continueOnError: true,
          signal: controller.signal,
          onProgress: (slot, percent) => {
            if (pageMounted.current)
              setPhotoTransfers((current) => ({ ...current, [slot]: { percent } }));
          },
          onFailed: (slot, error) => {
            if (pageMounted.current)
              setPhotoTransfers((current) => ({
                ...current,
                [slot]: {
                  percent: 0,
                  error: getApiErrorMessage(error, 'No se pudo subir. Puedes reintentar.'),
                },
              }));
          },
          onUploaded: async (photo) => {
            completed.add(photo.slot);
            const saved = [...completed];
            await recovery.persist({ ...snapshot, uploadedSlots: saved });
            if (pageMounted.current) setUploadedSlots(saved);
          },
        });
      }
      await recovery.clear();
      if (pageMounted.current) {
        notifySuccess('Orden ' + order.codigo + ' guardada con todas sus fotos.');
        navigate(isConversion && !canReadWorkOrders ? returnPath : '/work-orders/' + order.id);
      }
    } catch (error) {
      if (pageMounted.current)
        notifyError(
          getApiErrorMessage(error, 'La OT está guardada. Puedes reintentar las fotos pendientes.'),
        );
    } finally {
      if (uploadController.current === controller) uploadController.current = null;
    }
  };
  const retryPendingPhotos = (): void => {
    if (submissionInFlight.current || !createdOrderId || !canUploadPhotos) return;
    submissionInFlight.current = true;
    setSubmitting(true);
    void uploadPendingPhotos(draftValue).finally(() => {
      submissionInFlight.current = false;
      if (pageMounted.current) setSubmitting(false);
    });
  };

  const handleConfirmCreate = (): void => {
    if (!recovery.ready || submissionInFlight.current || createdOrderId) return;
    if (attachedLoading || attachedError) {
      setShowConfirm(false);
      setActiveStep(3);
      return;
    }
    const result = buildPayload();
    if (!result.success) {
      setErrors(getFieldErrors(result.error.issues));
      setShowConfirm(false);
      return;
    }

    setErrors({});
    createMutation.reset();
    conversionMutation.reset();
    uploadPhotosMutation.reset();
    submissionInFlight.current = true;
    setSubmitting(true);
    requestPending.current = true;
    void (async () => {
      try {
        const workOrder = isConversion
          ? (
              await conversionMutation.mutateAsync({
                id: quotationId,
                data: convertQuotationToWorkOrderSchema.strip().parse({
                  ...result.data,
                  ...(canAssignMechanic
                    ? {
                        itemAssignments: receiptItems.map((item) => ({
                          quotationItemId:
                            item.id ?? Number(item.key.replace('quotation-item-', '')),
                          assignedUserId: item.assignedUserId ?? null,
                          teamMembers: item.teamMembers,
                        })),
                      }
                    : {}),
                }),
              })
            ).workOrder
          : await createMutation.mutateAsync(result.data);
        const checkpoint: WorkOrderRecovery = {
          ...draftValue,
          createdOrder: { id: workOrder.id, codigo: workOrder.codigo },
          uploadedSlots: [],
        };
        await recovery.persist(checkpoint);
        requestPending.current = false;
        if (!pageMounted.current) return;
        setCreatedOrderId(workOrder.id);
        setCreatedOrderCode(workOrder.codigo);
        setShowConfirm(false);
        await uploadPendingPhotos(checkpoint);
      } catch (error) {
        notifyError(getApiErrorMessage(error, 'No fue posible crear la orden.'));
      } finally {
        requestPending.current = false;
        submissionInFlight.current = false;
        if (pageMounted.current) setSubmitting(false);
      }
    })();
  };

  const submit = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    // El alta definitiva pasa por el modal de confirmación con resumen
    handleOpenConfirm();
  };

  if (
    isConversionRoute &&
    Number.isInteger(quotationId) &&
    quotationId > 0 &&
    (quotationQuery.isPending ||
      (initialClientId !== null && preselectedClientQuery.isPending) ||
      (preselectedVehicleId !== null && preselectedVehicleQuery.isPending))
  ) {
    return (
      <div role="status" className="flex items-center gap-2 p-6 text-brand-muted">
        <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden="true" />
        Cargando cotización...
      </div>
    );
  }
  const recoverableOrderId = createdOrderId ?? recovery.candidate?.payload.createdOrder?.id;
  const vehicleSelectionOpen = !vehicle || choosingVehicle;
  if (
    isConversionRoute &&
    (!Number.isInteger(quotationId) ||
      quotationId <= 0 ||
      quotationQuery.isError ||
      !quotationQuery.data ||
      (quotationQuery.data.workOrderId !== null &&
        quotationQuery.data.workOrderId !== recoverableOrderId) ||
      quotationQuery.data.archivedAt)
  ) {
    return (
      <section className="space-y-4 p-6">
        <p role="alert" className="text-brand-coralInk">
          {quotationQuery.data?.workOrderId
            ? 'Esta cotización ya tiene una OT vinculada.'
            : quotationQuery.data?.archivedAt
              ? 'La cotización está archivada.'
              : 'No se pudo cargar la cotización para recepción.'}
        </p>
        <Link to={quotationQuery.data?.origen === 'dp' ? '/quotations/dp' : '/quotations'} className="font-semibold text-brand-primaryInk">
          Volver a cotizaciones
        </Link>
      </section>
    );
  }

  const wizard = (
    <div
      className="reception-page reception-create-page ot-reception min-w-0"
      ref={wizardRef}
      role={overlay ? 'dialog' : undefined}
      aria-modal={overlay || undefined}
      aria-labelledby="ot-create-heading"
      tabIndex={-1}
      data-stage={activeStep}
      aria-busy={isSubmitting}
      data-form-active={!createdOrderId}
    >
      {isSubmitting && (
        <SavingOverlay
          progress={
            uploadPhotosMutation.isPending && photos.length
              ? photos.reduce(
                  (sum, photo) =>
                    sum +
                    (uploadedSlots.includes(photo.slot)
                      ? 100
                      : (photoTransfers[photo.slot]?.percent ?? 0)),
                  0,
                ) / photos.length
              : undefined
          }
          message={
            uploadPhotosMutation.isPending
              ? 'Guardando fotos de la OT…'
              : 'Guardando orden de trabajo…'
          }
          detail={
            uploadPhotosMutation.isPending
              ? uploadedSlots.length +
                ' de ' +
                photos.length +
                ' fotos confirmadas. Las fotos guardadas se conservan.'
              : 'El correo se preparará automáticamente con el documento completo.'
          }
        />
      )}
      <header className="ot-reception-heading">
        <span><ClipboardList aria-hidden="true" /></span>
        <h1 id="ot-create-heading">
          {isConversionRoute ? `Recepción de ${quotationQuery.data?.codigo}` : 'Nuevo registro · Orden de trabajo'}
        </h1>
        <Link to={returnPath} replace={overlay} aria-disabled={isSubmitting} onClick={(event) => { if (isSubmitting) event.preventDefault(); }} aria-label={isConversionRoute ? 'Volver a cotización' : 'Volver a órdenes'} title="Cerrar">
          <X aria-hidden="true" />
        </Link>
      </header>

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
      {createdOrderId && photos.length > uploadedSlots.length && (
        <PendingInspectionPhotos
          code={createdOrderCode}
          photos={photos.map((photo) => ({
            slot: photo.slot,
            previewUrl: photo.previewUrl,
            label: photoSlotLabels[photo.slot],
          }))}
          savedSlots={uploadedSlots}
          transfers={photoTransfers}
          busy={isSubmitting}
          canUpload={canUploadPhotos}
          onRetry={retryPendingPhotos}
          onReplace={replacePendingPhoto}
        />
      )}
      {createdOrderId && (
        <Link
          to={isConversion && !canReadWorkOrders ? returnPath : '/work-orders/' + createdOrderId}
          className="inline-flex min-h-10 items-center font-semibold text-brand-primaryInk"
        >
          Ver la OT guardada
        </Link>
      )}
      {!createdOrderId && (
        <form
          onSubmit={submit}
          className="reception-form overflow-hidden rounded-lg border border-brand-line bg-white shadow-sm"
        >
          <fieldset
            disabled={!recovery.ready || isSubmitting || createdOrderId !== null}
            className="min-w-0"
          >
            <WorkOrderReceptionNavigation activeStep={activeStep} onStep={goToStep} />
            <div className="reception-workspace">
              <motion.div
                key={activeStep}
                initial={{ opacity: 0, x: 24 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                className="reception-step-content p-5 sm:p-6"
                data-reception-step={activeStep}
              >
                <div className="reception-step-heading sr-only">
                  <span>
                    Paso {activeStep + 1} de {steps.length}
                  </span>
                  <h2 ref={stepHeadingRef} tabIndex={-1}>
                    {steps[activeStep].heading}
                  </h2>
                  <p>{steps[activeStep].description}</p>
                </div>
                {activeStep === 0 && (
                  <div
                    className="reception-identity-step reception-identity-grid"
                    data-editing={billingEditing || contactEditing}
                  >
                    <div className="ot-client-actions">
                      <button type="button" onClick={() => setClientModalTarget('primary')}>
                        <Plus aria-hidden="true" /> Nuevo cliente
                      </button>
                      <button
                        type="button"
                        disabled={!client || billingUsesResponsible}
                        onClick={useResponsibleForBilling}
                      >
                        Usar datos del cliente
                      </button>
                    </div>
                    <section className="reception-responsible" aria-label="Responsable del ingreso">
                      <header className="reception-identity-heading">
                        <span className="reception-identity-icon" aria-hidden="true">
                          <UserRound />
                        </span>
                        <div>
                          <h3>Responsable del ingreso</h3>
                          <p>La persona o empresa que entrega el vehículo.</p>
                        </div>
                      </header>
                      <ClientChoicePanel
                        title="Responsable del ingreso"
                        label="Buscar responsable"
                        selectedClient={client}
                        onSelect={setPrimaryClient}
                      />
                      {errors.clientId && (
                        <p role="alert" className="reception-identity-error">
                          {errors.clientId}
                        </p>
                      )}
                      {!isConversion && canReadWorkOrders && (
                        <div className="reception-identity-reuse">
                          <span>¿Ya lo recibiste antes?</span>
                          <button
                            type="button"
                            className="reception-prefill-action"
                            onClick={() => setPrefillOpen(true)}
                          >
                            <NotebookPen aria-hidden="true" /> Cargar desde una OT
                          </button>
                          <p>Reutiliza cliente y vehículo, sin copiar los trabajos.</p>
                        </div>
                      )}
                    </section>

                    <section
                      className="reception-contact-billing"
                      aria-label="Contacto y facturación"
                    >
                      <header className="reception-identity-heading">
                        <span className="reception-identity-icon" aria-hidden="true">
                          <Building2 />
                        </span>
                        <div>
                          <h3>Contacto y facturación</h3>
                          <p>Usa los mismos datos o personaliza solo lo necesario.</p>
                        </div>
                      </header>
                      {client ? (
                        <div className="reception-identity-settings">
                          <div className="reception-identity-ready" role="status">
                            <Check aria-hidden="true" />
                            <p>
                              Responsable listo.{' '}
                              {billingUsesResponsible && contactClient?.id === client.id
                                ? 'Usaremos sus datos para el contacto y la facturación.'
                                : 'Revisa los datos de contacto y facturación de esta OT.'}
                            </p>
                          </div>

                          <section
                            className="reception-identity-setting"
                            data-open={billingEditing}
                            aria-label="Facturación"
                          >
                            <button
                              ref={billingToggleRef}
                              type="button"
                              className="reception-identity-toggle"
                              aria-label="Editar facturación"
                              aria-expanded={billingEditing}
                              data-inline-panel=""
                              aria-controls={`${identityId}-billing`}
                              onClick={() => {
                                setBillingEditing(!billingEditing);
                                setContactEditing(false);
                              }}
                            >
                              <span className="reception-identity-icon" aria-hidden="true">
                                <Building2 />
                              </span>
                              <span className="reception-identity-toggle-copy">
                                <strong>
                                  {billingUsesResponsible
                                    ? 'Se factura al responsable'
                                    : 'Facturación personalizada'}
                                </strong>
                                <span>
                                  {effectiveBillingClient
                                    ? `${effectiveBillingClient.nombre} · ${effectiveBillingClient.rut ? formatRut(effectiveBillingClient.rut) : 'Sin RUT'}`
                                    : 'Selecciona a quién se factura'}
                                </span>
                              </span>
                              <span className="reception-identity-toggle-action">
                                {billingEditing ? 'Cerrar' : 'Editar'}{' '}
                                <ChevronDown aria-hidden="true" />
                              </span>
                            </button>
                            <div id={`${identityId}-billing`} hidden={!billingEditing}>
                              <div
                                className="reception-identity-editor"
                                ref={billingPanelRef}
                                tabIndex={-1}
                              >
                                {!billingUsesResponsible && (
                                  <div className="reception-identity-editor-note">
                                    <button
                                      type="button"
                                      className="reception-copy-action"
                                      onClick={useResponsibleForBilling}
                                    >
                                      Usar datos del responsable
                                    </button>
                                  </div>
                                )}
                                <ClientChoicePanel
                                  title="Datos de facturación"
                                  label="Datos de facturación"
                                  selectedClient={billingClient}
                                  onSelect={(next) => {
                                    setBillingClient(next);
                                    setBillingDetails(null);
                                  }}
                                  onCreate={() => setClientModalTarget('billing')}
                                  responsible={client}
                                  copyLabel="Facturar al cliente de recepción"
                                  renderSelected={(onChangeClient) =>
                                    effectiveBillingClient && (
                                      <ReceptionBillingFields
                                        value={effectiveBillingClient}
                                        errors={errors}
                                        edited={billingDetails?.id === billingClient?.id}
                                        onChange={setBillingDetails}
                                        onChangeClient={onChangeClient}
                                        onReset={() => setBillingDetails(null)}
                                      />
                                    )
                                  }
                                />
                                <div className="reception-identity-editor-footer">
                                  <button
                                    type="button"
                                    className="reception-identity-done"
                                    onClick={() => {
                                      if (!validateStep(0)) return;
                                      setBillingEditing(false);
                                      billingToggleRef.current?.focus();
                                    }}
                                  >
                                    <Check aria-hidden="true" /> Listo
                                  </button>
                                </div>
                              </div>
                            </div>
                          </section>

                          <section
                            className="reception-identity-setting"
                            data-open={contactEditing}
                            aria-label="Contacto de la OT"
                          >
                            <button
                              ref={contactToggleRef}
                              type="button"
                              className="reception-identity-toggle"
                              aria-label="Cambiar contacto"
                              aria-expanded={contactEditing}
                              data-inline-panel=""
                              aria-controls={`${identityId}-contact`}
                              onClick={() => {
                                setContactEditing(!contactEditing);
                                setBillingEditing(false);
                              }}
                            >
                              <span className="reception-identity-icon" aria-hidden="true">
                                <UserRound />
                              </span>
                              <span className="reception-identity-toggle-copy">
                                <strong>Contacto de la OT</strong>
                                <span>
                                  {contactClient?.id === client.id
                                    ? `Mismo responsable · ${contactClient.telefono || 'Sin teléfono registrado'}`
                                    : contactClient
                                      ? `${contactClient.nombre} · ${contactClient.telefono || 'Sin teléfono registrado'}`
                                      : 'Selecciona un contacto'}
                                </span>
                              </span>
                              <span className="reception-identity-toggle-action">
                                {contactEditing ? 'Cerrar' : 'Cambiar'}{' '}
                                <ChevronDown aria-hidden="true" />
                              </span>
                            </button>
                            <div id={`${identityId}-contact`} hidden={!contactEditing}>
                              {contactEditing && (
                                <div className="reception-identity-editor">
                                  <p className="reception-contact-explanation">
                                    ¿A quién contactamos sobre los trabajos? No cambia al
                                    responsable ni a quién se factura.
                                  </p>
                                  <ClientSearchPicker
                                    label="Datos de contacto"
                                    selectedClient={contactClient}
                                    autoFocus
                                    onSelect={(next) => {
                                      setContactClient(next);
                                      setContactEditing(false);
                                      contactToggleRef.current?.focus();
                                    }}
                                    onCreate={() => setClientModalTarget('contact')}
                                  />
                                  {contactClient?.id !== client.id && (
                                    <button
                                      type="button"
                                      className="reception-copy-action"
                                      onClick={() => {
                                        setContactClient(client);
                                        setContactEditing(false);
                                        contactToggleRef.current?.focus();
                                      }}
                                    >
                                      Usar al responsable como contacto
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="reception-contact-cancel"
                                    onClick={() => {
                                      setContactEditing(false);
                                      contactToggleRef.current?.focus();
                                    }}
                                  >
                                    Conservar selección
                                  </button>
                                </div>
                              )}
                            </div>
                          </section>
                          {errors.billing && (
                            <p role="alert" className="reception-identity-error">
                              {errors.billing}
                            </p>
                          )}
                        </div>
                      ) : (
                        <input className="ot-billing-preview" aria-label="Facturación" readOnly value="" placeholder="Se completa con el cliente" />
                      )}
                    </section>
                  </div>
                )}

                {activeStep === 1 && (
                  <div className="reception-vehicle-layout" data-selected={!vehicleSelectionOpen}>
                    {!vehicleSelectionOpen && (
                      <div className="reception-vehicle-card rounded-lg border border-brand-line bg-white p-4">
                        <p className="text-xs font-bold uppercase text-brand-muted">
                          Vehículo seleccionado
                        </p>
                        {vehicle ? (
                          <div className="mt-4 space-y-4">
                            <div className="flex items-start gap-3">
                              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-brand-line/40 text-brand-primaryInk">
                                <Car className="h-5 w-5" aria-hidden="true" />
                              </span>
                              <div className="min-w-0">
                                <p className="font-mono text-lg font-bold text-brand-primaryInk">
                                  {vehicle.patente}
                                </p>
                                <p className="text-sm text-brand-muted">
                                  {[vehicle.marca, vehicle.modelo, vehicle.ano]
                                    .filter(Boolean)
                                    .join(' ') || 'Sin datos técnicos'}
                                </p>
                                <p className="mt-1 text-xs text-brand-muted">
                                  {vehicle.client
                                    ? `Propietario registrado: ${vehicle.client.nombre}`
                                    : 'Sin propietario registrado'}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-brand-line px-3 text-sm font-semibold text-brand-ink hover:bg-brand-pale"
                              onClick={() => setChoosingVehicle(true)}
                            >
                              Cambiar vehículo
                            </button>
                          </div>
                        ) : (
                          <div className="mt-4 rounded-lg border border-dashed border-brand-line px-4 py-8 text-center text-sm text-brand-muted">
                            <p>Seleccione o registre el vehículo que ingresa.</p>
                            {isConversion &&
                              (quotationQuery.data?.dpBodyTypeId ||
                                quotationQuery.data?.dpVehicleRef) && (
                                <p className="mt-2 inline-block rounded-full bg-purple-50 px-3 py-1 text-xs font-semibold text-purple-800">
                                  Cotizado D&amp;P sin patente:{' '}
                                  {quotationQuery.data.dpVehicleRef ||
                                    [quotationQuery.data.dpBodyTypeId, quotationQuery.data.dpSizeId]
                                      .filter(Boolean)
                                      .join(' · ')}
                                </p>
                              )}
                          </div>
                        )}
                      </div>
                    )}
                    {(vehicleSelectionOpen || vehicleOwnerIsDifferent || errors.vehicleId) && (
                      <section className="reception-vehicle-panel rounded-lg border border-brand-line bg-white p-4">
                        <div hidden={!vehicleSelectionOpen} className="reception-vehicle-tools">
                          <div>
                            <h3 className="font-bold text-brand-primaryInk">Buscar vehículo</h3>
                          </div>
                        </div>
                        <div hidden={!vehicleSelectionOpen} className="mt-4">
                          <div className="reception-vehicle-search-row">
                            <QuickVehicleSearch
                              presentation="reception"
                              onSelectVehicle={(next) => {
                                selectVehicle(next);
                                setChoosingVehicle(false);
                              }}
                              suggestedClient={client}
                              placeholder="Buscar por patente, marca o modelo"
                            />
                            <button
                              type="button"
                              className="reception-create-vehicle-action"
                              onClick={() => setVehicleModalOpen(true)}
                            >
                              <Plus aria-hidden="true" /> Crear vehículo
                            </button>
                          </div>
                          {vehicle && (
                            <button
                              type="button"
                              className="reception-copy-action"
                              onClick={() => setChoosingVehicle(false)}
                            >
                              Conservar vehículo seleccionado
                            </button>
                          )}
                        </div>

                        {vehicleOwnerIsDifferent && (
                          <div className="mt-4 flex items-start gap-2 rounded-lg border border-brand-line bg-brand-goldPale px-3 py-3 text-sm text-brand-goldInk">
                            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                            <div>
                              <p className="font-semibold">
                                El propietario del vehículo es diferente al responsable de la OT.
                              </p>
                            </div>
                          </div>
                        )}
                        {errors.vehicleId && (
                          <p className="mt-3 text-sm text-brand-coralInk">{errors.vehicleId}</p>
                        )}
                      </section>
                    )}
                  </div>
                )}

                {activeStep === 2 && (
                  <div className="reception-inspection-grid">
                    {/* Fechas y motivo de ingreso */}
                    <section className="reception-basic-card rounded-lg border border-brand-line bg-brand-line/60 p-4">
                      <h3 className="mb-3 text-sm font-bold uppercase tracking-wide text-brand-primaryInk">
                        Datos de la orden
                      </h3>
                      <div className="grid gap-4">
                        <label className="text-sm font-semibold text-brand-ink">
                          Fecha de ingreso
                          <DatePicker
                            label="Fecha de ingreso"
                            value={fechaIngreso}
                            onChange={setFechaIngreso}
                            includeTime
                            allowClear={false}
                          />
                          {errors.fechaIngreso && (
                            <span className="mt-1 block text-xs font-normal text-brand-coralInk">
                              {errors.fechaIngreso}
                            </span>
                          )}
                        </label>
                      </div>
                      <div className="reception-basic-extras grid gap-4 md:grid-cols-2">
                        <label className="text-sm font-semibold text-brand-ink">
                          Kilometraje de entrada
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={kilometrajeIngreso}
                            onChange={(event) => setKilometrajeIngreso(event.target.value)}
                            className={inputClassName}
                            placeholder="0"
                            aria-invalid={Boolean(errors.kilometrajeIngreso)}
                          />
                          {errors.kilometrajeIngreso && (
                            <span className="mt-1 block text-xs font-normal text-brand-coralInk">
                              {errors.kilometrajeIngreso}
                            </span>
                          )}
                        </label>
                        <label className="text-sm font-semibold text-brand-ink">
                          Nivel de combustible
                          <select
                            value={inspection.nivelCombustible}
                            onChange={(event) =>
                              updateInspection(
                                'nivelCombustible',
                                event.target.value as FuelLevel | '',
                              )
                            }
                            className={inputClassName}
                          >
                            <option value="">Sin registrar</option>
                            {FUEL_LEVELS.map((fuelLevel) => (
                              <option key={fuelLevel} value={fuelLevel}>
                                {fuelLabels[fuelLevel]}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <label className="mt-3 block text-sm font-semibold text-brand-ink">
                        Motivo de ingreso / diagnóstico preliminar
                        <textarea
                          value={descripcion}
                          onChange={(event) => setDescripcion(event.target.value)}
                          rows={3}
                          className="mt-2 w-full resize-y rounded-lg border border-brand-line px-3 py-2 font-normal outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15"
                          placeholder="Describa la falla reportada por el cliente"
                        />
                      </label>
                    </section>

                    <InspectionDisclosure
                      kind="tires"
                      title="Estado de las llantas"
                      summary={
                        Object.entries(inspection).filter(
                          ([key, value]) =>
                            key.startsWith('llanta') && value !== '' && value !== 'no_revisado',
                        ).length + '/4 revisadas'
                      }
                      initiallyOpen={Object.entries(inspection).some(
                        ([key, value]) =>
                          key.startsWith('llanta') && value !== '' && value !== 'no_revisado',
                      )}
                    >
                      <section aria-labelledby="tires-title">
                        <h3 id="tires-title" className="font-bold text-brand-primaryInk">
                          Llantas
                        </h3>
                        <div className="mt-3 grid gap-3 md:grid-cols-2">
                          {(
                            [
                              ['llantaDelanteraIzquierda', 'Delantera izquierda'],
                              ['llantaDelanteraDerecha', 'Delantera derecha'],
                              ['llantaTraseraIzquierda', 'Trasera izquierda'],
                              ['llantaTraseraDerecha', 'Trasera derecha'],
                            ] as const
                          ).map(([key, label]) => (
                            <label key={key} className="text-sm font-semibold text-brand-ink">
                              {label}
                              <select
                                value={inspection[key]}
                                onChange={(event) =>
                                  updateInspection(key, event.target.value as TireCondition)
                                }
                                className={inputClassName}
                              >
                                {TIRE_CONDITIONS.map((condition) => (
                                  <option key={condition} value={condition}>
                                    {tireLabels[condition]}
                                  </option>
                                ))}
                              </select>
                            </label>
                          ))}
                        </div>
                      </section>
                    </InspectionDisclosure>

                    <InspectionDisclosure
                      kind="photos"
                      title="Fotos del vehículo"
                      summary={photos.length + '/9 fotos'}
                      initiallyOpen={photos.length > 0}
                    >
                      <section className="reception-photos" aria-labelledby="photos-title">
                        <div className="flex items-center gap-2">
                          <Camera className="h-5 w-5 text-brand-primaryInk" aria-hidden="true" />
                          <h3 id="photos-title" className="font-bold text-brand-primaryInk">
                            Registro fotográfico
                          </h3>
                          <span className="reception-photo-count">{photos.length}/9 fotos</span>
                        </div>
                        <p className="reception-photo-guide-intro">
                          Izquierda y derecha se consideran desde el asiento del conductor.
                        </p>
                        <p className="reception-photo-upload-note">
                          Las fotos se subirán al confirmar la OT.
                        </p>
                        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                          {RECEPTION_PHOTO_GUIDES.map(({ slot, image, hint }) => (
                            <ReceptionPhotoCard
                              key={slot}
                              label={photoSlotLabels[slot]}
                              guideImage={image}
                              hint={hint}
                              photo={photoMap.get(slot)}
                              canUpload={canUploadPhotos}
                              onSelect={(file) => setInspectionPhoto(slot, file)}
                            />
                          ))}
                        </div>
                      </section>
                    </InspectionDisclosure>

                    <InspectionDisclosure
                      kind="inventory"
                      title="Inventario interno"
                      summary={inspection.inventario.length + ' elementos'}
                      initiallyOpen={inspection.inventario.length > 0}
                    >
                      <section className="reception-inventory" aria-labelledby="inventory-title">
                        <h3 id="inventory-title" className="font-bold text-brand-primaryInk">
                          Inventario interno
                        </h3>
                        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                          {VEHICLE_INVENTORY_ITEMS.map((item) => (
                            <label
                              key={item}
                              className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-brand-line px-3 py-2 text-sm text-brand-ink hover:bg-brand-pale"
                            >
                              <input
                                type="checkbox"
                                checked={inspection.inventario.includes(item)}
                                onChange={() => toggleInventory(item)}
                                className="h-4 w-4 rounded border-brand-line text-brand-primaryInk focus:ring-brand-primary"
                              />
                              <span className="reception-inventory-name">
                                {inventoryLabels[item]}
                              </span>
                            </label>
                          ))}
                        </div>
                      </section>
                    </InspectionDisclosure>

                    <InspectionDisclosure
                      kind="notes"
                      title="Observaciones adicionales"
                      initiallyOpen={Boolean(inspection.objetosValor || inspection.observaciones)}
                    >
                      <section className="grid gap-4 lg:grid-cols-2">
                        <label className="text-sm font-semibold text-brand-ink">
                          Objetos de valor
                          <textarea
                            value={inspection.objetosValor}
                            onChange={(event) =>
                              updateInspection('objetosValor', event.target.value)
                            }
                            rows={4}
                            className="mt-2 w-full resize-y rounded-lg border border-brand-line px-3 py-2 font-normal outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15"
                            placeholder="Documentos, herramientas, accesorios especiales"
                          />
                        </label>
                        <label className="text-sm font-semibold text-brand-ink">
                          Observaciones de inspección
                          <textarea
                            value={inspection.observaciones}
                            onChange={(event) =>
                              updateInspection('observaciones', event.target.value)
                            }
                            rows={4}
                            className="mt-2 w-full resize-y rounded-lg border border-brand-line px-3 py-2 font-normal outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15"
                            placeholder="Rayones, golpes, testigos encendidos, notas del asesor"
                          />
                        </label>
                      </section>
                    </InspectionDisclosure>
                  </div>
                )}

                {activeStep === 3 && (
                  <div className="reception-services-step space-y-4">
                    {!isConversionRoute && vehicle && (
                      attachedDpQuotationId !== null || canReadQuotations
                    ) && (
                      <ReceptionDpQuotations key={vehicle.id} vehicleId={vehicle.id}
                        selectedId={attachedDpQuotationId} selectedCode={attachedQuotation?.codigo}
                        onSelect={(id) => { setAttachedDpQuotationId(id); setErrors({}); }}
                      />
                    )}
                    {attachedLoading ? (
                      <p role="status" className="text-sm text-brand-muted">Cargando servicios de la cotización…</p>
                    ) : attachedError ? (
                      <p role="alert" className="text-sm text-brand-coralInk">
                        {attachedError}{' '}
                        {quotationQuery.isError && (
                          <button type="button" className="font-semibold underline" onClick={() => void quotationQuery.refetch()}>Reintentar</button>
                        )}
                      </p>
                    ) : isConversion ? (
                      <section
                        aria-label="Servicios de la cotización"
                        className="reception-imported-services min-w-0 space-y-3"
                      >
                        <h2 className="font-semibold text-brand-primaryInk">
                          Servicios y repuestos de {quotationQuery.data?.codigo}
                        </h2>
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-sm">
                            <thead className="border-b border-brand-line text-brand-muted">
                              <tr>
                                <th className="p-3">Descripción</th>
                                <th className="p-3 text-right">Cantidad</th>
                                <th className="p-3 text-right">Precio</th>
                                <th className="p-3 text-right">Subtotal</th>
                              </tr>
                            </thead>
                            <tbody>
                              {receiptItems.map((item) => (
                                <tr key={item.key} className="border-b border-brand-line">
                                  <td className="p-3">
                                    {item.descripcion}
                                    <small className="reception-imported-unit">
                                      {UNIT_MEASURE_LABELS[item.unidadMedida]}
                                      {item.horasHombreEstimadas
                                        ? ` · ${item.horasHombreEstimadas} h / unidad`
                                        : ''}
                                    </small>
                                  </td>
                                  <td className="p-3 text-right" data-column="Cantidad">
                                    {item.cantidad}
                                  </td>
                                  <td
                                    className="whitespace-nowrap p-3 text-right"
                                    data-column="Precio unitario"
                                  >
                                    {formatClp(Number(item.precioUnitario))}
                                  </td>
                                  <td
                                    className="whitespace-nowrap p-3 text-right"
                                    data-column="Subtotal"
                                  >
                                    {formatClp(calculateQuotationPricing([item]).total)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        {receiptItems.length === 0 && (
                          <p className="text-sm text-brand-muted">
                            Sin servicios ni repuestos cotizados.
                          </p>
                        )}
                        <QuotationDiscountSummary
                          items={receiptItems}
                          value={receiptDiscount}
                          onChange={setDiscount}
                          readOnly
                          testId="conversion-total"
                        />
                        {estimatedDelivery}
                      </section>
                    ) : (
                      <WorkOrderItemsEditor
                        serviceWorkspace
                        showEmptySummary={Boolean(discount.descuentoTipo)}
                        vehicle={vehicle}
                        onLoadFromOrder={canReadWorkOrders ? () => setPrefillOpen(true) : undefined}
                        catalogFooter={
                          <>
                            <QuotationDiscountSummary
                              variant="controls"
                              items={items.filter((item) => item.descripcion.trim())}
                              value={discount}
                              onChange={setDiscount}
                            />
                            {errors.descuentoValor && (
                              <p role="alert" className="text-sm text-brand-coralInk">{errors.descuentoValor}</p>
                            )}
                            {estimatedDelivery}
                          </>
                        }
                        selectionFooter={
                          <>
                            <QuotationDiscountSummary
                              variant="totals"
                              items={items.filter((item) => item.descripcion.trim())}
                              value={discount}
                              onChange={setDiscount}
                              testId="work-order-total"
                            />
                          </>
                        }
                        items={items}
                        onChange={(next) => {
                          setItems(next);
                          setErrors((current) =>
                            Object.fromEntries(
                              Object.entries(current).filter(
                                ([path]) => !path.startsWith('items.'),
                              ),
                            ),
                          );
                        }}
                        errors={errors}
                        presentation="reception"
                        showExecution={false}
                        showDiscounts
                        showTotal={false}
                        mechanics={undefined}
                      />
                    )}
                  </div>
                )}
              </motion.div>
            </div>

            {submissionError && (
              <div
                className="mx-5 mb-5 flex items-center gap-2 rounded-lg border border-brand-coral/30 bg-brand-coralPale px-4 py-3 text-sm text-brand-coralInk"
                role="alert"
              >
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                {getApiErrorMessage(submissionError, 'No fue posible crear la orden.')}
              </div>
            )}

            <footer className="reception-footer flex flex-col-reverse gap-2 border-t border-brand-line bg-brand-line/40 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <Link
                to={returnPath}
                replace={overlay}
                onClick={(event) => { if (isSubmitting) event.preventDefault(); }}
                className="inline-flex h-10 items-center justify-center rounded-lg border border-brand-line bg-white px-4 text-sm font-semibold text-brand-ink hover:bg-brand-pale"
              >
                Cancelar
              </Link>
              <p className="reception-footer-hint" role="status">
                {activeStep === 0 && !client
                  ? 'Selecciona al responsable para continuar.'
                  : activeStep === 0 && (!contactClient || !billingClient)
                    ? 'Completa contacto y facturación.'
                    : activeStep === 1 && !vehicle
                      ? 'Selecciona el vehículo que ingresa.'
                      : null}
              </p>
              <div className="flex flex-col gap-2 sm:flex-row">
                {activeStep > 0 && (
                  <button
                    type="button"
                    aria-label="Anterior"
                    className="group inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-brand-line bg-white px-4 text-sm font-semibold text-brand-ink shadow-sm transition-all hover:bg-brand-pale hover:shadow"
                    onClick={() => setActiveStep((activeStep - 1) as StepIndex)}
                    disabled={isSubmitting}
                  >
                    <AnimateIcon variant="slide-left" animateOnHover>
                      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    </AnimateIcon>
                    <span className="reception-back-label">Anterior</span>
                  </button>
                )}
                {activeStep < 3 ? (
                  <button
                    type="button"
                    className="group inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-brand-primaryInk px-5 text-sm font-semibold text-white shadow-sm transition-all hover:bg-brand-primaryInkHover hover:shadow"
                    onClick={goNext}
                  >
                    Siguiente
                    <AnimateIcon variant="slide-right" animateOnHover>
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </AnimateIcon>
                  </button>
                ) : (
                  <button
                    type="button"
                    aria-label={createdOrderId ? 'Ir al detalle' : 'Revisar y crear orden'}
                    className="group inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-brand-mintInk px-5 text-sm font-semibold text-white shadow-sm transition-all hover:bg-brand-mintInk hover:shadow disabled:opacity-60"
                    disabled={isSubmitting}
                    onClick={handleOpenConfirm}
                  >
                    {isSubmitting ? (
                      <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <AnimateIcon variant="bounce" animateOnHover>
                        <Save className="h-4 w-4" aria-hidden="true" />
                      </AnimateIcon>
                    )}
                    <span className="reception-review-label">
                      {createdOrderId ? 'Ir al detalle' : 'Revisar y crear orden'}
                    </span>
                    <span className="reception-review-short" aria-hidden="true">
                      {createdOrderId ? 'Ver OT' : 'Revisar OT'}
                    </span>
                  </button>
                )}
              </div>
            </footer>
          </fieldset>
        </form>
      )}

      {clientModalTarget && (
        <ClientFormModal onClose={() => setClientModalTarget(null)} onSaved={handleClientSaved} />
      )}

      {prefillOpen && (
        <WorkOrderPrefillModal
          currentClient={client?.nombre}
          currentVehicle={vehicle?.patente}
          onClose={() => setPrefillOpen(false)}
          onConfirm={(data) => {
            setPrefillOpen(false);
            setPendingPrefill(data);
            setCandidateVehicleId(data.vehicle.id);
          }}
        />
      )}
      {candidateVehicleId !== null && (
        <VehicleDpDetailsModal
          key={candidateVehicleId}
          vehicleId={candidateVehicleId}
          onClose={() => {
            setCandidateVehicleId(null);
            setPendingPrefill(null);
          }}
          onReady={(saved) => {
            if (pendingPrefill) applyPrefill({ ...pendingPrefill, vehicle: saved });
            else commitVehicle(toQuickVehicle(saved, null), saved.kilometraje);
            setCandidateVehicleId(null);
            setChoosingVehicle(false);
          }}
        />
      )}

      {vehicleModalOpen && (
        <VehicleFormModal
          suggestedClient={client}
          initialDpBodyTypeId={isConversion ? quotationQuery.data?.dpBodyTypeId : null}
          initialDpSizeId={isConversion ? quotationQuery.data?.dpSizeId : null}
          onClose={() => setVehicleModalOpen(false)}
          onSaved={(savedVehicle) => {
            selectVehicle(toQuickVehicle(savedVehicle, client));
            setChoosingVehicle(false);
            setKilometrajeIngreso(
              savedVehicle.kilometraje === null ? '' : String(savedVehicle.kilometraje),
            );
            setVehicleModalOpen(false);
          }}
        />
      )}

      {showConfirm &&
        createPortal(
          <div className="reception-confirm-overlay fixed inset-0 z-50 flex items-start justify-center overflow-y-auto px-4 py-4 sm:items-center sm:py-6">
            <button
              type="button"
              className="absolute inset-0 bg-brand-scrim/55"
              aria-label="Cerrar confirmación"
              onClick={() => setShowConfirm(false)}
              disabled={isSubmitting}
            />
            <motion.section
              ref={setConfirmPanel}
              tabIndex={-1}
              initial={{ opacity: 0, scale: 0.96, y: 14 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{ type: 'spring', stiffness: 380, damping: 32 }}
              className="reception-confirm-dialog reception-create-review relative w-full bg-white shadow-2xl"
              role="dialog"
              aria-modal="true"
              aria-labelledby="confirm-ot-title"
            >
              <WorkOrderReceptionReview
                data={draftValue}
                total={
                  isConversion ? getQuotationGrossTotal(quotationQuery.data?.total ?? 0) : undefined
                }
                fuelLabel={
                  inspection.nivelCombustible
                    ? fuelLabels[inspection.nivelCombustible]
                    : 'Sin registrar'
                }
                inventoryLabels={inventoryLabels}
                photoLabels={photos.map((photo) => photoSlotLabels[photo.slot])}
                mechanic={
                  mechanicsQuery.data?.find((mechanic) => mechanic.id === assignedMechanicId)
                    ?.nombre
                }
                mechanics={canAssignMechanic ? mechanicsQuery.data : undefined}
                quotationCode={isConversion ? quotationQuery.data?.codigo : undefined}
                pending={isSubmitting}
                error={
                  submissionError
                    ? getApiErrorMessage(submissionError, 'No fue posible crear la orden.')
                    : undefined
                }
                onEdit={() => setShowConfirm(false)}
                onConfirm={handleConfirmCreate}
              />
            </motion.section>
          </div>,
          document.body,
        )}
    </div>
  );

  return overlay ? createPortal(
    <div className="ot-reception-overlay">{wizard}</div>,
    document.body,
  ) : wizard;
};

export const WorkOrderCreatePage = () => {
  const user = useAuthStore((state) => state.user);
  const location = useLocation();
  const overlay = Boolean(location.state?.fromWorkshop && location.pathname === '/work-orders/new'
    && user && hasUserPermission(user, 'taller', 'read'));
  return (
    <>
      {overlay && <WorkOrdersPage />}
      <WorkOrderCreateForm overlay={overlay} key={String(user?.id) + ':' + location.pathname + location.search} />
    </>
  );
};

export default WorkOrderCreatePage;
