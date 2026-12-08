import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { configUIConflict, configUIRecord, configUIResponse, mountConfigUI, signInConfigUI } from './configUI-fixtures';
import { rentalConfigurationKeys } from '../../../hooks/useRentalConfiguration';
import { api } from '../../../lib/api';
import RentalConfigurationPanel from '../RentalConfigurationPanel';

import type { Action, RentalConfigurationRecord, RentalInsuranceType, UpdateRentalConfiguration } from '@unithor/shared';

vi.mock('../../../lib/api', () => ({
  api: { get: vi.fn(), put: vi.fn(), post: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn(),
}));

const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }));
const insurance = (values: Partial<RentalInsuranceType> = {}): RentalInsuranceType => ({
  id: 'cobertura', nombre: 'Seguro base', descripcion: 'Descripción original', activo: true, precio: 2000, cobro: 'unico', ...values,
});
function insuredRecord(): RentalConfigurationRecord {
  const current = configUIRecord();
  current.configuration.seguros = [insurance()];
  return current;
}
function genericInsuranceRecord(): RentalConfigurationRecord {
  const current = insuredRecord();
  current.configuration.conceptos.splice(2, 0, {
    id: 'seguro-heredado', nombre: 'Seguro adicional heredado', categoria: 'seguro', precio: 4500, cobro: 'diario', activo: true,
  });
  current.configuration.tarifas[0].conceptos.entrega = 1800;
  current.configuration.tarifas[0].incluidos.push('seguro-heredado');
  return current;
}
async function openInsurances(current: RentalConfigurationRecord = configUIRecord()) {
  vi.mocked(api.get).mockResolvedValue(configUIResponse(current));
  const view = mountConfigUI(<RentalConfigurationPanel />);
  fireEvent.click(screen.getByRole('tab', { name: 'Seguros' }));
  await screen.findByRole('heading', { name: 'Seguros' });
  return view;
}
async function saved() {
  await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
  return vi.mocked(api.put).mock.calls[0][1] as UpdateRentalConfiguration;
}

describe('Rent a Car · configuración de seguros', () => {
  beforeEach(() => {
    vi.resetAllMocks(); signInConfigUI();
    vi.mocked(api.put).mockImplementation(async (_url, body) => {
      const input = body as UpdateRentalConfiguration;
      return configUIResponse({ ...configUIRecord(), revision: input.expectedRevision + 1, configuration: input.configuration });
    });
  });

  it.each([true, false])('oculta precios e incluidos del grupo genérico Seguro con catálogo activo=%s conservando su JSON', async (active) => {
    const current = genericInsuranceRecord();
    current.configuration.seguros[0].activo = active;
    await openInsurances(current);
    fireEvent.click(screen.getByRole('tab', { name: 'Tarifas' }));
    fireEvent.click(screen.getByText('Conceptos y precios'));
    for (const name of ['Cobertura', 'Seguro adicional heredado']) {
      expect(screen.queryByLabelText(`Precio de ${name} en la tarifa 1`)).not.toBeInTheDocument();
      expect(screen.queryByLabelText(`Incluir ${name} en la tarifa 1`)).not.toBeInTheDocument();
    }
    expect(screen.getByText('1 con precio propio · 1 incluidos')).toBeInTheDocument();
    change(`Precio de ${current.configuration.conceptos.find((concept) => concept.id === 'entrega')!.nombre} en la tarifa 1`, '8800');
    fireEvent.click(screen.getByLabelText('Incluir Extra en la tarifa 1'));
    save();
    const expected = structuredClone(current.configuration);
    expected.tarifas[0].conceptos.entrega = 8800;
    expected.tarifas[0].incluidos = ['seguro-heredado'];
    expect((await saved()).configuration).toEqual(expected);
  });

  it('oculta filas y opción Seguro en conceptos sin desplazar los índices originales ni borrar datos guardados', async () => {
    const current = genericInsuranceRecord();
    await openInsurances(current);
    fireEvent.click(screen.getByRole('tab', { name: 'Conceptos y extras' }));
    expect(screen.queryByLabelText('Nombre del concepto 1')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Nombre del concepto 3')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Nombre del concepto 2')).toHaveValue('Extra');
    expect(screen.getByLabelText('Nombre del concepto 4')).toHaveValue(current.configuration.conceptos[3].nombre);
    change('Nombre del concepto 2', 'Extra editado');
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo concepto' }));
    change('Nombre del concepto 6', 'Concepto nuevo');
    const category = screen.getByLabelText('Categoría de Concepto nuevo');
    expect(within(category).queryByRole('option', { name: 'Seguro' })).not.toBeInTheDocument();
    change('Categoría de Concepto nuevo', 'devolucion');
    change('Precio de Concepto nuevo', '3200');
    save();
    const expected = structuredClone(current.configuration);
    expected.conceptos[1].nombre = 'Extra editado';
    expected.conceptos.push({ id: expect.stringMatching(/^concepto-/), nombre: 'Concepto nuevo', categoria: 'devolucion', cobro: 'unico', precio: 3200, activo: true });
    expect((await saved()).configuration).toEqual(expected);
  });

  it('mantiene filas, opción Seguro y controles de tarifas cuando el catálogo de seguros está vacío', async () => {
    const current = genericInsuranceRecord(); current.configuration.seguros = [];
    await openInsurances(current);
    fireEvent.click(screen.getByRole('tab', { name: 'Conceptos y extras' }));
    expect(screen.getByLabelText('Nombre del concepto 1')).toHaveValue('Cobertura');
    expect(screen.getByLabelText('Nombre del concepto 3')).toHaveValue('Seguro adicional heredado');
    expect(within(screen.getByLabelText('Categoría de Seguro adicional heredado')).getByRole('option', { name: 'Seguro' })).toBeInTheDocument();
    change('Nombre del concepto 2', 'Extra conservado');
    fireEvent.click(screen.getByRole('tab', { name: 'Tarifas' }));
    fireEvent.click(screen.getByText('Conceptos y precios'));
    expect(screen.getByLabelText('Precio de Cobertura en la tarifa 1')).toHaveValue('2.500');
    expect(screen.getByLabelText('Incluir Seguro adicional heredado en la tarifa 1')).toBeChecked();
    save();
    const expected = structuredClone(current.configuration); expected.conceptos[1].nombre = 'Extra conservado';
    expect((await saved()).configuration).toEqual(expected);
  });

  it('abre un catálogo vacío sin inventar tipos ni precios y exige nombre al crear', async () => {
    await openInsurances();
    expect(screen.getByText('Aún no hay seguros.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Nombre del seguro 1')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo seguro' }));
    expect(screen.getByLabelText('Nombre del seguro 1')).toHaveValue('');
    expect(screen.getByLabelText('Precio del seguro 1')).toHaveValue('0');
    save();
    expect(await screen.findByText(/Indica el nombre del seguro/)).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
  });

  it('crea un seguro con UUID, descripción, precio, cobro diario y deducible de texto', async () => {
    const current = configUIRecord();
    const { client } = await openInsurances(current);
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo seguro' }));
    change('Nombre del seguro 1', 'Protección elegida');
    change('Descripción del seguro 1', 'Condiciones acordadas');
    change('Precio del seguro 1', '3500');
    change('Cobro del seguro 1', 'diario');
    change('Deducible del seguro 1', '10% con mínimo acordado');
    save();
    const input = await saved();
    expect(input.expectedRevision).toBe(7);
    expect(input.configuration).toEqual({ ...current.configuration, seguros: [{
      id: expect.stringMatching(/^seguro-[a-f0-9-]{36}$/), nombre: 'Protección elegida', descripcion: 'Condiciones acordadas',
      precio: 3500, cobro: 'diario', activo: true, deducible: '10% con mínimo acordado',
    }] });
    await waitFor(() => expect(client.getQueryData(rentalConfigurationKeys.configuration)).toMatchObject({ revision: 8 }));
    expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeDisabled();
  });

  it('renombra, ordena y desactiva conservando IDs y campos opcionales sin eliminación física', async () => {
    const current = insuredRecord();
    current.configuration.seguros.push(insurance({ id: 'segunda', nombre: 'Segundo seguro', cobro: 'diario', categorias: ['suv-m'], preciosPorCategoria: { 'suv-m': 0 } }));
    await openInsurances(current);
    expect(screen.queryByRole('button', { name: /Eliminar/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Subir Seguro base' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Bajar Segundo seguro' })).toBeDisabled();
    const name = screen.getByLabelText('Nombre del seguro 1');
    name.focus();
    fireEvent.change(name, { target: { value: 'Cobertura renombrada' } });
    expect(name).toHaveFocus();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Activar Cobertura renombrada' }));
    fireEvent.click(screen.getByRole('button', { name: 'Bajar Cobertura renombrada' }));
    expect(screen.getByLabelText('Nombre del seguro 2')).toBe(name);
    save();
    expect((await saved()).configuration.seguros).toEqual([
      current.configuration.seguros[1], { ...current.configuration.seguros[0], nombre: 'Cobertura renombrada', activo: false },
    ]);
  });

  it('limita aplicabilidad por IDs y admite overrides de cero y herencia sin override', async () => {
    await openInsurances(insuredRecord());
    fireEvent.click(screen.getByText('Categorías y precios'));
    change('Aplicación del seguro 1', 'selected');
    for (const category of configUIRecord().configuration.categorias.filter((entry) => !['sedan', 'suv-m'].includes(entry.id))) {
      fireEvent.click(screen.getByLabelText(`Aplicar ${category.nombre} en el seguro 1`));
    }
    change('Precio de SEDAN en el seguro 1', '2700');
    change('Precio de SUV M en el seguro 1', '0');
    expect(screen.getByLabelText('Precio de VAN en el seguro 1')).toBeDisabled();
    expect(screen.getByLabelText('Precio de SEDAN en el seguro 1')).toHaveValue('2.700');
    save();
    expect((await saved()).configuration.seguros[0]).toEqual(insurance({ categorias: ['sedan', 'suv-m'], preciosPorCategoria: { sedan: 2700, 'suv-m': 0 } }));
  });

  it('retira overrides de categorías excluidas y permite volver a todas conservando el precio cero', async () => {
    const current = insuredRecord();
    Object.assign(current.configuration.seguros[0], { categorias: ['sedan', 'suv-m'], preciosPorCategoria: { sedan: 2100, 'suv-m': 0 }, deducible: 'Texto anterior' });
    await openInsurances(current);
    fireEvent.click(screen.getByText('Categorías y precios'));
    fireEvent.click(screen.getByLabelText('Aplicar SEDAN en el seguro 1'));
    expect(screen.getByLabelText('Precio de SEDAN en el seguro 1')).toHaveValue('');
    expect(screen.getByLabelText('Aplicar SUV M en el seguro 1')).toBeDisabled();
    change('Aplicación del seguro 1', 'all');
    change('Deducible del seguro 1', '');
    save();
    expect((await saved()).configuration.seguros[0]).toEqual(insurance({ preciosPorCategoria: { 'suv-m': 0 } }));
  });

  it('permite un override con aplicación general y volver al precio general vaciando el campo', async () => {
    const current = insuredRecord();
    current.configuration.seguros[0].preciosPorCategoria = { sedan: 3000, 'suv-m': 0 };
    await openInsurances(current);
    fireEvent.click(screen.getByText('Categorías y precios'));
    expect(screen.getByLabelText('Aplicación del seguro 1')).toHaveValue('all');
    expect(screen.getByLabelText('Precio de SEDAN en el seguro 1')).toBeEnabled();
    change('Precio de SEDAN en el seguro 1', '');
    change('Precio de VAN en el seguro 1', '1800');
    save();
    expect((await saved()).configuration.seguros[0].preciosPorCategoria).toEqual({ 'suv-m': 0, van: 1800 });
  });

  it('permite crear con catálogo de categorías vacío y conserva la aplicación general', async () => {
    const current = configUIRecord(); current.configuration.categorias = [];
    await openInsurances(current);
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo seguro' }));
    change('Nombre del seguro 1', 'Seguro definido');
    fireEvent.click(screen.getByText('Categorías y precios'));
    expect(within(screen.getByLabelText('Aplicación del seguro 1')).getByRole('option', { name: 'Categorías específicas' })).toBeDisabled();
    save();
    const input = await saved();
    expect(input.configuration.categorias).toEqual([]);
    expect(input.configuration.seguros[0]).toMatchObject({ nombre: 'Seguro definido', precio: 0 });
  });

  it('rechaza nombres repetidos normalizando acentos, espacios y mayúsculas', async () => {
    await openInsurances(insuredRecord());
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo seguro' }));
    change('Nombre del seguro 2', '  séguro   BASE '); save();
    expect(await screen.findByText(/nombres de seguro repetidos/)).toBeInTheDocument();
    expect(screen.getByLabelText('Nombre del seguro 2')).toHaveValue('  séguro   BASE ');
    expect(api.put).not.toHaveBeenCalled();
  });

  it.each<Action[][]>([[['read']], [['read', 'create']]])('consulta sin editar con permisos %j', async (actions) => {
    signInConfigUI(actions);
    await openInsurances(insuredRecord());
    fireEvent.click(screen.getByText('Categorías y precios'));
    for (const control of screen.getAllByRole('textbox')) expect(control).toBeDisabled();
    for (const control of screen.getAllByRole('combobox')) expect(control).toBeDisabled();
    for (const control of screen.getAllByRole('checkbox')) expect(control).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Nuevo seguro' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Guardar configuración' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Tarifas' }));
    expect(screen.getByLabelText('Categoría de la tarifa 1')).toBeDisabled();
    expect(screen.getByLabelText('Seguro incluido de la tarifa 1')).toBeDisabled();
    expect(api.put).not.toHaveBeenCalled();
  });

  it('conserva referencias al desactivar un seguro incluido y permite reactivarlo', async () => {
    const current = insuredRecord();
    Object.assign(current.configuration.tarifas[0], { categoriaRentacar: 'sedan', seguroIncluidoId: 'cobertura', seguroObligatorio: true });
    await openInsurances(current);
    fireEvent.click(screen.getByLabelText('Activar Seguro base'));
    fireEvent.click(screen.getByRole('tab', { name: 'Tarifas' }));
    expect(screen.getByLabelText('Seguro incluido de la tarifa 1')).toHaveValue('cobertura');
    expect(screen.getByRole('option', { name: 'Seguro base (inactivo)' })).toBeDisabled();
    save();
    const input = await saved();
    expect(input.configuration.seguros).toEqual([insurance({ activo: false })]);
    expect(input.configuration.tarifas).toEqual(current.configuration.tarifas);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeDisabled());
    fireEvent.click(screen.getByRole('tab', { name: 'Seguros' }));
    fireEvent.click(screen.getByLabelText('Activar Seguro base'));
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2));
    expect((vi.mocked(api.put).mock.calls[1][1] as UpdateRentalConfiguration).configuration.seguros).toEqual([insurance()]);
  });

  it('mantiene un borrador común y la revisión original ante conflicto hasta confirmar la recarga', async () => {
    const current = insuredRecord();
    vi.mocked(api.put).mockRejectedValue(configUIConflict());
    const { client } = await openInsurances(current);
    change('Nombre del seguro 1', 'Mi cobertura');
    fireEvent.click(screen.getByRole('tab', { name: 'Tarifas' }));
    change('Categoría de la tarifa 1', 'sedan');
    change('Seguro incluido de la tarifa 1', 'cobertura');
    fireEvent.click(screen.getByRole('tab', { name: 'Categorías' }));
    change('Nombre de la categoría 1', 'Sedán actualizado');
    const server = insuredRecord(); server.revision = 9;
    server.configuration.seguros[0].nombre = 'Cobertura servidor';
    await act(async () => { client.setQueryData(rentalConfigurationKeys.configuration, server); });
    fireEvent.click(screen.getByRole('tab', { name: 'Seguros' }));
    expect(screen.getByLabelText('Nombre del seguro 1')).toHaveValue('Mi cobertura');
    save();
    expect(await screen.findByText('Otra persona actualizó la configuración.')).toBeInTheDocument();
    const input = await saved();
    expect(input.expectedRevision).toBe(7);
    expect(input.configuration.tarifas[0]).toMatchObject({ categoriaRentacar: 'sedan', seguroIncluidoId: 'cobertura' });
    expect(input.configuration.categorias[0]).toMatchObject({ id: 'sedan', nombre: 'Sedán actualizado' });
    change('Descripción del seguro 1', 'Conservar borrador');
    fireEvent.click(screen.getByRole('button', { name: 'Cargar versión actual' }));
    fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' }));
    expect(screen.getByLabelText('Descripción del seguro 1')).toHaveValue('Conservar borrador');
    vi.mocked(api.get).mockResolvedValue(configUIResponse(server));
    fireEvent.click(screen.getByRole('button', { name: 'Cargar versión actual' }));
    fireEvent.click(screen.getByRole('button', { name: 'Descartar y cargar' }));
    await waitFor(() => expect(screen.getByLabelText('Nombre del seguro 1')).toHaveValue('Cobertura servidor'));
    expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeDisabled();
  });

  it('bloquea edición y cierre al guardar y reintenta sin cambiar IDs tras fallo de red', async () => {
    let rejectSave!: (reason: Error) => void;
    vi.mocked(api.put).mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectSave = reject; }));
    vi.mocked(api.get).mockResolvedValue(configUIResponse(insuredRecord()));
    const onClose = vi.fn();
    mountConfigUI(<RentalConfigurationPanel onClose={onClose} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Seguros' }));
    await screen.findByLabelText('Nombre del seguro 1');
    change('Nombre del seguro 1', 'Cobertura pendiente');
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText('Nombre del seguro 1')).toBeDisabled();
    expect(screen.getByLabelText('Activar Cobertura pendiente')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    fireEvent.keyDown(document, { key: 'Escape' }); expect(onClose).not.toHaveBeenCalled();
    await act(async () => { rejectSave(new Error('offline')); });
    expect(await screen.findByText(/Tus cambios se conservan/)).toBeInTheDocument();
    expect(screen.getByLabelText('Nombre del seguro 1')).toHaveValue('Cobertura pendiente');
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.put).mock.calls[1][1]).toEqual(vi.mocked(api.put).mock.calls[0][1]);
  });
});
