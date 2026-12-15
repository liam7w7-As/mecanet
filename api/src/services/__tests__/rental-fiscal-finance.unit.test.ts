import { withRentalTax } from '@unithor/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { finalizeRentalActForBooking, getRentalActSnapshot } from '../rental-act.service.js';
import {
  extendRentalContract, getRentalContractBalance, recordRentalContractCharge,
  recordRentalContractPayment, waiveRentalCompanyDelay,
} from '../rental-contract-finance.service.js';

import type { RentalBooking } from '../../models/Rental.js';
import type { RentalAct } from '../../models/RentalAct.js';
import type { RentalContract } from '../../models/RentalContract.js';
import type { RentalContractChargeEntry, RentalContractEvent, RentalContractPaymentEntry } from '../../models/RentalContractFinance.js';
import type { RentalActSnapshot, RentalBookingDetails } from '@unithor/shared';
import type { Transaction } from 'sequelize';

const db = vi.hoisted(() => ({
  transaction: vi.fn(), booking: vi.fn(), vehicle: vi.fn(), contract: vi.fn(),
  payments: vi.fn(), paymentOne: vi.fn(), paymentCreate: vi.fn(),
  charges: vi.fn(), chargeOne: vi.fn(), chargeCreate: vi.fn(),
  eventOne: vi.fn(), eventCreate: vi.fn(), act: vi.fn(), monthly: vi.fn(),
  availability: vi.fn(), result: vi.fn(),
}));
vi.mock('../../config/database.js', () => ({ sequelize: { transaction: db.transaction } }));
vi.mock('../../config/env.js', () => ({ env: { MAX_INSPECTION_PHOTO_SIZE_MB: 8 } }));
vi.mock('../../models/Rental.js', () => ({ RentalBooking: { findByPk: db.booking } }));
vi.mock('../../models/FleetVehicle.js', () => ({ FleetVehicle: { findByPk: db.vehicle } }));
vi.mock('../../models/RentalContract.js', () => ({ RentalContract: { findByPk: db.contract } }));
vi.mock('../../models/RentalContractFinance.js', () => ({
  RentalContractPaymentEntry: { findAll: db.payments, findOne: db.paymentOne, create: db.paymentCreate },
  RentalContractChargeEntry: { findAll: db.charges, findOne: db.chargeOne, create: db.chargeCreate },
  RentalContractEvent: { findOne: db.eventOne, create: db.eventCreate },
}));
vi.mock('../../models/RentalAct.js', () => ({ RentalAct: { findOne: db.act }, RentalActPhoto: { findAll: async () => [] } }));
vi.mock('../../models/User.js', () => ({ User: {} }));
vi.mock('../rental.service.js', () => ({
  assertAvailability: db.availability, rentalBookingSearch: vi.fn(), rentalCategoryConditions: vi.fn(), serializeRentalBooking: vi.fn(),
}));
vi.mock('../rental-contract.service.js', () => ({ getRentalContract: db.result }));
vi.mock('../rental-agreement-billing.service.js', () => ({ getAgreementBillingTotals: db.monthly }));
vi.mock('../workshop-personnel.service.js', () => ({ getCivilDayRange: vi.fn() }));
vi.mock('../file-storage.service.js', () => ({ readStoredFile: vi.fn(), removeStoredFile: vi.fn(), storeFile: vi.fn() }));
vi.mock('../rental-signature.service.js', () => ({ hashRentalSignedSnapshot: vi.fn(), prepareRentalSignature: vi.fn() }));

const now = new Date('2026-12-15T12:00:00Z');
const tx = { LOCK: { UPDATE: 'UPDATE' } } as Transaction;
const requestId = '11111111-1111-4111-8111-111111111111';
const actor = 9;
const detail = (): RentalBookingDetails => ({
  nombre: 'Cliente', rut: '12345', email: 'cliente@example.com', telefono: '', notas: '',
  patente: 'ABCD12', vehiculo: 'Sedán', tipoVehiculo: 'Sedán', lugarRetiro: 'Central', lugarDevolucion: 'Central',
  precioDiario: 50_000, dias: 2, total: 100_000, cargos: {}, cargosDetalle: [], adicionales: [],
});
function row<T extends object>(data: T) {
  const saved = { ...data, update: vi.fn(async (patch: Partial<T>) => { Object.assign(saved, patch); return saved; }) };
  return saved;
}
let booking: RentalBooking;
let contract: RentalContract;
let payments: RentalContractPaymentEntry[];
let charges: RentalContractChargeEntry[];
let events: RentalContractEvent[];
const returnCharge = (recargo: number, exonerado?: number) => {
  booking.devueltoAt = now;
  booking.cierreDevolucion = {
    recargo, tarifaDiaria: booking.detalle.precioDiario, atrasoMs: 7_200_000, horasCobradas: 12,
    notas: '', registradoAt: now.toISOString(), registradoPor: actor,
    ...(exonerado === undefined ? {} : { exoneracion: { monto: exonerado, motivo: 'Atraso de la empresa', autorizadoPor: actor, autorizadoAt: now.toISOString() } }),
  };
};
const addPayment = (monto: number) => payments.push({ id: payments.length + 1, monto, createdAt: now } as RentalContractPaymentEntry);
const addCharge = (monto: number) => charges.push({ id: charges.length + 1, nombre: 'Ajuste', monto, createdAt: now } as RentalContractChargeEntry);

beforeEach(() => {
  vi.resetAllMocks(); vi.useFakeTimers(); vi.setSystemTime(now);
  payments = []; charges = []; events = [];
  booking = row({
    id: 7, fleetVehicleId: 2, patente: 'ABCD12', createdAt: now, detalle: withRentalTax(detail()),
    retiroAt: new Date('2026-12-14T12:00:00Z'), devolucionAt: new Date('2026-12-16T12:00:00Z'),
    entregadoAt: new Date('2026-12-14T12:00:00Z'), devueltoAt: null, canceladoAt: null,
    deposito: null, depositoConfirmadoAt: null, noShowAt: null, depositoPerdidoAt: null, cierreDevolucion: null,
  }) as unknown as RentalBooking;
  contract = row({
    reservationId: 7, tipo: 'normal', campos: {}, revision: 3, signedAt: now,
    estado: 'activo', garantiaEstado: 'retenida', signedSnapshot: { reserva: { detalle: structuredClone(booking.detalle) } },
  }) as unknown as RentalContract;
  db.transaction.mockImplementation(async (...args: unknown[]) => (args.at(-1) as (transaction: Transaction) => Promise<unknown>)(tx));
  db.booking.mockImplementation(async () => booking); db.contract.mockImplementation(async () => contract);
  db.vehicle.mockResolvedValue({ id: 2 });
  db.payments.mockImplementation(async () => payments); db.charges.mockImplementation(async () => charges);
  db.paymentOne.mockImplementation(async ({ where }) => payments.find((entry) => entry.requestId === where.requestId) ?? null);
  db.chargeOne.mockImplementation(async ({ where }) => charges.find((entry) => entry.requestId === where.requestId) ?? null);
  db.eventOne.mockImplementation(async ({ where }) => events.find((entry) => entry.requestId === where.requestId) ?? null);
  db.paymentCreate.mockImplementation(async (data) => { const entry = { ...data, id: payments.length + 1, createdAt: now }; payments.push(entry); return entry; });
  db.chargeCreate.mockImplementation(async (data) => { const entry = { ...data, id: charges.length + 1, createdAt: now }; charges.push(entry); return entry; });
  db.eventCreate.mockImplementation(async (data) => { events.push(data); return data; });
  db.monthly.mockResolvedValue({ total: 100_000, pagado: 100_000, saldo: 0, periodCount: 1 });
});
afterEach(() => { vi.useRealTimers(); });

describe('Rental fiscal collection without database I/O', () => {
  it('collects the marked net base plus IVA and keeps gross deposits, manual adjustments and payments', async () => {
    booking.deposito = { monto: 30_000, banco: 'Banco', referencia: 'REF' };
    booking.depositoConfirmadoAt = now;
    returnCharge(20_000); addCharge(5000); addPayment(10_000);
    expect(await getRentalContractBalance(booking, contract, tx)).toMatchObject({
      total: 147_800, pagado: 40_000, saldo: 107_800, depositoAplicado: 30_000, aFavor: 0,
      cargos: [{ monto: 5000 }], pagos: [{ monto: 10_000 }],
    });
    expect(booking.detalle.total).toBe(100_000); expect(booking.cierreDevolucion?.recargo).toBe(20_000);
  });

  it('keeps a signed unmarked contract and its return surcharge at legacy amounts', async () => {
    booking.detalle = detail(); returnCharge(20_000, 5000); addCharge(3000); addPayment(10_000);
    expect(await getRentalContractBalance(booking, contract)).toMatchObject({ total: 118_000, pagado: 10_000, saldo: 108_000 });
    expect(booking.detalle.impuestos).toBeUndefined();
  });

  it.each([false, true])('previews an unsigned normal contract with IVA without persisting a marker (no contract: %s)', async (missing) => {
    booking.detalle = detail(); booking.entregadoAt = null; contract.signedAt = null;
    expect(await getRentalContractBalance(booking, missing ? null : contract)).toMatchObject({ total: 119_000, saldo: 119_000 });
    expect(booking.detalle.impuestos).toBeUndefined(); expect(booking.update).not.toHaveBeenCalled();
  });

  it('recalculates from the persisted net total even if tax metadata is stale', async () => {
    booking.detalle.impuestos = { neto: 1, iva: 999_999, total: 2 };
    expect(await getRentalContractBalance(booking, contract)).toMatchObject({ total: 119_000 });
  });

  it('rounds IVA once after combining the net base, return surcharge and waiver', async () => {
    booking.detalle = withRentalTax({ ...detail(), total: 3 }); returnCharge(3);
    expect(await getRentalContractBalance(booking, contract)).toMatchObject({ total: 7 });
    returnCharge(3, 1);
    expect(await getRentalContractBalance(booking, contract)).toMatchObject({ total: 6 });
  });

  it('rejects a negative combined net base rather than silently clamping it through the tax helper', async () => {
    returnCharge(100, 100_101);
    await expect(getRentalContractBalance(booking, contract)).rejects.toMatchObject({ statusCode: 422 });
  });

  it.each(['noShow', 'cancelled'] as const)('keeps the existing %s collection rule even with a fiscal marker', async (state) => {
    booking.entregadoAt = null; booking.depositoConfirmadoAt = now;
    booking.deposito = { monto: 30_000, banco: 'Banco', referencia: 'REF' }; addCharge(5000);
    if (state === 'noShow') booking.noShowAt = now;
    else { booking.canceladoAt = now; booking.retiroAt = new Date(now.getTime() + 86_400_000); }
    expect(await getRentalContractBalance(booking, contract)).toMatchObject({
      total: state === 'noShow' ? 30_000 : 0, pagado: 30_000, saldo: 0,
    });
  });

  it('preserves the agreed monthly collection amounts even when incoming details contain a marker', async () => {
    contract.tipo = 'convenio'; booking.detalle.tarifaMensual = 100_000; addCharge(5000);
    expect(await getRentalContractBalance(booking, contract)).toMatchObject({ total: 105_000, pagado: 100_000, saldo: 5000 });
  });

  it('keeps an agreement booking preview without a saved contract at its agreed amount', async () => {
    booking.agreementClientId = 4;
    expect(await getRentalContractBalance(booking, null)).toMatchObject({ total: 100_000 });
  });

  it('records manual charges and payments as gross and permits paying the IVA portion', async () => {
    booking.devueltoAt = now;
    await recordRentalContractCharge(booking.id, { requestId, nombre: 'Limpieza', monto: 5000 }, actor);
    const input = { requestId, monto: 124_000, metodo: 'efectivo' as const, referencia: 'REF', notas: '' };
    await recordRentalContractPayment(booking.id, input, actor);
    await recordRentalContractPayment(booking.id, input, actor);
    expect(payments).toHaveLength(1); expect(charges).toHaveLength(1);
    expect(await getRentalContractBalance(booking, contract)).toMatchObject({ total: 124_000, pagado: 124_000, saldo: 0 });
  });

  it('waives the net surcharge once and removes its IVA from the total without rewriting the tariff', async () => {
    returnCharge(20_000); addPayment(119_000);
    await waiveRentalCompanyDelay(booking.id, 'Atraso de la empresa', actor);
    expect(booking.cierreDevolucion).toMatchObject({ recargo: 20_000, exoneracion: { monto: 20_000 } });
    expect(await getRentalContractBalance(booking, contract)).toMatchObject({ total: 119_000, pagado: 119_000, saldo: 0 });
    await expect(waiveRentalCompanyDelay(booking.id, 'Otra vez', actor)).rejects.toMatchObject({ statusCode: 409 });
  });

  it('rejects a waiver if part of the gross surcharge has already been collected', async () => {
    returnCharge(20_000); addPayment(120_000);
    await expect(waiveRentalCompanyDelay(booking.id, 'Atraso', actor)).rejects.toMatchObject({ statusCode: 409 });
    expect(booking.cierreDevolucion?.exoneracion).toBeUndefined();
  });

  it.each([4, 5])('uses the exact gross base at the rounding boundary when waiving (paid: %i)', async (paid) => {
    booking.detalle = withRentalTax({ ...detail(), total: 3 }); returnCharge(5); addPayment(paid);
    if (paid === 5) await expect(waiveRentalCompanyDelay(booking.id, 'Atraso', actor)).rejects.toMatchObject({ statusCode: 409 });
    else {
      await waiveRentalCompanyDelay(booking.id, 'Atraso', actor);
      expect(await getRentalContractBalance(booking, contract)).toMatchObject({ total: 4, saldo: 0 });
      expect(booking.cierreDevolucion?.exoneracion?.monto).toBe(5);
    }
  });

  it('extends signed net unit prices, refreshes existing tax metadata and preserves the signed snapshot', async () => {
    booking.detalle = withRentalTax({ ...detail(), total: 121_000,
      cargos: { entrega: 1000, seguro: 4000 },
      cargosDetalle: [{ conceptoId: 'entrega', nombre: 'Entrega', categoria: 'entrega', cantidad: 1, precioUnitario: 1000, total: 1000, cobro: 'unico' }],
      seguro: { id: 'full', nombre: 'Seguro', descripcion: '', precioUnitario: 2000, total: 4000, cobro: 'diario', incluido: false },
      adicionales: [{ conceptoId: 'silla', nombre: 'Silla', categoria: 'extra', cantidad: 2, precioUnitario: 4000, total: 16_000, cobro: 'diario' }],
    });
    const signed = structuredClone(contract.signedSnapshot); addCharge(7000);
    const extension = { requestId, devolucionAt: '2026-12-17T12:00:00.000Z', motivo: 'Un día más' };
    await extendRentalContract(booking.id, extension, actor); await extendRentalContract(booking.id, extension, actor);
    expect(booking.detalle).toMatchObject({
      total: 181_000, dias: 3, precioDiario: 50_000, impuestos: { neto: 181_000, iva: 34_390, total: 215_390 },
      seguro: { precioUnitario: 2000, total: 6000 }, adicionales: [{ precioUnitario: 4000, total: 24_000 }],
    });
    expect(await getRentalContractBalance(booking, contract)).toMatchObject({ total: 222_390 });
    expect(contract.signedSnapshot).toEqual(signed); expect(events.filter(({ kind }) => kind === 'extension')).toHaveLength(1);
  });

  it('extends a signed legacy contract without introducing a fiscal marker', async () => {
    booking.detalle = detail();
    await extendRentalContract(booking.id, { requestId, devolucionAt: '2026-12-17T12:00:00.000Z', motivo: 'Un día más' }, actor);
    expect(booking.detalle).toMatchObject({ total: 150_000, precioDiario: 50_000 });
    expect(booking.detalle.impuestos).toBeUndefined();
    expect(await getRentalContractBalance(booking, contract)).toMatchObject({ total: 150_000 });
  });
});

describe('Rental act fiscal snapshots', () => {
  it('freezes collectible gross totals and the gross return surcharge, retaining net daily prices', async () => {
    const saved = structuredClone(booking.detalle); returnCharge(20_000, 5000);
    expect(await getRentalActSnapshot(booking, tx)).toMatchObject({
      precioDiario: 50_000, total: 119_000, recargo: 23_800, totalFinal: 136_850,
    });
    expect(booking.detalle).toEqual(saved); expect(booking.cierreDevolucion?.recargo).toBe(20_000);
  });

  it('matches the combined-base rounding of the balance rather than taxing the surcharge twice', async () => {
    booking.detalle = withRentalTax({ ...detail(), total: 3 }); returnCharge(3);
    const snapshot = await getRentalActSnapshot(booking);
    expect(snapshot).toMatchObject({ total: 4, recargo: 3, totalFinal: 7 });
    expect(snapshot.totalFinal).toBe((await getRentalContractBalance(booking, contract)).total);
  });

  it('keeps legacy snapshot amounts when the signed booking has no marker', async () => {
    booking.detalle = detail(); returnCharge(20_000);
    expect(await getRentalActSnapshot(booking)).toMatchObject({ total: 100_000, recargo: 20_000, totalFinal: 120_000 });
  });

  it('keeps a marked agreement snapshot at the agreed payable amounts', async () => {
    contract.tipo = 'convenio'; returnCharge(20_000);
    expect(await getRentalActSnapshot(booking)).toMatchObject({ total: 100_000, recargo: 20_000, totalFinal: 120_000 });
  });

  it('returns a confirmed historical act snapshot unchanged when live booking values change', async () => {
    const snapshot: RentalActSnapshot = {
      codigo: 'RAC-26-7', patente: 'ABCD12', vehiculo: 'Sedán', cliente: 'Cliente', rut: '', email: '', telefono: '',
      retiroAt: booking.retiroAt.toISOString(), devolucionAt: booking.devolucionAt.toISOString(),
      precioDiario: 50_000, total: 100_000, recargo: 20_000, totalFinal: 120_000,
    };
    const act = row({
      reservationId: booking.id, stage: 'devolucion', estado: 'confirmada', revision: 2, snapshot,
      campos: {}, expectedPhotoSlots: [], confirmedAt: now, confirmedBy: actor, signedAt: now,
      signerName: 'Cliente', signatureStorageKey: 'saved-signature', signatureSha256: 'a'.repeat(64),
    }) as unknown as RentalAct;
    db.act.mockResolvedValue(act); booking.detalle = withRentalTax({ ...detail(), total: 200_000 });
    const result = await finalizeRentalActForBooking(booking, 'devolucion', actor, tx);
    expect(result.snapshot).toEqual(snapshot); expect(act.update).not.toHaveBeenCalled();
    expect(db.contract).not.toHaveBeenCalled();
  });
});
