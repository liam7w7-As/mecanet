import { FLEET_VEHICLE_STATUSES, formatChilePatente } from '@unithor/shared';
import { AlertCircle, ChevronDown, LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import './fleet-vehicle-status.css';

import { useUpdateFleetVehicleMutation } from '../../hooks/useFleetVehicles';
import { getApiErrorMessage } from '../../lib/api-error';

import type { FleetVehicle, FleetVehicleStatus } from '../../types/entities';
import type { ChangeEvent } from 'react';

const statusLabels: Record<FleetVehicleStatus, string> = {
  disponible: 'Disponible',
  en_mantencion: 'En mantención',
  fuera_de_servicio: 'Fuera de servicio',
  dado_de_baja: 'Dado de baja',
};

interface Props {
  vehicle: FleetVehicle;
}

/** Cambia el estado operativo desde la propia fila, sin abrir un modal. */
export default function FleetVehicleStatusSelect({ vehicle }: Props) {
  const mutation = useUpdateFleetVehicleMutation();
  const [status, setStatus] = useState(vehicle.estadoOperativo);
  const [isSaving, setIsSaving] = useState(false);
  const savingRef = useRef(false);
  const displayPlate = formatChilePatente(vehicle.patente);
  const errorMessage = mutation.isError
    ? getApiErrorMessage(mutation.error, 'No fue posible cambiar el estado.')
    : null;

  useEffect(() => {
    if (!savingRef.current) setStatus(vehicle.estadoOperativo);
  }, [vehicle.estadoOperativo]);

  const change = async (event: ChangeEvent<HTMLSelectElement>): Promise<void> => {
    const next = event.target.value as FleetVehicleStatus;
    if (next === vehicle.estadoOperativo || savingRef.current) {
      setStatus(vehicle.estadoOperativo);
      return;
    }

    setStatus(next);
    savingRef.current = true;
    setIsSaving(true);
    mutation.reset();
    try {
      await mutation.mutateAsync({ id: vehicle.id, data: { estadoOperativo: next } });
    } catch {
      // El error se muestra en la fila y el select vuelve al estado confirmado por el servidor.
      setStatus(vehicle.estadoOperativo);
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  return (
    <span
      className="fleet-status-control"
      onKeyDown={(event) => event.stopPropagation()}
    >
      <span
        className="fleet-status-pill"
        data-status={status}
        data-invalid={Boolean(errorMessage) || undefined}
      >
        <span className="fleet-status-dot" aria-hidden="true" />
        <select
          className="fleet-status-select"
          value={status}
          disabled={isSaving}
          aria-label={`Estado operativo de ${displayPlate}`}
          aria-busy={isSaving}
          aria-invalid={Boolean(errorMessage)}
          onChange={(event) => { void change(event); }}
        >
          {FLEET_VEHICLE_STATUSES.map((value) => (
            <option key={value} value={value}>{statusLabels[value]}</option>
          ))}
        </select>
        {isSaving && (
          <LoaderCircle className="fleet-status-select-spinner animate-spin" aria-hidden="true" />
        )}
        {!isSaving && <ChevronDown className="fleet-status-chevron" aria-hidden="true" />}
      </span>
      {errorMessage && (
        <span className="fleet-status-select-error" role="alert" title={errorMessage}>
          <AlertCircle aria-hidden="true" />
          {errorMessage}
        </span>
      )}
    </span>
  );
}
