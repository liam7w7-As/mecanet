import '@testing-library/jest-dom/vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { configurationRecord, mount, quoteVehicle, response, signIn } from './rental-quotation-fixtures';
import { api } from '../../../lib/api';
import { useAuthStore } from '../../../stores/auth.store';
import ReservationForm from '../ReservationForm';

import type { CreateRentalReservation, RentalQuotationClient } from '@unithor/shared';

vi.mock('../../../lib/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn() }));

const created: RentalQuotationClient = {
  id: 90, nombre: 'Cliente exclusivo RAC', rut: '12.345.678-5', email: 'rac@example.test', telefono: '+56 9 1111 2222',
};
const parent = () => within(screen.getByRole('dialog', { name: 'Nueva reserva' }));
const child = () => within(screen.getByRole('dialog', { name: 'Nuevo cliente' }));
const openClient = () => fireEvent.click(parent().getByRole('button', { name: 'Agregar cliente' }));
const saveClient = () => fireEvent.click(child().getByRole('button', { name: 'Guardar cliente' }));
const clientsKey = ['rent-a-car', 'clients'] as const;
function fillClient() {
  const dialog = child();
  for (const [label, value] of [['Nombre completo', created.nombre], ['RUT', created.rut!], ['Correo', created.email], ['Teléfono', created.telefono]]) {
    fireEvent.change(dialog.getByLabelText(label), { target: { value } });
  }
}
async function fillReservation() {
  const dialog = parent();
  const plate = dialog.getByRole('combobox', { name: 'Patente' });
  fireEvent.focus(plate); fireEvent.change(plate, { target: { value: quoteVehicle.patente } }); fireEvent.blur(plate);
  for (const [label, value] of [
    ['Nombre completo', 'Cliente borrador'], ['RUT / documento', 'Documento borrador'], ['Correo', 'draft@example.test'], ['Teléfono', '55512345'],
    ['Fecha y hora de retiro', '2026-12-20T09:00'], ['Fecha y hora de devolución', '2026-12-22T09:00'],
    ['Precio por 24 horas', '47000'], ['Observaciones', 'Preservar esta reserva'],
  ]) fireEvent.change(dialog.getByLabelText(label), { target: { value } });
  fireEvent.click(await dialog.findByRole('checkbox', { name: /Silla infantil/ }));
  fireEvent.change(dialog.getByLabelText('Cantidad de Silla infantil'), { target: { value: '2' } });
  await waitFor(() => expect(dialog.getByRole('button', { name: 'Guardar reserva' })).toBeEnabled());
}
function expectDraft() {
  const dialog = parent();
  expect(dialog.getByRole('combobox', { name: 'Patente' })).toHaveValue(quoteVehicle.patente);
  expect(dialog.getByLabelText('Precio por 24 horas')).toHaveValue('47.000');
  expect(dialog.getByLabelText('Fecha y hora de retiro')).toHaveValue('2026-12-20T09:00');
  expect(dialog.getByLabelText('Fecha y hora de devolución')).toHaveValue('2026-12-22T09:00');
  expect(dialog.getByLabelText('Observaciones')).toHaveValue('Preservar esta reserva');
  expect(dialog.getByRole('checkbox', { name: /Silla infantil/ })).toBeChecked();
  expect(dialog.getByLabelText('Cantidad de Silla infantil')).toHaveValue(2);
}

beforeEach(() => {
  vi.resetAllMocks(); signIn();
  vi.mocked(api.get).mockImplementation(async (url) => {
    if (url === '/rent-a-car/clients') return response([]);
    if (url.endsWith('/vehicles')) return response([quoteVehicle]);
    if (url.endsWith('/calendar')) return response({ mes: '2026-12', dias: 31, vehiculos: [], reservas: [] });
    return response(configurationRecord());
  });
  vi.mocked(api.post).mockImplementation(async (url) => response(url === '/rent-a-car/quotations/clients' ? created : { id: 14 }));
});
afterEach(() => { vi.restoreAllMocks(); });

describe('ReservationForm · agregar cliente RAC', () => {
  it.each([
    { actions: ['read', 'create'] as const, visible: true },
    { actions: ['read'] as const, visible: false },
    { actions: ['create'] as const, visible: false },
    { actions: ['read', 'update'] as const, visible: false },
  ])('requiere read y create de Rent a Car: $actions', ({ actions, visible }) => {
    signIn([...actions]); mount(<ReservationForm vehicles={[quoteVehicle]} onClose={vi.fn()} />);
    expect(Boolean(parent().queryByRole('button', { name: 'Agregar cliente' }))).toBe(visible);
  });

  it('no usa permisos de Taller y respeta los privilegios de admin', () => {
    signIn([]);
    const user = useAuthStore.getState().user!;
    useAuthStore.setState({ user: { ...user, permissions: [{ modulo: 'taller', accion: 'read' }, { modulo: 'taller', accion: 'create' }] } });
    mount(<ReservationForm vehicles={[quoteVehicle]} onClose={vi.fn()} />);
    expect(parent().queryByRole('button', { name: 'Agregar cliente' })).not.toBeInTheDocument();
    act(() => { useAuthStore.setState({ user: { ...user, role: 'admin', permissions: [] } }); });
    expect(parent().getByRole('button', { name: 'Agregar cliente' })).toBeEnabled();
    act(() => { useAuthStore.setState({ user: null }); });
    expect(parent().queryByRole('button', { name: 'Agregar cliente' })).not.toBeInTheDocument();
  });

  it('abre el diálogo reutilizado con el contacto y preserva todo el borrador al cancelar', async () => {
    const onClose = vi.fn(); mount(<ReservationForm vehicles={[quoteVehicle]} onClose={onClose} />); await fillReservation();
    openClient();
    expect(child().getByLabelText('Nombre completo')).toHaveValue('Cliente borrador');
    expect(child().getByLabelText('RUT')).toHaveValue('Documento borrador');
    expect(child().getByLabelText('Correo')).toHaveValue('draft@example.test');
    expect(child().getByLabelText('Teléfono')).toHaveValue('55512345');
    fireEvent.click(child().getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog', { name: 'Nuevo cliente' })).not.toBeInTheDocument();
    expectDraft(); expect(parent().getByLabelText('Nombre completo')).toHaveValue('Cliente borrador');
    expect(parent().getByLabelText('RUT / documento')).toHaveValue('Documento borrador');
    expect(parent().getByLabelText('Correo')).toHaveValue('draft@example.test');
    expect(onClose).not.toHaveBeenCalled(); expect(api.post).not.toHaveBeenCalled();
    expect(parent().getByRole('button', { name: 'Guardar reserva' })).toBeEnabled();
  });

  it('usa el texto de búsqueda como nombre inicial y conserva el borrador al cancelar', () => {
    const onClose = vi.fn(); mount(<ReservationForm vehicles={[quoteVehicle]} onClose={onClose} />);
    fireEvent.change(parent().getByRole('searchbox', { name: 'Buscar cliente' }), { target: { value: 'Cliente buscado' } });
    openClient(); expect(child().getByLabelText('Nombre completo')).toHaveValue('Cliente buscado');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Nuevo cliente' })).not.toBeInTheDocument();
    expect(parent().getByRole('searchbox', { name: 'Buscar cliente' })).toHaveValue('Cliente buscado');
    expect(parent().getByLabelText('Nombre completo')).toHaveValue('');
    // Search already marks this draft dirty, so cancellation must retain that state.
    fireEvent.click(parent().getByRole('button', { name: 'Cancelar' }));
    expect(parent().getByRole('alertdialog', { name: 'Descartar edición' })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('abrir y cancelar sin cambios deja limpia la reserva y restaura los bloqueos al desmontar', () => {
    const originalBody = document.body.style.overflow; const originalRoot = document.documentElement.style.overflow;
    const onClose = vi.fn(); const view = mount(<ReservationForm vehicles={[quoteVehicle]} onClose={onClose} />);
    openClient(); fireEvent.click(child().getByRole('button', { name: 'Cancelar' }));
    expect(parent().queryByText('Cambios sin guardar')).not.toBeInTheDocument();
    expect(parent().getByLabelText('Nombre completo')).toHaveValue('');
    expect(parent().queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe('hidden');
    fireEvent.click(parent().getByRole('button', { name: 'Cancelar' }));
    expect(onClose).toHaveBeenCalledTimes(1); view.unmount();
    expect(document.body.style.overflow).toBe(originalBody); expect(document.documentElement.style.overflow).toBe(originalRoot);
  });

  it('bloquea cierre, envío y scroll del padre sin anunciar guardado; el hijo permanece editable', async () => {
    const onClose = vi.fn(); const view = mount(<ReservationForm vehicles={[quoteVehicle]} onClose={onClose} />); await fillReservation();
    const scroll = parent().getByRole('region', { name: 'Contenido de Nueva reserva' }); scroll.scrollTop = 240;
    openClient();
    const dialog = screen.getByRole('dialog', { name: 'Nueva reserva' });
    expect(dialog).toHaveClass('[&_.reception-edit-scroll]:!overflow-hidden', '[&_.reception-primary-button>svg]:hidden');
    expect(parent().getByRole('button', { name: 'Guardar reserva' })).toBeDisabled();
    expect(parent().getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    expect(parent().getByLabelText('Nombre completo')).toBeDisabled();
    expect(dialog.querySelector('.reception-edit-footer > [role="status"]')).toBeEmptyDOMElement();
    expect(parent().queryByText(/Guardando/)).not.toBeInTheDocument();
    expect(child().getByLabelText('Nombre completo')).toBeEnabled(); expect(child().getByRole('button', { name: 'Guardar cliente' })).toBeEnabled();
    fireEvent.click(parent().getByRole('button', { name: 'Cancelar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar nueva reserva' }));
    fireEvent.submit(parent().getByRole('button', { name: 'Guardar reserva' }).closest('form')!);
    expect(onClose).not.toHaveBeenCalled(); expect(api.post).not.toHaveBeenCalled();
    expect(document.body.style.overflow).toBe('hidden'); expect(document.documentElement.style.overflow).toBe('hidden');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Nuevo cliente' })).not.toBeInTheDocument();
    expect(dialog).not.toHaveClass('[&_.reception-edit-scroll]:!overflow-hidden'); expect(scroll.scrollTop).toBe(240);
    expect(document.body.style.overflow).toBe('hidden'); expectDraft(); view.unmount();
  });

  it('crea solo cliente RAC, autocompleta todos los campos y envía la reserva sin vincular FK Taller', async () => {
    const onClose = vi.fn(); const { client } = mount(<ReservationForm vehicles={[quoteVehicle]} onClose={onClose} />); await fillReservation();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    openClient(); fillClient(); saveClient();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Nuevo cliente' })).not.toBeInTheDocument());
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post).toHaveBeenCalledWith('/rent-a-car/quotations/clients', {
      nombre: created.nombre, rut: '123456785', email: created.email, telefono: created.telefono,
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['rent-a-car', 'quotation-clients'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: clientsKey });
    expectDraft();
    for (const [label, value] of [['Nombre completo', created.nombre], ['RUT / documento', created.rut], ['Correo', created.email], ['Teléfono', created.telefono]] as const) {
      expect(parent().getByLabelText(label)).toHaveValue(value);
    }
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(parent().getByRole('button', { name: 'Guardar reserva' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    expect(api.post).toHaveBeenLastCalledWith('/rent-a-car/reservations', expect.objectContaining({
      clientId: null, nombre: created.nombre, rut: created.rut, email: created.email, telefono: created.telefono,
      fleetVehicleId: quoteVehicle.id, precioDiario: 47000, extras: [{ conceptoId: 'silla', cantidad: 2 }], notas: 'Preservar esta reserva',
    }));
    expect(vi.mocked(api.post).mock.calls[1][1]).not.toHaveProperty('rentalClientId');
  });

  it('deja el cliente recién creado inmediatamente en el buscador aunque la respuesta remota siga vacía, sin duplicar resultados', async () => {
    const { client } = mount(<ReservationForm vehicles={[quoteVehicle]} onClose={vi.fn()} />); await fillReservation();
    openClient(); fillClient(); saveClient();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Nuevo cliente' })).not.toBeInTheDocument());
    fireEvent.change(parent().getByRole('searchbox', { name: 'Buscar cliente' }), { target: { value: 'rac@example.test' } });
    const option = parent().getByRole('button', { name: /Cliente exclusivo RAC · Rent a Car/ });
    expect(option).toBeInTheDocument();
    act(() => { client.setQueryData([...clientsKey, 'rac@example.test', true], [{ ...created, origen: 'rent_a_car' }]); });
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/rent-a-car/clients', expect.objectContaining({ params: { q: 'rac@example.test', incluir: 'rent_a_car' } })));
    expect(parent().getAllByRole('button', { name: /Cliente exclusivo RAC · Rent a Car/ })).toHaveLength(1);
    fireEvent.click(option); expect(parent().getByRole('searchbox', { name: 'Buscar cliente' })).toHaveValue('');
    expect(parent().getByLabelText('Correo')).toHaveValue(created.email);
  });

  it('añade al caché de búsquedas RAC coincidentes sin contaminar el directorio Taller con el mismo ID', async () => {
    const { client } = mount(<ReservationForm vehicles={[quoteVehicle]} onClose={vi.fn()} />); await fillReservation();
    const general = { ...created, nombre: 'Cliente Taller', email: 'taller@example.test', origen: undefined };
    const combinedKey = [...clientsKey, 'cliente', true]; const generalKey = [...clientsKey, 'cliente', false];
    act(() => { client.setQueryData(combinedKey, [general]); client.setQueryData(generalKey, [general]); });
    openClient(); fillClient(); saveClient();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Nuevo cliente' })).not.toBeInTheDocument());
    expect(client.getQueryData(combinedKey)).toEqual([{ ...created, origen: 'rent_a_car' }, general]);
    expect(client.getQueryData(generalKey)).toEqual([general]);
  });

  it('retiene la reserva y el borrador del cliente al fallar; permite reintentar y cancelar con confirmación', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(new Error('synthetic-offline'));
    const onClose = vi.fn(); mount(<ReservationForm vehicles={[quoteVehicle]} onClose={onClose} />); await fillReservation();
    openClient(); fillClient(); saveClient();
    expect(await child().findByRole('alert')).toHaveTextContent('No se pudo guardar el cliente.');
    expect(child().getByLabelText('Nombre completo')).toHaveValue(created.nombre);
    expect(child().getByLabelText('Correo')).toHaveValue(created.email); expectDraft();
    expect(parent().getByLabelText('Nombre completo')).toHaveValue('Cliente borrador');
    expect(parent().getByRole('button', { name: 'Guardar reserva' })).toBeDisabled();
    expect(onClose).not.toHaveBeenCalled(); expect(api.post).toHaveBeenCalledTimes(1);
    fireEvent.click(child().getByRole('button', { name: 'Cancelar' }));
    fireEvent.click(child().getByRole('button', { name: 'Seguir editando' }));
    expect(child().getByLabelText('Nombre completo')).toHaveValue(created.nombre);
    saveClient(); await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Nuevo cliente' })).not.toBeInTheDocument());
    expectDraft(); expect(parent().getByLabelText('Nombre completo')).toHaveValue(created.nombre);
    expect(api.post).toHaveBeenCalledTimes(2);
  });

  it('muestra neto, IVA y total con IVA mientras conserva precios netos y requestId al reintentar una reserva', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(new Error('synthetic-offline')).mockResolvedValueOnce(response({ id: 14 }));
    mount(<ReservationForm vehicles={[quoteVehicle]} onClose={vi.fn()} />); await fillReservation();
    const total = parent().getByRole('group', { name: 'Total de la reserva' });
    expect(within(total).getByText('Neto').nextElementSibling).toHaveTextContent('$110.000');
    expect(within(total).getByText('IVA (19%)').nextElementSibling).toHaveTextContent('$20.900');
    expect(total.querySelector('strong')).toHaveTextContent('$130.900');
    expect(parent().getByText('Abono requerido').nextElementSibling).toHaveTextContent('$40.000');
    expect(parent().getByText('Saldo después del abono').nextElementSibling).toHaveTextContent('$90.900');
    fireEvent.click(parent().getByRole('button', { name: 'Guardar reserva' }));
    await parent().findByRole('alert');
    const first = vi.mocked(api.post).mock.calls[0][1] as CreateRentalReservation;
    expect(first).toMatchObject({ precioDiario: 47000, extras: [{ conceptoId: 'silla', cantidad: 2 }] });
    expect(first).not.toHaveProperty('iva'); expect(first).not.toHaveProperty('total');
    expectDraft(); fireEvent.click(parent().getByRole('button', { name: 'Guardar reserva' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.post).mock.calls[1][1]).toEqual(first);
  });
});
