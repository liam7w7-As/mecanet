import { APP_ROUTES, getRouteAccess, hasNavigationAccess, hasRouteAccess } from './route-access';

import type { UserPublic } from '../stores/auth.store';

// Prefer operational read destinations, then creation forms.
const homeRoutes = [
  APP_ROUTES.dashboard,
  APP_ROUTES.workOrders,
  APP_ROUTES.quotations,
  APP_ROUTES.quotationsDp,
  APP_ROUTES.purchases,
  APP_ROUTES.finance,
  APP_ROUTES.rentACar,
  APP_ROUTES.warehouses,
  APP_ROUTES.vehicles,
  APP_ROUTES.clients,
  APP_ROUTES.catalog,
  APP_ROUTES.users,
  APP_ROUTES.settings,
  APP_ROUTES.reports,
  APP_ROUTES.workOrderCreate,
  APP_ROUTES.quotationCreate,
  APP_ROUTES.quotationDpCreate,
  APP_ROUTES.purchaseCreate,
  APP_ROUTES.dailyReport,
];

export const getSessionHomePath = (user: UserPublic | null): string => {
  if (!user) return '/login';
  if (user.role === 'mecanico' && hasRouteAccess(user, APP_ROUTES.myWorkOrders)) {
    return APP_ROUTES.myWorkOrders.path;
  }
  return homeRoutes.find((route) => hasNavigationAccess(user, route))?.path ?? '/forbidden';
};

const getInternalPathname = (from: string): string | undefined => {
  if (!/^\/(?![/\\])/.test(from) || /\p{Cc}/u.test(from)) return undefined;
  const pathname = from.split(/[?#]/, 1)[0];
  try {
    const url = new URL(from, 'https://unithor.invalid');
    // Reject normalized paths (backslashes, dot segments, whitespace) rather
    // than checking one path and navigating to another. Keep query/hash intact.
    if (url.origin !== 'https://unithor.invalid' || url.pathname !== pathname) return undefined;
    if (/[\\\p{Cc}]/u.test(decodeURIComponent(pathname))) return undefined;
    return pathname;
  } catch {
    return undefined;
  }
};

/** Restore authorized internal deep links. */
export const getPostLoginPath = (user: UserPublic, from?: string): string => {
  const home = getSessionHomePath(user);
  if (typeof from !== 'string') return home;
  const pathname = getInternalPathname(from);
  if (!pathname) return home;
  const route = getRouteAccess(pathname);
  if (!route) return home;
  if (user.role === 'mecanico' && route.path === APP_ROUTES.worksheet.path) {
    return hasRouteAccess(user, route) && /^\/work-orders\/\d+\/ficha$/.test(pathname) ? from : home;
  }
  if (user.role !== 'mecanico' && route.path === APP_ROUTES.myWorkOrders.path) return home;
  return hasNavigationAccess(user, route) ? from : home;
};
