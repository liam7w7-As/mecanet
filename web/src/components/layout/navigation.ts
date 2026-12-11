import { SIDEBAR_MAX_GROUPS } from '@unithor/shared';
import { BookOpen, CalendarDays, CalendarRange, Car, CircleDollarSign, ClipboardList, FileBarChart2, FileCheck2, FileText, FolderOpen, Gauge, Landmark, ReceiptText, Settings, ShoppingCart, Sparkles, Timer, UserCog, Users, Warehouse } from 'lucide-react';

import { APP_ROUTES, hasNavigationAccess } from '../../lib/route-access';

import type { RouteAccess } from '../../lib/route-access';
import type { UserPublic } from '../../stores/auth.store';
import type { AnimateIconVariant } from '../animate-ui/animate-icon';
import type { SidebarLayout } from '@unithor/shared';
import type { LucideIcon } from 'lucide-react';

/** Contadores del inbox operativo que se pintan como badge en la navegación. */
export type BadgeKey = 'dashboard' | 'workOrders' | 'quotations' | 'finance' | 'warehouses' | 'vehicles';

export interface NavigationItem extends RouteAccess {
  label: string;
  icon: LucideIcon;
  variant: AnimateIconVariant;
  badge?: BadgeKey;
  fallback?: { route: RouteAccess; label: string };
  preferenceKey?: string;
}

export interface NavigationGroup {
  id: string;
  heading: string;
  items: NavigationItem[];
}

export const navigationGroups: NavigationGroup[] = [
  {
    id: 'principal',
    heading: 'Principal',
    items: [
      { ...APP_ROUTES.dashboard, label: 'Dashboard', icon: Gauge, variant: 'pulse', badge: 'dashboard' },
      { ...APP_ROUTES.reports, label: 'Reportes', icon: FileBarChart2, variant: 'hover-lift' },
    ],
  },
  {
    id: 'taller',
    heading: 'Taller',
    items: [
      { ...APP_ROUTES.myWorkOrders, label: 'Mi taller', icon: ClipboardList, variant: 'bounce', badge: 'workOrders', allowedRoles: ['mecanico'] },
      { ...APP_ROUTES.workshopJournal, label: 'Registro diario', icon: Timer, variant: 'pulse' },
      { ...APP_ROUTES.workOrders, label: 'Taller / OT', icon: ClipboardList, variant: 'bounce', badge: 'workOrders',
        fallback: { route: APP_ROUTES.workOrderCreate, label: 'Nueva orden de trabajo' } },
      { ...APP_ROUTES.dailyReport, label: 'Reporte diario', icon: Timer, variant: 'pulse' },
      { ...APP_ROUTES.vehicles, label: 'Vehículos', icon: Car, variant: 'slide-right', badge: 'vehicles' },
      { ...APP_ROUTES.warehouses, label: 'Almacenes', icon: Warehouse, variant: 'bounce', badge: 'warehouses' },
    ],
  },
  {
    id: 'comercial',
    heading: 'Comercial',
    items: [
      { ...APP_ROUTES.quotations, label: 'Cotizaciones', icon: ReceiptText, variant: 'slide-right', badge: 'quotations',
        fallback: { route: APP_ROUTES.quotationCreate, label: 'Nueva cotización' } },
      { ...APP_ROUTES.quotationsDp, label: 'Cotizaciones D&P', icon: Sparkles, variant: 'pulse',
        fallback: { route: APP_ROUTES.quotationDpCreate, label: 'Cotizaciones D&P' } },
      { ...APP_ROUTES.clients, label: 'Clientes', icon: Users, variant: 'hover-lift' },
      { ...APP_ROUTES.catalog, label: 'Catálogo', icon: BookOpen, variant: 'wiggle' },
    ],
  },
  {
    id: 'rent-a-car',
    heading: 'Rent a Car',
    items: [
      { ...APP_ROUTES.rentACar, label: 'Reservas', icon: CalendarDays, variant: 'slide-right' },
      { ...APP_ROUTES.rentACarQuotations, label: 'Cotizaciones', icon: FileText, variant: 'slide-right',
        fallback: { route: APP_ROUTES.rentACarQuotationNew, label: 'Nueva cotización' } },
      { ...APP_ROUTES.rentACarVehicles, label: 'Vehículos', icon: Car, variant: 'slide-right' },
      { ...APP_ROUTES.rentACarContracts, label: 'Contratos', icon: FileCheck2, variant: 'hover-lift' },
      { ...APP_ROUTES.rentACarAgreements, label: 'Clientes de convenio', icon: Landmark, variant: 'hover-lift' },
      { ...APP_ROUTES.rentACarTariffs, label: 'Tarifas', icon: CircleDollarSign, variant: 'pulse' },
      { ...APP_ROUTES.rentACarDocuments, label: 'Documentos', icon: FolderOpen, variant: 'hover-lift' },
      { ...APP_ROUTES.rentACarCalendar, label: 'Calendario', icon: CalendarRange, variant: 'slide-right' },
      { ...APP_ROUTES.rentACarSettings, label: 'Configuración', icon: Settings, variant: 'hover-lift' },
    ],
  },
  {
    id: 'administracion',
    heading: 'Administración',
    items: [
      { ...APP_ROUTES.purchases, label: 'Compras express', icon: ShoppingCart, variant: 'bounce',
        fallback: { route: APP_ROUTES.purchaseCreate, label: 'Nueva compra express' } },
      { ...APP_ROUTES.finance, label: 'Finanzas / Contabilidad', icon: Landmark, variant: 'pulse', badge: 'finance' },
      { ...APP_ROUTES.users, label: 'Usuarios', icon: UserCog, variant: 'spin' },
      { ...APP_ROUTES.settings, label: 'Configuración', icon: Settings, variant: 'hover-lift' },
    ],
  },
];

export const getNavigationGroups = (user: UserPublic | null): NavigationGroup[] => navigationGroups.map((group) => ({
  ...group,
  items: group.items.flatMap((item) => {
    if (!user) return [];
    if (hasNavigationAccess(user, item)) return [item];
    if (!item.fallback || !hasNavigationAccess(user, item.fallback.route)) return [];
    return [{ ...item, ...item.fallback.route, label: item.fallback.label, badge: undefined, preferenceKey: item.path }];
  }),
})).filter((group) => group.items.length > 0);

export const getNavigationItemKey = (item: NavigationItem): string =>
  item.preferenceKey ?? item.path;

export const completeSidebarLayout = (
  defaults: NavigationGroup[],
  saved?: SidebarLayout,
): SidebarLayout => {
  const groups = saved?.groups.map((group) => ({ ...group, items: [...group.items] })) ?? [];
  const hidden = saved?.hidden ?? [];
  const assigned = new Set([...groups.flatMap((group) => group.items), ...hidden]);

  // New modules or permissions appear in the sidebar without replacing a user's layout.
  for (const { id, heading, items } of defaults) {
    const unassigned = items.map(getNavigationItemKey).filter((key) => !assigned.has(key));
    if (!unassigned.length) continue;
    const target = groups.find((group) => group.id === id)
      ?? (groups.length >= SIDEBAR_MAX_GROUPS ? groups.at(-1) : undefined);
    if (target) target.items.push(...unassigned);
    else groups.push({ id, title: heading, items: unassigned });
  }

  return { groups, hidden };
};

export const getSidebarGroups = (user: UserPublic | null): NavigationGroup[] => {
  const defaults = getNavigationGroups(user);
  if (!user?.sidebarLayout) return defaults;
  const itemsByKey = new Map(defaults.flatMap((group) => group.items)
    .map((item) => [getNavigationItemKey(item), item]));
  return completeSidebarLayout(defaults, user.sidebarLayout).groups.map(({ id, title, items }) => ({
    id,
    heading: title,
    items: items.flatMap((key) => {
      const item = itemsByKey.get(key);
      return item ? [item] : [];
    }),
  })).filter((group) => group.items.length > 0);
};
