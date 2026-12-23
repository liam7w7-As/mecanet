import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import WorkOrderQuickDetailModal from '../../../components/work-orders/WorkOrderQuickDetailModal';
import { api } from '../../../lib/api';
import { useAuthStore } from '../../../stores/auth.store';
import { workshopRoleOrders } from '../../../test/fixtures/workshop-roles';

import type { WorkOrderPriceSuggestion, WorkOrderWorksheet } from '../../../types/entities';

vi.mock('../../../lib/api', () => ({ api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn() }));
const order = workshopRoleOrders[0];
const makeWorksheet = (): WorkOrderWorksheet => {
  const items = (order.items ?? []).map((item) => ({ ...item, assignedUser: item.assignedUser ?? null, horasEstimadasTotales: item.horasHombreEstimadas, excedeEstimado: false, activeSession: null, totalMinutes: 45, observationsCount: 0, canWork: true, sessions: [{ id: item.id, userName: 'Carlos Mecánico', startedAt: new Date().toISOString(), endedAt: new Date().toISOString(), minutes: 45, kind: 'cronometro', note: null }] }));
  return { workOrder: { ...order, vehiculo: { id: 1, patente: 'KJTR84', marca: 'Toyota', modelo: 'Hilux' } }, items, servicios: items, repuestos: [], observations: [], progressReports: [], activeItemId: null, pausedOtherItems: 0, totals: { items: items.length, completados: 0, enProceso: 1, pendientes: 1, horasEstimadas: 2, horasReales: 1.5, minutosReales: 90 } };
};
const proposal: WorkOrderPriceSuggestion = { id: 5, workOrderId: order.id, workOrderItemId: 10, itemDescripcion: 'Revisión de suspensión', horasEstimadas: 1, horasReales: 1.5, precioActualOt: 10000, precioActualCatalogo: null, precioSugerido: 18000, alcance: 'ot', motivo: 'Complejidad adicional', estado: 'pendiente', createdByName: 'Ana Jefa', reviewNote: null, reviewedAt: null, createdAt: new Date().toISOString() };
const open = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}><MemoryRouter><WorkOrderQuickDetailModal workOrderId={order.id} initialView="execution" onClose={vi.fn()} onPreviewPdf={vi.fn()} /></MemoryRouter></QueryClientProvider>);
const expandExecution = (task: HTMLElement) => {
  const button = within(task).getByRole('button', { name: /^Ver ejecución de / });
  if (button.getAttribute('aria-expanded') !== 'true') fireEvent.click(button);
};
const openDetails = (task: HTMLElement) => {
  expandExecution(task);
  fireEvent.click(within(task).getByText('Ver detalle', { selector: 'summary' }));
};
let worksheet: WorkOrderWorksheet;
let suggestions: WorkOrderPriceSuggestion[];
const makeQuality = () => ({
  workOrderId: order.id, estado: worksheet.workOrder.estado, approvedAt: null, approvedBy: null, approvalNote: null, canConfirm: false,
  items: worksheet.items.map((item) => ({ id: item.id, descripcion: item.descripcion, tipoLinea: item.tipoLinea, estadoOperativo: item.estadoOperativo, qualityStatus: item.qualityStatus ?? 'pendiente', qualityReviewedAt: item.qualityReviewedAt ?? null, qualityReviewedBy: item.qualityReviewedBy ?? null, qualityNote: item.qualityNote ?? null })), history: [],
});

beforeEach(() => {
  vi.resetAllMocks();
  worksheet = makeWorksheet(); suggestions = [];
  useAuthStore.setState({ user: { id: 7, nombre: 'Ana Jefa', email: 'qa@example.test', role: 'jefe' }, isAuthenticated: true, isLoading: false });
  vi.mocked(api.get).mockImplementation(async (url) => ({ data: url.endsWith('/worksheet') ? { worksheet } : url.endsWith('/price-suggestions') ? { suggestions } : url.endsWith('/price-policy') ? { policy: { approvalRequired: true, canConfigure: false } } : url.endsWith('/quality') ? { quality: makeQuality() } : url === `/work-orders/${order.id}` ? { workOrder: order } : { items: [], mechanics: [] } }));
});

describe('Work management without losing context', () => {
  it('shows the requesting service alongside the part and keeps the chief approval payload', async () => {
    const request = {
      id: 8, tipo: 'repuesto', estado: 'pendiente', workOrderItemId: null, catalogItemId: 88,
      sourceWorkOrderItemId: 10, sourceWorkOrderItem: { id: 10, descripcion: 'Revisión de suspensión' },
      catalogItem: { id: 88, nombre: 'Buje' }, motivo: 'Desgaste', cantidad: 1, createdAt: new Date().toISOString(),
    };
    const get = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (url, config) => url === '/work-orders/41'
      ? { data: { workOrder: { ...order, requests: [request] } } } : get(url, config));
    vi.mocked(api.patch).mockResolvedValue({ data: { workOrder: order } });
    open();
    fireEvent.click(await screen.findByRole('button', { name: /^Solicitudes/ }));
    expect(screen.getByText('Buje')).toBeVisible();
    expect(screen.getByText('Trabajo: Revisión de suspensión (#10)')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Aprobar' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/work-orders/41/requests/8', { decision: 'aprobar' }));
  });

  it.each(['trabajo', 'solicitudes'])('links a catalog part to an assigned job from %s', async (entry) => {
    useAuthStore.setState({ user: { id: 9, nombre: 'Carlos', email: 'qa@example.test', role: 'mecanico' } });
    worksheet.items[1] = { ...worksheet.items[1], assignedUser: { id: 11, nombre: 'Otro' }, canWork: false };
    worksheet.items.push({ ...worksheet.items[0], id: 14, division: 'ACC', tipoLinea: 'parte', descripcion: 'Alternador' });
    const get = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (url, config) => url === '/catalog'
      ? { data: { items: [{ id: 88, tipo: 'parte', nombre: 'Buje', stock: 2 }, { id: 89, tipo: 'estandar', nombre: 'Lavado', stock: 0 }] } }
      : get(url, config));
    vi.mocked(api.post).mockResolvedValue({ data: { worksheet } });
    open();
    const shortcut = await screen.findByRole('button', { name: 'Solicitar repuesto para Revisión de suspensión' });
    fireEvent.click(entry === 'trabajo' ? shortcut : screen.getByRole('button', { name: 'Solicitudes' }));
    const select = screen.getByLabelText('Trabajo que necesita el repuesto');
    expect(select).toHaveValue(entry === 'trabajo' ? '10' : '');
    expect(within(select).getAllByRole('option')).toHaveLength(2);
    expect(within(select).queryByText(/Alineación|Alternador/)).not.toBeInTheDocument();
    await screen.findByRole('option', { name: 'Buje (2)' });
    expect(screen.queryByRole('option', { name: /Lavado/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Repuesto'), { target: { value: '88' } });
    fireEvent.change(screen.getByLabelText('Justificación'), { target: { value: 'Desgaste' } });
    const send = screen.getByRole('button', { name: 'Enviar solicitud' });
    if (entry === 'solicitudes') {
      expect(send).toBeDisabled();
      fireEvent.change(select, { target: { value: '10' } });
    }
    fireEvent.click(send);
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/work-orders/41/requests', {
      tipo: 'repuesto', catalogItemId: 88, sourceWorkOrderItemId: 10, cantidad: 1, motivo: 'Desgaste',
    }));
    expect(api.get).not.toHaveBeenCalledWith('/work-orders/41');
  });

  it('allows a mechanic assigned only to D&P to request for that piece', async () => {
    useAuthStore.setState({ user: { id: 13, nombre: 'Ana', email: 'qa@example.test', role: 'mecanico' } });
    worksheet.items[0] = { ...worksheet.items[0], descripcion: 'Capó', division: 'DP', assignedUser: null, dpStages: [{
      id: 120, stageIndex: 1, stageKey: 'armador_desarme', stageLabel: 'Desarme', status: 'pendiente',
      assignedUserId: 13, startedAt: null, completedAt: null,
    }] };
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Solicitar repuesto para Capó' }));
    expect(screen.getByLabelText('Trabajo que necesita el repuesto')).toHaveValue('10');
    expect(screen.queryByRole('option', { name: /Alineación/ })).not.toBeInTheDocument();
  });

  it('keeps service notes across chief assignment, quality and request shortcuts without writing changes', async () => {
    open();
    const task = await screen.findByRole('article', { name: 'Trabajo: Revisión de suspensión' });
    openDetails(task);
    fireEvent.change(within(task).getByLabelText('Nota técnica de Revisión de suspensión'), { target: { value: 'Diagnóstico pendiente del jefe' } });
    fireEvent.click(screen.getByRole('button', { name: /Asignar equipo/ }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Filtrar trabajos' })).getByRole('button', { name: /^Todos/ }));
    expect(screen.getByRole('button', { name: /Asignar equipo/ })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: /Revisar calidad/ }));
    expect(screen.queryByRole('article', { name: 'Trabajo: Revisión de suspensión' })).not.toBeInTheDocument();
    expect(await screen.findByText('Control de calidad')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Resolver solicitudes/ }));
    expect(screen.getByRole('heading', { name: 'Historial de Solicitudes' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Trabajos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ver trabajos' }));
    expect(screen.getByLabelText('Nota técnica de Revisión de suspensión')).toHaveValue('Diagnóstico pendiente del jefe');
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled(); expect(api.patch).not.toHaveBeenCalled();
  });

  it('keeps secondary follow-up collapsed and offers no chief shortcuts to mechanics', async () => {
    useAuthStore.setState({ user: { id: 9, nombre: 'Carlos Mecánico', email: 'qa@example.test', role: 'mecanico' } });
    open();
    await screen.findByRole('article', { name: 'Trabajo: Revisión de suspensión' });
    expect(screen.getByRole('region', { name: 'Resumen de mi trabajo' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Resolver solicitudes/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Por valorar/ })).not.toBeInTheDocument();
    expect(screen.getByText('Horas, alertas e historial').closest('details')).not.toHaveAttribute('open');
    expect(vi.mocked(api.get).mock.calls.some(([url]) => url.endsWith('/alerts'))).toBe(false);
  });

  it('opens a service price proposal directly and preserves drafts across services and tabs', async () => {
    open();
    const task = await screen.findByRole('article', { name: 'Trabajo: Revisión de suspensión' });
    await waitFor(() => expect(within(task).getByRole('button', { name: 'Sugerir precio' })).toBeEnabled());
    fireEvent.click(within(task).getByRole('button', { name: 'Sugerir precio' }));
    expect(screen.getByLabelText('Servicio para sugerencia de precio')).toHaveValue('10');
    fireEvent.change(screen.getByLabelText('Precio sugerido'), { target: { value: '18000' } });
    fireEvent.change(screen.getByLabelText('Motivo de la propuesta'), { target: { value: 'Trabajo adicional en suspensión' } });
    expect(screen.getByText(/8.000 por unidad/)).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Solo catálogo' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Servicio para sugerencia de precio'), { target: { value: '11' } });
    fireEvent.change(screen.getByLabelText('Precio sugerido'), { target: { value: '20000' } });
    fireEvent.change(screen.getByLabelText('Servicio para sugerencia de precio'), { target: { value: '10' } });
    expect(screen.getByLabelText('Precio sugerido')).toHaveValue('18.000');
    fireEvent.click(screen.getByRole('button', { name: 'Trabajos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Precios' }));
    expect(screen.getByLabelText('Motivo de la propuesta')).toHaveValue('Trabajo adicional en suspensión');
    vi.mocked(api.post).mockImplementationOnce(async () => { suggestions = [proposal]; return { data: { suggestion: proposal } }; });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar a administración' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith(`/work-orders/${order.id}/price-suggestions`, { workOrderItemId: 10, precioSugerido: 18000, alcance: 'ot', motivo: 'Trabajo adicional en suspensión' }));
    expect(await screen.findByText(/Propuesta enviada a administración/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Aprobar propuesta' })).not.toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('retains a failed proposal and lets administration review with a comment', async () => {
    suggestions = [proposal];
    useAuthStore.setState({ user: { id: 1, nombre: 'Admin', email: 'qa@example.test', role: 'admin' } });
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Precios' }));
    fireEvent.change(screen.getByLabelText('Servicio para sugerencia de precio'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('Precio sugerido'), { target: { value: '19000' } });
    fireEvent.change(screen.getByLabelText('Motivo de la propuesta'), { target: { value: 'Complejidad revisada' } });
    vi.mocked(api.post).mockRejectedValueOnce(new Error('Sin conexión'));
    fireEvent.click(screen.getByRole('button', { name: 'Enviar a administración' }));
    await screen.findByRole('alert');
    expect(screen.getByLabelText('Motivo de la propuesta')).toHaveValue('Complejidad revisada');
    fireEvent.change(screen.getByLabelText('Comentario para Revisión de suspensión'), { target: { value: 'Autorizado por complejidad' } });
    vi.mocked(api.patch).mockResolvedValueOnce({ data: { suggestion: { ...proposal, estado: 'aprobada' } } });
    fireEvent.click(screen.getByRole('button', { name: 'Aprobar propuesta' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith(`/work-orders/${order.id}/price-suggestions/5`, { decision: 'aprobar', comentario: 'Autorizado por complejidad' }));
  });

  it('mechanics retry completion in the same modal, keeping notes and recorded hours', async () => {
    useAuthStore.setState({ user: { id: 9, nombre: 'Carlos Mecánico', email: 'qa@example.test', role: 'mecanico' } });
    open();
    const task = await screen.findByRole('article', { name: 'Trabajo: Revisión de suspensión' });
    expandExecution(task);
    await waitFor(() => expect(within(task).getByRole('button', { name: 'Completar' })).toBeEnabled());
    openDetails(task);
    fireEvent.change(within(task).getByLabelText('Nota técnica de Revisión de suspensión'), { target: { value: 'Revisión terminada sin fugas' } });
    vi.mocked(api.post).mockRejectedValueOnce(new Error('Sin conexión'));
    fireEvent.click(within(task).getByRole('button', { name: 'Completar' }));
    await within(task).findByRole('alert');
    expect(within(task).getByLabelText('Nota técnica de Revisión de suspensión')).toHaveValue('Revisión terminada sin fugas');
    expect(within(task).getByRole('region', { name: 'Historial de horas de Revisión de suspensión' })).toHaveTextContent('0 h 45 min');
    vi.mocked(api.post).mockImplementationOnce(async () => {
      worksheet = { ...worksheet, items: worksheet.items.map((item) => item.id === 10 ? { ...item, estadoOperativo: 'completado', notasOperativas: 'Revisión terminada sin fugas' } : item) };
      return { data: { worksheet } };
    });
    fireEvent.click(within(task).getByRole('button', { name: 'Reintentar' }));
    expect(await within(task).findByText(/Trabajo completado. Sus horas y notas/)).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(within(task).getByRole('button', { name: 'Ir al siguiente trabajo' }));
    await waitFor(() => expect(screen.getByRole('article', { name: 'Trabajo: Alineación delantera' }).parentElement).toHaveFocus());
    expect(screen.queryByRole('button', { name: 'Precios' })).not.toBeInTheDocument();
    expect(within(task).queryByRole('button', { name: 'Sugerir precio' })).not.toBeInTheDocument();
    expect(within(task).queryByRole('button', { name: /Solicitar repuesto/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Solicitar repuesto para Alineación delantera' })).toBeEnabled();
    expect(vi.mocked(api.get).mock.calls.some(([url]) => url.endsWith('/price-suggestions') || url === `/work-orders/${order.id}`)).toBe(false);
    expect(api.post).toHaveBeenLastCalledWith(`/work-orders/${order.id}/items/10/complete`, { notasOperativas: 'Revisión terminada sin fugas' });
  });

  it('does not replace existing notes on an unchanged completion and waits for server confirmation', async () => {
    worksheet.items[0].notasOperativas = 'Nota anterior';
    useAuthStore.setState({ user: { id: 9, nombre: 'Carlos Mecánico', email: 'qa@example.test', role: 'mecanico' } });
    let finish: ((value: { data: { worksheet: WorkOrderWorksheet } }) => void) | undefined;
    vi.mocked(api.post).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    open();
    const task = await screen.findByRole('article', { name: 'Trabajo: Revisión de suspensión' });
    expandExecution(task);
    fireEvent.click(within(task).getByRole('button', { name: 'Completar' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith(`/work-orders/${order.id}/items/10/complete`, {}));
    expect(within(task).queryByText(/Trabajo completado. Sus horas/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cerrar' })).toBeDisabled();
    await act(async () => finish?.({ data: { worksheet } }));
    expect(await within(task).findByText(/Trabajo completado. Sus horas/)).toBeInTheDocument();
  });
  it('does not offer price changes or execution to a chief with read-only workshop permission', async () => {
    useAuthStore.setState({ user: { id: 7, nombre: 'Jefa de consulta', email: 'qa@example.test', role: 'jefe', permissions: [{ modulo: 'taller', accion: 'read' }] } });
    open();
    await screen.findByRole('article', { name: 'Trabajo: Revisión de suspensión' });
    expect(screen.queryByRole('button', { name: 'Completar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sugerir precio' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Precios' }));
    expect(screen.queryByRole('button', { name: 'Enviar a administración' })).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('keeps other mechanics services read-only even when displaying the entire order', async () => {
    worksheet.items[1] = { ...worksheet.items[1], assignedUser: { id: 10, nombre: 'Otro mecánico' }, canWork: false };
    useAuthStore.setState({ user: { id: 9, nombre: 'Carlos Mecánico', email: 'qa@example.test', role: 'mecanico' } });
    open();
    const mine = await screen.findByRole('article', { name: 'Trabajo: Revisión de suspensión' });
    expandExecution(mine);
    await waitFor(() => expect(within(mine).getByRole('button', { name: 'Completar' })).toBeEnabled());
    expect(screen.queryByRole('article', { name: 'Trabajo: Alineación delantera' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mis trabajos' }));
    const other = screen.getByRole('article', { name: 'Trabajo: Alineación delantera' });
    expandExecution(other);
    expect(within(other).queryByRole('button', { name: 'Completar' })).not.toBeInTheDocument();
    expect(within(other).queryByRole('button', { name: 'Iniciar' })).not.toBeInTheDocument();
  });

  it('restores hour validation comments and preserves them after a failed save', async () => {
    open();
    const task = await screen.findByRole('article', { name: 'Trabajo: Revisión de suspensión' });
    openDetails(task);
    fireEvent.click(within(task).getByText('Administrar trabajo', { selector: 'summary' }));
    const note = within(task).getByLabelText('Comentario de validación de Revisión de suspensión');
    fireEvent.change(note, { target: { value: 'Horas revisadas con el mecánico' } });
    vi.mocked(api.post).mockRejectedValueOnce(new Error('Sin conexión'));
    fireEvent.click(within(task).getByRole('button', { name: 'Validar horas' }));
    await within(task).findByRole('alert');
    expect(note).toHaveValue('Horas revisadas con el mecánico');
    vi.mocked(api.post).mockImplementationOnce(async () => {
      worksheet = { ...worksheet, items: worksheet.items.map((item) => item.id === 10
        ? { ...item, laborValidatedAt: new Date().toISOString(), laborValidationNote: 'Horas revisadas con el mecánico' }
        : item) };
      return { data: { worksheet } };
    });
    fireEvent.click(within(task).getByRole('button', { name: 'Validar horas' }));
    expect(await within(task).findByText('Validación: Horas revisadas con el mecánico')).toBeInTheDocument();
    expect(api.post).toHaveBeenLastCalledWith(`/work-orders/${order.id}/items/10/hours/validate`, { comentario: 'Horas revisadas con el mecánico' });
    expect(note).toHaveValue('');
    expect(within(task).getByRole('region', { name: 'Historial de horas de Revisión de suspensión' })).toHaveTextContent('0 h 45 min');
  });

  it('keeps drafts and saved hours when workshop update permission is removed while open', async () => {
    open();
    const task = await screen.findByRole('article', { name: 'Trabajo: Revisión de suspensión' });
    openDetails(task);
    fireEvent.change(within(task).getByLabelText('Nota técnica de Revisión de suspensión'), { target: { value: 'Diagnóstico pendiente de guardar' } });
    act(() => useAuthStore.setState({ user: { id: 7, nombre: 'Ana Jefa', email: 'qa@example.test', role: 'jefe', permissions: [{ modulo: 'taller', accion: 'read' }] } }));
    const preserved = screen.getByLabelText('Nota técnica de Revisión de suspensión');
    expect(preserved).toHaveValue('Diagnóstico pendiente de guardar');
    expect(preserved).toBeDisabled();
    expect(screen.getByRole('region', { name: 'Historial de horas de Revisión de suspensión' })).toHaveTextContent('0 h 45 min');
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('retains several observation attachments and retries them without losing the text', async () => {
    open();
    const task = await screen.findByRole('article', { name: 'Trabajo: Revisión de suspensión' });
    openDetails(task);
    const input = within(task).getByLabelText('Adjuntar imágenes o PDF');
    const first = new File(['foto'], 'diagnostico.jpg', { type: 'image/jpeg' });
    const second = new File(['pdf'], 'medicion.pdf', { type: 'application/pdf' });
    fireEvent.change(input, { target: { files: [first] } });
    fireEvent.change(input, { target: { files: [second] } });
    fireEvent.change(within(task).getByLabelText('Observación de Revisión de suspensión'), { target: { value: 'Adjunto diagnóstico y mediciones' } });
    expect(within(task).getByRole('button', { name: 'Quitar diagnostico.jpg' })).toBeInTheDocument();
    vi.mocked(api.post).mockRejectedValueOnce(new Error('Sin conexión'));
    fireEvent.click(within(task).getByRole('button', { name: 'Guardar observación' }));
    await within(task).findByRole('alert');
    expect(within(task).getByLabelText('Observación de Revisión de suspensión')).toHaveValue('Adjunto diagnóstico y mediciones');
    expect(within(task).getByRole('button', { name: 'Quitar medicion.pdf' })).toBeInTheDocument();
    vi.mocked(api.post).mockResolvedValueOnce({ data: { worksheet } });
    fireEvent.click(within(task).getByRole('button', { name: 'Guardar observación' }));
    await waitFor(() => expect(within(task).getByLabelText('Observación de Revisión de suspensión')).toHaveValue(''));
    for (const [url, data] of vi.mocked(api.post).mock.calls) {
      expect(url).toBe(`/work-orders/${order.id}/observations`);
      expect(data).toBeInstanceOf(FormData);
      const form = data as FormData;
      expect(form.get('texto')).toBe('Adjunto diagnóstico y mediciones');
      expect(form.getAll('files')).toEqual([first, second]);
    }
  });

  it('blocks oversized observation files before requesting the API and keeps valid selections', async () => {
    open();
    const task = await screen.findByRole('article', { name: 'Trabajo: Revisión de suspensión' });
    openDetails(task);
    const valid = new File(['foto'], 'valida.jpg', { type: 'image/jpeg' });
    const huge = new File(['foto'], 'grande.jpg', { type: 'image/jpeg' });
    Object.defineProperty(huge, 'size', { value: 10 * 1024 * 1024 + 1 });
    fireEvent.change(within(task).getByLabelText('Adjuntar imágenes o PDF'), { target: { files: [valid, huge] } });
    expect(within(task).getByRole('alert')).toHaveTextContent('grande.jpg: el archivo supera el límite de 10 MB.');
    expect(within(task).getByRole('button', { name: 'Guardar observación' })).toBeDisabled();
    fireEvent.click(within(task).getByRole('button', { name: 'Quitar grande.jpg' }));
    expect(within(task).getByRole('button', { name: 'Quitar valida.jpg' })).toBeInTheDocument();
    expect(within(task).getByRole('button', { name: 'Guardar observación' })).toBeEnabled();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('shows request history without approval actions for a read-only chief', async () => {
    useAuthStore.setState({ user: { id: 7, nombre: 'Ana Jefa', email: 'qa@example.test', role: 'jefe', permissions: [{ modulo: 'taller', accion: 'read' }] } });
    const request = { id: 8, tipo: 'repuesto', estado: 'pendiente', workOrderItemId: null, catalogItemId: 2,
      motivo: 'Filtro adicional', cantidad: 1, precioSugerido: null, precioAprobado: null, reviewNote: null, reviewedAt: null,
      deliveredWarehouseId: null, deliveredBy: null, deliveredAt: null, deliveryNote: null, createdAt: new Date().toISOString() };
    vi.mocked(api.get).mockImplementation(async (url) => ({ data: url.endsWith('/worksheet') ? { worksheet }
      : url.endsWith('/price-suggestions') ? { suggestions }
        : url === `/work-orders/${order.id}` ? { workOrder: { ...order, requests: [request] } }
          : { items: [], mechanics: [] } }));
    open();
    fireEvent.click(await screen.findByRole('button', { name: /^Solicitudes/ }));
    expect(screen.getByText('Filtro adicional')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Aprobar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rechazar' })).not.toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('explains a pending warehouse delivery and keeps completion disabled until it arrives', async () => {
    worksheet.items[0] = { ...worksheet.items[0], tipoLinea: 'parte', awaitingWarehouseDelivery: true };
    open();
    await screen.findByText('ACC:');
    fireEvent.click(screen.getByText('Uso del repuesto, notas y adjuntos', { selector: 'summary' }));
    await screen.findByText(/Pendiente de entrega por bodega/);
    const task = screen.getByRole('article', { name: 'Trabajo: Revisión de suspensión' });
    expect(within(task).getByText(/Pendiente de entrega por bodega/)).toBeInTheDocument();
    fireEvent.click(within(task).getByRole('button', { name: 'Marcar usado' }));
    expect(api.post).not.toHaveBeenCalled();
    expect(within(task).getByRole('button', { name: 'Marcar usado' })).toBeDisabled();
  });

});
