import { getQuotationTaxBreakdown, rentalVehicleRateAssignmentSchema, resolveRentalTariff, withRentalTax } from '@unithor/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { phase2Configuration, phase2ContractFields, phase2Detail, phase2Input, phase2LegacyTariff } from './rental-phase2.fixtures.js';
import { createDirectRentalContract } from '../rental-direct-contract.service.js';
import { convertRentalQuotation, createRentalQuotation, exportRentalQuotations, updateRentalQuotation } from '../rental-quotation.service.js';
import { createRentalBooking, createRentalBookingInTransaction, exportRentalBookings, listRentalVehicles, rentalTariffRevision, resolveRentalBookingDetails, serializeRentalBooking, setRentalTariff } from '../rental.service.js';

import type { RentalBooking } from '../../models/Rental.js';
import type { CreateRentalReservation, RentalBookingDetails, RentalConfigurationRecord, RentalTariff } from '@unithor/shared';
import type { Transaction } from 'sequelize';

const db = vi.hoisted(() => ({
  transaction: vi.fn(), vehicleFind: vi.fn(), vehicleAll: vi.fn(), tariffFind: vi.fn(), tariffAll: vi.fn(), tariffUpsert: vi.fn(),
  bookingOne: vi.fn(), bookingCreate: vi.fn(), bookingFind: vi.fn(), bookingAll: vi.fn(),
  quoteOne: vi.fn(), quoteCreate: vi.fn(), quoteFind: vi.fn(), quoteAll: vi.fn(),
  clientFind: vi.fn(), configuration: vi.fn(), enqueue: vi.fn(), excel: vi.fn(), contractCreate: vi.fn(), contractFind: vi.fn(),
  getContract: vi.fn(), initialContract: vi.fn(), contractEventCreate: vi.fn(),
  categoryImages: vi.fn(), uf: vi.fn(),
}));
vi.mock('../../config/database.js', () => ({ sequelize: { transaction: db.transaction, literal: (value: string) => value } }));
vi.mock('../../models/FleetVehicle.js', () => ({ FleetVehicle: { findByPk: db.vehicleFind, findAll: db.vehicleAll } }));
vi.mock('../../models/Rental.js', () => ({
  RentalVehicleTariff: { findByPk: db.tariffFind, findAll: db.tariffAll, upsert: db.tariffUpsert },
  RentalBooking: { findByPk: db.bookingFind, findOne: db.bookingOne, findAll: db.bookingAll, create: db.bookingCreate },
}));
vi.mock('../../models/RentalQuotation.js', () => ({ RentalQuotation: { findByPk: db.quoteFind, findOne: db.quoteOne, findAll: db.quoteAll, create: db.quoteCreate } }));
vi.mock('../../models/RentalCategoryImage.js', () => ({ RentalCategoryImage: { findAll: db.categoryImages } }));
vi.mock('../../models/RentalContract.js', () => ({ RentalContract: { findByPk: db.contractFind, create: db.contractCreate } }));
vi.mock('../../models/RentalContractFinance.js', () => ({ RentalContractEvent: { create: db.contractEventCreate } }));
vi.mock('../../models/Client.js', () => ({ Client: { findByPk: db.clientFind } }));
vi.mock('../rental-configuration.service.js', () => ({ getRentalConfiguration: db.configuration }));
vi.mock('../rental-uf.service.js', () => ({ getRentalUf: db.uf }));
vi.mock('../rental-contract.service.js', () => ({ getRentalContract: db.getContract, initialRentalContractFields: db.initialContract }));
vi.mock('../customer-email-queue.service.js', () => ({ enqueueCustomerEmail: db.enqueue }));
vi.mock('../exports/export-renderer.service.js', () => ({ generateListExportExcel: db.excel }));
vi.mock('../file-storage.service.js', () => ({ readStoredFile: vi.fn() }));
vi.mock('../rental-resource.service.js', () => ({ snapshotRentalResources: vi.fn(), validateRentalResourceSelection: vi.fn() }));
vi.mock('../workshop-personnel.service.js', () => ({ getCivilDayRange: vi.fn() }));

const tx = { LOCK: { UPDATE: 'UPDATE', SHARE: 'SHARE' } } as Transaction;
const vehicle = () => ({
  id: 7, patente: 'ABCD12', marca: 'Toyota', modelo: 'Corolla', sucursal: 'Central', estadoOperativo: 'disponible',
  fotoStorageKey: 'private/photo.webp', categoriaRentacar: 'sedan', propietario: 'PRIVATE OWNER',
});
const assignment = (patch = {}) => rentalVehicleRateAssignmentSchema.parse({ version: 2, tipoVehiculo: 'SUV', ...patch });
const quoteStub = (input: CreateRentalReservation, detalle: RentalBookingDetails) => {
  const row = {
    id: 31, requestId: input.requestId, revision: 1, input, detalle, fleetVehicleId: input.fleetVehicleId,
    clientId: null, createdBy: 5, reservationId: null as number | null, cancelledAt: null,
    createdAt: new Date(), updatedAt: new Date(), update: vi.fn(),
  };
  row.update.mockImplementation(async (patch) => Object.assign(row, patch));
  return row;
};
let configuration: RentalConfigurationRecord;
let savedBooking: RentalBooking | null;
let savedQuote: ReturnType<typeof quoteStub> | null;

beforeEach(() => {
  vi.resetAllMocks();
  savedBooking = null; savedQuote = null;
  configuration = { revision: 1, configuration: phase2Configuration(), updatedAt: new Date().toISOString(), updatedBy: null };
  db.transaction.mockImplementation(async (options, callback) => (typeof options === 'function' ? options : callback)(tx));
  db.configuration.mockImplementation(async () => configuration);
  db.vehicleFind.mockResolvedValue(vehicle()); db.vehicleAll.mockResolvedValue([vehicle()]);
  db.tariffFind.mockResolvedValue(null); db.tariffAll.mockResolvedValue([]); db.bookingOne.mockResolvedValue(null);
  db.clientFind.mockResolvedValue({ id: 1 }); db.quoteOne.mockResolvedValue(null);
  db.categoryImages.mockResolvedValue([]);
  db.bookingCreate.mockImplementation(async (data) => {
    savedBooking = { ...data, id: 73, createdAt: new Date(), entregadoAt: null, devueltoAt: null, canceladoAt: null } as RentalBooking;
    return savedBooking;
  });
  db.bookingFind.mockImplementation(async () => savedBooking);
  db.quoteCreate.mockImplementation(async ({ input, detalle }) => { savedQuote = quoteStub(input, detalle); return savedQuote; });
  db.quoteFind.mockImplementation(async () => savedQuote);
  db.initialContract.mockResolvedValue(phase2ContractFields());
  db.getContract.mockImplementation(async () => ({ reserva: serializeRentalBooking(savedBooking!) }));
  db.excel.mockResolvedValue(Buffer.from('xlsx'));
});

describe('Category pricing in Rental API services', () => {
  it('lists a category plan without a per-vehicle row, exposes its tiers and projects public fleet fields', async () => {
    const [result] = await listRentalVehicles();
    expect(result).toMatchObject({ categoriaRentacar: 'sedan', categoriaRentacarNombre: 'SEDAN', tarifa: { precioDiario: 45000, precioBase: 10000, factor: 4.5, tramos: configuration.configuration.tarifas[0].tramos } });
    expect(result!.tariffRevision).toBe(rentalTariffRevision(result!.tarifa!));
    expect(JSON.stringify(result)).not.toMatch(/PRIVATE OWNER|private\/photo|propietario/);
    expect(db.vehicleAll.mock.calls[0][0].attributes).toContain('categoriaRentacar');
    expect(db.vehicleAll.mock.calls[0][0].attributes).not.toContain('propietario');
  });

  it('keeps unassigned and unknown categories unpriced without inventing an individual assignment', async () => {
    db.vehicleAll.mockResolvedValue([{ ...vehicle(), categoriaRentacar: null }, { ...vehicle(), id: 8, categoriaRentacar: 'unknown' }]);
    const results = await listRentalVehicles();
    expect(results.map(({ tarifa }) => tarifa)).toEqual([null, null]);
    expect(db.tariffUpsert).not.toHaveBeenCalled();
  });

  it('uses Fleet category even when the assignment has a different legacy vehicle type', async () => {
    const result = await setRentalTariff(7, assignment());
    expect(result).toMatchObject({ tarifaId: 'sedan-plan', categoriaRentacar: 'sedan', precioDiario: 45000 });
    expect(db.tariffUpsert).toHaveBeenCalledOnce();
  });

  it.each(['missing', 'inactive', 'other-category'] as const)('rejects an explicit %s card before persisting', async (scenario) => {
    const card = configuration.configuration.tarifas[0];
    if (scenario === 'inactive') card.activa = false;
    if (scenario === 'other-category') card.categoriaRentacar = 'suv-m';
    await expect(setRentalTariff(7, assignment({ tarifaId: scenario === 'missing' ? 'missing' : card.id, precioDiario: 123 }))).rejects.toMatchObject({ statusCode: 422 });
    expect(db.tariffUpsert).not.toHaveBeenCalled();
  });

  it('preserves explicit per-vehicle and legacy prices despite a new category plan', async () => {
    const overridden = await setRentalTariff(7, assignment({ precioDiario: 33000, conceptos: { extra: 999 } }));
    expect(overridden).toMatchObject({ precioDiario: 33000, extra: 999, precioDiarioExcepcion: true });
    expect(overridden.tramos).toBeUndefined();
    const legacy = await setRentalTariff(7, phase2LegacyTariff());
    expect(legacy).toMatchObject({ precioDiario: 36000, tarifaModo: 'propia', categoriaRentacar: 'sedan' });
    expect(legacy.seguroIncluidoId).toBeUndefined();
  });

  it('keeps the daily input editable and snapshots category-specific coverage prices', async () => {
    const detail = await resolveRentalBookingDetails(phase2Input(), tx);
    expect(detail).toMatchObject({
      precioDiario: 12345, dias: 3, categoriaRentacar: 'sedan', categoriaRentacarNombre: 'SEDAN', total: 46035,
      cargos: { seguro: 9000 }, seguro: { id: 'full', nombre: 'Cobertura completa guardada', precioUnitario: 3000, total: 9000, incluido: false, cobro: 'diario', deducible: '10 UF' },
    });
    expect(db.configuration).toHaveBeenCalledOnce();
    expect(JSON.stringify(detail)).not.toContain('PRIVATE OWNER');
  });

  it('uses a unique active location name for legacy requests and ignores ambiguous or unknown names', async () => {
    const config = configuration.configuration;
    config.horario = { dias: {}, feriados: [] };
    Object.assign(config.lugares[0], { entrega: 3000, entregaFueraHorario: 12000, devolucionFueraHorario: 25000 });
    const input = phase2Input({ lugarRetiro: ' Céntral ', lugarDevolucion: 'Otra dirección', horarioRetiro: 'normal' });
    const detail = await resolveRentalBookingDetails(input, tx);
    expect(detail).toMatchObject({ lugarRetiroId: 'central', lugarRetiro: 'Central', horarioRetiro: 'fueraHorario', total: 58035 });
    expect(detail.cargos).toEqual({ entrega: 12000, seguro: 9000 });
    expect(detail.lugarDevolucionId).toBeUndefined();
    config.lugares.push({ ...config.lugares[0], id: 'segunda' });
    expect((await resolveRentalBookingDetails(input, tx)).cargos).toEqual({ seguro: 9000 });
  });

  it('keeps weekly prices and duration suggestions from automatically reducing a new booking', async () => {
    const card = configuration.configuration.tarifas[0];
    card.precioSemanal = 1;
    card.descuentos = [{ desdeDias: 1, hastaDias: null, tipo: 'porcentaje', valor: 50 }];
    const input = phase2Input({ precioDiario: 45000 });
    const detail = await resolveRentalBookingDetails(input, tx);
    expect(detail.total).toBe(144000);
    expect(detail.descuento).toBeUndefined();
    expect(detail.renta).toBeUndefined();
  });

  it('applies a manually selected discount only to rent and adds IVA after extras', async () => {
    const detail = await resolveRentalBookingDetails(phase2Input({ precioDiario: 45000, descuento: { tipo: 'porcentaje', valor: 10 } }), tx);
    expect(detail).toMatchObject({ total: 130500, descuento: { tipo: 'porcentaje', valor: 10, monto: 13500 }, cargos: { seguro: 9000 },
      impuestos: { neto: 130500, iva: 24795, total: 155295 } });
    await expect(resolveRentalBookingDetails(phase2Input({ descuento: { tipo: 'monto', valor: 40000 } }), tx))
      .rejects.toMatchObject({ statusCode: 422 });
  });

  it('does not read configuration for an already stale legacy tariff', async () => {
    db.tariffFind.mockResolvedValue({ tarifa: phase2LegacyTariff() });
    await expect(resolveRentalBookingDetails(phase2Input({ tariffRevision: '0'.repeat(64) }), tx)).rejects.toMatchObject({ code: 'RENTAL_TARIFF_CHANGED' });
    expect(db.configuration).not.toHaveBeenCalled();
  });
});

describe('Insurance validation through the API pricing boundary', () => {
  it.each(['missing', 'inactive', 'wrong-category'] as const)('rejects %s insurance', async (scenario) => {
    if (scenario === 'inactive') configuration.configuration.seguros[1].activo = false;
    const id = scenario === 'missing' ? 'unknown' : scenario === 'wrong-category' ? 'suv-cover' : 'full';
    await expect(resolveRentalBookingDetails(phase2Input({ seguroId: id }), tx)).rejects.toMatchObject({ statusCode: 422 });
    expect(db.bookingCreate).not.toHaveBeenCalled();
  });

  it.each([null, undefined])('requires a selected insurance when mandatory without an included plan (%s)', async (seguroId) => {
    configuration.configuration.tarifas[0].seguroIncluidoId = null;
    await expect(resolveRentalBookingDetails(phase2Input({ seguroId }), tx)).rejects.toMatchObject({ statusCode: 422 });
  });

  it('stores free included coverage without requiring the optional configuration revision', async () => {
    const detail = await resolveRentalBookingDetails(phase2Input({ seguroId: undefined, configurationRevision: undefined }), tx);
    expect(detail).toMatchObject({ cargos: { seguro: 0 }, total: 37035, seguro: { id: 'basic', incluido: true, precioUnitario: 2000, total: 0 } });
  });

  it('stores a zero-priced optional policy without confusing it with a changed legacy fee', async () => {
    configuration.configuration.seguros[1].preciosPorCategoria = { sedan: 0 };
    const detail = await resolveRentalBookingDetails(phase2Input({ configurationRevision: undefined }), tx);
    expect(detail.seguro).toMatchObject({ id: 'full', incluido: false, total: 0, precioUnitario: 0 });
    expect(detail.total).toBe(37035);
  });

  it('rejects double insurance through either a legacy checkbox or an insurance-category extra', async () => {
    await expect(resolveRentalBookingDetails(phase2Input({ cargos: ['seguro'] }), tx)).rejects.toMatchObject({ statusCode: 422 });
    configuration.configuration.conceptos.push({ id: 'other_cover', nombre: 'Otro seguro', categoria: 'seguro', precio: 1000, cobro: 'unico', activo: true });
    await expect(resolveRentalBookingDetails(phase2Input({ extras: [{ conceptoId: 'other_cover', cantidad: 1 }] }), tx)).rejects.toMatchObject({ statusCode: 422 });
  });

  it('retains the legacy insurance fee for catalogs without insurance types', async () => {
    configuration.configuration.seguros = [];
    db.tariffFind.mockResolvedValue({ tarifa: phase2LegacyTariff() });
    const detail = await resolveRentalBookingDetails(phase2Input({ seguroId: undefined, cargos: ['seguro'] }), tx);
    expect(detail.cargos).toEqual({ seguro: 1500 });
    expect(detail.seguro).toBeUndefined();
  });
});

describe('Rental tariff revision tokens', () => {
  it.each([
    { tipoVehiculo: 'Nuevo tipo' }, { categoriaRentacar: 'suv-m' }, { tamano: 'XL' },
    { tramos: [{ desdeDias: 1, hastaDias: null, precioDiario: 1 }] }, { seguroIncluidoId: 'full' },
    { descuentos: [{ desdeDias: 1, hastaDias: null, tipo: 'porcentaje', valor: 10 }] },
    { seguroObligatorio: false }, { precioBase: 20000, factor: 2.25 },
  ] as Partial<RentalTariff>[])('changes for operational fields: %j', (patch) => {
    const tariff = resolveRentalTariff(configuration.configuration, undefined, 'sedan')!;
    expect(rentalTariffRevision({ ...tariff, ...patch })).not.toBe(rentalTariffRevision(tariff));
  });

  it('is stable across JSON object key order and unordered included concepts', () => {
    const first = { ...phase2LegacyTariff(), conceptos: { extra: 1, seguro: 2 }, incluidos: ['extra', 'seguro'], tramos: [{ desdeDias: 1, hastaDias: null, precioDiario: 2 }] };
    const second = { ...first, conceptos: { seguro: 2, extra: 1 }, incluidos: ['seguro', 'extra'], tramos: [{ precioDiario: 2, hastaDias: null, desdeDias: 1 }] };
    expect(rentalTariffRevision(first)).toBe(rentalTariffRevision(second));
  });
});

describe('Frozen quotations, direct contracts and saved exports', () => {
  it.each(['quote', 'reservation', 'direct'] as const)('uses Chilean special rates instead of the included normal services for a %s', async (mode) => {
    const config = configuration.configuration;
    config.tarifas[0].incluidos = ['entrega', 'devolucion'];
    config.horario = { dias: { lunes: { desde: '09:00', hasta: '18:00' } }, feriados: ['2030-01-08'] };
    Object.assign(config.lugares[0], { entrega: 8000, devolucion: 10000,
      entregaFueraHorario: 12000, devolucionFueraHorario: 15000, devolucionFeriado: 25000 });
    const input = phase2Input({ lugarRetiroId: 'central', lugarDevolucionId: 'central', horarioRetiro: 'normal',
      horarioDevolucion: 'normal', retiroAt: '2030-01-07T21:00:00.000Z', devolucionAt: '2030-01-09T00:15:00.000Z',
      precioDiario: 50000, cargos: ['entrega'], descuento: { tipo: 'porcentaje', valor: 10 } });
    if (mode === 'direct') await createDirectRentalContract({ arriendo: input }, 5);
    else if (mode === 'reservation') await createRentalBooking(input, 5);
    else await createRentalQuotation(input, 5);
    const detail = mode === 'quote' ? savedQuote!.detalle : savedBooking!.detalle;
    expect(detail).toMatchObject({ dias: 2, horarioRetiro: 'fueraHorario', horarioDevolucion: 'feriado',
      cargos: { entrega: 12000, devolucion: 25000, seguro: 6000 }, descuento: { monto: 10000 },
      total: 133000, impuestos: getQuotationTaxBreakdown(133000) });
    expect(detail.cargosDetalle).toHaveLength(2);
    if (mode === 'quote') {
      config.lugares[0].devolucionFeriado = 99999;
      const converted = await convertRentalQuotation(savedQuote!.id, 1, 5);
      expect(converted.detalle).toEqual(detail);
    }
  });

  it('converts and retries a quote with exactly its saved coverage and prices after config changes', async () => {
    const quote = await createRentalQuotation(phase2Input({ descuento: { tipo: 'porcentaje', valor: 10 } }), 5);
    expect(quote.input.seguroId).toBe('full');
    expect(quote.detalle.descuento).toEqual({ tipo: 'porcentaje', valor: 10, monto: 3704 });
    configuration.revision = 2;
    configuration.configuration.tarifas = [];
    configuration.configuration.categorias[0].nombre = 'NEW CATEGORY';
    configuration.configuration.seguros[1].activo = false;
    db.configuration.mockRejectedValue(new Error('Conversion must not load configuration'));
    const result = await convertRentalQuotation(quote.id, 1, 5);
    expect(result.detalle).toEqual(quote.detalle);
    expect(db.configuration).toHaveBeenCalledOnce();
    expect(await convertRentalQuotation(quote.id, 1, 5)).toEqual(result);
    expect(db.bookingCreate).toHaveBeenCalledOnce(); expect(db.enqueue).toHaveBeenCalledOnce();
  });

  it('recalculates current insurance and daily prices only when explicitly editing a quote', async () => {
    const quote = await createRentalQuotation(phase2Input(), 5);
    configuration.revision = 2;
    configuration.configuration.seguros[1].nombre = 'Updated coverage';
    configuration.configuration.seguros[1].preciosPorCategoria = { sedan: 6000 };
    const result = await updateRentalQuotation(quote.id, { revision: 1, input: { ...quote.input, configurationRevision: 2, precioDiario: 22222 } });
    expect(result.detalle).toMatchObject({ precioDiario: 22222, total: 84666, seguro: { nombre: 'Updated coverage', total: 18000 } });
    expect(quote.detalle.seguro!.nombre).toBe('Cobertura completa guardada');
  });

  it('forwards seguroId through direct contracts and retains the frozen detail without a second price lookup', async () => {
    await createDirectRentalContract({ arriendo: phase2Input({ lugarRetiroId: 'central', lugarDevolucionId: 'central' }) }, 5);
    expect(savedBooking!.detalle).toMatchObject({ origen: 'contrato_directo', seguro: { id: 'full', total: 9000 }, categoriaRentacar: 'sedan', total: 46035 });
    expect(db.configuration).toHaveBeenCalledOnce(); expect(db.contractCreate).toHaveBeenCalledOnce();
  });

  it('carries a manually applied fixed discount into a direct contract exactly once', async () => {
    await createDirectRentalContract({ arriendo: phase2Input({ descuento: { tipo: 'monto', valor: 10000 } }) }, 5);
    expect(savedBooking!.detalle).toMatchObject({ total: 36035, descuento: { tipo: 'monto', valor: 10000, monto: 10000 },
      impuestos: getQuotationTaxBreakdown(36035) });
  });

  it.each(['normal', 'direct'] as const)('captures category images and net/tax metadata when creating a %s reservation', async (mode) => {
    db.categoryImages.mockResolvedValue([{ id: 'saved-image', categoryId: 'sedan', nombre: 'Imagen guardada' }]);
    if (mode === 'direct') await createDirectRentalContract({ arriendo: phase2Input() }, 5);
    else await createRentalBooking(phase2Input(), 5);
    expect(savedBooking!.detalle).toMatchObject({ total: 46035, impuestos: getQuotationTaxBreakdown(46035),
      imagenesReferenciales: [{ id: 'saved-image', categoryId: 'sedan', nombre: 'Imagen guardada' }] });
    expect(db.categoryImages).toHaveBeenCalledWith(expect.objectContaining({ transaction: tx, where: { categoryId: 'sedan', archivedAt: null } }));
    const code = serializeRentalBooking(savedBooking!).codigo;
    expect(db.enqueue).toHaveBeenCalledWith(expect.objectContaining({
      subject: `ACCIÓN REQUERIDA: Reserva no confirmada | ${code} | UNITHOR`,
      payload: { rentalState: 'pendiente', message: expect.stringContaining('depósito de $40.000') },
    }), tx);
  });

  it('preserves quotation image identifiers on conversion even after category images change', async () => {
    db.categoryImages.mockResolvedValue([{ id: 'quoted-image', categoryId: 'sedan', nombre: 'Foto cotizada' }]);
    const quote = await createRentalQuotation(phase2Input(), 5);
    db.categoryImages.mockRejectedValue(new Error('Conversion must keep saved image metadata'));
    const reservation = await convertRentalQuotation(quote.id, quote.revision, 5);
    expect(reservation.detalle.imagenesReferenciales).toEqual(quote.detalle.imagenesReferenciales);
    expect(reservation.detalle.total).toBe(quote.detalle.total);
    expect(reservation.detalle.impuestos).toEqual(getQuotationTaxBreakdown(quote.detalle.total));
    expect(db.categoryImages).toHaveBeenCalledOnce();
  });

  it('refreshes existing tax metadata together with UF without changing frozen reference images', async () => {
    const frozen = withRentalTax({ ...phase2Detail(), dias: 31, precioDiario: 50000, cargos: {}, seguro: undefined,
      uf: { fecha: '2020-01-01', valor: 40000 }, total: 450000,
      renta: { meses: 1, semanas: 0, dias: 1, precioDiario: 50000, precioSemanal: null, precioMensualUF: 10,
        uf: { fecha: '2020-01-01', valor: 40000 }, subtotal: 450000 },
      imagenesReferenciales: [{ id: 'frozen', categoryId: 'sedan', nombre: 'Foto', url: '/saved-image' }],
    });
    const start = Date.now() + 86400000;
    db.uf.mockResolvedValue({ fecha: '2030-01-01', valor: 41000 });
    const reservation = await createRentalBookingInTransaction(phase2Input({ retiroAt: new Date(start).toISOString(),
      devolucionAt: new Date(start + 31 * 86400000).toISOString() }), 5, tx, frozen);
    expect(reservation.detalle).toMatchObject({ total: 460000, impuestos: getQuotationTaxBreakdown(460000),
      renta: { subtotal: 460000 }, imagenesReferenciales: frozen.imagenesReferenciales });
    expect(frozen.total).toBe(450000); expect(frozen.impuestos).toEqual(getQuotationTaxBreakdown(450000));
    expect(db.categoryImages).not.toHaveBeenCalled();
  });

  it('does not attach normal rental tax metadata to a separately agreed monthly convenio', async () => {
    const frozen = withRentalTax(phase2Detail({ dias: 3, tarifaMensual: 500000 }));
    await createRentalBookingInTransaction(phase2Input(), 5, tx, frozen, { enviarCorreo: false, agreementClientId: 9 });
    expect(savedBooking!.detalle.total).toBe(frozen.total);
    expect(savedBooking!.detalle.impuestos).toBeUndefined(); expect(db.enqueue).not.toHaveBeenCalled();
  });

  it('exports booking and quotation category/insurance labels, zero amounts and coverage from saved details', async () => {
    const reservation = await createRentalBooking(phase2Input({ seguroId: 'basic' }), 5);
    await createRentalQuotation(phase2Input({ seguroId: 'basic' }), 5);
    configuration.configuration.categorias[0].nombre = 'CURRENT CATEGORY';
    configuration.configuration.seguros[0].nombre = 'CURRENT INSURANCE';
    db.bookingAll.mockResolvedValue([savedBooking]); db.quoteAll.mockResolvedValue([savedQuote]);
    await exportRentalBookings({ page: 1 }); await exportRentalQuotations({ page: 1 });
    for (const [dataset] of db.excel.mock.calls) {
      expect(dataset.tables[0].rows[0]).toMatchObject({
        categoriaRentacar: reservation.detalle.categoriaRentacarNombre, seguro: reservation.detalle.seguro!.nombre,
        seguroTotal: 0, seguroCobro: 'Único por arriendo', seguroIncluido: 'Sí', seguroCobertura: reservation.detalle.seguro!.descripcion,
      });
      expect(JSON.stringify(dataset)).not.toMatch(/CURRENT CATEGORY|CURRENT INSURANCE|PRIVATE OWNER/);
    }
  });

  it.each([false, true])('exports collection totals according to the fiscal marker without changing stored net values (marker: %s)', async (marked) => {
    await createRentalBooking(phase2Input(), 5);
    savedBooking!.detalle = marked ? withRentalTax(phase2Detail({ total: 100000 })) : phase2Detail({ total: 100000 });
    savedBooking!.cierreDevolucion = { tarifaDiaria: 40000, atrasoMs: 2 * 3600000, horasCobradas: 12, recargo: 20000,
      notas: '', registradoAt: new Date().toISOString(), registradoPor: 5,
      exoneracion: { monto: 5000, motivo: 'Cortesía', autorizadoPor: 5, autorizadoAt: new Date().toISOString() } };
    const before = structuredClone(savedBooking!.detalle);
    db.bookingAll.mockResolvedValue([savedBooking]);
    await exportRentalBookings({ page: 1 });
    expect(db.excel.mock.calls[0][0].tables[0].rows[0]).toMatchObject({
      total: marked ? 119000 : 100000, recargo: marked ? 23800 : 20000, totalFinal: marked ? 136850 : 115000,
    });
    expect(savedBooking!.detalle).toEqual(before);
  });
});
