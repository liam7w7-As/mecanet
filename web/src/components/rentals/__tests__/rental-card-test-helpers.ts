import { act, fireEvent, screen } from '@testing-library/react';
import { vi } from 'vitest';

export function mockCardRaster() {
  const images: HTMLImageElement[] = [];
  const urls = new Map<string, Blob>();
  const contexts = new Map<HTMLCanvasElement, CanvasRenderingContext2D>();
  const operations = new Map<HTMLCanvasElement, { kind: string; color?: string; args: number[] }[]>();
  vi.stubGlobal('Image', vi.fn(() => {
    const image = document.createElement('img');
    Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 600 } });
    images.push(image);
    return image;
  }));
  vi.stubGlobal('PointerEvent', MouseEvent);
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: vi.fn((blob: Blob) => {
    const url = `blob:local-${urls.size}`;
    urls.set(url, blob);
    return url;
  }) });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: vi.fn() });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    if (!contexts.has(this)) {
      const ops: { kind: string; color?: string; args: number[] }[] = [];
      const context = {
        fillStyle: '', globalAlpha: 1, globalCompositeOperation: 'source-over', filter: 'none',
        fillRect: vi.fn((...args: number[]) => { ops.push({ kind: 'fill', color: String(context.fillStyle), args }); }),
        drawImage: vi.fn((_image: CanvasImageSource, ...args: number[]) => { ops.push({ kind: 'image', args }); }),
      } as unknown as CanvasRenderingContext2D;
      operations.set(this, ops);
      contexts.set(this, context);
    }
    return contexts.get(this)!;
  });
  const encoded = new Blob(['burned-jpeg-pixels'], { type: 'image/jpeg' });
  const toBlob = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(encoded));
  return {
    images, urls, contexts, operations, encoded, toBlob,
    load: () => act(() => { images.at(-1)!.dispatchEvent(new Event('load')); }),
  };
}

export const cardPhoto = () => new File(['private-source-with-original-metadata'], 'private-original.png', { type: 'image/png' });

export function pickCard(file = cardPhoto(), input = 'Galería · Tarjeta de crédito') {
  fireEvent.change(screen.getByLabelText(input), { target: { files: [file] } });
  return file;
}

export function dragMask() {
  const canvas = screen.getByRole('img', { name: 'Vista previa local de tarjeta con máscaras opacas' });
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 100, height: 60 } as DOMRect);
  fireEvent.pointerDown(canvas, { button: 0, clientX: 10, clientY: 3 });
  fireEvent.pointerMove(canvas, { clientX: 40, clientY: 12 });
  fireEvent.pointerUp(canvas, { clientX: 40, clientY: 12 });
  return canvas as HTMLCanvasElement;
}

export function blobText(blob: Blob): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(blob);
  });
}
