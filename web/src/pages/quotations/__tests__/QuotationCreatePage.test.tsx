import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { calculateDpWorkQuote, createDefaultDpConfiguration } from '@unithor/shared';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../../../lib/api';
import { flushFormDrafts, loadFormDraft, saveFormDraft } from '../../../lib/form-recovery';
import { quotationRecoverySchema } from '../../../lib/form-recovery.schemas';
import { useAuthStore } from '../../../stores/auth.store';
import QuotationCreatePage from '../QuotationCreatePage';

import type { QuotationRecovery } from '../../../lib/form-recovery.schemas';

vi.mock('../../../lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn() },
  getCookie: vi.fn(),
  setSessionExpiredHandler: vi.fn(),
}));

const client = { id: 7, nombre: 'Cliente Repuestos', rut: '123456785', tipo: 'cliente', vehiclesCount: 1 };
const vehicle = {
  id: 4, patente: 'ABCD12', marca: 'Toyota', modelo: 'Corolla', ano: 2020,
  dpBodyTypeId: 'suv', dpSizeId: 'XL', client,
};
const newClient = {
  id: 71,
  nombre: 'Cliente Nuevo',
  rut: null,
  tipo: 'cliente',
  email: null,
  telefono: null,
  direccion: null,
  region: null,
  comuna: null,
  notas: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

// Captura anterior al asistente: no incluye vehículo ni etapa activa.
const legacyDraft = {
  client,
  notas: '',
  commercial: {
    formaPago: 'transferencia', disponibilidadTrabajo: '', validezDias: '5',
    descuentoTipo: 'fijo', descuentoValor: '500',
  },
  items: [{
    key: 'legacy-part', catalogItemId: 9, catalogTipo: 'parte', catalogStock: 10,
    descripcion: 'Filtro de aceite', tipoLinea: 'parte', unidadMedida: 'unidad',
    cantidad: '1', precioUnitario: '5000', horasHombreEstimadas: '',
    estadoOperativo: 'pendiente', notasOperativas: '',
    descuentoTipo: 'porcentaje', descuentoValor: '10',
  }],
  createdQuotationId: null,
} satisfies QuotationRecovery;

const renderCreate = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
    <MemoryRouter initialEntries={['/quotations/new']}>
      <Routes>
        <Route path="/quotations/new" element={<QuotationCreatePage />} />
        <Route path="/quotations/:id" element={<p>Cotización guardada</p>} />
      </Routes>
    </MemoryRouter>
  </QueryClientProvider>,
);

const startCreate = async () => {
  const view = renderCreate();
  await waitFor(() => expect(screen.getByRole('button', { name: '1. Cliente' })).toBeEnabled());
  return view;
};

const nextStep = async (name: '2. Vehículo' | '3. Servicios') => {
  fireEvent.click(screen.getByRole('button', { name: /^(Siguiente|Continuar sin vehículo)$/ }));
  await waitFor(() => expect(screen.getByRole('button', { name })).toHaveAttribute('aria-current', 'step'));
};

const goToServices = async () => {
  await nextStep('2. Vehículo');
  await nextStep('3. Servicios');
};

const selectClient = async () => {
  const input = screen.getByRole('combobox', { name: 'Buscar cliente' });
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: 'Cliente' } });
  fireEvent.click(await screen.findByRole('button', { name: /Cliente Repuestos/ }));
};

const selectPart = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'ACC' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Configurar Filtro de aceite' }));
  const configurator = await screen.findByRole('region', { name: 'Preparar repuesto ACC' });
  fireEvent.click(within(configurator).getByRole('button', { name: 'Agregar' }));
  await screen.findByRole('article', { name: 'Repuesto ACC 1' });
};

const selectVehicle = async () => {
  const input = screen.getByRole('combobox', { name: 'Buscar vehículo' });
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: 'ABCD12' } });
  fireEvent.click(await screen.findByRole('button', { name: /ABCD.?12/ }));
  expect(screen.getByRole('button', { name: 'Quitar vehículo' })).toBeInTheDocument();
};

describe('QuotationCreatePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({ user: { id: 7, nombre: 'Vendedor', email: 'v@example.com', role: 'vendedor' } });
    vi.mocked(api.get).mockImplementation((url) => {
      if (url === '/search/quick') return Promise.resolve({ data: { clients: [client], vehicles: [vehicle] } });
      if (url === '/vehicles/4') return Promise.resolve({ data: { vehicle } });
      if (url === '/catalog') return Promise.resolve({ data: {
        items: [{ id: 9, nombre: 'Filtro de aceite', tipo: 'parte', division: 'ACC', subtipo: 'en_stock', codigo: 'FIL-01', stock: 10, unidadMedida: 'unidad', precio: 5000 }],
        total: 1, totalPages: 1, page: 1, pageSize: 12,
      } });
      return Promise.reject(new Error(`Ruta inesperada: ${url}`));
    });
    vi.mocked(api.post).mockResolvedValue({ data: { quotation: { id: 99 } } });
  });

  it('recorre Cliente, Vehículo y Servicios y cotiza repuestos sin vehículo ni origen OT', async () => {
    await startCreate();
    const wizard = screen.getByRole('dialog', { name: 'Nuevo registro · Cotización' });
    expect(wizard).toHaveAttribute('aria-modal', 'true');
    expect(within(wizard).getByRole('link', { name: 'Cancelar' })).toHaveAttribute('href', '/quotations');
    const steps = within(screen.getByRole('navigation', { name: 'Etapas de cotización' })).getAllByRole('button');
    expect(steps.map((step) => step.getAttribute('aria-label'))).toEqual(['1. Cliente', '2. Vehículo', '3. Servicios']);
    expect(steps[0]).toHaveAttribute('aria-current', 'step');
    expect(screen.queryByText('Origen de la cotización')).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Vincular a OT' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Buscar vehículo' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Crear cotización' })).not.toBeInTheDocument();
    await selectClient();
    expect(screen.queryByRole('button', { name: /ABCD12/ })).not.toBeInTheDocument();
    await nextStep('2. Vehículo');
    expect(screen.getByRole('combobox', { name: 'Buscar vehículo' })).toBeInTheDocument();
    expect(screen.getByText('Puedes cotizar repuestos sin vehículo.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nuevo vehículo' })).toBeInTheDocument();
    await nextStep('3. Servicios');
    const divisions = within(screen.getByRole('group', { name: 'Tipo de catálogo' })).getAllByRole('button');
    expect(divisions.map((division) => division.getAttribute('aria-label'))).toEqual(['ACC', 'D&P', 'MEC']);
    expect(divisions[0]).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByLabelText(/Avance/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Fotografías/i)).not.toBeInTheDocument();
    expect(wizard.querySelector('input[type="file"]')).toBeNull();
    expect(within(wizard).getByText('Sin servicios ni repuestos seleccionados.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cargar desde una OT' })).not.toBeInTheDocument();
    await selectPart();
    fireEvent.click(screen.getByRole('button', { name: 'Crear cotización' }));
    expect(await screen.findByRole('dialog', { name: 'Confirmar emisión' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar y crear' }));
    expect(await screen.findByText('Cotización guardada')).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledWith('/quotations', expect.objectContaining({
      clientId: 7, vehicleId: null,
      items: [expect.objectContaining({ catalogItemId: 9, tipoLinea: 'parte', precioUnitario: 5000 })],
    }));
    expect(vi.mocked(api.post).mock.calls[0]?.[1]).not.toHaveProperty('workOrderId');
    expect(vi.mocked(api.post).mock.calls[0]?.[1]).not.toHaveProperty('origen');
    expect(vi.mocked(api.post).mock.calls[0]?.[1]).not.toHaveProperty('photos');
    expect(vi.mocked(api.get).mock.calls.some(([url]) => String(url).startsWith('/work-orders'))).toBe(false);
  });

  it('vuelve de la confirmación con Escape y conserva la selección y la validez', async () => {
    await startCreate();
    await selectClient();
    await goToServices();
    await selectPart();
    expect(screen.queryByText('Condiciones de la cotización')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Forma de pago')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Validez (días)'), { target: { value: '7' } });
    const create = screen.getByRole('button', { name: 'Crear cotización' });
    create.focus();
    fireEvent.click(create);
    const review = await screen.findByRole('dialog', { name: 'Confirmar emisión' });
    expect(within(review).getByText('7 días')).toBeInTheDocument();
    expect(within(review).queryByText('Forma de pago')).not.toBeInTheDocument();
    fireEvent.keyDown(review, { key: 'Escape' });
    expect(review).not.toBeInTheDocument();
    expect(create).toHaveFocus();
    expect(screen.getByLabelText('Validez (días)')).toHaveValue(7);
    expect(screen.getByRole('article', { name: 'Repuesto ACC 1' })).toHaveTextContent('Filtro de aceite');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('conserva cliente, vehículo seleccionado, ítems y condiciones al volver entre etapas y los envía', async () => {
    await startCreate();
    await selectClient();
    await nextStep('2. Vehículo');
    await selectVehicle();
    await nextStep('3. Servicios');
    fireEvent.click(await screen.findByRole('button', { name: 'Configurar Filtro de aceite' }));
    fireEvent.change(screen.getByLabelText('Descuento ACC en porcentaje'), { target: { value: '10' } });
    expect(screen.getByLabelText('Descuento ACC en pesos')).toHaveValue('500');
    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }));
    fireEvent.change(screen.getByLabelText('Notas comerciales o garantía'), { target: { value: 'Garantía acordada' } });
    fireEvent.change(screen.getByLabelText('Validez (días)'), { target: { value: '8' } });
    fireEvent.change(screen.getByLabelText('Descuento general en pesos'), { target: { value: '500' } });
    fireEvent.click(screen.getByRole('button', { name: 'Anterior' }));
    expect(screen.getByText('ABCD12')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Anterior' }));
    expect(screen.getByText('Cliente Repuestos')).toBeInTheDocument();
    await nextStep('2. Vehículo');
    expect(screen.getByText('ABCD12')).toBeInTheDocument();
    await nextStep('3. Servicios');
    expect(screen.getByRole('article', { name: 'Repuesto ACC 1' })).toHaveTextContent('Filtro de aceite');
    expect(screen.getByLabelText('Notas comerciales o garantía')).toHaveValue('Garantía acordada');
    expect(screen.queryByLabelText('Disponibilidad del trabajo')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Validez (días)')).toHaveValue(8);
    expect(screen.getByLabelText('Descuento general en pesos')).toHaveValue('500');
    expect(screen.getByTestId('quotation-total')).toHaveTextContent('$4.760');
    fireEvent.click(screen.getByRole('button', { name: 'Crear cotización' }));
    const review = await screen.findByRole('dialog', { name: 'Confirmar emisión' });
    expect(within(review).getByText('ABCD12')).toBeInTheDocument();
    fireEvent.click(within(review).getByRole('button', { name: 'Confirmar y crear' }));
    await screen.findByText('Cotización guardada');
    expect(api.post).toHaveBeenCalledWith('/quotations', expect.objectContaining({
      clientId: 7, vehicleId: 4, notas: 'Garantía acordada', disponibilidadTrabajo: null, validezDias: 8,
      descuentoTipo: 'fijo', descuentoValor: 500,
      items: [expect.objectContaining({ catalogItemId: 9, division: 'ACC', descuentoTipo: 'porcentaje', descuentoValor: 10, tipoLinea: 'parte' })],
    }));
  });

  it('permite crear un cliente desde el buscador con el formulario rápido', async () => {
    vi.mocked(api.post).mockImplementation((url) => {
      if (url === '/clients') return Promise.resolve({ data: { client: newClient } });
      return Promise.resolve({ data: { quotation: { id: 99 } } });
    });
    await startCreate();
    const input = screen.getByRole('combobox', { name: 'Buscar cliente' });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'Cliente Nuevo' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Crear cliente «Cliente Nuevo»' }));
    expect(await screen.findByRole('dialog', { name: 'Nuevo cliente' })).toBeInTheDocument();
    expect(document.querySelector('form form')).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Nombre completo' })).toHaveValue('Cliente Nuevo');
    fireEvent.click(screen.getByRole('button', { name: 'Crear cliente' }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        '/clients',
        expect.objectContaining({ nombre: 'Cliente Nuevo', tipo: 'cliente' }),
      ),
    );
    expect(await screen.findByText('Cliente Nuevo')).toBeInTheDocument();
    expect(document.querySelector('form form')).toBeNull();
    expect(screen.getByRole('button', { name: '1. Cliente' })).toHaveAttribute('aria-current', 'step');
    await goToServices();
    await selectPart();
    fireEvent.click(screen.getByRole('button', { name: 'Crear cotización' }));
    expect(await screen.findByRole('dialog', { name: 'Confirmar emisión' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar y crear' }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        '/quotations',
        expect.objectContaining({ clientId: 71, vehicleId: null }),
      ),
    );
    expect(await screen.findByText('Cotización guardada')).toBeInTheDocument();
  });

  it('crea un cliente desde el botón Nuevo cliente sin anidar formularios', async () => {
    vi.mocked(api.post).mockImplementation((url) => {
      if (url === '/clients') return Promise.resolve({ data: { client: newClient } });
      return Promise.resolve({ data: { quotation: { id: 99 } } });
    });
    await startCreate();
    fireEvent.click(screen.getByRole('button', { name: /Nuevo cliente/ }));
    expect(await screen.findByRole('dialog', { name: 'Nuevo cliente' })).toBeInTheDocument();
    expect(document.querySelector('form form')).toBeNull();
    fireEvent.change(screen.getByRole('textbox', { name: 'Nombre completo' }), {
      target: { value: 'Cliente Nuevo' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Crear cliente' }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        '/clients',
        expect.objectContaining({ nombre: 'Cliente Nuevo', tipo: 'cliente' }),
      ),
    );
    expect(await screen.findByText('Cliente Nuevo')).toBeInTheDocument();
    expect(document.querySelector('form form')).toBeNull();
  });

  it('precarga el RUN/RUT en el formulario cuando lo escrito tiene formato de RUT', async () => {
    await startCreate();
    const input = screen.getByRole('combobox', { name: 'Buscar cliente' });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '12.232.378-8' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Crear cliente «12.232.378-8»' }));
    expect(await screen.findByRole('dialog', { name: 'Nuevo cliente' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'RUN / RUT' })).toHaveValue('12.232.378-8');
    expect(screen.getByRole('textbox', { name: 'Nombre completo' })).toHaveValue('');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('no ofrece crear cliente cuando el nombre escrito ya está registrado', async () => {
    await startCreate();
    const input = screen.getByRole('combobox', { name: 'Buscar cliente' });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'Cliente Repuestos' } });
    await screen.findByRole('button', { name: /Cliente Repuestos/ });
    expect(screen.queryByRole('button', { name: /Crear cliente/ })).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('exige seleccionar un cliente para avanzar con Siguiente o saltar a otra etapa', async () => {
    await startCreate();
    for (const name of ['Siguiente', '2. Vehículo', '3. Servicios']) {
      fireEvent.click(screen.getByRole('button', { name }));
      expect(await screen.findByRole('alert')).toHaveTextContent('Seleccione un cliente');
      expect(screen.getByRole('button', { name: '1. Cliente' })).toHaveAttribute('aria-current', 'step');
      expect(screen.queryByRole('region', { name: 'Servicios de la cotización' })).not.toBeInTheDocument();
    }
    expect(api.post).not.toHaveBeenCalled();
  });

  it('sincroniza monto y porcentaje del descuento general y confirma condiciones, total e IVA', async () => {
    await startCreate();
    await selectClient();
    await goToServices();
    expect(screen.getByRole('spinbutton', { name: 'Validez (días)' })).toHaveValue(5);
    await selectPart();
    expect(screen.queryByLabelText(/Avance/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Descuento por línea')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Tipo de descuento general')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Validez (días)'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('Descuento general en pesos'), { target: { value: '500' } });
    expect(screen.getByLabelText('Descuento general en porcentaje')).toHaveValue(10);
    expect(screen.getByTestId('quotation-total')).toHaveTextContent('$5.355');
    fireEvent.change(screen.getByLabelText('Descuento general en porcentaje'), { target: { value: '20' } });
    expect(screen.getByLabelText('Descuento general en pesos')).toHaveValue('1.000');
    expect(screen.getByTestId('item-subtotal-0')).toHaveTextContent('$5.000');
    expect(screen.getByTestId('quotation-total')).toHaveTextContent('$4.760');
    const totals = within(screen.getByRole('region', { name: 'Resumen de importes' }));
    expect(totals.getByText('$4.000')).toBeInTheDocument();
    expect(totals.getByText('$760')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Crear cotización' }));
    const review = await screen.findByRole('dialog', { name: 'Confirmar emisión' });
    expect(within(review).getByText('Filtro de aceite')).toBeInTheDocument();
    expect(within(review).queryByText('Disponibilidad del trabajo')).not.toBeInTheDocument();
    expect(within(review).getByText('10 días')).toBeInTheDocument();
    expect(within(review).getByText('$4.000')).toBeInTheDocument();
    expect(within(review).getByTestId('quotation-confirm-total')).toHaveTextContent('$4.760');
    expect(within(review).getByText('$760')).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar y crear' }));
    await screen.findByText('Cotización guardada');
    expect(api.post).toHaveBeenCalledWith('/quotations', expect.objectContaining({
      formaPago: 'transferencia', disponibilidadTrabajo: null, validezDias: 10,
      descuentoTipo: 'porcentaje', descuentoValor: 20,
      items: [expect.objectContaining({ descuentoTipo: null, descuentoValor: 0, estadoOperativo: 'pendiente' })],
    }));
  });

  it('honra el descuento por línea de una captura antigua sin vehículo ni etapa guardados', async () => {
    await saveFormDraft(7, 'quotation:new', legacyDraft, 'legacy-discounts');
    renderCreate();
    fireEvent.click(await screen.findByRole('button', { name: 'Recuperar formulario' }));
    expect(screen.getByRole('button', { name: '3. Servicios' })).toHaveAttribute('aria-current', 'step');
    expect(screen.getByRole('article', { name: 'Repuesto ACC 1' })).toHaveTextContent('10%');
    expect(screen.getByTestId('item-subtotal-0')).toHaveTextContent('$4.500');
    expect(screen.getByLabelText('Descuento general en pesos')).toHaveValue('500');
    expect(screen.getByLabelText('Descuento general en porcentaje')).toHaveValue(11.11);
    expect(screen.getByTestId('quotation-total')).toHaveTextContent('$4.760');
    fireEvent.click(screen.getByRole('button', { name: 'Crear cotización' }));
    const review = await screen.findByRole('dialog', { name: 'Confirmar emisión' });
    expect(within(review).getByText('Cliente Repuestos')).toBeInTheDocument();
    expect(within(review).getByText('Sin vehículo')).toBeInTheDocument();
    expect(within(review).getByText('$4.000')).toBeInTheDocument();
    expect(within(review).getByText('$760')).toBeInTheDocument();
    expect(within(review).getByTestId('quotation-confirm-total')).toHaveTextContent('$4.760');
    fireEvent.click(within(review).getByRole('button', { name: 'Confirmar y crear' }));
    await screen.findByText('Cotización guardada');
    expect(api.post).toHaveBeenCalledWith('/quotations', expect.objectContaining({
      clientId: 7, vehicleId: null, descuentoTipo: 'fijo', descuentoValor: 500,
      items: [expect.objectContaining({ catalogItemId: 9, descuentoTipo: 'porcentaje', descuentoValor: 10 })],
    }));
  });

  it('rechaza al emitir una captura con un descuento mayor al importe de la línea', async () => {
    await saveFormDraft(7, 'quotation:new', {
      ...legacyDraft,
      commercial: { ...legacyDraft.commercial, descuentoValor: '0' },
      items: [{ ...legacyDraft.items[0], descuentoTipo: 'fijo', descuentoValor: '6000' }],
    }, 'legacy-excessive-discount');
    renderCreate();
    fireEvent.click(await screen.findByRole('button', { name: 'Recuperar formulario' }));
    fireEvent.click(screen.getByRole('button', { name: 'Crear cotización' }));
    expect(api.post).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Confirmar emisión' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('alert').some((alert) => alert.textContent?.includes('descuento no puede superar'))).toBe(true);
  });

  it('conserva el vehículo y los trabajos D&P recuperados cuando se intenta quitar el vehículo', async () => {
    const selection = {
      configurationRevision: 1, bodyTypeId: vehicle.dpBodyTypeId, sizeId: vehicle.dpSizeId,
      scope: 'piece' as const, pieceId: 'puerta', positionId: 'FL',
      operations: [{ operationId: 'painting_full' }],
    };
    const quote = calculateDpWorkQuote(createDefaultDpConfiguration(), selection, 1);
    const dpItem = {
      ...legacyDraft.items[0], key: 'recovered-dp', catalogItemId: null, catalogTipo: null, catalogStock: null,
      division: 'DP' as const, subtipo: 'servicio_dp' as const, tipoLinea: 'estandar' as const,
      descripcion: 'Pintura de puerta', precioUnitario: String(quote.precioUnitario),
      descuentoTipo: null, descuentoValor: '0', dpPricing: selection, dpPricingSnapshot: quote,
    };
    await saveFormDraft(7, 'quotation:new', {
      ...legacyDraft, vehicle, items: [dpItem],
      commercial: { ...legacyDraft.commercial, descuentoTipo: null, descuentoValor: '0' },
    } satisfies QuotationRecovery, 'recovered-dp-vehicle');
    renderCreate();
    fireEvent.click(await screen.findByRole('button', { name: 'Recuperar formulario' }));
    expect(screen.getByRole('button', { name: 'Editar servicio D&P 1' })).toBeInTheDocument();
    const subtotal = screen.getByTestId('item-subtotal-0').textContent;
    fireEvent.click(screen.getByRole('button', { name: '2. Vehículo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Quitar vehículo' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Quita esos trabajos antes de cambiar el vehículo');
    expect(screen.getByText('ABCD12')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Quitar vehículo' })).toBeInTheDocument();
    await nextStep('3. Servicios');
    expect(screen.getByRole('button', { name: 'Editar servicio D&P 1' })).toBeInTheDocument();
    expect(screen.getByTestId('item-subtotal-0')).toHaveTextContent(subtotal!);
    await act(async () => { await flushFormDrafts(); });
    expect((await loadFormDraft(7, 'quotation:new', quotationRecoverySchema))?.payload).toMatchObject({
      vehicle: { id: 4, patente: 'ABCD12', dpBodyTypeId: selection.bodyTypeId, dpSizeId: selection.sizeId },
      items: [expect.objectContaining({ dpPricing: selection, dpPricingSnapshot: quote, precioUnitario: dpItem.precioUnitario })],
    });
    expect(api.post).not.toHaveBeenCalled();
  });

  it('valida el descuento general excesivo en el esquema antes de abrir la confirmación', async () => {
    await startCreate();
    await selectClient();
    await goToServices();
    await selectPart();
    fireEvent.change(screen.getByLabelText('Descuento general en pesos'), { target: { value: '6000' } });
    expect(screen.getByLabelText('Descuento general en pesos')).toHaveAttribute('aria-invalid', 'true');
    // Se envía el formulario directamente para comprobar el esquema, además del max del porcentaje.
    fireEvent.submit(screen.getByRole('button', { name: 'Crear cotización' }).closest('form')!);
    expect(screen.getAllByRole('alert').some((alert) => alert.textContent?.includes('descuento no puede superar'))).toBe(true);
    expect(screen.queryByRole('dialog', { name: 'Confirmar emisión' })).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('retira el repuesto ACC del catálogo mientras está seleccionado y lo ofrece al quitarlo', async () => {
    await startCreate();
    await selectClient();
    await goToServices();
    await selectPart();
    expect(screen.queryByRole('button', { name: 'Configurar Filtro de aceite' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar ítem 1' }));
    expect(await screen.findByRole('button', { name: 'Configurar Filtro de aceite' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('article', { name: 'Repuesto ACC 1' })).not.toBeInTheDocument());
    await selectPart();
    expect(screen.getAllByRole('article', { name: 'Repuesto ACC 1' })).toHaveLength(1);
    expect(screen.getByTestId('quotation-total')).toHaveTextContent('$5.950');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('muestra Guardando mientras la API confirma la cotización y evita envíos repetidos', async () => {
    let finish!: (value: { data: { quotation: { id: number } } }) => void;
    vi.mocked(api.post).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await startCreate();
    await selectClient();
    await goToServices();
    await selectPart();
    fireEvent.click(screen.getByRole('button', { name: 'Crear cotización' }));
    const confirm = await screen.findByRole('button', { name: 'Confirmar y crear' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(await screen.findByRole('status', { name: 'Guardando cotización…' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Creando/ })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /Creando/ }));
    expect(api.post).toHaveBeenCalledTimes(1);
    await act(async () => { finish({ data: { quotation: { id: 99 } } }); });
    expect(await screen.findByText('Cotización guardada')).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('recupera la etapa, cliente, vehículo, condiciones, descuento e ítems y limpia la captura al emitir', async () => {
    const first = await startCreate();
    await selectClient();
    await nextStep('2. Vehículo');
    await selectVehicle();
    await nextStep('3. Servicios');
    await selectPart();
    fireEvent.change(screen.getByLabelText('Descuento general en pesos'), { target: { value: '500' } });
    fireEvent.change(screen.getByLabelText('Notas comerciales o garantía'), { target: { value: 'Garantía acordada' } });
    fireEvent.change(screen.getByLabelText('Validez (días)'), { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: 'Anterior' }));
    await act(async () => { await flushFormDrafts(); });
    expect((await loadFormDraft(7, 'quotation:new', quotationRecoverySchema))?.payload).toMatchObject({
      activeStep: 1, client: { id: 7 }, vehicle: { id: 4 },
    });
    first.unmount();
    renderCreate();
    fireEvent.click(await screen.findByRole('button', { name: 'Recuperar formulario' }));
    expect(screen.getByRole('button', { name: '2. Vehículo' })).toHaveAttribute('aria-current', 'step');
    expect(screen.getByText('ABCD12')).toBeInTheDocument();
    await nextStep('3. Servicios');
    expect(screen.getByText('Filtro de aceite')).toBeInTheDocument();
    expect(screen.getByLabelText('Notas comerciales o garantía')).toHaveValue('Garantía acordada');
    expect(screen.queryByLabelText('Disponibilidad del trabajo')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Validez (días)')).toHaveValue(8);
    expect(screen.getByLabelText('Descuento general en pesos')).toHaveValue('500');
    expect(screen.getByLabelText('Descuento general en porcentaje')).toHaveValue(10);
    expect(screen.getByTestId('quotation-total')).toHaveTextContent('$5.355');
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Crear cotización' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar y crear' }));
    expect(await screen.findByText('Cotización guardada')).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledWith('/quotations', expect.objectContaining({ clientId: 7, vehicleId: 4 }));
    await act(async () => { await flushFormDrafts(); });
    expect(await loadFormDraft(7, 'quotation:new', quotationRecoverySchema)).toBeNull();
  });

  it('no recupera la captura de otro usuario y confirma antes de descartarla', async () => {
    const first = await startCreate();
    await selectClient();
    await goToServices();
    fireEvent.change(screen.getByLabelText('Notas comerciales o garantía'), { target: { value: 'Sólo usuario 7' } });
    await act(async () => { await flushFormDrafts(); });
    first.unmount();
    useAuthStore.setState({ user: { id: 8, nombre: 'Otro', email: 'otro@example.com', role: 'vendedor' } });
    const second = await startCreate();
    expect(screen.queryByText('Tienes un formulario pendiente')).not.toBeInTheDocument();
    await selectClient();
    await goToServices();
    expect(screen.getByLabelText('Notas comerciales o garantía')).toHaveValue('');
    await act(async () => { await flushFormDrafts(); });
    second.unmount();
    useAuthStore.setState({ user: { id: 7, nombre: 'Vendedor', email: 'v@example.com', role: 'vendedor' } });
    renderCreate();
    fireEvent.click(await screen.findByRole('button', { name: 'Empezar de nuevo' }));
    expect(screen.getByRole('button', { name: 'Conservar captura' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Descartar captura' }));
    await waitFor(() => expect(screen.queryByText('Tienes un formulario pendiente')).not.toBeInTheDocument());
    await act(async () => { await flushFormDrafts(); });
    expect(screen.getByRole('button', { name: '1. Cliente' })).toHaveAttribute('aria-current', 'step');
    expect(screen.queryByText('Cliente Repuestos')).not.toBeInTheDocument();
    expect(await loadFormDraft(7, 'quotation:new', quotationRecoverySchema)).toBeNull();
    await selectClient();
    await goToServices();
    expect(screen.getByLabelText('Notas comerciales o garantía')).toHaveValue('');
    await act(async () => { await flushFormDrafts(); });
  });

  it('registra la confirmación del servidor aunque se abandone la pantalla durante el guardado', async () => {
    let finish!: (value: { data: { quotation: { id: number } } }) => void;
    vi.mocked(api.post).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const first = await startCreate();
    await selectClient();
    await goToServices();
    await selectPart();
    fireEvent.click(screen.getByRole('button', { name: 'Crear cotización' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar y crear' }));
    expect(await screen.findByRole('status', { name: 'Guardando cotización…' })).toBeInTheDocument();
    const leave = new Event('beforeunload', { cancelable: true });
    act(() => { window.dispatchEvent(leave); });
    expect(leave.defaultPrevented).toBe(true);
    first.unmount();
    await act(async () => { finish({ data: { quotation: { id: 99 } } }); });
    await waitFor(async () => expect(await loadFormDraft(7, 'quotation:new', quotationRecoverySchema)).toBeNull());
    expect(api.post).toHaveBeenCalledTimes(1);
    await startCreate();
    expect(screen.queryByText('Tienes un formulario pendiente')).not.toBeInTheDocument();
  });

});
