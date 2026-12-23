import { useState } from 'react';

import { useRequestTransferMutation } from '../../hooks/useWarehouses';
import { getApiErrorMessage } from '../../lib/api-error';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';
import { notifySuccess } from '../../stores/toast.store';

import type { Warehouse, WarehouseWorkOrderRequest } from '../../types/entities';

interface Props {
  request: WarehouseWorkOrderRequest;
  warehouses: Warehouse[];
  assigned: Warehouse[];
  selectedId: number | null;
  onDeliver: () => void;
}

export function WarehouseRequestActions({ request, warehouses, assigned, selectedId, onDeliver }: Props) {
  const user = useAuthStore((state) => state.user);
  const mutation = useRequestTransferMutation(request.id);
  const [originId, setOriginId] = useState<number>();
  const [targetId, setTargetId] = useState<number>();
  const keeper = user?.role === 'bodeguero';
  const canCreate = user && hasUserPermission(user, 'almacen', 'create');
  const transfer = request.transferRequest;
  const pending = transfer?.estado === 'pendiente';
  const canReview = pending && canCreate && (user.role === 'admin' || user.role === 'desarrollador' ||
    (keeper && assigned.some(({ id }) => id === transfer.originWarehouseId)));
  const destinations = assigned.filter(({ activo }) => activo);
  const destination = destinations.find(({ id }) => id === (targetId ?? selectedId)) ?? destinations[0];
  const stocks = request.stockPorAlmacen;
  const stockAt = (id: number) => stocks?.find((row) => row.warehouseId === id)?.cantidad ?? 0;
  const warehouseName = (id: number) => warehouses.find((w) => w.id === id)?.codigo ?? '#' + id;
  const missing = request.cantidad - (destination ? stockAt(destination.id) : 0);
  const canDeliver = request.directPurchase || request.catalogItemId === null || !stocks || destinations.some(({ id }) =>
    stockAt(id) >= request.cantidad && (transfer?.estado !== 'entregada' || id === transfer.destinationWarehouseId));
  const sources = stocks?.filter((row) => row.cantidad >= missing && !assigned.some((w) => w.id === row.warehouseId)) ?? [];
  const origin = sources.find((row) => row.warehouseId === originId) ?? sources[0];
  const needsStock = !request.directPurchase && !pending && !canDeliver;
  const canAsk = needsStock && canCreate && keeper && destination && origin && transfer?.estado !== 'entregada';
  const noStock = needsStock && (stocks?.reduce((sum, row) => sum + row.cantidad, 0) ?? 0) < request.cantidad;
  const closed = ['finalizada', 'entregada', 'cancelada'].includes(request.workOrder.estado);
  const canAct = canCreate && !closed && (!keeper || assigned.length > 0);

  return (
    <div className="wh-request-part">
      {transfer && <small>
        Transferencia {transfer.estado} · {transfer.cantidad} uds. · {warehouseName(transfer.originWarehouseId)} → {warehouseName(transfer.destinationWarehouseId)}
      </small>}
      {canAct && canReview && <div className="wh-badges">
        <button type="button" className="wh-primary" disabled={mutation.isPending}
          onClick={() => mutation.mutate({ transferId: transfer.id, decision: 'approve' },
            { onSuccess: () => notifySuccess('Transferencia entregada.') })}>
          Aprobar y entregar
        </button>
        <button type="button" disabled={mutation.isPending}
          onClick={() => mutation.mutate({ transferId: transfer.id, decision: 'reject' },
            { onSuccess: () => notifySuccess('Transferencia rechazada.') })}>
          Rechazar
        </button>
      </div>}
      {canAct && !pending && canDeliver && (
        <button type="button" className="wh-primary" onClick={onDeliver}>Entregar</button>
      )}
      {canAct && needsStock && keeper && destination && destinations.length > 1 && !noStock &&
        <select aria-label="Almacén de destino" value={destination.id} onChange={(e) => setTargetId(Number(e.target.value))}>
          {destinations.map((w) => <option key={w.id} value={w.id}>A {w.codigo}</option>)}
        </select>}
      {canAct && canAsk && <div>
        <small>Faltan {missing} uds. en {destination.codigo}</small>
        <div className="wh-badges">
          <select aria-label="Almacén de origen" value={origin.warehouseId} onChange={(e) => setOriginId(Number(e.target.value))}>
            {sources.map((row) => <option key={row.warehouseId} value={row.warehouseId}>De {row.codigo} · {row.cantidad}</option>)}
          </select>
          <button type="button" className="wh-primary" disabled={mutation.isPending}
            onClick={() => mutation.mutate({ originWarehouseId: origin.warehouseId, destinationWarehouseId: destination.id },
              { onSuccess: () => notifySuccess('Transferencia solicitada.') })}>
            Pedir transferencia
          </button>
        </div>
      </div>}
      {noStock && !closed && <div>
        <small>Stock insuficiente</small>
        {user && hasUserPermission(user, 'compras', 'read')
          ? <a href="/purchases">Compras Express</a>
          : <small>Contacta al responsable de compras.</small>}
      </div>}
      {needsStock && !noStock && !canAsk && <small>Sin stock suficiente en una sola bodega.</small>}
      {!canAct && <a href={`/work-orders/${request.workOrderId}`}>Ver OT</a>}
      {mutation.isError && <p role="alert">{getApiErrorMessage(mutation.error)}</p>}
    </div>
  );
}
