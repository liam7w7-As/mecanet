import { FLEET_REQUIRED_DOCUMENTS, formatChilePatente, getFleetRequiredDocumentSummary, getFleetRequiredDocumentType } from '@unithor/shared';
import {
  AlertCircle,
  CalendarDays,
  Camera,
  Car,
  Download,
  Eye,
  FileClock,
  FilePlus2,
  FileText,
  Fuel,
  Gauge,
  Hash,
  MapPin,
  Pencil,
  Plus,
  Settings2,
  Trash2,
  Upload,
  UserRound,
  Wrench,
  X,
} from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import FleetDocumentFormModal from './FleetDocumentFormModal';
import FleetDocumentVersionsModal from './FleetDocumentVersionsModal';
import FleetExpiryBadge from './FleetExpiryBadge';
import FleetVehicleFormModal from './FleetVehicleFormModal';
import FleetVehicleStatusBadge from './FleetVehicleStatusBadge';
import {
  fleetDocumentFileUrl,
  useDeleteFleetDocumentMutation,
  useDeleteFleetVehiclePhotoMutation,
  useFleetVehicle,
  useUploadFleetVehiclePhotoMutation,
} from '../../hooks/useFleetVehicles';
import { useModalOverlay } from '../../hooks/useModalOverlay';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatDate } from '../../lib/formatters';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';
import ModalHeader from '../common/ModalHeader';

import type { FleetDocument } from '../../types/entities';
import type { LucideIcon } from 'lucide-react';

const formatKilometres = (value: number | null): string =>
  value === null ? 'Sin registrar' : `${new Intl.NumberFormat('es-CL').format(value)} km`;

const fuelLabels: Record<string, string> = {
  bencina: 'Bencina',
  diesel: 'Diésel',
  hibrido: 'Híbrido',
  electrico: 'Eléctrico',
  gas: 'Gas',
};

const transmissionLabels: Record<string, string> = {
  manual: 'Manual',
  automatica: 'Automática',
  cvt: 'CVT',
};

const formatFleetOption = (value: string | null, labels: Record<string, string>): string =>
  value ? (labels[value] ?? value) : 'Sin registrar';

const formatBytes = (bytes: number | null): string => {
  if (bytes === null) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const Fact = ({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: string }) => (
  <div className="min-w-0 border-b border-brand-line py-3">
    <dt className="flex items-center gap-2 text-xs text-brand-muted">
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {label}
    </dt>
    <dd className="mt-1.5 break-words text-sm font-medium text-brand-ink">{value}</dd>
  </div>
);

const ProfileSkeleton = () => (
  <div className="space-y-5 p-6" role="status" aria-label="Cargando ficha del vehículo de flota">
    <div className="h-16 w-2/3 animate-pulse rounded bg-brand-pale" />
    <div className="h-16 animate-pulse rounded bg-brand-pale" />
    <div className="h-52 animate-pulse rounded bg-brand-pale" />
  </div>
);

interface DeleteDocumentDialogProps {
  document: FleetDocument;
  isPending: boolean;
  error: unknown;
  onClose: () => void;
  onConfirm: () => void;
}

const DeleteDocumentDialog = ({
  document,
  isPending,
  error,
  onClose,
  onConfirm,
}: DeleteDocumentDialogProps) => {
  const setPanelNode = useModalOverlay({ isOpen: true, onClose, isPending });

  return createPortal(
    <div className="reference-modal-overlay fleet-overlay fixed inset-0 z-[70] flex items-center justify-center">
      <button type="button" className="fixed inset-0" aria-label="Cancelar eliminación del documento"
        onClick={onClose} tabIndex={-1} disabled={isPending} />
      <section className="reference-dialog fleet-panel fleet-remove" role="dialog" aria-modal="true"
        ref={setPanelNode} tabIndex={-1} aria-labelledby="delete-fleet-document-title" aria-busy={isPending}>
        <ModalHeader id="delete-fleet-document-title" title="Eliminar documento" badge={<Trash2 aria-hidden="true" />}
          onClose={onClose} closeDisabled={isPending} />
        <div className="fleet-scroll">
          <p>Se ocultará <strong>{document.nombre}</strong> de la ficha. El archivo y sus versiones se conservan internamente para auditoría.</p>
          {Boolean(error) && <p role="alert">{getApiErrorMessage(error, 'No fue posible eliminar el documento.')}</p>}
        </div>
        <footer className="fleet-footer">
          <button type="button" onClick={onClose} disabled={isPending}>Cancelar</button>
          <button type="button" className="fleet-danger" onClick={onConfirm} disabled={isPending}>
            {isPending ? 'Eliminando...' : 'Eliminar'}
          </button>
        </footer>
      </section>
    </div>, window.document.body,
  );
};

interface FleetVehicleDetailProps {
  vehicleId: number;
  showOwner?: boolean;
  onClose: () => void;
}

export const FleetVehicleDetail = ({ vehicleId, showOwner = false, onClose }: FleetVehicleDetailProps) => {
  const profileId = useId();
  const [activeTab, setActiveTab] = useState<'data' | 'documents'>('data');
  const user = useAuthStore((state) => state.user);
  const vehicleQuery = useFleetVehicle(vehicleId);
  const deleteDocumentMutation = useDeleteFleetDocumentMutation(vehicleId);
  const uploadPhotoMutation = useUploadFleetVehiclePhotoMutation();
  const deletePhotoMutation = useDeleteFleetVehiclePhotoMutation();
  const [selectedPhotoFile, setSelectedPhotoFile] = useState<File | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [isPhotoSaving, setIsPhotoSaving] = useState(false);
  const photoSavingRef = useRef(false);
  const [isEditingVehicle, setIsEditingVehicle] = useState(false);
  const [documentForm, setDocumentForm] = useState<{ document?: FleetDocument; initialName?: string } | null>(null);
  const [versionsDocument, setVersionsDocument] = useState<FleetDocument | null>(null);
  const [deleteDocument, setDeleteDocument] = useState<FleetDocument | null>(null);

  const canCreateFleet = Boolean(user && hasUserPermission(user, 'flota', 'create'));
  const canUpdateFleet = Boolean(user && hasUserPermission(user, 'flota', 'update'));
  const canDeleteFleet = Boolean(user && hasUserPermission(user, 'flota', 'delete'));
  const canViewOwner = user?.role === 'admin' || user?.role === 'desarrollador';

  const closeControl = (
    <button
      type="button"
      onClick={onClose}
      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-brand-muted transition-colors hover:bg-brand-pale hover:text-brand-primaryInk focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-primary"
      aria-label="Cerrar ficha"
      title="Cerrar ficha"
    >
      <X className="h-5 w-5" aria-hidden="true" />
    </button>
  );

  const savePhoto = async (file?: File): Promise<void> => {
    if (!canUpdateFleet || photoSavingRef.current || !vehicleQuery.data) return;
    if (file && (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024)) {
      setPhotoError('Seleccione una foto JPG, PNG o WebP de hasta 8 MB.');
      return;
    }
    photoSavingRef.current = true;
    setIsPhotoSaving(true);
    setPhotoError(null);
    setSelectedPhotoFile(file ?? null);
    try {
      if (file) {
        await uploadPhotoMutation.mutateAsync({ id: vehicleQuery.data.id, file });
      } else {
        await deletePhotoMutation.mutateAsync(vehicleQuery.data.id);
      }
      setSelectedPhotoFile(null);
    } catch (error) {
      setPhotoError(getApiErrorMessage(error, 'No fue posible guardar la foto. Intente nuevamente.'));
    } finally {
      photoSavingRef.current = false;
      setIsPhotoSaving(false);
    }
  };

  if (vehicleQuery.isPending || vehicleQuery.isError || !vehicleQuery.data) {
    return (
      <div className="fleet-loading min-h-0 overflow-y-auto">
        <header className="flex items-center justify-between border-b border-brand-line bg-brand-page px-5 py-3 text-brand-ink">
          <p className="text-sm font-semibold">Ficha del vehículo de flota</p>
          {closeControl}
        </header>
        {vehicleQuery.isPending ? (
          <ProfileSkeleton />
        ) : (
          <div
            className="m-5 flex items-start gap-3 rounded-lg bg-brand-coralPale p-5 text-sm text-brand-coralInk"
            role="alert"
          >
            <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
            {getApiErrorMessage(
              vehicleQuery.error,
              'No fue posible cargar la ficha del vehículo de flota.',
            )}
          </div>
        )}
      </div>
    );
  }

  const vehicle = vehicleQuery.data;
  const summary = vehicle.documentSummary;
  const requiredSummary = getFleetRequiredDocumentSummary(vehicle.documents);
  const additionalDocuments = vehicle.documents.filter((document) => getFleetRequiredDocumentType(document.nombre) === null);
  const displayName = [vehicle.marca, vehicle.modelo, vehicle.ano].filter(Boolean).join(' · ');

  const confirmDeleteDocument = (): void => {
    if (!deleteDocument || !canDeleteFleet || deleteDocumentMutation.isPending) return;
    deleteDocumentMutation.mutate(deleteDocument.id, {
      onSuccess: () => setDeleteDocument(null),
    });
  };

  const renderDocument = (document: FleetDocument) => (
    <li
      key={document.id}
      className="fleet-document-row"
    >
      <div className="fleet-document-row-heading flex min-w-0 flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-pale text-brand-primaryInk">
            <FileText className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="break-words text-sm font-semibold text-brand-ink">
              {document.nombre}
            </p>
            <p className="mt-0.5 truncate text-xs text-brand-muted">
              {document.referencia ? `Ref. ${document.referencia}` : 'Sin referencia'}
              {document.version > 0 ? ` · v${document.version}` : ''}
            </p>
          </div>
        </div>
        {getFleetRequiredDocumentType(document.nombre) && !document.fechaVencimiento ? <span className="fleet-pending">Fecha de vencimiento pendiente</span> : <FleetExpiryBadge className="fleet-validity" expiry={document.expiry} />}
      </div>

      <div className="fleet-document-row-dates mt-3 grid grid-cols-2 gap-2 rounded-lg bg-brand-pale/40 px-3 py-2 text-xs text-brand-muted">
        <p>
          <span className="block text-[11px] uppercase">Emisión</span>
          <span className="font-medium text-brand-ink">
            {document.fechaEmision ? formatDate(document.fechaEmision) : 'Sin fecha'}
          </span>
        </p>
        <p>
          <span className="block text-[11px] uppercase">Vencimiento</span>
          <span className="font-medium text-brand-ink">
            {document.fechaVencimiento
              ? formatDate(document.fechaVencimiento)
              : getFleetRequiredDocumentType(document.nombre) ? 'Pendiente de informar' : 'Sin vencimiento'}
          </span>
        </p>
      </div>

      <div className="fleet-document-row-actions mt-3 flex flex-wrap items-center gap-2 border-t border-brand-line pt-3">
        {document.tieneArchivo ? (
          <>
            <span className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-brand-muted">
              <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate" title={document.archivoNombre ?? undefined}>
                {document.archivoNombre}
              </span>
              {document.sizeBytes !== null ? (
                <span className="shrink-0">{formatBytes(document.sizeBytes)}</span>
              ) : null}
            </span>
            <a
              href={fleetDocumentFileUrl(vehicleId, document.id)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-brand-line px-2 text-xs font-semibold text-brand-ink hover:bg-brand-pale"
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" /> Ver
            </a>
            <a
              href={fleetDocumentFileUrl(vehicleId, document.id, { download: true })}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-brand-line px-2 text-xs font-semibold text-brand-ink hover:bg-brand-pale"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" /> Descargar
            </a>
          </>
        ) : (
          <span className="flex min-w-0 flex-1 items-center gap-1.5 text-xs font-medium text-brand-muted">
            <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> Sin archivo
          </span>
        )}

        {document.version > 0 && (
          <button
            type="button"
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-brand-line px-2 text-xs font-semibold text-brand-ink hover:bg-brand-pale"
            onClick={() => setVersionsDocument(document)}
          >
            <FileClock className="h-3.5 w-3.5" aria-hidden="true" /> Versiones
          </button>
        )}
        {canUpdateFleet && (
          <button
            type="button"
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-brand-line px-2 text-xs font-semibold text-brand-ink hover:bg-brand-pale"
            onClick={() => setDocumentForm({ document })}
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Editar
          </button>
        )}
        {canDeleteFleet && (
          <button
            type="button"
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-brand-line px-2 text-xs font-semibold text-brand-coralInk hover:bg-brand-coralPale"
            onClick={() => {
              deleteDocumentMutation.reset();
              setDeleteDocument(document);
            }}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Eliminar
          </button>
        )}
      </div>

      {document.notas && (
        <p className="fleet-document-row-notes mt-2 whitespace-pre-line break-words border-t border-brand-line pt-2 text-xs text-brand-muted">
          {document.notas}
        </p>
      )}
    </li>
  );

  return (
    <div className="fleet-panel fleet-sheet">
      <ModalHeader
        id={`${profileId}-title`}
        title={formatChilePatente(vehicle.patente)}
        eyebrow="Flota interna"
        description={<>
          <span>{`${displayName || 'Vehículo de flota sin descripción técnica'}${vehicle.codigoInterno ? ` · Código ${vehicle.codigoInterno}` : ''}`}</span>
          {showOwner && canViewOwner && <span className="block">Propietario: {vehicle.propietario ?? 'Sin registrar'}</span>}
        </>}
        badge={<Car aria-hidden="true" />}
        onClose={onClose}
        closeLabel="Cerrar ficha"
      >
        <FleetVehicleStatusBadge status={vehicle.estadoOperativo} />
      </ModalHeader>
      <div className="fleet-toolbar">
        <div role="tablist" aria-label="Información de flota">
          {([
            { id: 'data', label: 'Ficha', icon: Car },
            { id: 'documents', label: 'Documentos', icon: FileText },
          ] as const).map(({ id, label, icon: Icon }) => (
            <button key={id} id={`${profileId}-${id}-tab`} type="button" role="tab"
              aria-selected={activeTab === id} aria-controls={`${profileId}-${id}-panel`}
              tabIndex={activeTab === id ? 0 : -1} onClick={() => setActiveTab(id)}
              onKeyDown={(event) => {
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
                event.preventDefault();
                const next = event.key === 'Home' ? 'data' : event.key === 'End' ? 'documents' : id === 'data' ? 'documents' : 'data';
                setActiveTab(next);
                document.getElementById(`${profileId}-${next}-tab`)?.focus();
              }}>
              <Icon aria-hidden="true" />{label}
              {id === 'documents' && <span>{vehicle.documents.length}</span>}
            </button>
          ))}
        </div>
        {canUpdateFleet && (
          <button type="button" className="fleet-primary" disabled={isPhotoSaving}
            onClick={() => setIsEditingVehicle(true)} aria-label="Editar ficha">
            <Pencil aria-hidden="true" />Editar vehículo
          </button>
        )}
      </div>
      <div className="fleet-scroll" key={activeTab}>
        <section className="fleet-expiries" aria-label="Resumen de documentos">
          <div><p>Documentos</p><strong>{summary.total}</strong></div>
          <div><p>Vencidos</p><strong className={summary.expired ? 'fleet-expired' : undefined}>{summary.expired}</strong></div>
          <div><p>Por vencer</p><strong className={summary.expiringSoon ? 'fleet-soon' : undefined}>{summary.expiringSoon}</strong></div>
          <div><p>Próximo vencimiento</p><strong>{summary.nextExpiry ? formatDate(summary.nextExpiry.fechaVencimiento) : 'Sin fechas'}</strong>
            {summary.nextExpiry && <small>Documento · {summary.nextExpiry.nombre}</small>}
          </div>
        </section>
        <div>
          <section role="tabpanel" id={`${profileId}-data-panel`} aria-labelledby={`${profileId}-data-tab`} hidden={activeTab !== 'data'} tabIndex={0} className="fleet-profile-technical">
            <h2 id="fleet-vehicle-data-title" className="flex items-center gap-2 text-base font-semibold text-brand-ink">
              <Settings2 className="h-4 w-4 text-brand-muted" aria-hidden="true" /> Datos del vehículo
            </h2>
            <div className="fleet-photo">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-brand-muted">Foto del vehículo</span>
                {vehicle.fotoUrl && canUpdateFleet && (
                  <button
                    type="button"
                    onClick={() => { void savePhoto(); }}
                    disabled={isPhotoSaving}
                    className="inline-flex items-center gap-1 text-[11px] text-brand-coralInk hover:underline"
                  >
                    <Trash2 className="h-3 w-3" /> {deletePhotoMutation.isPending ? 'Quitando...' : 'Quitar'}
                  </button>
                )}
              </div>
              <div className="relative h-44 w-full max-w-sm overflow-hidden rounded-lg border border-brand-line bg-white flex items-center justify-center">
                {vehicle.fotoUrl ? (
                  <img
                    src={vehicle.fotoUrl}
                    alt={`Foto de ${formatChilePatente(vehicle.patente)}`}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="text-center p-3">
                    <Camera className="mx-auto h-8 w-8 text-slate-300" />
                    <p className="mt-1 text-xs text-brand-muted">Sin foto registrada</p>
                  </div>
                )}
                {canUpdateFleet && (
                  <label className="absolute bottom-2 right-2 cursor-pointer rounded-md bg-brand-primaryInk/80 px-2.5 py-1 text-xs font-medium text-white backdrop-blur hover:bg-brand-primaryInk transition flex items-center gap-1 shadow">
                    <Upload className="h-3 w-3" />
                    <span>{uploadPhotoMutation.isPending ? 'Subiendo...' : vehicle.fotoUrl ? 'Cambiar' : 'Subir'}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      aria-label="Seleccionar foto del vehículo"
                      disabled={isPhotoSaving}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (file) void savePhoto(file);
                      }}
                      className="sr-only"
                    />
                  </label>
                )}
              </div>
                {photoError && <p role="alert" className="mt-2 text-sm text-brand-coralInk">{photoError}</p>}
                {photoError && selectedPhotoFile && canUpdateFleet && (
                  <button type="button" className="secondary-button mt-2" disabled={isPhotoSaving} onClick={() => { void savePhoto(selectedPhotoFile); }}>
                    Reintentar foto
                  </button>
                )}
            </div>
            <dl className="fleet-facts">
              <Fact icon={Hash} label="Código interno" value={vehicle.codigoInterno ?? 'Sin código'} />
              <Fact icon={MapPin} label="Sucursal" value={vehicle.sucursal ?? 'Sin sucursal'} />
              <Fact icon={Car} label="Categoría Rent a Car" value={vehicle.categoriaRentacarNombre ?? (vehicle.categoriaRentacar ? 'Categoría asignada' : 'Sin categoría')} />
              <Fact icon={UserRound} label="Responsable / encargado del vehículo" value={vehicle.responsable ?? 'Sin responsable'} />
              <Fact icon={Car} label="Marca y modelo" value={[vehicle.marca, vehicle.modelo].filter(Boolean).join(' ') || 'Sin registrar'} />
              <Fact icon={CalendarDays} label="Año" value={vehicle.ano ? String(vehicle.ano) : 'Sin registrar'} />
              <Fact icon={Car} label="Color" value={vehicle.color || 'Sin registrar'} />
              <Fact icon={Gauge} label="Kilometraje" value={formatKilometres(vehicle.kilometraje)} />
              <Fact icon={Fuel} label="Combustible" value={formatFleetOption(vehicle.combustible, fuelLabels)} />
              <Fact
                icon={Settings2}
                label="Transmisión"
                value={formatFleetOption(vehicle.transmision, transmissionLabels)}
              />
              <Fact icon={Hash} label="VIN / Chasis" value={vehicle.vinChasis ?? 'Sin registrar'} />
              <Fact icon={Wrench} label="Motor" value={vehicle.motor ?? 'Sin registrar'} />
              <Fact icon={CalendarDays} label="Registrado" value={formatDate(vehicle.createdAt)} />
              {(vehicle.estadoOperativo === 'dado_de_baja' || vehicle.fechaBaja || vehicle.motivoBaja) && (
                <>
                  <Fact icon={CalendarDays} label="Última fecha de baja" value={vehicle.fechaBaja ? formatDate(vehicle.fechaBaja) : 'Sin registrar'} />
                  <Fact icon={FileText} label="Motivo de la última baja" value={vehicle.motivoBaja ?? 'Sin motivo registrado'} />
                </>
              )}
            </dl>
          </section>

          <section role="tabpanel" id={`${profileId}-documents-panel`} aria-labelledby={`${profileId}-documents-tab`} hidden={activeTab !== 'documents'} tabIndex={0} className="min-w-0">
            <div className="fleet-documents-heading flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 id="fleet-documents-title" className="flex items-center gap-2 text-base font-semibold text-brand-ink">
                  <FileText className="h-4 w-4 text-brand-muted" aria-hidden="true" /> Documentos
                  <span className="rounded-full bg-brand-pale px-2 py-0.5 text-[11px] font-bold text-brand-muted">
                    {vehicle.documents.length}
                  </span>
                </h2>
                <p className="mt-0.5 text-xs text-brand-muted">
                  Los vencimientos generan alertas.
                </p>
              </div>
              {canCreateFleet && (
                <button
                  type="button"
                  className="fleet-primary"
                  onClick={() => setDocumentForm({})}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" /> Agregar documento
                </button>
              )}
            </div>

            <section className="mt-4 space-y-3" aria-label="Documentos obligatorios">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-brand-primaryInk">Documentos obligatorios</h3>
                <p className="text-xs text-brand-muted">{requiredSummary.registered}/3 registrados · {requiredSummary.complete}/3 con archivo y vencimiento</p>
              </div>
              <div className="fleet-required-documents">
                {FLEET_REQUIRED_DOCUMENTS.map(({ type, nombre }) => {
                  const documents = vehicle.documents.filter((document) => getFleetRequiredDocumentType(document.nombre) === type);
                  return <section key={type} aria-label={nombre} className="fleet-required-slot">
                    <h4 className="text-sm font-bold text-brand-primaryInk">{nombre} · Obligatorio</h4>
                    {documents.length ? <ul className="fleet-document-list mt-3 space-y-3">{documents.map(renderDocument)}</ul> : <div className="fleet-missing">
                      <FilePlus2 className="mx-auto h-7 w-7 text-brand-muted" aria-hidden="true" />
                      <p className="mt-2 text-sm font-semibold text-amber-700">Pendiente de registro</p>
                      {canCreateFleet && <button type="button" onClick={() => setDocumentForm({ initialName: nombre })} className="secondary-button mt-3 inline-flex min-h-9 items-center gap-1.5 px-3 text-xs font-bold" aria-label={`Registrar ${nombre}`}><Plus className="h-4 w-4" aria-hidden="true" />Registrar documento</button>}
                    </div>}
                  </section>;
                })}
              </div>
            </section>
            <section className="mt-6" aria-label="Documentos adicionales">
              <h3 className="text-sm font-bold text-brand-primaryInk">Documentos adicionales <span className="font-normal text-brand-muted">({additionalDocuments.length})</span></h3>
              <p className="mt-1 text-xs text-brand-muted">Pueden registrarse sin vencimiento.</p>
              {additionalDocuments.length ? <ul className="fleet-document-list mt-3 space-y-3">{additionalDocuments.map(renderDocument)}</ul> : <p className="mt-3 rounded-lg border border-dashed border-brand-line p-4 text-sm text-brand-muted">Sin documentos adicionales registrados.</p>}
            </section>
          </section>
        </div>
      </div>

      <footer className="fleet-footer"><button type="button" onClick={onClose}>Cerrar</button></footer>
      {isEditingVehicle && canUpdateFleet && (
        <FleetVehicleFormModal
          vehicle={vehicle}
          onClose={() => setIsEditingVehicle(false)}
        />
      )}

      {documentForm && (
        <FleetDocumentFormModal
          vehicleId={vehicleId}
          document={documentForm.document}
          initialName={documentForm.initialName}
          canSave={documentForm.document ? canUpdateFleet : canCreateFleet}
          onClose={() => setDocumentForm(null)}
        />
      )}

      {versionsDocument && (
        <FleetDocumentVersionsModal
          vehicleId={vehicleId}
          document={versionsDocument}
          onClose={() => setVersionsDocument(null)}
        />
      )}

      {deleteDocument && canDeleteFleet && (
        <DeleteDocumentDialog
          document={deleteDocument}
          isPending={deleteDocumentMutation.isPending}
          error={deleteDocumentMutation.error}
          onClose={() => setDeleteDocument(null)}
          onConfirm={confirmDeleteDocument}
        />
      )}
    </div>
  );
};

export default FleetVehicleDetail;
