import { resolveRentalLocationId } from '@unithor/shared';
import { Transaction } from 'sequelize';

import { getRentalConfiguration } from './rental-configuration.service.js';
import { getRentalContract, initialRentalContractFields } from './rental-contract.service.js';
import { prepareRentalContractGuarantee } from './rental-guarantee.service.js';
import { validateRentalResourceSelection } from './rental-resource.service.js';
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
    let { arriendo } = input;
    const vehicle = await FleetVehicle.findByPk(arriendo.fleetVehicleId, { transaction, lock: transaction.LOCK.UPDATE });
    const old = await RentalBooking.findOne({ where: { requestId: arriendo.requestId }, transaction, lock: transaction.LOCK.UPDATE });
    if (old) {
      if (old.createdBy !== actor || old.fleetVehicleId !== arriendo.fleetVehicleId || old.detalle.origen !== 'contrato_directo'
        || (old.agreementClientId ?? null) !== (input.agreementClientId ?? null))
        throw ApiError.conflict('Esta solicitud ya se utilizó. Abre el arriendo existente antes de continuar.');
      if (!(await RentalContract.findByPk(old.id, { transaction })))
        throw ApiError.conflict('No se encontró el contrato de esta solicitud. Revisa el registro antes de reintentarlo.');
      return old.id;
    }
    if (!vehicle) throw ApiError.notFound('No se encontró el vehículo de Flota');
    if (input.tipo === 'convenio') {
      if (!input.agreementClientId || arriendo.clientId !== null) {
        throw ApiError.conflict('Selecciona una empresa de Clientes de convenio.', 'RENTAL_AGREEMENT_APPROVAL_REQUIRED');
      }
      const { assertApprovedRentalAgreement } = await import('./rental-agreement.service.js');
      const { client } = await assertApprovedRentalAgreement(input.agreementClientId, transaction);
      arriendo = { ...arriendo, nombre: client.nombre, rut: client.rut! };
      if (!(input.tarifaMensual ?? input.campos?.tarifaMensual)) {
        throw ApiError.unprocessable('Indica la mensualidad pactada.');
      }
    } else if (input.agreementClientId) throw ApiError.unprocessable('La empresa seleccionada pertenece a un convenio.');
    if (!arriendo.lugarRetiroId || !arriendo.lugarDevolucionId) {
      const { configuration } = await getRentalConfiguration(transaction);
      arriendo = { ...arriendo,
        lugarRetiroId: resolveRentalLocationId(configuration, arriendo.lugarRetiroId, arriendo.lugarRetiro),
        lugarDevolucionId: resolveRentalLocationId(configuration, arriendo.lugarDevolucionId, arriendo.lugarDevolucion),
      };
    }
    const detalle = { ...await resolveRentalBookingDetails(arriendo, transaction, vehicle, input.tipo !== 'convenio', true), origen: 'contrato_directo' as const };
    const created = input.tipo === 'convenio'
      ? await createRentalBookingInTransaction(arriendo, actor, transaction, detalle, { enviarCorreo: false, agreementClientId: input.agreementClientId })
      : await createRentalBookingInTransaction(arriendo, actor, transaction, detalle);
    const booking = await RentalBooking.findByPk(created.id, { transaction });
    if (!booking) throw ApiError.internal('No se pudo preparar el contrato');
    const fields = input.campos ? await prepareRentalContractGuarantee(booking, input.campos, transaction)
      : await initialRentalContractFields(booking, transaction);
    await validateRentalResourceSelection(fields.documentosCliente, transaction);
    const campos = input.tipo === 'convenio' && input.tarifaMensual
      ? { ...fields, tarifaMensual: input.tarifaMensual } : fields;
    await RentalContract.create({ reservationId: booking.id, campos, tipo: input.tipo ?? 'normal', estado: 'borrador',
      garantiaEstado: 'pendiente', revision: 1, updatedBy: actor }, { transaction });
    await RentalContractEvent.create({ reservationId: booking.id, kind: 'contract_created', actorId: actor,
      detail: { revision: 1, tipo: input.tipo ?? 'normal', origen: 'contrato_directo' } }, { transaction });
    return booking.id;
  });
  return getRentalContract(id, true);
}
