import { RENTAL_ADDITIONAL_LICENSE_TYPES } from '@unithor/shared';

import { rentalInput } from './rental-style';
import RentalContractGuaranteeSelect, { rentalGuaranteeFields } from './RentalContractGuaranteeSelect';
import RentalGuaranteeEvidence from './RentalGuaranteeEvidence';
import RentalIdentityScanner from './RentalIdentityScanner';

import type { RentalConfiguration, RentalContractDetail, RentalContractFields, RentalDocumentType } from '@unithor/shared';

const field = 'grid min-w-0 gap-1 text-sm font-semibold text-brand-primaryInk';
const button = 'inline-flex min-h-10 items-center gap-2 rounded-xl border border-brand-line bg-white px-3 text-xs font-semibold text-brand-primaryInk hover:bg-brand-pale disabled:opacity-50';
type Driver = RentalContractFields['conductor'];
export type ContractFiles = Partial<Record<RentalDocumentType, File>>;
type FieldEditor = <K extends keyof RentalContractFields>(key: K, value: RentalContractFields[K]) => void;

type SharedProps = {
  detail?: RentalContractDetail;
  fields: RentalContractFields;
  edit: FieldEditor;
  files: ContractFiles;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  pick: (type: RentalDocumentType, file: File) => void;
};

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

export function ContractDrivers({ fields, edit, detail, files, busy, onBusy, pick, clear, onError, draftEditable }: SharedProps & {
  clear: (type: RentalDocumentType) => void;
  onError: (message: string) => void;
  draftEditable: boolean;
}) {
  const freeLicenseType = RENTAL_ADDITIONAL_LICENSE_TYPES.find((candidate) =>
    !fields.conductoresAdicionales.some(({ documentoLicencia }) => documentoLicencia === candidate)
    && !detail?.documentos.some(({ tipo }) => tipo === candidate) && !files[candidate]);
  return (
  <section className="grid gap-2 border-t border-brand-line pt-3">
    <h3 className="font-bold text-brand-primaryInk">Conductores</h3>
    <DriverFields driver={fields.conductor} onChange={(value) => edit('conductor', value)} />
     {fields.conductoresAdicionales.map((driver, index) => <div key={driver.documentoLicencia ?? `legacy-${index}`} className="grid gap-2 rounded-xl bg-brand-pale p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold text-brand-primaryInk">
        <span>Conductor adicional {index + 1}</span>
         {draftEditable && <button type="button" className={button} disabled={busy}
           onClick={() => {
             if (driver.documentoLicencia) clear(driver.documentoLicencia);
             edit('conductoresAdicionales', fields.conductoresAdicionales.filter((_driver, i) => i !== index));
           }}>Quitar</button>}
       </div>
       {draftEditable && <details>
         <summary className="cursor-pointer text-sm font-semibold">Escanear licencia del conductor {index + 1}</summary>
         <RentalIdentityScanner reservationId={detail?.reserva.id} disabled={busy} autoFill
           fields={{ ...fields, conductor: driver }} documentTypes={['licencia']} conductorOnly attachByDefault
           onBusyChange={onBusy} onApply={(next, photo) => {
             const type = driver.documentoLicencia ?? freeLicenseType;
             if (photo && !type) {
               onError('No hay otro espacio para adjuntar licencias. Revisa los adjuntos privados antes de continuar.');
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
       <button type="button" className={`${button} justify-self-start`} disabled={busy}
         onClick={() => edit('conductoresAdicionales', [...fields.conductoresAdicionales, {
           nombre: '', licencia: '', clase: '', vencimiento: '',
           ...(freeLicenseType ? { documentoLicencia: freeLicenseType } : {}),
         }])}>
        Agregar conductor
      </button>
    )}
  </section>
  );
}

export function ContractGuarantee({ fields, edit, detail, files, busy, onBusy, pick, configuration, isAgreement,
  guaranteeCategory, guaranteeCategoryName, guaranteeInsurance, locked, fileErrors, onChange, onVoucherReviewed }: SharedProps & {
  configuration?: RentalConfiguration;
  isAgreement: boolean;
  guaranteeCategory?: string | null;
  guaranteeCategoryName?: string | null;
  guaranteeInsurance?: string | null;
  locked: boolean;
  fileErrors: Partial<Record<RentalDocumentType, string>>;
  onChange: (next: Partial<RentalContractFields>) => void;
  onVoucherReviewed?: (file: File | undefined) => void;
}) {
  return <>
   <RentalContractGuaranteeSelect configuration={configuration} categoryId={guaranteeCategory}
     categoryName={guaranteeCategoryName} insuranceId={guaranteeInsurance} fields={fields} disabled={locked}
     onSelect={(selection) => onChange(rentalGuaranteeFields(selection))} />
  <RentalGuaranteeEvidence detail={detail} files={files} autoFill onVoucherReviewed={onVoucherReviewed} fields={fields}
    expectedName={fields.nombreDocumentoIdentidad || (isAgreement ? fields.conductor.nombre : fields.nombre)}
    disabled={locked || busy} onBusy={onBusy} onPick={pick} onApply={onChange}>
    <fieldset className="grid min-w-0 gap-2 sm:grid-cols-2" disabled={locked}>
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
  </>;
}

export function ContractTerms({ value, onChange }: {value: string; onChange: (value: string) => void}) {
  return <details className="contract-terms">
    <summary>Condiciones generales</summary>
    <textarea rows={5} maxLength={16000} aria-label="Condiciones generales" className={`${rentalInput} h-auto py-2`}
      value={value} onChange={(event) => onChange(event.target.value)} />
  </details>;
}
