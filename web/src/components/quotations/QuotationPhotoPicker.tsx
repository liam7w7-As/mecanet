import { QUOTATION_MAX_PHOTOS } from '@unithor/shared';
import { Camera, Images, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';

import { INSPECTION_PHOTO_ACCEPT, MAX_INSPECTION_PHOTO_MB, validateInspectionFile } from '../../lib/inspection-photos';

import type { DpQuotationPhoto } from '../../lib/dp-quotation-recovery';
import type { ChangeEvent } from 'react';

const buttonClass = 'dp-quote-control inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-brand-line px-3 text-brand-primaryInk hover:bg-brand-pale disabled:opacity-50';

function PhotoThumbnail({ photo, onRemove }: { photo: DpQuotationPhoto; onRemove: () => void }) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  useEffect(() => {
    if (typeof URL.createObjectURL !== 'function') return;
    const url = URL.createObjectURL(photo.file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photo.file]);

  return (
    <li className="min-w-0 overflow-hidden rounded-lg border border-brand-line bg-brand-pale">
      <div className="relative h-16">
        {previewUrl && <img src={previewUrl} alt="" className="h-full w-full object-cover" />}
        <button type="button" aria-label={`Quitar ${photo.name}`} onClick={onRemove}
          className="absolute right-1 top-1 grid h-8 w-8 place-items-center rounded-full bg-white text-brand-primaryInk shadow-sm hover:bg-rose-100 hover:text-rose-700"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <p className="dp-quote-secondary truncate px-2 py-1" title={photo.name}>{photo.name}</p>
    </li>
  );
}

export default function QuotationPhotoPicker({ photos, onChange }: {
  photos: DpQuotationPhoto[];
  onChange: (photos: DpQuotationPhoto[]) => void;
}) {
  const cameraInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);
  const limitsId = useId();
  const [error, setError] = useState('');
  const full = photos.length >= QUOTATION_MAX_PHOTOS;

  const addPhotos = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (!files.length) return;

    const next = [...photos];
    let validationError = '';
    for (const file of files) {
      if (next.length >= QUOTATION_MAX_PHOTOS) {
        validationError ||= `Puedes adjuntar hasta ${QUOTATION_MAX_PHOTOS} fotos.`;
        break;
      }
      const fileError = validateInspectionFile(file);
      if (fileError) {
        validationError ||= `${file.name}: ${fileError}`;
        continue;
      }
      next.push({ id: crypto.randomUUID(), name: file.name, file });
    }
    if (next.length > photos.length) onChange(next);
    setError(validationError);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden
          aria-label="Foto de la cámara" onChange={addPhotos} />
        <input ref={galleryInput} type="file" accept={INSPECTION_PHOTO_ACCEPT} multiple hidden
          aria-label="Imágenes de la galería" onChange={addPhotos} />
        <button type="button" disabled={full} aria-describedby={limitsId}
          onClick={() => cameraInput.current?.click()} className={buttonClass}>
          <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
          Tomar foto
        </button>
        <button type="button" disabled={full} aria-describedby={limitsId}
          onClick={() => galleryInput.current?.click()} className={buttonClass}>
          <Images className="h-4 w-4 shrink-0" aria-hidden="true" />
          Elegir imágenes
        </button>
      </div>
      <p id={limitsId} className="dp-quote-secondary text-brand-muted">
        {photos.length}/{QUOTATION_MAX_PHOTOS} fotos · JPG, PNG o WebP · Hasta {MAX_INSPECTION_PHOTO_MB} MB por foto
      </p>
      {error && <p role="alert" className="dp-quote-control break-words text-brand-coralInk">{error}</p>}
      {photos.length > 0 && (
        <ul aria-label="Fotos seleccionadas" className="grid grid-cols-3 gap-2">
          {photos.map((photo) => (
            <PhotoThumbnail key={photo.id} photo={photo} onRemove={() => {
              onChange(photos.filter(({ id }) => id !== photo.id));
              setError('');
            }} />
          ))}
        </ul>
      )}
    </div>
  );
}
