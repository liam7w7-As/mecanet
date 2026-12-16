import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { detail } from './phase5-fixtures';
import { configurationRecord, mount, quotation, quoteVehicle, response, signIn } from './rental-quotation-fixtures';
import { api } from '../../../lib/api';
import DirectRentalContractForm from '../DirectRentalContractForm';
import RentalQuotationForm from '../RentalQuotationForm';
import { RentalQuotationBudget } from '../RentalQuotationSummary';
import ReservationForm from '../ReservationForm';

import type { CreateDirectRentalContract, CreateRentalReservation, RentalVehicle } from '@unithor/shared';

vi.mock('../../../lib/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn() }));

const vehicle: RentalVehicle = { ...quoteVehicle, tarifa: { ...quoteVehicle.tarifa!, precioSemanal: 200000, precioMensualUF: 40,
  descuentos: [{ desdeDias: 1, hastaDias: 2, tipo: 'porcentaje', valor: 10 }, { desdeDias: 3, hastaDias: null, tipo: 'porcentaje', valor: 20 }] } };
const second: RentalVehicle = { ...vehicle, id: 9, patente: 'RACQ-02' };
type Kind = 'reserva' | 'cotizacion' | 'directo';
const submitLabel = (kind: Kind) => kind === 'cotizacion' ? 'Guardar cotización' : kind === 'reserva' ? 'Guardar reserva' : 'Guardar como borrador';
function select(kind: Kind, entry = vehicle) {
  if (kind === 'cotizacion') fireEvent.click(screen.getByRole('button', { name: `Seleccionar ${entry.patente} · Toyota Hilux` }));
  else {
    const plate = screen.getByRole('combobox', { name: 'Patente' });
    fireEvent.focus(plate); fireEvent.change(plate, { target: { value: entry.patente } }); fireEvent.blur(plate);
  }
}
async function open(kind: Kind, layout: 'dialog' | 'page' = 'dialog') {
  const vehicles = [vehicle, second];
  const view = mount(kind === 'cotizacion' ? <RentalQuotationForm layout={layout} vehicles={vehicles} onClose={vi.fn()} />
    : kind === 'directo' ? <DirectRentalContractForm vehicles={vehicles} onClose={vi.fn()} onCreated={vi.fn()} />
      : <ReservationForm vehicles={vehicles} onClose={vi.fn()} />);
  select(kind);
  await screen.findByRole('option', { name: /Aeropuerto.*12.000/ });
  fireEvent.change(screen.getByLabelText('Nombre completo'), { target: { value: 'Cliente descuento' } });
  fireEvent.change(screen.getByLabelText('Correo'), { target: { value: 'descuento@example.com' } });
  fireEvent.change(screen.getByLabelText('Fecha y hora de retiro'), { target: { value: '2026-12-10T09:00' } });
  fireEvent.change(screen.getByLabelText('Fecha y hora de devolución'), { target: { value: '2026-12-12T09:00' } });
  await waitFor(() => expect(screen.getByLabelText('Valor del descuento')).toBeEnabled());
  return view;
}
const sentInput = () => {
  const body = vi.mocked(api.post).mock.calls[0][1] as CreateRentalReservation | CreateDirectRentalContract;
  return 'arriendo' in body ? body.arriendo : body;
};
const total = (kind: Kind) => kind === 'cotizacion' ? screen.getByRole('region', { name: 'Presupuesto' })
  : kind === 'reserva' ? screen.getByRole('group', { name: 'Total de la reserva' }) : screen.getByText('Total del contrato').parentElement!;

beforeEach(() => {
  vi.resetAllMocks(); signIn();
  vi.mocked(api.get).mockImplementation(async (url) => response(url.endsWith('/vehicles') ? [vehicle, second]
    : url.endsWith('/calendar') ? { reservas: [] } : url.endsWith('/identity/scanner') ? { configured: false, maxFileSizeMb: 8 } : configurationRecord()));
  vi.mocked(api.post).mockImplementation(async (url) => response(url.endsWith('/contracts/direct') ? detail : quotation()));
});

describe('descuentos manuales de los formularios', () => {
  it.each<Kind>(['reserva', 'cotizacion', 'directo'])('inicia en cero en %s; descuenta solo renta neta y envía la edición manual', async (kind) => {
    await open(kind);
    expect(screen.getByLabelText('Valor del descuento')).toHaveValue(0);
    expect(screen.getByText('Sugerido: 10%')).toBeInTheDocument();
    expect(total(kind)).toHaveTextContent('$119.000');
    fireEvent.click(screen.getByRole('checkbox', { name: /Silla infantil/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Seguro/ }));
    fireEvent.change(screen.getByLabelText('Lugar de retiro'), { target: { value: 'aeropuerto' } });
    fireEvent.change(screen.getByLabelText('Valor del descuento'), { target: { value: '15' } });
    // Renta 100000 - 15000 + silla 8000 + seguro 1000 + traslado 12000 = neto 106000.
    expect(total(kind)).toHaveTextContent('$126.140');
    fireEvent.click(screen.getByRole('button', { name: submitLabel(kind) }));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    expect(sentInput()).toMatchObject({ precioDiario: 50000, descuento: { tipo: 'porcentaje', valor: 15 } });
  });

  it.each<Kind>(['reserva', 'cotizacion', 'directo'])('aplica sugerencia solo por clic en %s; permite editarla y conserva monto al cambiar fechas', async (kind) => {
    await open(kind);
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar sugerencia' }));
    expect(screen.getByLabelText('Valor del descuento')).toHaveValue(10);
    expect(total(kind)).toHaveTextContent('$107.100');
    fireEvent.change(screen.getByLabelText('Tipo de descuento'), { target: { value: 'monto' } });
    fireEvent.change(screen.getByLabelText('Valor del descuento'), { target: { value: '5000' } });
    fireEvent.change(screen.getByLabelText('Fecha y hora de devolución'), { target: { value: '2026-12-13T09:00' } });
    expect(screen.getByLabelText('Valor del descuento')).toHaveValue('5.000');
    expect(screen.getByText('Sugerido: 20%')).toBeInTheDocument();
    expect(total(kind)).toHaveTextContent('$172.550');
    fireEvent.click(screen.getByRole('button', { name: submitLabel(kind) }));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    expect(sentInput()).toMatchObject({ descuento: { tipo: 'monto', valor: 5000 } });
  });

  it.each<Kind>(['reserva', 'cotizacion', 'directo'])('limpia descuento al cambiar vehículo o tarifa en %s, sin aplicar la nueva sugerencia', async (kind) => {
    const { client } = await open(kind);
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar sugerencia' }));
    select(kind, second);
    expect(screen.getByLabelText('Valor del descuento')).toHaveValue(0);
    fireEvent.change(screen.getByLabelText('Valor del descuento'), { target: { value: '7' } });
    const refreshed = { ...second, tarifa: { ...second.tarifa!, precioDiario: 60000 } };
    act(() => client.setQueriesData({ queryKey: ['rent-a-car', 'vehicles'] }, [vehicle, refreshed]));
    await waitFor(() => expect(screen.getByLabelText('Valor del descuento')).toHaveValue(0));
    expect(total(kind)).toHaveTextContent('$142.800');
  });

  it.each<Kind>(['reserva', 'cotizacion', 'directo'])('bloquea un monto mayor que la renta en %s sin reducirlo silenciosamente', async (kind) => {
    await open(kind);
    fireEvent.change(screen.getByLabelText('Tipo de descuento'), { target: { value: 'monto' } });
    fireEvent.change(screen.getByLabelText('Valor del descuento'), { target: { value: '100001' } });
    expect(screen.getByText('El descuento no puede superar el subtotal del arriendo')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: submitLabel(kind) })).toBeDisabled();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('muestra el descuento editable en cotización de página completa sin autoaplicar', async () => {
    await open('cotizacion', 'page');
    expect(screen.getByLabelText('Valor del descuento')).toHaveValue(0);
    fireEvent.change(screen.getByLabelText('Valor del descuento'), { target: { value: '5' } });
    expect(screen.getByRole('region', { name: 'Presupuesto' })).toHaveTextContent('$113.050');
  });

  it('preserva el descuento real guardado y lo reenvía al editar fechas de una cotización', async () => {
    const saved = quotation();
    saved.input.descuento = { tipo: 'porcentaje', valor: 12 };
    saved.detalle.descuento = { tipo: 'porcentaje', valor: 12, monto: 9600 };
    mount(<RentalQuotationForm vehicles={[vehicle]} quote={saved} onClose={vi.fn()} />);
    expect(await screen.findByLabelText('Valor del descuento')).toHaveValue(12);
    fireEvent.change(screen.getByLabelText('Fecha y hora de devolución'), { target: { value: '2026-12-13T09:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.put).mock.calls[0][1]).toMatchObject({ input: { descuento: { tipo: 'porcentaje', valor: 12 } } });
  });

  it('el presupuesto guardado muestra el descuento sin restarlo dos veces del total', () => {
    const saved = quotation().detalle;
    saved.descuento = { tipo: 'monto', valor: 10000, monto: 10000 };
    saved.total = 80000;
    mount(<RentalQuotationBudget detail={saved} />);
    const budget = screen.getByRole('region', { name: 'Presupuesto' });
    expect(within(budget).getByText('Descuento del arriendo')).toBeInTheDocument();
    expect(within(budget).getByText('−$10.000')).toBeInTheDocument();
    expect(within(budget).getByText('$95.200')).toBeInTheDocument();
  });
});
