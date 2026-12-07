import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { conflict, quotation, response } from '../../components/rentals/__tests__/rental-quotation-fixtures';
import { api } from '../../lib/api';
import {
  cancelRentalQuotation, convertRentalQuotation, createRentalQuotation, rentalQuotationExportUrl, updateRentalQuotation,
  useConvertRentalQuotation, useRentalQuotations,
} from '../useRentalQuotations';

import type { ReactNode } from 'react';

vi.mock('../../lib/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn() }));

describe('API de cotizaciones Rent a Car', () => {
  beforeEach(() => { vi.resetAllMocks(); });

  it('envía contratos exactos con revisiones y mantiene errores sin fallback a reservas/clientes', async () => {
    const quote = quotation(); vi.mocked(api.post).mockResolvedValue(response(quote)); vi.mocked(api.put).mockResolvedValue(response(quote));
    await createRentalQuotation(quote.input); await updateRentalQuotation({ id: quote.id, revision: quote.revision, input: quote.input });
    await cancelRentalQuotation({ id: quote.id, revision: quote.revision }); await convertRentalQuotation({ id: quote.id, revision: quote.revision });
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(api.put).toHaveBeenCalledWith('/rent-a-car/quotations/18', { revision: 3, input: quote.input });
    expect(vi.mocked(api.post).mock.calls).toEqual([
      ['/rent-a-car/quotations', quote.input], ['/rent-a-car/quotations/18/cancel', { revision: 3 }],
      ['/rent-a-car/quotations/18/reservation', { revision: 3 }],
    ]);
    const error = conflict('RENTAL_QUOTATION_REVISION'); vi.mocked(api.put).mockRejectedValueOnce(error);
    await expect(updateRentalQuotation({ id: 18, revision: 3, input: quote.input })).rejects.toBe(error);
  });

  it('debouncea búsqueda y pasa todos los filtros con señal de cancelación', async () => {
    vi.mocked(api.get).mockResolvedValue(response({ items: [], total: 0, page: 2, pageSize: 20 }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    renderHook(() => useRentalQuotations({ q: ' cliente ', estado: 'cotizada', tamano: 'XL', fechaDesde: '2026-12-01', fechaHasta: '2026-12-31', page: 2 }), { wrapper });
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/rent-a-car/quotations', {
      params: { q: 'cliente', estado: 'cotizada', tamano: 'XL', fechaDesde: '2026-12-01', fechaHasta: '2026-12-31', page: 2 }, signal: expect.any(AbortSignal),
    }));
    expect(rentalQuotationExportUrl({ q: ' cliente ', tamano: 'XL', page: 8 }, 'excel')).toBe('/api/rent-a-car/quotations/excel?q=cliente&tamano=XL');
  });

  it('invalida cotizaciones, vehículos y reservas después de convertir', async () => {
    vi.mocked(api.post).mockResolvedValue(response({ id: 70, codigo: 'RAC-26-70' }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(useConvertRentalQuotation, { wrapper });
    await act(async () => { await result.current.mutateAsync({ id: 18, revision: 3 }); });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['rent-a-car'] });
  });
});
