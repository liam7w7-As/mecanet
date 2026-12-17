import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useAuthStore } from '../../../stores/auth.store';
import AppLayout from '../AppLayout';

import type { UserPublic } from '../../../stores/auth.store';

// Exercise the real shell and navigation without operational data or forms.
vi.mock('../../../hooks/useSalesAccessSession', () => ({ useSalesAccessSession: () => 'test' }));
vi.mock('../../../hooks/useSessionPermissions', () => ({ useSessionPermissions: () => undefined }));
vi.mock('../../../hooks/useDashboard', () => ({ useDashboardSummary: () => ({ data: undefined }) }));
vi.mock('../../../hooks/useAuth', () => ({ useLogoutMutation: () => ({ mutate: vi.fn(), isPending: false }) }));
vi.mock('../NotificationBell', () => ({ default: () => <button>Notificaciones</button> }));
vi.mock('../UserMenu', () => ({ default: () => null }));
vi.mock('../../common/CustomerEmailPreparation', () => ({ default: () => null }));

const reader: UserPublic = {
  id: 1, nombre: 'Lectura RAC', email: 'rac@example.test', role: 'vendedor',
  permissions: [{ modulo: 'rent_a_car', accion: 'read' }],
};
const rentalPaths = [
  '/rent-a-car', '/rent-a-car/quotations', '/rent-a-car/vehicles', '/rent-a-car/contracts', '/rent-a-car/tariffs',
  '/rent-a-car/documents', '/rent-a-car/calendar', '/rent-a-car/settings',
];
const LocationProbe = () => {
  const location = useLocation();
  return <output aria-label="Ruta actual">{location.pathname + location.search}</output>;
};
const renderLayout = (path = '/rent-a-car', desktop = false) => {
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
    matches: query === '(min-width: 1024px)' && desktop, media: query, onchange: null,
    addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(() => true),
  }));
  return render(<MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <Routes><Route element={<AppLayout />}><Route path="*" element={<LocationProbe />} /></Route></Routes>
  </MemoryRouter>);
};
const openMore = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Abrir todas las secciones' }));
  return within(screen.getByRole('navigation', { name: 'Otras secciones' }));
};
const pathsIn = (element: HTMLElement) => within(element).getAllByRole('link').map((link) => link.getAttribute('href'));

beforeEach(() => {
  useAuthStore.setState({ user: reader, isAuthenticated: true });
  vi.stubGlobal('localStorage', { getItem: vi.fn(() => null), setItem: vi.fn() });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  useAuthStore.setState({ user: null });
});

describe('Rent a Car active links', () => {
  it.each(rentalPaths)('marks only %s active in the desktop sidebar', (path) => {
    renderLayout(path, true);
    const navigation = within(screen.getByRole('navigation', { name: 'Navegación principal' }));
    expect(navigation.getAllByRole('link', { current: 'page' }).map((link) => link.getAttribute('href'))).toEqual([path]);
    expect(navigation.getAllByRole('link').filter((link) => link.classList.contains('active'))).toHaveLength(1);
  });

  it.each(rentalPaths)('marks only %s active in mobile More', (path) => {
    renderLayout(path);
    const navigation = openMore();
    expect(navigation.getAllByRole('link', { current: 'page' }).map((link) => link.getAttribute('href'))).toEqual([path]);
    expect(navigation.getAllByRole('link').filter((link) => link.classList.contains('active'))).toHaveLength(1);
  });

  it('keeps the exact matching rule in the collapsed desktop rail', () => {
    renderLayout('/rent-a-car/settings', true);
    fireEvent.click(screen.getByRole('button', { name: 'Plegar navegación' }));
    const navigation = within(screen.getByRole('navigation', { name: 'Navegación principal' }));
    expect(navigation.getByRole('link', { name: 'Configuración' })).toHaveAttribute('aria-current', 'page');
    expect(navigation.getByRole('link', { name: 'Reservas' })).not.toHaveAttribute('aria-current');
  });

  it.each([true, false])('keeps legacy query links at the rental entry active (desktop: %s)', (desktop) => {
    renderLayout('/rent-a-car?tab=documentos', desktop);
    const navigation = desktop
      ? within(screen.getByRole('navigation', { name: 'Navegación principal' })) : openMore();
    expect(navigation.getByRole('link', { name: 'Reservas' })).toHaveAttribute('aria-current', 'page');
    expect(navigation.getAllByRole('link', { current: 'page' })).toHaveLength(1);
  });
});

describe('mobile More groups and personal menu', () => {
  it.each([true, false])('keeps hidden rental quotations separate from commercial quotations (desktop: %s)', (desktop) => {
    useAuthStore.setState({ user: {
      ...reader, role: 'admin',
      sidebarLayout: {
        groups: [{ id: 'personal', title: 'Mi orden', items: ['/rent-a-car/tariffs', '/quotations', '/rent-a-car'] }],
        hidden: ['/rent-a-car/quotations'],
      },
    } });
    renderLayout('/rent-a-car/tariffs', desktop);
    const navigation = desktop
      ? within(screen.getByRole('navigation', { name: 'Navegación principal' })) : openMore();
    expect(navigation.getAllByRole('link', { name: 'Cotizaciones' }).map((link) => link.getAttribute('href')))
      .toEqual(['/quotations']);
    expect(navigation.getAllByRole('link').map((link) => link.getAttribute('href')).slice(0, 3))
      .toEqual(['/rent-a-car/tariffs', '/quotations', '/rent-a-car']);
    expect(navigation.getByRole('link', { name: 'Tarifas' })).toHaveAttribute('aria-current', 'page');
  });

  it('offers a direct rental shortcut and preserves all grouped rental sections in More', () => {
    useAuthStore.setState({ user: { ...reader, role: 'admin' } });
    renderLayout();
    expect(pathsIn(screen.getByRole('navigation', { name: 'Navegación principal (móvil)' })))
      .toEqual(['/dashboard', '/work-orders', '/vehicles', '/purchases', '/rent-a-car']);
    const navigation = openMore();
    expect(navigation.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent))
      .toEqual(['Principal', 'Taller', 'Comercial', 'Rent a Car', 'Administración']);
    expect(pathsIn(navigation.getByRole('region', { name: 'Rent a Car' }))).toEqual([
      ...rentalPaths.slice(0, 4), '/rent-a-car/agreements', ...rentalPaths.slice(4),
    ]);
    expect(pathsIn(navigation.getByRole('region', { name: 'Comercial' })).some((path) => path?.startsWith('/rent-a-car')))
      .toBe(false);
    const morePaths = navigation.getAllByRole('link').map((link) => link.getAttribute('href'));
    expect(morePaths).toHaveLength(20);
    expect(new Set(morePaths).size).toBe(morePaths.length);
    expect(morePaths.filter((path) => ['/dashboard', '/work-orders', '/vehicles', '/purchases'].includes(path ?? ''))).toEqual([]);
  });

  it('opens reservations from the bottom bar and keeps the rental entry active in its child routes', () => {
    renderLayout('/rent-a-car/contracts');
    const quick = within(screen.getByRole('navigation', { name: 'Navegación principal (móvil)' }));
    const rental = quick.getByRole('link', { name: /^Rent a Car$/ });
    expect(rental).toHaveAttribute('href', '/rent-a-car');
    expect(rental).toHaveAttribute('aria-current', 'page');
    fireEvent.click(rental);
    expect(screen.getByLabelText('Ruta actual')).toHaveTextContent('/rent-a-car');
    expect(openMore().getByRole('region', { name: 'Rent a Car' })).toBeInTheDocument();
  });

  it('updates the rental shortcut when permission changes without a page reload', () => {
    renderLayout('/dashboard');
    const quick = within(screen.getByRole('navigation', { name: 'Navegación principal (móvil)' }));
    expect(quick.getByRole('link', { name: /^Rent a Car$/ })).toBeInTheDocument();
    act(() => useAuthStore.setState({ user: { ...reader, permissions: [] } }));
    expect(quick.queryByRole('link', { name: /^Rent a Car$/ })).not.toBeInTheDocument();
    expect(openMore().queryByRole('region', { name: 'Rent a Car' })).not.toBeInTheDocument();
    act(() => useAuthStore.setState({ user: reader }));
    expect(within(screen.getByRole('navigation', { name: 'Otras secciones' })).getByRole('region', { name: 'Rent a Car' })).toBeInTheDocument();
  });

  it('respects saved headings, order, hidden links and the legacy reservation in Comercial', () => {
    useAuthStore.setState({ user: {
      ...reader, permissions: [...reader.permissions!, { modulo: 'comercial', accion: 'read' }],
      sidebarLayout: {
        groups: [
          { id: 'agenda', title: 'Mi agenda', items: ['/rent-a-car/calendar', '/finance'] },
          { id: 'comercial', title: 'Comercial personal', items: ['/rent-a-car', '/clients', '/rent-a-car/tariffs'] },
          { id: 'primarios', title: 'Solo primarios', items: ['/dashboard', '/vehicles', '/quotations'] },
        ],
        hidden: ['/reports', '/rent-a-car/documents', '/rent-a-car/settings'],
      },
    } });
    renderLayout('/rent-a-car/tariffs');
    const navigation = openMore();
    expect(navigation.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent))
      .toEqual(['Mi agenda', 'Comercial personal', 'Rent a Car']);
    expect(pathsIn(navigation.getByRole('region', { name: 'Mi agenda' }))).toEqual(['/rent-a-car/calendar']);
    expect(pathsIn(navigation.getByRole('region', { name: 'Comercial personal' })))
      .toEqual(['/rent-a-car', '/clients', '/rent-a-car/tariffs', '/catalog']);
    expect(pathsIn(navigation.getByRole('region', { name: 'Rent a Car' })))
      .toEqual(['/rent-a-car/quotations', '/rent-a-car/vehicles', '/rent-a-car/contracts']);
    expect(navigation.queryByRole('region', { name: 'Solo primarios' })).not.toBeInTheDocument();
    expect(navigation.queryByRole('link', { name: 'Documentos' })).not.toBeInTheDocument();
    expect(navigation.queryByRole('link', { name: 'Configuración' })).not.toBeInTheDocument();
    expect(navigation.queryByRole('link', { name: 'Finanzas / Contabilidad' })).not.toBeInTheDocument();
    expect(navigation.getByRole('link', { name: 'Tarifas' })).toHaveAttribute('aria-current', 'page');
    expect(navigation.getByRole('link', { name: 'Reservas' })).not.toHaveAttribute('aria-current');
  });

  it('keeps a hidden legacy reservation hidden and omits groups with no visible links', () => {
    useAuthStore.setState({ user: {
      ...reader, sidebarLayout: { groups: [{ id: 'comercial', title: 'Comercial', items: [] }], hidden: ['/rent-a-car'] },
    } });
    renderLayout();
    const navigation = openMore();
    expect(navigation.queryByRole('region', { name: 'Comercial' })).not.toBeInTheDocument();
    expect(navigation.queryByRole('link', { name: 'Reservas' })).not.toBeInTheDocument();
    expect(pathsIn(navigation.getByRole('region', { name: 'Rent a Car' }))).toEqual(rentalPaths.slice(1));
  });

  it('removes all saved rental links when read permission is revoked and restores their saved order on grant', () => {
    const actor: UserPublic = { ...reader, sidebarLayout: {
      groups: [{ id: 'personal', title: 'Mis arriendos', items: [...rentalPaths].reverse() }], hidden: [],
    } };
    useAuthStore.setState({ user: actor });
    renderLayout();
    const navigation = openMore();
    expect(pathsIn(navigation.getByRole('region', { name: 'Mis arriendos' }))).toEqual([...rentalPaths].reverse());
    act(() => useAuthStore.setState({ user: { ...actor, permissions: [{ modulo: 'rent_a_car', accion: 'update' }] } }));
    expect(navigation.queryAllByRole('region')).toHaveLength(0);
    expect(navigation.queryAllByRole('link')).toHaveLength(0);
    act(() => useAuthStore.setState({ user: actor }));
    expect(pathsIn(navigation.getByRole('region', { name: 'Mis arriendos' }))).toEqual([...rentalPaths].reverse());
  });

  it('does not expose the rental group to a role without a rental grant', () => {
    useAuthStore.setState({ user: { ...reader, role: 'jefe', permissions: undefined } });
    renderLayout('/work-orders');
    const navigation = openMore();
    expect(navigation.queryByRole('region', { name: 'Rent a Car' })).not.toBeInTheDocument();
    expect(navigation.queryAllByRole('link').some((link) => link.getAttribute('href')?.startsWith('/rent-a-car'))).toBe(false);
  });

  it.each([
    ['Tarifas', '/rent-a-car/tariffs'], ['Cotizaciones', '/rent-a-car/quotations'],
  ])('navigates to %s from the grouped links and closes More', (label, path) => {
    renderLayout();
    const navigation = openMore();
    fireEvent.click(navigation.getByRole('link', { name: label }));
    expect(screen.queryByRole('dialog', { name: 'Más opciones' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Ruta actual').textContent).toBe(path);
  });
});
