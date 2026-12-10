import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import RentACarNavigation from '../../../components/rentals/RentACarNavigation';
import { api } from '../../../lib/api';
import { useAuthStore } from '../../../stores/auth.store';
import RentACarPage from '../RentACarPage';

import type { RentalReservation } from '@unithor/shared';
import type { AxiosResponse } from 'axios';

// The page selects these workspaces; their editors and mutations have separate tests.
vi.mock('../../../components/rentals/RentalConfigurationPanel', () => ({
  default: () => <section aria-label="Rental configuration panel" />,
}));
vi.mock('../../../components/rentals/RentalResourceLibrary', () => ({
  default: () => <section aria-label="Generic rental library" />,
}));
vi.mock('../../../components/rentals/RentalCalendar', () => ({
  default: () => <section aria-label="Rental calendar" />,
}));
vi.mock('../../../components/rentals/RentalContractDialog', () => ({
  default: ({ id, tab, canEdit }: { id: number; tab: string; canEdit: boolean }) =>
    <output aria-label="Private rental documents">{`${id}:${tab}:${canEdit ? 'editable' : 'read-only'}`}</output>,
}));
vi.mock('../../../lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn(),
}));

const reader = {
  id: 1, nombre: 'Rental reader', email: 'rental@example.test', role: 'vendedor' as const,
  permissions: [{ modulo: 'rent_a_car', accion: 'read' }] as const,
};
const activeRental: RentalReservation = {
  id: 14, codigo: 'RAC-26-14', fleetVehicleId: 8, estado: 'activo',
  retiroAt: '2026-12-03T12:00:00.000Z', devolucionAt: '2026-12-04T12:00:00.000Z',
  devueltoAt: null, cierreDevolucion: null, entregadoAt: '2026-12-03T12:00:00.000Z',
  deposito: null, depositoConfirmadoAt: null, depositoRechazado: null, createdAt: '2026-12-03T12:00:00.000Z',
  detalle: {
    nombre: 'Cliente privado', email: 'cliente@example.test', rut: '', telefono: '',
    patente: 'RACQ-01', vehiculo: 'Toyota Hilux', tipoVehiculo: 'Pickup',
    precioDiario: 50000, dias: 1, total: 50000, cargos: {}, lugarRetiro: 'Central', lugarDevolucion: 'Central', notas: '',
  },
};
const tabCases = [
  { tab: 'reservas', label: 'Reservas', path: '/rent-a-car' },
  { tab: 'contratos', label: 'Contratos', path: '/rent-a-car/contracts' },
  { tab: 'tarifas', label: 'Tarifas', path: '/rent-a-car/tariffs' },
  { tab: 'documentos', label: 'Documentos', path: '/rent-a-car/documents' },
  { tab: 'calendario', label: 'Calendario', path: '/rent-a-car/calendar' },
  { tab: 'configuracion', label: 'Configuración', path: '/rent-a-car/settings' },
];

const LocationProbe = () => {
  const location = useLocation();
  const navigate = useNavigate();
  return <>
    <output aria-label="Current rental URL">{location.pathname + location.search + location.hash}</output>
    <button onClick={() => navigate(-1)}>Back</button>
  </>;
};
const renderPage = (path: string) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/rent-a-car/quotations" element={<>
          <RentACarNavigation activeTab="cotizaciones" /><section aria-label="Rental quotations page" />
        </>} />
        <Route path="*" element={<RentACarPage />} />
      </Routes>
      <LocationProbe />
    </MemoryRouter>
  </QueryClientProvider>,
);
const rentalNav = () => within(screen.getByRole('navigation', { name: 'Rent a Car' }));

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.setState({ user: { ...reader, permissions: [...reader.permissions] } });
  vi.mocked(api.get).mockImplementation(async (path: string) => ({
    data: path.endsWith('/vehicles') ? [] : {
      items: path === '/rent-a-car/documents' ? [activeRental] : [], total: path === '/rent-a-car/documents' ? 1 : 0,
      page: 1, pageSize: 20,
    },
  }) as AxiosResponse);
});

describe('Rent a Car route integration', () => {
  it('places Cotizaciones second and navigates to its dedicated page without the vehicle fallback', () => {
    renderPage('/rent-a-car?tab=calendario&mes=2026-12&simulacion=1#detalle');
    expect(rentalNav().getAllByRole('button').map((button) => button.textContent?.trim()))
      .toEqual(['Reservas', 'Cotizaciones', 'Contratos', 'Tarifas', 'Documentos', 'Calendario', 'Configuración']);
    fireEvent.click(rentalNav().getByRole('button', { name: 'Cotizaciones' }));
    expect(screen.getByLabelText('Current rental URL').textContent)
      .toBe('/rent-a-car/quotations?mes=2026-12&simulacion=1#detalle');
    expect(screen.getByRole('region', { name: 'Rental quotations page' })).toBeInTheDocument();
    expect(rentalNav().getByRole('button', { name: 'Cotizaciones' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByRole('searchbox', { name: 'Buscar vehículo' })).not.toBeInTheDocument();
    fireEvent.click(rentalNav().getByRole('button', { name: 'Reservas' }));
    expect(screen.getByLabelText('Current rental URL').textContent)
      .toBe('/rent-a-car?mes=2026-12&simulacion=1#detalle');
    expect(screen.queryByRole('region', { name: 'Rental quotations page' })).not.toBeInTheDocument();
    expect(rentalNav().getByRole('button', { name: 'Reservas' })).toHaveAttribute('aria-current', 'page');
  });

  it('redirects a legacy quotation tab to the dedicated route without operational queries', () => {
    renderPage('/rent-a-car?tab=cotizaciones&q=RAC-26-14#detalle');
    expect(screen.getByLabelText('Current rental URL').textContent).toBe('/rent-a-car/quotations?q=RAC-26-14#detalle');
    expect(screen.getByRole('region', { name: 'Rental quotations page' })).toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalled();
  });

  it.each(['/rent-a-car?tab=reservas&q=RAC-26-14', '/rent-a-car?q=RAC-26-14'])(
    'initializes the reservation search from the conversion link %s', async (path) => {
      vi.mocked(api.get).mockResolvedValue({ data: { items: [activeRental], total: 1, page: 1, pageSize: 20 } } as AxiosResponse);
      renderPage(path);
      expect(screen.getByRole('searchbox', { name: 'Buscar reserva' })).toHaveValue('RAC-26-14');
      expect(await screen.findByText('RAC-26-14')).toBeInTheDocument();
      expect(api.get).toHaveBeenCalledWith('/rent-a-car/reservations', {
        params: { q: 'RAC-26-14', page: 1 },
      });
      expect(screen.getByLabelText('Current rental URL').textContent).toBe(path);
    },
  );

  it('limits the initial URL search to 100 characters and preserves the query on tab links', () => {
    const query = 'R'.repeat(120);
    renderPage(`/rent-a-car?tab=reservas&q=${query}&mes=2026-12#detalle`);
    expect(screen.getByRole('searchbox', { name: 'Buscar reserva' })).toHaveValue(query.slice(0, 100));
    expect(api.get).toHaveBeenCalledWith('/rent-a-car/reservations', expect.objectContaining({
      params: expect.objectContaining({ q: query.slice(0, 100) }),
    }));
    fireEvent.click(rentalNav().getByRole('button', { name: 'Cotizaciones' }));
    expect(screen.getByLabelText('Current rental URL').textContent)
      .toBe(`/rent-a-car/quotations?q=${query}&mes=2026-12#detalle`);
  });

  it.each(tabCases)('preserves the legacy $tab deep link', ({ tab, label }) => {
    const path = `/rent-a-car?tab=${tab}`;
    renderPage(path);
    expect(rentalNav().getByRole('button', { name: label })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByLabelText('Current rental URL')).toHaveTextContent(path);
  });

  it.each(['/rent-a-car?tab=vehiculos', '/rent-a-car/vehicles'])('redirects the removed vehicle tab from %s', (path) => {
    renderPage(path);
    expect(screen.getByLabelText('Current rental URL')).toHaveTextContent('/rent-a-car');
    expect(rentalNav().queryByRole('button', { name: 'Vehículos' })).not.toBeInTheDocument();
    expect(rentalNav().getByRole('button', { name: 'Reservas' })).toHaveAttribute('aria-current', 'page');
  });

  it('shows only the tariff panel and does not fetch the old vehicle list', () => {
    renderPage('/rent-a-car/tariffs');
    expect(screen.getByRole('region', { name: 'Tarifas de Rent a Car' })).toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalledWith('/rent-a-car/vehicles');
  });

  it.each(tabCases)('selects $label from $path even with a stale query tab', ({ label, path }) => {
    renderPage(`${path}?tab=reservas`);
    expect(rentalNav().getByRole('button', { name: label })).toHaveAttribute('aria-current', 'page');
  });

  it('switches to canonical paths and restores a legacy URL through browser history', () => {
    const legacy = '/rent-a-car?tab=calendario&mes=2026-12&simulacion=1#detalle';
    renderPage(legacy);
    fireEvent.click(rentalNav().getByRole('button', { name: 'Tarifas' }));
    expect(screen.getByLabelText('Current rental URL').textContent)
      .toBe('/rent-a-car/tariffs?mes=2026-12&simulacion=1#detalle');
    expect(rentalNav().getByRole('button', { name: 'Tarifas' })).toHaveAttribute('aria-current', 'page');
    fireEvent.click(rentalNav().getByRole('button', { name: 'Reservas' }));
    expect(screen.getByLabelText('Current rental URL').textContent)
      .toBe('/rent-a-car?mes=2026-12&simulacion=1#detalle');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByLabelText('Current rental URL').textContent).toBe(legacy);
    expect(rentalNav().getByRole('button', { name: 'Calendario' })).toHaveAttribute('aria-current', 'page');
  });

  it.each(['/rent-a-car/settings', '/rent-a-car?tab=configuracion'])(
    'integrates configuration for a read-only account at %s without operational queries', (path) => {
      renderPage(path);
      expect(screen.getByRole('region', { name: 'Rental configuration panel' })).toBeInTheDocument();
      expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Nueva reserva' })).not.toBeInTheDocument();
      expect(api.get).not.toHaveBeenCalled();
    },
  );

  it('separates the generic library from active-client documents and preserves edit permission', async () => {
    renderPage('/rent-a-car/documents');
    const views = within(screen.getByRole('navigation', { name: 'Vistas de documentos' }));
    expect(views.getByRole('button', { name: 'Biblioteca general' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('region', { name: 'Generic rental library' })).toBeInTheDocument();
    fireEvent.click(views.getByRole('button', { name: 'Documentos de arriendos activos' }));
    expect(await screen.findByText('Cliente privado')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/rent-a-car/documents', expect.objectContaining({ params: { q: '', page: 1 } }));

    fireEvent.click(views.getByRole('button', { name: 'Biblioteca general' }));
    expect(screen.getByRole('region', { name: 'Generic rental library' })).toBeInTheDocument();
    expect(screen.queryByText('Cliente privado')).not.toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    fireEvent.click(views.getByRole('button', { name: 'Documentos de arriendos activos' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ver documentos' }));
    expect(screen.getByLabelText('Private rental documents')).toHaveTextContent('14:documentos:read-only');
    act(() => useAuthStore.setState({ user: { ...reader, permissions: [
      ...reader.permissions, { modulo: 'rent_a_car', accion: 'update' },
    ] } }));
    await waitFor(() => expect(screen.getByLabelText('Private rental documents')).toHaveTextContent('14:documentos:editable'));
    expect(api.post).not.toHaveBeenCalled();
    expect(api.put).not.toHaveBeenCalled();
  });
});
