import {
  AlertCircle,
  Car,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import VehicleDeleteDialog from './VehicleDeleteDialog';
import VehicleDirectoryRow from './VehicleDirectoryRow';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useModalOverlay } from '../../hooks/useModalOverlay';
import { useDeleteVehicleMutation, useVehicles } from '../../hooks/useVehicles';
import { getApiErrorMessage } from '../../lib/api-error';
import { hasUserPermission } from '../../lib/permissions';
import VehicleDetailPage from '../../pages/vehicles/VehicleDetailPage';
import { useAuthStore } from '../../stores/auth.store';
import { AnimateIcon } from '../animate-ui';
import ImportModal from '../common/ImportModal';
import ListExportButtons from '../common/ListExportButtons';
import Pagination from '../common/Pagination';
import QuickVehicleSearch from '../common/QuickVehicleSearch';
import VehicleFormModal from '../vehicles/VehicleFormModal';

import type { Vehicle } from '../../types/entities';
import type { ReactNode } from 'react';

const formatKilometres = (value: number | null): string =>
  value === null ? '—' : `${new Intl.NumberFormat('es-CL').format(value)} km`;

const vehicleGridClassName = 'park-directory';

const VehicleSkeleton = () => (
  <div className={vehicleGridClassName}>
    {Array.from({ length: 6 }, (_, index) => (
      <div
        key={index}
        className="vehicle-directory-skeleton flex h-[232px] animate-pulse flex-col rounded-lg border border-brand-line bg-white p-4"
      >
        <div className="h-5 w-16 rounded bg-brand-pale" />
        <div className="mt-3 h-10 w-40 rounded bg-brand-pale" />
        <div className="mt-3 h-4 w-44 rounded bg-brand-pale" />
        <div className="mt-3 h-4 w-36 rounded bg-brand-pale" />
        <div className="mt-auto h-9 rounded bg-brand-pale" />
      </div>
    ))}
  </div>
);

/** Parque de clientes: búsqueda de recepción, ficha y vínculos de taller/comercial. */
export const WorkshopVehiclesTab = ({ navigation }: { navigation?: ReactNode }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState(searchParams.get('search') ?? '');
  const [clientId, setClientId] = useState(() => {
    const id = Number(searchParams.get('clientId'));
    return Number.isSafeInteger(id) && id > 0 ? id : undefined;
  });
  const [page, setPage] = useState(1);
  const [formVehicle, setFormVehicle] = useState<Vehicle | null | undefined>(undefined);
  const [deleteVehicle, setDeleteVehicle] = useState<Vehicle | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [expandedVehicleId, setExpandedVehicleId] = useState<number | null>(null);
  const selectedVehicleId = Number(searchParams.get('vehicleId'));
  const hasSelectedVehicle = Number.isInteger(selectedVehicleId) && selectedVehicleId > 0;
  const debouncedSearch = useDebouncedValue(search, 350);
  const user = useAuthStore((state) => state.user);
  const filters = { page, pageSize: 20, ...(clientId ? { clientId } : { search: debouncedSearch || undefined }) };
  const vehiclesQuery = useVehicles(filters);
  const deleteMutation = useDeleteVehicleMutation();
  const canCreate = Boolean(
    user &&
    (hasUserPermission(user, 'taller', 'create') || hasUserPermission(user, 'comercial', 'create')),
  );
  const canEdit = Boolean(
    user &&
    (hasUserPermission(user, 'taller', 'update') || hasUserPermission(user, 'comercial', 'update')),
  );
  const canDelete = Boolean(user && hasUserPermission(user, 'taller', 'delete'));
  const canImport = Boolean(
    user &&
    (hasUserPermission(user, 'taller', 'import') || hasUserPermission(user, 'admin', 'import')),
  );

  const openVehicle = (vehicleId: number): void => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.set('tab', 'taller');
      next.set('vehicleId', String(vehicleId));
      return next;
    });
  };

  const closeVehicle = (): void => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('vehicleId');
        return next;
      },
      { replace: true },
    );
  };

  useEffect(() => {
    setPage(1);
    setExpandedVehicleId(null);
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (clientId) next.set('clientId', String(clientId));
        else next.delete('clientId');
        if (debouncedSearch) next.set('search', debouncedSearch);
        else next.delete('search');
        return next;
      },
      { replace: true },
    );
  }, [debouncedSearch, clientId, setSearchParams]);

  const detailPanelRef = useModalOverlay({ isOpen: hasSelectedVehicle, onClose: closeVehicle });

  const confirmDelete = (): void => {
    if (!deleteVehicle) return;
    deleteMutation.mutate(deleteVehicle.id, { onSuccess: () => setDeleteVehicle(null) });
  };

  return (
    <div className="park-workshop">
      <header className="park-heading">
        <h1>Vehículos</h1>
        <div className="park-tools">
          <ListExportButtons target="vehicles" filters={filters} disabled={vehiclesQuery.isPending || vehiclesQuery.isError} />
          {canImport && <button type="button" onClick={() => setImportOpen(true)}>Importar</button>}
        </div>
      </header>

      <section className="park-toolbar" aria-label="Filtros de vehículos">
        {navigation}
        <div className="park-search">
          <QuickVehicleSearch
            directoryInput={{ value: search, onChange: (next) => { setClientId(undefined); setSearch(next); } }}
            allowCreateVehicle={canCreate}
            onSelectVehicle={(vehicle) => openVehicle(vehicle.id)}
            onSelectClient={(client) => { setSearch(client.nombre); setClientId(client.id); }}
          />
        </div>
        {canCreate && <button type="button" className="park-new" onClick={() => setFormVehicle(null)}>Nuevo vehículo</button>}
      </section>

      <section aria-label="Listado de vehículos">
        {vehiclesQuery.isError && (
          <div
            className="mb-4 flex items-start gap-2 border border-brand-coral/30 bg-brand-coralPale p-4 text-sm text-brand-coralInk"
            role="alert"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {getApiErrorMessage(
              vehiclesQuery.error,
              'No fue posible completar la operación',
            )}
          </div>
        )}
        {vehiclesQuery.isPending ? (
          <VehicleSkeleton />
        ) : (
          <div className={vehicleGridClassName}>
            {vehiclesQuery.data?.items.map((vehicle, index) => {
              const number = (page - 1) * 20 + index + 1;
              const missingCount = [
                vehicle.modelo,
                vehicle.ano,
                vehicle.kilometraje,
                vehicle.combustible,
              ].filter((value) => value === null).length;
              return (
                <VehicleDirectoryRow
                  key={vehicle.id} number={number} plate={vehicle.patente} fotoUrl={vehicle.fotoUrl}
                  name={[vehicle.marca, vehicle.modelo, vehicle.ano].filter(Boolean).join(' ') || 'Vehículo sin descripción'}
                  reference={[vehicle.ano, vehicle.color, vehicle.combustible, vehicle.transmision].filter(Boolean).join(' · ')}
                  owner={vehicle.client?.nombre ?? 'Sin propietario asignado'} ownerLabel="Propietario"
                  facts={<>{formatKilometres(vehicle.kilometraje)} · {vehicle.combustible ?? 'Sin combustible registrado'}</>}
                  detailFacts={[
                    { label: 'VIN / chasis', value: vehicle.vinChasis ?? 'Sin registrar' },
                    { label: 'Kilometraje', value: formatKilometres(vehicle.kilometraje) },
                    { label: 'RUT del propietario', value: vehicle.client?.rut ?? 'Sin identificación' },
                  ]}
                  status={<span className={missingCount > 0 ? 'text-amber-700' : 'text-brand-mintInk'}>{missingCount > 0 ? missingCount === 1 ? '1 dato pendiente' : missingCount + ' datos pendientes' : 'Ficha completa'}</span>}
                  open={expandedVehicleId === vehicle.id}
                  onOpenChange={(next) => setExpandedVehicleId(next ? vehicle.id : null)}
                  onOpen={() => openVehicle(vehicle.id)}
                  onEdit={canEdit ? () => setFormVehicle(vehicle) : undefined}
                  onDelete={canDelete ? () => { deleteMutation.reset(); setDeleteVehicle(vehicle); } : undefined}
                />
              );
            })}
          </div>
        )}
        {!vehiclesQuery.isPending && vehiclesQuery.data?.items.length === 0 && (
          <div className="flex min-h-52 flex-col items-center justify-center border border-brand-line bg-white px-4 text-center">
            <AnimateIcon icon={Car} animation="bounce" size={36} className="text-brand-muted" />
            <p className="mt-3 font-semibold text-brand-ink">No se encontraron vehículos</p>
          </div>
        )}
        <Pagination
          page={page}
          totalPages={vehiclesQuery.data?.totalPages ?? 0}
          total={vehiclesQuery.data?.total ?? 0}
          onPageChange={(next) => {
            setExpandedVehicleId(null);
            setPage(next);
          }}
        />
      </section>

      {formVehicle !== undefined && (
        <VehicleFormModal vehicle={formVehicle} onClose={() => setFormVehicle(undefined)} />
      )}
      {importOpen && <ImportModal target="vehicles" onClose={() => setImportOpen(false)} />}
      <AnimatePresence>
        {hasSelectedVehicle && (
          <div className="reference-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5" aria-hidden={formVehicle !== undefined || undefined}>
            <motion.button
              type="button"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-[#18273c55] backdrop-blur-sm transition-opacity"
              aria-label="Cerrar ficha del vehículo"
              onClick={closeVehicle}
            />
            <motion.section
              initial={{ opacity: 0, scale: 0.97, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.98, y: 8 }}
              transition={{ type: 'spring', stiffness: 380, damping: 32 }}
              className="workspace-dialog reference-dialog vehicle-profile-dialog relative flex max-h-[calc(100dvh-1.5rem)] w-full flex-col overflow-hidden border border-brand-line bg-white shadow-2xl sm:max-h-[calc(100dvh-2.5rem)]"
              ref={detailPanelRef}
              tabIndex={-1}
              role="dialog"
              aria-modal={formVehicle === undefined}
              aria-label="Ficha del vehículo"
            >
              <VehicleDetailPage
                key={selectedVehicleId}
                vehicleId={selectedVehicleId}
                onClose={closeVehicle}
                onEdit={setFormVehicle}
              />
            </motion.section>
          </div>
        )}
      </AnimatePresence>
      {deleteVehicle && (
        <VehicleDeleteDialog
          plate={deleteVehicle.patente}
          pending={deleteMutation.isPending}
          error={deleteMutation.error}
          onCancel={() => { deleteMutation.reset(); setDeleteVehicle(null); }}
          onConfirm={confirmDelete}
        />
      )}
    </div>
  );
};

export default WorkshopVehiclesTab;
