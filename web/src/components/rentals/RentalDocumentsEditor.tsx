import { RENTAL_ADDITIONAL_LICENSE_TYPES, RENTAL_DOCUMENT_LABELS } from '@unithor/shared';
import { Camera, Eye, FilePlus2, LoaderCircle, Paperclip, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import RentalCardCapture from './RentalCardCapture';
import { rentalIdentityCaptureForDocument } from './RentalIdentityScanner';
import { rentalResourceFileUrl, useRentalResources } from '../../hooks/useRentalConfiguration';
import { rentalContractPdfUrl, rentalDocumentUrl } from '../../hooks/useRentalContracts';
import { formatBytes, INSPECTION_PHOTO_ACCEPT } from '../../lib/inspection-photos';

import type { RentalIdentityCapture } from './RentalIdentityScanner';
import type { RentalContractDetail, RentalDocumentType } from '@unithor/shared';
import type { ChangeEvent } from 'react';

const button = 'inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-brand-line px-3 py-1.5 text-xs font-semibold text-brand-primaryInk hover:bg-brand-pale disabled:opacity-50';
const publicTypes = ['manual', 'siniestro', 'advertencias'] as const satisfies readonly RentalDocumentType[];
const privateTypes = [
  'contrato_firmado', 'ci_frente', 'ci_reverso', 'licencia_frente', 'licencia_reverso',
  'tarjeta_credito', 'garantia_voucher', 'pasaporte', ...RENTAL_ADDITIONAL_LICENSE_TYPES,
] as const satisfies readonly RentalDocumentType[];

export function RentalDocumentPicker({ type, existing, file, disabled, onPick }: {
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

export function RentalDocumentPreview({ file }: { file: File }) {
  const [preview, setPreview] = useState('');
  useEffect(() => {
    if (typeof URL.createObjectURL !== 'function') return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  if (!preview) return null;
  return <a href={preview} target="_blank" rel="noopener noreferrer" aria-label={`Ampliar ${file.name}`}>
    {file.type.startsWith('image/') ? <img src={preview} alt="Vista previa de la foto" className="max-h-36 w-full rounded-lg bg-white object-contain" /> : 'Ver PDF'}
  </a>;
}

export default function RentalDocumentsEditor({ detail, canEdit, canExport, pending, files, errors, onPick, onClear, onUpload,
  canReadPrivate = canEdit, canEditType = () => canEdit, selected, onSelect, onScan }: {
  detail: Pick<RentalContractDetail, 'campos' | 'documentos' | 'maxFileSizeMb'> & { reserva?: RentalContractDetail['reserva'] }; canEdit: boolean; canExport: boolean; pending: RentalDocumentType | null;
  files: Partial<Record<RentalDocumentType, File>>;
  errors: Partial<Record<RentalDocumentType, string>>;
  onPick: (type: RentalDocumentType, file: File) => void;
  onScan?: (capture: RentalIdentityCapture) => void;
  onClear: (type: RentalDocumentType) => void;
  onUpload?: (type: RentalDocumentType) => void;
  canReadPrivate?: boolean;
  canEditType?: (type: RentalDocumentType) => boolean;
  selected?: number[];
  onSelect?: (ids: number[]) => void;
}) {
  const resources = useRentalResources(true);
  const active = (resources.data?.items ?? []).filter(({ activo }) => activo);
  const selectedIds = selected ?? active.filter(({ envios }) => envios.includes('entrega')).map(({ id }) => id);
  const pickDocument = (type: RentalDocumentType, file: File) => {
    onPick(type, file);
    if (!onScan || file.size > detail.maxFileSizeMb * 1024 * 1024) return;
    const capture = rentalIdentityCaptureForDocument(type, file);
    if (capture) onScan(capture);
  };
  const sections = [
    { title: 'Adjuntos anteriores del arriendo', types: publicTypes.filter((type) => detail.documentos.some(({ tipo }) => tipo === type)), private: false },
    ...(canReadPrivate ? [{
      title: 'Documentos privados del arrendatario',
      types: privateTypes.filter((type) => detail.documentos.some(({ tipo }) => tipo === type) || canEdit
        && (!type.startsWith('licencia_extra_') || detail.campos.conductoresAdicionales.some(({ documentoLicencia }) => documentoLicencia === type))),
      private: true,
    }] : []),
  ];
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {canExport && detail.reserva && <a className={button} href={rentalContractPdfUrl(detail.reserva.id)} target="_blank" rel="noopener noreferrer">
          <Eye className="h-4 w-4" aria-hidden="true" /> Ver contrato PDF
        </a>}
        {canEdit && <span className="text-xs text-brand-muted">PDF, JPG, PNG o WebP · Hasta {detail.maxFileSizeMb} MB</span>}
      </div>
      <section className="grid gap-2">
        <h3 className="font-bold text-brand-primaryInk">Documentos del arriendo</h3>
        <p className="text-sm">Se adjuntarán al correo de entrega junto con el contrato firmado.</p>
        {resources.isError && <p role="alert">No se pudo cargar la biblioteca. <button type="button" onClick={() => void resources.refetch()}>Reintentar</button></p>}
        {resources.isSuccess && !active.length && <p>No hay documentos activos en la biblioteca de Rent a Car.</p>}
        {onSelect && active.some(({ id }) => !selectedIds.includes(id)) && <label className="grid gap-1 text-sm">
          Añadir documento para el cliente
          <select value="" className="min-h-10 rounded-lg border border-brand-line px-2" disabled={pending !== null || selectedIds.length >= 30}
            onChange={(event) => {
              const id = Number(event.target.value);
              if (id > 0) onSelect([...selectedIds, id]);
            }}>
            <option value="">Selecciona un documento de la biblioteca</option>
            {active.filter(({ id }) => !selectedIds.includes(id)).map(({ id, nombre }) => <option value={id} key={id}>{nombre}</option>)}
          </select>
        </label>}
        <ul className="grid gap-1">
          {selectedIds.map((id) => {
            const item = active.find((resource) => resource.id === id);
            return <li key={id} className="flex flex-wrap items-center gap-2 text-sm">
              {item ? <a href={rentalResourceFileUrl(id)} target="_blank" rel="noreferrer" className="underline">{item.nombre}</a>
                : resources.isSuccess ? <span>Documento {id} no disponible</span> : null}
              {onSelect && <button type="button" className={button} disabled={pending !== null}
                onClick={() => onSelect(selectedIds.filter((value) => value !== id))}>Quitar {item?.nombre ?? `documento ${id}`}</button>}
            </li>;
          })}
        </ul>
      </section>
      {sections.filter(({ types }) => types.length > 0).map(({ title, types, private: isPrivate }) => (
        <section key={title} className="grid min-w-0 gap-2">
          <h3 className="font-bold text-brand-primaryInk">{title}</h3>
          <ul className="grid gap-2 sm:grid-cols-2">
            {types.map((type) => {
              const saved = detail.documentos.find((doc) => doc.tipo === type);
              const file = files[type];
              const editable = isPrivate && canEditType(type);
              const driver = detail.campos.conductoresAdicionales.find(({ documentoLicencia }) => documentoLicencia === type);
              return (
                <li key={type} className="grid min-w-0 content-start gap-2 rounded-xl border border-brand-line p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-brand-primaryInk">{RENTAL_DOCUMENT_LABELS[type]}</p>
                      {driver && <p className="text-xs">{driver.nombre}</p>}
                      {saved && <p className="text-xs text-brand-muted">{formatBytes(saved.sizeBytes)}</p>}
                    </div>
                    {saved && detail.reserva && <a className={button} href={rentalDocumentUrl(detail.reserva.id, type)}
                      target="_blank" rel="noopener noreferrer" aria-label={`Ver ${RENTAL_DOCUMENT_LABELS[type]}`}>
                      <Eye className="h-4 w-4" aria-hidden="true" /> Ver
                    </a>}
                  </div>
                  {detail.reserva && saved?.mimeType.startsWith('image/') && !file && <img className="h-24 max-w-full rounded-lg object-contain object-left"
                    loading="lazy" src={rentalDocumentUrl(detail.reserva.id, type)} alt={`Vista previa · ${RENTAL_DOCUMENT_LABELS[type]}`} />}
                  {editable && (!saved || file) && (type === 'tarjeta_credito' ? (
                    <RentalCardCapture key={detail.reserva?.id} maxFileSizeMb={detail.maxFileSizeMb} disabled={pending !== null}
                      onStart={() => onClear('tarjeta_credito')}
                      onPick={(next) => onPick('tarjeta_credito', next)} />
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      <RentalDocumentPicker type={type} existing={Boolean(saved)} file={file} disabled={pending !== null}
                        onPick={(next) => pickDocument(type, next)} />
                    </div>
                  ))}
                  {editable && file && <div className="grid gap-2 rounded-lg bg-brand-pale p-2">
                    <RentalDocumentPreview key={file.name + file.lastModified} file={file} />
                    <span className="truncate text-xs text-brand-primaryInk">{file.name}</span>
                    <div className="flex flex-wrap gap-2">
                      {onUpload && <button type="button" className={button} disabled={pending !== null} onClick={() => onUpload(type)}>
                        {pending === type ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : <FilePlus2 className="h-4 w-4" aria-hidden="true" />}
                        {pending === type ? 'Subiendo…' : saved ? 'Reemplazar adjunto' : 'Adjuntar'}
                      </button>}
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
