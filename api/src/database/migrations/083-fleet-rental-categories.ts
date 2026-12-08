import { createDefaultRentalVehicleCategories } from '@unithor/shared';
import { DataTypes, QueryTypes } from 'sequelize';


import type { QueryInterface } from 'sequelize';

/** Additive and idempotent. Existing vehicles remain unclassified and prices are untouched. */
export async function up(qi: QueryInterface): Promise<void> {
  const columns = await qi.describeTable('fleet_vehicles');
  if (!columns.categoria_rentacar) {
    await qi.addColumn('fleet_vehicles', 'categoria_rentacar', { type: DataTypes.STRING(60), allowNull: true });
  }
  // JSON_SET only touches this new section; a customized or empty list must survive every restart.
  await qi.sequelize.query(
    `UPDATE rental_configurations
     SET configuration = JSON_SET(configuration, '$.categorias', JSON_EXTRACT(:categories, '$')),
         revision = revision + 1, updated_at = NOW()
     WHERE id = 1 AND JSON_CONTAINS_PATH(configuration, 'one', '$.categorias') = 0`,
    { replacements: { categories: JSON.stringify(createDefaultRentalVehicleCategories()) }, type: QueryTypes.UPDATE },
  );
}

export async function down(qi: QueryInterface): Promise<void> {
  // Preserve configured categories if rolling back the optional Fleet field.
  if ((await qi.describeTable('fleet_vehicles')).categoria_rentacar) await qi.removeColumn('fleet_vehicles', 'categoria_rentacar');
}
