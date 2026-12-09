import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';

import { agreementsKey, downloadRentalAgreementFile } from '../../hooks/useRentalAgreements';
import { getApiErrorMessage } from '../../lib/api-error';

export const agreementCard = 'grid min-w-0 content-start gap-3 rounded-2xl border border-brand-line bg-white p-4';
export const agreementField = 'grid min-w-0 content-start gap-1 text-sm font-semibold text-brand-primaryInk';
export const agreementFile = 'w-full min-w-0 rounded-xl border border-brand-line bg-white p-2 text-sm font-normal';
export const agreementFileTypes = 'application/pdf,image/jpeg,image/png,image/webp';

export const useAgreementWrite = <T,>(write: () => Promise<T>) => {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: write,
    onSuccess: () => cache.invalidateQueries({ queryKey: agreementsKey }),
  });
};

export function AgreementError({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (!error) return null;
  return <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-800">
    <span>{getApiErrorMessage(error)}</span>
    {onRetry && <button type="button" className="insights-secondary" onClick={onRetry}>Reintentar</button>}
  </div>;
}

export function AgreementDownload({ path, filename, label }: { path: string; filename: string; label: string }) {
  const download = useMutation({ mutationFn: () => downloadRentalAgreementFile(path, filename) });
  return <div className="grid justify-items-start gap-1">
    <button type="button" className="insights-secondary" disabled={download.isPending} onClick={() => download.mutate()}>
      <Download aria-hidden="true" /> {download.isPending ? 'Descargando…' : label}
    </button>
    <AgreementError error={download.error} />
  </div>;
}
