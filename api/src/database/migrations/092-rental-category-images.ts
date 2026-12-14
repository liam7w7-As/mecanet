import { DataTypes } from 'sequelize';

import type { QueryInterface } from 'sequelize';

/** Additive and retryable. Category images are separate from actual fleet vehicle photos. */
export async function up(qi: QueryInterface): Promise<void> {
  const tables = (await qi.showAllTables()).map(String);
  if (!tables.includes('rental_category_images')) {
    await qi.createTable('rental_category_images', {
      id: { type: DataTypes.STRING(36), primaryKey: true, allowNull: false },
      category_id: { type: DataTypes.STRING(60), allowNull: false },
      request_id: { type: DataTypes.STRING(36), allowNull: false },
      position: { type: DataTypes.INTEGER, allowNull: false },
      nombre: { type: DataTypes.STRING(150), allowNull: false },
      storage_key: { type: DataTypes.STRING(255), allowNull: false },
      sha256: { type: DataTypes.STRING(64), allowNull: false },
      created_by: { type: DataTypes.INTEGER, allowNull: false },
      archived_at: { type: DataTypes.DATE, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false },
      updated_at: { type: DataTypes.DATE, allowNull: false },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
  }
  const indexes = await qi.showIndex('rental_category_images') as Array<{ name: string }>;
  if (!indexes.some(({ name }) => name === 'rental_category_images_category_idx')) {
    await qi.addIndex('rental_category_images', ['category_id'], { name: 'rental_category_images_category_idx' });
  }
  if (!indexes.some(({ name }) => name === 'rental_category_images_request_position_unique')) {
    await qi.addIndex('rental_category_images', ['request_id', 'position'], {
      name: 'rental_category_images_request_position_unique', unique: true,
    });
  }
}

export async function down(qi: QueryInterface): Promise<void> {
  await qi.dropTable('rental_category_images');
}
