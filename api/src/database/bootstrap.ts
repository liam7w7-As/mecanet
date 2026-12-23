import bcrypt from 'bcrypt';
import { DataTypes } from 'sequelize';

import { up as ensureQuotationArchive } from './migrations/037-add-quotation-archive.js';
import { up as ensureQuotationCommercial } from './migrations/038-quotation-commercial-conditions.js';
import { up as ensureStartedWorkOrders } from './migrations/039-start-work-orders-without-draft.js';
import { up as ensureFleetVehicles } from './migrations/040-create-fleet-vehicles.js';
import { up as ensurePurchases } from './migrations/041-create-purchases.js';
import { up as ensureWorkOrderLabor } from './migrations/042-create-work-order-labor.js';
import { up as ensureQuotationWorkItemLinks } from './migrations/043-link-quotation-work-items.js';
import { up as ensureCustomerEmails } from './migrations/044-create-customer-emails.js';
import { up as ensureVehiclePhotos } from './migrations/049-add-vehicle-photo.js';
import { up as ensureCatalogDivisionsAndDpWorkflow } from './migrations/062-catalog-divisions-and-dp-workflow.js';
import { up as ensureDpTimeStage } from './migrations/063-dp-time-stage.js';
import { up as ensureDpConfiguration } from './migrations/064-dp-configuration.js';
import { up as ensureDpWorkSnapshots } from './migrations/065-dp-work-snapshots.js';
import { up as ensureVehicleDpClassification } from './migrations/066-vehicle-dp-classification.js';
import { up as ensureQuotationDpVehicleContext } from './migrations/067-quotation-dp-vehicle-context.js';
import { up as ensurePurchasesExpress } from './migrations/068-purchases-express.js';
import { up as ensureExpressStockReturns } from './migrations/069-express-stock-returns-and-late-expenses.js';
import { up as ensureExpressPurchaseLineOrders } from './migrations/070-express-purchase-line-orders.js';
import { up as ensureExpressPurchaseDestinations } from './migrations/071-express-purchase-destinations.js';
import { up as ensureQuotationPhoto } from './migrations/072-quotation-photo.js';
import { up as ensureQuotationPhotos } from './migrations/073-quotation-photos.js';
import { up as ensureQuotationOrigin } from './migrations/074-quotation-origin.js';
import { up as ensureModulePermissionCatalog } from './migrations/076-module-permissions.js';
import { up as ensureRentalReservations } from './migrations/077-rental-reservations.js';
import { up as ensureRentalConfiguration } from './migrations/080-rental-configuration.js';
import { up as ensureRentalQuotations } from './migrations/081-rental-quotations.js';
import { up as ensureRentalActs } from './migrations/082-rental-acts.js';
import { up as ensureRentalCategories } from './migrations/083-fleet-rental-categories.js';
import { up as ensureRentalCategoryPricing } from './migrations/084-rental-category-pricing.js';
import { up as ensureRentalContractLifecycle } from './migrations/085-rental-contract-lifecycle.js';
import { up as ensureRentalAgreements } from './migrations/086-rental-agreements.js';
import { up as ensureRentalAgreementBilling } from './migrations/087-rental-agreement-billing.js';
import { up as ensureRentalAgreementClients } from './migrations/088-rental-agreement-clients.js';
import { up as ensureRentalUf } from './migrations/089-rental-uf-and-reference-tariffs.js';
import { up as ensureRentalCustomers } from './migrations/090-rental-customers.js';
import { up as ensureCatalogAccSubcategories } from './migrations/091-catalog-acc-subcategories.js';
import { up as ensureRentalCategoryImages } from './migrations/092-rental-category-images.js';
import { up as ensureWarehouseResponsible } from './migrations/093-warehouse-responsible.js';
import { up as ensureCatalogProductImages } from './migrations/094-catalog-product-images.js';
import { up as ensureRentalStaff } from './migrations/095-rental-staff.js';
import { up as ensurePartDependencies } from './migrations/096-work-order-part-dependencies.js';
import { up as ensureTransferRequests } from './migrations/097-warehouse-transfer-requests.js';
import { sequelize } from '../config/database.js';
import { env } from '../config/env.js';
import { CatalogItem } from '../models/CatalogItem.js';
import { Permission } from '../models/Permission.js';
import { Role } from '../models/Role.js';
import { RolePermission } from '../models/RolePermission.js';
import { User } from '../models/User.js';
import { logger } from '../utils/logger.js';

const ROLES_SEED = [
  { nombre: 'desarrollador', descripcion: 'Acceso total al sistema (bypass de permisos)' },
  { nombre: 'admin', descripcion: 'Administrador general' },
  { nombre: 'jefe', descripcion: 'Jefe de taller / supervisor' },
  { nombre: 'mecanico', descripcion: 'Mecánico con acceso restringido a órdenes asignadas' },
  { nombre: 'vendedor', descripcion: 'Vendedor / asesor comercial' },
  { nombre: 'bodeguero', descripcion: 'Encargado de bodega y repuestos' },
  { nombre: 'finanzas', descripcion: 'Finanzas y contabilidad' },
] as const;

const MODULES = ['taller', 'comercial', 'finanzas', 'flota', 'almacen', 'compras', 'admin'] as const;
const ACTIONS = ['read', 'create', 'update', 'delete', 'export', 'import'] as const;

type RoleName = (typeof ROLES_SEED)[number]['nombre'];
type Module = (typeof MODULES)[number];
type Action = (typeof ACTIONS)[number];

const ROLE_PERMISSIONS_MATRIX: Record<RoleName, Partial<Record<Module, readonly Action[]>>> = {
  desarrollador: {
    taller: ACTIONS,
    comercial: ACTIONS,
    finanzas: ACTIONS,
    flota: ACTIONS,
    almacen: ACTIONS,
    compras: ACTIONS,
    admin: ACTIONS,
  },
  admin: {
    taller: ACTIONS,
    comercial: ACTIONS,
    finanzas: ACTIONS,
    flota: ACTIONS,
    almacen: ACTIONS,
    compras: ACTIONS,
    admin: ACTIONS,
  },
  jefe: {
    taller: ['read', 'create', 'update', 'delete', 'export'],
    comercial: ['read', 'create', 'update', 'delete', 'export'],
    almacen: ['read', 'create', 'update', 'export'],
    flota: ['read'],
    compras: ['read', 'create', 'update', 'export'],
    admin: ['read'],
  },
  mecanico: {
    taller: ['read', 'update'],
  },
  vendedor: {
    taller: ['read', 'create', 'update'],
    comercial: ['read', 'create', 'update', 'export'],
    almacen: ['read'],
    flota: ['read'],
  },
  bodeguero: {
    taller: ['read', 'update'],
    comercial: ['read'],
    almacen: ['read', 'create', 'update', 'export'],
    flota: ['read'],
    compras: ['read'],
  },
  finanzas: {
    comercial: ['read'],
    finanzas: ['read', 'create', 'update', 'delete', 'export'],
    compras: ['read', 'export'],
  },
};

const CATALOG_ITEMS_SEED = [
  { tipo: 'estandar' as const, codigo: null, nombre: 'Cambio de aceite', descripcion: 'Servicio estándar de cambio de aceite para motor', precio: 25000, stock: 0 },
  { tipo: 'estandar' as const, codigo: null, nombre: 'Cambio de filtro de aire', descripcion: 'Reemplazo e instalación de filtro de aire', precio: 12000, stock: 0 },
  { tipo: 'estandar' as const, codigo: null, nombre: 'Cambio de filtro de combustible', descripcion: 'Reemplazo e instalación de filtro de combustible', precio: 18000, stock: 0 },
  { tipo: 'estandar' as const, codigo: null, nombre: 'Alineación y balanceo', descripcion: 'Alineación computarizada y balanceo de 4 ruedas', precio: 35000, stock: 0 },
  { tipo: 'estandar' as const, codigo: null, nombre: 'Revisión y cambio de frenos', descripcion: 'Inspección de pastillas/discos y reemplazo', precio: 45000, stock: 0 },
  { tipo: 'estandar' as const, codigo: null, nombre: 'Diagnóstico computarizado', descripcion: 'Escaneo con scanner automotriz OBD2', precio: 20000, stock: 0 },
  { tipo: 'parte' as const, codigo: 'FILT-ACE-001', nombre: 'Filtro de aceite universal', descripcion: 'Filtro de aceite roscado para motores gasolina 4 cilindros', precio: 8500, stock: 50 },
  { tipo: 'parte' as const, codigo: 'PAST-FRN-001', nombre: 'Pastillas de freno delanteras (juego)', descripcion: 'Juego de pastillas de freno cerámicas para eje delantero', precio: 28000, stock: 20 },
  { tipo: 'parte' as const, codigo: 'BUJ-IRID-001', nombre: 'Bujía de Iridio NGK', descripcion: 'Bujía de alto rendimiento con electrodo de iridio', precio: 12500, stock: 40 },
];

/** Grant defaults only when introducing a permission into an older database. */
async function ensureModulePermissions(modulo: 'flota' | 'compras'): Promise<void> {
  const existing = await Permission.findAll({ where: { modulo }, attributes: ['accion'] });
  const knownActions = new Set(existing.map((permission) => permission.accion));
  const missing = ACTIONS.filter((action) => !knownActions.has(action));
  if (!missing.length) return;

  await sequelize.transaction(async (transaction) => {
    const roles = await Role.findAll({ transaction });
    for (const accion of missing) {
      const definition = { modulo, accion };
      const [permission, created] = await Permission.findOrCreate({ where: definition, defaults: definition, transaction });
      if (!created) continue;
      const grants = roles.flatMap((role) => ROLE_PERMISSIONS_MATRIX[role.nombre as RoleName]?.[modulo]?.includes(accion)
        ? [{ roleId: role.id, permissionId: permission.id }]
        : []);
      await RolePermission.bulkCreate(grants, { transaction });
    }
  });
}

export const ensureFleetPermissions = (): Promise<void> => ensureModulePermissions('flota');
export const ensurePurchasePermissions = (): Promise<void> => ensureModulePermissions('compras');

/**
 * Asegura que admin y desarrollador tengan la acción `import` en los módulos
 * donde se habilitó la importación (taller, comercial y admin). Las bases creadas antes
 * de esta función pueden no tener esas filas en role_permissions.
 */
export async function ensureImportPermissions(): Promise<void> {
  const modules = ['taller', 'comercial', 'admin'] as const;
  const permissionIds = new Map<string, number>();

  for (const modulo of modules) {
    for (const accion of ACTIONS) {
      const [permission] = await Permission.findOrCreate({
        where: { modulo, accion },
        defaults: { modulo, accion },
      });
      permissionIds.set(`${modulo}:${accion}`, permission.id);
    }
  }

  const roles = await Role.findAll();
  const roleIds = new Map(roles.map((role) => [role.nombre, role.id]));

  for (const roleName of ['desarrollador', 'admin'] as const) {
    const roleId = roleIds.get(roleName);
    if (!roleId) continue;

    for (const modulo of modules) {
      const permissionId = permissionIds.get(`${modulo}:import`);
      if (!permissionId) continue;

      await RolePermission.findOrCreate({
        where: { roleId, permissionId },
        defaults: { roleId, permissionId },
      });
    }
  }
}

async function ensureSchemaUpToDate(): Promise<void> {
  const qi = sequelize.getQueryInterface();
  await ensureQuotationArchive(qi);
  await ensureQuotationCommercial(qi);
  await ensureStartedWorkOrders(qi);
  await ensureFleetVehicles(qi);
  await ensureVehiclePhotos(qi);
  await ensurePurchases(qi);
  await ensureWorkOrderLabor(qi);
  await ensureQuotationWorkItemLinks(qi);
  await ensureCustomerEmails(qi);
  await ensureCatalogDivisionsAndDpWorkflow(qi);
  await ensureDpTimeStage(qi);
  await ensureDpConfiguration(qi);
  await ensureDpWorkSnapshots(qi);
  await ensureVehicleDpClassification(qi);
  await ensureQuotationDpVehicleContext(qi);
  await ensurePurchasesExpress(qi);
  await ensureExpressStockReturns(qi);
  await ensureExpressPurchaseLineOrders(qi);
  await ensureExpressPurchaseDestinations(qi);
  await ensureQuotationPhoto(qi);
  await ensureQuotationPhotos(qi);
  await ensureQuotationOrigin(qi);
  await ensureCatalogAccSubcategories(qi);
  await ensureCatalogProductImages(qi);
  await ensureRentalConfiguration(qi);
  await ensureRentalCategoryImages(qi);
  await ensureWarehouseResponsible(qi);
  await ensureRentalStaff(qi);
  await ensurePartDependencies(qi);
  await ensureTransferRequests(qi);
  await ensureRentalCategories(qi);
  await ensureRentalCategoryPricing(qi);
  await ensureRentalUf(qi);
  try {
    const woCols = await qi.describeTable('work_orders');
    if (!woCols.vehicle_owner_client_id) {
      await qi.addColumn('work_orders', 'vehicle_owner_client_id', {
        type: DataTypes.INTEGER,
        allowNull: true,
      });
      logger.info('Columna vehicle_owner_client_id añadida a work_orders');
    }
    if (!woCols.vehicle_owner_name) {
      await qi.addColumn('work_orders', 'vehicle_owner_name', {
        type: DataTypes.STRING(180),
        allowNull: true,
      });
      logger.info('Columna vehicle_owner_name añadida a work_orders');
    }
    if (!woCols.vehicle_owner_rut) {
      await qi.addColumn('work_orders', 'vehicle_owner_rut', {
        type: DataTypes.STRING(20),
        allowNull: true,
      });
      logger.info('Columna vehicle_owner_rut añadida a work_orders');
    }
    if (!woCols.cobertura_garantia) {
      await qi.addColumn('work_orders', 'cobertura_garantia', {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      });
      logger.info('Columna cobertura_garantia añadida a work_orders');
    }
    if (!woCols.assigned_mechanic_id) {
      await qi.addColumn('work_orders', 'assigned_mechanic_id', {
        type: DataTypes.INTEGER,
        allowNull: true,
      });
      logger.info('Columna assigned_mechanic_id añadida a work_orders');
    }
  } catch (e) {
    logger.warn({ err: e }, 'No se pudo verificar columnas en work_orders');
  }

  try {
    const payCols = await qi.describeTable('payments');
    if (!payCols.banco_origen) {
      await qi.addColumn('payments', 'banco_origen', {
        type: DataTypes.STRING(80),
        allowNull: true,
      });
      logger.info('Columna banco_origen añadida a payments');
    }
    if (!payCols.numero_transaccion) {
      await qi.addColumn('payments', 'numero_transaccion', {
        type: DataTypes.STRING(80),
        allowNull: true,
      });
      logger.info('Columna numero_transaccion añadida a payments');
    }
    if (!payCols.comprobante_pago) {
      await qi.addColumn('payments', 'comprobante_pago', {
        type: DataTypes.STRING(255),
        allowNull: true,
      });
      logger.info('Columna comprobante_pago añadida a payments');
    }
  } catch (e) {
    logger.warn({ err: e }, 'No se pudo verificar columnas en payments');
  }
}

export async function ensureDatabaseBootstrapped(): Promise<void> {
  try {
    // 0. Asegurar columnas de esquema recientes
    await ensureSchemaUpToDate();

    // 1. Roles
    const roleCount = await Role.count();
    if (roleCount === 0) {
      logger.info('Inicializando roles por defecto...');
      for (const r of ROLES_SEED) {
        await Role.findOrCreate({ where: { nombre: r.nombre }, defaults: { ...r } });
      }
    }

    // 2. Permisos
    const permCount = await Permission.count();
    if (permCount === 0) {
      logger.info('Inicializando permisos por defecto...');
      for (const modulo of MODULES) {
        for (const accion of ACTIONS) {
          await Permission.findOrCreate({
            where: { modulo, accion },
            defaults: { modulo, accion },
          });
        }
      }
    }

    // 3. Matriz de permisos por rol
    const rolePermCount = await RolePermission.count();
    if (rolePermCount === 0) {
      logger.info('Inicializando matriz de permisos por rol...');
      const allRoles = await Role.findAll();
      const allPerms = await Permission.findAll();
      const roleMap = new Map(allRoles.map((r) => [r.nombre, r.id]));
      const permMap = new Map(allPerms.map((p) => [`${p.modulo}:${p.accion}`, p.id]));

      for (const [roleName, modulePermissions] of Object.entries(ROLE_PERMISSIONS_MATRIX)) {
        const roleId = roleMap.get(roleName as RoleName);
        if (!roleId) continue;

        for (const [modulo, acciones] of Object.entries(modulePermissions)) {
          if (!acciones) continue;
          for (const accion of acciones) {
            const permissionId = permMap.get(`${modulo}:${accion}`);
            if (!permissionId) continue;

            await RolePermission.findOrCreate({
              where: { roleId, permissionId },
              defaults: { roleId, permissionId },
            });
          }
        }
      }
    }

    // 3b. Flota: los permisos ya existen en el modelo, pero las bases creadas
    // antes del módulo pueden no tener todas las filas de la matriz.
    await ensureFleetPermissions();
    await ensurePurchasePermissions();
    await ensureImportPermissions();
    await ensureModulePermissionCatalog(sequelize.getQueryInterface());
    await ensureCatalogAccSubcategories(sequelize.getQueryInterface());
    await ensureRentalReservations(sequelize.getQueryInterface());
    await ensureRentalQuotations(sequelize.getQueryInterface());
    await ensureRentalActs(sequelize.getQueryInterface());
    await ensureRentalContractLifecycle(sequelize.getQueryInterface());
    await ensureRentalAgreements(sequelize.getQueryInterface());
    await ensureRentalAgreementBilling(sequelize.getQueryInterface());
    await ensureRentalAgreementClients(sequelize.getQueryInterface());
    await ensureRentalCustomers(sequelize.getQueryInterface());

    // 4. Usuario Administrador Inicial
    const userCount = await User.count();
    if (userCount === 0) {
      logger.info('Inicializando usuario administrador principal...');
      const devRole = await Role.findOne({ where: { nombre: 'desarrollador' } });
      if (devRole) {
        const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
        const username = process.env.SEED_ADMIN_USERNAME?.trim().toLowerCase();
        const rawPassword = process.env.SEED_ADMIN_PASSWORD;
        const nombre = process.env.SEED_ADMIN_NAME?.trim() || 'Administrador UNITHOR';

        if (env.NODE_ENV === 'production' && (!email || !username || !rawPassword || rawPassword.length < 12)) {
          throw new Error(
            'Producción requiere SEED_ADMIN_EMAIL, SEED_ADMIN_USERNAME y SEED_ADMIN_PASSWORD de al menos 12 caracteres',
          );
        }

        const passwordHash = await bcrypt.hash(rawPassword || 'Admin123456!', 10);
        await User.create({
          nombre,
          username: username || 'admin',
          email: email || 'admin@unithor.cl',
          passwordHash,
          roleId: devRole.id,
          activo: true,
        });
        logger.info(`Usuario administrador inicial creado: ${username || 'admin'}`);
      }
    }

    // 5. Catálogo inicial
    const catalogCount = await CatalogItem.count();
    if (catalogCount === 0) {
      logger.info('Inicializando catálogo base...');
      for (const item of CATALOG_ITEMS_SEED) {
        await CatalogItem.create(item);
      }
    }

    logger.info('Base de datos inicializada y verificada exitosamente.');
  } catch (err) {
    logger.error({ err }, 'Error durante la inicialización de la base de datos');
    throw err;
  }
}
