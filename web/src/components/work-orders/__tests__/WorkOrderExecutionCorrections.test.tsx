import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../../../lib/api';
import { useAuthStore } from '../../../stores/auth.store';
import WorkOrderCard from '../WorkOrderCard';
import WorkOrderQuickDetailModal from '../WorkOrderQuickDetailModal';

import type { WorkOrder, WorkOrderWorksheet } from '../../../types/entities';
import type { ReactNode } from 'react';

vi.mock('../../../lib/api', () => ({ api: { get: vi.fn(), post: vi.fn(), patch: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn() }));

const item = (id: number, assignedUserId: number, nombre: string) => ({
  id, assignedUserId, assignedUser: { id: assignedUserId, nombre }, catalogItemId: null,
  descripcion: `Servicio ${id}`, tipoLinea: 'especifico' as const, unidadMedida: 'servicio' as const,
  cantidad: 1, precioUnitario: 25000, subtotal: 25000, estadoOperativo: 'pendiente' as const,
  notasOperativas: null, horasHombreEstimadas: 1, horasHombreReales: null,
  laborValidatedBy: null, laborValidatedAt: null, laborValidationNote: null,
  stockConsumido: false, stockConsumidoCantidad: 0, stockConsumidoAt: null,
});
const order: WorkOrder = {
  id: 12, codigo: 'OT-26-12', clientId: null, vehicleId: 4, estado: 'en_progreso',
  descripcion: null, kilometrajeIngreso: null, fechaIngreso: '2026-11-12T10:00:00Z',
  fechaEntrega: null, createdBy: 1, createdAt: '2026-11-12T10:00:00Z', updatedAt: '2026-11-12T10:00:00Z',
  assignedMechanicId: null, assignedMechanic: null, vehicle: { id: 4, patente: 'BCDF71', marca: 'Toyota', modelo: 'Hilux' },
  items: [item(20, 9, 'Mecánico Uno'), item(21, 10, 'Mecánico Dos')],
};
const worksheet: WorkOrderWorksheet = {
  workOrder: { id: 12, codigo: order.codigo, estado: order.estado, descripcion: null, fechaIngreso: order.fechaIngreso, assignedMechanicId: null, vehiculo: { id: 4, patente: 'BCDF71', marca: 'Toyota', modelo: 'Hilux' } },
  items: order.items!.map((entry) => ({ ...entry, assignedUser: entry.assignedUser ?? null, canWork: entry.assignedUserId === 9, horasEstimadasTotales: 1, excedeEstimado: false, activeSession: null, totalMinutes: 0, observationsCount: 0, sessions: [] })),
  servicios: [], repuestos: [], observations: [], progressReports: [], requests: [], activeItemId: null, pausedOtherItems: 0,
  totals: { items: 2, completados: 0, enProceso: 0, pendientes: 2, horasEstimadas: 2, horasReales: 0, minutosReales: 0 },
};
const mount = (view: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}><MemoryRouter>{view}</MemoryRouter></QueryClientProvider>);

describe('Correcciones de gestión de trabajo', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({ user: { id: 9, nombre: 'Mecánico Uno', email: 'mecanico@example.invalid', role: 'mecanico' }, isLoading: false, isAuthenticated: true });
    vi.mocked(api.get).mockImplementation((url) => Promise.resolve({ data: url.endsWith('/alerts')
      ? { summary: { generatedAt: '2026-11-16T10:00:00Z', alerts: [], counts: { total: 0, high: 0 }, settings: { timeTolerancePercent: 0, commercialTolerancePercent: 0 }, scheduleConfigured: false } }
      : url === '/work-orders/12/worksheet' ? { worksheet } : { items: [], total: 0, page: 1, pageSize: 20, totalPages: 0 } }));
    vi.mocked(api.post).mockResolvedValue({ data: { worksheet } });
  });

  it.each(['execution', 'prices'] as const)('muestra trabajos sin abrir precios para el mecánico desde %s', async (initialView) => {
    mount(<WorkOrderQuickDetailModal workOrderId={12} initialView={initialView} onClose={vi.fn()} onPreviewPdf={vi.fn()} />);
    const own = await screen.findByRole('article', { name: 'Trabajo: Servicio 20' });
    fireEvent.click(within(own).getByText('Ver detalle', { selector: 'summary' }));
    expect(screen.getByRole('button', { name: 'Trabajos' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Solicitudes' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Precios' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sugerir precio' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Precio sugerido')).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('abre los despachos pendientes desde una OT iniciada sin modificar su estado', () => {
    mount(<WorkOrderCard workOrder={{ ...order, awaitingParts: true, hasPendingWarehouseDispatch: true }} now={Date.parse(order.createdAt)} canManage={false}
      showFinancials={false} statusPending={false} expansion={null} onExpand={vi.fn()} onChangeStatus={vi.fn()} onDeliver={vi.fn()}
      onOpenDetail={vi.fn()} onPreviewPdf={vi.fn()} />);
    expect(screen.getByRole('link', { name: 'Ver despacho pendiente de OT-26-12' })).toHaveAttribute('href', '/warehouses?tab=requests&ot=OT-26-12');
    expect(screen.getByText('Esperando repuesto')).toBeInTheDocument();
    const card = screen.getByRole('article', { name: 'Orden OT-26-12' });
    expect(card).toHaveAttribute('data-state', 'en_progreso');
    expect(card).toHaveAttribute('data-colour', 'waiting');
  });

  it('no ofrece sugerencias para el servicio ajeno ni con permiso de edición revocado', async () => {
    useAuthStore.setState({ user: { id: 9, nombre: 'Mecánico Uno', email: 'mecanico@example.invalid', role: 'mecanico', permissions: [{ modulo: 'taller', accion: 'read' }] } });
    mount(<WorkOrderQuickDetailModal workOrderId={12} initialView="execution" onClose={vi.fn()} onPreviewPdf={vi.fn()} />);
    await screen.findByRole('article', { name: 'Trabajo: Servicio 20' });
    expect(screen.queryByRole('button', { name: 'Sugerir precio' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Precios' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enviar al jefe de taller' })).not.toBeInTheDocument();
  });

  it('muestra ambos responsables por servicio aunque no haya mecánico general', () => {
    mount(<WorkOrderCard workOrder={order} now={Date.parse(order.createdAt)} canManage={false} showFinancials={false} statusPending={false} expansion={{ id: 12, panel: 'information', mode: 'manual' }} onExpand={vi.fn()} onChangeStatus={vi.fn()} onDeliver={vi.fn()} onOpenDetail={vi.fn()} onPreviewPdf={vi.fn()} />);
    expect(screen.getByText('Mecánico Uno · Mecánico Dos')).toBeInTheDocument();
    expect(screen.queryByText('Sin mecánico')).not.toBeInTheDocument();
  });
});
