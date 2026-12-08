import { formatChilePatente } from '@unithor/shared';
import { AlertCircle, ChevronDown, LoaderCircle, Tag } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import './fleet-vehicle-category.css';

import { useFleetRentacarCategories, useUpdateFleetVehicleMutation } from '../../hooks/useFleetVehicles';
import { getApiErrorMessage } from '../../lib/api-error';

import type { FleetVehicle } from '../../types/entities';
import type { ChangeEvent } from 'react';

interface Props {
  vehicle: FleetVehicle;
}

/**
 * Cambia la categoría Rent a Car desde la propia fila, sin abrir el modal de
 * edición. Igual que el estado operativo: la píldora guarda al instante y
 * vuelve al valor confirmado por el servidor si la operación falla.
 */
export default function FleetVehicleRentacarCategorySelect({ vehicle }: Props) {
  const categories = useFleetRentacarCategories(true);
  const mutation = useUpdateFleetVehicleMutation();
  const [selected, setSelected] = useState(vehicle.categoriaRentacar ?? '');
  const savingRef = useRef(false);
  const displayPlate = formatChilePatente(vehicle.patente);
  const currentId = vehicle.categoriaRentacar ?? '';
  const errorMessage = mutation.isError
    ? getApiErrorMessage(mutation.error, 'No fue posible cambiar la categoría.')
    : null;

  useEffect(() => {
    if (!savingRef.current) setSelected(currentId);
  }, [currentId]);

  const items = categories.data?.items ?? [];
  // La categoría inactiva actual se conserva visible; no se puede reasignar.
  const options = items.filter((category) => category.activo || category.id === currentId);
  const currentName = vehicle.categoriaRentacarNombre
    ?? items.find((category) => category.id === currentId)?.nombre
    ?? (currentId ? 'Categoría asignada' : 'Sin categoría');

  const change = async (event: ChangeEvent<HTMLSelectElement>): Promise<void> => {
    const next = event.target.value;
    if (savingRef.current) return;
    if ((next || null) === (currentId || null)) {
      setSelected(currentId);
      return;
    }

    setSelected(next);
    savingRef.current = true;
    mutation.reset();
    try {
      await mutation.mutateAsync({ id: vehicle.id, data: { categoriaRentacar: next || null } });
    } catch {
      // El error se muestra en la fila y el select vuelve al valor confirmado.
      setSelected(currentId);
    } finally {
      savingRef.current = false;
    }
  };

  const catalogUnavailable = categories.isError && !categories.data;

  return (
    <span
      className="fleet-category-control"
      onKeyDown={(event) => event.stopPropagation()}
    >
      <span
        className="fleet-category-pill"
        data-empty={!currentId || undefined}
        data-invalid={Boolean(errorMessage) || undefined}
      >
        <Tag className="fleet-category-icon" aria-hidden="true" />
        <select
          className="fleet-category-select"
          value={selected}
          disabled={mutation.isPending || catalogUnavailable}
          aria-label={`Categoría Rent a Car de ${displayPlate}`}
          aria-busy={mutation.isPending}
          aria-invalid={Boolean(errorMessage)}
          title={catalogUnavailable ? 'No se pudieron cargar las categorías' : currentName}
          onChange={(event) => { void change(event); }}
        >
          {catalogUnavailable ? (
            <option value={currentId}>{currentName}</option>
          ) : (
            <>
              <option value="">Sin categoría</option>
              {options.map((category) => (
                <option key={category.id} value={category.id} disabled={!category.activo}>
                  {category.nombre}{category.activo ? '' : ' (inactiva)'}
                </option>
              ))}
              {!options.some((category) => category.id === currentId) && currentId && (
                <option value={currentId}>{currentName}</option>
              )}
            </>
          )}
        </select>
        {mutation.isPending && (
          <LoaderCircle className="fleet-category-spinner animate-spin" aria-hidden="true" />
        )}
        {!mutation.isPending && <ChevronDown className="fleet-category-chevron" aria-hidden="true" />}
      </span>
      {errorMessage && (
        <span className="fleet-category-error" role="alert" title={errorMessage}>
          <AlertCircle aria-hidden="true" />
          {errorMessage}
        </span>
      )}
    </span>
  );
}
