import { NOTIFICATION_TYPES } from '@unithor/shared';
import { DataTypes, QueryTypes } from 'sequelize';

import type { QueryInterface } from 'sequelize';

export async function up(qi: QueryInterface): Promise<void> {
  const table = 'work_order_requests';
  const column = 'source_work_order_item_id';
  const fields = await qi.describeTable(table);
  if (!fields[column]) {
    await qi.addColumn(table, column, {
      type: DataTypes.INTEGER, allowNull: true, references: { model: 'work_order_items', key: 'id' },
      onDelete: 'SET NULL', onUpdate: 'CASCADE',
    });
  }
  const indexes = await qi.showIndex(table) as Array<{ fields: Array<{ attribute: string }> }>;
  if (!indexes.some(index => index.fields[0]?.attribute === column)) {
    await qi.addIndex(table, [column], { name: 'work_order_requests_source_item_idx' });
  }

  const [tipo] = await qi.sequelize.query<{ definition: string }>(
    "SELECT COLUMN_TYPE AS definition FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notifications' AND COLUMN_NAME = 'tipo'",
    { type: QueryTypes.SELECT },
  );
  if (!tipo?.definition.startsWith('enum(')) return;
  const existing = Array.from(tipo.definition.matchAll(/'([^']+)'/g), match => match[1]);
  const missing = NOTIFICATION_TYPES.filter(type => !existing.includes(type));
  if (missing.length) {
    await qi.changeColumn('notifications', 'tipo', {
      type: DataTypes.ENUM(...existing, ...missing), allowNull: false,
    });
  }
}
