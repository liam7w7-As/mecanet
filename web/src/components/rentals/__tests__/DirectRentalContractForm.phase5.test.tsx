import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { AxiosError } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { mount, record, response, vehicle } from './phase3-fixtures';
import { detail, fillDirectForm, signInDirect } from './phase5-fixtures';
import { api } from '../../../lib/api';
import { useToastStore } from '../../../stores/toast.store';
import DirectRentalContractForm from '../DirectRentalContractForm';
import ReservationForm from '../ReservationForm';

import type { CreateDirectRentalContract } from '@unithor/shared';
import type { AxiosResponse } from 'axios';

vi.mock('../../../lib/api', () => ({ api: { get: vi.fn(), put: vi.fn(), post: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn() }));

describe('Contrato directo · formulario', () => {
  beforeEach(() => {
    vi.resetAllMocks(); signInDirect(); useToastStore.getState().clear();
    vi.mocked(api.get).mockResolvedValue(response(record()));
    vi.mocked(api.post).mockResolvedValue(response(detail));
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:ci-preview') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  });

  it.each([
    ['2026-12-15T11:15:00Z', '2026-12-15', '2026-12-16'],
    ['2026-12-15T12:00:30Z', '2026-12-15', '2026-12-16'],
    ['2026-12-31T12:01:00Z', '2027-01-01', '2027-01-02'],
  ])('sin reserva propone las próximas 09:00 en Chile y devuelve a las 09:00 del día siguiente (%s)', async (now, start, end) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(now));
      mount(<DirectRentalContractForm vehicles={[vehicle]} onClose={vi.fn()} onCreated={vi.fn()} />);
      expect(await screen.findByLabelText('Fecha y hora de retiro')).toHaveValue(start + 'T09:00');
      expect(screen.getByLabelText('Fecha y hora de devolución')).toHaveValue(end + 'T09:00');
    } finally {
      vi.useRealTimers();
    }
  });

  it('ofrece las cuatro pestañas sin crear registros y prepara el acta con un solo guardado', async () => {
    const onCreated = vi.fn();
    vi.mocked(api.get).mockImplementation(async (url) => response(url.endsWith('/resources') ? { items: [] } : record()));
    mount(<DirectRentalContractForm vehicles={[vehicle]} onClose={vi.fn()} onCreated={onCreated} />);
    fillDirectForm();
    const nav = within(screen.getByRole('group', { name: 'Ficha del arriendo' }));
    expect(nav.getAllByRole('button').map((item) => item.textContent)).toEqual(['Contrato', 'Documentos', 'Entrega', 'Devolución']);
    fireEvent.click(nav.getByText('Documentos'));
    expect(await screen.findByText('Cédula de identidad · Frente')).toBeVisible();
    expect(screen.getByText('Licencia de conducir · Reverso')).toBeVisible();
    fireEvent.click(nav.getByText('Devolución'));
    expect(screen.getByText('Primero confirma el acta de entrega.')).toBeVisible();
    fireEvent.click(nav.getByText('Contrato'));
    expect(screen.getByLabelText('Nombre completo')).toHaveValue('Cliente directo');
    fireEvent.click(nav.getByText('Entrega'));
    expect(api.post).not.toHaveBeenCalled();
    const prepare = screen.getByRole('button', { name: 'Guardar y preparar entrega' });
    await waitFor(() => expect(prepare).toBeEnabled());
    fireEvent.click(prepare);
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(detail, undefined, 'entrega'));
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('lee las licencias en cada conductor, conserva fotos entre pestañas y sincroniza al quitar una', async () => {
    vi.mocked(api.get).mockImplementation(async (url) => response(url.endsWith('/identity/scanner')
      ? { configured: true, maxFileSizeMb: 8 } : url.endsWith('/resources') ? { items: [] } : record()));
    const licence = { documento: 'licencia', nombre: 'Ana', licencia: 'LIC-1', clase: 'B', vencimiento: '2031-03-12', advertencias: [] };
    vi.mocked(api.post).mockResolvedValueOnce(response(licence))
      .mockResolvedValueOnce(response({ ...licence, nombre: 'José', licencia: 'LIC-2' }));
    mount(<DirectRentalContractForm vehicles={[vehicle]} onClose={vi.fn()} onCreated={vi.fn()} />);
    const primary = within(screen.getByRole('region', { name: 'Licencia de conducir · Frente' }));
    expect(primary.getByText('Tomar foto')).toBeVisible();
    expect(primary.getByText('Elegir imagen')).toBeVisible();
    fireEvent.change(primary.getByLabelText(/Cámara/), { target: { files: [new File(['foto'], 'principal.jpg', { type: 'image/jpeg' })] } });
    await screen.findByDisplayValue('LIC-1');
    fireEvent.click(screen.getByRole('button', { name: 'Agregar conductor' }));
    fireEvent.change(screen.getByLabelText('Archivo · Licencia del conductor adicional 1'), {
      target: { files: [new File(['segunda'], 'adicional.jpg', { type: 'image/jpeg' })] },
    });
    await screen.findByDisplayValue('LIC-2');
    expect(screen.getAllByLabelText('Nombre del conductor').map((node) => (node as HTMLInputElement).value)).toEqual(['Ana', 'José']);
    expect(screen.getByLabelText('Nombre completo')).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: 'Documentos' }));
    expect(screen.getByText('principal.jpg')).toBeVisible();
    const extra = screen.getByText('adicional.jpg').closest('li')!;
    fireEvent.click(within(extra).getByText('Quitar selección'));
    fireEvent.click(screen.getByRole('button', { name: 'Contrato' }));
    expect(screen.getAllByRole('link', { name: /Ampliar/ })).toHaveLength(1);
    expect(screen.getByDisplayValue('LIC-2')).toBeVisible();
    expect(api.post).toHaveBeenCalledTimes(2);
  });

  it('cobra fuera de horario en Central aunque el lugar provenga del texto inicial y no de seleccionar una opción', async () => {
    const config = record();
    config.configuration.horario = { dias: { martes: { desde: '09:00', hasta: '18:00' }, miercoles: { desde: '09:00', hasta: '18:00' } }, feriados: [] };
    config.configuration.lugares[0].devolucionFueraHorario = 15000;
    vi.mocked(api.get).mockImplementation(async (url) => response(url.endsWith('/calendar') ? { reservas: [] } : config));
    mount(<DirectRentalContractForm vehicles={[vehicle]} onClose={vi.fn()} onCreated={vi.fn()} />);
    fillDirectForm();
    fireEvent.change(screen.getByLabelText('Fecha y hora de retiro'), { target: { value: '2026-12-15T10:15' } });
    fireEvent.change(screen.getByLabelText('Fecha y hora de devolución'), { target: { value: '2026-12-16T21:15' } });
    await screen.findByText('$129.710');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar como borrador' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/rent-a-car/contracts/direct', expect.objectContaining({
      arriendo: expect.objectContaining({ lugarRetiroId: 'central', lugarDevolucionId: 'central', horarioDevolucion: 'fueraHorario', cargos: ['devolucion'] }),
    })));
  });

  it('cobra solo la tarifa especial aunque la devolución normal esté incluida y revierte al cambiar la hora', async () => {
    const config = record();
    config.configuration.horario = { dias: { martes: { desde: '09:00', hasta: '18:00' }, miercoles: { desde: '09:00', hasta: '18:00' } }, feriados: [] };
    Object.assign(config.configuration.lugares[0], { devolucion: 10000, devolucionFueraHorario: 15000 });
    vi.mocked(api.get).mockImplementation(async (url) => response(url.endsWith('/calendar') ? { reservas: [] } : config));
    mount(<DirectRentalContractForm vehicles={[{ ...vehicle, tarifa: { ...vehicle.tarifa!, incluidos: ['devolucion'] } }]}
      onClose={vi.fn()} onCreated={vi.fn()} />);
    fillDirectForm();
    fireEvent.change(screen.getByLabelText('Fecha y hora de retiro'), { target: { value: '2026-12-15T10:15' } });
    fireEvent.change(screen.getByLabelText('Fecha y hora de devolución'), { target: { value: '2026-12-16T17:59' } });
    expect(await screen.findByLabelText('Cargo de devolución')).toHaveTextContent('Horario normal · $0 · Incluido');
    expect(screen.getByRole('option', { name: 'Central · Incluido' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Fecha y hora de devolución'), { target: { value: '2026-12-16T18:00' } });
    expect(screen.getByLabelText('Cargo de devolución')).toHaveTextContent('Fuera de horario · $15.000');
    expect(screen.getByRole('option', { name: 'Central · $15.000' })).toBeInTheDocument();
    expect(screen.getByText('$129.710')).toBeVisible();
    fireEvent.change(screen.getByLabelText('Hora de devolución'), { target: { value: '17' } });
    expect(screen.getByLabelText('Cargo de devolución')).toHaveTextContent('Horario normal · $0 · Incluido');
    expect(screen.getByText('$111.860')).toBeVisible();
  });

  it('crea con cédula y licencia, conductor, garantía y condiciones y conserva solo el archivo fallido', async () => {
    const person = { nombre: 'Cliente directo', rut: 'Documento 123', domicilio: 'Dirección de prueba', advertencias: [] };
    const licence = { ...person, documento: 'licencia', licencia: 'LIC-427', clase: 'B', vencimiento: '2033-02-05' };
    vi.mocked(api.get).mockImplementation(async (url) => response(url.endsWith('/identity/scanner')
      ? { configured: true, maxFileSizeMb: 8 } : url.endsWith('/calendar') ? { reservas: [] } : record()));
    vi.mocked(api.post).mockImplementation(async (url, data) => response(url.endsWith('/identity/scan')
      ? (data as FormData).get('tipo') === 'licencia' ? licence : { ...person, documento: 'ci' }
      : { ...detail, documentos: [] }));
    vi.mocked(api.put).mockImplementation(async (url) => {
      if (url.endsWith('/licencia_frente')) throw new Error('offline');
      return response({ tipo: 'ci_frente', revision: 1 });
    });
    const onCreated = vi.fn();
    mount(<DirectRentalContractForm vehicles={[{ ...vehicle, categoriaRentacar: 'sedan' }]} onClose={vi.fn()} onCreated={onCreated} />);
    fillDirectForm();
    fireEvent.change(screen.getByLabelText('Elegir documento de galería'), { target: { files: [new File(['ci'], 'ci.jpg', { type: 'image/jpeg' })] } });
    await waitFor(() => expect(screen.getByLabelText('Domicilio')).toHaveValue(person.domicilio));
    const file = new File(['lic'], 'lic.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByLabelText('Archivo · Licencia de conducir · Frente'), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByLabelText('N.º de licencia')).toHaveValue('LIC-427'));
    expect(screen.getByLabelText('Vencimiento')).toHaveValue('2033-02-05');
    fireEvent.change(screen.getByLabelText('Condiciones generales'), { target: { value: 'Texto acordado' } });
    fireEvent.change(screen.getByLabelText('Últimos cuatro dígitos de la tarjeta'), { target: { value: '4321' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar como borrador' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ revision: 1 }), { licencia_frente: file }));
    expect(api.post).toHaveBeenLastCalledWith('/rent-a-car/contracts/direct', expect.objectContaining({
      campos: expect.objectContaining({ nombre: person.nombre, rut: person.rut, domicilio: person.domicilio,
        nombreDocumentoIdentidad: person.nombre, conductor: { nombre: person.nombre, licencia: 'LIC-427', clase: 'B', vencimiento: '2033-02-05' },
        condiciones: 'Texto acordado', montoGarantia: 400000, ultimosCuatro: '4321' }),
    }));
    expect(api.put).toHaveBeenCalledTimes(2);
  });

  it('conserva la captura si falla el lector y permite adjuntarla con los datos manuales', async () => {
    vi.mocked(api.get).mockImplementation(async (url) => response(url.endsWith('/identity/scanner')
      ? { configured: true, maxFileSizeMb: 8 } : url.endsWith('/calendar') ? { reservas: [] } : record()));
    vi.mocked(api.post).mockRejectedValueOnce(new Error('offline')).mockResolvedValue(response({ ...detail, documentos: [] }));
    vi.mocked(api.put).mockResolvedValue(response({ tipo: 'ci_frente', revision: 1, mimeType: 'image/jpeg', sizeBytes: 5, updatedAt: detail.updatedAt }));
    const onCreated = vi.fn();
    mount(<DirectRentalContractForm vehicles={[vehicle]} onClose={vi.fn()} onCreated={onCreated} />);
    fillDirectForm();
    fireEvent.change(screen.getByLabelText('Elegir documento de galería'), { target: { files: [new File(['image'], 'ci.jpg', { type: 'image/jpeg' })] } });
    const attach = await screen.findByRole('button', { name: 'Adjuntar sin leer' });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar como borrador' }));
    expect(screen.getByText(/Revisa la lectura del documento/)).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledTimes(1);
    fireEvent.click(attach);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar como borrador' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(api.put).toHaveBeenCalledWith('/rent-a-car/reservations/14/documents/ci_frente', expect.any(FormData));
  });

  it('completa nombre y RUT al cargar la cédula, conserva contacto manual y guarda la captura con el contrato', async () => {
    const reading = { documento: 'ci', nombre: 'Cliente leído', rut: '12345678-5', domicilio: 'Dirección leída',
      licencia: null, clase: null, vencimiento: null, advertencias: [] };
    vi.mocked(api.get).mockImplementation(async (url) => response(url.endsWith('/identity/scanner')
      ? { configured: true, maxFileSizeMb: 8 } : url.endsWith('/calendar') ? { reservas: [] } : record()));
    vi.mocked(api.post).mockImplementation(async (url) => response(url.endsWith('/identity/scan') ? reading : { ...detail, documentos: [] }));
    vi.mocked(api.put).mockResolvedValue(response({ tipo: 'ci_frente', revision: 1, mimeType: 'image/jpeg', sizeBytes: 5, updatedAt: detail.updatedAt }));
    const onCreated = vi.fn();
    mount(<DirectRentalContractForm vehicles={[vehicle]} onClose={vi.fn()} onCreated={onCreated} />);
    fireEvent.change(screen.getByLabelText('Correo'), { target: { value: 'manual@example.test' } });
    fireEvent.change(screen.getByLabelText('Teléfono'), { target: { value: '123456' } });
    fireEvent.change(screen.getByLabelText('Elegir documento de galería'), { target: { files: [new File(['image'], 'ci.jpg', { type: 'image/jpeg' })] } });
    await waitFor(() => expect(screen.getByLabelText('Nombre completo')).toHaveValue(reading.nombre));
    expect(screen.getByRole('textbox', { name: 'RUT / documento' })).toHaveValue(reading.rut);
    expect(screen.getByLabelText('Correo')).toHaveValue('manual@example.test');
    expect(screen.getByLabelText('Teléfono')).toHaveValue('123456');
    expect(api.post).toHaveBeenCalledTimes(1);
    const plate = screen.getByRole('combobox', { name: 'Patente' });
    fireEvent.focus(plate); fireEvent.change(plate, { target: { value: 'RACQ01' } }); fireEvent.blur(plate);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar como borrador' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(api.post).toHaveBeenLastCalledWith('/rent-a-car/contracts/direct', expect.objectContaining({
      arriendo: expect.objectContaining({ nombre: reading.nombre, rut: reading.rut, email: 'manual@example.test' }),
      campos: expect.objectContaining({ nombre: reading.nombre, nombreDocumentoIdentidad: reading.nombre, domicilio: reading.domicilio }),
    }));
    expect(api.put).toHaveBeenCalledWith('/rent-a-car/reservations/14/documents/ci_frente', expect.any(FormData));
  });

  it('usa el calendario compartido, duración rápida y horas de Chile para recalcular recargos', async () => {
    const config = record();
    config.configuration.horario = { dias: { jueves: { desde: '10:00', hasta: '18:00' } }, feriados: ['2026-12-12'] };
    const airport = config.configuration.lugares.find(({ id }) => id === 'aeropuerto')!;
    airport.entregaFueraHorario = 17000; airport.devolucionFeriado = 21000;
    vi.mocked(api.get).mockImplementation(async (url) => response(url.endsWith('/calendar') ? { reservas: [] } : config));
    mount(<DirectRentalContractForm vehicles={[vehicle]} onClose={vi.fn()} onCreated={vi.fn()} />);
    fillDirectForm(); await screen.findByRole('option', { name: /Aeropuerto.*17.000/ });
    expect(screen.getByRole('grid')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Ver reservas' })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: '1 semana' }));
    expect(screen.getByLabelText('Fecha y hora de devolución')).toHaveValue('2026-12-17T09:00');
    fireEvent.change(screen.getByLabelText('Fecha y hora de devolución'), { target: { value: '2026-12-12T09:00' } });
    fireEvent.change(screen.getByLabelText('Lugar de retiro'), { target: { value: 'aeropuerto' } });
    fireEvent.change(screen.getByLabelText('Lugar de devolución'), { target: { value: 'aeropuerto' } });
    expect(screen.getByText('Fuera de horario')).toBeInTheDocument();
    expect(screen.getByText('Feriado')).toBeInTheDocument();
    expect(screen.queryByLabelText('Horario de retiro')).not.toBeInTheDocument();
    expect(screen.getByText('$157.080')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Hora de retiro'), { target: { value: '10' } });
    expect(screen.getByText('Horario normal')).toBeInTheDocument();
    expect(screen.getByText('$151.130')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar como borrador' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/rent-a-car/contracts/direct', expect.objectContaining({
      arriendo: expect.objectContaining({ retiroAt: '2026-12-10T13:00:00.000Z', devolucionAt: '2026-12-12T12:00:00.000Z', horarioDevolucion: 'feriado' }),
    })));
  });

  it('envía un único POST atómico, omite campos y conserva precio, revisión, tarifa, extras y contacto', async () => {
    const onCreated = vi.fn(); const onClose = vi.fn();
    mount(<DirectRentalContractForm vehicles={[{ ...vehicle, tariffRevision: 'a'.repeat(64) }]} onClose={onClose} onCreated={onCreated} />);
    expect(screen.getByLabelText('Tipo de contrato')).toHaveValue('normal');
    expect(screen.getByRole('option', { name: 'Convenio' })).toBeEnabled();
    fillDirectForm();
    fireEvent.click(await screen.findByRole('checkbox', { name: /Silla infantil/ }));
    fireEvent.change(screen.getByLabelText('Cantidad de Silla infantil'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Lugar de devolución'), { target: { value: 'aeropuerto' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar como borrador' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(detail));
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post).toHaveBeenCalledWith('/rent-a-car/contracts/direct', { tipo: 'normal', arriendo: expect.objectContaining({
      requestId: expect.stringMatching(/^[0-9a-f-]{36}$/), fleetVehicleId: 8, clientId: null,
      nombre: 'Cliente directo', email: 'directo@example.com', rut: 'Documento 123', telefono: '12345678',
      precioDiario: 47000, configurationRevision: 7, tariffRevision: 'a'.repeat(64),
      extras: [{ conceptoId: 'concepto-silla', cantidad: 2 }], cargos: ['devolucion'], lugarDevolucionId: 'aeropuerto',
    }) });
    expect(api.put).not.toHaveBeenCalled(); expect(onClose).not.toHaveBeenCalled();
    expect(useToastStore.getState().toasts.map(({ message }) => message)).toEqual(['Contrato creado']);
  });

  it('busca solo clientes de convenio aprobados y envía el vínculo exclusivo', async () => {
    vi.mocked(api.get).mockImplementation(async (path) => path === '/rent-a-car/agreements/clients'
      ? response({ items: [{ clientId: 40, nombre: 'Empresa QA', rut: '765216537', email: 'empresa@example.test' }] })
      : response(record()));
    mount(<DirectRentalContractForm vehicles={[vehicle]} onClose={vi.fn()} onCreated={vi.fn()} />);
    fillDirectForm();
    fireEvent.change(screen.getByLabelText('Tipo de contrato'), { target: { value: 'convenio' } });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar cliente por nombre o RUT' }), { target: { value: 'Empresa' } });
    fireEvent.click(await screen.findByRole('button', { name: /Empresa QA/ }));
    fireEvent.change(screen.getByLabelText('Mensualidad pactada'), { target: { value: '295000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar como borrador' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/rent-a-car/contracts/direct', {
      tipo: 'convenio', agreementClientId: 40, tarifaMensual: 295000,
      arriendo: expect.objectContaining({ clientId: null, nombre: 'Empresa QA', email: 'empresa@example.test' }),
    }));
    expect(api.get).not.toHaveBeenCalledWith('/rent-a-car/clients', expect.anything());
  });

  it.each([409, 0])('conserva todos los campos tras error %s y reintenta con el mismo UUID', async (status) => {
    const onClose = vi.fn(); const onCreated = vi.fn();
    vi.mocked(api.post).mockRejectedValueOnce(status ? new AxiosError('Conflicto', '409', undefined, undefined,
      { ...response({ error: { message: 'Vehículo ocupado' } }), status }) : new Error('offline'));
    mount(<DirectRentalContractForm vehicles={[vehicle]} onClose={onClose} onCreated={onCreated} />);
    fillDirectForm();
    fireEvent.click(await screen.findByRole('checkbox', { name: /Silla infantil/ }));
    const submit = screen.getByRole('button', { name: 'Guardar como borrador' }); fireEvent.click(submit);
    await screen.findByRole('alert');
    expect(screen.getByLabelText('Nombre completo')).toHaveValue('Cliente directo');
    expect(screen.getByRole('textbox', { name: 'RUT / documento' })).toHaveValue('Documento 123');
    expect(screen.getByLabelText('Correo')).toHaveValue('directo@example.com');
    expect(screen.getByLabelText('Teléfono')).toHaveValue('12345678');
    expect(screen.getByLabelText('Precio por 24 horas')).toHaveValue('47.000');
    expect(screen.getByLabelText('Fecha y hora de retiro')).toHaveValue('2026-12-10T09:00');
    expect(screen.getByLabelText('Fecha y hora de devolución')).toHaveValue('2026-12-12T09:00');
    expect(screen.getByRole('checkbox', { name: /Silla infantil/ })).toBeChecked();
    expect(onClose).not.toHaveBeenCalled(); expect(onCreated).not.toHaveBeenCalled();
    const first = vi.mocked(api.post).mock.calls[0][1] as CreateDirectRentalContract;
    fireEvent.click(submit);
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(detail));
    expect(vi.mocked(api.post).mock.calls[1][1]).toEqual(first);
    expect(api.put).not.toHaveBeenCalled();
  });

  it('actualiza configuración tras 409 sin perder el precio ni duplicar la solicitud', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(new AxiosError('Conflicto', '409', undefined, undefined, {
      ...response({ error: { code: 'RENTAL_CONFIGURATION_CHANGED', message: 'Cambió la configuración' } }), status: 409,
    }));
    mount(<DirectRentalContractForm vehicles={[vehicle]} onClose={vi.fn()} onCreated={vi.fn()} />);
    fillDirectForm(); await screen.findByRole('checkbox', { name: /Silla infantil/ });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar como borrador' }));
    const refresh = await screen.findByRole('button', { name: 'Actualizar servicios y total' });
    expect(screen.getByRole('button', { name: 'Guardar como borrador' })).toBeDisabled();
    vi.mocked(api.get).mockResolvedValue(response({ ...record(), revision: 8 }));
    fireEvent.click(refresh);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar como borrador' })).toBeEnabled());
    expect(screen.getByLabelText('Precio por 24 horas')).toHaveValue('47.000');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar como borrador' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    expect(api.post).toHaveBeenLastCalledWith('/rent-a-car/contracts/direct', { tipo: 'normal', arriendo: expect.objectContaining({ configurationRevision: 8, precioDiario: 47000 }) });
  });

  it('bloquea cierre y envíos simultáneos mientras crea; pide descartar tras un fallo', async () => {
    let reject!: (reason: Error) => void;
    vi.mocked(api.post).mockImplementation(() => new Promise<AxiosResponse>((_resolve, fail) => { reject = fail; }));
    const onClose = vi.fn();
    mount(<DirectRentalContractForm vehicles={[vehicle]} onClose={onClose} onCreated={vi.fn()} />);
    fillDirectForm(); await screen.findByRole('checkbox', { name: /Silla infantil/ });
    const submit = screen.getByRole('button', { name: 'Guardar como borrador' }); const form = submit.closest('form')!;
    fireEvent.submit(form); fireEvent.submit(form);
    await waitFor(() => expect(submit).toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(api.post).toHaveBeenCalledTimes(1); expect(onClose).not.toHaveBeenCalled();
    await act(async () => { reject(new Error('offline')); });
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByRole('alertdialog', { name: 'Descartar edición' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' }));
    expect(screen.getByLabelText('Nombre completo')).toHaveValue('Cliente directo');
  });

  it.each(['read', 'create', 'update'] as const)('requiere permiso %s además de los otros dos', (missing) => {
    signInDirect((['read', 'create', 'update'] as const).filter((action) => action !== missing));
    mount(<DirectRentalContractForm vehicles={[vehicle]} onClose={vi.fn()} onCreated={vi.fn()} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); expect(api.post).not.toHaveBeenCalled();
  });

  it('mantiene la solicitud de reserva predeterminada incluso con hash de tarifa en el vehículo', async () => {
    const onClose = vi.fn();
    mount(<ReservationForm vehicles={[{ ...vehicle, tariffRevision: 'a'.repeat(64) }]} onClose={onClose} />);
    fillDirectForm();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar reserva' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Guardar reserva' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(api.post).toHaveBeenCalledWith('/rent-a-car/reservations', expect.objectContaining({ precioDiario: 47000, configurationRevision: 7 }));
    expect(vi.mocked(api.post).mock.calls[0][1]).not.toHaveProperty('tariffRevision');
    expect(vi.mocked(api.post).mock.calls[0][1]).not.toHaveProperty('arriendo');
    expect(useToastStore.getState().toasts.at(-1)?.message).toBe('Reserva guardada. Pendiente de depósito.');
  });
});
