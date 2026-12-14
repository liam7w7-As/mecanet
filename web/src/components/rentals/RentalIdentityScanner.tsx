import { rentalPersonNameMismatch } from '@unithor/shared';
import { useEffect, useRef, useState } from 'react';

import { rentalInput } from './rental-style';
import { scanRentalIdentity, useRentalIdentityScan } from '../../hooks/useRentalIdentityScan';
import { getApiErrorMessage } from '../../lib/api-error';

import type { RentalContractFields, RentalIdentityDocumentType, RentalIdentityScanResult } from '@unithor/shared';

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
  onApply, onBusyChange, onDirtyChange }: Props) {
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
  const read = async () => {
    if (!file || locked || working.current || !config.data?.configured) return;
    if (file.size > maxMb * 1024 * 1024) { setError(`La imagen supera el máximo de ${maxMb} MB.`); return; }
    const request = ++version.current;
    working.current = true; setPending(true); onBusyChange?.(true); setError('');
    controller.current = new AbortController();
    try {
      const data = await scanRentalIdentity(reservationId, file, tipo, controller.current.signal);
      if (request !== version.current) return;
      setResult(data); setRows(reviewRows(data, tipo, fields, conductorOnly));
    } catch (cause) {
      if (request === version.current) setError(getApiErrorMessage(cause, 'No se pudo leer la imagen. Conservamos el archivo y los datos para reintentar.'));
    } finally {
      if (request === version.current) {
        working.current = false; setPending(false); onBusyChange?.(false);
      }
    }
  };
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
  return <section aria-label="Escanear documento de identidad" className="grid min-w-0 gap-3 rounded-2xl border border-brand-line bg-brand-pale p-4 text-sm text-brand-primaryInk">
    <h3 className="font-bold">Leer documento con IA</h3>
    <p>Revisa los datos legibles y selecciona cuáles aplicar al borrador. Guardar el contrato es un paso posterior.</p>
    {config.isLoading && <p role="status">Consultando disponibilidad del scanner…</p>}
    {config.data?.configured === false && <p role="status">Falta configurar la variable de entorno del servicio de IA. Puedes completar el formulario manualmente.</p>}
    {config.isError && <p role="alert">No se pudo consultar el scanner. Puedes continuar manualmente. <button type="button" className={button} disabled={locked} onClick={() => { void config.refetch(); }}>Reintentar configuración</button></p>}
    <fieldset disabled={locked} className="grid min-w-0 gap-3">
      <label className="grid gap-1 font-semibold">Tipo de documento<select className={rentalInput} value={tipo} onChange={(event) => {
        if (locked) return;
        version.current += 1; setTipo(event.target.value as RentalIdentityDocumentType); setRows([]); setResult(null); setError('');
      }}>{documentTypes.map((type) => <option key={type} value={type}>{documentLabels[type]}</option>)}</select></label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} onClick={() => camera.current?.click()}>Cámara</button>
        <button type="button" className={button} onClick={() => gallery.current?.click()}>Galería</button>
        <input ref={camera} type="file" aria-label="Capturar documento con cámara" className="hidden" accept={accept} capture="environment" onChange={(event) => { pick(event.target.files?.[0]); event.target.value = ''; }} />
        <input ref={gallery} type="file" aria-label="Elegir documento de galería" className="hidden" accept={accept} onChange={(event) => { pick(event.target.files?.[0]); event.target.value = ''; }} />
      </div>
      {file && <div className="grid min-w-0 gap-2">
        <p className="break-all">{file.name} · Máximo {maxMb} MB</p>
        <div className="relative overflow-hidden rounded-xl bg-white">
          {preview && <img src={preview} alt="Vista previa del documento" className="max-h-64 w-full object-contain" />}
          <button type="button" className={`${button} absolute bottom-2 right-2 shadow`} disabled={!config.data?.configured} onClick={() => { void read(); }}>Leer con IA</button>
        </div>
      </div>}
      {result && <div className="grid min-w-0 gap-3">
        <h4 className="font-bold">Revisar lectura</h4>
        {result.advertencias.map((warning, i) => <p key={i} className="text-amber-900">{warning}</p>)}
        {result.documento !== tipo && <p role="alert">El documento detectado no coincide con el tipo seleccionado. Revisa la imagen y el tipo antes de volver a leer.</p>}
        {result.nombre && rentalPersonNameMismatch(
          tipo === 'licencia' ? fields.conductor.nombre : expectedName ?? fields.nombre, result.nombre,
        ) && <p role="alert" className="font-semibold text-amber-900">
          El nombre leído no coincide con el registrado. Verifica que el documento corresponda a la persona correcta.
        </p>}
        {tipo !== 'licencia' && expectedDocument && result.rut
          && normalizeDocument(expectedDocument) !== normalizeDocument(result.rut)
          && <p role="alert" className="font-semibold text-amber-900">El número de documento leído no coincide con el de la reserva.</p>}
        {tipo === 'licencia' && fields.conductor.licencia && result.licencia
          && normalizeDocument(fields.conductor.licencia) !== normalizeDocument(result.licencia)
          && <p role="alert" className="font-semibold text-amber-900">El número de licencia leído no coincide con el registrado para este conductor.</p>}
        {!rows.length && <p>No hay datos legibles para aplicar. Puedes completar el contrato manualmente.</p>}
        {rows.map((row, index) => {
          const current = currentValue(fields, row.target);
          return <div key={row.target} className="grid min-w-0 gap-1 rounded-xl border border-brand-line bg-white p-3">
            <label className="flex items-center gap-2 font-semibold"><input type="checkbox" checked={row.selected} onChange={(event) => setRows((items) => items.map((item, i) => i === index ? { ...item, selected: event.target.checked, approvedCurrent: current } : item))} />{current.trim() && current !== row.value ? 'Reemplazar' : 'Aplicar'} {row.label}</label>
            <p className="break-words text-xs">Actual: {current || '(vacío)'}</p>
            <label className="grid gap-1 text-xs">Propuesto: {row.label}<input className={rentalInput} type={row.target === 'conductor.vencimiento' ? 'date' : 'text'} maxLength={row.max} value={row.value} onChange={(event) => setRows((items) => items.map((item, i) => i === index ? { ...item, value: event.target.value } : item))} /></label>
          </div>;
        })}
        {rows.length > 0 && <>
          <label className="flex items-center gap-2"><input type="checkbox" checked={attach} onChange={(event) => setAttach(event.target.checked)} />Adjuntar también esta foto (pendiente en Documentos)</label>
          <button type="button" className={`${button} justify-self-start`} disabled={!canApply} onClick={apply}>Aplicar datos seleccionados</button>
        </>}
      </div>}
      {file && <button type="button" className={`${button} justify-self-start`} onClick={() => {
        version.current += 1; setFile(null); setRows([]); setResult(null); setError(''); setAttach(false); onDirtyChange?.(false);
      }}>Descartar lectura</button>}
    </fieldset>
    {pending && <p role="status">Leyendo documento… Espera para cerrar, cambiar pestaña o guardar.</p>}
    {error && <p role="alert" className="text-red-800">{error}</p>}
  </section>;
}
