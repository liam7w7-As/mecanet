import { ArrowDown, ArrowUp, ImagePlus, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';

import RentalReferenceImages from './RentalReferenceImages';
import { useDeleteRentalCategoryImage, useRentalCategoryImages, useUploadRentalCategoryImages } from '../../hooks/useRentalCategoryImages';
import { getApiErrorMessage } from '../../lib/api-error';

import type { RentalCategoryImage, UploadRentalCategoryImages } from '../../hooks/useRentalCategoryImages';
import type { RentalConfiguration, RentalVehicleCategory } from '@unithor/shared';

interface Props {
  configuration: RentalConfiguration;
  edit: (update: (configuration: RentalConfiguration) => void) => void;
  disabled: boolean;
  onDiscard?: () => void;
  savedCategoryIds: string[];
  onBusyChange?: (busy: boolean) => void;
}

const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];

export default function RentalCategoriesEditor({ configuration, edit, disabled, onDiscard, savedCategoryIds, onBusyChange }: Props) {
  const categories = configuration.categorias;
  const images = useRentalCategoryImages();
  const upload = useUploadRentalCategoryImages();
  const remove = useDeleteRentalCategoryImage();
  const [retryBatch, setRetryBatch] = useState<UploadRentalCategoryImages | null>(null);
  const [issue, setIssue] = useState<{ categoryId: string; message: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<RentalCategoryImage | null>(null);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const working = useRef(false);
  const fileInputs = useRef(new Map<string, HTMLInputElement>());
  const busy = upload.isPending || remove.isPending;
  const maxImages = images.data?.maxImages ?? 6;
  const maxFileSizeMb = images.data?.maxFileSizeMb ?? 8;
  const items = images.data?.items ?? [];
  const send = async (batch: UploadRentalCategoryImages) => {
    if (disabled || working.current || !savedCategoryIds.includes(batch.categoryId)) return;
    working.current = true; onBusyChange?.(true); setActiveCategory(batch.categoryId); setProgress(0); setIssue(null);
    try {
      await upload.mutateAsync({ ...batch, onProgress: setProgress });
      setRetryBatch(null);
    } catch (error) {
      setRetryBatch(batch);
      setIssue({ categoryId: batch.categoryId, message: getApiErrorMessage(error, 'No se pudieron subir las imágenes.') });
    } finally { working.current = false; setActiveCategory(null); onBusyChange?.(false); }
  };
  const selectFiles = (categoryId: string, files: File[]) => {
    if (!files.length || disabled || working.current || !savedCategoryIds.includes(categoryId) || !images.data || images.isError) return;
    const count = items.filter((image) => image.categoryId === categoryId).length;
    const error = count + files.length > maxImages ? `Máximo ${maxImages} imágenes por categoría.`
      : files.some((file) => !imageTypes.includes(file.type)) ? 'Selecciona imágenes JPG, PNG o WebP.'
      : files.some((file) => file.size === 0) ? 'La imagen está vacía.'
      : files.some((file) => file.size > maxFileSizeMb * 1024 * 1024) ? `Máximo ${maxFileSizeMb} MB por imagen.` : '';
    setRetryBatch(null);
    if (error) { setIssue({ categoryId, message: error }); return; }
    void send({ categoryId, files, requestId: crypto.randomUUID() });
  };
  const deleteImage = async (image: RentalCategoryImage) => {
    if (disabled || working.current || !savedCategoryIds.includes(image.categoryId)) return;
    working.current = true; onBusyChange?.(true); setActiveCategory(image.categoryId); setIssue(null);
    try { await remove.mutateAsync(image); setConfirmDelete(null); }
    catch (error) { setIssue({ categoryId: image.categoryId, message: getApiErrorMessage(error, 'No se pudo eliminar la imagen.') }); }
    finally { working.current = false; setActiveCategory(null); onBusyChange?.(false); }
  };
  const change = (id: string, values: Partial<Pick<RentalVehicleCategory, 'nombre' | 'activo'>>) => edit((next) => {
    const category = next.categorias.find((entry) => entry.id === id);
    if (category) Object.assign(category, values);
  });
  const move = (id: string, offset: number) => edit((next) => {
    const index = next.categorias.findIndex((entry) => entry.id === id);
    const target = index + offset;
    if (index < 0 || target < 0 || target >= next.categorias.length) return;
    [next.categorias[index], next.categorias[target]] = [next.categorias[target], next.categorias[index]];
  });
  const add = () => {
    const category: RentalVehicleCategory = { id: crypto.randomUUID(), nombre: '', activo: true };
    edit((next) => { if (next.categorias.length < 200) next.categorias.push(category); });
  };

  return <div className="rental-categories">
    <div className="rental-config-toolbar">
      <h3>Categorías de vehículos</h3>
      {!disabled && <div className="rental-config-actions">
        {onDiscard && <button type="button" className="rental-config-icon" aria-label="Descartar edición" title="Descartar edición"
          onClick={onDiscard}><RotateCcw aria-hidden="true" /></button>}
        <button type="button" className="rental-config-button"
          disabled={categories.length >= 200} onClick={add}><Plus aria-hidden="true" />Nueva categoría</button>
      </div>}
    </div>
    {images.isPending && <p role="status" className="rental-config-muted">Cargando imágenes…</p>}
    {images.isError && <div role="alert" className="rental-config-alert">
      <p>{getApiErrorMessage(images.error, 'No se pudieron cargar las imágenes.')}</p>
      <button type="button" className="rental-config-button" onClick={() => void images.refetch()}>Reintentar imágenes</button>
    </div>}
    <div className="rental-config-fields">
      <div className="rental-config-table-wrap"><table className="rental-config-table rental-categories-table" aria-label="Categorías de vehículos">
        <thead><tr><th scope="col">Nombre</th><th scope="col">Imágenes referenciales<small>Guardado automático</small></th><th scope="col">Activo</th><th scope="col">Orden</th></tr></thead>
        <tbody>
          {categories.map((category, index) => {
            const name = category.nombre || `categoría ${index + 1}`;
            return <tr key={category.id} data-active={category.activo}>
              <td data-label="Nombre"><input autoFocus={!category.nombre} aria-label={`Nombre de la categoría ${index + 1}`} maxLength={100} value={category.nombre} disabled={disabled || busy}
                placeholder="Nombre de categoría" onChange={(event) => change(category.id, { nombre: event.target.value })} /></td>
              <td data-label="Imágenes referenciales"><div className="rental-category-images">
                <RentalReferenceImages images={items.filter((image) => image.categoryId === category.id)} compact
                  actions={!disabled ? (image) => <button type="button" className="rental-config-icon" disabled={busy}
                    aria-label={`Eliminar imagen referencial ${image.nombre}`} title="Eliminar imagen"
                    onClick={() => { setConfirmDelete(image); setIssue(null); }}><Trash2 aria-hidden="true" /></button> : undefined} />
                {!savedCategoryIds.includes(category.id) ? <small>Guarda la categoría para añadir imágenes.</small> : !disabled && <div className="rental-category-image-tools">
                  <input type="file" multiple accept={imageTypes.join(',')} aria-label={`Añadir imágenes a ${name}`}
                    disabled={busy || !images.data || images.isError || items.filter((image) => image.categoryId === category.id).length >= maxImages}
                    ref={(node) => { if (node) fileInputs.current.set(category.id, node); else fileInputs.current.delete(category.id); }}
                    onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ''; selectFiles(category.id, files); }} />
                  <button type="button" className="rental-config-button" aria-label={`Añadir imágenes a ${name}`}
                    disabled={busy || !images.data || images.isError || items.filter((image) => image.categoryId === category.id).length >= maxImages}
                    onClick={() => fileInputs.current.get(category.id)?.click()}><ImagePlus aria-hidden="true" />Añadir</button>
                  <small>{items.filter((image) => image.categoryId === category.id).length}/{maxImages} · Máx. {maxFileSizeMb} MB/imagen</small>
                </div>}
                {disabled && savedCategoryIds.includes(category.id) && !items.some((image) => image.categoryId === category.id) && <small>Sin imágenes</small>}
                {activeCategory === category.id && <div role="status">{upload.isPending ? <>
                  <span>{progress === 100 ? 'Guardando imágenes…' : `Subiendo imágenes… ${progress}%`}</span>
                  <progress max={100} value={progress} aria-label={`Subiendo imágenes de ${name}`} />
                </> : 'Eliminando imagen…'}</div>}
                {issue?.categoryId === category.id && <div role="alert" className="rental-config-alert"><p>{issue.message}</p>
                  {retryBatch?.categoryId === category.id && <button type="button" className="rental-config-button" disabled={disabled || busy}
                    onClick={() => void send(retryBatch)}>Reintentar subida</button>}
                </div>}
                {confirmDelete?.categoryId === category.id && <div role="alertdialog" aria-label="Eliminar imagen referencial" className="rental-config-alert">
                  <p>¿Eliminar {confirmDelete.nombre}?</p><div className="rental-config-actions">
                    <button type="button" className="rental-config-button" disabled={busy} onClick={() => setConfirmDelete(null)}>Cancelar</button>
                    <button type="button" className="rental-config-button" disabled={disabled || busy} onClick={() => void deleteImage(confirmDelete)}>Eliminar imagen</button>
                  </div>
                </div>}
              </div></td>
              <td data-label="Activo"><input type="checkbox" aria-label={`Activar ${name}`} checked={category.activo} disabled={disabled || busy}
                onChange={(event) => change(category.id, { activo: event.target.checked })} /></td>
              <td data-label="Orden"><div className="rental-config-actions">
                <button type="button" className="rental-config-icon" aria-label={`Subir ${name}`} title={`Subir ${name}`}
                  disabled={disabled || busy || index === 0} onClick={() => move(category.id, -1)}><ArrowUp aria-hidden="true" /></button>
                <button type="button" className="rental-config-icon" aria-label={`Bajar ${name}`} title={`Bajar ${name}`}
                  disabled={disabled || busy || index === categories.length - 1} onClick={() => move(category.id, 1)}><ArrowDown aria-hidden="true" /></button>
              </div></td>
            </tr>;
          })}
          {categories.length === 0 && <tr><td colSpan={4} className="rental-config-state">Aún no hay categorías.</td></tr>}
        </tbody>
      </table></div>
    </div>
  </div>;
}
