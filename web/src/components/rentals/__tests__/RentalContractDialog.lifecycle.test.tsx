import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { DEFAULT_RENTAL_CONTRACT_CONDITIONS } from '@unithor/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { mount, record, response, vehicle } from './phase3-fixtures';
import { detail, signInDirect } from './phase5-fixtures';
import { rentalContractKey } from '../../../hooks/useRentalContracts';
import { api } from '../../../lib/api';
import { useAuthStore } from '../../../stores/auth.store';
import RentalContractDialog from '../RentalContractDialog';

import type { RentalContractDetail, RentalContractWrite } from '@unithor/shared';
import type { AxiosResponse } from 'axios';

vi.mock('../../../lib/api', () => ({ api: { get: vi.fn(), put: vi.fn(), post: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn() }));
vi.mock('../RentalSignaturePad', () => ({ RentalSignaturePad: ({ value, onChange, disabled, label }: { value: string; onChange: (value: string) => void; disabled: boolean; label: string }) =>
  <input aria-label={label} disabled={disabled} value={value} onChange={(event) => onChange(event.target.value)} /> }));
vi.mock('../RentalActDialog', () => ({ default: ({ readonly }: { readonly: boolean }) => <div role="dialog" aria-label="Acta hija">{readonly ? 'Solo lectura' : 'Preparación'}</div> }));
vi.mock('../RentalCardCapture', () => ({ default: ({ onPick, disabled }: { onPick: (file: File) => void; disabled: boolean }) =>
  <button type="button" disabled={disabled} onClick={() => onPick(new File(['masked'], 'tarjeta-enmascarada.jpg', { type: 'image/jpeg' }))}>Preparar tarjeta de prueba</button> }));

const signature = 'data:image/png;base64,' + 'A'.repeat(120);
let server: RentalContractDetail;
const draft = (): RentalContractDetail => ({ ...detail, estado: 'borrador', tipo: 'normal',
  reserva: { ...detail.reserva, detalle: { ...detail.reserva.detalle, categoriaRentacar: 'sedan', categoriaRentacarNombre: 'SEDAN' } },
  garantia: { estado: 'pendiente', retenidaAt: null, liberadaAt: null, monto: 400000,
    voucher: { estado: 'coincide', montoLeido: 400000, revisionDocumento: 1 } },
  documentos: [{ tipo: 'garantia_voucher', revision: 1, updatedAt: detail.updatedAt!, mimeType: 'image/jpeg', sizeBytes: 100 }],
  campos: { ...detail.campos, condiciones: DEFAULT_RENTAL_CONTRACT_CONDITIONS, montoGarantia: 400000,
    garantiaTarifaId: 'seguro-a', garantiaCategoriaId: 'sedan', garantiaNombre: 'Seguro A',
    titularTarjeta: 'Cliente directo', marcaTarjeta: 'Visa', bancoTarjeta: 'Banco', ultimosCuatro: '1234', autorizacion: '' },
  balance: { total: 110000, pagado: 0, saldo: 110000, depositoAplicado: 0, pagos: [], cargos: [] },
});
beforeEach(() => {
  vi.resetAllMocks(); signInDirect(); server = draft();
  vi.mocked(api.get).mockImplementation(async (url) => response(url.endsWith('/configuration') ? record() : url.endsWith('/vehicles') ? [vehicle]
    : url.endsWith('/identity/scanner') ? { configured: false, maxFileSizeMb: 8 } : url.endsWith('/resources') ? { items: [] } : server));
});
const open = () => mount(<RentalContractDialog id={14} tab="contrato" canEdit onClose={vi.fn()} />);

describe('Ciclo del contrato en la UI', () => {
  it('conserva ambos horarios de un borrador guardado desde una reserva', async () => {
    server.reserva.detalle = { ...server.reserva.detalle, origen: 'reserva' };
    server.reserva.retiroAt = '2026-12-15T12:30:00Z';
    server.reserva.devolucionAt = '2026-12-16T14:45:00Z';
    open();
    expect(await screen.findByLabelText('Fecha y hora de retiro')).toHaveValue('2026-12-15T09:30');
    expect(screen.getByLabelText('Fecha y hora de devolución')).toHaveValue('2026-12-16T11:45');
  });

  it('desplaza solo el primer contrato 30 minutos, cruza medianoche y permite ajustar la hora', async () => {
    server.revision = 0;
    server.reserva.detalle = { ...server.reserva.detalle, origen: 'reserva' };
    server.reserva.retiroAt = '2026-12-15T12:00:00Z';
    server.reserva.devolucionAt = '2026-12-17T02:45:00Z';
    open();
    expect(await screen.findByLabelText('Fecha y hora de retiro')).toHaveValue('2026-12-15T09:30');
    expect(screen.getByLabelText('Fecha y hora de devolución')).toHaveValue('2026-12-17T00:15');
    fireEvent.change(screen.getByLabelText('Minutos de retiro'), { target: { value: '45' } });
    fireEvent.click(screen.getByRole('button', { name: 'Documentos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Contrato' }));
    expect(screen.getByLabelText('Fecha y hora de retiro')).toHaveValue('2026-12-15T09:45');
    expect(api.put).not.toHaveBeenCalled();
  });

  it('envía el cargo actualizado de devolución fuera de horario al guardar, sin reutilizar el importe anterior', async () => {
    const config = record();
    config.configuration.horario = { dias: { martes: { desde: '09:00', hasta: '18:00' }, miercoles: { desde: '09:00', hasta: '18:00' } }, feriados: [] };
    config.configuration.lugares[0].devolucionFueraHorario = 15000;
    server = { ...draft(), reserva: { ...draft().reserva, retiroAt: '2026-12-15T13:15:00.000Z', devolucionAt: '2026-12-16T13:15:00.000Z',
      detalle: { ...draft().reserva.detalle, precioDiario: 50000, dias: 1, total: 50000, cargos: {}, horarioRetiro: 'normal', horarioDevolucion: 'normal' } } };
    vi.mocked(api.get).mockImplementation(async (url) => response(url.endsWith('/configuration') ? config : url.endsWith('/vehicles') ? [vehicle]
      : url.endsWith('/identity/scanner') ? { configured: false, maxFileSizeMb: 8 } : url.endsWith('/resources') ? { items: [] } : server));
    vi.mocked(api.put).mockRejectedValue(new Error('offline'));
    open();
    fireEvent.change(await screen.findByLabelText('Fecha y hora de devolución'), { target: { value: '2026-12-16T21:15' } });
    expect(screen.getByText('Total del arriendo · $136.850')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar como borrador' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.put).mock.calls[0][1]).toMatchObject({
      arriendo: { lugarRetiroId: 'central', lugarDevolucionId: 'central', horarioDevolucion: 'fueraHorario',
        devolucionAt: '2026-12-17T00:15:00.000Z', cargos: ['devolucion'] },
      precios: { lineas: [{ id: 'devolucion', precioUnitario: 15000, incluido: false }] },
    });
    expect(screen.getByLabelText('Fecha y hora de devolución')).toHaveValue('2026-12-16T21:15');
  });
  it('usa únicamente el monto configurado por categoría y actualiza el borrador al cambiar el tarifario', async () => {
    server = { ...draft(), campos: { ...draft().campos, montoGarantia: null },
      reserva: { ...server.reserva, detalle: { ...server.reserva.detalle, categoriaRentacar: 'sedan', categoriaRentacarNombre: 'SEDAN' } } };
    const { client } = open();
    await waitFor(() => expect(screen.getByLabelText('Garantía por categoría')).toHaveDisplayValue('Seguro A · $400.000'));
    expect(screen.getByLabelText('Garantía por categoría')).toHaveValue('seguro-a');
    expect(screen.queryByLabelText('Monto de la garantía')).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Personalizada/ })).not.toBeInTheDocument();
    const next = record(); next.configuration.garantias![0].montosPorCategoria.sedan = 900000;
    act(() => client.setQueryData(['rent-a-car', 'configuration'], next));
    await waitFor(() => expect(screen.getByLabelText('Garantía por categoría')).toHaveDisplayValue('Seguro A · $900.000'));
    expect(screen.getByRole('checkbox', { name: 'Marcar garantía retenida' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Firma' }));
    expect(screen.getByLabelText('Nombre de quien firma')).toHaveValue(server.campos.nombre);
    expect(screen.getByLabelText('Nombre de quien firma')).toHaveAttribute('readonly');
  });

  it('actualiza el monto al cambiar el vehículo a otra categoría', async () => {
    server = { ...draft(), campos: { ...draft().campos, montoGarantia: null },
      reserva: { ...server.reserva, detalle: { ...server.reserva.detalle, categoriaRentacar: 'sedan' } } };
    vi.mocked(api.get).mockImplementation(async (url) => response(url.endsWith('/configuration') ? record() : url.endsWith('/vehicles')
      ? [{ ...vehicle, id: server.reserva.fleetVehicleId, categoriaRentacar: 'sedan' }, { ...vehicle, id: 99, categoriaRentacar: 'suv-l' }]
      : url.endsWith('/identity/scanner') ? { configured: false, maxFileSizeMb: 8 } : url.endsWith('/resources') ? { items: [] } : server));
    open();
    await waitFor(() => expect(screen.getByLabelText('Garantía por categoría')).toHaveDisplayValue('Seguro A · $400.000'));
    fireEvent.change(screen.getByLabelText('Vehículo'), { target: { value: '99' } });
    expect(screen.getByLabelText('Garantía por categoría')).toHaveDisplayValue('Seguro A · $1.200.000');
    expect(screen.getByLabelText('Garantía por categoría')).toHaveValue('seguro-a');
  });

  it('no aplica el nuevo tarifario sobre una garantía ya retenida', async () => {
    server = { ...draft(), garantia: { ...draft().garantia!, estado: 'retenida' },
      campos: { ...draft().campos, montoGarantia: 100000 },
      reserva: { ...server.reserva, detalle: { ...server.reserva.detalle, categoriaRentacar: 'sedan' } } };
    open();
    expect(await screen.findByLabelText('Garantía por categoría')).toHaveDisplayValue('Seguro A · $100.000');
    expect(screen.getByLabelText('Garantía por categoría')).toBeDisabled();
    expect(screen.queryByLabelText('Monto de la garantía')).not.toBeInTheDocument();
  });

  it('lee al confirmar el voucher y solo reemplaza los datos elegidos, sin cambiar monto ni retención', async () => {
    server = { ...draft(), campos: { ...draft().campos, nombreDocumentoIdentidad: 'Cliente directo' } };
    vi.mocked(api.post).mockResolvedValue(response({
      documento: 'voucher', titularTarjeta: 'Otra persona', marcaTarjeta: 'Visa',
      bancoTarjeta: 'Banco', ultimosCuatro: '2345', montoGarantia: 150000,
    }));
    open();
    const voucher = await screen.findByLabelText('Archivo · Voucher de garantía');
    const file = new File(['voucher'], 'voucher.jpg', { type: 'image/jpeg' });
    fireEvent.change(voucher, { target: { files: [file] } });
    const read = screen.getByRole('button', { name: 'Leer voucher con IA' });
    expect(read).toBeDisabled();
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('checkbox', { name: /Confirmo que el voucher/ }));
    await screen.findByText('El titular leído no coincide con el del documento de identidad.');
    expect(screen.getByText(/Voucher leído:.*150.000.*difiere.*400.000/)).toHaveAttribute('role', 'alert');
    expect(screen.getByText(/La lectura difiere/)).toHaveTextContent('Titular, Últimos cuatro dígitos');
    expect(screen.getByLabelText('Garantía por categoría')).toHaveDisplayValue('Seguro A · $400.000');
    expect(screen.getByLabelText('Titular de la tarjeta')).toHaveValue('Cliente directo');
    expect(screen.getByLabelText('Últimos cuatro dígitos de la tarjeta')).toHaveValue('1234');
    expect(api.post).toHaveBeenCalledOnce();
    const [url, payload] = vi.mocked(api.post).mock.calls[0];
    expect(url).toBe('/rent-a-car/reservations/14/guarantee/scan');
    expect((payload as FormData).get('masked')).toBe('1');
    expect((payload as FormData).get('file')).toBe(file);
    expect((payload as FormData).get('tipo')).toBe('voucher');
    const apply = screen.getByRole('button', { name: 'Aplicar datos revisados' });
    const replace = screen.getByRole('checkbox', { name: 'Reemplazar Últimos cuatro dígitos' });
    expect(apply).toBeDisabled(); expect(replace).not.toBeChecked();
    fireEvent.click(replace);
    fireEvent.change(screen.getByLabelText('Últimos cuatro dígitos de la tarjeta'), { target: { value: '3456' } });
    expect(apply).toBeDisabled(); expect(replace).not.toBeChecked();
    expect(screen.getByLabelText('Número de tarjeta')).toHaveValue('•••• •••• •••• 3456');
    fireEvent.click(replace);
    fireEvent.click(apply);
    expect(screen.getByLabelText('Titular de la tarjeta')).toHaveValue('Cliente directo');
    expect(screen.getByLabelText('Garantía por categoría')).toHaveDisplayValue('Seguro A · $400.000');
    expect(screen.getByLabelText('Últimos cuatro dígitos de la tarjeta')).toHaveValue('2345');
    expect(screen.getByLabelText('Número de tarjeta')).toHaveValue('•••• •••• •••• 2345');
    expect(screen.getByLabelText('Número de tarjeta')).toHaveAttribute('readonly');
    expect(screen.getByRole('checkbox', { name: 'Marcar garantía retenida' })).toBeDisabled();
    expect(api.post).toHaveBeenCalledOnce(); expect(api.put).not.toHaveBeenCalled();
  });

  it('desde Documentos lee la tarjeta preparada una vez y espera confirmación para el voucher', async () => {
    server = { ...draft(), documentos: [], campos: { ...draft().campos, nombreDocumentoIdentidad: 'Cliente directo',
      marcaTarjeta: '', ultimosCuatro: '' } };
    vi.mocked(api.post).mockResolvedValueOnce(response({
      documento: 'tarjeta_enmascarada', titularTarjeta: 'Cliente directo', marcaTarjeta: 'Visa',
      bancoTarjeta: 'Otro banco', ultimosCuatro: '5678', montoGarantia: null,
    })).mockResolvedValueOnce(response({
      documento: 'voucher', titularTarjeta: null, marcaTarjeta: null, bancoTarjeta: null, ultimosCuatro: '5678', montoGarantia: 400000,
    }));
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Documentos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Preparar tarjeta de prueba' }));
    await waitFor(() => expect(screen.getByLabelText('Últimos cuatro dígitos de la tarjeta')).toHaveValue('5678'));
    expect(screen.getByLabelText('Marca de la tarjeta')).toHaveValue('Visa');
    expect(screen.getByLabelText('Banco de la tarjeta')).toHaveValue('Banco');
    expect(screen.getByText(/La lectura difiere/)).toHaveTextContent('Banco');
    const body = vi.mocked(api.post).mock.calls[0][1] as FormData;
    expect(body.get('tipo')).toBe('tarjeta_enmascarada');
    expect(body.get('masked')).toBe('1');
    expect((body.get('file') as File).name).toBe('tarjeta-enmascarada.jpg');
    fireEvent.click(screen.getByRole('button', { name: 'Documentos' }));
    const voucher = new File(['voucher'], 'voucher.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByLabelText('Archivo · Voucher de garantía'), { target: { files: [voucher] } });
    const confirm = await screen.findByRole('checkbox', { name: /Confirmo que el voucher/ });
    expect(confirm).not.toBeChecked(); expect(api.post).toHaveBeenCalledOnce();
    fireEvent.click(confirm);
    await screen.findByText(/Voucher leído:.*coincide/);
    expect(api.post).toHaveBeenCalledTimes(2);
    expect((vi.mocked(api.post).mock.calls[1][1] as FormData).get('file')).toBe(voucher);
    expect(screen.getByRole('checkbox', { name: 'Marcar garantía retenida' })).toBeDisabled();
    expect(api.put).not.toHaveBeenCalled();
  });

  it.each(['pendiente', 'diferente', 'ilegible'] as const)('bloquea retener con voucher %s aunque los datos de tarjeta estén completos', async (estado) => {
    server = { ...draft(), garantia: { ...draft().garantia!, voucher: { estado, montoLeido: estado === 'diferente' ? 1000 : null, revisionDocumento: 1 } } };
    open();
    expect(await screen.findByRole('checkbox', { name: 'Marcar garantía retenida' })).toBeDisabled();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('no usa la verificación de una versión anterior al reemplazar el voucher', async () => {
    server = { ...draft(), documentos: [{ ...draft().documentos[0], revision: 2 }] };
    open();
    expect(await screen.findByRole('checkbox', { name: 'Marcar garantía retenida' })).toBeDisabled();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('guardar datos de tarjeta no retiene garantía; retener y firmar fusionan respuestas parciales con revisión vigente', async () => {
    vi.mocked(api.put).mockImplementation(async (_url, raw) => {
      const input = raw as RentalContractWrite;
      server = { ...server, campos: input.campos, revision: input.revision + 1 };
      return response({ campos: server.campos, revision: server.revision, updatedAt: server.updatedAt });
    });
    vi.mocked(api.post).mockImplementation(async (url) => {
      if (url.endsWith('/retain')) {
        server = { ...server, revision: 3, garantia: { ...server.garantia!, estado: 'retenida', retenidaAt: detail.updatedAt } };
        return response({ revision: 3, garantia: server.garantia, estado: 'borrador' });
      }
      server = { ...server, revision: 4, estado: 'activo', signedSnapshot: { reserva: server.reserva, campos: server.campos },
        firma: { signedAt: detail.updatedAt!, nombre: server.campos.nombre, sha256: 'a'.repeat(64), documentHash: 'b'.repeat(64) } };
      return response({ revision: 4, estado: server.estado, firma: server.firma, signedSnapshot: server.signedSnapshot });
    });
    const { client } = open();
    await screen.findByLabelText('Titular de la tarjeta');
    fireEvent.change(screen.getByLabelText('Banco de la tarjeta'), { target: { value: 'Banco corregido' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar como borrador' }));
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Marcar garantía retenida' })).toBeEnabled());
    expect(api.post).not.toHaveBeenCalled();
    expect(screen.getByText('Pendiente de retención')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Marcar garantía retenida' }));
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Marcar garantía retenida' })).toBeChecked());
    fireEvent.click(screen.getByRole('button', { name: 'Firma' }));
    await waitFor(() => expect(screen.getByLabelText('Nombre de quien firma')).toBeEnabled());
    expect(api.post).toHaveBeenCalledWith('/rent-a-car/reservations/14/contract/guarantee/retain', { revision: 2 });
    expect(screen.getByLabelText('Nombre de quien firma')).toHaveValue(server.campos.nombre);
    expect(screen.getByLabelText('Nombre de quien firma')).toHaveAttribute('readonly');
    fireEvent.change(screen.getByLabelText('Firma del arrendatario'), { target: { value: signature } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Firmar contrato' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Firmar contrato' }));
    await screen.findByText('Contrato firmado');
    expect(api.post).toHaveBeenLastCalledWith('/rent-a-car/reservations/14/contract/sign', { revision: 3, nombre: server.campos.nombre, firma: signature });
    expect(client.getQueryData<RentalContractDetail>(rentalContractKey(14))).toMatchObject({ reserva: { id: 14 }, documentos: [{ tipo: 'garantia_voucher', revision: 1 }], revision: 4, estado: 'activo', balance: { saldo: 110000 } });
    fireEvent.click(screen.getByRole('button', { name: 'Contrato' }));
    expect(screen.getByLabelText('Nombre')).toBeDisabled();
    expect(screen.getByLabelText('Precio por 24 horas')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Guardar como borrador' })).not.toBeInTheDocument();
  });

  it('preserva firma y nombre al fallar; bloquea cierre y doble envío mientras firma', async () => {
    server = { ...draft(), garantia: { ...draft().garantia!, estado: 'retenida' } };
    let reject!: (error: Error) => void;
    vi.mocked(api.post).mockImplementation(() => new Promise<AxiosResponse>((_resolve, fail) => { reject = fail; }));
    open(); fireEvent.click(await screen.findByRole('button', { name: 'Firma' }));
    expect(screen.getByLabelText('Nombre de quien firma')).toHaveValue(server.campos.nombre);
    fireEvent.change(screen.getByLabelText('Firma del arrendatario'), { target: { value: signature } });
    const button = screen.getByRole('button', { name: 'Firmar contrato' }); fireEvent.click(button); fireEvent.click(button);
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    await act(async () => { reject(new Error('offline')); });
    await screen.findByRole('alert');
    expect(screen.getByLabelText('Firma del arrendatario')).toHaveValue(signature);
    expect(screen.getByLabelText('Nombre de quien firma')).toHaveValue(server.campos.nombre);
    fireEvent.click(screen.getByRole('button', { name: 'Documentos' })); fireEvent.click(screen.getByRole('button', { name: 'Firma' }));
    expect(screen.getByLabelText('Firma del arrendatario')).toHaveValue(signature);
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByRole('alertdialog', { name: 'Descartar edición' })).toBeInTheDocument();
  });

  it('una lectura atrasada no reemplaza la retención parcial de una revisión posterior', async () => {
    vi.mocked(api.post).mockResolvedValue(response({ revision: 2, estado: 'borrador', garantia: { ...server.garantia!, estado: 'retenida' } }));
    const { client } = open(); await screen.findByRole('checkbox', { name: 'Marcar garantía retenida' });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Marcar garantía retenida' }));
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Marcar garantía retenida' })).toBeChecked());
    await waitFor(() => expect(vi.mocked(api.get).mock.calls.filter(([url]) => url.endsWith('/contract')).length).toBe(2));
    expect(client.getQueryData<RentalContractDetail>(rentalContractKey(14))).toMatchObject({ revision: 2, garantia: { estado: 'retenida' }, reserva: { id: 14 }, maxFileSizeMb: 8 });
  });

  it('envía fechas de borrador y precios por línea sin perder sus valores ante conflicto ni entre pestañas', async () => {
    const requestId = '8ee9f017-32e0-4000-bcab-441d3a57c534';
    server = { ...server, reserva: { ...server.reserva } };
    Object.assign(server.reserva, { requestId });
    server.reserva = { ...server.reserva, detalle: { ...server.reserva.detalle,
      adicionales: [{ conceptoId: 'silla', nombre: 'Silla infantil', categoria: 'extra', cobro: 'diario', cantidad: 2, precioUnitario: 0, precioReferencia: 3500, incluido: true, total: 0 }],
    } };
    vi.mocked(api.put).mockRejectedValue(new Error('conflicto'));
    open(); await screen.findByLabelText('Precio unitario · Silla infantil');
    fireEvent.change(screen.getByLabelText('Fecha y hora de devolución'), { target: { value: '2026-12-08T09:00' } });
    fireEvent.change(screen.getByLabelText('Precio por 24 horas'), { target: { value: '52000' } });
    fireEvent.change(screen.getByLabelText('Precio unitario · Silla infantil'), { target: { value: '4200' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar como borrador' })); await screen.findByRole('alert');
    const first = vi.mocked(api.put).mock.calls[0][1] as RentalContractWrite;
    expect(first).toMatchObject({ revision: 1, arriendo: { requestId, devolucionAt: '2026-12-08T12:00:00.000Z', precioDiario: 52000 },
      precios: { precioDiario: 52000, lineas: [{ id: 'silla', precioUnitario: 4200, incluido: true }] } });
    fireEvent.click(screen.getByRole('button', { name: 'Documentos' })); fireEvent.click(screen.getByRole('button', { name: 'Contrato' }));
    expect(screen.getByLabelText('Precio unitario · Silla infantil')).toHaveValue('4.200');
    expect(screen.getByLabelText('Fecha y hora de devolución')).toHaveValue('2026-12-08T09:00');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar como borrador' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.put).mock.calls[1][1]).toEqual(first);
  });

  it('prepara entrega futura desde borrador sin depósito ni firma', async () => {
    server = { ...draft(), reserva: { ...detail.reserva, retiroAt: '2099-12-10T12:00:00Z', devolucionAt: '2099-12-12T12:00:00Z' } };
    open(); await screen.findByLabelText('Nombre'); fireEvent.click(screen.getByRole('button', { name: 'Entrega' }));
    fireEvent.click(screen.getByRole('button', { name: 'Preparar acta de entrega' }));
    expect(screen.getByRole('dialog', { name: 'Acta hija' })).toHaveTextContent('Preparación');
    expect(api.post).not.toHaveBeenCalled();
  });

  it.each(['finalizado', 'anulado'] as const)('%s solo permite consultar datos y actas', async (estado) => {
    server = { ...draft(), estado };
    open(); await screen.findByLabelText('Nombre');
    expect(screen.getByLabelText('Nombre')).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Firmar contrato|Guardar como borrador|Agregar cargo|Registrar pago|Finalizar contrato/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Entrega' }));
    expect(screen.queryByRole('button', { name: 'Preparar acta de entrega' })).not.toBeInTheDocument();
  });

  it('activo permite tarjeta procesada inicial y voucher; bloquea reemplazo de evidencia financiera existente', async () => {
    server = { ...draft(), estado: 'activo', firma: { nombre: 'Cliente', signedAt: detail.updatedAt!, sha256: 'a'.repeat(64) },
      documentos: [{ tipo: 'contrato_firmado', revision: 1, updatedAt: detail.updatedAt!, mimeType: 'application/pdf', sizeBytes: 100 }] };
    vi.mocked(api.put).mockImplementation(async (url) => {
      const document = { tipo: url.endsWith('tarjeta_credito') ? 'tarjeta_credito' as const : 'garantia_voucher' as const,
        revision: 1, updatedAt: detail.updatedAt!, mimeType: 'image/jpeg', sizeBytes: 6 };
      server = { ...server, documentos: [...server.documentos, document] };
      return response(document);
    });
    open(); await screen.findByLabelText('Nombre');
    expect(screen.getByLabelText('Nombre')).toBeDisabled();
    expect(screen.queryByText('Leer documento con IA')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Documentos' }));
    const signedEvidence = screen.getByText('Contrato firmado').closest('li')!;
    expect(within(signedEvidence).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver Contrato firmado' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Preparar tarjeta de prueba' }));
    fireEvent.click(screen.getByRole('button', { name: 'Adjuntar' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Preparar tarjeta de prueba' })).not.toBeInTheDocument());
    const body = vi.mocked(api.put).mock.calls[0][1] as FormData;
    expect(body.get('masked')).toBe('1');
    expect((body.get('file') as File).name).toBe('tarjeta-enmascarada.jpg');
    const voucher = new File(['voucher'], 'voucher.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText('Archivo · Voucher de garantía'), { target: { files: [voucher] } });
    vi.mocked(api.put).mockRejectedValueOnce(new Error('offline'));
    fireEvent.click(screen.getByRole('button', { name: 'Adjuntar' }));
    await screen.findByRole('alert'); expect(screen.getByText('voucher.pdf')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Adjuntar' }));
    await screen.findByRole('link', { name: 'Ver Voucher de garantía' });
    expect(screen.queryByLabelText('Archivo · Voucher de garantía')).not.toBeInTheDocument();
    expect((vi.mocked(api.put).mock.calls[2][1] as FormData).get('masked')).toBeNull();
  });

  it.each(['admin', 'desarrollador', 'vendedor', 'finanzas'] as const)('condonar se muestra por rol %s, sin ampliar por permisos', async (role) => {
    const current = useAuthStore.getState().user!;
    useAuthStore.setState({ user: { ...current, role, permissions: [{ modulo: 'rent_a_car', accion: 'update' }] } });
    server = { ...draft(), estado: 'devuelto_por_cobrar', reserva: { ...detail.reserva, entregadoAt: detail.reserva.retiroAt, devueltoAt: detail.reserva.devolucionAt,
      cierreDevolucion: { recargo: 20000, atrasoMs: 7200000, horasCobradas: 12, tarifaDiaria: 40000, notas: '', registradoAt: detail.updatedAt!, registradoPor: 1 } } };
    open(); await screen.findByLabelText('Nombre');
    if (role === 'admin' || role === 'desarrollador') expect(screen.getByRole('button', { name: 'Condonar atraso' })).toBeInTheDocument();
    else expect(screen.queryByRole('button', { name: 'Condonar atraso' })).not.toBeInTheDocument();
  });
});
