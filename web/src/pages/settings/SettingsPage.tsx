import { updateCompanySettingsSchema } from '@unithor/shared';
import { AlertCircle, Image as ImageIcon, LoaderCircle, RefreshCcw, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { SidebarSettingsDialog } from './SidebarSettingsPage';
import FormDialog from '../../components/common/FormDialog';
import { canReadDpSettings } from '../../components/settings/dp-configuration-ui';
import DpConfigurationPanel from '../../components/settings/DpConfigurationPanel';
import { canReadPersonnel, WorkshopPersonnelDialog } from '../../components/settings/WorkshopPersonnelPanel';
import { buildLogoUrl, useCompanySettings, useDeleteCompanyLogo, useUpdateCompanySettings, useUploadCompanyLogo } from '../../hooks/useSettings';
import { getApiErrorMessage } from '../../lib/api-error';
import { getFieldErrors } from '../../lib/form-errors';
import { formatDateTime } from '../../lib/formatters';
import { hasUserPermission } from '../../lib/permissions';
import { APP_ROUTES, hasRouteAccess } from '../../lib/route-access';
import { useAuthStore } from '../../stores/auth.store';
import { notifyError, notifySuccess } from '../../stores/toast.store';

import type { CompanySettings } from '../../hooks/useSettings';

const LOGO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml'];
const LOGO_MAX_MB = 2;
interface FormState {
  razonSocial: string; nombreComercial: string; rut: string; giro: string; direccion: string;
  region: string; comuna: string; telefono: string; email: string; sitioWeb: string;
}
const EMPTY_FORM: FormState = {
  razonSocial: '', nombreComercial: '', rut: '', giro: '', direccion: '', region: '', comuna: '', telefono: '', email: '', sitioWeb: '',
};
const toFormState = (data: CompanySettings): FormState => ({
  razonSocial: data.razonSocial, nombreComercial: data.nombreComercial ?? '', rut: data.rut ?? '', giro: data.giro ?? '',
  direccion: data.direccion ?? '', region: data.region ?? '', comuna: data.comuna ?? '', telefono: data.telefono ?? '',
  email: data.email ?? '', sitioWeb: data.sitioWeb ?? '',
});

export const SettingsPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [panel, setPanel] = useState<'menu' | 'personnel' | null>(null);
  const [dpOpen, setDpOpen] = useState(searchParams.get('tab') === 'dp');
  const user = useAuthStore((state) => state.user);
  const canView = Boolean(user && hasUserPermission(user, 'admin', 'read'));
  const canEdit = Boolean(canView && user && hasUserPermission(user, 'admin', 'update'));
  const settingsQuery = useCompanySettings(canView);
  const updateMutation = useUpdateCompanySettings();
  const uploadMutation = useUploadCompanyLogo();
  const deleteMutation = useDeleteCompanyLogo();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const submission = useRef(false);
  const [draft, setDraft] = useState<FormState | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [confirmRestore, setConfirmRestore] = useState(false);
  const savedForm = settingsQuery.data ? toFormState(settingsQuery.data) : EMPTY_FORM;
  const form = draft ?? savedForm;
  const dirty = draft !== null;
  const busy = updateMutation.isPending || uploadMutation.isPending || deleteMutation.isPending;

  useEffect(() => { if (searchParams.get('tab') === 'dp') setDpOpen(true); }, [searchParams]);
  const closeDp = () => {
    setDpOpen(false);
    if (searchParams.get('tab') === 'dp') {
      const next = new URLSearchParams(searchParams);
      next.delete('tab');
      setSearchParams(next, { replace: true });
    }
  };

  useEffect(() => {
    if (!dirty && !busy) return undefined;
    const warn = (event: BeforeUnloadEvent): void => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, busy]);

  const setField = (field: keyof FormState, value: string): void => {
    setDraft((current) => {
      const next = { ...(current ?? savedForm), [field]: value };
      return (Object.keys(next) as Array<keyof FormState>).every((key) => next[key] === savedForm[key]) ? null : next;
    });
    setFieldErrors((current) => ({ ...current, [field]: '' }));
  };
  const submit = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (!canEdit || !dirty || busy || submission.current) return;
    updateMutation.reset();
    const result = updateCompanySettingsSchema.safeParse(form);
    if (!result.success) {
      setFieldErrors(getFieldErrors(result.error.issues));
      notifyError('Revisa los campos marcados antes de guardar.');
      return;
    }
    setFieldErrors({});
    submission.current = true;
    updateMutation.mutate(result.data, {
      onSuccess: () => { setDraft(null); notifySuccess('Configuración de la empresa actualizada.'); },
      onError: (error) => notifyError(getApiErrorMessage(error, 'No se pudo guardar la configuración.')),
      onSettled: () => { submission.current = false; },
    });
  };
  const onPickFile = (file: File | undefined): void => {
    if (!canEdit || !file || busy || submission.current) return;
    if (!LOGO_TYPES.includes(file.type)) { notifyError('Selecciona un logo JPEG, PNG, WebP o SVG.'); return; }
    if (file.size > LOGO_MAX_MB * 1024 * 1024) { notifyError(`El logo no puede superar ${LOGO_MAX_MB} MB.`); return; }
    submission.current = true;
    uploadMutation.mutate(file, {
      onSuccess: () => notifySuccess('Logo actualizado. Se aplicará en el login, el menú y los documentos.'),
      onError: (error) => notifyError(getApiErrorMessage(error, 'No se pudo subir el logo.')),
      onSettled: () => { submission.current = false; },
    });
  };
  const removeLogo = (): void => {
    if (!canEdit || busy || submission.current) return;
    submission.current = true;
    deleteMutation.mutate(undefined, {
      onSuccess: () => { setConfirmRestore(false); notifySuccess('Se restauró el logo original del sistema.'); },
      onError: (error) => notifyError(getApiErrorMessage(error, 'No se pudo restaurar el logo.')),
      onSettled: () => { submission.current = false; },
    });
  };
  const logoSrc = settingsQuery.data ? buildLogoUrl({ ...settingsQuery.data, tieneLogo: settingsQuery.data.logo.tieneLogo, logoUpdatedAt: settingsQuery.data.logo.updatedAt }) : '/marca.webp';
  const renderField = (name: keyof FormState, label: string, options: { wide?: boolean; type?: 'email' | 'tel'; placeholder?: string; autoComplete?: string } = {}) =>
    <label key={name} htmlFor={`company-${name}`} className={options.wide ? 'administration-wide' : undefined}>
      <span>{label}</span><input id={`company-${name}`} type={options.type ?? 'text'} value={form[name]}
        onChange={(event) => setField(name, event.target.value)} placeholder={options.placeholder}
        autoComplete={options.autoComplete} aria-invalid={Boolean(fieldErrors[name])} aria-describedby={fieldErrors[name] ? `company-${name}-error` : undefined} />
      {fieldErrors[name] && <span id={`company-${name}-error`} className="administration-field-error">{fieldErrors[name]}</span>}
    </label>;

  if (!canView) return <div className="administration-notice">No tienes permiso para ver la configuración de la empresa.</div>;
  if (settingsQuery.isPending) return <div className="administration-empty" role="status"><LoaderCircle className="animate-spin" aria-hidden="true" /><p>Cargando configuración</p></div>;
  if (settingsQuery.isError) return <div className="administration-alert" role="alert"><AlertCircle aria-hidden="true" />
    {getApiErrorMessage(settingsQuery.error, 'No fue posible cargar la configuración')}
    <button type="button" onClick={() => void settingsQuery.refetch()}>Reintentar</button>
  </div>;

  return <div className="workspace-page workspace-settings administration-page settings-reference-page">
    <header className="administration-heading flex flex-wrap items-center justify-between gap-3">
      <div><h1>Configuración</h1></div>
      {user && hasRouteAccess(user, APP_ROUTES.sidebarSettings) && <button type="button" className="administration-secondary" aria-haspopup="dialog" disabled={busy} onClick={() => setPanel('menu')}>Mi menú</button>}
    </header>
    {canReadDpSettings(user) && <section className="administration-settings-panel" aria-labelledby="settings-dp-title">
      <header className="administration-panel-heading"><div><h2 id="settings-dp-title">Desabolladura y pintura · D&P</h2></div></header>
      <div className="settings-dp-link"><div><strong>Catálogo, tarifas y pasos D&P</strong><p>Configura piezas, carrocerías, tamaños, precios base y factores.</p></div>
        <button type="button" className="administration-primary" aria-haspopup="dialog" disabled={busy} onClick={() => setDpOpen(true)}>Configurar D&P</button>
      </div>
    </section>}
    {!canEdit && <p role="status" className="administration-notice">Configuración de solo lectura. Se necesita permiso de edición de Administración para guardar cambios.{dirty ? ' Los datos escritos se conservan.' : ''}</p>}
    <section className="administration-settings-panel" aria-labelledby="settings-company-title">
      <header className="administration-panel-heading"><div><h2 id="settings-company-title">Datos de la empresa</h2></div></header>
      <form className="settings-company-form" onSubmit={submit} noValidate aria-busy={updateMutation.isPending}>
        {updateMutation.error && <div className="administration-alert" role="alert"><AlertCircle aria-hidden="true" />{getApiErrorMessage(updateMutation.error)}</div>}
        <fieldset disabled={busy || !canEdit} className="administration-settings-fields">
          <div className="administration-form-grid">
            {renderField('razonSocial', 'Razón social *', { autoComplete: 'organization' })}
            {renderField('nombreComercial', 'Nombre comercial', { placeholder: 'UNITHOR' })}
            {renderField('rut', 'R.U.T.', { placeholder: '77.374.788-1' })}
            {renderField('giro', 'Giro', { placeholder: 'Servicios de mantenimiento vehicular' })}
          </div>
          <div className="administration-form-grid">
            {renderField('direccion', 'Dirección', { wide: true, autoComplete: 'street-address' })}
          </div>
          <div className="administration-form-grid">
            {renderField('region', 'Región', { autoComplete: 'address-level1' })}
            {renderField('comuna', 'Comuna', { autoComplete: 'address-level2' })}
          </div>
          <h3 className="administration-settings-subtitle">Contacto</h3>
          <div className="administration-form-grid">
            {renderField('telefono', 'Teléfono', { type: 'tel', autoComplete: 'tel', placeholder: '+56 9 2375 7478' })}
            {renderField('email', 'Correo de contacto', { type: 'email', autoComplete: 'email', placeholder: 'contacto@unithor.cl' })}
          </div>
          <div className="administration-form-grid">
            {renderField('sitioWeb', 'Sitio web', { wide: true, autoComplete: 'url', placeholder: 'unithor.cl' })}
          </div>
        </fieldset>
        <footer className="administration-settings-footer"><div aria-live="polite">
          {(busy || dirty || updateMutation.isSuccess) && <p>{busy ? 'Guardando cambios…' : dirty ? 'Hay cambios sin guardar' : 'Configuración guardada'}</p>}
          {settingsQuery.data?.lastEditor && <small>Última edición: {settingsQuery.data.lastEditor.nombre} · {formatDateTime(settingsQuery.data.updatedAt)}</small>}
        </div><div>
          <button type="button" className="administration-secondary" disabled={!dirty || busy}
            onClick={() => { setDraft(null); setFieldErrors({}); updateMutation.reset(); }}>Descartar</button>
          <button type="submit" className="administration-primary" disabled={!canEdit || !dirty || busy}>
            {updateMutation.isPending && <LoaderCircle className="animate-spin" aria-hidden="true" />}Guardar cambios
          </button>
        </div></footer>
      </form>
    </section>
    {canReadPersonnel(user) && <section className="administration-settings-panel" aria-labelledby="settings-personnel-title">
      <h2 id="settings-personnel-title">Personal y jornadas</h2>
      <button type="button" className="administration-secondary" aria-haspopup="dialog" disabled={busy}
        onClick={() => setPanel('personnel')}>Personal y jornadas</button>
    </section>}
    <section className="administration-settings-panel" aria-labelledby="settings-logo-title">
      <header className="administration-panel-heading"><div><h2 id="settings-logo-title">Logo de la empresa</h2></div></header>
      <div className="administration-branding-body"><div className="administration-logo-preview">
        <img src={logoSrc} alt={settingsQuery.data?.logo.tieneLogo ? 'Logo configurado' : 'Logo original del sistema'} />
        {!settingsQuery.data?.logo.tieneLogo && <p>Logo original del sistema</p>}
      </div><div className="administration-logo-controls">
        <p>JPEG, PNG, WebP o SVG de hasta {LOGO_MAX_MB} MB.</p>
        <input ref={fileInputRef} type="file" accept={LOGO_TYPES.join(',')} className="sr-only" aria-label="Seleccionar logo" disabled={busy || !canEdit}
          onChange={(event) => { onPickFile(event.target.files?.[0]); event.target.value = ''; }} />
        <div><button type="button" className="administration-primary" disabled={busy || !canEdit} onClick={() => fileInputRef.current?.click()}>
          {uploadMutation.isPending ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Upload aria-hidden="true" />}Subir logo</button>
          {settingsQuery.data?.logo.tieneLogo && <button type="button" className="administration-secondary" disabled={busy || !canEdit}
            onClick={() => { deleteMutation.reset(); setConfirmRestore(true); }}><Trash2 aria-hidden="true" />Restaurar logo original</button>}
        </div>
        {uploadMutation.isPending && <p role="status">Subiendo logo…</p>}
        {uploadMutation.error && <p role="alert" className="administration-field-error">{getApiErrorMessage(uploadMutation.error, 'No se pudo subir el logo.')}</p>}
        {settingsQuery.data?.logo.tieneLogo && settingsQuery.data.logo.updatedAt && <small><RefreshCcw aria-hidden="true" />Actualizado el {formatDateTime(settingsQuery.data.logo.updatedAt)}</small>}
        {dirty && <p className="administration-logo-note">Los cambios de identidad pendientes se conservarán al actualizar el logo.</p>}
      </div></div>
    </section>
    {panel === 'personnel' && canReadPersonnel(user) && <WorkshopPersonnelDialog onClose={() => setPanel(null)} />}
    {panel === 'menu' && <SidebarSettingsDialog onClose={() => setPanel(null)} />}
    {dpOpen && canReadDpSettings(user) && <DpConfigurationPanel onClose={closeDp} />}
    {confirmRestore && <FormDialog id="restore-logo-title" title="Restaurar logo original" code="Identidad visual" context="Logo de la empresa"
      submitLabel="Restaurar logo" dirty={false} pending={deleteMutation.isPending} headerVariant="plain"
      className="administration-form administration-confirm settings-dialog-v38" headerIcon={<ImageIcon aria-hidden="true" />} scrollBody
      submitDisabled={!canEdit}
      onClose={() => setConfirmRestore(false)} onSubmit={(event) => { event.preventDefault(); removeLogo(); }}>
      <p>Se volverá a utilizar el logo original de UNITHOR en el sistema y en los documentos.</p>
      {deleteMutation.error && <p role="alert" className="administration-alert">{getApiErrorMessage(deleteMutation.error)}</p>}
    </FormDialog>}
  </div>;
};

export default SettingsPage;
