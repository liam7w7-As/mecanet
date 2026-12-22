import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { conflict, mount, record, resource, response, signIn } from './phase3-fixtures';
import { rentalConfigurationKeys } from '../../../hooks/useRentalConfiguration';
import { api } from '../../../lib/api';
import { useAuthStore } from '../../../stores/auth.store';
import RentalConfigurationPanel from '../RentalConfigurationPanel';

import type { UpdateRentalConfiguration } from '@unithor/shared';

vi.mock('../../../lib/api', () => ({ api: { get: vi.fn(), put: vi.fn(), post: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn() }));

describe('Rent a Car · configuración fase 3', () => {
  beforeEach(() => {
    vi.resetAllMocks(); signIn();
    vi.mocked(api.get).mockImplementation(async (url) => response(url === '/rent-a-car/resources' ? { items: [resource], maxFileSizeMb: 8 } : record()));
    vi.mocked(api.put).mockImplementation(async (_url, input) => {
      const update = input as UpdateRentalConfiguration;
      return response({ ...record(), revision: update.expectedRevision + 1, configuration: update.configuration });
    });
  });

  it('guarda nombres, extras nuevos, desactivación y orden conservando ids heredados y revisión', async () => {
    const { client } = mount(<RentalConfigurationPanel />);
    fireEvent.click(screen.getByRole('tab', { name: 'Conceptos y extras' }));
    fireEvent.change(await screen.findByLabelText('Nombre del concepto 1'), { target: { value: 'Cobertura' } });
    expect(screen.getByLabelText('Categoría de Cobertura')).toBeDisabled();
    expect(screen.queryByLabelText('Precio de Cobertura')).not.toBeInTheDocument();
    expect(screen.getAllByText('Por vehículo')).toHaveLength(4);
    fireEvent.click(screen.getByRole('button', { name: 'Bajar Cobertura' }));
    fireEvent.click(screen.getByLabelText('Activar Extra'));
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo concepto' }));
    fireEvent.change(screen.getByLabelText('Nombre del concepto 7'), { target: { value: 'Conductor adicional' } });
    fireEvent.change(screen.getByLabelText('Precio de Conductor adicional'), { target: { value: '2500' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    const input = vi.mocked(api.put).mock.calls[0][1] as UpdateRentalConfiguration;
    expect(input.expectedRevision).toBe(7);
    expect(input.configuration.conceptos.slice(0, 2).map((concept) => concept.id)).toEqual(['extra', 'seguro']);
    expect(input.configuration.conceptos[0].activo).toBe(false);
    expect(input.configuration.conceptos.find((concept) => concept.id === 'seguro')?.nombre).toBe('Cobertura');
    expect(input.configuration.conceptos.at(-1)).toMatchObject({ id: expect.stringMatching(/^concepto-[a-f0-9-]{36}$/), nombre: 'Conductor adicional', precio: 2500 });
    expect(input.configuration.lugares).toEqual(record().configuration.lugares);
    await waitFor(() => expect(client.getQueryData(rentalConfigurationKeys.configuration)).toMatchObject({ revision: 8 }));
    expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeDisabled();
  });

  it('guarda horas de apertura y cierre en 24 h, incluidos minutos sueltos y días cerrados', async () => {
    mount(<RentalConfigurationPanel />);
    fireEvent.click(screen.getByRole('tab', { name: 'Horario' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Configurar horario' }));
    expect(screen.getByLabelText('Hora de apertura del sábado')).toBeDisabled();
    expect(screen.getByLabelText('Minutos de cierre del sábado')).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Hora de apertura del lunes'), { target: { value: '00' } });
    fireEvent.change(screen.getByLabelText('Minutos de apertura del lunes'), { target: { value: '07' } });
    fireEvent.change(screen.getByLabelText('Hora de cierre del lunes'), { target: { value: '23' } });
    fireEvent.change(screen.getByLabelText('Minutos de cierre del lunes'), { target: { value: '59' } });
    fireEvent.click(screen.getByLabelText('Atiende el Domingo'));
    expect(screen.getByLabelText('Hora de apertura del domingo')).toHaveValue('09');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    const input = vi.mocked(api.put).mock.calls[0][1] as UpdateRentalConfiguration;
    expect(input.configuration.horario?.dias).toMatchObject({
      lunes: { desde: '00:07', hasta: '23:59' }, sabado: null, domingo: { desde: '09:00', hasta: '18:00' },
    });
  });

  it('guarda lugares y sus tarifas, pero exige conservar al menos uno activo', async () => {
    mount(<RentalConfigurationPanel />);
    fireEvent.click(screen.getByRole('tab', { name: 'Conceptos y extras' }));
    await screen.findByLabelText('Nombre del concepto 1');
    fireEvent.click(screen.getByRole('tab', { name: 'Lugares' }));
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo lugar' }));
    fireEvent.change(screen.getByLabelText('Nombre del lugar 4'), { target: { value: 'Hotel' } });
    fireEvent.change(screen.getByLabelText('Entrega en Hotel'), { target: { value: '9000' } });
    fireEvent.change(screen.getByLabelText('Devolución en Hotel'), { target: { value: '6000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    const input = vi.mocked(api.put).mock.calls[0][1] as UpdateRentalConfiguration;
    expect(input.configuration.lugares.at(-1)).toMatchObject({ id: expect.stringMatching(/^lugar-/), nombre: 'Hotel', entrega: 9000, devolucion: 6000 });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeDisabled());
    for (const name of ['Central', 'Aeropuerto', 'Hotel']) fireEvent.click(screen.getByLabelText(`Activar ${name}`));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }));
    expect(await screen.findByText(/Mantén al menos un lugar activo/)).toBeInTheDocument();
    expect(api.put).toHaveBeenCalledTimes(1);
  });

  it('conserva los precios históricos de extras sin ofrecer ajustes semanales', async () => {
    const current = record();
    Object.assign(current.configuration.conceptos[4], { precioSemanal: 12000, precioMensualUF: 1.25 });
    vi.mocked(api.get).mockResolvedValue(response(current));
    mount(<RentalConfigurationPanel />);
    fireEvent.click(screen.getByRole('tab', { name: 'Conceptos y extras' }));
    await screen.findByLabelText('Precio de Silla infantil');
    expect(screen.queryByLabelText(/semanal/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: /semanal/i })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Precio de Silla infantil'), { target: { value: '4000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    const input = vi.mocked(api.put).mock.calls[0][1] as UpdateRentalConfiguration;
    expect(input.configuration.conceptos[4]).toEqual({ ...current.configuration.conceptos[4], precio: 4000 });
  });

  it('no ofrece la pestaña de tarifas porque vive en la sección Tarifas', async () => {
    mount(<RentalConfigurationPanel />);
    await screen.findByLabelText('Nombre de la categoría 1');
    expect(screen.queryByRole('tab', { name: 'Tarifas' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Seguros' })).toBeInTheDocument();
  });

  it('conserva borrador al recibir 409 y sólo recarga después de confirmación explícita', async () => {
    vi.mocked(api.put).mockRejectedValue(conflict());
    mount(<RentalConfigurationPanel />);
    fireEvent.click(screen.getByRole('tab', { name: 'Conceptos y extras' }));
    fireEvent.change(await screen.findByLabelText('Nombre del concepto 1'), { target: { value: 'Mi borrador' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }));
    expect(await screen.findByText('Otra persona actualizó la configuración.')).toBeInTheDocument();
    expect(screen.getByLabelText('Nombre del concepto 1')).toHaveValue('Mi borrador');
    fireEvent.click(screen.getByRole('button', { name: 'Cargar versión actual' }));
    expect(api.get).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' }));
    expect(screen.getByLabelText('Nombre del concepto 1')).toHaveValue('Mi borrador');
    const current = record(); current.revision = 9; current.configuration.conceptos[0].nombre = 'Servidor';
    vi.mocked(api.get).mockResolvedValue(response(current));
    fireEvent.click(screen.getByRole('button', { name: 'Cargar versión actual' }));
    fireEvent.click(screen.getByRole('button', { name: 'Descartar y cargar' }));
    await waitFor(() => expect(screen.getByLabelText('Nombre del concepto 1')).toHaveValue('Servidor'));
    expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeDisabled();
  });

  it('mantiene el borrador si falla la recarga y protege el cierre dirty/pending del modal', async () => {
    const onClose = vi.fn();
    mount(<RentalConfigurationPanel onClose={onClose} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Conceptos y extras' }));
    fireEvent.change(await screen.findByLabelText('Nombre del concepto 1'), { target: { value: 'Conservar' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByRole('alertdialog', { name: 'Descartar edición' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' }));
    vi.mocked(api.get).mockRejectedValue(new Error('offline'));
    fireEvent.click(screen.getByRole('button', { name: 'Descartar edición' }));
    fireEvent.click(screen.getByRole('button', { name: 'Descartar y cargar' }));
    await screen.findByText(/El borrador se conserva/);
    expect(screen.getByLabelText('Nombre del concepto 1')).toHaveValue('Conservar');
    fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' }));
    let finish!: (value: ReturnType<typeof response>) => void;
    vi.mocked(api.put).mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled());
    fireEvent.keyDown(document, { key: 'Escape' }); expect(onClose).not.toHaveBeenCalled();
    await act(async () => { finish(response(record())); });
  });

  it('permite consultar y abrir la biblioteca con read, sin escrituras con create solamente', async () => {
    signIn(true);
    mount(<RentalConfigurationPanel />);
    fireEvent.click(screen.getByRole('tab', { name: 'Conceptos y extras' }));
    expect(await screen.findByLabelText('Nombre del concepto 1')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Guardar configuración' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Documentos' }));
    expect(await screen.findByRole('link', { name: 'Ver Manual general' })).toHaveAttribute('href', '/api/rent-a-car/resources/3/file');
    expect(screen.queryByRole('button', { name: 'Nuevo documento' })).not.toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
  });

  it('no consulta configuración sin permiso read y permite reintentar un fallo real', async () => {
    useAuthStore.setState({ user: null });
    const view = mount(<RentalConfigurationPanel />);
    expect(screen.getByRole('alert')).toHaveTextContent('No tienes permiso');
    expect(api.get).not.toHaveBeenCalled(); view.unmount();
    signIn(); vi.mocked(api.get).mockRejectedValueOnce(new Error('offline'));
    mount(<RentalConfigurationPanel />);
    fireEvent.click(screen.getByRole('tab', { name: 'Conceptos y extras' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByLabelText('Nombre del concepto 1')).toHaveValue('Protección');
  });
});
