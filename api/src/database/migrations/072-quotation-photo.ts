import { DataTypes } from 'sequelize';

import type { QueryInterface } from 'sequelize';

export async function up(qi: QueryInterface): Promise<void> {
  const columns = await qi.describeTable('quotations');
  if (!columns.foto_storage_key) {
    await qi.addColumn('quotations', 'foto_storage_key', {
      type: DataTypes.STRING(255),
      allowNull: true,
    });
  }
}
