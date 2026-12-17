import { FileText } from 'lucide-react';
import { describe, expect, it } from 'vitest';

import { getMobilePrimaryItems } from '../../../hooks/useShellNavigation';
import { APP_ROUTES, getRouteAccess } from '../../../lib/route-access';
import { getPostLoginPath } from '../../../lib/session-navigation';
import { completeSidebarLayout, getNavigationGroups, getNavigationItemKey, getSidebarGroups } from '../navigation';

import type { UserPublic } from '../../../stores/auth.store';
import type { Role, SidebarLayout } from '@unithor/shared';

const reader: UserPublic = {
  id: 1, nombre: 'Rental reader', email: 'rental@example.test', role: 'vendedor',
  permissions: [{ modulo: 'rent_a_car', accion: 'read' }],
};
const rentalPaths = [
  '/rent-a-car', '/rent-a-car/quotations', '/rent-a-car/vehicles', '/rent-a-car/contracts', '/rent-a-car/tariffs',
  '/rent-a-car/documents', '/rent-a-car/calendar', '/rent-a-car/settings',
];

describe('Rent a Car navigation', () => {
  it('offers eight read-only destinations in a standalone default group', () => {
    const groups = getNavigationGroups(reader);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ id: 'rent-a-car', heading: 'Rent a Car' });
    expect(groups[0].items.map(getNavigationItemKey)).toEqual(rentalPaths);
    expect(groups[0].items.map(({ label }) => label))
      .toEqual(['Reservas', 'Cotizaciones', 'Vehículos', 'Contratos', 'Tarifas', 'Documentos', 'Calendario', 'Configuración']);
    expect(groups[0].items[1]).toMatchObject({
      ...APP_ROUTES.rentACarQuotations, label: 'Cotizaciones', icon: FileText,
      requiredAnyPermission: [{ modulo: 'rent_a_car', accion: 'read' }],
    });
    expect(getRouteAccess('/rent-a-car/quotations')).toBe(APP_ROUTES.rentACarQuotations);
    expect(getNavigationGroups({ ...reader, role: 'admin' }).find(({ id }) => id === 'comercial')?.items
      .some(({ path }) => path.startsWith('/rent-a-car'))).toBe(false);
  });

  it('preserves the legacy shortcut in Comercial and appends only unassigned destinations', () => {
    const saved: SidebarLayout = {
      groups: [
        { id: 'personal', title: 'Mis accesos', items: ['/rent-a-car/calendar'] },
        { id: 'comercial', title: 'Mi comercial', items: ['/rent-a-car', '/rent-a-car/tariffs'] },
      ],
      hidden: ['/rent-a-car/documents'],
    };
    const defaults = getNavigationGroups(reader);
    const completed = completeSidebarLayout(defaults, saved);
    expect(completed.groups.slice(0, 2)).toEqual(saved.groups);
    expect(completed.hidden).toEqual(saved.hidden);
    expect(completed.groups[2]).toEqual({
      id: 'rent-a-car', title: 'Rent a Car',
      items: ['/rent-a-car/quotations', '/rent-a-car/vehicles', '/rent-a-car/contracts', '/rent-a-car/settings'],
    });
    expect(completeSidebarLayout(defaults, completed)).toEqual(completed);
    expect(saved.groups).toHaveLength(2);
    expect(getSidebarGroups({ ...reader, sidebarLayout: saved })[1].items[0])
      .toMatchObject({ path: '/rent-a-car', label: 'Reservas' });
  });

  it('keeps hidden legacy reservations hidden without suppressing new links', () => {
    const groups = getSidebarGroups({
      ...reader, sidebarLayout: { groups: [{ id: 'comercial', title: 'Comercial', items: [] }], hidden: ['/rent-a-car'] },
    });
    expect(groups.flatMap(({ items }) => items.map(getNavigationItemKey))).toEqual(rentalPaths.slice(1));
  });

  it('appends the new quotation shortcut to a saved rental order without moving or unhiding existing shortcuts', () => {
    const saved: SidebarLayout = {
      groups: [{ id: 'rent-a-car', title: 'Mis arriendos', items: [
        '/rent-a-car/settings', '/rent-a-car/calendar', '/rent-a-car/tariffs', '/rent-a-car/contracts', '/rent-a-car',
      ] }],
      hidden: ['/rent-a-car/vehicles', '/rent-a-car/documents'],
    };
    const completed = completeSidebarLayout(getNavigationGroups(reader), saved);
    expect(completed).toEqual({
      groups: [{ ...saved.groups[0], items: [...saved.groups[0].items, '/rent-a-car/quotations'] }],
      hidden: ['/rent-a-car/vehicles', '/rent-a-car/documents'],
    });
    expect(saved.groups[0].items).toHaveLength(5);
    expect(completeSidebarLayout(getNavigationGroups(reader), completed)).toEqual(completed);
  });

  it.each(['jefe', 'vendedor', 'bodeguero', 'finanzas', 'mecanico'] satisfies Role[])(
    'does not grant default rental navigation to %s', (role) => {
      const groups = getNavigationGroups({ ...reader, role, permissions: undefined });
      expect(groups.flatMap(({ items }) => items).map(getNavigationItemKey).filter((path) => path.startsWith('/rent-a-car')))
        .toEqual(role === 'finanzas' ? ['/rent-a-car/agreements'] : []);
      expect(getNavigationGroups({ ...reader, role })[0].items.map(getNavigationItemKey)).toEqual(rentalPaths);
    },
  );

  it.each(['create', 'update', 'export'] as const)('does not treat rental %s as read', (accion) => {
    expect(getNavigationGroups({ ...reader, permissions: [{ modulo: 'rent_a_car', accion }] })).toEqual([]);
  });

  it('drops saved rental links when read permission is revoked', () => {
    expect(getSidebarGroups({
      ...reader, permissions: [], sidebarLayout: {
        groups: [{ id: 'rent-a-car', title: 'Rent a Car', items: rentalPaths }], hidden: [],
      },
    })).toEqual([]);
  });

  it('adds a permitted rental shortcut while keeping the complete rental group available', () => {
    const admin = { ...reader, role: 'admin' as const };
    expect(getMobilePrimaryItems(admin).map(({ path }) => path))
      .toEqual(['/dashboard', '/work-orders', '/vehicles', '/purchases', '/rent-a-car']);
    expect(getMobilePrimaryItems(reader).map(({ path, label }) => ({ path, label })))
      .toEqual([{ path: '/rent-a-car', label: 'Rent a Car' }]);
    expect(getNavigationGroups(admin).find(({ id }) => id === 'rent-a-car')?.items.map(({ path }) => path))
      .toEqual([...rentalPaths.slice(0, 4), '/rent-a-car/agreements', ...rentalPaths.slice(4)]);
  });

  it('respects a hidden rental shortcut and does not expose one without read permission', () => {
    expect(getMobilePrimaryItems({ ...reader, sidebarLayout: { groups: [], hidden: ['/rent-a-car'] } })).toEqual([]);
    expect(getMobilePrimaryItems({ ...reader, permissions: [] })).toEqual([]);
    expect(getMobilePrimaryItems({ ...reader, permissions: [{ modulo: 'rent_a_car', accion: 'create' }] })).toEqual([]);
  });

  it.each(rentalPaths)('restores read-only rental deep links to %s', (path) => {
    const from = `${path}?tab=calendario&mes=2026-12#details`;
    expect(getPostLoginPath(reader, from)).toBe(from);
    expect(getPostLoginPath({ ...reader, permissions: [] }, from)).toBe('/forbidden');
  });
});
