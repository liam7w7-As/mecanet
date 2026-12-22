import { FileText, FolderOpen, KeyRound, PenLine, RotateCcw } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';

import FormDialog from '../common/FormDialog';

import type { RentalContractTab } from './RentalContractDirectory';
import type { ComponentProps, ReactNode } from 'react';

const tabs = [
  { value: 'contrato', label: 'Contrato', icon: FileText },
  { value: 'documentos', label: 'Documentos', icon: FolderOpen },
  { value: 'entrega', label: 'Entrega', icon: KeyRound },
  { value: 'devolucion', label: 'Devolución', icon: RotateCcw },
] as const;

type Props = Omit<ComponentProps<typeof FormDialog>, 'className' | 'headerVariant' | 'scrollBody' | 'footerAction'> & {
  tab: RentalContractTab;
  onTab: (tab: RentalContractTab) => void;
  onChange?: () => void;
  reviewPending: boolean;
  signature?: 'create' | 'open';
  signatureDisabled?: boolean;
  status?: ReactNode;
};

export default function ContractEditor({ tab, onTab, onChange, reviewPending, signature, signatureDisabled,
  status, children, ...dialog }: Props) {
  const top = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const viewport = top.current?.closest('.reception-edit-scroll');
    if (viewport) viewport.scrollTop = 0;
  }, [tab]);
  return <FormDialog {...dialog} scrollBody headerVariant="brand"
    className="rental-dialog rental-contract-dialog contract-workspace rac-contract-modal contract-editor"
    footerAction={signature && tab !== 'firma' && <button
      type={signature === 'create' ? 'submit' : 'button'} value="sign"
      onClick={signature === 'open' ? () => onTab('firma') : undefined}
      className="reception-primary-button contract-sign-action"
      disabled={dialog.pending || reviewPending || signatureDisabled}>
      <PenLine aria-hidden="true" />{signature === 'create' ? 'Continuar a firma' : 'Firma'}
    </button>}>
    <div className="rac-contract-content" onChange={onChange}>
      <div className="contract-nav" ref={top}>
        <div role="group" aria-label="Ficha del arriendo" className="rac-contract-tabs">
          {tabs.map(({ value, label, icon: Icon }) =>
            <button type="button" key={value} aria-pressed={tab === value} disabled={reviewPending}
              onClick={() => onTab(value)} className="rac-contract-tab">
              <Icon className="h-4 w-4" aria-hidden="true" />{label}
            </button>)}
        </div>
        {status}
      </div>
      {children}
    </div>
  </FormDialog>;
}
