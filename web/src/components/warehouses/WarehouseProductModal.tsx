import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { api } from '../../lib/api';
import { getApiErrorMessage } from '../../lib/api-error';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';
import { CatalogItemDetailModal } from '../catalog/CatalogItemDetailModal';
import { CatalogItemModal } from '../catalog/CatalogItemModal';
import FormDialog from '../common/FormDialog';

import type { CatalogItem } from '../../types/entities';

export default function WarehouseProductModal({ id, warehouseId, readOnly, onClose }: { id: number; readOnly?: boolean; warehouseId: number; onClose: () => void }) {
  const actor = useAuthStore((state) => state.user);
  const [editing, setEditing] = useState(false);
  const query = useQuery({
    queryKey: ['catalog', 'detail', id],
    queryFn: async () => (await api.get<{ item: CatalogItem }>(`/catalog/${id}`)).data.item,
    retry: false,
  });
  const canEdit = !readOnly && Boolean(actor && (hasUserPermission(actor, 'taller', 'update') || hasUserPermission(actor, 'admin', 'update')));
  if (!query.data || query.isError) return <FormDialog id="warehouse-product" title="Producto" code="Almacenes"
    className="inventory-v38" headerVariant="plain" hideSubmit pending={false}
    submitLabel="Cerrar" dirty={false} scrollBody onClose={onClose} onSubmit={(event) => event.preventDefault()}>
    {query.isError ? <div role="alert"><p>{getApiErrorMessage(query.error)}</p><button type="button" onClick={() => void query.refetch()}>Reintentar</button></div>
      : <p role="status">Cargando producto…</p>}
  </FormDialog>;
  if (editing && canEdit) return <CatalogItemModal item={query.data} defaultWarehouseId={warehouseId} onClose={() => { setEditing(false); void query.refetch(); }} />;
  return <CatalogItemDetailModal item={query.data} canAdjustStock={false} canViewInventory
    onClose={onClose} onEdit={canEdit ? () => setEditing(true) : undefined} onAdjustStock={() => undefined} />;
}
