import { useRef } from 'react';

import RentalDocumentsEditor from './RentalDocumentsEditor';
import RentalIdentityScanner, { rentalIdentityAttachment } from './RentalIdentityScanner';

import type { ContractReadings } from './ContractFormSections';
import type { RentalContractFields } from '@unithor/shared';
import type { ComponentProps } from 'react';

type Props = ComponentProps<typeof RentalDocumentsEditor> & {
  readings: ContractReadings;
  editableDraft: boolean;
  agreement: boolean;
  onBusy: (busy: boolean) => void;
  applyIdentity: ComponentProps<typeof RentalIdentityScanner>['onApply'];
  changeDrivers: (drivers: RentalContractFields['conductoresAdicionales']) => void;
};

export default function ContractDocuments({ readings, editableDraft, agreement, onBusy, applyIdentity, changeDrivers, ...editor }: Props) {
  const { detail, files } = editor;
  const { campos, reserva } = detail;
  const panel = useRef<HTMLDivElement>(null);
  const { capture, setCapture } = readings;
  const incoming = capture && files[rentalIdentityAttachment(capture)] === capture.file ? capture : undefined;
  const extra = incoming?.attachmentType;
  const driver = extra && campos.conductoresAdicionales.find((item) => item.documentoLicencia === extra);
  return <>
    {editableDraft && incoming && <div ref={panel}>
      <RentalIdentityScanner key={extra} reservationId={reserva?.id} incomingCapture={incoming}
        fields={driver ? { ...campos, conductor: driver } : campos}
        documentTypes={[incoming.tipo]} conductorOnly={agreement || Boolean(driver)} autoFill attachByDefault
        disabled={Boolean(editor.pending)} onBusyChange={onBusy}
        expectedName={agreement || driver ? undefined : reserva?.detalle.nombre}
        expectedDocument={agreement || driver ? undefined : reserva?.detalle.rut}
        onApply={(next, photo, result) => {
          if (driver) {
            changeDrivers(campos.conductoresAdicionales.map((item) => item === driver ? { ...item, ...next.conductor } : item));
            if (photo && extra) editor.onPick(extra, photo.file);
          } else applyIdentity(next, photo, result);
        }} />
    </div>}
    <RentalDocumentsEditor {...editor} onScan={editableDraft ? (item) => {
        if (agreement && item.tipo !== 'licencia') return;
        if (item.attachmentType?.startsWith('licencia_extra_') &&
          !campos.conductoresAdicionales.some((person) => person.documentoLicencia === item.attachmentType)) return;
        setCapture(item);
        requestAnimationFrame(() => panel.current?.scrollIntoView?.({ block: 'nearest' }));
      } : undefined} />
  </>;
}
