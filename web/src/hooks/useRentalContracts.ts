import { useQuery } from '@tanstack/react-query';

import { useDebouncedValue } from './useDebouncedValue';
import { rentalPath } from './useRentals';
import { api } from '../lib/api';

import type { RentalListFilters } from '../components/rentals/RentalFiltersPanel';
import type {
  CreateDirectRentalContract, RentalContractChargeInput, RentalContractDetail, RentalContractDirectoryQuery,
  RentalContractExtensionInput, RentalContractFields, RentalContractPayment, RentalContractPaymentInput,
  RentalContractPrices, RentalContractState, RentalContractWrite, RentalDocumentInfo, RentalDocumentType,
  RentalReservation, RentalSignatureInput,
} from '@unithor/shared';

export type ContractState = RentalContractState;
export type ContractFields = RentalContractFields;
export type ContractPriceWrite = RentalContractPrices;
export type ContractPayment = RentalContractPayment;
export type ContractDetail = RentalContractDetail;
export type ContractWrite = RentalContractWrite;
export type ContractDirectoryFilters = Partial<Omit<RentalContractDirectoryQuery, 'page'>>;
export type ContractDirectoryItem = RentalReservation;
export type ContractWriteResult = Pick<ContractDetail, 'campos' | 'revision' | 'updatedAt'> & Partial<ContractDetail>;
export type ContractActionResult = Pick<ContractDetail, 'revision'> & Partial<ContractDetail>;

const reservationPath = (id: number) => `${rentalPath}/reservations/${id}`;
export const rentalContractPdfUrl = (id: number) => `/api${reservationPath(id)}/contract/pdf`;
export const rentalDocumentUrl = (id: number, type: RentalDocumentType) => `/api${reservationPath(id)}/documents/${type}`;
export const rentalContractKey = (id: number) => ['rent-a-car', 'contract', id] as const;

export const createDirectRentalContract = async (input: CreateDirectRentalContract) =>
  (await api.post<ContractDetail>(`${rentalPath}/contracts/direct`, input)).data;

export const getRentalContract = async (id: number) => (await api.get<ContractDetail>(`${reservationPath(id)}/contract`)).data;
export const useRentalContract = (id: number) => useQuery({
  queryKey: rentalContractKey(id),
  queryFn: () => getRentalContract(id),
  refetchOnWindowFocus: false,
});

export const useRentalContractDirectory = (documents: boolean, search: string, page: number, filters: RentalListFilters & ContractDirectoryFilters = {}) => {
  const q = useDebouncedValue(search.trim(), 250);
  const params = documents ? { ...filters, q, page } : {
    ...(q ? { q } : {}),
    ...(filters.fechaDesde ? { fechaDesde: filters.fechaDesde } : {}),
    ...(filters.fechaHasta ? { fechaHasta: filters.fechaHasta } : {}),
    ...(filters.categoriaRentacar ? { categoriaRentacar: filters.categoriaRentacar } : {}), page,
  };
  return useQuery({
    queryKey: ['rent-a-car', documents ? 'active-documents' : 'contracts', params],
    queryFn: async () => (await api.get<{ items: ContractDirectoryItem[]; total: number; pageSize: number }>(
      documents ? rentalPath + '/documents' : rentalPath + '/contracts', { params },
    )).data,
    refetchInterval: 30_000,
  });
};

export const saveRentalContract = async (id: number, input: ContractWrite) =>
  (await api.put<ContractWriteResult>(`${reservationPath(id)}/contract`, input)).data;

const contractAction = async (id: number, action: string, input: unknown) =>
  (await api.post<ContractActionResult>(`${reservationPath(id)}/contract/${action}`, input)).data;
export const retainRentalContractGuarantee = (id: number, revision: number) => contractAction(id, 'guarantee/retain', { revision });
export const releaseRentalContractGuarantee = (id: number, revision: number, referencia: string) => contractAction(id, 'guarantee/release', { revision, referencia });
export const signRentalContract = (id: number, input: RentalSignatureInput) => contractAction(id, 'sign', input);
export const addRentalContractPayment = (id: number, input: RentalContractPaymentInput) => contractAction(id, 'payments', input);
export const addRentalContractCharge = (id: number, input: RentalContractChargeInput) => contractAction(id, 'charges', input);
export const extendRentalContract = (id: number, input: RentalContractExtensionInput) => contractAction(id, 'extend', input);
export const waiveRentalContractDelay = (id: number, motivo: string) => contractAction(id, 'waive-delay', { motivo });
export const finalizeRentalContract = (id: number, revision: number) => contractAction(id, 'finalize', { revision });

export const uploadRentalDocument = async (id: number, type: RentalDocumentType, revision: number, file: File) => {
  const data = new FormData();
  data.append('file', file);
  data.append('revision', String(revision));
  if (type === 'tarjeta_credito') data.append('masked', '1');
  return (await api.put<RentalDocumentInfo>(`${reservationPath(id)}/documents/${type}`, data)).data;
};
