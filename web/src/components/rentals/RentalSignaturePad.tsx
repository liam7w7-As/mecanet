import { useEffect, useId, useRef, useState } from 'react';

import type { PointerEvent } from 'react';

export interface RentalSignaturePadProps {
  value: string;
  onChange: (dataurl: string) => void;
  disabled?: boolean;
  label?: string;
}

export function RentalSignaturePad({ value, onChange, disabled = false, label = 'Firma del cliente' }: RentalSignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointer = useRef<number | null>(null);
  const lastValue = useRef('');
  const changeRef = useRef(onChange);
  changeRef.current = onChange;
  const [hasInk, setHasInk] = useState(Boolean(value));
  const id = useId();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const ratio = Math.max(1, window.devicePixelRatio || 1);
      const width = Math.round(rect.width * ratio);
      const height = Math.round(rect.height * ratio);
      if (canvas.width === width && canvas.height === height) return;
      const copy = document.createElement('canvas');
      copy.width = canvas.width; copy.height = canvas.height;
      copy.getContext('2d')?.drawImage(canvas, 0, 0);
      canvas.width = width; canvas.height = height;
      canvas.getContext('2d')?.drawImage(copy, 0, 0, width, height);
      // A resize can happen while rotating a tablet mid-stroke.
      const drawing = pointer.current !== null;
      pointer.current = null;
      if (drawing) {
        const next = canvas.toDataURL('image/png');
        lastValue.current = next;
        changeRef.current(next);
      }
    };
    resize();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    observer?.observe(canvas);
    window.addEventListener('resize', resize);
    return () => { observer?.disconnect(); window.removeEventListener('resize', resize); };
  }, []);

  useEffect(() => {
    if (value === lastValue.current) return;
    lastValue.current = value;
    pointer.current = null;
    setHasInk(Boolean(value));
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (!value) return;
    let active = true;
    const image = new Image();
    image.onload = () => { if (active) context.drawImage(image, 0, 0, canvas.width, canvas.height); };
    image.src = value;
    return () => { active = false; };
  }, [value]);

  useEffect(() => { if (disabled) pointer.current = null; }, [disabled]);

  const point = (event: PointerEvent<HTMLCanvasElement>) => {
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    return { x: (event.clientX - rect.left) * canvas.width / rect.width, y: (event.clientY - rect.top) * canvas.height / rect.height };
  };
  const start = (event: PointerEvent<HTMLCanvasElement>) => {
    if (disabled || pointer.current !== null || event.button !== 0 || event.isPrimary === false) return;
    const canvas = event.currentTarget;
    const context = canvas.getContext('2d');
    if (!context) return;
    event.preventDefault();
    pointer.current = event.pointerId;
    canvas.setPointerCapture?.(event.pointerId);
    const { x, y } = point(event);
    const ratio = canvas.width / canvas.getBoundingClientRect().width;
    context.strokeStyle = '#152239'; context.fillStyle = '#152239';
    context.lineWidth = 2.4 * ratio; context.lineCap = 'round'; context.lineJoin = 'round';
    context.beginPath(); context.arc(x, y, context.lineWidth / 2, 0, Math.PI * 2); context.fill();
    context.beginPath(); context.moveTo(x, y);
    setHasInk(true);
  };
  const move = (event: PointerEvent<HTMLCanvasElement>) => {
    if (disabled || pointer.current !== event.pointerId) return;
    event.preventDefault();
    const { x, y } = point(event);
    const context = event.currentTarget.getContext('2d');
    context?.lineTo(x, y); context?.stroke();
  };
  const finish = (event: PointerEvent<HTMLCanvasElement>) => {
    if (disabled || pointer.current !== event.pointerId) return;
    event.preventDefault();
    pointer.current = null;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    const next = event.currentTarget.toDataURL('image/png');
    lastValue.current = next;
    onChange(next);
  };
  const clear = () => {
    if (disabled) return;
    const canvas = canvasRef.current;
    canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    pointer.current = null; lastValue.current = ''; setHasInk(false); onChange('');
  };

  return <div className="grid min-w-0 gap-2">
    <span id={id} className="font-semibold">{label}</span>
    <canvas ref={canvasRef} aria-labelledby={id} aria-disabled={disabled} role="img"
      className="w-full min-w-0 max-w-full rounded-lg border border-brand-border bg-white"
      style={{ height: 180, touchAction: disabled ? 'auto' : 'none', cursor: disabled ? 'default' : 'crosshair' }}
      onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish} />
    <button type="button" className="justify-self-start rounded border px-3 py-2 text-sm" disabled={disabled || !hasInk} onClick={clear}>Limpiar firma</button>
  </div>;
}

export default RentalSignaturePad;
