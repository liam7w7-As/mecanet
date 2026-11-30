import { afterEach, describe, expect, it, vi } from 'vitest';

import { prepareQuotationPhotoUpload } from '../quotation-photo-upload';

describe('Preparación de fotos de la cotización', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('envía una versión más pequeña de la foto sin reemplazar el original del borrador', async () => {
    const original = { name: 'capó.jpg', file: new Blob([new ArrayBuffer(600_000)], { type: 'image/jpeg' }) };
    const compressed = new Blob(['webp'], { type: 'image/webp' });
    const bitmap = { width: 4000, height: 3000, close: vi.fn() };
    const drawImage = vi.fn();
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => callback(compressed));

    await expect(prepareQuotationPhotoUpload(original)).resolves.toEqual({ file: compressed, name: 'capó.webp' });
    expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 1600, 1200);
    expect(bitmap.close).toHaveBeenCalledOnce();
    expect(original.file.type).toBe('image/jpeg');
    expect(original.file.size).toBe(600_000);
  });

  it('conserva el archivo si el navegador no logra decodificarlo', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('No se pudo abrir')));
    const original = { name: 'capó.jpg', file: new Blob([new ArrayBuffer(600_000)], { type: 'image/jpeg' }) };
    await expect(prepareQuotationPhotoUpload(original)).resolves.toBe(original);
  });
});
