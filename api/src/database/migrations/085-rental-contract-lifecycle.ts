import { DataTypes } from 'sequelize';

import type { QueryInterface } from 'sequelize';

/** Additive and retryable. No synthetic signatures or guarantee confirmations are generated. */
export async function up(qi: QueryInterface): Promise<void> {
  const contractColumns = await qi.describeTable('rental_contracts');
  const columns = {
    estado: { type: DataTypes.STRING(24), allowNull: false, defaultValue: 'borrador' },
    tipo: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'normal' },
    garantia_estado: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'pendiente' },
    garantia_retenida_at: { type: DataTypes.DATE, allowNull: true }, garantia_liberada_at: { type: DataTypes.DATE, allowNull: true },
    garantia_retenida_por: { type: DataTypes.INTEGER, allowNull: true }, garantia_liberada_por: { type: DataTypes.INTEGER, allowNull: true },
    garantia_liberacion_referencia: { type: DataTypes.STRING(100), allowNull: true },
    signed_at: { type: DataTypes.DATE, allowNull: true }, signed_by: { type: DataTypes.INTEGER, allowNull: true },
    signature_storage_key: { type: DataTypes.STRING(255), allowNull: true }, signature_sha256: { type: DataTypes.STRING(64), allowNull: true },
    signed_snapshot: { type: DataTypes.JSON, allowNull: true },
  };
  for (const [name, definition] of Object.entries(columns)) if (!contractColumns[name]) await qi.addColumn('rental_contracts', name, definition);
  const bookingColumns = await qi.describeTable('rental_reservations');
  for (const column of ['no_show_at', 'deposito_perdido_at']) if (!bookingColumns[column]) await qi.addColumn('rental_reservations', column, { type: DataTypes.DATE, allowNull: true });
  const actColumns = await qi.describeTable('rental_acts');
  for (const [name, definition] of Object.entries({
    signed_at: { type: DataTypes.DATE, allowNull: true }, signer_name: { type: DataTypes.STRING(180), allowNull: true },
    signature_storage_key: { type: DataTypes.STRING(255), allowNull: true }, signature_sha256: { type: DataTypes.STRING(64), allowNull: true },
  })) if (!actColumns[name]) await qi.addColumn('rental_acts', name, definition);
  const tables = new Set((await qi.showAllTables()).map(String));
  const common = {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
    reservation_id: { type: DataTypes.INTEGER, allowNull: false, references: { model: 'rental_reservations', key: 'id' }, onDelete: 'RESTRICT' as const },
    actor_id: { type: DataTypes.INTEGER, allowNull: true },
    created_at: { type: DataTypes.DATE, allowNull: false }, updated_at: { type: DataTypes.DATE, allowNull: false },
  };
  for (const table of ['rental_contract_payments', 'rental_contract_charges']) {
    if (!tables.has(table)) await qi.createTable(table, {
      ...common, request_id: { type: DataTypes.STRING(36), allowNull: false }, monto: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      ...(table === 'rental_contract_payments' ? {
        metodo: { type: DataTypes.STRING(16), allowNull: false }, referencia: { type: DataTypes.STRING(100), allowNull: false }, notas: { type: DataTypes.STRING(500), allowNull: false },
      } : { nombre: { type: DataTypes.STRING(180), allowNull: false } }),
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    const name = `${table}_request_unique`;
    const indexes = await qi.showIndex(table) as Array<{ name: string }>;
    if (!indexes.some((index) => index.name === name)) await qi.addIndex(table, ['request_id'], { name, unique: true });
  }
  if (!tables.has('rental_contract_events')) {
    const { updated_at: _updated, ...eventColumns } = common;
    await qi.createTable('rental_contract_events', { ...eventColumns,
      request_id: { type: DataTypes.STRING(36), allowNull: true }, kind: { type: DataTypes.STRING(60), allowNull: false }, detail: { type: DataTypes.JSON, allowNull: false },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
  }
  const eventIndexes = await qi.showIndex('rental_contract_events') as Array<{ name: string }>;
  if (!eventIndexes.some((index) => index.name === 'rental_contract_events_request_unique'))
    await qi.addIndex('rental_contract_events', ['request_id'], { name: 'rental_contract_events_request_unique', unique: true });
}

/** Preserve signed evidence and financial records when rolling the application back. */
export async function down(_qi: QueryInterface): Promise<void> {}
