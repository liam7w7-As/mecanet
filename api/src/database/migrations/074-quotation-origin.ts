import { DataTypes } from 'sequelize';

import type { QueryInterface } from 'sequelize';

export async function up(qi: QueryInterface): Promise<void> {
  const columns = await qi.describeTable('quotations');
  if (!columns.origen) {
    await qi.addColumn('quotations', 'origen', { type: DataTypes.STRING(12), allowNull: true });
  }

  // The dedicated form supplied a vehicle reference. Early standalone D&P
  // quotes can instead be identified from their saved pricing or classification.
  await qi.sequelize.query(`
    UPDATE quotations AS q
    SET q.origen = CASE
      WHEN NULLIF(TRIM(q.dp_vehicle_ref), '') IS NOT NULL THEN 'dp'
      WHEN q.work_order_id IS NULL AND (
        (q.vehicle_id IS NULL AND q.dp_body_type_id IS NOT NULL AND q.dp_size_id IS NOT NULL)
        OR EXISTS (
          SELECT 1 FROM quotation_items AS qi
          WHERE qi.quotation_id = q.id AND qi.dp_pricing_snapshot IS NOT NULL
        )
      ) THEN 'dp'
      ELSE 'general'
    END
    WHERE q.origen IS NULL
  `);
}
