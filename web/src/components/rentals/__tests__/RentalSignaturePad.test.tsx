import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import RentalSignaturePad from '../RentalSignaturePad';

const png = `data:image/png;base64,${'A'.repeat(120)}`;
let width = 360;
let resized: ResizeObserverCallback;
const context = {
  clearRect: vi.fn(), drawImage: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), fill: vi.fn(),
  moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), strokeStyle: '', fillStyle: '', lineWidth: 0, lineCap: '', lineJoin: '',
};
beforeEach(() => {
  vi.clearAllMocks(); width = 360;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(png);
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({
    width, height: 180, left: 20, top: 10, right: width + 20, bottom: 190, x: 20, y: 10, toJSON() { return {}; },
  }));
  vi.stubGlobal('devicePixelRatio', 2);
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: ResizeObserverCallback) { resized = callback; }
    observe = vi.fn(); disconnect = vi.fn();
  });
  vi.stubGlobal('PointerEvent', class extends MouseEvent {
    pointerId: number; isPrimary: boolean; pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init); this.pointerId = init.pointerId ?? 1; this.isPrimary = init.isPrimary ?? true; this.pointerType = init.pointerType ?? 'touch';
    }
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('RentalSignaturePad', () => {
  it.each(['touch', 'pen', 'mouse'])('acepta %s, escala coordenadas por DPR y emite PNG solo tras dibujar', (pointerType) => {
    const onChange = vi.fn();
    render(<RentalSignaturePad value="" onChange={onChange} label="Firma de prueba" />);
    const canvas = screen.getByRole('img', { name: 'Firma de prueba' }) as HTMLCanvasElement;
    expect(canvas.width).toBe(720); expect(canvas.height).toBe(360);
    expect(canvas.style.touchAction).toBe('none');
    expect(onChange).not.toHaveBeenCalled(); expect(screen.getByRole('button', { name: 'Limpiar firma' })).toBeDisabled();
    fireEvent.pointerDown(canvas, { pointerId: 4, pointerType, button: 0, clientX: 40, clientY: 30 });
    fireEvent.pointerMove(canvas, { pointerId: 4, pointerType, clientX: 60, clientY: 40 });
    expect(context.moveTo).toHaveBeenCalledWith(40, 40); expect(context.lineTo).toHaveBeenCalledWith(80, 60);
    fireEvent.pointerUp(canvas, { pointerId: 4, pointerType });
    expect(onChange).toHaveBeenCalledTimes(1); expect(onChange).toHaveBeenCalledWith(png);
    expect(canvas.toDataURL).toHaveBeenCalledWith('image/png');
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar firma' }));
    expect(onChange).toHaveBeenLastCalledWith(''); expect(context.clearRect).toHaveBeenCalledWith(0, 0, 720, 360);
  });

  it('ignora otro dedo y conserva la tinta al cambiar tamaño sin generar una firma en blanco', () => {
    const onChange = vi.fn();
    render(<RentalSignaturePad value="" onChange={onChange} />);
    const canvas = screen.getByRole('img') as HTMLCanvasElement;
    fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: 40, clientY: 30 });
    fireEvent.pointerMove(canvas, { pointerId: 2, clientX: 90, clientY: 90 });
    fireEvent.pointerUp(canvas, { pointerId: 2 });
    expect(context.lineTo).not.toHaveBeenCalled(); expect(onChange).not.toHaveBeenCalled();
    fireEvent.pointerUp(canvas, { pointerId: 1 });
    const previous = onChange.mock.calls[0][0];
    width = 480;
    act(() => resized([], {} as ResizeObserver));
    expect(canvas.width).toBe(960); expect(context.drawImage).toHaveBeenCalledWith(expect.any(HTMLCanvasElement), 0, 0, 960, 360);
    expect(onChange).toHaveBeenCalledTimes(1); expect(onChange.mock.calls[0][0]).toBe(previous);
  });

  it('restaura value, admite borrado externo y bloquea todas las escrituras disabled', () => {
    let loaded: (() => void) | undefined;
    vi.stubGlobal('Image', class { set onload(callback: () => void) { loaded = callback; } set src(_value: string) {} });
    const onChange = vi.fn();
    const { rerender } = render(<RentalSignaturePad value={png} onChange={onChange} disabled />);
    act(() => loaded?.());
    expect(context.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 720, 360);
    const canvas = screen.getByRole('img');
    fireEvent.pointerDown(canvas, { pointerId: 1, button: 0 }); fireEvent.pointerUp(canvas, { pointerId: 1 });
    expect(screen.getByRole('button')).toBeDisabled(); expect(onChange).not.toHaveBeenCalled();
    rerender(<RentalSignaturePad value="" onChange={onChange} />);
    expect(context.clearRect).toHaveBeenCalledWith(0, 0, 720, 360);
    expect(screen.getByRole('button')).toBeDisabled(); expect(onChange).not.toHaveBeenCalled();
  });

  it('conserva también el trazo activo al rotar la pantalla antes de levantar el dedo', () => {
    const onChange = vi.fn();
    render(<RentalSignaturePad value="" onChange={onChange} />);
    const canvas = screen.getByRole('img');
    fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: 40, clientY: 30 });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 70, clientY: 60 });
    width = 480; act(() => resized([], {} as ResizeObserver));
    expect(onChange).toHaveBeenCalledTimes(1); expect(onChange).toHaveBeenCalledWith(png);
    fireEvent.pointerUp(canvas, { pointerId: 1 });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('permite desplazar sobre una firma deshabilitada y vuelve a capturar el trazo al editar', () => {
    const onChange = vi.fn();
    const view = render(<RentalSignaturePad value="" onChange={onChange} disabled />);
    const canvas = screen.getByRole('img');
    expect(canvas.style.touchAction).toBe('auto');
    fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: 40, clientY: 30 });
    fireEvent.pointerUp(canvas, { pointerId: 1 });
    expect(onChange).not.toHaveBeenCalled();

    view.rerender(<RentalSignaturePad value="" onChange={onChange} />);
    expect(canvas.style.touchAction).toBe('none');
    fireEvent.pointerDown(canvas, { pointerId: 2, button: 0, clientX: 40, clientY: 30 });
    fireEvent.pointerUp(canvas, { pointerId: 2 });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(png);
  });
});
