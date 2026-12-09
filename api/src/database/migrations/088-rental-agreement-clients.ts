import { DataTypes, QueryTypes } from 'sequelize';

import type { QueryInterface } from 'sequelize';

export async function up(qi: QueryInterface): Promise<void> {
  const sql = qi.sequelize;
  if (!(await qi.showAllTables()).includes('rental_agreement_clients')) {
    await qi.createTable('rental_agreement_clients', {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      nombre: { type: DataTypes.STRING(180), allowNull: false },
      rut: { type: DataTypes.STRING(20), allowNull: true },
      rut_key: { type: DataTypes.STRING(20), allowNull: true },
      email: { type: DataTypes.STRING(180), allowNull: true },
      telefono: { type: DataTypes.STRING(30), allowNull: true },
      direccion: { type: DataTypes.STRING(220), allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false },
      updated_at: { type: DataTypes.DATE, allowNull: false },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
  }
  const indexes = await qi.showIndex('rental_agreement_clients') as Array<{ name: string }>;
  if (!indexes.some(({ name }) => name === 'rental_agreement_client_rut_unique')) {
    await qi.addIndex('rental_agreement_clients', ['rut_key'], { unique: true, name: 'rental_agreement_client_rut_unique' });
  }
  if (!(await qi.describeTable('rental_reservations')).agreement_client_id) {
    await qi.addColumn('rental_reservations', 'agreement_client_id', {
      type: DataTypes.INTEGER, allowNull: true, references: { model: 'rental_agreement_clients', key: 'id' }, onDelete: 'RESTRICT',
    });
  }

  const keys = await sql.query<{ name: string; parent: string }>(`
    SELECT DISTINCT CONSTRAINT_NAME AS name, REFERENCED_TABLE_NAME AS parent
    FROM information_schema.KEY_COLUMN_USAGE
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'rental_agreements'
      AND COLUMN_NAME = 'client_id' AND REFERENCED_TABLE_NAME IS NOT NULL
  `, { type: QueryTypes.SELECT });

  if (!keys.some(({ parent }) => parent === 'rental_agreement_clients') || keys.some(({ parent }) => parent === 'clients')) {
    await sql.transaction(async (transaction) => {
      // Reuse the convenio IDs so approvals, document URLs and payment histories still resolve.
      await sql.query(`
        INSERT INTO rental_agreement_clients (id, nombre, rut, email, telefono, direccion, created_at, updated_at)
        SELECT c.id, c.nombre, NULLIF(UPPER(REPLACE(REPLACE(REPLACE(TRIM(c.rut), '.', ''), '-', ''), ' ', '')), ''),
          c.email, c.telefono, LEFT(c.direccion, 220), NOW(), NOW()
        FROM rental_agreements a
        JOIN clients c ON c.id = a.client_id
        LEFT JOIN rental_agreement_clients rc ON rc.id = a.client_id
        WHERE rc.id IS NULL
      `, { transaction });
      await sql.query(`
        UPDATE rental_reservations r
        JOIN rental_contracts t ON t.reservation_id = r.id AND t.tipo = 'convenio'
        JOIN rental_agreement_clients rc ON rc.id = r.client_id
        SET r.agreement_client_id = rc.id, r.client_id = NULL
        WHERE r.agreement_client_id IS NULL
      `, { transaction });
    });
    for (const { name, parent } of keys) {
      if (parent === 'clients') await qi.removeConstraint('rental_agreements', name);
    }
    if (!keys.some(({ parent }) => parent === 'rental_agreement_clients')) {
      await qi.addConstraint('rental_agreements', {
        fields: ['client_id'], type: 'foreign key', name: 'rental_agreement_dedicated_client_fk',
        references: { table: 'rental_agreement_clients', field: 'id' }, onDelete: 'RESTRICT', onUpdate: 'RESTRICT',
      });
    }
  }
}

/** The isolated customer records and their payment history survive an application rollback. */
export async function down(_qi: QueryInterface): Promise<void> {}
