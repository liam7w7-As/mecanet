import { RENTAL_NO_SHOW_MS } from '@unithor/shared';

import { RentalContract } from '../models/RentalContract.js';
import { ApiError } from '../utils/ApiError.js';

import type { RentalBooking } from '../models/Rental.js';
import type { RentalContractState } from '@unithor/shared';
import type { Transaction } from 'sequelize';

/** Deliberately independent of booking and finance services: they both use these guards. */
export const getRentalContractState = (
  booking: RentalBooking, contract: RentalContract | null, now = new Date(),
): RentalContractState => {
  if (booking.canceladoAt || contract?.estado === 'anulado') return 'anulado';
  if (contract?.estado === 'finalizado') return 'finalizado';
  if (booking.devueltoAt) return 'devuelto_por_cobrar';
  if (booking.noShowAt
    || (booking.depositoConfirmadoAt && !booking.entregadoAt && booking.retiroAt.getTime() + RENTAL_NO_SHOW_MS <= now.getTime())) return 'anulado';
  if (contract?.estado === 'devuelto_por_cobrar') return 'devuelto_por_cobrar';
  if (contract?.estado === 'activo' || contract?.signedAt || contract?.signatureStorageKey || booking.entregadoAt) return 'activo';
  return 'borrador';
};

export const assertRentalContractMutable = async (booking: RentalBooking, transaction: Transaction): Promise<void> => {
  const contract = await RentalContract.findByPk(booking.id, { transaction, lock: transaction.LOCK.UPDATE });
  if (getRentalContractState(booking, contract) !== 'borrador'
    || contract?.signedAt || contract?.signedSnapshot || contract?.signatureSha256 || contract?.signatureStorageKey) {
    throw ApiError.conflict('Solo puedes modificar un contrato en borrador.', 'RENTAL_CONTRACT_IMMUTABLE');
  }
};

export const assertRentalContractSigned = async (booking: RentalBooking, transaction: Transaction): Promise<void> => {
  const contract = await RentalContract.findByPk(booking.id, { transaction, lock: transaction.LOCK.UPDATE });
  if (getRentalContractState(booking, contract) !== 'activo' || !contract?.signedAt || !contract.signedBy
    || !contract.signatureStorageKey || !contract.signatureSha256 || !contract.signedSnapshot) {
    throw ApiError.conflict('Firma el contrato antes de entregar el vehículo.', 'RENTAL_CONTRACT_SIGNATURE_REQUIRED');
  }
  if (contract.garantiaEstado !== 'retenida') {
    throw ApiError.conflict('Confirma la retención de la garantía antes de entregar el vehículo.', 'RENTAL_CONTRACT_GUARANTEE_REQUIRED');
  }
};
