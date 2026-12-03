import { RENTAL_STATE_LABELS } from '@unithor/shared';
import { ChevronLeft, ChevronRight } from 'lucide-react';

import type { RentalState } from '@unithor/shared';

const stateColors: Record<RentalState, string> = {
  pendiente: 'bg-slate-100 text-slate-700',
  activo: 'bg-emerald-100 text-emerald-800',
  cancelado: 'bg-red-100 text-red-800',
  vencido: 'bg-yellow-100 text-yellow-900',
  devuelto: 'bg-blue-100 text-blue-800',
};

export const RentalStatusBadge = ({ state }: { state: RentalState }) => (
  <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${stateColors[state]}`}>
    {RENTAL_STATE_LABELS[state]}
  </span>
);

export const RentalPagination = ({ page, pageSize, total, onPage }: {
  page: number; pageSize: number; total: number; onPage: (page: number) => void;
}) => {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm text-brand-muted">
      <span>{total} {total === 1 ? 'reserva' : 'reservas'}</span>
      {(pages > 1 || page > 1) && (
        <div className="flex items-center gap-2">
          <button type="button" aria-label="Página anterior" className="rounded-lg p-2 hover:bg-brand-pale disabled:opacity-30"
            disabled={page <= 1} onClick={() => onPage(Math.min(page - 1, pages))}><ChevronLeft className="h-4 w-4" /></button>
          <span>Página {page} de {pages}</span>
          <button type="button" aria-label="Página siguiente" className="rounded-lg p-2 hover:bg-brand-pale disabled:opacity-30"
            disabled={page >= pages} onClick={() => onPage(page + 1)}><ChevronRight className="h-4 w-4" /></button>
        </div>
      )}
    </div>
  );
};
