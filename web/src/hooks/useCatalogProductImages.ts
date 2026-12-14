import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { useRef, useState } from 'react';

import { api } from '../lib/api';

export interface CatalogProductImage {
  id: string;
  catalogItemId: number;
  nombre: string;
  isMain: boolean;
  url: string;
}
export type CatalogProductImageMetadata = Pick<CatalogProductImage, 'id' | 'nombre' | 'url'> & { catalogItemId?: number };
export interface CatalogProductImageList {
  items: CatalogProductImage[];
  maxImages: number;
  maxFileSizeMb: number;
}
export const catalogProductImagesKey = (id: number | null) => ['catalog-product-images', id] as const;
export function useCatalogProductImages(id: number | null, enabled = true) {
  return useQuery({
    queryKey: catalogProductImagesKey(id), enabled: id !== null && enabled,
    queryFn: async ({ signal }) => (await api.get<CatalogProductImageList>(`/catalog/${id}/images`, { signal })).data,
    staleTime: 30_000, retry: false,
  });
}

export function catalogProductImageFileUrl(image: CatalogProductImageMetadata) {
  try {
    const url = new URL(image.url, window.location.origin);
    const catalogItemId = image.catalogItemId ?? Number(/^\/api\/catalog\/([1-9]\d*)\/images\//.exec(url.pathname)?.[1]);
    if (!Number.isSafeInteger(catalogItemId) || catalogItemId <= 0) return null;
    const expected = `/api/catalog/${catalogItemId}/images/${encodeURIComponent(image.id)}/file`;
    return url.origin === window.location.origin && url.pathname === expected ? expected : null;
  } catch { return null; }
}

export function useCatalogProductImageActions() {
  const client = useQueryClient();
  const accept = async (data: CatalogProductImageList, id: number) => {
    await client.cancelQueries({ queryKey: catalogProductImagesKey(id) });
    client.setQueryData(catalogProductImagesKey(id), data);
    await Promise.all([
      client.invalidateQueries({ queryKey: ['catalog'] }),
      client.invalidateQueries({ queryKey: ['warehouses'] }),
    ]);
  };
  const upload = useMutation({
    retry: false,
    mutationFn: async ({ id, requestId, files, mainIndex, onProgress }: {
      id: number; requestId: string; files: File[]; mainIndex?: number; onProgress?: (value: number) => void;
    }) => {
      const body = new FormData();
      body.append('requestId', requestId);
      if (mainIndex !== undefined) body.append('mainIndex', String(mainIndex));
      files.forEach((file) => body.append('files', file));
      return (await api.post<CatalogProductImageList>(`/catalog/${id}/images`, body, {
        timeout: 120_000,
        onUploadProgress: ({ loaded, total }) => onProgress?.(total ? Math.min(100, Math.round(loaded / total * 100)) : 0),
      })).data;
    },
    onSuccess: (data, { id }) => accept(data, id),
  });
  const remove = useMutation({
    retry: false,
    mutationFn: async ({ id, imageId }: { id: number; imageId: string }) =>
      (await api.delete<CatalogProductImageList>(`/catalog/${id}/images/${imageId}`)).data,
    onSuccess: (data, { id }) => accept(data, id),
  });
  const main = useMutation({
    retry: false,
    mutationFn: async ({ id, imageId }: { id: number; imageId: string }) =>
      (await api.put<CatalogProductImageList>(`/catalog/${id}/images/${imageId}/main`)).data,
    onSuccess: (data, { id }) => accept(data, id),
  });
  return { upload, remove, main };
}

export interface DraftProductImage { id: string; file: File }
interface SaveOperation {
  id: number; requestId: string; files: DraftProductImage[]; removed: string[]; mainId: string | null; uploaded: boolean;
}

/** One upload receipt survives uncertain responses; product creation belongs to the parent form. */
export function useCatalogProductGalleryDraft(id: number | null, enabled = true) {
  const query = useCatalogProductImages(id, enabled);
  const actions = useCatalogProductImageActions();
  const [files, setFiles] = useState<DraftProductImage[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [mainId, setMainId] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [locked, setLocked] = useState(false);
  const operation = useRef<SaveOperation | null>(null);
  const saving = useRef(false);
  const images = (query.data?.items ?? []).filter((image) => !removed.includes(image.id));
  const maxImages = query.data?.maxImages ?? 6;
  const maxFileSizeMb = query.data?.maxFileSizeMb ?? 8;
  const selectedMainId = mainId ?? images.find((image) => image.isMain)?.id ?? images[0]?.id ?? files[0]?.id ?? null;

  const add = (selected: File[]) => {
    if (locked) return;
    if (images.length + files.length + selected.length > maxImages) { setError(new Error('Puedes guardar hasta 6 imágenes por producto.')); return; }
    if (selected.some((file) => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > maxFileSizeMb * 1024 * 1024 || !file.size)) {
      setError(new Error('Usa imágenes JPG, PNG o WebP de hasta 8 MB.')); return;
    }
    setError(null);
    setFiles((current) => [...current, ...selected.map((file) => ({ id: crypto.randomUUID(), file }))]);
  };
  const remove = (imageId: string) => {
    if (locked) return;
    if (files.some((image) => image.id === imageId)) setFiles((current) => current.filter((image) => image.id !== imageId));
    else setRemoved((current) => [...current, imageId]);
    if (mainId === imageId) setMainId(null);
    setError(null);
  };
  const save = async (productId: number) => {
    if (saving.current) return;
    saving.current = true;
    setError(null); setLocked(true); setProgress(0);
    const pending = operation.current ?? { id: productId, requestId: crypto.randomUUID(), files: [...files], removed: [...removed], mainId, uploaded: false };
    operation.current = pending;
    try {
      while (pending.removed.length) {
        const imageId = pending.removed[0]!;
        await actions.remove.mutateAsync({ id: pending.id, imageId });
        pending.removed.shift();
        setRemoved((current) => current.filter((entry) => entry !== imageId));
      }
      if (pending.files.length && !pending.uploaded) {
        const index = pending.files.findIndex((image) => image.id === pending.mainId);
        await actions.upload.mutateAsync({ id: pending.id, requestId: pending.requestId, files: pending.files.map((image) => image.file),
          ...(index >= 0 ? { mainIndex: index } : {}), onProgress: setProgress });
        pending.uploaded = true;
        setFiles([]);
      }
      if (pending.mainId && !pending.files.some((image) => image.id === pending.mainId)) {
        await actions.main.mutateAsync({ id: pending.id, imageId: pending.mainId });
      }
      operation.current = null;
      setMainId(null); setLocked(false); setProgress(null);
    } catch (failure) {
      setError(failure); setProgress(null);
      // A validation rejection rolled back the upload. Allow replacing a bad file.
      if (isAxiosError(failure) && failure.response?.status === 400 && !pending.uploaded) {
        operation.current = null; setLocked(false);
      }
      throw failure;
    } finally { saving.current = false; }
  };
  return { query, images, files, maxImages, maxFileSizeMb, selectedMainId, error, progress, locked,
    dirty: files.length > 0 || removed.length > 0 || mainId !== null,
    canEdit: id === null || !enabled || query.isSuccess,
    isPending: actions.upload.isPending || actions.remove.isPending || actions.main.isPending,
    add, remove, selectMain: (imageId: string) => { if (!locked) setMainId(imageId); }, save };
}
