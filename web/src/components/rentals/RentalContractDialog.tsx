import { useQueryClient } from '@tanstack/react-query';
import { calculateRentalDiscount, DEFAULT_RENTAL_CONTRACT_CONDITIONS, fromRentalLocalTime, getRentalDays, getRentalPayableTotal, RENTAL_ADDITIONAL_LICENSE_TYPES, RENTAL_FEES, rentalContractWriteSchema, rentalPersonNameMismatch, rentalSignatureInputSchema, resolveRentalGuarantee } from '@unithor/shared';
import { FileText, FolderOpen, KeyRound, PenLine, Printer, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

import ContractCommercialEditor, { contractCommercialLines, contractLocationPricingChanged, contractLocationSelection, contractPriceWrite, contractRentalDraft } from './ContractCommercialEditor';
import ContractSettlementPanel from './ContractSettlementPanel';
import { rentalInput } from './rental-style';
import RentalActDialog from './RentalActDialog';
import { RentalContractStatusBadge } from './RentalContractDirectory';
import RentalContractGuaranteeSelect, { rentalGuaranteeFields } from './RentalContractGuaranteeSelect';
import { useRentalDiscount } from './RentalDiscountEditor';
import RentalDocumentsEditor from './RentalDocumentsEditor';
import RentalGuaranteeEvidence from './RentalGuaranteeEvidence';
import RentalIdentityScanner, { rentalIdentityAttachment } from './RentalIdentityScanner';
import { RentalSignaturePad } from './RentalSignaturePad';
import { rentalActPdfUrl, useRentalAct } from '../../hooks/useRentalActs';
import { useRentalConfiguration } from '../../hooks/useRentalConfiguration';
import {
  getRentalContract, rentalContractKey, rentalContractPdfUrl, retainRentalContractGuarantee, saveRentalContract, signRentalContract, uploadRentalDocument, useRentalContract,
} from '../../hooks/useRentalContracts';
import { formatRentalDate, useRentalVehicles } from '../../hooks/useRentals';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp } from '../../lib/formatters';
import { INSPECTION_PHOTO_ACCEPT } from '../../lib/inspection-photos';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';
import { notifySuccess } from '../../stores/toast.store';
import FormDialog from '../common/FormDialog';

import type { ContractCommercialDraft, ContractRentalDraft } from './ContractCommercialEditor';
import type { RentalContractTab } from './RentalContractDirectory';
import type { RentalIdentityCapture } from './RentalIdentityScanner';
import type { ContractActionResult } from '../../hooks/useRentalContracts';
import type { RentalActStage, RentalContractDetail, RentalContractFields, RentalDocumentType, RentalReservation } from '@unithor/shared';
import type { FormEvent } from 'react';

import './rental-contract.css';
import './rental-dialog.css';

const field = 'grid min-w-0 gap-1 text-sm font-semibold text-brand-primaryInk';
const button = 'inline-flex min-h-10 items-center gap-2 rounded-xl border border-brand-line bg-white px-3 text-xs font-semibold text-brand-primaryInk hover:bg-brand-pale disabled:opacity-50';
const financialDocuments: readonly RentalDocumentType[] = ['contrato_firmado', 'tarjeta_credito', 'garantia_voucher'];
type Driver = RentalContractFields['conductor'];
const titles: Record<RentalContractTab, string> = {
  contrato: 'Contrato de arriendo', documentos: 'Documentos del arriendo',
  entrega: 'Acta de entrega', devolucion: 'Acta de devolución', firma: 'Firma del contrato',
};

function ActPdfLink({ id, stage, label }: { id: number; stage: RentalActStage; label: string }) {
  const query = useRentalAct(id, stage);
  if (query.isError) return <button type="button" className={button} onClick={() => { void query.refetch(); }}>
    Reintentar {label}
  </button>;
  if (query.data?.estado !== 'confirmada') return null;
  return <a className={button} href={rentalActPdfUrl(id, stage)} target="_blank" rel="noopener noreferrer">
    <Printer className="h-4 w-4" aria-hidden="true" /> {label}
  </a>;
}

function ActPdfLinks({ booking, canExport }: { booking: RentalReservation; canExport: boolean }) {
  if (!canExport) return null;
  const stages = [
    { stage: 'entrega', label: 'Acta de entrega PDF', confirmed: booking.entregadoAt },
    { stage: 'devolucion', label: 'Acta de devolución PDF', confirmed: booking.devueltoAt },
  ] as const;
  return <div className="flex flex-wrap gap-2">
    {stages.filter(({ confirmed }) => confirmed).map(({ stage, label }) => (
      <ActPdfLink key={stage} id={booking.id} stage={stage} label={label} />
    ))}
  </div>;
}

function DriverFields({ driver, onChange }: { driver: Driver; onChange: (driver: Driver) => void }) {
  const inputs = [
    { name: 'nombre', label: 'Nombre del conductor', max: 180 },
    { name: 'licencia', label: 'N.º de licencia', max: 40 },
    { name: 'clase', label: 'Clase', max: 24 },
    { name: 'vencimiento', label: 'Vencimiento', max: undefined },
  ] as const;
  return <div className="grid gap-2 sm:grid-cols-2">
    {inputs.map(({ name, label, max }) => <label key={name} className={field}>{label}
      <input type={name === 'vencimiento' ? 'date' : 'text'} maxLength={max} className={rentalInput}
        value={driver[name]} onChange={(event) => onChange({ ...driver, [name]: event.target.value })} />
    </label>)}
  </div>;
}

function ContractWorkspace({ detail, initialTab, canEdit, onClose, capture }: {
  detail: RentalContractDetail; initialTab: RentalContractTab; canEdit: boolean; onClose: () => void;
  capture?: RentalIdentityCapture;
}) {
  const [tab, setTab] = useState(initialTab);
  const [actStage, setActStage] = useState<RentalActStage | null>(null);
  const [fields, setFields] = useState(() => ({
    ...(detail.signedSnapshot?.campos ?? detail.campos),
    ...(!detail.firma && !detail.campos.condiciones ? { condiciones: DEFAULT_RENTAL_CONTRACT_CONDITIONS } : {}),
  }));
  const [rental, setRental] = useState(() => contractRentalDraft(detail.signedSnapshot?.reserva ?? detail.reserva));
  const [commercial, setCommercial] = useState<ContractCommercialDraft>({ lineas: {} });
  const [base, setBase] = useState(() => ({ revision: detail.revision, campos: detail.signedSnapshot?.campos ?? detail.campos,
    rental: contractRentalDraft(detail.signedSnapshot?.reserva ?? detail.reserva) }));
  const [rentalRequestId] = useState(() => crypto.randomUUID());
  const [signature, setSignature] = useState('');
  const [agreementSigner, setAgreementSigner] = useState('');
  const [settlementDirty, setSettlementDirty] = useState(false);
  const [operation, setOperation] = useState('');
  const [files, setFiles] = useState<Partial<Record<RentalDocumentType, File>>>(() => capture
    ? { [rentalIdentityAttachment(capture)]: capture.file } : {});
  const [fileErrors, setFileErrors] = useState<Partial<Record<RentalDocumentType, string>>>({});
  const [uploading, setUploading] = useState<RentalDocumentType | null>(null);
  const [saving, setSaving] = useState(false);
  const [identityBusy, setIdentityBusy] = useState(false);
  const [identityDirty, setIdentityDirty] = useState(false);
  const identityPending = useRef(false);
  const identityBusyChange = useCallback((value: boolean) => {
    identityPending.current = value;
    setIdentityBusy(value);
  }, []);
  const busy = useRef(false);
  const [error, setError] = useState('');
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const canExport = Boolean(user && hasUserPermission(user, 'rent_a_car', 'export'));
  const { reserva } = detail;
  const isAgreement = detail.tipo === 'convenio';
  const signer = isAgreement ? agreementSigner || fields.conductor.nombre : fields.nombre;
  const contractState = detail.estado ?? (reserva.estado === 'cancelado' || reserva.estado === 'vencido' ? 'anulado'
    : detail.firma ? reserva.devueltoAt ? 'devuelto_por_cobrar' : 'activo' : 'borrador');
  const draftEditable = canEdit && contractState === 'borrador' && !detail.firma;
  const canManageDocuments = canEdit && (contractState === 'borrador' || contractState === 'activo');
  const canManageDocument = (type: RentalDocumentType) => canManageDocuments
    && !(type === 'garantia_voucher' && (detail.garantia?.estado === 'retenida' || detail.garantia?.estado === 'liberada')
      && detail.documentos.some(({ tipo }) => tipo === type))
    && !(contractState === 'activo' && financialDocuments.includes(type) && detail.documentos.some(({ tipo }) => tipo === type));
  const operational = canEdit && (contractState === 'activo' || contractState === 'devuelto_por_cobrar');
  const configuration = useRentalConfiguration(draftEditable);
  const vehicles = useRentalVehicles(draftEditable);
  const availableVehicles = Array.isArray(vehicles.data) ? vehicles.data : [];
  const guaranteeLocked = detail.garantia?.estado === 'retenida' || detail.garantia?.estado === 'liberada';
  const guaranteeVehicle = availableVehicles.find(({ id }) => id === rental.fleetVehicleId);
  const [discount, setDiscount] = useRentalDiscount(rental.fleetVehicleId,
    guaranteeVehicle?.tarifa ?? undefined, detail.signedSnapshot?.reserva.detalle.descuento ?? reserva.detalle.descuento);
  const sameVehicle = rental.fleetVehicleId === reserva.fleetVehicleId;
  const guaranteeCategory = sameVehicle
    ? reserva.detalle.categoriaRentacar === undefined ? guaranteeVehicle?.categoriaRentacar : reserva.detalle.categoriaRentacar
    : guaranteeVehicle?.categoriaRentacar;
  const guaranteeCategoryName = configuration.data?.configuration.categorias.find(({ id }) => id === guaranteeCategory)?.nombre
    ?? (sameVehicle ? reserva.detalle.categoriaRentacarNombre : guaranteeVehicle?.categoriaRentacarNombre);
  const guaranteeInsurance = sameVehicle ? reserva.detalle.seguro?.id : guaranteeVehicle?.tarifa?.seguroIncluidoId;
  useEffect(() => {
    const config = configuration.data?.configuration;
    if (!draftEditable || guaranteeLocked || !config) return;
    const selection = resolveRentalGuarantee(config, guaranteeCategory, guaranteeInsurance, fields.garantiaTarifaId)
      ?? resolveRentalGuarantee(config, guaranteeCategory, guaranteeInsurance);
    const expected = rentalGuaranteeFields(selection);
    setFields((current) => current.garantiaTarifaId === expected.garantiaTarifaId && current.montoGarantia === expected.montoGarantia
      && current.garantiaCategoriaId === expected.garantiaCategoriaId && current.garantiaNombre === expected.garantiaNombre
      ? current : { ...current, ...expected });
  }, [configuration.data, draftEditable, guaranteeLocked, guaranteeCategory, guaranteeInsurance, fields.garantiaTarifaId]);
  const changeRental = (next: ContractRentalDraft) => {
    const previousLocation = contractLocationSelection(reserva, rental, configuration.data?.configuration);
    const nextLocation = contractLocationSelection(reserva, next, configuration.data?.configuration);
    if (next.retiro !== rental.retiro || next.lugarRetiro !== rental.lugarRetiro
      || next.devolucion !== rental.devolucion || next.lugarDevolucion !== rental.lugarDevolucion) {
      setCommercial((current) => {
        const lineas = { ...current.lineas };
        if (nextLocation.horarioRetiro !== previousLocation.horarioRetiro || next.lugarRetiro !== rental.lugarRetiro) delete lineas.entrega;
        if (nextLocation.horarioDevolucion !== previousLocation.horarioDevolucion || next.lugarDevolucion !== rental.lugarDevolucion) delete lineas.devolucion;
        return { ...current, lineas };
      });
    }
    if (next.fleetVehicleId !== rental.fleetVehicleId && !guaranteeLocked && configuration.data) {
      const vehicle = availableVehicles.find(({ id }) => id === next.fleetVehicleId);
      const selection = resolveRentalGuarantee(configuration.data.configuration, vehicle?.categoriaRentacar,
        vehicle?.tarifa?.seguroIncluidoId, fields.garantiaTarifaId);
      const fallback = selection ?? resolveRentalGuarantee(configuration.data.configuration, vehicle?.categoriaRentacar, vehicle?.tarifa?.seguroIncluidoId);
      setFields((current) => ({ ...current, ...rentalGuaranteeFields(fallback) }));
    }
    setRental(next);
  };
  const stage = tab === 'entrega' || tab === 'devolucion' ? tab : null;
  const confirmedAt = stage === 'entrega' ? reserva.entregadoAt : reserva.devueltoAt;
  const canSaveDraft = draftEditable && (tab === 'contrato' || tab === 'documentos');
  const canPrepareAct = !['finalizado', 'anulado'].includes(contractState) && (stage === 'entrega'
    ? (draftEditable || operational) && !reserva.entregadoAt
    : operational && Boolean(reserva.entregadoAt) && !reserva.devueltoAt);
  const rentalDirty = JSON.stringify(rental) !== JSON.stringify(base.rental);
  const locationPricingDirty = draftEditable && contractLocationPricingChanged(reserva, rental, configuration.data?.configuration);
  const repriceRental = rentalDirty || locationPricingDirty;
  const savedDiscount = (detail.signedSnapshot?.reserva ?? reserva).detalle.descuento;
  const discountDirty = draftEditable && !isAgreement && (discount?.tipo !== savedDiscount?.tipo || (discount?.valor ?? 0) !== (savedDiscount?.valor ?? 0));
  const contractDirty = JSON.stringify(fields) !== JSON.stringify(base.campos) || repriceRental || discountDirty
    || commercial.precioDiario !== undefined || Object.keys(commercial.lineas).length > 0;
  const inputKey = rentalContractKey(reserva.id);
  const edit = <K extends keyof RentalContractFields>(key: K, value: RentalContractFields[K]) => {
    setFields((current) => ({ ...current, [key]: value }));
  };
  const freeLicenseType = RENTAL_ADDITIONAL_LICENSE_TYPES.find((candidate) =>
    !fields.conductoresAdicionales.some(({ documentoLicencia }) => documentoLicencia === candidate)
    && !detail.documentos.some(({ tipo }) => tipo === candidate) && !files[candidate]);

  const refreshDetail = () => {
    void getRentalContract(reserva.id).then((next) => {
      queryClient.setQueryData<RentalContractDetail>(inputKey, (current) => !current || next.revision >= current.revision ? next : current);
    }).catch(() => { /* The mutation result remains usable while offline. */ });
  };

  const perform = async (label: string, action: () => Promise<ContractActionResult>) => {
    if (!canEdit || busy.current || identityPending.current || actStage !== null || contractDirty && contractState !== 'anulado') return false;
    busy.current = true; setOperation(label); setError('');
    try {
      const saved = await action();
      queryClient.setQueryData<RentalContractDetail>(inputKey, (current) => current && ({ ...current, ...saved }));
      setBase((current) => ({ ...current, revision: saved.revision, ...(saved.campos && !contractDirty ? { campos: saved.campos } : {}) }));
      if (saved.campos && !contractDirty) setFields(saved.campos);
      refreshDetail();
      void queryClient.invalidateQueries({ queryKey: ['rent-a-car'], predicate: (query) => query.queryKey[1] !== 'contract' });
      return true;
    } catch (cause) {
      setError(getApiErrorMessage(cause, 'No se pudo completar la operación. Puedes reintentar.'));
      return false;
    } finally { busy.current = false; setOperation(''); }
  };

  const setFileError = (type: RentalDocumentType, message: string) => {
    setFileErrors((current) => ({ ...current, [type]: message }));
  };

  const pick = (type: RentalDocumentType, file: File) => {
    if (!canManageDocument(type)) return;
    const allowed = ['application/pdf', ...INSPECTION_PHOTO_ACCEPT.split(',')];
    if (!allowed.includes(file.type.toLowerCase())) {
      setFileError(type, 'Elige un PDF, JPG, PNG o WebP.');
      return;
    }
    if (!file.size || file.size > detail.maxFileSizeMb * 1024 * 1024) {
      setFileError(type, `El archivo debe pesar entre 1 byte y ${detail.maxFileSizeMb} MB.`);
      return;
    }
    setFileError(type, '');
    setFiles((current) => ({ ...current, [type]: file }));
  };

  const clear = (type: RentalDocumentType) => {
    setFileError(type, '');
    setFiles((current) => ({ ...current, [type]: undefined }));
  };

  const persistDocument = async (type: RentalDocumentType, file: File) => {
    const version = detail.documentos.find((doc) => doc.tipo === type)?.revision ?? 0;
    const document = await uploadRentalDocument(reserva.id, type, version, file);
    queryClient.setQueryData<RentalContractDetail>(inputKey, (current) => current && ({
      ...current, documentos: [...current.documentos.filter(({ tipo }) => tipo !== type), document],
    }));
    clear(type);
  };

  const upload = async (type: RentalDocumentType) => {
    const file = files[type];
    if (!file || !canManageDocument(type) || busy.current || identityPending.current) return;
    busy.current = true;
    setUploading(type);
    setFileError(type, '');
    try {
      await persistDocument(type, file);
      if (type === 'garantia_voucher') refreshDetail();
      notifySuccess('Documento adjuntado.');
    } catch (cause) {
      setFileError(type, getApiErrorMessage(cause, 'No se pudo adjuntar. Puedes reintentar con el mismo archivo.'));
    } finally {
      busy.current = false;
      setUploading(null);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSaveDraft || busy.current || identityPending.current) return;
    let prices;
    const effectiveLines = contractCommercialLines(reserva, configuration.data?.configuration, rental);
    const location = contractLocationSelection(reserva, rental, configuration.data?.configuration);
    try {
      const start = fromRentalLocalTime(rental.retiro); const end = fromRentalLocalTime(rental.devolucion);
      const days = start && end ? getRentalDays(start, end) : 0;
      if (!isAgreement) calculateRentalDiscount(days * Number(commercial.precioDiario ?? reserva.detalle.precioDiario), discount);
      const discountWrite = !isAgreement ? { descuento: discount } : {};
      prices = contractPriceWrite(repriceRental ? {
        ...discountWrite,
        precioDiario: commercial.precioDiario ?? String(reserva.detalle.precioDiario),
        lineas: { ...Object.fromEntries(effectiveLines
          .map((line) => [line.id, { precioUnitario: String(line.precioUnitario), incluido: line.incluido }])), ...commercial.lineas },
      } : { ...commercial, ...discountWrite });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Revisa los precios del contrato.'); return;
    }
    const start = fromRentalLocalTime(rental.retiro); const end = fromRentalLocalTime(rental.devolucion);
    if (repriceRental && (!start || !end || end <= start)) { setError('La devolución debe ser posterior al retiro.'); return; }
    const selectedVehicle = availableVehicles.find(({ id }) => id === rental.fleetVehicleId);
    const reservation = reserva as RentalReservation & { requestId?: string };
    const data = rentalContractWriteSchema.safeParse({ revision: base.revision, campos: fields,
      ...(prices ? { precios: prices } : {}),
      ...(repriceRental ? { arriendo: {
        requestId: reservation.requestId ?? rentalRequestId, fleetVehicleId: rental.fleetVehicleId, clientId: null,
        nombre: fields.nombre, rut: fields.rut, email: fields.email, telefono: fields.telefono,
        retiroAt: start?.toISOString() ?? '', devolucionAt: end?.toISOString() ?? '',
        lugarRetiro: rental.lugarRetiro, lugarDevolucion: rental.lugarDevolucion,
        ...location,
        precioDiario: prices?.precioDiario ?? reserva.detalle.precioDiario, notas: reserva.detalle.notas,
        ...(!isAgreement ? { descuento: discount } : {}),
        cargos: RENTAL_FEES.filter((fee) => effectiveLines.some(({ id }) => id === fee) && !(fee === 'seguro' && reserva.detalle.seguro)),
        extras: reserva.detalle.adicionales?.map(({ conceptoId, cantidad }) => ({ conceptoId, cantidad })),
        ...(reserva.detalle.seguro ? { seguroId: reserva.detalle.seguro.id } : {}),
        configurationRevision: configuration.data?.revision ?? reserva.detalle.configurationRevision,
        ...(selectedVehicle?.tariffRevision ? { tariffRevision: selectedVehicle.tariffRevision } : {}),
      } } : {}),
    });
    if (!data.success) {
      const issue = data.error.issues[0];
      setError(issue?.message.startsWith('String must') ? 'Revisa los campos del contrato y sus límites.' : issue?.message ?? 'Revisa los datos del contrato.');
      return;
    }
    const wantsPrint = canExport && (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'print';
    const pdf = wantsPrint ? window.open('about:blank', '_blank') : null;
    if (pdf) pdf.opener = null;
    busy.current = true;
    setError('');
    setSaving(true);
    try {
      const saved = await saveRentalContract(reserva.id, data.data);
      queryClient.setQueryData<RentalContractDetail>(inputKey, (current) => current && ({ ...current, ...saved }));
      const nextRental = saved.reserva ? contractRentalDraft(saved.reserva) : rental;
      setBase({ revision: saved.revision, campos: saved.campos, rental: nextRental });
      setFields(saved.campos);
      setRental(nextRental); setCommercial({ lineas: {} });
      let attachmentsFailed = false;
      for (const [type, file] of Object.entries(files) as Array<[RentalDocumentType, File | undefined]>) {
        if (!file || !canManageDocument(type)) continue;
        try { await persistDocument(type, file); } catch (cause) {
          attachmentsFailed = true;
          setFileError(type, getApiErrorMessage(cause, 'No se pudo adjuntar. Puedes reintentar con el mismo archivo.'));
        }
      }
      refreshDetail();
      void queryClient.invalidateQueries({ queryKey: ['rent-a-car'], predicate: (query) => query.queryKey[1] !== 'contract' });
      if (pdf && !pdf.closed) pdf.location.href = rentalContractPdfUrl(reserva.id);
      if (attachmentsFailed) setError('El borrador se guardó. Reintenta los adjuntos pendientes en Documentos.');
      else notifySuccess(wantsPrint && !pdf ? 'Borrador guardado. Pulsa Imprimir PDF para abrirlo.' : 'Borrador guardado para firmar después.');
    } catch (cause) {
      pdf?.close();
      setError(getApiErrorMessage(cause, 'No se pudo guardar el contrato.'));
    } finally {
      setSaving(false);
      busy.current = false;
    }
  };

  return <>
    <FormDialog id="rental-contract" title={titles[tab]}
      code={reserva.codigo} context={reserva.detalle.patente} headerVariant="brand" headerIcon={<FileText aria-hidden="true" />}
      className="rental-dialog rental-contract-dialog" dirty={canEdit && (contractDirty || identityDirty || settlementDirty || Boolean(signature || agreementSigner) || Object.values(files).some(Boolean))}
      pending={saving || uploading !== null || actStage !== null || identityBusy || Boolean(operation)} onClose={() => { if (!identityPending.current) onClose(); }} onSubmit={submit} scrollBody
       pendingText={operation || (identityBusy ? 'Leyendo documento…' : actStage ? 'Acta abierta…' : uploading ? 'Subiendo documento…' : undefined)} submitLabel="Guardar como borrador"
       hideSubmit={!canSaveDraft} submitDisabled={!canSaveDraft}>
      <div className="grid gap-4 p-4 sm:p-6">
        <div role="group" aria-label="Ficha del arriendo" className="flex flex-wrap gap-2">
          {([{ value: 'contrato', label: 'Contrato', icon: FileText }, { value: 'documentos', label: 'Documentos', icon: FolderOpen },
             { value: 'entrega', label: 'Entrega', icon: KeyRound }, { value: 'devolucion', label: 'Devolución', icon: RotateCcw },
             ...(draftEditable || detail.firma ? [{ value: 'firma', label: 'Firma', icon: PenLine } as const] : [])] as const)
            .map(({ value, label, icon: Icon }) => (
              <button type="button" key={value} aria-pressed={tab === value} disabled={identityBusy} onClick={() => { if (!identityPending.current) setTab(value); }}
                className={`${button} aria-pressed:bg-brand-primary aria-pressed:text-white`}><Icon className="h-4 w-4" aria-hidden="true" /> {label}</button>
            ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-brand-primaryInk">
          <RentalContractStatusBadge state={contractState} />
          <span>{detail.tipo === 'convenio' ? 'Convenio' : 'Normal'}</span>
        </div>
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {draftEditable && rentalPersonNameMismatch(reserva.detalle.nombre, fields.nombreDocumentoIdentidad ?? '') &&
          <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
            El nombre del documento revisado difiere del que figura en la reserva. Verifica la identidad antes de firmar.
          </p>}
        {draftEditable && <div hidden={tab !== 'contrato'}>
          <RentalIdentityScanner reservationId={reserva.id} disabled={saving || uploading !== null || actStage !== null}
             fields={fields} conductorOnly={isAgreement} documentTypes={isAgreement ? ['licencia'] : ['ci', 'pasaporte', 'licencia']}
             expectedName={isAgreement ? undefined : reserva.detalle.nombre}
             expectedDocument={isAgreement ? undefined : reserva.detalle.rut} attachByDefault
             onBusyChange={identityBusyChange} onDirtyChange={setIdentityDirty}
             onApply={(next, capture, reading) => {
               setFields((current) => ({ ...current, ...next, ...(reading?.documento !== 'licencia' && reading?.nombre
                 ? { nombreDocumentoIdentidad: reading.nombre } : {}) }));
               if (capture) {
                 pick(rentalIdentityAttachment(capture), capture.file);
              }
            }} />
        </div>}
        {tab === 'documentos' ? (
          <>
            <ActPdfLinks booking={reserva} canExport={canExport} />
             <RentalDocumentsEditor detail={{ ...detail, campos: fields }} canEdit={canManageDocuments} canReadPrivate={canEdit}
               canEditType={canManageDocument} canExport={canExport} files={files} pending={uploading} errors={fileErrors}
               selected={fields.documentosCliente} onSelect={draftEditable ? (ids) => edit('documentosCliente', ids) : undefined}
               onPick={pick} onClear={clear} onUpload={(type) => { void upload(type); }} />
          </>
        ) : stage ? (
          <section className="grid gap-3 rounded-2xl border border-brand-line p-4 text-sm text-brand-primaryInk">
            <h3 className="font-bold">{titles[stage]}</h3>
            <p>{confirmedAt ? `Registrada · ${formatRentalDate(confirmedAt)}` : 'Pendiente de confirmación'}</p>
            {confirmedAt || canPrepareAct ? <button type="button" className={`${button} justify-self-start`}
              onClick={() => setActStage(stage)}>
              {confirmedAt ? 'Ver' : 'Preparar'} acta de {stage === 'entrega' ? 'entrega' : 'devolución'}
            </button> : <p className="text-brand-muted">{!canEdit ? 'Sin permiso para registrar actas.'
              : ['finalizado', 'anulado'].includes(contractState) ? 'El contrato está cerrado.' : 'Primero confirma el acta de entrega.'}</p>}
            <ActPdfLinks booking={reserva} canExport={canExport} />
          </section>
         ) : tab === 'contrato' ? (
          <>
            <section aria-label="Datos de la reserva" className="grid gap-2 rounded-2xl bg-brand-pale p-4 text-brand-primaryInk">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="font-bold">{reserva.detalle.patente} · {reserva.detalle.vehiculo || reserva.detalle.tipoVehiculo}</h3>
                <strong>{isAgreement && !detail.firma ? (fields.tarifaMensual ? `${formatClp(fields.tarifaMensual)} al mes` : 'Mensualidad pendiente') : formatClp(getRentalPayableTotal(reserva.detalle))}</strong>
              </div>
              <div className="grid gap-2 text-xs sm:grid-cols-2">
                <p><span className="block font-bold">Retiro</span>{formatRentalDate(reserva.retiroAt)} · {reserva.detalle.lugarRetiro}</p>
                <p><span className="block font-bold">Devolución</span>{formatRentalDate(reserva.devolucionAt)} · {reserva.detalle.lugarDevolucion}</p>
              </div>
              {!isAgreement && savedDiscount && savedDiscount.monto > 0 && <p className="text-xs">
                Descuento del arriendo{savedDiscount.tipo === 'porcentaje' ? ` · ${savedDiscount.valor}%` : ''}: −{formatClp(savedDiscount.monto)}
              </p>}
              {canExport && <div className="flex flex-wrap justify-end">
                {draftEditable && contractDirty ? (
                  <button type="submit" value="print" className={button}>
                    <Printer className="h-4 w-4" aria-hidden="true" /> Guardar e imprimir
                  </button>
                ) : (
                  <a href={rentalContractPdfUrl(reserva.id)} target="_blank" rel="noopener noreferrer" className={button}>
                    <Printer className="h-4 w-4" aria-hidden="true" /> Imprimir PDF
                  </a>
                )}
              </div>}
            </section>
            <fieldset className="grid min-w-0 gap-4" disabled={!draftEditable}>
              <label className={field}>Tipo de contrato<input className={rentalInput} value={isAgreement ? 'Convenio' : 'Normal'} readOnly /></label>
              <section className="grid gap-2">
                <h3 className="font-bold text-brand-primaryInk">Arrendatario</h3>
                <div className="grid gap-2 sm:grid-cols-2">
                  {([
                    ['nombre', 'Nombre', 180, 'text'], ['rut', 'RUT / documento', 20, 'text'],
                    ['email', 'Correo', 180, 'email'], ['telefono', 'Teléfono', 30, 'tel'], ['domicilio', 'Domicilio', 220, 'text'],
                  ] as const).map(([key, label, max, type]) => <label key={key} className={field}>{label}
                    <input type={type} maxLength={max} required={key === 'nombre'} className={rentalInput}
                      readOnly={isAgreement && (key === 'nombre' || key === 'rut')}
                      value={fields[key]} onChange={(event) => edit(key, event.target.value)} />
                  </label>)}
                </div>
              </section>
              <section className="grid gap-2 border-t border-brand-line pt-3">
                <h3 className="font-bold text-brand-primaryInk">Conductores</h3>
                <DriverFields driver={fields.conductor} onChange={(value) => edit('conductor', value)} />
                 {fields.conductoresAdicionales.map((driver, index) => <div key={driver.documentoLicencia ?? `legacy-${index}`} className="grid gap-2 rounded-xl bg-brand-pale p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold text-brand-primaryInk">
                    <span>Conductor adicional {index + 1}</span>
                     {draftEditable && <button type="button" className={button} disabled={identityBusy}
                       onClick={() => {
                         if (driver.documentoLicencia) clear(driver.documentoLicencia);
                         edit('conductoresAdicionales', fields.conductoresAdicionales.filter((_driver, i) => i !== index));
                       }}>Quitar</button>}
                   </div>
                   {draftEditable && <details>
                     <summary className="cursor-pointer text-sm font-semibold">Escanear licencia del conductor {index + 1}</summary>
                     <RentalIdentityScanner reservationId={reserva.id} disabled={saving || uploading !== null || identityBusy}
                       fields={{ ...fields, conductor: driver }} documentTypes={['licencia']} conductorOnly attachByDefault
                       onBusyChange={identityBusyChange} onApply={(next, photo) => {
                         const type = driver.documentoLicencia ?? freeLicenseType;
                         if (photo && !type) {
                           setError('No hay otro espacio para adjuntar licencias. Revisa los adjuntos privados antes de continuar.');
                           return;
                         }
                         if (photo && type) pick(type, photo.file);
                         edit('conductoresAdicionales', fields.conductoresAdicionales.map((item, i) =>
                           i === index ? { ...item, ...next.conductor, ...(photo && type ? { documentoLicencia: type } : {}) } : item));
                       }} />
                   </details>}
                  <DriverFields driver={driver} onChange={(value) => edit('conductoresAdicionales', fields.conductoresAdicionales.map((item, i) => i === index ? value : item))} />
                </div>)}
                {draftEditable && fields.conductoresAdicionales.length < 3 && (
                   <button type="button" className={`${button} justify-self-start`} disabled={identityBusy}
                     onClick={() => edit('conductoresAdicionales', [...fields.conductoresAdicionales, {
                       nombre: '', licencia: '', clase: '', vencimiento: '',
                       ...(freeLicenseType ? { documentoLicencia: freeLicenseType } : {}),
                     }])}>
                    Agregar conductor
                  </button>
                )}
              </section>
               <section className="grid gap-2 border-t border-brand-line pt-3">
                 <h3 className="font-bold text-brand-primaryInk">Entrega y garantía</h3>
                  <RentalContractGuaranteeSelect configuration={configuration.data?.configuration} categoryId={guaranteeCategory}
                    categoryName={guaranteeCategoryName} insuranceId={guaranteeInsurance} fields={fields} disabled={!draftEditable || guaranteeLocked}
                    onSelect={(selection) => setFields((current) => ({ ...current, ...rentalGuaranteeFields(selection) }))} />
                 <RentalGuaranteeEvidence detail={detail} files={files} fields={fields}
                   expectedName={fields.nombreDocumentoIdentidad || (isAgreement ? fields.conductor.nombre : fields.nombre)}
                   disabled={!draftEditable || guaranteeLocked || saving || uploading !== null || Boolean(operation) || identityBusy}
                   onBusy={identityBusyChange} onPick={pick} onApply={(values) => {
                     if (detail.garantia?.estado === 'retenida' || detail.garantia?.estado === 'liberada') {
                       setError('La garantía ya fue procesada; sus datos registrados no se pueden modificar.');
                       return;
                     }
                     setFields((current) => ({ ...current, ...values }));
                   }}>
                   <fieldset className="grid min-w-0 gap-2 sm:grid-cols-2" disabled={!draftEditable || guaranteeLocked}>
                     <label className={`${field} sm:col-span-2`}>Titular<input aria-label="Titular de la tarjeta" maxLength={180} className={rentalInput} autoComplete="off"
                       value={fields.titularTarjeta ?? ''} onChange={(event) => edit('titularTarjeta', event.target.value)} /></label>
                     <label className={field}>Número de tarjeta<input className={rentalInput} readOnly autoComplete="off"
                       value={`•••• •••• •••• ${fields.ultimosCuatro || '••••'}`} /></label>
                     <label className={field}>Últimos 4 dígitos<input aria-label="Últimos cuatro dígitos de la tarjeta" inputMode="numeric" maxLength={4}
                       autoComplete="off" className={rentalInput} value={fields.ultimosCuatro}
                       onChange={(event) => edit('ultimosCuatro', event.target.value.replace(/\D/g, '').slice(0, 4))} /></label>
                     <label className={field}>Banco emisor<input aria-label="Banco de la tarjeta" maxLength={100} className={rentalInput} autoComplete="off"
                       value={fields.bancoTarjeta ?? ''} onChange={(event) => edit('bancoTarjeta', event.target.value)} /></label>
                     <label className={field}>Marca<input aria-label="Marca de la tarjeta" maxLength={40} className={rentalInput} autoComplete="off"
                       value={fields.marcaTarjeta ?? ''} onChange={(event) => edit('marcaTarjeta', event.target.value)} /></label>
                   </fieldset>
                 </RentalGuaranteeEvidence>
                 {(fileErrors.garantia_voucher || fileErrors.tarjeta_credito) && <p role="alert" className="text-sm text-red-800">
                   {fileErrors.garantia_voucher || fileErrors.tarjeta_credito}
                 </p>}
                 {draftEditable && <label className="flex items-center gap-2 text-sm font-semibold text-brand-primaryInk">
                   <input type="checkbox" checked={detail.garantia?.estado === 'retenida' || detail.garantia?.estado === 'liberada'}
                     disabled={(detail.garantia?.estado ?? 'pendiente') !== 'pendiente' || contractDirty || identityDirty || identityBusy
                       || detail.garantia?.voucher?.estado !== 'coincide' || detail.garantia?.monto !== fields.montoGarantia
                       || detail.garantia?.voucher?.revisionDocumento !== detail.documentos.find(({ tipo }) => tipo === 'garantia_voucher')?.revision
                       || Boolean(files.garantia_voucher || files.tarjeta_credito) || base.revision < 1 || saving || Boolean(operation)}
                     onChange={(event) => {
                       if (event.target.checked) void perform('Registrando garantía retenida…', () => retainRentalContractGuarantee(reserva.id, base.revision));
                     }} />
                   Marcar garantía retenida
                 </label>}
                 {draftEditable && (contractDirty || files.garantia_voucher || files.tarjeta_credito) &&
                   <p className="text-xs text-brand-muted">Guarda el borrador y la evidencia pendiente antes de marcar la garantía retenida.</p>}
              </section>
              <section className="grid gap-2 border-t border-brand-line pt-3">
                <label className={field}>Observaciones<textarea rows={2} maxLength={2000} className={`${rentalInput} h-auto py-2`}
                  value={fields.notas} onChange={(event) => edit('notas', event.target.value)} /></label>
                <label className={field}>Condiciones generales<textarea rows={4} maxLength={16000}
                  placeholder="Pega las condiciones generales vigentes de UNITHOR"
                  className={`${rentalInput} h-auto py-2`} value={fields.condiciones}
                  onChange={(event) => edit('condiciones', event.target.value)} /></label>
              </section>
            </fieldset>
            <ContractCommercialEditor booking={detail.signedSnapshot?.reserva ?? reserva} value={{ ...commercial, ...(draftEditable && !isAgreement ? { descuento: discount } : {}) }}
              onChange={(next) => { setCommercial(next); if (!isAgreement) setDiscount(next.descuento ?? null); }}
              arriendo={rental} onRentalChange={changeRental} vehicles={availableVehicles} configuration={configuration.data?.configuration} disabled={!draftEditable}
              monthly={isAgreement ? { value: fields.tarifaMensual, onChange: (value) => edit('tarifaMensual', value) } : undefined} />
            <section aria-label="Garantía del contrato" className="grid gap-2 border-t border-brand-line pt-3 text-sm text-brand-primaryInk">
              <h3 className="font-bold">Garantía</h3>
              <p>{({ pendiente: 'Pendiente de retención', retenida: 'Retenida', liberada: 'Liberada' } as const)[detail.garantia?.estado ?? 'pendiente']}
                {detail.garantia?.estado === 'liberada' ? detail.garantia.liberadaAt && ` · ${formatRentalDate(detail.garantia.liberadaAt)}`
                  : detail.garantia?.retenidaAt && ` · ${formatRentalDate(detail.garantia.retenidaAt)}`}
                {detail.garantia?.referenciaLiberacion && ` · ${detail.garantia.referenciaLiberacion}`}</p>
            </section>
               {detail.firma && <section aria-label="Firma del contrato" className="grid gap-2 border-t border-brand-line pt-3 text-sm text-brand-primaryInk">
              <h3 className="font-bold">Contrato firmado</h3>
              <p>{detail.firma.nombre} · {formatRentalDate(detail.firma.signedAt)}</p>
              {detail.firma.url && <a className={`${button} justify-self-start`} href={detail.firma.url} target="_blank" rel="noopener noreferrer">Ver firma</a>}
            </section>}
          </>
         ) : detail.firma && <section aria-label="Firma del contrato" className="grid gap-2 text-sm text-brand-primaryInk">
           <h3 className="font-bold">Contrato firmado</h3>
           <p>{detail.firma.nombre} · {formatRentalDate(detail.firma.signedAt)}</p>
           {detail.firma.url && <a className={`${button} justify-self-start`} href={detail.firma.url} target="_blank" rel="noopener noreferrer">Ver firma</a>}
         </section>}
         {draftEditable && <section hidden={tab !== 'firma'} aria-label="Firma del contrato" className="grid gap-3 border-t border-brand-line pt-3">
          <h3 className="font-bold text-brand-primaryInk">Firma</h3>
           {isAgreement && !detail.convenioAprobado && <p role="status" className="text-sm text-amber-800">La empresa requiere aprobación de Finanzas y Administración.</p>}
           {(contractDirty || base.revision < 1 || Object.values(files).some(Boolean)) && <p role="status">Guarda el borrador y los adjuntos antes de firmar.</p>}
           {detail.garantia?.estado !== 'retenida' && <p role="status">Marca la garantía como retenida desde la pestaña Contrato.</p>}
          <label className={field}>Nombre de quien firma<input maxLength={180} className={rentalInput} value={signer}
            readOnly={!isAgreement} onChange={isAgreement ? (event) => setAgreementSigner(event.target.value) : undefined} /></label>
          <RentalSignaturePad value={signature} onChange={setSignature} disabled={Boolean(operation) || saving || identityBusy || uploading !== null || actStage !== null} label="Firma del arrendatario" />
          <button type="button" className="insights-primary justify-self-start disabled:opacity-50"
             disabled={contractDirty || base.revision < 1 || identityDirty || Object.values(files).some(Boolean) || !signature || !signer.trim()
              || detail.garantia?.estado !== 'retenida' || (isAgreement && (!detail.convenioAprobado || !fields.tarifaMensual))}
            title={contractDirty ? 'Guarda los cambios antes de firmar' : undefined} onClick={async () => {
              const data = rentalSignatureInputSchema.safeParse({ revision: base.revision, nombre: signer, firma: signature });
              if (!data.success) { setError(data.error.issues[0]?.message ?? 'Revisa la firma.'); return; }
              if (await perform('Firmando contrato…', () => signRentalContract(reserva.id, data.data))) { setSignature(''); setAgreementSigner(''); }
            }}>Firmar contrato</button>
        </section>}
        <div hidden={tab !== 'contrato'}>
          <ContractSettlementPanel detail={{ ...detail, estado: contractState }} canEdit={canEdit} admin={user?.role === 'admin' || user?.role === 'desarrollador'}
            disabled={Boolean(operation) || saving || uploading !== null || identityBusy || contractDirty && contractState !== 'anulado'} onAction={perform} onDirtyChange={setSettlementDirty} />
        </div>
      </div>
    </FormDialog>
    {actStage && <RentalActDialog booking={reserva} stage={actStage} readonly={!canPrepareAct} onClose={() => setActStage(null)}
      onConfirmed={(booking) => {
        queryClient.setQueryData<RentalContractDetail>(inputKey, (current) => current && ({ ...current, reserva: booking }));
        void queryClient.invalidateQueries({ queryKey: inputKey });
      }} />}
  </>;
}

export default function RentalContractDialog({ id, tab, canEdit, onClose, capture }: {
  id: number; tab: RentalContractTab; canEdit: boolean; onClose: () => void;
  capture?: RentalIdentityCapture;
}) {
  const query = useRentalContract(id);
  if (!query.data) return (
    <FormDialog id="rental-contract-loading" title="Contrato de arriendo" code="Rent a Car" headerVariant="brand"
      submitLabel="" hideSubmit submitDisabled dirty={false} pending={false} scrollBody
      onSubmit={(event) => event.preventDefault()} onClose={onClose}>
      <div className="p-5 text-sm text-brand-primaryInk">
        {query.isError ? <div role="alert" className="flex flex-wrap items-center gap-2">
          {getApiErrorMessage(query.error, 'No se pudo cargar el contrato.')}
          <button type="button" className={button} onClick={() => { void query.refetch(); }}>Reintentar</button>
        </div> : <p role="status">Cargando contrato…</p>}
      </div>
    </FormDialog>
  );
  return <ContractWorkspace key={id} detail={query.data} initialTab={tab} canEdit={canEdit} onClose={onClose}
    capture={capture} />;
}
