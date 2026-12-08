import { useQuery } from '@tanstack/react-query';

import { useDebouncedValue } from './useDebouncedValue';
import { rentalPath } from './useRentals';
import { api } from '../lib/api';

import type { RentalListFilters } from '../components/rentals/RentalFiltersPanel';
import type { CreateDirectRentalContract, RentalContractDetail, RentalContractWrite, RentalDocumentInfo, RentalDocumentType, RentalReservation } from '@unithor/shared';

const reservationPath = (id: number) => `${rentalPath}/reservations/${id}`;
export const rentalContractPdfUrl = (id: number) => `/api${reservationPath(id)}/contract/pdf`;
export const rentalDocumentUrl = (id: number, type: RentalDocumentType) => `/api${reservationPath(id)}/documents/${type}`;
export const rentalContractKey = (id: number) => ['rent-a-car', 'contract', id] as const;

export const createDirectRentalContract = async (input: CreateDirectRentalContract) =>
  (await api.post<RentalContractDetail>(`${rentalPath}/contracts/direct`, input)).data;

export const useRentalContract = (id: number) => useQuery({
  queryKey: rentalContractKey(id),
  queryFn: async () => (await api.get<RentalContractDetail>(`${reservationPath(id)}/contract`)).data,
  refetchOnWindowFocus: false,
});

export const useRentalContractDirectory = (documents: boolean, search: string, page: number, filters: RentalListFilters = {}) => {
  const q = useDebouncedValue(search.trim(), 250);
  return useQuery({
    queryKey: ['rent-a-car', documents ? 'active-documents' : 'contracts', q, page, filters],
    queryFn: async () => (await api.get<{ items: RentalReservation[]; total: number; pageSize: number }>(
      documents ? rentalPath + '/documents' : rentalPath + '/reservations', { params: { ...filters, q, page } },
    )).data,
    refetchInterval: 30_000,
  });
};

export const saveRentalContract = async (id: number, input: RentalContractWrite) =>
  (await api.put<Pick<RentalContractDetail, 'campos' | 'revision' | 'updatedAt'>>(`${reservationPath(id)}/contract`, input)).data;

export const uploadRentalDocument = async (id: number, type: RentalDocumentType, revision: number, file: File) => {
  const data = new FormData();
  data.append('file', file);
  data.append('revision', String(revision));
  return (await api.put<RentalDocumentInfo>(`${reservationPath(id)}/documents/${type}`, data)).data;
};
