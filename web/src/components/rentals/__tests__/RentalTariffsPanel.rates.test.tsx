import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { configUIRecord, configUIResponse, mountConfigUI, signInConfigUI } from './configUI-fixtures';
import { api } from '../../../lib/api';
import RentalTariffsPanel from '../RentalTariffsPanel';

import type { RentalConfigurationRecord, UpdateRentalConfiguration } from '@unithor/shared';

vi.mock('../../../lib/api', () => ({
  api: { get: vi.fn(), put: vi.fn(), post: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn(),
}));

const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Guardar tarifas' }));
async function saved() {
  await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
  return (vi.mocked(api.put).mock.calls[0][1] as UpdateRentalConfiguration).configuration;
}
async function openRates(current: RentalConfigurationRecord = configUIRecord()) {
  vi.mocked(api.get).mockResolvedValue(configUIResponse(current));
  mountConfigUI(<RentalTariffsPanel />);
  fireEvent.click(await screen.findByRole('button', { name: 'Vista detallada' }));
  await screen.findByLabelText('Nombre de la tarifa 1');
}
function addRate() {
  fireEvent.click(screen.getByRole('button', { name: 'Nueva tarifa' }));
  change('Nombre de la tarifa 2', 'Tarifa nueva');
  change('Precio por 24 horas de la tarifa 2', '50000');
}

describe('Rent a Car · configuración de tarifas por categoría', () => {
  beforeEach(() => {
    vi.resetAllMocks(); signInConfigUI();
    vi.mocked(api.put).mockImplementation(async (_url, body) => {
      const input = body as UpdateRentalConfiguration;
      return configUIResponse({ ...configUIRecord(), revision: input.expectedRevision + 1, configuration: input.configuration });
    });
  });

  it('edita una tarifa antigua sin añadir campos opcionales ni perder tipo, tamaño o conceptos', async () => {
    const current = configUIRecord();
    current.configuration.tarifas[0].tamano = 'M';
    await openRates(current);
    expect(screen.getByLabelText('Tipo de vehículo de la tarifa 1')).toHaveValue('SEDAN');
    expect(screen.getByLabelText('Tamaño de la tarifa 1')).toHaveValue('M');
    expect(screen.getByLabelText('Modo de precio de la tarifa 1')).toHaveValue('fijo');
    change('Nombre de la tarifa 1', 'Tarifa conservada');
    save();
    const configuration = await saved();
    expect(configuration.tarifas[0]).toEqual({ ...current.configuration.tarifas[0], nombre: 'Tarifa conservada' });
    expect(configuration.seguros).toEqual([]);
  });

  it('crea por ID de categoría y muestra el nombre actualizado de la categoría', async () => {
    const current = configUIRecord();
    current.configuration.categorias.find((category) => category.id === 'suv-l')!.nombre = 'SUV familiar';
    await openRates(current); addRate();
    change('Categoría de la tarifa 2', 'suv-l');
    expect(screen.queryByLabelText('Tipo de vehículo de la tarifa 2')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Tamaño de la tarifa 2')).not.toBeInTheDocument();
    expect(await screen.findByText('SUV familiar · Activa')).toBeInTheDocument();
    save();
    const configuration = await saved();
    expect(configuration.tarifas[1]).toMatchObject({
      id: expect.stringMatching(/^tarifa-[a-f0-9-]{36}$/), categoriaRentacar: 'suv-l', tipoVehiculo: '', tamano: null,
      modoPrecio: 'fijo', precioDiario: 50000,
    });
    expect(configuration.tarifas[0]).toEqual(configUIRecord().configuration.tarifas[0]);
  });

  it('permite una tarifa de respaldo para todas las categorías', async () => {
    await openRates(); addRate();
    expect(screen.getByLabelText('Categoría de la tarifa 2')).toHaveValue('');
    expect(screen.queryByLabelText('Tipo de vehículo de la tarifa 2')).not.toBeInTheDocument();
    save();
    expect((await saved()).tarifas[1]).toMatchObject({ categoriaRentacar: null, tipoVehiculo: '', tamano: null, precioDiario: 50000 });
  });

  it.each(['suv-m', '*'])('convierte un grupo antiguo al seleccionar %s y deja de aplicar tipo y tamaño', async (category) => {
    await openRates();
    change('Categoría de la tarifa 1', category);
    expect(screen.queryByLabelText('Tipo de vehículo de la tarifa 1')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Tamaño de la tarifa 1')).not.toBeInTheDocument();
    save();
    expect((await saved()).tarifas[0]).toMatchObject({ categoriaRentacar: category === '*' ? null : category, tipoVehiculo: '', tamano: null });
  });

  it('conserva la categoría inactiva seleccionada y bloquea nuevas selecciones de ella', async () => {
    const current = configUIRecord();
    current.configuration.categorias[0].activo = false;
    current.configuration.tarifas[0].categoriaRentacar = 'sedan';
    await openRates(current); addRate();
    const selected = screen.getByLabelText('Categoría de la tarifa 1');
    expect(selected).toHaveValue('sedan');
    expect(within(screen.getByLabelText('Categoría de la tarifa 2')).getByRole('option', { name: 'SEDAN (inactiva)' })).toBeDisabled();
    save();
    expect((await saved()).tarifas[0].categoriaRentacar).toBe('sedan');
  });

  it('calcula y envía el precio diario redondeado al editar base y factor', async () => {
    await openRates();
    change('Modo de precio de la tarifa 1', 'factor');
    change('Precio base de la tarifa 1', '10001');
    change('Factor de la tarifa 1', '1.25');
    expect(screen.getByLabelText('Precio por 24 horas de la tarifa 1')).toHaveTextContent('12.501');
    change('Factor de la tarifa 1', '1.5');
    expect(screen.getByLabelText('Precio por 24 horas de la tarifa 1')).toHaveTextContent('15.002');
    save();
    expect((await saved()).tarifas[0]).toMatchObject({ modoPrecio: 'factor', precioBase: 10001, factor: 1.5, precioDiario: 15002 });
  });

  it('permite volver a fijo desde una base incompleta y guardar un precio editable', async () => {
    await openRates();
    change('Modo de precio de la tarifa 1', 'factor');
    change('Precio base de la tarifa 1', '');
    change('Factor de la tarifa 1', '0');
    change('Modo de precio de la tarifa 1', 'fijo');
    change('Precio por 24 horas de la tarifa 1', '48000');
    expect(screen.queryByLabelText('Precio base de la tarifa 1')).not.toBeInTheDocument();
    save();
    const card = (await saved()).tarifas[0];
    expect(card).toMatchObject({ modoPrecio: 'fijo', precioDiario: 48000 });
    expect(card).not.toHaveProperty('precioBase');
    expect(card).not.toHaveProperty('factor');
  });

  it('guarda sugerencias de porcentaje y monto con un último rango sin límite sin cambiar el precio diario', async () => {
    await openRates();
    expect(screen.queryByLabelText(/Precio semanal/)).not.toBeInTheDocument();
    change('Precio mensual en UF de la tarifa 1', '40,25');
    fireEvent.click(screen.getByText('Descuentos sugeridos'));
    fireEvent.click(screen.getByRole('button', { name: 'Añadir descuento a la tarifa 1' }));
    change('Desde día del descuento 1 de la tarifa 1', '3');
    change('Hasta día del descuento 1 de la tarifa 1', '6');
    change('Valor del descuento 1 de la tarifa 1', '12.5');
    fireEvent.click(screen.getByRole('button', { name: 'Añadir descuento a la tarifa 1' }));
    expect(screen.getByLabelText('Desde día del descuento 2 de la tarifa 1')).toHaveValue(7);
    expect(screen.getByLabelText('Hasta día del descuento 2 de la tarifa 1')).toHaveValue(null);
    change('Tipo del descuento 2 de la tarifa 1', 'monto');
    change('Valor del descuento 2 de la tarifa 1', '35000');
    save();
    const card = (await saved()).tarifas[0];
    expect(card).toMatchObject({ precioDiario: 42000, precioMensualUF: 40.25 });
    expect(card.descuentos).toEqual([
      { desdeDias: 3, hastaDias: 6, tipo: 'porcentaje', valor: 12.5 }, { desdeDias: 7, hastaDias: null, tipo: 'monto', valor: 35000 },
    ]);
    expect(card).not.toHaveProperty('tramos');
  });

  it('rechaza solapamientos antes de enviar y permite corregir eliminando la regla', async () => {
    await openRates();
    fireEvent.click(screen.getByText('Descuentos sugeridos'));
    fireEvent.click(screen.getByRole('button', { name: 'Añadir descuento a la tarifa 1' }));
    change('Valor del descuento 1 de la tarifa 1', '10');
    fireEvent.click(screen.getByRole('button', { name: 'Añadir descuento a la tarifa 1' }));
    change('Valor del descuento 2 de la tarifa 1', '15');
    save();
    expect(await screen.findByText(/no superponerse/)).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar descuento 2 de la tarifa 1' }));
    save();
    expect((await saved()).tarifas[0].descuentos).toEqual([{ desdeDias: 1, hastaDias: null, tipo: 'porcentaje', valor: 10 }]);
  });

  it('muestra las sugerencias heredadas y conserva sus datos sin crear descuentos al editar otro campo', async () => {
    const current = configUIRecord();
    Object.assign(current.configuration.tarifas[0], {
      precioSemanal: 250000, precioMensualUF: 40,
      tramos: [{ desdeDias: 3, hastaDias: null, precioDiario: 39000 }],
    });
    await openRates(current);
    fireEvent.click(screen.getByText('Descuentos sugeridos'));
    expect(screen.getByRole('table', { name: 'Sugerencias heredadas de la tarifa 1' })).toHaveTextContent('$3.000');
    expect(screen.queryByRole('table', { name: 'Tramos de la tarifa 1' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Precio semanal/)).not.toBeInTheDocument();
    change('Nombre de la tarifa 1', 'Conservar reglas');
    save();
    const card = (await saved()).tarifas[0];
    expect(card).toEqual({ ...current.configuration.tarifas[0], nombre: 'Conservar reglas' });
    expect(card).not.toHaveProperty('descuentos');
  });

  it('reemplaza las sugerencias heredadas explícitamente y permite desactivarlas guardando una lista vacía', async () => {
    const current = configUIRecord();
    current.configuration.tarifas[0].tramos = [{ desdeDias: 3, hastaDias: null, precioDiario: 39000 }];
    await openRates(current);
    fireEvent.click(screen.getByText('Descuentos sugeridos'));
    fireEvent.click(screen.getByRole('button', { name: 'Reemplazar sugerencias heredadas de la tarifa 1' }));
    expect(screen.getByLabelText('Valor del descuento 1 de la tarifa 1')).toHaveValue(7.14);
    expect(screen.getByLabelText('Tipo del descuento 1 de la tarifa 1')).toHaveValue('porcentaje');
    expect(screen.queryByRole('table', { name: 'Sugerencias heredadas de la tarifa 1' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar descuento 1 de la tarifa 1' }));
    save();
    const card = (await saved()).tarifas[0];
    expect(card.descuentos).toEqual([]);
    expect(card.tramos).toEqual(current.configuration.tarifas[0].tramos);
    expect(card.precioDiario).toBe(42000);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar tarifas' })).toBeDisabled());
    expect(screen.queryByRole('table', { name: 'Sugerencias heredadas de la tarifa 1' })).not.toBeInTheDocument();
  });

  it('muestra las sugerencias en solo lectura sin permitir cambios', async () => {
    signInConfigUI(['read']);
    const current = configUIRecord();
    current.configuration.tarifas[0].descuentos = [{ desdeDias: 3, hastaDias: null, tipo: 'monto', valor: 10000 }];
    await openRates(current);
    fireEvent.click(screen.getByText('Descuentos sugeridos'));
    expect(screen.getByLabelText('Valor del descuento 1 de la tarifa 1')).toBeDisabled();
    expect(screen.getByLabelText('Desde día del descuento 1 de la tarifa 1')).toBeDisabled();
    expect(screen.getByLabelText('Tipo del descuento 1 de la tarifa 1')).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Añadir descuento|Eliminar descuento/ })).not.toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
  });

  it('selecciona un seguro aplicable y obligatorio y bloquea opciones inactivas o de otra categoría', async () => {
    const current = configUIRecord();
    current.configuration.tarifas[0].categoriaRentacar = 'sedan';
    current.configuration.seguros = [
      { id: 'seguro-sedan', nombre: 'Seguro sedán', descripcion: '', activo: true, precio: 1500, cobro: 'diario', categorias: ['sedan'] },
      { id: 'seguro-suv', nombre: 'Seguro SUV', descripcion: '', activo: true, precio: 2000, cobro: 'unico', categorias: ['suv-m'] },
      { id: 'seguro-inactivo', nombre: 'Seguro inactivo', descripcion: '', activo: false, precio: 1000, cobro: 'unico' },
    ];
    await openRates(current);
    const select = screen.getByLabelText('Seguro incluido de la tarifa 1');
    expect(within(select).getByRole('option', { name: 'Seguro sedán' })).toBeEnabled();
    expect(within(select).getByRole('option', { name: 'Seguro SUV (otra categoría)' })).toBeDisabled();
    expect(within(select).getByRole('option', { name: 'Seguro inactivo (inactivo)' })).toBeDisabled();
    change('Seguro incluido de la tarifa 1', 'seguro-sedan');
    fireEvent.click(screen.getByLabelText('Seguro obligatorio de la tarifa 1'));
    save();
    expect((await saved()).tarifas[0]).toMatchObject({ seguroIncluidoId: 'seguro-sedan', seguroObligatorio: true });
  });

  it('valida el seguro incluido al cambiar la categoría sin borrar silenciosamente la selección', async () => {
    const current = configUIRecord();
    Object.assign(current.configuration.tarifas[0], { categoriaRentacar: 'sedan', seguroIncluidoId: 'seguro-sedan' });
    current.configuration.seguros = [{ id: 'seguro-sedan', nombre: 'Seguro sedán', descripcion: '', activo: true, precio: 1500, cobro: 'diario', categorias: ['sedan'] }];
    await openRates(current);
    change('Categoría de la tarifa 1', 'suv-m'); save();
    expect(await screen.findByText(/El seguro incluido no aplica/)).toBeInTheDocument();
    expect(screen.getByLabelText('Seguro incluido de la tarifa 1')).toHaveValue('seguro-sedan');
    expect(api.put).not.toHaveBeenCalled();
    change('Seguro incluido de la tarifa 1', ''); save();
    expect((await saved()).tarifas[0].seguroIncluidoId).toBeNull();
  });

  it('crea una tarifa por categoría con conceptos incluidos', async () => {
    const current = configUIRecord(); current.configuration.tarifas = [];
    current.configuration.conceptos.push({
      id: 'concepto-silla', nombre: 'Silla infantil', categoria: 'extra', cobro: 'diario', precio: 3000, activo: true,
    });
    vi.mocked(api.get).mockResolvedValue(configUIResponse(current));
    mountConfigUI(<RentalTariffsPanel />);
    fireEvent.click(await screen.findByRole('button', { name: 'Vista detallada' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Nueva tarifa' }));
    change('Nombre de la tarifa 1', 'SUV L');
    change('Categoría de la tarifa 1', 'suv-l');
    change('Precio por 24 horas de la tarifa 1', '70000');
    fireEvent.click(screen.getByText(/Conceptos y precios/));
    fireEvent.click(screen.getByLabelText('Incluir Silla infantil en la tarifa 1'));
    save();
    expect((await saved()).tarifas[0]).toMatchObject({
      nombre: 'SUV L', categoriaRentacar: 'suv-l', tipoVehiculo: '', tamano: null,
      precioDiario: 70000, conceptos: {}, incluidos: ['concepto-silla'], activa: true,
    });
  });

  it('rechaza nombres de tarifa repetidos antes de enviar', async () => {
    const current = configUIRecord();
    current.configuration.tarifas = [{
      ...current.configuration.tarifas[0], id: 'suv-l', nombre: 'SUV L', tipoVehiculo: '', tamano: null,
      categoriaRentacar: null, conceptos: {}, incluidos: [],
    }];
    await openRates(current);
    fireEvent.click(screen.getByRole('button', { name: 'Nueva tarifa' }));
    change('Nombre de la tarifa 2', ' suv l ');
    change('Precio por 24 horas de la tarifa 2', '70000');
    save();
    expect(await screen.findByText(/nombres de tarifa repetidos/)).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
  });

  it('duplica y ordena conservando los datos históricos y separando las sugerencias de la original', async () => {
    const current = configUIRecord();
    Object.assign(current.configuration.tarifas[0], { categoriaRentacar: 'sedan', modoPrecio: 'factor', precioBase: 40000, factor: 1.05,
      tramos: [{ desdeDias: 3, hastaDias: null, precioDiario: 39000 }], seguroObligatorio: true,
      descuentos: [{ desdeDias: 3, hastaDias: null, tipo: 'porcentaje', valor: 10 }] });
    await openRates(current);
    fireEvent.click(screen.getByRole('button', { name: 'Duplicar Tarifa urbana' }));
    fireEvent.click(screen.getAllByText('Descuentos sugeridos')[1]);
    change('Valor del descuento 1 de la tarifa 2', '15');
    fireEvent.click(screen.getByRole('button', { name: 'Subir Tarifa urbana (copia)' }));
    save();
    const [copy, original] = (await saved()).tarifas;
    expect(original).toEqual(current.configuration.tarifas[0]);
    expect(copy.id).not.toBe(original.id);
    expect(copy).toEqual({ ...original, id: copy.id, nombre: 'Tarifa urbana (copia)', descuentos: [{ desdeDias: 3, hastaDias: null, tipo: 'porcentaje', valor: 15 }] });
  });
});
