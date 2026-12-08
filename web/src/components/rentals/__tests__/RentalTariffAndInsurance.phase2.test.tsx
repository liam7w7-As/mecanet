import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { configurationRecord, mount, quotation, quoteVehicle, response, signIn } from './rental-quotation-fixtures';
import { api } from '../../../lib/api';
import RentalInsuranceSelect from '../RentalInsuranceSelect';
import { RentalQuotationSummary } from '../RentalQuotationSummary';
import RentalTariffDialog from '../RentalTariffDialog';

import type { RentalInsuranceType, RentalVehicle } from '@unithor/shared';

vi.mock('../../../lib/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn() }));

const insurance: RentalInsuranceType = {
  id: 'cdw', nombre: 'Protección CDW', descripcion: 'Cobertura por daños', activo: true, precio: 3000,
  cobro: 'diario', categorias: ['pickup-24'], preciosPorCategoria: { 'pickup-24': 0 }, deducible: '10 UF',
};
const vehicle: RentalVehicle = {
  ...quoteVehicle, categoriaRentacar: 'pickup-24', categoriaRentacarNombre: 'PICKUP 2.4', tarifa: null,
};
function record() {
  const value = configurationRecord(); value.configuration.seguros = [insurance];
  value.configuration.tarifas = [{
    id: 'pickup-central', nombre: 'Tarifa pickup', descripcion: '', activa: true, prioridad: 100,
    categoriaRentacar: 'pickup-24', tipoVehiculo: 'Tipo heredado', tamano: 'XL', precioDiario: 70000,
    modoPrecio: 'factor', precioBase: 50000, factor: 1.5,
    tramos: [{ desdeDias: 3, hastaDias: null, precioDiario: 65000 }],
    seguroIncluidoId: 'cdw', seguroObligatorio: true, conceptos: {}, incluidos: [],
  }];
  return value;
}

describe('Rent a Car fase 2 · categoría de Flota y cobertura guardada', () => {
  beforeEach(() => {
    vi.resetAllMocks(); signIn();
    vi.mocked(api.get).mockResolvedValue(response(record()));
    vi.mocked(api.put).mockResolvedValue(response(quoteVehicle.tarifa));
  });

  it('hereda tarifa de categoría sin fila individual ni clasificación manual; muestra factor efectivo', async () => {
    mount(<RentalTariffDialog vehicle={vehicle} onClose={vi.fn()} />);
    expect(await screen.findByLabelText('Categoría de Flota')).toHaveValue('PICKUP 2.4');
    expect(screen.getByLabelText('Modo de tarifa')).toHaveValue('auto');
    expect(screen.getByRole('option', { name: 'Heredar tarifa de categoría' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Tipo de vehículo')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Tamaño')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/Tarifa aplicada:/)).toHaveTextContent('PICKUP 2.4 · $75.000'));
    expect(screen.queryByLabelText('Excepción de Seguro')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar tarifa' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/rent-a-car/tariffs/8', {
      version: 2, tipoVehiculo: 'PICKUP 2.4', tamano: null, tarifaId: null, precioDiario: null, conceptos: {}, nota: '',
    }));
  });

  it('resuelve nombre de categoría desde configuración y conserva excepciones al fallar el guardado', async () => {
    vi.mocked(api.put).mockRejectedValueOnce(new Error('offline'));
    mount(<RentalTariffDialog vehicle={{ ...vehicle, categoriaRentacarNombre: undefined }} onClose={vi.fn()} />);
    await waitFor(() => expect(screen.getByLabelText('Categoría de Flota')).toHaveValue('PICKUP 2.4'));
    fireEvent.change(screen.getByLabelText('Excepción de precio por 24 horas'), { target: { value: '72000' } });
    fireEvent.change(screen.getByLabelText('Nota interna de la asignación'), { target: { value: 'Acuerdo vigente' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar tarifa' }));
    await screen.findByText('No se pudo guardar la tarifa.');
    expect(screen.getByLabelText('Excepción de precio por 24 horas')).toHaveValue('72.000');
    expect(screen.getByLabelText('Nota interna de la asignación')).toHaveValue('Acuerdo vigente');
    expect(screen.getByLabelText('Categoría de Flota')).toHaveValue('PICKUP 2.4');
    const dialog = screen.getByRole('dialog', { name: 'Tarifa del vehículo' });
    const scroll = within(dialog).getByRole('region', { name: 'Contenido de Tarifa del vehículo' });
    expect(scroll).toHaveAttribute('tabindex', '0');
    expect(scroll).not.toContainElement(screen.getByRole('button', { name: 'Guardar tarifa' }));
  });

  it('mantiene la tarifa propia legacy hasta elegir explícitamente heredar categoría', async () => {
    mount(<RentalTariffDialog vehicle={{ ...vehicle, tarifa: quoteVehicle.tarifa }} onClose={vi.fn()} />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar tarifa' })).toBeEnabled());
    expect(screen.getByLabelText('Modo de tarifa')).toHaveValue('propia');
    expect(screen.getByLabelText('Arriendo por 24 horas')).toHaveValue('50.000');
    await waitFor(() => expect(screen.queryByLabelText('Seguro', { exact: true })).not.toBeInTheDocument());
    fireEvent.change(screen.getByLabelText('Modo de tarifa'), { target: { value: 'auto' } });
    expect(screen.getByText(/Tarifa aplicada:/)).toHaveTextContent('Tarifa pickup');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar tarifa' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/rent-a-car/tariffs/8', expect.objectContaining({
      version: 2, tipoVehiculo: 'Pickup', tamano: 'L', tarifaId: null, precioDiario: null,
    })));
  });

  it('muestra cobertura del snapshot una sola vez junto con categoría, cobro y deducible históricos', () => {
    const quote = quotation();
    quote.detalle.categoriaRentacar = 'pickup-24'; quote.detalle.categoriaRentacarNombre = 'Categoría histórica';
    quote.detalle.seguro = { id: 'cdw', nombre: 'Cobertura original', descripcion: 'Cobertura histórica', cobro: 'diario',
      precioUnitario: 4500, total: 9000, incluido: false, deducible: '5 UF al contratar' };
    quote.detalle.cargos.seguro = 9000; quote.detalle.cargoNombres = { seguro: 'Cargo duplicado' };
    mount(<RentalQuotationSummary quote={quote} />);
    const budget = screen.getByRole('region', { name: 'Presupuesto guardado' });
    expect(within(budget).getAllByText('Cobertura original')).toHaveLength(1);
    expect(within(budget).queryByText('Cargo duplicado')).not.toBeInTheDocument();
    expect(within(budget).getByText('$4.500 × 2 días · Diario')).toBeInTheDocument();
    expect(within(budget).getByText('Deducible: 5 UF al contratar')).toBeInTheDocument();
    expect(screen.getByText('Categoría: Categoría histórica')).toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalled();
  });

  it('selector opcional no elige una póliza y respeta override cero e incluido exacto', () => {
    const onChange = vi.fn();
    const props = { id: 'insurance-test', insurances: [insurance], tariff: quoteVehicle.tarifa,
      categoriaRentacar: 'pickup-24', value: null, days: 3, onChange };
    const view = render(<RentalInsuranceSelect {...props} />);
    const select = screen.getByLabelText('Seguro', { exact: true });
    expect(select).toHaveValue(''); expect(onChange).not.toHaveBeenCalled();
    expect(within(select).getByRole('option', { name: /Protección CDW/ })).toHaveTextContent('$0 · Diario');
    view.rerender(<RentalInsuranceSelect {...props} tariff={{ ...quoteVehicle.tarifa!, seguroIncluidoId: 'cdw' }} />);
    expect(select).toHaveValue('cdw');
    expect(within(select).getByRole('option', { name: /Protección CDW/ })).toHaveTextContent('Incluido · $0');
    expect(screen.getByText('Incluido en la tarifa · $0')).toBeInTheDocument();
    fireEvent.change(select, { target: { value: '' } });
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});
