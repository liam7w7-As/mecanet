import { DataTypes } from 'sequelize';

import type { QueryInterface } from 'sequelize';

export async function up(qi: QueryInterface): Promise<void> {
  if (!(await qi.showAllTables()).map(String).includes('catalog_product_images')) {
    await qi.createTable('catalog_product_images', {
      id: { type: DataTypes.STRING(36), primaryKey: true, allowNull: false },
      catalog_item_id: { type: DataTypes.INTEGER, allowNull: false, references: { model: 'catalog_items', key: 'id' }, onDelete: 'CASCADE' },
      request_id: { type: DataTypes.STRING(36), allowNull: false },
      position: { type: DataTypes.INTEGER, allowNull: false },
      request_main_index: { type: DataTypes.INTEGER, allowNull: true },
      nombre: { type: DataTypes.STRING(150), allowNull: false },
      storage_key: { type: DataTypes.STRING(255), allowNull: false },
      sha256: { type: DataTypes.STRING(64), allowNull: false },
      created_by: { type: DataTypes.INTEGER, allowNull: false },
      is_main: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      removed_at: { type: DataTypes.DATE, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false },
      updated_at: { type: DataTypes.DATE, allowNull: false },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
  }
  const indexes = await qi.showIndex('catalog_product_images') as Array<{ name: string }>;
  if (!indexes.some(({ name }) => name === 'catalog_product_images_catalog_idx')) {
    await qi.addIndex('catalog_product_images', ['catalog_item_id'], { name: 'catalog_product_images_catalog_idx' });
  }
  if (!indexes.some(({ name }) => name === 'catalog_product_images_request_position_unique')) {
    await qi.addIndex('catalog_product_images', ['request_id', 'position'], { name: 'catalog_product_images_request_position_unique', unique: true });
  }
}

export async function down(qi: QueryInterface): Promise<void> {
  await qi.dropTable('catalog_product_images');
}
