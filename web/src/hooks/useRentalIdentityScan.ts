import { useQuery } from '@tanstack/react-query';

import { api } from '../lib/api';

import type { RentalIdentityDocumentType, RentalIdentityScanResult } from '@unithor/shared';

const identityPath = (id: number) => `/rent-a-car/reservations/${id}/identity`;

export const scanRentalIdentity = async (id: number, file: File, tipo: RentalIdentityDocumentType, signal?: AbortSignal) => {
  const data = new FormData();
  data.append('file', file);
  data.append('tipo', tipo);
  return (await api.post<RentalIdentityScanResult>(`${identityPath(id)}/scan`, data, {
    timeout: 45_000, signal,
  })).data;
};

export const useRentalIdentityScan = (id: number) => useQuery({
  queryKey: ['rent-a-car', 'identity-scanner', id],
  queryFn: async () => (await api.get<{ configured: boolean; maxFileSizeMb: number }>(`${identityPath(id)}/scanner`)).data,
  retry: false,
  refetchOnWindowFocus: false,
});
