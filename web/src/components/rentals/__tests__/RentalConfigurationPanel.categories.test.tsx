import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { configUIConflict, configUIRecord, configUIResource, configUIResponse, mountConfigUI, signInConfigUI } from './configUI-fixtures';
import { rentalConfigurationKeys } from '../../../hooks/useRentalConfiguration';
import { api } from '../../../lib/api';
import RentalConfigurationPanel from '../RentalConfigurationPanel';

import type { Action, UpdateRentalConfiguration } from '@unithor/shared';

vi.mock('../../../lib/api', () => ({
  api: { get: vi.fn(), put: vi.fn(), post: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn(),
}));

describe('Rent a Car · categorías configurables', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    signInConfigUI();
    vi.mocked(api.get).mockImplementation(async (url) => configUIResponse(
      url === '/rent-a-car/resources' ? { items: [configUIResource], maxFileSizeMb: 8 } : configUIRecord(),
    ));
    vi.mocked(api.put).mockImplementation(async (_url, body) => {
      const input = body as UpdateRentalConfiguration;
      return configUIResponse({ ...configUIRecord(), revision: input.expectedRevision + 1, configuration: input.configuration });
    });
  });

  it('abre primero las ocho categorías iniciales con límites de orden y sin eliminación física', async () => {
    mountConfigUI(<RentalConfigurationPanel />);
    expect(screen.getAllByRole('tab')[0]).toHaveAccessibleName('Categorías');
    expect(screen.getByRole('tab', { name: 'Categorías' })).toHaveAttribute('aria-selected', 'true');
    await screen.findByLabelText('Nombre de la categoría 1');
    const table = screen.getByRole('table', { name: 'Categorías de vehículos' });
    expect(within(table).getAllByRole('textbox').map((input) => (input as HTMLInputElement).value)).toEqual([
      'SEDAN', 'HATCHBACK', 'PICKUP 2.4', 'PICKUP 2.8', 'SUV M', 'SUV L', 'VAN', 'PICK UP MAXUS',
    ]);
    for (const checkbox of within(table).getAllByRole('checkbox')) expect(checkbox).toBeChecked();
    expect(screen.getByRole('button', { name: 'Subir SEDAN' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Bajar PICK UP MAXUS' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Eliminar/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nueva categoría' })).toHaveTextContent('Nueva categoría');
    expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeDisabled();
    expect(api.put).not.toHaveBeenCalled();
  });

  it('crea con UUID, renombra sin cambiar identidad y guarda orden y desactivación conservando el resto', async () => {
    const original = configUIRecord();
    const { client } = mountConfigUI(<RentalConfigurationPanel />);
    const firstName = await screen.findByLabelText('Nombre de la categoría 1');
    firstName.focus();
    fireEvent.change(firstName, { target: { value: 'Sedán ejecutivo' } });
    expect(firstName).toHaveFocus();
    expect(screen.getByLabelText('Nombre de la categoría 1')).toBe(firstName);
    fireEvent.click(screen.getByRole('button', { name: 'Nueva categoría' }));
    const newName = screen.getByLabelText('Nombre de la categoría 9');
    fireEvent.change(newName, { target: { value: 'Eléctrico' } });
    fireEvent.change(newName, { target: { value: 'Eléctrico urbano' } });
    fireEvent.click(screen.getByRole('button', { name: 'Subir Eléctrico urbano' }));
    expect(screen.getByLabelText('Nombre de la categoría 8')).toBe(newName);
    fireEvent.click(screen.getByRole('button', { name: 'Bajar Sedán ejecutivo' }));
    expect(screen.getByLabelText('Nombre de la categoría 2')).toBe(firstName);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Activar VAN' }));
    expect(screen.getAllByRole('textbox')).toHaveLength(9);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    const input = vi.mocked(api.put).mock.calls[0][1] as UpdateRentalConfiguration;
    const created = input.configuration.categorias[7];
    expect(created).toEqual({ id: expect.stringMatching(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/), nombre: 'Eléctrico urbano', activo: true });
    const expected = structuredClone(original.configuration);
    expected.categorias[0].nombre = 'Sedán ejecutivo';
    expected.categorias[6].activo = false;
    expected.categorias.splice(7, 0, created);
    [expected.categorias[0], expected.categorias[1]] = [expected.categorias[1], expected.categorias[0]];
    expect(input).toEqual({ expectedRevision: 7, configuration: expected });
    await waitFor(() => expect(client.getQueryData(rentalConfigurationKeys.configuration)).toMatchObject({ revision: 8, configuration: expected }));
    expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Activar VAN' })).not.toBeChecked();
  });

  it('permite crear la primera categoría de un catálogo vacío sin restaurar las predeterminadas', async () => {
    const current = configUIRecord();
    current.configuration.categorias = [];
    vi.mocked(api.get).mockResolvedValue(configUIResponse(current));
    mountConfigUI(<RentalConfigurationPanel />);
    expect(await screen.findByText('Aún no hay categorías.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Nueva categoría' }));
    fireEvent.change(screen.getByLabelText('Nombre de la categoría 1'), { target: { value: 'Especial' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    const input = vi.mocked(api.put).mock.calls[0][1] as UpdateRentalConfiguration;
    expect(input.configuration.categorias).toEqual([expect.objectContaining({ nombre: 'Especial', activo: true })]);
  });

  it.each([
    { name: '', error: /Indica el nombre de la categoría/ },
    { name: '  sedán  ', error: /nombres de categoría repetidos/ },
  ])('valida nombres vacíos o duplicados antes de enviar: "$name"', async ({ name, error }) => {
    mountConfigUI(<RentalConfigurationPanel />);
    await screen.findByLabelText('Nombre de la categoría 1');
    fireEvent.click(screen.getByRole('button', { name: 'Nueva categoría' }));
    if (name) fireEvent.change(screen.getByLabelText('Nombre de la categoría 9'), { target: { value: name } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }));
    expect(await screen.findByText(error)).toBeInTheDocument();
    expect(screen.getByLabelText('Nombre de la categoría 9')).toHaveValue(name);
    expect(api.put).not.toHaveBeenCalled();
  });

  it.each<Action[][]>([[['read']], [['read', 'create']]])('consulta sin modificar con permisos %j', async (actions) => {
    signInConfigUI(actions);
    mountConfigUI(<RentalConfigurationPanel />);
    expect(await screen.findByLabelText('Nombre de la categoría 1')).toBeDisabled();
    for (const control of screen.getAllByRole('checkbox')) expect(control).toBeDisabled();
    for (const control of screen.getAllByRole('button', { name: /^(Subir|Bajar) / })) expect(control).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Nueva categoría' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Descartar edición' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Guardar configuración' })).not.toBeInTheDocument();
    expect(screen.getByText('Solo lectura')).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
  });

  it.each<Action[][]>([[[]], [['update']], [['create']]])('no consulta ni escribe sin read con permisos %j', (actions) => {
    signInConfigUI(actions);
    mountConfigUI(<RentalConfigurationPanel />);
    expect(screen.getByRole('alert')).toHaveTextContent('No tienes permiso');
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalled();
    expect(api.put).not.toHaveBeenCalled();
  });

  it('mantiene un único borrador al recorrer todas las pestañas y conserva tarifas y documentos', async () => {
    const original = configUIRecord();
    mountConfigUI(<RentalConfigurationPanel />);
    fireEvent.change(await screen.findByLabelText('Nombre de la categoría 1'), { target: { value: 'Sedán premium' } });
    fireEvent.click(screen.getByRole('tab', { name: 'Conceptos y extras' }));
    fireEvent.change(screen.getByLabelText('Nombre del concepto 1'), { target: { value: 'Protección premium' } });
    fireEvent.click(screen.getByRole('tab', { name: 'Lugares' }));
    fireEvent.change(screen.getByLabelText('Nombre del lugar 1'), { target: { value: 'Oficina central' } });
    fireEvent.click(screen.getByRole('tab', { name: 'Tarifas' }));
    expect(screen.getByLabelText('Nombre de la tarifa 1')).toHaveValue('Tarifa urbana');
    fireEvent.click(screen.getByRole('tab', { name: 'Documentos' }));
    expect(await screen.findByRole('link', { name: 'Ver Manual general' })).toHaveAttribute('href', '/api/rent-a-car/resources/3/file');
    expect(screen.queryByRole('button', { name: 'Guardar configuración' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Categorías' }));
    expect(screen.getByLabelText('Nombre de la categoría 1')).toHaveValue('Sedán premium');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    const expected = original.configuration;
    expected.categorias[0].nombre = 'Sedán premium';
    expected.conceptos[0].nombre = 'Protección premium';
    expected.lugares[0].nombre = 'Oficina central';
    expect(vi.mocked(api.put).mock.calls[0][1]).toEqual({ expectedRevision: 7, configuration: expected });
    expect(api.post).not.toHaveBeenCalled();
  });

  it('conserva identidad, otras pestañas y revisión original ante 409 hasta confirmar la recarga', async () => {
    vi.mocked(api.put).mockRejectedValue(configUIConflict());
    const { client } = mountConfigUI(<RentalConfigurationPanel />);
    fireEvent.change(await screen.findByLabelText('Nombre de la categoría 1'), { target: { value: 'Mi categoría' } });
    fireEvent.click(screen.getByRole('tab', { name: 'Conceptos y extras' }));
    fireEvent.change(screen.getByLabelText('Nombre del concepto 1'), { target: { value: 'Mi cobertura' } });
    fireEvent.click(screen.getByRole('tab', { name: 'Categorías' }));
    const current = configUIRecord();
    current.revision = 9;
    current.configuration.categorias[0].nombre = 'Categoría servidor';
    await act(async () => { client.setQueryData(rentalConfigurationKeys.configuration, current); });
    expect(screen.getByLabelText('Nombre de la categoría 1')).toHaveValue('Mi categoría');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }));
    expect(await screen.findByText('Otra persona actualizó la configuración.')).toBeInTheDocument();
    const input = vi.mocked(api.put).mock.calls[0][1] as UpdateRentalConfiguration;
    expect(input.expectedRevision).toBe(7);
    expect(input.configuration.categorias[0]).toEqual({ ...configUIRecord().configuration.categorias[0], nombre: 'Mi categoría' });
    expect(input.configuration.conceptos[0].nombre).toBe('Mi cobertura');
    fireEvent.change(screen.getByLabelText('Nombre de la categoría 1'), { target: { value: 'Conservar categoría' } });
    expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeDisabled();
    expect(screen.getByText('Otra persona actualizó la configuración.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cargar versión actual' }));
    expect(api.get).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' }));
    expect(screen.getByLabelText('Nombre de la categoría 1')).toHaveValue('Conservar categoría');
    fireEvent.click(screen.getByRole('tab', { name: 'Conceptos y extras' }));
    expect(screen.getByLabelText('Nombre del concepto 1')).toHaveValue('Mi cobertura');
    fireEvent.click(screen.getByRole('tab', { name: 'Categorías' }));
    vi.mocked(api.get).mockResolvedValue(configUIResponse(current));
    fireEvent.click(screen.getByRole('button', { name: 'Cargar versión actual' }));
    fireEvent.click(screen.getByRole('button', { name: 'Descartar y cargar' }));
    await waitFor(() => expect(screen.getByLabelText('Nombre de la categoría 1')).toHaveValue('Categoría servidor'));
    expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeDisabled();
    expect(screen.queryByText('Otra persona actualizó la configuración.')).not.toBeInTheDocument();
    expect(api.put).toHaveBeenCalledTimes(1);
  });

  it('protege cancelar y conserva las categorías si falla descartar y cargar', async () => {
    const onClose = vi.fn();
    mountConfigUI(<RentalConfigurationPanel onClose={onClose} />);
    fireEvent.change(await screen.findByLabelText('Nombre de la categoría 1'), { target: { value: 'Conservar' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByRole('alertdialog', { name: 'Descartar edición' })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' }));
    vi.mocked(api.get).mockRejectedValue(new Error('offline'));
    fireEvent.click(screen.getByRole('button', { name: 'Descartar edición' }));
    fireEvent.click(screen.getByRole('button', { name: 'Descartar y cargar' }));
    expect(await screen.findByText(/El borrador se conserva/)).toBeInTheDocument();
    expect(screen.getByLabelText('Nombre de la categoría 1')).toHaveValue('Conservar');
    fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Descartar cambios' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(api.put).not.toHaveBeenCalled();
  });

  it('bloquea cambios y cierre durante el guardado y permite reintentar sin perder el UUID tras un fallo', async () => {
    let rejectSave!: (reason: Error) => void;
    vi.mocked(api.put).mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectSave = reject; }));
    const onClose = vi.fn();
    mountConfigUI(<RentalConfigurationPanel onClose={onClose} />);
    await screen.findByLabelText('Nombre de la categoría 1');
    fireEvent.click(screen.getByRole('button', { name: 'Nueva categoría' }));
    fireEvent.change(screen.getByLabelText('Nombre de la categoría 9'), { target: { value: 'Eléctrico' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText('Nombre de la categoría 9')).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Activar Eléctrico' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Subir Eléctrico' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => { rejectSave(new Error('offline')); });
    expect(await screen.findByText(/Tus cambios se conservan/)).toBeInTheDocument();
    expect(screen.getByLabelText('Nombre de la categoría 9')).toHaveValue('Eléctrico');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.put).mock.calls[1][1]).toEqual(vi.mocked(api.put).mock.calls[0][1]);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeDisabled());
  });
});
