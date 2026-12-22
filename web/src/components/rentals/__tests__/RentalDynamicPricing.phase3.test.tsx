import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { AxiosError } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { mount, record, response, signIn, vehicle } from './phase3-fixtures';
import { rentalConfigurationKeys } from '../../../hooks/useRentalConfiguration';
import { api } from '../../../lib/api';
import RentalTariffDialog from '../RentalTariffDialog';
import ReservationForm from '../ReservationForm';

vi.mock('../../../lib/api', () => ({ api: { get: vi.fn(), put: vi.fn(), post: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn() }));

function fillReservation() {
  const plate = screen.getByRole('combobox', { name: 'Patente' });
  fireEvent.focus(plate); fireEvent.change(plate, { target: { value: 'RACQ01' } }); fireEvent.blur(plate);
  fireEvent.change(screen.getByLabelText('Nombre completo'), { target: { value: 'Cliente' } });
  fireEvent.change(screen.getByLabelText('Correo'), { target: { value: 'cliente@example.com' } });
  fireEvent.change(screen.getByLabelText('Fecha y hora de retiro'), { target: { value: '2026-12-10T09:00' } });
  fireEvent.change(screen.getByLabelText('Fecha y hora de devolución'), { target: { value: '2026-12-12T09:00' } });
}

describe('Rent a Car · precios dinámicos fase 3', () => {
  beforeEach(() => {
    vi.resetAllMocks(); signIn();
    vi.mocked(api.get).mockResolvedValue(response(record()));
    vi.mocked(api.post).mockResolvedValue(response({ id: 14 }));
    vi.mocked(api.put).mockResolvedValue(response(vehicle.tarifa));
  });

  it('permite actualizar la configuración tras un conflicto sin perder cliente, extras ni precio editado', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(new AxiosError('Conflicto', '409', undefined, undefined, {
      ...response({ error: { code: 'RENTAL_CONFIGURATION_CHANGED', message: 'Cambió la configuración' } }), status: 409,
    }));
    mount(<ReservationForm vehicles={[vehicle]} onClose={vi.fn()} />);
    fillReservation();
    fireEvent.click(await screen.findByRole('checkbox', { name: /Silla infantil/ }));
    fireEvent.change(screen.getByLabelText('Precio por 24 horas'), { target: { value: '47000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar reserva' }));
    const refresh = await screen.findByRole('button', { name: 'Actualizar servicios y total' });
    expect(screen.getByRole('button', { name: 'Guardar reserva' })).toBeDisabled();
    const latest = record(); latest.revision = 8;
    vi.mocked(api.get).mockResolvedValue(response(latest));
    fireEvent.click(refresh);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar reserva' })).toBeEnabled());
    expect(screen.getByLabelText('Nombre completo')).toHaveValue('Cliente');
    expect(screen.getByLabelText('Precio por 24 horas')).toHaveValue('47.000');
    expect(screen.getByRole('checkbox', { name: /Silla infantil/ })).toBeChecked();
    expect(api.post).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar reserva' }));
    await waitFor(() => expect(api.post).toHaveBeenLastCalledWith('/rent-a-car/reservations', expect.objectContaining({ configurationRevision: 8, precioDiario: 47000 })));
  });

  it('bloquea el guardado ante fallo de configuración, conserva campos y reintenta con revisión', async () => {
    vi.mocked(api.get).mockRejectedValueOnce(new Error('offline'));
    mount(<ReservationForm vehicles={[vehicle]} onClose={vi.fn()} />);
    fillReservation();
    const retry = await screen.findByRole('button', { name: 'Reintentar configuración' });
    expect(screen.getByRole('button', { name: 'Guardar reserva' })).toBeDisabled();
    fireEvent.submit(screen.getByRole('button', { name: 'Guardar reserva' }).closest('form')!);
    expect(api.post).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Nombre completo')).toHaveValue('Cliente');
    fireEvent.click(retry);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar reserva' })).toBeEnabled());
    expect(screen.getByLabelText('Correo')).toHaveValue('cliente@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar reserva' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/rent-a-car/reservations', expect.objectContaining({ configurationRevision: 7 })));
  });

  it('usa defaults durante carga pero espera revisión antes de enviar una reserva nueva', async () => {
    let finish!: (value: ReturnType<typeof response>) => void;
    vi.mocked(api.get).mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    mount(<ReservationForm vehicles={[vehicle]} onClose={vi.fn()} />); fillReservation();
    expect(screen.getByText('Cargando configuración…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar reserva' })).toBeDisabled();
    fireEvent.submit(screen.getByRole('button', { name: 'Guardar reserva' }).closest('form')!);
    expect(api.post).not.toHaveBeenCalled();
    await act(async () => { finish(response(record())); });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar reserva' })).toBeEnabled());
  });

  it('calcula extra diario × cantidad con override de vehículo y ambos cargos automáticos por lugar', async () => {
    mount(<ReservationForm vehicles={[vehicle]} onClose={vi.fn()} />);
    fillReservation(); await screen.findByRole('checkbox', { name: /Silla infantil/ });
    expect(screen.queryByRole('checkbox', { name: /Retirado/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Sucursal cerrada/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /Silla infantil/ }));
    fireEvent.change(screen.getByLabelText('Cantidad de Silla infantil'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Lugar de retiro'), { target: { value: 'aeropuerto' } });
    fireEvent.change(screen.getByLabelText('Lugar de devolución'), { target: { value: 'aeropuerto' } });
    // Neto 143.000: arriendo + sillas + entrega/devolución. IVA 27.170.
    expect(screen.getByText('$170.170')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Entrega fuera de central/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Entrega fuera de central/ })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: /Devolución fuera de central/ })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar reserva' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/rent-a-car/reservations', expect.objectContaining({
      configurationRevision: 7, precioDiario: 50000, cargos: ['entrega', 'devolucion'],
      extras: [{ conceptoId: 'concepto-silla', cantidad: 2 }], lugarRetiroId: 'aeropuerto', lugarDevolucionId: 'aeropuerto',
      lugarRetiro: 'Aeropuerto', lugarDevolucion: 'Aeropuerto',
    })));
  });

  it('calcula el horario de una reserva desde las fechas y la configuración del lugar', async () => {
    const config = record();
    config.configuration.horario = { dias: { jueves: { desde: '10:00', hasta: '18:00' } }, feriados: ['2026-12-12'] };
    const airport = config.configuration.lugares.find((place) => place.id === 'aeropuerto')!;
    airport.entregaFueraHorario = 17000;
    airport.devolucionFeriado = 21000;
    vi.mocked(api.get).mockResolvedValue(response(config));
    mount(<ReservationForm vehicles={[vehicle]} onClose={vi.fn()} />);
    fillReservation();
    await screen.findByRole('option', { name: /Aeropuerto.*17.000/ });
    fireEvent.change(screen.getByLabelText('Lugar de retiro'), { target: { value: 'aeropuerto' } });
    fireEvent.change(screen.getByLabelText('Lugar de devolución'), { target: { value: 'aeropuerto' } });
    expect(screen.getByText('Fuera de horario')).toBeInTheDocument();
    expect(screen.getByText('Feriado')).toBeInTheDocument();
    expect(screen.getByText('$164.220')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar reserva' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/rent-a-car/reservations',
      expect.objectContaining({ horarioRetiro: 'fueraHorario', horarioDevolucion: 'feriado' })));
  });

  it('cobra la entrega especial en vez de la entrega normal incluida y actualiza el total con IVA', async () => {
    const config = record();
    config.configuration.horario = { dias: { jueves: { desde: '09:00', hasta: '18:00' } }, feriados: [] };
    config.configuration.lugares[1].entregaFueraHorario = 17000;
    vi.mocked(api.get).mockResolvedValue(response(config));
    const entry = { ...vehicle, tarifa: { ...vehicle.tarifa!, incluidos: ['entrega'] } };
    mount(<ReservationForm vehicles={[entry]} onClose={vi.fn()} />);
    fillReservation();
    await screen.findByRole('option', { name: 'Aeropuerto · Incluido' });
    fireEvent.change(screen.getByLabelText('Lugar de retiro'), { target: { value: 'aeropuerto' } });
    expect(screen.getByLabelText('Cargo de retiro')).toHaveTextContent('Horario normal · $0 · Incluido');
    expect(screen.getByRole('checkbox', { name: /Entrega fuera de central.*\$0.*Incluido/ })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Hora de retiro'), { target: { value: '18' } });
    expect(screen.getByLabelText('Lugar de retiro')).toHaveDisplayValue('Aeropuerto · $17.000');
    expect(screen.getByLabelText('Cargo de retiro')).toHaveTextContent('Fuera de horario · $17.000');
    expect(screen.getByRole('checkbox', { name: /Entrega fuera de central.*17.000.*Por lugar/ })).toBeChecked();
    expect(screen.getByText('$139.230')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Lugar de retiro'), { target: { value: '' } });
    expect(screen.getByLabelText('Dirección de retiro')).toHaveValue('');
    expect(screen.getByText('$119.000')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Dirección de retiro'), { target: { value: '  AEROPUERTO  ' } });
    expect(screen.getByText('$139.230')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar reserva' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/rent-a-car/reservations',
      expect.objectContaining({ horarioRetiro: 'fueraHorario', lugarRetiroId: 'aeropuerto', cargos: ['entrega'] })));
  });

  it('permite cobrar entrega y devolución fuera de horario si el horario semanal no está definido', async () => {
    const config = record();
    const airport = config.configuration.lugares.find(({ id }) => id === 'aeropuerto')!;
    airport.entregaFueraHorario = 17000;
    airport.devolucionFueraHorario = 21000;
    vi.mocked(api.get).mockResolvedValue(response(config));
    mount(<ReservationForm vehicles={[vehicle]} onClose={vi.fn()} />);
    fillReservation();
    await screen.findByRole('option', { name: /Aeropuerto.*12.000/ });
    fireEvent.change(screen.getByLabelText('Lugar de retiro'), { target: { value: 'aeropuerto' } });
    fireEvent.change(screen.getByLabelText('Lugar de devolución'), { target: { value: 'aeropuerto' } });
    fireEvent.change(screen.getByLabelText('Horario de retiro'), { target: { value: 'fueraHorario' } });
    fireEvent.change(screen.getByLabelText('Horario de devolución'), { target: { value: 'fueraHorario' } });
    expect(screen.getByText('$164.220')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar reserva' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/rent-a-car/reservations',
      expect.objectContaining({ horarioRetiro: 'fueraHorario', horarioDevolucion: 'fueraHorario' })));
  });

  it('selecciona un cliente de Rent a Car por correo sin vincularlo a un ID del directorio general', async () => {
    const email = 'reserva_cliente@example.com';
    vi.mocked(api.get).mockImplementation(async (url) => response(url === '/rent-a-car/clients' ? [{
      id: 23, origen: 'rent_a_car', nombre: 'Cliente del arriendo', rut: '12.345.678-5', email, telefono: '+56 9 1111 2222',
    }] : record()));
    mount(<ReservationForm vehicles={[vehicle]} onClose={vi.fn()} />);
    fillReservation();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar cliente' }), { target: { value: email } });
    fireEvent.click(await screen.findByRole('button', { name: /Cliente del arriendo/ }));
    expect(api.get).toHaveBeenCalledWith('/rent-a-car/clients',
      expect.objectContaining({ params: { q: email, incluir: 'rent_a_car' } }));
    expect(screen.getByLabelText('Nombre completo')).toHaveValue('Cliente del arriendo');
    expect(screen.getByLabelText('Correo')).toHaveValue(email);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar reserva' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/rent-a-car/reservations',
      expect.objectContaining({ clientId: null, nombre: 'Cliente del arriendo', email })));
  });

  it('limpia entrega al cambiar de lugar y conserva dirección libre con cargo legado fijo', async () => {
    mount(<ReservationForm vehicles={[vehicle]} onClose={vi.fn()} />);
    fillReservation(); await screen.findByRole('checkbox', { name: /Silla infantil/ });
    fireEvent.change(screen.getByLabelText('Lugar de retiro'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /Entrega fuera de central/ }));
    expect(screen.getByText('$128.520')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Lugar de retiro'), { target: { value: 'aeropuerto' } });
    expect(screen.getByText('$133.280')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Lugar de retiro'), { target: { value: 'central' } });
    expect(screen.getByRole('checkbox', { name: /Entrega fuera de central/ })).not.toBeChecked();
    expect(screen.getByText('$119.000')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Lugar de retiro'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Dirección de retiro'), { target: { value: 'Av. de prueba 123' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /Entrega fuera de central/ }));
    expect(screen.getByText('$128.520')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar reserva' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.post).mock.calls[0][1]).toMatchObject({ lugarRetiro: 'Av. de prueba 123', cargos: ['entrega'], extras: [], configurationRevision: 7 });
    expect(vi.mocked(api.post).mock.calls[0][1]).not.toHaveProperty('lugarRetiroId');
  });

  it('no elimina silenciosamente un extra desactivado después de seleccionarlo', async () => {
    const { client } = mount(<ReservationForm vehicles={[vehicle]} onClose={vi.fn()} />);
    fillReservation(); await screen.findByRole('checkbox', { name: /Silla infantil/ });
    fireEvent.click(screen.getByRole('checkbox', { name: /Silla infantil/ }));
    const changed = record(); changed.configuration.conceptos.find((concept) => concept.id === 'concepto-silla')!.activo = false;
    act(() => { client.setQueryData(rentalConfigurationKeys.configuration, changed); });
    expect(await screen.findByText(/Cambió un cargo seleccionado/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar reserva' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Quitar extra no disponible: concepto-silla' }));
    expect(screen.getByRole('button', { name: 'Guardar reserva' })).toBeEnabled();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('tarifa muestra cuatro campos heredados únicos y conserva overrides inactivos/desconocidos al quitar uno dinámico', async () => {
    const editedVehicle = { ...vehicle, tarifa: { ...vehicle.tarifa!, conceptos: { 'concepto-silla': 4000, 'concepto-retirado': 6500, desconocido: 9800, seguro: 2500 } } };
    mount(<RentalTariffDialog vehicle={editedVehicle} onClose={vi.fn()} />);
    expect(await screen.findByLabelText('Protección', { exact: true })).toHaveValue('2.500');
    expect(screen.getAllByLabelText('Protección', { exact: true })).toHaveLength(1);
    expect(screen.queryByLabelText(/Protección ·/)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Extra', { exact: true })).toBeInTheDocument();
    expect(screen.getByLabelText('Entrega fuera de central', { exact: true })).toBeInTheDocument();
    expect(screen.getByLabelText('Devolución fuera de central', { exact: true })).toBeInTheDocument();
    expect(screen.queryByLabelText(/Retirado/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Arriendo por 24 horas'), { target: { value: '47000' } });
    fireEvent.change(screen.getByLabelText('Protección', { exact: true }), { target: { value: '3500' } });
    fireEvent.change(screen.getByLabelText('Silla infantil · Diario'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar tarifa' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/rent-a-car/tariffs/8', expect.objectContaining({
      precioDiario: 47000, seguro: 1000, extra: 0, entrega: 8000, devolucion: 6000,
      conceptos: { 'concepto-retirado': 6500, desconocido: 9800, seguro: 3500 },
    })));
    expect((vi.mocked(api.put).mock.calls[0][1] as { conceptos: Record<string, number> }).conceptos).not.toHaveProperty('concepto-silla');
  });

  it('tarifa acepta override dinámico cero y usa precio global cuando está vacío', async () => {
    mount(<RentalTariffDialog vehicle={vehicle} onClose={vi.fn()} />);
    expect(await screen.findByLabelText('Silla infantil · Diario')).toHaveAttribute('placeholder', 'Predeterminado: 3000');
    fireEvent.change(screen.getByLabelText('Silla infantil · Diario'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar tarifa' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/rent-a-car/tariffs/8', expect.objectContaining({ conceptos: { 'concepto-silla': 0 } })));
  });

  it('permite clasificar el tamaño sin alterar los precios de la tarifa', async () => {
    mount(<RentalTariffDialog vehicle={vehicle} onClose={vi.fn()} />);
    await screen.findByLabelText('Silla infantil · Diario');
    fireEvent.change(screen.getByLabelText('Tamaño'), { target: { value: 'L' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar tarifa' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/rent-a-car/tariffs/8', expect.objectContaining({
      tamano: 'L', precioDiario: 50000, entrega: 8000, seguro: 1000, conceptos: { 'concepto-silla': 4000 },
    })));
  });

  it('tarifa permite retirar un override legado sin cambiar su tarifa base y ofrece reintento de conceptos', async () => {
    vi.mocked(api.get).mockRejectedValueOnce(new Error('offline'));
    mount(<RentalTariffDialog vehicle={{ ...vehicle, tarifa: { ...vehicle.tarifa!, conceptos: { seguro: 2500, desconocido: 9500 } } }} onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar configuración' }));
    fireEvent.change(await screen.findByLabelText('Protección', { exact: true }), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar tarifa' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/rent-a-car/tariffs/8', expect.objectContaining({ seguro: 1000, conceptos: { desconocido: 9500 } })));
  });
});
