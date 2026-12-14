import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { configUIConflict, configUIRecord, configUIResponse, mountConfigUI, signInConfigUI } from './configUI-fixtures';
import { rentalConfigurationKeys } from '../../../hooks/useRentalConfiguration';
import { api } from '../../../lib/api';
import RentalConfigurationPanel from '../RentalConfigurationPanel';

import type { Action, RentalConfigurationRecord, RentalGuaranteeSchedule, UpdateRentalConfiguration } from '@unithor/shared';

vi.mock('../../../lib/api', () => ({
  api: { get: vi.fn(), put: vi.fn(), post: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn(),
}));

const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }));
const guarantee = (values: Partial<RentalGuaranteeSchedule> = {}): RentalGuaranteeSchedule => ({
  id: 'base', nombre: 'Garantía base', seguroId: null, activo: true, montosPorCategoria: { sedan: 400000 }, ...values,
});
function guaranteedRecord(): RentalConfigurationRecord {
  const current = configUIRecord();
  current.configuration.garantias = [guarantee()];
  current.configuration.seguros = [
    { id: 'cobertura', nombre: 'Cobertura total', descripcion: '', activo: true, precio: 2000, cobro: 'diario' },
    { id: 'anterior', nombre: 'Seguro anterior', descripcion: '', activo: false, precio: 1000, cobro: 'unico' },
  ];
  return current;
}
async function openGuarantees(current: RentalConfigurationRecord = guaranteedRecord(), onClose?: () => void) {
  vi.mocked(api.get).mockResolvedValue(configUIResponse(current));
  const view = mountConfigUI(<RentalConfigurationPanel onClose={onClose} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Garantías' }));
  await screen.findByRole('heading', { name: 'Garantías' });
  return view;
}
async function saved() {
  await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
  return vi.mocked(api.put).mock.calls[0][1] as UpdateRentalConfiguration;
}

describe('Rent a Car · configuración de garantías', () => {
  beforeEach(() => {
    vi.resetAllMocks(); signInConfigUI();
    vi.mocked(api.put).mockImplementation(async (_url, body) => {
      const input = body as UpdateRentalConfiguration;
      return configUIResponse({ ...configUIRecord(), revision: input.expectedRevision + 1, configuration: input.configuration });
    });
  });

  it('muestra Seguro A y los ocho montos heredados sin crear un borrador al consultar', async () => {
    const current = configUIRecord(); delete current.configuration.garantias;
    await openGuarantees(current);
    const tabs = screen.getAllByRole('tab').map((tab) => tab.textContent);
    expect(tabs.slice(tabs.indexOf('Seguros'), tabs.indexOf('Seguros') + 2)).toEqual(['Seguros', 'Garantías']);
    expect(screen.getByLabelText('Tipo de garantía')).toHaveValue('seguro-a');
    expect(screen.getByLabelText('Nombre de la garantía')).toHaveValue('Seguro A');
    expect(screen.getByLabelText('Seguro vinculado a la garantía')).toHaveValue('');
    expect(screen.getByRole('option', { name: 'Cualquier seguro' })).toBeInTheDocument();
    expect(screen.getByLabelText('Activar garantía')).toBeChecked();
    const table = screen.getByRole('table', { name: 'Montos de garantía por categoría' });
    expect(within(table).getAllByRole('textbox').map((input) => (input as HTMLInputElement).value)).toEqual([
      '400.000', '400.000', '1.000.000', '1.200.000', '1.000.000', '1.200.000', '800.000', '800.000',
    ]);
    fireEvent.click(screen.getByRole('tab', { name: 'Seguros' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Garantías' }));
    expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeDisabled();
    expect(current.configuration).not.toHaveProperty('garantias');
    expect(api.put).not.toHaveBeenCalled();
  });

  it('materializa el default al editar con montos solo para las categorías existentes', async () => {
    const current = configUIRecord(); delete current.configuration.garantias;
    current.configuration.categorias = [
      current.configuration.categorias[0], { id: 'electrico', nombre: 'ELÉCTRICO', activo: true },
    ];
    await openGuarantees(current);
    expect(screen.getByLabelText('Garantía de ELÉCTRICO')).toHaveValue('');
    expect(screen.queryByLabelText('Garantía de VAN')).not.toBeInTheDocument();
    change('Nombre de la garantía', 'Garantía urbana');
    save();
    expect((await saved()).configuration.garantias).toEqual([{
      id: 'seguro-a', nombre: 'Garantía urbana', seguroId: null, activo: true, montosPorCategoria: { sedan: 400000 },
    }]);
    expect(current.configuration).not.toHaveProperty('garantias');
  });

  it('conserva un catálogo vacío explícito y crea una garantía sin inventar montos', async () => {
    const current = guaranteedRecord(); current.configuration.garantias = [];
    await openGuarantees(current);
    expect(screen.getByText('Aún no hay garantías.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Nombre de la garantía')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Nueva garantía' }));
    expect(screen.getByLabelText('Nombre de la garantía')).toHaveValue('');
    for (const input of within(screen.getByRole('table')).getAllByRole('textbox')) expect(input).toHaveValue('');
    change('Nombre de la garantía', 'Garantía especial');
    save();
    expect((await saved()).configuration.garantias).toEqual([{
      id: expect.stringMatching(/^garantia-[a-f0-9-]{36}$/), nombre: 'Garantía especial', seguroId: null, activo: true, montosPorCategoria: {},
    }]);
  });

  it('agrega, renombra, vincula y desactiva sin cambiar IDs ni otros catálogos y guarda la revisión', async () => {
    const current = guaranteedRecord();
    const { client } = await openGuarantees(current);
    fireEvent.click(screen.getByRole('button', { name: 'Nueva garantía' }));
    const id = (screen.getByLabelText('Tipo de garantía') as HTMLSelectElement).value;
    const name = screen.getByLabelText('Nombre de la garantía');
    name.focus();
    change('Nombre de la garantía', 'Garantía elegida');
    change('Nombre de la garantía', 'Garantía premium');
    expect(name).toHaveFocus();
    expect(screen.getByLabelText('Nombre de la garantía')).toBe(name);
    change('Seguro vinculado a la garantía', 'cobertura');
    change('Garantía de SEDAN', '750000');
    fireEvent.click(screen.getByLabelText('Activar garantía'));
    expect(screen.getByRole('option', { name: 'Garantía premium (inactiva)' })).toHaveValue(id);
    expect(screen.queryByRole('button', { name: /Eliminar/ })).not.toBeInTheDocument();
    save();
    expect(await saved()).toEqual({ expectedRevision: 7, configuration: {
      ...current.configuration, garantias: [...current.configuration.garantias!, {
        id, nombre: 'Garantía premium', seguroId: 'cobertura', activo: false, montosPorCategoria: { sedan: 750000 },
      }],
    } });
    await waitFor(() => expect(client.getQueryData(rentalConfigurationKeys.configuration)).toMatchObject({ revision: 8 }));
    expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeDisabled();
  });

  it('distingue montos ausentes y cero, borra claves al vaciar y permite editar categorías inactivas', async () => {
    const current = guaranteedRecord();
    current.configuration.categorias[6].activo = false;
    current.configuration.categorias.push({ id: 'electrico', nombre: 'ELÉCTRICO', activo: true });
    current.configuration.garantias = [guarantee({ montosPorCategoria: { sedan: 450000, hatchback: 400000 } })];
    await openGuarantees(current);
    expect(screen.getByLabelText('Garantía de ELÉCTRICO')).toHaveValue('');
    expect(screen.getByLabelText('Garantía de PICKUP 2.4')).toHaveValue('');
    const inactive = screen.getByLabelText('Garantía de VAN');
    expect(inactive).toBeEnabled();
    expect(within(inactive.closest('tr')!).getByText('Inactiva')).toBeInTheDocument();
    change('Garantía de SEDAN', '');
    change('Garantía de HATCHBACK', '0');
    change('Garantía de ELÉCTRICO', '600000');
    change('Garantía de VAN', '250000');
    save();
    const input = await saved();
    expect(input.configuration.garantias?.[0].montosPorCategoria).toEqual({ hatchback: 0, electrico: 600000, van: 250000 });
    expect(input.configuration.categorias).toEqual(current.configuration.categorias);
    expect(current.configuration.garantias[0].montosPorCategoria.sedan).toBe(450000);
  });

  it('incluye categorías creadas en el mismo borrador sin asignarles cero automáticamente', async () => {
    await openGuarantees();
    fireEvent.click(screen.getByRole('tab', { name: 'Categorías' }));
    fireEvent.click(screen.getByRole('button', { name: 'Nueva categoría' }));
    change('Nombre de la categoría 9', 'ELÉCTRICO NUEVO');
    fireEvent.click(screen.getByRole('tab', { name: 'Garantías' }));
    expect(screen.getByLabelText('Garantía de ELÉCTRICO NUEVO')).toHaveValue('');
    change('Garantía de ELÉCTRICO NUEVO', '900000');
    save();
    const input = await saved();
    const category = input.configuration.categorias.at(-1)!;
    expect(category.nombre).toBe('ELÉCTRICO NUEVO');
    expect(input.configuration.garantias?.[0].montosPorCategoria).toEqual({ sedan: 400000, [category.id]: 900000 });
  });

  it('selecciona perfiles inactivos, conserva sus montos separados y permite quitar el seguro vinculado', async () => {
    const current = guaranteedRecord();
    current.configuration.garantias!.push(guarantee({
      id: 'anterior', nombre: 'Garantía anterior', seguroId: 'anterior', activo: false, montosPorCategoria: { sedan: 1200000, van: 800000 },
    }));
    await openGuarantees(current);
    change('Garantía de SEDAN', '500000');
    change('Tipo de garantía', 'anterior');
    expect(screen.getByLabelText('Activar garantía')).not.toBeChecked();
    expect(screen.getByLabelText('Garantía de SEDAN')).toHaveValue('1.200.000');
    expect(screen.getByRole('option', { name: 'Seguro anterior (inactivo)' })).toHaveValue('anterior');
    expect(screen.getByLabelText('Seguro vinculado a la garantía')).toHaveValue('anterior');
    change('Seguro vinculado a la garantía', '');
    change('Garantía de SEDAN', '');
    change('Tipo de garantía', 'base');
    expect(screen.getByLabelText('Garantía de SEDAN')).toHaveValue('500.000');
    save();
    expect((await saved()).configuration.garantias).toEqual([
      guarantee({ montosPorCategoria: { sedan: 500000 } }),
      guarantee({ id: 'anterior', nombre: 'Garantía anterior', seguroId: null, activo: false, montosPorCategoria: { van: 800000 } }),
    ]);
  });

  it('valida el nombre obligatorio y los nombres repetidos conservando el perfil creado', async () => {
    await openGuarantees();
    fireEvent.click(screen.getByRole('button', { name: 'Nueva garantía' }));
    const id = (screen.getByLabelText('Tipo de garantía') as HTMLSelectElement).value;
    save();
    expect(await screen.findByText(/Indica el nombre de la garantía/)).toBeInTheDocument();
    change('Nombre de la garantía', '  GÁRANTÍA   BASE ');
    save();
    expect(await screen.findByText(/nombres de garantía repetidos/)).toBeInTheDocument();
    expect(screen.getByLabelText('Tipo de garantía')).toHaveValue(id);
    expect(api.put).not.toHaveBeenCalled();
    change('Nombre de la garantía', 'Garantía válida');
    save();
    expect((await saved()).configuration.garantias?.[1]).toMatchObject({ id, nombre: 'Garantía válida', montosPorCategoria: {} });
  });

  it.each<Action[][]>([[['read']], [['read', 'create']]])('consulta todos los perfiles sin editar con permisos %j', async (actions) => {
    signInConfigUI(actions);
    const current = guaranteedRecord();
    current.configuration.garantias!.push(guarantee({ id: 'segunda', nombre: 'Garantía inactiva', activo: false }));
    await openGuarantees(current);
    expect(screen.getByLabelText('Tipo de garantía')).toBeEnabled();
    change('Tipo de garantía', 'segunda');
    expect(screen.getByLabelText('Nombre de la garantía')).toHaveValue('Garantía inactiva');
    for (const control of screen.getAllByRole('textbox')) expect(control).toBeDisabled();
    expect(screen.getByLabelText('Seguro vinculado a la garantía')).toBeDisabled();
    expect(screen.getByLabelText('Activar garantía')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Nueva garantía' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Guardar configuración' })).not.toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
  });

  it('descarta solo después de confirmar y carga el catálogo y la revisión actuales', async () => {
    await openGuarantees();
    fireEvent.click(screen.getByRole('button', { name: 'Nueva garantía' }));
    change('Nombre de la garantía', 'Borrador');
    change('Garantía de SEDAN', '900000');
    fireEvent.click(screen.getByRole('button', { name: 'Descartar edición' }));
    fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' }));
    expect(screen.getByLabelText('Nombre de la garantía')).toHaveValue('Borrador');
    expect(api.get).toHaveBeenCalledTimes(1);
    const current = guaranteedRecord(); current.revision = 9;
    current.configuration.garantias = [guarantee({ id: 'actual', nombre: 'Garantía guardada', montosPorCategoria: { sedan: 650000 } })];
    vi.mocked(api.get).mockResolvedValue(configUIResponse(current));
    fireEvent.click(screen.getByRole('button', { name: 'Descartar edición' }));
    fireEvent.click(screen.getByRole('button', { name: 'Descartar y cargar' }));
    await waitFor(() => expect(screen.getByLabelText('Nombre de la garantía')).toHaveValue('Garantía guardada'));
    expect(screen.getByLabelText('Tipo de garantía')).toHaveValue('actual');
    expect(screen.getByLabelText('Garantía de SEDAN')).toHaveValue('650.000');
    expect(screen.getByText('Versión 9')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeDisabled();
    expect(api.put).not.toHaveBeenCalled();
  });

  it('conserva el borrador y la revisión original al recibir un conflicto', async () => {
    vi.mocked(api.put).mockRejectedValue(configUIConflict());
    await openGuarantees();
    change('Nombre de la garantía', 'Mi garantía');
    change('Garantía de SEDAN', '700000');
    save();
    expect(await screen.findByText('Otra persona actualizó la configuración.')).toBeInTheDocument();
    expect(screen.getByLabelText('Nombre de la garantía')).toHaveValue('Mi garantía');
    expect(screen.getByLabelText('Garantía de SEDAN')).toHaveValue('700.000');
    expect((await saved()).expectedRevision).toBe(7);
    expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeDisabled();
    change('Garantía de VAN', '800000');
    expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeDisabled();
    expect(api.put).toHaveBeenCalledTimes(1);
  });

  it('protege el cierre, bloquea controles al guardar y reintenta sin cambiar IDs después de un fallo', async () => {
    let rejectSave!: (reason: Error) => void;
    vi.mocked(api.put).mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectSave = reject; }));
    const onClose = vi.fn();
    await openGuarantees(guaranteedRecord(), onClose);
    fireEvent.click(screen.getByRole('button', { name: 'Nueva garantía' }));
    change('Nombre de la garantía', 'Garantía pendiente');
    change('Garantía de HATCHBACK', '0');
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByRole('alertdialog', { name: 'Descartar edición' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' }));
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    for (const control of screen.getAllByRole('textbox')) expect(control).toBeDisabled();
    for (const control of screen.getAllByRole('combobox')) expect(control).toBeDisabled();
    expect(screen.getByLabelText('Activar garantía')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    fireEvent.keyDown(document, { key: 'Escape' }); expect(onClose).not.toHaveBeenCalled();
    await act(async () => { rejectSave(new Error('offline')); });
    expect(await screen.findByText(/Tus cambios se conservan/)).toBeInTheDocument();
    expect(screen.getByLabelText('Nombre de la garantía')).toHaveValue('Garantía pendiente');
    expect(screen.getByLabelText('Garantía de HATCHBACK')).toHaveValue('0');
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.put).mock.calls[1][1]).toEqual(vi.mocked(api.put).mock.calls[0][1]);
  });

  it('permite guardar un perfil sin montos cuando no hay categorías', async () => {
    const current = guaranteedRecord(); current.configuration.categorias = []; current.configuration.garantias = [];
    await openGuarantees(current);
    fireEvent.click(screen.getByRole('button', { name: 'Nueva garantía' }));
    change('Nombre de la garantía', 'Garantía futura');
    expect(screen.getByText('Aún no hay categorías.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    save();
    expect((await saved()).configuration.garantias?.[0]).toMatchObject({ nombre: 'Garantía futura', montosPorCategoria: {} });
  });
});
