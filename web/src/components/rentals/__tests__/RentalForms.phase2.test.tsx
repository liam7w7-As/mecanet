import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { detail } from './phase5-fixtures';
import { configurationRecord, conflict, mount, quotation, quoteVehicle, response, signIn } from './rental-quotation-fixtures';
import { rentalConfigurationKeys } from '../../../hooks/useRentalConfiguration';
import { api } from '../../../lib/api';
import DirectRentalContractForm from '../DirectRentalContractForm';
import RentalQuotationForm from '../RentalQuotationForm';
import ReservationForm from '../ReservationForm';

import type { CreateDirectRentalContract, CreateRentalReservation, RentalVehicle } from '@unithor/shared';

vi.mock('../../../lib/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn() }));

const vehicle: RentalVehicle = {
  ...quoteVehicle, categoriaRentacar: 'pickup-24', categoriaRentacarNombre: 'PICKUP 2.4',
  tarifa: { ...quoteVehicle.tarifa!, tramos: [{ desdeDias: 3, hastaDias: null, precioDiario: 45000 }] },
};
function record() {
  const value = configurationRecord();
  value.configuration.seguros = [
    { id: 'cdw', nombre: 'Cobertura diaria', descripcion: 'Daños por colisión', activo: true, precio: 2000,
      cobro: 'diario', categorias: ['pickup-24'], preciosPorCategoria: { 'pickup-24': 3000 }, deducible: '10 UF' },
    { id: 'basico', nombre: 'Cobertura básica', descripcion: 'Responsabilidad civil', activo: true, precio: 9000, cobro: 'unico', categorias: [] },
    { id: 'sedan', nombre: 'Sólo sedán', descripcion: '', activo: true, precio: 1000, cobro: 'unico', categorias: ['sedan'] },
    { id: 'inactivo', nombre: 'Cobertura inactiva', descripcion: '', activo: false, precio: 1000, cobro: 'unico' },
  ];
  value.configuration.conceptos.push({ id: 'poliza-antigua', nombre: 'Póliza anterior', categoria: 'seguro', cobro: 'unico', precio: 1000, activo: true });
  return value;
}
type Kind = 'reserva' | 'cotizacion' | 'directo';
const submitName = (kind: Kind) => kind === 'reserva' ? 'Guardar reserva' : kind === 'cotizacion' ? 'Guardar cotización' : 'Guardar como borrador';
function open(kind: Kind, entry = vehicle, otherVehicles: RentalVehicle[] = []) {
  const vehicles = [entry, ...otherVehicles];
  return mount(kind === 'cotizacion' ? <RentalQuotationForm vehicles={vehicles} onClose={vi.fn()} />
    : kind === 'directo' ? <DirectRentalContractForm vehicles={vehicles} onClose={vi.fn()} onCreated={vi.fn()} />
      : <ReservationForm vehicles={vehicles} onClose={vi.fn()} />);
}
function selectVehicle(kind: Kind, entry = vehicle) {
  if (kind === 'cotizacion') fireEvent.click(screen.getByRole('button', { name: `Seleccionar ${entry.patente} · Toyota Hilux` }));
  else {
    const plate = screen.getByRole('combobox', { name: 'Patente' });
    fireEvent.focus(plate); fireEvent.change(plate, { target: { value: entry.patente } }); fireEvent.blur(plate);
  }
}
async function fill(kind: Kind) {
  selectVehicle(kind);
  fireEvent.change(screen.getByLabelText('Nombre completo'), { target: { value: 'Cliente seguro' } });
  fireEvent.change(screen.getByLabelText('Correo'), { target: { value: 'seguro@example.com' } });
  fireEvent.change(screen.getByLabelText('Fecha y hora de retiro'), { target: { value: '2026-12-10T09:00' } });
  fireEvent.change(screen.getByLabelText('Fecha y hora de devolución'), { target: { value: '2026-12-12T09:00' } });
  return screen.findByLabelText('Seguro', { exact: true });
}
function sentInput(index = 0): CreateRentalReservation {
  const body = vi.mocked(api.post).mock.calls[index][1] as CreateRentalReservation | CreateDirectRentalContract;
  return 'arriendo' in body ? body.arriendo : body;
}

describe('Rent a Car fase 2 · seguros y precios de los formularios', () => {
  beforeEach(() => {
    vi.resetAllMocks(); signIn();
    vi.mocked(api.get).mockImplementation(async (url) => response(url.endsWith('/vehicles') ? [vehicle] : record()));
    vi.mocked(api.post).mockImplementation(async (url) => response(url.endsWith('/contracts/direct') ? detail : quotation()));
    vi.mocked(api.put).mockResolvedValue(response(quotation()));
  });

  it.each<Kind>(['reserva', 'cotizacion', 'directo'])('selecciona un seguro obligatorio aplicable y envía sólo su ID en %s', async (kind) => {
    open(kind, { ...vehicle, tarifa: { ...vehicle.tarifa!, seguroObligatorio: true } });
    const insurance = await fill(kind);
    const submit = screen.getByRole('button', { name: submitName(kind) });
    expect(insurance).toHaveValue(''); expect(submit).toBeDisabled();
    expect(screen.queryByRole('checkbox', { name: /Seguro|Póliza anterior/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Sólo sedán|Cobertura inactiva/ })).not.toBeInTheDocument();
    expect(within(insurance).getByRole('option', { name: /Cobertura diaria/ })).toHaveTextContent('$3.000');
    fireEvent.change(insurance, { target: { value: 'cdw' } });
    expect(screen.getAllByText('Daños por colisión').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Deducible: 10 UF').length).toBeGreaterThan(0);
    const chair = screen.getByRole('checkbox', { name: /Silla infantil/ });
    expect(chair.closest('label')).toHaveTextContent(kind === 'cotizacion' ? '$4.000' : '$8.000');
    fireEvent.click(chair);
    expect(screen.getByText(kind === 'cotizacion' ? '$114.000' : '$135.660')).toBeInTheDocument();
    expect(submit).toBeEnabled(); fireEvent.click(submit);
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    expect(sentInput()).toMatchObject({ seguroId: 'cdw', precioDiario: 50000, cargos: [], extras: [{ conceptoId: 'silla', cantidad: 1 }] });
  });

  it.each<Kind>(['reserva', 'cotizacion'])('sugiere descuentos por duración, conserva la edición y permite restaurar tarifa diaria en %s', async (kind) => {
    const second = { ...vehicle, id: 9, patente: 'RACQ-02', tarifa: { ...vehicle.tarifa!, tramos: [{ desdeDias: 3, hastaDias: null, precioDiario: 42000 }] } };
    open(kind, vehicle, [second]); await fill(kind);
    const price = screen.getByLabelText('Precio por 24 horas');
    expect(price).toHaveValue('50.000');
    fireEvent.change(screen.getByLabelText('Fecha y hora de devolución'), { target: { value: '2026-12-13T09:00' } });
    expect(price).toHaveValue('50.000');
    expect(screen.getByText('Sugerido: $15.000')).toBeInTheDocument();
    fireEvent.change(price, { target: { value: '47000' } });
    fireEvent.change(screen.getByLabelText('Fecha y hora de devolución'), { target: { value: '2026-12-15T09:00' } });
    selectVehicle(kind, second); expect(price).toHaveValue('47.000');
    fireEvent.click(screen.getByRole('button', { name: 'Usar precio de tarifa' }));
    expect(price).toHaveValue('50.000');
    expect(screen.getByLabelText('Nombre completo')).toHaveValue('Cliente seguro');
  });

  it.each<Kind>(['reserva', 'cotizacion'])('mantiene checkbox y cargo legacy cuando el catálogo de seguros está vacío en %s', async (kind) => {
    vi.mocked(api.get).mockResolvedValue(response(configurationRecord()));
    open(kind); selectVehicle(kind);
    fireEvent.change(screen.getByLabelText('Nombre completo'), { target: { value: 'Cliente legacy' } });
    fireEvent.change(screen.getByLabelText('Correo'), { target: { value: 'legacy@example.com' } });
    fireEvent.change(screen.getByLabelText('Fecha y hora de retiro'), { target: { value: '2026-12-10T09:00' } });
    fireEvent.change(screen.getByLabelText('Fecha y hora de devolución'), { target: { value: '2026-12-12T09:00' } });
    fireEvent.click(await screen.findByRole('checkbox', { name: /Seguro/ }));
    expect(screen.queryByRole('combobox', { name: 'Seguro' })).not.toBeInTheDocument();
    expect(screen.getByText(kind === 'reserva' ? '$120.190' : '$101.000')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: submitName(kind) })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: submitName(kind) }));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    expect(sentInput()).toMatchObject({ cargos: ['seguro'] });
    expect(sentInput()).not.toHaveProperty('seguroId');
  });

  it.each<Kind>(['reserva', 'cotizacion'])('recalcula precio automático al actualizar explícitamente una tarifa cambiada en %s', async (kind) => {
    vi.mocked(api.post).mockRejectedValueOnce(conflict('RENTAL_TARIFF_CHANGED'));
    open(kind); await fill(kind);
    fireEvent.click(screen.getByRole('button', { name: submitName(kind) }));
    const refresh = await screen.findByRole('button', { name: 'Actualizar tarifa y presupuesto' });
    vi.mocked(api.get).mockResolvedValue(response([{ ...vehicle, tarifa: { ...vehicle.tarifa!, precioDiario: 61000 } }]));
    fireEvent.click(refresh);
    await waitFor(() => expect(screen.getByLabelText('Precio por 24 horas')).toHaveValue('61.000'));
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Correo')).toHaveValue('seguro@example.com');
  });

  it('incluye automáticamente la cobertura exacta gratis, sin repetir seguro legacy en un borrador guardado', async () => {
    const entry = { ...vehicle, tarifa: { ...vehicle.tarifa!, seguroIncluidoId: 'basico', seguroObligatorio: true } };
    const original = quotation();
    original.input.cargos = ['seguro']; original.input.extras = [{ conceptoId: 'poliza-antigua', cantidad: 1 }];
    mount(<RentalQuotationForm vehicles={[entry]} quote={original} onClose={vi.fn()} />);
    expect(await screen.findByLabelText('Seguro', { exact: true })).toHaveValue('basico');
    const budget = await screen.findByRole('region', { name: 'Total actual al guardar' });
    expect(within(budget).getAllByText('Cobertura básica')).toHaveLength(1);
    expect(within(budget).getByText('Incluido en la tarifa')).toBeInTheDocument();
    expect(within(budget).getByText('$0')).toBeInTheDocument();
    expect(within(budget).queryByText('Seguro')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.put).mock.calls[0][1]).toMatchObject({ input: { seguroId: null, cargos: [], extras: [], precioDiario: 40000 } });
    expect(original.input.cargos).toEqual(['seguro']);
  });

  it.each<Kind>(['reserva', 'cotizacion'])('conserva seguro desactivado y campos, bloquea hasta corregir en %s', async (kind) => {
    const { client } = open(kind); const insurance = await fill(kind);
    fireEvent.change(insurance, { target: { value: 'cdw' } });
    const next = record(); next.revision = 8; next.configuration.seguros[0].activo = false;
    act(() => { client.setQueryData(rentalConfigurationKeys.configuration, next); });
    await waitFor(() => expect(insurance).toHaveAttribute('aria-invalid', 'true'));
    expect(insurance).toHaveValue('cdw');
    expect(screen.getByRole('button', { name: submitName(kind) })).toBeDisabled();
    expect(screen.getByLabelText('Correo')).toHaveValue('seguro@example.com');
    fireEvent.change(insurance, { target: { value: 'basico' } });
    expect(screen.getByRole('button', { name: submitName(kind) })).toBeEnabled();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('respeta Flota ante una categoría de tarifa obsoleta y conserva la selección incompatible hasta corregirla', async () => {
    const second = { ...vehicle, id: 9, patente: 'RACQ-02', categoriaRentacar: 'sedan', categoriaRentacarNombre: 'SEDAN',
      tarifa: { ...vehicle.tarifa!, categoriaRentacar: 'pickup-24' } };
    open('cotizacion', vehicle, [second]); const insurance = await fill('cotizacion');
    fireEvent.change(insurance, { target: { value: 'cdw' } }); selectVehicle('cotizacion', second);
    expect(insurance).toHaveValue('cdw'); expect(insurance).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: 'Guardar cotización' })).toBeDisabled();
    expect(screen.queryByRole('option', { name: /^Cobertura diaria · \$/ })).not.toBeInTheDocument();
    fireEvent.change(insurance, { target: { value: 'sedan' } });
    expect(screen.getByRole('button', { name: 'Guardar cotización' })).toBeEnabled();
  });

  it.each<Kind>(['reserva', 'cotizacion'])('recarga explícitamente tarifa tras 409 sin perder seguro, precio manual ni UUID en %s', async (kind) => {
    vi.mocked(api.post).mockRejectedValueOnce(conflict('RENTAL_TARIFF_CHANGED'));
    open(kind); const insurance = await fill(kind);
    fireEvent.change(insurance, { target: { value: 'cdw' } });
    fireEvent.change(screen.getByLabelText('Precio por 24 horas'), { target: { value: '47000' } });
    fireEvent.click(screen.getByRole('button', { name: submitName(kind) }));
    const refresh = await screen.findByRole('button', { name: 'Actualizar tarifa y presupuesto' });
    vi.mocked(api.get).mockRejectedValueOnce(new Error('offline')); fireEvent.click(refresh);
    await screen.findByText('No se pudo actualizar la tarifa. Conservamos tus datos.');
    expect(screen.getByRole('button', { name: submitName(kind) })).toBeDisabled();
    const updated = { ...vehicle, tariffRevision: 'b'.repeat(64), tarifa: { ...vehicle.tarifa!, precioDiario: 60000 } };
    vi.mocked(api.get).mockResolvedValue(response([updated])); fireEvent.click(refresh);
    await waitFor(() => expect(screen.getByRole('button', { name: submitName(kind) })).toBeEnabled());
    expect(insurance).toHaveValue('cdw'); expect(screen.getByLabelText('Precio por 24 horas')).toHaveValue('47.000');
    expect(screen.getByLabelText('Nombre completo')).toHaveValue('Cliente seguro');
    expect(api.post).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: submitName(kind) }));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    expect(sentInput(1)).toMatchObject({ requestId: sentInput().requestId, seguroId: 'cdw', precioDiario: 47000 });
  });

  it('conserva precio guardado al editar y restaura solo la tarifa base sin aplicar descuentos', async () => {
    const original = quotation();
    mount(<RentalQuotationForm vehicles={[vehicle]} quote={original} onClose={vi.fn()} />);
    await screen.findByLabelText('Seguro', { exact: true });
    fireEvent.change(screen.getByLabelText('Fecha y hora de devolución'), { target: { value: '2026-12-15T09:00' } });
    expect(screen.getByLabelText('Precio por 24 horas')).toHaveValue('40.000');
    fireEvent.click(screen.getByRole('button', { name: 'Usar precio de tarifa' }));
    expect(screen.getByLabelText('Precio por 24 horas')).toHaveValue('50.000');
    expect(screen.getByLabelText('Valor del descuento')).toHaveValue(0);
    expect(original.input.precioDiario).toBe(40000);
  });
});
