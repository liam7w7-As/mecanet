import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createDefaultRentalConfiguration } from '@unithor/shared';
import { AxiosError } from 'axios';
import { MemoryRouter } from 'react-router-dom';

import { useAuthStore } from '../../../stores/auth.store';

import type { Action, RentalConfigurationRecord, RentalQuotation, RentalVehicle } from '@unithor/shared';
import type { AxiosResponse } from 'axios';
import type { ReactElement } from 'react';

export const response = <T,>(data: T) => ({ data }) as AxiosResponse<T>;
export const conflict = (code: string, message = 'Cambió el registro') => new AxiosError(message, '409', undefined, undefined,
  { status: 409, data: { error: { code, message } } } as AxiosResponse);
export const quoteVehicle: RentalVehicle = {
  id: 8, patente: 'RACQ-01', marca: 'Toyota', modelo: 'Hilux', sucursal: null,
  fotoUrl: '/api/rent-a-car/vehicles/8/photo', tariffRevision: 'a'.repeat(64),
  tarifa: { tipoVehiculo: 'Pickup', tamano: 'L', precioDiario: 50000, entrega: 8000, seguro: 1000, extra: 0, devolucion: 6000,
    conceptos: { silla: 4000 } },
};
export function configurationRecord(): RentalConfigurationRecord {
  const configuration = createDefaultRentalConfiguration();
  configuration.conceptos.push({ id: 'silla', nombre: 'Silla infantil', categoria: 'extra', cobro: 'diario', precio: 3000, activo: true });
  configuration.conceptos.push({ id: 'retirado', nombre: 'Retirado', categoria: 'extra', cobro: 'unico', precio: 1000, activo: false });
  configuration.lugares.push({ id: 'aeropuerto', nombre: 'Aeropuerto', entrega: 12000, devolucion: 15000, activo: true });
  configuration.lugares.push({ id: 'cerrado', nombre: 'Lugar cerrado', entrega: 100, devolucion: 100, activo: false });
  return { revision: 7, configuration, updatedAt: '2026-12-07T12:00:00.000Z', updatedBy: 1 };
}
export function quotation(): RentalQuotation {
  return {
    id: 18, codigo: 'COT-RAC-26-18', revision: 3, estado: 'cotizada', fleetVehicleId: 8, clientId: 4,
    input: { requestId: 'a0b94cd4-35d7-4408-a8e9-26d3af1a098e', fleetVehicleId: 8, clientId: 4, nombre: 'Cliente original',
      email: 'cliente@example.com', rut: '', telefono: '999999999', retiroAt: '2026-12-10T12:00:00.000Z',
      devolucionAt: '2026-12-12T12:00:00.000Z', lugarRetiro: 'Central', lugarDevolucion: 'Central',
      precioDiario: 40000, cargos: ['seguro'], extras: [{ conceptoId: 'silla', cantidad: 2 }], notas: 'Nota original', configurationRevision: 2 },
    detalle: { patente: 'RACQ-01', vehiculo: 'Toyota Hilux', tipoVehiculo: 'Pickup', tamano: 'L', nombre: 'Cliente original',
      email: 'cliente@example.com', rut: '', telefono: '999999999', lugarRetiro: 'Central', lugarDevolucion: 'Central',
      precioDiario: 40000, dias: 2, cargos: { seguro: 2000 }, cargoNombres: { seguro: 'Seguro original' },
      adicionales: [{ conceptoId: 'silla', nombre: 'Silla original', categoria: 'extra', cobro: 'diario', precioUnitario: 2000, cantidad: 2, total: 8000 }],
      notas: 'Nota original', total: 90000 },
    reservationId: null, reservationCodigo: null, createdAt: '2026-12-07T12:00:00.000Z', updatedAt: '2026-12-07T12:00:00.000Z',
  };
}
export function signIn(actions: Action[] = ['read', 'create', 'update', 'export']) {
  useAuthStore.setState({ user: { id: 1, nombre: 'Operador', email: 'op@example.com', role: 'vendedor',
    permissions: actions.map((accion) => ({ modulo: 'rent_a_car', accion })) } });
}
export function mount(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return { ...render(<QueryClientProvider client={client}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>), client };
}
