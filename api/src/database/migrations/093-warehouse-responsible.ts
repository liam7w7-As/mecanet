import { DataTypes } from 'sequelize';

import type { QueryInterface } from 'sequelize';

export async function up(qi: QueryInterface): Promise<void> {
  const columns = await qi.describeTable('warehouses');
  if (!columns.bodeguero_user_id) {
    await qi.addColumn('warehouses', 'bodeguero_user_id', {
      type: DataTypes.INTEGER, allowNull: true, references: { model: 'users', key: 'id' }, onDelete: 'SET NULL', onUpdate: 'CASCADE',
    });
  }
  const indexes = await qi.showIndex('warehouses') as Array<{ name: string }>;
  if (!indexes.some(({ name }) => name === 'warehouses_bodeguero_user_idx')) {
    await qi.addIndex('warehouses', ['bodeguero_user_id'], { name: 'warehouses_bodeguero_user_idx' });
  }
}

export async function down(qi: QueryInterface): Promise<void> {
  await qi.removeColumn('warehouses', 'bodeguero_user_id');
}
