import { Op } from 'sequelize';

import { notifyUsers } from './notification.service.js';
import { WorkOrder } from '../models/WorkOrder.js';
import { WorkOrderDpStage } from '../models/WorkOrderDpStage.js';
import { WorkOrderItem } from '../models/WorkOrderItem.js';
import { WorkOrderItemAssignment } from '../models/WorkOrderItemAssignment.js';
import { WorkOrderRequest } from '../models/WorkOrderRequest.js';
import { ApiError } from '../utils/ApiError.js';

import type { Transaction } from 'sequelize';

export type PendingPart = import('@unithor/shared').PendingWorkOrderPart;

export type PartState = { dispatch: boolean; byTask: Map<number, PendingPart[]> };

// The OT's persisted lifecycle is independent of the parts queue. In particular,
// dispatch ends the warehouse action, but only receipt frees the requesting task.
export async function pendingOrderParts(orderIds?: number[], transaction?: Transaction) {
  const result = new Map<number, PartState>();
  if (orderIds?.length === 0) return result;
  const requests = await WorkOrderRequest.findAll({
    attributes: ['workOrderId', 'sourceWorkOrderItemId', 'estado'],
    where: {
      tipo: 'repuesto', estado: { [Op.in]: ['aprobada', 'entregada'] },
      ...(orderIds ? { workOrderId: { [Op.in]: orderIds } } : {}),
    },
    include: [
      { model: WorkOrder, as: 'workOrder', required: true, attributes: [],
        where: { estado: { [Op.in]: ['en_progreso', 'esperando_repuesto'] } } },
      { model: WorkOrderItem, as: 'workOrderItem', required: true,
        attributes: ['id', 'descripcion', 'entregadoBodega', 'stockConsumido'],
        where: { recibidoTaller: false, estadoOperativo: { [Op.notIn]: ['omitido', 'completado'] } } },
    ],
    transaction,
  });
  for (const request of requests) {
    const item = request.workOrderItem;
    if (!item) continue;
    const state = result.get(request.workOrderId) ?? { dispatch: false, byTask: new Map<number, PendingPart[]>() };
    const part = { id: item.id, descripcion: item.descripcion, entregadoBodega: item.entregadoBodega };
    if (request.estado === 'aprobada' && !item.entregadoBodega && !item.stockConsumido) state.dispatch = true;
    if (request.sourceWorkOrderItemId != null) {
      const parts = state.byTask.get(request.sourceWorkOrderItemId) ?? [];
      parts.push(part);
      state.byTask.set(request.sourceWorkOrderItemId, parts);
    }
    result.set(request.workOrderId, state);
  }
  return result;
}

export function requestSource(request: WorkOrderRequest, items?: WorkOrderItem[]) {
  const source = items?.find(item => item.id === request.sourceWorkOrderItemId);
  return {
    sourceWorkOrderItemId: request.sourceWorkOrderItemId ?? null,
    sourceWorkOrderItem: source ? { id: source.id, descripcion: source.descripcion } : null,
  };
}

export async function assertPartsReceived(item: WorkOrderItem, transaction: Transaction) {
  const pending = await WorkOrderRequest.findOne({
    attributes: ['id'],
    where: {
      workOrderId: item.workOrderId, tipo: 'repuesto', estado: { [Op.in]: ['aprobada', 'entregada'] },
      [Op.or]: [{ sourceWorkOrderItemId: item.id }, { workOrderItemId: item.id }],
    },
    include: [{ model: WorkOrderItem, as: 'workOrderItem', required: true,
      attributes: ['id', 'descripcion', 'entregadoBodega'],
      where: { recibidoTaller: false, estadoOperativo: { [Op.notIn]: ['omitido', 'completado'] } } }],
    transaction,
  });
  const part = pending?.workOrderItem;
  if (part) throw ApiError.badRequest(part.entregadoBodega
    ? `Falta confirmar la recepción de "${part.descripcion}" para continuar.`
    : `Bodega debe entregar el repuesto "${part.descripcion}" antes de continuar.`);
}

export async function notifyPartReady(request: WorkOrderRequest, userId: number, transaction: Transaction) {
  const order = await WorkOrder.findByPk(request.workOrderId, { attributes: ['id', 'codigo', 'assignedMechanicId'], transaction });
  if (!order || !request.workOrderItemId) return;
  const sourceId = request.sourceWorkOrderItemId;
  const items = await WorkOrderItem.findAll({
    where: { workOrderId: order.id, ...(sourceId ? { id: sourceId } : { tipoLinea: { [Op.ne]: 'parte' } }) },
    attributes: ['id', 'assignedUserId', 'teamManaged', 'division'], transaction,
  });
  const recipients = new Set<number | null>();
  const armadores = await WorkOrderDpStage.findAll({
    attributes: ['assignedUserId'], transaction,
    where: { workOrderId: order.id, ...(sourceId ? { workOrderItemId: sourceId } : {}),
      stageKey: { [Op.in]: ['armador_desarme', 'armador_montaje'] } },
  });
  if (armadores.length) {
    for (const stage of armadores) recipients.add(stage.assignedUserId);
  } else {
    const team = await WorkOrderItemAssignment.findAll({
      where: { workOrderItemId: { [Op.in]: items.map(item => item.id) }, active: true }, attributes: ['userId'], transaction,
    });
    for (const row of team) recipients.add(row.userId);
    for (const item of items) if (!item.teamManaged) recipients.add(item.assignedUserId ?? order.assignedMechanicId);
    if (!items.length) recipients.add(order.assignedMechanicId);
  }
  const part = await WorkOrderItem.findByPk(request.workOrderItemId, { attributes: ['descripcion'], transaction });
  await notifyUsers([...recipients], {
    tipo: 'repuesto_entregado', titulo: `Repuesto por recibir en ${order.codigo}`,
    mensaje: `Bodega entregó ${part?.descripcion ?? 'el repuesto'}. Confirma la recepción en la OT.`,
    href: `/work-orders?manage=${order.id}`, workOrderId: order.id, actorId: userId,
    dedupeKey: `part-receipt:${request.id}`,
  }, transaction);
}
