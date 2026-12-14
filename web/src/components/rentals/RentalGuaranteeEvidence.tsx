import { rentalPersonNameMismatch } from '@unithor/shared';
import { useEffect, useRef, useState } from 'react';

import RentalCardCapture from './RentalCardCapture';
import { RentalDocumentPicker, RentalDocumentPreview } from './RentalDocumentsEditor';
import { rentalDocumentUrl } from '../../hooks/useRentalContracts';
import { scanRentalGuarantee } from '../../hooks/useRentalIdentityScan';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp } from '../../lib/formatters';

import type { RentalContractDetail, RentalContractFields, RentalGuaranteeScanResult } from '@unithor/shared';

const metadata = {
  titularTarjeta: 'Titular', marcaTarjeta: 'Marca', bancoTarjeta: 'Banco',
  ultimosCuatro: 'Últimos cuatro dígitos', montoGarantia: 'Monto',
} as const;
type DocumentType = 'tarjeta_credito' | 'garantia_voucher';
type GuaranteeFields = Pick<RentalContractFields, keyof typeof metadata>;
const documentTypes = ['garantia_voucher', 'tarjeta_credito'] as const;

export default function RentalGuaranteeEvidence({ detail, files, fields, expectedName, disabled, onPick, onApply, onBusy }: {
  detail: RentalContractDetail; files: Partial<Record<DocumentType, File>>;
  fields: GuaranteeFields; expectedName: string; disabled: boolean;
  onPick: (type: DocumentType, file: File) => void;
  onApply: (fields: Partial<GuaranteeFields>) => void;
  onBusy: (busy: boolean) => void;
}) {
  const active = useRef<AbortController | null>(null);
  const [pending, setPending] = useState<DocumentType>();
  const [error, setError] = useState('');
  const [reviewedVoucher, setReviewedVoucher] = useState<File>();
  const [reading, setReading] = useState<{ type: DocumentType; file: File; data: RentalGuaranteeScanResult }>();
  useEffect(() => () => active.current?.abort(), []);

  const read = async (type: DocumentType, file: File) => {
    if (disabled || active.current || (type === 'garantia_voucher' && reviewedVoucher !== file)) return;
    const controller = new AbortController();
    active.current = controller;
    setPending(type); setError(''); setReading(undefined); onBusy(true);
    try {
      const data = await scanRentalGuarantee(detail.reserva.id, file, type === 'garantia_voucher' ? 'voucher' : 'tarjeta_enmascarada', controller.signal);
      if (!controller.signal.aborted) setReading({ type, file, data });
    } catch (cause) {
      if (!controller.signal.aborted) setError(getApiErrorMessage(cause, 'No se pudo leer la imagen de la garantía.'));
    } finally {
      if (!controller.signal.aborted) { active.current = null; setPending(undefined); onBusy(false); }
    }
  };

  const result = reading && files[reading.type] === reading.file ? reading.data : undefined;
  const differences = (Object.keys(metadata) as Array<keyof GuaranteeFields>).filter((key) => {
    const captured = result?.[key];
    const current = fields[key];
    if (captured == null || current == null || current === '') return false;
    return key === 'titularTarjeta' ? rentalPersonNameMismatch(String(current), String(captured))
      : String(current).toLowerCase() !== String(captured).toLowerCase();
  });
  const detected = (Object.keys(metadata) as Array<keyof GuaranteeFields>)
    .filter((key) => result?.[key] !== null && result?.[key] !== undefined);
  return <div className="grid gap-3 sm:grid-cols-2">
    {documentTypes.map((type) => {
      const file = files[type];
      const saved = detail.documentos.find(({ tipo }) => tipo === type);
      const label = type === 'garantia_voucher' ? 'Voucher de garantía' : 'Tarjeta de crédito o débito';
      return <section key={type} className="grid content-start gap-2 rounded-xl border border-brand-line p-3">
        <h4 className="text-sm font-semibold text-brand-primaryInk">{label}</h4>
        {saved && !file && <a className="underline" href={rentalDocumentUrl(detail.reserva.id, type)} target="_blank" rel="noreferrer">Ver {label.toLowerCase()}</a>}
        {type === 'garantia_voucher' ? <>
          <p className="text-xs">Usa un voucher con datos de tarjeta enmascarados.</p>
          <div className="flex flex-wrap gap-2"><RentalDocumentPicker type={type} existing={Boolean(saved)} file={file}
            disabled={disabled || Boolean(pending)} onPick={(next) => onPick(type, next)} /></div>
        </> : <RentalCardCapture maxFileSizeMb={detail.maxFileSizeMb} disabled={disabled || Boolean(pending)}
          onPick={(next) => onPick(type, next)} />}
        {file && <RentalDocumentPreview file={file} />}
        {type === 'garantia_voucher' && file?.type.startsWith('image/') &&
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={reviewedVoucher === file} disabled={disabled || Boolean(pending)}
              onChange={(event) => setReviewedVoucher(event.target.checked ? file : undefined)} />
            Confirmo que el voucher no muestra el número completo ni el código de seguridad de la tarjeta.
          </label>}
        {file?.type.startsWith('image/') && <button type="button" className="insights-secondary justify-self-start"
          disabled={disabled || Boolean(pending) || (type === 'garantia_voucher' && reviewedVoucher !== file)}
          onClick={() => { void read(type, file); }}>
          {pending === type ? 'Leyendo imagen…' : `Leer ${type === 'garantia_voucher' ? 'voucher' : 'tarjeta enmascarada'} con IA`}
        </button>}
      </section>;
    })}
    {rentalPersonNameMismatch(expectedName, fields.titularTarjeta ?? '') && <p role="alert" className="text-sm text-amber-900 sm:col-span-2">
      El titular de la tarjeta no coincide con el arrendatario del documento de identidad. Verifica los datos antes de retener la garantía.
    </p>}
    {error && <p role="alert" className="text-sm text-red-800 sm:col-span-2">{error}</p>}
    {result && <section className="grid gap-2 rounded-xl bg-brand-pale p-3 text-sm sm:col-span-2">
      <h4 className="font-semibold">Revisar datos leídos</h4>
      {!detected.length && <p>No se encontraron datos legibles para comparar. Puedes completar los campos manualmente.</p>}
      {result.titularTarjeta && rentalPersonNameMismatch(expectedName, result.titularTarjeta) &&
        <p role="alert" className="text-amber-900">El titular leído no coincide con el del documento de identidad.</p>}
      {reading?.type === 'garantia_voucher' && !result.titularTarjeta &&
        <p>No se leyó un titular en el voucher; verifica el nombre con la tarjeta o el documento.</p>}
      {differences.length > 0 && <p role="alert" className="text-amber-900">
        La lectura difiere de los datos registrados: {differences.map((key) => metadata[key]).join(', ')}.
      </p>}
      {detected.map((key) => <p key={key}>{metadata[key]}: {key === 'montoGarantia' ? formatClp(result.montoGarantia!) : result[key]}</p>)}
      {detected.length > 0 && <button type="button" className="insights-secondary justify-self-start" disabled={disabled}
        onClick={() => {
          const { documento: _documento, ...values } = result;
          onApply(Object.fromEntries(Object.entries(values).filter(([, value]) => value !== null)));
          setReading(undefined);
        }}>Aplicar datos revisados</button>}
    </section>}
  </div>;
}
