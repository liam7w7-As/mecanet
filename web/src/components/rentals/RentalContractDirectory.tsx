import { RENTAL_CONTRACT_STATE_LABELS } from '@unithor/shared';
import { FileCheck2, FolderOpen, PenLine, Printer } from 'lucide-react';

import { RentalPagination, RentalStatusBadge } from './RentalListControls';
import { rentalContractPdfUrl, useRentalContractDirectory } from '../../hooks/useRentalContracts';
import { formatRentalDate } from '../../hooks/useRentals';
import { getApiErrorMessage } from '../../lib/api-error';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';

import type { RentalListFilters } from './RentalFiltersPanel';
import type { ContractDirectoryFilters, ContractState } from '../../hooks/useRentalContracts';

export type RentalContractTab = 'contrato' | 'documentos' | 'entrega' | 'devolucion' | 'firma';
const contractColors: Record<ContractState, string> = {
  borrador: 'bg-slate-100 text-slate-700', activo: 'bg-emerald-100 text-emerald-800',
  devuelto_por_cobrar: 'bg-amber-100 text-amber-900', finalizado: 'bg-blue-100 text-blue-800', anulado: 'bg-red-100 text-red-800',
};
export function RentalContractStatusBadge({ state }: { state: ContractState }) {
  return <span className={`inline-flex rounded-full px-2 py-1 text-xs font-semibold ${contractColors[state]}`}>{RENTAL_CONTRACT_STATE_LABELS[state]}</span>;
}

export default function RentalContractDirectory({ tab, search, page, onPage, onOpen, filters }: {
  filters?: RentalListFilters & ContractDirectoryFilters;
  tab: Extract<RentalContractTab, 'contrato' | 'documentos'>; search: string; page: number;
  onPage: (page: number) => void; onOpen: (id: number, tab: RentalContractTab) => void;
}) {
  const user = useAuthStore((state) => state.user);
  const canExport = Boolean(user && hasUserPermission(user, 'rent_a_car', 'export'));
  const canSign = Boolean(user && hasUserPermission(user, 'rent_a_car', 'update'));
  const documents = tab === 'documentos';
  const query = useRentalContractDirectory(documents, search, page, filters);
  if (query.isError) return <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl bg-white p-4 text-sm">
    {getApiErrorMessage(query.error, 'No se pudo cargar la lista.')}
    <button type="button" className="insights-secondary" onClick={() => { void query.refetch(); }}>Reintentar</button>
  </div>;
  if (query.isPending) return <div role="status" aria-label="Cargando registros" className="grid gap-2">
    {[0, 1, 2].map((row) => <div key={row} className="h-14 animate-pulse rounded-xl bg-white" />)}
  </div>;
  return (
    <div className="rounded-2xl border border-brand-line bg-white">
      {!query.data.items.length && <p className="p-6 text-center text-sm text-brand-muted">
        {documents ? search.trim() ? 'Sin coincidencias' : 'No hay vehículos en arriendo' : 'Aún no hay contratos'}
      </p>}
      <ul className="divide-y divide-brand-line">
        {query.data.items.map((booking) => (
          <li key={booking.id} className="grid min-w-0 gap-3 p-4 text-sm text-brand-primaryInk sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center">
            <div className="min-w-0 break-words">
              <p className="font-bold">{booking.codigo} · {booking.detalle.patente}</p>
               <p>{booking.detalle.nombre}</p>
               {booking.detalle.categoriaRentacarNombre && <p className="text-xs text-brand-muted">{booking.detalle.categoriaRentacarNombre}</p>}
            </div>
            <div className="min-w-0">
              {documents ? <RentalStatusBadge state={booking.estado} /> : <RentalContractStatusBadge state={booking.contratoEstado ?? 'borrador'} />}
              <p className="mt-1 text-xs text-brand-muted">
                {formatRentalDate(booking.retiroAt)} → {formatRentalDate(booking.devolucionAt)}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="insights-primary" onClick={() => onOpen(booking.id, tab)}>
                {documents ? <FolderOpen aria-hidden="true" /> : <FileCheck2 aria-hidden="true" />}
                {documents ? 'Ver documentos' : 'Abrir contrato'}
              </button>
              {!documents && canSign && (booking.contratoEstado ?? 'borrador') === 'borrador' &&
                <button type="button" className="insights-secondary" onClick={() => onOpen(booking.id, 'firma')}>
                  <PenLine aria-hidden="true" /> Poner firma
                </button>}
              {canExport && <a className="insights-secondary" href={rentalContractPdfUrl(booking.id)} target="_blank"
                rel="noopener noreferrer" aria-label={`Imprimir contrato de ${booking.codigo}`}>
                <Printer aria-hidden="true" /> Imprimir
              </a>}
            </div>
          </li>
        ))}
      </ul>
      <RentalPagination page={page} total={query.data.total} pageSize={query.data.pageSize} onPage={onPage} />
    </div>
  );
}
