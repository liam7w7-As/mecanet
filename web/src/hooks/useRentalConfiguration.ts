import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { rentalConfigurationSchema, rentalResourceInputSchema, toRentalLocalTime, updateRentalConfigurationSchema } from '@unithor/shared';

import { api } from '../lib/api';

import type {
  RentalConfigurationRecord, RentalResource, RentalResourceInput, RentalResourceList, RentalUfSnapshot, UpdateRentalConfiguration,
} from '@unithor/shared';

const path = '/rent-a-car';
export const rentalConfigurationKeys = {
  configuration: ['rent-a-car', 'configuration'] as const,
  resources: ['rent-a-car', 'resources'] as const,
  uf: ['rent-a-car', 'uf'] as const,
};

export function useRentalConfiguration(enabled = true) {
  return useQuery({
    queryKey: rentalConfigurationKeys.configuration,
    queryFn: async ({ signal }) => {
      const { data } = await api.get<RentalConfigurationRecord>(`${path}/configuration`, { signal });
      if (!Number.isInteger(data.revision) || data.revision < 1) throw new Error('Revisa la versión de la configuración.');
      return { ...data, configuration: rentalConfigurationSchema.parse(data.configuration) };
    },
    enabled, staleTime: 30_000, refetchOnWindowFocus: false, retry: false,
  });
}

export function useRentalUf(enabled = true, refetchInterval?: number) {
  return useQuery({
    queryKey: [...rentalConfigurationKeys.uf, toRentalLocalTime(new Date()).slice(0, 10)],
    queryFn: async ({ signal }) => {
      const { data } = await api.get<RentalUfSnapshot>(`${path}/uf`, { signal });
      if (!data || !/^\d{4}-\d{2}-\d{2}$/.test(data.fecha) || !Number.isFinite(data.valor) || data.valor <= 0)
        throw new Error('No se recibió un valor válido de UF.');
      return data;
    },
    enabled, staleTime: 60_000, retry: false, refetchInterval,
  });
}

export function useUpdateRentalConfiguration() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: UpdateRentalConfiguration) =>
      (await api.put<RentalConfigurationRecord>(`${path}/configuration`, updateRentalConfigurationSchema.parse(input))).data,
    onSuccess: (record) => {
      client.setQueryData(rentalConfigurationKeys.configuration, record);
      void client.invalidateQueries({ queryKey: ['fleet-vehicles'] });
      void client.invalidateQueries({ queryKey: ['rent-a-car', 'vehicles'] });
    },
  });
}

export function useRentalResources(enabled = true) {
  return useQuery({
    queryKey: rentalConfigurationKeys.resources,
    queryFn: async ({ signal }) => (await api.get<RentalResourceList>(`${path}/resources`, { signal })).data,
    enabled, staleTime: 30_000, refetchOnWindowFocus: false, retry: false,
  });
}

export interface SaveRentalResourceInput {
  metadata: RentalResourceInput;
  file?: File;
  resource?: Pick<RentalResource, 'id' | 'revision'>;
}

export async function saveRentalResource({ metadata, file, resource }: SaveRentalResourceInput) {
  const body = new FormData();
  body.append('metadata', JSON.stringify(rentalResourceInputSchema.parse(metadata)));
  if (!resource && !file) throw new Error('Selecciona un archivo.');
  if (file) body.append('file', file);
  if (resource) body.append('revision', String(resource.revision));
  return resource
    ? (await api.put<RentalResource>(`${path}/resources/${resource.id}`, body)).data
    : (await api.post<RentalResource>(`${path}/resources`, body)).data;
}

export function useSaveRentalResource() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: saveRentalResource,
    onSuccess: () => client.invalidateQueries({ queryKey: rentalConfigurationKeys.resources }),
  });
}

export function useCreateRentalResourceSamples() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async () => (await api.post<RentalResourceList | RentalResource[]>(`${path}/resources/samples`)).data,
    onSuccess: () => client.invalidateQueries({ queryKey: rentalConfigurationKeys.resources }),
  });
}

/** Session-protected API route; storage keys and public object URLs never enter the UI. */
export const rentalResourceFileUrl = (id: number) => `/api${path}/resources/${id}/file`;
