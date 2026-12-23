import { AlertCircle, Boxes, ChevronRight, PackageCheck, Pencil, Warehouse as WarehouseIcon } from 'lucide-react';
import { type ComponentProps, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { CatalogItemModal } from '../../components/catalog/CatalogItemModal';
import { CatalogProductThumbnail } from '../../components/catalog/CatalogProductGallery';
import ListExportButtons from '../../components/common/ListExportButtons';
import Pagination from '../../components/common/Pagination';
import {
  StockMovementModal,
  StockTransferModal,
  WarehouseDeliveryModal,
  WarehouseFormModal,
} from '../../components/warehouses/InventoryDialogs';
import WarehouseProductModal from '../../components/warehouses/WarehouseProductModal';
import { WarehouseRequestActions } from '../../components/warehouses/WarehouseRequestActions';
import {
  useStockMovements,
  useWarehouseBalances,
  useWarehouseRequests,
  useWarehouses,
} from '../../hooks/useWarehouses';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp, formatDateTime } from '../../lib/formatters';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';

import type {
  StockBalance,
  StockMovement,
  Warehouse,
  WarehouseWorkOrderRequest,
} from '../../types/entities';

const MOVEMENT_TYPE_LABELS: Record<StockMovement['tipo'], string> = {
  ingreso: 'Ingreso',
  salida: 'Salida',
  ajuste: 'Ajuste',
  traslado_salida: 'Traslado sal.',
  traslado_ingreso: 'Traslado ing.',
  consumo_ot: 'Consumo OT',
};

const MOVEMENT_TYPE_STYLES: Record<StockMovement['tipo'], string> = {
  ingreso: 'bg-brand-mintPale text-brand-mintInk',
  salida: 'bg-brand-coralPale text-brand-coralInk',
  ajuste: 'bg-brand-line text-brand-ink',
  traslado_salida: 'bg-brand-goldPale text-brand-goldInk',
  traslado_ingreso: 'bg-brand-pale text-brand-primaryInk',
  consumo_ot: 'bg-brand-pale text-brand-primaryInk',
};

const toDateInput = (date: Date): string => date.toISOString().slice(0, 10);

const firstDayOfMonth = (): string => {
  const now = new Date();
  return toDateInput(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)));
};

function WarehousePagination(props: ComponentProps<typeof Pagination>) {
  return (
    <div className="wh-pagination">
      {props.totalPages > 1 || props.page > 1 ? (
        <Pagination {...props} />
      ) : (
        <p>{props.total} {props.total === 1 ? 'registro' : 'registros'}</p>
      )}
    </div>
  );
}

export const WarehousesPage = () => {
  const user = useAuthStore((state) => state.user);
  const [searchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const requestedOrder = requestedTab === 'requests' ? searchParams.get('ot') ?? '' : '';
  const dispatchRef = useRef<HTMLDetailsElement>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [newProduct, setNewProduct] = useState(false);
  const [viewProductId, setViewProductId] = useState<number | null>(null);
  const [balanceSearch, setBalanceSearch] = useState('');
  const [balancePage, setBalancePage] = useState(1);
  const [movementPart, setMovementPart] = useState<StockBalance | null>(null);
  const [movementPage, setMovementPage] = useState(1);
  const [fechaDesde, setFechaDesde] = useState(firstDayOfMonth);
  const [fechaHasta, setFechaHasta] = useState(() => toDateInput(new Date()));
  const [showWarehouseModal, setShowWarehouseModal] = useState(false);
  const [editingWarehouse, setEditingWarehouse] = useState<Warehouse | null>(null);
  const [showMovementModal, setShowMovementModal] = useState(false);
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [requestStatus, setRequestStatus] = useState<'aprobada' | 'entregada'>('aprobada');
  const [requestSearch, setRequestSearch] = useState(requestedOrder);
  const [requestPage, setRequestPage] = useState(1);
  const [selectedRequest, setSelectedRequest] = useState<WarehouseWorkOrderRequest | null>(null);
  const validDateRange = !fechaDesde || !fechaHasta || fechaDesde <= fechaHasta;

  const warehouseFilters = { page: 1, pageSize: 100 };
  const warehousesQuery = useWarehouses(warehouseFilters, true, true);
  const warehouses = useMemo(() => warehousesQuery.data?.items ?? [], [warehousesQuery.data]);
  const assigned = useMemo(() => user?.role === 'bodeguero'
    ? warehouses.filter((warehouse) => warehouse.bodegueroUserId === user.id)
    : warehouses, [warehouses, user]);
  const local = assigned.some((warehouse) => warehouse.id === selectedId);
  const balancesQuery = useWarehouseBalances(selectedId);
  const movementFilters = {
    page: movementPage,
    pageSize: 15,
    warehouseId: selectedId ?? undefined,
    fechaDesde: fechaDesde || undefined,
    fechaHasta: fechaHasta || undefined,
  };
  const movementsQuery = useStockMovements(
    movementFilters,
    local && selectedId !== null && validDateRange,
  );
  const requestFilters = {
    page: requestPage,
    pageSize: 20,
    estado: requestStatus,
    search: requestSearch || undefined,
  };
  const requestsQuery = useWarehouseRequests(requestFilters);
  const pendingRequestsCountQuery = useWarehouseRequests({
    page: 1,
    pageSize: 1,
    estado: 'aprobada',
  });

  const canCreate = Boolean(user && hasUserPermission(user, 'almacen', 'create'));
  const canUpdate = Boolean(user && hasUserPermission(user, 'almacen', 'update'));

  const selected = warehouses.find((warehouse) => warehouse.id === selectedId) ?? null;
  const loadingInventory = warehousesQuery.isPending ||
    (warehouses.length > 0 && (!selected || balancesQuery.isPending));

  useEffect(() => {
    if (warehousesQuery.isSuccess && !warehouses.some((warehouse) => warehouse.id === selectedId)) setSelectedId(assigned[0]?.id ?? warehouses[0]?.id ?? null);
  }, [assigned, warehouses, selectedId, warehousesQuery.isSuccess]);
  useEffect(() => setMovementPage(1), [selectedId, fechaDesde, fechaHasta]);

  useEffect(() => setBalancePage(1), [selectedId, balanceSearch]);
  useEffect(() => setRequestPage(1), [requestStatus, requestSearch]);

  useEffect(() => {
    if (requestedTab !== 'requests' || !dispatchRef.current) return;
    setRequestSearch(requestedOrder);
    setRequestStatus('aprobada');
    setRequestPage(1);
    dispatchRef.current.open = true;
    dispatchRef.current.querySelector('summary')?.focus({ preventScroll: true });
  }, [requestedTab, requestedOrder]);

  // The inventory above the panel can grow by twenty cards after the first render.
  useEffect(() => {
    const panel = dispatchRef.current;
    if (requestedTab !== 'requests' || loadingInventory || !panel?.open) return;
    if (panel.querySelector('summary') === document.activeElement) {
      panel.scrollIntoView?.({ block: 'start' });
    }
  }, [requestedTab, requestedOrder, loadingInventory]);

  const balanceFilters = {
    warehouseId: selectedId ?? undefined,
    search: balanceSearch.trim().toLowerCase() || undefined,
  };
  const filteredBalances = useMemo(() => {
    const term = balanceFilters.search;
    const balances = balancesQuery.data ?? [];
    if (!term) return balances;
    return balances.filter(
      (balance) =>
        balance.nombre.toLowerCase().includes(term) ||
        (balance.codigo ?? '').toLowerCase().includes(term),
    );
  }, [balancesQuery.data, balanceFilters.search]);

  const pendingCount = pendingRequestsCountQuery.data?.total ?? 0;
  const lowStockCount = balancesQuery.data?.filter((balance) => balance.bajoMinimo).length ?? 0;

  return (
    <>
      <div className="workspace-warehouses wh-page">
        <header className="wh-header">
          <h1>Almacenes</h1>
          <div className="wh-search">
            <input
              type="search"
              aria-label="Buscar en stock"
              value={balanceSearch}
              onChange={(event) => setBalanceSearch(event.target.value)}
              placeholder="Buscar producto o código"
            />
            {canCreate && (
              <button
                type="button"
                className="wh-primary"
                onClick={() => {
                  setEditingWarehouse(null);
                  setShowWarehouseModal(true);
                }}
              >
                Nuevo almacén
              </button>
            )}
          </div>
        </header>

        {(warehousesQuery.isError ||
          balancesQuery.isError ||
          movementsQuery.isError ||
          requestsQuery.isError) && (
          <p className="wh-alert" role="alert">
            <AlertCircle size={16} aria-hidden="true" />
            {getApiErrorMessage(
              warehousesQuery.error ??
                balancesQuery.error ??
                movementsQuery.error ??
                requestsQuery.error,
            )}
          </p>
        )}

        <section aria-label={selected ? 'Stock de ' + selected.codigo : undefined}>
          <div className="wh-toolbar">
            <section aria-label="Almacenes" className="wh-filters">
              {warehousesQuery.isPending ? (
                <p role="status">Cargando almacenes…</p>
              ) : warehouses.length === 0 ? (
                <p className="wh-empty">
                  <WarehouseIcon aria-hidden="true" />
                  {user?.role === 'bodeguero' ? 'No tienes un almacén asignado' : 'Sin almacenes registrados'}
                </p>
              ) : (
                <>
                  <div className="wh-location">
                    <label>
                      Inventario de
                      <select
                        aria-label="Seleccionar almacén"
                        value={selectedId ?? ''}
                        onChange={(event) => setSelectedId(Number(event.target.value))}
                      >
                        {warehouses.map((warehouse) => (
                          <option key={warehouse.id} value={warehouse.id}>
                            {warehouse.nombre}
                            {user?.role === 'bodeguero' && warehouse.bodegueroUserId !== user.id ? ' · Solo lectura' : ''}
                            {warehouse.activo ? '' : ' · Inactivo'}
                          </option>
                        ))}
                      </select>
                    </label>
                    {canUpdate && local && selected && (
                      <button
                        type="button"
                        aria-label={'Editar ' + selected.codigo}
                        title="Editar almacén"
                        onClick={() => {
                          setEditingWarehouse(selected);
                          setShowWarehouseModal(true);
                        }}
                      >
                        <Pencil size={15} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  {canCreate && local && selected && (
                    <button
                      type="button"
                      disabled={!selected.activo}
                      onClick={() => {
                        setMovementPart(null);
                        setShowMovementModal(true);
                      }}
                    >
                      Registrar movimiento
                    </button>
                  )}
                  {canCreate && local && assigned.filter((warehouse) => warehouse.activo).length > 1 && (
                    <button type="button" onClick={() => setShowTransferModal(true)}>
                      Trasladar stock
                    </button>
                  )}
                </>
              )}
              <ListExportButtons
                target="warehouses"
                filters={warehouseFilters}
                disabled={warehousesQuery.isPending || warehousesQuery.isError}
              />
            </section>
            {selected && (
              <div className="wh-stock-actions">
                {canCreate && local && (
                  <button
                    type="button"
                    className="wh-primary"
                    disabled={!selected.activo}
                    onClick={() => setNewProduct(true)}
                  >
                    Añadir producto
                  </button>
                )}
                {local && <ListExportButtons
                  target="stock-balances"
                  filters={balanceFilters}
                  disabled={balancesQuery.isPending || balancesQuery.isError}
                />}
              </div>
            )}
          </div>
          {selected && (
            <>
              <div className="wh-tablebox">
                <table className="wh-table" aria-label="Inventario">
                  <thead>
                    <tr>
                      <th scope="col">Producto / código</th>
                      <th scope="col">Stock</th>
                      <th scope="col">Precio de venta</th>
                      {canCreate && local && <th scope="col"><span className="sr-only">Acciones</span></th>}
                    </tr>
                  </thead>
                  <tbody>
                    {balancesQuery.isPending || filteredBalances.length === 0 ? (
                      <tr>
                        <td colSpan={canCreate && local ? 4 : 3}>
                          <div className="wh-empty" role="status">
                            <Boxes aria-hidden="true" />
                            {balancesQuery.isPending ? 'Cargando stock…' : 'Sin saldos para estos filtros.'}
                          </div>
                        </td>
                      </tr>
                    ) : (
                      filteredBalances.slice((balancePage - 1) * 20, balancePage * 20).map((balance) => (
                        <tr key={balance.catalogItemId}>
                          <td data-label="Producto / código">
                            <button
                              type="button"
                              className="wh-product"
                              aria-label={`Ver producto ${balance.nombre}`}
                              onClick={() => setViewProductId(balance.catalogItemId)}
                            >
                              {balance.imagenPrincipal && (
                                <CatalogProductThumbnail image={balance.imagenPrincipal} className="wh-thumb" />
                              )}
                              <span>
                                <span>{balance.nombre}</span>
                                <small>{balance.codigo ?? 'Sin código'}</small>
                              </span>
                            </button>
                          </td>
                          <td data-label="Stock">
                            <span className={balance.cantidad === 0 ? 'wh-zero' : undefined}>
                              {balance.cantidad}
                            </span>
                            {balance.bajoMinimo && <small className="wh-low">Bajo mínimo</small>}
                          </td>
                          <td data-label="Precio de venta" className="wh-price">
                            {formatClp(balance.precio)}
                          </td>
                          {canCreate && local && (
                            <td className="wh-action">
                              <button
                                type="button"
                                disabled={!selected.activo}
                                aria-label={'Registrar movimiento de ' + balance.nombre}
                                onClick={() => {
                                  setMovementPart(balance);
                                  setShowMovementModal(true);
                                }}
                              >
                                Movimiento
                              </button>
                            </td>
                          )}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
                <WarehousePagination
                  page={balancePage}
                  totalPages={Math.ceil(filteredBalances.length / 20)}
                  total={filteredBalances.length}
                  onPageChange={setBalancePage}
                />
              </div>
              <div className="wh-overview">
                <p aria-label="Resumen del inventario">
                  {selected.totalUnidades.toLocaleString('es-CL')} unidades en este almacén ·{' '}
                  {lowStockCount} {lowStockCount === 1 ? 'repuesto' : 'repuestos'} bajo mínimo
                </p>
                <p>
                  {!selected.activo && <span className="wh-zero">Inactivo · </span>}
                  {selected.direccion || 'Sin dirección registrada'}
                  {selected.bodegueroNombre && <span> · Responsable: {selected.bodegueroNombre}</span>}
                </p>
              </div>
            </>
          )}
        </section>

        <details
          ref={dispatchRef}
          className="wh-panel"
          aria-label="Solicitudes de repuestos para órdenes de trabajo"
        >
          <summary>
            <span>
              <span>Despacho a órdenes de trabajo</span>
              {pendingCount > 0 && <span> · {pendingCount} {pendingCount === 1 ? 'pendiente' : 'pendientes'}</span>}
            </span>
            <ChevronRight aria-hidden="true" />
          </summary>
          <div className="wh-panel-tools">
            <div className="wh-status">
              <button
                type="button"
                aria-pressed={requestStatus === 'aprobada'}
                onClick={() => setRequestStatus('aprobada')}
              >
                Pendientes ({pendingCount})
              </button>
              <button
                type="button"
                aria-pressed={requestStatus === 'entregada'}
                onClick={() => setRequestStatus('entregada')}
              >
                Entregados
              </button>
            </div>
            <input
              type="search"
              aria-label="Buscar solicitud de repuesto"
              value={requestSearch}
              onChange={(event) => setRequestSearch(event.target.value)}
              placeholder="OT, patente, cliente o repuesto"
            />
            <ListExportButtons
              target="warehouse-requests"
              filters={requestFilters}
              disabled={requestsQuery.isPending || requestsQuery.isError}
            />
          </div>
          <p className="wh-hint">Entrega únicamente repuestos aprobados por el jefe de taller.</p>
          <div className="wh-requests">
            {requestsQuery.isPending || requestsQuery.isPlaceholderData ? (
              <p className="wh-empty" role="status">Cargando solicitudes…</p>
            ) : (requestsQuery.data?.items.length ?? 0) === 0 ? (
              <div className="wh-empty">
                <PackageCheck aria-hidden="true" />
                <p>
                  {requestStatus === 'aprobada'
                    ? 'No hay entregas pendientes'
                    : 'No hay entregas registradas'}
                  <small>Las solicitudes aprobadas desde una OT aparecerán aquí.</small>
                </p>
              </div>
            ) : (
              requestsQuery.data?.items.map((request) => (
                <article key={request.id}>
                  <div className="wh-request-part">
                    <div className="wh-badges">
                      <span>{request.workOrder.codigo}</span>
                      <span>{request.workOrder.vehicle?.patente ?? 'SIN PATENTE'}</span>
                      {request.estado === 'entregada' && <span className="wh-success">{request.recibidoTaller ? 'Recibido en taller' : 'Entregado'}</span>}
                      {request.estado === 'aprobada' && !request.directPurchase && request.transferRequest?.estado !== 'pendiente' &&
                        request.stockPorAlmacen?.some(stock => stock.cantidad >= request.cantidad &&
                          assigned.some(warehouse => warehouse.activo && warehouse.id === stock.warehouseId) &&
                          (request.transferRequest?.estado !== 'entregada' || request.transferRequest.destinationWarehouseId === stock.warehouseId)) &&
                        <span className="wh-success">Disponible para entregar</span>}
                      {request.catalogItem.subtipo === 'a_pedido' && <span className="wh-warning">A pedido</span>}
                    </div>
                    <strong>{request.catalogItem.nombre}</strong>
                    {request.sourceWorkOrderItem && <small>Para {request.sourceWorkOrderItem.descripcion}</small>}
                    <small>
                      {request.catalogItemId === null ? 'Repuesto libre' : request.catalogItem.codigo ?? 'Sin código'} · Solicitó{' '}
                      {request.requester?.nombre ?? 'Taller'}
                    </small>
                    {request.estado === 'aprobada' && !request.directPurchase && request.stockPorAlmacen && (
                      <small>
                        {user?.role === 'bodeguero' ? 'Stock propio' : 'Stock disponible'} · {assigned.filter((w) => w.activo).map((w) =>
                          w.codigo + ' (' + (request.stockPorAlmacen?.find((row) => row.warehouseId === w.id)?.cantidad ?? 0) + ')'
                        ).join(', ') || '0'}
                        {user?.role === 'bodeguero' && <> · Otros · {request.stockPorAlmacen.filter((row) =>
                          !assigned.some((w) => w.id === row.warehouseId)).map((row) => row.codigo + ' (' + row.cantidad + ')').join(', ') || '0'}</>}
                      </small>
                    )}
                  </div>
                  <div>
                    <small>Cantidad</small>
                    {request.cantidad} unidades
                  </div>
                  <div>
                    <small>Vehículo / cliente</small>
                    {request.workOrder.vehicle
                      ? `${request.workOrder.vehicle.marca ?? ''} ${request.workOrder.vehicle.modelo ?? ''}`.trim() ||
                        request.workOrder.vehicle.patente
                      : 'Sin vehículo'}
                    <small>{request.workOrder.client?.nombre ?? 'Sin cliente'}</small>
                  </div>
                  {request.estado === 'entregada' && (
                    <small className="wh-delivery">
                      {request.deliveredWarehouse?.codigo && `${request.deliveredWarehouse.codigo} · `}
                      {request.deliverer?.nombre ?? 'Bodega'}
                      {request.deliveredAt && ` · ${formatDateTime(request.deliveredAt)}`}
                    </small>
                  )}
                  {request.estado === 'aprobada' ? (
                    <WarehouseRequestActions request={request} warehouses={warehouses} assigned={assigned}
                      selectedId={selectedId} onDeliver={() => setSelectedRequest(request)} />
                  ) : (
                    <a href={`/work-orders/${request.workOrderId}`}>Ver OT</a>
                  )}
                </article>
              ))
            )}
          </div>
          <WarehousePagination
            page={requestPage}
            totalPages={requestsQuery.data?.totalPages ?? 0}
            total={requestsQuery.data?.total ?? 0}
            onPageChange={setRequestPage}
          />
        </details>

        {local && <details className="wh-panel" aria-label="Kardex de movimientos">
          <summary>
            <span>
              <span>Historial de movimientos</span> · {movementsQuery.data?.total ?? 0}
            </span>
            <ChevronRight aria-hidden="true" />
          </summary>
          <div className="wh-panel-tools">
            <label>
              Fecha desde
              <input
                type="date"
                value={fechaDesde}
                onChange={(event) => setFechaDesde(event.target.value)}
              />
            </label>
            <label>
              Fecha hasta
              <input
                type="date"
                value={fechaHasta}
                min={fechaDesde}
                onChange={(event) => setFechaHasta(event.target.value)}
              />
            </label>
            <p>{selected && `Almacén: ${selected.nombre}`}</p>
            <ListExportButtons
              target="stock-movements"
              filters={movementFilters}
              disabled={movementsQuery.isPending || movementsQuery.isError || selectedId === null || !validDateRange}
            />
          </div>
          {!validDateRange ? (
            <p className="wh-alert" role="alert">
              La fecha desde no puede ser posterior a la fecha hasta.
            </p>
          ) : (
            <div className="wh-tablebox">
              <table className="wh-table wh-kardex" aria-label="Movimientos">
                <thead>
                  <tr>
                    <th scope="col">Fecha</th>
                    <th scope="col">Tipo</th>
                    <th scope="col">Repuesto</th>
                    <th scope="col">Almacén</th>
                    <th scope="col">Cantidad</th>
                    <th scope="col">Saldo</th>
                    <th scope="col">Motivo</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedId === null || movementsQuery.isPending || !movementsQuery.data?.items.length ? (
                    <tr>
                      <td colSpan={7}>
                        <p className="wh-empty" role="status">
                          {selectedId !== null && movementsQuery.isPending
                            ? 'Cargando movimientos...'
                            : 'Sin movimientos en el período.'}
                        </p>
                      </td>
                    </tr>
                  ) : (
                    movementsQuery.data.items.map((movement) => (
                      <tr key={movement.id}>
                        <td data-label="Fecha">{formatDateTime(movement.fecha)}</td>
                        <td data-label="Tipo">
                          <span className={`wh-badge ${MOVEMENT_TYPE_STYLES[movement.tipo]}`}>
                            {MOVEMENT_TYPE_LABELS[movement.tipo]}
                          </span>
                        </td>
                        <td data-label="Repuesto">
                          {movement.nombre}
                          <small>{movement.codigo ?? 'Sin código'}</small>
                        </td>
                        <td data-label="Almacén">{movement.warehouseCodigo}</td>
                        <td data-label="Cantidad">
                          {movement.tipo === 'salida' ||
                          movement.tipo === 'traslado_salida' ||
                          movement.tipo === 'consumo_ot'
                            ? `-${movement.cantidad}`
                            : movement.tipo === 'ajuste'
                              ? movement.cantidad
                              : `+${movement.cantidad}`}
                        </td>
                        <td data-label="Saldo">{movement.saldoResultante}</td>
                        <td data-label="Motivo">
                          {movement.motivo}
                          {movement.referencia && <small>{movement.referencia}</small>}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              <WarehousePagination
                page={movementPage}
                totalPages={movementsQuery.data?.totalPages ?? 0}
                total={movementsQuery.data?.total ?? 0}
                onPageChange={setMovementPage}
              />
            </div>
          )}
        </details>}
      </div>

      {showWarehouseModal && (
        <WarehouseFormModal
          warehouse={editingWarehouse}
          onClose={() => {
            setShowWarehouseModal(false);
            setEditingWarehouse(null);
          }}
        />
      )}
      {newProduct && local && selected && <CatalogItemModal defaultDivision="ACC" defaultWarehouseId={selected.id} onClose={() => setNewProduct(false)} />}
      {viewProductId !== null && selected && <WarehouseProductModal readOnly={!local} id={viewProductId} warehouseId={selected.id} onClose={() => setViewProductId(null)} />}
      {showMovementModal && local && selected !== null && (
        <StockMovementModal
          warehouse={selected}
          initialPart={movementPart}
          onClose={() => setShowMovementModal(false)}
        />
      )}
      {showTransferModal && (
        <StockTransferModal
          warehouses={assigned}
          defaultOriginId={selectedId}
          onClose={() => setShowTransferModal(false)}
        />
      )}
      {selectedRequest && (
        <WarehouseDeliveryModal
          request={selectedRequest}
          warehouses={assigned.filter((warehouse) => warehouse.activo && (selectedRequest.transferRequest?.estado !== 'entregada' ||
            selectedRequest.transferRequest.destinationWarehouseId === warehouse.id))}
          defaultWarehouseId={selectedRequest.transferRequest?.estado === 'entregada'
            ? selectedRequest.transferRequest.destinationWarehouseId
            : selectedRequest.stockPorAlmacen?.find((row) => row.warehouseId === selectedId && row.cantidad >= selectedRequest.cantidad && local)?.warehouseId
              ?? selectedRequest.stockPorAlmacen?.find((row) => row.cantidad >= selectedRequest.cantidad && assigned.some((w) => w.id === row.warehouseId))?.warehouseId
              ?? selectedId}
          onClose={() => setSelectedRequest(null)}
        />
      )}
    </>
  );
};

export default WarehousesPage;
