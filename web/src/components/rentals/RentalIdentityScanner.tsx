import { RENTAL_DOCUMENT_LABELS, rentalPersonNameMismatch } from '@unithor/shared';
import { Camera, ChevronDown, ChevronUp, ImagePlus, LoaderCircle, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';

import { rentalInput } from './rental-style';
import { scanRentalIdentity, useRentalIdentityScan } from '../../hooks/useRentalIdentityScan';
import { getApiErrorMessage } from '../../lib/api-error';
import { INSPECTION_PHOTO_ACCEPT as accept } from '../../lib/inspection-photos';

import type { RentalContractFields, RentalDocumentType, RentalIdentityDocumentType, RentalIdentityScanResult } from '@unithor/shared';

import './rental-identity-scanner.css';

type Target = 'nombre' | 'rut' | 'domicilio' | 'conductor.nombre' | 'conductor.licencia' | 'conductor.clase' | 'conductor.vencimiento';
type Review = {
  target: Target; label: string; value: string; selected: boolean; max: number;
  approvedCurrent: string; appliedValue?: string;
};
const identityTypes = {
  ci_frente: 'ci', ci_reverso: 'ci', licencia_frente: 'licencia', licencia_reverso: 'licencia', pasaporte: 'pasaporte',
  licencia_extra_1: 'licencia', licencia_extra_2: 'licencia', licencia_extra_3: 'licencia',
} as const satisfies Partial<Record<RentalDocumentType, RentalIdentityDocumentType>>;
export type RentalIdentityCapture = { file: File; tipo: RentalIdentityDocumentType; attachmentType?: keyof typeof identityTypes };
const identityAccept = `${accept},application/pdf`;
const isIdentityFile = (file: File) => file.size > 0 && identityAccept.split(',').includes(file.type.toLowerCase());

export function rentalIdentityCaptureForDocument(type: RentalDocumentType, file: File): RentalIdentityCapture | undefined {
  if (!Object.hasOwn(identityTypes, type) || !isIdentityFile(file)) return;
  const attachmentType = type as keyof typeof identityTypes;
  return { file, tipo: identityTypes[attachmentType], attachmentType };
}

export function rentalIdentityAttachment({ tipo, attachmentType }: RentalIdentityCapture) {
  if (attachmentType && identityTypes[attachmentType] === tipo) return attachmentType;
  return ({ ci: 'ci_frente', pasaporte: 'pasaporte', licencia: 'licencia_frente' } as const)[tipo];
}
type IdentityFields = Pick<RentalContractFields, 'nombre' | 'rut' | 'domicilio' | 'conductor'>;
interface Props {
  reservationId?: number;
  inline?: boolean;
  licenseLabel?: string;
  attachments?: Partial<Record<RentalDocumentType, File>>;
  licenseSlot?: RentalDocumentType;
  onRemove?: (capture: RentalIdentityCapture) => void;
  disabled: boolean;
  fields: IdentityFields;
  conductorOnly?: boolean;
  documentTypes?: readonly RentalIdentityDocumentType[];
  expectedName?: string;
  expectedDocument?: string;
  attachByDefault?: boolean;
  autoFill?: boolean;
  incomingCapture?: RentalIdentityCapture;
  onApply: (fields: IdentityFields, capture?: RentalIdentityCapture, result?: RentalIdentityScanResult) => void;
  onBusyChange?: (busy: boolean) => void;
  onDirtyChange?: (dirty: boolean) => void;
}
const button = 'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-brand-line bg-white px-3 text-xs font-semibold text-brand-primaryInk hover:bg-brand-pale disabled:opacity-50';
const defaultTypes = ['ci', 'pasaporte', 'licencia'] as const;
type Selection = { capture: RentalIdentityCapture; fromDocuments: boolean; source?: RentalIdentityCapture };
// El diálogo desmonta Documentos al cambiar de pestaña. Solo la misma captura
// puede recuperar su lectura, sin persistirla ni aplicarla otra vez al contrato.
const incomingReadings = new WeakMap<RentalIdentityCapture, {
  reservationId?: number; capture: RentalIdentityCapture; result: RentalIdentityScanResult; appliedCount?: number;
}>();
const currentValue = (fields: IdentityFields, target: Target): string => {
  if (target.startsWith('conductor.')) return fields.conductor[target.slice(10) as keyof RentalContractFields['conductor']];
  return fields[target as 'nombre' | 'rut' | 'domicilio'];
};
const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

const documentLabels = { ci: 'Cédula de identidad', pasaporte: 'Pasaporte', licencia: 'Licencia de conducir' };
const normalizeDocument = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, '');
const documentMismatch = (current: string, value: string) =>
  Boolean(current.trim() && value.trim() && normalizeDocument(current) !== normalizeDocument(value));
const fieldLabels: Record<Target, string> = {
  nombre: 'Nombre', rut: 'RUT / documento', domicilio: 'Domicilio', 'conductor.nombre': 'Conductor',
  'conductor.licencia': 'N.º de licencia', 'conductor.clase': 'Clase', 'conductor.vencimiento': 'Vencimiento',
};

function differentValue(target: Target, current: string, value: string) {
  if (!current.trim()) return false;
  if (!value.trim()) return true;
  if (target === 'nombre' || target === 'conductor.nombre') return rentalPersonNameMismatch(current, value);
  if (target === 'rut' || target === 'conductor.licencia') return documentMismatch(current, value);
  return current.trim().toUpperCase() !== value.trim().toUpperCase();
}

function identityIssues(result: RentalIdentityScanResult, fields: IdentityFields, conductorOnly: boolean,
  expectedName?: string, expectedDocument?: string) {
  const issues: string[] = [];
  const driver = conductorOnly || result.documento === 'licencia';
  const name = result.nombre ?? '';
  if (rentalPersonNameMismatch(driver ? fields.conductor.nombre : fields.nombre, name)
    || (!driver || conductorOnly) && rentalPersonNameMismatch(expectedName ?? '', name)) {
    issues.push('El nombre leído no coincide con el registrado.');
  }
  if (!driver && documentMismatch(expectedDocument ?? '', result.rut ?? '')) {
    issues.push('El documento leído no coincide con el de la reserva.');
  } else if (!driver && documentMismatch(fields.rut, result.rut ?? '')) {
    issues.push('El documento leído no coincide con el registrado.');
  }
  if (result.documento === 'licencia' && documentMismatch(fields.conductor.licencia, result.licencia ?? '')) {
    issues.push('La licencia leída no coincide con la registrada.');
  }
  return issues;
}

function applyRows(fields: IdentityFields, selected: Review[]): IdentityFields {
  const next = { ...fields, conductor: { ...fields.conductor } };
  for (const { target, value } of selected) {
    if (target.startsWith('conductor.')) next.conductor[target.slice(10) as keyof IdentityFields['conductor']] = value.trim();
    else next[target as 'nombre' | 'rut' | 'domicilio'] = value.trim();
  }
  return next;
}

function reviewedResult(result: RentalIdentityScanResult, selected: Review[]) {
  const reviewed = { ...result };
  for (const { target, value } of selected) {
    if (target === 'conductor.nombre' && result.documento !== 'licencia') continue;
    const key = target.replace('conductor.', '') as keyof Omit<RentalIdentityScanResult, 'documento' | 'advertencias'>;
    reviewed[key] = value.trim();
  }
  return reviewed;
}

function reviewRows(result: RentalIdentityScanResult, tipo: RentalIdentityDocumentType, fields: IdentityFields, conductorOnly: boolean): Review[] {
  if (result.documento !== tipo) return [];
  const rows: Review[] = [];
  const add = (target: Target, label: string, value: string | null, max: number, explicit = false) => {
    if (conductorOnly && !target.startsWith('conductor.')) return;
    if (!value?.trim() || (target === 'conductor.vencimiento' && !validDate(value))) return;
    rows.push({ target, label, value: value.trim(), max, selected: !explicit && !currentValue(fields, target).trim(), approvedCurrent: currentValue(fields, target) });
  };
  if (tipo !== 'licencia') {
    add('nombre', 'Nombre del arrendatario', result.nombre, 180);
    add('rut', 'RUT / documento', result.rut, 20);
    add('domicilio', 'Domicilio', result.domicilio, 220);
    if (!fields.conductor.nombre.trim()) add('conductor.nombre', 'Nombre del conductor', result.nombre, 180);
  } else {
    add('conductor.nombre', 'Nombre del conductor', result.nombre, 180);
    add('conductor.licencia', 'N.º de licencia', result.licencia, 40);
    add('conductor.clase', 'Clase de licencia', result.clase, 24);
    add('conductor.vencimiento', 'Vencimiento de licencia', result.vencimiento, 10);
    add('rut', 'RUT del arrendatario (confirma que corresponde)', result.rut, 20, true);
    add('domicilio', 'Domicilio del arrendatario (confirma que corresponde)', result.domicilio, 220, true);
  }
  return rows;
}

export default function RentalIdentityScanner(props: Props) {
  return <IdentityReader key={props.reservationId} {...props} />;
}

function IdentityReader({ reservationId, disabled, fields, inline, licenseLabel, attachments, licenseSlot, onRemove, conductorOnly = false,
  documentTypes = defaultTypes, expectedName, expectedDocument, attachByDefault = false,
  autoFill = false, incomingCapture, onApply, onBusyChange, onDirtyChange }: Props) {
  const config = useRentalIdentityScan(reservationId);
  const configured = config.data?.configured;
  const maxMb = config.data?.maxFileSizeMb ?? 10;
  const [tipo, setTipo] = useState<RentalIdentityDocumentType>(documentTypes[0] ?? 'ci');
  const [selection, setSelection] = useState<Selection>();
  const capture = selection?.capture;
  const file = capture?.file;
  const isPdf = file?.type === 'application/pdf';
  const slot = licenseSlot ?? (capture ? rentalIdentityAttachment(capture) : tipo === 'pasaporte' ? 'pasaporte' : 'ci_frente');
  const staged = attachments?.[slot];
  const previewFile = file ?? staged;
  const [preview, setPreview] = useState('');
  const [rows, setRows] = useState<Review[]>([]);
  const [result, setResult] = useState<RentalIdentityScanResult>();
  const [appliedCount, setAppliedCount] = useState<number>();
  const [attached, setAttached] = useState(false);
  const completed = appliedCount !== undefined;
  const [expanded, setExpanded] = useState(false);
  const [changing, setChanging] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [attach, setAttach] = useState(false);
  const reviewId = useId();
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const active = useRef<AbortController>();
  const handled = useRef<Selection>();
  const latest = { fields, expectedName, expectedDocument, onApply, onDirtyChange, onBusyChange, attach, attachByDefault, selection, incomingCapture };
  const live = useRef(latest);
  live.current = latest;
  const locked = disabled || pending;
  const automatic = autoFill || Boolean(selection?.fromDocuments);

  const cancelRequest = useCallback(() => {
    if (!active.current) return;
    active.current.abort();
    active.current = undefined;
    live.current.onBusyChange?.(false);
  }, []);
  useEffect(() => () => {
    cancelRequest();
    if (live.current.selection) live.current.onDirtyChange?.(false);
  }, [cancelRequest]);
  useEffect(() => {
    if (!previewFile || typeof URL.createObjectURL !== 'function') {
      setPreview(''); return;
    }
    const url = URL.createObjectURL(previewFile);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [previewFile]);

  const choose = useCallback((next?: RentalIdentityCapture, fromDocuments = false) => {
    cancelRequest();
    handled.current = undefined;
    const incoming = live.current.incomingCapture;
    const source = fromDocuments || (next?.attachmentType && next.attachmentType === incoming?.attachmentType) ? incoming : undefined;
    setSelection(next && { capture: next, fromDocuments, source });
    if (next) setTipo(next.tipo);
    setRows([]); setResult(undefined); setAppliedCount(undefined); setAttached(fromDocuments);
    setChanging(false); setExpanded(false); setPending(false); setError('');
    setAttach(Boolean(next && !fromDocuments && live.current.attachByDefault));
    live.current.onDirtyChange?.(Boolean(next));
  }, [cancelRequest]);

  // A replacement or removal in Documentos invalidates the previous inline review.
  useEffect(() => {
    if (inline && attachments && attached && completed && file !== staged) choose();
  }, [inline, attachments, attached, completed, file, staged, choose]);

  // Documentos ya conserva la foto. La misma selección puede llegar en un objeto nuevo en cada render.
  const incomingFile = incomingCapture?.file;
  const incomingType = incomingCapture?.tipo;
  const attachmentType = incomingCapture?.attachmentType;
  const allowed = incomingType && documentTypes.includes(incomingType);
  useEffect(() => {
    if (!incomingFile || !incomingType || !allowed || !isIdentityFile(incomingFile)
      || (attachmentType && identityTypes[attachmentType] !== incomingType)) {
      if (live.current.selection?.source) choose();
      return;
    }
    const incoming = live.current.incomingCapture;
    if (!incoming) return;
    const previous = incomingReadings.get(incoming);
    if (previous && previous.reservationId === reservationId) {
      choose(previous.capture, true);
      const proposed = reviewRows(previous.result, incoming.tipo, live.current.fields, conductorOnly);
      setResult(previous.result);
      setRows(proposed.map((row) => ({ ...row, selected: false })));
      setAppliedCount(previous.appliedCount);
      setExpanded(previous.appliedCount === undefined);
      live.current.onDirtyChange?.(previous.appliedCount === undefined);
    } else choose(incoming, true);
  }, [incomingFile, incomingType, attachmentType, allowed, choose, conductorOnly, reservationId]);
  useEffect(() => {
    if (selection?.source && attached && result) {
      incomingReadings.set(selection.source, { reservationId, capture: selection.capture, result, appliedCount });
    }
  }, [selection, attached, reservationId, result, appliedCount]);

  const pick = (next?: File) => {
    if (!next || locked) return;
    if (!isIdentityFile(next) || next.size > maxMb * 1024 * 1024) {
      setError(`Elige un PDF, JPG, PNG o WebP de hasta ${maxMb} MB.`); return;
    }
    const side = capture?.tipo === tipo && capture.attachmentType;
    choose(side ? { file: next, tipo, attachmentType: side } : { file: next, tipo });
  };
  const complete = useCallback((items: Review[], next: IdentityFields, count: number) => {
    setRows(items.map((row) => ({
      ...row, selected: false, appliedValue: row.selected && row.value.trim() ? row.value.trim() : row.appliedValue,
      approvedCurrent: currentValue(next, row.target),
    })));
    setAppliedCount(count);
    if (live.current.attach) setAttached(true);
    setExpanded(false); setChanging(false); setAttach(false); setError('');
    live.current.onDirtyChange?.(false);
  }, []);

  const attachOnly = useCallback(() => {
    if (!selection || disabled || active.current) return;
    handled.current = selection;
    const current = live.current;
    if (!selection.fromDocuments) current.onApply(current.fields, selection.capture);
    setAttached(true);
    complete([], current.fields, 0);
  }, [selection, disabled, complete]);

  const read = useCallback(async () => {
    if (!capture || disabled || active.current || !configured) return;
    const request = new AbortController();
    active.current = request;
    setPending(true); live.current.onBusyChange?.(true); setError(''); setChanging(false);
    try {
      const data = await scanRentalIdentity(reservationId, capture.file, capture.tipo, request.signal);
      if (request.signal.aborted) return;
      const current = live.current;
      const proposed = reviewRows(data, capture.tipo, current.fields, conductorOnly);
      const issues = identityIssues(data, current.fields, conductorOnly, current.expectedName, current.expectedDocument);
      setResult(data);
      const conflict = inline && proposed.some((row) => row.target.startsWith('conductor.') && differentValue(row.target, currentValue(current.fields, row.target), row.value));
      if (autoFill && data.documento === capture.tipo && proposed.length && !conflict && !issues.length && proposed.every((row) => row.value.length <= row.max)) {
        const selected = proposed.filter((row) => row.selected);
        const next = applyRows(current.fields, selected);
        if (selected.length || current.attach) current.onApply(next, current.attach ? capture : undefined, data);
        complete(proposed, next, selected.length);
      } else {
        setAppliedCount(undefined);
        setRows(issues.length ? proposed.map((row) => ({ ...row, selected: false })) : proposed);
        setExpanded(true);
        current.onDirtyChange?.(true);
      }
    } catch (cause) {
      if (!request.signal.aborted) setError(getApiErrorMessage(cause, 'No se pudo leer el documento. Puedes reintentar con el mismo archivo.'));
    } finally {
      if (!request.signal.aborted) {
        active.current = undefined; setPending(false); live.current.onBusyChange?.(false);
      }
    }
  }, [capture, disabled, configured, reservationId, conductorOnly, autoFill, complete]);

  const tooLarge = file && file.size > maxMb * 1024 * 1024;
  useEffect(() => {
    if (!selection || result || !automatic || disabled || tooLarge || handled.current === selection || configured === undefined) return;
    handled.current = selection;
    if (configured) void read();
    else if (attach || selection.fromDocuments) attachOnly();
  }, [selection, result, automatic, disabled, tooLarge, configured, read, attach, attachOnly]);

  const issues = result && result.documento === capture?.tipo
    ? identityIssues(result, fields, conductorOnly, expectedName, expectedDocument) : [];
  const selected = rows.filter((row) => row.selected && row.value.trim());
  const canApply = result?.documento === capture?.tipo && (selected.length > 0 || (attach && !issues.length));
  const apply = () => {
    if (locked || !capture || !result || !canApply) return;
    const stale = (row: Review) => {
      const current = currentValue(fields, row.target);
      return current.trim() && current !== row.value.trim() && row.approvedCurrent !== current;
    };
    if (selected.some(stale)) {
      setRows((items) => items.map((row) => stale(row) ? { ...row, selected: false } : row));
      setError('Hay valores actuales que cambiaron. Revisa la comparación y selecciona expresamente los reemplazos.'); return;
    }
    for (const row of selected) {
      if (row.target === 'conductor.vencimiento' && !validDate(row.value)) {
        setError('Revisa la fecha de vencimiento.'); return;
      }
      if (row.value.trim().length > row.max) { setError(`Revisa ${row.label}. Máximo ${row.max} caracteres.`); return; }
    }
    const next = applyRows(fields, selected);
    const reviewed = reviewedResult(result, selected);
    onApply(next, attach ? capture : undefined, reviewed);
    setResult(reviewed);
    complete(rows, next, selected.length);
  };

  const update = (target: Target, changes: Partial<Review>) => {
    setRows((items) => items.map((row) => row.target === target ? { ...row, ...changes } : row));
    setError(''); onDirtyChange?.(true);
  };
  const differences = rows.filter((row) => differentValue(row.target, currentValue(fields, row.target), row.value)).length;
  const compact = automatic && Boolean(capture);
  const showReview = !compact || expanded || (!completed && !pending && !config.isLoading);
  const showPicker = !compact || changing;
  const label = capture?.attachmentType ? RENTAL_DOCUMENT_LABELS[capture.attachmentType] : documentLabels[capture?.tipo ?? tipo];
  return <section aria-label={licenseLabel ?? 'Escanear documento de identidad'} className="rental-identity-scanner text-sm text-brand-primaryInk" data-inline={inline || undefined}>
    <fieldset disabled={locked} className="rental-identity-fields">
      {compact && <div className="rental-identity-toolbar">
        {inline && preview && !expanded && <a href={preview} target="_blank" rel="noopener noreferrer" aria-label={`Ampliar ${label}`}>
          {isPdf ? 'Ver PDF' : <img className="h-12 w-20 rounded-lg object-contain" alt={label} src={preview} />}
        </a>}
        <div className="rental-identity-summary" role="status">
          <strong>{label}</strong>
          {pending ? <span><LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />Leyendo documento…</span>
            : completed && <span>
              {appliedCount ? `${appliedCount} ${appliedCount === 1 ? 'campo aplicado' : 'campos aplicados'}`
                : result ? 'Sin cambios' : isPdf ? 'PDF seleccionado' : 'Foto seleccionada'}
              {attached && result && (isPdf ? ' · PDF seleccionado' : ' · Foto seleccionada')}
              {differences > 0 && ` · ${differences} ${differences === 1 ? 'diferencia' : 'diferencias'}`}
              {Boolean(result?.advertencias.length) && ' · Ver avisos'}
            </span>}
        </div>
        {completed && result && <button type="button" className={button} aria-expanded={expanded} aria-controls={expanded ? reviewId : undefined}
          onClick={() => { setExpanded(!expanded); setChanging(false); }}>
          {expanded ? 'Cerrar revisión' : 'Revisar'}
          {expanded ? <ChevronUp className="h-4 w-4" aria-hidden="true" /> : <ChevronDown className="h-4 w-4" aria-hidden="true" />}
        </button>}
        <button type="button" className={button} aria-expanded={changing} onClick={() => {
          if (capture) setTipo(capture.tipo);
          setChanging(!changing);
        }}>
          {changing ? 'Cancelar cambio' : 'Cambiar'}
        </button>
        {inline && completed && capture && onRemove && <button type="button" className={button}
          onClick={() => { if (attached) onRemove(capture); choose(); }}>Quitar</button>}
        {configured && !tooLarge && (!inline || !completed || expanded) && <button type="button" className={button} onClick={() => void read()}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" /> Reintentar
        </button>}
      </div>}
      {showPicker && <div className="rental-identity-toolbar">
        {inline && !file && staged && preview && <a href={preview} target="_blank" rel="noopener noreferrer" aria-label={`Ampliar ${label}`}>
          {staged.type === 'application/pdf' ? 'Ver PDF' : <img className="h-12 w-20 rounded-lg object-contain" alt={label} src={preview} />}
        </a>}
        {!inline && !compact && <h3 className="font-bold">Leer documento con IA</h3>}
        {documentTypes.length > 1 ? <select aria-label="Tipo de documento" className={rentalInput} value={tipo}
          onChange={(event) => {
            if (locked) return;
            const type = event.target.value as RentalIdentityDocumentType;
            setTipo(type);
            if (!compact && file) choose({ file, tipo: type });
          }}>{documentTypes.map((type) => <option key={type} value={type}>{documentLabels[type]}</option>)}</select>
          : <span>{documentLabels[tipo]}</span>}
        <button type="button" className={button} onClick={() => camera.current?.click()}>
          <Camera className="h-4 w-4" aria-hidden="true" /> {inline ? 'Tomar foto' : 'Cámara'}
        </button>
        <button type="button" className={button} onClick={() => gallery.current?.click()}>
          <ImagePlus className="h-4 w-4" aria-hidden="true" /> {inline ? 'Elegir imagen' : 'Galería o PDF'}
        </button>
        {inline && !file && staged && onRemove && <button type="button" className={button} onClick={() => onRemove({ file: staged, tipo })}>Quitar</button>}
        {!inline && <span className="rental-identity-limit">Máx. {maxMb} MB</span>}
      </div>}
      <input ref={camera} type="file" aria-label={licenseLabel ? `Cámara · ${licenseLabel}` : 'Capturar documento con cámara'} hidden accept={accept} capture="environment"
        onChange={(event) => { pick(event.target.files?.[0]); event.target.value = ''; }} />
      <input ref={gallery} type="file" aria-label={licenseLabel ? `Archivo · ${licenseLabel}` : 'Elegir documento de galería'} hidden accept={identityAccept}
        onChange={(event) => { pick(event.target.files?.[0]); event.target.value = ''; }} />
      {showReview && file && <div className="rental-identity-layout" id={reviewId}>
        <div className="rental-identity-photo">
          {preview && (isPdf ? <a href={preview} target="_blank" rel="noopener noreferrer" className={button}>Ver PDF</a>
            : <img src={preview} alt="Vista previa del documento" />)}
          {file !== incomingFile && <span className="rental-identity-filename" title={file.name}>{file.name}</span>}
          <div className="rental-identity-photo-actions">
            {!compact && <button type="button" className={button} disabled={!configured || tooLarge} onClick={() => void read()}>Leer con IA</button>}
            {!attached && !tooLarge && !result && (configured === false || config.isError || error) &&
              <button type="button" className={button} onClick={attachOnly}>Adjuntar sin leer</button>}
            {(!issues.length || !rows.length) && <button type="button" className={button} onClick={() => choose()}>Descartar lectura</button>}
          </div>
        </div>
        <div className="rental-identity-review" role="group" aria-label={result ? 'Datos detectados' : 'Lectura del documento'} aria-busy={pending}>
          {!compact && pending && <p role="status">Leyendo documento…</p>}
          {result && <>
            {result.documento !== capture?.tipo ? <p role="alert">El documento no coincide con el tipo seleccionado.</p>
              : !rows.length && <p role="status">No hay datos legibles. Puedes completarlos manualmente.</p>}
            {issues.length > 0 && <p role="alert" className="rental-identity-warning">{issues.join(' ')} Selecciona los datos que quieres aplicar.</p>}
            {result.advertencias.map((warning, i) => <p key={i} className="rental-identity-warning">{warning}</p>)}
            <div className="rental-identity-values">
              {rows.map((row) => {
                const current = currentValue(fields, row.target);
                const different = differentValue(row.target, current, row.value);
                const expected = row.target === 'nombre' ? expectedName : row.target === 'rut' && result.documento !== 'licencia' ? expectedDocument : undefined;
                const explicit = result.documento === 'licencia' && !row.target.startsWith('conductor.');
                return <div key={row.target} className="rental-identity-value" data-wide={row.target === 'nombre' || row.target === 'conductor.nombre' || row.target === 'domicilio'}>
                  <label className="rental-identity-label"><input type="checkbox" checked={row.selected}
                    aria-label={`${different ? 'Reemplazar' : 'Aplicar'} ${row.label}`}
                    onChange={(event) => update(row.target, { selected: event.target.checked, approvedCurrent: current })} />
                    {different && 'Reemplazar '}{fieldLabels[row.target]}{explicit && ' del arrendatario'}
                  </label>
                  <input className={rentalInput} aria-label={`${fieldLabels[row.target]} detectado`}
                    type={row.target === 'conductor.vencimiento' ? 'date' : 'text'} maxLength={row.max} value={row.value}
                    onChange={(event) => update(row.target, {
                      value: event.target.value,
                      selected: row.selected || (!explicit && (!current.trim() || row.appliedValue === current)),
                    })} />
                  {different && <p className="rental-identity-current">Registrado: {current}</p>}
                  {expected && expected !== current && differentValue(row.target, expected, row.value)
                    && <p className="rental-identity-current">Reserva: {expected}</p>}
                </div>;
              })}
            </div>
            {rows.length > 0 && <div className="rental-identity-apply">
              {!attached && <label className="rental-identity-label">
                <input type="checkbox" checked={attach} aria-label={isPdf ? 'Adjuntar PDF' : 'Adjuntar foto'}
                  onChange={(event) => { setAttach(event.target.checked); onDirtyChange?.(true); }} />{isPdf ? 'Adjuntar PDF' : 'Adjuntar foto'}
              </label>}
              {issues.length > 0 && <button type="button" className={button} onClick={() => choose()}>Conservar datos actuales</button>}
              <button type="button" className={`${button} rental-identity-apply-button`} aria-label="Aplicar datos seleccionados" disabled={!canApply} onClick={apply}>Aplicar</button>
            </div>}
          </>}
        </div>
      </div>}
    </fieldset>
    {(!inline || file) && config.isLoading && <p role="status">Cargando lector…</p>}
    {(!inline || file) && configured === false && <p role="status">IA no disponible. Puedes adjuntar la foto y completar los datos manualmente.</p>}
    {(!inline || file) && config.isError && <p role="alert">No se pudo consultar la IA. <button type="button" className={button} disabled={locked}
      onClick={() => void config.refetch()}>Reintentar</button></p>}
    {tooLarge && <p role="alert">El archivo supera el máximo de {maxMb} MB.</p>}
    {error && <p role="alert" className="text-red-800">{error}</p>}
  </section>;
}
