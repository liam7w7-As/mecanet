import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mount, response } from './phase3-fixtures';
import { api } from '../../../lib/api';
import { useAuthStore } from '../../../stores/auth.store';
import RentalAgreementsPanel from '../RentalAgreementsPanel';

import type { AgreementState, AgreementBillingPeriod } from '../../../hooks/useRentalAgreements';
import type { UserPublic } from '../../../stores/auth.store';

vi.mock('../../../lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn(),
}));

const base = '/rent-a-car/agreements';
const company = { clientId: 40, nombre: 'Transporte Valle', rut: '12345678-9' };
const finance: UserPublic = {
  id: 2, nombre: 'Finanzas', email: 'finanzas@example.test', role: 'finanzas',
  permissions: [{ modulo: 'finanzas', accion: 'read' }, { modulo: 'finanzas', accion: 'update' }],
};
const billingPeriod: AgreementBillingPeriod = {
  id: 4, reservationId: 9, desde: '2026-10-01', hasta: '2026-11-01', facturarAt: '2026-11-01',
  entregadoAt: '2026-10-01T15:00:00.000Z', monto: 100000, pagado: 0, saldo: 100000, estado: 'pendiente', pagos: [],
};

function mockRead(estado: AgreementState, items: AgreementBillingPeriod[] = []) {
  const agreement = { ...company, estado };
  vi.mocked(api.get).mockImplementation(async (path) => {
    if (path === base) return response({ items: [agreement] });
    if (path === `${base}/40`) return response({ ...agreement, decisiones: estado === 'pendiente_admin'
      ? [{ etapa: 'finanzas', decision: 'aprobar', createdAt: '2026-11-02T01:30:00Z', actorId: 2, motivo: null }] : [], documentos: [] });
    if (path === `${base}/40/billing`) return response({ items });
    throw new Error(`GET inesperado: ${path}`);
  });
}

async function openCompany() {
  fireEvent.click(await screen.findByRole('button', { name: /Transporte Valle/ }));
  return screen.findByRole('region', { name: 'Detalle del convenio' });
}

beforeEach(() => {
  vi.resetAllMocks();
  useAuthStore.getState().setUser(finance);
  // November 1 in Santiago, even though the UTC calendar has rolled over.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-02T01:30:00Z'));
});
afterEach(() => vi.useRealTimers());

describe('Convenios de Rent a Car', () => {
  it('registra una empresa en Clientes de convenio y abre su expediente', async () => {
    useAuthStore.getState().setUser({ ...finance, role: 'admin', id: 3 });
    vi.mocked(api.get).mockImplementation(async (path) => {
      if (path === base) return response({ items: [] });
      throw new Error(`GET inesperado: ${path}`);
    });
    vi.mocked(api.post).mockImplementation(async () => {
      mockRead('pendiente_finanzas');
      return response({ ...company, estado: 'pendiente_finanzas' });
    });
    mount(<RentalAgreementsPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo cliente' }));
    fireEvent.change(screen.getByLabelText('Razón social'), { target: { value: company.nombre } });
    fireEvent.change(screen.getByLabelText('RUT'), { target: { value: company.rut } });
    fireEvent.change(screen.getByLabelText('Correo'), { target: { value: 'contacto@example.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cliente' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith(base, {
      nombre: company.nombre, rut: company.rut, email: 'contacto@example.test', telefono: '', direccion: '',
    }));
    const details = await screen.findByRole('region', { name: 'Detalle del convenio' });
    expect(within(details).getByRole('heading', { name: company.nombre })).toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalledWith(`${base}/clients`, expect.anything());
  });

  it('permite a Finanzas decidir sin acceso al módulo Rent a Car', async () => {
    mockRead('pendiente_finanzas');
    vi.mocked(api.post).mockImplementation(async () => {
      mockRead('pendiente_admin');
      return response({});
    });
    mount(<RentalAgreementsPanel />);
    const detail = await openCompany();
    expect(screen.queryByRole('button', { name: 'Nuevo cliente' })).toBeNull();
    expect(within(detail).queryByRole('button', { name: 'Simular fechas' })).toBeNull();
    fireEvent.change(within(detail).getByLabelText(/Nota de aprobación/), { target: { value: ' Revisado ' } });
    fireEvent.click(within(detail).getByRole('button', { name: 'Registrar decisión' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith(`${base}/40/decisions`, {
      etapa: 'finanzas', decision: 'aprobar', motivo: 'Revisado',
    }));
    await within(detail).findByText('Pendiente de Administración');
    expect(within(detail).getByText('01-11-26, 22:30 · Hora de Chile · 24 h')).toHaveAttribute('datetime', '2026-11-02T01:30:00Z');
    expect(within(detail).queryByRole('button', { name: 'Registrar decisión' })).toBeNull();
  });

  it('simula las mensualidades al llegar su fecha, sin emitir facturas ni saltar la entrega', async () => {
    useAuthStore.getState().setUser({ ...finance, role: 'admin', id: 3 });
    mockRead('aprobado', [
      { ...billingPeriod, estado: 'pagado', saldo: 0, pagado: 100000,
        factura: { folio: 'F-19', fecha: '2026-11-01', archivoUrl: '/api/rent-a-car/agreements/40/billing/4/invoice' } },
      { ...billingPeriod, id: 5, desde: '2026-11-01', hasta: '2026-12-01', facturarAt: '2026-12-01' },
      { ...billingPeriod, id: 6, reservationId: 10, facturarAt: '2026-12-01', entregadoAt: null },
      { ...billingPeriod, id: 7, desde: '2026-12-01', hasta: '2027-01-01', facturarAt: '2027-01-01' },
    ]);
    mount(<RentalAgreementsPanel />);
    const detail = await openCompany();
    const open = await within(detail).findByRole('button', { name: 'Simular fechas' });
    await waitFor(() => expect(open).toBeEnabled());
    fireEvent.click(open);
    const dialog = within(screen.getByRole('dialog', { name: 'Simular mensualidades' }));
    const date = dialog.getByLabelText('Fecha simulada (Chile)');
    expect(date).toHaveValue('2026-11-01');
    expect(dialog.queryByText('Vencida · Lista para facturar')).toBeNull();
    expect(dialog.getByText('Pagada')).toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: 'Próximo vencimiento' }));
    expect(date).toHaveValue('2026-12-01');
    expect(dialog.getAllByText('Vencida · Lista para facturar')).toHaveLength(1);
    expect(dialog.getByText('Vencida · Falta confirmar entrega')).toBeInTheDocument();
    expect(dialog.getByText('Todavía no vence')).toBeInTheDocument();
    fireEvent.change(date, { target: { value: '2027-01-01' } });
    expect(dialog.getAllByText('Vencida · Lista para facturar')).toHaveLength(2);
    fireEvent.click(dialog.getByRole('button', { name: 'Cancelar' }));
    expect(within(detail).queryByRole('button', { name: 'Registrar factura' })).toBeNull();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('pide un motivo para el rechazo de Administración', async () => {
    useAuthStore.getState().setUser({ ...finance, role: 'admin', id: 3 });
    mockRead('pendiente_admin');
    vi.mocked(api.post).mockResolvedValue(response({}));
    mount(<RentalAgreementsPanel />);
    const detail = await openCompany();
    fireEvent.change(within(detail).getByLabelText('Decisión'), { target: { value: 'rechazar' } });
    const submit = within(detail).getByRole('button', { name: 'Registrar decisión' });
    expect(submit).toBeDisabled();
    fireEvent.change(within(detail).getByLabelText('Motivo del rechazo'), { target: { value: 'Documentación incompleta' } });
    fireEvent.click(submit);
    await waitFor(() => expect(api.post).toHaveBeenCalledWith(`${base}/40/decisions`, {
      etapa: 'admin', decision: 'rechazar', motivo: 'Documentación incompleta',
    }));
  });

  it('habilita la factura después de la entrega y en la fecha de facturación de Chile', async () => {
    mockRead('aprobado', [
      { ...billingPeriod, id: 1, reservationId: 7, entregadoAt: null },
      { ...billingPeriod, id: 2, reservationId: 8, facturarAt: '2026-11-02' },
      billingPeriod,
    ]);
    vi.mocked(api.post).mockResolvedValue(response({}));
    mount(<RentalAgreementsPanel />);
    const detail = await openCompany();
    const periods = await within(detail).findAllByRole('article');
    expect(within(periods[0]).queryByRole('button', { name: 'Registrar factura' })).toBeNull();
    expect(within(periods[1]).queryByRole('button', { name: 'Registrar factura' })).toBeNull();
    expect(within(detail).queryByRole('button', { name: 'Registrar pago' })).toBeNull();
    const current = within(periods[2]);
    fireEvent.click(current.getByRole('button', { name: 'Registrar factura' }));
    const date = current.getByLabelText('Fecha de factura');
    expect(date).toHaveAttribute('min', '2026-11-01');
    expect(date).toHaveAttribute('max', '2026-11-01');
    fireEvent.change(current.getByLabelText('Folio'), { target: { value: ' F-19 ' } });
    fireEvent.change(date, { target: { value: '2026-11-01' } });
    const file = current.getByLabelText('Factura (PDF, opcional)');
    expect(file).toHaveAttribute('accept', 'application/pdf');
    const submit = current.getByRole('button', { name: 'Guardar factura' });
    fireEvent.change(file, { target: { files: [new File(['foto'], 'factura.png', { type: 'image/png' })] } });
    expect(submit).toBeDisabled();
    fireEvent.change(file, { target: { files: [] } });
    fireEvent.click(submit);
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    const [path, body] = vi.mocked(api.post).mock.calls[0];
    expect(path).toBe(`${base}/40/billing/4/invoice`);
    expect(Object.fromEntries(body as FormData)).toEqual({ folio: 'F-19', fecha: '2026-11-01' });
  });

  it('limita la fecha del pago y reutiliza la solicitud al reintentar el mismo comprobante', async () => {
    mockRead('aprobado', [{
      ...billingPeriod, estado: 'facturado', factura: { folio: 'F-19', fecha: '2026-11-01', archivoUrl: null },
    }]);
    vi.mocked(api.post).mockRejectedValueOnce(new Error('Sin conexión')).mockResolvedValueOnce(response({}));
    mount(<RentalAgreementsPanel />);
    const detail = await openCompany();
    fireEvent.click(await within(detail).findByRole('button', { name: 'Registrar pago' }));
    fireEvent.change(within(detail).getByLabelText('Monto del pago'), { target: { value: '25000' } });
    const date = within(detail).getByLabelText('Fecha de pago');
    expect(date).toHaveAttribute('min', '2026-11-01');
    expect(date).toHaveAttribute('max', '2026-11-01');
    fireEvent.change(within(detail).getByLabelText('Referencia'), { target: { value: 'DEP-75' } });
    const file = new File(['comprobante'], 'pago.png', { type: 'image/png' });
    fireEvent.change(within(detail).getByLabelText(/Comprobante de pago/), { target: { files: [file] } });
    const submit = within(detail).getByRole<HTMLButtonElement>('button', { name: 'Guardar pago' });
    fireEvent.change(date, { target: { value: '2026-10-31' } });
    expect(submit).toBeDisabled();
    fireEvent.change(date, { target: { value: '2026-11-02' } });
    expect(submit).toBeDisabled();
    fireEvent.change(date, { target: { value: '2026-11-01' } });
    expect(submit).toBeEnabled();
    fireEvent.submit(submit.form!);
    await within(detail).findByRole('alert');
    fireEvent.submit(submit.form!);
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    const [first, second] = vi.mocked(api.post).mock.calls;
    expect(first[0]).toBe(`${base}/40/billing/4/payments`);
    const body = first[1] as FormData;
    expect(Object.fromEntries(body)).toMatchObject({
      requestId: expect.any(String), monto: '25000', fecha: '2026-11-01', metodo: 'transferencia', referencia: 'DEP-75', file,
    });
    expect((second[1] as FormData).get('requestId')).toBe(body.get('requestId'));
  });
});
