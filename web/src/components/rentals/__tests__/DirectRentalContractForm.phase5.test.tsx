import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { AxiosError } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { mount, record, response, vehicle } from './phase3-fixtures';
import { detail, fillDirectForm, signInDirect } from './phase5-fixtures';
import { api } from '../../../lib/api';
import { useToastStore } from '../../../stores/toast.store';
import DirectRentalContractForm from '../DirectRentalContractForm';
import ReservationForm from '../ReservationForm';

import type { CreateDirectRentalContract } from '@unithor/shared';
import type { AxiosResponse } from 'axios';

vi.mock('../../../lib/api', () => ({ api: { get: vi.fn(), put: vi.fn(), post: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn() }));

describe('Contrato directo · formulario', () => {
  beforeEach(() => {
    vi.resetAllMocks(); signInDirect(); useToastStore.getState().clear();
    vi.mocked(api.get).mockResolvedValue(response(record()));
    vi.mocked(api.post).mockResolvedValue(response(detail));
  });

  it('envía un único POST atómico, omite campos y conserva precio, revisión, tarifa, extras y contacto', async () => {
    const onCreated = vi.fn(); const onClose = vi.fn();
    mount(<DirectRentalContractForm vehicles={[{ ...vehicle, tariffRevision: 'a'.repeat(64) }]} onClose={onClose} onCreated={onCreated} />);
    expect(screen.getByLabelText('Tipo de contrato')).toHaveValue('normal');
    expect(screen.getByRole('option', { name: 'Convenio' })).toBeEnabled();
    fillDirectForm();
    fireEvent.click(await screen.findByRole('checkbox', { name: /Silla infantil/ }));
    fireEvent.change(screen.getByLabelText('Cantidad de Silla infantil'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Lugar de devolución configurado'), { target: { value: 'aeropuerto' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar como borrador' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(detail));
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post).toHaveBeenCalledWith('/rent-a-car/contracts/direct', { tipo: 'normal', arriendo: expect.objectContaining({
      requestId: expect.stringMatching(/^[0-9a-f-]{36}$/), fleetVehicleId: 8, clientId: null,
      nombre: 'Cliente directo', email: 'directo@example.com', rut: 'Documento 123', telefono: '12345678',
      precioDiario: 47000, configurationRevision: 7, tariffRevision: 'a'.repeat(64),
      extras: [{ conceptoId: 'concepto-silla', cantidad: 2 }], cargos: ['devolucion'], lugarDevolucionId: 'aeropuerto',
    }) });
    expect(api.put).not.toHaveBeenCalled(); expect(onClose).not.toHaveBeenCalled();
    expect(useToastStore.getState().toasts.map(({ message }) => message)).toEqual(['Contrato creado']);
  });

  it('busca solo clientes de convenio aprobados y envía el vínculo exclusivo', async () => {
    vi.mocked(api.get).mockImplementation(async (path) => path === '/rent-a-car/agreements/clients'
      ? response({ items: [{ clientId: 40, nombre: 'Empresa QA', rut: '765216537', email: 'empresa@example.test' }] })
      : response(record()));
    mount(<DirectRentalContractForm vehicles={[vehicle]} onClose={vi.fn()} onCreated={vi.fn()} />);
    fillDirectForm();
    fireEvent.change(screen.getByLabelText('Tipo de contrato'), { target: { value: 'convenio' } });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar cliente por nombre o RUT' }), { target: { value: 'Empresa' } });
    fireEvent.click(await screen.findByRole('button', { name: /Empresa QA/ }));
    fireEvent.change(screen.getByLabelText('Mensualidad pactada'), { target: { value: '295000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar como borrador' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/rent-a-car/contracts/direct', {
      tipo: 'convenio', agreementClientId: 40, tarifaMensual: 295000,
      arriendo: expect.objectContaining({ clientId: null, nombre: 'Empresa QA', email: 'empresa@example.test' }),
    }));
    expect(api.get).not.toHaveBeenCalledWith('/rent-a-car/clients', expect.anything());
  });

  it.each([409, 0])('conserva todos los campos tras error %s y reintenta con el mismo UUID', async (status) => {
    const onClose = vi.fn(); const onCreated = vi.fn();
    vi.mocked(api.post).mockRejectedValueOnce(status ? new AxiosError('Conflicto', '409', undefined, undefined,
      { ...response({ error: { message: 'Vehículo ocupado' } }), status }) : new Error('offline'));
    mount(<DirectRentalContractForm vehicles={[vehicle]} onClose={onClose} onCreated={onCreated} />);
    fillDirectForm();
    fireEvent.click(await screen.findByRole('checkbox', { name: /Silla infantil/ }));
    const submit = screen.getByRole('button', { name: 'Guardar como borrador' }); fireEvent.click(submit);
    await screen.findByRole('alert');
    expect(screen.getByLabelText('Nombre completo')).toHaveValue('Cliente directo');
    expect(screen.getByLabelText('RUT / documento')).toHaveValue('Documento 123');
    expect(screen.getByLabelText('Correo')).toHaveValue('directo@example.com');
    expect(screen.getByLabelText('Teléfono')).toHaveValue('12345678');
    expect(screen.getByLabelText('Precio por 24 horas')).toHaveValue('47.000');
    expect(screen.getByLabelText('Fecha y hora de retiro')).toHaveValue('2026-12-10T09:00');
    expect(screen.getByLabelText('Fecha y hora de devolución')).toHaveValue('2026-12-12T09:00');
    expect(screen.getByRole('checkbox', { name: /Silla infantil/ })).toBeChecked();
    expect(onClose).not.toHaveBeenCalled(); expect(onCreated).not.toHaveBeenCalled();
    const first = vi.mocked(api.post).mock.calls[0][1] as CreateDirectRentalContract;
    fireEvent.click(submit);
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(detail));
    expect(vi.mocked(api.post).mock.calls[1][1]).toEqual(first);
    expect(api.put).not.toHaveBeenCalled();
  });

  it('actualiza configuración tras 409 sin perder el precio ni duplicar la solicitud', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(new AxiosError('Conflicto', '409', undefined, undefined, {
      ...response({ error: { code: 'RENTAL_CONFIGURATION_CHANGED', message: 'Cambió la configuración' } }), status: 409,
    }));
    mount(<DirectRentalContractForm vehicles={[vehicle]} onClose={vi.fn()} onCreated={vi.fn()} />);
    fillDirectForm(); await screen.findByRole('checkbox', { name: /Silla infantil/ });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar como borrador' }));
    const refresh = await screen.findByRole('button', { name: 'Actualizar servicios y total' });
    expect(screen.getByRole('button', { name: 'Guardar como borrador' })).toBeDisabled();
    vi.mocked(api.get).mockResolvedValue(response({ ...record(), revision: 8 }));
    fireEvent.click(refresh);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar como borrador' })).toBeEnabled());
    expect(screen.getByLabelText('Precio por 24 horas')).toHaveValue('47.000');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar como borrador' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    expect(api.post).toHaveBeenLastCalledWith('/rent-a-car/contracts/direct', { tipo: 'normal', arriendo: expect.objectContaining({ configurationRevision: 8, precioDiario: 47000 }) });
  });

  it('bloquea cierre y envíos simultáneos mientras crea; pide descartar tras un fallo', async () => {
    let reject!: (reason: Error) => void;
    vi.mocked(api.post).mockImplementation(() => new Promise<AxiosResponse>((_resolve, fail) => { reject = fail; }));
    const onClose = vi.fn();
    mount(<DirectRentalContractForm vehicles={[vehicle]} onClose={onClose} onCreated={vi.fn()} />);
    fillDirectForm(); await screen.findByRole('checkbox', { name: /Silla infantil/ });
    const submit = screen.getByRole('button', { name: 'Guardar como borrador' }); const form = submit.closest('form')!;
    fireEvent.submit(form); fireEvent.submit(form);
    await waitFor(() => expect(submit).toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(api.post).toHaveBeenCalledTimes(1); expect(onClose).not.toHaveBeenCalled();
    await act(async () => { reject(new Error('offline')); });
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByRole('alertdialog', { name: 'Descartar edición' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' }));
    expect(screen.getByLabelText('Nombre completo')).toHaveValue('Cliente directo');
  });

  it.each(['read', 'create', 'update'] as const)('requiere permiso %s además de los otros dos', (missing) => {
    signInDirect((['read', 'create', 'update'] as const).filter((action) => action !== missing));
    mount(<DirectRentalContractForm vehicles={[vehicle]} onClose={vi.fn()} onCreated={vi.fn()} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); expect(api.post).not.toHaveBeenCalled();
  });

  it('mantiene la solicitud de reserva predeterminada incluso con hash de tarifa en el vehículo', async () => {
    const onClose = vi.fn();
    mount(<ReservationForm vehicles={[{ ...vehicle, tariffRevision: 'a'.repeat(64) }]} onClose={onClose} />);
    fillDirectForm();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar reserva' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Guardar reserva' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(api.post).toHaveBeenCalledWith('/rent-a-car/reservations', expect.objectContaining({ precioDiario: 47000, configurationRevision: 7 }));
    expect(vi.mocked(api.post).mock.calls[0][1]).not.toHaveProperty('tariffRevision');
    expect(vi.mocked(api.post).mock.calls[0][1]).not.toHaveProperty('arriendo');
    expect(useToastStore.getState().toasts.at(-1)?.message).toBe('Reserva guardada. Pendiente de depósito.');
  });
});
