import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import RentalFiltersPanel, { filterRentalVehicles, validRentalFilterDates } from '../RentalFiltersPanel';

import type { RentalVehicle } from '@unithor/shared';

describe('filtros comunes de Rent a Car', () => {
  it('combina búsqueda, tamaño, tipo y asignación sin alterar el catálogo', () => {
    const vehicles: RentalVehicle[] = [
      { id: 1, patente: 'AAA', marca: 'Toyota', modelo: 'Hilux', sucursal: null, tarifa: { tipoVehiculo: 'Pickup', tamano: 'L', precioDiario: 100, seguro: 0, entrega: 0, devolucion: 0, extra: 0 } },
      { id: 2, patente: 'BBB', marca: 'Kia', modelo: 'Rio', sucursal: null, tarifa: null },
    ];
    expect(filterRentalVehicles(vehicles, 'toyota', { tamano: 'L', tipoVehiculo: 'Pickup', tarifa: 'con' }).map(({ id }) => id)).toEqual([1]);
    expect(filterRentalVehicles(vehicles, '', { tarifa: 'sin' }).map(({ id }) => id)).toEqual([2]);
    expect(filterRentalVehicles(vehicles, 'Kia', { tamano: 'L' })).toEqual([]);
    expect(vehicles).toHaveLength(2);
  });

  it('valida por separado creación, retiro y devolución', () => {
    expect(validRentalFilterDates({ retiroDesde: '2026-12-02', retiroHasta: '2026-12-01' })).toBe(false);
    expect(validRentalFilterDates({ devolucionDesde: '2026-12-02', devolucionHasta: '2026-12-01' })).toBe(false);
    expect(validRentalFilterDates({ fechaDesde: '2026-12-02', fechaHasta: '2026-12-02' })).toBe(true);
    expect(validRentalFilterDates({ retiroDesde: '2026-12-02' })).toBe(true);
  });

  it('mantiene todas las opciones y permite cambiar y limpiar filtros', () => {
    const onChange = vi.fn(); const onClear = vi.fn();
    render(<RentalFiltersPanel values={{ tamano: 'L' }} types={['Pickup', 'SUV']} dates stage tariff onChange={onChange} onClear={onClear} />);
    expect(screen.getByLabelText('Tamaño').querySelectorAll('option')).toHaveLength(5);
    fireEvent.change(screen.getByLabelText('Retiro desde'), { target: { value: '2026-12-01' } });
    expect(onChange).toHaveBeenCalledWith('retiroDesde', '2026-12-01');
    fireEvent.change(screen.getByLabelText('Etapa del arriendo'), { target: { value: 'en_arriendo' } });
    expect(onChange).toHaveBeenCalledWith('etapa', 'en_arriendo');
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar' })); expect(onClear).toHaveBeenCalledOnce();
  });
});
