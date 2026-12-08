import { QueryTypes } from 'sequelize';

import type { QueryInterface } from 'sequelize';

/** New insurance catalog only; existing rates, snapshots and commercial conditions are never recalculated. */
export async function up(qi: QueryInterface): Promise<void> {
  await qi.sequelize.query(
    `UPDATE rental_configurations SET configuration = JSON_SET(configuration, '$.seguros', JSON_ARRAY()),
       revision = revision + 1, updated_at = NOW()
     WHERE id = 1 AND JSON_CONTAINS_PATH(configuration, 'one', '$.seguros') = 0`,
    { type: QueryTypes.UPDATE },
  );
}

/** Catalog data is preserved on rollback, as are accepted reservations and contracts. */
export async function down(_qi: QueryInterface): Promise<void> {}
