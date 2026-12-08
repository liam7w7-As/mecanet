import { isPrivateRentalDocument, RENTAL_DOCUMENT_LABELS } from '@unithor/shared';
import { Camera, Eye, FilePlus2, LoaderCircle, Paperclip, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import RentalCardCapture from './RentalCardCapture';
import { rentalContractPdfUrl, rentalDocumentUrl } from '../../hooks/useRentalContracts';
import { formatBytes, INSPECTION_PHOTO_ACCEPT } from '../../lib/inspection-photos';

import type { RentalContractDetail, RentalDocumentType } from '@unithor/shared';
import type { ChangeEvent } from 'react';

const button = 'inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-brand-line px-3 py-1.5 text-xs font-semibold text-brand-primaryInk hover:bg-brand-pale disabled:opacity-50';
const publicTypes = ['manual', 'siniestro', 'advertencias'] as const satisfies readonly RentalDocumentType[];
const privateTypes = [
  'contrato_firmado', 'ci_frente', 'ci_reverso', 'licencia_frente', 'licencia_reverso',
  'tarjeta_credito', 'garantia_voucher',
] as const satisfies readonly RentalDocumentType[];

function FilePicker({ type, existing, file, disabled, onPick }: {
  type: RentalDocumentType; existing: boolean; file?: File; disabled: boolean; onPick: (file: File) => void;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0];
    event.target.value = '';
    if (selected && !disabled) onPick(selected);
  };
  return (
    <>
      <input ref={camera} type="file" hidden disabled={disabled} accept={INSPECTION_PHOTO_ACCEPT} capture="environment"
        aria-label={`Cámara · ${RENTAL_DOCUMENT_LABELS[type]}`} onChange={onChange} />
      <input ref={gallery} type="file" hidden disabled={disabled} accept={`application/pdf,${INSPECTION_PHOTO_ACCEPT}`}
        aria-label={`Archivo · ${RENTAL_DOCUMENT_LABELS[type]}`} onChange={onChange} />
      <button type="button" className={button} disabled={disabled} onClick={() => camera.current?.click()}>
        <Camera className="h-4 w-4" aria-hidden="true" /> Tomar foto
      </button>
      <button type="button" className={button} disabled={disabled} onClick={() => gallery.current?.click()}>
        <Paperclip className="h-4 w-4" aria-hidden="true" /> {existing || file ? 'Elegir otro archivo' : 'Elegir archivo'}
      </button>
    </>
  );
}

function Preview({ file }: { file: File }) {
  const [preview, setPreview] = useState('');
  useEffect(() => {
    if (!file.type.startsWith('image/') || typeof URL.createObjectURL !== 'function') return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return preview && file.type.startsWith('image/') ?
    <img src={preview} alt="Vista previa de la foto" className="max-h-36 w-full rounded-lg bg-white object-contain" /> : null;
}

export default function RentalDocumentsEditor({ detail, canEdit, canExport, pending, files, errors, onPick, onClear, onUpload }: {
  detail: RentalContractDetail; canEdit: boolean; canExport: boolean; pending: RentalDocumentType | null;
  files: Partial<Record<RentalDocumentType, File>>;
  errors: Partial<Record<RentalDocumentType, string>>;
  onPick: (type: RentalDocumentType, file: File) => void;
  onClear: (type: RentalDocumentType) => void;
  onUpload: (type: RentalDocumentType) => void;
}) {
  const sections = [
    { title: 'Documentos del arriendo', types: publicTypes },
    ...(canEdit ? [{ title: 'Documentos privados del arrendatario', types: privateTypes }] : []),
  ];
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {canExport && <a className={button} href={rentalContractPdfUrl(detail.reserva.id)} target="_blank" rel="noopener noreferrer">
          <Eye className="h-4 w-4" aria-hidden="true" /> Ver contrato PDF
        </a>}
        {canEdit && <span className="text-xs text-brand-muted">PDF, JPG, PNG o WebP · Hasta {detail.maxFileSizeMb} MB</span>}
      </div>
      {sections.map(({ title, types }) => (
        <section key={title} className="grid min-w-0 gap-2">
          <h3 className="font-bold text-brand-primaryInk">{title}</h3>
          <ul className="grid gap-2 sm:grid-cols-2">
            {types.filter((type) => canEdit || !isPrivateRentalDocument(type)).map((type) => {
              const saved = detail.documentos.find((doc) => doc.tipo === type);
              const file = files[type];
              return (
                <li key={type} className="grid min-w-0 content-start gap-2 rounded-xl border border-brand-line p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-brand-primaryInk">{RENTAL_DOCUMENT_LABELS[type]}</p>
                      <p className="text-xs text-brand-muted">{saved ? formatBytes(saved.sizeBytes) : 'Sin adjunto'}</p>
                    </div>
                    {saved && (canEdit || !isPrivateRentalDocument(type)) && <a className={button} href={rentalDocumentUrl(detail.reserva.id, type)}
                      target="_blank" rel="noopener noreferrer" aria-label={`Ver ${RENTAL_DOCUMENT_LABELS[type]}`}>
                      <Eye className="h-4 w-4" aria-hidden="true" /> Ver
                    </a>}
                  </div>
                  {canEdit && (type === 'tarjeta_credito' ? (
                    <RentalCardCapture key={detail.reserva.id} maxFileSizeMb={detail.maxFileSizeMb} disabled={pending !== null}
                      onStart={() => onClear('tarjeta_credito')}
                      onPick={(next) => onPick('tarjeta_credito', next)} />
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      <FilePicker type={type} existing={Boolean(saved)} file={file} disabled={pending !== null}
                        onPick={(next) => onPick(type, next)} />
                    </div>
                  ))}
                  {canEdit && file && <div className="grid gap-2 rounded-lg bg-brand-pale p-2">
                    <Preview key={file.name + file.lastModified} file={file} />
                    <span className="truncate text-xs text-brand-primaryInk">{file.name}</span>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className={button} disabled={pending !== null} onClick={() => onUpload(type)}>
                        {pending === type ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : <FilePlus2 className="h-4 w-4" aria-hidden="true" />}
                        {pending === type ? 'Subiendo…' : saved ? 'Reemplazar adjunto' : 'Adjuntar'}
                      </button>
                      <button type="button" disabled={pending !== null} className={button} onClick={() => onClear(type)}>
                        <X className="h-4 w-4" aria-hidden="true" /> Quitar selección
                      </button>
                    </div>
                  </div>}
                  {errors[type] && <p role="alert" className="text-xs font-semibold text-red-800">{errors[type]}</p>}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
