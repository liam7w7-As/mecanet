import { useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { useRef } from 'react';

import ReservationForm from './ReservationForm';
import { createDirectRentalContract } from '../../hooks/useRentalContracts';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';

import type { RentalContractDetail, RentalVehicle } from '@unithor/shared';

export default function DirectRentalContractForm({ vehicles, onClose, onCreated }: {
  vehicles: RentalVehicle[]; onClose: () => void; onCreated: (detail: RentalContractDetail) => void;
}) {
  const queryClient = useQueryClient();
  const created = useRef<RentalContractDetail | null>(null);
  const user = useAuthStore((state) => state.user);
  if (!user || !(['read', 'create', 'update'] as const).every((action) => hasUserPermission(user, 'rent_a_car', action))) return null;
  return <ReservationForm vehicles={vehicles} onClose={onClose} title="Nuevo contrato" subject="contrato"
    submitLabel="Crear contrato" successMessage="Contrato creado" errorMessage="No se pudo crear el contrato."
    submitHandler={async (arriendo) => {
      const tariffRevision = vehicles.find(({ id }) => id === arriendo.fleetVehicleId)?.tariffRevision;
      try {
        created.current = await createDirectRentalContract({ arriendo: { ...arriendo, ...(tariffRevision ? { tariffRevision } : {}) } });
      } catch (cause) {
        if (axios.isAxiosError<{ error?: { code?: string } }>(cause) && cause.response?.data?.error?.code === 'RENTAL_TARIFF_CHANGED') {
          await queryClient.invalidateQueries({ queryKey: ['rent-a-car', 'vehicles'] });
        }
        throw cause;
      }
    }}
    onCreated={() => { if (created.current) onCreated(created.current); }} />;
}
