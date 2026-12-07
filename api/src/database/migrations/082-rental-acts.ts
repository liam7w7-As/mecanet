import { DataTypes } from 'sequelize';

import type { QueryInterface } from 'sequelize';

const options = { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' };
const reservation = {
  type: DataTypes.INTEGER, allowNull: false, primaryKey: true,
  references: { model: 'rental_reservations', key: 'id' }, onDelete: 'RESTRICT' as const,
};
const stage = { type: DataTypes.STRING(16), allowNull: false, primaryKey: true };
const actor = (onDelete: 'RESTRICT' | 'SET NULL') => ({
  type: DataTypes.INTEGER, allowNull: true, references: { model: 'users', key: 'id' }, onDelete,
});
const dates = {
  created_at: { type: DataTypes.DATE, allowNull: false },
  updated_at: { type: DataTypes.DATE, allowNull: false },
};

/** Additive, retryable, and deliberately independent of permissions and booking state. */
export async function up(qi: QueryInterface): Promise<void> {
  const tables = (await qi.showAllTables()).map(String);
  if (!tables.includes('rental_acts')) {
    await qi.createTable('rental_acts', {
      reservation_id: { ...reservation }, stage: { ...stage },
      revision: { type: DataTypes.INTEGER, allowNull: false },
      estado: { type: DataTypes.STRING(16), allowNull: false },
      campos: { type: DataTypes.JSON, allowNull: false },
      expected_photo_slots: { type: DataTypes.JSON, allowNull: false },
      snapshot: { type: DataTypes.JSON, allowNull: true },
      confirmed_at: { type: DataTypes.DATE, allowNull: true },
      confirmed_by: actor('RESTRICT'), updated_by: actor('SET NULL'), ...dates,
    }, options);
  }
  if (!tables.includes('rental_act_photos')) {
    await qi.createTable('rental_act_photos', {
      reservation_id: { ...reservation }, stage: { ...stage },
      slot: { type: DataTypes.INTEGER, allowNull: false, primaryKey: true },
      revision: { type: DataTypes.INTEGER, allowNull: false },
      storage_key: { type: DataTypes.STRING(255), allowNull: false },
      mime_type: { type: DataTypes.STRING(80), allowNull: false },
      size_bytes: { type: DataTypes.INTEGER, allowNull: false },
      uploaded_by: actor('SET NULL'), ...dates,
    }, options);
  }
  // Separate step also repairs a boot interrupted between table creation and its FK.
  const foreignKeys = await qi.getForeignKeyReferencesForTable('rental_act_photos') as Array<{ constraintName?: string }>;
  if (!foreignKeys.some((key) => key.constraintName === 'rental_act_photos_act_fk')) {
    // Sequelize supports composite references.fields at runtime; its v6 public
    // declaration only describes a single references.field. Cast only at that boundary.
    const constraint = {
      type: 'foreign key', name: 'rental_act_photos_act_fk', fields: ['reservation_id', 'stage'],
      references: { table: 'rental_acts', fields: ['reservation_id', 'stage'] },
      onDelete: 'RESTRICT', onUpdate: 'RESTRICT',
    } as const;
    await qi.addConstraint('rental_act_photos', constraint as unknown as Parameters<QueryInterface['addConstraint']>[1]);
  }
}

export async function down(qi: QueryInterface): Promise<void> {
  await qi.dropTable('rental_act_photos');
  await qi.dropTable('rental_acts');
}
