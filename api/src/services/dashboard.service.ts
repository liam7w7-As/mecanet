import {
  FLEET_EXPIRY_WARNING_DAYS,
  getFleetExpiryInfo,
  getQuotationGrossTotal,
  QUOTATION_TAX_RATE,
  toFleetDateOnly,
} from '@unithor/shared';
import { Op, col, fn, literal, where as sequelizeWhere } from 'sequelize';

import { hasPermission } from './permission.service.js';
import { getSalesScope, quotationWhere, workOrderWhere } from './sales-access.service.js';
import { getWarehouseScope, warehouseCatalogItemIds } from './warehouse-access.service.js';
import { pendingOrderParts } from './work-order-parts.js';
import { getAssignedOrderIds } from './work-order-team-access.js';
import { CatalogItem } from '../models/CatalogItem.js';
import { Client } from '../models/Client.js';
import { FleetDocument } from '../models/FleetDocument.js';
import { FleetVehicle } from '../models/FleetVehicle.js';
import { Payment } from '../models/Payment.js';
import { Quotation } from '../models/Quotation.js';
import { Role } from '../models/Role.js';
import { User } from '../models/User.js';
import { Vehicle } from '../models/Vehicle.js';
import { WorkOrder } from '../models/WorkOrder.js';
import { WorkOrderItem } from '../models/WorkOrderItem.js';
import { WorkOrderPriceSuggestion } from '../models/WorkOrderPriceSuggestion.js';
import { WorkOrderRequest } from '../models/WorkOrderRequest.js';

import type {
  DashboardSummary,
  OperationalTask,
  QuotationStatus,
  Role as RoleName,
} from '@unithor/shared';
import type { InferAttributes, WhereOptions } from 'sequelize';

const pendingQuotationStatuses: QuotationStatus[] = ['por_pagar', 'parcial', 'por_verificar'];

const toIsoString = (value: Date | null): string | null => value?.toISOString() ?? null;

const addDays = (date: Date, days: number): Date => {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
};

const taskPriorityOrder: Record<OperationalTask['priority'], number> = {
  high: 0,
  medium: 1,
  normal: 2,
};

export const getDashboardSummary = async (userId: number): Promise<DashboardSummary> => {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const pendingQuotationWhere = {
    estadoPago: { [Op.in]: pendingQuotationStatuses },
  };
  const user = await User.findByPk(userId, {
    attributes: ['id'],
    include: [{ model: Role, as: 'role', attributes: ['nombre'] }],
  });
  const role: RoleName = user?.role?.nombre ?? 'mecanico';
  const warehouseScope = await getWarehouseScope(userId);
  // Warehouse IDs come exclusively from the authenticated user's assignments.
  const warehouseIds = warehouseScope?.filter((id) => Number.isSafeInteger(id) && id > 0).join(',') || 'NULL';
  const scopedItemIds = warehouseCatalogItemIds(warehouseScope ?? []);
  const stock = warehouseScope === null ? col('CatalogItem.stock') : literal(
    `(SELECT COALESCE(SUM(scoped_balance.cantidad), 0) FROM stock_balances AS scoped_balance WHERE scoped_balance.catalog_item_id = \`CatalogItem\`.\`id\` AND scoped_balance.warehouse_id IN (${warehouseIds}))`,
  );
  // Filter and order by the same accessible stock that is returned in the DTO.
  const criticalStockWhere: WhereOptions<InferAttributes<CatalogItem>> = {
    tipo: 'parte',
    ...(warehouseScope === null ? {} : { id: { [Op.in]: scopedItemIds } }),
    [Op.or]: [
      { stockMinimo: { [Op.gt]: 0 }, [Op.and]: [sequelizeWhere(stock, { [Op.lte]: col('CatalogItem.stock_minimo') })] },
      { stockMinimo: 0, [Op.and]: [sequelizeWhere(stock, { [Op.between]: [0, 5] })] },
    ],
  };
  const warehouseRequestScope: WhereOptions<InferAttributes<WorkOrderRequest>> = warehouseScope === null ? {} : {
    catalogItemId: { [Op.in]: scopedItemIds },
    [Op.or]: [{ deliveredWarehouseId: null }, { deliveredWarehouseId: { [Op.in]: warehouseScope } }],
  };
  const salesScope = role === 'vendedor' ? await getSalesScope(userId) : undefined;
  const quotationScope = quotationWhere(salesScope) ?? {};
  Object.assign(pendingQuotationWhere, quotationScope);
  const isMechanic = role === 'mecanico';
  const isAdministrator = role === 'desarrollador' || role === 'admin';
  const canReviewWorkshop = isAdministrator || role === 'jefe';
  const canDeliverWarehouse = (isAdministrator || role === 'bodeguero') && await hasPermission(userId, 'almacen', 'read');
  const canVerifyPayments = isAdministrator || role === 'finanzas';
  const canFollowQuotations = isAdministrator || role === 'vendedor';
  const shouldWatchStock = isAdministrator || role === 'jefe' || role === 'bodeguero';
  const canReadFleet = await hasPermission(userId, 'flota', 'read');
  const workOrderScope = isMechanic
    ? { id: { [Op.in]: await getAssignedOrderIds(userId) } }
    : workOrderWhere(salesScope);

  const waiting = await pendingOrderParts();
  const fleetWarningLimit = toFleetDateOnly(
    addDays(now, FLEET_EXPIRY_WARNING_DAYS),
  );

  const [
    activeWorkOrders,
    waitingForParts,
    pendingQuotations,
    pendingQuotationTotal,
    pendingQuotationPaid,
    monthlyRevenue,
    lowStockCount,
    quotationsWithoutWorkOrder,
    recentWorkOrders,
    lowStockItems,
    unlinkedQuotations,
    pendingApprovalResult,
    warehouseDeliveryResult,
    assignedWorkOrderResult,
    paymentVerificationResult,
    quotationFollowUpResult,
    fleetDocumentResult,
    priceSuggestionResult,
  ] = await Promise.all([
    WorkOrder.count({
      where: { ...workOrderScope, estado: { [Op.in]: ['en_progreso', 'esperando_repuesto'] } },
    }),
    WorkOrder.count({ where: { [Op.and]: [workOrderScope, { [Op.or]: [
      { estado: 'esperando_repuesto' }, { id: { [Op.in]: [...waiting.keys()] } },
    ] }] } }),
    isMechanic ? Promise.resolve(0) : Quotation.count({ where: pendingQuotationWhere }),
    isMechanic ? Promise.resolve(0) : Quotation.findOne({
      // Round IVA per quotation, matching the PDF without loading every row.
      attributes: [[fn('SUM', literal(`\`Quotation\`.\`total\` + ROUND(\`Quotation\`.\`total\` * ${QUOTATION_TAX_RATE}, 0)`)), 'total']],
      where: pendingQuotationWhere,
      raw: true,
    }).then((row) => Number(row?.total ?? 0)),
    isMechanic ? Promise.resolve(0) : Quotation.sum('pagado', { where: pendingQuotationWhere }),
    isMechanic ? Promise.resolve(0) : Payment.sum('monto', {
      where: { estado: 'confirmado', fecha: { [Op.gte]: monthStart } },
      ...(role === 'vendedor' ? { include: [{ model: Quotation, attributes: [], required: true, where: quotationScope }] } : {}),
    }),
    CatalogItem.count({ where: criticalStockWhere }),
    isMechanic ? Promise.resolve(0) : Quotation.count({ where: { ...quotationScope, workOrderId: null } }),
    WorkOrder.findAll({
      where: workOrderScope,
      attributes: ['id', 'codigo', 'estado', 'fechaIngreso', 'updatedAt'],
      include: [
        { model: Client, as: 'client', attributes: ['id', 'nombre'] },
        { model: Vehicle, as: 'vehicle', attributes: ['id', 'patente'] },
      ],
      order: [['updatedAt', 'DESC']],
      limit: 5,
    }),
    CatalogItem.findAll({
      where: criticalStockWhere,
      attributes: ['id', 'codigo', 'nombre', [stock, 'stock'], 'stockMinimo', 'updatedAt'],
      order: [
        [stock, 'ASC'],
        ['nombre', 'ASC'],
      ],
      limit: 5,
    }),
    isMechanic ? Promise.resolve([]) : Quotation.findAll({
      where: { ...quotationScope, workOrderId: null },
      attributes: ['id', 'codigo', 'total', 'estadoPago'],
      include: [{ model: Client, attributes: ['id', 'nombre'] }],
      order: [['updatedAt', 'DESC']],
      limit: 5,
    }),
    canReviewWorkshop
      ? WorkOrderRequest.findAndCountAll({
          where: { ...warehouseRequestScope, estado: 'pendiente' },
          include: [
            {
              model: WorkOrder,
              attributes: ['id', 'codigo'],
              include: [
                { model: Client, as: 'client', attributes: ['id', 'nombre'] },
                { model: Vehicle, as: 'vehicle', attributes: ['id', 'patente'] },
              ],
            },
            { model: CatalogItem, attributes: ['id', 'codigo', 'nombre'] },
          ],
          distinct: true,
          order: [['createdAt', 'ASC']],
          limit: 5,
        })
      : Promise.resolve({ count: 0, rows: [] as WorkOrderRequest[] }),
    canDeliverWarehouse
      ? WorkOrderRequest.findAndCountAll({
          where: {
            workOrderId: { [Op.in]: [...waiting].filter(([, value]) => value.dispatch).map(([id]) => id) },
            tipo: 'repuesto', estado: 'aprobada',
          },
          include: [
            {
              model: WorkOrder,
              attributes: ['id', 'codigo'],
              include: [
                { model: Client, as: 'client', attributes: ['id', 'nombre'] },
                { model: Vehicle, as: 'vehicle', attributes: ['id', 'patente'] },
              ],
            },
            { model: CatalogItem, attributes: ['id', 'codigo', 'nombre'] },
          ],
          distinct: true,
          order: [['reviewedAt', 'ASC'], ['id', 'ASC']],
          limit: 5,
        })
      : Promise.resolve({ count: 0, rows: [] as WorkOrderRequest[] }),
    isMechanic
      ? WorkOrder.findAndCountAll({
          where: {
            ...workOrderScope,
            estado: { [Op.in]: ['en_progreso', 'esperando_repuesto', 'finalizada'] },
          },
          attributes: ['id', 'codigo', 'estado', 'createdAt', 'updatedAt'],
          include: [
            { model: Client, as: 'client', attributes: ['id', 'nombre'] },
            { model: Vehicle, as: 'vehicle', attributes: ['id', 'patente'] },
          ],
          distinct: true,
          order: [['updatedAt', 'DESC']],
          limit: 5,
        })
      : Promise.resolve({ count: 0, rows: [] as WorkOrder[] }),
    canVerifyPayments
      ? Payment.findAndCountAll({
          where: { estado: 'por_verificar' },
          attributes: ['id', 'monto', 'metodo', 'fecha', 'createdAt'],
          include: [{ model: Quotation, attributes: ['id', 'codigo'] }],
          distinct: true,
          order: [['fecha', 'ASC']],
          limit: 5,
        })
      : Promise.resolve({ count: 0, rows: [] as Payment[] }),
    canFollowQuotations
      ? Quotation.findAndCountAll({
          where: {
            workOrderId: null,
            ...quotationScope,
          },
          attributes: ['id', 'codigo', 'total', 'createdAt'],
          include: [
            { model: Client, attributes: ['id', 'nombre'] },
            { model: Vehicle, attributes: ['id', 'patente'] },
          ],
          distinct: true,
          order: [['updatedAt', 'DESC']],
          limit: 5,
        })
      : Promise.resolve({ count: 0, rows: [] as Quotation[] }),
    canReadFleet
      ? FleetDocument.findAndCountAll({
          where: {
            fechaVencimiento: { [Op.ne]: null, [Op.lte]: fleetWarningLimit },
          },
          attributes: ['id', 'fleetVehicleId', 'nombre', 'fechaVencimiento', 'updatedAt'],
          include: [
            {
              model: FleetVehicle,
              attributes: ['id', 'patente', 'codigoInterno'],
              required: true,
            },
          ],
          distinct: true,
          order: [['fechaVencimiento', 'ASC']],
          limit: 5,
        })
      : Promise.resolve({ count: 0, rows: [] as FleetDocument[] }),
    isAdministrator
      ? WorkOrderPriceSuggestion.findAndCountAll({
          where: { estado: 'pendiente' },
          attributes: ['id', 'workOrderId', 'createdAt'],
          include: [
            { model: WorkOrder, attributes: ['id', 'codigo'], required: true, where: { estado: { [Op.notIn]: ['entregada', 'cancelada'] } } },
            { model: WorkOrderItem, attributes: ['id', 'descripcion'] },
          ],
          distinct: true,
          order: [['createdAt', 'ASC']],
          limit: 5,
        })
      : Promise.resolve({ count: 0, rows: [] as WorkOrderPriceSuggestion[] }),
  ]);

  const operationalTasks: OperationalTask[] = [
    ...priceSuggestionResult.rows.map((suggestion): OperationalTask => ({
      id: `price-${suggestion.id}`,
      type: 'work_order_approval',
      title: 'Revisar propuesta de precio',
      description: `${suggestion.workOrder?.codigo ?? 'OT'} · ${suggestion.item?.descripcion ?? 'Servicio'}`,
      href: `/work-orders?manage=${suggestion.workOrderId}&manageView=prices`,
      createdAt: suggestion.createdAt.toISOString(),
      priority: 'high',
    })),
    ...pendingApprovalResult.rows.map((request): OperationalTask => ({
      id: `approval-${request.id}`,
      type: 'work_order_approval',
      title: request.tipo === 'repuesto' ? 'Aprobar solicitud de repuesto' : 'Revisar aumento de precio',
      description: `${request.workOrder?.codigo ?? 'OT'} · ${request.catalogItem?.nombre ?? request.workOrder?.vehicle?.patente ?? request.motivo}`,
      href: `/work-orders/${request.workOrderId}`,
      createdAt: request.createdAt.toISOString(),
      priority: 'high',
    })),
    ...warehouseDeliveryResult.rows.map((request): OperationalTask => ({
      id: `warehouse-${request.id}`,
      type: 'warehouse_delivery',
      title: 'Entregar repuesto aprobado',
      description: `${request.workOrder?.codigo ?? 'OT'} · ${request.catalogItem?.nombre ?? request.motivo}`,
      href: request.workOrder ? '/warehouses?tab=requests&ot=' + encodeURIComponent(request.workOrder.codigo) : '/warehouses?tab=requests',
      createdAt: (request.reviewedAt ?? request.createdAt).toISOString(),
      priority: 'high',
    })),
    ...assignedWorkOrderResult.rows.map((workOrder): OperationalTask => ({
      id: `work-order-${workOrder.id}`,
      type: 'assigned_work_order',
      title: `${workOrder.codigo} asignada`,
      description: `${workOrder.vehicle?.patente ?? 'Sin patente'} · ${workOrder.client?.nombre ?? 'Sin cliente'}`,
      href: `/work-orders/${workOrder.id}`,
      createdAt: workOrder.updatedAt.toISOString(),
      priority: workOrder.estado === 'esperando_repuesto' || waiting.has(workOrder.id) ? 'medium' : 'normal',
    })),
    ...paymentVerificationResult.rows.map((payment): OperationalTask => ({
      id: `payment-${payment.id}`,
      type: 'payment_verification',
      title: `Verificar abono de $${Number(payment.monto).toLocaleString('es-CL')}`,
      description: `${payment.quotation?.codigo ?? 'Cotización'} · ${payment.metodo ?? 'Método no informado'}`,
      href: '/finance?tab=verifications',
      createdAt: payment.createdAt.toISOString(),
      priority: 'high',
    })),
    ...quotationFollowUpResult.rows.map((quotation): OperationalTask => ({
      id: `quotation-${quotation.id}`,
      type: 'quotation_follow_up',
      title: `${quotation.codigo} sin Orden de Trabajo`,
      description: `${quotation.client?.nombre ?? quotation.vehicle?.patente ?? 'Sin cliente'} · $${getQuotationGrossTotal(Number(quotation.total)).toLocaleString('es-CL')}`,
      href: `/quotations/${quotation.id}`,
      createdAt: quotation.createdAt.toISOString(),
      priority: 'medium',
    })),
    ...(shouldWatchStock
      ? lowStockItems.map((item): OperationalTask => ({
          id: `stock-${item.id}`,
          type: 'stock_alert',
          title: item.stock === 0 ? 'Repuesto sin stock' : 'Repuesto bajo mínimo',
          description: `${item.nombre} · ${Number(item.stock)} unidad(es)`,
          href: role === 'bodeguero' || isAdministrator ? '/warehouses' : '/catalog',
          createdAt: item.updatedAt.toISOString(),
          priority: item.stock === 0 ? 'high' : 'medium',
        }))
      : []),
    ...fleetDocumentResult.rows.map((document): OperationalTask => {
      const expiry = getFleetExpiryInfo(document.fechaVencimiento);
      const daysRemaining = expiry.daysRemaining ?? 0;
      const vehicleLabel = document.fleetVehicle?.patente ?? 'Flota';
      const timing =
        expiry.state === 'vencido'
          ? `Venció hace ${Math.abs(daysRemaining)} día(s)`
          : expiry.state === 'vence_hoy'
            ? 'Vence hoy'
            : `Vence en ${daysRemaining} día(s)`;

      return {
        id: `fleet-document-${document.id}`,
        type: 'fleet_document_expiring',
        title:
          expiry.state === 'vencido'
            ? `Documento vencido: ${document.nombre}`
            : expiry.state === 'vence_hoy'
              ? `Documento vence hoy: ${document.nombre}`
              : `Documento por vencer: ${document.nombre}`,
        description: `${vehicleLabel} · ${timing}`,
        href: `/vehicles?tab=flota&fleetVehicleId=${document.fleetVehicleId}`,
        createdAt: document.updatedAt.toISOString(),
        priority:
          expiry.state === 'vencido' ||
          expiry.state === 'vence_hoy' ||
          expiry.state === 'critico'
            ? 'high'
            : 'medium',
      };
    }),
  ].sort((left, right) => {
    const priorityDifference = taskPriorityOrder[left.priority] - taskPriorityOrder[right.priority];
    return priorityDifference || left.createdAt.localeCompare(right.createdAt);
  });

  const operationalCounts = {
    approvals: pendingApprovalResult.count + priceSuggestionResult.count,
    warehouseDeliveries: warehouseDeliveryResult.count,
    assignedWorkOrders: assignedWorkOrderResult.count,
    paymentVerifications: paymentVerificationResult.count,
    quotationFollowUps: quotationFollowUpResult.count,
    stockAlerts: shouldWatchStock ? lowStockCount : 0,
    fleetDocumentAlerts: canReadFleet ? fleetDocumentResult.count : 0,
  };

  return {
    metrics: {
      activeWorkOrders,
      waitingForParts,
      pendingQuotations,
      pendingBalance: Math.max(0, Number(pendingQuotationTotal ?? 0) - Number(pendingQuotationPaid ?? 0)),
      monthlyRevenue: Number(monthlyRevenue ?? 0),
      quotationsWithoutWorkOrder,
    },
    recentWorkOrders: recentWorkOrders.map((workOrder) => ({
      id: workOrder.id,
      codigo: workOrder.codigo,
      estado: workOrder.estado,
      fechaIngreso: toIsoString(workOrder.fechaIngreso),
      updatedAt: workOrder.updatedAt.toISOString(),
      client: workOrder.client
        ? { id: workOrder.client.id, nombre: workOrder.client.nombre }
        : null,
      vehicle: workOrder.vehicle
        ? { id: workOrder.vehicle.id, patente: workOrder.vehicle.patente }
        : null,
    })),
    lowStockCount,
    lowStockItems: lowStockItems.map((item) => ({
      id: item.id,
      codigo: item.codigo,
      nombre: item.nombre,
      stock: Number(item.stock),
      stockMinimo: Number(item.stockMinimo ?? 0),
    })),
    unlinkedQuotations: unlinkedQuotations.map((quotation) => ({
      id: quotation.id,
      codigo: quotation.codigo,
      total: getQuotationGrossTotal(Number(quotation.total)),
      estadoPago: quotation.estadoPago,
      client: quotation.client
        ? { id: quotation.client.id, nombre: quotation.client.nombre }
        : null,
    })),
    operationalInbox: {
      role,
      total: Object.values(operationalCounts).reduce((total, count) => total + count, 0),
      counts: operationalCounts,
      items: operationalTasks.slice(0, 10),
    },
  };
};
