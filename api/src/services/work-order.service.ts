import { randomUUID } from 'node:crypto';

import {
  getQuotationGrossTotal,
  getQuotationTaxBreakdown,
  isValidWorkOrderTransition,
  VEHICLE_INVENTORY_ITEMS,
  WORK_ORDER_DELIVERY_CHECKLIST,
} from '@unithor/shared';
import { col, Op, Transaction, where as sequelizeWhere } from 'sequelize';

import { enqueueCustomerEmail, enqueueWorkOrderProgress } from './customer-email-queue.service.js';
import { calculateDpWorkPricing } from './dp-configuration.service.js';
import { notifyByType, notifyUsers } from './notification.service.js';
import { hasPermission } from './permission.service.js';
import { assertPurchaseSaleFloors } from './purchase-sale-floor.js';
import { assertAccessoryDiscount, preserveLineDiscounts, priceQuotation } from './quotation-pricing.js';
import { getSalesScope, scopeSalesAssociations, workOrderWhere, type SalesScope } from './sales-access.service.js';
import { consumeForWorkOrder, restoreForWorkOrder } from './warehouse.service.js';
import { getLastWorkActivity } from './work-order-activity.service.js';
import { createPriceSuggestionInTransaction } from './work-order-commercial.service.js';
import { ensureAccRequestsForItems } from './work-order-division-actions.js';
import { normalizeDivisionMetadata } from './work-order-division-rules.js';
import { assertDpItemIdentityUpdate, assertNewDpItemPending } from './work-order-dp-integrity.js';
import { assertDpItemStatus, ensureDpStagesForItems } from './work-order-dp-state.js';
import { assertWorkItemsRemovable, ensureQuotationItemLinks, itemIdentity } from './work-order-item-links.js';
import { recordChecklistStatusChange, recordItemProgressEvent, synchronizeTeamCompletion } from './work-order-labor-events.js';
import { closeWorkOrderTimers } from './work-order-labor-sessions.js';
import { assertPartsReceived, pendingOrderParts, requestSource, type PartState, type PendingPart } from './work-order-parts.js';
import { assertChiefPriceEditsAllowed, getPriceActor } from './work-order-price-policy.js';
import { approveFinalQuality, assertQualityDeliveryReady, getUnpricedServices, invalidateAllQuality, invalidateItemQuality, revokeFinalQuality } from './work-order-quality-state.js';
import { getAssignedOrderIds, isAssignedToItem } from './work-order-team-access.js';
import { replaceItemTeam } from './work-order-team.service.js';
import { withWorkshopTransaction } from './workshop-transaction.js';
import { sequelize } from '../config/database.js';
import { CatalogItem } from '../models/CatalogItem.js';
import { Client } from '../models/Client.js';
import { Payment } from '../models/Payment.js';
import { Quotation } from '../models/Quotation.js';
import { QuotationItem } from '../models/QuotationItem.js';
import { Role } from '../models/Role.js';
import { User } from '../models/User.js';
import { Vehicle } from '../models/Vehicle.js';
import { Warehouse } from '../models/Warehouse.js';
import { WorkOrder } from '../models/WorkOrder.js';
import { WorkOrderDelivery } from '../models/WorkOrderDelivery.js';
import { WorkOrderDpStage } from '../models/WorkOrderDpStage.js';
import { WorkOrderEvent } from '../models/WorkOrderEvent.js';
import { WorkOrderInspection } from '../models/WorkOrderInspection.js';
import { WorkOrderInspectionPhoto } from '../models/WorkOrderInspectionPhoto.js';
import { WorkOrderItem } from '../models/WorkOrderItem.js';
import { WorkOrderItemAssignment } from '../models/WorkOrderItemAssignment.js';
import { WorkOrderProgressReport } from '../models/WorkOrderProgressReport.js';
import { WorkOrderRequest } from '../models/WorkOrderRequest.js';
import { ApiError } from '../utils/ApiError.js';
import { formatClpAmount } from '../utils/formatters.js';
import { generateQuotationCode, generateWorkOrderCode } from '../utils/generateCode.js';
import { getPagination } from '../utils/paginate.js';
import { plateSearch } from '../utils/plate-search.js';

import type {
  CreateWorkOrderInput,
  DiscountInput,
  DiscountType,
  DpWorkQuote,
  ItemOperationalStatus,
  QuotationStatus,
  UpdateWorkOrderInput,
  WorkOrderItemInput,
  WorkOrderInspectionInput,
  WorkOrderQueryInput,
  WorkOrderStatus,
  UpdateWorkOrderInspectionInput,
  FuelLevel,
  TireCondition,
  VehicleInventoryItem,
  WorkOrderInspectionPhotoSlot,
  CatalogType,
  CatalogDivision,
  CatalogSubtype,
  CreateWorkOrderReentryInput,
  UnitMeasure,
  DeliverWorkOrderInput,
  WorkOrderDeliveryChecklistItem,
  WorkOrderEntryType,
  WorkOrderEventType,
  CreateWorkOrderRequestInput,
  ReviewWorkOrderRequestInput,
  Role as RoleName,
  UpdateWorkOrderExecutionInput,
  WorkOrderRequestStatus,
  WorkOrderRequestType,
} from '@unithor/shared';
import type { IncludeOptions, InferAttributes, WhereOptions } from 'sequelize';

interface WorkOrderClientPublic {
  id: number;
  rut: string | null;
  nombre: string;
  telefono: string | null;
}

interface WorkOrderVehiclePublic {
  id: number;
  patente: string;
  marca: string | null;
  modelo: string | null;
  ano: number | null;
  color: string | null;
  combustible: string | null;
}

interface WorkOrderVehicleOwnerPublic {
  clientId: number | null;
  nombre: string | null;
  rut: string | null;
}

interface WorkOrderCreatorPublic {
  id: number;
  nombre: string;
  email: string;
}

interface WorkOrderItemPublic {
  pendingParts?: PendingPart[];
  dpPricingSnapshot?: DpWorkQuote | null;
  assignments?: Array<{ id: number; userId: number; userName: string; specialtyId: number | null; specialtyName: string | null; estimatedHours: number | null; originalEstimatedHours: number | null; completedAt: Date | null; active: boolean }>;

  qualityStatus: 'pendiente' | 'aprobado' | 'rechazado';
  qualityReviewedAt: Date | null;
  qualityReviewedBy: number | null;
  qualityNote: string | null;

  division: string;
  subtipo: string;
  esAPedido: boolean;
  bodegueroUserId: number | null;
  entregadoBodega: boolean;
  entregadoBodegaAt: Date | null;
  armadorUserId: number | null;
  recibidoTaller: boolean;
  recibidoTallerAt: Date | null;
  notaEntrega: string | null;
  ccfStatus: 'pendiente' | 'aprobado' | 'rechazado';
  ccfReviewedBy: number | null;
  ccfReviewedAt: Date | null;
  ccfNotes: string | null;
  dpStages?: Array<{
    id: number;
    workOrderItemId: number;
    stageKey: string;
    stageIndex: number;
    stageName: string;
    allowedSpecialties: string[] | null;
    assignedUserId: number | null;
    status: 'pendiente' | 'en_proceso' | 'completado';
    startedAt: Date | null;
    completedAt: Date | null;
    notes: string | null;
    assignedUser?: { id: number; nombre: string } | null;
  }>;

  id: number;
  catalogItemId: number | null;
  descripcion: string;
  tipoLinea: import('@unithor/shared').CatalogType;
  unidadMedida: import('@unithor/shared').UnitMeasure;
  cantidad: number;
  precioUnitario: number;
  subtotal: number;
  descuentoTipo?: DiscountType | null;
  descuentoValor?: number;
  estadoOperativo: ItemOperationalStatus;
  notasOperativas: string | null;
  horasHombreEstimadas: number | null;
  horasHombreReales: number | null;
  assignedUserId: number | null;
  laborValidatedBy: number | null;
  laborValidatedAt: Date | null;
  laborValidationNote: string | null;
  stockConsumido: boolean;
  stockConsumidoCantidad: number;
  stockConsumidoAt: Date | null;
  stockConsumidoWarehouseId: number | null;
  catalogItem?: WorkOrderItemCatalogPublic | null;
  assignedUser?: { id: number; nombre: string } | null;
  validator?: { id: number; nombre: string } | null;
}

interface WorkOrderItemCatalogPublic {
  id: number;
  tipo: CatalogType;
  codigo: string | null;
  nombre: string;
  stock: number;
}

interface WorkOrderQuotationPublic {
  id: number;
  codigo: string;
  estadoPago: QuotationStatus;
  subtotal: number;
  descuentoTipo: DiscountType | null;
  descuentoValor: number;
  descuentoLineas: number;
  descuentoGeneral: number;
  descuentoTotal: number;
  neto: number;
  iva: number;
  total: number;
  pagado: number;
  saldoPendiente: number;
}

interface WorkOrderContactPublic {
  clientId: number | null;
  nombre: string | null;
  rut: string | null;
  telefono: string | null;
  email: string | null;
}

interface WorkOrderBillingPublic extends WorkOrderContactPublic {
  tipo: 'cliente' | 'empresa' | null;
  direccion: string | null;
  region: string | null;
  comuna: string | null;
}

interface WorkOrderInspectionPublic {
  id: number;
  nivelCombustible: FuelLevel | null;
  llantaDelanteraIzquierda: TireCondition | null;
  llantaDelanteraDerecha: TireCondition | null;
  llantaTraseraIzquierda: TireCondition | null;
  llantaTraseraDerecha: TireCondition | null;
  inventario: VehicleInventoryItem[];
  objetosValor: string | null;
  observaciones: string | null;
  inspectedBy: number | null;
  createdAt: Date;
  updatedAt: Date;
  photos: Array<{
    id: number;
    slot: WorkOrderInspectionPhotoSlot;
    mimeType: string;
    sizeBytes: number;
    uploadedBy: number | null;
    createdAt: Date;
    updatedAt: Date;
    url: string;
  }>;
}

interface WorkOrderDeliveryPublic {
  id: number;
  kilometrajeSalida: number;
  receptorNombre: string;
  receptorRut: string | null;
  receptorTelefono: string | null;
  checklist: WorkOrderDeliveryChecklistItem[];
  conformidad: boolean;
  firmaRecepcion: string;
  observaciones: string | null;
  deliveredBy: number | null;
  deliveredAt: Date;
  deliverer?: { id: number; nombre: string } | null;
}

interface WorkOrderRelationPublic {
  id: number;
  codigo: string;
  tipoIngreso: WorkOrderEntryType;
  estado: WorkOrderStatus;
  coberturaGarantia: boolean;
  fechaIngreso: Date | null;
}

interface WorkOrderEventPublic {
  id: number;
  tipo: WorkOrderEventType;
  descripcion: string;
  metadata: Record<string, unknown> | null;
  createdAt: Date;
  actor?: { id: number; nombre: string } | null;
}

interface WorkOrderProgressReportPublic {
  id: number;
  porcentaje: number;
  comentario: string;
  bloqueos: string | null;
  horasCerradas: number | null;
  createdAt: Date;
  mechanic?: { id: number; nombre: string } | null;
}

interface WorkOrderRequestPublic {
  sourceWorkOrderItemId: number | null;
  sourceWorkOrderItem: { id: number; descripcion: string } | null;
  pendingPriceApproval: boolean;
  id: number;
  workOrderItemId: number | null;
  catalogItemId: number | null;
  tipo: WorkOrderRequestType;
  estado: WorkOrderRequestStatus;
  motivo: string;
  cantidad: number | null;
  precioSugerido: number | null;
  precioAprobado: number | null;
  reviewNote: string | null;
  reviewedAt: Date | null;
  deliveredWarehouseId: number | null;
  deliveredBy: number | null;
  deliveredAt: Date | null;
  deliveryNote: string | null;
  createdAt: Date;
  catalogItem?: { id: number; codigo: string | null; nombre: string; precio: number } | null;
  workOrderItem?: { id: number; descripcion: string; precioUnitario: number } | null;
  requester?: { id: number; nombre: string } | null;
  reviewer?: { id: number; nombre: string } | null;
  deliveredWarehouse?: { id: number; codigo: string; nombre: string } | null;
  deliverer?: { id: number; nombre: string } | null;
}

export interface WorkOrderMechanicPublic {
  id: number;
  nombre: string;
  email: string;
}

export interface WorkOrderPublic {
  awaitingParts?: boolean;
  hasPendingWarehouseDispatch?: boolean;
  priceApprovalRequired: boolean;
  unpricedServices: string[];
  id: number;
  codigo: string;
  descuentoTipo?: DiscountType | null;
  descuentoValor?: number;
  tipoIngreso: WorkOrderEntryType;
  sourceWorkOrderId: number | null;
  coberturaGarantia: boolean;
  clientId: number | null;
  contactClientId: number | null;
  billingClientId: number | null;
  vehicleId: number | null;
  vehicleOwnerClientId: number | null;
  vehicleOwnerName: string | null;
  vehicleOwnerRut: string | null;
  estado: WorkOrderStatus;
  descripcion: string | null;
  kilometrajeIngreso: number | null;
  fechaIngreso: Date | null;
  fechaEntrega: Date | null;
  createdBy: number | null;
  assignedMechanicId: number | null;
  qualityApprovedAt: Date | null;
  qualityApprovedBy: number | null;
  qualityApprovalNote: string | null;
  createdAt: Date;
  updatedAt: Date;
  lastWorkActivityAt: Date | null;
  client?: WorkOrderClientPublic | null;
  vehicle?: WorkOrderVehiclePublic | null;
  vehicleOwner: WorkOrderVehicleOwnerPublic | null;
  creator?: WorkOrderCreatorPublic | null;
  assignedMechanic?: WorkOrderMechanicPublic | null;
  items?: WorkOrderItemPublic[];
  quotation?: WorkOrderQuotationPublic | null;
  contact: WorkOrderContactPublic | null;
  billing: WorkOrderBillingPublic | null;
  inspection?: WorkOrderInspectionPublic | null;
  delivery?: WorkOrderDeliveryPublic | null;
  sourceWorkOrder?: WorkOrderRelationPublic | null;
  relatedWorkOrders?: WorkOrderRelationPublic[];
  events?: WorkOrderEventPublic[];
  progressReports?: WorkOrderProgressReportPublic[];
  requests?: WorkOrderRequestPublic[];
}

export interface ListWorkOrdersResult {
  items: WorkOrderPublic[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

type WorkOrderWhere = WhereOptions<InferAttributes<WorkOrder>> & {
  [Op.and]?: WhereOptions<InferAttributes<WorkOrder>>[];
  [Op.or]?: WhereOptions<InferAttributes<WorkOrder>>[];
};

const clientInclude = {
  model: Client,
  as: 'client',
  attributes: ['id', 'rut', 'nombre', 'telefono'],
};

const vehicleInclude = {
  model: Vehicle,
  as: 'vehicle',
  attributes: ['id', 'patente', 'marca', 'modelo', 'ano', 'color', 'combustible'],
};

const creatorInclude = {
  model: User,
  as: 'creator',
  attributes: ['id', 'nombre', 'email'],
};

const assignedMechanicInclude = {
  model: User,
  as: 'assignedMechanic',
  attributes: ['id', 'nombre', 'email'],
};

const itemsInclude: IncludeOptions = {
  model: WorkOrderItem,
  as: 'items',
  attributes: [
    'id',
    'catalogItemId',
    'division',
    'subtipo',
    'esAPedido',
    'bodegueroUserId',
    'entregadoBodega',
    'entregadoBodegaAt',
    'armadorUserId',
    'recibidoTaller',
    'recibidoTallerAt',
    'notaEntrega',
    'ccfStatus',
    'ccfReviewedBy',
    'ccfReviewedAt',
    'ccfNotes',
    'descripcion',
    'tipoLinea',
    'unidadMedida',
    'cantidad',
    'precioUnitario',
    'dpPricingSnapshot',
    'subtotal',
    'estadoOperativo',
    'notasOperativas',
    'horasHombreEstimadas',
    'horasHombreReales',
    'assignedUserId',
    'qualityStatus', 'qualityReviewedAt', 'qualityReviewedBy', 'qualityNote',
    'laborValidatedBy',
    'laborValidatedAt',
    'laborValidationNote',
    'stockConsumido',
    'stockConsumidoCantidad',
    'stockConsumidoAt',
    'stockConsumidoWarehouseId',
  ],
  include: [
    {
      model: WorkOrderDpStage,
      as: 'dpStages',
      separate: true,
      include: [{ model: User, as: 'assignedUser', attributes: ['id', 'nombre'] }],
      order: [['stageIndex', 'ASC']],
    },
    { model: WorkOrderItemAssignment, as: 'assignments', separate: true, where: { active: true }, attributes: ['id', 'userId', 'userName', 'specialtyId', 'specialtyName', 'estimatedHours', 'originalEstimatedHours', 'completedAt', 'active'] },
    {
      model: CatalogItem,
      as: 'catalogItem',
      attributes: ['id', 'tipo', 'codigo', 'nombre', 'stock'],
    },
    {
      model: User,
      as: 'assignedUser',
      attributes: ['id', 'nombre'],
    },
    {
      model: User,
      as: 'validator',
      attributes: ['id', 'nombre'],
    },
  ],
};

const quotationInclude = {
  model: Quotation,
  as: 'quotation',
  attributes: ['id', 'codigo', 'estadoPago', 'subtotal', 'total', 'pagado', 'descuentoTipo', 'descuentoValor'],
  include: [{
    model: QuotationItem,
    as: 'items',
    separate: true,
    attributes: ['id', 'quotationId', 'workOrderItemId', 'catalogItemId', 'descripcion', 'tipoLinea', 'unidadMedida', 'precioUnitario', 'subtotal', 'descuentoTipo', 'descuentoValor'],
  }],
};

const inspectionInclude = {
  model: WorkOrderInspection,
  as: 'inspection',
  attributes: [
    'id',
    'nivelCombustible',
    'llantaDelanteraIzquierda',
    'llantaDelanteraDerecha',
    'llantaTraseraIzquierda',
    'llantaTraseraDerecha',
    'inventario',
    'objetosValor',
    'observaciones',
    'inspectedBy',
    'createdAt',
    'updatedAt',
  ],
  include: [
    {
      model: WorkOrderInspectionPhoto,
      as: 'photos',
      attributes: [
        'id',
        'slot',
        'mimeType',
        'sizeBytes',
        'uploadedBy',
        'createdAt',
        'updatedAt',
      ],
    },
  ],
};

const deliveryInclude = {
  model: WorkOrderDelivery,
  as: 'delivery',
  include: [
    {
      model: User,
      as: 'deliverer',
      attributes: ['id', 'nombre'],
    },
  ],
};

const relationAttributes = [
  'id',
  'codigo',
  'tipoIngreso',
  'estado',
  'coberturaGarantia',
  'fechaIngreso',
  'createdAt',
];

const sourceWorkOrderInclude = {
  model: WorkOrder,
  as: 'sourceWorkOrder',
  attributes: relationAttributes,
};

const relatedWorkOrdersInclude = {
  model: WorkOrder,
  as: 'relatedWorkOrders',
  attributes: relationAttributes,
};

const eventsInclude = {
  model: WorkOrderEvent,
  as: 'events',
  include: [
    {
      model: User,
      as: 'actor',
      attributes: ['id', 'nombre'],
    },
  ],
};

const progressReportsInclude = {
  model: WorkOrderProgressReport,
  as: 'progressReports',
  include: [
    {
      model: User,
      as: 'mechanic',
      attributes: ['id', 'nombre'],
    },
  ],
};

const requestsInclude = {
  model: WorkOrderRequest,
  as: 'requests',
  include: [
    {
      model: CatalogItem,
      as: 'catalogItem',
      attributes: ['id', 'codigo', 'nombre', 'precio'],
    },
    {
      model: WorkOrderItem,
      as: 'workOrderItem',
      attributes: ['id', 'descripcion', 'precioUnitario'],
    },
    {
      model: User,
      as: 'requester',
      attributes: ['id', 'nombre'],
    },
    {
      model: User,
      as: 'reviewer',
      attributes: ['id', 'nombre'],
    },
    {
      model: Warehouse,
      as: 'deliveredWarehouse',
      attributes: ['id', 'codigo', 'nombre'],
    },
    {
      model: User,
      as: 'deliverer',
      attributes: ['id', 'nombre'],
    },
  ],
};

const toNumber = (value: number | string): number => Number(value);

const parseInventory = (value: unknown): VehicleInventoryItem[] => {
  let parsed: unknown = value;

  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value) as unknown;
    } catch {
      return [];
    }
  }

  if (!Array.isArray(parsed)) {
    return [];
  }

  return parsed.filter(
    (item): item is VehicleInventoryItem =>
      typeof item === 'string' &&
      VEHICLE_INVENTORY_ITEMS.includes(item as VehicleInventoryItem),
  );
};

const parseDeliveryChecklist = (value: unknown): WorkOrderDeliveryChecklistItem[] => {
  let parsed: unknown = value;

  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value) as unknown;
    } catch {
      return [];
    }
  }

  if (!Array.isArray(parsed)) {
    return [];
  }

  return parsed.filter(
    (item): item is WorkOrderDeliveryChecklistItem =>
      typeof item === 'string' &&
      WORK_ORDER_DELIVERY_CHECKLIST.includes(item as WorkOrderDeliveryChecklistItem),
  );
};

const parseEventMetadata = (value: unknown): Record<string, unknown> | null => {
  if (value === null || value === undefined) return null;
  if (typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value !== 'string') return null;

  try {
    const parsed = JSON.parse(value) as unknown;
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
};

const toDateOrNull = (value: string | null | undefined): Date | null => {
  if (value === undefined || value === null) {
    return null;
  }

  return new Date(value);
};

const getMirrorQuotationSummary = (quotation: Quotation) => {
  const subtotal = toNumber(quotation.subtotal);
  const neto = toNumber(quotation.total);
  const lineNet = (quotation.items ?? []).reduce((sum, item) => sum + toNumber(item.subtotal), 0);
  const amount = (value: number) => Math.round(Math.max(0, value) * 100) / 100;
  return {
    subtotal,
    descuentoTipo: quotation.descuentoTipo,
    descuentoValor: toNumber(quotation.descuentoValor),
    descuentoLineas: amount(subtotal - lineNet),
    descuentoGeneral: amount(lineNet - neto),
    descuentoTotal: amount(subtotal - neto),
    neto,
    iva: getQuotationTaxBreakdown(neto).iva,
  };
};

const getMirrorItemDiscount = (workOrder: WorkOrder, item: WorkOrderItem) => {
  if (!workOrder.quotation) return {};
  const lines = workOrder.quotation.items ?? [];
  let line = lines.find((candidate) => candidate.workOrderItemId === item.id);
  // Read legacy lines without writing links or guessing between duplicate services.
  if (!line) {
    const key = itemIdentity(item);
    const matches = lines.filter((candidate) => candidate.workOrderItemId == null && itemIdentity(candidate) === key);
    if (matches.length === 1 && workOrder.items?.filter((candidate) => itemIdentity(candidate) === key).length === 1) {
      line = matches[0];
    }
  }
  return {
    descuentoTipo: line?.descuentoTipo ?? null,
    descuentoValor: Number(line?.descuentoValor ?? 0),
  };
};

const toWorkOrderPublic = (workOrder: WorkOrder, lastWorkActivityAt: Date | null = null, includeDpPricing = false, parts?: PartState): WorkOrderPublic => ({
  awaitingParts: Boolean(parts),
  priceApprovalRequired: workOrder.priceApprovalRequired,
  id: workOrder.id,
  codigo: workOrder.codigo,
  ...(workOrder.quotation ? {
    descuentoTipo: workOrder.quotation.descuentoTipo,
    descuentoValor: toNumber(workOrder.quotation.descuentoValor),
  } : {}),
  tipoIngreso: workOrder.tipoIngreso,
  sourceWorkOrderId: workOrder.sourceWorkOrderId,
  coberturaGarantia: workOrder.coberturaGarantia,
  clientId: workOrder.clientId,
  contactClientId: workOrder.contactClientId,
  billingClientId: workOrder.billingClientId,
  vehicleId: workOrder.vehicleId,
  vehicleOwnerClientId: workOrder.vehicleOwnerClientId,
  vehicleOwnerName: workOrder.vehicleOwnerName,
  vehicleOwnerRut: workOrder.vehicleOwnerRut,
  estado: workOrder.estado,
  descripcion: workOrder.descripcion,
  kilometrajeIngreso: workOrder.kilometrajeIngreso,
  fechaIngreso: workOrder.fechaIngreso,
  fechaEntrega: workOrder.fechaEntrega,
  createdBy: workOrder.createdBy,
  unpricedServices: getUnpricedServices(workOrder.items ?? [], workOrder.quotation?.items ?? []),
  assignedMechanicId: workOrder.assignedMechanicId,
  qualityApprovedAt: workOrder.qualityApprovedAt ?? null,
  qualityApprovedBy: workOrder.qualityApprovedBy ?? null,
  qualityApprovalNote: workOrder.qualityApprovalNote ?? null,
  createdAt: workOrder.createdAt,
  updatedAt: workOrder.updatedAt,
  lastWorkActivityAt,
  contact: workOrder.contactName
    ? {
        clientId: workOrder.contactClientId,
        nombre: workOrder.contactName,
        rut: workOrder.contactRut,
        telefono: workOrder.contactPhone,
        email: workOrder.contactEmail,
      }
    : null,
  billing: workOrder.billingName
    ? {
        clientId: workOrder.billingClientId,
        nombre: workOrder.billingName,
        rut: workOrder.billingRut,
        tipo: workOrder.billingType,
        telefono: workOrder.billingPhone,
        email: workOrder.billingEmail,
        direccion: workOrder.billingAddress,
        region: workOrder.billingRegion,
        comuna: workOrder.billingComuna,
      }
    : null,
  client: workOrder.client
    ? {
        id: workOrder.client.id,
        rut: workOrder.client.rut,
        nombre: workOrder.client.nombre,
        telefono: workOrder.client.telefono,
      }
    : workOrder.clientId === null
      ? null
      : undefined,
  vehicle: workOrder.vehicle
    ? {
        id: workOrder.vehicle.id,
        patente: workOrder.vehicle.patente,
        marca: workOrder.vehicle.marca,
        modelo: workOrder.vehicle.modelo,
        ano: workOrder.vehicle.ano,
        color: workOrder.vehicle.color,
        combustible: workOrder.vehicle.combustible,
      }
    : workOrder.vehicleId === null
      ? null
      : undefined,
  vehicleOwner: workOrder.vehicleOwnerName
    ? {
        clientId: workOrder.vehicleOwnerClientId,
        nombre: workOrder.vehicleOwnerName,
        rut: workOrder.vehicleOwnerRut,
      }
    : workOrder.vehicleOwnerClientId !== null
      ? {
          clientId: workOrder.vehicleOwnerClientId,
          nombre: null,
          rut: workOrder.vehicleOwnerRut,
        }
      : null,
  creator: workOrder.creator
    ? {
        id: workOrder.creator.id,
        nombre: workOrder.creator.nombre,
        email: workOrder.creator.email,
      }
    : workOrder.createdBy === null
      ? null
      : undefined,
  assignedMechanic: workOrder.assignedMechanic
    ? {
        id: workOrder.assignedMechanic.id,
        nombre: workOrder.assignedMechanic.nombre,
        email: workOrder.assignedMechanic.email,
      }
    : workOrder.assignedMechanicId === null
      ? null
      : undefined,
  items: workOrder.items
    ?.slice()
    .sort((left, right) => left.id - right.id)
    .map((item) => ({
      id: item.id,
      catalogItemId: item.catalogItemId,
      pendingParts: parts?.byTask.get(item.id) ?? [],
      ...(includeDpPricing ? { dpPricingSnapshot: item.dpPricingSnapshot ?? null } : {}),
      division: item.division ?? (item.tipoLinea === 'parte' ? 'ACC' : 'MEC'),
      subtipo: item.subtipo ?? (item.tipoLinea === 'parte' ? (item.esAPedido ? 'a_pedido' : 'en_stock') : item.tipoLinea === 'especifico' ? 'especifico' : 'estandar'),
      esAPedido: Boolean(item.esAPedido),
      bodegueroUserId: item.bodegueroUserId ?? null,
      custodyBodegueroId: item.bodegueroUserId ?? null,
      entregadoBodega: Boolean(item.entregadoBodega),
      entregadoBodegaAt: item.entregadoBodegaAt ?? null,
      custodyBodegueroDeliveredAt: item.entregadoBodegaAt ?? null,
      armadorUserId: item.armadorUserId ?? null,
      custodyArmadorId: item.armadorUserId ?? null,
      recibidoTaller: Boolean(item.recibidoTaller),
      recibidoTallerAt: item.recibidoTallerAt ?? null,
      custodyArmadorReceivedAt: item.recibidoTallerAt ?? null,
      notaEntrega: item.notaEntrega ?? null,
      custodyArmadorNote: item.notaEntrega ?? null,
      ccfStatus: item.ccfStatus ?? 'pendiente',
      ccfReviewedBy: item.ccfReviewedBy ?? null,
      ccfReviewedAt: item.ccfReviewedAt ?? null,
      ccfCheckedAt: item.ccfReviewedAt ?? null,
      ccfNotes: item.ccfNotes ?? null,
      ccfNote: item.ccfNotes ?? null,
      dpStages: (item.dpStages ?? []).map((stage) => ({
        id: stage.id,
        workOrderItemId: stage.workOrderItemId,
        stageKey: stage.stageKey,
        stageIndex: stage.stageIndex,
        stageOrder: stage.stageIndex,
        stageLabel: stage.stageLabel ?? stage.stageKey,
        stageName: stage.stageLabel ?? stage.stageKey,
        allowedSpecialties: stage.allowedSpecialties ?? null,
        assignedUserId: stage.assignedUserId,
        assignedUserName: stage.assignedUserName ?? stage.assignedUser?.nombre ?? null,
        status: stage.status,
        startedAt: stage.startedAt,
        completedAt: stage.completedAt,
        note: stage.note ?? null,
        mechanicNote: stage.note ?? null,
        notes: stage.note ?? null,
        assignedUser: stage.assignedUser ? { id: stage.assignedUser.id, nombre: stage.assignedUser.nombre } : null,
      })),
      descripcion: item.descripcion,
      tipoLinea: item.tipoLinea,
      unidadMedida: item.unidadMedida,
      cantidad: toNumber(item.cantidad),
      precioUnitario: toNumber(item.precioUnitario),
      subtotal: toNumber(item.subtotal),
      ...getMirrorItemDiscount(workOrder, item),
      estadoOperativo: item.estadoOperativo,
      notasOperativas: item.notasOperativas,
      horasHombreEstimadas:
        item.horasHombreEstimadas === null ? null : toNumber(item.horasHombreEstimadas),
      horasHombreReales:
        item.horasHombreReales === null ? null : toNumber(item.horasHombreReales),
      assignments: (item.assignments ?? []).map((member) => ({ id: member.id, userId: member.userId, userName: member.userName, specialtyId: member.specialtyId, specialtyName: member.specialtyName, estimatedHours: member.estimatedHours === null ? null : Number(member.estimatedHours), originalEstimatedHours: member.originalEstimatedHours === null ? null : Number(member.originalEstimatedHours), completedAt: member.completedAt, active: member.active })),
      assignedUserId: item.assignedUserId,
      qualityStatus: item.qualityStatus ?? 'pendiente',
      qualityReviewedAt: item.qualityReviewedAt ?? null,
      qualityReviewedBy: item.qualityReviewedBy ?? null,
      qualityNote: item.qualityNote ?? null,
      laborValidatedBy: item.laborValidatedBy,
      laborValidatedAt: item.laborValidatedAt,
      laborValidationNote: item.laborValidationNote,
      stockConsumido: item.stockConsumido,
      stockConsumidoCantidad: item.stockConsumidoCantidad,
      stockConsumidoAt: item.stockConsumidoAt,
      stockConsumidoWarehouseId: item.stockConsumidoWarehouseId,
      catalogItem: item.catalogItem
        ? {
            id: item.catalogItem.id,
            tipo: item.catalogItem.tipo,
            codigo: item.catalogItem.codigo,
            nombre: item.catalogItem.nombre,
            stock: item.catalogItem.stock,
          }
        : item.catalogItem === null
          ? null
          : undefined,
      assignedUser: item.assignedUser
        ? { id: item.assignedUser.id, nombre: item.assignedUser.nombre }
        : item.assignedUserId === null
          ? null
          : undefined,
      validator: item.validator
        ? { id: item.validator.id, nombre: item.validator.nombre }
        : item.laborValidatedBy === null
          ? null
          : undefined,
    })),
  quotation: workOrder.quotation
    ? {
        id: workOrder.quotation.id,
        codigo: workOrder.quotation.codigo,
        estadoPago: workOrder.quotation.estadoPago,
        ...getMirrorQuotationSummary(workOrder.quotation),
        total: getQuotationGrossTotal(toNumber(workOrder.quotation.total)),
        pagado: toNumber(workOrder.quotation.pagado),
        saldoPendiente: Math.max(
          0,
          getQuotationGrossTotal(toNumber(workOrder.quotation.total)) - toNumber(workOrder.quotation.pagado),
        ),
      }
    : workOrder.quotation === null
      ? null
      : undefined,
  inspection: workOrder.inspection
    ? {
        id: workOrder.inspection.id,
        nivelCombustible: workOrder.inspection.nivelCombustible,
        llantaDelanteraIzquierda: workOrder.inspection.llantaDelanteraIzquierda,
        llantaDelanteraDerecha: workOrder.inspection.llantaDelanteraDerecha,
        llantaTraseraIzquierda: workOrder.inspection.llantaTraseraIzquierda,
        llantaTraseraDerecha: workOrder.inspection.llantaTraseraDerecha,
        inventario: parseInventory(workOrder.inspection.getDataValue('inventario')),
        objetosValor: workOrder.inspection.objetosValor,
        observaciones: workOrder.inspection.observaciones,
        inspectedBy: workOrder.inspection.inspectedBy,
        createdAt: workOrder.inspection.createdAt,
        updatedAt: workOrder.inspection.updatedAt,
        photos: (workOrder.inspection.photos ?? [])
          .slice()
          .sort((left, right) => left.slot.localeCompare(right.slot))
          .map((photo) => ({
            id: photo.id,
            slot: photo.slot,
            mimeType: photo.mimeType,
            sizeBytes: photo.sizeBytes,
            uploadedBy: photo.uploadedBy,
            createdAt: photo.createdAt,
            updatedAt: photo.updatedAt,
            url: `/api/work-orders/${workOrder.id}/inspection/photos/${photo.slot}`,
          })),
      }
    : workOrder.inspection === null
      ? null
      : undefined,
  delivery: workOrder.delivery
    ? {
        id: workOrder.delivery.id,
        kilometrajeSalida: workOrder.delivery.kilometrajeSalida,
        receptorNombre: workOrder.delivery.receptorNombre,
        receptorRut: workOrder.delivery.receptorRut,
        receptorTelefono: workOrder.delivery.receptorTelefono,
        checklist: parseDeliveryChecklist(workOrder.delivery.getDataValue('checklist')),
        conformidad: workOrder.delivery.conformidad,
        firmaRecepcion: workOrder.delivery.firmaRecepcion,
        observaciones: workOrder.delivery.observaciones,
        deliveredBy: workOrder.delivery.deliveredBy,
        deliveredAt: workOrder.delivery.deliveredAt,
        deliverer: workOrder.delivery.deliverer
          ? {
              id: workOrder.delivery.deliverer.id,
              nombre: workOrder.delivery.deliverer.nombre,
            }
          : workOrder.delivery.deliveredBy === null
            ? null
            : undefined,
      }
    : workOrder.delivery === null
      ? null
      : undefined,
  sourceWorkOrder: workOrder.sourceWorkOrder
    ? {
        id: workOrder.sourceWorkOrder.id,
        codigo: workOrder.sourceWorkOrder.codigo,
        tipoIngreso: workOrder.sourceWorkOrder.tipoIngreso,
        estado: workOrder.sourceWorkOrder.estado,
        coberturaGarantia: workOrder.sourceWorkOrder.coberturaGarantia,
        fechaIngreso: workOrder.sourceWorkOrder.fechaIngreso,
      }
    : workOrder.sourceWorkOrderId === null
      ? null
      : undefined,
  relatedWorkOrders: workOrder.relatedWorkOrders
    ?.slice()
    .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
    .map((related) => ({
      id: related.id,
      codigo: related.codigo,
      tipoIngreso: related.tipoIngreso,
      estado: related.estado,
      coberturaGarantia: related.coberturaGarantia,
      fechaIngreso: related.fechaIngreso,
    })),
  events: workOrder.events
    ?.slice()
    .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
    .map((event) => ({
      id: event.id,
      tipo: event.tipo,
      descripcion: event.descripcion,
      metadata: parseEventMetadata(event.getDataValue('metadata')),
      createdAt: event.createdAt,
      actor: event.actor
        ? { id: event.actor.id, nombre: event.actor.nombre }
        : event.actorUserId === null
          ? null
          : undefined,
    })),
  progressReports: workOrder.progressReports
    ?.slice()
    .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
    .map((report) => ({
      id: report.id,
      porcentaje: report.porcentaje,
      comentario: report.comentario,
      bloqueos: report.bloqueos,
      horasCerradas:
        report.horasCerradas === null || report.horasCerradas === undefined
          ? null
          : toNumber(report.horasCerradas),
      createdAt: report.createdAt,
      mechanic: report.mechanic
        ? { id: report.mechanic.id, nombre: report.mechanic.nombre }
        : report.mechanicId === null
          ? null
          : undefined,
    })),
  requests: workOrder.requests
    ?.slice()
    .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
    .map((request) => ({
      id: request.id,
      ...requestSource(request, workOrder.items),
      workOrderItemId: request.workOrderItemId,
      catalogItemId: request.catalogItemId,
      tipo: request.tipo,
      estado: request.estado,
      motivo: request.motivo,
      cantidad: request.cantidad === null ? null : toNumber(request.cantidad),
      precioSugerido:
        request.precioSugerido === null ? null : toNumber(request.precioSugerido),
      pendingPriceApproval: request.tipo === 'aumento_precio' && request.estado === 'aprobada' && request.precioAprobado === null,
      precioAprobado:
        request.precioAprobado === null ? null : toNumber(request.precioAprobado),
      reviewNote: request.reviewNote,
      reviewedAt: request.reviewedAt,
      deliveredWarehouseId: request.deliveredWarehouseId ?? null,
      deliveredBy: request.deliveredBy ?? null,
      deliveredAt: request.deliveredAt ?? null,
      deliveryNote: request.deliveryNote ?? null,
      createdAt: request.createdAt,
      catalogItem: request.catalogItem
        ? {
            id: request.catalogItem.id,
            codigo: request.catalogItem.codigo,
            nombre: request.catalogItem.nombre,
            precio: toNumber(request.catalogItem.precio),
          }
        : request.catalogItemId === null
          ? null
          : undefined,
      workOrderItem: request.workOrderItem
        ? {
            id: request.workOrderItem.id,
            descripcion: request.workOrderItem.descripcion,
            precioUnitario: toNumber(request.workOrderItem.precioUnitario),
          }
        : request.workOrderItemId === null
          ? null
          : undefined,
      requester: request.requester
        ? { id: request.requester.id, nombre: request.requester.nombre }
        : request.requestedBy === null
          ? null
          : undefined,
      reviewer: request.reviewer
        ? { id: request.reviewer.id, nombre: request.reviewer.nombre }
        : request.reviewedBy === null
          ? null
          : undefined,
      deliveredWarehouse: request.deliveredWarehouse
        ? {
            id: request.deliveredWarehouse.id,
            codigo: request.deliveredWarehouse.codigo,
            nombre: request.deliveredWarehouse.nombre,
          }
        : request.deliveredWarehouseId === null
          ? null
          : undefined,
      deliverer: request.deliverer
        ? { id: request.deliverer.id, nombre: request.deliverer.nombre }
        : request.deliveredBy === null
          ? null
          : undefined,
    })),
});

const recordWorkOrderEvent = async (
  workOrderId: number,
  actorUserId: number | null,
  tipo: WorkOrderEventType,
  descripcion: string,
  metadata: Record<string, unknown> | null,
  transaction: Transaction,
): Promise<void> => {
  await WorkOrderEvent.create(
    { workOrderId, actorUserId, tipo, descripcion, metadata },
    { transaction },
  );
};

type PricedWorkOrderItemInput = WorkOrderItemInput & { dpPricingSnapshot?: DpWorkQuote | null };

/** Snapshots are internal persistence data; HTTP schemas only accept a pricing selection. */
const applyDpPricing = async (
  items: PricedWorkOrderItemInput[],
  transaction: Transaction,
  previous: WorkOrderItem[] = [],
): Promise<PricedWorkOrderItemInput[]> => {
  const resolved: PricedWorkOrderItemInput[] = [];
  for (const item of items) {
    const old = previous.find((line) => line.id === item.id);
    if (!item.dpPricing) {
      const metadata = normalizeDivisionMetadata(item, old);
      const snapshot = metadata.division === 'DP'
        ? (item.dpPricingSnapshot !== undefined ? item.dpPricingSnapshot : old?.dpPricingSnapshot ?? null)
        : null;
      resolved.push({ ...item, dpPricingSnapshot: snapshot });
      continue;
    }
    const catalog = item.catalogItemId == null ? null : await CatalogItem.findByPk(item.catalogItemId, { transaction });
    const metadata = normalizeDivisionMetadata(item, old ?? catalog);
    if (metadata.division !== 'DP' || item.tipoLinea === 'parte' || catalog?.tipo === 'parte') {
      throw ApiError.badRequest('El cálculo D&P solo corresponde a servicios de la división D&P');
    }
    const snapshot = await calculateDpWorkPricing(item.dpPricing, transaction);
    resolved.push({ ...item, ...metadata, precioUnitario: snapshot.precioUnitario, dpPricingSnapshot: snapshot });
  }
  return resolved;
};

const buildItemsPayload = (
  workOrderId: number,
  items: Array<PricedWorkOrderItemInput & { assignedUserId?: number | null }>,
): Array<{
  workOrderId: number;
  assignedUserId: number | null;
  catalogItemId: number | null;
  division: CatalogDivision;
  subtipo: CatalogSubtype;
  esAPedido: boolean;
  descripcion: string;
  tipoLinea: CatalogType;
  unidadMedida: UnitMeasure;
  cantidad: number;
  precioUnitario: number;
  dpPricingSnapshot: DpWorkQuote | null;
  subtotal: number;
  estadoOperativo: ItemOperationalStatus;
  notasOperativas: string | null;
  horasHombreEstimadas: number | null;
  stockConsumido: boolean;
  stockConsumidoCantidad: number;
  stockConsumidoAt: null;
}> => {
  return items.map((item) => {
    const cantidad = Number(item.cantidad);
    const precioUnitario = Number(item.precioUnitario);
    const { division, subtipo, esAPedido } = normalizeDivisionMetadata(item);
    if ((division === 'ACC') !== (item.tipoLinea === 'parte')) throw ApiError.badRequest('La división no corresponde al tipo de servicio o repuesto');

    return {
      workOrderId,
      assignedUserId: item.assignedUserId ?? null,
      catalogItemId: item.catalogItemId ?? null,
      division,
      subtipo,
      esAPedido,
      descripcion: item.descripcion,
      tipoLinea: item.tipoLinea,
      unidadMedida: item.unidadMedida,
      cantidad,
      precioUnitario,
      dpPricingSnapshot: item.dpPricingSnapshot ?? null,
      subtotal: cantidad * precioUnitario,
      estadoOperativo: item.estadoOperativo ?? 'pendiente',
      notasOperativas: item.notasOperativas ?? null,
      horasHombreEstimadas: item.horasHombreEstimadas ?? null,
      stockConsumido: false,
      stockConsumidoCantidad: 0,
      stockConsumidoAt: null,
    };
  });
};

const getPartUnitsToConsume = (item: WorkOrderItem): number => {
  const units = toNumber(item.cantidad);

  if (!Number.isInteger(units)) {
    throw ApiError.badRequest(
      `La cantidad del repuesto "${item.descripcion}" debe ser un número entero para descontar stock`,
    );
  }

  return units;
};

const lockCatalogItem = async (
  catalogItemId: number,
  transaction: Transaction,
): Promise<CatalogItem> => {
  const catalogItem = await CatalogItem.findByPk(catalogItemId, {
    transaction,
    lock: Transaction.LOCK.UPDATE,
  });

  if (!catalogItem) {
    throw ApiError.badRequest('Uno o más ítems de catálogo no existen');
  }

  return catalogItem;
};

interface StockConsumptionContext {
  userId: number;
  referencia: string;
}

const restoreConsumedStock = async (
  items: WorkOrderItem[],
  transaction: Transaction,
  ctx: StockConsumptionContext,
): Promise<void> => {
  for (const item of items) {
    if (!item.stockConsumido || item.catalogItemId === null || item.stockConsumidoCantidad <= 0) {
      continue;
    }

    await restoreForWorkOrder(
      {
        catalogItemId: item.catalogItemId,
        cantidad: item.stockConsumidoCantidad,
        warehouseId: item.stockConsumidoWarehouseId ?? null,
        referencia: ctx.referencia,
        motivo: `Devolución por reedición de ${ctx.referencia}`,
        userId: ctx.userId,
      },
      transaction,
    );
  }
};

export const consumeCompletedPartStock = async (
  items: WorkOrderItem[],
  transaction: Transaction,
  ctx: StockConsumptionContext,
): Promise<void> => {
  for (const item of items) {
    if (
      item.estadoOperativo !== 'completado' ||
      item.catalogItemId === null ||
      item.expressPurchaseId != null ||
      item.stockConsumido
    ) {
      continue;
    }

    const catalogItem = await lockCatalogItem(item.catalogItemId, transaction);
    if (catalogItem.tipo !== 'parte') {
      continue;
    }

    const units = getPartUnitsToConsume(item);
    const consumption = await consumeForWorkOrder(
      {
        catalogItemId: catalogItem.id,
        cantidad: units,
        referencia: ctx.referencia,
        motivo: `Consumo en ${ctx.referencia} - ${item.descripcion}`.slice(0, 255),
        userId: ctx.userId,
      },
      transaction,
    );
    await item.update(
      {
        stockConsumido: true,
        stockConsumidoCantidad: units,
        stockConsumidoAt: new Date(),
        stockConsumidoWarehouseId: consumption.warehouseId,
      },
      { transaction },
    );
  }
};

const createMirrorQuotation = async (
  workOrder: WorkOrder,
  items: PricedWorkOrderItemInput[],
  userId: number,
  transaction: Transaction,
  discount: DiscountInput = {},
): Promise<void> => {
  for (const item of items) assertAccessoryDiscount(item);
  const pricing = priceQuotation(items, discount);
  const codigo = await generateQuotationCode(transaction);
  const quotation = await Quotation.create(
    {
      codigo,
      workOrderId: workOrder.id,
      clientId: workOrder.clientId,
      vehicleId: workOrder.vehicleId,
      origen: 'general',
      asesorId: userId,
      estadoPago: 'por_pagar',
      subtotal: pricing.subtotal,
      total: pricing.total,
      descuentoTipo: discount.descuentoTipo ?? null,
      descuentoValor: Number(discount.descuentoValor ?? 0),
      pagado: 0,
      notas: workOrder.descripcion
        ? `Generada automáticamente desde ${workOrder.codigo}\n${workOrder.descripcion}`
        : `Generada automáticamente desde ${workOrder.codigo}`,
    },
    { transaction },
  );

  if (items.length > 0) {
    const persistedItems = await WorkOrderItem.findAll({
      where: { workOrderId: workOrder.id }, order: [['id', 'ASC']], transaction,
    });
    await QuotationItem.bulkCreate(
      buildItemsPayload(quotation.id, items).map((item, index) => ({
        quotationId: quotation.id,
        workOrderItemId: persistedItems[index].id,
        catalogItemId: item.catalogItemId,
        division: item.division,
        subtipo: item.subtipo,
        descripcion: item.descripcion,
        tipoLinea: item.tipoLinea,
        unidadMedida: item.unidadMedida,
        cantidad: item.cantidad,
        precioUnitario: item.precioUnitario,
        dpPricingSnapshot: persistedItems[index].dpPricingSnapshot ?? null,
        descuentoTipo: items[index].descuentoTipo ?? null,
        descuentoValor: Number(items[index].descuentoValor ?? 0),
        subtotal: pricing.lines[index].subtotal,
        estadoOperativo: item.estadoOperativo,
        notasOperativas: item.notasOperativas,
      })),
      { transaction },
    );
  }
};

const getMirrorQuotationPaymentStatus = async (
  quotation: Quotation,
  netTotal: number,
  transaction: Transaction,
): Promise<QuotationStatus> => {
  const pendingPayments = await Payment.count({
    where: { quotationId: quotation.id, estado: 'por_verificar' },
    transaction,
  });
  if (pendingPayments > 0) return 'por_verificar';
  const paid = toNumber(quotation.pagado);
  return paid <= 0 ? 'por_pagar' : paid >= getQuotationGrossTotal(netTotal) ? 'total' : 'parcial';
};

export const syncMirrorQuotationFromWorkOrder = async (
  workOrderId: number,
  transaction: Transaction,
  operationalOnly = false,
  discounts: DiscountInput & { items?: ReadonlyMap<number, DiscountInput> } = {},
): Promise<void> => {
  const quotation = await Quotation.findOne({ where: { workOrderId }, transaction, lock: transaction.LOCK.UPDATE });
  if (!quotation) {
    // New editors submit neutral discounts even for legacy operational-only OTs.
    if (Number(discounts.descuentoValor ?? 0) !== 0 ||
      [...(discounts.items?.values() ?? [])].some((item) => Number(item.descuentoValor ?? 0) !== 0)) {
      throw ApiError.badRequest('La orden debe tener una cotización vinculada para registrar descuentos');
    }
    return;
  }
  const { quotationItems: previous, workOrderItems } = await ensureQuotationItemLinks(
    quotation.id, workOrderId, transaction,
  );
  if (operationalOnly) {
    for (const item of workOrderItems) {
      const line = previous.find((old) => old.workOrderItemId === item.id);
      if (line) {
        await line.update({ estadoOperativo: item.estadoOperativo, notasOperativas: item.notasOperativas }, { transaction });
      }
    }
    return;
  }
  if (quotation.estadoPago === 'total') {
    throw ApiError.badRequest(
      'No se pueden modificar los trabajos de una orden con cotización pagada en su totalidad',
    );
  }

  const nextItems = preserveLineDiscounts(workOrderItems.map((item) => ({
    quotationId: quotation.id,
    workOrderItemId: item.id,
    catalogItemId: item.catalogItemId,
    division: item.division,
    subtipo: item.subtipo,
    descripcion: item.descripcion,
    tipoLinea: item.tipoLinea,
    unidadMedida: item.unidadMedida,
    cantidad: toNumber(item.cantidad),
    precioUnitario: toNumber(item.precioUnitario),
    dpPricingSnapshot: item.dpPricingSnapshot ?? null,
    estadoOperativo: item.estadoOperativo,
    notasOperativas: item.notasOperativas,
    ...discounts.items?.get(item.id),
  })), previous);
  const discount = {
    descuentoTipo: discounts.descuentoTipo === undefined ? quotation.descuentoTipo : discounts.descuentoTipo,
    descuentoValor: discounts.descuentoValor === undefined ? quotation.descuentoValor : discounts.descuentoValor,
  };
  const previousByWorkItem = new Map(previous.map((line) => [line.workOrderItemId, line]));
  for (const item of nextItems) {
    const old = previousByWorkItem.get(item.workOrderItemId);
    assertAccessoryDiscount(item, old?.catalogItemId === item.catalogItemId ? old : undefined);
  }
  const pricing = priceQuotation(nextItems, discount);
  assertPurchaseSaleFloors(workOrderItems, pricing);
  const { total } = pricing;
  const paid = toNumber(quotation.pagado);
  if (getQuotationGrossTotal(total) < paid) {
    throw ApiError.badRequest(
      'El nuevo total de la orden no puede ser inferior al monto ya pagado en la cotización',
    );
  }

  const kept = new Set<number>();
  for (const [index, item] of nextItems.entries()) {
    const payload = { ...item, subtotal: pricing.lines[index].subtotal };
    const existing = previous.find((old) => old.workOrderItemId === item.workOrderItemId);
    if (existing) {
      await existing.update(payload, { transaction });
      kept.add(existing.id);
    } else {
      await QuotationItem.create(payload, { transaction });
    }
  }
  const removed = previous.filter((item) => !kept.has(item.id));
  if (removed.length > 0) {
    await QuotationItem.destroy({ where: { id: removed.map((item) => item.id) }, transaction });
  }

  await quotation.update(
    {
      subtotal: pricing.subtotal,
      total,
      descuentoTipo: discount.descuentoTipo,
      descuentoValor: Number(discount.descuentoValor),
      estadoPago: await getMirrorQuotationPaymentStatus(quotation, total, transaction),
    },
    { transaction },
  );
};

const assertClientExists = async (
  clientId: number,
  transaction: Transaction,
  errorMessage = 'El cliente especificado no existe',
): Promise<Client> => {
  const client = await Client.findByPk(clientId, { transaction });
  if (!client) {
    throw ApiError.badRequest(errorMessage);
  }

  return client;
};

type ContactSnapshotPayload = Pick<
  WorkOrder,
  'contactClientId' | 'contactName' | 'contactRut' | 'contactPhone' | 'contactEmail'
>;

type BillingSnapshotPayload = Pick<
  WorkOrder,
  | 'billingClientId'
  | 'billingName'
  | 'billingRut'
  | 'billingType'
  | 'billingPhone'
  | 'billingEmail'
  | 'billingAddress'
  | 'billingRegion'
  | 'billingComuna'
>;

const buildContactSnapshot = (client: Client | null): ContactSnapshotPayload => ({
  contactClientId: client?.id ?? null,
  contactName: client?.nombre ?? null,
  contactRut: client?.rut ?? null,
  contactPhone: client?.telefono ?? null,
  contactEmail: client?.email ?? null,
});

const buildBillingSnapshot = (
  client: Client | null,
  details: CreateWorkOrderInput['billing'] | Client | null = client,
): BillingSnapshotPayload => ({
  billingClientId: client?.id ?? null,
  billingName: details?.nombre ?? null,
  billingRut: details?.rut ?? null,
  billingType: details?.tipo ?? null,
  billingPhone: details?.telefono ?? null,
  billingEmail: details?.email ?? null,
  billingAddress: details?.direccion ?? null,
  billingRegion: details?.region ?? null,
  billingComuna: details?.comuna ?? null,
});

const resolveSnapshotClient = async (
  clientId: number | null,
  errorMessage: string,
  transaction: Transaction,
): Promise<Client | null> => {
  if (clientId === null) {
    return null;
  }

  return assertClientExists(clientId, transaction, errorMessage);
};

const createInspection = async (
  workOrderId: number,
  inspection: WorkOrderInspectionInput,
  userId: number,
  transaction: Transaction,
): Promise<void> => {
  await WorkOrderInspection.create(
    {
      workOrderId,
      nivelCombustible: inspection.nivelCombustible ?? null,
      llantaDelanteraIzquierda: inspection.llantaDelanteraIzquierda ?? null,
      llantaDelanteraDerecha: inspection.llantaDelanteraDerecha ?? null,
      llantaTraseraIzquierda: inspection.llantaTraseraIzquierda ?? null,
      llantaTraseraDerecha: inspection.llantaTraseraDerecha ?? null,
      inventario: inspection.inventario,
      objetosValor: inspection.objetosValor ?? null,
      observaciones: inspection.observaciones ?? null,
      inspectedBy: userId,
    },
    { transaction },
  );
};

const upsertInspection = async (
  workOrderId: number,
  inspection: UpdateWorkOrderInspectionInput,
  userId: number,
  transaction: Transaction,
): Promise<void> => {
  const existing = await WorkOrderInspection.findOne({ where: { workOrderId }, transaction });

  if (!existing) {
    await createInspection(
      workOrderId,
      {
        ...inspection,
        inventario: inspection.inventario ?? [],
      },
      userId,
      transaction,
    );
    return;
  }

  const updatePayload: Partial<
    Pick<
      WorkOrderInspection,
      | 'nivelCombustible'
      | 'llantaDelanteraIzquierda'
      | 'llantaDelanteraDerecha'
      | 'llantaTraseraIzquierda'
      | 'llantaTraseraDerecha'
      | 'inventario'
      | 'objetosValor'
      | 'observaciones'
      | 'inspectedBy'
    >
  > = { inspectedBy: userId };

  if (inspection.nivelCombustible !== undefined) {
    updatePayload.nivelCombustible = inspection.nivelCombustible;
  }
  if (inspection.llantaDelanteraIzquierda !== undefined) {
    updatePayload.llantaDelanteraIzquierda = inspection.llantaDelanteraIzquierda;
  }
  if (inspection.llantaDelanteraDerecha !== undefined) {
    updatePayload.llantaDelanteraDerecha = inspection.llantaDelanteraDerecha;
  }
  if (inspection.llantaTraseraIzquierda !== undefined) {
    updatePayload.llantaTraseraIzquierda = inspection.llantaTraseraIzquierda;
  }
  if (inspection.llantaTraseraDerecha !== undefined) {
    updatePayload.llantaTraseraDerecha = inspection.llantaTraseraDerecha;
  }
  if (inspection.inventario !== undefined) {
    updatePayload.inventario = inspection.inventario;
  }
  if (inspection.objetosValor !== undefined) {
    updatePayload.objetosValor = inspection.objetosValor;
  }
  if (inspection.observaciones !== undefined) {
    updatePayload.observaciones = inspection.observaciones;
  }

  await existing.update(updatePayload, { transaction });
};

const assertVehicleExists = async (
  vehicleId: number,
  transaction: Transaction,
): Promise<Vehicle> => {
  const vehicle = await Vehicle.findByPk(vehicleId, { transaction });
  if (!vehicle) {
    throw ApiError.badRequest('El vehículo especificado no existe');
  }

  return vehicle;
};

const getVehicleOwnerSnapshot = async (
  vehicle: Vehicle | null,
  transaction: Transaction,
): Promise<WorkOrderVehicleOwnerPublic> => {
  if (!vehicle || vehicle.clientId === null) {
    return { clientId: null, nombre: null, rut: null };
  }

  const owner = await Client.findByPk(vehicle.clientId, { transaction });
  return {
    clientId: vehicle.clientId,
    nombre: owner?.nombre ?? null,
    rut: owner?.rut ?? null,
  };
};

const assertCatalogItemsExist = async (
  items: WorkOrderItemInput[],
  transaction: Transaction,
): Promise<void> => {
  const catalogItemIds = [
    ...new Set(
      items
        .map((item) => item.catalogItemId)
        .filter((catalogItemId): catalogItemId is number => catalogItemId !== undefined && catalogItemId !== null),
    ),
  ];

  if (catalogItemIds.length === 0) {
    return;
  }

  const count = await CatalogItem.count({
    where: { id: catalogItemIds },
    transaction,
  });

  if (count !== catalogItemIds.length) {
    throw ApiError.badRequest('Uno o más ítems de catálogo no existen');
  }
};

const applyCatalogLaborDefaults = async (
  items: WorkOrderItemInput[],
  transaction: Transaction,
): Promise<WorkOrderItemInput[]> => {
  const catalogItemIds = [
    ...new Set(
      items
        .filter((item) => item.catalogItemId != null)
        .map((item) => item.catalogItemId as number),
    ),
  ];

  if (catalogItemIds.length === 0) {
    return items.map((item) => ({ ...item, ...normalizeDivisionMetadata(item) }));
  }

  const catalogItems = await CatalogItem.findAll({
    where: { id: catalogItemIds },
    attributes: ['id', 'tipo', 'horasHombreEstandar', 'division', 'subtipo'],
    transaction,
  });
  const catalogById = new Map(
    catalogItems.map((catalogItem) => [
      catalogItem.id,
      {
        hours:
          catalogItem.horasHombreEstandar === null
            ? null
            : Number(catalogItem.horasHombreEstandar),
        division: catalogItem.division,
        subtipo: catalogItem.subtipo,
        tipo: catalogItem.tipo,
      },
    ]),
  );

  return items.map((item) => {
    if (item.catalogItemId == null) {
      return { ...item, ...normalizeDivisionMetadata(item) };
    }
    const meta = catalogById.get(item.catalogItemId);
    if (!meta) return item;

    const standardHours =
      item.horasHombreEstimadas !== undefined ? item.horasHombreEstimadas : meta.hours;
    const { division, subtipo, esAPedido } = normalizeDivisionMetadata(item, meta);

    return {
      ...item,
      tipoLinea: meta.tipo,
      horasHombreEstimadas: standardHours,
      division,
      subtipo,
      esAPedido,
    };
  });
};

const initDpStagesForItems = ensureDpStagesForItems;

const SUPERVISOR_ROLES: RoleName[] = ['desarrollador', 'admin', 'jefe'];

const getActorRole = async (
  userId: number,
  transaction?: Transaction,
): Promise<RoleName> => {
  const user = await User.findByPk(userId, {
    attributes: ['id'],
    include: [{ model: Role, as: 'role', attributes: ['nombre'] }],
    transaction,
  });

  if (!user?.role) {
    throw ApiError.forbidden('El usuario no tiene un rol activo');
  }

  return user.role.nombre;
};

const assertSupervisor = async (userId: number, transaction?: Transaction): Promise<void> => {
  const role = await getActorRole(userId, transaction);
  if (!SUPERVISOR_ROLES.includes(role)) {
    throw ApiError.forbidden('Esta acción requiere autorización del jefe de taller');
  }
};

const assertManagementActionAllowed = async (
  userId: number,
  transaction?: Transaction,
): Promise<void> => {
  if ((await getActorRole(userId, transaction)) === 'mecanico') {
    throw ApiError.forbidden(
      'El mecánico solo puede actualizar la ejecución y registrar solicitudes en sus órdenes asignadas',
    );
  }
};

export const assertWorkOrderAccess = async (
  id: number,
  userId: number,
  transaction?: Transaction,
): Promise<void> => {
  const role = await getActorRole(userId, transaction);
  if (role === 'vendedor') {
    const scope = await getSalesScope(userId);
    const allowed = await WorkOrder.count({
      where: { id, ...workOrderWhere(scope) } as WorkOrderWhere,
      transaction,
    });
    if (!allowed) throw ApiError.notFound('Orden de trabajo no encontrada');
  }
  if (role !== 'mecanico') return;

  if (!(await getAssignedOrderIds(userId, transaction)).includes(id)) {
    throw ApiError.notFound('Orden de trabajo no encontrada');
  }
};

export const assertWorkOrderManagementAccess = async (
  id: number,
  userId: number,
): Promise<void> => {
  await assertWorkOrderAccess(id, userId);
  await assertManagementActionAllowed(userId);
};

const getCompleteWorkOrder = async (
  id: number,
  transaction?: Transaction,
  scope?: SalesScope,
): Promise<WorkOrder> => {
  const workOrder = await WorkOrder.findOne({
    where: { id, ...workOrderWhere(scope) } as WorkOrderWhere,
    include: scopeSalesAssociations([
      clientInclude,
      vehicleInclude,
      creatorInclude,
      assignedMechanicInclude,
      itemsInclude,
      inspectionInclude,
      quotationInclude,
      deliveryInclude,
      sourceWorkOrderInclude,
      relatedWorkOrdersInclude,
      eventsInclude,
      progressReportsInclude,
      requestsInclude,
    ], scope),
    transaction,
  });

  if (!workOrder) {
    throw ApiError.notFound('Orden de trabajo no encontrada');
  }

  return workOrder;
};

export const listWorkOrders = async (
  query: WorkOrderQueryInput,
  userId: number,
): Promise<ListWorkOrdersResult> => {
  const pagination = getPagination(query);
  const where: WorkOrderWhere = {};

  const actorRole = await getActorRole(userId);
  const scope = actorRole === 'vendedor' ? await getSalesScope(userId) : undefined;
  if (scope) where[Op.and] = [workOrderWhere(scope)];
  if (actorRole === 'mecanico') {
    where[Op.and] = [{ id: { [Op.in]: await getAssignedOrderIds(userId) } }];
  }

  if (query.search) {
    const searchPattern = `%${query.search}%`;
    where[Op.or] = [
      { codigo: { [Op.like]: searchPattern } },
      { descripcion: { [Op.like]: searchPattern } },
      sequelizeWhere(col('client.nombre'), { [Op.like]: searchPattern }),
      sequelizeWhere(col('client.rut'), { [Op.like]: searchPattern }),
      plateSearch('vehicle.patente', query.search),
    ];
  }

  const filterParts = query.estado === 'esperando_repuesto' || query.estado === 'en_progreso';
  const waiting = filterParts ? await pendingOrderParts() : undefined;
  if (waiting?.size && query.estado === 'esperando_repuesto') {
    where[Op.and] = [...(where[Op.and] ?? []), { [Op.or]: [
      { estado: 'esperando_repuesto' },
      { estado: 'en_progreso', id: { [Op.in]: [...waiting.keys()] } },
    ] }];
  } else if (query.estado !== undefined) {
    where.estado = query.estado;
    if (waiting?.size && query.estado === 'en_progreso') {
      where[Op.and] = [...(where[Op.and] ?? []), { id: { [Op.notIn]: [...waiting.keys()] } }];
    }
  }

  if (query.clientId !== undefined) {
    where.clientId = query.clientId;
  }

  if (query.vehicleId !== undefined) {
    where.vehicleId = query.vehicleId;
  }

  if (query.fechaDesde || query.fechaHasta) {
    const range: { [Op.gte]?: Date; [Op.lte]?: Date } = {};
    if (query.fechaDesde) {
      range[Op.gte] = new Date(`${query.fechaDesde}T00:00:00.000Z`);
    }
    if (query.fechaHasta) {
      range[Op.lte] = new Date(`${query.fechaHasta}T23:59:59.999Z`);
    }
    where.fechaIngreso = range;
  }

  const { rows, count } = await WorkOrder.findAndCountAll({
    where,
    // itemsInclude alimenta las cards del taller (progreso por tareas + total).
    // separate:true evita que el JOIN hasMany rompa el conteo y los filtros
    // por cliente/vehículo (los trae en una segunda consulta con IN).
    include: scopeSalesAssociations([
      clientInclude,
      vehicleInclude,
      assignedMechanicInclude,
      quotationInclude,
      { ...itemsInclude, attributes: Array.isArray(itemsInclude.attributes)
        ? itemsInclude.attributes.filter((attribute) => attribute !== 'dpPricingSnapshot')
        : { exclude: ['dpPricingSnapshot'] }, separate: true },
    ], scope),
    limit: pagination.limit,
    offset: pagination.offset,
    order: [['createdAt', 'DESC'], ['id', 'DESC']],
  });

  const ids = rows.map(row => row.id);
  const [activities, parts, canDispatch] = await Promise.all([
    getLastWorkActivity(ids),
    waiting ?? pendingOrderParts(ids),
    actorRole === 'bodeguero' && hasPermission(userId, 'almacen', 'read'),
  ]);
  return {
    items: rows.map((row) => ({
      ...toWorkOrderPublic(row, activities.get(row.id) ?? null, false, parts.get(row.id)),
      ...(canDispatch && parts.get(row.id)?.dispatch ? { hasPendingWarehouseDispatch: true } : {}),
    })),
    total: count,
    page: pagination.page,
    pageSize: pagination.limit,
    totalPages: count > 0 ? Math.ceil(count / pagination.limit) : 0,
  };
};

export const getWorkOrderById = async (
  id: number,
  userId?: number,
): Promise<WorkOrderPublic> => {
  if (userId !== undefined) {
    await assertWorkOrderAccess(id, userId);
  }
  const workOrder = await getCompleteWorkOrder(id, undefined, await getSalesScope(userId));
  const [activities, parts] = await Promise.all([getLastWorkActivity([id]), pendingOrderParts([id])]);
  return toWorkOrderPublic(workOrder, activities.get(id) ?? null, true, parts.get(id));
};

export const createWorkOrderInTransaction = async (
  data: CreateWorkOrderInput,
  userId: number,
  transaction: Transaction,
  createQuotation = true,
  dpPricingSnapshots: ReadonlyMap<number, DpWorkQuote> = new Map(),
): Promise<WorkOrder> => {
  if (!createQuotation && (data.descuentoTipo !== undefined || data.descuentoValor !== undefined)) {
    throw ApiError.badRequest('Los descuentos de la conversión deben provenir de la cotización');
  }
  if (!data.vehicleId) {
    throw ApiError.badRequest('Seleccione el vehículo que ingresa al taller');
  }
  const clientId = data.clientId ?? null;
  const contactClientId = data.contactClientId === undefined ? clientId : data.contactClientId;
  const billingClientId = data.billingClientId === undefined ? clientId : data.billingClientId;
  const vehicleId = data.vehicleId ?? null;
  const assignedMechanicId = data.assignedMechanicId ?? null;
  const itemMechanics = [...new Set(data.items.flatMap((item) => item.teamMembers !== undefined ? item.teamMembers.map((m) => m.userId) : (item.assignedUserId ? [item.assignedUserId] : [])))];
  if (assignedMechanicId !== null || itemMechanics.length > 0 || data.items.some((item) => item.teamMembers !== undefined)) await assertSupervisor(userId, transaction);
  if (itemMechanics.length > 0) {
    const mechanics = await User.findAll({
      attributes: ['id'], where: { id: itemMechanics, activo: true },
      include: [{ model: Role, as: 'role', attributes: [], where: { nombre: 'mecanico' } }], transaction,
    });
    if (mechanics.length !== itemMechanics.length) throw ApiError.badRequest('Uno o más responsables no son mecánicos activos');
  }

  const client =
    clientId === null ? null : await assertClientExists(clientId, transaction);
  const contactClient =
    contactClientId === clientId
      ? client
      : await resolveSnapshotClient(
          contactClientId,
          'El cliente de contacto especificado no existe',
          transaction,
        );
  const billingClient =
    billingClientId === clientId
      ? client
      : billingClientId === contactClientId
        ? contactClient
         : await resolveSnapshotClient(
             billingClientId,
             'El cliente de facturación especificado no existe',
             transaction,
           );

  if (data.billing && !billingClient) {
    throw ApiError.badRequest('Seleccione el cliente de facturación antes de editar sus datos');
  }

  if (assignedMechanicId !== null) {
    const mechanic = await User.findOne({
      where: { id: assignedMechanicId, activo: true },
      include: [{ model: Role, as: 'role', attributes: ['nombre'], where: { nombre: 'mecanico' } }],
      transaction,
    });
    if (!mechanic) {
      throw ApiError.badRequest('El mecánico seleccionado no existe o no está activo');
    }
  }

  let vehicle: Vehicle | null = null;
  if (data.vehicleId !== undefined && data.vehicleId !== null) {
    vehicle = await assertVehicleExists(data.vehicleId, transaction);
    if (
      data.kilometrajeIngreso !== undefined &&
      data.kilometrajeIngreso !== null &&
      (vehicle.kilometraje === null || data.kilometrajeIngreso > vehicle.kilometraje)
    ) {
      await vehicle.update({ kilometraje: data.kilometrajeIngreso }, { transaction });
    }
  }
  const vehicleOwner = await getVehicleOwnerSnapshot(vehicle, transaction);
  const vehicleOwnerMismatch =
    clientId !== null && vehicleOwner.clientId !== null && vehicleOwner.clientId !== clientId;

  await assertCatalogItemsExist(data.items, transaction);
  const itemsWithLaborDefaults = await applyDpPricing(await applyCatalogLaborDefaults(data.items, transaction), transaction);
  for (const [index, snapshot] of dpPricingSnapshots) {
    if (!itemsWithLaborDefaults[index] || data.items[index].dpPricing || itemsWithLaborDefaults[index].division !== 'DP') {
      throw ApiError.badRequest('La copia del cálculo D&P no corresponde al trabajo de la cotización');
    }
    itemsWithLaborDefaults[index].dpPricingSnapshot = snapshot;
  }
  for (const item of itemsWithLaborDefaults) assertNewDpItemPending(normalizeDivisionMetadata(item).division, item.estadoOperativo);

  const codigo = await generateWorkOrderCode(transaction);
  const workOrder = await WorkOrder.create(
    {
      codigo,
      clientId,
      ...buildContactSnapshot(contactClient),
      ...buildBillingSnapshot(billingClient, data.billing ?? billingClient),
       vehicleId,
       assignedMechanicId,
       vehicleOwnerClientId: vehicleOwner.clientId,
      vehicleOwnerName: vehicleOwner.nombre,
      vehicleOwnerRut: vehicleOwner.rut,
      estado: 'en_progreso',
      descripcion: data.descripcion ?? null,
      kilometrajeIngreso: data.kilometrajeIngreso ?? null,
      fechaIngreso: toDateOrNull(data.fechaIngreso) ?? new Date(),
      fechaEntrega: toDateOrNull(data.fechaEntrega),
      createdBy: userId,
    },
    { transaction },
  );

  if (data.items.length > 0) {
    const createdItems = await WorkOrderItem.bulkCreate(
      buildItemsPayload(workOrder.id, itemsWithLaborDefaults),
      { transaction },
    );
    await initDpStagesForItems(workOrder.id, createdItems, transaction);
    await ensureAccRequestsForItems(workOrder, createdItems, userId, transaction);
    for (let index = 0; index < createdItems.length; index += 1) {
      const team = data.items[index]?.teamMembers;
      if (team !== undefined) await replaceItemTeam(workOrder, createdItems[index], { members: team, motivo: 'Equipo inicial de recepción' }, userId, transaction, false);
    }
    await consumeCompletedPartStock(createdItems, transaction, {
      userId,
      referencia: workOrder.codigo,
    });
  }

  if (createQuotation) {
    await createMirrorQuotation(workOrder, itemsWithLaborDefaults, userId, transaction, data);
  }

  if (data.inspection !== undefined) {
    await createInspection(workOrder.id, data.inspection, userId, transaction);
  }

  await recordWorkOrderEvent(
    workOrder.id,
    userId,
    'creacion',
    vehicleOwnerMismatch
      ? 'Orden de trabajo creada con propietario del vehículo diferente al responsable'
      : 'Orden de trabajo creada',
    {
      clientId,
      vehicleId,
      itemsCount: data.items.length,
       vehicleOwnerClientId: vehicleOwner.clientId,
       vehicleOwnerMismatch,
    },
    transaction,
  );

  await enqueueCustomerEmail({ kind: 'work_order', entityId: workOrder.id, userId, dedupeKey: `created:work_order:${workOrder.id}`, target: { recipient: (contactClient ?? client)?.email ?? null, name: (contactClient ?? client)?.nombre ?? 'Cliente', code: workOrder.codigo }, payload: { expectedPhotoSlots: data.emailPhotoSlots ?? [], includeQuotation: createQuotation } }, transaction);
  const assignees = [...new Set([...itemMechanics, ...(assignedMechanicId === null || (data.items.length > 0 && data.items.every((item) => item.teamMembers !== undefined)) ? [] : [assignedMechanicId])])];
  if (assignees.length > 0) await notifyUsers(assignees, {
    tipo: 'mecanico_asignado', titulo: `Tienes trabajos asignados en ${workOrder.codigo}`,
    mensaje: 'Revisa tus servicios y registra sus avances y horas en Gestionar trabajo.',
    href: `/work-orders/mine?manage=${workOrder.id}`, workOrderId: workOrder.id, actorId: userId,
  }, transaction);
  return workOrder;
};

export const createWorkOrder = async (
  data: CreateWorkOrderInput,
  userId: number,
): Promise<WorkOrderPublic> => {
  const workOrder = await sequelize.transaction((transaction) =>
    createWorkOrderInTransaction(data, userId, transaction),
  );
  return getWorkOrderById(workOrder.id, userId);
};

export const updateWorkOrder = async (
  id: number,
  data: UpdateWorkOrderInput,
  userId: number,
): Promise<WorkOrderPublic> => {
  const workOrderId = await withWorkshopTransaction(async (transaction) => {
    const itemDiscounts = new Map<number, DiscountInput>();
    await assertManagementActionAllowed(userId, transaction);
    const workOrder = await WorkOrder.findByPk(id, { transaction });
    if (!workOrder) {
      throw ApiError.notFound('Orden de trabajo no encontrada');
    }

    if (workOrder.estado === 'entregada' || workOrder.estado === 'cancelada') {
      throw ApiError.badRequest('No se puede modificar una orden finalizada o cancelada');
    }

    const nextClientId = data.clientId !== undefined ? data.clientId : workOrder.clientId;
    const nextVehicleId = data.vehicleId !== undefined ? data.vehicleId : workOrder.vehicleId;
    if (nextVehicleId === null) {
      throw ApiError.badRequest('La OT debe conservar un vehículo');
    }

    if (nextClientId !== null) {
      await assertClientExists(nextClientId, transaction);
    }

    let vehicle: Vehicle | null = null;
    if (nextVehicleId !== null) {
      vehicle = await assertVehicleExists(nextVehicleId, transaction);
      if (
        data.kilometrajeIngreso !== undefined &&
        data.kilometrajeIngreso !== null &&
        (vehicle.kilometraje === null || data.kilometrajeIngreso > vehicle.kilometraje)
      ) {
        await vehicle.update({ kilometraje: data.kilometrajeIngreso }, { transaction });
      }
    }

    if (nextVehicleId !== workOrder.vehicleId) await invalidateAllQuality(id, userId, 'Vehículo de la orden actualizado', transaction);
    const shouldRefreshVehicleOwner =
      data.vehicleId !== undefined || workOrder.vehicleOwnerName === null;
    const nextVehicleOwner = shouldRefreshVehicleOwner
      ? await getVehicleOwnerSnapshot(vehicle, transaction)
      : {
          clientId: workOrder.vehicleOwnerClientId,
          nombre: workOrder.vehicleOwnerName,
          rut: workOrder.vehicleOwnerRut,
        };

    if (data.items !== undefined) {
      await assertCatalogItemsExist(data.items, transaction);
      const mirror = await Quotation.findOne({ where: { workOrderId: id }, transaction });
      if (mirror) await ensureQuotationItemLinks(mirror.id, id, transaction);
      const existingItems = await WorkOrderItem.findAll({
        where: { workOrderId: id },
        transaction,
        lock: Transaction.LOCK.UPDATE,
      });
      const pricedItems = await applyDpPricing(data.items, transaction, existingItems);
      await assertChiefPriceEditsAllowed(userId, pricedItems.some((input) => {
        const existing = existingItems.find((line) => line.id === input.id);
        return existing && existing.tipoLinea !== 'parte' && Number(existing.precioUnitario) !== Number(input.precioUnitario);
      }), transaction);
      const stockToRestore = existingItems.filter((existing) => {
        const incoming = data.items?.find((line) => line.id === existing.id);
        const changed = !incoming || incoming.catalogItemId !== existing.catalogItemId || Number(incoming.cantidad) !== Number(existing.cantidad);
        if (changed && existing.entregadoBodega) throw ApiError.badRequest('Registra la devolución en bodega antes de retirar o cambiar un repuesto entregado');
        const reopenedLegacyConsumption = !existing.entregadoBodega && existing.estadoOperativo === 'completado' && incoming?.estadoOperativo !== 'completado';
        return existing.stockConsumido && (changed || reopenedLegacyConsumption);
      });
      await restoreConsumedStock(stockToRestore, transaction, { userId, referencia: workOrder.codigo });

      const existingById = new Map(existingItems.map((item) => [item.id, item]));
      const incomingIds = new Set(
        data.items
          .map((item) => item.id)
          .filter((itemId): itemId is number => itemId !== undefined),
      );

      const removedItems = existingItems.filter((item) => !incomingIds.has(item.id));
      await assertWorkItemsRemovable(removedItems, transaction);

      if (removedItems.length > 0) {
        await revokeFinalQuality(id, userId, 'Servicios eliminados de la orden', transaction);
        await WorkOrderItem.destroy({
          where: { id: removedItems.map((item) => item.id) },
          transaction,
        });
      }

      for (const item of existingItems) {
        if (incomingIds.has(item.id) && stockToRestore.some((restored) => restored.id === item.id)) {
          await item.update(
            {
              stockConsumido: false,
              stockConsumidoCantidad: 0,
              stockConsumidoAt: null,
              stockConsumidoWarehouseId: null,
            },
            { transaction },
          );
        }
      }

      const persistedItems: WorkOrderItem[] = [];
      const itemsToCreate: PricedWorkOrderItemInput[] = [];

      for (const item of pricedItems) {
        const existing = item.id !== undefined ? existingById.get(item.id) : undefined;

        if (!existing) {
          itemsToCreate.push(item);
          continue;
        }

        const cantidad = Number(item.cantidad);
        const precioUnitario = Number(item.precioUnitario);
        const previousStatus = existing.estadoOperativo;
        const metadata = normalizeDivisionMetadata(item, existing);
        const refreshDispatch = metadata.division === 'ACC' && (previousStatus === 'omitido' || existing.division !== 'ACC' ||
          existing.catalogItemId !== (item.catalogItemId ?? null) || Number(existing.cantidad) !== cantidad);
        if (existing.expressStockReturnedAt && (cantidad !== Number(existing.cantidad) || existing.catalogItemId !== (item.catalogItemId ?? null) || item.tipoLinea !== existing.tipoLinea || metadata.division !== 'ACC' || precioUnitario !== 0 || (item.estadoOperativo ?? existing.estadoOperativo) !== 'omitido')) {
          throw ApiError.badRequest('El accesorio fue enviado al stock general. Conserva esta línea sin cobro y agrega otra si necesitas un repuesto');
        }
        if (existing.minimumSalePrice != null && (
          cantidad !== Number(existing.cantidad) || existing.catalogItemId !== (item.catalogItemId ?? null) ||
          existing.tipoLinea !== item.tipoLinea || metadata.division !== 'ACC'
        )) {
          throw ApiError.badRequest('El accesorio tiene una compra express: no cambies su cantidad ni su identidad sin regularizar la compra');
        }
        const dpPricingSnapshot = metadata.division === 'DP'
          ? (item.dpPricingSnapshot !== undefined ? item.dpPricingSnapshot : existing.dpPricingSnapshot ?? null)
          : null;
        const dpSelectionChanged = await assertDpItemIdentityUpdate(existing, {
          ...metadata, catalogItemId: item.catalogItemId ?? null, tipoLinea: item.tipoLinea,
          dpPricingSnapshot, estadoOperativo: item.estadoOperativo,
        }, transaction);
        if (item.estadoOperativo && item.estadoOperativo !== previousStatus && ['en_proceso', 'completado'].includes(item.estadoOperativo)) {
          await assertPartsReceived(existing, transaction);
        }
        await assertDpItemStatus(existing, item.estadoOperativo, transaction);
        const technicalChanged = dpSelectionChanged || existing.descripcion !== item.descripcion || Number(existing.cantidad) !== cantidad || existing.catalogItemId !== (item.catalogItemId ?? null) || existing.tipoLinea !== item.tipoLinea || existing.unidadMedida !== item.unidadMedida || existing.notasOperativas !== (item.notasOperativas ?? null) || existing.division !== metadata.division || existing.subtipo !== metadata.subtipo || existing.esAPedido !== metadata.esAPedido;
        if (technicalChanged) await invalidateItemQuality(existing, userId, 'Contenido del servicio actualizado desde la OT', transaction);
        await existing.update(
          {
            catalogItemId: item.catalogItemId ?? null,
            ...metadata,
            descripcion: item.descripcion,
            tipoLinea: item.tipoLinea,
            unidadMedida: item.unidadMedida,
            cantidad,
            precioUnitario,
            dpPricingSnapshot,
            subtotal: cantidad * precioUnitario,
            estadoOperativo: item.estadoOperativo ?? existing.estadoOperativo,
            notasOperativas: item.notasOperativas ?? null,
            horasHombreEstimadas:
              item.horasHombreEstimadas !== undefined
                ? item.horasHombreEstimadas
                : existing.horasHombreEstimadas,
          },
          { transaction },
        );
        if (refreshDispatch) await ensureAccRequestsForItems(workOrder, [existing], userId, transaction);
        await recordChecklistStatusChange(existing, previousStatus, userId, transaction);
        await ensureDpStagesForItems(id, [existing], transaction);
        persistedItems.push(existing);
        itemDiscounts.set(existing.id, {
          descuentoTipo: item.descuentoTipo,
          descuentoValor: item.descuentoValor,
        });
      }

      if (itemsToCreate.length > 0) {
        const newItems = await applyCatalogLaborDefaults(itemsToCreate, transaction);
        for (const item of newItems) assertNewDpItemPending(normalizeDivisionMetadata(item).division, item.estadoOperativo);
        await revokeFinalQuality(id, userId, 'Se agregaron trabajos a la orden', transaction);
        const createdItems = await WorkOrderItem.bulkCreate(
          buildItemsPayload(id, newItems),
          { transaction },
        );
        await initDpStagesForItems(id, createdItems, transaction);
        await ensureAccRequestsForItems(workOrder, createdItems, userId, transaction);
        persistedItems.push(...createdItems);
        createdItems.forEach((item, index) => itemDiscounts.set(item.id, {
          descuentoTipo: itemsToCreate[index].descuentoTipo,
          descuentoValor: itemsToCreate[index].descuentoValor,
        }));
      }

      await consumeCompletedPartStock(persistedItems, transaction, {
        userId,
        referencia: workOrder.codigo,
      });
      for (const item of persistedItems) {
        if (item.estadoOperativo === 'completado' || item.estadoOperativo === 'omitido') {
          await closeWorkOrderTimers(id, transaction, item.id);
        }
      }
    }

    if (data.inspection !== undefined) {
      await upsertInspection(id, data.inspection, userId, transaction);
    }

    const updatePayload: Partial<
      Pick<
        WorkOrder,
        | 'clientId'
        | 'contactClientId'
        | 'contactName'
        | 'contactRut'
        | 'contactPhone'
        | 'contactEmail'
        | 'billingClientId'
        | 'billingName'
        | 'billingRut'
        | 'billingType'
        | 'billingPhone'
        | 'billingEmail'
        | 'billingAddress'
        | 'billingRegion'
        | 'billingComuna'
        | 'vehicleId'
        | 'vehicleOwnerClientId'
        | 'vehicleOwnerName'
        | 'vehicleOwnerRut'
        | 'descripcion'
        | 'kilometrajeIngreso'
        | 'fechaIngreso'
        | 'fechaEntrega'
      >
    > = {};

    if (data.clientId !== undefined) {
      updatePayload.clientId = data.clientId;
    }
    if (data.contactClientId !== undefined) {
      const contactClient = await resolveSnapshotClient(
        data.contactClientId,
        'El cliente de contacto especificado no existe',
        transaction,
      );
      Object.assign(updatePayload, buildContactSnapshot(contactClient));
    }
    // Reception forms resubmit this ID; retain the order's edited invoice details unless it changes.
    if (data.billingClientId !== undefined
      && (data.billingClientId !== workOrder.billingClientId || !workOrder.billingName)) {
      const billingClient = await resolveSnapshotClient(
        data.billingClientId,
        'El cliente de facturación especificado no existe',
        transaction,
      );
      Object.assign(updatePayload, buildBillingSnapshot(billingClient));
    }
    if (data.vehicleId !== undefined) {
      updatePayload.vehicleId = data.vehicleId;
    }
    if (shouldRefreshVehicleOwner) {
      updatePayload.vehicleOwnerClientId = nextVehicleOwner.clientId;
      updatePayload.vehicleOwnerName = nextVehicleOwner.nombre;
      updatePayload.vehicleOwnerRut = nextVehicleOwner.rut;
    }
    if (data.descripcion !== undefined) {
      updatePayload.descripcion = data.descripcion;
    }
    if (data.kilometrajeIngreso !== undefined) {
      updatePayload.kilometrajeIngreso = data.kilometrajeIngreso;
    }
    if (data.fechaIngreso !== undefined) {
      updatePayload.fechaIngreso = toDateOrNull(data.fechaIngreso);
    }
    if (data.fechaEntrega !== undefined) {
      updatePayload.fechaEntrega = toDateOrNull(data.fechaEntrega);
    }

    await workOrder.update(updatePayload, { transaction });
    if (data.vehicleId !== undefined) {
      await Quotation.update(
        { vehicleId: workOrder.vehicleId },
        { where: { workOrderId: id }, transaction },
      );
    }
    if (data.items !== undefined || data.descuentoTipo !== undefined || data.descuentoValor !== undefined) {
      await syncMirrorQuotationFromWorkOrder(id, transaction, false, {
        descuentoTipo: data.descuentoTipo,
        descuentoValor: data.descuentoValor,
        items: itemDiscounts,
      });
    }

    await recordWorkOrderEvent(
      workOrder.id,
      userId,
      'actualizacion',
      'Datos de la orden actualizados',
      { campos: Object.keys(data) },
      transaction,
    );

    return workOrder.id;
  });

  return getWorkOrderById(workOrderId, userId);
};

export const changeStatus = async (
  id: number,
  nuevoEstado: WorkOrderStatus,
  userId: number,
  motivo?: string | null,
): Promise<WorkOrderPublic> => {
  const workOrderId = await withWorkshopTransaction(async (transaction) => {
    await assertSupervisor(userId, transaction);
    const workOrder = await WorkOrder.findByPk(id, {
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });

    if (!workOrder) {
      throw ApiError.notFound('Orden de trabajo no encontrada');
    }

    if (workOrder.estado === nuevoEstado) {
      if (nuevoEstado === 'finalizada') await approveFinalQuality(workOrder, userId, motivo, transaction);
      if (nuevoEstado === 'cancelada' || nuevoEstado === 'finalizada' || nuevoEstado === 'entregada') {
        await closeWorkOrderTimers(id, transaction);
      }
      return workOrder.id;
    }

    if (!isValidWorkOrderTransition(workOrder.estado, nuevoEstado)) {
      throw ApiError.badRequest(
        `Transición inválida: no se puede cambiar de '${workOrder.estado}' a '${nuevoEstado}'`,
      );
    }

    if (nuevoEstado === 'entregada') {
      throw ApiError.badRequest(
        'La entrega debe registrarse mediante el flujo de cierre con receptor y checklist',
      );
    }

    // Finalizada significa "trabajo terminado y listo para cobro/retiro":
    // no se puede declarar con tareas pendientes. La entrega vuelve a
    // verificarlo, pero el filtro de Finalizadas (la cola del asesor para
    // llamar a pagar y retirar) no debe incluir OTs sin terminar.
    if (nuevoEstado === 'finalizada') {
      await approveFinalQuality(workOrder, userId, motivo, transaction);
      const unresolvedItems = await WorkOrderItem.count({
        where: {
          workOrderId: id,
          estadoOperativo: { [Op.notIn]: ['completado', 'omitido'] },
        },
        transaction,
      });

      if (unresolvedItems > 0) {
        throw ApiError.badRequest(
          'Todos los trabajos y repuestos deben estar completados u omitidos antes de marcar la orden como finalizada',
        );
      }
    }

    const estadoAnterior = workOrder.estado;
    if (estadoAnterior === 'finalizada' && nuevoEstado === 'en_progreso') await invalidateAllQuality(id, userId, 'Orden reabierta para ejecución', transaction);
    const updatePayload: Partial<Pick<WorkOrder, 'estado' | 'fechaEntrega' | 'descripcion'>> = {
      estado: nuevoEstado,
    };

    if (nuevoEstado === 'cancelada' && motivo) {
      const cancellationNote = `[CANCELADA: ${motivo}]`;
      updatePayload.descripcion = workOrder.descripcion
        ? `${workOrder.descripcion}\n${cancellationNote}`
        : cancellationNote;
    }

    if (nuevoEstado === 'cancelada' || nuevoEstado === 'finalizada') {
      await closeWorkOrderTimers(id, transaction);
    }
    await workOrder.update(updatePayload, { transaction });

    await recordWorkOrderEvent(
      workOrder.id,
      userId,
      'cambio_estado',
      `Estado cambiado de ${estadoAnterior} a ${nuevoEstado}`,
      { estadoAnterior, nuevoEstado, motivo: motivo ?? null },
      transaction,
    );

    await enqueueWorkOrderProgress(id, userId, transaction, `status:${id}:${randomUUID()}`);
    const actor = await User.findByPk(userId, { attributes: ['nombre'], transaction });
    await notifyByType(
      'ot_estado_cambiado',
      {
        titulo: `${workOrder.codigo} → ${nuevoEstado.replace(/_/g, ' ')}`,
        mensaje: `${actor?.nombre ?? 'El taller'} cambió el estado de ${estadoAnterior} a ${nuevoEstado}.${motivo ? ` Motivo: ${motivo}` : ''}`,
        href: `/work-orders/${workOrder.id}`,
        workOrderId: workOrder.id,
        actorId: userId,
        nivel: nuevoEstado === 'cancelada' ? 'critical' : 'info',
      },
      { transaction, excludeUserId: userId },
    );

    return workOrder.id;
  });

  return getWorkOrderById(workOrderId, userId);
};

export const deliverWorkOrder = async (
  id: number,
  data: DeliverWorkOrderInput,
  userId: number,
): Promise<WorkOrderPublic> => {
  const workOrderId = await withWorkshopTransaction(async (transaction) => {
    await assertSupervisor(userId, transaction);
    const workOrder = await WorkOrder.findByPk(id, {
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });

    if (!workOrder) {
      throw ApiError.notFound('Orden de trabajo no encontrada');
    }

    const existingDelivery = await WorkOrderDelivery.findOne({
      where: { workOrderId: id },
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });

    if (workOrder.estado === 'entregada' && existingDelivery) {
      await closeWorkOrderTimers(id, transaction);
      return workOrder.id;
    }

    if (workOrder.estado !== 'finalizada') {
      throw ApiError.badRequest('Solo una orden finalizada puede entregarse al cliente');
    }

    const unresolvedItems = await WorkOrderItem.count({
      where: {
        workOrderId: id,
        estadoOperativo: { [Op.notIn]: ['completado', 'omitido'] },
      },
      transaction,
    });

    if (unresolvedItems > 0) {
      throw ApiError.badRequest(
        'Todos los trabajos y repuestos deben estar completados u omitidos antes de entregar',
      );
    }

    if (
      workOrder.kilometrajeIngreso !== null &&
      data.kilometrajeSalida < workOrder.kilometrajeIngreso
    ) {
      throw ApiError.badRequest(
        `El kilometraje de salida no puede ser menor al de ingreso (${workOrder.kilometrajeIngreso})`,
      );
    }

    await assertQualityDeliveryReady(workOrder, transaction);
    const deliveredAt = new Date();
    await closeWorkOrderTimers(id, transaction);
    await WorkOrderDelivery.create(
      {
        workOrderId: id,
        kilometrajeSalida: data.kilometrajeSalida,
        receptorNombre: data.receptorNombre,
        receptorRut: data.receptorRut ?? null,
        receptorTelefono: data.receptorTelefono ?? null,
        checklist: data.checklist,
        conformidad: data.conformidad,
        firmaRecepcion: data.firmaRecepcion,
        observaciones: data.observaciones ?? null,
        deliveredBy: userId,
        deliveredAt,
      },
      { transaction },
    );

    if (workOrder.vehicleId !== null) {
      const vehicle = await Vehicle.findByPk(workOrder.vehicleId, {
        transaction,
        lock: Transaction.LOCK.UPDATE,
      });
      if (vehicle && (vehicle.kilometraje === null || data.kilometrajeSalida > vehicle.kilometraje)) {
        await vehicle.update({ kilometraje: data.kilometrajeSalida }, { transaction });
      }
    }

    await workOrder.update(
      { estado: 'entregada', fechaEntrega: workOrder.fechaEntrega ?? deliveredAt },
      { transaction },
    );

    await recordWorkOrderEvent(
      workOrder.id,
      userId,
      'entrega',
      `Vehículo entregado a ${data.receptorNombre}`,
      { kilometrajeSalida: data.kilometrajeSalida, receptorNombre: data.receptorNombre },
      transaction,
    );

    await enqueueWorkOrderProgress(id, userId, transaction, `delivered:${id}`);
    const deliverer = await User.findByPk(userId, { attributes: ['nombre'], transaction });
    await notifyByType(
      'ot_entregada',
      {
        titulo: `${workOrder.codigo} entregada`,
        mensaje: `${deliverer?.nombre ?? 'El taller'} entregó el vehículo a ${data.receptorNombre} con ${data.kilometrajeSalida.toLocaleString('es-CL')} km.`,
        href: `/work-orders/${workOrder.id}`,
        workOrderId: workOrder.id,
        actorId: userId,
      },
      { transaction, excludeUserId: userId },
    );

    return workOrder.id;
  });

  return getWorkOrderById(workOrderId, userId);
};

export const createWorkOrderReentry = async (
  sourceId: number,
  data: CreateWorkOrderReentryInput,
  userId: number,
): Promise<WorkOrderPublic> => {
  const newWorkOrderId = await withWorkshopTransaction(async (transaction) => {
    await assertManagementActionAllowed(userId, transaction);
    const source = await WorkOrder.findByPk(sourceId, {
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });

    if (!source) {
      throw ApiError.notFound('Orden de trabajo no encontrada');
    }
    if (source.estado !== 'entregada') {
      throw ApiError.badRequest('Solo una orden entregada puede originar una garantía o reingreso');
    }
    if (source.vehicleId === null) {
      throw ApiError.badRequest('La orden original debe tener un vehículo para generar un reingreso');
    }

    if (source.clientId !== null) {
      await assertClientExists(
        source.clientId,
        transaction,
        'El cliente de la orden original ya no se encuentra activo',
      );
    }

    let vehicle: Vehicle | null = null;
    if (source.vehicleId !== null) {
      vehicle = await assertVehicleExists(source.vehicleId, transaction);
    }

    const sourceDelivery = await WorkOrderDelivery.findOne({
      where: { workOrderId: source.id },
      transaction,
    });
    const kilometrajeReferencia =
      sourceDelivery?.kilometrajeSalida ?? vehicle?.kilometraje ?? source.kilometrajeIngreso;
    const kilometrajeIngreso = data.kilometrajeIngreso ?? kilometrajeReferencia ?? null;

    if (
      kilometrajeReferencia !== null &&
      kilometrajeIngreso !== null &&
      kilometrajeIngreso < kilometrajeReferencia
    ) {
      throw ApiError.badRequest(
        `El kilometraje del reingreso no puede ser menor al último registrado (${kilometrajeReferencia})`,
      );
    }

    const coberturaGarantia =
      data.tipoIngreso === 'garantia' ? (data.coberturaGarantia ?? true) : false;
    const sourceItems = data.copiarItems
      ? await WorkOrderItem.findAll({
          where: { workOrderId: source.id, estadoOperativo: { [Op.ne]: 'omitido' } },
          order: [['id', 'ASC']],
          transaction,
        })
      : [];
    const copiedItems: PricedWorkOrderItemInput[] = sourceItems.map((item) => ({
      catalogItemId: item.catalogItemId,
      ...normalizeDivisionMetadata(item),
      horasHombreEstimadas: item.horasHombreEstimadas == null ? null : Number(item.horasHombreEstimadas),
      descripcion: item.descripcion,
      tipoLinea: item.tipoLinea,
      unidadMedida: item.unidadMedida,
      cantidad: toNumber(item.cantidad),
      precioUnitario: coberturaGarantia ? 0 : toNumber(item.precioUnitario),
      dpPricingSnapshot: item.dpPricingSnapshot ?? null,
      estadoOperativo: 'pendiente',
      notasOperativas: `Referencia de ${source.codigo}${item.notasOperativas ? `: ${item.notasOperativas}` : ''}`,
    }));

    const codigo = await generateWorkOrderCode(transaction);
    const label = data.tipoIngreso === 'garantia' ? 'GARANTÍA' : 'REINGRESO';
    const workOrder = await WorkOrder.create(
      {
        codigo,
        tipoIngreso: data.tipoIngreso,
        sourceWorkOrderId: source.id,
        coberturaGarantia,
        clientId: source.clientId,
        contactClientId: source.contactClientId,
        billingClientId: source.billingClientId,
        contactName: source.contactName,
        contactRut: source.contactRut,
        contactPhone: source.contactPhone,
        contactEmail: source.contactEmail,
        billingName: source.billingName,
        billingRut: source.billingRut,
        billingType: source.billingType,
        billingPhone: source.billingPhone,
        billingEmail: source.billingEmail,
        billingAddress: source.billingAddress,
        billingRegion: source.billingRegion,
        billingComuna: source.billingComuna,
         vehicleId: source.vehicleId,
         vehicleOwnerClientId: source.vehicleOwnerClientId,
         vehicleOwnerName: source.vehicleOwnerName,
         vehicleOwnerRut: source.vehicleOwnerRut,
         estado: 'en_progreso',
        descripcion: `[${label} de ${source.codigo}] ${data.motivo}`,
        kilometrajeIngreso,
        fechaIngreso: data.fechaIngreso ? new Date(data.fechaIngreso) : new Date(),
        fechaEntrega: null,
        createdBy: userId,
      },
      { transaction },
    );

    if (copiedItems.length > 0) {
      const createdItems = await WorkOrderItem.bulkCreate(buildItemsPayload(workOrder.id, copiedItems), {
        transaction,
      });
      await initDpStagesForItems(workOrder.id, createdItems, transaction);
      await ensureAccRequestsForItems(workOrder, createdItems, userId, transaction);
    }
    await createMirrorQuotation(workOrder, copiedItems, userId, transaction);

    const eventType: WorkOrderEventType =
      data.tipoIngreso === 'garantia' ? 'garantia_creada' : 'reingreso_creado';
    await recordWorkOrderEvent(
      source.id,
      userId,
      eventType,
      `${label} creada como ${workOrder.codigo}`,
      { relatedWorkOrderId: workOrder.id, codigo: workOrder.codigo, motivo: data.motivo },
      transaction,
    );
    await recordWorkOrderEvent(
      workOrder.id,
      userId,
      'creacion',
      `${label} creada desde ${source.codigo}`,
      { sourceWorkOrderId: source.id, codigoOrigen: source.codigo, itemsCopiados: copiedItems.length },
      transaction,
    );

    if (
      vehicle &&
      kilometrajeIngreso !== null &&
      (vehicle.kilometraje === null || kilometrajeIngreso > vehicle.kilometraje)
    ) {
      await vehicle.update({ kilometraje: kilometrajeIngreso }, { transaction });
    }

    await enqueueCustomerEmail({ kind: 'work_order', entityId: workOrder.id, userId, dedupeKey: `created:work_order:${workOrder.id}`, payload: { includeQuotation: true } }, transaction);
    return workOrder.id;
  });

  return getWorkOrderById(newWorkOrderId, userId);
};

export const listMechanics = async (userId: number): Promise<WorkOrderMechanicPublic[]> => {
  await assertSupervisor(userId);

  const mechanics = await User.findAll({
    attributes: ['id', 'nombre', 'email'],
    include: [
      {
        model: Role,
        as: 'role',
        attributes: [],
        where: { nombre: 'mecanico' },
      },
    ],
    where: { activo: true },
    order: [['nombre', 'ASC']],
  });

  return mechanics.map((mechanic) => ({
    id: mechanic.id,
    nombre: mechanic.nombre,
    email: mechanic.email,
  }));
};

export const assignMechanic = async (
  id: number,
  mechanicId: number | null,
  userId: number,
): Promise<WorkOrderPublic> => {
  await withWorkshopTransaction(async (transaction) => {
    await assertSupervisor(userId, transaction);
    const workOrder = await WorkOrder.findByPk(id, {
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (!workOrder) {
      throw ApiError.notFound('Orden de trabajo no encontrada');
    }

    let mechanic: User | null = null;
    if (mechanicId !== null) {
      mechanic = await User.findOne({
        where: { id: mechanicId, activo: true },
        include: [
          {
            model: Role,
            as: 'role',
            attributes: ['nombre'],
            where: { nombre: 'mecanico' },
          },
        ],
        transaction,
      });
      if (!mechanic) {
        throw ApiError.badRequest('El usuario seleccionado no es un mecánico activo');
      }
    }

    const previousMechanicId = workOrder.assignedMechanicId;
    if (previousMechanicId === mechanicId) return;
    if (workOrder.estado === 'entregada' || workOrder.estado === 'cancelada') throw ApiError.badRequest('No se puede reasignar una orden cerrada');
    const inheritedItems = await WorkOrderItem.findAll({ where: { workOrderId: id, assignedUserId: null, teamManaged: false }, transaction });
    for (const item of inheritedItems) {
      await closeWorkOrderTimers(id, transaction, item.id);
      await invalidateItemQuality(item, userId, 'Mecánico responsable del servicio reasignado', transaction);
    }
    await workOrder.update({ assignedMechanicId: mechanicId }, { transaction });
    await recordWorkOrderEvent(
      id,
      userId,
      'asignacion_mecanico',
      mechanic ? `Orden asignada a ${mechanic.nombre}` : 'Asignación de mecánico retirada',
      { previousMechanicId, mechanicId },
      transaction,
    );

    const assignedOrder = await WorkOrder.findByPk(id, { transaction });
    const codigo = assignedOrder?.codigo ?? `OT ${id}`;
    const assigner = await User.findByPk(userId, { attributes: ['nombre'], transaction });

    if (mechanic) {
      // Destinatario concreto, no el rol: el mensaje va en segunda persona
      // ("te asignaron"), así que enviarlo por roles se lo mostraba a todos
      // los mecánicos del taller, no solo al responsable de esta orden.
      await notifyUsers(
        [mechanic.id],
        {
          tipo: 'mecanico_asignado',
          titulo: `Te asignaron ${codigo}`,
          mensaje: `${assigner?.nombre ?? 'El taller'} te asignó esta orden como responsable técnico.`,
          href: `/work-orders/mine?manage=${id}`,
          workOrderId: id,
          actorId: userId,
        },
        transaction,
      );
    }

    if (previousMechanicId !== null && previousMechanicId !== mechanicId) {
      await notifyUsers(
        [previousMechanicId],
        {
          tipo: 'mecanico_asignado',
          titulo: `${codigo} ya no está a tu cargo`,
          mensaje: `La orden fue reasignada a ${mechanic?.nombre ?? 'otro responsable'}.`,
          href: `/work-orders/${id}`,
          workOrderId: id,
          actorId: userId,
        },
        transaction,
      );
    }
  });

  return getWorkOrderById(id, userId);
};

const assertExecutionAccess = async (
  workOrder: WorkOrder,
  userId: number,
  transaction: Transaction,
): Promise<RoleName> => {
  const role = await getActorRole(userId, transaction);
  if (role === 'mecanico') {
    if (!(await getAssignedOrderIds(userId, transaction)).includes(workOrder.id)) {
      throw ApiError.notFound('Orden de trabajo no encontrada');
    }
    return role;
  }
  if (!SUPERVISOR_ROLES.includes(role)) {
    throw ApiError.forbidden('No tienes permiso para ejecutar trabajos en esta orden');
  }
  return role;
};

export const updateWorkOrderExecution = async (
  id: number,
  data: UpdateWorkOrderExecutionInput,
  userId: number,
): Promise<WorkOrderPublic> => {
  await withWorkshopTransaction(async (transaction) => {
    const workOrder = await WorkOrder.findByPk(id, {
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (!workOrder) {
      throw ApiError.notFound('Orden de trabajo no encontrada');
    }
    await assertExecutionAccess(workOrder, userId, transaction);
    const actorRole = await getActorRole(userId, transaction);

    if (workOrder.estado === 'entregada' || workOrder.estado === 'cancelada') {
      throw ApiError.badRequest('No se puede registrar ejecución en una orden cerrada');
    }

    const itemUpdates = data.items ?? [];
    if (new Set(itemUpdates.map((item) => item.id)).size !== itemUpdates.length) {
      throw ApiError.badRequest('No se puede actualizar el mismo trabajo más de una vez');
    }

    let completedChanged = false;
    for (const itemUpdate of itemUpdates) {
      const item = await WorkOrderItem.findOne({
        where: { id: itemUpdate.id, workOrderId: id },
        transaction,
        lock: Transaction.LOCK.UPDATE,
      });
      if (!item) {
        throw ApiError.badRequest('Uno o más trabajos no pertenecen a esta orden');
      }
      if (
        actorRole === 'mecanico' &&
        !(await isAssignedToItem(item, workOrder, userId, transaction))
      ) {
        throw ApiError.forbidden('Este trabajo está asignado a otro mecánico');
      }
      if (
        item.stockConsumido &&
        item.estadoOperativo === 'completado' &&
        itemUpdate.estadoOperativo !== 'completado'
      ) {
        throw ApiError.badRequest(
          `El repuesto "${item.descripcion}" ya fue consumido y no puede volver a un estado anterior`,
        );
      }

      if (item.expressStockReturnedAt && itemUpdate.estadoOperativo !== 'omitido') {
        throw ApiError.badRequest('El accesorio fue enviado al stock general y no puede marcarse como utilizado en esta OT');
      }
      if (actorRole === 'mecanico' && itemUpdate.estadoOperativo === 'completado') {
        const team = await WorkOrderItemAssignment.findAll({ where: { workOrderItemId: item.id, active: true }, transaction });
        if (team.length > 0) throw ApiError.badRequest('Termina tu parte desde Gestionar trabajo para conservar el avance de cada integrante');
      }

      if (item.division === 'DP' && itemUpdate.estadoOperativo !== item.estadoOperativo) {
        throw ApiError.badRequest('Actualiza la etapa D&P desde Gestionar trabajo o Registro Diario');
      }

      if (itemUpdate.estadoOperativo !== item.estadoOperativo && (actorRole === 'mecanico' || ['en_proceso', 'completado'].includes(itemUpdate.estadoOperativo))) {
        await assertPartsReceived(item, transaction);
      }

      if (actorRole === 'mecanico' && item.qualityStatus === 'aprobado' && (itemUpdate.estadoOperativo !== item.estadoOperativo || (itemUpdate.notasOperativas !== undefined && itemUpdate.notasOperativas !== item.notasOperativas))) throw ApiError.forbidden('El servicio ya fue aprobado en calidad. El jefe debe reabrirlo para corregirlo');
      if (itemUpdate.notasOperativas !== undefined && itemUpdate.notasOperativas !== item.notasOperativas) await invalidateItemQuality(item, userId, 'Notas de ejecución modificadas', transaction);
      const previousStatus = item.estadoOperativo;
      if (previousStatus !== 'completado' && itemUpdate.estadoOperativo === 'completado') completedChanged = true;
      if (itemUpdate.estadoOperativo === 'completado' || itemUpdate.estadoOperativo === 'omitido') {
        await closeWorkOrderTimers(id, transaction, item.id);
        await item.reload({ transaction });
      }
      await item.update(
        {
          estadoOperativo: itemUpdate.estadoOperativo,
          notasOperativas:
            itemUpdate.notasOperativas === undefined
              ? item.notasOperativas
              : itemUpdate.notasOperativas,
        },
        { transaction },
      );
      await consumeCompletedPartStock([item], transaction, {
        userId,
        referencia: workOrder.codigo,
      });

      if (previousStatus !== item.estadoOperativo) await invalidateItemQuality(item, userId, 'Ejecución del servicio modificada', transaction);
      await synchronizeTeamCompletion(item, previousStatus, transaction);
      if (previousStatus !== itemUpdate.estadoOperativo) {
        await recordItemProgressEvent(
          {
            workOrderId: id,
            workOrderItemId: item.id,
            itemDescripcion: item.descripcion,
            fromStatus: previousStatus,
            toStatus: itemUpdate.estadoOperativo,
            performedByUserId: userId,
            assignedUserId: item.assignedUserId,
            horasEstimadas:
              item.horasHombreEstimadas === null
                ? null
                : toNumber(item.horasHombreEstimadas) * toNumber(item.cantidad),
            horasReales:
              item.horasHombreReales === null ? null : toNumber(item.horasHombreReales),
            source: itemUpdate.estadoOperativo === 'completado' ? 'check' : 'reverso',
          },
          transaction,
        );
      }
    }

    if (itemUpdates.length > 0) {
      await syncMirrorQuotationFromWorkOrder(id, transaction, true);
    }

    if (data.reporte) {
      const reportItems = await WorkOrderItem.findAll({
        where: { workOrderId: id },
        order: [['id', 'ASC']],
        transaction,
      });
      const horasCerradas = reportItems.reduce(
        (sum, item) =>
          sum + (item.horasHombreReales === null ? 0 : toNumber(item.horasHombreReales)),
        0,
      );
      await WorkOrderProgressReport.create(
        {
          workOrderId: id,
          mechanicId: userId,
          porcentaje: data.reporte.porcentaje,
          comentario: data.reporte.comentario,
          bloqueos: data.reporte.bloqueos ?? null,
          horasCerradas: Math.round(horasCerradas * 100) / 100,
          itemsSnapshot: reportItems.map((item) => ({
            id: item.id,
            descripcion: item.descripcion,
            estadoOperativo: item.estadoOperativo,
            cantidad: toNumber(item.cantidad),
            horasEstimadas:
              item.horasHombreEstimadas === null ? null : toNumber(item.horasHombreEstimadas),
            horasReales: item.horasHombreReales === null ? null : toNumber(item.horasHombreReales),
            assignedUserId: item.assignedUserId,
          })),
        },
        { transaction },
      );
    }

    if (completedChanged || data.reporte) await enqueueWorkOrderProgress(id, userId, transaction, `progress:${id}:${randomUUID()}`, data.reporte?.porcentaje);
    await recordWorkOrderEvent(
      id,
      userId,
      'reporte_avance',
      data.reporte
        ? `Avance reportado: ${data.reporte.porcentaje}%`
        : 'Checklist de trabajos actualizado',
      {
        porcentaje: data.reporte?.porcentaje ?? null,
        itemIds: itemUpdates.map((item) => item.id),
      },
      transaction,
    );
  });

  return getWorkOrderById(id, userId);
};

export const createWorkOrderRequest = async (
  id: number,
  data: CreateWorkOrderRequestInput,
  userId: number,
): Promise<WorkOrderPublic> => {
  await withWorkshopTransaction(async (transaction) => {
    const workOrder = await WorkOrder.findByPk(id, {
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (!workOrder) {
      throw ApiError.notFound('Orden de trabajo no encontrada');
    }
    const actorRole = await assertExecutionAccess(workOrder, userId, transaction);
    if (workOrder.estado === 'entregada' || workOrder.estado === 'cancelada') {
      throw ApiError.badRequest('No se pueden crear solicitudes en una orden cerrada');
    }

    let catalogItemId: number | null = null;
    let workOrderItemId: number | null = null;
    let sourceWorkOrderItemId: number | null = null;
    let cantidad: number | null = null;
    let precioSugerido: number | null = null;
    let description: string;

    if (data.tipo === 'repuesto') {
      const services = await WorkOrderItem.findAll({
        where: { workOrderId: id, tipoLinea: { [Op.ne]: 'parte' } }, transaction,
      });
      const available = services.filter(item => !['completado', 'omitido'].includes(item.estadoOperativo));
      const source = data.sourceWorkOrderItemId === undefined
        ? (available.length === 1 ? available[0] : undefined)
        : available.find(item => item.id === data.sourceWorkOrderItemId);
      if (!source && (data.sourceWorkOrderItemId !== undefined || services.length)) {
        throw ApiError.badRequest('Selecciona el trabajo pendiente de esta OT que necesita el repuesto.');
      }
      if (source && actorRole === 'mecanico' && !await isAssignedToItem(source, workOrder, userId, transaction)) {
        throw ApiError.forbidden('Solo puedes solicitar repuestos para tus trabajos asignados.');
      }
      sourceWorkOrderItemId = source?.id ?? null;
      const catalogItem = await CatalogItem.findByPk(data.catalogItemId, { transaction });
      if (!catalogItem || catalogItem.tipo !== 'parte') {
        throw ApiError.badRequest('El repuesto solicitado no existe o no maneja inventario');
      }
      catalogItemId = catalogItem.id;
      cantidad = data.cantidad;
      description = `Solicitud de ${data.cantidad} unidad(es) de ${catalogItem.nombre}`;
    } else {
      const item = await WorkOrderItem.findOne({
        where: { id: data.workOrderItemId, workOrderId: id },
        transaction,
      });
      if (!item) {
        throw ApiError.badRequest('El servicio indicado no pertenece a esta orden');
      }
      if (item.tipoLinea === 'parte') {
        throw ApiError.badRequest('Solo se pueden sugerir aumentos para servicios');
      }
      if (actorRole === 'mecanico' && !(await isAssignedToItem(item, workOrder, userId, transaction))) {
        throw ApiError.forbidden('Solo puedes sugerir precios para tus servicios asignados');
      }
      if (data.precioSugerido <= toNumber(item.precioUnitario)) {
        throw ApiError.badRequest('El precio sugerido debe ser mayor al precio actual');
      }
      workOrderItemId = item.id;
      precioSugerido = data.precioSugerido;
      description = `Sugerencia de aumento para ${item.descripcion}`;
    }

    const createdRequest = await WorkOrderRequest.create(
      {
        workOrderId: id,
        workOrderItemId,
        sourceWorkOrderItemId,
        catalogItemId,
        requestedBy: userId,
        tipo: data.tipo,
        estado: 'pendiente',
        motivo: data.motivo,
        cantidad,
        precioSugerido,
        precioAprobado: null,
        reviewedBy: null,
        reviewNote: null,
        reviewedAt: null,
      },
      { transaction },
    );
    await recordWorkOrderEvent(
      id,
      userId,
      'solicitud_creada',
      description,
      { tipo: data.tipo, catalogItemId, workOrderItemId, sourceWorkOrderItemId, cantidad, precioSugerido },
      transaction,
    );

    const requester = await User.findByPk(userId, {
      attributes: ['nombre'],
      transaction,
    });
    const codigo = workOrder.codigo;
    await notifyByType(
      'solicitud_creada',
      {
        titulo:
          data.tipo === 'repuesto'
            ? `Repuesto solicitado en ${codigo}`
            : `Aumento de precio propuesto en ${codigo}`,
        mensaje: `${requester?.nombre ?? 'Un mecánico'} pide aprobación: ${data.motivo}`,
        href: `/work-orders/${id}`,
        workOrderId: id,
        actorId: userId,
        dedupeKey: `request:${createdRequest.id}`,
      },
      { transaction, excludeUserId: userId },
    );
  });

  return getWorkOrderById(id, userId);
};

const recalculateMirrorQuotation = async (
  quotation: Quotation,
  transaction: Transaction,
): Promise<void> => {
  const items = await QuotationItem.findAll({
    where: { quotationId: quotation.id },
    transaction,
  });
  const pricing = priceQuotation(items, quotation);
  const { total } = pricing;
  for (let index = 0; index < items.length; index += 1) {
    await items[index].update({ subtotal: pricing.lines[index].subtotal }, { transaction });
  }
  const paid = toNumber(quotation.pagado);
  if (getQuotationGrossTotal(total) < paid) throw ApiError.badRequest('El nuevo total no puede ser inferior al monto ya pagado');
  const estadoPago = await getMirrorQuotationPaymentStatus(quotation, total, transaction);
  await quotation.update({ subtotal: pricing.subtotal, total, estadoPago }, { transaction });
};

export const reviewWorkOrderRequest = async (
  id: number,
  requestId: number,
  data: ReviewWorkOrderRequestInput,
  userId: number,
): Promise<WorkOrderPublic> => {
  await withWorkshopTransaction(async (transaction) => {
    await assertSupervisor(userId, transaction);
    const reviewedOrder = await WorkOrder.findByPk(id, {
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (!reviewedOrder) {
      throw ApiError.notFound('Orden de trabajo no encontrada');
    }
    const request = await WorkOrderRequest.findOne({
      where: { id: requestId, workOrderId: id },
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (!request) {
      throw ApiError.notFound('Solicitud de taller no encontrada');
    }
    if (request.estado !== 'pendiente') {
      throw ApiError.badRequest('Esta solicitud ya fue revisada');
    }

    const codigo = reviewedOrder.codigo;

    let approvedPrice: number | null = null;
    let forwardedPrice = false;
    let approvedWorkOrderItemId = request.workOrderItemId;
    if (data.decision === 'aprobar') {
      if (reviewedOrder.estado === 'entregada' || reviewedOrder.estado === 'cancelada') {
        throw ApiError.badRequest('No se pueden aprobar solicitudes en una orden cerrada');
      }
      const quotation = await Quotation.findOne({
        where: { workOrderId: id },
        transaction,
        lock: Transaction.LOCK.UPDATE,
      });

      if (request.tipo === 'repuesto') {
        if (request.catalogItemId === null || request.cantidad === null) {
          throw ApiError.badRequest('La solicitud de repuesto está incompleta');
        }
        const catalogItem = await CatalogItem.findByPk(request.catalogItemId, { transaction });
        if (!catalogItem || catalogItem.tipo !== 'parte') {
          throw ApiError.badRequest('El repuesto solicitado ya no está disponible');
        }
        if (request.sourceWorkOrderItemId != null) {
          const source = await WorkOrderItem.findOne({
            where: { id: request.sourceWorkOrderItemId, workOrderId: id }, transaction, lock: Transaction.LOCK.UPDATE,
          });
          if (!source || source.tipoLinea === 'parte' || ['completado', 'omitido'].includes(source.estadoOperativo)) {
            throw ApiError.badRequest('El trabajo ya no está pendiente. Revisa la solicitud antes de aprobarla.');
          }
          await closeWorkOrderTimers(id, transaction, source.id);
        }
        approvedPrice = data.precioAprobado ?? toNumber(catalogItem.precio);
        const quantity = toNumber(request.cantidad);
        await revokeFinalQuality(id, userId, 'Repuesto adicional aprobado por el jefe de taller', transaction);
        const createdItem = await WorkOrderItem.create(
          {
            workOrderId: id,
             catalogItemId: catalogItem.id,
             ...normalizeDivisionMetadata({}, catalogItem),
             descripcion: catalogItem.nombre,
             tipoLinea: catalogItem.tipo,
             unidadMedida: catalogItem.unidadMedida,
             cantidad: quantity,
            precioUnitario: approvedPrice,
            subtotal: quantity * approvedPrice,
            estadoOperativo: 'pendiente',
            notasOperativas: `Agregado por solicitud #${request.id}`,
            stockConsumido: false,
            stockConsumidoCantidad: 0,
            stockConsumidoAt: null,
          },
          { transaction },
        );
        approvedWorkOrderItemId = createdItem.id;
        if (quotation) {
          await QuotationItem.create(
            {
              quotationId: quotation.id,
              workOrderItemId: createdItem.id,
              catalogItemId: catalogItem.id,
              division: createdItem.division,
              subtipo: createdItem.subtipo,
              descripcion: catalogItem.nombre,
              tipoLinea: catalogItem.tipo,
              unidadMedida: catalogItem.unidadMedida,
              cantidad: quantity,
              precioUnitario: approvedPrice,
              subtotal: quantity * approvedPrice,
              estadoOperativo: 'pendiente',
              notasOperativas: `Agregado por solicitud de taller #${request.id}`,
            },
            { transaction },
          );
          await recalculateMirrorQuotation(quotation, transaction);
        }
      } else {
        if (request.workOrderItemId === null || request.precioSugerido === null) throw ApiError.badRequest('La solicitud de aumento está incompleta');
        const actor = await getPriceActor(userId, transaction);
        const suggestion = await createPriceSuggestionInTransaction(reviewedOrder, {
          workOrderItemId: request.workOrderItemId,
          precioSugerido: data.precioAprobado ?? toNumber(request.precioSugerido),
          alcance: 'ot', motivo: request.motivo,
        }, actor, transaction, request.id, ['admin', 'desarrollador'].includes(actor.role!.nombre));
        forwardedPrice = suggestion.estado === 'pendiente';
        approvedPrice = forwardedPrice ? null : Number(suggestion.precioSugerido);
      }
    }
    await request.update(
      {
        estado: data.decision === 'aprobar' ? 'aprobada' : 'rechazada',
        workOrderItemId: approvedWorkOrderItemId,
        precioAprobado: approvedPrice,
        reviewedBy: userId,
        reviewNote: forwardedPrice ? `Validada por el jefe; pendiente de aprobación administrativa.${data.comentario ? ` ${data.comentario}` : ''}` : data.comentario ?? null,
        reviewedAt: new Date(),
      },
      { transaction },
    );
    await recordWorkOrderEvent(
      id,
      userId,
      'solicitud_revisada',
      `Solicitud #${request.id} ${data.decision === 'aprobar' ? 'aprobada' : 'rechazada'}`,
      { requestId: request.id, decision: data.decision, approvedPrice },
      transaction,
    );

    const reviewer = await User.findByPk(userId, { attributes: ['nombre'], transaction });
    const approved = data.decision === 'aprobar';
    // La decisión es sobre la solicitud de un mecánico concreto: se le avisa
    // solo a él. Por roles le llegaba a todos los mecánicos del taller, que
    // además leían "aprobó tu solicitud" sin que la solicitud fuera suya.
    const requesterId = request.requestedBy;

    if (approved) {
      await notifyUsers(
        [requesterId],
        {
          tipo: 'solicitud_aprobada',
          titulo: `${forwardedPrice ? 'Precio pendiente de administración' : 'Solicitud aprobada'} en ${codigo}`,
          mensaje: forwardedPrice ? 'El jefe validó la variación y la envió a administración. El precio no cambia hasta su aprobación.' : `${reviewer?.nombre ?? 'El jefe de taller'} aprobó tu solicitud.${request.tipo === 'aumento_precio' && approvedPrice !== null ? ` Precio aprobado: ${formatClpAmount(approvedPrice)}.` : ''}`,
          href: `/work-orders/${id}`,
          workOrderId: id,
          actorId: userId,
          dedupeKey: `request-review:${request.id}:approved`,
        },
        transaction,
      );
    } else {
      await notifyUsers(
        [requesterId],
        {
          tipo: 'solicitud_rechazada',
          titulo: `Solicitud rechazada en ${codigo}`,
          mensaje: `${reviewer?.nombre ?? 'El jefe de taller'} rechazó tu solicitud.${data.comentario ? ` Motivo: ${data.comentario}` : ''}`,
          href: `/work-orders/${id}`,
          workOrderId: id,
          actorId: userId,
          dedupeKey: `request-review:${request.id}:rejected`,
        },
        transaction,
      );
    }

    if (approved && request.tipo === 'repuesto') {
      await notifyByType(
        'repuesto_por_entregar',
        {
          titulo: `Repuesto aprobado para ${codigo}`,
          mensaje: `${reviewer?.nombre ?? 'El jefe de taller'} aprobó el repuesto. Coordina la entrega en bodega.`,
          href: `/warehouses?tab=requests&ot=${encodeURIComponent(codigo)}`,
          workOrderId: id,
          actorId: userId,
          dedupeKey: `request-delivery:${request.id}`,
        },
        { transaction, excludeUserId: userId },
      );
    }
  });

  return getWorkOrderById(id, userId);
};

export const deleteWorkOrder = async (id: number, userId: number): Promise<void> => {
  await withWorkshopTransaction(async (transaction) => {
    await assertSupervisor(userId, transaction);
    const workOrder = await WorkOrder.findByPk(id, {
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (!workOrder) {
      throw ApiError.notFound('Orden de trabajo no encontrada');
    }

    if (workOrder.estado !== 'cancelada') {
      throw ApiError.badRequest('No se puede eliminar una orden activa');
    }

    await recordWorkOrderEvent(
      workOrder.id,
      userId,
      'eliminacion',
      'Orden de trabajo eliminada de los listados activos',
      { estado: workOrder.estado },
      transaction,
    );
    await workOrder.destroy({ transaction });
  });
};

export { updateWorkOrderDpStage, reviewWorkOrderDpQuality, updateWorkOrderAccCustody, addWorkOrderItem } from './work-order-division-actions.js';
