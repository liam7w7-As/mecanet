import { fireEvent, render, screen } from '@testing-library/react';
import { createDefaultRentalConfiguration } from '@unithor/shared';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { booking } from './phase5-fixtures';
import ContractCommercialEditor, { contractCommercialLines, contractPriceWrite, contractRentalDraft } from '../ContractCommercialEditor';

import type { ContractCommercialDraft } from '../ContractCommercialEditor';
import type { RentalConfiguration, RentalReservation } from '@unithor/shared';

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
  const hoursConfig = () => {
    const config = createDefaultRentalConfiguration();
    config.conceptos.find(({ id }) => id === 'devolucion')!.nombre = 'Devolución';
    config.horario = { dias: { martes: { desde: '09:00', hasta: '18:00' }, miercoles: { desde: '09:00', hasta: '18:00' } }, feriados: ['2026-12-17'] };
    config.lugares[0].devolucionFueraHorario = 15000;
    config.lugares[0].devolucionFeriado = 30000;
    return config;
  };
  const normal: RentalReservation = { ...booking, retiroAt: '2026-12-15T13:15:00.000Z', devolucionAt: '2026-12-16T13:15:00.000Z',
    detalle: { ...booking.detalle, precioDiario: 50000, dias: 1, total: 50000, cargos: {} } };
  function ScheduledEditor({ config = hoursConfig() }: { config?: RentalConfiguration }) {
    const [value, setValue] = useState<ContractCommercialDraft>({ lineas: {} });
    const [rental, setRental] = useState(contractRentalDraft(normal));
    return <ContractCommercialEditor booking={normal} value={value} onChange={setValue} arriendo={rental} onRentalChange={setRental}
      vehicles={[]} configuration={config} disabled={false} />;
  }
  it('suma automáticamente devolución fuera de horario al moverla a las 21:15 y la retira al volver al horario normal', () => {
    render(<ScheduledEditor />);
    expect(screen.getByText('Total del arriendo · $59.500')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Fecha y hora de devolución'), { target: { value: '2026-12-16T21:15' } });
    expect(screen.getByLabelText('Precio unitario · Devolución')).toHaveValue('15.000');
    expect(screen.getByLabelText('Subtotal de Devolución')).toHaveTextContent('$15.000');
    expect(screen.getByText('Total del arriendo · $136.850')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Fecha y hora de devolución'), { target: { value: '2026-12-16T10:15' } });
    expect(screen.queryByLabelText('Subtotal de Devolución')).not.toBeInTheDocument();
    expect(screen.getByText('Total del arriendo · $59.500')).toBeInTheDocument();
  });
  it('usa la tarifa de feriado, distinta de fuera de horario', () => {
    render(<ScheduledEditor />);
    fireEvent.change(screen.getByLabelText('Fecha y hora de devolución'), { target: { value: '2026-12-17T10:15' } });
    expect(screen.getByLabelText('Subtotal de Devolución')).toHaveTextContent('$30.000');
    expect(screen.getByText('Total del arriendo · $154.700')).toBeInTheDocument();
  });
  it('calcula de forma independiente el retiro antes de abrir', () => {
    const config = hoursConfig(); config.lugares[0].entregaFueraHorario = 17000;
    config.conceptos.find(({ id }) => id === 'entrega')!.nombre = 'Entrega';
    render(<ScheduledEditor config={config} />);
    fireEvent.change(screen.getByLabelText('Fecha y hora de retiro'), { target: { value: '2026-12-15T08:15' } });
    expect(screen.getByLabelText('Subtotal de Entrega')).toHaveTextContent('$17.000');
    expect(screen.getByText('Total del arriendo · $139.230')).toBeInTheDocument();
  });
  it('conserva una tarifa pactada en el mismo horario y no recalcula un contrato de solo lectura', () => {
    const custom: RentalReservation = { ...normal, detalle: { ...normal.detalle, cargos: { devolucion: 7000 },
      cargosDetalle: [{ conceptoId: 'devolucion', categoria: 'devolucion', nombre: 'Devolución', cobro: 'unico', cantidad: 1, precioUnitario: 7000, total: 7000 }] } };
    expect(contractCommercialLines(custom, hoursConfig(), contractRentalDraft(custom)).find(({ id }) => id === 'devolucion')?.precioUnitario).toBe(7000);
    expect(contractCommercialLines(custom, hoursConfig(), { ...contractRentalDraft(custom), devolucion: '2026-12-16T11:15' })
      .find(({ id }) => id === 'devolucion')?.precioUnitario).toBe(7000);
    render(<ContractCommercialEditor booking={normal} arriendo={{ ...contractRentalDraft(normal), devolucion: '2026-12-16T21:15' }}
      value={{ lineas: {} }} onChange={() => {}} onRentalChange={() => {}} vehicles={[]} configuration={hoursConfig()} disabled />);
    expect(screen.queryByLabelText('Subtotal de Devolución')).not.toBeInTheDocument();
  });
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
