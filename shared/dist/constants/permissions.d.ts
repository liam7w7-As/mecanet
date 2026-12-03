export declare const MODULES: readonly ["taller", "comercial", "finanzas", "flota", "almacen", "compras", "admin", "cotizaciones_dp", "mi_menu", "rent_a_car"];
export type Module = (typeof MODULES)[number];
export declare const ACTIONS: readonly ["read", "create", "update", "delete", "export", "import"];
export type Action = (typeof ACTIONS)[number];
export interface PermissionDefinition {
    modulo: Module;
    accion: Action;
}
export type Permission = `${Module}:${Action}`;
export declare const DP_QUOTATION_ACTIONS: readonly ["read", "create", "update", "delete", "export"];
export declare const PERSONAL_MENU_ACTIONS: readonly ["read", "update"];
export declare const RENTAL_ACTIONS: readonly ["read", "create", "update", "export"];
export declare const PERMISSIONS: readonly PermissionDefinition[];
