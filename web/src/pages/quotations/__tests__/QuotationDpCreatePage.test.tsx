import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { calculateDpWorkQuote, createDefaultDpConfiguration, dpQuoteInputSchema } from '@unithor/shared';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getNavigationGroups } from '../../../components/layout/navigation';
import { api } from '../../../lib/api';
import { dpQuotationRecoverySchema } from '../../../lib/dp-quotation-recovery';
import * as formRecovery from '../../../lib/form-recovery';
import { quotationRecoverySchema } from '../../../lib/form-recovery.schemas';
import { APP_ROUTES, hasRouteAccess } from '../../../lib/route-access';
import { useAuthStore } from '../../../stores/auth.store';
import QuotationDpCreatePage from '../QuotationDpCreatePage';

import type { DpQuotationLine, DpQuotationRecovery } from '../../../lib/dp-quotation-recovery';
import type { CatalogItem, PaginatedResponse, QuickSearchVehicle } from '../../../types/entities';
import type { DpConfigurationRecord, DpQuoteInput } from '@unithor/shared';
import type { AxiosResponse } from 'axios';

vi.mock('../../../lib/api', () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
  },
  getCookie: vi.fn(),
  setSessionExpiredHandler: vi.fn(),
}));

const vehicle: QuickSearchVehicle = {
  id: 21,
  patente: 'ABCD12',
  marca: 'Toyota',
  modelo: 'RAV4',
  ano: 2023,
  dpBodyTypeId: 'suv',
  dpSizeId: 'L',
  client: { id: 7, nombre: 'Transportes D&P', rut: '76123456-7' },
};
const hatchback = { ...vehicle, dpBodyTypeId: 'hatchback', dpSizeId: 'M' };

const accPart: CatalogItem = {
  id: 50,
  tipo: 'parte',
  division: 'ACC',
  subtipo: 'a_pedido',
  codigo: 'REP-50',
  nombre: 'Manilla puerta delantera',
  descripcion: 'Original',
  unidadMedida: 'unidad',
  precio: 45000,
  horasHombreEstandar: null,
  stock: 0,
  stockMinimo: 0,
  createdAt: '2026-11-20T10:00:00.000Z',
  updatedAt: '2026-11-20T10:00:00.000Z',
};

const dpRecord = (): DpConfigurationRecord => ({
  revision: 2,
  configuration: createDefaultDpConfiguration(),
  updatedAt: '2026-11-24T10:00:00.000Z',
  lastEditor: null,
});

const queryClients = new Set<QueryClient>();

function renderPage() {
  const clientQuery = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  queryClients.add(clientQuery);
  return render(
    <QueryClientProvider client={clientQuery}>
      <MemoryRouter initialEntries={['/quotations/new-dp']}>
        <Routes>
          <Route path="/quotations/new-dp" element={<QuotationDpCreatePage />} />
          <Route path="/quotations/dp" element={<h1>Cotizaciones D&amp;P</h1>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function draftLine(patch: Partial<DpQuoteInput> = {}, discount = '0'): DpQuotationLine {
  const quote = calculateDpWorkQuote(dpRecord().configuration, dpQuoteInputSchema.parse({
    configurationRevision: 2, bodyTypeId: 'hatchback', sizeId: 'M', pieceId: 'retrovisor', positionId: 'L',
    operations: [{ operationId: 'painting_full' }], ...patch,
  }), 2);
  return {
    key: crypto.randomUUID(), division: 'DP', subtipo: 'servicio_dp', tipoLinea: 'estandar', catalogItemId: null,
    descripcion: `${quote.pieceLabel} · ${quote.positionLabel}`, unidadMedida: 'unidad', cantidad: '1',
    precioUnitario: String(quote.precioUnitario), descuentoTipo: discount === '0' ? null : 'fijo', descuentoValor: discount,
    dpPricing: quote.selection, dpPricingSnapshot: quote,
  };
}

function recoveryDraft(patch: Partial<DpQuotationRecovery> = {}): DpQuotationRecovery {
  return {
    selectedVehicle: null, plateReference: 'WXYZ-98', photos: [],
    bodyTypeId: 'hatchback', sizeId: 'M', items: [draftLine()],
    commercial: { formaPago: 'transferencia', disponibilidadTrabajo: '', validezDias: '5', descuentoTipo: null, descuentoValor: '0' },
    notas: '', workspaceMode: 'piece', selectedPieceKey: null, editingLineKey: null, opIds: [], damageLevelId: '',
    pieceDiscountType: null, pieceDiscountValue: '', accSearch: '', accSubtype: 'all', createdQuotationId: null,
    ...patch,
  };
}

const readDraft = () => formRecovery.loadFormDraft(3, 'quotation:dp:new', dpQuotationRecoverySchema);
const flushDrafts = () => act(async () => { await formRecovery.flushFormDrafts(); });

function choose(name: string, value: string) {
  fireEvent.change(screen.getByRole('combobox', { name }), { target: { value } });
}

async function startPieceQuote(bodyType = 'hatchback', size = 'M') {
  const plate = await screen.findByRole('combobox', { name: 'Patente' });
  await waitFor(() => expect(plate).toBeEnabled());
  choose('Patente', 'WXYZ98');
  choose('Carrocería', bodyType);
  choose('Tamaño', size);
  fireEvent.click(screen.getByRole('tab', { name: 'Por pieza' }));
}

async function recoverDraft(draft: DpQuotationRecovery) {
  await flushDrafts();
  await formRecovery.saveFormDraft(3, 'quotation:dp:new', dpQuotationRecoverySchema.parse(draft), crypto.randomUUID());
  expect(await readDraft()).not.toBeNull();
  const page = renderPage();
  fireEvent.click(await screen.findByRole('button', { name: 'Recuperar formulario' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Emitir Cotización D&P' })).toBeEnabled());
  return page;
}

describe('Cotización D&P (módulo dedicado y sidebar)', () => {
  afterEach(async () => {
    cleanup();
    for (const queryClient of queryClients) queryClient.clear();
    queryClients.clear();
    // Settle recovery effects before the next case receives its own IndexedDB.
    await flushDrafts();
  });

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    useAuthStore.setState({
      user: {
        id: 3,
        nombre: 'Asesor Comercial',
        email: 'comercial@unithor.cl',
        role: 'vendedor',
        permissions: [
          { modulo: 'cotizaciones_dp', accion: 'read' },
          { modulo: 'cotizaciones_dp', accion: 'create' },
          { modulo: 'taller', accion: 'read' },
        ],
      },
      isAuthenticated: true,
      isLoading: false,
    });

    vi.mocked(api.get).mockImplementation((url) => {
      if (url === '/catalog/dp') {
        return Promise.resolve({ data: dpRecord() } as AxiosResponse);
      }
      if (url === '/search/quick') {
        return Promise.resolve({
          data: { clients: [], vehicles: [vehicle] },
        } as AxiosResponse);
      }
      if (url === '/vehicles') {
        return Promise.resolve({
          data: { items: [vehicle], total: 1, page: 1, pageSize: 8, totalPages: 1 },
        } as AxiosResponse);
      }
      if (url === '/catalog') {
        return Promise.resolve({
          data: { items: [accPart], total: 1, page: 1, pageSize: 8, totalPages: 1 },
        } as AxiosResponse<PaginatedResponse<CatalogItem>>);
      }
      return Promise.reject(new Error(`GET inesperado: ${url}`));
    });

    vi.mocked(api.post).mockImplementation(async (url, raw) => {
      if (url === '/catalog/dp/quote') {
        return {
          data: { quote: calculateDpWorkQuote(dpRecord().configuration, dpQuoteInputSchema.parse(raw), 2) },
        } as AxiosResponse;
      }
      if (url === '/quotations') {
        return { data: { quotation: { id: 99, codigo: 'COT-2026-0099' } } } as AxiosResponse;
      }
      return Promise.reject(new Error(`POST inesperado: ${url}`));
    });
  });

  it('expone Cotización D&P en el sidebar cuando el rol tiene su propio permiso', () => {
    const vendedorNav = getNavigationGroups(useAuthStore.getState().user);
    const comercialGroup = vendedorNav.find((g) => g.heading === 'Comercial');
    expect(comercialGroup?.items.some((i) => i.label === 'Cotizaciones D&P' && i.path === '/quotations/dp')).toBe(true);

    const sinPermiso = {
      id: 9,
      nombre: 'Bodega',
      email: 'b@unithor.cl',
      role: 'bodeguero' as const,
      permissions: [{ modulo: 'almacen' as const, accion: 'read' as const }],
    };
    expect(hasRouteAccess(sinPermiso, APP_ROUTES.quotationDpCreate)).toBe(false);
    expect(getNavigationGroups(sinPermiso).flatMap((g) => g.items).some((i) => i.path === '/quotations/dp')).toBe(false);
  });

  it('vuelve al listado de cotizaciones D&P con el botón volver', async () => {
    renderPage();
    const back = await screen.findByRole('link', { name: 'Volver a cotizaciones D&P' });
    expect(back).toHaveAttribute('href', '/quotations/dp');
    expect(back).toHaveTextContent('Volver');
    fireEvent.click(back);
    expect(await screen.findByRole('heading', { name: 'Cotizaciones D&P' })).toBeInTheDocument();
  });

  it('habilita la cotización paso a paso desde la patente y muestra solo el alcance elegido', async () => {
    renderPage();
    const plate = await screen.findByRole('combobox', { name: 'Patente' });
    await waitFor(() => expect(plate).toBeEnabled());
    expect(screen.getAllByRole('combobox')).toEqual([plate]);
    expect(screen.queryByRole('tab', { name: 'Por pieza' })).not.toBeInTheDocument();
    choose('Patente', 'WXYZ');
    expect(screen.queryByRole('combobox', { name: 'Carrocería' })).not.toBeInTheDocument();
    choose('Patente', 'WXYZ98');
    expect(plate).toHaveValue('WXYZ-98');
    expect(screen.getByRole('combobox', { name: 'Carrocería' })).toHaveValue('');
    expect(screen.queryByRole('combobox', { name: 'Tamaño' })).not.toBeInTheDocument();
    choose('Carrocería', 'hatchback');
    expect(screen.getByRole('combobox', { name: 'Tamaño' })).toHaveValue('');
    expect(screen.queryByRole('tab', { name: 'Por pieza' })).not.toBeInTheDocument();
    choose('Tamaño', 'M');
    expect(screen.getByRole('tab', { name: 'Por pieza' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.queryByRole('searchbox', { name: 'Buscar pieza o ubicación' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Global / Completo' }));
    expect(screen.getByRole('button', { name: /Pintura completa con puertas abiertas/ })).toBeInTheDocument();
    expect(screen.queryByRole('searchbox', { name: 'Buscar pieza o ubicación' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Por pieza' }));
    const map = screen.getByRole('group', { name: 'Diagrama interactivo del vehículo' });
    fireEvent.click(within(map).getByRole('button', { name: 'Capó · Única' }));
    expect(screen.queryByRole('combobox', { name: 'Nivel de daño' })).not.toBeInTheDocument();
    choose('Reparación', 'repair_dent');
    choose('Nivel de daño', 'D2');
    choose('Servicios adicionales', 'dismantling');
    choose('Servicios adicionales', 'polishing_piece');
    fireEvent.click(screen.getByRole('button', { name: 'Quitar Desmontaje y montaje' }));
    expect(screen.getByRole('button', { name: 'Quitar Pulido por pieza' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Quitar Desmontaje y montaje' })).not.toBeInTheDocument();
  });

  it('busca por ubicación, abre el editor y vuelve al mapa sin perder la selección', async () => {
    renderPage();
    await startPieceQuote();
    const search = await screen.findByRole('searchbox', { name: 'Buscar pieza o ubicación' });
    await waitFor(() => expect(search).toBeEnabled());
    expect(screen.queryByRole('group', { name: 'Piezas disponibles' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Selecciona una pieza en el mapa/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Otras piezas' }));
    expect(screen.getByRole('group', { name: 'Piezas disponibles' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar piezas' }));
    fireEvent.change(search, { target: { value: 'delantera izquierda puerta' } });
    const results = screen.getByRole('group', { name: 'Piezas disponibles' });
    const door = within(results).getByRole('button', { name: 'Puerta · Delantera izquierda' });
    expect(within(results).getAllByRole('button')).toHaveLength(1);
    fireEvent.click(door);
    const editor = screen.getByRole('region', { name: 'Configurar Puerta · Delantera izquierda' });
    expect(editor).toHaveFocus();
    choose('Pintura', 'painting_full');
    fireEvent.click(within(editor).getByRole('button', { name: 'Volver al mapa' }));
    fireEvent.click(door);
    expect(within(editor).getByRole('combobox', { name: 'Pintura' })).toHaveValue('painting_full');
    fireEvent.click(within(editor).getByRole('button', { name: 'Agregar pieza' }));
    await screen.findByText(/Puerta · Delantera izquierda: agregado al presupuesto/);
    fireEvent.change(search, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cotizadas (1)' }));
    expect(within(screen.getByRole('group', { name: 'Piezas disponibles' })).getAllByRole('button')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /Ver presupuesto/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Ver cotizaciones/ })).not.toBeInTheDocument();
    expect(screen.getByText('Precio total')).toBeInTheDocument();
    expect(screen.getByText('IVA')).toBeInTheDocument();
  });

  it('emite conceptos D&P y ACC con una patente nueva y sin crear cliente ni vehículo', async () => {
    renderPage();
    await startPieceQuote('suv', 'L');

    expect(screen.queryByRole('region', { name: 'Cliente' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Buscar cliente' })).not.toBeInTheDocument();

    // Seleccionar puerta delantera izquierda desde el mapa visual SVG
    const svgMap = screen.getByRole('group', { name: 'Diagrama interactivo del vehículo' });
    fireEvent.click(within(svgMap).getByRole('button', { name: 'Puerta · Delantera izquierda' }));

    // Marcar Desabolladura + Daño D2 + Pintura completa
    choose('Reparación', 'repair_dent');
    choose('Nivel de daño', 'D2');
    choose('Pintura', 'painting_full');

    // Agregar pieza al presupuesto
    fireEvent.click(screen.getByRole('button', { name: 'Agregar pieza' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/catalog/dp/quote', expect.objectContaining({
      bodyTypeId: 'suv',
      sizeId: 'L',
      pieceId: 'puerta',
      positionId: 'FL',
      damageLevelId: 'D2',
    })));

    // Vincular repuesto ACC a pedido
    fireEvent.click(screen.getByRole('tab', { name: 'Repuestos ACC' }));
    await screen.findByText('Manilla puerta delantera');
    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }));

    fireEvent.click(screen.getByRole('button', { name: 'Emitir Cotización D&P' }));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/quotations', expect.objectContaining({
      vehicleId: null,
      origen: 'dp',
      dpBodyTypeId: 'suv',
      dpSizeId: 'L',
      dpVehicleRef: 'WXYZ-98',
      items: expect.arrayContaining([
        expect.objectContaining({ division: 'DP', subtipo: 'servicio_dp' }),
        expect.objectContaining({ division: 'ACC', subtipo: 'a_pedido', catalogItemId: 50 }),
      ]),
    })));
    expect(vi.mocked(api.post).mock.lastCall?.[1]).not.toHaveProperty('clientId');
    expect(api.post).not.toHaveBeenCalledWith('/vehicles', expect.anything());
    expect(await screen.findByRole('heading', { name: 'Cotizaciones D&P' })).toBeInTheDocument();
  });

  it('permite cotizar D&P con vehículo registrado por patente', async () => {
    renderPage();
    const plateInput = await screen.findByRole('combobox', { name: 'Patente' });
    await waitFor(() => expect(plateInput).toBeEnabled());
    fireEvent.focus(plateInput);
    fireEvent.change(plateInput, { target: { value: 'ABCD' } });
    fireEvent.click(await screen.findByRole('button', { name: /ABCD-12/ }));
    expect(screen.getByRole('combobox', { name: 'Carrocería' })).toHaveValue('suv');
    expect(screen.getByRole('combobox', { name: 'Tamaño' })).toHaveValue('L');
    fireEvent.click(screen.getByRole('tab', { name: 'Por pieza' }));

    const svgMap = screen.getByRole('group', { name: 'Diagrama interactivo del vehículo' });
    fireEvent.click(within(svgMap).getByRole('button', { name: 'Capó · Única' }));
    choose('Pintura', 'painting_full');
    fireEvent.click(screen.getByRole('button', { name: 'Agregar pieza' }));
    await screen.findByText('Presupuesto (1)');

    fireEvent.click(screen.getByRole('button', { name: 'Emitir Cotización D&P' }));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/quotations', expect.objectContaining({
      vehicleId: 21,
      dpBodyTypeId: 'suv',
      dpSizeId: 'L',
    })));
  });

  it('acumula fotos de cámara y galería y las conserva tras un fallo de envío', async () => {
    const photo = (name: string) => new File(['photo'], name, { type: 'image/png' });
    const page = await recoverDraft(recoveryDraft({
      selectedVehicle: hatchback, photo: { name: 'anterior.png', file: photo('anterior.png') },
    }));
    expect(screen.getByRole('button', { name: 'Tomar foto' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Elegir imágenes' })).toBeEnabled();
    const camera = screen.getByLabelText('Foto de la cámara');
    const gallery = screen.getByLabelText('Imágenes de la galería');
    expect(camera).toHaveAttribute('capture', 'environment');
    expect(camera).not.toHaveAttribute('multiple');
    expect(gallery).toHaveAttribute('multiple');
    expect(gallery).not.toHaveAttribute('capture');
    fireEvent.change(gallery, { target: { files: [photo('puerta.png'), photo('techo.png')] } });
    fireEvent.change(camera, { target: { files: [photo('capo.png')] } });
    const list = screen.getByRole('list', { name: 'Fotos seleccionadas' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(4);
    fireEvent.click(within(list).getByRole('button', { name: 'Quitar techo.png' }));
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    vi.mocked(api.post).mockRejectedValueOnce(new Error('Almacenamiento temporalmente indisponible'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Emitir Cotización D&P' }));
    });
    await screen.findByRole('alert');
    await flushDrafts();
    const expectedNames = ['anterior.png', 'puerta.png', 'capo.png'];
    expect((await readDraft())?.payload.photos.map(({ name }) => name)).toEqual(expectedNames);
    page.unmount();

    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Recuperar formulario' }));
    for (const name of expectedNames) expect(screen.getByText(name)).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Patente' })).toHaveValue('ABCD-12');
    fireEvent.click(screen.getByRole('button', { name: 'Emitir Cotización D&P' }));
    await screen.findByRole('heading', { name: 'Cotizaciones D&P' });

    const requestBody: unknown = vi.mocked(api.post).mock.lastCall?.[1];
    expect(requestBody).toBeInstanceOf(FormData);
    if (!(requestBody instanceof FormData)) throw new Error('Falta el formulario con foto');
    const payload = requestBody.get('payload');
    const quoteData: unknown = JSON.parse(String(payload));
    expect(quoteData).toMatchObject({
      vehicleId: 21, dpVehicleRef: 'ABCD-12', formaPago: 'transferencia', validezDias: 5,
    });
    expect(quoteData).not.toHaveProperty('clientId');
    expect(requestBody.getAll('foto')).toEqual(expectedNames.map((name) => expect.objectContaining({ name, type: 'image/png' })));
    expect(await readDraft()).toBeNull();
  });

  it('persiste y recupera filas, descuentos y el editor sin guardar después de recargar, sin emitir automáticamente', async () => {
    const first = renderPage();
    await startPieceQuote('pickup');
    const map = screen.getByRole('group', { name: 'Diagrama interactivo del vehículo' });
    fireEvent.click(within(map).getByRole('button', { name: 'Retrovisor · Izquierda' }));
    choose('Pintura', 'painting_full');
    fireEvent.change(screen.getByLabelText('Tipo descuento pieza'), { target: { value: 'porcentaje' } });
    fireEvent.change(screen.getByLabelText('Valor descuento pieza'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Agregar pieza' }));
    await screen.findByText('Presupuesto (1)');
    fireEvent.click(screen.getByRole('button', { name: /Editar Retrovisor/ }));
    choose('Reparación', 'repair_dent');
    choose('Nivel de daño', 'D2');
    fireEvent.change(screen.getByLabelText('Valor descuento pieza'), { target: { value: '20' } });
    fireEvent.change(screen.getByLabelText('Tipo de descuento general'), { target: { value: 'fijo' } });
    fireEvent.change(screen.getByLabelText('Descuento general'), { target: { value: '500' } });
    fireEvent.change(screen.getByLabelText('Disponibilidad del trabajo'), { target: { value: 'El lunes' } });
    fireEvent.change(screen.getByLabelText('Notas (opcional)'), { target: { value: 'Igualar color' } });
    await flushDrafts();
    const saved = (await readDraft())!;
    expect(saved.payload.items[0]).toMatchObject({ descuentoTipo: 'porcentaje', descuentoValor: '10', dpPricing: { bodyTypeId: 'pickup' } });
    expect(saved.payload.editingLineKey).toBe(saved.payload.items[0].key);
    first.unmount();

    renderPage();
    await screen.findByRole('button', { name: 'Recuperar formulario' });
    expect(screen.getByRole('combobox', { name: 'Patente' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Emitir Cotización D&P' })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Diagrama interactivo del vehículo' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Tipo descuento pieza')).not.toBeInTheDocument();
    await flushDrafts();
    expect((await readDraft())!.payload).toEqual(saved.payload);
    fireEvent.click(screen.getByRole('button', { name: 'Recuperar formulario' }));
    expect(screen.getByRole('combobox', { name: 'Carrocería' })).toHaveValue('pickup');
    expect(screen.getByRole('combobox', { name: 'Patente' })).toHaveValue('WXYZ-98');
    expect(screen.getByLabelText('Disponibilidad del trabajo')).toHaveValue('El lunes');
    expect(screen.queryByLabelText('Validez (días)')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Forma de pago')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Notas (opcional)')).toHaveValue('Igualar color');
    expect(screen.getByLabelText('Descuento general')).toHaveValue('500');
    expect(screen.getByRole('button', { name: 'Actualizar pieza' })).toBeEnabled();
    expect(screen.getByLabelText('Valor descuento pieza')).toHaveValue(20);
    expect(screen.getByRole('combobox', { name: 'Nivel de daño' })).toHaveValue('D2');
    expect(api.post).toHaveBeenCalledTimes(1); // Only the explicit piece validation before reload.
    fireEvent.click(screen.getByRole('button', { name: 'Actualizar pieza' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Actualizar pieza' })).not.toBeInTheDocument());
    expect(screen.getByText('Presupuesto (1)')).toBeInTheDocument();
    await flushDrafts();
    expect((await readDraft())!.payload.items[0]).toMatchObject({ descuentoValor: '20', dpPricing: { damageLevelId: 'D2' } });
  });

  it('recupera el vehículo registrado y el workspace ACC con sus filtros', async () => {
    const page = await recoverDraft(recoveryDraft({ selectedVehicle: vehicle, bodyTypeId: 'suv', sizeId: 'L', items: [] }));
    fireEvent.click(screen.getByRole('tab', { name: 'Repuestos ACC' }));
    fireEvent.change(screen.getByLabelText('Buscar repuesto ACC'), { target: { value: 'Manilla' } });
    fireEvent.click(screen.getByRole('button', { name: 'A pedido' }));
    await flushDrafts();
    page.unmount();
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Recuperar formulario' }));
    expect(screen.getByRole('combobox', { name: 'Patente' })).toHaveValue('ABCD-12');
    expect(screen.getByRole('tab', { name: 'Repuestos ACC' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByLabelText('Buscar repuesto ACC')).toHaveValue('Manilla');
    await flushDrafts();
    expect((await readDraft())!.payload.accSubtype).toBe('a_pedido');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('confirma el descarte y conserva las capturas de otros usuarios y de cotización ordinaria', async () => {
    const draft = recoveryDraft({ notas: 'Sólo usuario 3' });
    await formRecovery.saveFormDraft(3, 'quotation:dp:new', draft, 'dp-test');
    await formRecovery.saveFormDraft(4, 'quotation:dp:new', recoveryDraft({ notas: 'Sólo usuario 4' }), 'other');
    await formRecovery.saveFormDraft(3, 'quotation:new', { client: null, notas: 'Ordinaria', items: [], commercial: draft.commercial, createdQuotationId: null }, 'ordinary');
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Empezar de nuevo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Conservar captura' }));
    expect((await readDraft())!.payload.notas).toBe('Sólo usuario 3');
    fireEvent.click(screen.getByRole('button', { name: 'Empezar de nuevo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Descartar captura' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Patente' })).toBeEnabled());
    expect(screen.getByRole('combobox', { name: 'Patente' })).toHaveValue('');
    expect(screen.queryByLabelText('Notas (opcional)')).not.toBeInTheDocument();
    await flushDrafts();
    expect(await readDraft()).toBeNull();
    expect((await formRecovery.loadFormDraft(4, 'quotation:dp:new', dpQuotationRecoverySchema))!.payload.notas).toBe('Sólo usuario 4');
    expect((await formRecovery.loadFormDraft(3, 'quotation:new', quotationRecoverySchema))!.payload.notas).toBe('Ordinaria');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('conserva la captura y permite seguir editando tras un error al emitir', async () => {
    vi.mocked(api.post).mockRejectedValue(new Error('Sin conexión'));
    const page = await recoverDraft(recoveryDraft({ selectedVehicle: hatchback }));
    fireEvent.click(screen.getByRole('button', { name: 'Emitir Cotización D&P' }));
    await screen.findByText(/La captura se conserva para reintentar/);
    expect(screen.getByRole('button', { name: 'Emitir Cotización D&P' })).toBeEnabled();
    fireEvent.change(screen.getByLabelText('Notas (opcional)'), { target: { value: 'Reintentar mañana' } });
    await flushDrafts();
    expect((await readDraft())!.payload).toMatchObject({ notas: 'Reintentar mañana', createdQuotationId: null, items: [expect.anything()] });
    page.unmount();
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Recuperar formulario' }));
    expect(screen.getByLabelText('Notas (opcional)')).toHaveValue('Reintentar mañana');
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('recupera la lista D&P sin reemitir si falla la limpieza local', async () => {
    const page = await recoverDraft(recoveryDraft({ selectedVehicle: hatchback }));
    const clear = vi.spyOn(formRecovery, 'deleteFormDraft').mockRejectedValueOnce(new Error('Almacenamiento ocupado'));
    fireEvent.click(screen.getByRole('button', { name: 'Emitir Cotización D&P' }));
    expect(await screen.findByRole('heading', { name: 'Cotizaciones D&P' })).toBeInTheDocument();
    expect((await readDraft())!.payload.createdQuotationId).toBe(99);
    expect(clear).toHaveBeenCalled();
    page.unmount();
    clear.mockRestore();
    renderPage();
    await screen.findByRole('button', { name: 'Recuperar formulario' });
    expect(api.post).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Recuperar formulario' }));
    expect(await screen.findByRole('heading', { name: 'Cotizaciones D&P' })).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(await readDraft()).toBeNull();
  });

  it('termina de guardar una sola vez si se abandona la página durante la petición', async () => {
    let finish!: (value: AxiosResponse) => void;
    vi.mocked(api.post).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const page = await recoverDraft(recoveryDraft({ selectedVehicle: hatchback }));
    fireEvent.click(screen.getByRole('button', { name: 'Emitir Cotización D&P' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Emitir Cotización D&P' }));
    const leave = new Event('beforeunload', { cancelable: true });
    act(() => { window.dispatchEvent(leave); });
    expect(leave.defaultPrevented).toBe(true);
    page.unmount();
    await act(async () => { finish({ data: { quotation: { id: 99, codigo: 'COT-99' } } } as AxiosResponse); });
    await waitFor(async () => expect(await readDraft()).toBeNull());
    renderPage();
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Patente' })).toBeEnabled());
    expect(screen.queryByText('Tienes un formulario pendiente')).not.toBeInTheDocument();
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('bloquea una carrocería incompatible sin borrar ni recalcular parcialmente las filas y permite cancelar', async () => {
    const rows = [draftLine({ bodyTypeId: 'pickup', pieceId: 'capo', positionId: 'UNICA' }), draftLine({ bodyTypeId: 'pickup', pieceId: 'lateral_pickup' })];
    await recoverDraft(recoveryDraft({ bodyTypeId: 'pickup', items: rows }));
    choose('Carrocería', 'suv');
    choose('Tamaño', 'M');
    expect(screen.getByRole('alert')).toHaveTextContent(/Lateral de pickup/);
    expect(screen.getByRole('combobox', { name: 'Carrocería' })).toHaveValue('pickup');
    expect(screen.getByText('Presupuesto (2)')).toBeInTheDocument();
    await flushDrafts();
    expect((await readDraft())!.payload.items).toEqual(rows);
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar cambio' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Quitar Lateral de pickup/ }));
    choose('Carrocería', 'suv');
    choose('Tamaño', 'M');
    expect(screen.getByRole('combobox', { name: 'Carrocería' })).toHaveValue('suv');
    expect(screen.getByText('Presupuesto (1)')).toBeInTheDocument();
    await flushDrafts();
    expect((await readDraft())!.payload.items[0]).toMatchObject({ precioUnitario: '141750', dpPricing: { bodyTypeId: 'suv', sizeId: 'M' } });
  });

  it('conserva el vehículo anterior si el vehículo reseleccionado es incompatible', async () => {
    const pickup = { ...vehicle, id: 22, patente: 'PICK12', dpBodyTypeId: 'pickup', dpSizeId: 'M' };
    await recoverDraft(recoveryDraft({ selectedVehicle: pickup, bodyTypeId: 'pickup', items: [draftLine({ bodyTypeId: 'pickup', pieceId: 'lateral_pickup' })] }));
    const input = screen.getByRole('combobox', { name: 'Patente' });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'ABCD' } });
    fireEvent.click(await screen.findByRole('button', { name: /ABCD-12/ }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Lateral de pickup/);
    expect(input).toHaveValue('PICK-12');
    expect(screen.getByText('Presupuesto (1)')).toBeInTheDocument();
    await flushDrafts();
    expect((await readDraft())!.payload).toMatchObject({ selectedVehicle: { id: 22 }, bodyTypeId: 'pickup', sizeId: 'M' });
  });

  it('rechaza M → S si el descuento fijo supera $15.300 y recalcula después de revisarlo', async () => {
    const row = draftLine({}, '17000');
    expect(row.precioUnitario).toBe('18000');
    await recoverDraft(recoveryDraft({ items: [row] }));
    choose('Tamaño', 'S');
    expect(screen.getByRole('alert')).toHaveTextContent(/Retrovisor.*descuento/);
    expect(screen.getByRole('combobox', { name: 'Tamaño' })).toHaveValue('M');
    expect(screen.getByTestId('dp-quotation-total')).toHaveTextContent('$1.190');
    await flushDrafts();
    expect((await readDraft())!.payload.items).toEqual([row]);
    fireEvent.click(screen.getByRole('button', { name: /Editar Retrovisor/ }));
    fireEvent.change(screen.getByLabelText('Valor descuento pieza'), { target: { value: '1000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Actualizar pieza' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Actualizar pieza' })).not.toBeInTheDocument());
    choose('Tamaño', 'S');
    expect(screen.getByRole('combobox', { name: 'Tamaño' })).toHaveValue('S');
    expect(screen.getByTestId('dp-quotation-total')).toHaveTextContent('$17.017');
    await flushDrafts();
    expect((await readDraft())!.payload.items[0]).toMatchObject({ precioUnitario: '15300', descuentoValor: '1000', dpPricing: { sizeId: 'S' }, dpPricingSnapshot: { precioUnitario: 15300 } });
  });

  it('muestra errores de importes recuperados sin lanzar durante el render', async () => {
    await recoverDraft(recoveryDraft({ items: [draftLine({}, '19000')] }));
    expect(screen.getByText('Presupuesto (1)')).toBeInTheDocument();
    expect(screen.getAllByRole('alert').some((alert) => /Revisa «Retrovisor.*descuento/.test(alert.textContent ?? ''))).toBe(true);
    expect(screen.getByTestId('dp-quotation-total')).toHaveTextContent('-');
    fireEvent.click(screen.getByRole('button', { name: 'Emitir Cotización D&P' }));
    expect(api.post).not.toHaveBeenCalled();
    await flushDrafts();
  });

  it('conserva Parachoque al pulsar Capó durante Agregar y permite agregar ambas piezas después', async () => {
    let finish!: (value: AxiosResponse) => void;
    let selection!: DpQuoteInput;
    vi.mocked(api.post).mockImplementationOnce((_url, raw) => {
      selection = dpQuoteInputSchema.parse(raw);
      return new Promise((resolve) => { finish = resolve; });
    });
    renderPage();
    await startPieceQuote();
    choose('Patente', 'ZZQA17');
    const map = screen.getByRole('group', { name: 'Diagrama interactivo del vehículo' });
    fireEvent.click(within(map).getByRole('button', { name: 'Parachoque · Delantero' }));
    choose('Reparación', 'repair_plastic');
    choose('Nivel de daño', 'D2');
    choose('Pintura', 'painting_full');
    choose('Servicios adicionales', 'dismantling');
    expect(within(screen.getByRole('region', { name: 'Configurar Parachoque · Delantero' })).getByText('$151.000')).toBeInTheDocument();
    const add = screen.getByRole('button', { name: 'Agregar pieza' });
    fireEvent.click(add);
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('combobox', { name: 'Carrocería' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Tamaño' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Emitir Cotización D&P' })).toBeDisabled();
    const back = screen.getByRole('link', { name: 'Volver a cotizaciones D&P' });
    expect(back).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(back);
    const leave = new Event('beforeunload', { cancelable: true });
    act(() => { window.dispatchEvent(leave); });
    expect(leave.defaultPrevented).toBe(true);
    const hood = within(map).getByRole('button', { name: 'Capó · Única' });
    fireEvent.click(hood);
    fireEvent.keyDown(hood, { key: 'Enter' });
    fireEvent.keyDown(hood, { key: ' ' });
    fireEvent.click(add);
    await act(async () => { finish({ data: { quote: calculateDpWorkQuote(dpRecord().configuration, selection, 2) } } as AxiosResponse); });
    await screen.findByText('Presupuesto (1)');
    expect(within(screen.getByRole('complementary', { name: 'Presupuesto D&P' })).getByRole('heading', { name: 'Parachoque · Delantero' })).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledTimes(1);

    fireEvent.click(hood);
    choose('Pintura', 'painting_full');
    fireEvent.click(screen.getByRole('button', { name: 'Agregar pieza' }));
    await screen.findByText('Presupuesto (2)');
    await flushDrafts();
    const rows = (await readDraft())!.payload.items;
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ precioUnitario: '151000', dpPricing: { pieceId: 'parachoque', positionId: 'F', damageLevelId: 'D2' }, dpPricingSnapshot: { precioUnitario: 151000 } });
    expect(rows[1]).toMatchObject({ precioUnitario: '117000', dpPricing: { pieceId: 'capo', positionId: 'UNICA' }, dpPricingSnapshot: { precioUnitario: 117000 } });
    expect(rows[0].dpPricing?.operations.map(({ operationId }) => operationId)).toEqual(['repair_plastic', 'painting_full', 'dismantling']);
    fireEvent.click(screen.getByRole('button', { name: 'Emitir Cotización D&P' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/quotations', expect.objectContaining({
      dpVehicleRef: 'ZZQA-17', items: expect.arrayContaining([
        expect.objectContaining({ precioUnitario: 151000, dpPricing: expect.objectContaining({ pieceId: 'parachoque' }) }),
        expect.objectContaining({ precioUnitario: 117000, dpPricing: expect.objectContaining({ pieceId: 'capo' }) }),
      ]),
    })));
  });

  it('desbloquea el configurador tras fallar la validación y conserva la pieza y su descuento para reintentar', async () => {
    let reject!: (reason: Error) => void;
    vi.mocked(api.post).mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail; }));
    await recoverDraft(recoveryDraft({ items: [], selectedPieceKey: 'retrovisor:L', opIds: ['painting_full'], pieceDiscountType: 'porcentaje', pieceDiscountValue: '10' }));
    fireEvent.click(screen.getByRole('button', { name: 'Agregar pieza' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('combobox', { name: 'Pintura' })).toBeDisabled();
    expect(screen.getByRole('tab', { name: 'Global / Completo' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cerrar editor' })).toBeDisabled();
    expect(screen.getByRole('status', { name: 'Validando y agregando al presupuesto…' })).toBeInTheDocument();
    await act(async () => { reject(new Error('Sin conexión')); });
    await screen.findByRole('alert');
    expect(screen.getByRole('combobox', { name: 'Pintura' })).toHaveValue('painting_full');
    expect(screen.getByLabelText('Valor descuento pieza')).toHaveValue(10);
    expect(screen.getByRole('combobox', { name: 'Pintura' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Cerrar editor' })).toBeEnabled();
    expect(screen.queryByRole('status', { name: 'Validando y agregando al presupuesto…' })).not.toBeInTheDocument();
    expect(screen.getByText('Sin piezas ni repuestos agregados')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Agregar pieza' }));
    await screen.findByText('Presupuesto (1)');
    await flushDrafts();
    expect((await readDraft())!.payload.items).toEqual([expect.objectContaining({
      descuentoTipo: 'porcentaje', descuentoValor: '10', dpPricing: expect.objectContaining({ pieceId: 'retrovisor' }),
    })]);
  });

  it.each(['size', 'body', 'discount', 'size-roundtrip'])('rechaza con aviso una tarifa obsoleta si el contexto %s cambia externamente', async (change) => {
    let finish!: (value: AxiosResponse) => void;
    let selection!: DpQuoteInput;
    vi.mocked(api.post).mockImplementation((_url, raw) => {
      selection = dpQuoteInputSchema.parse(raw);
      return new Promise((resolve) => { finish = resolve; });
    });
    await recoverDraft(recoveryDraft({ items: [], selectedPieceKey: 'retrovisor:L', opIds: ['painting_full'] }));
    fireEvent.click(screen.getByRole('button', { name: 'Agregar pieza' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    // Force a context change despite disabled native controls to retain the stale-response guard.
    if (change.startsWith('size')) {
      choose('Tamaño', 'S');
      if (change === 'size-roundtrip') choose('Tamaño', 'M');
    } else if (change === 'body') {
      choose('Carrocería', 'suv');
      choose('Tamaño', 'M');
    } else {
      fireEvent.change(screen.getByLabelText('Tipo descuento pieza'), { target: { value: 'porcentaje' } });
      fireEvent.change(screen.getByLabelText('Valor descuento pieza'), { target: { value: '10' } });
    }
    await act(async () => { finish({ data: { quote: calculateDpWorkQuote(dpRecord().configuration, selection, 2) } } as AxiosResponse); });
    expect(screen.getByText('Sin piezas ni repuestos agregados')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('La configuración cambió durante la validación');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Emitir Cotización D&P' })).toBeEnabled());
    await flushDrafts();
    expect((await readDraft())!.payload.items).toEqual([]);
  });
});
