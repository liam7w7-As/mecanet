import { getRentalConfiguration } from './rental-configuration.service.js';
import { ApiError } from '../utils/ApiError.js';

import type { RentalVehicleCategory } from '@unithor/shared';
import type { Transaction } from 'sequelize';

/** Minimal public catalog: choosing a Fleet category does not require rental configuration access. */
export async function listRentalVehicleCategories(transaction?: Transaction): Promise<RentalVehicleCategory[]> {
  return (await getRentalConfiguration(transaction)).configuration.categorias;
}

/** Existing inactive assignments can be retained; new assignments must use an active category. */
export async function validateRentalVehicleCategory(
  id: string | null | undefined, currentId?: string | null, transaction?: Transaction,
): Promise<void> {
  if (!id) return;
  const category = (await listRentalVehicleCategories(transaction)).find((entry) => entry.id === id);
  if (!category) throw ApiError.badRequest('La categoría Rent a Car ya no existe. Actualiza la lista y selecciona otra.');
  if (!category.activo && id !== currentId) throw ApiError.badRequest('La categoría Rent a Car está inactiva. Selecciona una categoría activa.');
}
