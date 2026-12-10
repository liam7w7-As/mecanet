import {
  rentalConfigurationSchema,
} from '@unithor/shared';
import {
  CarFront, CircleDollarSign, Eye, EyeOff, MapPin, PackagePlus, RotateCcw, ShieldCheck,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import RentalInsuranceEditor from './RentalInsuranceEditor';
import RentalRateCardsEditor from './RentalRateCardsEditor';
import {
  RentalDeliveryRatesTable, RentalExtraRatesTable, RentalInsuranceRatesTable, RentalVehicleRatesTable,
} from './RentalTariffTables';
import { useRentalConfiguration, useRentalUf, useUpdateRentalConfiguration } from '../../hooks/useRentalConfiguration';
import { getApiErrorMessage, isApiConflict } from '../../lib/api-error';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';
import { notifySuccess } from '../../stores/toast.store';

import type { RentalConfiguration, RentalConfigurationRecord } from '@unithor/shared';
import type { FormEvent } from 'react';

import './rental-configuration.css';
import './rental-tariffs.css';

const sections = [
  { id: 'vehiculos', label: 'Vehículos', icon: CarFront },
  { id: 'seguros', label: 'Seguros', icon: ShieldCheck },
  { id: 'entrega', label: 'Entrega y devolución', icon: MapPin },
  { id: 'extras', label: 'Extras', icon: PackagePlus },
] as const;
type Section = typeof sections[number]['id'];

const ufVisibilityKey = 'rent-a-car:hide-daily-uf';
const ufPesos = new Intl.NumberFormat('es-CL', {
  style: 'currency', currency: 'CLP', minimumFractionDigits: 2, maximumFractionDigits: 2,
});

function DailyUf() {
  const [visible, setVisible] = useState(() => {
    try { return window.localStorage.getItem(ufVisibilityKey) !== 'true'; }
    catch { return true; }
  });
  const query = useRentalUf(visible, 5 * 60_000);
  const changeVisibility = () => {
    setVisible(!visible);
    try { window.localStorage.setItem(ufVisibilityKey, String(visible)); }
    catch { /* The toggle still works when browser storage is unavailable. */ }
  };

  return <div className="rental-tariff-uf">
    <div id="rental-tariff-daily-uf" hidden={!visible} aria-live="polite">
      <span>UF del día</span>
      {query.isError ? <button type="button" className="rental-tariff-uf-retry" onClick={() => void query.refetch()}>
        Reintentar consulta
      </button> : query.data ? <>
        <strong>{ufPesos.format(query.data.valor)}</strong>
        <time dateTime={query.data.fecha}>{query.data.fecha.split('-').reverse().join('/')}</time>
      </> : <small>Consultando…</small>}
    </div>
    <button type="button" className="rental-config-icon" onClick={changeVisibility}
      aria-expanded={visible} aria-controls="rental-tariff-daily-uf"
      aria-label={visible ? 'Ocultar UF del día' : 'Mostrar UF del día'} title={visible ? 'Ocultar UF del día' : 'Mostrar UF del día'}>
      {visible ? <EyeOff aria-hidden="true" /> : <><Eye aria-hidden="true" /><span>UF del día</span></>}
    </button>
  </div>;
}

export default function RentalTariffsPanel() {
  const actor = useAuthStore((state) => state.user);
  const canRead = Boolean(actor && hasUserPermission(actor, 'rent_a_car', 'read'));
  const canEdit = Boolean(canRead && actor && hasUserPermission(actor, 'rent_a_car', 'update'));
  const query = useRentalConfiguration(canRead);
  const save = useUpdateRentalConfiguration();
  const [section, setSection] = useState<Section>('vehiculos');
  const [detail, setDetail] = useState(false);
  const [draft, setDraft] = useState<RentalConfigurationRecord | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [confirmReload, setConfirmReload] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [message, setMessage] = useState('');
  const submitting = useRef(false);
  const record = draft ?? query.data;
  const conflict = isApiConflict(save.error);
  const busy = save.isPending || reloading;
  const showsDetailToggle = section === 'vehiculos' || section === 'seguros';

  useEffect(() => {
    if (!draft || busy) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [draft, busy]);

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
  const changeSection = (next: Section) => {
    setSection(next); setDetail(false); setErrors([]); setMessage('');
  };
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
      setDraft(null); setErrors([]); setMessage('Tarifas guardadas.');
      notifySuccess('Tarifas de Rent a Car actualizadas.');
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

  return <section className="rental-tariffs" aria-label="Tarifas de Rent a Car">
    <form onSubmit={(event) => void submit(event)}>
      <header className="rental-tariffs-header">
        <div className="rental-tariffs-heading">
          <span className="rental-tariffs-icon"><CircleDollarSign aria-hidden="true" /></span>
           <h2>Tarifas Rent a Car</h2>
        </div>
        <div className="rental-tariffs-meta">
          {record && <span className="rental-tariff-chip">Versión {record.revision}</span>}
          {draft && <span className="rental-tariff-chip is-dirty">Cambios sin guardar</span>}
          {!canEdit && record && <span className="rental-tariff-chip">Solo lectura</span>}
          {canRead && <DailyUf />}
        </div>
      </header>

      {!canRead ? <div className="rental-tariffs-body">
        <p role="alert" className="rental-config-alert">No tienes permiso para consultar las tarifas.</p>
      </div> : <>
        <div className="rental-tariff-tabs" role="tablist" aria-label="Tablas de tarifas">
          {sections.map(({ id, label, icon: Icon }) => <button key={id} type="button" role="tab" id={`rental-tariff-tab-${id}`}
            aria-selected={section === id} aria-controls={`rental-tariff-panel-${id}`} onClick={() => changeSection(id)}>
            <Icon aria-hidden="true" />{label}
          </button>)}
        </div>
        <div className="rental-tariffs-body">
          {conflict && <div role="alert" className="rental-config-alert">
            <strong>Otra persona actualizó las tarifas.</strong>
            <p>Tu borrador se conserva.</p>
            <button type="button" className="rental-config-button" onClick={() => setConfirmReload(true)}>Cargar versión actual</button>
          </div>}
          {save.isError && !conflict && <p role="alert" className="rental-config-alert">
            {getApiErrorMessage(save.error, 'No se pudieron guardar las tarifas. Tus cambios se conservan.')}
          </p>}
          {confirmReload && <div role="alertdialog" aria-label="Descartar tarifas" className="rental-config-alert">
            <p>Se descartará tu borrador y se cargarán las tarifas guardadas.</p>
            <div className="rental-config-actions">
              <button type="button" className="rental-config-button" onClick={() => setConfirmReload(false)}>Seguir editando</button>
              <button type="button" className="rental-config-button" onClick={() => void reload()}>Descartar y cargar</button>
            </div>
          </div>}
          {errors.length > 0 && <ul role="alert" className="rental-config-alert">
            {errors.map((error, index) => <li key={index}>{error}</li>)}
          </ul>}
          <section className="rental-tariff-section" role="tabpanel" id={`rental-tariff-panel-${section}`}
            aria-labelledby={`rental-tariff-tab-${section}`}>
            {showsDetailToggle && record && <div className="rental-tariff-section-head">
              <button type="button" className="rental-config-button"
                aria-pressed={detail} onClick={() => setDetail((current) => !current)}>
                {detail ? 'Vista de tabla' : 'Vista detallada'}
              </button>
            </div>}
            {!record ? <div className="rental-config-state">
              {query.isPending ? <p role="status">Cargando tarifas…</p> : <div role="alert" className="rental-config-alert">
                <p>{getApiErrorMessage(query.error, 'No se pudieron cargar las tarifas.')}</p>
                <button type="button" className="rental-config-button" onClick={() => void query.refetch()}>Reintentar</button>
              </div>}
            </div> : <>
              {section === 'vehiculos' && (detail
                ? <RentalRateCardsEditor configuration={record.configuration} edit={edit} disabled={!canEdit || busy} />
                : <RentalVehicleRatesTable configuration={record.configuration} edit={edit} disabled={!canEdit || busy} />)}
              {section === 'seguros' && (detail
                ? <RentalInsuranceEditor configuration={record.configuration} edit={edit} disabled={!canEdit || busy} />
                : <RentalInsuranceRatesTable configuration={record.configuration} edit={edit} disabled={!canEdit || busy} />)}
              {section === 'entrega' && <RentalDeliveryRatesTable configuration={record.configuration}
                edit={edit} disabled={!canEdit || busy} />}
              {section === 'extras' && <RentalExtraRatesTable configuration={record.configuration}
                edit={edit} disabled={!canEdit || busy} />}
            </>}
          </section>
        </div>
      </>}

      <footer className="rental-config-inline-footer rental-tariffs-footer">
        <span role="status">{busy ? 'Guardando cambios…' : message}</span>
        {canEdit && canRead && <div className="rental-config-actions">
          {draft && <button type="button" className="rental-config-button" disabled={busy}
            onClick={() => setConfirmReload(true)}><RotateCcw aria-hidden="true" />Descartar edición</button>}
          <button type="submit" className="rental-config-button" disabled={busy || !draft || !record || conflict}>
            Guardar tarifas
          </button>
        </div>}
      </footer>
    </form>
  </section>;
}
