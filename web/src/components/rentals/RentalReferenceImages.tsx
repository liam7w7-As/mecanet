import { useEffect, useState } from 'react';

import { rentalCategoryImageFileUrl } from '../../hooks/useRentalCategoryImages';
import { api } from '../../lib/api';
import FormDialog from '../common/FormDialog';

import type { RentalCategoryImage } from '../../hooks/useRentalCategoryImages';
import type { ReactNode } from 'react';

import './rental-reference-images.css';

function ReferenceImage({ image }: { image: RentalCategoryImage }) {
  const [src, setSrc] = useState('');
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const url = rentalCategoryImageFileUrl(image);
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = '';
    setSrc(''); setFailed(false);
    if (!url) { setFailed(true); return; }
    // Use the API client so expired sessions follow the existing refresh flow.
    void api.get<Blob>(url.slice(4), { responseType: 'blob', signal: controller.signal }).then(({ data }) => {
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(data);
      setSrc(objectUrl);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [url, attempt]);
  if (failed) return <span className="rental-reference-failed">Imagen no disponible
    <button type="button" onClick={(event) => { event.stopPropagation(); setAttempt((value) => value + 1); }}>Reintentar</button>
  </span>;
  return src ? <img src={src} alt={image.nombre} onError={() => setFailed(true)} />
    : <span role="status" className="rental-reference-loading">Cargando imagen…</span>;
}

export default function RentalReferenceImages({ images, compact = false, actions }: {
  images: RentalCategoryImage[];
  compact?: boolean;
  actions?: (image: RentalCategoryImage) => ReactNode;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const expanded = images.find((image) => image.id === expandedId);
  if (!images.length) return null;
  return <section className={`rental-reference-images${compact ? ' is-compact' : ''}`} aria-label="Imágenes referenciales">
    {!compact && <h3>Imágenes referenciales</h3>}
    <div className="rental-reference-grid">{images.map((image) => <div className="rental-reference-item" key={image.id}>
      <div className="rental-reference-photo">
        <ReferenceImage image={image} />
        <button type="button" className="rental-reference-expand" aria-label={`Ampliar imagen referencial ${image.nombre}`}
          onClick={() => setExpandedId(image.id)} />
      </div>
      {actions?.(image)}
    </div>)}</div>
    {expanded && <FormDialog id="rental-reference-preview" title="Imágenes referenciales" code={expanded.nombre}
      headerVariant="brand" className="rental-dialog rental-reference-dialog" dirty={false} pending={false} hideSubmit scrollBody
      submitLabel="Cerrar" onClose={() => setExpandedId(null)} onSubmit={(event) => event.preventDefault()}>
      <div className="rental-reference-large"><ReferenceImage image={expanded} /></div>
    </FormDialog>}
  </section>;
}
