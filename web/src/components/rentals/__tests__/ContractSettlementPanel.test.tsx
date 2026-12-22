import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { detail } from './phase5-fixtures';
import { api } from '../../../lib/api';
import ContractSettlementPanel from '../ContractSettlementPanel';

import type { ContractActionResult } from '../../../hooks/useRentalContracts';
import type { RentalContractDetail, RentalContractPaymentInput } from '@unithor/shared';

vi.mock('../../../lib/api', () => ({ api: { post: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn() }));
const returned = (): RentalContractDetail => ({ ...detail, estado: 'devuelto_por_cobrar', revision: 5,
  reserva: { ...detail.reserva, estado: 'devuelto', entregadoAt: detail.reserva.retiroAt, devueltoAt: detail.reserva.devolucionAt },
  garantia: { estado: 'retenida', retenidaAt: detail.updatedAt, liberadaAt: null, monto: 100000 },
  balance: { total: 110000, pagado: 60000, saldo: 50000, depositoAplicado: 60000, pagos: [], cargos: [] },
});
function Harness({ initial = returned(), admin = false }: { initial?: RentalContractDetail; admin?: boolean }) {
  const [current, setCurrent] = useState(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  return <><ContractSettlementPanel detail={current} canEdit admin={admin} disabled={pending} onDirtyChange={() => undefined}
    onAction={async (_label: string, action: () => Promise<ContractActionResult>) => {
      setPending(true); setError('');
      try { const next = await action(); setCurrent((old) => ({ ...old, ...next })); return true; }
      catch { setError('Error de red'); return false; }
      finally { setPending(false); }
    }} />{error && <p role="alert">{error}</p>}</>;
}
beforeEach(() => { vi.resetAllMocks(); vi.mocked(api.post).mockResolvedValue({ data: { revision: 6 } }); });

describe('Liquidación del contrato', () => {
  it('conserva pago fallido y UUID en reintento; una operación nueva usa otro UUID', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(new Error('offline'));
    render(<Harness />);
    fireEvent.change(screen.getByLabelText('Monto del pago'), { target: { value: '20000' } });
    fireEvent.change(screen.getByLabelText('Método de pago'), { target: { value: 'transferencia' } });
    fireEvent.change(screen.getByLabelText('Referencia del pago'), { target: { value: 'REF-123' } });
    fireEvent.change(screen.getByLabelText('Notas del pago'), { target: { value: 'Pago parcial' } });
    fireEvent.click(screen.getByRole('button', { name: 'Registrar pago' })); await screen.findByRole('alert');
    expect(screen.getByLabelText('Monto del pago')).toHaveValue('20.000');
    expect(screen.getByLabelText('Referencia del pago')).toHaveValue('REF-123');
    const first = vi.mocked(api.post).mock.calls[0][1] as RentalContractPaymentInput;
    fireEvent.click(screen.getByRole('button', { name: 'Registrar pago' }));
    await waitFor(() => expect(screen.getByLabelText('Monto del pago')).toHaveValue(''));
    expect(api.post).toHaveBeenLastCalledWith('/rent-a-car/reservations/14/contract/payments', first);
    expect(first).toMatchObject({ requestId: expect.any(String), monto: 20000, metodo: 'transferencia', referencia: 'REF-123', notas: 'Pago parcial' });
    fireEvent.change(screen.getByLabelText('Monto del pago'), { target: { value: '20000' } });
    fireEvent.change(screen.getByLabelText('Método de pago'), { target: { value: 'transferencia' } });
    fireEvent.change(screen.getByLabelText('Referencia del pago'), { target: { value: 'REF-123' } });
    fireEvent.change(screen.getByLabelText('Notas del pago'), { target: { value: 'Pago parcial' } });
    fireEvent.click(screen.getByRole('button', { name: 'Registrar pago' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(3));
    expect((vi.mocked(api.post).mock.calls[2][1] as RentalContractPaymentInput).requestId).not.toBe(first.requestId);
  });

  it('envía cargos manuales y conserva datos fallidos', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(new Error('offline'));
    render(<Harness />);
    fireEvent.change(screen.getByLabelText('Nombre del cargo'), { target: { value: 'Limpieza' } });
    fireEvent.change(screen.getByLabelText('Monto del cargo'), { target: { value: '15000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Agregar cargo' })); await screen.findByRole('alert');
    expect(screen.getByLabelText('Nombre del cargo')).toHaveValue('Limpieza');
    const first = vi.mocked(api.post).mock.calls[0][1];
    fireEvent.click(screen.getByRole('button', { name: 'Agregar cargo' }));
    await waitFor(() => expect(screen.getByLabelText('Nombre del cargo')).toHaveValue(''));
    expect(api.post).toHaveBeenLastCalledWith('/rent-a-car/reservations/14/contract/charges', first);
    expect(first).toMatchObject({ nombre: 'Limpieza', monto: 15000, requestId: expect.any(String) });
  });

  it('extiende en hora de Chile, exige fecha posterior y motivo y reintenta con el mismo UUID', async () => {
    const initial = { ...returned(), estado: 'activo' as const, reserva: { ...detail.reserva, estado: 'activo' as const, entregadoAt: detail.reserva.retiroAt } };
    vi.mocked(api.post).mockRejectedValueOnce(new Error('offline'));
    render(<Harness initial={initial} />);
    expect(screen.queryByRole('button', { name: 'Registrar pago' })).not.toBeInTheDocument();
    const date = screen.getByLabelText('Fecha de nueva devolución');
    const hour = screen.getByLabelText('Hora de nueva devolución');
    const minute = screen.getByLabelText('Minutos de nueva devolución');
    expect(date).toHaveAttribute('min', '2026-12-04');
    expect(hour).toBeDisabled();
    fireEvent.change(date, { target: { value: '2026-12-04' } });
    expect(hour).toHaveValue('09');
    expect(screen.getByRole('alert')).toHaveTextContent('posterior a la pactada');
    fireEvent.change(date, { target: { value: '2026-12-12' } });
    fireEvent.change(hour, { target: { value: '23' } });
    fireEvent.change(minute, { target: { value: '59' } });
    expect(screen.getByRole('button', { name: 'Extender arriendo' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Motivo de extensión'), { target: { value: 'Dos días adicionales' } });
    fireEvent.click(screen.getByRole('button', { name: 'Extender arriendo' })); await screen.findByRole('alert');
    expect(date).toHaveValue('2026-12-12');
    expect(hour).toHaveValue('23');
    expect(minute).toHaveValue('59');
    const first = vi.mocked(api.post).mock.calls[0][1];
    fireEvent.click(screen.getByRole('button', { name: 'Extender arriendo' }));
    await waitFor(() => expect(screen.getByLabelText('Motivo de extensión')).toHaveValue(''));
    expect(api.post).toHaveBeenLastCalledWith('/rent-a-car/reservations/14/contract/extend', first);
    expect(first).toMatchObject({ devolucionAt: '2026-12-13T02:59:00.000Z', motivo: 'Dos días adicionales' });
    expect(date).toHaveValue('');
    expect(hour).toBeDisabled();
  });

  it('bloquea la hora inexistente del cambio de horario de Chile sin redondear los minutos', async () => {
    const initial = { ...detail, estado: 'activo' as const, reserva: { ...detail.reserva, estado: 'activo' as const,
      retiroAt: '2026-09-04T04:07:00Z', entregadoAt: '2026-09-04T04:07:00Z', devolucionAt: '2026-09-05T04:07:00Z' } };
    render(<Harness initial={initial} />);
    fireEvent.change(screen.getByLabelText('Motivo de extensión'), { target: { value: 'Un día más' } });
    fireEvent.change(screen.getByLabelText('Fecha de nueva devolución'), { target: { value: '2026-09-06' } });
    const hour = screen.getByLabelText('Hora de nueva devolución');
    expect(hour).toHaveValue('00');
    expect(hour).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('válida en Chile');
    const extend = screen.getByRole('button', { name: 'Extender arriendo' });
    expect(extend).toBeDisabled();
    fireEvent.change(hour, { target: { value: '01' } });
    expect(screen.getByLabelText('Minutos de nueva devolución')).toHaveValue('07');
    expect(extend).toBeEnabled();
    fireEvent.click(extend);
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/rent-a-car/reservations/14/contract/extend',
      expect.objectContaining({ devolucionAt: '2026-09-06T04:07:00.000Z' })));
  });

  it('solo habilita finalizar tras pago completo confirmado y liberación; usa la revisión de la respuesta parcial', async () => {
    const initial = returned(); initial.balance = { ...initial.balance!, pagado: 110000, saldo: 0 };
    vi.mocked(api.post).mockResolvedValueOnce({ data: { revision: 6, garantia: { ...initial.garantia!, estado: 'liberada', referenciaLiberacion: 'LIB-1' } } });
    render(<Harness initial={initial} />);
    expect(screen.getByRole('button', { name: 'Finalizar contrato' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Referencia de liberación'), { target: { value: 'LIB-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Liberar garantía' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Finalizar contrato' })).toBeEnabled());
    expect(api.post).toHaveBeenCalledWith('/rent-a-car/reservations/14/contract/guarantee/release', { revision: 5, referencia: 'LIB-1' });
    fireEvent.click(screen.getByRole('button', { name: 'Finalizar contrato' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/rent-a-car/reservations/14/contract/finalize', { revision: 6 }));
  });

  it.each([0, 1])('saldo pendiente=%s impide finalizar aunque la garantía figure liberada', (saldo) => {
    const initial = returned(); initial.garantia = { ...initial.garantia!, estado: 'liberada' };
    initial.balance = { ...initial.balance!, saldo };
    render(<Harness initial={initial} />);
    expect(screen.getByRole('button', { name: 'Finalizar contrato' })).toBeDisabled();
  });

  it.each([false, true])('condonación requiere admin=%s y motivo', async (admin) => {
    const initial = returned(); initial.reserva.cierreDevolucion = { recargo: 20000, atrasoMs: 7200000, horasCobradas: 12,
      tarifaDiaria: 40000, notas: '', registradoAt: detail.updatedAt!, registradoPor: 1 };
    render(<Harness initial={initial} admin={admin} />);
    if (!admin) { expect(screen.queryByRole('button', { name: 'Condonar atraso' })).not.toBeInTheDocument(); return; }
    expect(screen.getByRole('button', { name: 'Condonar atraso' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Motivo de condonación'), { target: { value: 'Cortesía autorizada' } });
    fireEvent.click(screen.getByRole('button', { name: 'Condonar atraso' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/rent-a-car/reservations/14/contract/waive-delay', { motivo: 'Cortesía autorizada' }));
  });

  it.each([false, true])('anulado sin entrega permite solo liberar la retención; no-show=%s', async (noShow) => {
    const initial = returned(); initial.estado = 'anulado';
    initial.reserva = { ...detail.reserva, estado: 'cancelado', entregadoAt: null, devueltoAt: null };
    initial.balance = { total: noShow ? 60000 : 0, depositoAplicado: 60000, pagado: 60000, saldo: 0,
      aFavor: noShow ? 0 : 60000, cargos: [], pagos: [] };
    render(<Harness initial={initial} admin />);
    if (!noShow) expect(screen.getByText('Saldo a favor')).toBeInTheDocument();
    else expect(screen.queryByText('Saldo a favor')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Registrar pago|Agregar cargo|Extender arriendo|Condonar atraso|Finalizar contrato/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Referencia de liberación'), { target: { value: 'LIB-ANULADO' } });
    fireEvent.click(screen.getByRole('button', { name: 'Liberar garantía' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/rent-a-car/reservations/14/contract/guarantee/release', { revision: 5, referencia: 'LIB-ANULADO' }));
  });

  it('anulado con entrega no habilita liberación ni otra operación', () => {
    render(<Harness initial={{ ...returned(), estado: 'anulado' }} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
