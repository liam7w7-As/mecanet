import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AxiosError } from 'axios';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { record, response, vehicle } from '../../../components/rentals/__tests__/phase3-fixtures';
import { booking, detail, fillDirectForm, signInDirect } from '../../../components/rentals/__tests__/phase5-fixtures';
import RentalContractDialog from '../../../components/rentals/RentalContractDialog';
import { api } from '../../../lib/api';
import { useToastStore } from '../../../stores/toast.store';
import RentACarPage from '../RentACarPage';

import type { RentalActStage, RentalContractDetail, RentalReservation } from '@unithor/shared';

// The act editor's fields, photos and revision protocol belong to its own tests.
vi.mock('../../../components/rentals/RentalActDialog', () => ({
  default: ({ booking: rental, stage, onClose, onConfirmed }: {
    booking: RentalReservation; stage: RentalActStage; onClose: () => void; onConfirmed?: (rental: RentalReservation) => void;
  }) => <div role="dialog" aria-label={`Acta integrada ${stage}`}>
    <output aria-label="Act booking">{rental.id}</output>
    <button type="button" onClick={onClose}>Cerrar acta hija</button>
    <button type="button" onClick={() => onConfirmed?.(rental)}>Confirmación de prueba</button>
  </div>,
}));
vi.mock('../../../lib/api', () => ({ api: { get: vi.fn(), put: vi.fn(), post: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn() }));

const LocationProbe = () => {
  const location = useLocation();
  return <output aria-label="Rental URL">{location.pathname + location.search}</output>;
};
function mountPage(path = '/rent-a-car/contracts') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={client}>
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <RentACarPage /><LocationProbe />
    </MemoryRouter>
  </QueryClientProvider>);
  return client;
}
function mountContract(nextDetail = detail, tab: 'contrato' | 'documentos' | 'entrega' | 'devolucion' = 'contrato', canEdit = true) {
  vi.mocked(api.get).mockResolvedValue(response(nextDetail));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onClose = vi.fn();
  render(<QueryClientProvider client={client}>
    <RentalContractDialog id={14} tab={tab} canEdit={canEdit} onClose={onClose} />
  </QueryClientProvider>);
  return { client, onClose };
}

beforeEach(() => {
  vi.resetAllMocks(); signInDirect(); useToastStore.getState().clear();
  vi.mocked(api.get).mockImplementation(async (path: string) => response(
    path === '/rent-a-car/configuration' ? record() : path.endsWith('/vehicles') ? [vehicle]
      : path.endsWith('/contract') ? detail : { items: [booking], total: 1, page: 1, pageSize: 20 },
  ));
  vi.mocked(api.post).mockResolvedValue(response(detail));
});

describe('Contrato directo · integración de página', () => {
  it('crea desde Contratos y abre el contrato completo, editable e imprimible sin navegar ni activar el depósito', async () => {
    mountPage();
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo contrato' }));
    await screen.findByRole('dialog', { name: 'Nuevo contrato' }); fillDirectForm();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar como borrador' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Guardar como borrador' }));
    const editor = within(await screen.findByRole('dialog', { name: 'Contrato de arriendo' }));
    expect(editor.getByLabelText('Nombre', { exact: true })).toHaveValue('Cliente directo');
    expect(editor.getByLabelText('Nombre del conductor')).toHaveValue('Cliente directo');
    expect(editor.getByLabelText('Domicilio')).toHaveValue('Domicilio del cliente');
    expect(editor.getByLabelText('Condiciones generales')).toHaveValue('Condiciones de la empresa');
    expect(editor.getByRole('button', { name: 'Guardar como borrador' })).toBeEnabled();
    const print = editor.getByRole('button', { name: 'Guardar e imprimir' });
    expect(print).toBeEnabled();
    expect(print).toHaveAttribute('type', 'submit');
    expect(print).toHaveAttribute('value', 'print');
    expect(editor.queryByRole('link', { name: 'Imprimir PDF' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Rental URL')).toHaveTextContent('/rent-a-car/contracts');
    expect(screen.queryByRole('dialog', { name: 'Nuevo contrato' })).not.toBeInTheDocument();
    const directoryRow = screen.getByRole('button', { name: 'Abrir contrato' }).closest('li')!;
    expect(within(directoryRow).getByText('Borrador', { exact: true, selector: 'span' })).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledTimes(1); expect(api.put).not.toHaveBeenCalled();
    expect(api.post).toHaveBeenCalledWith('/rent-a-car/contracts/direct', { tipo: 'normal', arriendo: expect.objectContaining({ precioDiario: 47000 }) });
    expect(useToastStore.getState().toasts.at(-1)?.message).toBe('Contrato creado');
  });

  it.each(['read', 'create', 'update'] as const)('oculta Nuevo contrato cuando falta %s', (missing) => {
    signInDirect((['read', 'create', 'update'] as const).filter((action) => action !== missing));
    mountPage();
    expect(screen.queryByRole('button', { name: 'Nuevo contrato' })).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it.each(['/rent-a-car', '/rent-a-car/documents', '/rent-a-car/vehicles'])('no ofrece crear contrato fuera de Contratos: %s', (path) => {
    mountPage(path);
    expect(screen.queryByRole('button', { name: 'Nuevo contrato' })).not.toBeInTheDocument();
  });

  it('refresca el hash de tarifa tras un conflicto y conserva el presupuesto editado', async () => {
    let tariffRevision = 'a'.repeat(64);
    vi.mocked(api.get).mockImplementation(async (path: string) => response(
      path === '/rent-a-car/configuration' ? record() : path.endsWith('/vehicles') ? [{ ...vehicle, tariffRevision }]
        : path.endsWith('/contract') ? detail : { items: [booking], total: 1, pageSize: 20 },
    ));
    vi.mocked(api.post).mockImplementationOnce(async () => {
      tariffRevision = 'b'.repeat(64);
      throw new AxiosError('Conflicto', '409', undefined, undefined, {
        ...response({ error: { code: 'RENTAL_TARIFF_CHANGED', message: 'Cambió la tarifa' } }), status: 409,
      });
    });
    mountPage(); fireEvent.click(screen.getByRole('button', { name: 'Nuevo contrato' }));
    await screen.findByRole('dialog', { name: 'Nuevo contrato' }); fillDirectForm();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar como borrador' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Guardar como borrador' }));
    await screen.findByText('Cambió la tarifa');
    expect(screen.getByLabelText('Precio por 24 horas')).toHaveValue('47.000');
    expect(screen.getByLabelText('Nombre completo')).toHaveValue('Cliente directo');
    fireEvent.click(screen.getByRole('button', { name: 'Actualizar tarifa y presupuesto' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar como borrador' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Guardar como borrador' }));
    await screen.findByRole('dialog', { name: 'Contrato de arriendo' });
    expect(api.post).toHaveBeenLastCalledWith('/rent-a-car/contracts/direct', { tipo: 'normal', arriendo: expect.objectContaining({ tariffRevision, precioDiario: 47000 }) });
    expect(api.post).toHaveBeenCalledTimes(2);
  });

  it.each([false, true])('directorio conserva apertura y muestra impresión solo con export=%s', async (canExport) => {
    signInDirect(canExport ? ['read', 'export'] : ['read', 'update']);
    mountPage();
    expect(await screen.findByRole('button', { name: 'Abrir contrato' })).toBeInTheDocument();
    if (canExport) expect(screen.getByRole('link', { name: 'Imprimir contrato de RAC-26-14' })).toBeInTheDocument();
    else expect(screen.queryByRole('link', { name: 'Imprimir contrato de RAC-26-14' })).not.toBeInTheDocument();
  });

  it.each([
    { action: 'Registrar entrega', stage: 'entrega', rental: { ...booking, estado: 'activo', depositoConfirmadoAt: booking.retiroAt } },
    { action: 'Registrar devolución', stage: 'devolucion', rental: { ...booking, estado: 'activo', entregadoAt: booking.retiroAt } },
    { action: 'Ver devolución de', stage: 'devolucion', rental: { ...booking, estado: 'devuelto', entregadoAt: booking.retiroAt, devueltoAt: booking.devolucionAt } },
  ] as const)('dirige $action al acta $stage sin ejecutar la acción anterior', async ({ action, stage, rental }) => {
    vi.mocked(api.get).mockResolvedValue(response({ items: [rental], total: 1, page: 1, pageSize: 20 }));
    if (rental.estado === 'devuelto') signInDirect(['read']);
    mountPage('/rent-a-car');
    fireEvent.click(await screen.findByRole('button', { name: new RegExp(`${action}.*RAC-26-14`) }));
    expect(screen.getByRole('dialog', { name: `Acta integrada ${stage}` })).toBeInTheDocument();
    expect(screen.getByLabelText('Act booking')).toHaveTextContent('14');
    expect(screen.queryByRole('button', { name: 'Confirmar devolución' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirmar' })).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('mantiene Informar depósito y Cancelar en el diálogo existente', async () => {
    mountPage('/rent-a-car');
    fireEvent.click(await screen.findByRole('button', { name: /Informar depósito · RAC-26-14/ }));
    expect(screen.getByRole('dialog', { name: 'Informar depósito' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enviar a Finanzas' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    fireEvent.click(screen.getByRole('button', { name: /Cancelar reserva · RAC-26-14/ }));
    expect(screen.getByRole('dialog', { name: 'Cancelar reserva' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmar' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Act booking')).not.toBeInTheDocument(); expect(api.post).not.toHaveBeenCalled();
  });
});

describe('Contrato · pestañas y actas hijas', () => {
  it('conserva campos y archivo privado ante error, cambios de pestaña, acta hija y refetch', async () => {
    const current: RentalContractDetail = { ...detail, reserva: { ...booking, estado: 'activo' } };
    const { onClose } = mountContract(current);
    await screen.findByLabelText('Domicilio');
    fireEvent.change(screen.getByLabelText('Domicilio'), { target: { value: 'Domicilio sin guardar' } });
    fireEvent.click(screen.getByRole('button', { name: 'Documentos' }));
    const file = new File(['identidad privada'], 'ci-privada.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText('Archivo · Cédula de identidad · Frente'), { target: { files: [file] } });
    vi.mocked(api.put).mockRejectedValueOnce(new Error('offline'));
    fireEvent.click(screen.getByRole('button', { name: 'Adjuntar' }));
    await screen.findByText('No se pudo adjuntar. Puedes reintentar con el mismo archivo.');
    fireEvent.click(screen.getByRole('button', { name: 'Entrega' }));
    fireEvent.click(screen.getByRole('button', { name: 'Preparar acta de entrega' }));
    const child = screen.getByRole('dialog', { name: 'Acta integrada entrega' });
    expect(child.closest('form')).toBeNull();
    const parent = screen.getByRole('dialog', { name: 'Acta de entrega' });
    expect(within(parent).getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    vi.mocked(api.get).mockResolvedValue(response({ ...current, revision: 2, campos: { ...detail.campos, domicilio: 'Cambio remoto' } }));
    await act(async () => { fireEvent.click(within(child).getByRole('button', { name: 'Confirmación de prueba' })); });
    expect(child).toBeInTheDocument(); expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(within(child).getByRole('button', { name: 'Cerrar acta hija' }));
    fireEvent.click(screen.getByRole('button', { name: 'Devolución' }));
    fireEvent.click(screen.getByRole('button', { name: 'Contrato' }));
    expect(screen.getByLabelText('Domicilio')).toHaveValue('Domicilio sin guardar');
    fireEvent.click(screen.getByRole('button', { name: 'Documentos' }));
    expect(screen.getByText('ci-privada.pdf')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Adjuntar' })).toBeEnabled();
    expect(api.put).toHaveBeenCalledTimes(1); expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByRole('alertdialog', { name: 'Descartar edición' })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each(['entrega', 'devolucion'] as const)('acepta apertura inicial en %s y permite volver al contrato', async (tab) => {
    mountContract({ ...detail, reserva: { ...booking, estado: 'devuelto', entregadoAt: booking.retiroAt, devueltoAt: booking.devolucionAt } }, tab, false);
    await screen.findByRole('button', { name: `Ver acta de ${tab === 'entrega' ? 'entrega' : 'devolución'}` });
    fireEvent.click(screen.getByRole('button', { name: 'Contrato' }));
    expect(screen.getByLabelText('Nombre', { exact: true })).toHaveValue('Cliente directo');
    expect(screen.getByLabelText('Nombre', { exact: true })).toBeDisabled();
  });

  it.each([false, true])('PDFs de actas y contrato respetan export=%s y conserva lectura del formulario', async (canExport) => {
    signInDirect(canExport ? ['read', 'export'] : ['read']);
    mountContract({ ...detail, reserva: { ...booking, estado: 'devuelto', entregadoAt: booking.retiroAt, devueltoAt: booking.devolucionAt } }, 'documentos', false);
    vi.mocked(api.get).mockImplementation(async (path: string) => response(path.includes('/acts/') ? { estado: 'confirmada' }
      : { ...detail, reserva: { ...booking, estado: 'devuelto', entregadoAt: booking.retiroAt, devueltoAt: booking.devolucionAt } }));
    await screen.findByRole('button', { name: 'Contrato' });
    if (canExport) {
      expect(screen.getByRole('link', { name: 'Ver contrato PDF' })).toBeInTheDocument();
      expect(await screen.findByRole('link', { name: 'Acta de entrega PDF' })).toHaveAttribute('href', '/api/rent-a-car/reservations/14/acts/entrega/pdf');
      expect(await screen.findByRole('link', { name: 'Acta de devolución PDF' })).toHaveAttribute('href', '/api/rent-a-car/reservations/14/acts/devolucion/pdf');
    } else {
      expect(screen.queryByRole('link', { name: /Acta de.*PDF/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Ver contrato PDF' })).not.toBeInTheDocument();
    }
    expect(screen.queryByText('Identificación del arrendatario')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Archivo · Cédula de identidad · Frente')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Contrato' }));
    expect(screen.getByLabelText('Nombre')).toHaveValue('Cliente directo');
    if (canExport) expect(screen.getByRole('link', { name: 'Imprimir PDF' })).toBeInTheDocument();
    else expect(screen.queryByRole('link', { name: 'Imprimir PDF' })).not.toBeInTheDocument();
  });

  it('permite preparar la entrega desde borrador sin ofrecer PDF de un acta pendiente', async () => {
    mountContract(detail, 'entrega');
    expect(await screen.findByText('Pendiente de confirmación')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Acta de.*PDF/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Preparar acta de entrega' })).toBeEnabled();
    expect(api.post).not.toHaveBeenCalled(); expect(api.put).not.toHaveBeenCalled();
  });

  it('comprueba el estado del acta incluso si la reserva histórica tiene fecha de entrega', async () => {
    mountContract({ ...detail, reserva: { ...booking, estado: 'activo', entregadoAt: booking.retiroAt } }, 'documentos');
    vi.mocked(api.get).mockImplementation(async (path: string) => response(path.includes('/acts/') ? { estado: 'pendiente' }
      : { ...detail, reserva: { ...booking, estado: 'activo', entregadoAt: booking.retiroAt } }));
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/rent-a-car/reservations/14/acts/entrega', expect.objectContaining({ signal: expect.any(AbortSignal) })));
    expect(screen.queryByRole('link', { name: 'Acta de entrega PDF' })).not.toBeInTheDocument();
  });

  it.each([false, true])('documentos privados requieren update=%s y los generales conservan lectura', async (canEdit) => {
    signInDirect(canEdit ? ['read', 'update'] : ['read']);
    mountContract({ ...detail, documentos: [
      { tipo: 'ci_frente', mimeType: 'application/pdf', revision: 1, sizeBytes: 100, updatedAt: booking.createdAt },
      { tipo: 'manual', mimeType: 'application/pdf', revision: 1, sizeBytes: 100, updatedAt: booking.createdAt },
    ] }, 'documentos', canEdit);
    expect(await screen.findByRole('link', { name: 'Ver Manual' })).toBeInTheDocument();
    if (canEdit) expect(screen.getByRole('link', { name: 'Ver Cédula de identidad · Frente' })).toBeInTheDocument();
    else expect(screen.queryByRole('link', { name: 'Ver Cédula de identidad · Frente' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Ver contrato PDF' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Contrato' }));
    fireEvent.change(screen.getByLabelText('Domicilio'), { target: { value: 'Cambio local' } });
    expect(screen.queryByRole('button', { name: 'Guardar e imprimir' })).not.toBeInTheDocument();
    if (canEdit) expect(screen.getByRole('button', { name: 'Guardar como borrador' })).toBeEnabled();
    else expect(screen.queryByRole('button', { name: 'Guardar como borrador' })).not.toBeInTheDocument();
  });
});
