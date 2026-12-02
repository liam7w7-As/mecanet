import { DataTypes, QueryTypes } from 'sequelize';

import type { QueryInterface } from 'sequelize';

// Frozen for future migrations. Append to preserve the order of the existing ENUM values.
const modules = ['taller', 'comercial', 'finanzas', 'flota', 'almacen', 'compras', 'admin', 'cotizaciones_dp', 'mi_menu'] as const;
const added = {
  cotizaciones_dp: ['read', 'create', 'update', 'delete', 'export'],
  mi_menu: ['read', 'update'],
};

export async function up(queryInterface: QueryInterface): Promise<void> {
  const { sequelize } = queryInterface;
  const columns = await queryInterface.describeTable('permissions');
  if (!columns.modulo.type.includes("'cotizaciones_dp'") || !columns.modulo.type.includes("'mi_menu'")) {
    await queryInterface.changeColumn('permissions', 'modulo', { type: DataTypes.ENUM(...modules), allowNull: false });
  }

  await sequelize.transaction(async (transaction) => {
    for (const [module, actions] of Object.entries(added)) {
      for (const action of actions) {
        const replacements = { module, action };
        const [, inserted] = await sequelize.query(
          `INSERT IGNORE INTO permissions (modulo, accion, created_at, updated_at)
           VALUES (:module, :action, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
          { type: QueryTypes.INSERT, replacements, transaction },
        );
        // Copy existing access only on first introduction, preserving later edits in the matrix.
        if (!inserted) continue;
        await sequelize.query(`
          INSERT INTO role_permissions (role_id, permission_id)
          SELECT r.id, p.id FROM roles r
          JOIN permissions p ON p.modulo = :module AND p.accion = :action
          WHERE :module = 'mi_menu' OR EXISTS (
            SELECT 1 FROM role_permissions rp JOIN permissions old ON old.id = rp.permission_id
            WHERE rp.role_id = r.id AND old.modulo = 'comercial' AND old.accion = :action
          )`, { replacements, transaction });
      }
    }
  });
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.sequelize.transaction(async (transaction) => {
    const { sequelize } = queryInterface;
    await sequelize.query(`DELETE rp FROM role_permissions rp JOIN permissions p ON rp.permission_id = p.id
      WHERE p.modulo IN ('cotizaciones_dp', 'mi_menu')`, { transaction });
    await queryInterface.bulkDelete('permissions', { modulo: Object.keys(added) }, { transaction });
  });
  await queryInterface.changeColumn('permissions', 'modulo', {
    type: DataTypes.ENUM(...modules.slice(0, -2)), allowNull: false,
  });
}
