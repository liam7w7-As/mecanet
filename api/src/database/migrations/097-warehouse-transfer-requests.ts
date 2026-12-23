import { DataTypes } from 'sequelize';

import type { QueryInterface } from 'sequelize';

const table = 'warehouse_transfer_requests';
const requestIndex = 'warehouse_transfer_requests_request_id_idx';
const reference = (model: string, onDelete = 'RESTRICT') => ({
  type: DataTypes.INTEGER, allowNull: onDelete === 'SET NULL',
  references: { model, key: 'id' }, onDelete, onUpdate: 'CASCADE',
});

export async function up(qi: QueryInterface): Promise<void> {
  if (!(await qi.showAllTables()).map(String).includes(table)) {
    await qi.createTable(table, {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      work_order_request_id: reference('work_order_requests', 'CASCADE'),
      catalog_item_id: reference('catalog_items'),
      origin_warehouse_id: reference('warehouses'),
      destination_warehouse_id: reference('warehouses'),
      cantidad: { type: DataTypes.INTEGER, allowNull: false },
      estado: { type: DataTypes.ENUM('pendiente', 'entregada', 'rechazada'), allowNull: false },
      requested_by: reference('users', 'SET NULL'),
      reviewed_by: reference('users', 'SET NULL'),
      reviewed_at: { type: DataTypes.DATE, allowNull: true },
      referencia: { type: DataTypes.STRING(120), allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false },
      updated_at: { type: DataTypes.DATE, allowNull: false },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
  }
  const indexes = await qi.showIndex(table) as Array<{ name: string }>;
  if (!indexes.some(({ name }) => name === requestIndex)) {
    await qi.addIndex(table, ['work_order_request_id', 'id'], { name: requestIndex });
  }
}

export async function down(qi: QueryInterface): Promise<void> {
  if ((await qi.showAllTables()).map(String).includes(table)) await qi.dropTable(table);
}
