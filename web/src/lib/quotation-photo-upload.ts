import type { DpQuotationPhoto } from './dp-quotation-recovery';

const MIN_BYTES_TO_OPTIMIZE = 256 * 1024;
const TARGET_WIDTH = 1600;
const TARGET_HEIGHT = 1200;

const encodeCanvas = async (
  canvas: HTMLCanvasElement,
  mimeType: 'image/webp' | 'image/jpeg',
  quality: number,
): Promise<Blob | null> => {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mimeType, quality));
  return blob && blob.type === mimeType && blob.size > 0 ? blob : null;
};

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
      const scale = Math.min(1, TARGET_WIDTH / bitmap.width, TARGET_HEIGHT / bitmap.height);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d');
      if (!context) return photo;

      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      // Try WebP first; fall back to JPEG when canvas.toBlob lacks WebP support (e.g. iOS Safari).
      const webp = await encodeCanvas(canvas, 'image/webp', 0.85);
      if (webp && webp.size < photo.file.size) {
        return { file: webp, name: `${photo.name.replace(/\.[^.]+$/, '')}.webp` };
      }

      const jpeg = await encodeCanvas(canvas, 'image/jpeg', 0.82);
      if (jpeg && jpeg.size < photo.file.size) {
        return { file: jpeg, name: `${photo.name.replace(/\.[^.]+$/, '')}.jpg` };
      }

      return photo;
    } finally {
      bitmap.close();
    }
  } catch {
    return photo;
  }
};
