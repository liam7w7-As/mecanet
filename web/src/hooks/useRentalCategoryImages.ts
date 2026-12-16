import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '../lib/api';

import type { RentalCategoryReferenceImage } from '@unithor/shared';

export type RentalCategoryImage = RentalCategoryReferenceImage;
export interface RentalCategoryImageList {
  items: RentalCategoryImage[];
  maxImages: number;
  maxFileSizeMb: number;
}
export interface UploadRentalCategoryImages {
  categoryId: string;
  files: File[];
  requestId: string;
  onProgress?: (progress: number) => void;
}

export const rentalCategoryImagesKey = ['rent-a-car', '  category-images'] as const;
const path = '/rent-a-car';

export function useRentalCategoryImages(enabled = true) {
  return useQuery({
    queryKey: rentalCategoryImagesKey,
    queryFn: async ({ signal }) => (await api.get<RentalCategoryImageList>(`${path}/category-images`, { signal })).data,
    enabled, staleTime: 30_000, refetchOnWindowFocus: false, retry: false,
  });
}

function useAcceptImages() {
  const client = useQueryClient();
  return async (data: RentalCategoryImageList) => {
    await client.cancelQueries({ queryKey: rentalCategoryImagesKey });
    client.setQueryData(rentalCategoryImagesKey, data);
  };
}

export function useUploadRentalCategoryImages() {
  const accept = useAcceptImages();
  return useMutation({
    mutationFn: async ({ categoryId, files, requestId, onProgress }: UploadRentalCategoryImages) => {
      const body = new FormData();
      body.append('requestId', requestId);
      files.forEach((file) => body.append('files', file));
      return (await api.post<RentalCategoryImageList>(`${path}/categories/${encodeURIComponent(categoryId)}/images`, body, {
        onUploadProgress: ({ loaded, total }) => onProgress?.(total ? Math.min(100, Math.round(loaded / total * 100)) : 0),
      })).data;
    },
    onSuccess: accept,
    retry: false,
  });
}

export function useDeleteRentalCategoryImage() {
  const accept = useAcceptImages();
  return useMutation({
    mutationFn: async ({ categoryId, id }: Pick<RentalCategoryImage, 'categoryId' | 'id'>) =>
      (await api.delete<RentalCategoryImageList>(`${path}/categories/${encodeURIComponent(categoryId)}/images/${encodeURIComponent(id)}`)).data,
    onSuccess: accept,
    retry: false,
  });
}

/** Only the session-protected endpoint is eligible, including for saved snapshots. */
export function rentalCategoryImageFileUrl(image: RentalCategoryImage) {
  const expected = `/api${path}/category-images/${encodeURIComponent(image.id)}/file`;
  try {
    const url = new URL(image.url, window.location.origin);
    return url.origin === window.location.origin && url.pathname === expected ? `${url.pathname}${url.search}` : null;
  } catch { return null; }
}
