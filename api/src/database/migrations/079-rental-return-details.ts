import { DataTypes } from 'sequelize';

import type { QueryInterface } from 'sequelize';

export async function up(queryInterface: QueryInterface): Promise<void> {
  const columns = await queryInterface.describeTable('rental_reservations');
  if (!columns.cierre_devolucion) {
    await queryInterface.addColumn('rental_reservations', 'cierre_devolucion', {
      type: DataTypes.JSON,
      allowNull: true,
    });
  }
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.removeColumn('rental_reservations', 'cierre_devolucion');
}
