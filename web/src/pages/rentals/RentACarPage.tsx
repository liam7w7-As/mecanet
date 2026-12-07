import { useQueryClient } from '@tanstack/react-query';
import { RENTAL_RETURN_GRACE_MS, RENTAL_STATES, RENTAL_STATE_LABELS } from '@unithor/shared';
import { Banknote, FileCheck2, FileSpreadsheet, FileText, KeyRound, ListFilter, Pencil, Plus, RotateCcw, Search, Timer, X } from 'lucide-react';
import { useState } from 'react';
import { matchPath, Navigate, useLocation, useSearchParams } from 'react-router-dom';

import DirectRentalContractForm from '../../components/rentals/DirectRentalContractForm';
import RentACarNavigation, { rentACarTabs as tabs } from '../../components/rentals/RentACarNavigation';
import { rentalInput } from '../../components/rentals/rental-style';
import RentalActDialog from '../../components/rentals/RentalActDialog';
import RentalActionDialog, { ACTION_LABELS } from '../../components/rentals/RentalActionDialog';
import RentalCalendar from '../../components/rentals/RentalCalendar';
import RentalConfigurationPanel from '../../components/rentals/RentalConfigurationPanel';
import RentalContractDialog from '../../components/rentals/RentalContractDialog';
import RentalContractDirectory from '../../components/rentals/RentalContractDirectory';
import { RentalPagination, RentalStatusBadge } from '../../components/rentals/RentalListControls';
import RentalResourceLibrary from '../../components/rentals/RentalResourceLibrary';
import RentalSimulationDialog from '../../components/rentals/RentalSimulationDialog';
import RentalTariffDialog from '../../components/rentals/RentalTariffDialog';
import ReservationForm from '../../components/rentals/ReservationForm';
import { listExportParams } from '../../hooks/useListExport';
import { rentalContractKey } from '../../hooks/useRentalContracts';
import { formatRentalDate, rentalPath, useRentalBookings, useRentalModels, useRentalVehicles } from '../../hooks/useRentals';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp } from '../../lib/formatters';
import { hasUserPermission } from '../../lib/permissions';
import { APP_ROUTES } from '../../lib/route-access';
import { useAuthStore } from '../../stores/auth.store';

import type { RentalAction } from '../../components/rentals/RentalActionDialog';
import type { RentalContractTab } from '../../components/rentals/RentalContractDirectory';
import type { RentalReservation, RentalState, RentalVehicle } from '@unithor/shared';

const columns = ['Reserva', 'Vehículo', 'Cliente', 'Retiro y devolución', 'Total', 'Estado', 'Acciones'];
const actionClass = 'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-pale text-brand-primaryInk hover:bg-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-primary';
const mobileLabel = 'mr-2 text-xs font-semibold text-brand-muted xl:hidden';
const lifecycleIcons = { deposito: Banknote, cancelar: X, entregar: KeyRound, devolver: RotateCcw };
const userActions = (booking: RentalReservation): RentalAction[] => {
  if (booking.estado === 'pendiente') return !booking.deposito || booking.depositoRechazado ? ['deposito', 'cancelar'] : [];
  if (booking.estado !== 'activo') return [];
  if (booking.entregadoAt) return ['devolver'];
  return Date.parse(booking.retiroAt) <= Date.now() ? ['entregar', 'cancelar'] : ['cancelar'];
};

export default function RentACarPage() {
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const canRead = Boolean(user && hasUserPermission(user, 'rent_a_car', 'read'));
  const canCreate = Boolean(user && hasUserPermission(user, 'rent_a_car', 'create'));
  const canUpdate = Boolean(user && hasUserPermission(user, 'rent_a_car', 'update'));
  const canExport = Boolean(user && hasUserPermission(user, 'rent_a_car', 'export'));
  const location = useLocation();
  const [params] = useSearchParams();
  const simulationEnabled = params.get('simulacion') === '1';
  const canSimulate = simulationEnabled && (user?.role === 'admin' || user?.role === 'desarrollador');
  const pathTab = tabs.find(({ path }) => path !== APP_ROUTES.rentACar.path && matchPath(path, location.pathname));
  const tab = pathTab?.value ?? tabs.find(({ value }) => value === params.get('tab'))?.value ?? 'reservas';
  const [documentView, setDocumentView] = useState<'biblioteca' | 'arriendos'>('arriendos');
  const [q, setSearch] = useState(() => (params.get('q') ?? '').slice(0, 100));
  const [state, setState] = useState<RentalState | ''>('');
  const [showFilters, setShowFilters] = useState(false);
  const [advanced, setAdvanced] = useState({ fechaDesde: '', fechaHasta: '', modelo: '' });
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState<'reserva' | 'contrato' | null>(null);
  const [tariff, setTariff] = useState<RentalVehicle | null>(null);
  const [action, setAction] = useState<{ booking: RentalReservation; action: RentalAction } | null>(null);
  const [contract, setContract] = useState<{ id: number; tab: RentalContractTab } | null>(null);
  const [simulation, setSimulation] = useState<RentalReservation | null>(null);
  const filters = {
    q, estado: state || undefined, fechaDesde: advanced.fechaDesde || undefined,
    fechaHasta: advanced.fechaHasta || undefined, modelo: advanced.modelo || undefined,
  };
  const validDates = !advanced.fechaDesde || !advanced.fechaHasta || advanced.fechaDesde <= advanced.fechaHasta;
  const reservations = useRentalBookings({ ...filters, page }, tab === 'reservas' && validDates);
  const models = useRentalModels(tab === 'reservas' && showFilters);
  const exportParams = new URLSearchParams(Object.entries(listExportParams(filters)).map(([key, value]) => [key, String(value)]));
  const directory = tab === 'contratos' || (tab === 'documentos' && documentView === 'arriendos');
  const resourceLibrary = tab === 'documentos' && documentView === 'biblioteca';
  const vehicles = useRentalVehicles(Boolean(creating) || tab === 'vehiculos' || tab === 'tarifas');
  const records = tab === 'reservas' ? reservations : vehicles;
  const visibleVehicles = vehicles.data?.filter((vehicle) =>
    [vehicle.patente, vehicle.marca, vehicle.modelo, vehicle.tarifa?.tipoVehiculo, vehicle.sucursal]
      .join(' ').toLocaleLowerCase().includes(q.trim().toLocaleLowerCase()),
  );
  if (tab === 'cotizaciones') {
    const nextParams = new URLSearchParams(params);
    nextParams.delete('tab');
    return <Navigate replace to={{ pathname: APP_ROUTES.rentACarQuotations.path, search: nextParams.toString(), hash: location.hash }} />;
  }
  return (
    <section aria-label="Rent a Car" className="insights-page grid min-w-0 content-start gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-brand-primaryInk sm:text-3xl">Rent a Car</h1>
        {canCreate && tab === 'reservas' && <button type="button" className="insights-primary" onClick={() => setCreating('reserva')}>
          <Plus aria-hidden="true" /> Nueva reserva
        </button>}
        {canRead && canCreate && canUpdate && tab === 'contratos' && <button type="button" className="insights-primary" onClick={() => setCreating('contrato')}>
          <Plus aria-hidden="true" /> Nuevo contrato
        </button>}
      </div>
      <RentACarNavigation activeTab={tab} onNavigate={() => { setSearch(''); setPage(1); }} />
      {tab === 'documentos' && <nav aria-label="Vistas de documentos" className="insights-tabs">
        {([
          ['biblioteca', 'Biblioteca general'],
          ['arriendos', 'Documentos de arriendos activos'],
        ] as const).map(([value, label]) => (
          <button key={value} type="button" aria-current={documentView === value ? 'page' : undefined}
            onClick={() => { setDocumentView(value); setSearch(''); setPage(1); }}>{label}</button>
        ))}
      </nav>}
      {tab !== 'configuracion' && !resourceLibrary && <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-brand-muted" aria-hidden="true" />
          <span className="sr-only">{tab === 'reservas' || directory ? 'Buscar reserva' : 'Buscar vehículo'}</span>
          <input type="search" value={q} maxLength={100} className={`${rentalInput} pl-9`}
            placeholder={tab === 'reservas' || directory ? 'Reserva, patente o cliente' :
              tab === 'calendario' ? 'Patente o modelo' : 'Patente, modelo o sucursal'}
            onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
        </label>
        {tab === 'reservas' && <select className={`${rentalInput} w-auto max-w-full`} aria-label="Estado de la reserva"
          value={state} onChange={(event) => { setState(RENTAL_STATES.find((value) => value === event.target.value) ?? ''); setPage(1); }}>
          <option value="">Todos los estados</option>
          {RENTAL_STATES.map((value) => <option key={value} value={value}>{RENTAL_STATE_LABELS[value]}</option>)}
        </select>}
        {tab === 'reservas' && (
          <button type="button" className="insights-secondary" aria-expanded={showFilters} aria-controls="rental-filters"
            onClick={() => setShowFilters(!showFilters)}><ListFilter aria-hidden="true" /> Filtros
            {Object.values(advanced).filter(Boolean).length > 0 && ` (${Object.values(advanced).filter(Boolean).length})`}
          </button>
        )}
        {tab === 'reservas' && canExport && validDates && (
          <a className="insights-secondary" href={`/api${rentalPath}/reservations/excel?${exportParams}`}
            download="reservas-rent-a-car.xlsx" aria-label="Exportar reservas a Excel"><FileSpreadsheet aria-hidden="true" /> Excel</a>
        )}
      </div>}
      {tab === 'reservas' && showFilters && (
        <div id="rental-filters" className="grid items-end gap-2 rounded-xl border border-brand-line bg-white p-3 sm:grid-cols-3">
          {(['fechaDesde', 'fechaHasta'] as const).map((key) => (
            <label key={key} className="grid min-w-0 gap-1 text-xs font-semibold text-brand-primaryInk">
              {key === 'fechaDesde' ? 'Creada desde' : 'Creada hasta'}
              <input type="date" className={rentalInput} value={advanced[key]}
                onChange={(event) => { setAdvanced({ ...advanced, [key]: event.target.value }); setPage(1); }} />
            </label>
          ))}
          <label className="grid min-w-0 gap-1 text-xs font-semibold text-brand-primaryInk">Modelo
            <select className={rentalInput} value={advanced.modelo} onChange={(event) => {
              setAdvanced({ ...advanced, modelo: event.target.value }); setPage(1);
            }}>
              <option value="">Todos los modelos</option>
              {models.data?.map((model) => <option key={model} value={model}>{model}</option>)}
            </select>
          </label>
        </div>
      )}
      {tab === 'configuracion' ? (
        <RentalConfigurationPanel />
      ) : resourceLibrary ? (
        <RentalResourceLibrary />
      ) : tab === 'calendario' ? (
        <RentalCalendar search={q} onContract={(id) => setContract({ id, tab: 'contrato' })} />
      ) : directory ? (
        <RentalContractDirectory tab={tab === 'contratos' ? 'contrato' : 'documentos'} search={q} page={page}
          onPage={setPage} onOpen={(id, nextTab) => setContract({ id, tab: nextTab })} />
      ) : tab === 'reservas' && !validDates ? (
        <p role="alert" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">La fecha final debe ser igual o posterior a la inicial.</p>
      ) : records.isError ? (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-white p-4 text-sm text-brand-primaryInk">
          <p role="alert">{getApiErrorMessage(records.error, 'No se pudo cargar la lista.')}</p>
          <button type="button" className="insights-secondary" onClick={() => { void records.refetch(); }}>Reintentar</button>
        </div>
      ) : records.isPending ? (
        <div aria-label="Cargando registros" role="status" className="space-y-2">
          {[0, 1, 2].map((row) => <div key={row} className="h-14 animate-pulse rounded-2xl bg-white" />)}
        </div>
      ) : tab === 'reservas' ? (
        <div className="rounded-2xl border border-brand-line bg-white">
          {reservations.data?.items.length ? (
            <table className="block w-full text-left text-sm xl:table">
              <thead className="sr-only bg-brand-pale text-xs text-brand-primaryInk xl:not-sr-only">
                <tr>{columns.map((column) => <th key={column} scope="col" className="px-3 py-3 first:rounded-tl-2xl last:rounded-tr-2xl">{column}</th>)}</tr>
              </thead>
              <tbody className="block divide-y divide-brand-line xl:table-row-group">
                {reservations.data.items.map((booking) => (
                  <tr key={booking.id} className="grid grid-cols-2 items-start gap-x-3 gap-y-2 p-3 text-brand-primaryInk hover:bg-slate-50 sm:grid-cols-3 xl:table-row xl:p-0">
                    <th scope="row" className="min-w-0 text-left font-bold xl:px-3 xl:py-3">
                      {booking.codigo}<span className="block text-xs font-normal text-brand-muted">{formatRentalDate(booking.createdAt)}</span>
                    </th>
                    <td className="min-w-0 break-words xl:px-3 xl:py-3">
                      <span className="font-semibold">{booking.detalle.patente}</span>
                      <span className="block text-xs text-brand-muted">{booking.detalle.vehiculo || booking.detalle.tipoVehiculo}</span>
                    </td>
                    <td className="col-span-2 min-w-0 break-words sm:col-span-1 xl:px-3 xl:py-3"><span className={mobileLabel}>Cliente</span>{booking.detalle.nombre}</td>
                    <td className="col-span-2 min-w-0 text-xs sm:col-span-1 xl:px-3 xl:py-3">
                      <span className="block"><span className="text-brand-muted">Retiro </span>{formatRentalDate(booking.retiroAt)}</span>
                      <span className="block"><span className="text-brand-muted">Dev. </span>{formatRentalDate(booking.devolucionAt)}</span>
                      {booking.devueltoAt && <span className="block">
                        <span className="text-brand-muted">Recibido </span>{formatRentalDate(booking.devueltoAt)}
                      </span>}
                    </td>
                    <td className="min-w-0 font-semibold xl:px-3 xl:py-3">
                      <span className={mobileLabel}>Total</span>{formatClp(booking.detalle.total + (booking.cierreDevolucion?.recargo ?? 0))}
                      {Boolean(booking.cierreDevolucion?.recargo) &&
                        <span className="mt-1 block text-xs text-amber-900">Recargo {formatClp(booking.cierreDevolucion?.recargo ?? 0)}</span>}
                    </td>
                    <td className="min-w-0 xl:px-3 xl:py-3">
                      <RentalStatusBadge state={booking.estado} />
                      {booking.estado === 'pendiente' && booking.deposito && !booking.depositoRechazado &&
                        <span className="mt-1 block text-xs text-brand-muted">Depósito por verificar</span>}
                      {booking.estado === 'pendiente' && booking.depositoRechazado &&
                        <span className="mt-1 block text-xs text-red-800">Depósito rechazado</span>}
                      {booking.estado === 'activo' && booking.entregadoAt &&
                        <span className="mt-1 block text-xs text-brand-muted">
                          {Date.now() > Date.parse(booking.devolucionAt) + RENTAL_RETURN_GRACE_MS ? 'Devolución atrasada' : 'Entregado'}
                        </span>}
                    </td>
                    <td className="min-w-0 xl:px-3 xl:py-3">
                      <div className="flex flex-wrap gap-1.5">
                        <a className={actionClass} href={`/api${rentalPath}/reservations/${booking.id}/pdf`} target="_blank"
                          rel="noopener noreferrer" aria-label={`Abrir PDF de ${booking.codigo}`} title="Abrir PDF">
                          <FileText className="h-4 w-4" aria-hidden="true" />
                        </a>
                        <button type="button" className={actionClass} title="Abrir contrato"
                          aria-label={`Abrir contrato de ${booking.codigo}`}
                          onClick={() => setContract({ id: booking.id, tab: 'contrato' })}>
                          <FileCheck2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                        {booking.estado === 'devuelto' && <button type="button" className={actionClass} title="Ver devolución"
                          aria-label={`Ver devolución de ${booking.codigo}`}
                          onClick={() => setAction({ booking, action: 'devolver' })}>
                          <RotateCcw className="h-4 w-4" aria-hidden="true" />
                        </button>}
                        {canUpdate && userActions(booking).map((value) => {
                          const Icon = lifecycleIcons[value];
                          return <button key={value} type="button" className={actionClass} title={ACTION_LABELS[value]}
                            aria-label={`${ACTION_LABELS[value]} · ${booking.codigo}`}
                            onClick={() => setAction({ booking, action: value })}><Icon className="h-4 w-4" aria-hidden="true" /></button>;
                        })}
                        {canSimulate && <button type="button" className="insights-secondary" title="Simular horarios"
                          aria-label={`Simular horarios · ${booking.codigo}`}
                          onClick={() => setSimulation(booking)}>
                          <Timer aria-hidden="true" /> Simular
                        </button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="p-6 text-center text-sm text-brand-muted">{q || state ? 'Sin reservas para estos filtros' : 'Aún no hay reservas'}</p>}
          {reservations.data && <RentalPagination page={page} pageSize={reservations.data.pageSize}
            total={reservations.data.total} onPage={setPage} />}
        </div>
      ) : (
        <ul className="divide-y divide-brand-line rounded-2xl border border-brand-line bg-white">
          {visibleVehicles?.length ? visibleVehicles.map((vehicle) => (
            <li key={vehicle.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm text-brand-primaryInk">
              <div className="min-w-0">
                <p className="font-bold">{vehicle.patente}</p>
                <p className="break-words text-xs text-brand-muted">{[vehicle.marca, vehicle.modelo, vehicle.sucursal].filter(Boolean).join(' · ')}</p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <div className="text-sm">
                  <p className="font-semibold">{vehicle.tarifa ? `${formatClp(vehicle.tarifa.precioDiario)} / 24 h` : 'Sin tarifa'}</p>
                  {vehicle.tarifa && <p className="text-xs text-brand-muted">{vehicle.tarifa.tipoVehiculo}</p>}
                </div>
                {tab === 'tarifas' && canUpdate && <button type="button" className="insights-secondary"
                  aria-label={`Editar tarifa de ${vehicle.patente}`} onClick={() => setTariff(vehicle)}>
                  <Pencil aria-hidden="true" /> {vehicle.tarifa ? 'Editar tarifa' : 'Configurar tarifa'}
                </button>}
              </div>
            </li>
          )) : <li className="p-6 text-center text-sm text-brand-muted">{q ? 'Sin coincidencias' : 'No hay vehículos disponibles en Flota'}</li>}
        </ul>
      )}
      {creating === 'reserva' && canCreate && !vehicles.isPending && !vehicles.isError &&
        <ReservationForm vehicles={vehicles.data ?? []} onClose={() => setCreating(null)} />}
      {creating === 'contrato' && canRead && canCreate && canUpdate && !vehicles.isPending && !vehicles.isError &&
        <DirectRentalContractForm vehicles={vehicles.data ?? []} onClose={() => setCreating(null)} onCreated={(detail) => {
          queryClient.setQueryData(rentalContractKey(detail.reserva.id), detail);
          setCreating(null);
          setContract({ id: detail.reserva.id, tab: 'contrato' });
        }} />}
      {creating && vehicles.isPending && <p role="status" className="text-sm text-brand-muted">Cargando patentes…</p>}
      {creating && vehicles.isError && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl bg-white p-3 text-sm">
          No se pudieron cargar las patentes.
          <button type="button" className="insights-secondary" onClick={() => { void vehicles.refetch(); }}>Reintentar</button>
          <button type="button" className="insights-secondary" onClick={() => setCreating(null)}>Cerrar</button>
        </div>
      )}
      {tariff && canUpdate && <RentalTariffDialog vehicle={tariff} onClose={() => setTariff(null)} />}
      {action && (action.action === 'entregar' || action.action === 'devolver') && (canUpdate || action.booking.estado === 'devuelto') &&
        <RentalActDialog booking={action.booking} stage={action.action === 'entregar' ? 'entrega' : 'devolucion'} onClose={() => setAction(null)} />}
      {action && (action.action === 'deposito' || action.action === 'cancelar') && canUpdate &&
        <RentalActionDialog booking={action.booking} action={action.action} onClose={() => setAction(null)} />}
      {contract && <RentalContractDialog {...contract} canEdit={canUpdate} onClose={() => setContract(null)} />}
      {simulation && canSimulate &&
        <RentalSimulationDialog booking={simulation} onClose={() => setSimulation(null)} />}
    </section>
  );
}
