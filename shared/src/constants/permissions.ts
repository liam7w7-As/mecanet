export const MODULES = ['taller', 'comercial', 'finanzas', 'flota', 'almacen', 'compras', 'admin', 'cotizaciones_dp', 'mi_menu', 'rent_a_car'] as const;
export type Module = (typeof MODULES)[number];

export const ACTIONS = ['read', 'create', 'update', 'delete', 'export', 'import'] as const;
export type Action = (typeof ACTIONS)[number];

export interface PermissionDefinition {
  modulo: Module;
  accion: Action;
}

export type Permission = `${Module}:${Action}`;

export const DP_QUOTATION_ACTIONS = ['read', 'create', 'update', 'delete', 'export'] as const;
export const PERSONAL_MENU_ACTIONS = ['read', 'update'] as const;
export const RENTAL_ACTIONS = ['read', 'create', 'update', 'export'] as const;

export const PERMISSIONS: readonly PermissionDefinition[] = MODULES.flatMap((modulo) =>
  (modulo === 'cotizaciones_dp' ? DP_QUOTATION_ACTIONS : modulo === 'mi_menu' ? PERSONAL_MENU_ACTIONS : modulo === 'rent_a_car' ? RENTAL_ACTIONS : ACTIONS)
    .map((accion) => ({ modulo, accion })),
);
