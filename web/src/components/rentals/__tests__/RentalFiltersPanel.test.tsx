import { describe, expect, it } from 'vitest';

import { matchesRentalCategory, validRentalFilterDates } from '../RentalFiltersPanel';

import type { RentalVehicle } from '@unithor/shared';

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

});
