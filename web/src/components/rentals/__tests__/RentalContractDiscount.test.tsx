import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { record, response } from './phase3-fixtures';
import { detail, signInDirect } from './phase5-fixtures';
import { mount, quoteVehicle } from './rental-quotation-fixtures';
import { api } from '../../../lib/api';
import RentalContractDialog from '../RentalContractDialog';

import type { RentalContractDetail, RentalContractWrite, RentalVehicle } from '@unithor/shared';

vi.mock('../../../lib/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn() }));

const vehicle: RentalVehicle = { ...quoteVehicle, tarifa: { ...quoteVehicle.tarifa!, descuentos: [
  { desdeDias: 1, hastaDias: null, tipo: 'porcentaje', valor: 20 },
] } };
const second: RentalVehicle = { ...vehicle, id: 99, patente: 'RACQ-99' };
let server: RentalContractDetail;
const open = () => mount(<RentalContractDialog id={14} tab="contrato" canEdit onClose={vi.fn()} />);
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Guardar como borrador' }));

beforeEach(() => {
  vi.resetAllMocks(); signInDirect();
  server = { ...detail, campos: { ...detail.campos }, tipo: 'normal', estado: 'borrador', reserva: { ...detail.reserva,
    retiroAt: '2026-12-10T12:00:00.000Z', devolucionAt: '2026-12-12T12:00:00.000Z',
    detalle: { ...detail.reserva.detalle, precioDiario: 50000, dias: 2, cargos: { seguro: 2000 }, total: 92000,
      descuento: { tipo: 'porcentaje', valor: 10, monto: 10000 } } } };
  vi.mocked(api.get).mockImplementation(async (url) => response(url.endsWith('/configuration') ? record() : url.endsWith('/vehicles') ? [vehicle, second]
    : url.endsWith('/identity/scanner') ? { configured: false, maxFileSizeMb: 8 } : url.endsWith('/resources') ? { items: [] } : server));
  // Keep the draft visible after submission to inspect its payload without refreshing unrelated data.
  vi.mocked(api.put).mockRejectedValue(new Error('offline'));
});

describe('descuento del borrador de contrato', () => {
  it('preserva el descuento guardado en preview, arriendo y precios al cambiar fechas', async () => {
    open();
    expect(await screen.findByLabelText('Valor del descuento')).toHaveValue(10);
    expect(await screen.findByText('Sugerido: 20%')).toBeInTheDocument();
    expect(screen.getByText('Total del arriendo · $109.480')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Fecha y hora de devolución'), { target: { value: '2026-12-13T09:00' } });
    expect(screen.getByLabelText('Valor del descuento')).toHaveValue(10);
    expect(screen.getByText('Total del arriendo · $163.030')).toBeInTheDocument();
    save();
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.put).mock.calls[0][1]).toMatchObject({
      precios: { descuento: { tipo: 'porcentaje', valor: 10 } },
      arriendo: { descuento: { tipo: 'porcentaje', valor: 10 } },
    });
  });

  it('inicia en cero sin descuento guardado; aplica sugerencia por clic y permite editarla antes de guardar', async () => {
    delete server.reserva.detalle.descuento;
    open();
    expect(await screen.findByLabelText('Valor del descuento')).toHaveValue(0);
    await screen.findByText('Sugerido: 20%');
    expect(screen.getByText('Total del arriendo · $121.380')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar sugerencia' }));
    expect(screen.getByLabelText('Valor del descuento')).toHaveValue(20);
    fireEvent.change(screen.getByLabelText('Valor del descuento'), { target: { value: '5' } });
    expect(screen.getByText('Total del arriendo · $115.430')).toBeInTheDocument();
    save(); await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.put).mock.calls[0][1]).toMatchObject({ precios: { descuento: { tipo: 'porcentaje', valor: 5 } } });
  });

  it('limpia el descuento con otro vehículo y al cambiar la tarifa; reenvía null para eliminar el guardado', async () => {
    const { client } = open();
    await screen.findByText('Sugerido: 20%');
    fireEvent.change(screen.getByLabelText('Vehículo'), { target: { value: '99' } });
    expect(screen.getByLabelText('Valor del descuento')).toHaveValue(0);
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar sugerencia' }));
    act(() => client.setQueriesData({ queryKey: ['rent-a-car', 'vehicles'] }, [vehicle, { ...second, tarifa: { ...second.tarifa!, precioDiario: 60000 } }]));
    await waitFor(() => expect(screen.getByLabelText('Valor del descuento')).toHaveValue(0));
    save(); await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.put).mock.calls[0][1]).toMatchObject({ precios: { descuento: null }, arriendo: { descuento: null } });
  });

  it('conserva el descuento al editar solo el precio y rechaza un monto mayor al arriendo', async () => {
    open(); await screen.findByLabelText('Valor del descuento');
    fireEvent.change(screen.getByLabelText('Precio por 24 horas'), { target: { value: '40000' } });
    save(); await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.put).mock.calls[0][1]).toMatchObject({ precios: { precioDiario: 40000, descuento: { tipo: 'porcentaje', valor: 10 } } });
    fireEvent.change(screen.getByLabelText('Tipo de descuento'), { target: { value: 'monto' } });
    fireEvent.change(screen.getByLabelText('Valor del descuento'), { target: { value: '80001' } });
    save();
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText('El descuento no puede superar el subtotal del arriendo').length).toBeGreaterThan(0);
  });

  it('mantiene el descuento real en la vista de solo lectura', async () => {
    server.estado = 'activo';
    open();
    expect(await screen.findByLabelText('Valor del descuento')).toHaveValue(10);
    expect(screen.getByLabelText('Valor del descuento')).toBeDisabled();
    expect(screen.getByText('Descuento del arriendo: −$10.000')).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
  });

  it('guarda y reabre el descuento editado sin reemplazarlo por la sugerencia vigente', async () => {
    vi.mocked(api.put).mockImplementation(async (_url, body) => {
      const input = body as RentalContractWrite;
      const discount = input.precios!.descuento!;
      const amount = 100000 * discount.valor / 100;
      server = { ...server, revision: 2, campos: input.campos, reserva: { ...server.reserva,
        detalle: { ...server.reserva.detalle, descuento: { ...discount, monto: amount }, total: 102000 - amount } } };
      return response(server);
    });
    const view = open(); await screen.findByLabelText('Valor del descuento');
    fireEvent.change(screen.getByLabelText('Valor del descuento'), { target: { value: '8' } });
    save(); await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar como borrador' })).toBeEnabled());
    view.unmount(); open();
    expect(await screen.findByLabelText('Valor del descuento')).toHaveValue(8);
    expect(screen.getByText('Total del arriendo · $111.860')).toBeInTheDocument();
  });

  it('usa el descuento de la copia firmada aunque los datos actuales difieran', async () => {
    server.estado = 'activo';
    server.firma = { nombre: server.campos.nombre, signedAt: detail.updatedAt!, sha256: 'a'.repeat(64) };
    server.signedSnapshot = { reserva: server.reserva, campos: server.campos };
    server.reserva = { ...server.reserva, detalle: { ...server.reserva.detalle, descuento: { tipo: 'porcentaje', valor: 80, monto: 80000 } } };
    open();
    expect(await screen.findByLabelText('Valor del descuento')).toHaveValue(10);
    expect(screen.getByLabelText('Valor del descuento')).toBeDisabled();
    expect(screen.getByText('Descuento del arriendo: −$10.000')).toBeInTheDocument();
  });

  it('conserva el bloque semanal histórico firmado sin convertirlo a tarifa diaria', async () => {
    server.estado = 'activo';
    delete server.reserva.detalle.descuento;
    server.reserva = { ...server.reserva, devolucionAt: '2026-12-17T12:00:00.000Z', detalle: { ...server.reserva.detalle,
      dias: 7, cargos: {}, total: 200000, renta: { meses: 0, semanas: 1, dias: 0, precioDiario: 50000,
        precioSemanal: 200000, precioMensualUF: null, uf: null, subtotal: 200000 } } };
    server.signedSnapshot = { reserva: server.reserva, campos: server.campos };
    server.firma = { nombre: server.campos.nombre, signedAt: detail.updatedAt!, sha256: 'a'.repeat(64) };
    open(); await screen.findByLabelText('Precio por 24 horas');
    expect(screen.getByText('Total del arriendo · $200.000')).toBeInTheDocument();
    expect(screen.getByLabelText('Valor del descuento')).toHaveValue(0);
    expect(screen.getByLabelText('Precio por 24 horas')).toBeDisabled();
    expect(api.put).not.toHaveBeenCalled();
  });

  it('conserva el convenio mensual sin editor ni nuevo descuento', async () => {
    server.tipo = 'convenio'; server.campos.tarifaMensual = 900000;
    open(); await screen.findByLabelText('Mensualidad pactada');
    expect(screen.queryByLabelText('Valor del descuento')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Mensualidad pactada'), { target: { value: '950000' } });
    save(); await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.put).mock.calls[0][1]).not.toHaveProperty('precios.descuento');
  });
});
