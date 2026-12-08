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

  it('crea tarifas centrales por categoría con precio y conceptos incluidos', async () => {
    mount(<RentalConfigurationPanel />);
    fireEvent.click(screen.getByRole('tab', { name: 'Conceptos y extras' }));
    await screen.findByLabelText('Nombre del concepto 1');
    fireEvent.click(screen.getByRole('tab', { name: 'Tarifas' }));
    fireEvent.click(screen.getByRole('button', { name: 'Nueva tarifa' }));
    fireEvent.change(screen.getByLabelText('Nombre de la tarifa 1'), { target: { value: 'SUV L' } });
    fireEvent.change(screen.getByLabelText('Categoría de la tarifa 1'), { target: { value: 'suv-l' } });
    fireEvent.change(screen.getByLabelText('Precio por 24 horas de la tarifa 1'), { target: { value: '70000' } });
    fireEvent.click(screen.getByText(/Conceptos y precios/));
    fireEvent.click(screen.getByLabelText('Incluir Silla infantil en la tarifa 1'));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    const input = vi.mocked(api.put).mock.calls[0][1] as UpdateRentalConfiguration;
    expect(input.configuration.tarifas).toEqual([expect.objectContaining({
      id: expect.stringMatching(/^tarifa-[a-f0-9-]{36}$/), nombre: 'SUV L', categoriaRentacar: 'suv-l', tipoVehiculo: '', tamano: null,
      precioDiario: 70000, conceptos: {}, incluidos: ['concepto-silla'], activa: true,
    })]);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeDisabled());
  });

  it('rechaza tarifas centrales con nombres repetidos antes de enviar', async () => {
    const current = record();
    current.configuration.tarifas = [
      { id: 'suv-l', nombre: 'SUV L', descripcion: '', activa: true, prioridad: 100, tipoVehiculo: 'SUV', tamano: 'L', precioDiario: 70000, conceptos: {}, incluidos: [] },
    ];
    vi.mocked(api.get).mockResolvedValue(response(current));
    mount(<RentalConfigurationPanel />);
    fireEvent.click(screen.getByRole('tab', { name: 'Conceptos y extras' }));
    await screen.findByLabelText('Nombre del concepto 1');
    fireEvent.click(screen.getByRole('tab', { name: 'Tarifas' }));
    fireEvent.click(screen.getByRole('button', { name: 'Nueva tarifa' }));
    fireEvent.change(screen.getByLabelText('Nombre de la tarifa 2'), { target: { value: ' suv l ' } });
    fireEvent.change(screen.getByLabelText('Precio por 24 horas de la tarifa 2'), { target: { value: '70000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }));
    expect(await screen.findByText(/nombres de tarifa repetidos/)).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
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
