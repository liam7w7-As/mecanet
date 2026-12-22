import { createHash } from 'node:crypto';

import { createDefaultRentalConfiguration, fromRentalLocalTime } from '@unithor/shared';
import { Op } from 'sequelize';
import sharp from 'sharp';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { getRentalContractState } from '../rental-contract-lifecycle.service.js';
import {
  applyRentalContractPrices, getRentalContract, readRentalContractSignature, releaseRentalContractGuarantee,
  retainRentalContractGuarantee, saveRentalContract, saveRentalDocument, signRentalContract,
} from '../rental-contract.service.js';
import { createDirectRentalContract } from '../rental-direct-contract.service.js';
import { recordRentalGuaranteeVoucherScan } from '../rental-guarantee-voucher.service.js';
import { hashRentalSignedSnapshot } from '../rental-signature.service.js';

import type { RentalBooking } from '../../models/Rental.js';
import type { RentalContract, RentalDocument } from '../../models/RentalContract.js';
import type { CreateRentalReservation, RentalBookingDetails, RentalConfiguration, RentalContractFields, RentalContractPrices, RentalDocumentType } from '@unithor/shared';
import type { Transaction } from 'sequelize';

const db = vi.hoisted(() => ({
  transaction: vi.fn(), bookingFind: vi.fn(), bookingOne: vi.fn(), getBooking: vi.fn(), serialize: vi.fn(),
  contractFind: vi.fn(), contractCreate: vi.fn(), clientFind: vi.fn(), vehicleFind: vi.fn(), resolve: vi.fn(), availability: vi.fn(),
  documentFind: vi.fn(), documentAll: vi.fn(), documentCreate: vi.fn(), eventCreate: vi.fn(), eventFind: vi.fn(),
  store: vi.fn(), remove: vi.fn(), read: vi.fn(), balance: vi.fn(), createBooking: vi.fn(), configuration: vi.fn(), tariffFind: vi.fn(), categoryImages: vi.fn(),
}));
vi.mock('../../config/database.js', () => ({ sequelize: { transaction: db.transaction } }));
vi.mock('../../models/Rental.js', () => ({ RentalBooking: { findByPk: db.bookingFind, findOne: db.bookingOne }, RentalVehicleTariff: { findByPk: db.tariffFind } }));
vi.mock('../../models/RentalContract.js', () => ({
  RentalContract: { findByPk: db.contractFind, create: db.contractCreate },
  RentalDocument: { findOne: db.documentFind, findAll: db.documentAll, create: db.documentCreate },
}));
vi.mock('../../models/RentalContractFinance.js', () => ({ RentalContractEvent: { create: db.eventCreate, findOne: db.eventFind } }));
vi.mock('../../models/Client.js', () => ({ Client: { findByPk: db.clientFind } }));
vi.mock('../../models/FleetVehicle.js', () => ({ FleetVehicle: { findByPk: db.vehicleFind } }));
vi.mock('../../models/RentalCategoryImage.js', () => ({ RentalCategoryImage: { findAll: db.categoryImages } }));
vi.mock('../rental.service.js', () => ({ getRentalBooking: db.getBooking, serializeRentalBooking: db.serialize,
  resolveRentalBookingDetails: db.resolve, assertAvailability: db.availability, createRentalBookingInTransaction: db.createBooking }));
vi.mock('../file-storage.service.js', () => ({ storeFile: db.store, removeStoredFile: db.remove, readStoredFile: db.read }));
vi.mock('../rental-contract-finance.service.js', () => ({ getRentalContractBalance: db.balance }));
vi.mock('../rental-configuration.service.js', () => ({ getRentalConfiguration: db.configuration }));
vi.mock('../rental-agreement.service.js', () => ({
  assertApprovedRentalAgreement: async () => ({ client: { nombre: 'Cliente', rut: '12345' } }),
  getRentalAgreementState: async () => 'aprobado',
}));
vi.mock('../workshop-personnel.service.js', () => ({ getCivilDayRange: vi.fn() }));
vi.mock('../rental-uf.service.js', () => ({ getRentalUf: async () => { throw new Error('Unexpected UF lookup in isolated contract pricing tests'); } }));
// File sniffing is tested by the document service; image decoding below still uses real Sharp.
vi.mock('../fleet-document.service.js', () => ({ detectDocumentFile: (bytes: Buffer) => bytes.subarray(0, 4).toString() === '%PDF'
  ? { mimeType: 'application/pdf', extension: 'pdf' } : { mimeType: 'image/png', extension: 'png' } }));

const tx = { LOCK: { UPDATE: 'UPDATE', SHARE: 'SHARE' } } as Transaction;
const fields = (): RentalContractFields => ({ nombre: 'Cliente', rut: '12345', email: 'cliente@example.com', telefono: '', domicilio: '',
  conductor: { nombre: 'Conductor', licencia: '123', clase: 'B', vencimiento: '' }, conductoresAdicionales: [], kilometrajeSalida: 100,
  combustibleSalida: 'Lleno', montoGarantia: 300000, ultimosCuatro: '1234', autorizacion: 'AUTH-123', titularTarjeta: 'Titular', marcaTarjeta: 'Visa',
  garantiaTarifaId: 'seguro-a', garantiaCategoriaId: 'sedan', garantiaNombre: 'Seguro A',
  notas: '', condiciones: '' });
const detail = (): RentalBookingDetails => ({ nombre: 'Cliente', rut: '12345', email: 'cliente@example.com', telefono: '',
  lugarRetiro: 'Central', lugarDevolucion: 'Central', precioDiario: 40000, notas: '', patente: 'ABCD12', vehiculo: 'Toyota Corolla',
  tipoVehiculo: 'Sedan', categoriaRentacar: 'sedan', dias: 3, cargos: { seguro: 9000 }, adicionales: [],
  seguro: { id: 'full', nombre: 'Seguro guardado', descripcion: 'Condiciones guardadas', cobro: 'diario', precioUnitario: 3000, total: 9000, incluido: false }, total: 129000 });
const row = <T extends object>(value: T) => {
  const result = { ...value, update: vi.fn() };
  result.update.mockImplementation(async (patch: Partial<T>) => Object.assign(result, patch));
  return result;
};
let booking: RentalBooking;
let contract: RentalContract | null;
let documents: RentalDocument[];
let events: { kind: string; detail: Record<string, unknown> }[];
let signature: string;
let image: Buffer;
let configuration: RentalConfiguration;
const files = new Map<string, Buffer>();
const savedContract = (patch: Partial<RentalContract> = {}) => row({ reservationId: 7, campos: fields(), revision: 1, tipo: 'normal',
  estado: 'borrador', garantiaEstado: 'pendiente', signedAt: null, signedBy: null, signatureStorageKey: null, signatureSha256: null,
  signedSnapshot: null, updatedAt: new Date(), ...patch }) as unknown as RentalContract;
const signedContract = () => savedContract({ estado: 'activo', garantiaEstado: 'retenida', signedAt: new Date(), signedBy: 9,
  signatureStorageKey: 'private/signature.png', signatureSha256: 'a'.repeat(64), signedSnapshot: { reserva: db.serialize(booking), campos: fields() } });
const input = (): CreateRentalReservation => ({ requestId: booking.requestId, fleetVehicleId: booking.fleetVehicleId, clientId: null,
  nombre: 'Cliente', rut: '12345', email: 'cliente@example.com', telefono: '', retiroAt: booking.retiroAt.toISOString(),
  devolucionAt: booking.devolucionAt.toISOString(), lugarRetiro: 'Central', lugarDevolucion: 'Central', precioDiario: 40000, cargos: [], notas: '' });
const upload = (buffer = image, mimetype = 'image/png') => ({ buffer, mimetype, size: buffer.length }) as Express.Multer.File;
const fileRow = (tipo: RentalDocumentType) => row({ reservationId: 7, tipo, revision: 1, storageKey: `old/${tipo}.jpg`,
  mimeType: 'image/jpeg', sizeBytes: 100, updatedAt: new Date() }) as unknown as RentalDocument;
const scanVoucher = (montoGarantia: number | null = 300000, buffer = image) => recordRentalGuaranteeVoucherScan(7, upload(buffer), 'voucher', {
  documento: 'voucher', montoGarantia, titularTarjeta: null, marcaTarjeta: null, bancoTarjeta: null, ultimosCuatro: null,
}, 9);
const verifiedVoucher = async () => {
  await scanVoucher();
  await saveRentalDocument(7, 'garantia_voucher', 0, upload(), 9);
};

beforeAll(async () => {
  image = await sharp(Buffer.from('<svg width="240" height="100"><path d="M20 72 Q55 10 72 65 T130 35 Q120 85 215 48" fill="none" stroke="black" stroke-width="3"/></svg>')).png().toBuffer();
  signature = `data:image/png;base64,${image.toString('base64')}`;
});
beforeEach(() => {
  vi.resetAllMocks(); files.clear(); documents = []; events = [];
  configuration = createDefaultRentalConfiguration(); configuration.garantias![0].montosPorCategoria.sedan = 300000;
  db.configuration.mockImplementation(async () => ({ configuration }));
  db.categoryImages.mockResolvedValue([]);
  booking = row({ id: 7, requestId: 'f8cc00a5-559a-41d3-990d-47f5f08abca8', fleetVehicleId: 12, clientId: null, createdBy: 9,
    detalle: detail(), patente: 'ABCD12', nombre: 'Cliente', retiroAt: new Date(Date.now() + 3600000), devolucionAt: new Date(Date.now() + 3 * 86400000 + 3600000),
    entregadoAt: null, devueltoAt: null, canceladoAt: null, noShowAt: null, depositoConfirmadoAt: null, createdAt: new Date() }) as unknown as RentalBooking;
  contract = savedContract();
  db.transaction.mockImplementation(async (...args: unknown[]) => (args.at(-1) as (transaction: Transaction) => Promise<unknown>)(tx));
  db.bookingFind.mockImplementation(async () => booking); db.getBooking.mockImplementation(async () => booking);
  db.contractFind.mockImplementation(async () => contract); db.bookingOne.mockResolvedValue(null);
  db.serialize.mockImplementation((value: RentalBooking) => ({ id: value.id, codigo: 'RAC-26-7', fleetVehicleId: value.fleetVehicleId, detalle: value.detalle,
    estado: 'pendiente', retiroAt: value.retiroAt.toISOString(), devolucionAt: value.devolucionAt.toISOString(), entregadoAt: value.entregadoAt?.toISOString() ?? null,
    devueltoAt: value.devueltoAt?.toISOString() ?? null, cierreDevolucion: null, deposito: null, depositoConfirmadoAt: null, depositoRechazado: null, createdAt: value.createdAt.toISOString() }));
  db.contractCreate.mockImplementation(async (data) => { contract = savedContract(data); return contract; });
  db.vehicleFind.mockResolvedValue({ id: 12, patente: 'ABCD12', estadoOperativo: 'disponible' });
  db.resolve.mockImplementation(async () => detail()); db.availability.mockResolvedValue(undefined);
  db.createBooking.mockImplementation(async (_input, _actor, _tx, frozen) => { booking.detalle = frozen; return db.serialize(booking); });
  db.eventCreate.mockImplementation(async (event) => { events.push(event); return event; });
  db.eventFind.mockImplementation(async ({ where }: { where: Record<PropertyKey, unknown> }) => {
    const matches = (event: typeof events[number], clause: Record<PropertyKey, unknown>): boolean => Reflect.ownKeys(clause).every((key) => {
      if (key === Op.or) return (clause[key] as Record<PropertyKey, unknown>[]).some((entry) => matches(event, entry));
      return typeof key === 'string' && (key.startsWith('detail.') ? event.detail[key.slice(7)] === clause[key]
        : key === 'kind' ? event.kind === clause[key] : key === 'reservationId' && clause[key] === 7);
    });
    return [...events].reverse().find((event) => matches(event, where)) ?? null;
  });
  db.documentFind.mockImplementation(async ({ where }: { where: { tipo: string } }) => documents.find((entry) => entry.tipo === where.tipo) ?? null);
  db.documentAll.mockImplementation(async () => documents);
  db.documentCreate.mockImplementation(async (data) => { const saved = row({ ...data, updatedAt: new Date() }) as unknown as RentalDocument; documents.push(saved); return saved; });
  db.store.mockImplementation(async (key, bytes) => { files.set(key, bytes); });
  db.read.mockImplementation(async (key) => files.get(key)); db.remove.mockImplementation(async (key) => { files.delete(key); });
  db.balance.mockResolvedValue({ total: 129000, pagado: 0, saldo: 129000, depositoAplicado: 0, pagos: [], cargos: [] });
});

describe('Draft contract writes and frozen pricing', () => {
  it('creates the first draft with its type, revision and audit in the same transaction', async () => {
    contract = null;
    booking.agreementClientId = 31;
    const result = await saveRentalContract(7, { revision: 0, campos: fields(), tipo: 'convenio' }, 9);
    expect(result).toMatchObject({ revision: 1, estado: 'borrador', tipo: 'convenio' });
    expect(db.contractCreate).toHaveBeenCalledWith(expect.objectContaining({ tipo: 'convenio', estado: 'borrador', updatedBy: 9 }), { transaction: tx });
    expect(db.eventCreate).toHaveBeenCalledWith(expect.objectContaining({ kind: 'contract_saved', actorId: 9 }), { transaction: tx });
  });

  it('rejects a stale revision before touching a saved contract', async () => {
    await expect(saveRentalContract(7, { revision: 0, campos: fields() }, 9)).rejects.toMatchObject({ code: 'RENTAL_CONTRACT_REVISION' });
    expect(contract!.update).not.toHaveBeenCalled();
  });

  it.each(['activo', 'devuelto_por_cobrar', 'finalizado', 'anulado'] as const)('rejects all edits in state %s', async (estado) => {
    contract!.estado = estado;
    await expect(saveRentalContract(7, { revision: 1, campos: fields(), precios: { precioDiario: 1, lineas: [] } }, 9))
      .rejects.toMatchObject({ code: 'RENTAL_CONTRACT_IMMUTABLE' });
    expect(booking.update).not.toHaveBeenCalled(); expect(contract!.update).not.toHaveBeenCalled();
  });

  it('reprices using saved insurance mode and extra quantities without loading current pricing', async () => {
    booking.detalle.adicionales = [{ conceptoId: 'silla', categoria: 'extra', nombre: 'Silla guardada', cantidad: 2, cobro: 'diario', precioUnitario: 1000, total: 6000 }];
    const result = await saveRentalContract(7, { revision: 1, campos: fields(), precios: { precioDiario: 30000,
      lineas: [{ id: 'seguro', precioUnitario: 2000 }, { id: 'silla', precioUnitario: 500 }] } }, 9);
    expect(result.reserva.detalle).toMatchObject({ precioDiario: 30000, total: 99000, cargos: { seguro: 6000 },
      adicionales: [{ cantidad: 2, cobro: 'diario', nombre: 'Silla guardada', total: 3000 }] });
    expect(db.resolve).not.toHaveBeenCalled();
  });

  it('preserves saved fixed-fee quantity/mode and legacy one-time fees and supports inclusion', () => {
    const saved = detail(); saved.cargos = { entrega: 6000, extra: 1200 };
    saved.cargosDetalle = [{ conceptoId: 'entrega', nombre: 'Entrega guardada', categoria: 'entrega', cantidad: 2, cobro: 'diario', precioUnitario: 1000, total: 6000 }];
    delete saved.seguro;
    const repriced = applyRentalContractPrices(saved, { lineas: [{ id: 'entrega', precioUnitario: 2000 }, { id: 'extra', precioUnitario: 500, incluido: true }] });
    expect(repriced.cargos).toEqual({ entrega: 12000, extra: 0 });
    expect(repriced.cargosDetalle).toContainEqual(expect.objectContaining({ conceptoId: 'extra', cobro: 'unico', cantidad: 1, incluido: true, precioReferencia: 500 }));
    expect(saved.cargos.entrega).toBe(6000);
  });

  it('preserves, changes and removes a manual rent discount without discounting saved fees', () => {
    const original = detail();
    const rent = original.precioDiario * original.dias;
    const discounted = applyRentalContractPrices(original, { lineas: [], descuento: { tipo: 'porcentaje', valor: 10 } });
    expect(discounted.total).toBe(original.total - Math.round(rent * 0.1));
    expect(discounted.cargos).toEqual(original.cargos);
    expect(discounted.descuento).toEqual({ tipo: 'porcentaje', valor: 10, monto: Math.round(rent * 0.1) });
    const retained = applyRentalContractPrices(discounted, { lineas: [] });
    expect(retained.total).toBe(discounted.total);
    expect(applyRentalContractPrices(retained, { lineas: [], descuento: null }).total).toBe(original.total);
    expect(() => applyRentalContractPrices(original, { lineas: [], descuento: { tipo: 'monto', valor: rent + 1 } })).toThrow(/subtotal/);
  });

  it('rejects unknown concepts, duplicated lines, invalid prices and overflowing totals', () => {
    expect(() => applyRentalContractPrices(detail(), { lineas: [{ id: 'new-extra', precioUnitario: 1 }] })).toThrow(/no pertenece/);
    expect(() => applyRentalContractPrices(detail(), { lineas: [{ id: 'seguro', precioUnitario: 1 }, { id: 'seguro', precioUnitario: 2 }] })).toThrow(/No repitas/);
    expect(() => applyRentalContractPrices(detail(), { precioDiario: 999999999, lineas: [] })).toThrow(/máximo/);
    expect(() => applyRentalContractPrices(detail(), { lineas: [{ id: 'seguro', precioUnitario: -1, incluido: true }] })).toThrow(/máximo/);
  });

  it('edits the reservation with vehicle locks, existing availability checks and one price resolution', async () => {
    booking.detalle.origen = 'contrato_directo';
    await saveRentalContract(7, { revision: 1, campos: fields(), arriendo: input() }, 9);
    expect(db.vehicleFind.mock.invocationCallOrder[0]).toBeLessThan(db.bookingFind.mock.invocationCallOrder[0]);
    expect(db.availability).toHaveBeenCalledWith(12, expect.any(Date), expect.any(Date), expect.any(Date), tx, 7);
    expect(db.resolve).toHaveBeenCalledOnce(); expect(booking.detalle.origen).toBe('contrato_directo');
  });

  it('edits the locked booking without replacing its creation identity or existing client link', async () => {
    const originalRequestId = booking.requestId; booking.clientId = 81;
    await saveRentalContract(7, { revision: 1, campos: fields(), arriendo: { ...input(), requestId: '00000000-0000-4000-8000-000000000000' } }, 9);
    expect(booking.requestId).toBe(originalRequestId); expect(booking.clientId).toBe(81);
    expect(db.resolve).toHaveBeenCalledWith(expect.objectContaining({ requestId: originalRequestId, clientId: 81,
      lugarRetiroId: 'central', lugarDevolucionId: 'central' }), tx, expect.any(Object), true, true);
  });

  it('classifies business hours for convenio edits while retaining their daily-only pricing mode', async () => {
    booking.agreementClientId = 31; contract!.tipo = 'convenio';
    await saveRentalContract(7, { revision: 1, tipo: 'convenio', campos: fields(), arriendo: input() }, 9);
    expect(db.resolve).toHaveBeenCalledWith(expect.objectContaining({ lugarRetiroId: 'central', lugarDevolucionId: 'central' }),
      tx, expect.any(Object), false, true);
  });

  it.each(['retenida', 'liberada'] as const)('preserves %s guarantee data without revaluing from configuration', async (estado) => {
    contract!.garantiaEstado = estado;
    configuration.garantias = [];
    await expect(saveRentalContract(7, { revision: 1, campos: { ...fields(), montoGarantia: 1 } }, 9)).rejects.toMatchObject({ code: 'RENTAL_CONTRACT_GUARANTEE_RETAINED' });
    await expect(saveRentalContract(7, { revision: 1, campos: { ...fields(), notas: 'Editable antes de firmar' } }, 9))
      .resolves.toMatchObject({ revision: 2, campos: { montoGarantia: 300000, garantiaTarifaId: 'seguro-a', garantiaCategoriaId: 'sedan' } });
    expect(db.configuration).not.toHaveBeenCalled();
  });

  it('takes the draft guarantee amount from configuration even when the client sends a different amount', async () => {
    await expect(saveRentalContract(7, { revision: 1, campos: { ...fields(), montoGarantia: 22222 } }, 9))
      .resolves.toMatchObject({ campos: { montoGarantia: 300000 } });
  });
});

describe('Server business hours and actual pricing during draft edits', () => {
  const at = (local: string) => fromRentalLocalTime(local)!;
  const scheduleInput = (patch: Partial<CreateRentalReservation> = {}): CreateRentalReservation => ({
    ...input(), precioDiario: booking.detalle.precioDiario, configurationRevision: 1, horarioRetiro: 'normal', horarioDevolucion: 'normal', ...patch,
  });
  const saveSchedule = (arriendo: CreateRentalReservation, precios?: RentalContractPrices) => saveRentalContract(7, {
    revision: 1, campos: fields(), tipo: contract?.tipo ?? 'normal', arriendo, ...(precios ? { precios } : {}),
  }, 9);

  beforeEach(async () => {
    // Exercise the real resolver and shared calculation; all persistence stays mocked.
    const actual = await vi.importActual<typeof import('../rental.service.js')>('../rental.service.js');
    db.resolve.mockImplementation(actual.resolveRentalBookingDetails);
    db.vehicleFind.mockResolvedValue({ id: 12, patente: 'ABCD12', estadoOperativo: 'disponible',
      categoriaRentacar: 'sedan', marca: 'Toyota', modelo: 'Corolla' });
    db.tariffFind.mockResolvedValue({ tarifa: { tipoVehiculo: 'Sedan', precioDiario: 50000, seguro: 0, extra: 0, entrega: 0, devolucion: 0 } });
    db.configuration.mockImplementation(async () => ({ revision: 1, configuration }));
    configuration.horario = { feriados: [], dias: Object.fromEntries(
      ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'].map((day) => [day, { desde: '09:00', hasta: '18:00' }]),
    ) };
    configuration.lugares[0] = { id: 'central', nombre: 'Central', activo: true, entrega: 0, devolucion: 0,
      entregaFueraHorario: 12000, devolucionFueraHorario: 15000, entregaFeriado: 20000, devolucionFeriado: 25000 };
    booking.retiroAt = at('2030-01-07T10:00'); booking.devolucionAt = at('2030-01-08T16:00');
    booking.detalle = { ...detail(), precioDiario: 50000, dias: 2, cargos: {}, cargosDetalle: [], seguro: undefined,
      lugarRetiroId: 'central', lugarDevolucionId: 'central', horarioRetiro: 'normal', horarioDevolucion: 'normal', total: 100000 };
  });

  it.each(['normal', 'convenio'] as const)('saves normal, out-of-hours and holiday prices for %s using server times', async (tipo) => {
    if (tipo === 'convenio') booking.agreementClientId = 31;
    contract!.tipo = tipo;
    for (const [schedule, time, expected] of [
      ['fueraHorario', '21:15', 15000], ['feriado', '16:00', 25000], ['normal', '16:00', 0],
    ] as const) {
      configuration.horario!.feriados = schedule === 'feriado' ? ['2030-01-08'] : [];
      // The UI can send an old normal/outside classification; the server decides again.
      const arriendo = scheduleInput({ devolucionAt: at(`2030-01-08T${time}`).toISOString(),
        horarioDevolucion: schedule === 'normal' ? 'fueraHorario' : 'normal' });
      const result = await saveRentalContract(7, { revision: contract!.revision, campos: fields(), tipo, arriendo,
        precios: { precioDiario: 50000, lineas: [] } }, 9);
      expect(result.reserva.detalle).toMatchObject({ horarioRetiro: 'normal', horarioDevolucion: schedule,
        lugarRetiroId: 'central', lugarDevolucionId: 'central', total: 100000 + expected });
      expect(result.reserva.detalle.cargos.devolucion ?? 0).toBe(expected);
      if (expected) expect(result.reserva.detalle.cargosDetalle).toContainEqual(expect.objectContaining({
        conceptoId: 'devolucion', precioUnitario: expected, total: expected, cobro: 'unico', cantidad: 1,
      }));
      expect(db.resolve).toHaveBeenLastCalledWith(expect.objectContaining({ lugarRetiroId: 'central', lugarDevolucionId: 'central' }),
        tx, expect.any(Object), tipo !== 'convenio', true);
    }
    expect(db.vehicleFind.mock.invocationCallOrder[0]).toBeLessThan(db.bookingFind.mock.invocationCallOrder[0]);
  });

  it('applies pickup and dropoff out-of-hours prices independently from stale client schedules', async () => {
    const result = await saveSchedule(scheduleInput({ retiroAt: at('2030-01-07T21:15').toISOString(),
      devolucionAt: at('2030-01-08T21:15').toISOString() }));
    expect(result.reserva.detalle).toMatchObject({ horarioRetiro: 'fueraHorario', horarioDevolucion: 'fueraHorario',
      dias: 1, cargos: { entrega: 12000, devolucion: 15000 }, total: 77000 });
  });

  it('restores the normal inclusion after a scheduled special rate and preserves a subsequent negotiated price', async () => {
    db.tariffFind.mockResolvedValue({ tarifa: { tipoVehiculo: 'Sedan', precioDiario: 50000, seguro: 0, extra: 0,
      entrega: 0, devolucion: 6000, incluidos: ['devolucion'] } });
    configuration.lugares[0].devolucion = 8000;
    const outside = await saveSchedule(scheduleInput({ devolucionAt: at('2030-01-08T18:00').toISOString() }));
    expect(outside.reserva.detalle).toMatchObject({ cargos: { devolucion: 15000 }, total: 115000,
      cargosDetalle: [{ conceptoId: 'devolucion', precioUnitario: 15000, incluido: false, incluidoHorarioNormal: true }] });
    const normal = await saveRentalContract(7, { revision: 2, campos: fields(),
      arriendo: scheduleInput({ devolucionAt: at('2030-01-08T17:59').toISOString(), horarioDevolucion: 'fueraHorario' }) }, 9);
    expect(normal.reserva.detalle).toMatchObject({ cargos: { devolucion: 0 }, total: 100000,
      cargosDetalle: [{ incluido: true, precioReferencia: 8000 }] });
    const waived = applyRentalContractPrices(normal.reserva.detalle, { lineas: [{ id: 'devolucion', incluido: true, precioUnitario: 0 }] });
    expect(waived.cargosDetalle![0]).toMatchObject({ precioReferencia: 0, total: 0, incluido: true });
    const negotiated = await saveRentalContract(7, { revision: 3, campos: fields(),
      precios: { lineas: [{ id: 'devolucion', incluido: false, precioUnitario: 4321 }] } }, 9);
    expect(negotiated.reserva.detalle).toMatchObject({ cargos: { devolucion: 4321 }, total: 104321,
      cargosDetalle: [{ incluido: false, precioUnitario: 4321 }] });
    expect(negotiated.reserva.detalle.cargosDetalle![0].precioReferencia).toBeUndefined();
  });

  it('corrects a legacy included return at the same time and records a subsequent deliberate waiver', async () => {
    db.tariffFind.mockResolvedValue({ tarifa: { tipoVehiculo: 'Sedan', precioDiario: 50000, seguro: 0, extra: 0,
      entrega: 0, devolucion: 8000, incluidos: ['devolucion'] } });
    booking.devolucionAt = at('2030-01-08T21:15');
    booking.detalle = { ...booking.detalle, horarioDevolucion: 'fueraHorario', cargos: { devolucion: 0 },
      cargosDetalle: [{ conceptoId: 'devolucion', categoria: 'devolucion', nombre: 'Devolución', cobro: 'unico',
        cantidad: 1, incluido: true, precioUnitario: 0, precioReferencia: 8000, total: 0 }] };
    const arriendo = scheduleInput({ horarioDevolucion: 'fueraHorario', cargos: ['devolucion'] });
    const saved = await saveSchedule(arriendo);
    expect(saved.reserva.devolucionAt).toBe(arriendo.devolucionAt);
    expect(saved.reserva.detalle).toMatchObject({ total: 115000, cargos: { devolucion: 15000 },
      cargosDetalle: [{ precioUnitario: 15000, incluido: false, incluidoHorarioNormal: true }] });
    const waived = await saveRentalContract(7, { revision: 2, campos: fields(),
      precios: { lineas: [{ id: 'devolucion', precioUnitario: 15000, incluido: true }] } }, 9);
    expect(waived.reserva.detalle).toMatchObject({ total: 100000, cargos: { devolucion: 0 },
      cargosDetalle: [{ precioReferencia: 15000, incluido: true, incluidoHorarioNormal: true }] });
  });

  it('resolves a unique active legacy name despite accents, case and repeated spaces', async () => {
    configuration.lugares[0].nombre = 'Casa Central';
    const result = await saveSchedule(scheduleInput({ lugarRetiro: '  Cása   CENTRAL ', lugarDevolucion: '  CÁSA  central ',
      devolucionAt: at('2030-01-08T21:15').toISOString() }));
    expect(result.reserva.detalle).toMatchObject({ lugarRetiro: 'Casa Central', lugarRetiroId: 'central',
      lugarDevolucion: 'Casa Central', lugarDevolucionId: 'central', horarioDevolucion: 'fueraHorario', total: 115000 });
  });

  it.each(['unknown', 'ambiguous', 'inactive'] as const)('does not invent a location or surcharge for an %s legacy name', async (scenario) => {
    if (scenario === 'ambiguous') configuration.lugares.push({ ...configuration.lugares[0], id: 'central-2' });
    if (scenario === 'inactive') configuration.lugares[0].activo = false;
    const name = scenario === 'unknown' ? 'Ubicación no configurada' : 'Central';
    const result = await saveSchedule(scheduleInput({ lugarRetiro: name, lugarDevolucion: name,
      devolucionAt: at('2030-01-08T21:15').toISOString() }));
    expect(result.reserva.detalle).toMatchObject({ lugarRetiro: name, lugarDevolucion: name, cargos: {}, total: 100000 });
    expect(result.reserva.detalle.lugarRetiroId).toBeUndefined();
    expect(result.reserva.detalle.lugarDevolucionId).toBeUndefined();
    expect(db.resolve).toHaveBeenCalledWith(expect.objectContaining({ lugarRetiroId: null, lugarDevolucionId: null }), tx, expect.any(Object), true, true);
  });

  it('keeps explicit location IDs authoritative and rejects unavailable IDs without name fallback', async () => {
    const result = await saveSchedule(scheduleInput({ lugarRetiroId: 'central', lugarDevolucionId: 'central',
      lugarRetiro: 'Texto anterior', lugarDevolucion: 'Texto anterior', devolucionAt: at('2030-01-08T21:15').toISOString() }));
    expect(result.reserva.detalle).toMatchObject({ lugarDevolucion: 'Central', lugarDevolucionId: 'central', total: 115000 });
    await expect(saveRentalContract(7, { revision: 2, campos: fields(), arriendo: scheduleInput({ lugarDevolucionId: 'no-existe' }) }, 9))
      .rejects.toMatchObject({ statusCode: 409, message: 'El lugar seleccionado ya no está disponible' });
  });

  it.each(['edit', 'direct'] as const)('keeps legacy manual schedules without configured hours during %s', async (mode) => {
    delete configuration.horario;
    const arriendo = scheduleInput({ horarioRetiro: 'feriado', horarioDevolucion: 'fueraHorario' });
    if (mode === 'direct') contract = null;
    const result = mode === 'direct' ? await createDirectRentalContract({ arriendo, campos: fields() }, 9) : await saveSchedule(arriendo);
    expect(result.reserva.detalle).toMatchObject({ horarioRetiro: 'feriado', horarioDevolucion: 'fueraHorario',
      cargos: { entrega: 20000, devolucion: 15000 }, total: 135000 });
  });

  it.each([false, true])('preserves explicit price/inclusion overrides after automatic classification (included: %s)', async (incluido) => {
    const result = await saveSchedule(scheduleInput({ devolucionAt: at('2030-01-08T21:15').toISOString() }), {
      precioDiario: 45000, lineas: [{ id: 'devolucion', precioUnitario: 12345, incluido }],
    });
    expect(result.reserva.detalle).toMatchObject({ horarioDevolucion: 'fueraHorario', precioDiario: 45000,
      cargos: { devolucion: incluido ? 0 : 12345 }, total: 90000 + (incluido ? 0 : 12345) });
    expect(result.reserva.detalle.cargosDetalle).toContainEqual(expect.objectContaining({ conceptoId: 'devolucion',
      precioUnitario: 12345, incluido, cobro: 'unico', cantidad: 1, nombre: configuration.conceptos.find(({ id }) => id === 'devolucion')!.nombre }));
  });

  it('keeps saved prices and labels without a schedule edit despite current location rates changing', async () => {
    booking.detalle = { ...booking.detalle, horarioDevolucion: 'fueraHorario', cargos: { devolucion: 7000 }, total: 107000,
      cargosDetalle: [{ conceptoId: 'devolucion', categoria: 'devolucion', nombre: 'Nombre histórico', cantidad: 1,
        cobro: 'unico', precioUnitario: 7000, total: 7000 }] };
    const snapshot = structuredClone(booking.detalle);
    configuration.lugares[0].devolucionFueraHorario = 99999;
    const result = await saveRentalContract(7, { revision: 1, campos: fields(), precios: { lineas: [] } }, 9);
    expect(result.reserva.detalle).toMatchObject(snapshot);
    expect(result.reserva.detalle.impuestos).toEqual({ neto: 107000, iva: 20330, total: 127330 });
    expect(db.resolve).not.toHaveBeenCalled();
  });

  it.each(['signedAt', 'signedSnapshot', 'signatureSha256', 'signatureStorageKey'] as const)('never reclassifies or reprices a draft with persisted %s', async (key) => {
    Object.assign(contract!, { [key]: signedContract()[key] });
    const snapshot = structuredClone(booking.detalle);
    await expect(saveSchedule(scheduleInput({ devolucionAt: at('2030-01-08T21:15').toISOString() }), { lineas: [] }))
      .rejects.toMatchObject({ code: 'RENTAL_CONTRACT_IMMUTABLE' });
    expect(db.resolve).not.toHaveBeenCalled(); expect(db.availability).not.toHaveBeenCalled();
    expect(booking.update).not.toHaveBeenCalled(); expect(contract!.update).not.toHaveBeenCalled();
    expect(booking.detalle).toEqual(snapshot);
  });

  it.each(['normal', 'convenio'] as const)('already classifies hours when creating a direct %s contract', async (tipo) => {
    contract = null;
    if (tipo === 'convenio') booking.agreementClientId = 31;
    const arriendo = scheduleInput({ devolucionAt: at('2030-01-08T21:15').toISOString() });
    const result = await createDirectRentalContract({ tipo, arriendo, campos: fields(),
      ...(tipo === 'convenio' ? { agreementClientId: 31, tarifaMensual: 1000000 } : {}) }, 9);
    expect(result).toMatchObject({ estado: 'borrador', garantia: { estado: 'pendiente' }, firma: null,
      reserva: { detalle: { horarioDevolucion: 'fueraHorario', cargos: { devolucion: 15000 }, total: 115000 } } });
    expect(db.resolve).toHaveBeenCalledWith(expect.objectContaining({ devolucionAt: arriendo.devolucionAt,
      lugarRetiroId: 'central', lugarDevolucionId: 'central' }), tx, expect.any(Object), tipo !== 'convenio', true);
  });
});

describe('Office guarantee retention and release', () => {
  it('retains a saved positive guarantee with card data without deposit approval or revenue writes', async () => {
    await verifiedVoucher();
    contract!.campos.autorizacion = '';
    const result = await retainRentalContractGuarantee(7, 1, 9);
    expect(result).toMatchObject({ revision: 2, estado: 'borrador', garantia: { estado: 'retenida', monto: 300000 } });
    expect(contract).toMatchObject({ garantiaRetenidaPor: 9, garantiaRetenidaAt: expect.any(Date) });
    expect(db.balance).not.toHaveBeenCalled(); expect(booking.update).not.toHaveBeenCalled();
    expect(db.eventCreate).toHaveBeenCalledWith(expect.objectContaining({ kind: 'guarantee_retained' }), { transaction: tx });
  });

  it.each([
    { titularTarjeta: '' }, { marcaTarjeta: '' }, { ultimosCuatro: '' },
    { nombreDocumentoIdentidad: 'Otra persona' },
  ])('requires persisted complete retention data: %j', async (patch) => {
    contract!.campos = { ...fields(), ...patch };
    await expect(retainRentalContractGuarantee(7, 1, 9)).rejects.toMatchObject({ statusCode: 422 });
    expect(contract!.update).not.toHaveBeenCalled();
  });

  it('matches the scanned holder regardless of accents, order and case', async () => {
    await verifiedVoucher();
    contract!.campos = { ...fields(), nombreDocumentoIdentidad: 'Pérez, Ana', titularTarjeta: 'ANA PEREZ' };
    await expect(retainRentalContractGuarantee(7, 1, 9)).resolves.toMatchObject({ garantia: { estado: 'retenida' } });
  });

  it('requires a saved draft and allows guarantee retention once for a convenio', async () => {
    contract = null;
    await expect(retainRentalContractGuarantee(7, 0, 9)).rejects.toMatchObject({ statusCode: 409 });
    contract = savedContract({ tipo: 'convenio' });
    await verifiedVoucher();
    await expect(retainRentalContractGuarantee(7, 1, 9)).resolves.toMatchObject({ garantia: { estado: 'retenida' } });
    await expect(retainRentalContractGuarantee(7, 1, 9)).rejects.toMatchObject({ code: 'RENTAL_CONTRACT_REVISION' });
    await expect(retainRentalContractGuarantee(7, 2, 9)).rejects.toMatchObject({ statusCode: 409 });
  });

  it.each(['missing', 'unscanned', 'different', 'illegible', 'replaced'] as const)('blocks retention for a %s voucher', async (scenario) => {
    if (scenario !== 'missing') {
      if (scenario !== 'unscanned') await scanVoucher(scenario === 'different' ? 22222 : scenario === 'illegible' ? null : 300000);
      await saveRentalDocument(7, 'garantia_voucher', 0, upload(), 9);
      if (scenario === 'replaced') await saveRentalDocument(7, 'garantia_voucher', 1, upload(), 9);
    }
    await expect(retainRentalContractGuarantee(7, 1, 9)).rejects.toMatchObject({ code: 'RENTAL_CONTRACT_GUARANTEE_VOUCHER_REQUIRED' });
    expect(contract!.update).not.toHaveBeenCalled();
    expect(events.some((event) => event.kind === 'guarantee_retained')).toBe(false);
  });

  it.each(['manual', 'stored-zero', 'stored-null', 'no-id', 'wrong-id', 'wrong-category', 'no-category', 'unconfigured', 'changed', 'zero'] as const)(
    'rejects direct retention of a %s draft before accepting any voucher', async (scenario) => {
      await verifiedVoucher();
      if (scenario === 'manual') contract!.campos.montoGarantia = 22222;
      if (scenario === 'stored-zero') contract!.campos.montoGarantia = 0;
      if (scenario === 'stored-null') contract!.campos.montoGarantia = null;
      if (scenario === 'no-id') contract!.campos.garantiaTarifaId = null;
      if (scenario === 'wrong-id') contract!.campos.garantiaTarifaId = 'no-existe';
      if (scenario === 'wrong-category') contract!.campos.garantiaCategoriaId = 'van';
      if (scenario === 'no-category') booking.detalle.categoriaRentacar = null;
      if (scenario === 'unconfigured') configuration.garantias = [];
      if (scenario === 'changed') configuration.garantias![0].montosPorCategoria.sedan = 450000;
      if (scenario === 'zero') configuration.garantias![0].montosPorCategoria.sedan = 0;
      await expect(retainRentalContractGuarantee(7, 1, 9)).rejects.toMatchObject({ code: 'RENTAL_CONTRACT_GUARANTEE_STALE', message: expect.stringContaining('Guarda el borrador') });
      expect(contract!.update).not.toHaveBeenCalled();
    },
  );

  it('exposes the AI amount for the exact saved image despite JPEG normalization and only retains manually', async () => {
    await verifiedVoucher();
    const originalHash = createHash('sha256').update(image).digest('hex');
    const storedHash = createHash('sha256').update(files.get(documents[0].storageKey)!).digest('hex');
    expect(storedHash).not.toBe(originalHash);
    expect(events.filter((event) => ['document_saved', 'guarantee_voucher_scanned'].includes(event.kind)))
      .toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'document_saved', detail: expect.objectContaining({ sha256Original: originalHash, revision: 1 }) }),
        expect.objectContaining({ kind: 'guarantee_voucher_scanned', detail: expect.objectContaining({ sha256Original: originalHash, revisionDocumento: 1 }) })]));
    expect(contract!.garantiaEstado).toBe('pendiente');
    const detail = await getRentalContract(7, true);
    expect(detail.garantia?.voucher).toEqual({ estado: 'coincide', montoLeido: 300000, revisionDocumento: 1 });
    db.eventCreate.mockClear();
    await expect(retainRentalContractGuarantee(7, 1, 9)).resolves.toMatchObject({ garantia: { estado: 'retenida' } });
    expect(db.eventCreate).toHaveBeenCalledOnce();
    expect(db.eventCreate).toHaveBeenCalledWith(expect.objectContaining({ kind: 'guarantee_retained',
      detail: expect.objectContaining({ revisionDocumento: 1, montoLeido: 300000 }) }), { transaction: tx });
    expect(db.documentFind).toHaveBeenLastCalledWith(expect.objectContaining({ transaction: tx, lock: 'UPDATE' }));
  });

  it('keeps the same pending File verified after scan, upload, contract save and refetch', async () => {
    await saveRentalDocument(7, 'garantia_voucher', 0, upload(), 9);
    await scanVoucher();
    await saveRentalDocument(7, 'garantia_voucher', 1, upload(), 9);
    await saveRentalContract(7, { revision: 1, campos: fields() }, 9);
    const refreshed = await getRentalContract(7, true);
    expect(refreshed.revision).toBe(2);
    expect(refreshed.garantia?.voucher).toEqual({ estado: 'coincide', montoLeido: 300000, revisionDocumento: 2 });
    await expect(retainRentalContractGuarantee(7, 2, 9)).resolves.toMatchObject({ garantia: { estado: 'retenida' } });
  });

  it('requires a return and a zero authoritative balance for an open signed contract, without finalizing', async () => {
    contract = signedContract();
    await expect(releaseRentalContractGuarantee(7, 1, 'REF', 9)).rejects.toMatchObject({ statusCode: 409 });
    booking.devueltoAt = new Date();
    await expect(releaseRentalContractGuarantee(7, 1, 'REF', 9)).rejects.toMatchObject({ code: 'RENTAL_CONTRACT_BALANCE_PENDING' });
    expect(contract!.update).not.toHaveBeenCalled();
    db.balance.mockResolvedValue({ saldo: 0, total: 129000, pagado: 129000, depositoAplicado: 0, pagos: [], cargos: [] });
    const result = await releaseRentalContractGuarantee(7, 1, ' REF ', 9);
    expect(db.balance).toHaveBeenLastCalledWith(booking, contract, tx);
    expect(result).toMatchObject({ revision: 2, estado: 'devuelto_por_cobrar', garantia: { estado: 'liberada', referenciaLiberacion: 'REF' } });
    expect(contract).toMatchObject({ garantiaLiberadaPor: 9, garantiaLiberadaAt: expect.any(Date) });
    expect(contract!.estado).toBe('activo'); expect(getRentalContractState(booking, contract)).toBe('devuelto_por_cobrar');
  });

  it.each(['cancelled', 'explicit-no-show', 'confirmed-no-show-cutoff', 'annulled-state'] as const)(
    'releases a retained guarantee for an undelivered %s contract without requiring rental balance zero or changing its deposit', async (reason) => {
      contract = signedContract();
      booking.deposito = { monto: 50000, banco: 'Banco depósito', referencia: 'DEP-123' };
      booking.depositoConfirmadoAt = new Date();
      booking.depositoPerdidoAt = null;
      if (reason === 'cancelled') booking.canceladoAt = new Date();
      if (reason === 'explicit-no-show') {
        booking.noShowAt = new Date(); booking.depositoPerdidoAt = new Date();
      }
      if (reason === 'confirmed-no-show-cutoff') booking.retiroAt = new Date(Date.now() - 7200000);
      if (reason === 'annulled-state') contract.estado = 'anulado';
      const depositBefore = structuredClone({ deposito: booking.deposito, confirmadoAt: booking.depositoConfirmadoAt,
        perdidoAt: booking.depositoPerdidoAt, noShowAt: booking.noShowAt });
      const snapshotBefore = structuredClone(contract.signedSnapshot);
      const result = await releaseRentalContractGuarantee(7, 1, ' ANULACION-REF ', 9);
      expect(result).toMatchObject({ revision: 2, estado: 'anulado', balance: { saldo: 129000 },
        garantia: { estado: 'liberada', referenciaLiberacion: 'ANULACION-REF', monto: 300000 } });
      expect(contract).toMatchObject({ garantiaLiberadaPor: 9, garantiaLiberadaAt: expect.any(Date), garantiaLiberacionReferencia: 'ANULACION-REF' });
      expect(db.balance).toHaveBeenCalledWith(booking, contract, tx);
      expect(booking.update).not.toHaveBeenCalled();
      expect({ deposito: booking.deposito, confirmadoAt: booking.depositoConfirmadoAt,
        perdidoAt: booking.depositoPerdidoAt, noShowAt: booking.noShowAt }).toEqual(depositBefore);
      expect(contract.signedSnapshot).toEqual(snapshotBefore);
      expect(db.eventCreate).toHaveBeenCalledWith(expect.objectContaining({ kind: 'guarantee_released', actorId: 9,
        detail: { revision: 2, referencia: 'ANULACION-REF', estadoContrato: 'anulado', anuladoSinEntrega: true } }), { transaction: tx });
    },
  );

  it('also frees a retained guarantee if the undelivered draft was cancelled before signing', async () => {
    contract!.garantiaEstado = 'retenida'; booking.canceladoAt = new Date();
    await expect(releaseRentalContractGuarantee(7, 1, 'DRAFT-CANCELLED', 9)).resolves.toMatchObject({ estado: 'anulado', garantia: { estado: 'liberada' } });
    expect(contract!.signedAt).toBeNull(); expect(booking.update).not.toHaveBeenCalled();
  });

  it.each([false, true])('does not allow an annulled contract with a delivered vehicle to bypass the return/balance guards (returned: %s)', async (returned) => {
    contract = signedContract(); booking.canceladoAt = new Date(); booking.entregadoAt = new Date();
    if (returned) booking.devueltoAt = new Date();
    db.balance.mockResolvedValue({ saldo: 0 });
    await expect(releaseRentalContractGuarantee(7, 1, 'REF', 9)).rejects.toMatchObject({ statusCode: 409 });
    expect(contract!.update).not.toHaveBeenCalled(); expect(db.balance).not.toHaveBeenCalled(); expect(db.eventCreate).not.toHaveBeenCalled();
  });

  it.each(['pendiente', 'liberada'] as const)('rejects annulled guarantee release when the guarantee is %s', async (garantiaEstado) => {
    contract = signedContract(); contract.garantiaEstado = garantiaEstado; booking.canceladoAt = new Date();
    await expect(releaseRentalContractGuarantee(7, 1, 'REF', 9)).rejects.toMatchObject({ statusCode: 409 });
    expect(contract.update).not.toHaveBeenCalled(); expect(db.eventCreate).not.toHaveBeenCalled();
  });

  it('still requires a reference and current revision and prevents releasing the same annulled guarantee twice', async () => {
    contract = signedContract(); booking.canceladoAt = new Date();
    await expect(releaseRentalContractGuarantee(7, 1, '   ', 9)).rejects.toMatchObject({ statusCode: 400 });
    await expect(releaseRentalContractGuarantee(7, 1, 'A'.repeat(101), 9)).rejects.toMatchObject({ statusCode: 400 });
    await expect(releaseRentalContractGuarantee(7, 0, 'REF', 9)).rejects.toMatchObject({ code: 'RENTAL_CONTRACT_REVISION' });
    expect(contract!.update).not.toHaveBeenCalled(); expect(db.eventCreate).not.toHaveBeenCalled();
    await releaseRentalContractGuarantee(7, 1, 'REF', 9);
    await expect(releaseRentalContractGuarantee(7, 1, 'REF', 9)).rejects.toMatchObject({ code: 'RENTAL_CONTRACT_REVISION' });
    await expect(releaseRentalContractGuarantee(7, 2, 'OTHER', 9)).rejects.toMatchObject({ statusCode: 409 });
    expect(contract!.update).toHaveBeenCalledOnce(); expect(db.eventCreate).toHaveBeenCalledOnce();
  });
});

describe('Immutable signing and private signature retrieval', () => {
  it('requires a retained guarantee, an approved company for convenio, and no confirmed no-show', async () => {
    const sign = () => signRentalContract(7, { revision: 1, firma: signature, nombre: 'Firmante' }, 9);
    await expect(sign()).rejects.toMatchObject({ code: 'RENTAL_CONTRACT_GUARANTEE_REQUIRED' });
    contract!.garantiaEstado = 'retenida'; contract!.tipo = 'convenio';
    booking.clientId = null;
    await expect(sign()).rejects.toMatchObject({ code: 'RENTAL_AGREEMENT_APPROVAL_REQUIRED' });
    contract!.tipo = 'normal'; booking.retiroAt = new Date(Date.now() - 7200000); booking.depositoConfirmadoAt = new Date();
    await expect(sign()).rejects.toMatchObject({ code: 'RENTAL_CONTRACT_IMMUTABLE' });
    expect(db.store).not.toHaveBeenCalled();
  });

  it('signs an unpaid draft, freezes both booking and fields and stores canonical PNG with matching hash and audit', async () => {
    contract!.garantiaEstado = 'retenida';
    const result = await signRentalContract(7, { revision: 1, firma: signature, nombre: 'Firmante distinto' }, 9);
    const stored = files.get(contract!.signatureStorageKey!)!;
    expect(result).toMatchObject({ revision: 2, estado: 'activo', firma: { nombre: 'Cliente', sha256: createHash('sha256').update(stored).digest('hex') } });
    expect(contract).toMatchObject({ signedBy: 9, signedAt: expect.any(Date), estado: 'activo', revision: 2 });
    expect(result.firma.documentHash).toBe(hashRentalSignedSnapshot(contract!.signedSnapshot));
    expect(await readRentalContractSignature(7)).toEqual({ bytes: stored, mimeType: 'image/png' });
    const saved = structuredClone(result.signedSnapshot);
    booking.detalle.total = 1; contract!.campos.nombre = 'CAMBIADO SOLO EN EL MOCK';
    expect(contract!.signedSnapshot).toEqual(saved);
    const detail = await getRentalContract(7, true);
    expect(detail.firma).toMatchObject({ nombre: 'Cliente', sha256: result.firma.sha256, documentHash: result.firma.documentHash });
  });

  it('rejects a second signature without replacing stored evidence', async () => {
    contract!.garantiaEstado = 'retenida';
    await signRentalContract(7, { revision: 1, firma: signature, nombre: 'Firmante' }, 9);
    await expect(signRentalContract(7, { revision: 2, firma: signature, nombre: 'Otro' }, 9)).rejects.toMatchObject({ code: 'RENTAL_CONTRACT_IMMUTABLE' });
    expect(db.store).toHaveBeenCalledOnce(); expect(db.remove).not.toHaveBeenCalled();
  });

  it('locks the vehicle first and rechecks availability before activating an unsigned draft', async () => {
    contract!.garantiaEstado = 'retenida';
    db.availability.mockRejectedValue(new Error('overlapping active booking'));
    await expect(signRentalContract(7, { revision: 1, firma: signature, nombre: 'Firmante' }, 9)).rejects.toThrow('overlapping active booking');
    expect(db.vehicleFind.mock.invocationCallOrder[0]).toBeLessThan(db.bookingFind.mock.invocationCallOrder[0]);
    expect(db.availability).toHaveBeenCalledWith(12, booking.retiroAt, booking.devolucionAt, expect.any(Date), tx, 7);
    expect(db.store).not.toHaveBeenCalled(); expect(contract!.update).not.toHaveBeenCalled();
  });

  it('removes a newly uploaded signature if database/audit work fails', async () => {
    contract!.garantiaEstado = 'retenida'; db.eventCreate.mockRejectedValue(new Error('audit failed'));
    await expect(signRentalContract(7, { revision: 1, firma: signature, nombre: 'Firmante' }, 9)).rejects.toThrow('audit failed');
    expect(db.remove).toHaveBeenCalledWith(expect.stringMatching(/^rental-signatures\/7\/.+\.png$/), false);
    expect(files.size).toBe(0);
  });

  it('returns contract balance and private metadata, excluding private document entries and image URL for read-only users', async () => {
    contract = signedContract(); documents = [fileRow('tarjeta_credito'), fileRow('garantia_voucher'), fileRow('manual')];
    const result = await getRentalContract(7, false);
    expect(result.documentos.map(({ tipo }) => tipo)).toEqual(['manual']);
    expect(result.firma?.url).toBeUndefined(); expect(result.balance?.saldo).toBe(129000);
    expect(db.balance).toHaveBeenCalledWith(booking, contract);
  });
});

describe('Private card and financial documents', () => {
  it('requires a burn-masked image declaration for a credit card and rejects PDFs even with the flag', async () => {
    await expect(saveRentalDocument(7, 'tarjeta_credito', 0, upload(), 9)).rejects.toMatchObject({ code: 'RENTAL_CARD_MASK_REQUIRED' });
    await expect(saveRentalDocument(7, 'tarjeta_credito', 0, upload(Buffer.from('%PDF-1.7'), 'application/pdf'), 9, '1')).rejects.toMatchObject({ statusCode: 400 });
    expect(db.store).not.toHaveBeenCalled();
    await expect(saveRentalDocument(7, 'tarjeta_credito', 0, upload(), 9, '1')).resolves.toMatchObject({ tipo: 'tarjeta_credito', mimeType: 'image/jpeg', revision: 1 });
    expect(db.eventCreate).toHaveBeenCalledWith(expect.objectContaining({ detail: expect.objectContaining({ masked: true }) }), { transaction: tx });
  });

  it.each(['finalizado', 'anulado', 'devuelto_por_cobrar'] as const)('blocks document mutations in terminal state %s before storing anything', async (estado) => {
    contract!.estado = estado;
    await expect(saveRentalDocument(7, 'manual', 0, upload(), 9)).rejects.toMatchObject({ code: 'RENTAL_CONTRACT_DOCUMENTS_IMMUTABLE' });
    expect(db.store).not.toHaveBeenCalled();
  });

  it.each(['tarjeta_credito', 'garantia_voucher', 'contrato_firmado'] as const)('never overwrites signed financial evidence: %s', async (tipo) => {
    contract = signedContract(); documents = [fileRow(tipo)];
    await expect(saveRentalDocument(7, tipo, 1, upload(), 9, '1')).rejects.toMatchObject({ code: 'RENTAL_CONTRACT_DOCUMENTS_IMMUTABLE' });
    expect(db.store).not.toHaveBeenCalled(); expect(documents[0].update).not.toHaveBeenCalled();
  });

  it.each(['retenida', 'liberada'] as const)('never replaces an existing voucher after the guarantee is %s, even before signing', async (estado) => {
    contract!.garantiaEstado = estado; documents = [fileRow('garantia_voucher')];
    await expect(saveRentalDocument(7, 'garantia_voucher', 1, upload(), 9)).rejects.toMatchObject({ code: 'RENTAL_CONTRACT_DOCUMENTS_IMMUTABLE' });
    expect(db.store).not.toHaveBeenCalled(); expect(documents[0].update).not.toHaveBeenCalled();
  });

  it('allows a historical retained contract to attach its first missing voucher without revalidation', async () => {
    contract = signedContract(); configuration.garantias = [];
    await expect(saveRentalDocument(7, 'garantia_voucher', 0, upload(), 9)).resolves.toMatchObject({ revision: 1 });
    expect(db.configuration).not.toHaveBeenCalled();
  });

  it('retains replaced draft files for history and removes failed new uploads only', async () => {
    documents = [fileRow('manual')];
    await saveRentalDocument(7, 'manual', 1, upload(), 9);
    expect(db.remove).toHaveBeenCalledWith('old/manual.jpg');
    db.documentCreate.mockRejectedValue(new Error('write failed'));
    await expect(saveRentalDocument(7, 'garantia_voucher', 0, upload(), 9)).rejects.toThrow('write failed');
    expect(db.remove).toHaveBeenLastCalledWith(expect.stringMatching(/^rental-documents\/7\//), false);
  });
});

describe('Direct contracts remain unsigned drafts', () => {
  it('persists the normal draft and pending guarantee with the original booking creation flow', async () => {
    const tipo = 'normal';
    contract = null;
    const result = await createDirectRentalContract({ arriendo: input(), campos: fields(), tipo }, 9);
    expect(result).toMatchObject({ tipo, estado: 'borrador', garantia: { estado: 'pendiente' }, firma: null, revision: 1 });
    expect(db.createBooking).toHaveBeenCalledOnce();
    expect(db.createBooking).toHaveBeenCalledWith(expect.any(Object), 9, tx, expect.objectContaining({ origen: 'contrato_directo' }));
    expect(db.eventCreate).toHaveBeenCalledWith(expect.objectContaining({ kind: 'contract_created', detail: expect.objectContaining({ tipo }) }), { transaction: tx });
    expect(db.store).not.toHaveBeenCalled();
  });

  it('rejects a convenio draft without a linked company', async () => {
    await expect(createDirectRentalContract({ arriendo: { ...input(), clientId: null }, tipo: 'convenio', tarifaMensual: 100000 }, 9))
      .rejects.toMatchObject({ code: 'RENTAL_AGREEMENT_APPROVAL_REQUIRED' });
    expect(db.createBooking).not.toHaveBeenCalled();
  });

  it('reuses the existing direct draft on a retry without repeating creation or its email flow', async () => {
    await createDirectRentalContract({ arriendo: input() }, 9);
    db.bookingOne.mockResolvedValue(booking);
    const result = await createDirectRentalContract({ arriendo: input() }, 9);
    expect(result.revision).toBe(1); expect(db.createBooking).toHaveBeenCalledOnce(); expect(db.contractCreate).toHaveBeenCalledOnce();
  });
});
