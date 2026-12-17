import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import RentalFiltersPanel, { matchesRentalCategory, validRentalFilterDates } from '../RentalFiltersPanel';

import type { RentalVehicle } from '@unithor/shared';

vi.mock('../../../hooks/useRentalConfiguration', () => ({
  useRentalConfiguration: () => ({ data: { configuration: { categorias: [
    { id: 'sedan', nombre: 'Sedán ejecutivo de categoría extendida', activo: true },
  ] } } }),
}));

describe('filtros comunes de Rent a Car', () => {
  it('usa la categoría de Flota y admite vehículos sin categoría y tarifas heredadas', () => {
    const vehicles: RentalVehicle[] = [
       { id: 1, patente: 'AAA', marca: 'Toyota', modelo: 'Hilux', sucursal: null, tarifa: { tipoVehiculo: 'Pickup', categoriaRentacar: 'pickup-24', precioDiario: 100, seguro: 0, entrega: 0, devolucion: 0, extra: 0 } },
      { id: 2, patente: 'BBB', marca: 'Kia', modelo: 'Rio', sucursal: null, tarifa: null },
    ];
     expect(vehicles.filter((vehicle) => matchesRentalCategory(vehicle, 'pickup-24')).map(({ id }) => id)).toEqual([1]);
     expect(vehicles.filter((vehicle) => matchesRentalCategory(vehicle, 'sin_categoria')).map(({ id }) => id)).toEqual([2]);
     expect(matchesRentalCategory({ ...vehicles[0], categoriaRentacar: 'sedan' }, 'pickup-24')).toBe(false);
  });

  it('valida por separado creación, retiro y devolución', () => {
    expect(validRentalFilterDates({ retiroDesde: '2026-12-02', retiroHasta: '2026-12-01' })).toBe(false);
    expect(validRentalFilterDates({ devolucionDesde: '2026-12-02', devolucionHasta: '2026-12-01' })).toBe(false);
    expect(validRentalFilterDates({ fechaDesde: '2026-12-02', fechaHasta: '2026-12-02' })).toBe(true);
    expect(validRentalFilterDates({ retiroDesde: '2026-12-02' })).toBe(true);
  });

  it('mantiene todos los filtros y acciones accesibles al editar categoría, fechas y búsqueda', () => {
    const onChange = vi.fn();
    const onClear = vi.fn();
    render(<RentalFiltersPanel values={{ categoriaRentacar: 'sedan', fechaDesde: '2026-12-01', fechaHasta: '2026-12-31', q: 'ABC' }}
      onChange={onChange} onClear={onClear} searchLabel="Buscar reserva" searchPlaceholder="Código o cliente">
      <a href="/export-test">Excel</a>
    </RentalFiltersPanel>);
    const filters = within(screen.getByRole('group', { name: 'Filtros de Rent a Car' }));
    expect(filters.getByLabelText('Categoría Rent a Car')).toHaveValue('sedan');
    fireEvent.change(filters.getByLabelText('Categoría Rent a Car'), { target: { value: 'sin_categoria' } });
    fireEvent.change(filters.getByLabelText('Desde'), { target: { value: '2026-12-05' } });
    fireEvent.change(filters.getByLabelText('Hasta'), { target: { value: '2026-12-25' } });
    fireEvent.change(filters.getByLabelText('Buscar reserva'), { target: { value: 'Otro cliente' } });
    expect(onChange.mock.calls).toEqual([
      ['categoriaRentacar', 'sin_categoria'], ['fechaDesde', '2026-12-05'],
      ['fechaHasta', '2026-12-25'], ['q', 'Otro cliente'],
    ]);
    fireEvent.click(filters.getByRole('button', { name: 'Limpiar' }));
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(filters.getByRole('link', { name: 'Excel' })).toBeInTheDocument();
  });

});
