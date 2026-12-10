import { useQuery } from '@tanstack/react-query';

import { useDebouncedValue } from './useDebouncedValue';
import { rentalPath, useRentalMutation } from './useRentals';
import { api } from '../lib/api';

import type {
  CreateRentalQuotation, RentalQuotation, RentalQuotationPage, RentalQuotationQuery, RentalReservation, UpdateRentalQuotation,
} from '@unithor/shared';

export const rentalQuotationsPath = `${rentalPath}/quotations`;
export const rentalQuotationKeys = {
  lists: ['rent-a-car', 'quotations'] as const,
  detail: (id: number) => ['rent-a-car', 'quotations', 'detail', id] as const,
};

export function useRentalQuotations(filters: RentalQuotationQuery, enabled = true) {
  const q = useDebouncedValue(filters.q?.trim(), 250);
  return useQuery({
    queryKey: [...rentalQuotationKeys.lists, { ...filters, q }],
    queryFn: async ({ signal }) => (await api.get<RentalQuotationPage>(rentalQuotationsPath, {
      params: { ...filters, q }, signal,
    })).data,
    enabled,
  });
}

export function useRentalQuotation(id: number, enabled = true) {
  return useQuery({
    queryKey: rentalQuotationKeys.detail(id),
    queryFn: async ({ signal }) => (await api.get<RentalQuotation>(`${rentalQuotationsPath}/${id}`, { signal })).data,
    enabled,
    refetchOnWindowFocus: false,
  });
}

export const createRentalQuotation = async (input: CreateRentalQuotation) =>
  (await api.post<RentalQuotation>(rentalQuotationsPath, input)).data;
export const updateRentalQuotation = async ({ id, ...body }: UpdateRentalQuotation & { id: number }) =>
  (await api.put<RentalQuotation>(`${rentalQuotationsPath}/${id}`, body)).data;
export const cancelRentalQuotation = async ({ id, revision }: { id: number; revision: number }) =>
  (await api.post<RentalQuotation>(`${rentalQuotationsPath}/${id}/cancel`, { revision })).data;
export const convertRentalQuotation = async ({ id, revision }: { id: number; revision: number }) =>
  (await api.post<RentalReservation>(`${rentalQuotationsPath}/${id}/reservation`, { revision })).data;

export const useCreateRentalQuotation = () => useRentalMutation(createRentalQuotation);
export const useUpdateRentalQuotation = () => useRentalMutation(updateRentalQuotation);
export const useCancelRentalQuotation = () => useRentalMutation(cancelRentalQuotation);
export const useConvertRentalQuotation = () => useRentalMutation(convertRentalQuotation);

/** Export the complete filtered result, independently of the visible page. */
export function rentalQuotationExportUrl(filters: RentalQuotationQuery, format: 'pdf' | 'excel') {
  const params = new URLSearchParams();
  for (const key of ['q', 'categoriaRentacar', 'estado', 'fechaDesde', 'fechaHasta', 'tamano', 'tipoVehiculo', 'retiroDesde', 'retiroHasta', 'devolucionDesde', 'devolucionHasta'] as const) {
    const value = filters[key]?.trim();
    if (value) params.set(key, value);
  }
  const query = params.toString();
  return `/api${rentalQuotationsPath}/${format}${query ? `?${query}` : ''}`;
}

export const rentalQuotationPdfUrl = (id: number) => `/api${rentalQuotationsPath}/${id}/pdf`;
export const rentalQuotationReservationUrl = (codigo: string) => `/rent-a-car?tab=reservas&q=${encodeURIComponent(codigo)}`;
