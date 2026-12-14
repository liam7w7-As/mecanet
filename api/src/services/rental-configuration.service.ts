import { getRentalGuaranteeSchedules, rentalConfigurationSchema, updateRentalConfigurationSchema } from '@unithor/shared';
import { Transaction } from 'sequelize';

import { sequelize } from '../config/database.js';
import { RentalConfiguration } from '../models/RentalConfiguration.js';
import { ApiError } from '../utils/ApiError.js';

import type { RentalConfigurationRecord, UpdateRentalConfiguration } from '@unithor/shared';

const toRecord = (row: RentalConfiguration): RentalConfigurationRecord => {
  const configuration = rentalConfigurationSchema.parse(row.configuration);
  return ({
  revision: row.revision,
  configuration: { ...configuration, garantias: getRentalGuaranteeSchedules(configuration) },
  updatedAt: row.updatedAt.toISOString(),
  updatedBy: row.updatedBy,
  });
};

async function loadConfiguration(transaction?: Transaction, exclusive = false): Promise<RentalConfiguration> {
  const row = await RentalConfiguration.findByPk(1, {
    transaction,
    ...(transaction ? { lock: exclusive ? Transaction.LOCK.UPDATE : Transaction.LOCK.SHARE } : {}),
  });
  if (!row) throw ApiError.internal('La configuración Rent a Car no está inicializada. Revisa las migraciones.');
  return row;
}

export async function getRentalConfiguration(transaction?: Transaction): Promise<RentalConfigurationRecord> {
  return toRecord(await loadConfiguration(transaction));
}

export async function updateRentalConfiguration(input: UpdateRentalConfiguration, userId: number): Promise<RentalConfigurationRecord> {
  const parsed = updateRentalConfigurationSchema.parse(input);
  return sequelize.transaction(async (transaction) => {
    const row = await loadConfiguration(transaction, true);
    if (row.revision !== parsed.expectedRevision) {
      throw ApiError.conflict('La configuración cambió en otra sesión. Recarga antes de guardar.', 'RENTAL_CONFIGURATION_CHANGED');
    }
    const current = rentalConfigurationSchema.parse(row.configuration);
    const incomingIds = new Set(parsed.configuration.categorias.map((category) => category.id));
    if (current.categorias.some((category) => !incomingIds.has(category.id))) {
      throw ApiError.badRequest('Conserva las categorías existentes; puedes renombrarlas o desactivarlas.');
    }
    const incomingInsurances = new Set(parsed.configuration.seguros.map((insurance) => insurance.id));
    if (current.seguros.some((insurance) => !incomingInsurances.has(insurance.id))) {
      throw ApiError.badRequest('Conserva los tipos de seguro existentes; puedes editarlos o desactivarlos.');
    }
    const guarantees = parsed.configuration.garantias ?? getRentalGuaranteeSchedules(current);
    if (current.garantias?.some(({ id }) => !guarantees.some((entry) => entry.id === id))) {
      throw ApiError.badRequest('Conserva los tipos de garantía existentes; puedes editarlos o desactivarlos.');
    }
    const configuration = rentalConfigurationSchema.parse({ ...parsed.configuration, garantias: guarantees });
    await row.update({ configuration, revision: row.revision + 1, updatedBy: userId }, { transaction });
    return toRecord(row);
  });
}
