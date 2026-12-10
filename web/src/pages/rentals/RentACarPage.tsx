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
import RentalFiltersPanel, { filterRentalVehicles, rentalVehicleType, validRentalFilterDates } from '../../components/rentals/RentalFiltersPanel';
import { RentalPagination, RentalStatusBadge } from '../../components/rentals/RentalListControls';
import RentalResourceLibrary from '../../components/rentals/RentalResourceLibrary';
import RentalSimulationDialog from '../../components/rentals/RentalSimulationDialog';
import RentalTariffDialog from '../../components/rentals/RentalTariffDialog';
import RentalTariffsPanel from '../../components/rentals/RentalTariffsPanel';
import ReservationForm from '../../components/rentals/ReservationForm';
import { listExportParams } from '../../hooks/useListExport';
import { useRentalConfiguration } from '../../hooks/useRentalConfiguration';
import { rentalContractKey } from '../../hooks/useRentalContracts';
import { formatRentalDate, rentalPath, useRentalBookings, useRentalModels, useRentalVehicles } from '../../hooks/useRentals';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp } from '../../lib/formatters';
import { hasUserPermission } from '../../lib/permissions';
import { APP_ROUTES } from '../../lib/route-access';
import { useAuthStore } from '../../stores/auth.store';

import type { RentalAction } from '../../components/rentals/RentalActionDialog';
import type { RentalContractTab } from '../../components/rentals/RentalContractDirectory';
import type { RentalListFilters } from '../../components/rentals/RentalFiltersPanel';
import type { RentalReservation, RentalState, RentalVehicle } from '@unithor/shared';

const columns = ['Reserva', 'Vehículo', 'Cliente', 'Retiro y devolución', 'Total', 'Estado', 'Acciones'];
const actionClass = 'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-pale text-brand-primaryInk hover:bg-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-primary';
const mobileLabel = 'mr-2 text-xs font-semibold text-brand-muted xl:hidden';
const lifecycleIcons = { deposito: Banknote, cancelar: X, entregar: KeyRound, devolver: RotateCcw };
const userActions = (booking: RentalReservation): RentalAction[] => {
  if (booking.contratoEstado === 'finalizado' || booking.contratoEstado === 'anulado') return [];
  if (booking.contratoEstado === 'activo' || booking.contratoEstado === 'devuelto_por_cobrar')
    return booking.devueltoAt ? [] : booking.entregadoAt ? ['devolver'] : ['entregar', 'cancelar'];
  if (booking.estado === 'pendiente') return [
    ...(!booking.deposito || booking.depositoRechazado ? ['deposito'] as const : []), 'cancelar',
    ...(booking.contratoEstado === 'borrador' ? ['entregar'] as const : []),
  ];
  if (booking.estado !== 'activo') return [];
  if (booking.entregadoAt) return ['devolver'];
  return ['entregar', 'cancelar'];
};

export default function RentACarPage() {
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const canRead = Boolean(user && hasUserPermission(user, 'rent_a_car', 'read'));
  const canCreate = Boolean(user && hasUserPermission(user, 'rent_a_car', 'create'));
  const canUpdate = Boolean(user && hasUserPermission(user, 'rent_a_car', 'update'));
  const canExport = Boolean(user && hasUserPermission(user, 'rent_a_car', 'export'));
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const canSimulate = canRead && (user?.role === 'admin' || user?.role === 'desarrollador');
  const pathTab = tabs.find(({ path }) => path !== APP_ROUTES.rentACar.path && matchPath(path, location.pathname));
  const tab = pathTab?.value ?? tabs.find(({ value }) => value === params.get('tab'))?.value ?? 'reservas';
  const [documentView, setDocumentView] = useState<'biblioteca' | 'arriendos'>('arriendos');
  const [q, setSearch] = useState(() => (params.get('q') ?? '').slice(0, 100));
  const [state, setState] = useState<RentalState | ''>(() => RENTAL_STATES.find((value) => value === params.get('estado')) ?? '');
  const calendarState = (['pendiente', 'activo', 'devuelto'] as const).find((value) => value === state) ?? '';
  const [showFilters, setShowFilters] = useState(false);
  const [advanced, setAdvanced] = useState<RentalListFilters>(() => Object.fromEntries(['fechaDesde', 'fechaHasta', 'modelo', 'tamano', 'tipoVehiculo', 'retiroDesde', 'retiroHasta', 'devolucionDesde', 'devolucionHasta', 'etapa', 'tarifa'].map((key) => [key, params.get(key) ?? ''])));
  const [contractCategory, setContractCategory] = useState(() => params.get('categoriaRentacar') ?? '');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState<'reserva' | 'contrato' | null>(null);
  const [tariff, setTariff] = useState<RentalVehicle | null>(null);
  const [action, setAction] = useState<{ booking: RentalReservation; action: RentalAction } | null>(null);
  const [contract, setContract] = useState<{ id: number; tab: RentalContractTab } | null>(null);
  const [simulation, setSimulation] = useState<RentalReservation | null>(null);
  const syncFilters = (values: Record<string, string | undefined>) => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      Object.entries(values).forEach(([key, value]) => { if (value) next.set(key, value); else next.delete(key); });
      next.delete('page'); return next;
    }, { replace: true });
  };
  const changeFilter = (key: keyof RentalListFilters, value: string) => {
    setAdvanced((current) => ({ ...current, [key]: value })); setPage(1); syncFilters({ [key]: value });
  };
  const clearFilters = () => {
    syncFilters({ ...Object.fromEntries(Object.keys(advanced).map((key) => [key, ''])), q: '', estado: '' });
    setAdvanced({}); setState(''); setSearch(''); setPage(1);
  };
  const filters = {
    q, estado: state || undefined, ...Object.fromEntries(Object.entries(advanced).filter(([key, value]) => key !== 'tarifa' && value)),
  };
  const contractFilters = { fechaDesde: advanced.fechaDesde, fechaHasta: advanced.fechaHasta, categoriaRentacar: contractCategory };
  const validDates = validRentalFilterDates(tab === 'contratos' ? contractFilters : advanced);
  const contractConfiguration = useRentalConfiguration(tab === 'contratos');
  const reservations = useRentalBookings({ ...filters, page }, tab === 'reservas' && validDates);
  const models = useRentalModels(tab === 'reservas' && showFilters);
  const exportParams = new URLSearchParams(Object.entries(listExportParams(filters)).map(([key, value]) => [key, String(value)]));
  const directory = tab === 'contratos' || (tab === 'documentos' && documentView === 'arriendos');
  const resourceLibrary = tab === 'documentos' && documentView === 'biblioteca';
  const vehicles = useRentalVehicles(Boolean(creating) || tab === 'vehiculos' || tab === 'tarifas');
  const records = tab === 'reservas' ? reservations : vehicles;
  const visibleVehicles = filterRentalVehicles(vehicles.data ?? [], q, advanced);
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
      {tab !== 'configuracion' && tab !== 'contratos' && !resourceLibrary && <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-brand-muted" aria-hidden="true" />
          <span className="sr-only">{tab === 'reservas' || directory ? 'Buscar reserva' : 'Buscar vehículo'}</span>
          <input type="search" value={q} maxLength={100} className={`${rentalInput} pl-9`}
            placeholder={tab === 'reservas' || directory ? 'Reserva, patente o cliente' :
              tab === 'calendario' ? 'Patente o modelo' : 'Patente, modelo o sucursal'}
            onChange={(event) => { setSearch(event.target.value); setPage(1); syncFilters({ q: event.target.value }); }} />
        </label>
        {(tab === 'reservas' || directory || tab === 'calendario') && <select className={`${rentalInput} w-auto max-w-full`} aria-label="Estado de la reserva"
          value={tab === 'calendario' ? calendarState : state} onChange={(event) => { setState(RENTAL_STATES.find((value) => value === event.target.value) ?? ''); setPage(1); syncFilters({ estado: event.target.value }); }}>
          <option value="">Todos los estados</option>
          {RENTAL_STATES.filter((value) => tab !== 'calendario' || ['pendiente', 'activo', 'devuelto'].includes(value)).map((value) => <option key={value} value={value}>{RENTAL_STATE_LABELS[value]}</option>)}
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
      {tab === 'contratos' && <div className="grid items-end gap-2 rounded-xl border border-brand-line bg-white p-3 sm:grid-cols-3 xl:grid-cols-4">
        {([['fechaDesde', 'Fecha desde'], ['fechaHasta', 'Fecha hasta']] as const).map(([key, label]) => (
          <label key={key} className="grid min-w-0 gap-1 text-xs font-semibold text-brand-primaryInk">{label}
            <input type="date" className={rentalInput} value={advanced[key] ?? ''} onChange={(event) => changeFilter(key, event.target.value)} />
          </label>
        ))}
        <label className="grid min-w-0 gap-1 text-xs font-semibold text-brand-primaryInk">Categoría
          <select className={rentalInput} value={contractCategory} onChange={(event) => {
            setContractCategory(event.target.value); setPage(1); syncFilters({ categoriaRentacar: event.target.value });
          }}>
            <option value="">Todas las categorías</option>
            {contractConfiguration.data?.configuration.categorias.map((category) => <option key={category.id} value={category.id}>{category.nombre}</option>)}
            {contractCategory && contractCategory !== 'sin_categoria' && !contractConfiguration.data?.configuration.categorias.some(({ id }) => id === contractCategory) &&
              <option value={contractCategory}>{contractCategory}</option>}
            <option value="sin_categoria">Sin categoría</option>
          </select>
        </label>
        <button type="button" className="insights-secondary justify-self-start" onClick={() => {
          setAdvanced((current) => ({ ...current, fechaDesde: '', fechaHasta: '' })); setContractCategory(''); setPage(1);
          syncFilters({ fechaDesde: '', fechaHasta: '', categoriaRentacar: '' });
        }}>Limpiar</button>
        {contractConfiguration.isError && <div role="alert" className="text-sm text-red-800 sm:col-span-3">
          No se pudieron cargar las categorías. <button type="button" className="underline" onClick={() => void contractConfiguration.refetch()}>Reintentar categorías</button>
        </div>}
      </div>}
      {tab !== 'contratos' && (tab === 'reservas' ? showFilters : directory || ['calendario', 'vehiculos', 'tarifas'].includes(tab)) && <RentalFiltersPanel
        values={advanced} onChange={changeFilter} onClear={clearFilters} dates={tab === 'reservas' || directory}
        stage={tab === 'reservas' || directory} tariff={tab === 'vehiculos' || tab === 'tarifas'} types={(vehicles.data ?? []).map(rentalVehicleType)}>
        {tab === 'reservas' && <label className="grid min-w-0 gap-1 text-xs font-semibold text-brand-primaryInk">Modelo
          <select className={rentalInput} value={advanced.modelo ?? ''} onChange={(event) => changeFilter('modelo', event.target.value)}>
            <option value="">Todos los modelos</option>{models.data?.map((model) => <option key={model} value={model}>{model}</option>)}
          </select></label>}
      </RentalFiltersPanel>}
      {tab === 'tarifas' && <RentalTariffsPanel />}
      {tab === 'configuracion' ? (
        <RentalConfigurationPanel />
      ) : resourceLibrary ? (
        <RentalResourceLibrary />
      ) : (tab === 'reservas' || directory) && !validDates ? (
        <p role="alert" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">La fecha final debe ser igual o posterior a la inicial.</p>
      ) : tab === 'calendario' ? (
        <RentalCalendar filters={{ tamano: advanced.tamano, tipoVehiculo: advanced.tipoVehiculo, estado: calendarState || undefined }} search={q} onContract={(id) => setContract({ id, tab: 'contrato' })} />
      ) : directory ? (
        <RentalContractDirectory filters={tab === 'contratos' ? contractFilters : filters} tab={tab === 'contratos' ? 'contrato' : 'documentos'} search={tab === 'contratos' ? '' : q} page={page}
          onPage={setPage} onOpen={(id, nextTab) => setContract({ id, tab: nextTab })} />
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
                  {vehicle.tarifa && <p className="text-xs text-brand-muted">
                    {vehicle.tarifa.tarifaNombre ?? 'Precio propio'} · {vehicle.tarifa.tipoVehiculo}
                    {vehicle.tarifa.tamano ? ` · ${vehicle.tarifa.tamano}` : ''}
                  </p>}
                  {vehicle.tarifa?.esExcepcion && <p className="text-xs font-semibold text-amber-900">
                    Excepción de tarifa para este vehículo
                  </p>}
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
