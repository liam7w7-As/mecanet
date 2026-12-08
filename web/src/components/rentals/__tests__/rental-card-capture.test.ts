import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mockCardRaster } from './rental-card-test-helpers';
import { cardMaskBetween, createMaskedCardFile, paintMaskedCard } from '../rental-card-capture';

describe('Raster de tarjeta · salida cerrada ante fallos', () => {
  let raster: ReturnType<typeof mockCardRaster>;
  let image: HTMLImageElement;
  beforeEach(() => { raster = mockCardRaster(); image = new Image(); });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it.each([null, new Blob(['png'], { type: 'image/png' }), new Blob([], { type: 'image/jpeg' }),
    new Blob([new Uint8Array(1024 * 1024 + 1)], { type: 'image/jpeg' })])('rechaza una salida inválida sin devolver el original', async (blob) => {
    raster.toBlob.mockImplementation((done) => done(blob));
    await expect(createMaskedCardFile(image, [], 1)).rejects.toThrow('JPEG enmascarado');
  });

  it('falla si no hay contexto de rasterización', async () => {
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);
    await expect(createMaskedCardFile(image, [], 8)).rejects.toThrow('No se pudo preparar');
    expect(raster.toBlob).not.toHaveBeenCalled();
  });

  it('normaliza arrastres inversos y limita máscaras a la imagen', () => {
    expect(cardMaskBetween({ x: 0.9, y: 0.8 }, { x: -0.2, y: 2 }))
      .toEqual({ x: 0, y: 0.8, width: 0.9, height: 1 - 0.8 });
  });

  it('limita la resolución conservando la banda opaca y la proporción', () => {
    const largeImage = document.createElement('img');
    Object.defineProperties(largeImage, { naturalWidth: { value: 8000 }, naturalHeight: { value: 4000 } });
    const canvas = document.createElement('canvas');
    paintMaskedCard(canvas, largeImage, []);
    expect([canvas.width, canvas.height]).toEqual([2400, 1200]);
    expect(raster.operations.get(canvas)).toEqual([
      { kind: 'fill', color: '#ffffff', args: [0, 0, 2400, 1200] },
      { kind: 'image', args: [0, 0, 2400, 1200] },
      { kind: 'fill', color: '#000000', args: [0, 262, 2400, 724] },
    ]);
    const context = raster.contexts.get(canvas)!;
    expect(context.globalAlpha).toBe(1); expect(context.globalCompositeOperation).toBe('source-over'); expect(context.filter).toBe('none');
  });
});
