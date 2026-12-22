import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../../../lib/api';
import { useAuthStore } from '../../../stores/auth.store';
import DashboardPage from '../DashboardPage';

import type { DashboardSummary } from '@unithor/shared';
import type { AxiosResponse } from 'axios';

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

const summary: DashboardSummary = {
  metrics: {
    activeWorkOrders: 8,
    waitingForParts: 2,
    pendingQuotations: 4,
    pendingBalance: 380000,
    monthlyRevenue: 1250000,
    quotationsWithoutWorkOrder: 3,
  },
  recentWorkOrders: [
    {
      id: 21,
      codigo: 'OT-2026-0021',
      estado: 'en_progreso',
      fechaIngreso: '2026-09-15T10:00:00.000Z',
      updatedAt: '2026-09-15T12:00:00.000Z',
      client: { id: 7, nombre: 'Cliente Demo' },
      vehicle: { id: 4, patente: 'ABCD12' },
    },
  ],
  lowStockCount: 1,
  lowStockItems: [
    { id: 5, codigo: 'FLT-001', nombre: 'Filtro de aceite', stock: 3, stockMinimo: 5 },
  ],
  unlinkedQuotations: [
    {
      id: 31,
      codigo: 'COT-2026-0031',
      total: 95000,
      estadoPago: 'por_pagar',
      client: { id: 7, nombre: 'Cliente Demo' },
    },
  ],
  operationalInbox: {
    role: 'desarrollador',
    total: 4,
    counts: {
      approvals: 1,
      warehouseDeliveries: 1,
      assignedWorkOrders: 0,
      paymentVerifications: 1,
      quotationFollowUps: 0,
      stockAlerts: 0,
      fleetDocumentAlerts: 1,
    },
    items: [
      {
        id: 'approval-9',
        type: 'work_order_approval',
        title: 'Aprobar solicitud de repuesto',
        description: 'OT-2026-0021 · Filtro de aceite',
        href: '/work-orders/21',
        createdAt: '2026-09-15T12:00:00.000Z',
        priority: 'high',
      },
      {
        id: 'fleet-document-12',
        type: 'fleet_document_expiring',
        title: 'Documento vence hoy: Revisión técnica',
        description: 'FLT-001 · Vence hoy',
        href: '/vehicles?tab=flota&fleetVehicleId=3',
        createdAt: '2026-09-15T12:00:00.000Z',
        priority: 'high',
      },
    ],
  },
};

const renderPage = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter><DashboardPage /></MemoryRouter>
    </QueryClientProvider>,
  );
};

describe('DashboardPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({
      user: {
        id: 1,
        nombre: 'David Contreras',
        email: 'dev@unithor.local',
        role: 'desarrollador',
      },
      isAuthenticated: true,
      isLoading: false,
    });
    vi.mocked(api.get).mockResolvedValue({ data: summary } as AxiosResponse<DashboardSummary>);
  });

  it('renderiza las tarjetas KPI con valores formateados', async () => {
    renderPage();

    expect(await screen.findByText('Bienvenido de vuelta, David')).toBeInTheDocument();
    expect(await screen.findByTestId('active-work-orders')).toHaveTextContent('8');
    expect(screen.getByTestId('waiting-for-parts')).toHaveTextContent('2');
    expect(screen.getByTestId('monthly-revenue')).toHaveTextContent('$1.250.000');
    expect(screen.getByTestId('pending-balance')).toHaveTextContent('$380.000');
    expect(screen.getByTestId('low-stock-count')).toHaveTextContent('1');
    expect(screen.getByRole('link', { name: 'OTs en taller · 8' })).toHaveAttribute('href', '/work-orders');
    expect(screen.getByRole('link', { name: 'Alerta de stock · 1' })).toHaveAttribute('href', '/warehouses');
    expect(screen.getByRole('link', { name: 'Recaudación del mes · $1.250.000' })).toHaveAttribute('href', '/finance');
  });

  it('expone las rutas correctas en las acciones rápidas', async () => {
    renderPage();
    await screen.findByText('Bienvenido de vuelta, David');

    expect(screen.getByRole('link', { name: /Ingresar vehículo/ })).toHaveAttribute('href', '/work-orders/new');
    expect(screen.getByRole('link', { name: /Nueva cotización/ })).toHaveAttribute('href', '/quotations/new');
    expect(screen.getByRole('button', { name: /Dar de alta cliente/ })).toBeEnabled();
  });

  it('renderiza los últimos trabajos y accesos a detalle', async () => {
    renderPage();

    expect(await screen.findByText('OT-2026-0021')).toBeInTheDocument();
    expect(screen.getByText('ABCD12')).toBeInTheDocument();
    expect(screen.getAllByText('Cliente Demo').length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'Ver OT-2026-0021' })).toHaveAttribute('href', '/work-orders/21');
    expect(screen.getByRole('link', { name: /Ver todas/ })).toHaveAttribute('href', '/work-orders');
  });

  it('muestra los pendientes accionables de la bandeja operativa', async () => {
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Tu bandeja operativa' })).toBeInTheDocument();
    expect(screen.getByText('1 Por aprobar')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Aprobar solicitud de repuesto/ })).toHaveAttribute(
      'href',
      '/work-orders/21',
    );
    expect(screen.getByText('1 Docs de flota')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Documento vence hoy/ })).toHaveAttribute(
      'href',
      '/vehicles?tab=flota&fleetVehicleId=3',
    );
  });

  it('mantiene ocultas las acciones de creación y stock sin los permisos correspondientes', async () => {
    useAuthStore.setState({ user: { id: 2, nombre: 'Usuario de consulta', email: 'consulta@unithor.local', role: 'vendedor', permissions: [] } });
    renderPage();
    await screen.findByTestId('active-work-orders');
    expect(screen.queryByRole('link', { name: /Ingresar vehículo/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Nueva cotización/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Dar de alta cliente/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ajustar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^(OTs en taller|Alerta de stock|Recaudación del mes|COT sin OT) ·/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Revisar inventario' })).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /Búsqueda rápida/ })).toBeInTheDocument();
  });

  it('abre el formulario existente para registrar un cliente desde la nueva barra de acciones', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /Dar de alta cliente/ }));
    expect(await screen.findByRole('dialog', { name: 'Nuevo cliente' })).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('el vendedor ve el resumen de los registros disponibles sin prometer que sean solo propios', async () => {
    useAuthStore.setState({ user: { id: 2, nombre: 'Vendedora', email: 'ventas@example.com', role: 'vendedor' } });
    renderPage();
    expect(await screen.findByTestId('active-work-orders')).toHaveTextContent('8');
    expect(screen.queryByText('Mis OTs en taller')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Nueva cotización/ })).toHaveAttribute('href', '/quotations/new');
    expect(screen.queryByRole('link', { name: 'Caja del día' })).not.toBeInTheDocument();
  });

  it('finanzas conserva su panel de cobros y accesos, sin ofrecer creación ni gestión de taller', async () => {
    useAuthStore.setState({ user: { id: 3, nombre: 'Contabilidad', email: 'finanzas@example.com', role: 'finanzas' } });
    renderPage();
    expect(await screen.findByTestId('finance-verifications')).toHaveTextContent('1');
    expect(screen.getAllByRole('link', { name: /Caja del día/ }).every((link) => link.getAttribute('href') === '/finance?tab=cash')).toBe(true);
    expect(screen.queryByRole('link', { name: /Ingresar vehículo/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Nueva cotización/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Últimos trabajos en taller' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Dar de alta cliente/ })).not.toBeInTheDocument();
  });

  it('bodega ofrece despachos e inventario con sus permisos, sin formularios comerciales', async () => {
    useAuthStore.setState({ user: { id: 4, nombre: 'Bodega', email: 'bodega@example.com', role: 'bodeguero' } });
    renderPage();
    expect(await screen.findByTestId('warehouse-deliveries')).toHaveTextContent('1');
    expect(screen.getByRole('link', { name: 'Despachos pendientes' })).toHaveAttribute('href', '/warehouses?tab=requests');
    expect(screen.getByRole('link', { name: 'Almacenes' })).toHaveAttribute('href', '/warehouses');
    expect(screen.queryByRole('link', { name: /Nueva cotización/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Ingresar vehículo/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ajustar' })).toBeEnabled();
  });

  it('jefatura mantiene actividad y horas del equipo en lugar de indicadores financieros', async () => {
    useAuthStore.setState({ user: { id: 5, nombre: 'Jefe Taller', email: 'jefe@example.com', role: 'jefe' } });
    vi.mocked(api.get).mockImplementation(async (url) => ({ data: url === '/work-orders/reports/daily'
      ? { report: { fecha: '2026-11-12', totalHoras: 3.5, usuarios: [] } }
      : summary } as AxiosResponse));
    renderPage();
    expect(await screen.findByTestId('workshop-approvals')).toHaveTextContent('1');
    expect(screen.getByTestId('workshop-today-hours')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Reporte diario' })).toHaveAttribute('href', '/work-orders/daily-report');
    expect(screen.queryByTestId('monthly-revenue')).not.toBeInTheDocument();
  });

  it('muestra resultados reales en el buscador compacto y permite recuperarlos con la flecha', async () => {
    vi.mocked(api.get).mockImplementation(async (url) => ({ data: url === '/search/quick'
      ? { clients: [{ id: 7, nombre: 'Cliente de búsqueda', rut: '123456785', vehiclesCount: 1 }], vehicles: [] }
      : summary } as AxiosResponse));
    renderPage();
    const input = screen.getByRole('combobox', { name: /Búsqueda rápida/ });
    const openResults = screen.getByRole('button', { name: 'Mostrar resultados de búsqueda' });
    expect(openResults).toBeDisabled();
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'Cliente' } });
    expect(await screen.findByRole('button', { name: /Cliente de búsqueda/ })).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/search/quick', { params: { q: 'Cliente', limit: 10 } });
    fireEvent.blur(input);
    expect(screen.queryByRole('button', { name: /Cliente de búsqueda/ })).not.toBeInTheDocument();
    fireEvent.click(openResults);
    await waitFor(() => expect(screen.getByRole('button', { name: /Cliente de búsqueda/ })).toBeInTheDocument());
  });
});
