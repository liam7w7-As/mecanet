import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createDefaultRentalConfiguration } from '@unithor/shared';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';

import RentalContractDialog from '../../../components/rentals/RentalContractDialog';
import RentalReturnDialog from '../../../components/rentals/RentalReturnDialog';
import { api } from '../../../lib/api';
import { useAuthStore } from '../../../stores/auth.store';
import RentACarPage from '../RentACarPage';

import type { RentalCalendar, RentalContractDetail, RentalReservation, RentalVehicle } from '@unithor/shared';
import type { AxiosResponse } from 'axios';

vi.mock('../../../lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn() },
  getCookie: vi.fn(),
  setSessionExpiredHandler: vi.fn(),
}));

const vehicle: RentalVehicle = {
  id: 8, patente: 'RACQ-01', marca: 'Toyota', modelo: 'Hilux', sucursal: null,
  tarifa: { tipoVehiculo: 'Pickup', precioDiario: 50000, entrega: 8000, seguro: 0, extra: 0, devolucion: 0 },
};
const date = '2026-12-03T12:00:00.000Z';
const reservation: RentalReservation = {
  id: 14, codigo: 'RAC-26-14', fleetVehicleId: 8, estado: 'activo', retiroAt: date,
  devolucionAt: '2026-12-04T12:00:00.000Z', devueltoAt: null, cierreDevolucion: null, entregadoAt: null,
  deposito: null, depositoConfirmadoAt: date, depositoRechazado: null, createdAt: date,
  detalle: {
    nombre: 'Cliente de prueba', email: 'cliente@example.com', rut: '', telefono: '',
    patente: 'RACQ-01', vehiculo: 'Toyota Hilux', tipoVehiculo: 'Pickup',
    precioDiario: 50000, dias: 1, total: 50000, cargos: {}, lugarRetiro: 'Central', lugarDevolucion: 'Central', notas: '',
  },
};

afterEach(() => {
  vi.resetAllMocks();
  act(() => { useAuthStore.setState({ user: null }); });
});

it('conserva los cambios del contrato al capturar un adjunto y guarda antes de imprimir', async () => {
  useAuthStore.setState({ user: { id: 1, nombre: 'Administración', role: 'admin', email: 'admin@example.com' } });
  const detail: RentalContractDetail = {
    reserva: reservation,
    campos: {
      nombre: 'Cliente de prueba', rut: '', email: 'cliente@example.com', telefono: '', domicilio: '',
      conductor: { nombre: 'Cliente de prueba', licencia: '', clase: '', vencimiento: '' }, conductoresAdicionales: [],
      kilometrajeSalida: null, combustibleSalida: '', montoGarantia: null, ultimosCuatro: '',
      autorizacion: '', notas: '', condiciones: '',
    },
    documentos: [], revision: 0, updatedAt: null, maxFileSizeMb: 8,
  };
  vi.mocked(api.get).mockResolvedValue({ data: detail });
  vi.mocked(api.put)
    .mockResolvedValueOnce({ data: { tipo: 'ci_frente', mimeType: 'image/jpeg', revision: 1, sizeBytes: 10, updatedAt: date } })
    .mockResolvedValueOnce({ data: { campos: { ...detail.campos, domicilio: 'Av. de prueba' }, revision: 1, updatedAt: date } });
  const printTab = { closed: false, location: { href: '' }, opener: window };
  const open = vi.spyOn(window, 'open').mockReturnValue(printTab as unknown as Window);
  try {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <RentalContractDialog id={14} tab="contrato" canEdit onClose={vi.fn()} />
      </QueryClientProvider>,
    );
    expect(await screen.findByLabelText('Nombre', { exact: true })).toHaveValue('Cliente de prueba');
    fireEvent.change(screen.getByLabelText('Domicilio'), { target: { value: 'Av. de prueba' } });
    fireEvent.click(screen.getByRole('button', { name: 'Documentos' }));
    const camera = screen.getByLabelText('Cámara · Cédula de identidad · Frente');
    expect(camera).toHaveAttribute('capture', 'environment');
    fireEvent.change(camera, { target: { files: [new File(['imagen'], 'ci.jpg', { type: 'image/jpeg' })] } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Adjuntar' })); });
    expect(await screen.findByRole('link', { name: 'Ver Cédula de identidad · Frente' })).toHaveAttribute(
      'href', '/api/rent-a-car/reservations/14/documents/ci_frente',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Contrato' }));
    expect(screen.getByLabelText('Domicilio')).toHaveValue('Av. de prueba');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Guardar e imprimir' })); });
    expect(api.put).toHaveBeenLastCalledWith('/rent-a-car/reservations/14/contract', expect.objectContaining({
      revision: 0, campos: expect.objectContaining({ domicilio: 'Av. de prueba' }),
      arriendo: expect.objectContaining({ retiroAt: '2026-12-03T12:30:00.000Z', devolucionAt: '2026-12-04T12:30:00.000Z' }),
    }));
    expect(printTab.location.href).toBe('/api/rent-a-car/reservations/14/contract/pdf');
  } finally {
    open.mockRestore();
  }
});

it('actualiza el recargo al cambiar la hora y conserva el total del cierre devuelto por la API', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-04T17:00:00.000Z'));
  const returnedAt = '2026-12-04T14:00:00.000Z';
  const delivered: RentalReservation = { ...reservation, entregadoAt: date };
  const returned: RentalReservation = {
    ...delivered, estado: 'devuelto', devueltoAt: returnedAt,
    cierreDevolucion: {
      atrasoMs: 7200_000, horasCobradas: 12, recargo: 25000, tarifaDiaria: 50000,
      notas: 'Vehículo recibido', registradoPor: 1, registradoAt: '2026-12-04T17:00:00.000Z',
    },
  };
  vi.mocked(api.post).mockResolvedValue({ data: returned });
  try {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RentalReturnDialog booking={delivered} onClose={vi.fn()} />
      </QueryClientProvider>,
    );
    const dateField = screen.getByLabelText('Fecha de devolución real');
    const hour = screen.getByLabelText('Hora de devolución real');
    const minute = screen.getByLabelText('Minutos de devolución real');
    expect(dateField).toHaveAttribute('min', '2026-12-03');
    expect(dateField).toHaveAttribute('max', '2026-12-04');
    expect(hour).toHaveValue('14');
    fireEvent.change(minute, { target: { value: '01' } });
    expect(screen.getByRole('alert')).toHaveTextContent('no puede estar en el futuro');
    expect(screen.getByRole('button', { name: 'Confirmar devolución' })).toBeDisabled();
    fireEvent.change(minute, { target: { value: '00' } });
    fireEvent.change(hour, { target: { value: '10' } });
    const quote = within(screen.getByLabelText('Cálculo de devolución'));
    expect(quote.getByText('$0')).toBeInTheDocument();
    fireEvent.change(hour, { target: { value: '11' } });
    expect(screen.getByText('$25.000')).toBeInTheDocument();
    fireEvent.change(hour, { target: { value: '12' } });
    fireEvent.change(minute, { target: { value: '01' } });
    expect(screen.getByText('Recargo por atraso · 24 h')).toBeInTheDocument();
    expect(screen.getByText('$100.000')).toBeInTheDocument();
    fireEvent.change(hour, { target: { value: '11' } });
    fireEvent.change(minute, { target: { value: '00' } });
    fireEvent.change(screen.getByLabelText('Observaciones'), { target: { value: 'Vehículo recibido' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Confirmar devolución' })); });
    expect(api.post).toHaveBeenCalledWith('/rent-a-car/reservations/14/actions/devolver', {
      devueltoAt: returnedAt, notas: 'Vehículo recibido',
    });
    expect(await screen.findByRole('dialog', { name: 'Cierre de devolución' })).toBeInTheDocument();
    expect(screen.getByText(/Recibido el/)).toHaveTextContent('04-12-26, 11:00');
    expect(screen.getByText('$75.000')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Imprimir devolución' })).toBeInTheDocument();
  } finally { vi.useRealTimers(); }
});

it('abre Reservas, completa tipo, modelo y tarifa por patente y guarda el precio editado', async () => {
  useAuthStore.setState({
    user: { id: 1, nombre: 'Administración', role: 'admin', email: 'admin@example.com' },
  });
  vi.mocked(api.get).mockImplementation(async (path: string) => ({
    data: path === '/rent-a-car/configuration'
      ? { revision: 1, configuration: createDefaultRentalConfiguration(), updatedAt: '2026-12-07T12:00:00.000Z', updatedBy: null }
      : path.endsWith('/vehicles') ? [vehicle] : { items: [], total: 0, page: 1, pageSize: 20 },
  }) as AxiosResponse);
  vi.mocked(api.post).mockResolvedValue({ data: { id: 14 } });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><RentACarPage /></MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByText('Aún no hay reservas')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Nueva reserva' }));
  const form = within(await screen.findByRole('dialog', { name: 'Nueva reserva' }));
  const plate = form.getByRole('combobox', { name: 'Patente' });
  fireEvent.focus(plate);
  fireEvent.change(plate, { target: { value: 'RACQ01' } });
  fireEvent.blur(plate);
  expect(form.getByLabelText('Tipo de vehículo')).toHaveValue('Pickup');
  expect(form.getByLabelText('Modelo')).toHaveValue('Toyota Hilux');
  expect(form.getByLabelText('Precio por 24 horas')).toHaveValue('50.000');
  fireEvent.change(form.getByLabelText('Precio por 24 horas'), { target: { value: '47000' } });
  fireEvent.change(form.getByLabelText('Nombre completo'), { target: { value: 'Cliente de prueba' } });
  fireEvent.change(form.getByLabelText('Correo'), { target: { value: 'cliente@example.com' } });
  await waitFor(() => expect(form.getByRole('button', { name: 'Guardar reserva' })).toBeEnabled());
  await act(async () => { fireEvent.click(form.getByRole('button', { name: 'Guardar reserva' })); });
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/rent-a-car/reservations',
    expect.objectContaining({ fleetVehicleId: 8, precioDiario: 47000, email: 'cliente@example.com', configurationRevision: 1 }),
  ));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Nueva reserva' })).not.toBeInTheDocument());
});

it('permite informar el depósito con foto y conserva el formulario al enviarla', async () => {
  useAuthStore.setState({ user: { id: 1, nombre: 'Administración', role: 'admin', email: 'admin@example.com' } });
  const booking = { ...reservation, estado: 'pendiente', depositoConfirmadoAt: null };
  vi.mocked(api.get).mockResolvedValue({ data: { items: [booking], total: 1, page: 1, pageSize: 20 } });
  vi.mocked(api.post).mockResolvedValue({ data: booking });
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL() { return 'blob:comprobante'; }
    static revokeObjectURL() { /* No-op in jsdom. */ }
  });
  try {
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={['/rent-a-car']}>
      <RentACarPage />
    </MemoryRouter></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('button', { name: /Informar depósito · RAC-26-14/ }));
    const dialog = within(screen.getByRole('dialog', { name: 'Informar depósito' }));
    expect(dialog.getByLabelText('Monto recibido')).toHaveValue('40.000');
    fireEvent.change(dialog.getByLabelText('Monto recibido'), { target: { value: '20000' } });
    fireEvent.change(dialog.getByLabelText('Banco de depósito'), { target: { value: 'BCI' } });
    fireEvent.change(dialog.getByLabelText('Número de transacción'), { target: { value: 'DEP-14' } });
    expect(dialog.getByLabelText('Tomar foto')).toHaveAttribute('capture', 'environment');
    const file = new File(['imagen'], 'deposito.png', { type: 'image/png' });
    fireEvent.change(dialog.getByLabelText('Elegir imagen'), { target: { files: [file] } });
    expect(await dialog.findByRole('img', { name: 'Vista previa del comprobante' })).toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: 'Enviar a Finanzas' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    const [path, body] = vi.mocked(api.post).mock.calls[0];
    expect(path).toBe('/rent-a-car/reservations/14/deposit');
    expect(Object.fromEntries(body as FormData)).toEqual({ monto: '20000', banco: 'BCI', referencia: 'DEP-14', file });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Informar depósito' })).not.toBeInTheDocument());
  } finally {
    vi.unstubAllGlobals();
  }
});

it('simula la tolerancia, los recargos y una reserva vencida sin modificar la reserva real', async () => {
  useAuthStore.setState({
    user: { id: 1, nombre: 'Administración', role: 'admin', email: 'admin@example.com' },
  });
  vi.mocked(api.get).mockResolvedValue({
    data: { items: [{ ...reservation, createdAt: '2026-12-03T11:00:00.000Z' }], total: 1, page: 1, pageSize: 20 },
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/rent-a-car']}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><RentACarPage /></MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Simular horarios · RAC-26-14' }));
  const modal = within(screen.getByRole('dialog', { name: 'Simular horarios' }));
  const row = within(screen.getByRole('row', { name: /RAC-26-14/ }));
  expect(row.getByText('Cliente de prueba')).toBeInTheDocument();
  expect(row.getByText('cliente@example.com')).toBeInTheDocument();
  expect(row.getByText('03-12-26, 08:00')).toBeInTheDocument();
  expect(row.getByText('04-12-26, 09:00')).toBeInTheDocument();
  expect(modal.getByText('Reloj simulado · Hora de Chile · 24 h')).toBeInTheDocument();
  expect(modal.getByText('03-12-26, 08:00')).toBeInTheDocument();
  const click = (name: string) => fireEvent.click(modal.getByRole('button', { name }));
  click('Simular confirmación de depósito');
  expect(modal.getByRole('button', { name: 'Simular entrega' })).toBeDisabled();
  click('Ir al retiro');
  click('Simular entrega');
  click('Ir a la devolución');
  click('+1 h');
  expect(modal.getByText('$0')).toBeInTheDocument();
  click('+30 min');
  expect(modal.getByText('Recargo por atraso · 12 h')).toBeInTheDocument();
  expect(modal.getByText('$75.000')).toBeInTheDocument();
  click('+3 h');
  expect(modal.getByText('04-12-26, 13:30')).toBeInTheDocument();
  expect(modal.getByText('Recargo por atraso · 24 h')).toBeInTheDocument();
  expect(modal.getByText('$100.000')).toBeInTheDocument();
  click('Simular devolución');
  expect(modal.getByText('Devuelto')).toBeInTheDocument();
  expect(modal.getByRole('button', { name: '+1 h' })).toBeDisabled();

  click('Reiniciar');
  click('Simular confirmación de depósito');
  click('Ir al retiro');
  click('+1 h');
  expect(modal.getByRole('button', { name: 'Simular entrega' })).toBeEnabled();
  click('+1 h');
  expect(modal.getByText('Vencido')).toBeInTheDocument();
  expect(modal.queryByRole('button', { name: 'Simular entrega' })).not.toBeInTheDocument();

  click('Cancelar');
  expect(screen.queryByRole('dialog', { name: 'Simular horarios' })).not.toBeInTheDocument();
  expect(within(screen.getByRole('row', { name: /RAC-26-14/ })).getByText('Activo')).toBeInTheDocument();
  expect(api.post).not.toHaveBeenCalled();
  expect(api.put).not.toHaveBeenCalled();
});

it.each([
  { role: 'finanzas', url: '/rent-a-car' },
  { role: 'vendedor', url: '/rent-a-car?simulacion=1' },
] as const)('oculta la simulación para $role en $url', async ({ role, url }) => {
  useAuthStore.setState({
    user: { id: 1, nombre: 'Cuenta de prueba', role, email: 'prueba@example.com',
      permissions: [{ modulo: 'rent_a_car', accion: 'read' }, { modulo: 'rent_a_car', accion: 'update' }] },
  });
  vi.mocked(api.get).mockResolvedValue({ data: { items: [reservation], total: 1, page: 1, pageSize: 20 } });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[url]}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><RentACarPage /></MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole('row', { name: /RAC-26-14/ });
  expect(screen.queryByRole('button', { name: /Simular horarios/ })).not.toBeInTheDocument();
});

it('navega por meses y abre el detalle de una reserva desde su barra', async () => {
  const response: RentalCalendar = {
    mes: '2026-12', dias: 31,
    vehiculos: [{ id: 8, patente: vehicle.patente, modelo: 'Toyota Hilux', disponibleEnFlota: true }],
    reservas: [{
      id: reservation.id, codigo: reservation.codigo, fleetVehicleId: 8, estado: 'activo', cliente: reservation.detalle.nombre,
      retiroAt: date, devolucionAt: reservation.devolucionAt, finOcupacionAt: reservation.devolucionAt,
      entregadoAt: null, devueltoAt: null, lugarRetiro: 'Central', lugarDevolucion: 'Aeropuerto', total: 50000, recargo: 0,
    }],
  };
  vi.mocked(api.get).mockResolvedValue({ data: response });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/rent-a-car?tab=calendario&mes=2026-12']}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><RentACarPage /></MemoryRouter>
    </QueryClientProvider>,
  );
  const bar = await screen.findByRole('button', { name: /RAC-26-14.*RACQ-01.*Cliente de prueba.*Confirmada/ });
  expect(parseFloat(bar.style.width)).toBeCloseTo(100 / 31);
  fireEvent.focus(bar);
  expect(screen.getByRole('tooltip')).toHaveTextContent('Cliente de prueba');
  expect(screen.getByRole('tooltip')).toHaveTextContent('03-12-26, 09:00 → 04-12-26, 09:00');
  fireEvent.click(bar);
  const modal = within(screen.getByRole('dialog', { name: 'Detalle del arriendo' }));
  expect(modal.getByText('Aeropuerto')).toBeInTheDocument();
  expect(modal.getByRole('link', { name: 'Ver PDF' })).toHaveAttribute('href', '/api/rent-a-car/reservations/14/pdf');
  fireEvent.click(modal.getByRole('button', { name: 'Cancelar' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Mostrar pendientes' }));
  expect(api.get).toHaveBeenLastCalledWith('/rent-a-car/calendar', expect.objectContaining({ params: { mes: '2026-12', pendientes: '1' } }));
  fireEvent.click(screen.getByRole('button', { name: 'Mes siguiente' }));
  await waitFor(() => expect(api.get).toHaveBeenLastCalledWith('/rent-a-car/calendar',
    expect.objectContaining({ params: { mes: '2027-01', pendientes: '1' } })));
});
