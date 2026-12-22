import { RENTAL_FEES, RENTAL_FEE_LABELS, rentalConfigurationSchema } from '@unithor/shared';
import { ArrowDown, ArrowUp, Plus, RotateCcw, Settings2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import RentalBusinessHoursEditor from './RentalBusinessHoursEditor';
import RentalCategoriesEditor from './RentalCategoriesEditor';
import RentalGuaranteesEditor from './RentalGuaranteesEditor';
import RentalInsuranceEditor from './RentalInsuranceEditor';
import RentalResourceLibrary from './RentalResourceLibrary';
import { useRentalConfiguration, useUpdateRentalConfiguration } from '../../hooks/useRentalConfiguration';
import { getApiErrorMessage, isApiConflict } from '../../lib/api-error';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';
import { notifySuccess } from '../../stores/toast.store';
import CurrencyInput from '../common/CurrencyInput';
import FormDialog from '../common/FormDialog';

import type { RentalConfiguration, RentalConfigurationRecord } from '@unithor/shared';
import type { FormEvent } from 'react';

import './rental-configuration.css';
import './rental-dialog.css';
import '../../styles/rac-settings-v38.css';

export interface RentalConfigurationPanelProps { onClose?: () => void }
const tabs = [
  ['categorias', 'Categorías'],
  ['conceptos', 'Conceptos y extras'], ['seguros', 'Seguros'], ['garantias', 'Garantías'], ['lugares', 'Lugares'], ['horario', 'Horario'], ['documentos', 'Documentos'],
] as const;
type Tab = typeof tabs[number][0];

export function RentalConfigurationPanel({ onClose }: RentalConfigurationPanelProps = {}) {
  const actor = useAuthStore((state) => state.user);
  const canRead = Boolean(actor && hasUserPermission(actor, 'rent_a_car', 'read'));
  const canEdit = Boolean(canRead && actor && hasUserPermission(actor, 'rent_a_car', 'update'));
  const query = useRentalConfiguration(canRead);
  const save = useUpdateRentalConfiguration();
  const [tab, setTab] = useState<Tab>('categorias');
  const [draft, setDraft] = useState<RentalConfigurationRecord | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [confirmReload, setConfirmReload] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [imagesBusy, setImagesBusy] = useState(false);
  const [message, setMessage] = useState('');
  const submitting = useRef(false);
  const record = draft ?? query.data;
  const hasInsuranceCatalog = Boolean(record?.configuration.seguros?.length);
  const conflict = isApiConflict(save.error);
  const busy = save.isPending || reloading || imagesBusy;
  useEffect(() => {
    if (onClose || (!draft && !busy)) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [onClose, draft, busy]);

  const edit = (update: (configuration: RentalConfiguration) => void) => {
    if (!canEdit || !record || busy) return;
    setDraft((current) => {
      const next = structuredClone(current ?? record);
      update(next.configuration);
      return next;
    });
    setErrors([]); setMessage('');
    if (!conflict) save.reset();
  };
  const move = (section: 'conceptos' | 'lugares', index: number, offset: number) => edit((configuration) => {
    const rows = configuration[section];
    const target = index + offset;
    if (target < 0 || target >= rows.length) return;
    [rows[index], rows[target]] = [rows[target], rows[index]];
  });
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canEdit || !record || !draft || busy || conflict || submitting.current) return;
    const parsed = rentalConfigurationSchema.safeParse(record.configuration);
    if (!parsed.success) {
      setErrors(parsed.error.issues.map((issue) => `${issue.path.join(' · ')}: ${issue.message}`));
      return;
    }
    submitting.current = true;
    try {
      await save.mutateAsync({ expectedRevision: record.revision, configuration: parsed.data });
      setDraft(null); setErrors([]); setMessage('Configuración guardada.');
      notifySuccess('Configuración Rent a Car actualizada.');
    } catch { /* Preserve the draft, including its original revision. */ }
    finally { submitting.current = false; }
  };
  const reload = async () => {
    if (busy) return;
    setReloading(true); setMessage('');
    try {
      const result = await query.refetch();
      if (result.isError || !result.data) { setMessage('No se pudo cargar la versión actual. El borrador se conserva.'); return; }
      setDraft(null); setErrors([]); setConfirmReload(false); save.reset();
    } finally { setReloading(false); }
  };

  const content = <div className="rental-config rac-settings-content">
      {!canRead ? <p role="alert" className="rental-config-alert">No tienes permiso para consultar esta configuración.</p> : <>
        <div className="rental-config-tabs" role="tablist" aria-label="Configuración Rent a Car">
          {tabs.map(([id, title]) => <button type="button" role="tab" key={id} id={`rental-config-tab-${id}`}
            aria-selected={tab === id} aria-controls={`rental-config-panel-${id}`} disabled={imagesBusy} onClick={() => setTab(id)}>{title}</button>)}
        </div>
        <div className="rental-config-scroll">
          {!canEdit && <p role="status" className="rental-config-muted">Solo lectura</p>}
          {conflict && <div role="alert" className="rental-config-alert"><strong>Otra persona actualizó la configuración.</strong>
            <p>Tu borrador se conserva.</p><button type="button" className="rental-config-button" onClick={() => setConfirmReload(true)}>Cargar versión actual</button></div>}
          {save.isError && !conflict && <p role="alert" className="rental-config-alert">{getApiErrorMessage(save.error, 'No se pudo guardar. Tus cambios se conservan.')}</p>}
          {confirmReload && <div role="alertdialog" aria-label="Descartar configuración Rent a Car" className="rental-config-alert">
            <p>Se descartará tu borrador y se cargará la configuración guardada.</p><div className="rental-config-actions">
              <button type="button" className="rental-config-button" onClick={() => setConfirmReload(false)}>Seguir editando</button>
              <button type="button" className="rental-config-button" onClick={() => void reload()}>Descartar y cargar</button></div></div>}
          {errors.length > 0 && <ul role="alert" className="rental-config-alert">{errors.map((error, index) => <li key={index}>{error}</li>)}</ul>}
          <section className={tab === 'documentos' ? undefined : 'rac-editor-v38'} role="tabpanel" id={`rental-config-panel-${tab}`} aria-labelledby={`rental-config-tab-${tab}`}>
            {tab === 'documentos' ? <RentalResourceLibrary /> : !record ? <div className="rental-config-state">
              {query.isPending ? <p role="status">Cargando configuración…</p> : <div role="alert" className="rental-config-alert">
                <p>{getApiErrorMessage(query.error, 'No se pudo cargar la configuración.')}</p>
                <button type="button" className="rental-config-button" onClick={() => void query.refetch()}>Reintentar</button></div>}
            </div> : tab === 'categorias' ? <RentalCategoriesEditor configuration={record.configuration}
              savedCategoryIds={query.data?.configuration.categorias.map((category) => category.id) ?? []} onBusyChange={setImagesBusy}
              edit={edit} disabled={!canEdit || save.isPending || reloading} onDiscard={draft ? () => setConfirmReload(true) : undefined} />
              : tab === 'horario' ? <fieldset disabled={!canEdit || busy}>
                <RentalBusinessHoursEditor value={record.configuration.horario}
                  onChange={(value) => edit((configuration) => { configuration.horario = value; })} />
              </fieldset>
              : tab === 'seguros' ? <RentalInsuranceEditor configuration={record.configuration}
              edit={edit} disabled={!canEdit || busy} onDiscard={draft ? () => setConfirmReload(true) : undefined} />
              : tab === 'garantias' ? <RentalGuaranteesEditor configuration={record.configuration}
              edit={edit} disabled={!canEdit || busy} onDiscard={draft ? () => setConfirmReload(true) : undefined} /> : <>
              <div className="rental-config-toolbar"><h3>{tab === 'conceptos' ? 'Conceptos y extras' : 'Lugares'}</h3>
                {canEdit && <div className="rental-config-actions">{draft && <button type="button" className="rental-config-icon" disabled={busy} aria-label="Descartar edición" title="Descartar edición"
                  onClick={() => setConfirmReload(true)}><RotateCcw aria-hidden="true" /></button>}
                <button type="button" className="rental-config-button"
                  disabled={busy || (tab === 'conceptos' ? record.configuration.conceptos.length >= 60 : record.configuration.lugares.length >= 100)}
                  onClick={() => edit((configuration) => {
                    if (tab === 'conceptos') configuration.conceptos.push({ id: `concepto-${crypto.randomUUID()}`, nombre: '', categoria: 'extra', cobro: 'unico', precio: 0, activo: true });
                    else configuration.lugares.push({ id: `lugar-${crypto.randomUUID()}`, nombre: '', entrega: 0, devolucion: 0, activo: true });
                  })}><Plus aria-hidden="true" />{tab === 'conceptos' ? 'Nuevo concepto' : 'Nuevo lugar'}</button></div>}
              </div>
              <fieldset disabled={!canEdit || busy} className="rental-config-fields">
                <div className="rental-config-table-wrap"><table className="rental-config-table" aria-label={tab === 'conceptos' ? 'Conceptos y extras' : 'Lugares'}><thead><tr>
                  <th>Nombre</th>{tab === 'conceptos' ? <><th>Categoría</th><th>Cobro</th><th>Precio</th></> : <><th>Entrega</th><th>Devolución</th></>}
                  <th>Activo</th><th>Orden</th>
                </tr></thead><tbody>
                  {tab === 'conceptos' ? record.configuration.conceptos.map((concept, index) => hasInsuranceCatalog && concept.categoria === 'seguro' ? null : <tr key={concept.id}>
                    <td data-label="Nombre"><input autoFocus={!concept.nombre} aria-label={`Nombre del concepto ${index + 1}`} maxLength={100} value={concept.nombre}
                      onChange={(event) => edit((configuration) => { configuration.conceptos[index].nombre = event.target.value; })} /></td>
                    <td data-label="Categoría"><select aria-label={`Categoría de ${concept.nombre || 'nuevo concepto'}`} value={concept.categoria}
                      disabled={RENTAL_FEES.some((id) => id === concept.id)}
                      onChange={(event) => edit((configuration) => { configuration.conceptos[index].categoria = event.target.value as typeof concept.categoria; })}>
                      {RENTAL_FEES.filter((fee) => !hasInsuranceCatalog || fee !== 'seguro').map((fee) => <option key={fee} value={fee}>{RENTAL_FEE_LABELS[fee]}</option>)}
                    </select></td>
                    <td data-label="Cobro"><select aria-label={`Cobro de ${concept.nombre || 'nuevo concepto'}`} value={concept.cobro}
                      onChange={(event) => edit((configuration) => { configuration.conceptos[index].cobro = event.target.value as typeof concept.cobro; })}>
                      <option value="unico">Único</option><option value="diario">Diario</option></select></td>
                    <td data-label="Precio">{RENTAL_FEES.some((id) => id === concept.id) ? <span className="rental-config-badge">Por vehículo</span> :
                      <CurrencyInput aria-label={`Precio de ${concept.nombre || 'nuevo concepto'}`} value={String(concept.precio)}
                        onChange={(value) => edit((configuration) => { configuration.conceptos[index].precio = Number(value.slice(0, 9)); })} />}</td>
                    <td data-label="Activo"><input type="checkbox" aria-label={`Activar ${concept.nombre || 'nuevo concepto'}`} checked={concept.activo}
                      onChange={(event) => edit((configuration) => { configuration.conceptos[index].activo = event.target.checked; })} /></td>
                    <td data-label="Orden"><Order name={concept.nombre} index={index} count={record.configuration.conceptos.length} onMove={(offset) => move('conceptos', index, offset)} /></td>
                  </tr>) : record.configuration.lugares.map((place, index) => <tr key={place.id}>
                    <td data-label="Nombre"><input autoFocus={!place.nombre} aria-label={`Nombre del lugar ${index + 1}`} maxLength={180} value={place.nombre}
                      onChange={(event) => edit((configuration) => { configuration.lugares[index].nombre = event.target.value; })} /></td>
                    {(['entrega', 'devolucion'] as const).map((fee) => <td key={fee} data-label={fee === 'entrega' ? 'Entrega' : 'Devolución'}><CurrencyInput
                      aria-label={`${fee === 'entrega' ? 'Entrega' : 'Devolución'} en ${place.nombre || 'nuevo lugar'}`} value={String(place[fee])}
                      onChange={(value) => edit((configuration) => { configuration.lugares[index][fee] = Number(value.slice(0, 9)); })} /></td>)}
                    <td data-label="Activo"><input type="checkbox" aria-label={`Activar ${place.nombre || 'nuevo lugar'}`} checked={place.activo}
                      onChange={(event) => edit((configuration) => { configuration.lugares[index].activo = event.target.checked; })} /></td>
                    <td data-label="Orden"><Order name={place.nombre} index={index} count={record.configuration.lugares.length} onMove={(offset) => move('lugares', index, offset)} /></td>
                  </tr>)}
                </tbody></table></div>
              </fieldset>
            </>}
          </section>
        </div>
      </>}
    </div>;
  if (onClose) return <FormDialog id="rental-configuration-title" title="Configuración Rent a Car" code="Rent a Car"
    context={record ? `Versión ${record.revision}` : undefined} headerVariant="brand" headerIcon={<Settings2 aria-hidden="true" />}
    className="rental-dialog rental-settings-dialog" scrollBody submitLabel="Guardar configuración" dirty={draft !== null} pending={busy}
    hideSubmit={!canEdit || tab === 'documentos'} submitDisabled={!canEdit || !draft || !record || conflict}
    onClose={onClose} onSubmit={(event) => void submit(event)} statusText={message || undefined}>{content}</FormDialog>;
  return <section className="rental-config rental-config-inline rac-settings-box" aria-label="Configuración Rent a Car">
    <form onSubmit={(event) => void submit(event)}><fieldset className="rental-config-fields" disabled={busy}>{content}</fieldset>
      <footer className="rental-config-inline-footer"><span role="status">{busy ? 'Guardando cambios…' : message || (draft ? 'Cambios sin guardar' : record ? `Versión ${record.revision}` : '')}</span>
        {canEdit && tab !== 'documentos' && <button type="submit" className="rental-config-button" disabled={busy || !draft || !record || conflict}>Guardar configuración</button>}
      </footer>
    </form>
  </section>;
}

function Order({ name, index, count, onMove }: { name: string; index: number; count: number; onMove: (offset: number) => void }) {
  return <div className="rental-config-actions"><button type="button" aria-label={`Subir ${name || 'fila'}`} className="rental-config-icon" disabled={index === 0} onClick={() => onMove(-1)}><ArrowUp aria-hidden="true" /></button>
    <button type="button" aria-label={`Bajar ${name || 'fila'}`} className="rental-config-icon" disabled={index === count - 1} onClick={() => onMove(1)}><ArrowDown aria-hidden="true" /></button></div>;
}

export default RentalConfigurationPanel;
