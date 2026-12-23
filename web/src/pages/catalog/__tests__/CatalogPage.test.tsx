import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { calculateDpWorkQuote, createDefaultDpConfiguration } from '@unithor/shared';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../../../lib/api';
import { useAuthStore } from '../../../stores/auth.store';
import CatalogPage from '../CatalogPage';

import type {
  CatalogItem,
  PaginatedResponse,
  StockBalance,
  StockMovement,
  Warehouse,
} from '../../../types/entities';
import type { DpConfigurationRecord } from '@unithor/shared';
import type { AxiosResponse } from 'axios';

const { listExportSpy } = vi.hoisted(() => ({ listExportSpy: vi.fn() }));

vi.mock('../../../components/common/ListExportButtons', () => ({
  default: (props: { target: string; filters: Record<string, unknown>; disabled?: boolean }) => {
    listExportSpy(props);
    return <div data-testid={`list-export-${props.target}`} />;
  },
}));

vi.mock('../../../lib/api', () => ({
  api: {
    delete: vi.fn(),
    get: vi.fn(),
    patch: vi.fn(),
    post: vi.fn(),
  },
  getCookie: vi.fn(),
  setSessionExpiredHandler: vi.fn(),
}));

const serviceItem: CatalogItem = {
  id: 1,
  tipo: 'estandar',
  codigo: 'SRV-001',
  nombre: 'Cambio de aceite',
  descripcion: 'Servicio preventivo',
  unidadMedida: 'servicio',
  precio: 35000,
  horasHombreEstandar: 0.5,
  stock: 0,
  stockMinimo: 0,
  createdAt: '2026-09-15T10:00:00.000Z',
  updatedAt: '2026-09-15T10:00:00.000Z',
};

const partItem: CatalogItem = {
  id: 2,
  tipo: 'parte',
  division: 'ACC',
  subtipo: 'en_stock',
  subcategoria: 'insumos',
  codigo: 'REP-002',
  nombre: 'Filtro de aceite',
  descripcion: 'Filtro de motor',
  unidadMedida: 'unidad',
  precio: 12000,
  horasHombreEstandar: null,
  stock: 3,
  stockMinimo: 2,
  stockPorAlmacen: [
    { warehouseId: 1, codigo: 'CENTRAL', nombre: 'Bodega Central', cantidad: 3 },
  ],
  createdAt: '2026-09-15T10:00:00.000Z',
  updatedAt: '2026-09-15T10:00:00.000Z',
};

const warehouse: Warehouse = {
  id: 1,
  codigo: 'CENTRAL',
  nombre: 'Bodega Central',
  direccion: null,
  activo: true,
  totalItems: 1,
  totalUnidades: 3,
};

const balance: StockBalance = {
  warehouseId: 1,
  catalogItemId: 2,
  cantidad: 3,
  codigo: 'REP-002',
  nombre: 'Filtro de aceite',
  precio: 12000,
  stockMinimo: 2,
  bajoMinimo: false,
};

const movement: StockMovement = {
  id: 10,
  catalogItemId: 2,
  warehouseId: 1,
  tipo: 'ingreso',
  cantidad: 5,
  saldoResultante: 8,
  motivo: 'Recepción proveedor',
  referencia: null,
  createdBy: 1,
  fecha: '2026-09-26T10:00:00.000Z',
  codigo: 'REP-002',
  nombre: 'Filtro de aceite',
  warehouseCodigo: 'CENTRAL',
  warehouseNombre: 'Bodega Central',
};

let catalogResponse: PaginatedResponse<CatalogItem>;

const renderPage = () => {
  const queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <CatalogPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

describe('CatalogPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    catalogResponse = {
      items: [serviceItem, partItem],
      total: 2,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    };
    useAuthStore.setState({
      user: {
        id: 1,
        nombre: 'Desarrollador UNITHOR',
        email: 'dev@unithor.local',
        role: 'desarrollador',
      },
      isAuthenticated: true,
      isLoading: false,
    });
    vi.mocked(api.get).mockImplementation((url) => {
      if (url === '/catalog') {
        return Promise.resolve({
          data: catalogResponse,
        } as AxiosResponse<PaginatedResponse<CatalogItem>>);
      }
      if (url === '/warehouses') {
        return Promise.resolve({
          data: {
            items: [warehouse],
            total: 1,
            page: 1,
            pageSize: 100,
            totalPages: 1,
          },
        } as AxiosResponse<PaginatedResponse<Warehouse>>);
      }
      if (url === '/warehouses/1/balances') {
        return Promise.resolve({
          data: { balances: [balance] },
        } as AxiosResponse<{ balances: StockBalance[] }>);
      }
      if (url === '/warehouses/movements/all') {
        return Promise.resolve({
          data: { items: [movement], total: 1, page: 1, pageSize: 12, totalPages: 1 },
        } as AxiosResponse<PaginatedResponse<StockMovement>>);
      }
      if (url === '/catalog/dp') {
        return Promise.resolve({
          data: {
            revision: 3,
            configuration: createDefaultDpConfiguration(),
            updatedAt: '2026-11-24T10:00:00.000Z',
            lastEditor: null,
          },
        } as AxiosResponse<DpConfigurationRecord>);
      }
      return Promise.reject(new Error(`GET inesperado: ${url}`));
    });
  });

  it('renderiza el listado y las tabs de navegación por división', async () => {
    renderPage();

    expect(await screen.findByText('Cambio de aceite')).toBeInTheDocument();
    expect(screen.getByText('Filtro de aceite')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'D&P (Carrocería / Pintura)' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'ACC (Repuestos / Accesorios)' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'MEC (Mecánica)' })).toBeInTheDocument();
    expect(screen.getByText('Crítico · 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Importar' })).toBeInTheDocument();
  });

  it('conserva la numeración y la navegación del listado cuando hay varias páginas', async () => {
    catalogResponse = { ...catalogResponse, total: 22, totalPages: 2 };
    renderPage();
    await screen.findByText('Cambio de aceite');
    expect(screen.getByText('22 registros')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));
    expect(await screen.findByLabelText('Registro 21')).toHaveTextContent('21');
    expect(screen.getByRole('combobox', { name: 'Seleccionar página' })).toHaveValue('2');
    expect(api.get).toHaveBeenCalledWith('/catalog', {
      params: expect.objectContaining({ page: 2, pageSize: 20 }),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Página anterior' }));
    expect(await screen.findByLabelText('Registro 1')).toHaveTextContent('1');
  });

  it('muestra el filtro de disponibilidad al seleccionar ACC (Repuestos)', async () => {
    renderPage();
    await screen.findByText('Cambio de aceite');

    fireEvent.click(screen.getByRole('tab', { name: 'ACC (Repuestos / Accesorios)' }));
    const stockFilter = screen.getByRole('checkbox', { name: 'Solo con stock disponible' });
    fireEvent.click(stockFilter);

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/catalog', {
        params: expect.objectContaining({ division: 'ACC', soloConStock: true }),
      });
    });
  });

  it('exporta con los mismos filtros de búsqueda, división y stock y limpia stock al cambiar división', async () => {
    useAuthStore.setState((state) => ({ user: { ...state.user!, role: 'bodeguero', permissions: [
      { modulo: 'taller', accion: 'read' }, { modulo: 'taller', accion: 'export' },
    ] } }));
    renderPage();
    await screen.findByText('Filtro de aceite');
    expect(screen.queryByRole('button', { name: 'Nuevo item' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Importar' })).not.toBeInTheDocument();
    expect(screen.getByTestId('list-export-catalog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'ACC (Repuestos / Accesorios)' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Solo con stock disponible' }));
    fireEvent.change(screen.getByLabelText('Buscar en catálogo'), { target: { value: 'Filtro' } });
    expect(listExportSpy.mock.lastCall?.[0].filters.search).toBeUndefined();
    await waitFor(() => {
      const props = listExportSpy.mock.lastCall?.[0];
      expect(props).toMatchObject({ target: 'catalog', disabled: false, filters: {
        page: 1, pageSize: 20, search: 'Filtro', division: 'ACC', soloConStock: true,
      } });
      expect(props.filters).toEqual(vi.mocked(api.get).mock.lastCall?.[1]?.params);
    });
    fireEvent.click(screen.getByRole('tab', { name: 'MEC (Mecánica)' }));
    await waitFor(() => {
      expect(listExportSpy.mock.lastCall?.[0].filters).toEqual({
        page: 1, pageSize: 20, search: 'Filtro', division: 'MEC', soloConStock: undefined,
      });
      expect(listExportSpy.mock.lastCall?.[0].filters).toEqual(vi.mocked(api.get).mock.lastCall?.[1]?.params);
    });
  });

  it('oculta campos de stock al crear un Servicio MEC y no ofrece crear D&P suelto', async () => {
    renderPage();
    await screen.findByText('Cambio de aceite');

    fireEvent.click(screen.getByRole('button', { name: 'Nuevo item' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Nuevo item de catálogo' }));
    fireEvent.click(dialog.getByRole('button', { name: 'MEC · Mecánica' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Servicio estándar' }));

    expect(dialog.queryByLabelText('Stock inicial')).not.toBeInTheDocument();
    expect(dialog.queryByLabelText('Stock mínimo')).not.toBeInTheDocument();
    expect(dialog.queryByRole('button', { name: /D&P/i })).not.toBeInTheDocument();
  });

  it('oculta stock y HH cuando el repuesto ACC es A pedido', async () => {
    renderPage();
    await screen.findByText('Filtro de aceite');

    fireEvent.click(screen.getByRole('button', { name: 'Nuevo item' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Nuevo item de catálogo' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Repuesto' }));
    expect(dialog.queryByLabelText('Horas hombre estándar por unidad')).not.toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: 'A pedido' }));
    expect(dialog.queryByLabelText('Stock inicial')).not.toBeInTheDocument();
    expect(dialog.queryByLabelText('Stock mínimo')).not.toBeInTheDocument();
  });

  it('muestra el explorador visual de tarifas D&P en la pestaña D&P sin banners decorativos', async () => {
    renderPage();
    await screen.findByText('Cambio de aceite');

    fireEvent.click(screen.getByRole('tab', { name: 'D&P (Carrocería / Pintura)' }));

    expect(await screen.findByTestId('dp-catalog-explorer')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/catalog/dp');
    expect(screen.getByRole('heading', { name: 'Zona Frontal' })).toBeInTheDocument();
    expect(screen.getByText('Versión 3')).toBeInTheDocument();
    expect(screen.queryByText(/Flujo quirúrgico de 5 etapas/i)).not.toBeInTheDocument();
    // Verifica cálculo en vivo para Hatchback S Parachoque Delantero (Pintura = 90000 * 0.85 * 1.1 = 84.150)
    const expectedPaint = calculateDpWorkQuote(
      createDefaultDpConfiguration(),
      {
        configurationRevision: 3,
        bodyTypeId: 'hatchback',
        sizeId: 'S',
        scope: 'piece',
        pieceId: 'parachoque',
        positionId: 'F',
        operations: [{ operationId: 'painting_full' }],
      },
      3,
    ).precioUnitario;
    expect(screen.getAllByText(new RegExp(expectedPaint.toLocaleString('es-CL'))).length).toBeGreaterThan(0);
  });

  it('traslada la pieza filtrada, el tamaño y el daño a la simulación D&P', async () => {
    renderPage();
    await screen.findByText('Cambio de aceite');
    fireEvent.click(screen.getByRole('tab', { name: /D&P/ }));
    const explorer = within(await screen.findByTestId('dp-catalog-explorer'));
    for (const name of ['SUV', 'XL', 'D2', 'Zona Frontal']) {
      const option = explorer.getByRole('button', { name });
      fireEvent.click(option);
      expect(option).toHaveAttribute('aria-pressed', 'true');
    }
    fireEvent.change(explorer.getByRole('searchbox', { name: 'Filtrar piezas D&P' }), {
      target: { value: 'parachoque' },
    });
    expect(explorer.queryByRole('heading', { name: 'Zona Trasera' })).not.toBeInTheDocument();
    fireEvent.click(explorer.getByRole('button', { name: 'Simular' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByRole('combobox', { name: 'Carrocería' })).toHaveValue('suv');
    expect(dialog.getByRole('combobox', { name: 'Tamaño del vehículo' })).toHaveValue('XL');
    expect(dialog.getByRole('combobox', { name: 'Pieza' })).toHaveValue('parachoque');
    expect(dialog.getByRole('combobox', { name: 'Ubicación' })).toHaveValue('F');
    fireEvent.click(dialog.getByRole('checkbox', { name: 'Reparación de plásticos y parachoques' }));
    expect(dialog.getByRole('combobox', { name: 'Nivel de daño' })).toHaveValue('D2');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('permite filtrar ACC por subtipo a pedido', async () => {
    renderPage();
    await screen.findByText('Filtro de aceite');

    fireEvent.click(screen.getByRole('tab', { name: 'ACC (Repuestos / Accesorios)' }));
    fireEvent.click(screen.getByRole('button', { name: 'A pedido (por encargo)' }));

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/catalog', {
        params: expect.objectContaining({ division: 'ACC', subtipo: 'a_pedido' }),
      });
    });
  });

  it('filtra ACC por subcategoría y muestra las unidades por almacén', async () => {
    renderPage();
    await screen.findByText('Filtro de aceite');

    expect(screen.getByTestId('stock-por-almacen-2')).toHaveTextContent('CENTRAL: 3');

    fireEvent.click(screen.getByRole('tab', { name: 'ACC (Repuestos / Accesorios)' }));
    fireEvent.change(screen.getByLabelText('Filtrar por subcategoría ACC'), {
      target: { value: 'aros' },
    });

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/catalog', {
        params: expect.objectContaining({ division: 'ACC', subcategoria: 'aros' }),
      });
    });
  });

  it('permite cambiar la subcategoría ACC desde la fila', async () => {
    vi.mocked(api.patch).mockResolvedValue({
      data: { item: { ...partItem, subcategoria: 'aros' } },
    } as AxiosResponse<{ item: CatalogItem }>);
    renderPage();
    await screen.findByText('Filtro de aceite');

    fireEvent.change(screen.getByLabelText('Subcategoría de Filtro de aceite'), {
      target: { value: 'aros' },
    });

    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith('/catalog/2', { subcategoria: 'aros' });
    });
  });

  it('abre el escaneo mágico del catálogo', async () => {
    renderPage();
    await screen.findByText('Filtro de aceite');

    fireEvent.click(screen.getByRole('button', { name: 'Escaneo mágico' }));

    expect(
      await screen.findByRole('dialog', { name: 'Escaneo mágico de catálogo' }),
    ).toBeInTheDocument();
  });

  it('escanea una foto, revisa el stock detectado y crea el lote en el almacén elegido', async () => {
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:catalog-scan'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    vi.mocked(api.post)
      .mockResolvedValueOnce({
        data: {
          documento: 'recibo',
          proveedorNombre: 'Repuestos del Sur',
          items: [
            {
              nombre: 'Filtro escaneado',
              codigo: 'SCAN-1',
              descripcion: null,
              precio: 5000,
              cantidad: 4,
              aPedido: false,
              subcategoria: 'insumos',
              unidadMedida: 'unidad',
            },
            {
              nombre: 'Snorkel escaneado',
              codigo: 'SCAN-2',
              descripcion: null,
              precio: 90000,
              cantidad: null,
              aPedido: true,
              subcategoria: 'accesorios',
              unidadMedida: 'unidad',
            },
          ],
          advertencias: [],
        },
      } as AxiosResponse)
      .mockResolvedValueOnce({ data: { items: [] } } as AxiosResponse);

    renderPage();
    await screen.findByText('Filtro de aceite');
    fireEvent.click(screen.getByRole('button', { name: 'Escaneo mágico' }));
    const dialog = within(
      await screen.findByRole('dialog', { name: 'Escaneo mágico de catálogo' }),
    );
    fireEvent.change(dialog.getByLabelText('Elegir imagen de la etiqueta o recibo'), {
      target: { files: [new File(['foto'], 'etiqueta.jpg', { type: 'image/jpeg' })] },
    });

    expect(await dialog.findByText('2 productos detectados')).toBeInTheDocument();
    expect(api.post).toHaveBeenNthCalledWith(
      1,
      '/catalog/scan',
      expect.any(FormData),
      expect.objectContaining({ timeout: 55000 }),
    );
    expect(dialog.getByLabelText('Cantidad del producto 1')).toHaveValue(4);
    expect(dialog.getByLabelText('Cantidad del producto 2')).toBeDisabled();

    fireEvent.click(dialog.getByRole('button', { name: 'Agregar 2 productos' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenNthCalledWith(
        2,
        '/catalog/bulk',
        expect.objectContaining({
          warehouseId: 1,
          items: [
            expect.objectContaining({
              nombre: 'Filtro escaneado',
              codigo: 'SCAN-1',
              precio: 5000,
              cantidad: 4,
              aPedido: false,
              subcategoria: 'insumos',
            }),
            expect.objectContaining({
              nombre: 'Snorkel escaneado',
              codigo: 'SCAN-2',
              cantidad: 0,
              aPedido: true,
              subcategoria: 'accesorios',
            }),
          ],
        }),
      ),
    );
  });

  it('deshabilita la exportación del catálogo mientras carga y cuando falla el listado', async () => {
    vi.mocked(api.get).mockRejectedValue(new Error('Sin conexión'));
    renderPage();
    expect(listExportSpy.mock.lastCall?.[0].disabled).toBe(true);
    await screen.findByRole('alert');
    expect(listExportSpy.mock.lastCall?.[0].disabled).toBe(true);
  });

  it('bloquea un egreso superior al stock disponible', async () => {
    renderPage();
    await screen.findByText('Filtro de aceite');

    fireEvent.click(screen.getByRole('button', { name: 'Ajustar stock de Filtro de aceite' }));
    await waitFor(() => expect(screen.getByLabelText('Almacén')).toBeEnabled());
    await waitFor(() => expect(screen.getByTestId('current-stock')).toHaveTextContent('3'));
    fireEvent.click(screen.getByRole('button', { name: 'Salida' }));
    fireEvent.change(screen.getByLabelText('Cantidad'), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText('Motivo'), { target: { value: 'Entrega a taller' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar movimiento' }));

    expect(
      await screen.findByText(
        'La salida no puede superar las 3 unidades disponibles en esta bodega',
      ),
    ).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('actualiza la fila después de un ajuste exitoso sin recargar la página', async () => {
    vi.mocked(api.post).mockImplementation(async () => {
      const updatedItem = { ...partItem, stock: 8 };
      catalogResponse = { ...catalogResponse, items: [serviceItem, updatedItem] };
      return { data: { movement } } as AxiosResponse<{ movement: StockMovement }>;
    });
    renderPage();
    await screen.findByText('Filtro de aceite');

    fireEvent.click(screen.getByRole('button', { name: 'Ajustar stock de Filtro de aceite' }));
    await waitFor(() => expect(screen.getByLabelText('Almacén')).toBeEnabled());
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Confirmar movimiento' })).toBeEnabled(),
    );
    fireEvent.change(screen.getByLabelText('Cantidad'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('Motivo'), { target: { value: 'Recepción proveedor' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar movimiento' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/warehouses/movements', {
        catalogItemId: 2,
        warehouseId: 1,
        tipo: 'ingreso',
        cantidad: 5,
        motivo: 'Recepción proveedor',
      }),
    );
    await waitFor(() => expect(screen.getByTestId('stock-2')).toHaveTextContent('8 unidades'));
    expect(screen.queryByRole('dialog', { name: 'Filtro de aceite' })).not.toBeInTheDocument();
  });

  it('abre el detalle del item con existencias y kardex', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle de Filtro de aceite' }));

    expect(await screen.findByRole('dialog', { name: 'Filtro de aceite' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Editar ítem' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Existencias' }));
    expect(await screen.findByText('Bodega Central')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Kardex' }));
    expect(await screen.findByText('Ingreso · Recepción proveedor')).toBeInTheDocument();
  });

  it('pide confirmación antes de eliminar un item del catálogo', async () => {
    vi.mocked(api.delete).mockResolvedValue({ data: { message: 'ok' } } as AxiosResponse);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Eliminar Filtro de aceite' }));

    const dialog = within(
      await screen.findByRole('dialog', { name: '¿Eliminar ítem del catálogo?' }),
    );
    expect(dialog.getByText('Filtro de aceite')).toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: 'Cancelar' }));
    expect(
      screen.queryByRole('dialog', { name: '¿Eliminar ítem del catálogo?' }),
    ).not.toBeInTheDocument();
    expect(api.delete).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Eliminar Filtro de aceite' }));
    const confirmDialog = within(
      await screen.findByRole('dialog', { name: '¿Eliminar ítem del catálogo?' }),
    );
    fireEvent.click(confirmDialog.getByRole('button', { name: 'Sí, eliminar' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/catalog/2'));
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: '¿Eliminar ítem del catálogo?' }),
      ).not.toBeInTheDocument(),
    );
  });

  it('pide confirmación antes de descartar un item sin guardar', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo item' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Nuevo item de catálogo' }));
    fireEvent.change(dialog.getByLabelText('Nombre'), { target: { value: 'Revisión de frenos' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Cancelar' }));
    expect(dialog.getByRole('alertdialog', { name: 'Descartar edición' })).toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: 'Seguir editando' }));
    expect(dialog.getByLabelText('Nombre')).toHaveValue('Revisión de frenos');
    fireEvent.click(dialog.getByRole('button', { name: 'Cancelar' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Descartar cambios' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('mantiene la edición y el stock protegidos para un usuario de solo lectura', async () => {
    useAuthStore.setState({
      user: {
        id: 5,
        nombre: 'Consulta',
        email: 'consulta@unithor.local',
        role: 'vendedor',
        permissions: [{ modulo: 'taller', accion: 'read' }],
      },
    });
    renderPage();
    await screen.findByText('Filtro de aceite');
    expect(screen.queryByRole('button', { name: 'Nuevo item' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Importar' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Ajustar stock de Filtro de aceite' }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ver detalle de Filtro de aceite' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Filtro de aceite' }));
    expect(dialog.queryByRole('button', { name: 'Editar' })).not.toBeInTheDocument();
    expect(dialog.queryByRole('button', { name: 'Movimiento' })).not.toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: 'Existencias' }));
    expect(dialog.getByText('Existencias protegidas')).toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalledWith('/warehouses/1/balances');
  });

  it('permite dar de alta un repuesto sin stock al no tener permisos de inventario', async () => {
    useAuthStore.setState({ user: { id: 5, nombre: 'Taller', email: 'taller@test.local', role: 'jefe', permissions: [{ modulo: 'taller', accion: 'read' }, { modulo: 'taller', accion: 'create' }] } });
    vi.mocked(api.post).mockResolvedValue({ data: { item: { ...partItem, stock: 0 } } });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Nuevo item' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Nuevo item de catálogo' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Repuesto' }));
    expect(dialog.getByLabelText('Stock inicial')).toBeDisabled();
    fireEvent.change(dialog.getByLabelText('Nombre'), { target: { value: 'Repuesto sin existencias' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Crear item' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/catalog', expect.objectContaining({ stock: 0, tipo: 'parte' })));
  });

  it('envía el almacén elegido al crear un repuesto con stock inicial', async () => {
    vi.mocked(api.post).mockResolvedValue({
      data: { item: { ...partItem, stock: 4 } },
    } as AxiosResponse<{ item: CatalogItem }>);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Nuevo item' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Nuevo item de catálogo' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Repuesto' }));

    await waitFor(() =>
      expect(dialog.getByLabelText('Almacén del stock inicial')).toHaveValue('1'),
    );
    fireEvent.change(dialog.getByLabelText('Nombre'), {
      target: { value: 'Filtro con stock inicial' },
    });
    fireEvent.change(dialog.getByLabelText('Stock inicial'), { target: { value: '4' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Crear item' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        '/catalog',
        expect.objectContaining({
          division: 'ACC',
          subtipo: 'en_stock',
          tipo: 'parte',
          subcategoria: null,
          stock: 4,
          warehouseId: 1,
        }),
      ),
    );
  });

  it('edita los datos del repuesto sin reenviar un stock global anterior', async () => {
    vi.mocked(api.patch).mockImplementation(async () => {
      const updated = { ...partItem, nombre: 'Filtro actualizado', stock: 8 };
      catalogResponse = { ...catalogResponse, items: [serviceItem, updated] };
      return { data: { item: updated } } as AxiosResponse<{ item: CatalogItem }>;
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Editar Filtro de aceite' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Editar item' }));
    expect(dialog.getByLabelText('Stock actual')).toBeDisabled();
    expect(dialog.getByLabelText('Stock actual')).toHaveValue(3);
    fireEvent.change(dialog.getByLabelText('Nombre'), { target: { value: 'Filtro actualizado' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledOnce());
    const payload = vi.mocked(api.patch).mock.calls[0]![1] as Record<string, unknown>;
    expect(payload.nombre).toBe('Filtro actualizado');
    expect(payload).not.toHaveProperty('stock');
    await waitFor(() => expect(screen.getByTestId('stock-2')).toHaveTextContent('8 unidades'));
  });

  it('conserva la edición del repuesto al retirar el permiso y bloquea guardar', async () => {
    useAuthStore.setState({ user: { id: 8, nombre: 'Bodega', email: 'bodega@test.local', role: 'bodeguero' } });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Editar Filtro de aceite' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Editar item' }));
    fireEvent.change(dialog.getByLabelText('Nombre'), { target: { value: 'Cambios pendientes del repuesto' } });
    act(() => useAuthStore.setState({ user: { ...useAuthStore.getState().user!, permissions: [{ modulo: 'taller', accion: 'read' }] } }));
    expect(dialog.getByLabelText('Nombre')).toHaveValue('Cambios pendientes del repuesto');
    expect(dialog.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled();
    fireEvent.submit(dialog.getByRole('button', { name: 'Guardar cambios' }).closest('form')!);
    expect(api.patch).not.toHaveBeenCalled();
  });
});
