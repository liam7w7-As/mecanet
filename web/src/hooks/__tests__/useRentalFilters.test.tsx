import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { api } from '../../lib/api';
import { useRentalContractDirectory } from '../useRentalContracts';
import { rentalQuotationExportUrl } from '../useRentalQuotations';
import { useRentalBookings, useRentalCalendar } from '../useRentals';

import type { ReactNode } from 'react';

vi.mock('../../lib/api', () => ({ api: { get: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn() }));

const filters = { q: ' cliente ', tamano: 'L', tipoVehiculo: 'Pickup', estado: 'activo', etapa: 'en_arriendo', fechaDesde: '2026-12-01', fechaHasta: '2026-12-31', retiroDesde: '2026-12-02', retiroHasta: '2026-12-03', devolucionDesde: '2026-12-04', devolucionHasta: '2026-12-05', page: 2 } as const;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;

it('envía todos los parámetros a reservas, contratos y documentos', async () => {
  vi.mocked(api.get).mockResolvedValue({ data: { items: [], total: 0, pageSize: 20 } });
  renderHook(() => { useRentalBookings(filters); useRentalContractDirectory(false, filters.q, 2, filters); useRentalContractDirectory(true, filters.q, 2, filters); }, { wrapper });
  for (const endpoint of ['reservations', 'documents']) {
    await waitFor(() => expect(api.get).toHaveBeenCalledWith(`/rent-a-car/${endpoint}`, { params: { ...filters, q: 'cliente' } }));
  }
});

it('calendario envía tamaño, tipo y estado con el mes y pendientes', async () => {
  vi.mocked(api.get).mockResolvedValue({ data: { vehiculos: [], reservas: [] } });
  renderHook(() => useRentalCalendar({ mes: '2026-12', pendientes: false, tamano: 'XL', tipoVehiculo: 'SUV', estado: 'pendiente' }), { wrapper });
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/rent-a-car/calendar', { params: { mes: '2026-12', pendientes: '0', tamano: 'XL', tipoVehiculo: 'SUV', estado: 'pendiente' }, signal: expect.any(AbortSignal) }));
});

it('cotizaciones exporta tipo y todas las fechas sin paginación ni etapa', () => {
  const url = new URL(rentalQuotationExportUrl({ ...filters, estado: 'cotizada' }, 'excel'), 'https://example.com');
  expect(url.searchParams.get('tipoVehiculo')).toBe('Pickup');
  expect(url.searchParams.get('retiroDesde')).toBe('2026-12-02');
  expect(url.searchParams.get('devolucionHasta')).toBe('2026-12-05');
  expect(url.searchParams.has('page')).toBe(false); expect(url.searchParams.has('etapa')).toBe(false);
});
