import { DataTypes } from 'sequelize';

import type { QueryInterface } from 'sequelize';

export async function up(qi: QueryInterface): Promise<void> {
  const columns = await qi.describeTable('quotations');
  if (!columns.fotos_adicionales_storage_keys) {
    await qi.addColumn('quotations', 'fotos_adicionales_storage_keys', {
      type: DataTypes.JSON,
      allowNull: true,
    });
  }
}
