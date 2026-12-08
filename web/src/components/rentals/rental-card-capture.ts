export interface CardMask {
  x: number;
  y: number;
  width: number;
  height: number;
}

// Always retained; additional rectangles cover details outside this broad band.
export const DEFAULT_CARD_MASK: Readonly<CardMask> = Object.freeze({ x: 0, y: 0.22, width: 1, height: 0.6 });
export const CARD_IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp';
const MAX_RASTER_EDGE = 2400;
const clamp = (value: number) => Math.max(0, Math.min(1, value));

export function validateCardImage(file: File, maxFileSizeMb: number): string | null {
  if (!CARD_IMAGE_ACCEPT.split(',').includes(file.type.toLowerCase())
    || !file.size || file.size > maxFileSizeMb * 1024 * 1024) {
    return `Elige una imagen JPG, PNG o WebP de entre 1 byte y ${maxFileSizeMb} MB. No se admiten PDF.`;
  }
  return null;
}

export function cardMaskBetween(start: { x: number; y: number }, end: { x: number; y: number }): CardMask {
  return {
    x: clamp(Math.min(start.x, end.x)), y: clamp(Math.min(start.y, end.y)),
    width: Math.abs(clamp(end.x) - clamp(start.x)), height: Math.abs(clamp(end.y) - clamp(start.y)),
  };
}

export function paintMaskedCard(canvas: HTMLCanvasElement, image: HTMLImageElement, masks: readonly CardMask[]): void {
  if (!image.naturalWidth || !image.naturalHeight) throw new Error('No se pudo abrir la imagen.');
  const scale = Math.min(1, MAX_RASTER_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No se pudo preparar la imagen enmascarada.');
  context.globalAlpha = 1;
  context.globalCompositeOperation = 'source-over';
  context.filter = 'none';
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  context.fillStyle = '#000000';
  for (const mask of [DEFAULT_CARD_MASK, ...masks]) {
    // Round outwards and pad the edge so interpolation cannot reveal a digit.
    const left = Math.max(0, Math.floor(clamp(mask.x) * canvas.width) - 2);
    const top = Math.max(0, Math.floor(clamp(mask.y) * canvas.height) - 2);
    const right = Math.min(canvas.width, Math.ceil(clamp(mask.x + mask.width) * canvas.width) + 2);
    const bottom = Math.min(canvas.height, Math.ceil(clamp(mask.y + mask.height) * canvas.height) + 2);
    context.fillRect(left, top, right - left, bottom - top);
  }
}

export async function createMaskedCardFile(image: HTMLImageElement, masks: readonly CardMask[], maxFileSizeMb: number): Promise<File> {
  // A fresh raster and JPEG encoding copy pixels only, never source bytes/EXIF.
  const canvas = document.createElement('canvas');
  paintMaskedCard(canvas, image, masks);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
  if (!blob || blob.type !== 'image/jpeg' || !blob.size || blob.size > maxFileSizeMb * 1024 * 1024) {
    throw new Error('No se pudo preparar un JPEG enmascarado dentro del tamaño permitido.');
  }
  return new File([blob], 'tarjeta-enmascarada.jpg', { type: 'image/jpeg' });
}
