import { Camera, LoaderCircle, Paperclip } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { CARD_IMAGE_ACCEPT, cardMaskBetween, createMaskedCardFile, paintMaskedCard, validateCardImage } from './rental-card-capture';

import type { CardMask } from './rental-card-capture';
import type { ChangeEvent, PointerEvent } from 'react';

interface Props {
  maxFileSizeMb: number;
  disabled: boolean;
  onPick: (file: File) => void;
  onStart?: () => void;
}

const button = 'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-brand-line bg-white px-3 py-1.5 text-xs font-semibold text-brand-primaryInk hover:bg-brand-pale disabled:opacity-50';

export default function RentalCardCapture({ maxFileSizeMb, disabled, onPick, onStart }: Props) {
  // The original stays inside this component. Only a confirmed raster may leave.
  const [rawFile, setRawFile] = useState<File | null>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [masks, setMasks] = useState<CardMask[]>([]);
  const [draft, setDraft] = useState<CardMask | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const drag = useRef<{ id: number; start: { x: number; y: number } } | null>(null);
  const version = useRef(0);
  const working = useRef(false);
  const disabledNow = useRef(disabled);
  disabledNow.current = disabled;
  const locked = disabled || processing;

  useEffect(() => () => { version.current += 1; }, []);
  useEffect(() => {
    if (!rawFile) return;
    let active = true;
    let url = '';
    const localImage = new Image();
    const failed = () => { if (active) setError('No se pudo abrir la imagen. Elige otra foto.'); };
    localImage.onload = () => {
      if (!active) return;
      if (!localImage.naturalWidth || !localImage.naturalHeight) { failed(); return; }
      setImage(localImage);
    };
    localImage.onerror = failed;
    try {
      url = URL.createObjectURL(rawFile);
      localImage.src = url;
    } catch { failed(); }
    return () => {
      active = false;
      localImage.onload = null;
      localImage.onerror = null;
      if (url) URL.revokeObjectURL(url);
    };
  }, [rawFile]);

  useEffect(() => {
    if (!image || !canvas.current) return;
    try { paintMaskedCard(canvas.current, image, draft ? [...masks, draft] : masks); }
    catch {
      setImage(null);
      setError('No se pudo preparar la vista enmascarada. Elige otra foto.');
    }
  }, [image, masks, draft]);

  const reset = () => {
    version.current += 1;
    drag.current = null;
    setRawFile(null); setImage(null); setMasks([]); setDraft(null); setConfirmed(false); setProcessing(false); setError('');
  };
  const pick = (event: ChangeEvent<HTMLInputElement>) => {
    const next = event.target.files?.[0];
    event.target.value = '';
    if (!next || disabledNow.current || working.current) return;
    reset();
    const invalid = validateCardImage(next, maxFileSizeMb);
    if (invalid) { setError(invalid); return; }
    onStart?.();
    setRawFile(next);
  };
  const point = (event: PointerEvent<HTMLCanvasElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)),
      y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height)),
    };
  };
  const cancelDrag = () => { drag.current = null; setDraft(null); };
  const prepare = async () => {
    if (!image || !confirmed || draft || locked || working.current) return;
    const request = version.current;
    working.current = true; setProcessing(true); setError('');
    try {
      const processed = await createMaskedCardFile(image, masks, maxFileSizeMb);
      if (request !== version.current || disabledNow.current) return;
      onPick(processed);
      reset();
    } catch {
      if (request === version.current) setError('No se pudo preparar la imagen enmascarada. Prueba con otra foto.');
    } finally {
      working.current = false;
      if (request === version.current) setProcessing(false);
    }
  };

  return <div role="group" aria-label="Foto privada de tarjeta" className="grid min-w-0 gap-2 text-xs text-brand-primaryInk">
    <p>Solo fotos. Cubre el número completo de la tarjeta (PAN) y el código de seguridad (CVV). La foto original se trabaja solo en este dispositivo.</p>
    <div className="flex flex-wrap gap-1.5">
      <input ref={camera} type="file" hidden disabled={locked} accept={CARD_IMAGE_ACCEPT} capture="environment"
        aria-label="Cámara · Tarjeta de crédito" onChange={pick} />
      <input ref={gallery} type="file" hidden disabled={locked} accept={CARD_IMAGE_ACCEPT}
        aria-label="Galería · Tarjeta de crédito" onChange={pick} />
      <button type="button" className={button} disabled={locked} onClick={() => camera.current?.click()}>
        <Camera className="h-4 w-4" aria-hidden="true" /> Cámara
      </button>
      <button type="button" className={button} disabled={locked} onClick={() => gallery.current?.click()}>
        <Paperclip className="h-4 w-4" aria-hidden="true" /> Galería
      </button>
    </div>
    {rawFile && <div className="grid min-w-0 gap-2 rounded-lg bg-brand-pale p-2">
      {image ? <>
        <p>Arrastra sobre la foto para añadir máscaras negras. La banda inicial se conserva. Revisa también los bordes y cualquier reflejo.</p>
        <div role="region" aria-label="Editor de máscaras de tarjeta" tabIndex={0}
          className="max-h-72 min-w-0 overflow-auto overscroll-contain rounded-lg bg-white">
          <canvas ref={canvas} role="img" aria-label="Vista previa local de tarjeta con máscaras opacas"
            className="block h-auto w-full cursor-crosshair touch-none" aria-disabled={locked}
            onPointerDown={(event) => {
              if (locked || event.button !== 0 || event.isPrimary === false || drag.current) return;
              event.preventDefault();
              drag.current = { id: event.pointerId, start: point(event) };
              setConfirmed(false); setDraft(cardMaskBetween(drag.current.start, drag.current.start));
              event.currentTarget.setPointerCapture?.(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (locked || drag.current?.id !== event.pointerId) return;
              setDraft(cardMaskBetween(drag.current.start, point(event)));
            }}
            onPointerUp={(event) => {
              if (drag.current?.id !== event.pointerId) return;
              const mask = cardMaskBetween(drag.current.start, point(event));
              if (!locked && mask.width > 0 && mask.height > 0) setMasks((current) => [...current, mask]);
              cancelDrag();
              event.currentTarget.releasePointerCapture?.(event.pointerId);
            }}
            onPointerCancel={cancelDrag} onLostPointerCapture={cancelDrag} />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={button} disabled={locked || !masks.length} onClick={() => {
            setMasks((current) => current.slice(0, -1)); setConfirmed(false);
          }}>Deshacer máscara</button>
          <button type="button" className={button} disabled={locked} onClick={() => {
            setMasks((current) => [...current, { x: 0, y: 0, width: 1, height: 1 }]); setConfirmed(false);
          }}>Cubrir toda la foto</button>
        </div>
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={confirmed} disabled={locked || draft !== null} className="mt-0.5"
            onChange={(event) => setConfirmed(event.target.checked)} />
          Confirmo que la imagen no muestra el número completo de la tarjeta (PAN) ni el código de seguridad (CVV).
        </label>
        <button type="button" className={`${button} justify-self-start`} disabled={locked || !confirmed || draft !== null}
          onClick={() => { void prepare(); }}>
          {processing && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {processing ? 'Preparando…' : 'Preparar imagen enmascarada'}
        </button>
      </> : !error && <p role="status">Abriendo foto en este dispositivo…</p>}
      <button type="button" className={`${button} justify-self-start`} disabled={locked} onClick={reset}>Cancelar foto</button>
    </div>}
    {error && <p role="alert" className="font-semibold text-red-800">{error}</p>}
  </div>;
}
