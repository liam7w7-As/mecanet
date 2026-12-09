import { DataTypes } from 'sequelize';

import type { QueryInterface } from 'sequelize';

const options = { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' };
const reference = (model: string, key = 'id', allowNull = false) => ({
  type: DataTypes.INTEGER, allowNull, references: { model, key }, onDelete: 'RESTRICT' as const,
});
const id = { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false };
const createdAt = { type: DataTypes.DATE, allowNull: false };

export async function up(qi: QueryInterface): Promise<void> {
  const tables = new Set((await qi.showAllTables()).map(String));
  if (!tables.has('rental_agreements')) {
    await qi.createTable('rental_agreements', {
      client_id: { ...reference('clients'), primaryKey: true },
      estado: { type: DataTypes.STRING(24), allowNull: false, defaultValue: 'pendiente_finanzas' },
      registered_by: reference('users'),
      finance_approved_by: reference('users', 'id', true),
      admin_approved_by: reference('users', 'id', true),
      approved_at: { type: DataTypes.DATE, allowNull: true },
      created_at: createdAt,
      updated_at: { type: DataTypes.DATE, allowNull: false },
    }, options);
  }
  if (!tables.has('rental_agreement_decisions')) {
    await qi.createTable('rental_agreement_decisions', {
      id,
      client_id: reference('rental_agreements', 'client_id'),
      etapa: { type: DataTypes.STRING(16), allowNull: false },
      decision: { type: DataTypes.STRING(16), allowNull: false },
      motivo: { type: DataTypes.STRING(500), allowNull: true },
      actor_id: reference('users'),
      created_at: createdAt,
    }, options);
  }
  if (!tables.has('rental_agreement_documents')) {
    await qi.createTable('rental_agreement_documents', {
      id,
      client_id: reference('rental_agreements', 'client_id'),
      nombre: { type: DataTypes.STRING(180), allowNull: false },
      storage_key: { type: DataTypes.STRING(255), allowNull: false },
      mime_type: { type: DataTypes.STRING(80), allowNull: false },
      uploaded_by: reference('users'),
      created_at: createdAt,
    }, options);
  }
}

/** Keep approval history and document references available on application rollback. */
export async function down(_qi: QueryInterface): Promise<void> {}
