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
  vi.mocked(api.get).mockImplementation(async (url) => ({ data: url.endsWith('/configuration') ? record() : { items: [], total: 41, pageSize: 20, page: 1 } }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/rent-a-car?tab=reservas&q=cliente&categoriaRentacar=sedan&mes=2026-12']}><RentACarPage /><Location /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(await screen.findByRole('button', { name: 'Página siguiente' }));
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/rent-a-car/reservations', expect.objectContaining({ params: expect.objectContaining({ page: 2 }) })));
  expect(screen.getByLabelText('Categoría Rent a Car')).toHaveValue('sedan');
  expect(screen.queryByLabelText('Tamaño')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Categoría Rent a Car'), { target: { value: 'pickup-24' } });
  fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-12-01' } });
  fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2026-12-31' } });
  const url = new URL(screen.getByRole('link', { name: 'Exportar reservas a Excel' }).getAttribute('href')!, 'https://example.com');
  expect(Object.fromEntries(url.searchParams)).toEqual({ q: 'cliente', categoriaRentacar: 'pickup-24', fechaDesde: '2026-12-01', fechaHasta: '2026-12-31' });
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/rent-a-car/reservations', expect.objectContaining({ params: expect.objectContaining({ categoriaRentacar: 'pickup-24', page: 1 }) })));
  fireEvent.click(screen.getByRole('button', { name: 'Limpiar' }));
  expect(screen.getByLabelText('Categoría Rent a Car')).toHaveValue(''); expect(screen.getByLabelText('Buscar reserva')).toHaveValue('');
  expect(screen.getByLabelText('Filtros URL')).toHaveTextContent('?tab=reservas&mes=2026-12');
});

it('Contratos comparte búsqueda, fechas y categoría e ignora filtros antiguos', async () => {
  useAuthStore.setState({ user: { id: 1, nombre: 'Admin', email: 'a@example.com', role: 'admin' } });
  vi.mocked(api.get).mockClear();
  vi.mocked(api.get).mockImplementation(async (url) => ({ data: url.endsWith('/configuration') ? record() : { items: [], total: 41, pageSize: 20, page: 1 } }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/rent-a-car/contracts?q=ignorar&estado=cancelado&tamano=L&retiroDesde=2026-12-30&retiroHasta=2026-12-01&fechaDesde=2026-12-01&categoriaRentacar=sedan']}><RentACarPage /></MemoryRouter></QueryClientProvider>);
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/rent-a-car/contracts', { params: { q: 'ignorar', fechaDesde: '2026-12-01', categoriaRentacar: 'sedan', page: 1 } }));
  expect(screen.getByRole('searchbox', { name: 'Buscar contrato' })).toHaveValue('ignorar');
  expect(screen.queryByLabelText('Tamaño')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Estado de la reserva')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Etapa del arriendo')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Desde')).toHaveValue('2026-12-01');
  expect(screen.getByLabelText('Hasta')).toHaveValue('');
  expect(screen.getByLabelText('Categoría Rent a Car')).toHaveValue('sedan');
  fireEvent.click(await screen.findByRole('button', { name: 'Página siguiente' }));
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/rent-a-car/contracts', { params: { q: 'ignorar', fechaDesde: '2026-12-01', categoriaRentacar: 'sedan', page: 2 } }));
  fireEvent.change(screen.getByLabelText('Categoría Rent a Car'), { target: { value: 'suv-l' } });
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/rent-a-car/contracts', { params: { q: 'ignorar', fechaDesde: '2026-12-01', categoriaRentacar: 'suv-l', page: 1 } }));
  fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2026-11-30' } });
  expect(screen.getByRole('alert')).toHaveTextContent('fecha final');
});

it('mantiene la categoría y el mes al entrar al calendario sin filtros antiguos invisibles', async () => {
  useAuthStore.setState({ user: { id: 1, nombre: 'Admin', email: 'a@example.com', role: 'admin' } });
  vi.mocked(api.get).mockClear();
  vi.mocked(api.get).mockImplementation(async (url) => ({ data: url.endsWith('/calendar') ? { vehiculos: [], reservas: [] } : { items: [], total: 0, pageSize: 20 } }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/rent-a-car?estado=cancelado&categoriaRentacar=sedan&mes=2026-12']}><RentACarPage /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'Calendario' }));
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/rent-a-car/calendar', expect.objectContaining({ params: { mes: '2026-12', pendientes: '0', categoriaRentacar: 'sedan' } })));
  expect(screen.queryByLabelText('Estado de la reserva')).not.toBeInTheDocument();
});
