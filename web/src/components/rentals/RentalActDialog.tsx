import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  fromRentalLocalTime, getRentalPayableAmount, getRentalPayableTotal, getRentalSurcharge, RENTAL_ACT_EXTRA_STATE_LABELS,
  RENTAL_ACT_INVENTORY, RENTAL_ACT_INVENTORY_LABELS, rentalActFieldsSchema, toRentalLocalTime,
} from '@unithor/shared';
import { Camera, ClipboardCheck, ImagePlus, Printer, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { rentalInput } from './rental-style';
import RentalDateTimeField from './RentalDateTimeField';
import RentalSignaturePad from './RentalSignaturePad';
import {
  confirmRentalAct, deleteRentalActPhoto, fetchRentalAct, rentalActKey, rentalActPdfUrl, rentalActPhotoUrl,
  rentalActSignatureUrl, saveRentalAct, saveRentalActSignature, uploadRentalActPhoto, useRentalAct,
} from '../../hooks/useRentalActs';
import { formatRentalDate, rentalTimeLabel } from '../../hooks/useRentals';
import { api } from '../../lib/api';
import { getApiErrorMessage, isApiConflict } from '../../lib/api-error';
import { formatClp } from '../../lib/formatters';
import { INSPECTION_PHOTO_ACCEPT } from '../../lib/inspection-photos';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';
import FormDialog from '../common/FormDialog';

import type { RentalActDetail, RentalActExtra, RentalActFields, RentalActPhoto, RentalActStage, RentalReservation } from '@unithor/shared';
import type { ChangeEvent, FormEvent } from 'react';

import './rental-acts.css';
import './rental-dialog.css';
import '../../styles/rac-contracts-v38.css';

interface Props {
  booking: RentalReservation;
  stage: RentalActStage;
  onClose: () => void;
  onConfirmed?: (booking: RentalReservation) => void;
  readonly?: boolean;
}
type QueuedPhoto = { file: File; error: string };
type PhotoQueue = Partial<Record<number, QueuedPhoto>>;
type FieldName = keyof RentalActFields;
interface Review {
  detail: RentalActDetail;
  changed: FieldName[];
  choices: Partial<Record<FieldName, 'draft' | 'server'>>;
}
const labels: Record<FieldName, string> = {
  fecha: 'Fecha y hora', kilometraje: 'Kilometraje', combustible: 'Combustible', estadoGeneral: 'Estado general',
  observaciones: 'Observaciones', entregadoPor: 'Entregado por', recibidoPor: 'Recibido por', extras: 'Extras',
  responsableId: 'Usuario responsable', inventario: 'Equipamiento del vehículo',
};
const fieldNames = Object.keys(labels) as FieldName[];
const titleFor = (stage: RentalActStage) => stage === 'entrega' ? 'Acta de entrega' : 'Acta de devolución';
const extraStatesByStage: Record<RentalActStage, readonly RentalActExtra['estado'][]> = {
  entrega: ['entregado', 'observado'],
  devolucion: ['devuelto', 'faltante', 'observado'],
};
const serialize = (value: unknown) => JSON.stringify(value);
const showValue = (value: RentalActFields[FieldName]): string => Array.isArray(value)
  ? value.map((row) => typeof row === 'string' ? RENTAL_ACT_INVENTORY_LABELS[row]
    : `${row.nombre} × ${row.cantidad} · ${RENTAL_ACT_EXTRA_STATE_LABELS[row.estado]}${row.notas ? ` · ${row.notas}` : ''}`).join('\n') || '—'
  : value === undefined || value === null || value === '' ? '—' : String(value);
const showField = (campos: RentalActFields, key: FieldName) =>
  key === 'fecha' && campos.fecha ? formatRentalDate(campos.fecha) : showValue(campos[key]);

function PhotoPreview({ file, src, slot }: { file?: File; src: string; slot: number }) {
  const [localUrl, setLocalUrl] = useState('');
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!file) { setLocalUrl(''); return; }
    const url = URL.createObjectURL(file);
    setLocalUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  useEffect(() => { setFailed(false); }, [file, src, retry]);
  const url = file ? localUrl : src;
  if (!url) return <span>Foto {slot}</span>;
  return <>
    <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`Ver foto ${slot} completa`}>
      {failed ? <span>No se pudo mostrar la foto {slot}</span>
        : <img key={retry} src={url} alt={`Foto ${slot}`} onError={() => setFailed(true)} />}
    </a>
    {failed && <button type="button" className="rental-act-button" onClick={() => setRetry((count) => count + 1)}>Reintentar vista de foto {slot}</button>}
  </>;
}

function ReadonlyFields({ campos }: { campos: RentalActFields }) {
  return <dl className="rental-act-readonly rental-act-grid">
    {fieldNames.filter((key) => key !== 'extras' && key !== 'responsableId').map((key) => <div key={key}>
      <dt>{labels[key]}</dt><dd>{showField(campos, key)}</dd>
    </div>)}
    {campos.extras.length > 0 && <div><dt>Extras</dt><dd>{showValue(campos.extras)}</dd></div>}
  </dl>;
}

function ActWorkspace({ booking, stage, detail, onClose, onConfirmed, canWrite, canExport }: Props & {
  detail: RentalActDetail; canWrite: boolean; canExport: boolean;
}) {
  const actor = useAuthStore((state) => state.user);
  const staff = useQuery({
    queryKey: ['rent-a-car', 'act-staff', actor?.id],
    enabled: canWrite && detail.estado !== 'confirmada',
    queryFn: async ({ signal }) => (await api.get<Array<{ id: number; nombre: string }>>('/rent-a-car/act-staff', { signal })).data,
  });
  const staffField = stage === 'entrega' ? 'entregadoPor' : 'recibidoPor';
  const alreadyRegistered = stage === 'entrega' ? Boolean(booking.entregadoAt || booking.devueltoAt || booking.estado === 'devuelto')
    : Boolean(booking.devueltoAt || booking.estado === 'devuelto');
  const [fields, setFields] = useState<RentalActFields>(() => ({
    ...detail.campos,
    ...(canWrite && !alreadyRegistered && detail.estado !== 'confirmada' && detail.revision === 0 && actor
      ? { [staffField]: actor.nombre, responsableId: actor.id } : {}),
    fecha: detail.estado === 'confirmada' || alreadyRegistered ? detail.campos.fecha : stage === 'devolucion'
      ? (detail.revision > 0 ? detail.campos.fecha : null) ?? new Date(Math.floor(Date.now() / 1000) * 1000).toISOString()
      : detail.campos.fecha,
  }));
  const staffOptions = new Map((Array.isArray(staff.data) ? staff.data : []).map(({ id, nombre }) => [id, nombre]));
  if (actor) staffOptions.set(actor.id, actor.nombre);
  if (fields.responsableId && !staffOptions.has(fields.responsableId)) {
    staffOptions.set(fields.responsableId, fields[staffField]);
  }
  const [localTime, setLocalTime] = useState(() => fields.fecha ? toRentalLocalTime(new Date(fields.fecha)) : '');
  const [meta, setMeta] = useState(detail);
  const [signature, setSignature] = useState('');
  const [signerName, setSignerName] = useState(detail.firma?.nombre ?? booking.detalle.nombre);
  const [baseline, setBaseline] = useState(() => serialize(fields));
  const [queue, setQueue] = useState<PhotoQueue>({});
  const [omitted, setOmitted] = useState<number[]>([]);
  const [pending, setPending] = useState(false);
  const [activeSlot, setActiveSlot] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [photoErrors, setPhotoErrors] = useState<Partial<Record<number, string>>>({});
  const [status, setStatus] = useState('');
  const [conflict, setConflict] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  const busy = useRef(false);
  const lastSaved = useRef(serialize({ campos: detail.campos, slots: [...detail.expectedPhotoSlots].sort() }));
  const client = useQueryClient();
  const key = rentalActKey(booking.id, stage);
  // Query updates can lock a confirmed act, but must never rebase a live draft.
  const confirmedDetail = detail.estado === 'confirmada' && detail.revision >= meta.revision ? detail : meta;
  const confirmed = confirmedDetail.estado === 'confirmada';
  useEffect(() => {
    if (detail.estado === 'confirmada') setMeta((current) => current.estado !== 'confirmada' || detail.revision > current.revision ? detail : current);
  }, [detail]);
  const eligible = stage === 'entrega' ? !alreadyRegistered && Date.now() >= Date.parse(booking.retiroAt)
    : Boolean(booking.entregadoAt) && !alreadyRegistered && booking.estado !== 'cancelado';
  const editable = canWrite && !confirmed && !booking.noShowAt && booking.estado !== 'cancelado' && booking.estado !== 'devuelto' && booking.estado !== 'vencido'
    && (stage === 'entrega' || Boolean(booking.entregadoAt));
  const stale = detail.revision > meta.revision && !confirmed;
  const shown = confirmed ? confirmedDetail.campos : fields;
  const photos = confirmed ? confirmedDetail.fotos : meta.fotos;
  const maxPhotos = Math.min(9, Math.max(0, meta.maxPhotos));
  const slots = Array.from(new Set([
    ...meta.expectedPhotoSlots, ...meta.fotos.map((photo) => photo.slot), ...Object.keys(queue).map(Number),
  ])).filter((slot) => !omitted.includes(slot)).sort((a, b) => a - b);
  const actual = fields.fecha ? new Date(fields.fecha) : null;
  const timeError = stage !== 'devolucion' || !editable ? '' : !actual || !Number.isFinite(actual.getTime())
    ? 'Indica una fecha y hora de devolución válida.' : actual.getTime() > Date.now()
      ? 'La fecha real de devolución no puede estar en el futuro.'
      : booking.entregadoAt && actual.getTime() < Date.parse(booking.entregadoAt)
        ? 'La devolución debe ser posterior a la entrega del vehículo.' : '';
  const surcharge = stage === 'devolucion' && actual && !timeError && Number.isFinite(actual.getTime())
    ? getRentalSurcharge(new Date(booking.devolucionAt), actual, booking.detalle.precioDiario) : null;
  const contentChanged = fieldNames.some((name) => serialize(fields[name]) !== serialize(meta.campos[name]))
    || Object.keys(queue).length > 0 || omitted.length > 0;
  const savedSignature = !contentChanged && signerName.trim() === meta.firma?.nombre ? meta.firma : undefined;
  const dirty = !confirmed && (serialize(fields) !== baseline || Object.keys(queue).length > 0 || omitted.length > 0 || Boolean(signature));

  const edit = <K extends FieldName>(name: K, value: RentalActFields[K]) => {
    if (editable && !busy.current) { setSignature(''); setFields((current) => ({ ...current, [name]: value })); }
  };
  const editExtra = (id: string, patch: Partial<RentalActExtra>) => edit('extras', fields.extras.map((row) => row.id === id ? { ...row, ...patch } : row));
  const accept = (next: RentalActDetail) => {
    setMeta(next);
    client.setQueryData(key, next);
    return next;
  };
  const fail = (cause: unknown, fallback: string) => {
    setError(getApiErrorMessage(cause, fallback));
    if (isApiConflict(cause)) { setConflict(true); setReview(null); }
  };
  const pick = (files: File[], replaceSlot?: number) => {
    if (!editable || busy.current) return;
    const next = { ...queue };
    const used = new Set(slots);
    let message = '';
    for (const file of files) {
      if (!INSPECTION_PHOTO_ACCEPT.split(',').includes(file.type.toLowerCase())) { message = 'Elige fotos JPG, PNG o WebP.'; continue; }
      if (!file.size || file.size > meta.maxFileSizeMb * 1024 * 1024) { message = `Cada foto debe pesar entre 1 byte y ${meta.maxFileSizeMb} MB.`; continue; }
      const slot = replaceSlot ?? Array.from({ length: maxPhotos }, (_, index) => index + 1).find((candidate) => !used.has(candidate));
      if (slot === undefined) { message = `Puedes adjuntar hasta ${maxPhotos} fotos.`; break; }
      next[slot] = { file, error: '' };
      used.add(slot);
      setOmitted((current) => current.filter((value) => value !== slot));
      setPhotoErrors((current) => ({ ...current, [slot]: '' }));
      if (replaceSlot !== undefined) break;
    }
    setQueue(next);
    if (files.length) setSignature('');
    setError(message);
  };
  const fileInput = (event: ChangeEvent<HTMLInputElement>, slot?: number) => {
    pick(Array.from(event.target.files ?? []), slot);
    event.target.value = '';
  };
  const removePhoto = async (slot: number) => {
    if (!editable || busy.current || conflict || stale || review) return;
    const dropLocal = () => {
      setSignature('');
      setQueue((current) => { const next = { ...current }; delete next[slot]; return next; });
      setPhotoErrors((current) => ({ ...current, [slot]: '' }));
      setOmitted((current) => [...new Set([...current, slot])]);
    };
    if (!meta.fotos.some((photo) => photo.slot === slot)) { dropLocal(); return; }
    busy.current = true; setPending(true); setActiveSlot(slot); setError('');
    try { accept(await deleteRentalActPhoto(booking.id, stage, slot, meta.revision)); dropLocal(); }
    catch (cause) {
      const message = getApiErrorMessage(cause, 'No se pudo quitar la foto. Reintenta.');
      setPhotoErrors((current) => ({ ...current, [slot]: message }));
      fail(cause, message);
    } finally { busy.current = false; setPending(false); setActiveSlot(null); }
  };

  const reload = async () => {
    if (busy.current) return;
    busy.current = true; setPending(true); setError('');
    try {
      const latest = await fetchRentalAct(booking.id, stage);
      client.setQueryData(key, latest);
      if (latest.estado === 'confirmada') { accept(latest); setReview(null); setConflict(false); return; }
      setReview({ detail: latest, changed: fieldNames.filter((name) => serialize(latest.campos[name]) !== serialize(meta.campos[name])), choices: {} });
    } catch (cause) { fail(cause, 'No se pudo actualizar la versión. Tu borrador se conserva.'); }
    finally { busy.current = false; setPending(false); }
  };
  const applyReview = () => {
    if (!review || busy.current || review.changed.some((name) => !review.choices[name])) return;
    const merged = { ...fields };
    for (const name of review.changed) {
      if (review.choices[name] === 'server') Object.assign(merged, { [name]: review.detail.campos[name] });
    }
    // Return extra identities and quantities always belong to the delivery manifest.
    if (stage === 'devolucion') merged.extras = review.detail.campos.extras.map((row) => {
      const draft = merged.extras.find((extra) => extra.id === row.id);
      return draft ? { ...row, estado: draft.estado, notas: draft.notas } : row;
    });
    setFields(merged);
    setSignature('');
    setLocalTime(merged.fecha ? toRentalLocalTime(new Date(merged.fecha)) : '');
    // A reviewed version is a new base, even when the retained draft matches a prior save.
    lastSaved.current = '';
    accept(review.detail); setConflict(false); setReview(null); setError('');
    setStatus('Versión revisada. Borrador conservado.');
  };

  const persist = async (mode: 'save' | 'sign' | 'confirm' = 'confirm', onlySlot?: number) => {
    if (!editable || busy.current || conflict || stale || review || (mode === 'confirm' && (!eligible || timeError))) return;
    const draft = { ...fields };
    const parsed = rentalActFieldsSchema.safeParse(draft);
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? 'Revisa los campos del acta.'); return; }
    busy.current = true; setPending(true); setError(''); setStatus('Guardando acta…');
    let current = meta;
    let uploadedSlot: number | null = null;
    let result: RentalReservation | undefined;
    try {
      setFields(parsed.data);
      const fingerprint = serialize({ campos: parsed.data, slots });
      if (current.revision === 0 || lastSaved.current !== fingerprint) {
        current = accept(await saveRentalAct(booking.id, stage, { revision: current.revision, campos: parsed.data, expectedPhotoSlots: slots }));
        const savedFields = { ...parsed.data };
        if (savedFields.responsableId && savedFields.responsableId === current.campos.responsableId) {
          savedFields[staffField] = current.campos[staffField];
        }
        setFields(savedFields);
        lastSaved.current = serialize({ campos: savedFields, slots });
        setBaseline(serialize(savedFields)); setOmitted([]);
      }
      setStatus('Borrador guardado.');
      for (const slot of slots) {
        const item = queue[slot];
        if (!item || (onlySlot !== undefined && onlySlot !== slot)) continue;
        uploadedSlot = slot; setActiveSlot(slot); setStatus(`Subiendo foto ${slot}…`);
        current = accept(await uploadRentalActPhoto(booking.id, stage, slot, current.revision, item.file));
        setQueue((previous) => { const next = { ...previous }; delete next[slot]; return next; });
        setPhotoErrors((previous) => ({ ...previous, [slot]: '' }));
        uploadedSlot = null;
      }
      if (onlySlot !== undefined) { setStatus('Foto guardada.'); return; }
      if (mode === 'save') return;
      if (slots.some((slot) => !current.fotos.some((photo) => photo.slot === slot))) {
        setError('Adjunta las fotos pendientes o quítalas antes de confirmar.'); return;
      }
      if (signature) {
        if (!signerName.trim()) { setError('Indica el nombre de quien firma.'); return; }
        setStatus('Guardando firma del cliente…');
        current = accept(await saveRentalActSignature(booking.id, stage, { revision: current.revision, firma: signature, nombre: signerName.trim() }));
        setSignature('');
      } else if (!current.firma || current.firma.nombre !== signerName.trim()) {
        setError('El cliente debe dibujar su firma antes de confirmar el acta.'); return;
      }
      if (mode === 'sign') { setStatus('Firma guardada.'); return; }
      setActiveSlot(null); setStatus('Confirmando acta…');
      result = await confirmRentalAct(booking.id, stage, current.revision);
      const charge = stage === 'devolucion' ? result.cierreDevolucion?.recargo ?? surcharge?.recargo ?? 0 : 0;
      // Lock immediately after POST, even if the subsequent metadata read fails.
      const locked: RentalActDetail = { ...current, estado: 'confirmada', campos: parsed.data,
        confirmedAt: new Date().toISOString(), snapshot: {
          codigo: result.codigo, patente: result.detalle.patente, vehiculo: result.detalle.vehiculo,
          cliente: result.detalle.nombre, rut: result.detalle.rut, email: result.detalle.email, telefono: result.detalle.telefono,
          retiroAt: result.retiroAt, devolucionAt: result.devolucionAt, precioDiario: result.detalle.precioDiario,
          total: getRentalPayableTotal(result.detalle), recargo: getRentalPayableAmount(result.detalle, result.detalle.total + charge) - getRentalPayableTotal(result.detalle), totalFinal: getRentalPayableAmount(result.detalle, result.detalle.total + charge),
        } };
      accept(locked);
      setStatus('Acta confirmada.');
      try {
        const finalDetail = await fetchRentalAct(booking.id, stage);
        if (finalDetail.estado === 'confirmada') accept(finalDetail);
      } catch { /* The POST already confirmed the act. */ }
    } catch (cause) {
      if (uploadedSlot !== null) {
        const slot = uploadedSlot;
        const message = getApiErrorMessage(cause, 'No se pudo subir. Reintenta con el mismo archivo.');
        setQueue((previous) => previous[slot] ? { ...previous, [slot]: { ...previous[slot], error: message } } : previous);
        setStatus(`Borrador guardado; foto ${slot} pendiente.`);
      } else setStatus('Borrador conservado.');
      fail(cause, uploadedSlot !== null ? 'No se pudo subir la foto. Puedes reintentar.' : 'No se pudo confirmar el acta. Puedes reintentar.');
    } finally { busy.current = false; setPending(false); setActiveSlot(null); }
    if (result) {
      void client.invalidateQueries({ queryKey: ['rent-a-car'] });
      onConfirmed?.(result);
    }
  };
  const submit = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void persist(); };
  const snapshot = confirmed ? confirmedDetail.snapshot : null;
  const gallerySlots = confirmed ? photos.map((photo) => photo.slot) : slots;
  const headerCode = snapshot?.codigo ?? booking.codigo;
  const headerPlate = snapshot?.patente ?? booking.detalle.patente;

  return <FormDialog id={`rental-act-${stage}`} title={titleFor(stage)} code={headerCode} context={headerPlate}
    className="rental-dialog rac-contract-modal rental-act-dialog" headerVariant="brand" headerIcon={<ClipboardCheck aria-hidden="true" />} scrollBody
    onClose={onClose} onSubmit={submit} dirty={dirty} pending={pending} pendingText={status}
    statusText={confirmed ? 'Acta confirmada' : status || undefined}
    submitLabel={stage === 'entrega' ? 'Confirmar entrega' : 'Confirmar devolución'} hideSubmit={!editable || alreadyRegistered}
    submitDisabled={!editable || !eligible || Boolean(timeError) || conflict || stale || Boolean(review)}>
    <div className="rental-act-content rac-contract-content">
      <section className="rental-act-header" aria-label="Datos del acta">
        <div className="rental-act-toolbar"><strong>{snapshot?.cliente ?? booking.detalle.nombre} · {snapshot?.vehiculo ?? booking.detalle.vehiculo}</strong>
          {confirmed && canExport && <a className="rental-act-button" href={rentalActPdfUrl(booking.id, stage)} target="_blank" rel="noopener noreferrer"><Printer aria-hidden="true" />Imprimir PDF</a>}
        </div>
        <p>{headerPlate} · Retiro {formatRentalDate(snapshot?.retiroAt ?? booking.retiroAt)} · Devolución {formatRentalDate(snapshot?.devolucionAt ?? booking.devolucionAt)}</p>
        {stage === 'entrega' && booking.entregadoAt && <p>Entrega registrada · {formatRentalDate(booking.entregadoAt)}</p>}
        {(stage === 'entrega' || !editable) && <p className="text-xs text-brand-muted">{rentalTimeLabel}</p>}
        {snapshot && <p>{snapshot.rut} {snapshot.email} {snapshot.telefono}</p>}
        {confirmedDetail.confirmedAt && confirmed && <p>Confirmada el {formatRentalDate(confirmedDetail.confirmedAt)}</p>}
      </section>
      {!confirmed && alreadyRegistered && <p role="status">La {stage === 'entrega' ? 'entrega' : 'devolución'} ya fue registrada. El acta histórica aún no está confirmada.</p>}
      {!confirmed && !eligible && !alreadyRegistered && <p role="status">{editable
        ? 'Puedes guardar la preparación y la firma. Confirma la operación cuando corresponda.'
        : `La reserva no permite preparar esta ${stage === 'entrega' ? 'entrega' : 'devolución'}.`}</p>}
      {!editable ? <ReadonlyFields campos={shown} /> : <>
        {stage === 'devolucion' && <RentalDateTimeField label="Fecha y hora real de devolución" timeLabel="devolución real"
          required value={localTime} error={timeError} max={toRentalLocalTime(new Date())}
          min={booking.entregadoAt ? toRentalLocalTime(new Date(booking.entregadoAt)) : undefined}
          onChange={(next) => { setLocalTime(next); edit('fecha', fromRentalLocalTime(next)?.toISOString() ?? null); }} />}
        <div className="rental-act-grid">
          <label className="rental-act-field">Kilometraje<input className={rentalInput} type="number" min={0} max={9999999} step={1}
            value={fields.kilometraje ?? ''} onChange={(event) => edit('kilometraje', event.target.value === '' ? null : Number(event.target.value))} /></label>
          <label className="rental-act-field">Combustible<input className={rentalInput} list={`rental-act-fuels-${stage}`} maxLength={24}
            value={fields.combustible} onChange={(event) => edit('combustible', event.target.value)} />
            <datalist id={`rental-act-fuels-${stage}`}>{['Vacío', '1/4', '1/2', '3/4', 'Lleno'].map((fuel) => <option key={fuel} value={fuel} />)}</datalist>
          </label>
          <label className="rental-act-field">Estado general<textarea className={rentalInput} rows={3} maxLength={2000} value={fields.estadoGeneral} onChange={(event) => edit('estadoGeneral', event.target.value)} /></label>
          <label className="rental-act-field">Observaciones<textarea className={rentalInput} rows={3} maxLength={4000} value={fields.observaciones} onChange={(event) => edit('observaciones', event.target.value)} /></label>
          {(['entregadoPor', 'recibidoPor'] as const).map((key) => <label className="rental-act-field" key={key}>{labels[key]}
            {key === staffField ? <select className={rentalInput} value={fields.responsableId ?? ''} onChange={(event) => {
              const id = Number(event.target.value);
              const nombre = staffOptions.get(id);
              if (nombre !== undefined) {
                setSignature('');
                setFields((current) => ({ ...current, responsableId: id, [key]: nombre }));
              }
            }}>
              <option value="" disabled>{fields[key] || 'Selecciona un usuario'}</option>
              {[...staffOptions].map(([id, nombre]) => <option value={id} key={id}>{nombre}</option>)}
            </select> : <input className={rentalInput} maxLength={180} value={fields[key]} onChange={(event) => edit(key, event.target.value)} />}
          </label>)}
        </div>
        {staff.isError && <p role="status">No se pudo cargar el personal de Rent a Car. <button type="button" onClick={() => void staff.refetch()}>Reintentar</button></p>}
        <fieldset className="rental-act-extras">
          <legend>Equipamiento del vehículo</legend>
          <div className="rental-act-grid">
            {RENTAL_ACT_INVENTORY.map((item) => <label className="flex items-center gap-2" key={item}>
              <input type="checkbox" checked={fields.inventario?.includes(item) ?? false} onChange={(event) => {
                const present = new Set(fields.inventario);
                if (event.target.checked) present.add(item); else present.delete(item);
                edit('inventario', RENTAL_ACT_INVENTORY.filter((key) => present.has(key)));
              }} />
              {RENTAL_ACT_INVENTORY_LABELS[item]}
            </label>)}
          </div>
        </fieldset>
        <section className="rental-act-extras" aria-label="Extras">
          <div className="rental-act-toolbar"><h3 className="font-bold">Extras</h3>
            {stage === 'entrega' && <button type="button" className="rental-act-button" disabled={fields.extras.length >= 60}
              onClick={() => edit('extras', [...fields.extras, { id: crypto.randomUUID(), nombre: '', cantidad: 1, estado: 'entregado', notas: '' }])}>Añadir extra</button>}
          </div>
          {fields.extras.map((extra, index) => <div key={extra.id} className="rental-act-extra">
            <div className="rental-act-grid">
              <label className="rental-act-field">Extra {index + 1}<input className={rentalInput} required maxLength={120} value={extra.nombre} readOnly={stage === 'devolucion'} onChange={(event) => editExtra(extra.id, { nombre: event.target.value })} /></label>
              <label className="rental-act-field">Cantidad de extra {index + 1}<input className={rentalInput} type="number" required min={1} max={99} step={1} value={extra.cantidad} readOnly={stage === 'devolucion'} onChange={(event) => editExtra(extra.id, { cantidad: Number(event.target.value) })} /></label>
              <label className="rental-act-field">Estado de extra {index + 1}<select className={rentalInput} value={extra.estado} onChange={(event) => editExtra(extra.id, { estado: event.target.value as RentalActExtra['estado'] })}>
                {extraStatesByStage[stage].map((state) => <option key={state} value={state}>{RENTAL_ACT_EXTRA_STATE_LABELS[state]}</option>)}
              </select></label>
              <label className="rental-act-field">Notas de extra {index + 1}<textarea className={rentalInput} rows={2} maxLength={500} value={extra.notas} onChange={(event) => editExtra(extra.id, { notas: event.target.value })} /></label>
            </div>
            {stage === 'entrega' && <button type="button" className="rental-act-button justify-self-end" onClick={() => edit('extras', fields.extras.filter((row) => row.id !== extra.id))}><Trash2 aria-hidden="true" />Quitar extra {index + 1}</button>}
          </div>)}
        </section>
      </>}
      {(stage === 'devolucion' && (snapshot || (!confirmed && surcharge))) && <dl className="rental-act-preview" aria-label="Cálculo de devolución">
        {!confirmed && surcharge && <div><dt>Atraso</dt><dd>{Math.floor(surcharge.atrasoMs / 3600000)} h {Math.floor(surcharge.atrasoMs % 3600000 / 60000)} min {Math.floor(surcharge.atrasoMs % 60000 / 1000)} s</dd></div>}
        <div><dt>Tarifa por 24 h</dt><dd>{formatClp(snapshot?.precioDiario ?? booking.detalle.precioDiario)}</dd></div>
        <div><dt>Recargo por atraso{!confirmed && surcharge?.horasCobradas ? ` · ${surcharge.horasCobradas} h` : ''}</dt><dd>{formatClp(snapshot?.recargo
          ?? getRentalPayableAmount(booking.detalle, booking.detalle.total + (surcharge?.recargo ?? 0)) - getRentalPayableTotal(booking.detalle))}</dd></div>
        <div><dt>Total final</dt><dd className="font-bold">{formatClp(snapshot?.totalFinal ?? getRentalPayableAmount(booking.detalle, booking.detalle.total + (surcharge?.recargo ?? 0)))}</dd></div>
      </dl>}
      <section aria-label="Fotografías" className="grid gap-3">
        <div className="rental-act-toolbar"><h3 className="font-bold">Fotografías · {gallerySlots.length}/{maxPhotos}</h3>
          {editable && <div className="rental-act-toolbar">
            <label className="rental-act-button rental-act-file"><ImagePlus aria-hidden="true" />Galería<input type="file" aria-label="Añadir fotos de galería" accept={INSPECTION_PHOTO_ACCEPT} multiple disabled={slots.length >= maxPhotos} onChange={fileInput} /></label>
            <label className="rental-act-button rental-act-file"><Camera aria-hidden="true" />Cámara<input type="file" aria-label="Tomar foto" accept={INSPECTION_PHOTO_ACCEPT} capture="environment" disabled={slots.length >= maxPhotos} onChange={fileInput} /></label>
          </div>}
        </div>
        <div className="rental-act-photos">{gallerySlots.map((slot) => {
          const photo: RentalActPhoto | undefined = photos.find((item) => item.slot === slot);
          const queued = !confirmed ? queue[slot] : undefined;
          return <figure key={slot} className="rental-act-photo" aria-label={`Foto ${slot}`} aria-busy={activeSlot === slot}>
            <PhotoPreview file={queued?.file} slot={slot} src={photo ? rentalActPhotoUrl(booking.id, stage, photo) : ''} />
            <figcaption>{queued?.file.name ?? `Foto ${slot}`}{!photo && !queued && ' · Pendiente de adjuntar'}</figcaption>
            {activeSlot === slot && <p role="status">Procesando foto {slot}…</p>}
            {(queued?.error || photoErrors[slot]) && <p role="alert" className="rental-act-photo-error">{queued?.error || photoErrors[slot]}</p>}
            {editable && <div className="rental-act-toolbar">
              <label className="rental-act-button rental-act-file">Reemplazar<input type="file" aria-label={`Reemplazar foto ${slot}`} accept={INSPECTION_PHOTO_ACCEPT} onChange={(event) => fileInput(event, slot)} /></label>
              <button type="button" className="rental-act-button" disabled={conflict || stale || Boolean(review)} aria-label={`Quitar foto ${slot}`} onClick={() => { void removePhoto(slot); }}><Trash2 aria-hidden="true" /></button>
              {queued?.error && <button type="button" className="rental-act-button" disabled={conflict || stale || Boolean(review)} onClick={() => { void persist('save', slot); }}>Reintentar foto {slot}</button>}
            </div>}
          </figure>;
        })}</div>
      </section>
      <section aria-label="Firma del acta" className="grid gap-3">
        <h3 className="font-bold">Firma del cliente</h3>
        {(confirmed ? confirmedDetail.firma : savedSignature) && <div className="grid gap-2">
          <p>Firmada por {(confirmed ? confirmedDetail.firma : savedSignature)!.nombre} · {formatRentalDate((confirmed ? confirmedDetail.firma : savedSignature)!.signedAt)}</p>
          <img alt="Firma guardada del cliente" className="max-h-44 rounded border bg-white"
            src={rentalActSignatureUrl(booking.id, stage, (confirmed ? confirmedDetail.firma : savedSignature)!.sha256)} />
        </div>}
        {editable && <>
          {meta.firma && contentChanged && <p role="status">Los cambios en campos o fotos requieren una nueva firma.</p>}
          <label className="rental-act-field">Nombre de quien firma<input className={rentalInput} maxLength={180} value={signerName}
            onChange={(event) => { setSignerName(event.target.value); setSignature(''); }} /></label>
          <RentalSignaturePad value={signature} onChange={setSignature} disabled={pending || conflict || stale || Boolean(review)} label="Dibuja la firma del cliente" />
          <p className="text-sm">Firma con el dedo, lápiz o ratón. Cambiar los campos o fotos requiere volver a firmar.</p>
          <div className="rental-act-toolbar">
            <button type="button" className="rental-act-button" disabled={conflict || stale || Boolean(review)} onClick={() => { void persist('save'); }}>Guardar preparación</button>
            <button type="button" className="rental-act-button" disabled={!signature || !signerName.trim() || conflict || stale || Boolean(review)} onClick={() => { void persist('sign'); }}>Guardar firma</button>
          </div>
        </>}
      </section>
      {error && <p role="alert" className="rental-act-error">{error}</p>}
      {!confirmed && (conflict || stale) && !review && <div className="rental-act-review" role="alert">
        <p>El acta cambió. Actualiza la versión y revisa los cambios para conservar tu borrador.</p>
        <button type="button" className="rental-act-button" onClick={() => { void reload(); }}>Actualizar versión</button>
      </div>}
      {review && !confirmed && <section aria-label="Revisar versión actual" className="rental-act-review">
        <h3 className="font-bold">Revisar cambios de la versión {review.detail.revision}</h3>
        {review.changed.map((name) => <details key={name} open><summary>{labels[name]}</summary>
          <div className="rental-act-grid"><div><strong>Versión actual</strong><pre>{showField(review.detail.campos, name)}</pre></div><div><strong>Mi borrador</strong><pre>{showField(fields, name)}</pre></div></div>
          <label className="rental-act-field">Resolver {labels[name].toLowerCase()}<select className={rentalInput} value={review.choices[name] ?? ''} onChange={(event) => setReview({ ...review, choices: { ...review.choices, [name]: event.target.value as 'draft' | 'server' } })}>
            <option value="">Elegir…</option><option value="server">Usar versión actual</option><option value="draft">Conservar mi borrador</option>
          </select></label>
        </details>)}
        <p>Fotos actuales: {review.detail.fotos.map((photo) => `${photo.slot} (v${photo.revision})`).join(', ') || 'Ninguna'}. Tus archivos pendientes se conservan para reemplazar sus posiciones.</p>
        <button type="button" className="rental-act-button" disabled={review.changed.some((name) => !review.choices[name])} onClick={applyReview}>Aplicar revisión</button>
      </section>}
    </div>
  </FormDialog>;
}

export default function RentalActDialog(props: Props) {
  const user = useAuthStore((state) => state.user);
  const canRead = Boolean(user && hasUserPermission(user, 'rent_a_car', 'read'));
  const canWrite = Boolean(!props.readonly && user && hasUserPermission(user, 'rent_a_car', 'update'));
  const canExport = Boolean(user && hasUserPermission(user, 'rent_a_car', 'export'));
  const query = useRentalAct(props.booking.id, props.stage, canRead);
  // Cached data remains rendered while queries invalidate; the workspace only seeds once.
  if (canRead && query.data) return <ActWorkspace key={`${props.booking.id}:${props.stage}`} {...props} detail={query.data} canWrite={canWrite} canExport={canExport} />;
  return <FormDialog id="rental-act-loading" title={titleFor(props.stage)} code={props.booking.codigo} context={props.booking.detalle.patente}
    className="rental-dialog rac-contract-modal rental-act-dialog" headerVariant="brand" headerIcon={<ClipboardCheck aria-hidden="true" />} scrollBody
    dirty={false} pending={false} onClose={props.onClose} onSubmit={(event) => event.preventDefault()} submitLabel="" hideSubmit submitDisabled>
    <div className="rental-act-content">{!canRead ? <p role="alert">No tienes permiso para leer actas.</p> : query.isError ? <div role="alert">
      <p>{getApiErrorMessage(query.error, 'No se pudo cargar el acta.')}</p><button type="button" className="rental-act-button" onClick={() => { void query.refetch(); }}>Reintentar carga del acta</button>
    </div> : <p role="status">Cargando acta…</p>}</div>
  </FormDialog>;
}
