import { rentalPersonNameMismatch } from '@unithor/shared';
import { useEffect, useRef, useState } from 'react';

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
  reservationId: number; file: File; data: RentalGuaranteeScanResult; baseline: CardFields; applied: boolean;
};
const cardKeys = Object.keys(metadata) as Array<keyof CardFields>;
const validAmount = (value: number | null): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 999_999_999;

// An explicit allowlist keeps amounts and any unexpected sensitive keys out of onApply.
function cardValues(data: RentalGuaranteeScanResult): Partial<CardFields> {
  const values: Partial<CardFields> = {};
  for (const key of cardKeys) {
    const value = data[key]?.trim();
    if (value && (key !== 'ultimosCuatro' || /^\d{4}$/.test(value))) values[key] = value;
  }
  return values;
}

export default function RentalGuaranteeEvidence({ detail, files, fields, expectedName, disabled, onPick, onApply, onBusy, children }: {
  detail: RentalContractDetail; files: Partial<Record<DocumentType, File>>;
  fields: GuaranteeFields; expectedName: string; disabled: boolean;
  onPick: (type: DocumentType, file: File) => void;
  onApply: (fields: Partial<CardFields>) => void;
  onBusy: (busy: boolean) => void;
  children?: ReactNode;
}) {
  const reservationId = detail.reserva.id;
  const active = useRef<{ controller: AbortController; reservationId: number; type: DocumentType; file: File } | null>(null);
  const busyCallback = useRef(onBusy);
  busyCallback.current = onBusy;
  const live = useRef({ reservationId, files });
  live.current = { reservationId, files };
  const [pending, setPending] = useState<DocumentType>();
  const [error, setError] = useState<{ reservationId: number; type: DocumentType; file: File; message: string }>();
  const [reviewedVoucher, setReviewedVoucher] = useState<File>();
  const [readings, setReadings] = useState<Partial<Record<DocumentType, Reading>>>({});

  useEffect(() => {
    setReadings({}); setReviewedVoucher(undefined); setError(undefined); setPending(undefined);
    return () => {
      const request = active.current;
      active.current = null;
      request?.controller.abort();
      if (request) busyCallback.current(false);
    };
  }, [reservationId]);

  useEffect(() => {
    const request = active.current;
    if (request && files[request.type] !== request.file) {
      active.current = null; request.controller.abort(); setPending(undefined); busyCallback.current(false);
    }
  }, [files.tarjeta_credito, files.garantia_voucher]);

  const read = async (type: DocumentType, file: File) => {
    if (disabled || active.current || files[type] !== file || (type === 'garantia_voucher' && reviewedVoucher !== file)) return;
    const request = { controller: new AbortController(), reservationId, type, file };
    active.current = request;
    const baseline = { ...fields };
    setPending(type); setError(undefined);
    setReadings((current) => ({ ...current, [type]: undefined }));
    busyCallback.current(true);
    const currentRequest = () => active.current === request && !request.controller.signal.aborted
      && live.current.reservationId === reservationId && live.current.files[type] === file;
    try {
      const data = await scanRentalGuarantee(reservationId, file,
        type === 'garantia_voucher' ? 'voucher' : 'tarjeta_enmascarada', request.controller.signal);
      if (!currentRequest()) return;
      const values = cardValues(data);
      const safeData: RentalGuaranteeScanResult = {
        documento: data.documento, titularTarjeta: values.titularTarjeta ?? null, marcaTarjeta: values.marcaTarjeta ?? null,
        bancoTarjeta: values.bancoTarjeta ?? null, ultimosCuatro: values.ultimosCuatro ?? null,
        montoGarantia: type === 'garantia_voucher' && validAmount(data.montoGarantia) ? data.montoGarantia : null,
      };
      setReadings((current) => ({ ...current, [type]: { reservationId, file, data: safeData, baseline, applied: false } }));
    } catch (cause) {
      if (currentRequest()) setError({ reservationId, type, file,
        message: getApiErrorMessage(cause, 'No se pudo leer la imagen de la garantía.') });
    } finally {
      if (active.current === request) {
        active.current = null; setPending(undefined); busyCallback.current(false);
      }
    }
  };

  const currentReading = (type: DocumentType) => {
    const reading = readings[type];
    return reading?.reservationId === reservationId && files[type] === reading.file ? reading : undefined;
  };

  const review = (type: DocumentType) => {
    const reading = currentReading(type);
    if (!reading || reading.applied) return null;
    const { data } = reading;
    const values = cardValues(data);
    const detected = cardKeys.filter((key) => values[key] !== undefined);
    const differences = detected.filter((key) => {
      const current = fields[key];
      if (!current) return false;
      return key === 'titularTarjeta' ? rentalPersonNameMismatch(current, values[key]!)
        : current.toLowerCase() !== values[key]!.toLowerCase();
    });
    return <div className="rental-guarantee-review" role="group" aria-label={`Datos leídos de ${type === 'garantia_voucher' ? 'voucher' : 'tarjeta'}`}>
      {!detected.length && type === 'tarjeta_credito' && <p>No se encontraron datos legibles. Completa los campos manualmente.</p>}
      {data.titularTarjeta && rentalPersonNameMismatch(expectedName, data.titularTarjeta) &&
        <p role="alert" className="rental-guarantee-warning">El titular leído no coincide con el del documento de identidad.</p>}
      {differences.length > 0 && <p role="alert" className="rental-guarantee-warning">
        La lectura difiere de los datos registrados: {differences.map((key) => metadata[key]).join(', ')}.
      </p>}
      {detected.length > 0 && <>
        <dl className="rental-guarantee-values">{detected.map((key) => <div key={key}>
          <dt>{metadata[key]}</dt><dd>{values[key]}</dd>
        </div>)}</dl>
        <button type="button" className="rental-guarantee-button" disabled={disabled || Boolean(pending)} onClick={() => {
          if (disabled || active.current || currentReading(type) !== reading) return;
          if (detected.some((key) => fields[key] !== reading.baseline[key])) {
            setError({ reservationId, type, file: reading.file,
              message: 'Los datos de tarjeta cambiaron. Vuelve a leer la imagen antes de aplicar.' });
            return;
          }
          onApply(values);
          setReadings((current) => ({ ...current, [type]: { ...reading, applied: true } }));
        }}>Aplicar datos revisados</button>
      </>}
    </div>;
  };

  const voucherComparison = () => {
    const local = currentReading('garantia_voucher');
    const saved = detail.documentos.find(({ tipo }) => tipo === 'garantia_voucher');
    const verification = detail.garantia?.voucher;
    if (!local && (files.garantia_voucher || !saved || !verification)) return null;
    if (!local && (verification!.estado === 'pendiente' || verification!.revisionDocumento !== saved!.revision)) {
      return <p role="status" className="rental-guarantee-note">Voucher guardado: verificación pendiente.</p>;
    }
    const amount = local ? local.data.montoGarantia : verification!.estado === 'ilegible' ? null : verification!.montoLeido;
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
    const saved = detail.documentos.find(({ tipo }) => tipo === type);
    const isVoucher = type === 'garantia_voucher';
    const label = isVoucher ? 'Voucher de garantía' : 'Tarjeta de crédito o débito';
    const locked = disabled || Boolean(pending);
    const url = saved ? rentalDocumentUrl(reservationId, type) : undefined;
    const hasPreview = file?.type.startsWith('image/') || !file && saved?.mimeType.startsWith('image/');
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
                setReviewedVoucher(undefined);
                setReadings((current) => ({ ...current, garantia_voucher: undefined }));
                onPick(type, next);
              }} />
          </div> : <RentalCardCapture key={reservationId} maxFileSizeMb={detail.maxFileSizeMb} disabled={locked}
            onPick={(next) => { if (!locked) onPick(type, next); }} />}
          {isVoucher && !file && <p className="rental-guarantee-note">Oculta el PAN completo y el CVV antes de adjuntar.</p>}
          {isVoucher && file?.type.startsWith('image/') && <label className="rental-guarantee-confirmation">
            <input type="checkbox" checked={reviewedVoucher === file} disabled={locked}
              onChange={(event) => {
                setReviewedVoucher(event.target.checked ? file : undefined);
                if (!event.target.checked) setReadings((current) => ({ ...current, garantia_voucher: undefined }));
              }} />
            Confirmo que el voucher no muestra el número completo ni el código de seguridad de la tarjeta.
          </label>}
          {file?.type.startsWith('image/') && <div className="rental-guarantee-actions">
            <button type="button" className="rental-guarantee-button"
              disabled={locked || (isVoucher && reviewedVoucher !== file)} onClick={() => { void read(type, file); }}>
              {pending === type ? 'Leyendo imagen…' : `Leer ${isVoucher ? 'voucher' : 'tarjeta enmascarada'} con IA`}
            </button>
            {pending === type && <button type="button" className="rental-guarantee-button" onClick={() => {
              const request = active.current;
              active.current = null; request?.controller.abort(); setPending(undefined);
              if (request) busyCallback.current(false);
            }}>Cancelar lectura</button>}
          </div>}
          {error?.reservationId === reservationId && error.type === type && error.file === file &&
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
