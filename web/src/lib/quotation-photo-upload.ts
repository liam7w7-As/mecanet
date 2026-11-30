import type { DpQuotationPhoto } from './dp-quotation-recovery';

const MIN_BYTES_TO_OPTIMIZE = 512 * 1024;

export const prepareQuotationPhotoUpload = async (
  photo: Pick<DpQuotationPhoto, 'file' | 'name'>,
): Promise<Pick<DpQuotationPhoto, 'file' | 'name'>> => {
  if (photo.file.size <= MIN_BYTES_TO_OPTIMIZE || typeof createImageBitmap !== 'function') {
    return photo;
  }

  try {
    const bitmap = await createImageBitmap(photo.file);
    try {
      // Match the resolution saved by the API. Keep the original in the local draft.
      const scale = Math.min(1, 1600 / bitmap.width, 1200 / bitmap.height);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d');
      if (!context) return photo;

      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const file = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.85));
      if (!file || file.type !== 'image/webp' || !file.size || file.size >= photo.file.size) return photo;
      return { file, name: photo.name.replace(/\.[^.]+$/, '') + '.webp' };
    } finally {
      bitmap.close();
    }
  } catch {
    return photo;
  }
};
