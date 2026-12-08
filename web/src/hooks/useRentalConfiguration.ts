import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { rentalConfigurationSchema, rentalResourceInputSchema, updateRentalConfigurationSchema } from '@unithor/shared';

import { api } from '../lib/api';

import type {
  RentalConfigurationRecord, RentalResource, RentalResourceInput, RentalResourceList, UpdateRentalConfiguration,
} from '@unithor/shared';

const path = '/rent-a-car';
export const rentalConfigurationKeys = {
  configuration: ['rent-a-car', 'configuration'] as const,
  resources: ['rent-a-car', 'resources'] as const,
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

export function useUpdateRentalConfiguration() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: UpdateRentalConfiguration) =>
      (await api.put<RentalConfigurationRecord>(`${path}/configuration`, updateRentalConfigurationSchema.parse(input))).data,
    onSuccess: (record) => {
      client.setQueryData(rentalConfigurationKeys.configuration, record);
      void client.invalidateQueries({ queryKey: ['fleet-vehicles'] });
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
