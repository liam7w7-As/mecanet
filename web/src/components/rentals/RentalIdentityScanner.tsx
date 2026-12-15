import { rentalPersonNameMismatch } from '@unithor/shared';
import { useCallback, useEffect, useRef, useState } from 'react';

import { rentalInput } from './rental-style';
import { scanRentalIdentity, useRentalIdentityScan } from '../../hooks/useRentalIdentityScan';
import { getApiErrorMessage } from '../../lib/api-error';

import type { RentalContractFields, RentalIdentityDocumentType, RentalIdentityScanResult } from '@unithor/shared';

import './rental-identity-scanner.css';

type Target = 'nombre' | 'rut' | 'domicilio' | 'conductor.nombre' | 'conductor.licencia' | 'conductor.clase' | 'conductor.vencimiento';
type Review = { target: Target; label: string; value: string; selected: boolean; max: number; approvedCurrent: string };
export type RentalIdentityCapture = { file: File; tipo: RentalIdentityDocumentType };
export const rentalIdentityAttachment = ({ tipo }: RentalIdentityCapture) =>
  ({ ci: 'ci_frente', pasaporte: 'pasaporte', licencia: 'licencia_frente' } as const)[tipo];
type IdentityFields = Pick<RentalContractFields, 'nombre' | 'rut' | 'domicilio' | 'conductor'>;
interface Props {
  reservationId?: number;
  disabled: boolean;
  fields: IdentityFields;
  conductorOnly?: boolean;
  documentTypes?: readonly RentalIdentityDocumentType[];
  expectedName?: string;
  expectedDocument?: string;
  attachByDefault?: boolean;
  autoFill?: boolean;
  onApply: (fields: IdentityFields, capture?: RentalIdentityCapture, result?: RentalIdentityScanResult) => void;
  onBusyChange?: (busy: boolean) => void;
  onDirtyChange?: (dirty: boolean) => void;
}
const button = 'inline-flex min-h-10 items-center justify-center rounded-xl border border-brand-line bg-white px-3 text-xs font-semibold text-brand-primaryInk hover:bg-brand-pale disabled:opacity-50';
const accept = 'image/jpeg,image/png,image/webp';
const currentValue = (fields: IdentityFields, target: Target): string => {
  if (target.startsWith('conductor.')) return fields.conductor[target.slice(10) as keyof RentalContractFields['conductor']];
  return fields[target as 'nombre' | 'rut' | 'domicilio'];
};
const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

const documentLabels = { ci: 'Cédula de identidad', pasaporte: 'Pasaporte', licencia: 'Licencia de conducir' };
const normalizeDocument = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, '');
const fieldLabels: Record<Target, string> = {
  nombre: 'Nombre', rut: 'RUT / documento', domicilio: 'Domicilio', 'conductor.nombre': 'Conductor',
  'conductor.licencia': 'N.º de licencia', 'conductor.clase': 'Clase', 'conductor.vencimiento': 'Vencimiento',
};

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

export default function RentalIdentityScanner({ reservationId, disabled, fields, conductorOnly = false,
  documentTypes = ['ci', 'pasaporte', 'licencia'], expectedName, expectedDocument, attachByDefault = false,
  autoFill = false, onApply, onBusyChange, onDirtyChange }: Props) {
  const config = useRentalIdentityScan(reservationId);
  const [tipo, setTipo] = useState<RentalIdentityDocumentType>(documentTypes[0] ?? 'ci');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [rows, setRows] = useState<Review[]>([]);
  const [result, setResult] = useState<RentalIdentityScanResult | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [attach, setAttach] = useState(false);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const version = useRef(0);
  const working = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const busyCallback = useRef(onBusyChange);
  busyCallback.current = onBusyChange;
  const live = useRef({ fields, onApply, onDirtyChange, attach });
  live.current = { fields, onApply, onDirtyChange, attach };
  const autoRead = useRef<{ file: File; tipo: RentalIdentityDocumentType } | null>(null);
  useEffect(() => () => {
    version.current += 1;
    controller.current?.abort();
    if (working.current) busyCallback.current?.(false);
  }, [reservationId]);
  useEffect(() => {
    if (!file) { setPreview(''); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const maxMb = config.data?.maxFileSizeMb ?? 10;
  const locked = disabled || pending;
  const pick = (next?: File) => {
    if (!next || locked) return;
    if (!accept.split(',').includes(next.type.toLowerCase()) || !next.size || next.size > maxMb * 1024 * 1024) {
      setError(`Elige una imagen JPG, PNG o WebP de hasta ${maxMb} MB.`); return;
    }
    version.current += 1;
    setFile(next); setRows([]); setResult(null); setError(''); setAttach(attachByDefault);
    onDirtyChange?.(true);
  };
  const read = useCallback(async () => {
    if (!file || disabled || working.current || !config.data?.configured) return;
    if (file.size > maxMb * 1024 * 1024) { setError(`La imagen supera el máximo de ${maxMb} MB.`); return; }
    const request = ++version.current;
    working.current = true; setPending(true); busyCallback.current?.(true); setError('');
    controller.current = new AbortController();
    try {
      const data = await scanRentalIdentity(reservationId, file, tipo, controller.current.signal);
      if (request !== version.current) return;
      const current = live.current;
      const proposed = reviewRows(data, tipo, current.fields, conductorOnly);
      setResult(data); setRows(proposed);
      const name = conductorOnly ? current.fields.conductor.nombre : current.fields.nombre;
      const mismatch = rentalPersonNameMismatch(name, data.nombre ?? '') || (!conductorOnly && data.rut
        && current.fields.rut.trim() && normalizeDocument(current.fields.rut) !== normalizeDocument(data.rut))
        || (tipo === 'licencia' && data.licencia && current.fields.conductor.licencia.trim()
          && normalizeDocument(current.fields.conductor.licencia) !== normalizeDocument(data.licencia));
      const selected = proposed.filter((row) => row.selected && row.value.length <= row.max);
      if (autoFill && !mismatch && (selected.length || current.attach && proposed.length)) {
        const next = { ...current.fields, conductor: { ...current.fields.conductor } };
        for (const row of selected) {
          if (row.target.startsWith('conductor.')) next.conductor[row.target.slice(10) as keyof RentalContractFields['conductor']] = row.value;
          else next[row.target as 'nombre' | 'rut' | 'domicilio'] = row.value;
        }
        current.onApply(next, current.attach ? { file, tipo } : undefined, data);
        current.onDirtyChange?.(false);
      }
    } catch (cause) {
      if (request === version.current) setError(getApiErrorMessage(cause, 'No se pudo leer la imagen. Conservamos el archivo y los datos para reintentar.'));
    } finally {
      if (request === version.current) {
        working.current = false; setPending(false); busyCallback.current?.(false);
      }
    }
  }, [file, disabled, config.data?.configured, maxMb, reservationId, tipo, conductorOnly, autoFill]);
  useEffect(() => {
    if (!autoFill || !file || !config.data?.configured || disabled || working.current
      || autoRead.current?.file === file && autoRead.current.tipo === tipo) return;
    autoRead.current = { file, tipo };
    void read();
  }, [autoFill, file, config.data?.configured, disabled, tipo, read]);
  const canApply = rows.length > 0 && (attach || rows.some((row) => row.selected && row.value.trim()));
  const apply = () => {
    if (locked || !canApply) return;
    if (rows.some((row) => row.selected && currentValue(fields, row.target).trim() && currentValue(fields, row.target) !== row.value && row.approvedCurrent !== currentValue(fields, row.target))) {
      setRows((items) => items.map((row) => currentValue(fields, row.target) !== row.approvedCurrent ? { ...row, selected: false } : row));
      setError('Hay valores actuales que cambiaron. Revisa la comparación y selecciona expresamente los reemplazos.'); return;
    }
    const next = { ...fields, conductor: { ...fields.conductor } };
    for (const row of rows.filter((row) => row.selected && row.value.trim())) {
      if (row.target === 'conductor.vencimiento' && !validDate(row.value)) {
        setError('Revisa la fecha de vencimiento: usa una fecha válida.'); return;
      }
      if (row.value.trim().length > row.max) { setError(`Revisa ${row.label}: máximo ${row.max} caracteres.`); return; }
      if (row.target.startsWith('conductor.')) next.conductor[row.target.slice(10) as keyof RentalContractFields['conductor']] = row.value.trim();
      else next[row.target as 'nombre' | 'rut' | 'domicilio'] = row.value.trim();
    }
    const reviewed = result && rows.some((row) => row.target === 'nombre' && row.selected && row.value.trim())
      ? { ...result, nombre: next.nombre } : result;
    onApply(next, attach && file ? { file, tipo } : undefined, reviewed ?? undefined);
    onDirtyChange?.(false);
    setError('');
    setRows((current) => current.map((row) => ({ ...row, selected: false })));
  };
  return <section aria-label="Escanear documento de identidad" className="rental-identity-scanner text-sm text-brand-primaryInk">
    <div className="rental-identity-heading"><h3 className="font-bold">Leer documento con IA</h3><span>Máx. {maxMb} MB</span></div>
    {config.isLoading && <p role="status">Cargando…</p>}
    {config.data?.configured === false && <p role="status">IA no disponible. Completa los datos manualmente.</p>}
    {config.isError && <p role="alert">No se pudo consultar la IA. <button type="button" className={button} disabled={locked} onClick={() => { void config.refetch(); }}>Reintentar</button></p>}
    <fieldset disabled={locked} className="rental-identity-fields">
      <div className="rental-identity-toolbar">
        <select aria-label="Tipo de documento" className={rentalInput} value={tipo} onChange={(event) => {
          if (locked) return;
          version.current += 1; setTipo(event.target.value as RentalIdentityDocumentType); setRows([]); setResult(null); setError('');
        }}>{documentTypes.map((type) => <option key={type} value={type}>{documentLabels[type]}</option>)}</select>
        <button type="button" className={button} onClick={() => camera.current?.click()}>Cámara</button>
        <button type="button" className={button} onClick={() => gallery.current?.click()}>Galería</button>
        <input ref={camera} type="file" aria-label="Capturar documento con cámara" style={{ display: 'none' }} accept={accept} capture="environment" onChange={(event) => { pick(event.target.files?.[0]); event.target.value = ''; }} />
        <input ref={gallery} type="file" aria-label="Elegir documento de galería" style={{ display: 'none' }} accept={accept} onChange={(event) => { pick(event.target.files?.[0]); event.target.value = ''; }} />
      </div>
      {file && <div className="rental-identity-layout">
        <div className="rental-identity-photo">
          {preview && <img src={preview} alt="Vista previa del documento" />}
          <span className="rental-identity-filename" title={file.name}>{file.name}</span>
          <div className="rental-identity-photo-actions">
            <button type="button" className={button} disabled={!config.data?.configured} onClick={() => { void read(); }}>Leer con IA</button>
            <button type="button" className={button} aria-label="Descartar lectura" onClick={() => {
              version.current += 1; setFile(null); setRows([]); setResult(null); setError(''); setAttach(false); autoRead.current = null; onDirtyChange?.(false);
            }}>Descartar</button>
          </div>
        </div>
        <div className="rental-identity-review" role="group" aria-label={result ? 'Datos detectados' : 'Lectura del documento'} aria-busy={pending}>
          {pending && <p role="status">Leyendo documento…</p>}
          {result && <>
            {result.advertencias.map((warning, i) => <p key={i} className="rental-identity-warning">{warning}</p>)}
            {result.documento !== tipo && <p role="alert">El documento no coincide con el tipo seleccionado.</p>}
            {result.nombre && rentalPersonNameMismatch(
              tipo === 'licencia' ? fields.conductor.nombre : expectedName ?? fields.nombre, result.nombre,
            ) && <p role="alert" className="rental-identity-warning">El nombre leído no coincide con el registrado.</p>}
            {tipo !== 'licencia' && expectedDocument && result.rut
              && normalizeDocument(expectedDocument) !== normalizeDocument(result.rut)
              && <p role="alert" className="rental-identity-warning">El documento leído no coincide con el de la reserva.</p>}
            {tipo === 'licencia' && fields.conductor.licencia && result.licencia
              && normalizeDocument(fields.conductor.licencia) !== normalizeDocument(result.licencia)
              && <p role="alert" className="rental-identity-warning">La licencia leída no coincide con la registrada.</p>}
            {!rows.length && <p role="status">No hay datos legibles. Puedes completarlos manualmente.</p>}
            <div className="rental-identity-values">
              {rows.map((row, index) => {
                const current = currentValue(fields, row.target);
                const different = Boolean(current.trim() && current !== row.value);
                return <div key={row.target} className="rental-identity-value" data-wide={row.target === 'nombre' || row.target === 'conductor.nombre' || row.target === 'domicilio'}>
                  <label className="rental-identity-label"><input type="checkbox" checked={row.selected}
                    aria-label={`${different ? 'Reemplazar' : 'Aplicar'} ${row.label}`}
                    onChange={(event) => setRows((items) => items.map((item, i) => i === index ? { ...item, selected: event.target.checked, approvedCurrent: current } : item))} />{fieldLabels[row.target]}</label>
                  <input className={rentalInput} aria-label={`${fieldLabels[row.target]} detectado`}
                    type={row.target === 'conductor.vencimiento' ? 'date' : 'text'} maxLength={row.max} value={row.value}
                    onChange={(event) => setRows((items) => items.map((item, i) => i === index ? { ...item, value: event.target.value } : item))} />
                  {different && <p className="rental-identity-current">Registrado: {current}</p>}
                </div>;
              })}
            </div>
            {rows.length > 0 && <div className="rental-identity-apply">
              <label className="rental-identity-label"><input type="checkbox" checked={attach} aria-label="Adjuntar foto" onChange={(event) => setAttach(event.target.checked)} />Adjuntar foto</label>
              <button type="button" className={`${button} rental-identity-apply-button`} aria-label="Aplicar datos seleccionados" disabled={!canApply} onClick={apply}>Aplicar</button>
            </div>}
          </>}
        </div>
      </div>}
    </fieldset>
    {error && <p role="alert" className="text-red-800">{error}</p>}
  </section>;
}
