import { createDefaultRentalConfiguration } from '@unithor/shared';
import { DataTypes, QueryTypes } from 'sequelize';

import type { QueryInterface } from 'sequelize';

const options = { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' };
const dates = {
  created_at: { type: DataTypes.DATE, allowNull: false },
  updated_at: { type: DataTypes.DATE, allowNull: false },
};
const editor = {
  type: DataTypes.INTEGER, allowNull: true, references: { model: 'users', key: 'id' },
  onDelete: 'SET NULL' as const, onUpdate: 'CASCADE' as const,
};

/** Additive and retryable: existing configuration and resource files are never replaced. */
export async function up(qi: QueryInterface): Promise<void> {
  const tables = new Set((await qi.showAllTables()).map(String));
  if (!tables.has('rental_configurations')) {
    await qi.createTable('rental_configurations', {
      id: { type: DataTypes.INTEGER, allowNull: false, primaryKey: true },
      revision: { type: DataTypes.INTEGER, allowNull: false },
      configuration: { type: DataTypes.JSON, allowNull: false },
      updated_by: editor,
      ...dates,
    }, options);
  }
  if (!tables.has('rental_resources')) {
    await qi.createTable('rental_resources', {
      id: { type: DataTypes.INTEGER, allowNull: false, primaryKey: true, autoIncrement: true },
      revision: { type: DataTypes.INTEGER, allowNull: false },
      nombre: { type: DataTypes.STRING(150), allowNull: false },
      categoria: { type: DataTypes.STRING(24), allowNull: false },
      envios: { type: DataTypes.JSON, allowNull: false },
      activo: { type: DataTypes.BOOLEAN, allowNull: false },
      storage_key: { type: DataTypes.STRING(255), allowNull: false },
      filename: { type: DataTypes.STRING(255), allowNull: false },
      mime_type: { type: DataTypes.STRING(80), allowNull: false },
      size_bytes: { type: DataTypes.INTEGER, allowNull: false },
      sample_key: { type: DataTypes.STRING(24), allowNull: true },
      updated_by: editor,
      ...dates,
    }, options);
  }
  // Also recover a process interrupted between CREATE TABLE and CREATE INDEX.
  const indexes = await qi.showIndex('rental_resources') as Array<{ name: string }>;
  if (!indexes.some((index) => index.name === 'rental_resources_sample_key_unique')) {
    await qi.addIndex('rental_resources', ['sample_key'], { name: 'rental_resources_sample_key_unique', unique: true });
  }
  await qi.sequelize.query(
    'INSERT IGNORE INTO rental_configurations (id, revision, configuration, created_at, updated_at) VALUES (1, 1, :configuration, NOW(), NOW())',
    { replacements: { configuration: JSON.stringify(createDefaultRentalConfiguration()) }, type: QueryTypes.INSERT },
  );
}

export async function down(qi: QueryInterface): Promise<void> {
  await qi.dropTable('rental_resources');
  await qi.dropTable('rental_configurations');
}
