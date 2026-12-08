import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createDefaultRentalConfiguration } from '@unithor/shared';
import { AxiosError } from 'axios';

import { useAuthStore } from '../../../stores/auth.store';

import type { Action, RentalConfigurationRecord, RentalResource } from '@unithor/shared';
import type { AxiosResponse } from 'axios';
import type { ReactElement } from 'react';

export const configUIResponse = <T,>(data: T) => ({ data }) as AxiosResponse<T>;
export const configUIConflict = () => new AxiosError('Conflicto', '409', undefined, undefined, { status: 409, data: {} } as AxiosResponse);

export function configUIRecord(): RentalConfigurationRecord {
  const configuration = createDefaultRentalConfiguration();
  configuration.conceptos[0].nombre = 'Cobertura';
  configuration.conceptos[0].precio = 2500;
  configuration.conceptos[1].activo = false;
  configuration.lugares[0].entrega = 1800;
  configuration.lugares.push({ id: 'aeropuerto', nombre: 'Aeropuerto', entrega: 12000, devolucion: 15000, activo: true });
  configuration.tarifas = [{
    id: 'tarifa-urbana', nombre: 'Tarifa urbana', descripcion: 'Conservar descripción', activa: true, prioridad: 10,
    tipoVehiculo: 'SEDAN', tamano: null, precioDiario: 42000, conceptos: { seguro: 2500 }, incluidos: ['extra'],
  }];
  return { revision: 7, configuration, updatedAt: '2026-12-08T12:00:00.000Z', updatedBy: 1 };
}

export const configUIResource: RentalResource = {
  id: 3, revision: 4, nombre: 'Manual general', categoria: 'manual', envios: ['confirmacion'], activo: true,
  filename: 'manual.pdf', mimeType: 'application/pdf', sizeBytes: 200, updatedAt: '2026-12-08T12:00:00.000Z',
};

export function signInConfigUI(actions: Action[] = ['read', 'update']) {
  useAuthStore.setState({ user: {
    id: 1, nombre: 'Operador', email: 'operador@example.com', role: 'vendedor',
    permissions: actions.map((accion) => ({ modulo: 'rent_a_car', accion })),
  } });
}

export function mountConfigUI(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return { ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>), client };
}
