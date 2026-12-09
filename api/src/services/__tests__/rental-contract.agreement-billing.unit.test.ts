import { createHash } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { buildAgreementBillingSchedule, recordAgreementBillingPayment, registerAgreementInvoice } from '../rental-agreement-billing.service.js';

const db = vi.hoisted(() => ({
  transaction: vi.fn(),
  booking: vi.fn(),
  contract: vi.fn(),
  period: vi.fn(),
  scopedPeriod: vi.fn(),
  payments: vi.fn(),
  previousPayment: vi.fn(),
  createPayment: vi.fn(),
}));
vi.mock('../../config/database.js', () => ({ sequelize: { transaction: db.transaction } }));
vi.mock('../../config/env.js', () => ({ env: { MAX_FLEET_DOCUMENT_SIZE_MB: 10 } }));
vi.mock('../../models/Rental.js', () => ({ RentalBooking: { findByPk: db.booking } }));
vi.mock('../../models/RentalContract.js', () => ({ RentalContract: { findByPk: db.contract } }));
vi.mock('../../models/RentalAgreementBilling.js', () => ({
  RentalAgreementBillingPeriod: { findByPk: db.period, findOne: db.scopedPeriod },
  RentalAgreementBillingPayment: { findAll: db.payments, findOne: db.previousPayment, create: db.createPayment },
}));
vi.mock('../file-storage.service.js', () => ({ readStoredFile: vi.fn(), removeStoredFile: vi.fn(), storeFile: vi.fn() }));

const schedule = (from: string, until: string, price = 310_000) =>
  buildAgreementBillingSchedule({ retiroAt: new Date(from), devolucionAt: new Date(until) }, price);

describe('convenio civil billing periods', () => {
  it('bills exactly twelve anniversaries for a one-year term', () => {
    const { periods, total } = schedule('2027-01-15T03:00:00Z', '2028-01-15T22:00:00Z');
    expect(total).toBe(3_720_000);
    expect(periods.map(({ facturarAt }) => facturarAt)).toEqual([
      '2027-02-15', '2027-03-15', '2027-04-15', '2027-05-15', '2027-06-15', '2027-07-15',
      '2027-08-15', '2027-09-15', '2027-10-15', '2027-11-15', '2027-12-15', '2028-01-15',
    ]);
  });

  it('clamps each anniversary to its own month and prorates the final period', () => {
    expect(schedule('2027-01-31T16:00:00Z', '2027-04-15T16:00:00Z', 300_000)).toEqual({
      total: 750_000,
      periods: [
        { desde: '2027-01-31', hasta: '2027-02-28', facturarAt: '2027-02-28', monto: 300_000 },
        { desde: '2027-02-28', hasta: '2027-03-31', facturarAt: '2027-03-31', monto: 300_000 },
        { desde: '2027-03-31', hasta: '2027-04-15', facturarAt: '2027-04-15', monto: 150_000 },
      ],
    });
  });

  it('restores the 31st after February in a leap year and rounds fractional pesos', () => {
    const { periods, total } = schedule('2028-01-31T16:00:00Z', '2028-03-01T16:00:00Z', 1_000);
    expect(periods).toEqual([
      { desde: '2028-01-31', hasta: '2028-02-29', facturarAt: '2028-02-29', monto: 1_000 },
      { desde: '2028-02-29', hasta: '2028-03-01', facturarAt: '2028-03-01', monto: 32 },
    ]);
    expect(total).toBe(1_032);
  });

  it('uses Santiago dates and counts civil days across the fall DST transition', () => {
    const { periods, total } = schedule('2027-04-04T02:30:00Z', '2027-04-19T03:30:00Z', 300_000);
    expect(periods).toEqual([
      { desde: '2027-04-03', hasta: '2027-04-18', facturarAt: '2027-04-18', monto: 150_000 },
    ]);
    expect(total).toBe(150_000);
  });

  it('rejects a term with no Chilean civil duration or a total beyond the supported range', () => {
    expect(() => schedule('2027-01-15T03:00:00Z', '2027-01-16T02:59:00Z')).toThrow(/día calendario/);
    expect(() => schedule('2027-01-15T16:00:00Z', '2027-03-15T16:00:00Z', 999_999_999)).toThrow(/máximo permitido/);
  });
});

describe('convenio billing registration dates', () => {
  const proof = Buffer.from('%PDF-payment');
  const booking = { id: 3, agreementClientId: 7, entregadoAt: new Date('2027-01-15T16:00:00Z') };
  const contract = { tipo: 'convenio', estado: 'activo', signedAt: new Date('2027-01-15T16:00:00Z'), revision: 1, update: vi.fn() };
  const tx = { LOCK: { UPDATE: 'UPDATE' } };
  const period = {
    id: 13, reservationId: 3, desde: '2027-01-15', hasta: '2027-02-15', facturarAt: '2027-02-15', monto: 300_000,
    invoiceFolio: null as string | null, invoiceFecha: null as string | null,
    save: vi.fn(),
    set(patch: object) { Object.assign(this, patch); },
  };
  const invoice = { folio: '123', fecha: '2027-02-15' };
  const payment = {
    requestId: '3dac41ae-3df2-48e5-919c-b223dc6e9cec', monto: 100_000, fecha: '2027-02-15',
    metodo: 'transferencia' as const, referencia: 'REF',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-02-15T03:00:00Z'));
    db.transaction.mockImplementation(async (_options, run) => run(tx));
    db.booking.mockReturnValue(booking);
    db.contract.mockReturnValue(contract);
    db.scopedPeriod.mockReturnValue(period);
    db.period.mockReturnValue(period);
    db.payments.mockReturnValue([]);
    db.previousPayment.mockReturnValue(null);
    db.createPayment.mockImplementation(async (input) => ({ ...input, id: 5 }));
    period.set({ invoiceFolio: null, invoiceFecha: null });
  });
  afterEach(() => vi.useRealTimers());

  it('rejects invoice issuance until the due date begins in Chile', async () => {
    vi.setSystemTime(new Date('2027-02-15T02:59:59Z'));
    await expect(registerAgreementInvoice(7, 13, invoice, 9)).rejects.toMatchObject({ statusCode: 409 });
    expect(period.save).not.toHaveBeenCalled();
  });

  it('requires handover and accepts invoice dates only from the due date through today', async () => {
    db.booking.mockReturnValueOnce({ ...booking, entregadoAt: null });
    await expect(registerAgreementInvoice(7, 13, invoice, 9)).rejects.toMatchObject({ statusCode: 409 });
    await expect(registerAgreementInvoice(7, 13, { ...invoice, fecha: '2027-02-14' }, 9)).rejects.toMatchObject({ statusCode: 422 });
    await expect(registerAgreementInvoice(7, 13, { ...invoice, fecha: '2027-02-16' }, 9)).rejects.toMatchObject({ statusCode: 422 });
    await expect(registerAgreementInvoice(7, 13, invoice, 9)).resolves.toMatchObject({ factura: invoice, estado: 'facturado' });
    await expect(registerAgreementInvoice(7, 13, invoice, 9)).resolves.toMatchObject({ factura: invoice });
    expect(period.save).toHaveBeenCalledOnce();
    expect(db.period).toHaveBeenCalledWith(13, { transaction: tx, lock: 'UPDATE' });
  });

  it('requires an invoice, rejects future payment dates, and returns exact retries after closure', async () => {
    await expect(recordAgreementBillingPayment(7, 13, payment, 9, proof)).rejects.toMatchObject({ statusCode: 409 });
    period.set({ invoiceFolio: invoice.folio, invoiceFecha: invoice.fecha });
    await expect(recordAgreementBillingPayment(7, 13, { ...payment, fecha: '2027-02-16' }, 9, proof)).rejects.toMatchObject({ statusCode: 422 });
    await expect(recordAgreementBillingPayment(7, 13, payment, 9, proof)).resolves.toMatchObject({ pagado: 100_000, saldo: 200_000 });
    const existing = { ...payment, id: 5, periodId: 13, actorId: 9, proofSha256: createHash('sha256').update(proof).digest('hex') };
    db.payments.mockReturnValue([existing]);
    db.previousPayment.mockReturnValue(existing);
    db.contract.mockReturnValue({ ...contract, estado: 'finalizado' });
    await expect(recordAgreementBillingPayment(7, 13, payment, 9, proof)).resolves.toMatchObject({ pagado: 100_000 });
    await expect(recordAgreementBillingPayment(7, 13, { ...payment, monto: 1 }, 9, proof)).rejects.toMatchObject({ statusCode: 409 });
    expect(db.createPayment).toHaveBeenCalledOnce();
  });
});
