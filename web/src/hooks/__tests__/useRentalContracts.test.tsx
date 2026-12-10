import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../../lib/api';
import { uploadRentalDocument, useRentalContractDirectory } from '../useRentalContracts';

import type { ReactNode } from 'react';

vi.mock('../../lib/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.get).mockResolvedValue({ data: { items: [], total: 0, pageSize: 20 } });
  vi.mocked(api.put).mockResolvedValue({ data: {} });
});

describe('API de contratos', () => {
  it('usa GET /contracts con búsqueda, fechas, categoría y página', async () => {
    const filters = { fechaDesde: '2026-12-01', fechaHasta: '2026-12-31', categoriaRentacar: 'pickup-24', estado: 'activo', etapa: 'sin_entregar', tamano: 'L', retiroDesde: '2026-12-10', q: 'ignorar' };
    renderHook(() => useRentalContractDirectory(false, '  cliente  ', 3, filters), { wrapper });
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/rent-a-car/contracts', { params: {
      q: 'cliente', fechaDesde: '2026-12-01', fechaHasta: '2026-12-31', categoriaRentacar: 'pickup-24', page: 3,
    } }));
  });

  it('conserva el buscador y filtros del directorio de documentos', async () => {
    renderHook(() => useRentalContractDirectory(true, '  cliente  ', 2, { estado: 'activo', etapa: 'en_arriendo' }), { wrapper });
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/rent-a-car/documents', { params: { estado: 'activo', etapa: 'en_arriendo', q: 'cliente', page: 2 } }));
  });

  it('envía el archivo procesado y masked=1 únicamente para tarjeta de crédito', async () => {
    const processed = new File(['redactado'], 'tarjeta-redactada.png', { type: 'image/png' });
    await uploadRentalDocument(14, 'tarjeta_credito', 2, processed);
    const [url, body] = vi.mocked(api.put).mock.calls[0];
    expect(url).toBe('/rent-a-car/reservations/14/documents/tarjeta_credito');
    expect((body as FormData).get('file')).toBe(processed);
    expect((body as FormData).get('revision')).toBe('2');
    expect((body as FormData).get('masked')).toBe('1');
    await uploadRentalDocument(14, 'garantia_voucher', 0, new File(['voucher'], 'voucher.pdf', { type: 'application/pdf' }));
    expect((vi.mocked(api.put).mock.calls[1][1] as FormData).get('masked')).toBeNull();
  });
});
