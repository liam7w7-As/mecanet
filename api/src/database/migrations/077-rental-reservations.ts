import { DataTypes, QueryTypes } from 'sequelize';

import type { QueryInterface } from 'sequelize';

const modules = ['taller', 'comercial', 'finanzas', 'flota', 'almacen', 'compras', 'admin', 'cotizaciones_dp', 'mi_menu', 'rent_a_car'];
const timestamps = {
  created_at: { type: DataTypes.DATE, allowNull: false },
  updated_at: { type: DataTypes.DATE, allowNull: false },
};
const vehicleReference = {
  type: DataTypes.INTEGER, allowNull: false, references: { model: 'fleet_vehicles', key: 'id' },
};

export async function ensureRentalTables(queryInterface: QueryInterface): Promise<void> {
  const tables = await queryInterface.showAllTables();
  const options = { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' };
  if (!tables.includes('rental_tariffs')) {
    await queryInterface.createTable('rental_tariffs', {
      fleet_vehicle_id: { ...vehicleReference, primaryKey: true, onDelete: 'CASCADE' },
      tarifa: { type: DataTypes.JSON, allowNull: false },
      ...timestamps,
    }, options);
  }
  if (!tables.includes('rental_reservations')) {
    await queryInterface.createTable('rental_reservations', {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      request_id: { type: DataTypes.STRING(36), allowNull: false },
      fleet_vehicle_id: { ...vehicleReference, onDelete: 'RESTRICT' },
      client_id: { type: DataTypes.INTEGER, allowNull: true, references: { model: 'clients', key: 'id' }, onDelete: 'SET NULL' },
      created_by: { type: DataTypes.INTEGER, allowNull: false },
      patente: { type: DataTypes.STRING(15), allowNull: false },
      nombre: { type: DataTypes.STRING(180), allowNull: false },
      detalle: { type: DataTypes.JSON, allowNull: false },
      retiro_at: { type: DataTypes.DATE, allowNull: false },
      devolucion_at: { type: DataTypes.DATE, allowNull: false },
      entregado_at: { type: DataTypes.DATE },
      devuelto_at: { type: DataTypes.DATE },
      cancelado_at: { type: DataTypes.DATE },
      deposito: { type: DataTypes.JSON },
      deposito_informado_at: { type: DataTypes.DATE },
      deposito_confirmado_at: { type: DataTypes.DATE },
      deposito_rechazado: { type: DataTypes.STRING(300) },
      deposito_revisado_por: { type: DataTypes.INTEGER },
      ...timestamps,
    }, options);
  }
  const indexes = await queryInterface.showIndex('rental_reservations') as Array<{ name: string }>;
  if (!indexes.some((index) => index.name === 'rental_reservations_request_idx')) {
    await queryInterface.addIndex('rental_reservations', ['request_id'], {
      name: 'rental_reservations_request_idx', unique: true,
    });
  }
  if (!indexes.some((index) => index.name === 'rental_reservations_schedule_idx')) {
    await queryInterface.addIndex('rental_reservations', ['fleet_vehicle_id', 'retiro_at', 'devolucion_at'], {
      name: 'rental_reservations_schedule_idx',
    });
  }

}

export async function up(queryInterface: QueryInterface): Promise<void> {
  await ensureRentalTables(queryInterface);
  const permissions = await queryInterface.describeTable('permissions');
  if (!permissions.modulo.type.includes("'rent_a_car'")) {
    await queryInterface.changeColumn('permissions', 'modulo', {
      type: DataTypes.ENUM(...modules), allowNull: false,
    });
  }
  await queryInterface.sequelize.query(
    `INSERT IGNORE INTO permissions (modulo, accion, created_at, updated_at)
     VALUES ('rent_a_car', 'read', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
            ('rent_a_car', 'create', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
            ('rent_a_car', 'update', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
            ('rent_a_car', 'export', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
    { type: QueryTypes.INSERT },
  );
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.sequelize.query(
    "DELETE FROM customer_emails WHERE kind = 'rental_reservation'",
  );
  await queryInterface.sequelize.query(
    "DELETE rp FROM role_permissions rp JOIN permissions p ON rp.permission_id = p.id WHERE p.modulo = 'rent_a_car'",
  );
  await queryInterface.bulkDelete('permissions', { modulo: 'rent_a_car' });
  await queryInterface.changeColumn('permissions', 'modulo', {
    type: DataTypes.ENUM(...modules.slice(0, -1)), allowNull: false,
  });
  await queryInterface.dropTable('rental_reservations');
  await queryInterface.dropTable('rental_tariffs');
}
