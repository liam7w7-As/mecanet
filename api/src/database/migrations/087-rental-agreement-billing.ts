import { DataTypes } from 'sequelize';

import type { QueryInterface } from 'sequelize';

const periods = 'rental_agreement_billing_periods';
const payments = 'rental_agreement_billing_payments';
const options = { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' };
const common = {
  id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
  monto: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  created_at: { type: DataTypes.DATE, allowNull: false },
  updated_at: { type: DataTypes.DATE, allowNull: false },
};

async function ensureIndex(qi: QueryInterface, table: string, fields: string[], name: string, unique = false): Promise<void> {
  const indexes = await qi.showIndex(table) as Array<{ name: string }>;
  if (!indexes.some((index) => index.name === name)) await qi.addIndex(table, fields, { name, unique });
}

export async function up(qi: QueryInterface): Promise<void> {
  const tables = await qi.showAllTables();
  if (!tables.includes(periods)) await qi.createTable(periods, {
    ...common,
    reservation_id: { type: DataTypes.INTEGER, allowNull: false, references: { model: 'rental_reservations', key: 'id' }, onDelete: 'RESTRICT' },
    desde: { type: DataTypes.DATEONLY, allowNull: false },
    hasta: { type: DataTypes.DATEONLY, allowNull: false },
    facturar_at: { type: DataTypes.DATEONLY, allowNull: false },
    invoice_folio: { type: DataTypes.STRING(100), allowNull: true },
    invoice_fecha: { type: DataTypes.DATEONLY, allowNull: true },
    invoice_actor_id: { type: DataTypes.INTEGER, allowNull: true },
    invoice_storage_key: { type: DataTypes.STRING(255), allowNull: true },
    invoice_sha256: { type: DataTypes.STRING(64), allowNull: true },
  }, options);
  await ensureIndex(qi, periods, ['reservation_id', 'desde'], 'rental_agreement_period_start_unique', true);

  if (!tables.includes(payments)) await qi.createTable(payments, {
    ...common,
    period_id: { type: DataTypes.INTEGER, allowNull: false, references: { model: periods, key: 'id' }, onDelete: 'RESTRICT' },
    request_id: { type: DataTypes.STRING(36), allowNull: false },
    fecha: { type: DataTypes.DATEONLY, allowNull: false },
    metodo: { type: DataTypes.STRING(16), allowNull: false },
    referencia: { type: DataTypes.STRING(100), allowNull: false },
    actor_id: { type: DataTypes.INTEGER, allowNull: false },
    proof_storage_key: { type: DataTypes.STRING(255), allowNull: false },
    proof_mime_type: { type: DataTypes.STRING(80), allowNull: false },
    proof_sha256: { type: DataTypes.STRING(64), allowNull: false },
  }, options);
  await ensureIndex(qi, payments, ['request_id'], 'rental_agreement_payment_request_unique', true);
  await ensureIndex(qi, payments, ['period_id'], 'rental_agreement_payment_period_idx');
}

// Preserve financial evidence on application rollback.
export async function down(_qi: QueryInterface): Promise<void> {}
