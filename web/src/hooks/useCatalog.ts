import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useCatalogEvents } from './useCatalogEvents';
import { api } from '../lib/api';

import type { CatalogItem, PaginatedResponse } from '../types/entities';
import type {
  CatalogItemQueryInput,
  CatalogScanResult,
  CreateCatalogItemInput,
  CreateCatalogItemsBulkInput,
  UpdateCatalogItemInput,
  UpdateStockInput,
} from '@unithor/shared';

interface CatalogItemResponse {
  item: CatalogItem;
}

export interface StockAdjustmentResponse {
  item: CatalogItem;
  stockAnterior: number;
  nuevoStock: number;
  delta: number;
  motivo: string | null;
}

export type CatalogQueryParams = Partial<CatalogItemQueryInput>;

export const catalogKeys = {
  all: ['catalog'] as const,
  lists: () => [...catalogKeys.all, 'list'] as const,
  list: (params: CatalogQueryParams) => [...catalogKeys.lists(), params] as const,
};

const replaceCatalogItem = (
  current: PaginatedResponse<CatalogItem> | undefined,
  item: CatalogItem,
): PaginatedResponse<CatalogItem> | undefined => {
  if (!current) return current;

  return {
    ...current,
    items: current.items.map((currentItem) =>
      currentItem.id === item.id
        ? {
            ...item,
            stockPorAlmacen: item.stockPorAlmacen ?? currentItem.stockPorAlmacen,
          }
        : currentItem,
    ),
  };
};

export const useCatalogItems = (queryParams: CatalogQueryParams, enabled = true) => {
  useCatalogEvents();
  return useQuery({
    queryKey: catalogKeys.list(queryParams),
    queryFn: async () => {
      const response = await api.get<PaginatedResponse<CatalogItem>>('/catalog', {
        params: queryParams,
      });
      return response.data;
    },
    enabled,
    placeholderData: keepPreviousData,
  });
};

export const useCreateCatalogItemMutation = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: CreateCatalogItemInput) => {
      const response = await api.post<CatalogItemResponse>('/catalog', data);
      return response.data.item;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: catalogKeys.all });
      void queryClient.invalidateQueries({ queryKey: ['warehouses'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
};

export const useUpdateCatalogItemMutation = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, data }: { id: number; data: UpdateCatalogItemInput }) => {
      const response = await api.patch<CatalogItemResponse>(`/catalog/${id}`, data);
      return response.data.item;
    },
    onSuccess: (item) => {
      queryClient.setQueriesData<PaginatedResponse<CatalogItem>>(
        { queryKey: catalogKeys.lists() },
        (current) => replaceCatalogItem(current, item),
      );
      void queryClient.invalidateQueries({ queryKey: catalogKeys.all });
      void queryClient.invalidateQueries({ queryKey: ['warehouses'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
};

export const useAdjustStockMutation = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, data }: { id: number; data: UpdateStockInput }) => {
      const response = await api.post<StockAdjustmentResponse>(`/catalog/${id}/stock`, data);
      return response.data;
    },
    onSuccess: ({ item }) => {
      queryClient.setQueriesData<PaginatedResponse<CatalogItem>>(
        { queryKey: catalogKeys.lists() },
        (current) => replaceCatalogItem(current, item),
      );
      void queryClient.invalidateQueries({ queryKey: catalogKeys.all });
      void queryClient.invalidateQueries({ queryKey: ['warehouses'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
};

export const useDeleteCatalogItemMutation = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: number) => {
      await api.delete(`/catalog/${id}`);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: catalogKeys.all });
      void queryClient.invalidateQueries({ queryKey: ['warehouses'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
};

export const useScanCatalogImageMutation = () =>
  useMutation({
    retry: false,
    mutationFn: async ({ file, signal }: { file: File; signal: AbortSignal }) => {
      const body = new FormData();
      body.append('imagen', file);
      return (
        await api.post<CatalogScanResult>('/catalog/scan', body, {
          signal,
          timeout: 55_000,
        })
      ).data;
    },
  });

export const useCreateCatalogItemsBulkMutation = () => {
  const queryClient = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: async (data: CreateCatalogItemsBulkInput) => {
      const response = await api.post<{ items: CatalogItem[] }>('/catalog/bulk', data);
      return response.data.items;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: catalogKeys.all });
      void queryClient.invalidateQueries({ queryKey: ['warehouses'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
};
