import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { createDefaultRentalConfiguration, rentalRateCardSchema } from '@unithor/shared';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { mount as render, response, vehicle } from './phase3-fixtures';
import { booking, detail, signInDirect } from './phase5-fixtures';
import { api } from '../../../lib/api';
import ContractCommercialEditor, {
  contractCommercialLines, contractLocationPricingChanged, contractLocationSelection, contractPriceWrite, contractRentalDraft,
} from '../ContractCommercialEditor';
import RentalContractDialog from '../RentalContractDialog';

import type { ContractCommercialDraft } from '../ContractCommercialEditor';
import type { RentalConfiguration, RentalContractDetail, RentalReservation } from '@unithor/shared';

vi.mock('../../../lib/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn() }));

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
  const legacy: RentalReservation = { ...normal, devolucionAt: '2026-12-17T00:15:00.000Z',
    detalle: { ...normal.detalle, dias: 2, total: 100000, lugarDevolucionId: 'central', horarioDevolucion: 'fueraHorario',
      cargos: { devolucion: 0 }, cargosDetalle: [{ conceptoId: 'devolucion', nombre: 'Devolución', categoria: 'devolucion',
        cantidad: 1, cobro: 'unico', incluido: true, precioReferencia: 8000, precioUnitario: 0, total: 0 }] } };
  function openLegacy(signed: boolean) {
    vi.resetAllMocks();
    signInDirect();
    const server: RentalContractDetail = { ...detail, tipo: 'normal', reserva: legacy, estado: signed ? 'activo' : 'borrador',
      ...(signed ? { signedSnapshot: { reserva: legacy, campos: detail.campos },
        firma: { nombre: detail.campos.nombre, signedAt: detail.updatedAt!, sha256: 'a'.repeat(64) } } : {}) };
    vi.mocked(api.get).mockImplementation(async (url) => response(url.endsWith('/configuration') ? { configuration: hoursConfig(), revision: 7 }
      : url.endsWith('/vehicles') ? [vehicle] : url.endsWith('/identity/scanner') ? { configured: false, maxFileSizeMb: 8 }
      : url.endsWith('/resources') ? { items: [] } : server));
    vi.mocked(api.put).mockRejectedValue(new Error('offline'));
    render(<RentalContractDialog id={legacy.id} tab="contrato" canEdit onClose={vi.fn()} />);
  }
  it('detecta y envía la devolución especial al editar un borrador antiguo incluido a cero sin tocar las fechas', async () => {
    expect(contractLocationPricingChanged(legacy, contractRentalDraft(legacy), hoursConfig())).toBe(true);
    openLegacy(false);
    await screen.findByText('Total del arriendo · $136.850');
    expect(screen.getByLabelText('Cargo de devolución')).toHaveTextContent('Fuera de horario · $15.000');
    expect(screen.getByLabelText('Incluido · Devolución')).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar como borrador' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.put).mock.calls[0][1]).toMatchObject({
      arriendo: { retiroAt: legacy.retiroAt, devolucionAt: legacy.devolucionAt, lugarDevolucionId: 'central',
        horarioDevolucion: 'fueraHorario', cargos: ['devolucion'] },
      precios: { lineas: [{ id: 'devolucion', precioUnitario: 15000, incluido: false }] },
    });
  });
  it('mantiene el mismo contrato firmado a cero sin consultar las tarifas vigentes', async () => {
    openLegacy(true);
    await screen.findByText('Total del arriendo · $100.000');
    expect(screen.getByLabelText('Cargo de devolución')).toHaveTextContent('Fuera de horario · $0 · Incluido');
    expect(screen.getByLabelText('Hora de devolución')).toBeDisabled();
    expect(screen.getByLabelText('Incluido · Devolución')).toBeChecked();
    expect(vi.mocked(api.get).mock.calls.some(([url]) => url.endsWith('/configuration'))).toBe(false);
    expect(api.put).not.toHaveBeenCalled();
  });
  it('distingue una inclusión heredada con precio de referencia de una exención comercial del precio especial', () => {
    const saved = structuredClone(legacy);
    const line = saved.detalle.cargosDetalle![0];
    line.precioUnitario = 8000;
    expect(contractLocationPricingChanged(saved, contractRentalDraft(saved), hoursConfig())).toBe(true);
    line.incluidoHorarioNormal = true;
    expect(contractLocationPricingChanged(saved, contractRentalDraft(saved), hoursConfig())).toBe(false);
    expect(contractCommercialLines(saved, hoursConfig(), contractRentalDraft(saved))).toMatchObject([{ incluido: true, precioUnitario: 8000 }]);
  });
  function ScheduledEditor({ config = hoursConfig(), reservation = normal }: { config?: RentalConfiguration; reservation?: RentalReservation }) {
    const [value, setValue] = useState<ContractCommercialDraft>({ lineas: {} });
    const [rental, setRental] = useState(contractRentalDraft(reservation));
    return <><ContractCommercialEditor booking={reservation} value={value} onChange={setValue} arriendo={rental} onRentalChange={setRental}
      vehicles={[]} configuration={config} disabled={false} />
      <output aria-label="Selección">{JSON.stringify(contractLocationSelection(reservation, rental, config))}</output></>;
  }
  it('usa el calendario y las 24 horas de Chile, reemplaza la inclusión normal y conserva la edición del otro servicio', () => {
    const config = hoursConfig();
    config.tarifas.push(rentalRateCardSchema.parse({ id: 'plan', nombre: 'Plan', precioDiario: 50000, incluidos: ['devolucion'] }));
    Object.assign(config.lugares[0], { entrega: 4000, devolucion: 8000 });
    const reservation = { ...normal, detalle: { ...normal.detalle, tarifaId: 'plan', cargos: { devolucion: 0 },
      cargosDetalle: [{ conceptoId: 'devolucion', categoria: 'devolucion' as const, nombre: 'Devolución', cantidad: 1,
        cobro: 'unico' as const, incluido: true, precioUnitario: 0, precioReferencia: 8000, total: 0 }] } };
    render(<ScheduledEditor config={config} reservation={reservation} />);
    expect(screen.getByRole('grid')).toBeInTheDocument();
    expect(screen.queryByText('Ver reservas')).not.toBeInTheDocument();
    const hour = screen.getByLabelText('Hora de devolución');
    expect(within(hour).getAllByRole('option')).toHaveLength(24);
    expect(hour).toHaveValue('10');
    expect(screen.getByLabelText('Minutos de devolución')).toHaveValue('15');
    expect(screen.getByLabelText('Cargo de devolución')).toHaveTextContent('Horario normal · $0 · Incluido');
    fireEvent.change(screen.getByLabelText('Precio unitario · Entrega fuera de central'), { target: { value: '3000' } });
    fireEvent.change(hour, { target: { value: '21' } });
    expect(screen.getByLabelText('Cargo de devolución')).toHaveTextContent('Fuera de horario · $15.000');
    expect(screen.getByLabelText('Incluido · Devolución')).not.toBeChecked();
    expect(screen.getByText('Total del arriendo · $140.420')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Precio unitario · Devolución'), { target: { value: '7500' } });
    fireEvent.change(hour, { target: { value: '22' } });
    expect(screen.getByLabelText('Cargo de devolución')).toHaveTextContent('$7.500');
    fireEvent.change(hour, { target: { value: '10' } });
    expect(screen.getByLabelText('Incluido · Devolución')).toBeChecked();
    expect(screen.getByLabelText('Precio unitario · Devolución')).toHaveValue('8.000');
    expect(screen.getByLabelText('Cargo de retiro')).toHaveTextContent('$3.000');
  });
  it('permite elegir por ID entre nombres iguales, muestra el precio vigente y retira el cargo al pasar a dirección libre', () => {
    const config = hoursConfig();
    config.lugares.push({ ...config.lugares[0], id: 'otra', devolucion: 5000, devolucionFueraHorario: 11000 },
      { ...config.lugares[0], id: 'cerrada', nombre: 'Cerrada', activo: false });
    render(<ScheduledEditor config={config} />);
    const place = screen.getByLabelText('Lugar de devolución');
    expect(place).toHaveValue('');
    expect(within(place).queryByRole('option', { name: /Cerrada/ })).not.toBeInTheDocument();
    fireEvent.change(place, { target: { value: 'otra' } });
    expect(JSON.parse(screen.getByLabelText('Selección').textContent!)).toMatchObject({ lugarDevolucionId: 'otra' });
    expect(screen.getByLabelText('Cargo de devolución')).toHaveTextContent('Horario normal · $5.000');
    fireEvent.change(screen.getByLabelText('Hora de devolución'), { target: { value: '21' } });
    expect(place).toHaveDisplayValue('Central · $11.000');
    expect(screen.getByLabelText('Subtotal de Devolución')).toHaveTextContent('$11.000');
    fireEvent.change(place, { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Dirección de devolución'), { target: { value: 'Dirección del cliente' } });
    expect(screen.queryByLabelText('Subtotal de Devolución')).not.toBeInTheDocument();
  });
  it('permite horario manual sin calendario semanal y restaura la inclusión al reabrir una tarifa sin ficha', () => {
    const config = hoursConfig();
    delete config.horario;
    config.lugares[0].devolucion = 8000;
    const reservation: RentalReservation = { ...normal, detalle: { ...normal.detalle, horarioDevolucion: 'fueraHorario',
      cargos: { devolucion: 15000 }, cargosDetalle: [{ conceptoId: 'devolucion', categoria: 'devolucion', nombre: 'Devolución',
        cantidad: 1, cobro: 'unico', incluido: false, incluidoHorarioNormal: true, precioUnitario: 15000, total: 15000 }] } };
    render(<ScheduledEditor config={config} reservation={reservation} />);
    const schedule = screen.getByLabelText('Horario de devolución');
    expect(schedule).toHaveValue('fueraHorario');
    fireEvent.change(schedule, { target: { value: 'normal' } });
    expect(screen.getByLabelText('Cargo de devolución')).toHaveTextContent('$0 · Incluido');
    fireEvent.change(schedule, { target: { value: 'feriado' } });
    expect(screen.getByLabelText('Cargo de devolución')).toHaveTextContent('$30.000');
  });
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
