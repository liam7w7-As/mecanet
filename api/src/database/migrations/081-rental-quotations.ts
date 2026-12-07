import { DataTypes } from 'sequelize';

import type { QueryInterface } from 'sequelize';

/** Additive and retryable; this migration never changes permissions or existing quotes. */
export async function up(qi: QueryInterface): Promise<void> {
  const tables = (await qi.showAllTables()).map(String);
  if (!tables.includes('rental_quotations')) {
    await qi.createTable('rental_quotations', {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      request_id: { type: DataTypes.STRING(36), allowNull: false },
      revision: { type: DataTypes.INTEGER, allowNull: false },
      fleet_vehicle_id: {
        type: DataTypes.INTEGER, allowNull: false, references: { model: 'fleet_vehicles', key: 'id' }, onDelete: 'RESTRICT',
      },
      client_id: {
        type: DataTypes.INTEGER, allowNull: true, references: { model: 'clients', key: 'id' }, onDelete: 'SET NULL',
      },
      created_by: {
        type: DataTypes.INTEGER, allowNull: false, references: { model: 'users', key: 'id' }, onDelete: 'RESTRICT',
      },
      input: { type: DataTypes.JSON, allowNull: false },
      detalle: { type: DataTypes.JSON, allowNull: false },
      cancelled_at: { type: DataTypes.DATE, allowNull: true },
      reservation_id: {
        type: DataTypes.INTEGER, allowNull: true, references: { model: 'rental_reservations', key: 'id' }, onDelete: 'RESTRICT',
      },
      created_at: { type: DataTypes.DATE, allowNull: false },
      updated_at: { type: DataTypes.DATE, allowNull: false },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
  }
  // Recover interrupted boots that created the table but not every index.
  const indexes = await qi.showIndex('rental_quotations') as Array<{ name: string }>;
  for (const index of [
    { name: 'rental_quotations_request_unique', fields: ['request_id'], unique: true },
    { name: 'rental_quotations_reservation_unique', fields: ['reservation_id'], unique: true },
    { name: 'rental_quotations_created_idx', fields: ['created_at', 'id'], unique: false },
  ]) {
    if (!indexes.some(({ name }) => name === index.name)) {
      await qi.addIndex('rental_quotations', index.fields, { name: index.name, unique: index.unique });
    }
  }
}

export async function down(qi: QueryInterface): Promise<void> {
  await qi.dropTable('rental_quotations');
}
