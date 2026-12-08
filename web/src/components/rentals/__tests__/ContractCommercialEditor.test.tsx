import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { booking } from './phase5-fixtures';
import ContractCommercialEditor, { contractCommercialLines, contractPriceWrite, contractRentalDraft } from '../ContractCommercialEditor';

import type { ContractCommercialDraft } from '../ContractCommercialEditor';
import type { RentalReservation } from '@unithor/shared';

const priced: RentalReservation = { ...booking, detalle: { ...booking.detalle,
  cargos: { entrega: 0, seguro: 0 },
  cargosDetalle: [{ conceptoId: 'entrega', nombre: 'Entrega', categoria: 'entrega', cobro: 'unico', cantidad: 1,
    precioUnitario: 0, precioReferencia: 12000, incluido: true, total: 0 }],
  seguro: { id: 'cobertura', nombre: 'Cobertura', descripcion: '', cobro: 'diario', precioUnitario: 5000, incluido: true, total: 0 },
  adicionales: [{ conceptoId: 'silla', nombre: 'Silla infantil', categoria: 'extra', cobro: 'diario', cantidad: 2,
    precioUnitario: 0, precioReferencia: 3500, incluido: true, total: 0 }],
} };
function Editor() {
  const [value, setValue] = useState<ContractCommercialDraft>({ lineas: {} });
  const [rental, setRental] = useState(contractRentalDraft(priced));
  return <><ContractCommercialEditor booking={priced} value={value} onChange={setValue} arriendo={rental} onRentalChange={setRental}
    vehicles={[]} disabled={false} /><output aria-label="Precios enviados">{JSON.stringify(contractPriceWrite(value))}</output></>;
}

describe('Precios comerciales del contrato', () => {
  it('muestra referencias configuradas de incluidos, factura cero y permite editar cada línea', () => {
    render(<Editor />);
    expect(screen.getByLabelText('Precio unitario · Entrega')).toHaveValue('12.000');
    expect(screen.getByLabelText('Precio unitario · Cobertura')).toHaveValue('5.000');
    expect(screen.getByLabelText('Precio unitario · Silla infantil')).toHaveValue('3.500');
    expect(screen.getByLabelText('Subtotal de Silla infantil')).toHaveTextContent('$0');
    fireEvent.change(screen.getByLabelText('Precio unitario · Silla infantil'), { target: { value: '4200' } });
    expect(screen.getByLabelText('Subtotal de Silla infantil')).toHaveTextContent('$0');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Incluido · Silla infantil' }));
    expect(screen.getByLabelText('Subtotal de Silla infantil')).toHaveTextContent('8.400');
    expect(JSON.parse(screen.getByLabelText('Precios enviados').textContent!)).toEqual({ lineas: [{ id: 'silla', precioUnitario: 4200, incluido: false }] });
    fireEvent.change(screen.getByLabelText('Precio por 24 horas'), { target: { value: '60000' } });
    expect(JSON.parse(screen.getByLabelText('Precios enviados').textContent!)).toMatchObject({ precioDiario: 60000 });
  });

  it('conserva modos y cantidades del snapshot y valida precios vacíos y límites', () => {
    expect(contractCommercialLines(priced).find(({ id }) => id === 'silla')).toMatchObject({ cobro: 'diario', cantidad: 2, incluido: true, precioUnitario: 3500 });
    expect(contractPriceWrite({ lineas: {} })).toBeUndefined();
    expect(() => contractPriceWrite({ precioDiario: '', lineas: {} })).toThrow('tarifa diaria');
    expect(() => contractPriceWrite({ lineas: { silla: { precioUnitario: '1000000000', incluido: true } } })).toThrow('servicios');
  });
});
