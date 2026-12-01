import { DataTypes } from 'sequelize';

import type { QueryInterface } from 'sequelize';

export async function up(queryInterface: QueryInterface): Promise<void> {
  const columns = await queryInterface.describeTable('users');
  if (!columns.sidebar_layout) {
    await queryInterface.addColumn('users', 'sidebar_layout', {
      type: DataTypes.JSON,
      allowNull: true,
    });
  }
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  const columns = await queryInterface.describeTable('users');
  if (columns.sidebar_layout) await queryInterface.removeColumn('users', 'sidebar_layout');
}
