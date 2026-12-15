import { randomUUID } from 'node:crypto';

import { getQuotationGrossTotal, RENTAL_QUOTATION_STATE_LABELS, RENTAL_TIMEZONE, toRentalLocalTime } from '@unithor/shared';
import { Op, Transaction, UniqueConstraintError } from 'sequelize';

import { generateListExportExcel } from './exports/export-renderer.service.js';
import { EXPORT_MAX_ROWS } from './exports/export-utils.js';
import { rentalCategoryImageSnapshot } from './rental-category-image.service.js';
import { createRentalBookingInTransaction, findRentalCustomers, rentalCategoryConditions, rentalCode, resolveRentalBookingDetails, serializeRentalBooking } from './rental.service.js';
import { getCivilDayRange } from './workshop-personnel.service.js';
import { sequelize } from '../config/database.js';
import { RentalBooking } from '../models/Rental.js';
import { RentalCustomer } from '../models/RentalCustomer.js';
import { RentalQuotation } from '../models/RentalQuotation.js';
import { ApiError } from '../utils/ApiError.js';

import type { ExportDataset } from './exports/export-types.js';
import type {
  CreateRentalQuotation, CreateRentalQuotationClient, RentalQuotation as RentalQuotationDto, RentalQuotationPage, RentalQuotationQuery,
  RentalQuotationState, RentalReservation, UpdateRentalQuotation,
} from '@unithor/shared';
import type { WhereOptions } from 'sequelize';

const PAGE_SIZE = 20;
const isolation = { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED };
// These table timestamps are DATETIME (whole seconds) in both MySQL and MariaDB.
const persistedTimestamp = (date: Date): string => date.toISOString().replace(/\.\d{3}Z$/, '.000Z');

export const rentalQuotationCode = (quote: RentalQuotation): string =>
  `COT-RAC-${toRentalLocalTime(quote.createdAt).slice(2, 4)}-${quote.id}`;

export const rentalQuotationState = (quote: RentalQuotation): RentalQuotationState =>
  quote.reservationId !== null && quote.reservationId !== undefined ? 'reservada' : quote.cancelledAt ? 'cancelada' : 'cotizada';

const serialize = (quote: RentalQuotation, reservationCodigo: string | null): RentalQuotationDto => ({
  id: quote.id, codigo: rentalQuotationCode(quote), revision: quote.revision, estado: rentalQuotationState(quote),
  fleetVehicleId: quote.fleetVehicleId, clientId: quote.clientId, input: quote.input, detalle: quote.detalle,
  reservationId: quote.reservationId ?? null, reservationCodigo,
  createdAt: persistedTimestamp(quote.createdAt), updatedAt: persistedTimestamp(quote.updatedAt),
});

// Batch only the linked reservations' code fields; never join fleet owners or private documents.
const serializeMany = async (quotes: RentalQuotation[], transaction?: Transaction): Promise<RentalQuotationDto[]> => {
  const ids = quotes.flatMap(({ reservationId }) => reservationId ? [reservationId] : []);
  const reservations = ids.length ? await RentalBooking.findAll({
    where: { id: ids }, attributes: ['id', 'createdAt'], transaction,
  }) : [];
  const codes = new Map(reservations.map((booking) => [booking.id, rentalCode(booking)]));
  return quotes.map((quote) => serialize(quote, quote.reservationId ? codes.get(quote.reservationId) ?? null : null));
};

const find = async (id: number, transaction?: Transaction): Promise<RentalQuotation> => {
  const quote = await RentalQuotation.findByPk(id, {
    transaction, ...(transaction && { lock: transaction.LOCK.UPDATE }),
  });
  if (!quote) throw ApiError.notFound('No se encontró la cotización de arriendo');
  return quote;
};

const assertRevision = (quote: RentalQuotation, revision: number): void => {
  if (quote.revision !== revision) {
    throw ApiError.conflict('La cotización cambió. Actualiza la ficha antes de continuar.', 'RENTAL_QUOTATION_REVISION');
  }
};
const assertEditable = (quote: RentalQuotation): void => {
  if (rentalQuotationState(quote) !== 'cotizada') {
    throw ApiError.conflict('Solo puedes modificar o convertir una cotización vigente', 'RENTAL_QUOTATION_CLOSED');
  }
};

export const getRentalQuotation = async (id: number): Promise<RentalQuotationDto> =>
  (await serializeMany([await find(id)]))[0]!;

const rentalCustomerFields = ({ id, nombre, rut, email, telefono }: RentalCustomer) => ({ id, nombre, rut, email, telefono });

export async function searchRentalQuotationClients(search: string) {
  return (await findRentalCustomers(search)).map(rentalCustomerFields);
}

export async function createRentalQuotationClient(input: CreateRentalQuotationClient) {
  try {
    return rentalCustomerFields(await RentalCustomer.create({ ...input, rut: input.rut ?? null }));
  } catch (error) {
    if (error instanceof UniqueConstraintError) throw ApiError.conflict('Ya existe un cliente de Rent a Car con ese RUT.');
    throw error;
  }
}

async function prepareQuotation(input: CreateRentalQuotation, transaction: Transaction) {
  const customer = input.rentalClientId ? await RentalCustomer.findByPk(input.rentalClientId, { transaction }) : null;
  if (input.rentalClientId && !customer) throw ApiError.notFound('El cliente de Rent a Car ya no está disponible.');
  const contact = customer ? { ...input, nombre: customer.nombre, rut: customer.rut ?? '' } : input;
  const detalle = await resolveRentalBookingDetails(contact, transaction, undefined, true, true);
  detalle.imagenesReferenciales = await rentalCategoryImageSnapshot(detalle.categoriaRentacar, transaction);
  const prepared = { ...contact, horarioRetiro: detalle.horarioRetiro, horarioDevolucion: detalle.horarioDevolucion };
  return { input: prepared, detalle };
}

const retryQuote = async (quote: RentalQuotation, input: CreateRentalQuotation, actor: number, transaction?: Transaction) => {
  if (quote.createdBy !== actor || quote.fleetVehicleId !== input.fleetVehicleId) {
    throw ApiError.conflict('La solicitud de cotización ya se utilizó');
  }
  return (await serializeMany([quote], transaction))[0]!;
};

export const createRentalQuotation = async (input: CreateRentalQuotation, actor: number): Promise<RentalQuotationDto> => {
  try {
    return await sequelize.transaction(isolation, async (transaction) => {
      const old = await RentalQuotation.findOne({ where: { requestId: input.requestId }, transaction });
      if (old) return retryQuote(old, input, actor, transaction);
      const prepared = await prepareQuotation(input, transaction);
      const quote = await RentalQuotation.create({
        requestId: input.requestId, revision: 1, fleetVehicleId: input.fleetVehicleId,
        clientId: input.clientId, createdBy: actor, ...prepared, cancelledAt: null, reservationId: null,
      }, { transaction });
      return serialize(quote, null);
    });
  } catch (error) {
    // A request retry racing the first INSERT is resolved after its transaction commits.
    if (!(error instanceof UniqueConstraintError)) throw error;
    const old = await RentalQuotation.findOne({ where: { requestId: input.requestId } });
    if (!old) throw error;
    return retryQuote(old, input, actor);
  }
};

export const updateRentalQuotation = (id: number, { revision, input }: UpdateRentalQuotation): Promise<RentalQuotationDto> =>
  sequelize.transaction(isolation, async (transaction) => {
    const quote = await find(id, transaction);
    assertRevision(quote, revision); assertEditable(quote);
    if (quote.requestId !== input.requestId) throw ApiError.conflict('La identidad de la solicitud no puede cambiar');
    const prepared = await prepareQuotation(input, transaction);
    if (quote.fleetVehicleId === input.fleetVehicleId && quote.detalle.categoriaRentacar === prepared.detalle.categoriaRentacar
      && quote.detalle.imagenesReferenciales !== undefined) {
      prepared.detalle.imagenesReferenciales = structuredClone(quote.detalle.imagenesReferenciales);
    }
    await quote.update({ ...prepared, fleetVehicleId: input.fleetVehicleId, clientId: input.clientId, revision: revision + 1 }, { transaction });
    return serialize(quote, null);
  });

export const cancelRentalQuotation = (id: number, revision: number): Promise<RentalQuotationDto> =>
  sequelize.transaction(isolation, async (transaction) => {
    const quote = await find(id, transaction);
    assertRevision(quote, revision); assertEditable(quote);
    await quote.update({ cancelledAt: new Date(), revision: revision + 1 }, { transaction });
    return serialize(quote, null);
  });

export const convertRentalQuotation = (id: number, revision: number, actor: number): Promise<RentalReservation> =>
  sequelize.transaction(isolation, async (transaction) => {
    const quote = await find(id, transaction);
    // Check the immutable link first: a repeated request may still carry the previous revision.
    if (quote.reservationId) {
      const booking = await RentalBooking.findByPk(quote.reservationId, { transaction });
      if (!booking) throw ApiError.notFound('No se encontró la reserva vinculada');
      return serializeRentalBooking(booking);
    }
    assertRevision(quote, revision); assertEditable(quote);
    if (Date.parse(quote.input.retiroAt) < Math.floor(Date.now() / 60_000) * 60_000) {
      throw ApiError.unprocessable('El retiro cotizado ya pasó. Edita las fechas de la cotización antes de reservar.');
    }
    const reservation = await createRentalBookingInTransaction(
      { ...structuredClone(quote.input), requestId: randomUUID() }, actor, transaction, structuredClone(quote.detalle),
    );
    await quote.update({ reservationId: reservation.id, revision: quote.revision + 1 }, { transaction });
    return reservation;
  });

// JSON paths are fixed SQL; every user value is bound by Sequelize, never interpolated.
const detailText = (key: 'nombre' | 'rut' | 'email' | 'patente' | 'vehiculo' | 'tamano' | 'tipoVehiculo') =>
  sequelize.literal(`CAST(JSON_UNQUOTE(JSON_EXTRACT(detalle, '$.${key}')) AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_unicode_ci`);

const quotationWhere = (query: RentalQuotationQuery): WhereOptions<RentalQuotation> => {
  if (query.fechaDesde && query.fechaHasta && query.fechaDesde > query.fechaHasta) {
    throw ApiError.badRequest('La fecha final debe ser igual o posterior a la inicial');
  }
  const since = query.fechaDesde ? getCivilDayRange(query.fechaDesde, RENTAL_TIMEZONE).start : undefined;
  const until = query.fechaHasta ? getCivilDayRange(query.fechaHasta, RENTAL_TIMEZONE).end : undefined;
  const search = query.q?.replace(/[%_\\]/g, '').trim();
  const match = search?.match(/^(?:COT-RAC-\d{2}-)?(\d+)$/i);
  const id = match ? Number(match[1]) : 0;
  const state = query.estado === 'reservada' ? { reservationId: { [Op.ne]: null } } :
    query.estado === 'cancelada' ? { reservationId: null, cancelledAt: { [Op.ne]: null } } :
      query.estado === 'cotizada' ? { reservationId: null, cancelledAt: null } : {};
  return { [Op.and]: [
    state,
    ...rentalCategoryConditions(query.categoriaRentacar),
    ...(since || until ? [{ createdAt: { ...(since && { [Op.gte]: since }), ...(until && { [Op.lt]: until }) } }] : []),
    ...(query.tamano ? [sequelize.where(detailText('tamano'), query.tamano)] : []),
    ...(query.tipoVehiculo ? [sequelize.where(detailText('tipoVehiculo'), query.tipoVehiculo)] : []),
    ...(['retiro', 'devolucion'] as const).flatMap((key) => {
      const from = query[`${key}Desde`]; const to = query[`${key}Hasta`];
      if (from && to && from > to) throw ApiError.badRequest('La fecha final debe ser igual o posterior a la inicial');
      return from || to ? [sequelize.where(sequelize.literal(`JSON_UNQUOTE(JSON_EXTRACT(input, '$.${key}At'))`), {
        ...(from && { [Op.gte]: getCivilDayRange(from, RENTAL_TIMEZONE).start.toISOString() }),
        ...(to && { [Op.lt]: getCivilDayRange(to, RENTAL_TIMEZONE).end.toISOString() }),
      })] : [];
    }),
    ...(search ? [{ [Op.or]: [
      ...(['nombre', 'rut', 'email', 'patente', 'vehiculo'] as const).map((key) =>
        sequelize.where(detailText(key), { [Op.like]: `%${search}%` })),
      ...(Number.isSafeInteger(id) && id > 0 && id <= 2_147_483_647 ? [{ id }] : []),
    ] }] : []),
  ] };
};

export const listRentalQuotations = async (query: RentalQuotationQuery): Promise<RentalQuotationPage> => {
  const { count, rows } = await RentalQuotation.findAndCountAll({
    where: quotationWhere(query), limit: PAGE_SIZE, offset: (query.page - 1) * PAGE_SIZE, order: [['id', 'DESC']],
  });
  return { items: await serializeMany(rows), total: count, page: query.page, pageSize: PAGE_SIZE };
};

export const getRentalQuotationsForExport = async (query: RentalQuotationQuery): Promise<RentalQuotationDto[]> => {
  const quotes = await RentalQuotation.findAll({
    where: quotationWhere(query), limit: EXPORT_MAX_ROWS + 1, order: [['id', 'DESC']],
  });
  if (quotes.length > EXPORT_MAX_ROWS) throw ApiError.unprocessable('Acota los filtros para exportar hasta 10.000 cotizaciones.');
  return serializeMany(quotes);
};

export const exportRentalQuotations = async (query: RentalQuotationQuery): Promise<Buffer> => {
  const quotes = await getRentalQuotationsForExport(query);
  const dataset: ExportDataset = {
    title: 'Cotizaciones de arriendo', filters: {
      ...(query.q && { search: query.q }), ...(query.estado && { estado: RENTAL_QUOTATION_STATE_LABELS[query.estado] }),
      ...(query.categoriaRentacar && { Categoría: query.categoriaRentacar }),
      ...(query.fechaDesde && { fechaDesde: query.fechaDesde }), ...(query.fechaHasta && { fechaHasta: query.fechaHasta }),
      ...(query.tamano && { Tamaño: query.tamano }),
      ...(query.tipoVehiculo && { Tipo: query.tipoVehiculo }),
      ...(query.retiroDesde && { retiroDesde: query.retiroDesde }), ...(query.retiroHasta && { retiroHasta: query.retiroHasta }),
      ...(query.devolucionDesde && { devolucionDesde: query.devolucionDesde }), ...(query.devolucionHasta && { devolucionHasta: query.devolucionHasta }),
    },
    tables: [{ name: 'Cotizaciones', columns: [
      { key: 'codigo', header: 'Cotización', width: 22 }, { key: 'fecha', header: 'Creación', kind: 'datetime', width: 21 },
      { key: 'cliente', header: 'Cliente', width: 32 }, { key: 'email', header: 'Correo', width: 32 },
      { key: 'patente', header: 'Patente', width: 14 }, { key: 'modelo', header: 'Vehículo', width: 28 },
      { key: 'categoriaRentacar', header: 'Categoría Rent a Car', width: 24 },
      { key: 'seguro', header: 'Seguro', width: 26 }, { key: 'seguroTotal', header: 'Importe del seguro', kind: 'money', width: 20 },
      { key: 'seguroCobro', header: 'Cobro del seguro', width: 20 }, { key: 'seguroIncluido', header: 'Seguro incluido', width: 18 },
      { key: 'seguroCobertura', header: 'Cobertura del seguro', width: 50 }, { key: 'seguroDeducible', header: 'Deducible del seguro', width: 28 },
      { key: 'tamano', header: 'Tamaño', width: 12 }, { key: 'retiro', header: 'Retiro', kind: 'datetime', width: 21 },
      { key: 'devolucion', header: 'Devolución', kind: 'datetime', width: 21 }, { key: 'dias', header: 'Días', kind: 'number' },
      { key: 'precioDiario', header: 'Tarifa diaria', kind: 'money', width: 18 }, { key: 'total', header: 'Total', kind: 'money', width: 18 },
      { key: 'estado', header: 'Estado', width: 18 }, { key: 'reserva', header: 'Reserva', width: 20 },
    ], rows: quotes.map((quote) => ({
      codigo: quote.codigo, fecha: new Date(quote.createdAt), cliente: quote.detalle.nombre, email: quote.detalle.email,
      patente: quote.detalle.patente, modelo: quote.detalle.vehiculo, tamano: quote.detalle.tamano,
      categoriaRentacar: quote.detalle.categoriaRentacarNombre ?? quote.detalle.categoriaRentacar,
      seguro: quote.detalle.seguro?.nombre ?? quote.detalle.cargoNombres?.seguro,
      seguroTotal: quote.detalle.seguro?.total ?? quote.detalle.cargos.seguro,
      seguroCobro: quote.detalle.seguro ? quote.detalle.seguro.cobro === 'diario' ? 'Diario' : 'Único por arriendo' : undefined,
      seguroIncluido: quote.detalle.seguro ? quote.detalle.seguro.incluido ? 'Sí' : 'No' : undefined,
      seguroCobertura: quote.detalle.seguro?.descripcion, seguroDeducible: quote.detalle.seguro?.deducible,
      retiro: new Date(quote.input.retiroAt), devolucion: new Date(quote.input.devolucionAt), dias: quote.detalle.dias,
      precioDiario: quote.detalle.precioDiario, total: getQuotationGrossTotal(quote.detalle.total),
      estado: RENTAL_QUOTATION_STATE_LABELS[quote.estado], reserva: quote.reservationCodigo,
    })) }],
  };
  return generateListExportExcel(dataset);
};
