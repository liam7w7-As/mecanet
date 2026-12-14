import { DataTypes } from 'sequelize';

import type { QueryInterface } from 'sequelize';

export async function up(qi: QueryInterface): Promise<void> {
  if (!(await qi.describeTable('users')).rental_staff) {
    await qi.addColumn('users', 'rental_staff', {
      type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false,
    });
  }
}

export async function down(qi: QueryInterface): Promise<void> {
  await qi.removeColumn('users', 'rental_staff');
}
