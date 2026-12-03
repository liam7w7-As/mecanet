import { DataTypes } from 'sequelize';

import type { QueryInterface } from 'sequelize';

const options = { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' };
const reservationReference = {
  type: DataTypes.INTEGER, allowNull: false,
  references: { model: 'rental_reservations', key: 'id' }, onDelete: 'RESTRICT' as const,
};
const dates = {
  created_at: { type: DataTypes.DATE, allowNull: false },
  updated_at: { type: DataTypes.DATE, allowNull: false },
};

export async function up(queryInterface: QueryInterface): Promise<void> {
  const tables = await queryInterface.showAllTables();
  if (!tables.includes('rental_contracts')) {
    await queryInterface.createTable('rental_contracts', {
      reservation_id: { ...reservationReference, primaryKey: true },
      campos: { type: DataTypes.JSON, allowNull: false },
      revision: { type: DataTypes.INTEGER, allowNull: false },
      updated_by: { type: DataTypes.INTEGER, allowNull: false },
      ...dates,
    }, options);
  }
  if (!tables.includes('rental_documents')) {
    await queryInterface.createTable('rental_documents', {
      reservation_id: { ...reservationReference, primaryKey: true },
      tipo: { type: DataTypes.STRING(24), allowNull: false, primaryKey: true },
      storage_key: { type: DataTypes.STRING(255), allowNull: false },
      mime_type: { type: DataTypes.STRING(80), allowNull: false },
      size_bytes: { type: DataTypes.INTEGER, allowNull: false },
      revision: { type: DataTypes.INTEGER, allowNull: false },
      uploaded_by: { type: DataTypes.INTEGER, allowNull: false },
      ...dates,
    }, options);
  }
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.dropTable('rental_documents');
  await queryInterface.dropTable('rental_contracts');
}
