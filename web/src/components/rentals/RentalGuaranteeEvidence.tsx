import { rentalGuaranteeScanResultSchema, rentalPersonNameMismatch } from '@unithor/shared';
import { useEffect, useRef, useState } from 'react';

import { validateCardImage } from './rental-card-capture';
import RentalCardCapture from './RentalCardCapture';
import { RentalDocumentPicker, RentalDocumentPreview } from './RentalDocumentsEditor';
import { rentalDocumentUrl } from '../../hooks/useRentalContracts';
import { scanRentalGuarantee } from '../../hooks/useRentalIdentityScan';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp } from '../../lib/formatters';

import type { RentalContractDetail, RentalContractFields, RentalGuaranteeScanResult } from '@unithor/shared';
import type { ReactNode } from 'react';

import './rental-guarantee-evidence.css';

const metadata = {
  titularTarjeta: 'Titular', marcaTarjeta: 'Marca', bancoTarjeta: 'Banco', ultimosCuatro: 'Últimos cuatro dígitos',
} as const;
type DocumentType = 'tarjeta_credito' | 'garantia_voucher';
type CardFields = Pick<RentalContractFields, keyof typeof metadata>;
type GuaranteeFields = CardFields & Pick<RentalContractFields, 'montoGarantia'>;
type Reading = {
  reservationId?: number; file: File; values: Partial<CardFields>; amount: number | null; baseline: CardFields; applied: boolean;
  approved?: Partial<CardFields>;
};
const cardKeys = Object.keys(metadata) as Array<keyof CardFields>;
const validAmount = (value: number | null): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 999_999_999;

// An explicit allowlist keeps amounts and any unexpected sensitive keys out of onApply.
function cardValues(data: RentalGuaranteeScanResult): Partial<CardFields> {
  const values: Partial<CardFields> = {};
  for (const key of cardKeys) {
    const parsed = rentalGuaranteeScanResultSchema.shape[key].safeParse(data[key]);
    if (!parsed.success || !parsed.data) continue;
    if (key !== 'ultimosCuatro' && (/\p{N}/u.test(parsed.data) || !/\p{L}/u.test(parsed.data))) continue;
    values[key] = parsed.data;
  }
  return values;
}

function emptyCardValues(values: Partial<CardFields>, baseline: CardFields, fields: CardFields, expectedName: string) {
  const patch: Partial<CardFields> = {};
  // A different holder or card number makes combining the two sources unsafe.
  if (rentalPersonNameMismatch(expectedName, values.titularTarjeta ?? '')
    || rentalPersonNameMismatch(fields.titularTarjeta ?? '', values.titularTarjeta ?? '')
    || (fields.ultimosCuatro && values.ultimosCuatro && fields.ultimosCuatro !== values.ultimosCuatro)) return patch;
  for (const key of cardKeys) {
    if (values[key] && !fields[key]?.trim() && fields[key] === baseline[key]) patch[key] = values[key];
  }
  return patch;
}

function isEvidencePhoto(type: DocumentType, file: File, maxFileSizeMb: number) {
  if (validateCardImage(file, maxFileSizeMb)) return false;
  // Both card pickers only emit this new raster after RentalCardCapture's confirmation.
  return type === 'garantia_voucher' || (file.type === 'image/jpeg' && file.name === 'tarjeta-enmascarada.jpg');
}

// Changing tabs remounts the evidence panel. Remember attempts by File identity without retaining photos or results.
const attemptedCards = new WeakSet<File>();

export default function RentalGuaranteeEvidence({ detail, files, fields, expectedName, disabled, autoFill = false,
  onPick, onApply, onBusy, onVoucherReviewed, children }: {
  detail?: RentalContractDetail; files: Partial<Record<DocumentType, File>>;
  fields: GuaranteeFields; expectedName: string; disabled: boolean;
  autoFill?: boolean;
  onPick: (type: DocumentType, file: File) => void;
  onApply: (fields: Partial<CardFields>) => void;
  onBusy: (busy: boolean) => void;
  onVoucherReviewed?: (file: File | undefined) => void;
  children?: ReactNode;
}) {
  const reservationId = detail?.reserva.id;
  const maxFileSizeMb = detail?.maxFileSizeMb ?? 10;
  const active = useRef<{ controller: AbortController; type: DocumentType; file: File } | null>(null);
  const attemptedVoucher = useRef<File>();
  const processed = detail?.garantia?.estado === 'retenida' || detail?.garantia?.estado === 'liberada';
  const live = useRef({ reservationId, files, fields, expectedName, autoFill, processed, onApply, onBusy });
  live.current = { reservationId, files, fields, expectedName, autoFill, processed, onApply, onBusy };
  const [pending, setPending] = useState<DocumentType>();
  const locked = disabled || processed || Boolean(pending);
  const [error, setError] = useState<{ reservationId?: number; type: DocumentType; file: File; message: string }>();
  const [reviewed, setReviewed] = useState<{ reservationId?: number; file: File }>();
  const reviewedVoucher = reviewed && reviewed.reservationId === reservationId && reviewed.file === files.garantia_voucher
    ? reviewed.file : undefined;
  const [readings, setReadings] = useState<Partial<Record<DocumentType, Reading>>>({});

  const cancel = () => {
    const request = active.current;
    if (!request) return;
    active.current = null;
    request.controller.abort();
    live.current.onBusy(false);
  };

  useEffect(() => {
    attemptedVoucher.current = undefined;
    setReadings({}); setError(undefined); setPending(undefined);
    return cancel;
  }, [reservationId]);

  const confirmVoucher = (file?: File) => {
    setReviewed(file ? { reservationId, file } : undefined);
    onVoucherReviewed?.(file);
    if (!file) {
      attemptedVoucher.current = undefined;
      setReadings((current) => ({ ...current, garantia_voucher: undefined }));
      setError((current) => current?.type === 'garantia_voucher' ? undefined : current);
    }
  };

  useEffect(() => {
    const request = active.current;
    if (request && (processed || files[request.type] !== request.file)) {
      cancel(); setPending(undefined);
    }
    if (reviewed && !reviewedVoucher) confirmVoucher();
  }, [files.tarjeta_credito, files.garantia_voucher, processed, reviewed, reviewedVoucher, onVoucherReviewed]);

  useEffect(() => {
    // Drop removed photos and invalidate approvals even if the user later restores the original text.
    setReadings((current) => {
      let next = current;
      for (const type of ['tarjeta_credito', 'garantia_voucher'] as const) {
        const reading = current[type];
        if (!reading) continue;
        if (reading.file !== files[type]) next = { ...next, [type]: undefined };
        else if (reading.approved) {
          const approved = { ...reading.approved };
          for (const key of cardKeys) {
            if (approved[key] !== undefined && approved[key] !== (fields[key] ?? '')) {
              delete approved[key];
              next = { ...next, [type]: { ...reading, approved } };
            }
          }
        }
      }
      return next;
    });
  }, [files.tarjeta_credito, files.garantia_voucher, fields.titularTarjeta, fields.marcaTarjeta, fields.bancoTarjeta, fields.ultimosCuatro]);

  const read = async (type: DocumentType, file: File) => {
    if (locked || active.current || files[type] !== file || !isEvidencePhoto(type, file, maxFileSizeMb)
      || (type === 'garantia_voucher' && reviewedVoucher !== file)) return;
    const request = { controller: new AbortController(), type, file };
    active.current = request;
    if (type === 'tarjeta_credito') attemptedCards.add(file);
    else attemptedVoucher.current = file;
    const { titularTarjeta, marcaTarjeta, bancoTarjeta, ultimosCuatro } = fields;
    const baseline = { titularTarjeta, marcaTarjeta, bancoTarjeta, ultimosCuatro };
    setPending(type); setError(undefined);
    setReadings((current) => ({ ...current, [type]: undefined }));
    onBusy(true);
    const currentRequest = () => active.current === request && !request.controller.signal.aborted
      && !live.current.processed && live.current.reservationId === reservationId && live.current.files[type] === file;
    try {
      const tipo = type === 'garantia_voucher' ? 'voucher' : 'tarjeta_enmascarada';
      const data = await scanRentalGuarantee(reservationId, file, tipo, request.controller.signal);
      if (!currentRequest()) return;
      const values = data.documento === tipo ? cardValues(data) : {};
      const amount = tipo === 'voucher' && data.documento === tipo && validAmount(data.montoGarantia) ? data.montoGarantia : null;
      const latest = live.current;
      if (autoFill && latest.autoFill) {
        const patch = emptyCardValues(values, baseline, latest.fields, latest.expectedName);
        if (Object.keys(patch).length) latest.onApply(patch);
      }
      setReadings((current) => ({ ...current, [type]: { reservationId, file, values, amount, baseline, applied: false } }));
    } catch (cause) {
      if (currentRequest()) setError({ reservationId, type, file,
        message: getApiErrorMessage(cause, 'No se pudo leer la imagen de la garantía.') });
    } finally {
      if (active.current === request) {
        active.current = null; setPending(undefined); live.current.onBusy(false);
      }
    }
  };

  useEffect(() => {
    if (!autoFill || locked || active.current) return;
    const card = files.tarjeta_credito;
    // StrictMode may immediately tear down a mount. Only start a request for the surviving render.
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      if (card && !attemptedCards.has(card) && isEvidencePhoto('tarjeta_credito', card, maxFileSizeMb)) void read('tarjeta_credito', card);
      else if (reviewedVoucher && attemptedVoucher.current !== reviewedVoucher) void read('garantia_voucher', reviewedVoucher);
    });
    return () => { cancelled = true; };
  }, [autoFill, locked, reservationId, maxFileSizeMb, files.tarjeta_credito, reviewedVoucher]);

  const currentReading = (type: DocumentType) => {
    const reading = readings[type];
    return reading && reading.reservationId === reservationId && files[type] === reading.file ? reading : undefined;
  };

  const review = (type: DocumentType) => {
    const reading = currentReading(type);
    if (!reading || reading.applied) return null;
    const { values } = reading;
    const detected = cardKeys.filter((key) => values[key] !== undefined);
    const differences = detected.filter((key) => {
      const current = fields[key]?.trim();
      if (!current) return false;
      return key === 'titularTarjeta' ? rentalPersonNameMismatch(current, values[key]!)
        : current.toLowerCase() !== values[key]!.toLowerCase();
    });
    const choices = detected.filter((key) => !fields[key]?.trim() || differences.includes(key));
    // A check approves replacing only the value visible at that moment.
    const chosen = choices.filter((key) => reading.approved?.[key] === (fields[key] ?? ''));
    const apply = () => {
      if (locked || active.current || currentReading(type) !== reading) return;
      if (autoFill) {
        if (!chosen.length) return;
        const patch: Partial<CardFields> = {};
        for (const key of chosen) patch[key] = values[key];
        onApply(patch);
        setReadings((current) => ({ ...current, [type]: { ...reading, approved: undefined } }));
        return;
      }
      if (detected.some((key) => fields[key] !== reading.baseline[key])) {
        setError({ reservationId, type, file: reading.file,
          message: 'Los datos de tarjeta cambiaron. Vuelve a leer la imagen antes de aplicar.' });
        return;
      }
      onApply(values);
      setReadings((current) => ({ ...current, [type]: { ...reading, applied: true } }));
    };
    return <div className="rental-guarantee-review" role="group" aria-label={`Datos leídos de ${type === 'garantia_voucher' ? 'voucher' : 'tarjeta'}`}>
      {!detected.length && type === 'tarjeta_credito' && <p>No se encontraron datos legibles. Completa los campos manualmente.</p>}
      {values.titularTarjeta && rentalPersonNameMismatch(expectedName, values.titularTarjeta) &&
        <p role="alert" className="rental-guarantee-warning">El titular leído no coincide con el del documento de identidad.</p>}
      {differences.length > 0 && <p role="alert" className="rental-guarantee-warning">
        La lectura difiere de los datos registrados: {differences.map((key) => metadata[key]).join(', ')}.
      </p>}
      {detected.length > 0 && <>
        {autoFill && choices.length > 0 && <p className="rental-guarantee-note">
          Marca los datos que quieras usar o corrige los campos a mano.
        </p>}
        <dl className="rental-guarantee-values">{detected.map((key) => <div key={key}>
          <dt>{metadata[key]}</dt>
          <dd>{autoFill && choices.includes(key) ? <label className="rental-guarantee-confirmation">
            <input type="checkbox" disabled={locked} checked={chosen.includes(key)}
              aria-label={`${differences.includes(key) ? 'Reemplazar' : 'Usar'} ${metadata[key]}`}
              onChange={(event) => {
                const approved = { ...reading.approved, [key]: event.target.checked ? fields[key] ?? '' : undefined };
                setReadings((current) => ({ ...current, [type]: { ...reading, approved } }));
              }} />
            {values[key]}
          </label> : values[key]}</dd>
        </div>)}</dl>
        {(!autoFill || choices.length > 0) && <button type="button" className="rental-guarantee-button"
          disabled={locked || (autoFill && !chosen.length)} onClick={apply}>Aplicar datos revisados</button>}
      </>}
    </div>;
  };

  const voucherComparison = () => {
    const local = currentReading('garantia_voucher');
    const saved = detail?.documentos.find(({ tipo }) => tipo === 'garantia_voucher');
    const verification = detail?.garantia?.voucher;
    if (!local && (files.garantia_voucher || !saved || !verification)) return null;
    if (!local && (verification!.estado === 'pendiente' || verification!.revisionDocumento !== saved!.revision)) {
      return <p role="status" className="rental-guarantee-note">Voucher guardado: verificación pendiente. Vuelve a adjuntar la foto enmascarada para verificar el monto.</p>;
    }
    const amount = local ? local.amount : verification!.estado === 'ilegible' ? null : verification!.montoLeido;
    if (!validAmount(amount)) return <p role="alert" className="rental-guarantee-warning">
      No se pudo leer el monto del voucher. Usa una imagen más clara.
    </p>;
    const prefix = local ? 'Voucher leído' : 'Voucher guardado';
    if (!validAmount(fields.montoGarantia)) return <p role="status" className="rental-guarantee-note">
      {prefix}: {formatClp(amount)}. Configura la garantía de esta categoría.
    </p>;
    const matches = amount === fields.montoGarantia;
    return <p role={matches ? 'status' : 'alert'} className={matches ? 'rental-guarantee-match' : 'rental-guarantee-warning'}>
      {prefix}: {formatClp(amount)} · {matches ? 'coincide con la garantía.' : `difiere de la garantía de ${formatClp(fields.montoGarantia)}.`}
    </p>;
  };

  const evidence = (type: DocumentType) => {
    const file = files[type];
    const saved = detail?.documentos.find(({ tipo }) => tipo === type);
    const isVoucher = type === 'garantia_voucher';
    const label = isVoucher ? 'Voucher de garantía' : 'Tarjeta de crédito o débito';
    const url = saved && reservationId !== undefined ? rentalDocumentUrl(reservationId, type) : undefined;
    const photo = file && isEvidencePhoto(type, file, maxFileSizeMb);
    const hasPreview = photo || !file && saved?.mimeType.startsWith('image/');
    return <section aria-label={label} className={`rental-guarantee-panel ${isVoucher ? 'rental-guarantee-voucher' : 'rental-guarantee-card'}`}>
      <div className="rental-guarantee-heading">
        <h4>{isVoucher ? 'Voucher' : 'Tarjeta'}</h4>
        {saved && !file && <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`Ver ${label.toLowerCase()}`}>Ver</a>}
      </div>
      <div className={`rental-guarantee-document${isVoucher && hasPreview ? ' rental-guarantee-document-with-preview' : ''}`}>
        {hasPreview && <div className="rental-guarantee-preview">
          {file ? <RentalDocumentPreview file={file} /> : <a href={url} target="_blank" rel="noopener noreferrer"
            aria-label={`Ampliar ${label.toLowerCase()}`}>
            <img src={url} alt={`Vista previa · ${label}`} loading="lazy" />
          </a>}
        </div>}
        <div className="rental-guarantee-controls">
          {isVoucher ? <div className="rental-guarantee-actions">
            <RentalDocumentPicker type={type} existing={Boolean(saved)} file={file} disabled={locked}
              onPick={(next) => {
                if (locked) return;
                if (reviewed) confirmVoucher();
                onPick(type, next);
              }} />
          </div> : <RentalCardCapture key={reservationId} maxFileSizeMb={maxFileSizeMb} disabled={locked}
            onPick={(next) => { if (!locked) onPick(type, next); }} />}
          {!isVoucher && file && !photo && <p role="alert" className="rental-guarantee-warning">
            Vuelve a preparar la foto de la tarjeta con los datos sensibles ocultos.
          </p>}
          {isVoucher && !file && <p className="rental-guarantee-note">Oculta el PAN completo y el CVV antes de adjuntar.</p>}
          {isVoucher && file?.type === 'application/pdf' && <p className="rental-guarantee-note">
            Puedes guardar el PDF. Para verificar el monto y firmar, adjunta una foto del voucher enmascarado.
          </p>}
          {isVoucher && photo && <label className="rental-guarantee-confirmation">
            <input type="checkbox" checked={reviewedVoucher === file} disabled={locked}
              onChange={(event) => confirmVoucher(event.target.checked ? file : undefined)} />
            Confirmo que el voucher no muestra el número completo ni el código de seguridad de la tarjeta.
          </label>}
          {photo && <div className="rental-guarantee-actions">
            <button type="button" className="rental-guarantee-button"
              disabled={locked || (isVoucher && reviewedVoucher !== file)} onClick={() => { void read(type, file); }}>
              {pending === type ? 'Leyendo imagen…' : `Leer ${isVoucher ? 'voucher' : 'tarjeta enmascarada'} con IA`}
            </button>
            {pending === type && <button type="button" className="rental-guarantee-button" onClick={() => {
              cancel(); setPending(undefined);
            }}>Cancelar lectura</button>}
          </div>}
          {error && error.reservationId === reservationId && error.type === type && error.file === file &&
            <p role="alert" className="rental-guarantee-error">{error.message}</p>}
          {isVoucher && voucherComparison()}
          {review(type)}
        </div>
      </div>
    </section>;
  };

  return <div className="rental-guarantee-evidence" aria-busy={Boolean(pending)}>
    <div className={`rental-guarantee-card-row${children != null ? ' rental-guarantee-with-fields' : ''}`}>
      {evidence('tarjeta_credito')}
      {children != null && <div className="rental-guarantee-fields">{children}</div>}
    </div>
    {rentalPersonNameMismatch(expectedName, fields.titularTarjeta ?? '') && <p role="alert" className="rental-guarantee-warning">
      El titular de la tarjeta no coincide con el arrendatario del documento de identidad. Verifica los datos antes de retener la garantía.
    </p>}
    {evidence('garantia_voucher')}
  </div>;
}
