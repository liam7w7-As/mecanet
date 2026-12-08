import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createDefaultRentalConfiguration } from '@unithor/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../../../lib/api';
import RentalTariffDialog from '../RentalTariffDialog';

import type { RentalConfigurationRecord, RentalVehicle } from '@unithor/shared';
import type { AxiosResponse } from 'axios';

vi.mock('../../../lib/api', () => ({
  api: { get: vi.fn(), put: vi.fn(), post: vi.fn() },
  getCookie: vi.fn(),
  setSessionExpiredHandler: vi.fn(),
}));

const response = <T,>(data: T) => ({ data }) as AxiosResponse<T>;
const vehicle: RentalVehicle = {
  id: 8, patente: 'RACQ-01', marca: 'Toyota', modelo: 'Hilux', sucursal: null,
  tarifa: { tipoVehiculo: 'Pickup', precioDiario: 50000, entrega: 8000, seguro: 0, extra: 0, devolucion: 0 },
};
const configuration = () => {
  const value = createDefaultRentalConfiguration();
  value.tarifas = [{
    id: 'suv-l', nombre: 'SUV L', descripcion: '', activa: true, prioridad: 100,
    tipoVehiculo: 'SUV', tamano: 'L', precioDiario: 70000, conceptos: { seguro: 12000 }, incluidos: [],
  }];
  return { revision: 1, configuration: value, updatedAt: '2026-12-07T12:00:00.000Z', updatedBy: null } as RentalConfigurationRecord;
};
const mount = (entry: RentalVehicle = vehicle) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
    <RentalTariffDialog vehicle={entry} onClose={vi.fn()} />
  </QueryClientProvider>,
);

describe('Rent a Car · asignación de tarifas centrales', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(api.get).mockResolvedValue(response(configuration()));
    vi.mocked(api.put).mockResolvedValue(response({ ...vehicle.tarifa, tarifaModo: 'auto' }));
  });

  it('guarda una asignación automática con excepción de precio sin repetir la tarifa', async () => {
    mount();
    fireEvent.change(await screen.findByLabelText('Modo de tarifa'), { target: { value: 'auto' } });
    fireEvent.change(screen.getByLabelText('Tipo de vehículo'), { target: { value: 'SUV' } });
    fireEvent.change(screen.getByLabelText('Tamaño'), { target: { value: 'L' } });
    expect(await screen.findByText(/Tarifa aplicada:/)).toHaveTextContent('SUV L');
    fireEvent.change(screen.getByLabelText('Excepción de precio por 24 horas'), { target: { value: '65000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar tarifa' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/rent-a-car/tariffs/8', {
      version: 2, tipoVehiculo: 'SUV', tamano: 'L', tarifaId: null, precioDiario: 65000, conceptos: {}, nota: '',
    }));
  });

  it('permite fijar una tarifa central concreta y sus excepciones de conceptos', async () => {
    mount();
    fireEvent.change(await screen.findByLabelText('Modo de tarifa'), { target: { value: 'fija' } });
    fireEvent.change(screen.getByLabelText('Tarifa central'), { target: { value: 'suv-l' } });
    fireEvent.change(screen.getByLabelText('Tipo de vehículo'), { target: { value: 'SUV' } });
    fireEvent.change(screen.getByLabelText('Tamaño'), { target: { value: 'L' } });
    expect(await screen.findByText(/Tarifa aplicada:/)).toHaveTextContent('SUV L');
    fireEvent.change(screen.getByLabelText('Excepción de Seguro'), { target: { value: '15000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar tarifa' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/rent-a-car/tariffs/8', expect.objectContaining({
      version: 2, tipoVehiculo: 'SUV', tamano: 'L', tarifaId: 'suv-l', precioDiario: null, conceptos: { seguro: 15000 },
    })));
  });

  it('precarga una asignación central guardada con su tarifa, nota y excepciones', async () => {
    mount({
      ...vehicle,
      tarifa: {
        tipoVehiculo: 'SUV', tamano: 'L', precioDiario: 80000, entrega: 0, seguro: 12000, extra: 0, devolucion: 0,
        conceptos: { seguro: 12000 }, incluidos: [], tarifaId: 'suv-l', tarifaNombre: 'SUV L',
        tarifaModo: 'fija', tarifaNota: 'Excepción comercial', esExcepcion: true,
        precioDiarioExcepcion: true, conceptosExcepcion: ['seguro'],
      },
    });
    expect(await screen.findByLabelText('Modo de tarifa')).toHaveValue('fija');
    await waitFor(() => expect(screen.getByLabelText('Tarifa central')).toHaveValue('suv-l'));
    expect(screen.getByLabelText('Tipo de vehículo')).toHaveValue('SUV');
    expect(screen.getByLabelText('Tamaño')).toHaveValue('L');
    expect(screen.getByLabelText('Excepción de precio por 24 horas')).toHaveValue('80.000');
    expect(screen.getByLabelText('Excepción de Seguro')).toHaveValue('12.000');
    expect(screen.getByLabelText('Nota interna de la asignación')).toHaveValue('Excepción comercial');
    expect(await screen.findByText(/Tarifa aplicada:/)).toHaveTextContent('SUV L');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar tarifa' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/rent-a-car/tariffs/8', {
      version: 2, tipoVehiculo: 'SUV', tamano: 'L', tarifaId: 'suv-l', precioDiario: 80000,
      conceptos: { seguro: 12000 }, nota: 'Excepción comercial',
    }));
  });
});
