import { RENTAL_NO_SHOW_MS } from '@unithor/shared';
import { Op, Transaction } from 'sequelize';

import { sequelize } from '../config/database.js';
import { FleetVehicle } from '../models/FleetVehicle.js';
import { RentalBooking } from '../models/Rental.js';
import { RentalContract } from '../models/RentalContract.js';
import { RentalContractEvent } from '../models/RentalContractFinance.js';
import { logger } from '../utils/logger.js';

/** Caller holds the booking lock. Repeated runs never duplicate income or forfeiture. */
export async function applyRentalNoShow(booking: RentalBooking, transaction: Transaction, now = new Date()): Promise<boolean> {
  if (booking.noShowAt || booking.canceladoAt || booking.entregadoAt || booking.devueltoAt || !booking.depositoConfirmadoAt
    || now.getTime() < booking.retiroAt.getTime() + RENTAL_NO_SHOW_MS) return false;
  const cutoff = new Date(booking.retiroAt.getTime() + RENTAL_NO_SHOW_MS);
  await booking.update({ noShowAt: cutoff, depositoPerdidoAt: cutoff }, { transaction });
  const contract = await RentalContract.findByPk(booking.id, { transaction, lock: transaction.LOCK.UPDATE });
  if (contract) await contract.update({ estado: 'anulado', revision: contract.revision + 1 }, { transaction });
  await RentalContractEvent.create({ reservationId: booking.id, actorId: null, kind: 'no_presentacion', detail: {
    retiroPactado: booking.retiroAt.toISOString(), vencidoAt: cutoff.toISOString(), depositoPerdido: booking.deposito?.monto ?? 0,
  } }, { transaction });
  return true;
}

export async function processRentalNoShows(now = new Date()): Promise<number> {
  const rows = await RentalBooking.findAll({
    where: { noShowAt: null, canceladoAt: null, entregadoAt: null, devueltoAt: null,
      depositoConfirmadoAt: { [Op.ne]: null }, retiroAt: { [Op.lte]: new Date(now.getTime() - RENTAL_NO_SHOW_MS) } },
    attributes: ['id', 'fleetVehicleId'], order: [['id', 'ASC']], limit: 100,
  });
  let processed = 0;
  for (const row of rows) {
    processed += Number(await sequelize.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED }, async (transaction) => {
      await FleetVehicle.findByPk(row.fleetVehicleId, { transaction, lock: transaction.LOCK.UPDATE });
      const booking = await RentalBooking.findByPk(row.id, { transaction, lock: transaction.LOCK.UPDATE });
      return booking ? applyRentalNoShow(booking, transaction, now) : false;
    }));
  }
  return processed;
}

export function startRentalNoShowWorker(): () => void {
  let busy = false; let stopped = false;
  const run = async () => {
    if (busy || stopped) return;
    busy = true;
    try { await processRentalNoShows(); }
    catch (error: unknown) { logger.error({ error }, 'No se pudieron revisar las reservas no retiradas.'); }
    finally { busy = false; }
  };
  const timer = setInterval(() => { void run(); }, 60_000);
  timer.unref(); void run();
  return () => { stopped = true; clearInterval(timer); };
}
