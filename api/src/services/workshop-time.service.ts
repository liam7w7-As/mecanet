import { createHash } from 'node:crypto';

import {
  createWorkshopDailyEntrySchema,
  createWorkshopTimeRequestSchema,
  reviewWorkshopTimeRequestSchema,
  workshopTimeQuerySchema,
  workshopTimeEligibleQuerySchema,
} from '@unithor/shared';
import { col, Op, Transaction, UniqueConstraintError, where } from 'sequelize';

import { findAssignedDpStage, getDpStages, refreshDpItemStatus, setDpStageStatus } from './work-order-dp-state.js';
import { recordItemProgressEvent, roundHours, synchronizeTeamCompletion } from './work-order-labor-events.js';
import {
  getSessionMinutes,
  getSessionMinutesInRange,
  recalculateItemHours,
} from './work-order-labor-sessions.js';
import { assertPartsReceived, pendingOrderParts } from './work-order-parts.js';
import { invalidateItemQuality } from './work-order-quality-state.js';
import { getAssignedOrderIds, isAssignedToItem } from './work-order-team-access.js';
import { syncMirrorQuotationFromWorkOrder } from './work-order.service.js';
import { getWorkerShift, getWorkshopDayRange } from './workshop-personnel.service.js';
import { settleExpiredLaborSessions } from './workshop-shift-worker.service.js';
import { withWorkshopTransaction } from './workshop-transaction.js';
import { Role } from '../models/Role.js';
import { User } from '../models/User.js';
import { Vehicle } from '../models/Vehicle.js';
import { WorkOrder } from '../models/WorkOrder.js';
import { WorkOrderDpStage } from '../models/WorkOrderDpStage.js';
import { WorkOrderItem } from '../models/WorkOrderItem.js';
import { WorkOrderItemAssignment } from '../models/WorkOrderItemAssignment.js';
import { WorkOrderItemProgressEvent } from '../models/WorkOrderItemProgressEvent.js';
import { WorkOrderItemSession } from '../models/WorkOrderItemSession.js';
import { WorkshopTimeRequest } from '../models/WorkshopTimeRequest.js';
import { ApiError } from '../utils/ApiError.js';
import { exactIntervalMinutes } from '../utils/workshop-session-time.js';

import type {
  CreateWorkshopDailyEntryInput,
  CreateWorkshopTimeRequestInput,
  ReviewWorkshopTimeRequestInput,
  WorkshopTimeEligibleItem,
  WorkshopTimeEntry,
  WorkshopTimeJournal,
  WorkshopTimeQueryInput,
  WorkshopTimeRequestRecord,
  WorkshopTimeWorker,
} from '@unithor/shared';
import type { WhereOptions } from 'sequelize';

export interface WorkshopTimeActor {
  id: number;
  role: string;
}
const SUPERVISORS = new Set(['admin', 'desarrollador', 'jefe']);
const assertActor = (actor: WorkshopTimeActor): void => {
  if (actor.role !== 'mecanico' && !SUPERVISORS.has(actor.role)) {
    throw ApiError.forbidden('No tienes acceso al diario de taller');
  }
};
const scopeUserId = (actor: WorkshopTimeActor, userId?: number): number | undefined => {
  assertActor(actor);
  if (!SUPERVISORS.has(actor.role) && userId !== undefined) {
    throw ApiError.forbidden('Solo el jefe puede filtrar por trabajador');
  }
  return SUPERVISORS.has(actor.role) ? userId : actor.id;
};
const intervalMinutes = (start: Date, end: Date, rangeStart: Date, rangeEnd: Date): number =>
  exactIntervalMinutes(start, end, rangeStart, rangeEnd);

const workshopDateAt = async (at: Date, transaction?: Transaction): Promise<string> => {
  const date = at.toISOString().slice(0, 10);
  const range = await getWorkshopDayRange(date, transaction);
  const civil = new Date(`${date}T00:00:00Z`);
  if (at < range.start) civil.setUTCDate(civil.getUTCDate() - 1);
  else if (at >= range.end) civil.setUTCDate(civil.getUTCDate() + 1);
  return civil.toISOString().slice(0, 10);
};

const shiftIntervals = (shift: {
  start: Date | null;
  end: Date | null;
  intervals?: Array<{ start: Date; end: Date }>;
}): Array<{ start: Date; end: Date }> =>
  shift.intervals ?? (shift.start && shift.end ? [{ start: shift.start, end: shift.end }] : []);

const assertOutsideOrdinaryShift = async (
  userId: number,
  startedAt: Date,
  endedAt: Date,
  transaction: Transaction,
): Promise<void> => {
  if (endedAt.getTime() - startedAt.getTime() > 86_400_000) {
    throw ApiError.badRequest('Cada intervalo de horas extra puede durar como máximo 24 horas');
  }
  let cursor = startedAt;
  while (cursor < endedAt) {
    const date = await workshopDateAt(cursor, transaction);
    const range = await getWorkshopDayRange(date, transaction);
    const shift = await getWorkerShift(userId, cursor, transaction);
    if (!shift.configured) {
      throw ApiError.unprocessable('Configura la jornada del trabajador antes de registrar horas extra');
    }
    if (shiftIntervals(shift).some(({ start, end }) => startedAt < end && endedAt > start)) {
      throw ApiError.badRequest(
        'Las horas extra no pueden superponerse con la jornada ordinaria. Registra por separado cada intervalo',
      );
    }
    cursor = range.end;
  }
};

const assertDailyInterval = async (
  userId: number,
  fecha: string,
  startedAt: Date,
  endedAt: Date,
  transaction: Transaction,
): Promise<void> => {
  const range = await getWorkshopDayRange(fecha, transaction);
  if (startedAt < range.start || endedAt > range.end) {
    throw ApiError.badRequest('El intervalo debe pertenecer a la fecha seleccionada en la zona horaria del taller');
  }
  const shift = await getWorkerShift(userId, startedAt, transaction);
  if (!shift.configured) {
    throw ApiError.unprocessable('Configura la jornada del trabajador antes de registrar actividad diaria');
  }
  if (!shiftIntervals(shift).some(({ start, end }) => startedAt >= start && endedAt <= end)) {
    throw ApiError.badRequest('El intervalo está fuera de jornada o incluye un descanso. Para horas extra utiliza el registro del jefe');
  }
};

// Every writer takes this lock before any order/item/request/session lock. The timer
// start path uses the same User lock, including when a worker has no sessions yet.
const lockWorker = async (userId: number, transaction: Transaction): Promise<User> => {
  const worker = await User.findByPk(userId, {
    attributes: ['id', 'nombre', 'activo', 'deletedAt'],
    paranoid: false,
    transaction,
    lock: Transaction.LOCK.UPDATE,
  });
  if (!worker) throw ApiError.notFound('Trabajador no encontrado');
  return worker;
};

const findContext = async (workOrderId: number, itemId: number, transaction: Transaction) => {
  const workOrder = await WorkOrder.findByPk(workOrderId, {
    transaction,
    lock: Transaction.LOCK.UPDATE,
  });
  if (!workOrder) throw ApiError.notFound('Orden de trabajo no encontrada');
  const item = await WorkOrderItem.findOne({
    where: { id: itemId, workOrderId },
    transaction,
    lock: Transaction.LOCK.UPDATE,
  });
  if (!item) throw ApiError.notFound('Servicio no encontrado');
  if (item.tipoLinea === 'parte')
    throw ApiError.badRequest('Solo se pueden registrar horas en servicios');
  return { workOrder, item };
};

const assertAssigned = async (
  item: WorkOrderItem,
  workOrder: WorkOrder,
  userId: number,
  transaction: Transaction,
): Promise<void> => {
  if (!(await isAssignedToItem(item, workOrder, userId, transaction))) {
    throw ApiError.forbidden('El servicio no está asignado a este trabajador');
  }
};

const assertIntervalOrigin = (
  startedAt: Date,
  workOrder: WorkOrder,
  item: WorkOrderItem,
  assignment?: WorkOrderItemAssignment | null,
): void => {
  if (startedAt < workOrder.createdAt || startedAt < item.createdAt) {
    throw ApiError.badRequest('El intervalo no puede comenzar antes de crear la OT o el servicio');
  }
  if (assignment && startedAt < assignment.createdAt) {
    throw ApiError.badRequest('El intervalo no puede comenzar antes de la asignación del trabajador');
  }
};

const latestStateEvent = (itemId: number, transaction?: Transaction) =>
  WorkOrderItemProgressEvent.findOne({
    attributes: ['id'],
    where: {
      workOrderItemId: itemId,
      [Op.or]: [where(col('from_status'), Op.ne, col('to_status')), { fromStatus: null }],
    },
    order: [['id', 'DESC']],
    transaction,
  });

/** Daily activity is immediate; legacy approval must not replay older execution. */
const applyRequestActivity = async (
  request: WorkshopTimeRequest,
  workOrder: WorkOrder,
  item: WorkOrderItem,
  actorId: number,
  transaction: Transaction,
  immediate = false,
): Promise<void> => {
  if (request.kind !== 'manual' || !request.activityStatus ||
    ['finalizada', 'entregada', 'cancelada'].includes(workOrder.estado) ||
    item.qualityStatus === 'aprobado' || ['completado', 'omitido'].includes(item.estadoOperativo)) return;
  if (!immediate) {
    if (((await latestStateEvent(item.id, transaction))?.id ?? null) !== (request.stateEventId ?? null)) return;
    const newerTimer = await WorkOrderItemSession.findOne({
      attributes: ['id'],
      where: { workOrderItemId: item.id, userId: request.userId, kind: 'cronometro',
        supersededAt: null, startedAt: { [Op.gte]: request.endedAt } },
      transaction,
    });
    if (newerTimer) return;
  }
  const team = await WorkOrderItemAssignment.findAll({
    where: { workOrderItemId: item.id, active: true }, transaction, lock: Transaction.LOCK.UPDATE,
  });
  const member = team.find((entry) => entry.id === request.assignmentId && entry.userId === request.userId);
  if (item.division !== 'DP' && (item.teamManaged ? !member : !(await isAssignedToItem(item, workOrder, request.userId, transaction)))) return;
  if (item.division !== 'DP' && request.assignmentId && !member) return;
  if (item.division !== 'DP' && member?.completedAt) return;
  if (item.division !== 'DP' && request.activityStatus === 'completado' && member) {
    await member.update({ completedAt: request.reportedDate ? new Date() : request.endedAt }, { transaction });
  }
  if (item.division === 'DP') {
    if (!immediate) {
      const stages = await getDpStages(item.id, transaction);
      const stage = stages.find((entry) => entry.id === request.dpStageId);
      // Approving historical hours must not replay a reassigned or reopened stage.
      if (!stage || stage.assignedUserId !== request.userId || stage.status === 'completado' ||
        (stage.stageIndex > 1 && stages.find((previous) => previous.stageIndex === stage.stageIndex - 1)?.status !== 'completado')) return;
    }
    const stage = await findAssignedDpStage(item, request.userId, request.dpStageId, transaction);
    if (!stage) throw ApiError.badRequest('Selecciona una etapa D&P');
    await setDpStageStatus(stage, request.activityStatus, transaction, [stage.note, request.note].filter(Boolean).join('\n'));
  }
  const previousStatus = item.estadoOperativo;
  let completed = false;
  if (item.division === 'DP') {
    await refreshDpItemStatus(item, transaction);
    completed = item.estadoOperativo === 'completado';
  } else {
    completed = request.activityStatus === 'completado' &&
      (!item.teamManaged || (team.length > 0 && team.every((entry) => entry.completedAt !== null)));
  }
  const status = completed ? 'completado' : 'en_proceso';
  if (previousStatus !== status) {
    await item.update({ estadoOperativo: status }, { transaction });
    if (!immediate) {
      await synchronizeTeamCompletion(item, previousStatus, transaction);
    }
    await invalidateItemQuality(item, actorId, immediate
      ? 'Actividad diaria registrada, pendiente de control de calidad'
      : 'Actividad manual aprobada, pendiente de control de calidad', transaction);
  }
};

const findCorrectionSource = async (
  sourceSessionId: number,
  userId: number,
  transaction: Transaction,
): Promise<WorkOrderItemSession> => {
  const source = await WorkOrderItemSession.findOne({
    where: { id: sourceSessionId, userId },
    transaction,
    lock: Transaction.LOCK.UPDATE,
  });
  if (!source) throw ApiError.notFound('Registro de tiempo propio no encontrado');
  if (
    source.status !== 'cerrada' ||
    !source.endedAt ||
    source.supersededAt ||
    source.kind === 'ajuste' || source.reportedDate
  ) {
    throw ApiError.badRequest(
      'Solo se puede solicitar corrección de un intervalo cerrado y vigente',
    );
  }
  return source;
};

const assertNoOverlap = async (
  userId: number,
  startedAt: Date,
  endedAt: Date,
  transaction: Transaction,
  sourceSessionId?: number | null,
  requestId?: number,
): Promise<void> => {
  const sessions = await WorkOrderItemSession.findAll({
    attributes: ['id', 'startedAt', 'endedAt', 'scheduledEndAt'],
    where: {
      userId,
      supersededAt: null,
      kind: { [Op.ne]: 'ajuste' },
      reportedDate: null,
      ...(sourceSessionId ? { id: { [Op.ne]: sourceSessionId } } : {}),
      startedAt: { [Op.lt]: endedAt },
      [Op.or]: [{ endedAt: null }, { endedAt: { [Op.gt]: startedAt } }],
    },
    transaction,
    lock: Transaction.LOCK.UPDATE,
  });
  const overlaps = sessions.some(
    (session) =>
      startedAt.getTime() <
      Math.min(
        session.endedAt?.getTime() ?? Date.now(),
        session.scheduledEndAt?.getTime() ?? Infinity,
      ),
  );
  if (overlaps)
    throw ApiError.conflict(
      'El intervalo se superpone con horas registradas o un cronómetro en curso',
    );
  const pending = await WorkshopTimeRequest.findOne({
    attributes: ['id'],
    where: {
      userId,
      status: 'pendiente',
      ...(requestId ? { id: { [Op.ne]: requestId } } : {}),
      [Op.or]: [
        { startedAt: { [Op.lt]: endedAt }, endedAt: { [Op.gt]: startedAt } },
        ...(sourceSessionId ? [{ sourceSessionId }] : []),
      ],
    },
    transaction,
    lock: Transaction.LOCK.UPDATE,
  });
  if (pending)
    throw ApiError.conflict('Ya existe una solicitud pendiente para ese intervalo o registro');
};

const toRequestRecord = (
  request: WorkshopTimeRequest,
  workOrder?: WorkOrder,
  item?: WorkOrderItem,
  range?: { start: Date; end: Date },
): WorkshopTimeRequestRecord => ({
  id: request.id,
  dpStageId: request.dpStageId ?? null,
  reportedDate: request.reportedDate ?? null,
  dailyEntry: Boolean(request.clientRequestId),
  clientRequestId: request.clientRequestId ?? null,
  teamPending: Boolean(request.clientRequestId && request.activityStatus === 'completado' && item && item.estadoOperativo !== 'completado'),
  kind: request.kind,
  overtime: request.overtime ?? false,
  activityStatus: request.activityStatus ?? null,
  status: request.status,
  workOrderId: request.workOrderId,
  workOrderCode: workOrder?.codigo ?? `OT ${request.workOrderId}`,
  itemId: request.workOrderItemId,
  description: item?.descripcion ?? 'Servicio histórico',
  userId: request.userId,
  userName: request.userName,
  sourceSessionId: request.sourceSessionId,
  replacementSessionId: request.replacementSessionId,
  startedAt: request.startedAt.toISOString(),
  endedAt: request.endedAt.toISOString(),
  durationMinutes: Number(request.durationMinutes),
  minutesOnDate: range && !request.reportedDate
    ? intervalMinutes(request.startedAt, request.endedAt, range.start, range.end)
    : Number(request.durationMinutes),
  note: request.note,
  createdBy: request.createdBy,
  createdAt: request.createdAt.toISOString(),
  reviewedBy: request.reviewedBy,
  reviewedAt: request.reviewedAt?.toISOString() ?? null,
  reviewNote: request.reviewNote,
});

const acceptRequest = async (
  request: WorkshopTimeRequest,
  worker: User,
  actor: WorkshopTimeActor,
  reviewNote: string,
  context: Awaited<ReturnType<typeof findContext>>,
  transaction: Transaction,
  source?: WorkOrderItemSession,
): Promise<void> => {
  const { workOrder, item } = context;
  const previousStatus = item.estadoOperativo;
  const previousHours = await recalculateItemHours(item, transaction);
  if (source) {
    // Do not rewrite the original interval, minutes, note, attribution or status.
    await source.update({ supersededAt: new Date() }, { transaction });
  }
  const session = await WorkOrderItemSession.create(
    {
      workOrderId: workOrder.id,
      workOrderItemId: item.id,
      userId: request.userId,
      userName: worker.nombre,
      kind: 'manual',
      overtime: source ? (source.overtime ?? false) : (request.overtime ?? false),
      status: 'cerrada',
      startedAt: request.startedAt,
      endedAt: request.endedAt,
      durationMinutes: Number(request.durationMinutes),
      reportedDate: request.reportedDate ?? null,
      note: request.note,
      closeReason: 'cierre_manual',
      createdBy: actor.id,
      supersededAt: null,
      scheduledEndAt: null,
      assignmentId: source ? (source.assignmentId ?? null) : (request.assignmentId ?? null),
      dpStageId: request.dpStageId ?? null,
    },
    { transaction },
  );
  await request.update(
    {
      status: 'aprobada',
      overtime: source ? (source.overtime ?? false) : (request.overtime ?? false),
      replacementSessionId: session.id,
      reviewedBy: actor.id,
      reviewedAt: new Date(),
      reviewNote,
    },
    { transaction },
  );
  if (!source && !request.clientRequestId) await applyRequestActivity(request, workOrder, item, actor.id, transaction);
  const hours = await recalculateItemHours(item, transaction);
  // An approved change invalidates a previous whole-item hours validation.
  await item.update(
    { laborValidatedBy: null, laborValidatedAt: null, laborValidationNote: null },
    { transaction },
  );
  await recordItemProgressEvent(
    {
      workOrderId: workOrder.id,
      workOrderItemId: item.id,
      itemDescripcion: item.descripcion,
      fromStatus: previousStatus,
      toStatus: item.estadoOperativo,
      performedByUserId: actor.id,
      assignedUserId: request.userId,
      horasEstimadas:
        item.horasHombreEstimadas === null
          ? null
          : roundHours(Number(item.horasHombreEstimadas) * Number(item.cantidad)),
      horasReales: hours,
      horasDelta: roundHours((hours ?? 0) - (previousHours ?? 0)),
      fechaEfectiva: await workshopDateAt(request.startedAt, transaction),
      sessionId: session.id,
      source: 'ajuste',
      note: `${request.kind === 'correction' ? `Corrección del registro #${request.sourceSessionId}` : 'Registro manual'}: ${request.note}\nValidación: ${reviewNote}`,
    },
    transaction,
  );
  await syncMirrorQuotationFromWorkOrder(workOrder.id, transaction, true);
};

const createTimeRequest = async (
  actor: WorkshopTimeActor,
  input: CreateWorkshopTimeRequestInput | CreateWorkshopDailyEntryInput,
  daily?: { clientRequestId: string; fecha: string },
): Promise<WorkshopTimeRequestRecord> => {
  assertActor(actor);
  const parsed = daily && 'horasUtilizadas' in input
    ? createWorkshopDailyEntrySchema.safeParse(input)
    : createWorkshopTimeRequestSchema.safeParse(input);
  if (!parsed.success)
    throw ApiError.badRequest(parsed.error.issues[0]?.message ?? 'Intervalo inválido');
  const reported = 'horasUtilizadas' in parsed.data ? parsed.data : null;
  const day = reported ? await getWorkshopDayRange(reported.fecha) : null;
  // The equal timestamps anchor this quantity to its accounting day. They are
  // never treated or displayed as a measured start/end interval.
  const data = 'horasUtilizadas' in parsed.data ? {
    workOrderId: parsed.data.workOrderId, itemId: parsed.data.itemId,
    dpStageId: parsed.data.dpStageId,
    userId: parsed.data.userId, note: parsed.data.note, activityStatus: parsed.data.activityStatus,
    startedAt: day!.start.toISOString(), endedAt: day!.start.toISOString(), overtime: false,
  } : 'sourceSessionId' in parsed.data ? parsed.data : {
    ...parsed.data, overtime: 'overtime' in parsed.data ? parsed.data.overtime : false,
  };
  const reportedMinutes = reported ? Math.round(reported.horasUtilizadas * 60 * 1e8) / 1e8 : null;
  // Only reject values that cannot fit the existing DECIMAL storage. Estimates,
  // elapsed time and shift length never cap a mechanic's declared quantity.
  if (reportedMinutes !== null && (!Number.isFinite(reportedMinutes) || reportedMinutes >= 1_000_000)) {
    throw ApiError.badRequest('La cantidad de horas es demasiado grande para registrarla. Revisa el valor ingresado');
  }
  const correction = 'sourceSessionId' in data;
  if (!correction && data.overtime && !SUPERVISORS.has(actor.role)) {
    throw ApiError.forbidden('Solo el jefe puede declarar horas extra');
  }
  if (!correction && data.userId !== undefined && !SUPERVISORS.has(actor.role)) {
    throw ApiError.forbidden('Solo el jefe puede registrar horas para otro trabajador');
  }
  const userId = correction ? actor.id : (data.userId ?? actor.id);
  // Retain the normalized payload, including its workshop date and exact instants,
  // independently of MySQL's DATETIME fractional precision or later schedule edits.
  const clientRequestHash = daily && !correction ? createHash('sha256').update(JSON.stringify({
    createdBy: actor.id, userId, workOrderId: data.workOrderId, itemId: data.itemId,
    ...(data.dpStageId ? { dpStageId: data.dpStageId } : {}),
    fecha: daily.fecha,
    ...(reported ? { reportedMinutes } : { startedAt: new Date(data.startedAt).toISOString(), endedAt: new Date(data.endedAt).toISOString() }),
    note: data.note, activityStatus: data.activityStatus,
  })).digest('hex') : null;
  return withWorkshopTransaction(async (transaction) => {
    const worker = await lockWorker(userId, transaction);
    if (daily) {
      const existing = await WorkshopTimeRequest.findOne({
        where: { clientRequestId: daily.clientRequestId }, transaction, lock: Transaction.LOCK.UPDATE,
      });
      if (existing) {
        if (existing.createdBy !== actor.id || existing.userId !== userId || existing.kind !== 'manual' ||
          existing.clientRequestHash !== clientRequestHash) {
          throw ApiError.conflict('El identificador del registro diario ya fue utilizado por otra carga o usuario');
        }
        const existingOrder = await WorkOrder.findByPk(existing.workOrderId, { attributes: ['id', 'codigo'], transaction });
        const existingItem = await WorkOrderItem.findOne({ where: { id: existing.workOrderItemId, workOrderId: existing.workOrderId }, attributes: ['id', 'descripcion', 'estadoOperativo'], transaction });
        return toRequestRecord(existing, existingOrder ?? undefined, existingItem ?? undefined);
      }
    }
    if (!worker.activo || worker.deletedAt)
      throw ApiError.badRequest('El trabajador está inactivo');
    const source = correction
      ? await findCorrectionSource(data.sourceSessionId, actor.id, transaction)
      : undefined;
    const context = await findContext(
      source?.workOrderId ?? (correction ? 0 : data.workOrderId),
      source?.workOrderItemId ?? (correction ? 0 : data.itemId),
      transaction,
    );
    if (!correction) {
      if (['finalizada', 'entregada', 'cancelada'].includes(context.workOrder.estado))
        throw ApiError.badRequest('La orden de trabajo está cerrada');
      if (!context.workOrder.vehicleId || !(await Vehicle.findByPk(context.workOrder.vehicleId, {
        attributes: ['id'], transaction,
      }))) throw ApiError.badRequest('La OT debe tener un vehículo real registrado');
      if (context.item.qualityStatus === 'aprobado' || context.item.estadoOperativo === 'omitido') {
        throw ApiError.badRequest('El jefe debe reabrir el servicio antes de registrar actividad manual');
      }
      await assertAssigned(context.item, context.workOrder, userId, transaction);
      await assertPartsReceived(context.item, transaction);
    }
    const startedAt = new Date(data.startedAt);
    const endedAt = new Date(data.endedAt);
    const assignment = await WorkOrderItemAssignment.findOne({
      where: source?.assignmentId
        ? { id: source.assignmentId, workOrderItemId: context.item.id, userId }
        : { workOrderItemId: context.item.id, userId, active: true },
      transaction, lock: Transaction.LOCK.UPDATE,
    });
    if (!correction && context.item.division !== 'DP' && context.item.teamManaged && !assignment) {
      throw ApiError.forbidden('El servicio no está asignado a este trabajador');
    }
    const dpStage = !correction ? await findAssignedDpStage(context.item, userId, data.dpStageId, transaction) : null;
    if (daily) {
      if (context.workOrder.qualityApprovedAt || ['completado', 'omitido'].includes(context.item.estadoOperativo) || (context.item.division !== 'DP' && assignment?.completedAt)) {
        throw ApiError.badRequest('El jefe debe reabrir el trabajo antes de registrar nueva actividad diaria');
      }
      if (day && [context.workOrder.createdAt, context.item.createdAt, assignment?.createdAt]
        .some((createdAt) => createdAt && createdAt >= day.end)) {
        throw ApiError.badRequest('La fecha no puede ser anterior a la creación de la OT, el servicio o su asignación');
      }
      if (reportedMinutes !== null) {
        const range = await getWorkshopDayRange(daily.fecha, transaction);
        if (range.start.getTime() > Date.now()) {
          throw ApiError.badRequest('No puedes registrar trabajo en una fecha futura. Selecciona hoy o una fecha anterior');
        }
        if ([context.workOrder.createdAt, context.item.createdAt, assignment?.createdAt].some((origin) => origin && origin >= range.end))
          throw ApiError.badRequest('La fecha no puede ser anterior a la OT, el servicio o su asignación');
      } else await assertDailyInterval(userId, daily.fecha, startedAt, endedAt, transaction);
    }
    if (!reported) assertIntervalOrigin(startedAt, context.workOrder, context.item,
      correction && !source?.assignmentId ? null : assignment);
    const overtime = source ? (source.overtime ?? false) : (!correction && data.overtime);
    if (overtime) await assertOutsideOrdinaryShift(userId, startedAt, endedAt, transaction);
    if (
      source &&
      source.startedAt.getTime() === startedAt.getTime() &&
      source.endedAt?.getTime() === endedAt.getTime()
    ) {
      throw ApiError.badRequest('La corrección debe cambiar el intervalo original');
    }
    if (!reported) await assertNoOverlap(userId, startedAt, endedAt, transaction, source?.id);
    const request = await WorkshopTimeRequest.create(
      {
        kind: correction ? 'correction' : 'manual',
        ...(daily ? { clientRequestId: daily.clientRequestId, clientRequestHash } : {}),
        overtime,
        status: 'pendiente',
        workOrderId: context.workOrder.id,
        workOrderItemId: context.item.id,
        userId,
        userName: worker.nombre,
        sourceSessionId: source?.id ?? null,
        assignmentId: source ? (source.assignmentId ?? null) : (assignment?.id ?? null),
        dpStageId: source?.dpStageId ?? dpStage?.id ?? null,
        activityStatus: correction ? null : (data.activityStatus ?? null),
        stateEventId: !correction && data.activityStatus
          ? ((await latestStateEvent(context.item.id, transaction))?.id ?? null) : null,
        replacementSessionId: null,
        startedAt,
        endedAt,
        durationMinutes: reportedMinutes ?? intervalMinutes(startedAt, endedAt, startedAt, endedAt),
        reportedDate: reported?.fecha ?? null,
        note: data.note,
        createdBy: actor.id,
        reviewedBy: null,
        reviewedAt: null,
        reviewNote: null,
      },
      { transaction },
    );
    if (daily) {
      const previousStatus = context.item.estadoOperativo;
      await applyRequestActivity(request, context.workOrder, context.item, actor.id, transaction, true);
      await recordItemProgressEvent({
        workOrderId: context.workOrder.id, workOrderItemId: context.item.id,
        itemDescripcion: context.item.descripcion, fromStatus: previousStatus,
        toStatus: context.item.estadoOperativo, performedByUserId: actor.id, assignedUserId: userId,
        horasReales: context.item.horasHombreReales === null ? null : Number(context.item.horasHombreReales ?? 0),
        fechaEfectiva: daily.fecha, source: 'check', note: `Registro diario: ${data.note}`,
      }, transaction);
      if (!SUPERVISORS.has(actor.role)) await syncMirrorQuotationFromWorkOrder(context.workOrder.id, transaction, true);
    }
    // A mechanic's entry remains visible as a pending request, with no real session.
    // The chief's mandatory note is also the reason for retroactive/overtime work.
    if (!correction && SUPERVISORS.has(actor.role)) {
      await acceptRequest(request, worker, actor, data.note, context, transaction);
    }
    return toRequestRecord(request, context.workOrder, context.item);
  });
};

export const createWorkshopTimeRequest = (
  actor: WorkshopTimeActor,
  input: CreateWorkshopTimeRequestInput,
): Promise<WorkshopTimeRequestRecord> => createTimeRequest(actor, input);

export const createWorkshopDailyEntry = async (
  actor: WorkshopTimeActor,
  input: CreateWorkshopDailyEntryInput,
): Promise<WorkshopTimeRequestRecord> => {
  assertActor(actor);
  const parsed = createWorkshopDailyEntrySchema.safeParse(input);
  if (!parsed.success) throw ApiError.badRequest(parsed.error.issues[0]?.message ?? 'Registro diario inválido');
  const { clientRequestId, fecha } = parsed.data;
  const manual = 'horasUtilizadas' in parsed.data ? parsed.data : {
    workOrderId: parsed.data.workOrderId, itemId: parsed.data.itemId, userId: parsed.data.userId,
    dpStageId: parsed.data.dpStageId,
    startedAt: parsed.data.startedAt, endedAt: parsed.data.endedAt,
    note: parsed.data.note, activityStatus: parsed.data.activityStatus,
  };
  try {
    return await createTimeRequest(actor, 'horasUtilizadas' in parsed.data ? parsed.data : manual, { clientRequestId, fecha });
  } catch (error) {
    if (!(error instanceof UniqueConstraintError)) throw error;
    // A concurrent UUID owner may have committed after our first lookup. The
    // failed managed transaction has rolled back; resolve it in a fresh unit.
    return createTimeRequest(actor, 'horasUtilizadas' in parsed.data ? parsed.data : manual, { clientRequestId, fecha });
  }
};

export const reviewWorkshopTimeRequest = async (
  actor: WorkshopTimeActor,
  requestId: number,
  input: ReviewWorkshopTimeRequestInput,
): Promise<WorkshopTimeRequestRecord> => {
  assertActor(actor);
  if (!SUPERVISORS.has(actor.role))
    throw ApiError.forbidden('La revisión requiere al jefe de taller');
  const parsed = reviewWorkshopTimeRequestSchema.safeParse(input);
  if (!parsed.success) throw ApiError.badRequest('Debe indicar el motivo de la revisión');
  // Read only the worker ID before the transaction so the first acquired lock is
  // always the worker; re-read the request under lock before using its contents.
  const candidate = await WorkshopTimeRequest.findByPk(requestId, { attributes: ['userId'] });
  if (!candidate) throw ApiError.notFound('Solicitud no encontrada');
  return withWorkshopTransaction(async (transaction) => {
    const worker = await lockWorker(candidate.userId, transaction);
    const request = await WorkshopTimeRequest.findByPk(requestId, {
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (!request || request.userId !== worker.id)
      throw ApiError.notFound('Solicitud no encontrada');
    if (request.status !== 'pendiente') throw ApiError.conflict('La solicitud ya fue revisada');
    const context = await findContext(request.workOrderId, request.workOrderItemId, transaction);
    if (!parsed.data.approve) {
      await request.update(
        {
          status: 'rechazada',
          reviewedBy: actor.id,
          reviewedAt: new Date(),
          reviewNote: parsed.data.note,
        },
        { transaction },
      );
    } else {
      if (request.kind !== 'correction') await assertPartsReceived(context.item, transaction);
      const source =
        request.kind === 'correction'
          ? await findCorrectionSource(request.sourceSessionId ?? 0, request.userId, transaction)
          : undefined;
      if (
        source &&
        (source.workOrderId !== request.workOrderId ||
          source.workOrderItemId !== request.workOrderItemId)
      ) {
        throw ApiError.conflict('El registro original no corresponde a esta solicitud');
      }
      const assignmentId = source ? source.assignmentId : request.assignmentId;
      const assignment = assignmentId ? await WorkOrderItemAssignment.findOne({
        where: { id: assignmentId, workOrderItemId: context.item.id, userId: request.userId }, transaction,
      }) : null;
      if (!request.reportedDate) assertIntervalOrigin(request.startedAt, context.workOrder, context.item, assignment);
      if (source ? source.overtime : request.overtime) {
        await assertOutsideOrdinaryShift(request.userId, request.startedAt, request.endedAt, transaction);
      }
      if (!request.reportedDate) await assertNoOverlap(
        request.userId,
        request.startedAt,
        request.endedAt,
        transaction,
        source?.id,
        request.id,
      );
      // Assignment was verified on submission. Reassignment/delivery must not
      // prevent the chief from validating that worker's already submitted hours.
      await acceptRequest(request, worker, actor, parsed.data.note, context, transaction, source);
    }
    return toRequestRecord(request, context.workOrder, context.item);
  });
};

export const getWorkshopTimeEligibleItems = async (
  actor: WorkshopTimeActor,
  selectedUserId?: number,
  selectedDate?: string,
): Promise<WorkshopTimeEligibleItem[]> => {
  const query = workshopTimeEligibleQuerySchema.safeParse({ userId: selectedUserId, fecha: selectedDate });
  if (!query.success) throw ApiError.badRequest('Fecha o trabajador inválido');
  const userId = scopeUserId(actor, query.data.userId) ?? actor.id;
  const date = query.data.fecha ?? await workshopDateAt(new Date());
  const range = await getWorkshopDayRange(date);
  if (range.start.getTime() > Date.now()) throw ApiError.badRequest('No se pueden registrar horas futuras');
  const orderIds = await getAssignedOrderIds(userId);
  if (!orderIds.length) return [];
  const orders = await WorkOrder.findAll({
    attributes: ['id', 'codigo', 'estado', 'assignedMechanicId', 'createdAt', 'vehicleId'],
    where: { id: { [Op.in]: orderIds }, estado: { [Op.notIn]: ['finalizada', 'entregada', 'cancelada'] },
      createdAt: { [Op.lt]: range.end }, vehicleId: { [Op.ne]: null } },
    include: [{ model: Vehicle, as: 'vehicle', attributes: ['id', 'patente'], required: true }],
  });
  if (!orders.length) return [];
  const items = await WorkOrderItem.findAll({
    attributes: ['id', 'workOrderId', 'descripcion', 'tipoLinea', 'division', 'assignedUserId', 'teamManaged', 'createdAt'],
    where: {
      workOrderId: { [Op.in]: orders.map((order) => order.id) },
      tipoLinea: { [Op.ne]: 'parte' },
      qualityStatus: { [Op.ne]: 'aprobado' },
      estadoOperativo: { [Op.ne]: 'omitido' },
      createdAt: { [Op.lt]: range.end },
    },
    include: [{
      model: WorkOrderDpStage,
      as: 'dpStages',
      attributes: ['id', 'stageKey', 'stageLabel', 'stageIndex', 'assignedUserId', 'status'],
      required: false,
    }],
    order: [
      ['workOrderId', 'DESC'],
      ['id', 'ASC'],
    ],
  });
  if (!items.length) return [];
  const byOrder = new Map(orders.map((order) => [order.id, order]));
  const parts = await pendingOrderParts(orders.map(order => order.id));
  const eligible: WorkshopTimeEligibleItem[] = [];
  for (const item of items) {
    const pendingParts = parts.get(item.workOrderId)?.byTask.get(item.id);
    const order = byOrder.get(item.workOrderId);
    if (order && (await isAssignedToItem(item, order, userId))) {
      const assignment = await WorkOrderItemAssignment.findOne({
        attributes: ['id', 'createdAt'],
        where: { workOrderItemId: item.id, userId, active: true },
      });
      if (item.division !== 'DP' && item.teamManaged && !assignment) continue;
      if (assignment && assignment.createdAt >= range.end) continue;

      if (item.division === 'DP' && item.dpStages && item.dpStages.length > 0) {
        const userStages = item.dpStages.filter((s) => s.assignedUserId === userId && s.status !== 'completado');
        const stagesToShow = userStages;
        if (stagesToShow.length > 0) {
          for (const st of stagesToShow) {
            eligible.push({
              workOrderId: order.id,
              workOrderCode: order.codigo,
              patente: order.vehicle?.patente ?? null,
              itemId: item.id,
              dpStageId: st.id,
              dpStageLabel: st.stageLabel,
              pendingParts,
              blocked: Boolean(pendingParts?.length) || (st.stageIndex > 1 && item.dpStages?.find((previous) => previous.stageIndex === st.stageIndex - 1)?.status !== 'completado'),
              description: `${item.descripcion} · ${st.stageLabel}`,
              userId,
              division: 'DP',
            });
          }
          continue;
        }
        continue;
      }

      eligible.push({
        workOrderId: order.id,
        workOrderCode: order.codigo,
        patente: order.vehicle?.patente ?? null,
        itemId: item.id,
        description: item.descripcion,
        ...(pendingParts?.length && { blocked: true, pendingParts }),
        userId,
        division: item.division ?? 'MEC',
      });
    }
  }
  return eligible;
};

export const getWorkshopTimeJournal = async (
  actor: WorkshopTimeActor,
  input: WorkshopTimeQueryInput,
): Promise<WorkshopTimeJournal> => {
  const parsed = workshopTimeQuerySchema.safeParse(input);
  if (!parsed.success) throw ApiError.badRequest('Fecha o trabajador inválido');
  const userId = scopeUserId(actor, parsed.data.userId);
  await settleExpiredLaborSessions();
  const range = await getWorkshopDayRange(parsed.data.fecha);
  const now = new Date();
  const userWhere = userId === undefined ? { userId: { [Op.ne]: null } } : { userId };
  const sessions = await WorkOrderItemSession.findAll({
    where: {
      ...userWhere,
      startedAt: { [Op.lt]: range.end },
      [Op.or]: [
        { endedAt: { [Op.gt]: range.start } },
        { endedAt: null },
        { kind: 'ajuste', startedAt: { [Op.gte]: range.start } },
        { reportedDate: parsed.data.fecha },
      ],
    },
    order: [
      ['startedAt', 'ASC'],
      ['id', 'ASC'],
    ],
  });
  // A correction belongs to both the proposed day and the original day. Include
  // the latter too so moving an interval never hides its pending/history record.
  const sessionIds = sessions.map((session) => session.id);
  const requestWhere: WhereOptions = {
    ...userWhere,
    [Op.or]: [
      { startedAt: { [Op.lt]: range.end }, endedAt: { [Op.gt]: range.start } },
      { reportedDate: parsed.data.fecha },
      ...(sessionIds.length ? [{ sourceSessionId: { [Op.in]: sessionIds } }] : []),
    ],
  };
  const requests = await WorkshopTimeRequest.findAll({
    where: requestWhere,
    order: [
      ['createdAt', 'DESC'],
      ['id', 'DESC'],
    ],
  });
  const orderIds = [...new Set([...sessions, ...requests].map((entry) => entry.workOrderId))];
  const itemIds = [...new Set([...sessions, ...requests].map((entry) => entry.workOrderItemId))];
  const orders = orderIds.length
    ? await WorkOrder.findAll({
        attributes: ['id', 'codigo'],
        where: { id: { [Op.in]: orderIds } },
      })
    : [];
  const items = itemIds.length
    ? await WorkOrderItem.findAll({
        attributes: ['id', 'descripcion', 'estadoOperativo', 'teamManaged'],
        where: { id: { [Op.in]: itemIds } },
      })
    : [];
  const byOrder = new Map(orders.map((order) => [order.id, order]));
  const byItem = new Map(items.map((item) => [item.id, item]));
  const teamItemIds = items.filter((item) => item.teamManaged).map((item) => item.id);
  const assignments = teamItemIds.length ? await WorkOrderItemAssignment.findAll({
    attributes: ['workOrderItemId', 'userId', 'completedAt'],
    where: { ...userWhere, workOrderItemId: { [Op.in]: teamItemIds }, active: true },
  }) : [];
  const ownParts = new Map(assignments.map((assignment) => [
    `${assignment.workOrderItemId}:${assignment.userId}`, assignment.completedAt !== null,
  ]));
  let workers: WorkshopTimeWorker[];
  if (SUPERVISORS.has(actor.role)) {
    const active = await User.findAll({
      attributes: ['id', 'nombre'],
      where: { activo: true },
      include: [{ model: Role, as: 'role', attributes: [], where: { nombre: 'mecanico' } }],
      order: [['nombre', 'ASC']],
    });
    const known = new Map<number, WorkshopTimeWorker>(
      active.map((worker) => [worker.id, { id: worker.id, nombre: worker.nombre }]),
    );
    const historicalIds = [
      ...new Set(
        [...sessions, ...requests].flatMap((entry) =>
          entry.userId === null ? [] : [entry.userId],
        ),
      ),
    ];
    if (userId !== undefined) historicalIds.push(userId);
    const missing = historicalIds.filter((id) => !known.has(id));
    if (missing.length) {
      const historical = await User.findAll({
        attributes: ['id', 'nombre'],
        paranoid: false,
        where: { id: { [Op.in]: missing } },
      });
      for (const worker of historical)
        known.set(worker.id, { id: worker.id, nombre: worker.nombre });
    }
    workers = [...known.values()].sort((a, b) => a.nombre.localeCompare(b.nombre));
  } else {
    const worker = await User.findByPk(actor.id, { attributes: ['id', 'nombre'] });
    workers = worker ? [{ id: worker.id, nombre: worker.nombre }] : [];
  }
  const entries: WorkshopTimeEntry[] = sessions.flatMap((session) =>
    session.userId === null
      ? []
      : [
          {
            id: session.id,
            dpStageId: session.dpStageId ?? null,
            reportedDate: session.reportedDate ?? null,
            workOrderId: session.workOrderId,
            workOrderCode: byOrder.get(session.workOrderId)?.codigo ?? `OT ${session.workOrderId}`,
            itemId: session.workOrderItemId,
            description: byItem.get(session.workOrderItemId)?.descripcion ?? 'Servicio histórico',
            activityStatus: byItem.get(session.workOrderItemId)?.estadoOperativo ?? null,
            ...(ownParts.has(`${session.workOrderItemId}:${session.userId}`) ? {
              ownPartCompleted: ownParts.get(`${session.workOrderItemId}:${session.userId}`),
            } : {}),
            userId: session.userId,
            userName: session.userName,
            kind: session.kind,
            overtime: session.overtime ?? false,
            status: session.status,
            startedAt: session.startedAt.toISOString(),
            endedAt: session.endedAt?.toISOString() ?? null,
            // Preserve the replaced record's original audit metadata. Effective
            // totals exclude it; current clocks expose their exact elapsed time.
            durationMinutes: session.supersededAt
              ? Number(session.durationMinutes ?? 0)
              : getSessionMinutes(session, now),
            minutesOnDate: session.supersededAt
              ? 0
              : getSessionMinutesInRange(session, range.start, range.end, now),
            note: session.note,
            supersededAt: session.supersededAt?.toISOString() ?? null,
            scheduledEndAt: session.scheduledEndAt?.toISOString() ?? null,
          },
        ],
  );
  const requestRecords = requests.map((request) =>
    toRequestRecord(
      request,
      byOrder.get(request.workOrderId),
      byItem.get(request.workOrderItemId),
      range,
    ),
  );
  const registeredMinutes = entries.reduce((sum, entry) => sum + entry.minutesOnDate, 0);
  const pendingMinutes = requestRecords.reduce(
    (sum, request) => sum + (request.status === 'pendiente' ? request.minutesOnDate : 0),
    0,
  );
  let scheduledMinutes: number | null = 0;
  let unregisteredMinutes: number | null = 0;
  const scheduledWorkers =
    userId === undefined ? workers : workers.filter((worker) => worker.id === userId);
  if (!scheduledWorkers.length) {
    scheduledMinutes = null;
    unregisteredMinutes = null;
  }
  for (const worker of scheduledWorkers) {
    const shift = await getWorkerShift(worker.id, range.start);
    if (!shift.configured) {
      scheduledMinutes = null;
      unregisteredMinutes = null;
      break;
    }
    let declared = sessions.filter((session) => session.userId === worker.id && session.reportedDate && !session.supersededAt && !session.overtime)
      .reduce((sum, session) => sum + getSessionMinutesInRange(session, range.start, range.end, now), 0);
    for (const segment of shiftIntervals(shift)) {
      const start = new Date(Math.max(new Date(segment.start).getTime(), range.start.getTime()));
      const end = new Date(Math.min(new Date(segment.end).getTime(), range.end.getTime()));
      const scheduled = intervalMinutes(start, end, start, end);
      const covered = sessions.reduce(
        (sum, session) =>
          sum +
          (session.userId === worker.id && !session.supersededAt && session.kind !== 'ajuste' && !session.reportedDate
            ? intervalMinutes(
                session.startedAt,
                new Date(
                  Math.min(
                    session.endedAt?.getTime() ?? now.getTime(),
                    now.getTime(),
                    session.scheduledEndAt?.getTime() ?? Infinity,
                  ),
                ),
                start,
                end,
              )
            : 0),
        0,
      );
      scheduledMinutes = (scheduledMinutes ?? 0) + scheduled;
      const missing = Math.max(0, scheduled - covered);
      const declaredCoverage = Math.min(declared, missing);
      declared -= declaredCoverage;
      unregisteredMinutes = (unregisteredMinutes ?? 0) + missing - declaredCoverage;
    }
  }
  return {
    entries,
    requests: requestRecords,
    workers,
    totals: { registeredMinutes, pendingMinutes, scheduledMinutes, unregisteredMinutes },
    date: parsed.data.fecha,
    timezone: range.timezone,
  };
};
