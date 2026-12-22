import { Image as ImageIcon, ImagePlus, Maximize2, Star, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { catalogProductImageFileUrl, useCatalogProductImages } from '../../hooks/useCatalogProductImages';
import { api } from '../../lib/api';
import { getApiErrorMessage } from '../../lib/api-error';
import FormDialog from '../common/FormDialog';

import './catalog-product-gallery.css';

import type { CatalogProductImageMetadata, useCatalogProductGalleryDraft } from '../../hooks/useCatalogProductImages';

type GallerySource = { nombre: string; file?: File; image?: CatalogProductImageMetadata };

function ProductPhoto({ source, large = false, retryable = true }: { source: GallerySource; large?: boolean; retryable?: boolean }) {
  const [src, setSrc] = useState('');
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const url = source.image ? catalogProductImageFileUrl(source.image) : null;
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = '';
    setSrc(''); setFailed(false);
    if (source.file) { objectUrl = URL.createObjectURL(source.file); setSrc(objectUrl); }
    else if (url) {
      void api.get<Blob>(url.slice(4), { responseType: 'blob', signal: controller.signal }).then(({ data }) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(data); setSrc(objectUrl);
      }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    } else setFailed(true);
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [source.file, url, attempt]);
  if (failed) return <span className="flex h-full flex-col items-center justify-center gap-1 text-xs text-brand-muted">Imagen no disponible{retryable && <button type="button" className="underline" onClick={(event) => { event.stopPropagation(); setAttempt((value) => value + 1); }}>Reintentar</button>}</span>;
  return src ? <img src={src} alt={source.nombre} onError={() => setFailed(true)} className={`h-full w-full object-contain ${large ? 'max-h-[65vh]' : ''}`} />
    : <span className="block h-full min-h-20 animate-pulse bg-brand-pale" aria-label="Cargando imagen" />;
}

function Enlargement({ source, onClose }: { source: GallerySource; onClose: () => void }) {
  return <FormDialog id="catalog-image-title" title={source.nombre} code="Imágenes del producto" className="catalog-image-preview-dialog inventory-v38" scrollBody submitLabel="Cerrar" dirty={false} pending={false} hideSubmit onClose={onClose} onSubmit={(event) => event.preventDefault()} headerVariant="plain">
    <div className="flex h-[60vh] items-center justify-center"><ProductPhoto source={source} large /></div>
  </FormDialog>;
}

/** Authenticated file only; safe inside a row button and makes no metadata query. */
export function CatalogProductThumbnail({ image, className = '' }: { image?: CatalogProductImageMetadata | null; className?: string }) {
  return <span className={`inline-flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-brand-line bg-brand-pale/30 ${className}`} aria-label={image ? undefined : 'Sin imagen'}>
    {image ? <ProductPhoto source={{ nombre: image.nombre, image }} retryable={false} /> : <ImageIcon className="h-5 w-5 text-brand-muted/50" aria-hidden="true" />}
  </span>;
}

/** Read-only gallery usable from catalog and warehouse product previews. */
export function CatalogProductGallery({ catalogItemId, compact = false }: { catalogItemId: number; compact?: boolean }) {
  const query = useCatalogProductImages(catalogItemId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [enlarged, setEnlarged] = useState(false);
  const images = query.data?.items ?? [];
  const selected = images.find((image) => image.id === selectedId) ?? images.find((image) => image.isMain) ?? images[0];
  if (query.isPending) return <div className="h-28 animate-pulse rounded-lg bg-brand-pale" aria-label="Cargando imágenes del producto" />;
  if (query.isError) return <p role="alert" className="text-sm text-brand-coralInk">No se pudieron cargar las imágenes. <button type="button" className="underline" onClick={() => void query.refetch()}>Reintentar</button></p>;
  if (!selected) return null;
  return <section aria-label="Imágenes del producto" className="space-y-2">
    <div className="relative rounded-lg border border-brand-line bg-brand-pale/30">
      <div className={compact ? 'h-36' : 'h-56'}><ProductPhoto source={{ nombre: selected.nombre, image: selected }} /></div>
      <button type="button" className="absolute right-2 top-2 rounded-lg border border-brand-line bg-white p-2 text-brand-ink" aria-label={`Ampliar ${selected.nombre}`} onClick={() => setEnlarged(true)}><Maximize2 className="h-4 w-4" /></button>
    </div>
    {images.length > 1 && <div className="flex gap-2 overflow-x-auto">{images.map((image) => <button type="button" key={image.id} aria-label={`Ver ${image.nombre}${image.isMain ? ' (principal)' : ''}`} aria-pressed={selected.id === image.id} onClick={() => setSelectedId(image.id)} className={`h-16 w-16 shrink-0 overflow-hidden rounded-lg border ${selected.id === image.id ? 'border-brand-primary' : 'border-brand-line'}`}><ProductPhoto source={{ nombre: image.nombre, image }} retryable={false} /></button>)}</div>}
    {enlarged && <Enlargement source={{ nombre: selected.nombre, image: selected }} onClose={() => setEnlarged(false)} />}
  </section>;
}

export function CatalogProductGalleryEditor({ gallery }: { gallery: ReturnType<typeof useCatalogProductGalleryDraft> }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [enlarged, setEnlarged] = useState<GallerySource | null>(null);
  const sources = [
    ...gallery.images.map((image) => ({ id: image.id, nombre: image.nombre, image })),
    ...gallery.files.map(({ id, file }) => ({ id, nombre: file.name, file })),
  ];
  const disabled = gallery.locked || gallery.isPending || !gallery.canEdit;
  return <section aria-label="Imágenes del producto" className="catalog-image-editor mt-4 space-y-3">
    <div className="flex items-center justify-between gap-3"><h3 className="text-sm font-semibold text-brand-ink">Imágenes del producto</h3><span className="text-xs text-brand-muted">{sources.length}/{gallery.maxImages} · {gallery.maxFileSizeMb} MB</span></div>
    {gallery.query.isError && <p role="alert" className="text-sm text-brand-coralInk">No se pudieron cargar las imágenes. <button type="button" className="underline" onClick={() => void gallery.query.refetch()}>Reintentar</button></p>}
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{sources.map((source) => <div key={source.id} className="overflow-hidden rounded-lg border border-brand-line">
      <div className="relative h-28 bg-brand-pale/30"><ProductPhoto source={source} /><button type="button" aria-label={`Ampliar ${source.nombre}`} className="absolute right-1 top-1 rounded bg-white p-1 text-brand-ink" onClick={() => setEnlarged(source)}><Maximize2 className="h-4 w-4" /></button></div>
      <div className="flex items-center justify-between gap-1 p-2"><button type="button" disabled={disabled} aria-pressed={gallery.selectedMainId === source.id} aria-label={`Usar ${source.nombre} como principal`} onClick={() => gallery.selectMain(source.id)} className="flex items-center gap-1 text-xs font-semibold text-brand-primaryInk"><Star className={`h-3.5 w-3.5 ${gallery.selectedMainId === source.id ? 'fill-brand-gold text-brand-gold' : ''}`} />{gallery.selectedMainId === source.id ? 'Principal' : 'Elegir'}</button><button type="button" disabled={disabled} aria-label={`Quitar ${source.nombre}`} onClick={() => gallery.remove(source.id)} className="p-1 text-brand-coralInk"><Trash2 className="h-4 w-4" /></button></div>
    </div>)}</div>
    <button type="button" className="secondary-button inline-flex items-center gap-2 disabled:opacity-50" disabled={disabled || sources.length >= gallery.maxImages}
      onClick={() => fileInput.current?.click()}><ImagePlus className="h-4 w-4" />Añadir imágenes</button>
    <input ref={fileInput} type="file" multiple accept="image/jpeg,image/png,image/webp" aria-label="Añadir imágenes del producto" style={{ display: 'none' }}
      disabled={disabled || sources.length >= gallery.maxImages} onChange={(event) => { gallery.add(Array.from(event.target.files ?? [])); event.target.value = ''; }} />
    {gallery.progress !== null && <div role="status" className="space-y-1 text-xs text-brand-muted"><span>{gallery.progress === 100 ? 'Procesando imágenes…' : `Subiendo imágenes… ${gallery.progress}%`}</span><progress aria-label="Subida de imágenes" value={gallery.progress} max={100} className="h-2 w-full accent-brand-primary" /></div>}
    {gallery.error != null && <p role="alert" className="text-sm text-brand-coralInk">{gallery.error instanceof Error && !('response' in gallery.error) ? gallery.error.message : getApiErrorMessage(gallery.error)}</p>}
    {enlarged && <Enlargement source={enlarged} onClose={() => setEnlarged(null)} />}
  </section>;
}
