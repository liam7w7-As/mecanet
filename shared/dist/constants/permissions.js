export const MODULES = ['taller', 'comercial', 'finanzas', 'flota', 'almacen', 'compras', 'admin', 'cotizaciones_dp', 'mi_menu', 'rent_a_car'];
export const ACTIONS = ['read', 'create', 'update', 'delete', 'export', 'import'];
export const DP_QUOTATION_ACTIONS = ['read', 'create', 'update', 'delete', 'export'];
export const PERSONAL_MENU_ACTIONS = ['read', 'update'];
export const RENTAL_ACTIONS = ['read', 'create', 'update', 'export'];
export const PERMISSIONS = MODULES.flatMap((modulo) => (modulo === 'cotizaciones_dp' ? DP_QUOTATION_ACTIONS : modulo === 'mi_menu' ? PERSONAL_MENU_ACTIONS : modulo === 'rent_a_car' ? RENTAL_ACTIONS : ACTIONS)
    .map((accion) => ({ modulo, accion })));
