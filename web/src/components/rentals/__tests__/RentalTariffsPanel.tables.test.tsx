import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  configUIConflict, configUIRecord, configUIResponse, mountConfigUI, signInConfigUI,
} from './configUI-fixtures';
import { rentalConfigurationKeys } from '../../../hooks/useRentalConfiguration';
import { api } from '../../../lib/api';
import RentalTariffsPanel from '../RentalTariffsPanel';

import type {
  RentalConfigurationRecord, RentalInsuranceType, UpdateRentalConfiguration,
} from '@unithor/shared';

vi.mock('../../../lib/api', () => ({
  api: { get: vi.fn(), put: vi.fn(), post: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn(),
}));

const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Guardar tarifas' }));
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
async function open(current: RentalConfigurationRecord = configUIRecord()) {
  vi.mocked(api.get).mockResolvedValue(configUIResponse(current));
  const view = mountConfigUI(<RentalTariffsPanel />);
  await screen.findByRole('table', { name: 'Tarifas de vehículos' });
  return view;
}
async function saved() {
  await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
  return vi.mocked(api.put).mock.calls[0][1] as UpdateRentalConfiguration;
}

describe('Rent a Car · tablas de tarifas', () => {
  beforeEach(() => {
    vi.resetAllMocks(); signInConfigUI();
    vi.mocked(api.put).mockImplementation(async (_url, body) => {
      const input = body as UpdateRentalConfiguration;
      return configUIResponse({ ...configUIRecord(), revision: input.expectedRevision + 1, configuration: input.configuration });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('permite enfocar cada tabla desplazable y editar sin perder las demás columnas', async () => {
    await open(insuredRecord());
    for (const [tab, title] of [
      ['Vehículos', 'vehículos'], ['Seguros', 'seguros'],
      ['Entrega y devolución', 'entrega y devolución'], ['Extras', 'extras'],
    ]) {
      fireEvent.click(screen.getByRole('tab', { name: tab }));
      const region = screen.getByRole('region', { name: `Desplazar tarifas de ${title}` });
      expect(region).toHaveAttribute('tabindex', '0');
      expect(within(region).getByRole('table', { name: `Tarifas de ${title}` })).toBeInTheDocument();
      region.focus();
      expect(region).toHaveFocus();
    }
    fireEvent.click(screen.getByRole('tab', { name: 'Entrega y devolución' }));
    const region = screen.getByRole('region', { name: 'Desplazar tarifas de entrega y devolución' });
    const price = within(region).getAllByRole('textbox').find((input) => input.getAttribute('aria-label')?.startsWith('Entrega normal'));
    expect(price).toBeDefined();
    fireEvent.change(price!, { target: { value: '12500' } });
    expect(api.put).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('tab', { name: 'Vehículos' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Entrega y devolución' }));
    expect(within(screen.getByRole('region', { name: 'Desplazar tarifas de entrega y devolución' }))
      .getByLabelText(price!.getAttribute('aria-label')!)).toHaveValue('12.500');
  });

  it('muestra la UF del día y recuerda si se oculta', async () => {
    const settings = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => settings.get(key) ?? null,
      setItem: (key: string, value: string) => settings.set(key, value),
    });
    vi.mocked(api.get).mockImplementation(async (url) => url === '/rent-a-car/uf'
      ? { data: { fecha: '2026-12-10', valor: 41509.95, fuente: 'findic.cl' } }
      : configUIResponse(configUIRecord()));
    const panel = mountConfigUI(<RentalTariffsPanel />);
    expect(await screen.findByText(/\$41\.509,95/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar UF del día' }));
    expect(screen.getByText(/\$41\.509,95/)).not.toBeVisible();
    panel.unmount();

    mountConfigUI(<RentalTariffsPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar UF del día' }));
    expect(await screen.findByText(/\$41\.509,95/)).toBeVisible();
  });

  it('guarda precios mensuales y horarios sin ofrecer precios semanales en las cuatro tablas', async () => {
    const current = configUIRecord();
    Object.assign(current.configuration.tarifas[0], { categoriaRentacar: 'sedan', precioSemanal: 250000 });
    current.configuration.seguros = [insurance()];
    await open(current);

    expect(screen.queryByRole('columnheader', { name: 'Semanal' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Precio semanal/)).not.toBeInTheDocument();
    change('Precio mensual de SEDAN', '40,25');

    fireEvent.click(screen.getByRole('tab', { name: 'Seguros' }));
    const insuranceTable = within(screen.getByRole('table', { name: 'Tarifas de seguros' }));
    expect(insuranceTable.getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Categoría', 'Seguro base']);
    expect(insuranceTable.getAllByRole('rowheader').map((header) => header.textContent))
      .toEqual(current.configuration.categorias.map(({ nombre }) => nombre));
    change('Precio de SEDAN en el seguro 1', '4000');
    fireEvent.click(screen.getByRole('button', { name: 'Vista detallada' }));
    change('Precio del seguro 1', '3500');

    fireEvent.click(screen.getByRole('tab', { name: 'Entrega y devolución' }));
    expect(screen.getByRole('table', { name: 'Tarifas de entrega y devolución' })).toBeInTheDocument();
    change('Entrega fuera de horario en Central', '15000');
    change('Devolución feriado en Central', '22000');

    fireEvent.click(screen.getByRole('tab', { name: 'Extras' }));
    expect(screen.getByRole('table', { name: 'Tarifas de extras' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Agregar extra' }));
    change('Nombre del extra 1', 'Silla infantil');
    change('Precio diario del extra 1', '5000');
    expect(screen.queryByRole('columnheader', { name: 'Semanal' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Precio semanal/)).not.toBeInTheDocument();
    change('Precio mensual del extra 1', '1,5');
    save();

    const configuration = (await saved()).configuration;
    expect(configuration.tarifas[0]).toMatchObject({ precioDiario: 42000, precioSemanal: 250000, precioMensualUF: 40.25 });
    expect(configuration.seguros[0]).toMatchObject({ precio: 3500, preciosPorCategoria: { sedan: 4000 } });
    expect(configuration.lugares[0]).toMatchObject({ entregaFueraHorario: 15000, devolucionFeriado: 22000 });
    expect(configuration.conceptos.at(-1)).toMatchObject({
      nombre: 'Silla infantil', categoria: 'extra', cobro: 'diario', precio: 5000, precioMensualUF: 1.5,
    });
    expect(configuration.conceptos.at(-1)).not.toHaveProperty('precioSemanal');
  });

  it('muestra todas las categorías y crea la tarifa al editar una fila vacía', async () => {
    const current = configUIRecord();
    current.configuration.tarifas = [];
    current.configuration.seguros = [];
    await open(current);

    expect(screen.queryByText(/Aún no hay tarifas de vehículos/)).not.toBeInTheDocument();
    for (const category of current.configuration.categorias) {
      expect(screen.getByLabelText(`Precio diario de ${category.nombre}`)).toBeInTheDocument();
    }
    change('Precio diario de HATCHBACK', '45000');
    change('Precio mensual de HATCHBACK', '40');

    fireEvent.click(screen.getByRole('tab', { name: 'Seguros' }));
    fireEvent.click(screen.getByRole('button', { name: 'Agregar seguro' }));
    expect(screen.getByRole('columnheader', { name: 'Seguro A' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Vista detallada' }));
    expect(screen.getByLabelText('Nombre del seguro 1')).toHaveValue('Seguro A');
    change('Precio del seguro 1', '2500');

    fireEvent.click(screen.getByRole('tab', { name: 'Entrega y devolución' }));
    fireEvent.click(screen.getByRole('button', { name: 'Agregar lugar de entrega' }));
    change('Nombre del lugar 3', 'Hotel');
    change('Entrega normal en Hotel', '9000');

    fireEvent.click(screen.getByRole('tab', { name: 'Extras' }));
    expect(screen.getByText('No hay extras.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Agregar extra' }));
    change('Nombre del extra 1', 'GPS');
    change('Precio diario del extra 1', '3000');
    save();

    const configuration = (await saved()).configuration;
    expect(configuration.tarifas).toHaveLength(1);
    expect(configuration.tarifas[0]).toMatchObject({
      categoriaRentacar: 'hatchback', nombre: 'HATCHBACK', precioDiario: 45000, precioMensualUF: 40, descuentos: [],
    });
    expect(configuration.seguros[0]).toMatchObject({ nombre: 'Seguro A', precio: 2500, activo: true });
    expect(configuration.lugares.at(-1)).toMatchObject({ nombre: 'Hotel', entrega: 9000 });
    expect(configuration.conceptos.at(-1)).toMatchObject({ nombre: 'GPS', categoria: 'extra', precio: 3000 });
  });

  it.each([true, false])('oculta precios e incluidos del grupo genérico Seguro con catálogo activo=%s conservando su JSON', async (active) => {
    const current = genericInsuranceRecord();
    current.configuration.seguros[0].activo = active;
    await open(current);
    fireEvent.click(screen.getByRole('button', { name: 'Vista detallada' }));
    await screen.findByLabelText('Nombre de la tarifa 1');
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

  it('muestra precios e incluidos de conceptos de seguro cuando no hay catálogo', async () => {
    const current = genericInsuranceRecord(); current.configuration.seguros = [];
    await open(current);
    fireEvent.click(screen.getByRole('button', { name: 'Vista detallada' }));
    fireEvent.click(await screen.findByText('Conceptos y precios'));
    expect(screen.getByLabelText('Precio de Cobertura en la tarifa 1')).toHaveValue('2.500');
    expect(screen.getByLabelText('Incluir Seguro adicional heredado en la tarifa 1')).toBeChecked();
  });

  it('conserva referencias al desactivar un seguro incluido y permite reactivarlo', async () => {
    const current = insuredRecord();
    Object.assign(current.configuration.tarifas[0], { categoriaRentacar: 'sedan', seguroIncluidoId: 'cobertura', seguroObligatorio: true });
    await open(current);

    fireEvent.click(screen.getByRole('tab', { name: 'Seguros' }));
    fireEvent.click(screen.getByRole('button', { name: 'Vista detallada' }));
    fireEvent.click(await screen.findByLabelText('Activar Seguro base'));
    fireEvent.click(screen.getByRole('tab', { name: 'Vehículos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Vista detallada' }));
    expect(await screen.findByLabelText('Seguro incluido de la tarifa 1')).toHaveValue('cobertura');
    expect(screen.getByRole('option', { name: 'Seguro base (inactivo)' })).toBeDisabled();
    save();

    const input = await saved();
    expect(input.configuration.seguros).toEqual([insurance({ activo: false })]);
    expect(input.configuration.tarifas).toEqual(current.configuration.tarifas);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar tarifas' })).toBeDisabled());

    fireEvent.click(screen.getByRole('tab', { name: 'Seguros' }));
    fireEvent.click(screen.getByRole('button', { name: 'Vista detallada' }));
    fireEvent.click(await screen.findByLabelText('Activar Seguro base'));
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2));
    expect((vi.mocked(api.put).mock.calls[1][1] as UpdateRentalConfiguration).configuration.seguros).toEqual([insurance()]);
  });

  it('muestra las tablas en solo lectura sin acciones de edición', async () => {
    signInConfigUI(['read']);
    await open(insuredRecord());
    expect(screen.getByText('Solo lectura')).toBeInTheDocument();
    expect(screen.getByLabelText('Precio diario de SEDAN')).toBeDisabled();
    expect(screen.queryByRole('columnheader', { name: 'Nombre interno' })).not.toBeInTheDocument();
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Guardar tarifas' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Seguros' }));
    expect(screen.getByLabelText('Precio de SEDAN en el seguro 1')).toBeDisabled();
  });

  it('no consulta ni escribe sin permiso read', () => {
    signInConfigUI([]);
    mountConfigUI(<RentalTariffsPanel />);
    expect(screen.getByRole('alert')).toHaveTextContent('No tienes permiso para consultar las tarifas.');
    expect(api.get).not.toHaveBeenCalled();
  });

  it('mantiene el borrador ante conflicto y solo recarga al confirmar', async () => {
    const current = configUIRecord();
    Object.assign(current.configuration.tarifas[0], { categoriaRentacar: 'sedan' });
    vi.mocked(api.put).mockRejectedValue(configUIConflict());
    const { client } = await open(current);
    change('Precio diario de SEDAN', '45000');
    save();
    expect(await screen.findByText('Otra persona actualizó las tarifas.')).toBeInTheDocument();
    expect(screen.getByLabelText('Precio diario de SEDAN')).toHaveValue('45.000');
    expect((await saved()).expectedRevision).toBe(7);

    const server = configUIRecord(); server.revision = 9;
    Object.assign(server.configuration.tarifas[0], { categoriaRentacar: 'sedan', precioDiario: 50000 });
    await act(async () => { client.setQueryData(rentalConfigurationKeys.configuration, server); });
    fireEvent.click(screen.getByRole('button', { name: 'Cargar versión actual' }));
    fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' }));
    expect(screen.getByLabelText('Precio diario de SEDAN')).toHaveValue('45.000');

    vi.mocked(api.get).mockResolvedValue(configUIResponse(server));
    fireEvent.click(screen.getByRole('button', { name: 'Cargar versión actual' }));
    fireEvent.click(screen.getByRole('button', { name: 'Descartar y cargar' }));
    await waitFor(() => expect(screen.getByLabelText('Precio diario de SEDAN')).toHaveValue('50.000'));
    expect(screen.getByRole('button', { name: 'Guardar tarifas' })).toBeDisabled();
  });
});
