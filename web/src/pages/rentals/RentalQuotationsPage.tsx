import { RENTAL_QUOTATION_STATES, RENTAL_QUOTATION_STATE_LABELS, RENTAL_VEHICLE_SIZES } from '@unithor/shared';
import { CalendarPlus, ChevronLeft, ChevronRight, Eye, FileSpreadsheet, FileText, Pencil, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import FormDialog from '../../components/common/FormDialog';
import RentACarNavigation from '../../components/rentals/RentACarNavigation';
import { rentalInput } from '../../components/rentals/rental-style';
import RentalQuotationDialog from '../../components/rentals/RentalQuotationDialog';
import RentalQuotationForm from '../../components/rentals/RentalQuotationForm';
import {
  rentalQuotationExportUrl, rentalQuotationPdfUrl, rentalQuotationReservationUrl, useRentalQuotation, useRentalQuotations,
} from '../../hooks/useRentalQuotations';
import { formatRentalDate, useRentalVehicles } from '../../hooks/useRentals';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp } from '../../lib/formatters';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';

import '../../components/rentals/rental-quotations.css';

import type { RentalQuotationDialogMode } from '../../components/rentals/RentalQuotationDialog';
import type { RentalQuotationQuery, RentalQuotationState } from '@unithor/shared';

type Selection = { id: number; mode: RentalQuotationDialogMode | 'edit' };

function QuotationSelection({ selection, onClose }: { selection: Selection; onClose: () => void }) {
  const quote = useRentalQuotation(selection.id);
  const vehicles = useRentalVehicles(selection.mode === 'edit');
  const loading = quote.isPending || (selection.mode === 'edit' && vehicles.isPending);
  const failed = (quote.isError && !quote.data) || (selection.mode === 'edit' && vehicles.isError && !vehicles.data);
  if (loading || failed || !quote.data) return <FormDialog id="rental-quotation-loading" title="Cotización" code="Rent a Car"
    dirty={false} pending={false} onClose={onClose} headerVariant="brand" scrollBody hideSubmit submitLabel="Cerrar"
    onSubmit={(event) => event.preventDefault()}>
    {failed ? <div className="grid gap-3">
      <p role="alert" className="rental-quote-error">{getApiErrorMessage(quote.error ?? vehicles.error, 'No se pudo cargar la cotización.')}</p>
      <button type="button" className="insights-secondary justify-self-start" onClick={() => {
        void quote.refetch(); if (selection.mode === 'edit') void vehicles.refetch();
      }}>Reintentar cotización</button>
    </div> : <p role="status">Cargando cotización…</p>}
  </FormDialog>;
  if (selection.mode === 'edit' && quote.data.estado === 'cotizada') return <RentalQuotationForm
    quote={quote.data} vehicles={vehicles.data ?? []} onClose={onClose} />;
  return <RentalQuotationDialog quote={quote.data} mode={selection.mode === 'edit' ? 'detail' : selection.mode} onClose={onClose} />;
}

export default function RentalQuotationsPage() {
  const user = useAuthStore((state) => state.user);
  const canRead = Boolean(user && hasUserPermission(user, 'rent_a_car', 'read'));
  const canCreate = canRead && Boolean(user && hasUserPermission(user, 'rent_a_car', 'create'));
  const canUpdate = canRead && Boolean(user && hasUserPermission(user, 'rent_a_car', 'update'));
  const canExport = canRead && Boolean(user && hasUserPermission(user, 'rent_a_car', 'export'));
  const hasActions = canUpdate || canExport;
  const [filters, setFilters] = useState<RentalQuotationQuery>({ q: '', page: 1 });
  const [creating, setCreating] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const validDates = !filters.fechaDesde || !filters.fechaHasta || filters.fechaDesde <= filters.fechaHasta;
  const quotes = useRentalQuotations(filters, canRead && validDates);
  const vehicles = useRentalVehicles(canCreate && creating);
  const updateFilter = <K extends keyof RentalQuotationQuery>(key: K, value: RentalQuotationQuery[K]) =>
    setFilters((current) => ({ ...current, [key]: value, page: 1 }));
  const total = quotes.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / (quotes.data?.pageSize || 20)));
  const columns = ['Cotización', 'Vehículo', 'Cliente', 'Retiro y devolución', 'Total', 'Estado', ...(hasActions ? ['Acciones'] : [])];
  if (!canRead) return <p role="alert" className="rental-quote-error">No tienes acceso a las cotizaciones de Rent a Car.</p>;
  return <section className="insights-page grid min-w-0 content-start gap-4" aria-label="Cotizaciones Rent a Car">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold text-brand-primaryInk sm:text-3xl">Cotizaciones Rent a Car</h1>
      {canCreate && <button type="button" className="insights-primary" onClick={() => setCreating(true)}><Plus aria-hidden="true" /> Nueva cotización</button>}
    </div>
    <RentACarNavigation activeTab="cotizaciones" />
    <div className="rental-quote-filters">
      <label className="grid min-w-0 gap-1 text-xs font-semibold text-brand-primaryInk">Buscar cotización
        <input type="search" maxLength={100} placeholder="Código, patente o cliente" className={rentalInput} value={filters.q ?? ''}
          onChange={(event) => updateFilter('q', event.target.value)} /></label>
      <label className="grid min-w-0 gap-1 text-xs font-semibold text-brand-primaryInk">Estado
        <select className={rentalInput} value={filters.estado ?? ''} onChange={(event) => updateFilter('estado', event.target.value as RentalQuotationState || undefined)}>
          <option value="">Todos los estados</option>{RENTAL_QUOTATION_STATES.map((state) => <option key={state} value={state}>{RENTAL_QUOTATION_STATE_LABELS[state]}</option>)}
        </select></label>
      <label className="grid min-w-0 gap-1 text-xs font-semibold text-brand-primaryInk">Desde
        <input type="date" className={rentalInput} value={filters.fechaDesde ?? ''} onChange={(event) => updateFilter('fechaDesde', event.target.value || undefined)} /></label>
      <label className="grid min-w-0 gap-1 text-xs font-semibold text-brand-primaryInk">Hasta
        <input type="date" className={rentalInput} value={filters.fechaHasta ?? ''} onChange={(event) => updateFilter('fechaHasta', event.target.value || undefined)} /></label>
      <label className="grid min-w-0 gap-1 text-xs font-semibold text-brand-primaryInk">Tamaño
        <select className={rentalInput} value={filters.tamano ?? ''} onChange={(event) => updateFilter('tamano', RENTAL_VEHICLE_SIZES.find((size) => size === event.target.value))}>
          <option value="">Todos los tamaños</option>{RENTAL_VEHICLE_SIZES.map((size) => <option key={size}>{size}</option>)}
        </select></label>
      <button type="button" className="insights-secondary" onClick={() => setFilters({ q: '', page: 1 })}>Limpiar</button>
      {canExport && validDates && <div className="flex flex-wrap gap-2">
        <a className="insights-secondary" href={rentalQuotationExportUrl(filters, 'pdf')} target="_blank" rel="noopener noreferrer"><FileText aria-hidden="true" /> PDF</a>
        <a className="insights-secondary" href={rentalQuotationExportUrl(filters, 'excel')}><FileSpreadsheet aria-hidden="true" /> Excel</a>
      </div>}
    </div>
    {!validDates ? <p role="alert" className="rental-quote-error">La fecha final debe ser igual o posterior a la inicial.</p>
      : quotes.isError ? <div className="grid gap-3 rounded-2xl bg-white p-4">
        <p role="alert">{getApiErrorMessage(quotes.error, 'No se pudieron cargar las cotizaciones.')}</p>
        <button type="button" className="insights-secondary justify-self-start" onClick={() => void quotes.refetch()}>Reintentar</button>
      </div> : quotes.isPending ? <p role="status" className="rental-quote-muted">Cargando cotizaciones…</p>
        : <div className="rental-quote-table-wrap">
          {quotes.data?.items.length ? <table className="rental-quote-table" aria-label="Cotizaciones Rent a Car">
            <thead><tr>{columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
            <tbody>{quotes.data.items.map((quote) => <tr key={quote.id}>
              <td><span className="rental-quote-row-label">Cotización</span>
                <button type="button" className="text-left font-bold underline decoration-transparent hover:decoration-current"
                  aria-label={`Ver detalle · ${quote.codigo}`} onClick={() => setSelection({ id: quote.id, mode: 'detail' })}>{quote.codigo}</button>
                <small>{formatRentalDate(quote.createdAt)}</small></td>
              <td><span className="rental-quote-row-label">Vehículo</span><strong>{quote.detalle.patente}</strong>
                <small>{quote.detalle.vehiculo}</small><small>{quote.detalle.tipoVehiculo}{quote.detalle.tamano ? ` · ${quote.detalle.tamano}` : ''}</small></td>
              <td><span className="rental-quote-row-label">Cliente</span>{quote.detalle.nombre}<small className="break-all">{quote.detalle.email}</small></td>
              <td><span className="rental-quote-row-label">Retiro y devolución · Chile</span>
                <span>{formatRentalDate(quote.input.retiroAt)}</span><small>{formatRentalDate(quote.input.devolucionAt)}</small></td>
              <td><span className="rental-quote-row-label">Total</span><strong>{formatClp(quote.detalle.total)}</strong></td>
              <td><span className="rental-quote-row-label">Estado</span><span className={`rental-quote-badge ${quote.estado}`}>{RENTAL_QUOTATION_STATE_LABELS[quote.estado]}</span>
                {quote.reservationCodigo && <Link className="mt-2 block text-xs font-semibold underline"
                  to={rentalQuotationReservationUrl(quote.reservationCodigo)}>Ver {quote.reservationCodigo}</Link>}</td>
              {hasActions && <td><span className="rental-quote-row-label">Acciones</span><div className="rental-quote-actions">
                <button type="button" className="rental-quote-action" title="Detalle" aria-label={`Detalle · ${quote.codigo}`}
                  onClick={() => setSelection({ id: quote.id, mode: 'detail' })}><Eye aria-hidden="true" /></button>
                {canExport && <a className="rental-quote-action" title="Ver PDF" aria-label={`Ver PDF · ${quote.codigo}`}
                  href={rentalQuotationPdfUrl(quote.id)} target="_blank" rel="noopener noreferrer"><FileText aria-hidden="true" /></a>}
                {canUpdate && quote.estado === 'cotizada' && <>
                  <button type="button" className="rental-quote-action" title="Editar" aria-label={`Editar · ${quote.codigo}`}
                    onClick={() => setSelection({ id: quote.id, mode: 'edit' })}><Pencil aria-hidden="true" /></button>
                  <button type="button" className="rental-quote-action" title="Cancelar cotización" aria-label={`Cancelar cotización · ${quote.codigo}`}
                    onClick={() => setSelection({ id: quote.id, mode: 'cancel' })}><X aria-hidden="true" /></button>
                  {canCreate && <button type="button" className="rental-quote-action" title="Crear reserva" aria-label={`Crear reserva · ${quote.codigo}`}
                    onClick={() => setSelection({ id: quote.id, mode: 'convert' })}><CalendarPlus aria-hidden="true" /></button>}
                </>}
              </div></td>}
            </tr>)}</tbody>
          </table> : <p className="p-6 text-center text-sm text-brand-muted">{Object.entries(filters).some(([key, value]) => key !== 'page' && value)
            ? 'Sin cotizaciones para estos filtros' : 'Aún no hay cotizaciones'}</p>}
          {quotes.data && <div className="rental-quote-pagination">
            <span>{total} {total === 1 ? 'cotización' : 'cotizaciones'}</span>
            {(pages > 1 || filters.page > 1) && <div>
              <button type="button" className="rental-quote-action disabled:opacity-30" aria-label="Página anterior"
                disabled={filters.page <= 1} onClick={() => setFilters({ ...filters, page: Math.min(filters.page - 1, pages) })}><ChevronLeft aria-hidden="true" /></button>
              <span>Página {filters.page} de {pages}</span>
              <button type="button" className="rental-quote-action disabled:opacity-30" aria-label="Página siguiente"
                disabled={filters.page >= pages} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}><ChevronRight aria-hidden="true" /></button>
            </div>}
          </div>}
        </div>}
    {creating && canCreate && <RentalQuotationForm vehicles={vehicles.data ?? []} onClose={() => setCreating(false)} />}
    {selection && <QuotationSelection key={`${selection.id}-${selection.mode}`} selection={selection} onClose={() => setSelection(null)} />}
  </section>;
}
