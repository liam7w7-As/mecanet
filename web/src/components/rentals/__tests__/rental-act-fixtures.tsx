import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';

import { useAuthStore } from '../../../stores/auth.store';

import type { Action, RentalActDetail, RentalActStage, RentalReservation } from '@unithor/shared';
import type { ReactElement } from 'react';

export const actNow = '2026-12-07T15:00:43.000Z';
export function actBooking(): RentalReservation {
  return {
    id: 14, codigo: 'RAC-26-14', fleetVehicleId: 8, estado: 'activo', retiroAt: '2026-12-06T12:00:00.000Z',
    devolucionAt: '2026-12-07T12:00:00.000Z', entregadoAt: null, devueltoAt: null, cierreDevolucion: null,
    deposito: null, depositoConfirmadoAt: '2026-12-06T11:00:00.000Z', depositoRechazado: null, createdAt: '2026-12-01T12:00:00.000Z',
    detalle: { nombre: 'Cliente original', rut: '123', email: 'cliente@example.com', telefono: '555',
      patente: 'ACTA-14', vehiculo: 'Toyota Hilux', tipoVehiculo: 'Pickup', precioDiario: 50000,
      dias: 1, cargos: {}, total: 50000, lugarRetiro: 'Central', lugarDevolucion: 'Central', notas: '' },
  };
}
export function actDetail(stage: RentalActStage = 'entrega'): RentalActDetail {
  return {
    reservationId: 14, stage, revision: 3, estado: 'pendiente',
    campos: { fecha: null, kilometraje: 100, combustible: 'Lleno', estadoGeneral: 'Bueno', observaciones: '',
      entregadoPor: 'Operador', recibidoPor: 'Cliente', extras: [{ id: 'silla', nombre: 'Silla original', cantidad: 2, estado: stage === 'entrega' ? 'entregado' : 'devuelto', notas: '' }] },
    expectedPhotoSlots: [], fotos: [], snapshot: null, confirmedAt: null, confirmedBy: null, maxPhotos: 9, maxFileSizeMb: 8,
  };
}
export function confirmedAct(stage: RentalActStage = 'entrega'): RentalActDetail {
  const detail = actDetail(stage);
  return { ...detail, estado: 'confirmada', campos: { ...detail.campos, fecha: actNow, observaciones: 'Registro inmutable' },
    confirmedAt: actNow, confirmedBy: 1, expectedPhotoSlots: [1],
    fotos: [{ slot: 1, revision: 2, mimeType: 'image/jpeg', sizeBytes: 20, url: 'https://external.invalid/private.jpg' }],
    snapshot: { codigo: 'RAC-HISTORICO', patente: 'HIST-01', vehiculo: 'Vehículo histórico', cliente: 'Cliente histórico',
      rut: '123', email: 'hist@example.com', telefono: '1234', retiroAt: '2026-12-06T12:00:00.000Z',
      devolucionAt: '2026-12-07T12:00:00.000Z', precioDiario: 40000, total: 40000, recargo: 20000, totalFinal: 60000 } };
}
export function signInAct(actions: Action[] = ['read', 'update', 'export']) {
  useAuthStore.setState({ user: { id: 1, nombre: 'Operador', email: 'op@example.com', role: 'vendedor',
    permissions: actions.map((accion) => ({ modulo: 'rent_a_car', accion })) } });
}
export function mountAct(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return { ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>), client };
}
