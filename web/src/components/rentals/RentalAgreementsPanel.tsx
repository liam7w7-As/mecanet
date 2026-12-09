import { Building2, Plus } from 'lucide-react';
import { useState } from 'react';

import { rentalInput } from './rental-style';
import RentalAgreementBilling from './RentalAgreementBilling';
import {
  agreementCard, AgreementDownload, AgreementError, agreementField, agreementFile, useAgreementWrite,
} from './RentalAgreementControls';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import {
  addRentalAgreement, decideRentalAgreement, rentalAgreementDocumentPath, uploadRentalAgreementDocument,
  useRentalAgreement, useRentalAgreementCompanies, useRentalAgreements,
} from '../../hooks/useRentalAgreements';
import { formatDateTime } from '../../lib/formatters';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';

import type { AgreementCompany, AgreementDecision, AgreementDetail, AgreementStage, AgreementState } from '../../hooks/useRentalAgreements';

const stateLabels: Record<AgreementState, string> = {
  pendiente_finanzas: 'Pendiente de Finanzas',
  pendiente_admin: 'Pendiente de Administración',
  aprobado: 'Aprobado',
  rechazado: 'Rechazado',
  revocado: 'Revocado',
};

const stageLabels: Record<AgreementStage, string> = { finanzas: 'Finanzas', admin: 'Administración' };
const decisionLabels = { aprobar: 'Aprobado', rechazar: 'Rechazado', revocar: 'Revocado' };

function AgreementStatus({ state }: { state: AgreementState }) {
  const color = state === 'aprobado' ? 'bg-emerald-100 text-emerald-800'
    : state === 'rechazado' || state === 'revocado' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-900';
  return <span className={`w-fit rounded-full px-2 py-1 text-xs font-semibold ${color}`}>{stateLabels[state]}</span>;
}

function AddCompany({ onAdded, onCancel }: { onAdded: (id: number) => void; onCancel: () => void }) {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<AgreementCompany | null>(null);
  const q = useDebouncedValue(search.trim(), 250);
  const companies = useRentalAgreementCompanies(q);
  const add = useAgreementWrite(async () => {
    if (selected) await addRentalAgreement(selected.clientId);
  });

  return <form className={agreementCard} onSubmit={(event) => {
    event.preventDefault();
    if (!selected || add.isPending) return;
    const id = selected.clientId;
    add.mutate(undefined, { onSuccess: () => onAdded(id) });
  }}>
    <h2 className="font-bold text-brand-primaryInk">Agregar empresa existente</h2>
    <fieldset disabled={add.isPending} className="grid min-w-0 gap-3">
      <label className={agreementField}>Buscar empresa
        <input autoFocus type="search" maxLength={100} className={rentalInput} placeholder="Nombre o RUT" value={search}
          onChange={(event) => { setSearch(event.target.value); setSelected(null); add.reset(); }} />
      </label>
      {q && q === search.trim() && <>
        {companies.isPending && <p role="status" className="text-sm text-brand-muted">Buscando empresas…</p>}
        <AgreementError error={companies.error} onRetry={() => { void companies.refetch(); }} />
        {companies.data?.length === 0 && <p className="text-sm text-brand-muted">Sin empresas disponibles para esta búsqueda.</p>}
        {Boolean(companies.data?.length) && <ul className="grid max-h-56 gap-1 overflow-y-auto rounded-xl border border-brand-line p-2">
        {companies.data?.map((company) => <li key={company.clientId}>
            <label className="flex cursor-pointer items-center gap-2 rounded-lg p-2 text-sm text-brand-primaryInk hover:bg-brand-pale">
              <input type="radio" name="agreement-company" checked={selected?.clientId === company.clientId}
                onChange={() => { setSelected(company); add.reset(); }} />
              <span className="min-w-0 break-words">{company.nombre}{company.rut && ` · ${company.rut}`}</span>
            </label>
          </li>)}
        </ul>}
      </>}
      <AgreementError error={add.error} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="insights-primary" disabled={!selected}>{add.isPending ? 'Agregando…' : 'Agregar al registro'}</button>
        <button type="button" className="insights-secondary" onClick={onCancel}>Cancelar</button>
      </div>
    </fieldset>
  </form>;
}

function DecisionForm({ clientId, stage }: { clientId: number; stage: AgreementStage }) {
  const [decision, setDecision] = useState<AgreementDecision>('aprobar');
  const [reason, setReason] = useState('');
  const save = useAgreementWrite(() => decideRentalAgreement(clientId, stage, decision, reason.trim()));
  const valid = decision === 'aprobar' || Boolean(reason.trim());
  return <form onSubmit={(event) => {
    event.preventDefault();
    if (valid && !save.isPending) save.mutate();
  }}>
    <fieldset disabled={save.isPending} className="grid min-w-0 gap-3 rounded-xl bg-brand-pale p-3">
      <h4 className="font-semibold text-brand-primaryInk">Decisión de {stageLabels[stage]}</h4>
      <label className={agreementField}>Decisión<select className={rentalInput} value={decision}
        onChange={(event) => setDecision(event.target.value === 'rechazar' ? 'rechazar' : 'aprobar')}>
        <option value="aprobar">Aprobar</option><option value="rechazar">Rechazar</option>
      </select></label>
      <label className={agreementField}>{decision === 'rechazar' ? 'Motivo del rechazo' : 'Nota de aprobación (opcional)'}
        <textarea className={`${rentalInput} h-auto py-2`} rows={2} maxLength={500}
          required={decision === 'rechazar'} value={reason} onChange={(event) => setReason(event.target.value)} />
      </label>
      <AgreementError error={save.error} />
      <button type="submit" className="insights-primary justify-self-start" disabled={!valid}>{save.isPending ? 'Guardando…' : 'Registrar decisión'}</button>
    </fieldset>
  </form>;
}

function AgreementApprovals({ agreement, stage }: { agreement: AgreementDetail; stage: AgreementStage | null }) {
  return <section aria-label="Aprobaciones del convenio" className={agreementCard}>
    <h3 className="font-bold text-brand-primaryInk">Aprobaciones</h3>
    {agreement.decisiones.length ? <ol className="grid gap-2 text-sm text-brand-primaryInk">
      {agreement.decisiones.map((entry) => <li key={`${entry.createdAt}-${entry.actorId}-${entry.etapa}-${entry.decision}`} className="rounded-xl border border-brand-line p-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <strong>{stageLabels[entry.etapa]} · {decisionLabels[entry.decision]}</strong>
          <time className="text-brand-muted" dateTime={entry.createdAt}>{formatDateTime(entry.createdAt)}</time>
        </div>
        {entry.motivo && <p className="mt-1 whitespace-pre-wrap break-words">{entry.motivo}</p>}
      </li>)}
    </ol> : <p className="text-sm text-brand-muted">Aún no se han registrado decisiones.</p>}
    {stage && <DecisionForm key={stage} clientId={agreement.clientId} stage={stage} />}
  </section>;
}

function AgreementDocuments({ agreement, canUpload }: { agreement: AgreementDetail; canUpload: boolean }) {
  const [name, setName] = useState('');
  const [file, setFile] = useState<File>();
  const save = useAgreementWrite(async () => {
    if (file) await uploadRentalAgreementDocument(agreement.clientId, name.trim(), file);
  });
  return <section aria-label="Documentos privados del convenio" className={agreementCard}>
    <h3 className="font-bold text-brand-primaryInk">Documentos privados</h3>
    {agreement.documentos.length ? <ul className="grid gap-2 text-sm text-brand-primaryInk">
      {agreement.documentos.map((doc) => <li key={doc.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-line p-3">
        <span className="min-w-0 break-words">{doc.nombre}</span>
        <AgreementDownload path={rentalAgreementDocumentPath(agreement.clientId, doc.id)} filename={doc.nombre} label={`Descargar ${doc.nombre}`} />
      </li>)}
    </ul> : <p className="text-sm text-brand-muted">Sin documentos adjuntos.</p>}
    {canUpload && <form onSubmit={(event) => {
      event.preventDefault();
      if (!name.trim() || !file || save.isPending) return;
      const form = event.currentTarget;
      save.mutate(undefined, { onSuccess: () => { form.reset(); setName(''); setFile(undefined); } });
    }}>
      <fieldset disabled={save.isPending} className="grid min-w-0 gap-3 rounded-xl bg-brand-pale p-3">
        <label className={agreementField}>Nombre del documento<input className={rentalInput} required maxLength={180}
          value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label className={agreementField}>Archivo (PDF o foto)<input type="file" required className={agreementFile} accept="application/pdf,image/jpeg,image/png"
          onChange={(event) => setFile(event.target.files?.[0])} /></label>
        <AgreementError error={save.error} />
        <button type="submit" className="insights-secondary justify-self-start" disabled={!name.trim() || !file}>{save.isPending ? 'Subiendo…' : 'Subir documento'}</button>
      </fieldset>
    </form>}
  </section>;
}

function CompanyDetail({ clientId, canFinance, canAdmin, canCreate, canBill }: {
  clientId: number; canFinance: boolean; canAdmin: boolean; canCreate: boolean; canBill: boolean;
}) {
  const query = useRentalAgreement(clientId);
  if (query.isPending) return <div role="status" className={agreementCard}>Cargando convenio…</div>;
  if (!query.data) return <AgreementError error={query.error} onRetry={() => { void query.refetch(); }} />;
  const agreement = query.data;
  const stage = canFinance && ['pendiente_finanzas', 'rechazado', 'revocado'].includes(agreement.estado) ? 'finanzas'
    : canAdmin && agreement.estado === 'pendiente_admin' ? 'admin' : null;
  return <section aria-label="Detalle del convenio" className="grid min-w-0 content-start gap-3">
    <div className={agreementCard}>
      <h2 className="break-words text-lg font-bold text-brand-primaryInk">{agreement.nombre}</h2>
      {agreement.rut && <p className="text-sm text-brand-muted">{agreement.rut}</p>}
      <AgreementStatus state={agreement.estado} />
    </div>
    <AgreementError error={query.error} onRetry={() => { void query.refetch(); }} />
    <AgreementApprovals agreement={agreement} stage={stage} />
    <AgreementDocuments agreement={agreement} canUpload={canCreate} />
    <RentalAgreementBilling clientId={clientId} canWrite={canBill} />
  </section>;
}

export default function RentalAgreementsPanel() {
  const user = useAuthStore((state) => state.user);
  const reviewer = user?.role === 'finanzas' || user?.role === 'admin';
  const canWrite = Boolean(reviewer && user && hasUserPermission(user, 'finanzas', 'update'));
  const canCreate = Boolean(reviewer && user && hasUserPermission(user, 'finanzas', 'create'));
  const canFinance = canWrite && user?.role === 'finanzas';
  const canAdmin = canWrite && user?.role === 'admin';
  const agreements = useRentalAgreements();
  const [adding, setAdding] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  return <section aria-labelledby="rental-agreements-title" className="insights-page grid min-w-0 content-start gap-4">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 id="rental-agreements-title" className="text-2xl font-bold text-brand-primaryInk sm:text-3xl">Convenios de Rent a Car</h1>
      {canCreate && !adding && <button type="button" className="insights-primary" onClick={() => setAdding(true)}>
        <Plus aria-hidden="true" /> Agregar empresa
      </button>}
    </header>
    {adding && <AddCompany onCancel={() => setAdding(false)} onAdded={(id) => { setAdding(false); setSelectedId(id); }} />}
    <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(15rem,1fr)_minmax(0,2fr)]">
      <section aria-label="Empresas con convenio" className={agreementCard}>
        <h2 className="font-bold text-brand-primaryInk">Empresas</h2>
        {agreements.isPending && <p role="status" className="text-sm text-brand-muted">Cargando convenios…</p>}
        <AgreementError error={agreements.error} onRetry={() => { void agreements.refetch(); }} />
        {agreements.data?.length === 0 && <p className="text-sm text-brand-muted">Aún no hay empresas registradas.</p>}
        {Boolean(agreements.data?.length) && <ul className="grid gap-2">
          {agreements.data?.map((agreement) => <li key={agreement.clientId}>
            <button type="button" aria-pressed={selectedId === agreement.clientId}
              className="grid w-full min-w-0 gap-1 rounded-xl border border-brand-line p-3 text-left text-sm text-brand-primaryInk hover:bg-brand-pale aria-pressed:border-brand-primary aria-pressed:bg-brand-pale"
              onClick={() => setSelectedId(agreement.clientId)}>
              <span className="break-words font-semibold">{agreement.nombre}</span>
              {agreement.rut && <span className="text-brand-muted">{agreement.rut}</span>}
              <AgreementStatus state={agreement.estado} />
            </button>
          </li>)}
        </ul>}
      </section>
      {selectedId !== null ? <CompanyDetail key={selectedId} clientId={selectedId} canFinance={canFinance} canAdmin={canAdmin}
        canCreate={canCreate} canBill={canWrite} />
        : <div className={`${agreementCard} justify-items-center p-6 text-center text-sm text-brand-muted`}>
          <Building2 aria-hidden="true" /> Selecciona una empresa para ver su convenio.
        </div>}
    </div>
  </section>;
}
