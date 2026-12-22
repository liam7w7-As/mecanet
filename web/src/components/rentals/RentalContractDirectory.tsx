import { RENTAL_CONTRACT_STATE_LABELS } from '@unithor/shared';

import { RentalPagination, RentalStatusBadge } from './RentalListControls';
import { rentalContractPdfUrl, useRentalContractDirectory } from '../../hooks/useRentalContracts';
import { formatRentalDate } from '../../hooks/useRentals';
import { getApiErrorMessage } from '../../lib/api-error';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';

import type { RentalListFilters } from './RentalFiltersPanel';
import type { ContractDirectoryFilters, ContractState } from '../../hooks/useRentalContracts';

import '../../styles/rac-contracts-v38.css';

export type RentalContractTab = 'contrato' | 'documentos' | 'entrega' | 'devolucion' | 'firma';
export function RentalContractStatusBadge({ state }: { state: ContractState }) {
  return <span className="rac-contract-badge">{RENTAL_CONTRACT_STATE_LABELS[state]}</span>;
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
  if (query.isError) return <div role="alert" className="rac-contract-list rac-contract-error">
    {getApiErrorMessage(query.error, 'No se pudo cargar la lista.')}
    <button type="button" className="insights-secondary" onClick={() => { void query.refetch(); }}>Reintentar</button>
  </div>;
  if (query.isPending) return <div role="status" aria-label="Cargando registros" className="rac-contract-list grid gap-2">
    {[0, 1, 2].map((row) => <div key={row} className="h-20 animate-pulse rounded-xl bg-slate-50" />)}
  </div>;
  return (
    <div className="rac-contract-list">
      {!query.data.items.length && <p className="p-6 text-center text-sm text-brand-muted">
        {documents ? search.trim() ? 'Sin coincidencias' : 'No hay vehículos en arriendo' : 'Aún no hay contratos'}
      </p>}
      <ul className="rac-contract-rows">
        {query.data.items.map((booking) => (
          <li key={booking.id} className="rac-contract-row">
            <div className="rac-contract-client">
              <b>{booking.codigo} · {booking.detalle.patente}</b>
              <p className="rac-contract-muted">
                {booking.detalle.nombre}
                {booking.detalle.categoriaRentacarNombre && <><br />{booking.detalle.categoriaRentacarNombre}</>}
              </p>
            </div>
            <div className="rac-contract-period">
              {documents ? <RentalStatusBadge state={booking.estado} /> : <RentalContractStatusBadge state={booking.contratoEstado ?? 'borrador'} />}
              <p className="rac-contract-muted">
                {formatRentalDate(booking.retiroAt)} → {formatRentalDate(booking.devolucionAt)}
              </p>
            </div>
            <div className="rac-contract-actions">
              <button type="button" onClick={() => onOpen(booking.id, tab)}>
                {documents ? 'Ver documentos' : 'Abrir contrato'}
              </button>
              {!documents && canSign && (booking.contratoEstado ?? 'borrador') === 'borrador' &&
                <button type="button" onClick={() => onOpen(booking.id, 'firma')}>
                  Poner firma
                </button>}
              {canExport && <a href={rentalContractPdfUrl(booking.id)} target="_blank"
                rel="noopener noreferrer" aria-label={`Imprimir contrato de ${booking.codigo}`}>
                Imprimir
              </a>}
            </div>
          </li>
        ))}
      </ul>
      <RentalPagination page={page} total={query.data.total} pageSize={query.data.pageSize} onPage={onPage} />
    </div>
  );
}
