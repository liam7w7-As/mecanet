import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { expect, it, vi } from 'vitest';

import { record } from '../../../components/rentals/__tests__/phase3-fixtures';
import { api } from '../../../lib/api';
import { useAuthStore } from '../../../stores/auth.store';
import RentACarPage from '../RentACarPage';

vi.mock('../../../lib/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn() }));
function Location() { const location = useLocation(); return <output aria-label="Filtros URL">{location.search}</output>; }

it('recupera filtros URL, reinicia página, exporta filtros completos y limpia conservando mes', async () => {
  useAuthStore.setState({ user: { id: 1, nombre: 'Admin', email: 'a@example.com', role: 'admin' } });
  vi.mocked(api.get).mockImplementation(async (url) => ({ data: url.endsWith('/models') ? [] : { items: [], total: 41, pageSize: 20, page: 1 } }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/rent-a-car?tab=reservas&q=cliente&tamano=L&mes=2026-12']}><RentACarPage /><Location /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(await screen.findByRole('button', { name: 'Página siguiente' }));
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/rent-a-car/reservations', expect.objectContaining({ params: expect.objectContaining({ page: 2 }) })));
  fireEvent.click(screen.getByRole('button', { name: /Filtros/ }));
  expect(screen.getByLabelText('Tamaño')).toHaveValue('L');
  fireEvent.change(screen.getByLabelText('Tipo de vehículo'), { target: { value: 'Pickup' } });
  fireEvent.change(screen.getByLabelText('Retiro desde'), { target: { value: '2026-12-01' } });
  fireEvent.change(screen.getByLabelText('Devolución hasta'), { target: { value: '2026-12-31' } });
  fireEvent.change(screen.getByLabelText('Etapa del arriendo'), { target: { value: 'en_arriendo' } });
  const url = new URL(screen.getByRole('link', { name: 'Exportar reservas a Excel' }).getAttribute('href')!, 'https://example.com');
  expect(Object.fromEntries(url.searchParams)).toEqual({ q: 'cliente', tamano: 'L', tipoVehiculo: 'Pickup', retiroDesde: '2026-12-01', devolucionHasta: '2026-12-31', etapa: 'en_arriendo' });
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/rent-a-car/reservations', expect.objectContaining({ params: expect.objectContaining({ tipoVehiculo: 'Pickup', page: 1 }) })));
  fireEvent.click(screen.getByRole('button', { name: 'Limpiar' }));
  expect(screen.getByLabelText('Tamaño')).toHaveValue(''); expect(screen.getByLabelText('Buscar reserva')).toHaveValue('');
  expect(screen.getByLabelText('Filtros URL')).toHaveTextContent('?tab=reservas&mes=2026-12');
});

it('Contratos muestra únicamente fechas y categoría, ignora filtros ajenos y reinicia página', async () => {
  useAuthStore.setState({ user: { id: 1, nombre: 'Admin', email: 'a@example.com', role: 'admin' } });
  vi.mocked(api.get).mockClear();
  vi.mocked(api.get).mockImplementation(async (url) => ({ data: url.endsWith('/configuration') ? record() : { items: [], total: 41, pageSize: 20, page: 1 } }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/rent-a-car/contracts?q=ignorar&estado=cancelado&tamano=L&retiroDesde=2026-12-30&retiroHasta=2026-12-01&fechaDesde=2026-12-01&categoriaRentacar=sedan']}><RentACarPage /></MemoryRouter></QueryClientProvider>);
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/rent-a-car/contracts', { params: { fechaDesde: '2026-12-01', categoriaRentacar: 'sedan', page: 1 } }));
  expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Tamaño')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Estado de la reserva')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Etapa del arriendo')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Fecha desde')).toHaveValue('2026-12-01');
  expect(screen.getByLabelText('Fecha hasta')).toHaveValue('');
  expect(screen.getByLabelText('Categoría')).toHaveValue('sedan');
  fireEvent.click(await screen.findByRole('button', { name: 'Página siguiente' }));
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/rent-a-car/contracts', { params: { fechaDesde: '2026-12-01', categoriaRentacar: 'sedan', page: 2 } }));
  fireEvent.change(screen.getByLabelText('Categoría'), { target: { value: 'suv-l' } });
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/rent-a-car/contracts', { params: { fechaDesde: '2026-12-01', categoriaRentacar: 'suv-l', page: 1 } }));
  fireEvent.change(screen.getByLabelText('Fecha hasta'), { target: { value: '2026-11-30' } });
  expect(screen.getByRole('alert')).toHaveTextContent('fecha final');
});

it.each(['cancelado', 'vencido'])('normaliza %s al cambiar de reservas a calendario', async (estado) => {
  useAuthStore.setState({ user: { id: 1, nombre: 'Admin', email: 'a@example.com', role: 'admin' } });
  vi.mocked(api.get).mockClear();
  vi.mocked(api.get).mockImplementation(async (url) => ({ data: url.endsWith('/calendar') ? { vehiculos: [], reservas: [] } : { items: [], total: 0, pageSize: 20 } }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[`/rent-a-car?estado=${estado}`]}><RentACarPage /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'Calendario' }));
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/rent-a-car/calendar', expect.objectContaining({ params: { mes: expect.any(String), pendientes: '0' } })));
  expect(screen.getByLabelText('Estado de la reserva')).toHaveValue('');
  expect(screen.getByLabelText('Estado de la reserva').querySelectorAll('option')).toHaveLength(4);
});
