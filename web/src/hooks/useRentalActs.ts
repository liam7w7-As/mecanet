import { useQuery } from '@tanstack/react-query';

import { rentalPath } from './useRentals';
import { api } from '../lib/api';

import type { RentalActDetail, RentalActPhoto, RentalActSignatureInput, RentalActStage, RentalActWrite, RentalReservation } from '@unithor/shared';

export const rentalActPath = (id: number, stage: RentalActStage) => `${rentalPath}/reservations/${id}/acts/${stage}`;
export const rentalActKey = (id: number, stage: RentalActStage) => ['rent-a-car', 'act', id, stage] as const;
export const rentalActPdfUrl = (id: number, stage: RentalActStage) => `/api${rentalActPath(id, stage)}/pdf`;

export const fetchRentalAct = async (id: number, stage: RentalActStage, signal?: AbortSignal) =>
  (await api.get<RentalActDetail>(rentalActPath(id, stage), { signal })).data;

export const useRentalAct = (id: number, stage: RentalActStage, enabled = true) => useQuery({
  queryKey: rentalActKey(id, stage),
  queryFn: ({ signal }) => fetchRentalAct(id, stage, signal),
  enabled,
  retry: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
});

export const saveRentalAct = async (id: number, stage: RentalActStage, input: RentalActWrite) =>
  (await api.put<RentalActDetail>(rentalActPath(id, stage), input)).data;

export const uploadRentalActPhoto = async (id: number, stage: RentalActStage, slot: number, revision: number, file: File) => {
  const data = new FormData();
  data.append('file', file);
  data.append('revision', String(revision));
  return (await api.put<RentalActDetail>(`${rentalActPath(id, stage)}/photos/${slot}`, data)).data;
};

export const deleteRentalActPhoto = async (id: number, stage: RentalActStage, slot: number, revision: number) =>
  (await api.delete<RentalActDetail>(`${rentalActPath(id, stage)}/photos/${slot}`, { data: { revision } })).data;

export const confirmRentalAct = async (id: number, stage: RentalActStage, revision: number) =>
  (await api.post<RentalReservation>(`${rentalActPath(id, stage)}/confirm`, { revision })).data;

export const saveRentalActSignature = async (id: number, stage: RentalActStage, input: RentalActSignatureInput) =>
  (await api.post<RentalActDetail>(`${rentalActPath(id, stage)}/signature`, input)).data;

export const rentalActSignatureUrl = (id: number, stage: RentalActStage, sha256: string) =>
  `/api${rentalActPath(id, stage)}/signature?sha256=${encodeURIComponent(sha256)}`;

/** Only authenticated, same-origin API photos are eligible; never use an external fallback. */
export const rentalActPhotoUrl = (id: number, stage: RentalActStage, photo: Pick<RentalActPhoto, 'slot' | 'revision' | 'url'>) => {
  const path = `/api${rentalActPath(id, stage)}/photos/${photo.slot}`;
  try {
    const parsed = new URL(photo.url, window.location.origin);
    if (parsed.origin === window.location.origin && parsed.pathname === path) {
      parsed.searchParams.set('revision', String(photo.revision));
      return `${parsed.pathname}${parsed.search}`;
    }
  } catch { /* Fall back to the protected endpoint, including for legacy empty URLs. */ }
  return `${path}?revision=${photo.revision}`;
};
