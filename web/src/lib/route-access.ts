import { matchRoutes } from 'react-router-dom';

import { hasUserPermission } from './permissions';

import type { UserPublic } from '../stores/auth.store';
import type { PermissionDefinition, Role } from '@unithor/shared';

export interface RouteAccess {
  path: string;
  allowedRoles?: readonly Role[];
  requiredAnyPermission?: readonly PermissionDefinition[];
}

/** Route guards and session redirects must use these same rules and paths. */
export const APP_ROUTES = {
  dashboard: {
    path: '/dashboard',
    requiredAnyPermission: [{ modulo: 'taller', accion: 'read' }, { modulo: 'comercial', accion: 'read' }],
  },
  workOrders: {
    path: '/work-orders',
    requiredAnyPermission: [{ modulo: 'taller', accion: 'read' }],
  },
  workOrderCreate: {
    path: '/work-orders/new',
    requiredAnyPermission: [{ modulo: 'taller', accion: 'create' }],
  },
  myWorkOrders: {
    path: '/work-orders/mine',
    requiredAnyPermission: [{ modulo: 'taller', accion: 'read' }],
  },
  dailyReport: {
    path: '/work-orders/daily-report',
    allowedRoles: ['desarrollador', 'admin', 'jefe'],
    requiredAnyPermission: [{ modulo: 'taller', accion: 'read' }],
  },
  workshopJournal: {
    path: '/work-orders/journal',
    allowedRoles: ['desarrollador', 'admin', 'jefe', 'mecanico'],
    requiredAnyPermission: [{ modulo: 'taller', accion: 'read' }],
  },
  worksheet: {
    path: '/work-orders/:id/ficha',
    requiredAnyPermission: [{ modulo: 'taller', accion: 'read' }],
  },
  workOrderDetail: {
    path: '/work-orders/:id',
    requiredAnyPermission: [{ modulo: 'taller', accion: 'read' }],
  },
  quotations: {
    path: '/quotations',
    requiredAnyPermission: [{ modulo: 'comercial', accion: 'read' }],
  },
  quotationCreate: {
    path: '/quotations/new',
    requiredAnyPermission: [{ modulo: 'comercial', accion: 'create' }],
  },
  quotationDpCreate: {
    path: '/quotations/new-dp',
    requiredAnyPermission: [{ modulo: 'cotizaciones_dp', accion: 'create' }],
  },
  quotationsDp: {
    path: '/quotations/dp',
    requiredAnyPermission: [{ modulo: 'cotizaciones_dp', accion: 'read' }],
  },
  quotationConvert: {
    path: '/quotations/:quotationId/convert-to-ot',
    requiredAnyPermission: [{ modulo: 'comercial', accion: 'update' }, { modulo: 'cotizaciones_dp', accion: 'update' }, { modulo: 'taller', accion: 'create' }],
  },
  quotationDetail: {
    path: '/quotations/:id',
    requiredAnyPermission: [{ modulo: 'comercial', accion: 'read' }, { modulo: 'cotizaciones_dp', accion: 'read' }],
  },
  purchases: {
    path: '/purchases',
    requiredAnyPermission: [{ modulo: 'compras', accion: 'read' }],
  },
  purchaseCreate: {
    path: '/purchases/new',
    requiredAnyPermission: [{ modulo: 'compras', accion: 'create' }],
  },
  purchaseHistory: {
    path: '/purchases/history',
    requiredAnyPermission: [{ modulo: 'compras', accion: 'read' }],
  },
  purchaseDetail: {
    path: '/purchases/:id',
    requiredAnyPermission: [{ modulo: 'compras', accion: 'read' }],
  },
  finance: {
    path: '/finance',
    requiredAnyPermission: [{ modulo: 'finanzas', accion: 'read' }],
  },
  rentACar: {
    path: '/rent-a-car',
    requiredAnyPermission: [{ modulo: 'rent_a_car', accion: 'read' }],
  },
  rentACarQuotations: {
    path: '/rent-a-car/quotations',
    requiredAnyPermission: [{ modulo: 'rent_a_car', accion: 'read' }],
  },
  rentACarQuotationNew: {
    path: '/rent-a-car/quotations/new',
    requiredAnyPermission: [{ modulo: 'rent_a_car', accion: 'read' }],
  },
  rentACarQuotationEdit: {
    path: '/rent-a-car/quotations/:id/edit',
    requiredAnyPermission: [{ modulo: 'rent_a_car', accion: 'read' }],
  },
  rentACarVehicles: {
    path: '/rent-a-car/vehicles',
    requiredAnyPermission: [{ modulo: 'rent_a_car', accion: 'read' }],
  },
  rentACarContracts: {
    path: '/rent-a-car/contracts',
    requiredAnyPermission: [{ modulo: 'rent_a_car', accion: 'read' }],
  },
  rentACarAgreements: {
    path: '/rent-a-car/agreements',
    allowedRoles: ['desarrollador', 'admin', 'finanzas'],
    requiredAnyPermission: [{ modulo: 'finanzas', accion: 'read' }],
  },
  rentACarTariffs: {
    path: '/rent-a-car/tariffs',
    requiredAnyPermission: [{ modulo: 'rent_a_car', accion: 'read' }],
  },
  rentACarDocuments: {
    path: '/rent-a-car/documents',
    requiredAnyPermission: [{ modulo: 'rent_a_car', accion: 'read' }],
  },
  rentACarCalendar: {
    path: '/rent-a-car/calendar',
    requiredAnyPermission: [{ modulo: 'rent_a_car', accion: 'read' }],
  },
  rentACarSettings: {
    path: '/rent-a-car/settings',
    requiredAnyPermission: [{ modulo: 'rent_a_car', accion: 'read' }],
  },
  reports: {
    path: '/reports',
    requiredAnyPermission: [
      { modulo: 'finanzas', accion: 'read' },
      { modulo: 'comercial', accion: 'read' },
      { modulo: 'taller', accion: 'read' },
      { modulo: 'almacen', accion: 'read' },
      { modulo: 'admin', accion: 'read' },
    ],
  },
  clients: {
    path: '/clients',
    requiredAnyPermission: [{ modulo: 'comercial', accion: 'read' }, { modulo: 'taller', accion: 'read' }],
  },
  vehicles: {
    path: '/vehicles',
    requiredAnyPermission: [
      { modulo: 'taller', accion: 'read' },
      { modulo: 'comercial', accion: 'read' },
      { modulo: 'flota', accion: 'read' },
    ],
  },
  vehicleDetail: {
    path: '/vehicles/:id',
    requiredAnyPermission: [{ modulo: 'taller', accion: 'read' }, { modulo: 'comercial', accion: 'read' }],
  },
  catalog: {
    path: '/catalog',
    requiredAnyPermission: [{ modulo: 'taller', accion: 'read' }, { modulo: 'comercial', accion: 'read' }],
  },
  warehouses: {
    path: '/warehouses',
    requiredAnyPermission: [{ modulo: 'almacen', accion: 'read' }],
  },
  users: {
    path: '/users',
    requiredAnyPermission: [{ modulo: 'admin', accion: 'read' }],
  },
  settings: {
    path: '/settings',
    requiredAnyPermission: [{ modulo: 'admin', accion: 'read' }],
  },
  sidebarSettings: {
    path: '/settings/menu',
    requiredAnyPermission: [{ modulo: 'mi_menu', accion: 'read' }],
  },
} as const satisfies Record<string, RouteAccess>;

export const hasRouteAccess = (user: UserPublic, route: RouteAccess): boolean =>
  (!route.allowedRoles || route.allowedRoles.includes(user.role)) &&
  (!route.requiredAnyPermission || route.requiredAnyPermission.some((permission) =>
    hasUserPermission(user, permission.modulo, permission.accion),
  ));

/** Workshop read gives mechanics their assigned work. Separate module grants
 * can add destinations without exposing the general workshop navigation. */
export const hasNavigationAccess = (user: UserPublic, route: RouteAccess): boolean =>
  hasRouteAccess(user, route) && (
    user.role !== 'mecanico' ||
    route.path === APP_ROUTES.myWorkOrders.path ||
    route.path === APP_ROUTES.workshopJournal.path ||
    route.path === APP_ROUTES.sidebarSettings.path ||
    (route.path !== APP_ROUTES.dashboard.path && Boolean(route.requiredAnyPermission?.some(
      ({ modulo, accion }) => modulo !== 'taller' && hasUserPermission(user, modulo, accion),
    )))
  );

// Use the router's ranking and exact matching: /new must not inherit /:id's read rule.
export const getRouteAccess = (pathname: string): RouteAccess | undefined =>
  matchRoutes(Object.values(APP_ROUTES), pathname)?.[0]?.route;
