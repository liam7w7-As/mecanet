import { IMPORT_PERMISSION_MODULES, MODULES, PERSONAL_MENU_ACTIONS } from '@unithor/shared';

import type { UserPublic } from '../stores/auth.store';
import type { Action, ImportModule, Module, Role } from '@unithor/shared';

export type RolePermissionMap = Record<Role, Partial<Record<Module, readonly Action[]>>>;

export const ROLE_LABELS: Record<Role, string> = {
  desarrollador: 'Desarrollador',
  admin: 'Administrador',
  jefe: 'Jefe de Taller',
  mecanico: 'Mecánico',
  vendedor: 'Vendedor',
  bodeguero: 'Bodeguero',
  finanzas: 'Finanzas / Contabilidad',
};

export const ACTION_LABELS: Record<Action, string> = {
  read: 'Lectura',
  create: 'Creación',
  update: 'Edición',
  delete: 'Eliminación',
  export: 'Exportación',
  import: 'Importación',
};

export const MODULE_LABELS: Record<Module, string> = {
  taller: 'Taller',
  comercial: 'Comercial',
  finanzas: 'Finanzas',
  flota: 'Flota',
  almacen: 'Almacén',
  compras: 'Compras Express',
  admin: 'Administración',
  cotizaciones_dp: 'Cotizaciones D&P',
  mi_menu: 'Mi menú',
  rent_a_car: 'Rent a Car',
};

const ALL_ACTIONS: readonly Action[] = ['read', 'create', 'update', 'delete', 'export', 'import'];

export const ROLE_PERMISSIONS: RolePermissionMap = {
  desarrollador: {
    taller: ALL_ACTIONS,
    comercial: ALL_ACTIONS,
    finanzas: ALL_ACTIONS,
    flota: ALL_ACTIONS,
    almacen: ALL_ACTIONS,
    compras: ALL_ACTIONS,
    admin: ALL_ACTIONS,
  },
  admin: {
    taller: ALL_ACTIONS,
    comercial: ALL_ACTIONS,
    finanzas: ALL_ACTIONS,
    flota: ALL_ACTIONS,
    almacen: ALL_ACTIONS,
    compras: ALL_ACTIONS,
    admin: ALL_ACTIONS,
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

export const getRoleLabel = (role: Role): string => ROLE_LABELS[role];

export const hasRolePermission = (role: Role, module: Module, action: Action): boolean =>
  getRolePermissionEntries(role).some(([area, actions]) => area === module && actions.includes(action));

export const hasUserPermission = (
  user: UserPublic,
  module: Module,
  action: Action,
): boolean => {
  if (user.role === 'desarrollador' || user.role === 'admin') return true;
  if (user.role === 'finanzas' && module === 'comercial' && action === 'export') {
    return user.permissions
      ? user.permissions.some(
          (permission) => permission.modulo === 'finanzas' && permission.accion === 'export',
        )
      : hasRolePermission(user.role, 'finanzas', 'export');
  }
  if (!user.permissions) return hasRolePermission(user.role, module, action);
  return user.permissions.some(
    (permission) => permission.modulo === module && permission.accion === action,
  );
};

export const getRolePermissionEntries = (role: Role): [Module, readonly Action[]][] =>
  Object.entries({
    ...ROLE_PERMISSIONS[role],
    cotizaciones_dp: ROLE_PERMISSIONS[role].comercial?.filter((action) => action !== 'import') ?? [],
    mi_menu: PERSONAL_MENU_ACTIONS,
  }).filter(([, actions]) => actions.length > 0) as [Module, readonly Action[]][];

export const canImportTarget = (user: UserPublic | null, target: ImportModule): boolean =>
  Boolean(user && IMPORT_PERMISSION_MODULES[target].some((module) => hasUserPermission(user, module, 'import')));

export const canUploadWorkOrderInspectionPhotos = (user: UserPublic | null): boolean =>
  Boolean(
    user && user.role !== 'mecanico' && (
      hasUserPermission(user, 'taller', 'update') ||
      (user.role === 'vendedor' && hasUserPermission(user, 'taller', 'read'))
    ),
  );

export const getUserPermissionEntries = (user: UserPublic): [Module, readonly Action[]][] => {
  if (!user.permissions) return getRolePermissionEntries(user.role);

  return MODULES.flatMap((module) => {
    const actions = user.permissions
      ?.filter((permission) => permission.modulo === module)
      .map((permission) => permission.accion) ?? [];
    return actions.length > 0 ? [[module, actions] as [Module, readonly Action[]]] : [];
  });
};
