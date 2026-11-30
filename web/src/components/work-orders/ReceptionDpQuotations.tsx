import { getQuotationGrossTotal } from '@unithor/shared';
import { FileText } from 'lucide-react';
import { useState } from 'react';

import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useQuotations } from '../../hooks/useQuotations';
import { formatClp, formatDate } from '../../lib/formatters';
import Pagination from '../common/Pagination';

export default function ReceptionDpQuotations({ vehicleId, selectedId, selectedCode, onSelect }: {
  vehicleId: number;
  selectedId: number | null;
  selectedCode?: string;
  onSelect: (id: number | null) => void;
}) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const term = useDebouncedValue(search.trim(), 250);
  const list = useQuotations({
    origen: 'dp', vehicleId, workOrderLinked: false, archiveStatus: 'active',
    search: term || undefined, page, pageSize: 5,
  }, selectedId === null);

  return (
    <section aria-label="Cotizaciones D&P" className="space-y-3 rounded-xl border border-brand-line bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold text-brand-primaryInk">
          <FileText className="h-4 w-4" aria-hidden="true" /> Cotizaciones D&amp;P
        </h2>
        {selectedId !== null && (
          <button type="button" onClick={() => onSelect(null)} className="secondary-button">
            Quitar cotización
          </button>
        )}
      </div>
      {selectedId !== null ? (
        selectedCode ? <p className="text-sm font-semibold">{selectedCode}</p> : null
      ) : (
        <>
          <input type="search" value={search} aria-label="Buscar cotización D&P"
            placeholder="Buscar por código" onChange={(event) => { setSearch(event.target.value); setPage(1); }}
            className="h-10 w-full max-w-xs rounded-lg border border-brand-line px-3 text-sm"
          />
          {list.isError ? (
            <p role="alert" className="text-sm text-brand-coralInk">
              No se pudieron cargar las cotizaciones D&amp;P.{' '}
              <button type="button" className="font-semibold underline" onClick={() => void list.refetch()}>Reintentar</button>
            </p>
          ) : list.isPending || list.isPlaceholderData || search.trim() !== term ? (
            <p role="status" className="text-sm text-brand-muted">Cargando cotizaciones…</p>
          ) : list.data?.items?.length ? (
            <>
              <ul className="divide-y divide-brand-line">
                {list.data.items.map((quote) => (
                  <li key={quote.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-brand-primaryInk">{quote.codigo}</p>
                      <p className="text-sm text-brand-muted">{formatDate(quote.createdAt)} · {formatClp(getQuotationGrossTotal(quote.total))}</p>
                    </div>
                    <button type="button" className="primary-button" onClick={() => onSelect(quote.id)}
                      aria-label={`Usar cotización ${quote.codigo}`}>Usar cotización</button>
                  </li>
                ))}
              </ul>
              {list.data.totalPages > 1 && (
                <Pagination page={page} totalPages={list.data.totalPages} total={list.data.total} onPageChange={setPage} />
              )}
            </>
          ) : (
            <p className="text-sm text-brand-muted">Sin cotizaciones D&amp;P disponibles para este vehículo.</p>
          )}
        </>
      )}
    </section>
  );
}
