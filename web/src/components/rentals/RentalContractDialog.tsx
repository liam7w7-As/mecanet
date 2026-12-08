import { useQueryClient } from '@tanstack/react-query';
import { rentalContractFieldsSchema } from '@unithor/shared';
import { FileText, FolderOpen, KeyRound, Printer, RotateCcw } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';

import { rentalInput } from './rental-style';
import RentalActDialog from './RentalActDialog';
import RentalDocumentsEditor from './RentalDocumentsEditor';
import RentalIdentityScanner from './RentalIdentityScanner';
import { rentalActPdfUrl, useRentalAct } from '../../hooks/useRentalActs';
import {
  rentalContractKey, rentalContractPdfUrl, saveRentalContract, uploadRentalDocument, useRentalContract,
} from '../../hooks/useRentalContracts';
import { formatRentalDate } from '../../hooks/useRentals';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp } from '../../lib/formatters';
import { INSPECTION_PHOTO_ACCEPT } from '../../lib/inspection-photos';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';
import { notifySuccess } from '../../stores/toast.store';
import CurrencyInput from '../common/CurrencyInput';
import FormDialog from '../common/FormDialog';

import type { RentalContractTab } from './RentalContractDirectory';
import type { RentalActStage, RentalContractDetail, RentalContractFields, RentalDocumentType, RentalReservation } from '@unithor/shared';
import type { FormEvent } from 'react';

import './rental-contract.css';
import './rental-dialog.css';

const field = 'grid min-w-0 gap-1 text-sm font-semibold text-brand-primaryInk';
const button = 'inline-flex min-h-10 items-center gap-2 rounded-xl border border-brand-line bg-white px-3 text-xs font-semibold text-brand-primaryInk hover:bg-brand-pale disabled:opacity-50';
const fuelLevels = ['', 'Vacío', '1/4', '1/2', '3/4', 'Lleno'];
type Driver = RentalContractFields['conductor'];
const titles: Record<RentalContractTab, string> = {
  contrato: 'Contrato de arriendo', documentos: 'Documentos del arriendo',
  entrega: 'Acta de entrega', devolucion: 'Acta de devolución',
};

function ActPdfLink({ id, stage, label }: { id: number; stage: RentalActStage; label: string }) {
  const query = useRentalAct(id, stage);
  if (query.isError) return <button type="button" className={button} onClick={() => { void query.refetch(); }}>
    Reintentar {label}
  </button>;
  if (query.data?.estado !== 'confirmada') return null;
  return <a className={button} href={rentalActPdfUrl(id, stage)} target="_blank" rel="noopener noreferrer">
    <Printer className="h-4 w-4" aria-hidden="true" /> {label}
  </a>;
}

function ActPdfLinks({ booking, canExport }: { booking: RentalReservation; canExport: boolean }) {
  if (!canExport) return null;
  const stages = [
    { stage: 'entrega', label: 'Acta de entrega PDF', confirmed: booking.entregadoAt },
    { stage: 'devolucion', label: 'Acta de devolución PDF', confirmed: booking.devueltoAt },
  ] as const;
  return <div className="flex flex-wrap gap-2">
    {stages.filter(({ confirmed }) => confirmed).map(({ stage, label }) => (
      <ActPdfLink key={stage} id={booking.id} stage={stage} label={label} />
    ))}
  </div>;
}

function DriverFields({ driver, onChange }: { driver: Driver; onChange: (driver: Driver) => void }) {
  const inputs = [
    { name: 'nombre', label: 'Nombre del conductor', max: 180 },
    { name: 'licencia', label: 'N.º de licencia', max: 40 },
    { name: 'clase', label: 'Clase', max: 24 },
    { name: 'vencimiento', label: 'Vencimiento', max: undefined },
  ] as const;
  return <div className="grid gap-2 sm:grid-cols-2">
    {inputs.map(({ name, label, max }) => <label key={name} className={field}>{label}
      <input type={name === 'vencimiento' ? 'date' : 'text'} maxLength={max} className={rentalInput}
        value={driver[name]} onChange={(event) => onChange({ ...driver, [name]: event.target.value })} />
    </label>)}
  </div>;
}

function ContractWorkspace({ detail, initialTab, canEdit, onClose }: {
  detail: RentalContractDetail; initialTab: RentalContractTab; canEdit: boolean; onClose: () => void;
}) {
  const [tab, setTab] = useState(initialTab);
  const [actStage, setActStage] = useState<RentalActStage | null>(null);
  const [fields, setFields] = useState(detail.campos);
  const [base, setBase] = useState({ revision: detail.revision, campos: detail.campos });
  const [files, setFiles] = useState<Partial<Record<RentalDocumentType, File>>>({});
  const [fileErrors, setFileErrors] = useState<Partial<Record<RentalDocumentType, string>>>({});
  const [uploading, setUploading] = useState<RentalDocumentType | null>(null);
  const [saving, setSaving] = useState(false);
  const [identityBusy, setIdentityBusy] = useState(false);
  const [identityDirty, setIdentityDirty] = useState(false);
  const identityPending = useRef(false);
  const identityBusyChange = useCallback((value: boolean) => {
    identityPending.current = value;
    setIdentityBusy(value);
  }, []);
  const busy = useRef(false);
  const [error, setError] = useState('');
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const canExport = Boolean(user && hasUserPermission(user, 'rent_a_car', 'export'));
  const { reserva } = detail;
  const stage = tab === 'entrega' || tab === 'devolucion' ? tab : null;
  const confirmedAt = stage === 'entrega' ? reserva.entregadoAt : reserva.devueltoAt;
  const canPrepareAct = canEdit && reserva.estado === 'activo' && (stage === 'entrega'
    ? !reserva.entregadoAt && Date.parse(reserva.retiroAt) <= Date.now()
    : Boolean(reserva.entregadoAt));
  const contractDirty = fields !== base.campos;
  const inputKey = rentalContractKey(reserva.id);
  const edit = <K extends keyof RentalContractFields>(key: K, value: RentalContractFields[K]) => {
    setFields((current) => ({ ...current, [key]: value }));
  };

  const setFileError = (type: RentalDocumentType, message: string) => {
    setFileErrors((current) => ({ ...current, [type]: message }));
  };

  const pick = (type: RentalDocumentType, file: File) => {
    const allowed = ['application/pdf', ...INSPECTION_PHOTO_ACCEPT.split(',')];
    if (!allowed.includes(file.type.toLowerCase())) {
      setFileError(type, 'Elige un PDF, JPG, PNG o WebP.');
      return;
    }
    if (!file.size || file.size > detail.maxFileSizeMb * 1024 * 1024) {
      setFileError(type, `El archivo debe pesar entre 1 byte y ${detail.maxFileSizeMb} MB.`);
      return;
    }
    setFileError(type, '');
    setFiles((current) => ({ ...current, [type]: file }));
  };

  const clear = (type: RentalDocumentType) => {
    setFileError(type, '');
    setFiles((current) => ({ ...current, [type]: undefined }));
  };

  const upload = async (type: RentalDocumentType) => {
    const file = files[type];
    if (!file || !canEdit || busy.current || identityPending.current) return;
    busy.current = true;
    setUploading(type);
    setFileError(type, '');
    try {
      const version = detail.documentos.find((doc) => doc.tipo === type)?.revision ?? 0;
      const document = await uploadRentalDocument(reserva.id, type, version, file);
      queryClient.setQueryData<RentalContractDetail>(inputKey, (current) => current && ({
        ...current, documentos: [...current.documentos.filter(({ tipo }) => tipo !== type), document],
      }));
      clear(type);
      notifySuccess('Documento adjuntado.');
    } catch (cause) {
      setFileError(type, getApiErrorMessage(cause, 'No se pudo adjuntar. Puedes reintentar con el mismo archivo.'));
    } finally {
      busy.current = false;
      setUploading(null);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canEdit || tab !== 'contrato' || busy.current || identityPending.current) return;
    const data = rentalContractFieldsSchema.safeParse(fields);
    if (!data.success) {
      const issue = data.error.issues[0];
      setError(issue?.message.startsWith('String must') ? 'Revisa los campos del contrato y sus límites.' : issue?.message ?? 'Revisa los datos del contrato.');
      return;
    }
    const wantsPrint = canExport && (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'print';
    const pdf = wantsPrint ? window.open('about:blank', '_blank') : null;
    if (pdf) pdf.opener = null;
    busy.current = true;
    setError('');
    setSaving(true);
    try {
      const saved = await saveRentalContract(reserva.id, { revision: base.revision, campos: data.data });
      queryClient.setQueryData<RentalContractDetail>(inputKey, (current) => current && ({ ...current, ...saved }));
      setBase({ revision: saved.revision, campos: saved.campos });
      setFields(saved.campos);
      if (pdf && !pdf.closed) pdf.location.href = rentalContractPdfUrl(reserva.id);
      notifySuccess(wantsPrint && !pdf ? 'Contrato guardado. Pulsa Imprimir PDF para abrirlo.' : 'Contrato guardado.');
    } catch (cause) {
      pdf?.close();
      setError(getApiErrorMessage(cause, 'No se pudo guardar el contrato.'));
    } finally {
      setSaving(false);
      busy.current = false;
    }
  };

  return <>
    <FormDialog id="rental-contract" title={titles[tab]}
      code={reserva.codigo} context={reserva.detalle.patente} headerVariant="brand" headerIcon={<FileText aria-hidden="true" />}
      className="rental-dialog rental-contract-dialog" dirty={canEdit && (contractDirty || identityDirty || Object.values(files).some(Boolean))}
      pending={saving || uploading !== null || actStage !== null || identityBusy} onClose={() => { if (!identityPending.current) onClose(); }} onSubmit={submit} scrollBody
      pendingText={identityBusy ? 'Leyendo documento…' : actStage ? 'Acta abierta…' : uploading ? 'Subiendo documento…' : undefined} submitLabel="Guardar contrato"
      hideSubmit={!canEdit || tab !== 'contrato'} submitDisabled={!canEdit || tab !== 'contrato'}>
      <div className="grid gap-4 p-4 sm:p-6">
        <div role="group" aria-label="Ficha del arriendo" className="flex flex-wrap gap-2">
          {([{ value: 'contrato', label: 'Contrato', icon: FileText }, { value: 'documentos', label: 'Documentos', icon: FolderOpen },
            { value: 'entrega', label: 'Entrega', icon: KeyRound }, { value: 'devolucion', label: 'Devolución', icon: RotateCcw }] as const)
            .map(({ value, label, icon: Icon }) => (
              <button type="button" key={value} aria-pressed={tab === value} disabled={identityBusy} onClick={() => { if (!identityPending.current) setTab(value); }}
                className={`${button} aria-pressed:bg-brand-primary aria-pressed:text-white`}><Icon className="h-4 w-4" aria-hidden="true" /> {label}</button>
            ))}
        </div>
        {canEdit && <div hidden={tab !== 'contrato'}>
          <RentalIdentityScanner reservationId={reserva.id} disabled={saving || uploading !== null || actStage !== null}
            fields={fields} onBusyChange={identityBusyChange} onDirtyChange={setIdentityDirty}
            onApply={(next, capture) => {
              setFields(next);
              if (capture) {
                const type = capture.tipo === 'ci' ? 'ci_frente' : 'licencia_frente';
                if (!files[type] && !detail.documentos.some((doc) => doc.tipo === type)) pick(type, capture.file);
                else setError('Los datos se aplicaron. La foto no reemplazó el documento existente; puedes adjuntarla manualmente en Documentos.');
              }
            }} />
        </div>}
        {tab === 'documentos' ? (
          <>
            <ActPdfLinks booking={reserva} canExport={canExport} />
            <RentalDocumentsEditor detail={detail} canEdit={canEdit} canExport={canExport} files={files} pending={uploading} errors={fileErrors}
              onPick={pick} onClear={clear} onUpload={(type) => { void upload(type); }} />
          </>
        ) : stage ? (
          <section className="grid gap-3 rounded-2xl border border-brand-line p-4 text-sm text-brand-primaryInk">
            <h3 className="font-bold">{titles[stage]}</h3>
            <p>{confirmedAt ? `Registrada · ${formatRentalDate(confirmedAt)}` : 'Pendiente de confirmación'}</p>
            {confirmedAt || canPrepareAct ? <button type="button" className={`${button} justify-self-start`}
              onClick={() => setActStage(stage)}>
              {confirmedAt ? 'Ver' : 'Preparar'} acta de {stage === 'entrega' ? 'entrega' : 'devolución'}
            </button> : <p className="text-brand-muted">{!canEdit ? 'Sin permiso para registrar actas.'
              : reserva.estado !== 'activo' ? 'El arriendo debe estar activo para registrar esta acta.'
                : stage === 'entrega' ? 'La entrega estará disponible desde la fecha de retiro.' : 'Primero confirma el acta de entrega.'}</p>}
            <ActPdfLinks booking={reserva} canExport={canExport} />
          </section>
        ) : (
          <>
            <section aria-label="Datos de la reserva" className="grid gap-2 rounded-2xl bg-brand-pale p-4 text-brand-primaryInk">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="font-bold">{reserva.detalle.patente} · {reserva.detalle.vehiculo || reserva.detalle.tipoVehiculo}</h3>
                <strong>{formatClp(reserva.detalle.total)}</strong>
              </div>
              <div className="grid gap-2 text-xs sm:grid-cols-2">
                <p><span className="block font-bold">Retiro</span>{formatRentalDate(reserva.retiroAt)} · {reserva.detalle.lugarRetiro}</p>
                <p><span className="block font-bold">Devolución</span>{formatRentalDate(reserva.devolucionAt)} · {reserva.detalle.lugarDevolucion}</p>
              </div>
              {canExport && <div className="flex flex-wrap justify-end">
                {canEdit && contractDirty ? (
                  <button type="submit" value="print" className={button}>
                    <Printer className="h-4 w-4" aria-hidden="true" /> Guardar e imprimir
                  </button>
                ) : (
                  <a href={rentalContractPdfUrl(reserva.id)} target="_blank" rel="noopener noreferrer" className={button}>
                    <Printer className="h-4 w-4" aria-hidden="true" /> Imprimir PDF
                  </a>
                )}
              </div>}
            </section>
            {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
            <fieldset className="grid min-w-0 gap-4" disabled={!canEdit}>
              <section className="grid gap-2">
                <h3 className="font-bold text-brand-primaryInk">Arrendatario</h3>
                <div className="grid gap-2 sm:grid-cols-2">
                  {([
                    ['nombre', 'Nombre', 180, 'text'], ['rut', 'RUT / documento', 20, 'text'],
                    ['email', 'Correo', 180, 'email'], ['telefono', 'Teléfono', 30, 'tel'], ['domicilio', 'Domicilio', 220, 'text'],
                  ] as const).map(([key, label, max, type]) => <label key={key} className={field}>{label}
                    <input type={type} maxLength={max} required={key === 'nombre'} className={rentalInput}
                      value={fields[key]} onChange={(event) => edit(key, event.target.value)} />
                  </label>)}
                </div>
              </section>
              <section className="grid gap-2 border-t border-brand-line pt-3">
                <h3 className="font-bold text-brand-primaryInk">Conductores</h3>
                <DriverFields driver={fields.conductor} onChange={(value) => edit('conductor', value)} />
                {fields.conductoresAdicionales.map((driver, index) => <div key={index} className="grid gap-2 rounded-xl bg-brand-pale p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold text-brand-primaryInk">
                    <span>Conductor adicional {index + 1}</span>
                    {canEdit && <button type="button" className={button}
                      onClick={() => edit('conductoresAdicionales', fields.conductoresAdicionales.filter((_driver, i) => i !== index))}>Quitar</button>}
                  </div>
                  <DriverFields driver={driver} onChange={(value) => edit('conductoresAdicionales', fields.conductoresAdicionales.map((item, i) => i === index ? value : item))} />
                </div>)}
                {canEdit && fields.conductoresAdicionales.length < 3 && (
                  <button type="button" className={`${button} justify-self-start`}
                    onClick={() => edit('conductoresAdicionales', [...fields.conductoresAdicionales, { nombre: '', licencia: '', clase: '', vencimiento: '' }])}>
                    Agregar conductor
                  </button>
                )}
              </section>
              <section className="grid gap-2 border-t border-brand-line pt-3">
                <h3 className="font-bold text-brand-primaryInk">Entrega y garantía</h3>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className={field}>Kilometraje de salida<input type="number" min={0} max={9_999_999}
                    className={rentalInput} value={fields.kilometrajeSalida ?? ''}
                    onChange={(event) => edit('kilometrajeSalida', event.target.value === '' ? null : event.target.valueAsNumber)} /></label>
                  <label className={field}>Combustible de salida<select className={rentalInput} value={fields.combustibleSalida}
                    onChange={(event) => edit('combustibleSalida', event.target.value)}>
                    {fuelLevels.map((level) => <option key={level} value={level}>{level || 'Seleccionar nivel'}</option>)}
                  </select></label>
                  <label className={field} htmlFor="rental-contract-guarantee">Monto de la garantía
                    <CurrencyInput id="rental-contract-guarantee" className={rentalInput} value={String(fields.montoGarantia ?? '')}
                      onChange={(value) => edit('montoGarantia', value === '' ? null : Number(value.slice(0, 9)))} />
                  </label>
                  <label className={field}>Últimos cuatro dígitos de la tarjeta<input inputMode="numeric" maxLength={4}
                    autoComplete="off" className={rentalInput} value={fields.ultimosCuatro}
                    onChange={(event) => edit('ultimosCuatro', event.target.value.replace(/\D/g, '').slice(0, 4))} /></label>
                  <label className={field}>Referencia de autorización<input maxLength={40} autoComplete="off"
                    className={rentalInput} value={fields.autorizacion} onChange={(event) => edit('autorizacion', event.target.value)} /></label>
                </div>
              </section>
              <section className="grid gap-2 border-t border-brand-line pt-3">
                <label className={field}>Observaciones<textarea rows={2} maxLength={2000} className={`${rentalInput} h-auto py-2`}
                  value={fields.notas} onChange={(event) => edit('notas', event.target.value)} /></label>
                <label className={field}>Condiciones generales<textarea rows={4} maxLength={16000}
                  placeholder="Pega las condiciones generales vigentes de UNITHOR"
                  className={`${rentalInput} h-auto py-2`} value={fields.condiciones}
                  onChange={(event) => edit('condiciones', event.target.value)} /></label>
              </section>
            </fieldset>
          </>
        )}
      </div>
    </FormDialog>
    {actStage && <RentalActDialog booking={reserva} stage={actStage} readonly={!canEdit} onClose={() => setActStage(null)}
      onConfirmed={(booking) => {
        queryClient.setQueryData<RentalContractDetail>(inputKey, (current) => current && ({ ...current, reserva: booking }));
        void queryClient.invalidateQueries({ queryKey: inputKey });
      }} />}
  </>;
}

export default function RentalContractDialog({ id, tab, canEdit, onClose }: {
  id: number; tab: RentalContractTab; canEdit: boolean; onClose: () => void;
}) {
  const query = useRentalContract(id);
  if (!query.data) return (
    <FormDialog id="rental-contract-loading" title="Contrato de arriendo" code="Rent a Car" headerVariant="brand"
      submitLabel="" hideSubmit submitDisabled dirty={false} pending={false} scrollBody
      onSubmit={(event) => event.preventDefault()} onClose={onClose}>
      <div className="p-5 text-sm text-brand-primaryInk">
        {query.isError ? <div role="alert" className="flex flex-wrap items-center gap-2">
          {getApiErrorMessage(query.error, 'No se pudo cargar el contrato.')}
          <button type="button" className={button} onClick={() => { void query.refetch(); }}>Reintentar</button>
        </div> : <p role="status">Cargando contrato…</p>}
      </div>
    </FormDialog>
  );
  return <ContractWorkspace key={id} detail={query.data} initialTab={tab} canEdit={canEdit} onClose={onClose} />;
}
