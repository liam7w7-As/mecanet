import { calculateRentalDiscount, getRentalDays, getRentalPayableAmount, getRentalPayableTotal, RENTAL_NO_SHOW_MS, RENTAL_TIMEZONE, withRentalTax } from '@unithor/shared';
import { Op, Transaction } from 'sequelize';

import { getRentalContractState } from './rental-contract-lifecycle.service.js';
import { assertAvailability, rentalBookingSearch, rentalCategoryConditions, serializeRentalBooking } from './rental.service.js';
import { getCivilDayRange } from './workshop-personnel.service.js';
import { sequelize } from '../config/database.js';
import { FleetVehicle } from '../models/FleetVehicle.js';
import { RentalBooking } from '../models/Rental.js';
import { RentalContract } from '../models/RentalContract.js';
import { RentalContractChargeEntry, RentalContractEvent, RentalContractPaymentEntry } from '../models/RentalContractFinance.js';
import { ApiError } from '../utils/ApiError.js';

import type {
  RentalContractBalance, RentalContractChargeInput, RentalContractDirectoryQuery,
  RentalContractExtensionInput, RentalContractPaymentInput,
} from '@unithor/shared';
import type { WhereOptions } from 'sequelize';

const MAX_TOTAL = 999_999_999;
const assertAmount = (amount: number): number => {
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > MAX_TOTAL)
    throw ApiError.unprocessable('El importe del contrato supera el máximo permitido.');
  return amount;
};
const assertBalance = (amount: number): number => {
  if (!Number.isSafeInteger(amount) || amount < 0) throw ApiError.unprocessable('Revisa los importes del contrato.');
  return amount;
};

const payableDetail = (booking: RentalBooking, contract: RentalContract | null) => {
  // Agreement installments are already the agreed collection amounts.
  if (contract?.tipo === 'convenio' || booking.agreementClientId) return { ...booking.detalle, impuestos: undefined };
  return contract?.signedAt ? booking.detalle : withRentalTax(booking.detalle);
};

/** Retained card guarantees never pay the rental and never become rental revenue. */
export async function getRentalContractBalance(
  booking: RentalBooking, contract: RentalContract | null, transaction?: Transaction,
): Promise<RentalContractBalance> {
  return (await readRentalContractBalance(booking, contract, transaction)).balance;
}

async function readRentalContractBalance(booking: RentalBooking, contract: RentalContract | null, transaction?: Transaction) {
  const payments = await RentalContractPaymentEntry.findAll({ where: { reservationId: booking.id }, order: [['id', 'ASC']], transaction });
  const charges = await RentalContractChargeEntry.findAll({ where: { reservationId: booking.id }, order: [['id', 'ASC']], transaction });
  const monthly = contract?.tipo === 'convenio' && contract.signedAt
    ? await (await import('./rental-agreement-billing.service.js')).getAgreementBillingTotals(booking.id, transaction)
    : null;
  const depositoAplicado = !monthly && booking.depositoConfirmadoAt ? booking.deposito?.monto ?? 0 : 0;
  const noShow = Boolean(booking.noShowAt || booking.depositoPerdidoAt || (!booking.canceladoAt && !booking.entregadoAt
    && booking.depositoConfirmadoAt && Date.now() >= booking.retiroAt.getTime() + RENTAL_NO_SHOW_MS));
  const cancelledBeforeDelivery = Boolean(booking.canceladoAt && !booking.entregadoAt);
  const recargo = booking.cierreDevolucion?.recargo ?? 0;
  const exonerado = booking.cierreDevolucion?.exoneracion?.monto ?? 0;
  const detail = payableDetail(booking, contract);
  // Return charges and waivers stay net with the tariff. Round IVA once on their
  // combined base; manual adjustments, deposits and payment entries are gross.
  const total = assertBalance(noShow ? depositoAplicado : cancelledBeforeDelivery ? 0
    : getRentalPayableAmount(detail, assertBalance(detail.total + recargo - exonerado))
      + charges.reduce((sum, entry) => sum + entry.monto, 0));
  const pagado = depositoAplicado + (monthly?.pagado ?? 0) + payments.reduce((sum, entry) => sum + entry.monto, 0);
  const balance: RentalContractBalance = {
    total, pagado, saldo: Math.max(0, total - pagado), depositoAplicado, aFavor: Math.max(0, pagado - total),
    pagos: payments.map((entry) => ({ id: entry.id, monto: entry.monto, metodo: entry.metodo, referencia: entry.referencia, createdAt: entry.createdAt.toISOString() })),
    cargos: charges.map((entry) => ({ id: entry.id, nombre: entry.nombre, monto: entry.monto, createdAt: entry.createdAt.toISOString() })),
  };
  return { balance, monthly };
}

function assertMonthlyBillingSettled(booking: RentalBooking, monthly: Awaited<ReturnType<typeof readRentalContractBalance>>['monthly']) {
  if (monthly && (!monthly.periodCount || monthly.total !== booking.detalle.total || monthly.saldo > 0)) {
    throw ApiError.conflict('Completa el pago de todos los períodos del convenio antes de liquidar el contrato.');
  }
}

async function mutateContract<T>(id: number, action: (booking: RentalBooking, contract: RentalContract, transaction: Transaction) => Promise<T>): Promise<T> {
  const initial = await RentalBooking.findByPk(id, { attributes: ['id', 'fleetVehicleId'] });
  if (!initial) throw ApiError.notFound('No se encontró el contrato.');
  return sequelize.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED }, async (transaction) => {
    await FleetVehicle.findByPk(initial.fleetVehicleId, { transaction, lock: transaction.LOCK.UPDATE });
    const booking = await RentalBooking.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    const contract = await RentalContract.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!booking || !contract) throw ApiError.notFound('Guarda primero el contrato.');
    return action(booking, contract, transaction);
  });
}

function assertOperational(booking: RentalBooking, contract: RentalContract): void {
  if (!contract.signedAt || !['activo', 'devuelto_por_cobrar'].includes(getRentalContractState(booking, contract)))
    throw ApiError.conflict('Esta acción requiere un contrato firmado y abierto.');
}

const result = async (id: number) => (await import('./rental-contract.service.js')).getRentalContract(id, true);

export async function recordRentalContractPayment(id: number, input: RentalContractPaymentInput, actor: number) {
  await mutateContract(id, async (booking, contract, transaction) => {
    const old = await RentalContractPaymentEntry.findOne({ where: { requestId: input.requestId }, transaction });
    if (old) {
      if (old.reservationId !== id || old.actorId !== actor || old.monto !== input.monto || old.metodo !== input.metodo || old.referencia !== input.referencia)
        throw ApiError.conflict('La solicitud de pago ya se utilizó.');
      return;
    }
    assertOperational(booking, contract);
    if (!booking.devueltoAt) throw ApiError.conflict('Registra primero la devolución firmada para cobrar el saldo.');
    const { balance, monthly } = await readRentalContractBalance(booking, contract, transaction);
    assertMonthlyBillingSettled(booking, monthly);
    if (input.monto > balance.saldo) throw ApiError.unprocessable('El pago supera el saldo pendiente del contrato.');
    await RentalContractPaymentEntry.create({ ...input, reservationId: id, actorId: actor }, { transaction });
    await contract.update({ revision: contract.revision + 1, updatedBy: actor }, { transaction });
    await RentalContractEvent.create({ reservationId: id, actorId: actor, kind: 'pago_registrado', detail: { monto: input.monto, metodo: input.metodo, referencia: input.referencia } }, { transaction });
  });
  return result(id);
}

export async function recordRentalContractCharge(id: number, input: RentalContractChargeInput, actor: number) {
  await mutateContract(id, async (booking, contract, transaction) => {
    const old = await RentalContractChargeEntry.findOne({ where: { requestId: input.requestId }, transaction });
    if (old) {
      if (old.reservationId !== id || old.actorId !== actor || old.monto !== input.monto || old.nombre !== input.nombre)
        throw ApiError.conflict('La solicitud de cargo ya se utilizó.');
      return;
    }
    assertOperational(booking, contract);
    const balance = await getRentalContractBalance(booking, contract, transaction);
    assertAmount(balance.total + input.monto);
    await RentalContractChargeEntry.create({ ...input, reservationId: id, actorId: actor }, { transaction });
    await contract.update({ revision: contract.revision + 1, updatedBy: actor }, { transaction });
    await RentalContractEvent.create({ reservationId: id, actorId: actor, kind: 'cargo_registrado', detail: { nombre: input.nombre, monto: input.monto } }, { transaction });
  });
  return result(id);
}

export async function extendRentalContract(id: number, input: RentalContractExtensionInput, actor: number) {
  await mutateContract(id, async (booking, contract, transaction) => {
    const old = await RentalContractEvent.findOne({ where: { requestId: input.requestId }, transaction });
    if (old) {
      if (old.reservationId !== id || old.kind !== 'extension' || old.actorId !== actor || old.detail.devolucionAt !== input.devolucionAt)
        throw ApiError.conflict('La solicitud de extensión ya se utilizó.');
      return;
    }
    assertOperational(booking, contract);
    if (contract.tipo === 'convenio') throw ApiError.conflict('La extensión de un convenio requiere un nuevo calendario de facturación.');
    const until = new Date(input.devolucionAt);
    if (booking.devueltoAt || until <= booking.devolucionAt || until <= new Date())
      throw ApiError.conflict('Selecciona una devolución posterior para extender un arriendo abierto.');
    await assertAvailability(booking.fleetVehicleId, booking.retiroAt, until, new Date(), transaction, id);
    // Extensions retain the signed unit prices. Later configuration changes cannot rewrite this contract.
    const detail = structuredClone(booking.detalle);
    const previousUntil = booking.devolucionAt.toISOString();
    detail.dias = getRentalDays(booking.retiroAt, until);
    const extraDays = detail.dias - booking.detalle.dias;
    let feeDelta = 0;
    for (const line of detail.cargosDetalle ?? []) {
      const oldTotal = line.total;
      line.total = line.incluido ? 0 : line.precioUnitario * (line.cobro === 'diario' ? detail.dias : 1) * line.cantidad;
      detail.cargos[line.conceptoId as keyof typeof detail.cargos] = line.total;
      feeDelta += line.total - oldTotal;
    }
    if (detail.seguro?.cobro === 'diario') {
      const insuranceTotal = detail.seguro.incluido ? 0 : detail.seguro.precioUnitario * detail.dias;
      if (!detail.cargosDetalle?.some((line) => line.conceptoId === 'seguro')) feeDelta += insuranceTotal - detail.seguro.total;
      detail.seguro.total = insuranceTotal;
      detail.cargos.seguro = insuranceTotal;
    }
    for (const line of detail.adicionales ?? []) {
      const oldTotal = line.total;
      if (line.renta && !line.incluido) {
        line.renta.dias += extraDays;
        line.renta.subtotal += extraDays * line.precioUnitario;
        line.total = line.renta.subtotal * line.cantidad;
      } else line.total = line.incluido ? 0 : line.precioUnitario * line.cantidad * (line.cobro === 'diario' ? detail.dias : 1);
      feeDelta += line.total - oldTotal;
    }
    const rentDelta = extraDays * detail.precioDiario;
    if (detail.renta) {
      detail.renta.dias += extraDays;
      detail.renta.subtotal += rentDelta;
    }
    // Reuse the agreed manual discount, never a rule from the current tariff.
    // A fixed discount remains fixed; a percentage follows the extended rent.
    const oldDiscount = booking.detalle.descuento?.monto ?? 0;
    let discountAmount = 0;
    try { discountAmount = calculateRentalDiscount(detail.renta?.subtotal ?? detail.precioDiario * detail.dias, detail.descuento); }
    catch (error) { throw ApiError.unprocessable(error instanceof Error ? error.message : 'Revisa el descuento'); }
    if (detail.descuento) detail.descuento.monto = discountAmount;
    detail.total = assertAmount(booking.detalle.total + rentDelta + feeDelta + oldDiscount - discountAmount);
    const extendedDetail = detail.impuestos ? withRentalTax(detail) : detail;
    const balance = await getRentalContractBalance(booking, contract, transaction);
    assertBalance(balance.total - getRentalPayableTotal(booking.detalle) + getRentalPayableTotal(extendedDetail));
    await booking.update({ devolucionAt: until, detalle: extendedDetail }, { transaction });
    await contract.update({ revision: contract.revision + 1, updatedBy: actor }, { transaction });
    await RentalContractEvent.create({ reservationId: id, requestId: input.requestId, actorId: actor, kind: 'extension', detail: { devolucionAnterior: previousUntil, devolucionAt: input.devolucionAt, motivo: input.motivo, total: detail.total } }, { transaction });
  });
  return result(id);
}

export async function waiveRentalCompanyDelay(id: number, motivo: string, actor: number) {
  await mutateContract(id, async (booking, contract, transaction) => {
    assertOperational(booking, contract);
    const closure = booking.cierreDevolucion;
    if (!booking.devueltoAt || !closure || closure.recargo <= 0)
      throw ApiError.conflict('El contrato no tiene un recargo por atraso para exonerar.');
    if (closure.exoneracion) throw ApiError.conflict('El recargo ya tiene una exoneración registrada.');
    const balance = await getRentalContractBalance(booking, contract, transaction);
    const detail = payableDetail(booking, contract);
    const payableSurcharge = getRentalPayableAmount(detail, detail.total + closure.recargo) - getRentalPayableTotal(detail);
    if (balance.pagado > balance.total - payableSurcharge)
      throw ApiError.conflict('El recargo ya se cobró. Revisa el pago antes de exonerarlo.');
    const exoneracion = { monto: closure.recargo, motivo, autorizadoPor: actor, autorizadoAt: new Date().toISOString() };
    await booking.update({ cierreDevolucion: { ...closure, exoneracion } }, { transaction });
    await contract.update({ revision: contract.revision + 1, updatedBy: actor }, { transaction });
    await RentalContractEvent.create({ reservationId: id, actorId: actor, kind: 'exoneracion_atraso_empresa', detail: exoneracion }, { transaction });
  });
  return result(id);
}

export async function finalizeRentalContract(id: number, revision: number, actor: number) {
  await mutateContract(id, async (booking, contract, transaction) => {
    if (getRentalContractState(booking, contract) === 'finalizado') return;
    if (contract.revision !== revision) throw ApiError.conflict('El contrato cambió. Actualízalo antes de finalizar.');
    assertOperational(booking, contract);
    if (!booking.devueltoAt) throw ApiError.conflict('Registra primero la devolución firmada.');
    const { assertRentalActSigned } = await import('./rental-act.service.js');
    await assertRentalActSigned(id, 'devolucion', transaction);
    const { balance, monthly } = await readRentalContractBalance(booking, contract, transaction);
    assertMonthlyBillingSettled(booking, monthly);
    if (balance.saldo > 0)
      throw ApiError.conflict('Cobra todo el saldo antes de finalizar el contrato.');
    if (contract.garantiaEstado !== 'liberada') throw ApiError.conflict('Devuelve la garantía antes de finalizar el contrato.');
    await contract.update({ estado: 'finalizado', revision: contract.revision + 1, updatedBy: actor }, { transaction });
    await RentalContractEvent.create({ reservationId: id, actorId: actor, kind: 'contrato_finalizado', detail: { revision: contract.revision } }, { transaction });
  });
  return result(id);
}

export async function listRentalContracts(query: RentalContractDirectoryQuery) {
  if (query.fechaDesde && query.fechaHasta && query.fechaDesde > query.fechaHasta)
    throw ApiError.badRequest('La fecha final debe ser igual o posterior a la inicial.');
  const where: WhereOptions<RentalBooking> = { [Op.and]: [
    { id: { [Op.in]: sequelize.literal('(SELECT reservation_id FROM rental_contracts)') } },
    ...(query.fechaDesde || query.fechaHasta ? [{ createdAt: {
      ...(query.fechaDesde && { [Op.gte]: getCivilDayRange(query.fechaDesde, RENTAL_TIMEZONE).start }),
      ...(query.fechaHasta && { [Op.lt]: getCivilDayRange(query.fechaHasta, RENTAL_TIMEZONE).end }),
    } }] : []),
    ...rentalCategoryConditions(query.categoriaRentacar),
    ...rentalBookingSearch(query.q),
  ] };
  const { count, rows } = await RentalBooking.findAndCountAll({ where, limit: 20, offset: (query.page - 1) * 20, order: [['id', 'DESC']] });
  const contracts = rows.length ? await RentalContract.findAll({ where: { reservationId: { [Op.in]: rows.map((row) => row.id) } } }) : [];
  return { items: rows.map((row) => {
    const contract = contracts.find((entry) => entry.reservationId === row.id) ?? null;
    return { ...serializeRentalBooking(row), contratoEstado: getRentalContractState(row, contract), contratoRevision: contract?.revision ?? 0 };
  }), total: count, page: query.page, pageSize: 20 };
}
