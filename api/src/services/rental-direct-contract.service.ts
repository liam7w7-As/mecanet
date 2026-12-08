import { Transaction } from 'sequelize';

import { getRentalContract, initialRentalContractFields } from './rental-contract.service.js';
import { createRentalBookingInTransaction, resolveRentalBookingDetails } from './rental.service.js';
import { sequelize } from '../config/database.js';
import { FleetVehicle } from '../models/FleetVehicle.js';
import { RentalBooking } from '../models/Rental.js';
import { RentalContract } from '../models/RentalContract.js';
import { RentalContractEvent } from '../models/RentalContractFinance.js';
import { ApiError } from '../utils/ApiError.js';

import type { CreateDirectRentalContract, RentalContractDetail } from '@unithor/shared';

/** One transaction and one request identity: contract failure cannot leave an orphan booking/mail. */
export async function createDirectRentalContract(input: CreateDirectRentalContract, actor: number): Promise<RentalContractDetail> {
  const id = await sequelize.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED }, async (transaction) => {
    const { arriendo } = input;
    const vehicle = await FleetVehicle.findByPk(arriendo.fleetVehicleId, { transaction, lock: transaction.LOCK.UPDATE });
    const old = await RentalBooking.findOne({ where: { requestId: arriendo.requestId }, transaction, lock: transaction.LOCK.UPDATE });
    if (old) {
      if (old.createdBy !== actor || old.fleetVehicleId !== arriendo.fleetVehicleId || old.detalle.origen !== 'contrato_directo')
        throw ApiError.conflict('Esta solicitud ya se utilizó. Abre el arriendo existente antes de continuar.');
      if (!(await RentalContract.findByPk(old.id, { transaction })))
        throw ApiError.conflict('No se encontró el contrato de esta solicitud. Revisa el registro antes de reintentarlo.');
      return old.id;
    }
    if (!vehicle) throw ApiError.notFound('No se encontró el vehículo de Flota');
    const detalle = { ...await resolveRentalBookingDetails(arriendo, transaction, vehicle), origen: 'contrato_directo' as const };
    const created = await createRentalBookingInTransaction(arriendo, actor, transaction, detalle);
    const booking = await RentalBooking.findByPk(created.id, { transaction });
    if (!booking) throw ApiError.internal('No se pudo preparar el contrato');
    const campos = input.campos ?? await initialRentalContractFields(booking, transaction);
    await RentalContract.create({ reservationId: booking.id, campos, tipo: input.tipo ?? 'normal', estado: 'borrador',
      garantiaEstado: 'pendiente', revision: 1, updatedBy: actor }, { transaction });
    await RentalContractEvent.create({ reservationId: booking.id, kind: 'contract_created', actorId: actor,
      detail: { revision: 1, tipo: input.tipo ?? 'normal', origen: 'contrato_directo' } }, { transaction });
    return booking.id;
  });
  return getRentalContract(id, true);
}
