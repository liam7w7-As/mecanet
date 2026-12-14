import { DataTypes } from 'sequelize';

import type { QueryInterface } from 'sequelize';

export async function up(qi: QueryInterface): Promise<void> {
  if (!(await qi.showAllTables()).includes('rental_customers')) {
    await qi.createTable('rental_customers', {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      nombre: { type: DataTypes.STRING(180), allowNull: false },
      rut: { type: DataTypes.STRING(20), allowNull: true },
      email: { type: DataTypes.STRING(180), allowNull: false },
      telefono: { type: DataTypes.STRING(30), allowNull: false },
      created_at: { type: DataTypes.DATE, allowNull: false },
      updated_at: { type: DataTypes.DATE, allowNull: false },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
  }
  const indexes = await qi.showIndex('rental_customers') as Array<{ name: string }>;
  if (!indexes.some(({ name }) => name === 'rental_customers_rut_unique')) {
    await qi.addIndex('rental_customers', ['rut'], { unique: true, name: 'rental_customers_rut_unique' });
  }
}
