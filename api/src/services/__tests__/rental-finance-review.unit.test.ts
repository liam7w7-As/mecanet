import { createHash } from 'node:crypto';

import { RENTAL_NO_SHOW_MS, rentalContractPaymentSchema } from '@unithor/shared';
import { Op } from 'sequelize';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as acts from '../rental-act.service.js';
import { extendRentalContract, finalizeRentalContract, getRentalContractBalance, recordRentalContractCharge, recordRentalContractPayment } from '../rental-contract-finance.service.js';
import { releaseRentalContractGuarantee } from '../rental-contract.service.js';
import { applyRentalNoShow } from '../rental-no-show.service.js';
import { changeRentalLifecycle, registerRentalReturn } from '../rental.service.js';

import type { RentalBooking } from '../../models/Rental.js';
import type { RentalContract } from '../../models/RentalContract.js';
import type { RentalContractChargeEntry, RentalContractEvent, RentalContractPaymentEntry } from '../../models/RentalContractFinance.js';
import type { RentalActStage, RentalAdditionalCharge, RentalBookingDetails, RentalContractFields } from '@unithor/shared';
import type { Transaction } from 'sequelize';

// Every persistence and external-I/O dependency is mocked; never opens MySQL.
const db = vi.hoisted(() => ({
  transaction: vi.fn(), bookingFind: vi.fn(), bookingOne: vi.fn(), bookingAll: vi.fn(), vehicleFind: vi.fn(),
  contractFind: vi.fn(), paymentAll: vi.fn(), paymentOne: vi.fn(), paymentCreate: vi.fn(),
  chargeAll: vi.fn(), chargeOne: vi.fn(), chargeCreate: vi.fn(), eventOne: vi.fn(), eventCreate: vi.fn(),
  actOne: vi.fn(), readFile: vi.fn(), enqueue: vi.fn(), hashSnapshot: vi.fn(),
}));
vi.mock('../../config/database.js', () => ({ sequelize: {
  transaction: db.transaction, literal: (sql: string) => ({ sql }), where: vi.fn(),
} }));
vi.mock('../../config/env.js', () => ({ env: { MAX_FLEET_DOCUMENT_SIZE_MB: 8, MAX_INSPECTION_PHOTO_SIZE_MB: 8 } }));
vi.mock('../../models/Rental.js', () => ({ RentalBooking: {
  findByPk: db.bookingFind, findOne: db.bookingOne, findAll: db.bookingAll,
}, RentalVehicleTariff: { findByPk: vi.fn() } }));
vi.mock('../../models/FleetVehicle.js', () => ({ FleetVehicle: { findByPk: db.vehicleFind } }));
vi.mock('../../models/RentalContract.js', () => ({ RentalContract: { findByPk: db.contractFind }, RentalDocument: { findAll: async () => [] } }));
vi.mock('../../models/RentalContractFinance.js', () => ({
  RentalContractPaymentEntry: { findAll: db.paymentAll, findOne: db.paymentOne, create: db.paymentCreate },
  RentalContractChargeEntry: { findAll: db.chargeAll, findOne: db.chargeOne, create: db.chargeCreate },
  RentalContractEvent: { findOne: db.eventOne, create: db.eventCreate },
}));
vi.mock('../../models/RentalAct.js', () => ({ RentalAct: { findOne: db.actOne }, RentalActPhoto: { findAll: async () => [] } }));
vi.mock('../../models/Client.js', () => ({ Client: { findByPk: vi.fn() } }));
vi.mock('../customer-email-queue.service.js', () => ({ enqueueCustomerEmail: db.enqueue }));
vi.mock('../exports/export-renderer.service.js', () => ({ generateListExportExcel: vi.fn() }));
vi.mock('../exports/export-utils.js', () => ({ EXPORT_MAX_ROWS: 10000 }));
vi.mock('../file-storage.service.js', () => ({ readStoredFile: db.readFile, removeStoredFile: vi.fn(), storeFile: vi.fn() }));
vi.mock('../fleet-document.service.js', () => ({ detectDocumentFile: vi.fn() }));
vi.mock('../rental-configuration.service.js', () => ({ getRentalConfiguration: vi.fn() }));
// Voucher provenance is covered separately; financial mutations only need the DTO result.
vi.mock('../rental-guarantee-voucher.service.js', () => ({
  getRentalGuaranteeVoucherVerification: async () => ({ estado: 'pendiente', montoLeido: null, revisionDocumento: null }),
}));
vi.mock('../rental-resource.service.js', () => ({ snapshotRentalResources: async () => [] }));
vi.mock('../rental-signature.service.js', () => ({ hashRentalSignedSnapshot: db.hashSnapshot, prepareRentalSignature: vi.fn() }));
vi.mock('../workshop-personnel.service.js', () => ({ getCivilDayRange: vi.fn() }));
vi.mock('../../utils/logger.js', () => ({ logger: { error: vi.fn() } }));

const now = new Date('2026-12-08T16:00:00Z');
const tx = { LOCK: { UPDATE: 'UPDATE', SHARE: 'SHARE' } } as Transaction;
const actor = 9;
const requestId = '11111111-1111-4111-8111-111111111111';
const extension = { requestId, devolucionAt: '2026-12-10T12:00:00.000Z', motivo: 'Un día adicional' };
const fields = (): RentalContractFields => ({
  nombre: 'Cliente', rut: '', email: 'cliente@example.com', telefono: '', domicilio: '',
  conductor: { nombre: 'Cliente', licencia: '', clase: '', vencimiento: '' }, conductoresAdicionales: [],
  kilometrajeSalida: null, combustibleSalida: '', montoGarantia: 700_000, ultimosCuatro: '1234', autorizacion: 'REF',
  titularTarjeta: 'Cliente', marcaTarjeta: 'Visa', bancoTarjeta: 'Banco',
  notas: '', condiciones: '',
});
const detail = (): RentalBookingDetails => ({
  nombre: 'Cliente', rut: '', email: 'cliente@example.com', telefono: '', notas: '',
  patente: 'ABCD12', vehiculo: 'Vehículo', tipoVehiculo: 'Sedán', lugarRetiro: 'Central', lugarDevolucion: 'Central',
  precioDiario: 1000, dias: 1, total: 1000, cargos: {}, cargosDetalle: [], adicionales: [],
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
let commits: number;
const signatureBytes = Buffer.from('isolated-finance-review-signature');

async function signedAct(stage: RentalActStage, confirmed = false) {
  const act = row({
    reservationId: booking.id, stage, revision: 2, estado: confirmed ? 'confirmada' : 'pendiente',
    campos: { fecha: now.toISOString(), kilometraje: null, combustible: '', estadoGeneral: '', observaciones: '',
      entregadoPor: 'Cliente', recibidoPor: 'Operador', extras: [] },
    expectedPhotoSlots: [], snapshot: confirmed ? await acts.getRentalActSnapshot(booking, tx) : null,
    signedAt: now, signerName: 'Cliente',
    signatureStorageKey: `rental-acts/${booking.id}/${stage}/signatures/2/test-binding/signature.png`,
    signatureSha256: createHash('sha256').update(signatureBytes).digest('hex'),
    confirmedAt: confirmed ? now : null, confirmedBy: confirmed ? actor : null,
  });
  db.actOne.mockResolvedValue(act);
  return act;
}

beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(now); vi.resetAllMocks();
  payments = []; charges = []; events = []; commits = 0;
  booking = row({ id: 7, fleetVehicleId: 2, createdAt: now, detalle: detail(),
    retiroAt: new Date('2026-12-08T12:00:00Z'), devolucionAt: new Date('2026-12-09T12:00:00Z'),
    entregadoAt: new Date('2026-12-08T12:00:00Z'), devueltoAt: null, canceladoAt: null,
    deposito: null, depositoConfirmadoAt: null, noShowAt: null, depositoPerdidoAt: null, cierreDevolucion: null,
  }) as unknown as RentalBooking;
  contract = row({ reservationId: 7, campos: fields(), revision: 3, signedAt: now, signedBy: actor,
    estado: 'activo', garantiaEstado: 'retenida', garantiaRetenidaAt: now, garantiaLiberadaAt: null,
    signatureStorageKey: 'signature.png', signatureSha256: 'a'.repeat(64),
    signedSnapshot: { reserva: { retiroAt: booking.retiroAt.toISOString(), devolucionAt: booking.devolucionAt.toISOString(), detalle: detail() }, campos: fields() }, updatedAt: now,
  }) as unknown as RentalContract;
  db.transaction.mockImplementation(async (...args: unknown[]) => {
    const callback = args.at(-1) as (transaction: Transaction) => Promise<unknown>;
    const result = await callback(tx); commits += 1; return result;
  });
  db.bookingFind.mockImplementation(async () => booking); db.bookingOne.mockResolvedValue(null);
  db.vehicleFind.mockResolvedValue({ id: 2, estadoOperativo: 'disponible' }); db.contractFind.mockImplementation(async () => contract);
  db.paymentAll.mockImplementation(async () => payments); db.chargeAll.mockImplementation(async () => charges);
  db.paymentOne.mockImplementation(async ({ where }) => payments.find((p) => p.requestId === where.requestId) ?? null);
  db.chargeOne.mockImplementation(async ({ where }) => charges.find((p) => p.requestId === where.requestId) ?? null);
  db.eventOne.mockImplementation(async ({ where }) => events.find((entry) => where.requestId ? entry.requestId === where.requestId : entry.kind === where.kind) ?? null);
  db.paymentCreate.mockImplementation(async (data) => { const entry = { ...data, id: payments.length + 1, createdAt: now }; payments.push(entry); return entry; });
  db.chargeCreate.mockImplementation(async (data) => { const entry = { ...data, id: charges.length + 1, createdAt: now }; charges.push(entry); return entry; });
  db.eventCreate.mockImplementation(async (data) => { const entry = { ...data, id: events.length + 1, createdAt: now }; events.push(entry); return entry; });
  db.hashSnapshot.mockReturnValue('test-binding'); db.readFile.mockResolvedValue(signatureBytes);
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('Read-only finance review · passing controls', () => {
  it('excludes retained and released guarantees, applies only confirmed deposits, and subtracts a waiver once', async () => {
    booking.detalle.total = 100_000;
    booking.deposito = { monto: 30_000, banco: 'Banco', referencia: 'REF' };
    expect(await getRentalContractBalance(booking, contract, tx)).toMatchObject({ total: 100_000, pagado: 0, saldo: 100_000 });
    booking.depositoConfirmadoAt = now;
    booking.cierreDevolucion = { recargo: 20_000, exoneracion: { monto: 20_000 } } as RentalBooking['cierreDevolucion'];
    charges.push({ monto: 5000, createdAt: now } as RentalContractChargeEntry);
    payments.push({ monto: 10_000, createdAt: now } as RentalContractPaymentEntry);
    expect(await getRentalContractBalance(booking, contract, tx)).toMatchObject({ total: 105_000, pagado: 40_000, saldo: 65_000, depositoAplicado: 30_000 });
    contract.garantiaEstado = 'liberada';
    expect(await getRentalContractBalance(booking, contract, tx)).toMatchObject({ total: 105_000, pagado: 40_000, saldo: 65_000 });
  });

  it('replays the same payment exactly once, rejects changed money and overpayment, and allows replay after finalization', async () => {
    booking.devueltoAt = now;
    const input = { requestId, monto: 600, metodo: 'efectivo' as const, referencia: 'REF', notas: '' };
    await recordRentalContractPayment(7, input, actor); await recordRentalContractPayment(7, input, actor);
    expect(payments).toHaveLength(1); expect(events.filter((e) => e.kind === 'pago_registrado')).toHaveLength(1);
    await expect(recordRentalContractPayment(7, { ...input, monto: 601 }, actor)).rejects.toMatchObject({ statusCode: 409 });
    await expect(recordRentalContractPayment(7, { ...input, requestId: '22222222-2222-4222-8222-222222222222', monto: 401 }, actor)).rejects.toMatchObject({ statusCode: 422 });
    contract.estado = 'finalizado';
    await recordRentalContractPayment(7, input, actor); expect(payments).toHaveLength(1);
  });

  it('replays charges and extensions once and retains daily prices rather than using a live tariff', async () => {
    const charge = { requestId, monto: 50, nombre: 'Limpieza' };
    await recordRentalContractCharge(7, charge, actor); await recordRentalContractCharge(7, charge, actor);
    expect(charges).toHaveLength(1);
    await extendRentalContract(7, extension, actor); await extendRentalContract(7, extension, actor);
    expect(booking.detalle).toMatchObject({ total: 2000, dias: 2, precioDiario: 1000 });
    expect(events.filter((e) => e.kind === 'extension')).toHaveLength(1);
    expect(await getRentalContractBalance(booking, contract, tx)).toMatchObject({ total: 2050 });
  });

  it.each(['porcentaje', 'monto'] as const)('keeps the agreed manual %s discount on extensions without consulting current rules', async (tipo) => {
    booking.detalle.descuento = { tipo, valor: tipo === 'porcentaje' ? 10 : 100, monto: 100 };
    booking.detalle.total = 900;
    await extendRentalContract(7, extension, actor);
    expect(booking.detalle).toMatchObject({ dias: 2, total: tipo === 'porcentaje' ? 1800 : 1900,
      descuento: { tipo, monto: tipo === 'porcentaje' ? 200 : 100 } });
    await extendRentalContract(7, extension, actor);
    expect(events.filter((event) => event.kind === 'extension')).toHaveLength(1);
  });

  it('applies a no-show exactly at the cutoff, once, and forfeits only the booking deposit', async () => {
    booking.entregadoAt = null; booking.retiroAt = new Date(now.getTime() - RENTAL_NO_SHOW_MS);
    booking.depositoConfirmadoAt = now; booking.deposito = { monto: 300, banco: 'Banco', referencia: 'REF' };
    expect(await applyRentalNoShow(booking, tx, new Date(now.getTime() - 1))).toBe(false);
    expect(await applyRentalNoShow(booking, tx, now)).toBe(true);
    expect(await applyRentalNoShow(booking, tx, now)).toBe(false);
    expect(events.filter((e) => e.kind === 'no_presentacion')).toHaveLength(1);
    expect(await getRentalContractBalance(booking, contract, tx)).toMatchObject({ total: 300, pagado: 300, saldo: 0 });
  });

  it.each(['anulado', 'finalizado'] as const)('rejects fresh money and extension mutations for %s contracts', async (estado) => {
    contract.estado = estado;
    await expect(recordRentalContractCharge(7, { requestId, monto: 100, nombre: 'Cargo' }, actor)).rejects.toMatchObject({ statusCode: 409 });
    await expect(extendRentalContract(7, extension, actor)).rejects.toMatchObject({ statusCode: 409 });
    expect(db.chargeCreate).not.toHaveBeenCalled();
  });

  it.each(['unico', 'diario'] as const)('keeps manually included %s fees/extras free when extending', async (cobro) => {
    const included: RentalAdditionalCharge = { conceptoId: 'extra', nombre: 'Incluido', categoria: 'extra', cantidad: 1,
      precioUnitario: 500, total: 0, incluido: true, cobro };
    booking.detalle.cargos = { extra: 0 }; booking.detalle.cargosDetalle = [included];
    booking.detalle.adicionales = [{ ...included, conceptoId: 'silla' }];
    await extendRentalContract(7, extension, actor);
    expect(booking.detalle.total).toBe(2000);
    expect(booking.detalle.cargosDetalle![0].total).toBe(0);
    expect(booking.detalle.adicionales![0].total).toBe(0);
  });
});

describe('Read-only finance review · patched money and lifecycle regressions', () => {
  it('finalizes a returned, signed, fully paid contract using its confirmed return act and replays once', async () => {
    booking.devueltoAt = now; contract.garantiaEstado = 'liberada';
    payments.push({ monto: 1000, createdAt: now } as RentalContractPaymentEntry);
    await signedAct('devolucion', true);
    const revision = contract.revision;
    await expect(finalizeRentalContract(7, contract.revision, actor)).resolves.toMatchObject({ estado: 'finalizado' });
    await finalizeRentalContract(7, revision, actor);
    expect(events.filter((event) => event.kind === 'contrato_finalizado')).toHaveLength(1);
  });

  it('keeps an extension plus existing charges readable when their safe aggregate exceeds the per-input cap', async () => {
    booking.detalle.precioDiario = 400_000_000; booking.detalle.total = 400_000_000;
    charges.push({ monto: 500_000_000, createdAt: now } as RentalContractChargeEntry);
    expect(await getRentalContractBalance(booking, contract, tx)).toMatchObject({ total: 900_000_000 });
    const snapshot = structuredClone(contract.signedSnapshot);
    await expect(extendRentalContract(7, extension, actor)).resolves.toMatchObject({ balance: { total: 1_300_000_000 } });
    expect(commits).toBe(1); expect(booking.detalle.total).toBe(800_000_000);
    expect(contract.signedSnapshot).toEqual(snapshot);
    expect(await getRentalContractBalance(booking, contract, tx)).toMatchObject({ total: 1_300_000_000, saldo: 1_300_000_000 });
  });

  it('rejects unsafe aggregate extension growth before any write or commit', async () => {
    // Deliberately seed the precision boundary to exercise the aggregate guard,
    // independently of the bounded per-entry HTTP input schema.
    charges.push({ monto: Number.MAX_SAFE_INTEGER - 1500, createdAt: now } as RentalContractChargeEntry);
    expect(await getRentalContractBalance(booking, contract, tx)).toMatchObject({ total: Number.MAX_SAFE_INTEGER - 500 });
    await expect(extendRentalContract(7, extension, actor)).rejects.toMatchObject({ statusCode: 422 });
    expect(commits).toBe(0);
    expect(booking.update).not.toHaveBeenCalled(); expect(contract.update).not.toHaveBeenCalled();
    expect(db.eventCreate).not.toHaveBeenCalled();
  });

  it('records a physical return above the input cap and settles it with bounded instalments', async () => {
    booking.detalle.precioDiario = 600_000_000; booking.detalle.total = 600_000_000;
    booking.retiroAt = new Date('2026-12-07T12:00:00Z'); booking.entregadoAt = booking.retiroAt;
    booking.devolucionAt = new Date(now.getTime() - 4 * 3600000);
    const act = await signedAct('devolucion');
    await expect(registerRentalReturn(7, { notas: '' }, actor)).resolves.toMatchObject({ devueltoAt: now.toISOString() });
    expect(booking.cierreDevolucion?.recargo).toBe(600_000_000); expect(commits).toBe(1);
    expect(act.estado).toBe('confirmada');
    expect(await getRentalContractBalance(booking, contract, tx)).toMatchObject({ total: 1_200_000_000, saldo: 1_200_000_000 });
    const input = { requestId, monto: 999_999_999, metodo: 'efectivo', referencia: 'REF', notas: '' };
    expect(rentalContractPaymentSchema.safeParse({ ...input, monto: 1_000_000_000 }).success).toBe(false);
    await recordRentalContractPayment(7, rentalContractPaymentSchema.parse(input), actor);
    await recordRentalContractPayment(7, rentalContractPaymentSchema.parse({ ...input,
      requestId: '22222222-2222-4222-8222-222222222222', monto: 200_000_001 }), actor);
    expect(await getRentalContractBalance(booking, contract, tx)).toMatchObject({ total: 1_200_000_000, pagado: 1_200_000_000, saldo: 0 });
    await releaseRentalContractGuarantee(7, contract.revision, 'RELEASE', actor);
    await expect(finalizeRentalContract(7, contract.revision, actor)).resolves.toMatchObject({ estado: 'finalizado' });
  });

  it.each(['cancel', 'cancel-before-sign', 'cancel-paid', 'no-show'] as const)('releases an undelivered annulled hold after %s without changing forfeiture or finalizing', async (path) => {
    booking.entregadoAt = null;
    if (path !== 'no-show') {
      booking.retiroAt = new Date(now.getTime() + 3600000);
      if (path === 'cancel-before-sign') {
        contract.estado = 'borrador'; contract.signedAt = null; contract.signedBy = null;
        contract.signedSnapshot = null; contract.signatureStorageKey = null; contract.signatureSha256 = null;
      }
      if (path === 'cancel-paid') {
        booking.depositoConfirmadoAt = now; booking.deposito = { monto: 300, banco: 'Banco', referencia: 'REF' };
      }
      await changeRentalLifecycle(7, 'cancelar', actor);
    } else {
      booking.retiroAt = new Date(now.getTime() - RENTAL_NO_SHOW_MS);
      booking.depositoConfirmadoAt = now; booking.deposito = { monto: 300, banco: 'Banco', referencia: 'REF' };
      await applyRentalNoShow(booking, tx, now);
    }
    expect(contract.garantiaEstado).toBe('retenida'); expect(contract.estado).toBe('anulado');
    const forfeitedAt = booking.depositoPerdidoAt;
    const previous = await getRentalContractBalance(booking, contract, tx);
    const hasDeposit = path === 'cancel-paid' || path === 'no-show';
    expect(previous).toMatchObject({ total: path === 'no-show' ? 300 : 0, pagado: hasDeposit ? 300 : 0,
      saldo: 0, aFavor: path === 'cancel-paid' ? 300 : 0 });
    await expect(releaseRentalContractGuarantee(7, contract.revision, 'BANK-RELEASE', actor)).resolves.toMatchObject({
      estado: 'anulado', garantia: { estado: 'liberada' },
    });
    expect(booking.devueltoAt).toBeNull(); expect(booking.entregadoAt).toBeNull();
    expect(booking.depositoPerdidoAt).toBe(forfeitedAt);
    expect(await getRentalContractBalance(booking, contract, tx)).toEqual(previous);
    expect(contract.estado).toBe('anulado');
    await expect(finalizeRentalContract(7, contract.revision, actor)).rejects.toMatchObject({ statusCode: 409 });
    expect(events.filter((event) => event.kind === 'contrato_finalizado')).toHaveLength(0);
  });

  it.each(['delivered', 'returned'] as const)('does not use annulment to release an already %s vehicle hold', async (state) => {
    contract.estado = 'anulado';
    if (state === 'returned') booking.devueltoAt = now;
    payments.push({ monto: 1000, createdAt: now } as RentalContractPaymentEntry);
    await expect(releaseRentalContractGuarantee(7, contract.revision, 'RELEASE', actor)).rejects.toMatchObject({ statusCode: 409 });
    expect(contract.update).not.toHaveBeenCalled();
  });

  it.each([0, -86400000])('rejects delivery at or after scheduled return (offset %s ms)', async (offset) => {
    booking.entregadoAt = null;
    booking.retiroAt = new Date('2026-12-05T12:00:00Z'); booking.devolucionAt = new Date(now.getTime() + offset);
    await signedAct('entrega');
    await expect(changeRentalLifecycle(7, 'entregar', actor)).rejects.toMatchObject({ statusCode: 409 });
    expect(booking.entregadoAt).toBeNull();
    expect(booking.update).not.toHaveBeenCalled(); expect(commits).toBe(0);
  });

  it('permits handover after extension, checks the current interval, and preserves signed original terms', async () => {
    booking.entregadoAt = null;
    booking.retiroAt = new Date('2026-12-05T12:00:00Z'); booking.devolucionAt = new Date('2026-12-06T12:00:00Z');
    const signedOriginal = structuredClone(contract.signedSnapshot);
    await extendRentalContract(7, extension, actor);
    await signedAct('entrega');
    db.bookingOne.mockClear();
    await expect(changeRentalLifecycle(7, 'entregar', actor)).resolves.toMatchObject({ entregadoAt: now.toISOString() });
    const queries = db.bookingOne.mock.calls.map(([options]) => options);
    const availability = queries.find(({ where }) => where[Op.and]);
    expect(availability.where[Op.and][1]).toMatchObject({
      retiroAt: { [Op.lt]: new Date(extension.devolucionAt) }, devolucionAt: { [Op.gt]: now },
    });
    expect(contract.signedSnapshot).toEqual(signedOriginal);
  });

  it('derives no-show forfeiture at two hours before the worker persists it', async () => {
    booking.entregadoAt = null; booking.retiroAt = new Date(now.getTime() - RENTAL_NO_SHOW_MS);
    booking.depositoConfirmadoAt = now; booking.deposito = { monto: 300, banco: 'Banco', referencia: 'REF' };
    const balance = await getRentalContractBalance(booking, contract, tx);
    expect(balance).toMatchObject({ total: 300, pagado: 300, saldo: 0, aFavor: 0 });
    expect(booking.noShowAt).toBeNull(); expect(booking.depositoPerdidoAt).toBeNull();
    await applyRentalNoShow(booking, tx, now);
    expect(await getRentalContractBalance(booking, contract, tx)).toEqual(balance);
  });

  it('keeps the original rental total one millisecond before the no-show cutoff', async () => {
    booking.entregadoAt = null; booking.retiroAt = new Date(now.getTime() - RENTAL_NO_SHOW_MS + 1);
    booking.depositoConfirmadoAt = now; booking.deposito = { monto: 300, banco: 'Banco', referencia: 'REF' };
    expect(await getRentalContractBalance(booking, contract, tx)).toMatchObject({ total: 1000, pagado: 300, saldo: 700 });
  });

  it('cancellation before delivery creates a deposit credit even after the pickup cutoff, without forfeiture', async () => {
    booking.entregadoAt = null; booking.canceladoAt = new Date('2026-12-08T12:30:00Z');
    booking.retiroAt = new Date(now.getTime() - RENTAL_NO_SHOW_MS);
    booking.depositoConfirmadoAt = now; booking.deposito = { monto: 300, banco: 'Banco', referencia: 'REF' };
    expect(await getRentalContractBalance(booking, contract, tx)).toMatchObject({ total: 0, pagado: 300, saldo: 0, aFavor: 300 });
    expect(await applyRentalNoShow(booking, tx, now)).toBe(false);
    expect(booking.depositoPerdidoAt).toBeNull();
  });

  it('rejects the old return endpoint when its timestamp differs from the signed act date', async () => {
    await signedAct('devolucion');
    await expect(registerRentalReturn(7, { devueltoAt: new Date(now.getTime() - 3600000).toISOString(), notas: '' }, actor))
      .rejects.toMatchObject({ statusCode: 409 });
    expect(booking.update).not.toHaveBeenCalled(); expect(commits).toBe(0);
  });
});
