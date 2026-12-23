import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useDebouncedValue } from './useDebouncedValue';
import { useSalesScopeEpoch } from './useSalesScopeEpoch';
import { api } from '../lib/api';
import { sharePdfOnWhatsApp } from '../lib/whatsapp';
import { useAuthStore } from '../stores/auth.store';

import type {
  CatalogItem,
  PaginatedResponse,
  WorkOrder,
  WorkOrderInspectionPhoto,
  WorkOrderWorksheet,
} from '../types/entities';
import type {
  ChangeWorkOrderStatusInput,
  CreateWorkOrderReentryInput,
  DeliverWorkOrderInput,
  CreateWorkOrderInput,
  UpdateWorkOrderInput,
  WorkOrderQueryInput,
  WorkOrderInspectionPhotoSlot,
  AssignWorkOrderMechanicInput,
  CreateWorkOrderRequestInput,
  ReviewWorkOrderRequestInput,
  UpdateWorkOrderExecutionInput,
  WorkOrderItemInput,
} from '@unithor/shared';

interface WorkOrderResponse {
  workOrder: WorkOrder;
}

/** El mecánico recibe la ficha restringida en vez del detalle completo. */
interface WorkOrderExecutionResponse {
  workOrder?: WorkOrder;
  worksheet?: WorkOrderWorksheet;
}

export interface WorkOrderMechanic {
  id: number;
  nombre: string;
  email: string;
}

export type WorkOrderQueryParams = Partial<WorkOrderQueryInput>;

export const workOrderKeys = {
  all: ['work-orders'] as const,
  lists: () => [...workOrderKeys.all, 'list'] as const,
  list: (params: WorkOrderQueryParams) => [...workOrderKeys.lists(), params] as const,
  details: () => [...workOrderKeys.all, 'detail'] as const,
  detail: (id: number) => [...workOrderKeys.details(), id] as const,
};

export const useWorkOrders = (queryParams: WorkOrderQueryParams, enabled = true) => {
  const epoch = useSalesScopeEpoch();
  const role = useAuthStore((state) => state.user?.role);
  const liveWorkshop = role && ['bodeguero', 'mecanico', 'jefe', 'admin', 'desarrollador'].includes(role);
  return useQuery({
    ...(liveWorkshop && { staleTime: 0, refetchOnWindowFocus: true, refetchInterval: 30_000 }),
    queryKey: workOrderKeys.list(queryParams),
    queryFn: async () => {
      const response = await api.get<PaginatedResponse<WorkOrder>>('/work-orders', {
        params: queryParams,
      });
      return response.data;
    },
    enabled,
    meta: { salesScopeEpoch: epoch },
    placeholderData: (previous, query) => query?.meta?.salesScopeEpoch === epoch ? previous : undefined,
  });
};

export const useWorkOrder = (id: number) =>
  useQuery({
    queryKey: workOrderKeys.detail(id),
    queryFn: async () => {
      const response = await api.get<WorkOrderResponse>(`/work-orders/${id}`);
      return response.data.workOrder;
    },
    enabled: Number.isInteger(id) && id > 0,
  });

export const useMechanics = (enabled = true) =>
  useQuery({
    queryKey: [...workOrderKeys.all, 'mechanics'],
    queryFn: async () => {
      const response = await api.get<{ mechanics: WorkOrderMechanic[] }>('/work-orders/mechanics');
      return response.data.mechanics ?? [];
    },
    enabled,
    staleTime: 60_000,
  });

const updateWorkOrderCaches = (
  queryClient: ReturnType<typeof useQueryClient>,
  workOrder: WorkOrder,
): void => {
  queryClient.setQueryData(workOrderKeys.detail(workOrder.id), workOrder);
  void queryClient.invalidateQueries({ queryKey: workOrderKeys.lists() });
  void queryClient.invalidateQueries({ queryKey: ['quotations'] });
  void queryClient.invalidateQueries({ queryKey: ['quotation-payments'] });
  void queryClient.invalidateQueries({ queryKey: ['finance'] });
  void queryClient.invalidateQueries({ queryKey: ['work-order-labor'] });
  void queryClient.invalidateQueries({ queryKey: ['work-order-quality'] });
  void queryClient.invalidateQueries({ queryKey: ['workshop-time'] });
  void queryClient.invalidateQueries({ queryKey: ['catalog'] });
  void queryClient.invalidateQueries({ queryKey: ['warehouses'] });
  void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  void queryClient.invalidateQueries({ queryKey: ['customer-email-preparation'] });
};

/**
 * Aplica la respuesta de ejecución/solicitud: los roles internos reciben la OT
 * completa; el mecánico recibe únicamente su ficha, que no debe cachearse como
 * detalle general.
 */
const applyExecutionResponse = (
  queryClient: ReturnType<typeof useQueryClient>,
  workOrderId: number,
  response: WorkOrderExecutionResponse,
): void => {
  if (response.workOrder) {
    updateWorkOrderCaches(queryClient, response.workOrder);
    return;
  }
  queryClient.setQueryData(['work-order-labor', 'worksheet', workOrderId], response.worksheet);
  void queryClient.invalidateQueries({ queryKey: workOrderKeys.detail(workOrderId) });
  void queryClient.invalidateQueries({ queryKey: workOrderKeys.lists() });
  void queryClient.invalidateQueries({ queryKey: ['work-order-labor'] });
  void queryClient.invalidateQueries({ queryKey: ['work-order-quality'] });
  void queryClient.invalidateQueries({ queryKey: ['workshop-time'] });
  void queryClient.invalidateQueries({ queryKey: ['quotations'] });
  void queryClient.invalidateQueries({ queryKey: ['catalog'] });
  void queryClient.invalidateQueries({ queryKey: ['warehouses'] });
  void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
};

export const useAssignWorkOrderMechanicMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, data }: { id: number; data: AssignWorkOrderMechanicInput }) => {
      const response = await api.patch<WorkOrderResponse>(`/work-orders/${id}/assignment`, data);
      return response.data.workOrder;
    },
    onSuccess: (workOrder) => updateWorkOrderCaches(queryClient, workOrder),
  });
};

export const useUpdateWorkOrderExecutionMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, data }: { id: number; data: UpdateWorkOrderExecutionInput }) => {
      const response = await api.patch<WorkOrderExecutionResponse>(
        `/work-orders/${id}/execution`,
        data,
      );
      return response.data;
    },
    onSuccess: (response, variables) =>
      applyExecutionResponse(queryClient, variables.id, response),
  });
};

export const useCreateWorkOrderRequestMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, data }: { id: number; data: CreateWorkOrderRequestInput }) => {
      const response = await api.post<WorkOrderExecutionResponse>(
        `/work-orders/${id}/requests`,
        data,
      );
      return response.data;
    },
    onSuccess: (response, variables) =>
      applyExecutionResponse(queryClient, variables.id, response),
  });
};

export const useReviewWorkOrderRequestMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      requestId,
      data,
    }: {
      id: number;
      requestId: number;
      data: ReviewWorkOrderRequestInput;
    }) => {
      const response = await api.patch<WorkOrderResponse>(
        `/work-orders/${id}/requests/${requestId}`,
        data,
      );
      return response.data.workOrder;
    },
    onSuccess: (workOrder) => updateWorkOrderCaches(queryClient, workOrder),
  });
};

export const useUpdateWorkOrderDpStageMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      workOrderId,
      stageId,
      data,
    }: {
      workOrderId: number;
      stageId: number;
      data: {
        assignedUserId?: number | null;
        status?: 'pendiente' | 'en_proceso' | 'completado';
        note?: string | null;
      };
    }) => {
      const response = await api.patch<WorkOrderExecutionResponse>(
        `/work-orders/${workOrderId}/dp-stages/${stageId}`,
        data,
      );
      return response.data;
    },
    onSuccess: (response, variables) =>
      applyExecutionResponse(queryClient, variables.workOrderId, response),
  });
};

export const useReviewWorkOrderDpQualityMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      workOrderId,
      itemId,
      data,
    }: {
      workOrderId: number;
      itemId: number;
      data: {
        status?: 'pendiente' | 'aprobado' | 'rechazado';
        note?: string | null;
      };
    }) => {
      const response = await api.patch<WorkOrderResponse>(
        `/work-orders/${workOrderId}/items/${itemId}/dp-ccf`,
        data,
      );
      return response.data.workOrder;
    },
    onSuccess: (workOrder) => updateWorkOrderCaches(queryClient, workOrder),
  });
};

export const useUpdateWorkOrderAccCustodyMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      workOrderId,
      itemId,
      data,
    }: {
      workOrderId: number;
      itemId: number;
      data: {
        entregado?: boolean;
        recibido?: boolean;
        warehouseId?: number;
        notaEntrega?: string | null;
      };
    }) => {
      const response = await api.patch<WorkOrderExecutionResponse>(
        `/work-orders/${workOrderId}/items/${itemId}/acc-custody`,
        data,
      );
      return response.data;
    },
    onSuccess: (response, variables) =>
      applyExecutionResponse(queryClient, variables.workOrderId, response),
  });
};

export const useAddWorkOrderItemMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      workOrderId,
      data,
    }: {
      workOrderId: number;
      data: Partial<WorkOrderItemInput> & Pick<WorkOrderItemInput, 'descripcion'>;
    }) => {
      const response = await api.post<WorkOrderResponse>(
        `/work-orders/${workOrderId}/items`,
        data,
      );
      return response.data.workOrder;
    },
    onSuccess: (workOrder) => updateWorkOrderCaches(queryClient, workOrder),
  });
};

export const useCreateWorkOrderMutation = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: CreateWorkOrderInput) => {
      const response = await api.post<WorkOrderResponse>('/work-orders', data);
      return response.data.workOrder;
    },
    onSuccess: (workOrder) => {
      updateWorkOrderCaches(queryClient, workOrder);
      void queryClient.invalidateQueries({ queryKey: workOrderKeys.all });
      void queryClient.invalidateQueries({ queryKey: ['vehicles'] });
    },
  });
};

export const useUpdateWorkOrderMutation = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, data }: { id: number; data: UpdateWorkOrderInput }) => {
      const response = await api.patch<WorkOrderResponse>(`/work-orders/${id}`, data);
      return response.data.workOrder;
    },
    onSuccess: (workOrder) => {
      updateWorkOrderCaches(queryClient, workOrder);
      void queryClient.invalidateQueries({ queryKey: ['vehicles'] });
    },
  });
};

export const useChangeWorkOrderStatusMutation = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, data }: { id: number; data: ChangeWorkOrderStatusInput }) => {
      const response = await api.patch<WorkOrderResponse>(`/work-orders/${id}/status`, data);
      return response.data.workOrder;
    },
    onSuccess: (workOrder) => updateWorkOrderCaches(queryClient, workOrder),
  });
};

export const useDeliverWorkOrderMutation = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, data }: { id: number; data: DeliverWorkOrderInput }) => {
      const response = await api.post<WorkOrderResponse>(`/work-orders/${id}/deliver`, data);
      return response.data.workOrder;
    },
    onSuccess: (workOrder) => {
      updateWorkOrderCaches(queryClient, workOrder);
      void queryClient.invalidateQueries({ queryKey: ['vehicles'] });
    },
  });
};

export const useCreateWorkOrderReentryMutation = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, data }: { id: number; data: CreateWorkOrderReentryInput }) => {
      const response = await api.post<WorkOrderResponse>(`/work-orders/${id}/reentry`, data);
      return response.data.workOrder;
    },
    onSuccess: (workOrder, variables) => {
      updateWorkOrderCaches(queryClient, workOrder);
      void queryClient.invalidateQueries({ queryKey: workOrderKeys.detail(variables.id) });
    },
  });
};

export interface InspectionPhotoUpload {
  slot: WorkOrderInspectionPhotoSlot;
  file: File;
}

export const useUploadWorkOrderInspectionPhotosMutation = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      id,
      photos,
      onProgress,
      onUploaded,
      onFailed,
      continueOnError = false,
      signal,
    }: {
      id: number;
      photos: InspectionPhotoUpload[];
      onProgress?: (slot: WorkOrderInspectionPhotoSlot, percent: number) => void;
      onUploaded?: (photo: WorkOrderInspectionPhoto) => void | Promise<void>;
      onFailed?: (slot: WorkOrderInspectionPhotoSlot, error: unknown) => void;
      continueOnError?: boolean;
      signal?: AbortSignal;
    }) => {
      const uploaded: WorkOrderInspectionPhoto[] = [];
      const failed: WorkOrderInspectionPhotoSlot[] = [];

      for (const photo of photos) {
        if (signal?.aborted) throw new Error('La subida quedó pendiente');
        try {
        const formData = new FormData();
        formData.append('photo', photo.file);
        onProgress?.(photo.slot, 0);
        const response = await api.post<{ photo: WorkOrderInspectionPhoto }>(
          `/work-orders/${id}/inspection/photos/${photo.slot}`,
          formData,
          {
            ...(signal ? { signal } : {}),
            onUploadProgress: (event) => {
              if (!event.total) return;
              onProgress?.(photo.slot, Math.round((event.loaded / event.total) * 100));
            },
          },
        );
        onProgress?.(photo.slot, 100);
        uploaded.push(response.data.photo);
        await onUploaded?.(response.data.photo);
        } catch (error) {
          onFailed?.(photo.slot, error);
          if (!continueOnError) throw error;
          failed.push(photo.slot);
        }
      }

      if (failed.length) throw new Error(`${failed.length} foto(s) pendientes de subir. Las demás fotos ya están guardadas.`);
      return uploaded;
    },
    onSettled: (_photos, _error, variables) => {
      void queryClient.invalidateQueries({ queryKey: workOrderKeys.detail(variables.id) });
      void queryClient.invalidateQueries({ queryKey: ['quotations', 'detail'] });
      void queryClient.invalidateQueries({ queryKey: ['customer-email-preparation'] });
    },
  });
};

export const useDeleteWorkOrderInspectionPhotoMutation = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, slot }: { id: number; slot: WorkOrderInspectionPhotoSlot }) => {
      await api.delete(`/work-orders/${id}/inspection/photos/${slot}`);
      return { id, slot };
    },
    onSuccess: ({ id }) => {
      void queryClient.invalidateQueries({ queryKey: workOrderKeys.detail(id) });
      void queryClient.invalidateQueries({ queryKey: ['quotations', 'detail'] });
    },
  });
};

export type CatalogPickerType = 'parte' | 'estandar' | 'especifico' | 'all' | 'DP' | 'ACC' | 'MEC';

export const useCatalogItems = (
  term: string,
  divisionOrType: CatalogPickerType = 'all',
  page = 1,
  subtipo?: string,
  enabled = true,
) => {
  const normalizedTerm = term.trim();
  const debouncedTerm = useDebouncedValue(normalizedTerm, 250);
  // Limpiar o cambiar de pestaña vuelve al catálogo completo de inmediato.
  const search = normalizedTerm === '' ? '' : debouncedTerm;
  const isDebouncing = normalizedTerm !== search;

  const params: Record<string, unknown> = {
    page,
    pageSize: 12,
    search: search || undefined,
  };

  if (divisionOrType === 'DP') {
    params.division = 'DP';
  } else if (divisionOrType === 'parte' || divisionOrType === 'ACC') {
    params.tipo = 'parte';
    if (subtipo) params.subtipo = subtipo;
  } else if (divisionOrType === 'estandar') {
    params.tipo = 'estandar';
  } else if (divisionOrType === 'especifico') {
    params.tipo = 'especifico';
  } else if (divisionOrType === 'MEC') {
    params.division = 'MEC';
    if (subtipo) params.subtipo = subtipo;
  }

  const query = useQuery({
    queryKey: ['catalog', 'picker', search, divisionOrType, subtipo, page],
    queryFn: async ({ signal }) => {
      const response = await api.get<PaginatedResponse<CatalogItem>>('/catalog', {
        signal,
        params,
      });
      return response.data;
    },
    // No pedir la página reiniciada con el término de la búsqueda anterior.
    enabled: enabled && !isDebouncing,
    staleTime: 60_000,
  });
  return { ...query, isDebouncing };
};

type PdfMode = 'open' | 'download';

interface PdfRequest {
  id: number;
  codigo: string;
  mode: PdfMode;
  previewWindow?: Window | null;
}

const presentPdf = (
  blob: Blob,
  filename: string,
  mode: PdfMode,
  previewWindow?: Window | null,
): void => {
  const objectUrl = URL.createObjectURL(blob);

  if (mode === 'open') {
    if (previewWindow) {
      previewWindow.location.href = objectUrl;
    } else {
      window.open(objectUrl, '_blank', 'noopener,noreferrer');
    }
  } else {
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    link.click();
  }

  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
};

export const useDownloadWorkOrderPdf = () => {
  const mutation = useMutation({
    mutationFn: async ({ id, codigo, mode, previewWindow }: PdfRequest) => {
      const response = await api.get<Blob>(`/work-orders/${id}/pdf`, {
        responseType: 'blob',
      });
      return { blob: response.data, filename: `${codigo}.pdf`, mode, previewWindow };
    },
    onSuccess: ({ blob, filename, mode, previewWindow }) => {
      presentPdf(blob, filename, mode, previewWindow);
    },
    onError: (_error, request) => request.previewWindow?.close(),
  });

  return {
    ...mutation,
    downloadPdf: (id: number, codigo: string) => mutation.mutate({ id, codigo, mode: 'download' }),
    openPdf: (id: number, codigo: string) => {
      const previewWindow = window.open('', '_blank');
      mutation.mutate({ id, codigo, mode: 'open', previewWindow });
    },
  };
};

export const useDownloadWorkOrderReceptionPdf = () => {
  const mutation = useMutation({
    mutationFn: async ({ id, codigo, mode, previewWindow }: PdfRequest) => {
      const response = await api.get<Blob>(`/work-orders/${id}/reception-pdf`, {
        responseType: 'blob',
      });
      return {
        blob: response.data,
        filename: `${codigo}-comprobante-recepcion.pdf`,
        mode,
        previewWindow,
      };
    },
    onSuccess: ({ blob, filename, mode, previewWindow }) => {
      presentPdf(blob, filename, mode, previewWindow);
    },
    onError: (_error, request) => request.previewWindow?.close(),
  });

  return {
    ...mutation,
    downloadPdf: (id: number, codigo: string) => mutation.mutate({ id, codigo, mode: 'download' }),
    openPdf: (id: number, codigo: string) => {
      const previewWindow = window.open('', '_blank');
      mutation.mutate({ id, codigo, mode: 'open', previewWindow });
    },
  };
};

interface ShareReceptionPdfRequest {
  id: number;
  codigo: string;
  phone?: string | null;
  text: string;
}

export const useShareWorkOrderReceptionPdf = () => {
  return useMutation({
    mutationFn: async ({ id, codigo, phone, text }: ShareReceptionPdfRequest) => {
      const response = await api.get<Blob>(`/work-orders/${id}/reception-pdf`, {
        responseType: 'blob',
      });
      return sharePdfOnWhatsApp({
        blob: response.data,
        filename: `${codigo}-comprobante-recepcion.pdf`,
        title: `Comprobante de recepción ${codigo}`,
        text,
        phone,
      });
    },
  });
};
