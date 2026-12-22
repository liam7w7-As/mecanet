import { RENTAL_RESOURCE_CATEGORIES, rentalResourceInputSchema } from '@unithor/shared';
import { Eye, FilePlus2, Pencil, Sparkles } from 'lucide-react';
import { useRef, useState } from 'react';

import { rentalInput } from './rental-style';
import {
  rentalResourceFileUrl, useCreateRentalResourceSamples, useRentalResources, useSaveRentalResource,
} from '../../hooks/useRentalConfiguration';
import { getApiErrorMessage, isApiConflict } from '../../lib/api-error';
import { formatBytes } from '../../lib/inspection-photos';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';
import { notifySuccess } from '../../stores/toast.store';
import FormDialog from '../common/FormDialog';

import type { RentalResource, RentalResourceInput } from '@unithor/shared';
import type { FormEvent } from 'react';

import './rental-configuration.css';
import './rental-dialog.css';

const categories: Record<RentalResourceInput['categoria'], string> = {
  manual: 'Manual', seguro: 'Seguro', emergencia: 'Emergencia', contactos: 'Contactos', advertencias: 'Advertencias', otro: 'Otro',
};
const fileTypes = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

export interface RentalResourceLibraryProps { canEdit?: boolean }

export function RentalResourceLibrary({ canEdit: allowEdit = true }: RentalResourceLibraryProps = {}) {
  const actor = useAuthStore((state) => state.user);
  const canRead = Boolean(actor && hasUserPermission(actor, 'rent_a_car', 'read'));
  const canEdit = Boolean(allowEdit && canRead && actor && hasUserPermission(actor, 'rent_a_car', 'update'));
  const query = useRentalResources(canRead);
  const samples = useCreateRentalResourceSamples();
  const [editor, setEditor] = useState<{ resource?: RentalResource } | null>(null);
  const [filters, setFilters] = useState({ q: '', categoria: '', activo: '', envio: '' });
  const changeFilter = (key: keyof typeof filters, value: string) => setFilters((current) => ({ ...current, [key]: value }));
  const items = query.data?.items.filter((item) => RENTAL_RESOURCE_CATEGORIES.some((category) => category === item.categoria) &&
    (!filters.q || [item.nombre, item.filename].join(' ').toLocaleLowerCase().includes(filters.q.trim().toLocaleLowerCase())) &&
    (!filters.categoria || item.categoria === filters.categoria) &&
    (!filters.activo || item.activo === (filters.activo === 'activo')) &&
    (!filters.envio || (filters.envio === 'sin_envio' ? !item.envios.length : item.envios.some((envio) => envio === filters.envio)))) ?? [];

  if (!canRead) return <p role="alert" className="rental-config-alert">No tienes permiso para consultar la biblioteca.</p>;
  return <section className="rental-config rental-resource-library" aria-label="Biblioteca general">
    <div className="rental-config-toolbar"><h3>Biblioteca general</h3>{canEdit && <div className="rental-config-actions">
      <button type="button" className="rental-config-button" disabled={samples.isPending || !query.data} onClick={() => samples.mutate(undefined, { onSuccess: () => notifySuccess('Ejemplos agregados.') })}>
        <Sparkles aria-hidden="true" />{samples.isPending ? 'Agregando…' : 'Agregar ejemplos'}</button>
      <button type="button" className="rental-config-button" disabled={!query.data || samples.isPending} onClick={() => setEditor({})}><FilePlus2 aria-hidden="true" />Nuevo documento</button>
    </div>}</div>
    <div className="rac-doc-filters grid grid-cols-1 items-end gap-2 min-[480px]:grid-cols-2 xl:flex xl:flex-wrap">
      <label className="grid w-full min-w-0 max-w-full gap-1 text-xs font-semibold text-brand-primaryInk min-[480px]:col-span-2 xl:w-56">Buscar documento
        <input type="search" className={rentalInput} value={filters.q} maxLength={100} placeholder="Nombre o archivo" onChange={(event) => changeFilter('q', event.target.value)} /></label>
      <label className="grid w-full min-w-0 max-w-full gap-1 text-xs font-semibold text-brand-primaryInk xl:w-44">Categoría
        <select className={rentalInput} value={filters.categoria} onChange={(event) => changeFilter('categoria', event.target.value)}>
          <option value="">Todas las categorías</option>{RENTAL_RESOURCE_CATEGORIES.map((category) => <option key={category} value={category}>{categories[category]}</option>)}
        </select></label>
      <label className="grid w-full min-w-0 max-w-full gap-1 text-xs font-semibold text-brand-primaryInk xl:w-44">Estado del documento
        <select className={rentalInput} value={filters.activo} onChange={(event) => changeFilter('activo', event.target.value)}>
          <option value="">Todos los estados</option><option value="activo">Solo activos</option><option value="inactivo">Solo inactivos</option>
        </select></label>
      <label className="grid w-full min-w-0 max-w-full gap-1 text-xs font-semibold text-brand-primaryInk xl:w-44">Etapa de envío
        <select className={rentalInput} value={filters.envio} onChange={(event) => changeFilter('envio', event.target.value)}>
          <option value="">Todos los envíos</option><option value="confirmacion">Confirmación</option><option value="entrega">Entrega</option><option value="sin_envio">Sin envío</option>
        </select></label>
      {Object.values(filters).some(Boolean) && <button type="button" className="rental-config-button justify-self-start" onClick={() => setFilters({ q: '', categoria: '', activo: '', envio: '' })}>Limpiar</button>}
    </div>
    {!canEdit && <p role="status" className="rental-config-muted">Solo lectura</p>}
    {samples.isError && <p role="alert" className="rental-config-alert">{getApiErrorMessage(samples.error, 'No se pudieron agregar los ejemplos.')}</p>}
    {query.isError && <div role="alert" className="rental-config-alert"><p>{getApiErrorMessage(query.error, 'No se pudo cargar la biblioteca.')}</p>
      <button type="button" className="rental-config-button" onClick={() => void query.refetch()}>Reintentar</button></div>}
    {query.isPending ? <p role="status" className="rental-config-state">Cargando documentos…</p> : !query.isError && !items.length ? <p className="rental-config-state">{Object.values(filters).some(Boolean) ? 'Sin documentos para estos filtros.' : 'No hay documentos compartidos.'}</p> : null}
    {items.length > 0 && <div className="rental-config-table-wrap"><table className="rental-config-table rac-doc-table"><thead><tr>
      <th>Documento</th><th>Categoría</th><th>Envíos</th><th>Estado</th><th>Acciones</th>
    </tr></thead><tbody>{items.map((resource) => <tr key={resource.id}>
      <td data-label="Documento"><strong>{resource.nombre}</strong><small>{resource.filename} · {formatBytes(resource.sizeBytes)}</small></td>
      <td data-label="Categoría">{categories[resource.categoria]}</td><td data-label="Envíos">{resource.envios.map((trigger) => trigger === 'confirmacion' ? 'Confirmación' : 'Entrega').join(' · ') || 'Sin envío'}</td>
      <td data-label="Estado"><span className="rental-config-badge">{resource.activo ? 'Activo' : 'Inactivo'}</span></td>
      <td><div className="rental-config-actions"><a className="rental-config-button" href={rentalResourceFileUrl(resource.id)} target="_blank" rel="noopener noreferrer" aria-label={`Ver ${resource.nombre}`}><Eye aria-hidden="true" />Ver</a>
        {canEdit && <button type="button" className="rental-config-button" disabled={samples.isPending} aria-label={`Editar ${resource.nombre}`} onClick={() => setEditor({ resource })}><Pencil aria-hidden="true" />Editar</button>}</div></td>
    </tr>)}</tbody></table></div>}
    {editor && canEdit && <RentalResourceDialog resource={editor.resource} maxFileSizeMb={query.data?.maxFileSizeMb ?? 0}
      onClose={() => setEditor(null)} onReload={async () => {
        const result = await query.refetch();
        if (result.isError) throw result.error;
        const resource = result.data?.items.find((item) => item.id === editor.resource?.id);
        if (!resource) throw new Error('El documento ya no está disponible.');
        return resource;
      }} />}
  </section>;
}

export function RentalResourceDialog({ resource, maxFileSizeMb, onClose, onReload }: {
  resource?: RentalResource; maxFileSizeMb: number; onClose: () => void; onReload: () => Promise<RentalResource>;
}) {
  const [base, setBase] = useState(resource);
  const [metadata, setMetadata] = useState<RentalResourceInput>(() => resource ? {
    nombre: resource.nombre, categoria: resource.categoria, envios: [...resource.envios], activo: resource.activo,
  } : { nombre: '', categoria: 'otro', envios: [], activo: false });
  const [file, setFile] = useState<File>();
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [confirmReload, setConfirmReload] = useState(false);
  const [reloading, setReloading] = useState(false);
  const save = useSaveRentalResource();
  const submitting = useRef(false);
  const conflict = isApiConflict(save.error);
  const pending = save.isPending || reloading;
  const actor = useAuthStore((state) => state.user);
  const canEdit = Boolean(actor && hasUserPermission(actor, 'rent_a_car', 'update'));
  const change = (next: RentalResourceInput) => { setMetadata(next); setDirty(true); setError(''); };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); event.stopPropagation();
    if (!canEdit || pending || conflict || submitting.current) return;
    const parsed = rentalResourceInputSchema.safeParse(metadata);
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? 'Revisa los datos.'); return; }
    if (!base && !file) { setError('Selecciona un archivo.'); return; }
    if (file && !fileTypes.includes(file.type)) { setError('Selecciona PDF, JPG, PNG o WebP.'); return; }
    if (file && (!file.size || file.size > maxFileSizeMb * 1024 * 1024)) { setError(`Selecciona un archivo de hasta ${maxFileSizeMb} MB que no esté vacío.`); return; }
    submitting.current = true; setError('');
    try {
      await save.mutateAsync({ metadata: parsed.data, file, resource: base });
      notifySuccess(base ? 'Documento actualizado.' : 'Documento agregado.'); onClose();
    } catch { /* Keep the metadata and selected replacement file on every failure. */ }
    finally { submitting.current = false; }
  };
  const reload = async () => {
    setReloading(true); setError('');
    try {
      const current = await onReload();
      setBase(current); setMetadata({ nombre: current.nombre, categoria: current.categoria, envios: [...current.envios], activo: current.activo });
      setFile(undefined); setDirty(false); setConfirmReload(false); save.reset();
    } catch { setError('No se pudo cargar la versión actual. Tu borrador se conserva.'); }
    finally { setReloading(false); }
  };
  return <FormDialog id="rental-resource-title" title={base ? 'Editar documento' : 'Nuevo documento'} code="Biblioteca general" headerIcon={<FilePlus2 aria-hidden="true" />} headerVariant="brand"
    className="rental-dialog rental-resource-dialog" submitLabel="Guardar documento" dirty={dirty} pending={pending} submitDisabled={!canEdit || conflict || (Boolean(base) && !dirty)}
    onClose={onClose} onSubmit={(event) => void submit(event)} scrollBody>
    <div className="rental-config rental-resource-fields">
      {conflict && <div role="alert" className="rental-config-alert"><strong>Otra persona actualizó este documento.</strong><p>Tu borrador y el archivo seleccionado se conservan.</p>
        <button type="button" className="rental-config-button" onClick={() => setConfirmReload(true)}>Cargar versión actual</button></div>}
      {confirmReload && <div role="alertdialog" aria-label="Descartar documento" className="rental-config-alert"><p>Se descartarán los cambios y el archivo seleccionado.</p><div className="rental-config-actions">
        <button type="button" className="rental-config-button" onClick={() => setConfirmReload(false)}>Seguir editando</button>
        <button type="button" className="rental-config-button" onClick={() => void reload()}>Descartar y cargar</button></div></div>}
      {(error || (save.isError && !conflict)) && <p role="alert" className="rental-config-alert">{error || getApiErrorMessage(save.error, 'No se pudo guardar. Tus cambios se conservan.')}</p>}
      <fieldset className="rental-resource-fields rental-config-fields" disabled={!canEdit || pending}>
        <label className="rental-config-field">Nombre<input required maxLength={150} value={metadata.nombre} onChange={(event) => change({ ...metadata, nombre: event.target.value })} /></label>
        <label className="rental-config-field">Categoría<select value={metadata.categoria} onChange={(event) => change({ ...metadata, categoria: event.target.value as RentalResourceInput['categoria'] })}>
          {RENTAL_RESOURCE_CATEGORIES.map((category) => <option value={category} key={category}>{categories[category]}</option>)}</select></label>
        <label className="rental-config-field">{base ? 'Reemplazar archivo' : 'Archivo'}<input type="file" accept={fileTypes.join(',')} onChange={(event) => {
          const selected = event.target.files?.[0]; event.target.value = '';
          if (selected) { setFile(selected); setDirty(true); setError(''); }
        }} /></label>
        <p className="rental-config-muted">{file?.name ?? base?.filename} · PDF, JPG, PNG o WebP · Hasta {maxFileSizeMb} MB</p>
        {file && <button type="button" className="rental-config-button" onClick={() => { setFile(undefined); setDirty(true); }}>Quitar selección</button>}
        <label className="rental-config-check"><input type="checkbox" checked={metadata.activo} onChange={(event) => change({ ...metadata, activo: event.target.checked })} />Activo</label>
        <fieldset className="rental-config-fields"><legend>Incluir en envíos</legend><div className="rental-config-actions">
          {(['confirmacion', 'entrega'] as const).map((trigger) => <label className="rental-config-check" key={trigger}><input type="checkbox" checked={metadata.envios.includes(trigger)}
            onChange={(event) => change({ ...metadata, envios: event.target.checked ? [...metadata.envios, trigger] : metadata.envios.filter((item) => item !== trigger) })} />
            {trigger === 'confirmacion' ? 'Confirmación' : 'Entrega'}</label>)}
        </div></fieldset>
      </fieldset>
    </div>
  </FormDialog>;
}

export default RentalResourceLibrary;
