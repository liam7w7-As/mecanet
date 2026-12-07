import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createDefaultRentalConfiguration } from '@unithor/shared';
import { AxiosError } from 'axios';

import { useAuthStore } from '../../../stores/auth.store';

import type { RentalConfigurationRecord, RentalResource, RentalVehicle } from '@unithor/shared';
import type { AxiosResponse } from 'axios';
import type { ReactElement } from 'react';

export const response = <T,>(data: T) => ({ data }) as AxiosResponse<T>;
export const conflict = () => new AxiosError('Conflicto', '409', undefined, undefined, { status: 409, data: {} } as AxiosResponse);
export function record(): RentalConfigurationRecord {
  const configuration = createDefaultRentalConfiguration();
  configuration.conceptos[0].nombre = 'Protección';
  configuration.conceptos.push({ id: 'concepto-silla', nombre: 'Silla infantil', categoria: 'extra', cobro: 'diario', precio: 3000, activo: true });
  configuration.conceptos.push({ id: 'concepto-retirado', nombre: 'Retirado', categoria: 'extra', cobro: 'unico', precio: 1000, activo: false });
  configuration.lugares.push({ id: 'aeropuerto', nombre: 'Aeropuerto', entrega: 12000, devolucion: 15000, activo: true });
  configuration.lugares.push({ id: 'cerrado', nombre: 'Sucursal cerrada', entrega: 100, devolucion: 100, activo: false });
  return { revision: 7, configuration, updatedAt: '2026-12-07T12:00:00.000Z', updatedBy: 1 };
}
export const vehicle: RentalVehicle = {
  id: 8, patente: 'RACQ-01', marca: 'Toyota', modelo: 'Hilux', sucursal: null,
  tarifa: { tipoVehiculo: 'Pickup', precioDiario: 50000, entrega: 8000, seguro: 1000, extra: 0, devolucion: 6000, conceptos: { 'concepto-silla': 4000 } },
};
export const resource: RentalResource = {
  id: 3, revision: 4, nombre: 'Manual general', categoria: 'manual', envios: ['confirmacion'], activo: true,
  filename: 'manual.pdf', mimeType: 'application/pdf', sizeBytes: 200, updatedAt: '2026-12-07T12:00:00.000Z',
};
export function signIn(readonly = false) {
  useAuthStore.setState({ user: {
    id: 1, nombre: 'Operador', email: 'operador@example.com', role: 'vendedor',
    permissions: [{ modulo: 'rent_a_car', accion: 'read' }, ...(!readonly ? [{ modulo: 'rent_a_car' as const, accion: 'update' as const }] : [])],
  } });
}
export function mount(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return { ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>), client };
}
