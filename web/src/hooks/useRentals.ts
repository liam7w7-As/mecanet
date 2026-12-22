import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RENTAL_TIMEZONE } from '@unithor/shared';

import { useDebouncedValue } from './useDebouncedValue';
import { api } from '../lib/api';

import type { RentalListFilters } from '../components/rentals/RentalFiltersPanel';
import type {
  CreateRentalReservation, RentalCalendar, RentalCalendarQuery, RentalDeposit, RentalDepositDecision, RentalDepositView, RentalReservation,
  RentalReservationQuery, RentalReturnInput, RentalTariff, RentalVehicle, RentalVehicleRateAssignment,
} from '@unithor/shared';

interface ReservationPage {
  items: RentalReservation[];
  total: number;
  page: number;
  pageSize: number;
}

interface RentalClient {
  id: number;
  origen?: 'rent_a_car';
  nombre: string;
  rut: string | null;
  email: string | null;
  telefono: string | null;
}

export const rentalPath = '/rent-a-car';
const depositsPath = '/finance/rental-deposits';
const key = ['rent-a-car'] as const;

export const useRentalCalendar = ({ mes, pendientes, ...filters }: Pick<RentalCalendarQuery, 'mes' | 'pendientes'> & RentalListFilters, enabled = true) => useQuery({
  queryKey: [...key, 'calendar', mes, pendientes, filters],
  queryFn: async ({ signal }) => (await api.get<RentalCalendar>(rentalPath + '/calendar', {
    params: { ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== undefined && value !== '')), mes, pendientes: pendientes ? '1' : '0' }, signal,
  })).data,
  refetchInterval: 30_000,
  enabled,
});

export const useRentalBookings = (filters: RentalReservationQuery, enabled = true) => {
  const q = useDebouncedValue(filters.q?.trim(), 250);
  return useQuery({
    queryKey: [...key, 'reservations', { ...filters, q }],
    queryFn: async () => (await api.get<ReservationPage>(rentalPath + '/reservations', { params: { ...filters, q } })).data,
    refetchInterval: 30_000,
    enabled,
  });
};

export const useRentalVehicles = (enabled = true) => useQuery({
  queryKey: [...key, 'vehicles'],
  queryFn: async () => (await api.get<RentalVehicle[]>(rentalPath + '/vehicles')).data,
  enabled,
});

export const useRentalClientSearch = (search: string, includeRentalCustomers = false) => {
  const q = useDebouncedValue(search.trim(), 250);
  return useQuery({
    queryKey: [...key, 'clients', q, includeRentalCustomers],
    queryFn: async ({ signal }) => (await api.get<RentalClient[]>(rentalPath + '/clients', {
      params: { q, ...(includeRentalCustomers ? { incluir: 'rent_a_car' } : {}) }, signal,
    })).data,
    enabled: q.length >= 2,
  });
};

export const useRentalDeposits = (page: number, view: RentalDepositView, enabled = true) => useQuery({
  queryKey: [...key, 'deposits', page, view],
  queryFn: async () => (await api.get<ReservationPage>(depositsPath, { params: { page, view } })).data,
  refetchInterval: 30_000,
  enabled,
});

export const useRentalMutation = <T, R,>(mutationFn: (input: T) => Promise<R>) => {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn, onSuccess: () => queryClient.invalidateQueries({ queryKey: key }) });
};

export const createReservation = async (input: CreateRentalReservation) =>
  (await api.post<RentalReservation>(rentalPath + '/reservations', input)).data;
export const saveRentalTariff = async ({ id, tarifa }: { id: number; tarifa: RentalTariff | RentalVehicleRateAssignment }) =>
  (await api.put<RentalTariff>(rentalPath + '/tariffs/' + id, tarifa)).data;
export const submitRentalDeposit = async ({ id, deposito, receipt }: { id: number; deposito: RentalDeposit; receipt?: File }) => {
  const url = `${rentalPath}/reservations/${id}/deposit`;
  if (!receipt) return (await api.post<RentalReservation>(url, deposito)).data;
  const fields = new FormData();
  fields.append('monto', String(deposito.monto));
  fields.append('banco', deposito.banco);
  fields.append('referencia', deposito.referencia);
  fields.append('file', receipt);
  return (await api.post<RentalReservation>(url, fields)).data;
};
export const rentalDepositReceiptUrl = (id: number) => `/api${depositsPath}/${id}/receipt`;
export const reviewRentalDeposit = async ({ id, decision }: { id: number; decision: RentalDepositDecision }) =>
  (await api.patch<RentalReservation>(`${depositsPath}/${id}`, decision)).data;
export const changeReservation = async ({ id, action }: { id: number; action: 'cancelar' | 'entregar' }) =>
  (await api.post<RentalReservation>(`${rentalPath}/reservations/${id}/actions/${action}`)).data;
export const registerReturn = async ({ id, input }: { id: number; input: RentalReturnInput }) =>
  (await api.post<RentalReservation>(`${rentalPath}/reservations/${id}/actions/devolver`, input)).data;

export const rentalTimeLabel = 'Hora de Chile · 24 h';
const rentalDate = new Intl.DateTimeFormat('es-CL', {
  timeZone: RENTAL_TIMEZONE, dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23',
});
export const formatRentalDate = (date: string): string => rentalDate.format(new Date(date));
