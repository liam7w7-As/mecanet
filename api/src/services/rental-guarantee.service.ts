import { resolveRentalGuarantee } from '@unithor/shared';

import { getRentalConfiguration } from './rental-configuration.service.js';
import { FleetVehicle } from '../models/FleetVehicle.js';
import { ApiError } from '../utils/ApiError.js';

import type { RentalBooking } from '../models/Rental.js';
import type { RentalContractFields } from '@unithor/shared';
import type { Transaction } from 'sequelize';

async function categoryFor(booking: RentalBooking, transaction?: Transaction): Promise<string | null> {
  if (booking.detalle.categoriaRentacar !== undefined) return booking.detalle.categoriaRentacar;
  const vehicle = await FleetVehicle.findByPk(booking.fleetVehicleId, { attributes: ['categoriaRentacar'], transaction });
  return vehicle?.categoriaRentacar ?? null;
}

/** Draft guarantees come only from the category table. Retained/signed contracts skip this preparation. */
export async function prepareRentalContractGuarantee(booking: RentalBooking, fields: RentalContractFields,
  transaction?: Transaction): Promise<RentalContractFields> {
  const categoryId = await categoryFor(booking, transaction);
  const unconfigured = { ...fields, montoGarantia: null, garantiaTarifaId: null, garantiaCategoriaId: null, garantiaNombre: null };
  if (!categoryId && !fields.garantiaTarifaId) return unconfigured;
  const { configuration } = await getRentalConfiguration(transaction);
  const selection = resolveRentalGuarantee(configuration, categoryId, booking.detalle.seguro?.id, fields.garantiaTarifaId);
  if (!selection) {
    if (fields.garantiaTarifaId) throw ApiError.unprocessable('La garantía seleccionada no está disponible para la categoría y el seguro del vehículo.');
    return unconfigured;
  }
  if (fields.garantiaCategoriaId && fields.garantiaCategoriaId !== selection.categoriaRentacar)
    throw ApiError.unprocessable('La garantía debe corresponder a la categoría del vehículo seleccionado.');
  return { ...fields, montoGarantia: selection.monto,
    garantiaTarifaId: selection.id, garantiaCategoriaId: selection.categoriaRentacar, garantiaNombre: selection.nombre };
}
