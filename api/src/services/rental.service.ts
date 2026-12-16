import { createHash, randomUUID } from 'node:crypto';

import {
  calculateRentalCharges, calculateRentalDiscount, calculateRentalRent, findRentalRateCard, getDaysInRentalMonth, getRentalDailyPrice, getRentalDays, getRentalLocationPrice,
  getRentalBusinessSchedule, getRentalPayableAmount, getRentalPayableTotal, getRentalSurcharge, normalizeRut, RENTAL_NO_SHOW_MS, RENTAL_STATE_LABELS, RENTAL_TIMEZONE,
  resolveRentalTariff, rentalNeedsUf, rentalRateCardApplies, rentalTariffSchema, rentalVehicleRateAssignmentSchema, toRentalLocalTime, withRentalTax,
} from '@unithor/shared';
import { Op, QueryTypes, Transaction } from 'sequelize';
import sharp from 'sharp';

import { enqueueCustomerEmail } from './customer-email-queue.service.js';
import { generateListExportExcel } from './exports/export-renderer.service.js';
import { EXPORT_MAX_ROWS } from './exports/export-utils.js';
import { readStoredFile, removeStoredFile, storeFile } from './file-storage.service.js';
import { withRentalCategoryImageSnapshot } from './rental-category-image.service.js';
import { getRentalConfiguration } from './rental-configuration.service.js';
import { assertRentalContractSigned } from './rental-contract-lifecycle.service.js';
import { applyRentalNoShow } from './rental-no-show.service.js';
import { snapshotRentalResources } from './rental-resource.service.js';
import { getRentalUf } from './rental-uf.service.js';
import { getCivilDayRange } from './workshop-personnel.service.js';
import { sequelize } from '../config/database.js';
import { Client } from '../models/Client.js';
import { FleetVehicle } from '../models/FleetVehicle.js';
import { RentalBooking, RentalVehicleTariff } from '../models/Rental.js';
import { RentalContract } from '../models/RentalContract.js';
import { RentalContractEvent } from '../models/RentalContractFinance.js';
import { RentalCustomer } from '../models/RentalCustomer.js';
import { ApiError } from '../utils/ApiError.js';

import type {
  CreateRentalReservation, RentalActStage, RentalAdditionalCharge, RentalBookingDetails, RentalCalendar, RentalCalendarBooking, RentalCalendarQuery, RentalDeposit, RentalDepositDecision, RentalDepositView, RentalReservation,
  RentalReservationQuery, RentalReturnInput, RentalState, RentalTariff, RentalVehicle, RentalVehicleRateAssignment,
} from '@unithor/shared';
import type { WhereOptions } from 'sequelize';

const PAGE_SIZE = 20;
/** Stable across MySQL/MariaDB JSON key ordering; detects changed vehicle pricing. */
export const rentalTariffRevision = (tariff: RentalTariff): string => createHash('sha256').update(JSON.stringify({
  tipoVehiculo: tariff.tipoVehiculo, tamano: tariff.tamano ?? null, precioDiario: tariff.precioDiario,
  precioSemanal: tariff.precioSemanal ?? null, precioMensualUF: tariff.precioMensualUF ?? null,
  seguro: tariff.seguro, extra: tariff.extra, entrega: tariff.entrega, devolucion: tariff.devolucion,
  conceptos: Object.entries(tariff.conceptos ?? {}).sort(([left], [right]) => left.localeCompare(right)),
  tarifaId: tariff.tarifaId ?? null,
  incluidos: [...(tariff.incluidos ?? [])].sort(),
  categoriaRentacar: tariff.categoriaRentacar ?? null,
  tramos: (tariff.tramos ?? []).map(({ desdeDias, hastaDias, precioDiario }) => ({ desdeDias, hastaDias, precioDiario })),
  descuentos: tariff.descuentos?.map(({ desdeDias, hastaDias, tipo, valor }) => ({ desdeDias, hastaDias, tipo, valor })) ?? null,
  precioBase: tariff.precioBase ?? null, factor: tariff.factor ?? null,
  seguroIncluidoId: tariff.seguroIncluidoId ?? null, seguroObligatorio: tariff.seguroObligatorio ?? false,
})).digest('hex');
const bookingIsolation = { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED };
const availabilityError = () => ApiError.conflict('El vehículo ya tiene una reserva activa para ese horario');
const isEligible = (vehicle: FleetVehicle | null): vehicle is FleetVehicle =>
  vehicle?.estadoOperativo === 'disponible';
const noShowCutoff = (now: Date): Date => new Date(now.getTime() - RENTAL_NO_SHOW_MS);

const isNoShow = (booking: RentalBooking, now: Date): boolean =>
  !booking.entregadoAt && booking.retiroAt <= noShowCutoff(now);

export const rentalCode = (booking: RentalBooking): string =>
  `RAC-${toRentalLocalTime(booking.createdAt).slice(2, 4)}-${booking.id}`;

export const rentalState = (booking: RentalBooking, now = new Date()): RentalState => {
  if (booking.canceladoAt) return 'cancelado';
  if (booking.devueltoAt) return 'devuelto';
  if (booking.entregadoAt) return 'activo';
  if (booking.detalle?.tarifaMensual) return 'activo';
  if (!booking.depositoConfirmadoAt) return 'pendiente';
  return isNoShow(booking, now) ? 'vencido' : 'activo';
};

export const serializeRentalBooking = (booking: RentalBooking, now = new Date()): RentalReservation => ({
  id: booking.id,
  codigo: rentalCode(booking),
  estado: rentalState(booking, now),
  fleetVehicleId: booking.fleetVehicleId,
  detalle: booking.detalle,
  retiroAt: booking.retiroAt.toISOString(),
  devolucionAt: booking.devolucionAt.toISOString(),
  entregadoAt: booking.entregadoAt?.toISOString() ?? null,
  devueltoAt: booking.devueltoAt?.toISOString() ?? null,
  cierreDevolucion: booking.cierreDevolucion ?? null,
  deposito: booking.deposito ? { monto: booking.deposito.monto, banco: booking.deposito.banco, referencia: booking.deposito.referencia } : null,
  ...(booking.deposito?.comprobanteStorageKey ? { depositoTieneComprobante: true } : {}),
  depositoConfirmadoAt: booking.depositoConfirmadoAt?.toISOString() ?? null,
  depositoRechazado: booking.depositoRechazado ?? null,
  noShowAt: booking.noShowAt?.toISOString() ?? null,
  depositoPerdidoAt: booking.depositoPerdidoAt?.toISOString() ?? null,
  createdAt: booking.createdAt.toISOString(),
});

const confirmed = { canceladoAt: null, devueltoAt: null, depositoConfirmadoAt: { [Op.ne]: null } };
const activeWhere = (now: Date): WhereOptions<RentalBooking> => ({
  canceladoAt: null, devueltoAt: null, noShowAt: null,
  [Op.or]: [
    { entregadoAt: { [Op.ne]: null } },
    { depositoConfirmadoAt: { [Op.ne]: null }, retiroAt: { [Op.gt]: noShowCutoff(now) } },
    { depositoConfirmadoAt: null, id: { [Op.in]: sequelize.literal("(SELECT reservation_id FROM rental_contracts WHERE estado = 'activo' AND signed_at IS NOT NULL)") } },
  ],
});

const listWhere = (state: RentalState | undefined, now: Date): WhereOptions<RentalBooking> => {
  switch (state) {
    case 'pendiente': return { canceladoAt: null, depositoConfirmadoAt: null, entregadoAt: null, devueltoAt: null,
      id: { [Op.notIn]: sequelize.literal("(SELECT reservation_id FROM rental_contracts WHERE tipo = 'convenio' AND estado = 'activo' AND signed_at IS NOT NULL)") },
    };
    case 'activo': return activeWhere(now);
    case 'cancelado': return { canceladoAt: { [Op.ne]: null } };
    case 'vencido': return { ...confirmed, entregadoAt: null, retiroAt: { [Op.lte]: noShowCutoff(now) } };
    case 'devuelto': return { devueltoAt: { [Op.ne]: null } };
    default: return {};
  }
};

const list = async (where: WhereOptions<RentalBooking>, page: number, now: Date) => {
  const { count, rows } = await RentalBooking.findAndCountAll({
    where, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE, order: [['id', 'DESC']],
  });
  return { items: rows.map((row) => serializeRentalBooking(row, now)), total: count, page, pageSize: PAGE_SIZE };
};

const vehicleNameSql = "CAST(JSON_UNQUOTE(JSON_EXTRACT(detalle, '$.vehiculo')) AS CHAR(161))";
export const rentalCategoryConditions = (category?: string) => {
  const field = sequelize.literal("JSON_UNQUOTE(JSON_EXTRACT(detalle, '$.categoriaRentacar'))");
  if (category === 'sin_categoria') return [sequelize.where(sequelize.fn('COALESCE', field, ''), { [Op.in]: ['', 'null'] })];
  return category ? [sequelize.where(field, category)] : [];
};

export const rentalBookingSearch = (query?: string): WhereOptions<RentalBooking>[] => {
  const search = query?.replace(/[%_\\]/g, '').trim();
  if (!search) return [];
  const id = Number(search.match(/^(?:RAC-\d{2}-)?(\d+)$/i)?.[1] ?? 0);
  return [{ [Op.or]: [
    { patente: { [Op.like]: `%${search}%` } },
    { nombre: { [Op.like]: `%${search}%` } },
    ...(id > 0 && id <= 2_147_483_647 ? [{ id }] : []),
  ] }];
};

const bookingVehicleFilters = ({ tamano, tipoVehiculo }: Pick<RentalReservationQuery, 'tamano' | 'tipoVehiculo'>): WhereOptions<RentalBooking>[] =>
  (['tamano', 'tipoVehiculo'] as const).flatMap((key) => {
    const value = key === 'tamano' ? tamano : tipoVehiculo;
    return value ? [sequelize.where(sequelize.literal(`JSON_UNQUOTE(JSON_EXTRACT(detalle, '$.${key}'))`), value)] : [];
  });
const reservationWhere = (query: RentalReservationQuery, now: Date): WhereOptions<RentalBooking> => {
  const { fechaDesde, fechaHasta, modelo } = query;
  if (fechaDesde && fechaHasta && fechaDesde > fechaHasta) {
    throw ApiError.badRequest('La fecha final debe ser igual o posterior a la inicial');
  }
  const desde = fechaDesde ? getCivilDayRange(fechaDesde, RENTAL_TIMEZONE).start : undefined;
  const hasta = fechaHasta ? getCivilDayRange(fechaHasta, RENTAL_TIMEZONE).end : undefined;
  return {
    [Op.and]: [
      listWhere(query.estado, now),
      ...bookingVehicleFilters(query),
      ...rentalCategoryConditions(query.categoriaRentacar),
      ...(['retiro', 'devolucion'] as const).flatMap((key) => {
        const from = query[`${key}Desde`]; const to = query[`${key}Hasta`];
        if (from && to && from > to) throw ApiError.badRequest('La fecha final debe ser igual o posterior a la inicial');
        return from || to ? [{ [`${key}At`]: {
          ...(from && { [Op.gte]: getCivilDayRange(from, RENTAL_TIMEZONE).start }),
          ...(to && { [Op.lt]: getCivilDayRange(to, RENTAL_TIMEZONE).end }),
        } }] : [];
      }),
      ...(query.etapa === 'sin_entregar' ? [{ canceladoAt: null, entregadoAt: null, devueltoAt: null }] :
        query.etapa === 'en_arriendo' ? [{ canceladoAt: null, entregadoAt: { [Op.ne]: null }, devueltoAt: null }] :
          query.etapa === 'devuelto' ? [{ devueltoAt: { [Op.ne]: null } }] : []),
      ...(desde || hasta ? [{ createdAt: { ...(desde && { [Op.gte]: desde }), ...(hasta && { [Op.lt]: hasta }) } }] : []),
      ...(modelo ? [sequelize.where(sequelize.literal(vehicleNameSql), modelo)] : []),
      ...rentalBookingSearch(query.q),
    ],
  };
};

export const listRentalBookings = (query: RentalReservationQuery, inUse = false) => {
  const now = new Date();
  const where = reservationWhere(query, now);
  return list(inUse ? {
    [Op.and]: [where, activeWhere(now), { entregadoAt: { [Op.ne]: null } }],
  } : where, query.page, now);
};

export const getRentalCalendar = async ({ mes, pendientes, tamano, tipoVehiculo, categoriaRentacar, estado: state }: RentalCalendarQuery): Promise<RentalCalendar> => {
  const dias = getDaysInRentalMonth(mes);
  const start = getCivilDayRange(`${mes}-01`, RENTAL_TIMEZONE).start;
  const end = getCivilDayRange(`${mes}-${dias}`, RENTAL_TIMEZONE).end;
  const now = new Date();
  const relevant: WhereOptions<RentalBooking>[] = [
    { devueltoAt: { [Op.gt]: start } },
    {
      [Op.and]: [
        activeWhere(now),
        { [Op.or]: [
          { devolucionAt: { [Op.gt]: start } },
          ...(now > start ? [{ entregadoAt: { [Op.ne]: null } }] : []),
        ] },
      ],
    },
  ];
  if (pendientes || state === 'pendiente') relevant.push({
    depositoConfirmadoAt: null, devueltoAt: null, devolucionAt: { [Op.gt]: start },
  });
  const bookings = await RentalBooking.findAll({
    where: { [Op.and]: [
      { canceladoAt: null, retiroAt: { [Op.lt]: end }, [Op.or]: relevant },
      listWhere(state, now), ...bookingVehicleFilters({ tamano, tipoVehiculo }),
      ...rentalCategoryConditions(categoriaRentacar),
      ...(state === 'pendiente' ? [{ devueltoAt: null }] : []),
    ] },
    order: [['retiroAt', 'ASC'], ['id', 'ASC']],
  });
  const reservas = bookings.flatMap((booking): RentalCalendarBooking[] => {
    const estado = rentalState(booking, now);
    if (estado === 'cancelado' || estado === 'vencido') return [];
    const fin = booking.devueltoAt ?? (booking.entregadoAt && now > booking.devolucionAt ? now : booking.devolucionAt);
    if (fin <= start || fin <= booking.retiroAt) return [];
    const { detalle } = booking;
    return [{
      id: booking.id, codigo: rentalCode(booking), fleetVehicleId: booking.fleetVehicleId, estado,
      cliente: detalle.nombre,
      retiroAt: booking.retiroAt.toISOString(), devolucionAt: booking.devolucionAt.toISOString(),
      entregadoAt: booking.entregadoAt?.toISOString() ?? null, devueltoAt: booking.devueltoAt?.toISOString() ?? null,
      finOcupacionAt: fin.toISOString(), lugarRetiro: detalle.lugarRetiro, lugarDevolucion: detalle.lugarDevolucion,
      total: detalle.total + (booking.cierreDevolucion?.recargo ?? 0), recargo: booking.cierreDevolucion?.recargo ?? 0,
    }];
  });
  const ids = [...new Set(reservas.map(({ fleetVehicleId }) => fleetVehicleId))];
  // Filter current fleet metadata in SQL; historical bookings keep their own snapshot.
  const tariffs = tamano || tipoVehiculo ? await RentalVehicleTariff.findAll({
    where: { [Op.and]: (['tamano', 'tipoVehiculo'] as const).flatMap((key) => {
      const value = key === 'tamano' ? tamano : tipoVehiculo;
      return value ? [sequelize.where(sequelize.literal(`JSON_UNQUOTE(JSON_EXTRACT(tarifa, '$.${key}'))`), value)] : [];
    }) }, attributes: ['fleetVehicleId', 'tarifa'],
  }) : [];
  const currentMetadata = new Map(tariffs.map((row) => [row.fleetVehicleId, row.tarifa]));
  const historicalMetadata = new Map(bookings.map((row) => [row.fleetVehicleId, row.detalle]));
  const vehicles = await FleetVehicle.findAll({
    where: state ? { id: ids } : { [Op.or]: [
      { estadoOperativo: 'disponible', deletedAt: null,
        ...(tamano || tipoVehiculo ? { id: [...currentMetadata.keys()] } : {}),
        ...(categoriaRentacar ? { categoriaRentacar: categoriaRentacar === 'sin_categoria' ? null : categoriaRentacar } : {}),
      },
      ...(ids.length ? [{ id: ids }] : []),
    ] },
    attributes: ['id', 'patente', 'marca', 'modelo', 'estadoOperativo', 'deletedAt'],
    order: [['patente', 'ASC']],
    paranoid: false,
  });
  return {
    mes, dias, reservas,
    vehiculos: vehicles.map((vehicle) => ({
      id: vehicle.id, patente: vehicle.patente,
      modelo: [vehicle.marca, vehicle.modelo].filter(Boolean).join(' '),
      disponibleEnFlota: isEligible(vehicle) && !vehicle.deletedAt,
      tamano: historicalMetadata.get(vehicle.id)?.tamano ?? currentMetadata.get(vehicle.id)?.tamano ?? null,
      tipoVehiculo: historicalMetadata.get(vehicle.id)?.tipoVehiculo ?? currentMetadata.get(vehicle.id)?.tipoVehiculo ?? null,
    })),
  };
};

export const listRentalModels = async (): Promise<string[]> => {
  const rows = await sequelize.query<{ modelo: string }>(`
    SELECT DISTINCT ${vehicleNameSql} AS modelo
    FROM rental_reservations
    HAVING modelo IS NOT NULL AND modelo <> ''
    ORDER BY modelo
  `, { type: QueryTypes.SELECT });
  return rows.map(({ modelo }) => modelo);
};

export const exportRentalBookings = async (query: RentalReservationQuery) => {
  const now = new Date();
  const bookings = await RentalBooking.findAll({
    where: reservationWhere(query, now), limit: EXPORT_MAX_ROWS + 1, order: [['id', 'DESC']],
  });
  if (bookings.length > EXPORT_MAX_ROWS) {
    throw ApiError.unprocessable('Acota los filtros para exportar hasta 10.000 reservas.');
  }
  return generateListExportExcel({
    title: 'Reservas de Rent a Car',
    filters: {
      ...(query.q && { search: query.q }), ...(query.estado && { estado: RENTAL_STATE_LABELS[query.estado] }),
      ...(query.categoriaRentacar && { Categoría: query.categoriaRentacar }),
      ...(query.fechaDesde && { fechaDesde: query.fechaDesde }), ...(query.fechaHasta && { fechaHasta: query.fechaHasta }),
      ...(query.modelo && { Modelo: query.modelo }),
      ...(query.tamano && { Tamaño: query.tamano }), ...(query.tipoVehiculo && { Tipo: query.tipoVehiculo }),
      ...(query.etapa && { Etapa: query.etapa }),
      ...(query.retiroDesde && { retiroDesde: query.retiroDesde }), ...(query.retiroHasta && { retiroHasta: query.retiroHasta }),
      ...(query.devolucionDesde && { devolucionDesde: query.devolucionDesde }), ...(query.devolucionHasta && { devolucionHasta: query.devolucionHasta }),
    },
    tables: [{
      name: 'Reservas',
      columns: [
        { key: 'codigo', header: 'Reserva', width: 16 },
        { key: 'fecha', header: 'Creación', kind: 'datetime', width: 21 },
        { key: 'patente', header: 'Patente', width: 14 },
        { key: 'modelo', header: 'Modelo', width: 25 },
        { key: 'categoriaRentacar', header: 'Categoría Rent a Car', width: 24 },
        { key: 'seguro', header: 'Seguro', width: 26 },
        { key: 'seguroTotal', header: 'Importe del seguro', kind: 'money', width: 20 },
        { key: 'seguroCobro', header: 'Cobro del seguro', width: 20 },
        { key: 'seguroIncluido', header: 'Seguro incluido', width: 18 },
        { key: 'seguroCobertura', header: 'Cobertura del seguro', width: 50 },
        { key: 'seguroDeducible', header: 'Deducible del seguro', width: 28 },
        { key: 'cliente', header: 'Cliente', width: 32 },
        { key: 'retiro', header: 'Retiro', kind: 'datetime', width: 21 },
        { key: 'lugarRetiro', header: 'Lugar de retiro', width: 32 },
        { key: 'devolucion', header: 'Devolución', kind: 'datetime', width: 21 },
        { key: 'lugarDevolucion', header: 'Lugar de devolución', width: 32 },
        { key: 'devueltoAt', header: 'Devolución real', kind: 'datetime', width: 21 },
        { key: 'total', header: 'Total reservado', kind: 'money', width: 17 },
        { key: 'recargo', header: 'Recargo por atraso', kind: 'money', width: 21 },
        { key: 'totalFinal', header: 'Total final', kind: 'money', width: 17 },
        { key: 'estado', header: 'Estado', width: 18 },
      ],
      rows: bookings.map((booking) => ({
        codigo: rentalCode(booking), fecha: booking.createdAt,
        patente: booking.patente, modelo: booking.detalle.vehiculo, cliente: booking.nombre,
        categoriaRentacar: booking.detalle.categoriaRentacarNombre ?? booking.detalle.categoriaRentacar,
        seguro: booking.detalle.seguro?.nombre ?? booking.detalle.cargoNombres?.seguro,
        seguroTotal: booking.detalle.seguro?.total ?? booking.detalle.cargos.seguro,
        seguroCobro: booking.detalle.seguro ? booking.detalle.seguro.cobro === 'diario' ? 'Diario' : 'Único por arriendo' : undefined,
        seguroIncluido: booking.detalle.seguro ? booking.detalle.seguro.incluido ? 'Sí' : 'No' : undefined,
        seguroCobertura: booking.detalle.seguro?.descripcion, seguroDeducible: booking.detalle.seguro?.deducible,
        retiro: booking.retiroAt, lugarRetiro: booking.detalle.lugarRetiro,
        devolucion: booking.devolucionAt, lugarDevolucion: booking.detalle.lugarDevolucion,
        devueltoAt: booking.devueltoAt,
        total: getRentalPayableTotal(booking.detalle),
        recargo: booking.cierreDevolucion ? getRentalPayableAmount(booking.detalle, booking.cierreDevolucion.recargo) : undefined,
        totalFinal: booking.cierreDevolucion ? getRentalPayableAmount(booking.detalle,
          booking.detalle.total + booking.cierreDevolucion.recargo - (booking.cierreDevolucion.exoneracion?.monto ?? 0)) : undefined,
        estado: RENTAL_STATE_LABELS[rentalState(booking, now)],
      })),
    }],
  });
};

export const listRentalDeposits = (page: number, view: RentalDepositView) => {
  const now = new Date();
  if (view === 'surcharges') {
    return list({
      [Op.and]: [
        { devueltoAt: { [Op.ne]: null } },
        sequelize.where(sequelize.literal("CAST(JSON_EXTRACT(cierre_devolucion, '$.recargo') AS UNSIGNED)"), { [Op.gt]: 0 }),
      ],
    }, page, now);
  }
  return list(view === 'history' ? {
    [Op.or]: [{ depositoConfirmadoAt: { [Op.ne]: null } }, { depositoRechazado: { [Op.ne]: null } }],
  } : {
    canceladoAt: null, depositoInformadoAt: { [Op.ne]: null }, depositoConfirmadoAt: null, depositoRechazado: null,
  }, page, now);
};

export const listRentalVehicles = async (): Promise<RentalVehicle[]> => {
  const vehicles = await FleetVehicle.findAll({
    where: { estadoOperativo: 'disponible' },
    attributes: ['id', 'patente', 'marca', 'modelo', 'sucursal', 'fotoStorageKey', 'categoriaRentacar'],
    order: [['patente', 'ASC']],
  });
  const [configuration, tariffs] = await Promise.all([
    getRentalConfiguration(),
    RentalVehicleTariff.findAll({ where: { fleetVehicleId: vehicles.map((vehicle) => vehicle.id) } }),
  ]);
  const byVehicle = new Map(tariffs.map((tariff) => [tariff.fleetVehicleId, tariff.tarifa]));
  const categories = new Map(configuration.configuration.categorias.map((category) => [category.id, category.nombre]));
  return vehicles.map(({ id, patente, marca, modelo, sucursal, fotoStorageKey, categoriaRentacar }) => {
    const stored = byVehicle.get(id);
    const tarifa = resolveRentalTariff(configuration.configuration, stored, categoriaRentacar ?? null);
    return {
      id, patente, marca, modelo, sucursal, tarifa,
      categoriaRentacar: categoriaRentacar ?? null,
      categoriaRentacarNombre: categories.get(categoriaRentacar ?? '') ?? null,
      fotoUrl: fotoStorageKey ? `/api/rent-a-car/vehicles/${id}/photo` : null,
      tariffRevision: tarifa ? rentalTariffRevision(tarifa) : null,
    };
  });
};

export const getRentalVehiclePhoto = async (id: number): Promise<{ bytes: Buffer; mimeType: string }> => {
  const vehicle = await FleetVehicle.findByPk(id, { attributes: ['id', 'estadoOperativo', 'fotoStorageKey'] });
  if (!isEligible(vehicle) || !vehicle.fotoStorageKey) throw ApiError.notFound('Foto de vehículo no disponible');
  return { bytes: await readStoredFile(vehicle.fotoStorageKey, 'Foto de vehículo no encontrada'), mimeType: 'image/webp' };
};

const clientLookupFields = ['id', 'nombre', 'rut', 'email', 'telefono'] as const;
const likeClientText = (q: string) => ({ [Op.like]: `%${q.replace(/[\\%_]/g, '\\$&')}%` });

function clientLookupConditions(q: string) {
  const conditions = ['nombre', 'rut', 'email', 'telefono'].map((field) => sequelize.where(sequelize.col(field), likeClientText(q)));
  if (/^[\d.kK -]+$/.test(q)) {
    const rut = normalizeRut(q);
    if (rut.length >= 2) conditions.push(sequelize.where(sequelize.fn('REGEXP_REPLACE', sequelize.col('rut'), '[^0-9kK]', ''), likeClientText(rut)));
  }
  if (/^[+\d(). -]+$/.test(q)) {
    const phone = q.replace(/\D/g, '');
    if (phone.length >= 2) conditions.push(sequelize.where(sequelize.fn('REGEXP_REPLACE', sequelize.col('telefono'), '[^0-9]', ''), likeClientText(phone)));
  }
  return conditions;
}

export const findRentalCustomers = async (search: string, limit = 20) => {
  const q = search.trim();
  if (q.length < 2) return [];
  return RentalCustomer.findAll({
    where: { [Op.or]: clientLookupConditions(q) },
    attributes: [...clientLookupFields], order: [['nombre', 'ASC'], ['id', 'ASC']], limit,
  });
};

export const findRentalClients = async (search: string, includeRentalCustomers = false) => {
  const q = search.trim();
  if (q.length < 2) return [];
  const general = Client.findAll({
    where: { [Op.or]: [...clientLookupConditions(q), ...['direccion', 'comuna', 'region']
      .map((field) => sequelize.where(sequelize.col(field), likeClientText(q)))] },
    attributes: [...clientLookupFields], order: [['nombre', 'ASC'], ['id', 'ASC']],
    limit: 12,
  });
  if (!includeRentalCustomers) return general;
  const [customers, clients] = await Promise.all([findRentalCustomers(q, 12), general]);
  return [...customers.map(({ id, nombre, rut, email, telefono }) => ({
    id, nombre, rut, email, telefono, origen: 'rent_a_car' as const,
  })), ...clients];
};

export const setRentalTariff = (id: number, input: RentalTariff | RentalVehicleRateAssignment) =>
  sequelize.transaction(bookingIsolation, async (transaction) => {
    const vehicle = await FleetVehicle.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!isEligible(vehicle)) throw ApiError.conflict('El vehículo no está habilitado en Flota');
    const saved = await getRentalConfiguration(transaction);
    const configuration = saved.configuration;
    const assignment = rentalVehicleRateAssignmentSchema.safeParse(input);
    if (assignment.success) {
      const rate = assignment.data;
      const group = { ...rate, categoriaRentacar: vehicle.categoriaRentacar ?? null };
      const card = rate.tarifaId
        ? configuration.tarifas.find((entry) => entry.id === rate.tarifaId)
        : findRentalRateCard(configuration.tarifas, group);
      if (rate.tarifaId && !card) throw ApiError.unprocessable('La tarifa central seleccionada ya no existe.');
      if (rate.tarifaId && card && !card.activa) throw ApiError.unprocessable('La tarifa central seleccionada está inactiva.');
      if (card?.categoriaRentacar && !rentalRateCardApplies(card, group))
        throw ApiError.unprocessable('La tarifa central seleccionada no corresponde a la categoría Rent a Car del vehículo.');
      if (!card && rate.precioDiario === null)
        throw ApiError.unprocessable('No hay una tarifa central para este grupo. Asigna una tarifa o indica un precio.');
      const conceptIds = new Set(configuration.conceptos.map((concept) => concept.id));
      const unknown = Object.keys(rate.conceptos).find((conceptId) => !conceptIds.has(conceptId));
      if (unknown) throw ApiError.unprocessable(`El concepto ${unknown} ya no existe en la configuración.`);
      const tariff = resolveRentalTariff(configuration, rate, vehicle.categoriaRentacar ?? null);
      if (!tariff) throw ApiError.unprocessable('La tarifa central seleccionada ya no está disponible para este vehículo.');
      await RentalVehicleTariff.upsert({ fleetVehicleId: id, tarifa: rate }, { transaction });
      return tariff;
    }
    const tariff = rentalTariffSchema.parse(input);
    await RentalVehicleTariff.upsert({ fleetVehicleId: id, tarifa: tariff }, { transaction });
    return resolveRentalTariff(configuration, tariff, vehicle.categoriaRentacar ?? null)!;
  });

export const assertAvailability = async (
  fleetVehicleId: number, start: Date, end: Date, now: Date, transaction: Transaction,
  skip?: number,
): Promise<void> => {
  const conflict = await RentalBooking.findOne({
    where: {
      [Op.and]: [
        activeWhere(now),
        { fleetVehicleId, retiroAt: { [Op.lt]: end }, devolucionAt: { [Op.gt]: start } },
        ...(skip ? [{ id: { [Op.ne]: skip } }] : []),
      ],
    },
    attributes: ['id'], transaction, lock: transaction.LOCK.UPDATE,
  });
  if (conflict) throw availabilityError();
};

export const createRentalBooking = (input: CreateRentalReservation, actor: number) =>
  sequelize.transaction(bookingIsolation, (transaction) => createRentalBookingInTransaction(input, actor, transaction));

/** Shared only by trusted booking/quotation services; never accepts frozen prices from HTTP input. */
export const createRentalBookingInTransaction = async (
  input: CreateRentalReservation, actor: number, transaction: Transaction, frozenDetail?: RentalBookingDetails,
  options: { enviarCorreo?: boolean; agreementClientId?: number } = {},
): Promise<RentalReservation> => {
    const vehicle = await FleetVehicle.findByPk(input.fleetVehicleId, {
      transaction, lock: transaction.LOCK.UPDATE,
    });
    const old = await RentalBooking.findOne({ where: { requestId: input.requestId }, transaction });
    if (old) {
      if (old.createdBy !== actor || old.fleetVehicleId !== input.fleetVehicleId)
        throw ApiError.conflict('La solicitud de reserva ya se utilizó');
      return serializeRentalBooking(old);
    }
    if (!isEligible(vehicle)) throw ApiError.conflict('El vehículo no está habilitado en Flota');
    const now = new Date();
    const retiroAt = new Date(input.retiroAt);
    const devolucionAt = new Date(input.devolucionAt);
    if (retiroAt.getTime() < Math.floor(now.getTime() / 60_000) * 60_000) {
      throw ApiError.unprocessable('El retiro debe ser en la fecha y hora actual o posterior');
    }
    if (input.clientId && !(await Client.findByPk(input.clientId, { transaction, attributes: ['id'] }))) {
      throw ApiError.notFound('El cliente seleccionado ya no está disponible');
    }
    await assertAvailability(vehicle.id, retiroAt, devolucionAt, now, transaction);
    if (frozenDetail && frozenDetail.dias !== getRentalDays(retiroAt, devolucionAt))
      throw ApiError.conflict('Cambió la duración cotizada. Actualiza la cotización antes de reservar.');
    const prepared = frozenDetail
      ? { ...await revalueRentalBookingUf(frozenDetail, now, transaction), patente: vehicle.patente }
      : await resolveRentalBookingDetails(input, transaction, vehicle, true, true);
    const images = await withRentalCategoryImageSnapshot(prepared, undefined, transaction);
    const detalle = options.agreementClientId ? images : withRentalTax(images);
    if (options.agreementClientId) delete detalle.impuestos;
    const booking = await RentalBooking.create({
      requestId: input.requestId, fleetVehicleId: vehicle.id, clientId: input.clientId,
      ...(options.agreementClientId ? { agreementClientId: options.agreementClientId } : {}),
      createdBy: actor, patente: vehicle.patente, nombre: detalle.nombre, retiroAt, devolucionAt, detalle,
    }, { transaction });
    if (options.enviarCorreo !== false) await enqueueCustomerEmail({
      kind: 'rental_reservation', entityId: booking.id, userId: actor,
      dedupeKey: `created:rental_reservation:${booking.id}`,
      target: { recipient: detalle.email, name: detalle.nombre, code: rentalCode(booking) },
      payload: {
        message: 'Recibimos su solicitud de reserva. Para reservar, realiza un depósito de $30.000. El documento adjunto está pendiente de depósito. El vehículo se apartará una vez que Finanzas confirme el depósito. Para coordinarlo, puede responder a este correo.',
      },
    }, transaction);
    return serializeRentalBooking(booking, now);
};

/** Quotes price the same configured services without creating a booking or blocking dates. */
export const resolveRentalBookingDetails = async (
  input: CreateRentalReservation, transaction: Transaction, lockedVehicle?: FleetVehicle, useDurationRates = true, classifyBusinessHours = false,
): Promise<RentalBookingDetails> => {
    const vehicle = lockedVehicle ?? await FleetVehicle.findByPk(input.fleetVehicleId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!isEligible(vehicle)) throw ApiError.conflict('El vehículo no está habilitado en Flota');
    const retiroAt = new Date(input.retiroAt);
    const devolucionAt = new Date(input.devolucionAt);
    if (!Number.isFinite(retiroAt.getTime()) || !Number.isFinite(devolucionAt.getTime()) || devolucionAt <= retiroAt)
      throw ApiError.unprocessable('La devolución debe ser posterior al retiro');
    if (retiroAt.getTime() < Math.floor(Date.now() / 60_000) * 60_000)
      throw ApiError.unprocessable('El retiro debe ser en la fecha y hora actual o posterior');
    const storedTariff = await RentalVehicleTariff.findByPk(vehicle.id, { transaction, lock: transaction.LOCK.SHARE });
    // Legacy prices resolve without the catalog, so stale edits can fail before
    // reading it. Category plans and central assignments need it immediately.
    let loadedConfiguration = !storedTariff || rentalVehicleRateAssignmentSchema.safeParse(storedTariff.tarifa).success
      ? await getRentalConfiguration(transaction) : null;
    const tariff = resolveRentalTariff(loadedConfiguration?.configuration ?? null, storedTariff?.tarifa, vehicle.categoriaRentacar ?? null);
    if (!tariff) throw ApiError.unprocessable('Configura la tarifa y el tipo de vehículo en Tarifas');
    if (input.tariffRevision && input.tariffRevision !== rentalTariffRevision(tariff))
      throw ApiError.conflict('Cambió la tarifa del vehículo. Actualízala y revisa el presupuesto antes de guardar.', 'RENTAL_TARIFF_CHANGED');
    if (input.clientId && !(await Client.findByPk(input.clientId, { transaction, attributes: ['id'] })))
      throw ApiError.notFound('El cliente seleccionado ya no está disponible');
    const dias = getRentalDays(retiroAt, devolucionAt);
    loadedConfiguration ??= await getRentalConfiguration(transaction);
    const configuration = loadedConfiguration;
    if (input.configurationRevision !== undefined && input.configurationRevision !== configuration.revision)
      throw ApiError.conflict('La configuración cambió. Actualiza los servicios y revisa el total antes de guardar.', 'RENTAL_CONFIGURATION_CHANGED');
    const findLocation = (id: string | null | undefined) => {
      if (!id) return undefined;
      const place = configuration.configuration.lugares.find((entry) => entry.id === id && entry.activo);
      if (!place) throw ApiError.conflict('El lugar seleccionado ya no está disponible');
      return place;
    };
    const pickup = findLocation(input.lugarRetiroId);
    const dropoff = findLocation(input.lugarDevolucionId);
    const hours = classifyBusinessHours ? configuration.configuration.horario : undefined;
    const horarioRetiro = hours ? getRentalBusinessSchedule(hours, retiroAt) : input.horarioRetiro;
    const horarioDevolucion = hours ? getRentalBusinessSchedule(hours, devolucionAt) : input.horarioDevolucion;
    const selectedFees = new Set(input.cargos);
    if (getRentalLocationPrice(pickup, 'entrega', horarioRetiro) > 0) selectedFees.add('entrega');
    if (getRentalLocationPrice(dropoff, 'devolucion', horarioDevolucion) > 0) selectedFees.add('devolucion');
    const configuredDaily = getRentalDailyPrice(tariff, dias);
    // A manually edited daily price keeps the historical day-by-day formula.
    const useBlocks = useDurationRates && input.precioDiario === configuredDaily;
    const needsUf = useDurationRates && rentalNeedsUf(configuration.configuration, tariff, dias, input.precioDiario, input.extras ?? []);
    const uf = needsUf ? await getRentalUf(new Date(), transaction) : null;
    if (uf && input.fechaUfPresupuesto && input.fechaUfPresupuesto !== uf.fecha)
      throw ApiError.conflict('Cambió la fecha de la UF. Actualiza el presupuesto antes de guardar.', 'RENTAL_UF_CHANGED');
    let renta: ReturnType<typeof calculateRentalRent>;
    let charges: ReturnType<typeof calculateRentalCharges>;
    let discountAmount: number;
    try {
      renta = calculateRentalRent({
        days: dias, dailyPrice: input.precioDiario, weeklyPrice: tariff.precioSemanal,
        monthlyUf: tariff.precioMensualUF, uf, useBlocks,
      });
      discountAmount = calculateRentalDiscount(renta.subtotal, input.descuento);
      charges = calculateRentalCharges(configuration.configuration, tariff, dias, {
        ...input, horarioRetiro, horarioDevolucion, cargos: [...selectedFees], useDurationRates,
      }, uf);
    } catch (error) {
      throw ApiError.unprocessable(error instanceof Error ? error.message : 'Revisa los cargos seleccionados');
    }
    if (!input.configurationRevision && Object.entries(charges.cargos).some(([fee, value]) => value <= 0 && !(fee === 'seguro' && charges.seguro) && !tariff.incluidos?.includes(fee)))
      throw ApiError.conflict('Cambió la tarifa de uno de los servicios. Revisa los cargos seleccionados');
    const { nombre, rut, email, telefono, precioDiario, notas } = input;
    const lugarRetiro = pickup?.nombre ?? input.lugarRetiro;
    const lugarDevolucion = dropoff?.nombre ?? input.lugarDevolucion;
    const total = renta.subtotal - discountAmount + charges.total;
    if (!Number.isSafeInteger(total) || total > 999_999_999)
      throw ApiError.unprocessable('El total de la reserva supera el máximo permitido');
    return withRentalTax({
        patente: vehicle.patente, vehiculo: [vehicle.marca, vehicle.modelo].filter(Boolean).join(' '),
        tipoVehiculo: tariff.tipoVehiculo, tamano: tariff.tamano ?? null,
        categoriaRentacar: vehicle.categoriaRentacar ?? null,
        categoriaRentacarNombre: configuration.configuration.categorias.find((category) => category.id === vehicle.categoriaRentacar)?.nombre ?? null,
        tarifaId: tariff.tarifaId ?? null, tarifaNombre: tariff.tarifaNombre ?? null,
        nombre, rut, email, telefono, lugarRetiro, lugarDevolucion, precioDiario, notas, dias,
        ...(input.descuento && discountAmount > 0 ? { descuento: { ...input.descuento, monto: discountAmount } } : {}),
        ...(pickup ? { lugarRetiroId: pickup.id } : {}),
        ...(dropoff ? { lugarDevolucionId: dropoff.id } : {}),
        ...(pickup && horarioRetiro ? { horarioRetiro } : {}),
        ...(dropoff && horarioDevolucion ? { horarioDevolucion } : {}),
        ...(renta.meses || renta.semanas ? { renta } : {}), ...(uf ? { uf } : {}),
        cargos: charges.cargos, cargoNombres: charges.cargoNombres, cargosDetalle: charges.cargosDetalle, adicionales: charges.adicionales,
        ...(charges.seguro ? { seguro: charges.seguro } : {}),
        configurationRevision: configuration.revision, total,
    });
};

export const getRentalBooking = async (id: number): Promise<RentalBooking> => {
  const booking = await RentalBooking.findByPk(id);
  if (!booking) throw ApiError.notFound('No se encontró la reserva');
  return booking;
};

/** Revalues only the frozen UF components, using the date of the operation. */
async function revalueRentalBookingUf(detalle: RentalBookingDetails, at: Date, transaction: Transaction): Promise<RentalBookingDetails> {
  if (!detalle.uf || detalle.tarifaMensual || detalle.uf.fecha === toRentalLocalTime(at).slice(0, 10)) return detalle;
  const uf = await getRentalUf(at, transaction);
  let total = detalle.total;
  const revalue = (rent: NonNullable<RentalBookingDetails['renta']>) => {
    if (!rent.uf || !rent.precioMensualUF || !rent.meses) return rent;
    const monthlyUnits = rent.precioMensualUF * rent.meses;
    const delta = Math.round(monthlyUnits * uf.valor) - Math.round(monthlyUnits * rent.uf.valor);
    return { ...rent, uf, subtotal: rent.subtotal + delta };
  };
  const renta = detalle.renta && revalue(detalle.renta);
  if (renta && detalle.renta) total += renta.subtotal - detalle.renta.subtotal;
  const adicionales = detalle.adicionales?.map((line: RentalAdditionalCharge) => {
    if (line.incluido || !line.renta?.uf) return line;
    const adjusted = revalue(line.renta);
    const delta = (adjusted.subtotal - line.renta.subtotal) * line.cantidad;
    total += delta;
    return { ...line, renta: adjusted, total: line.total + delta };
  });
  if (!Number.isSafeInteger(total) || total > 999_999_999)
    throw ApiError.unprocessable('El total de la reserva supera el máximo permitido');
  const adjusted = { ...detalle, ...(renta ? { renta } : {}), ...(adicionales ? { adicionales } : {}), uf, total };
  return detalle.impuestos ? withRentalTax(adjusted) : adjusted;
}

/** All changes for the same vehicle share a lock with booking and tariff creation. */
const changeBooking = async (
  id: number,
  change: (booking: RentalBooking, vehicle: FleetVehicle | null, transaction: Transaction) => Promise<void>,
) => {
  const initial = await getRentalBooking(id);
  return sequelize.transaction(bookingIsolation, async (transaction) => {
    const vehicle = await FleetVehicle.findByPk(initial.fleetVehicleId, {
      transaction, lock: transaction.LOCK.UPDATE,
    });
    const booking = await RentalBooking.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!booking) throw ApiError.notFound('No se encontró la reserva');
    await change(booking, vehicle, transaction);
    return serializeRentalBooking(booking);
  });
};

export async function reportRentalDeposit(id: number, deposito: RentalDeposit, proof?: Buffer) {
  let receipt: Buffer | undefined;
  if (proof) {
    try {
      const image = sharp(proof, { limitInputPixels: 36_000_000 });
      const metadata = await image.metadata();
      if (!['jpeg', 'png', 'webp'].includes(metadata.format ?? '') || (metadata.pages ?? 1) > 1) throw new Error('Formato inválido');
      receipt = await image.rotate().resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true }).webp({ quality: 92 }).toBuffer();
    } catch {
      throw ApiError.badRequest('El comprobante debe ser una imagen JPG, PNG o WebP válida, de hasta 36 megapíxeles.');
    }
  }
  let newKey: string | undefined;
  let previousKey: string | undefined;
  const saved = await changeBooking(id, async (booking, _vehicle, transaction) => {
    if ((await RentalContract.findByPk(id, { transaction }))?.tipo === 'convenio') {
      throw ApiError.conflict('El contrato de convenio usa garantía y facturación mensual.');
    }
    if (rentalState(booking) !== 'pendiente') throw ApiError.conflict('La reserva ya no admite depósitos');
    if (booking.depositoInformadoAt && !booking.depositoRechazado) {
      throw ApiError.conflict('Finanzas ya tiene un depósito para revisar');
    }
    previousKey = booking.deposito?.comprobanteStorageKey;
    if (receipt) {
      newKey = `rental-deposits/${id}/${randomUUID()}.webp`;
      await storeFile(newKey, receipt, 'image/webp');
    }
    await booking.update({
      deposito: { ...deposito, ...(newKey ? { comprobanteStorageKey: newKey } : {}) },
      depositoInformadoAt: new Date(), depositoRechazado: null, depositoRevisadoPor: null,
    }, { transaction });
  }).catch(async (error: unknown) => {
    if (newKey) await removeStoredFile(newKey, false);
    throw error;
  });
  if (previousKey) await removeStoredFile(previousKey, false);
  return saved;
}

export async function readRentalDepositReceipt(id: number): Promise<Buffer> {
  const key = (await getRentalBooking(id)).deposito?.comprobanteStorageKey;
  const missing = 'No se encontró el comprobante del depósito.';
  if (!key) throw ApiError.notFound(missing);
  return readStoredFile(key, missing);
}

export const reviewRentalDeposit = (id: number, input: RentalDepositDecision, actor: number) =>
  changeBooking(id, async (booking, vehicle, transaction) => {
    if ((await RentalContract.findByPk(id, { transaction }))?.tipo === 'convenio') {
      throw ApiError.conflict('El contrato de convenio usa garantía y facturación mensual.');
    }
    const now = new Date();
    if (rentalState(booking, now) !== 'pendiente' || !booking.depositoInformadoAt || booking.depositoRechazado) {
      throw ApiError.conflict('La reserva ya no tiene un depósito pendiente de revisión');
    }
    if (input.decision === 'rechazar') {
      await booking.update({ depositoRechazado: input.motivo, depositoRevisadoPor: actor }, { transaction });
      return;
    }
    if (!isNoShow(booking, now)) {
      if (!isEligible(vehicle)) throw ApiError.conflict('El vehículo ya no está disponible en Flota');
      await assertAvailability(vehicle.id, booking.retiroAt, booking.devolucionAt, now, transaction, id);
    }
    await booking.update({ depositoConfirmadoAt: now, depositoRevisadoPor: actor }, { transaction });
    if (!await applyRentalNoShow(booking, transaction, now)) await enqueueRentalStageEmail(booking, 'confirmacion', actor, transaction);
  });

export const registerRentalReturn = (id: number, input: RentalReturnInput, actor: number) =>
  changeBooking(id, (booking, _vehicle, transaction) => applyRentalReturn(booking, input, actor, transaction));

async function applyRentalReturn(booking: RentalBooking, input: RentalReturnInput, actor: number, transaction: Transaction): Promise<void> {
    const now = new Date();
    const state = rentalState(booking, now);
    if (state === 'devuelto') return;
    if (state !== 'activo' || !booking.entregadoAt) {
      throw ApiError.conflict('Solo puedes registrar la devolución de un vehículo entregado.');
    }
    const { assertRentalActSigned, getRentalAct } = await import('./rental-act.service.js');
    await assertRentalActSigned(booking.id, 'devolucion', transaction);
    const signedAct = await getRentalAct(booking.id, 'devolucion', transaction);
    const signedDate = signedAct.campos.fecha ? new Date(signedAct.campos.fecha) : null;
    if (input.devueltoAt && signedDate && Math.floor(Date.parse(input.devueltoAt) / 1000) !== Math.floor(signedDate.getTime() / 1000))
      throw ApiError.conflict('La fecha de devolución cambió desde la firma. Actualiza el acta y vuelve a firmar.');
    const recorded = signedDate ?? (input.devueltoAt ? new Date(input.devueltoAt) : now);
    if (recorded > now) throw ApiError.unprocessable('La fecha real de devolución no puede estar en el futuro.');
    const actual = new Date(Math.floor(recorded.getTime() / 1000) * 1000);
    if (actual < booking.entregadoAt) throw ApiError.unprocessable('La devolución debe ser posterior a la entrega del vehículo.');
    const tarifaDiaria = booking.detalle.precioDiario;
    await booking.update({
      devueltoAt: actual,
      cierreDevolucion: {
        ...getRentalSurcharge(booking.devolucionAt, actual, tarifaDiaria),
        tarifaDiaria, notas: input.notas, registradoAt: now.toISOString(), registradoPor: actor,
      },
    }, { transaction });
    const { finalizeRentalActForBooking } = await import('./rental-act.service.js');
    await finalizeRentalActForBooking(booking, 'devolucion', actor, transaction);
    const contract = await RentalContract.findByPk(booking.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (contract) await contract.update({ estado: 'devuelto_por_cobrar', revision: contract.revision + 1, updatedBy: actor }, { transaction });
}

export const changeRentalLifecycle = (id: number, action: 'cancelar' | 'entregar', actor: number | null = null) =>
  changeBooking(id, (booking, vehicle, transaction) => applyRentalLifecycle(booking, vehicle, transaction, action, actor));

async function applyRentalLifecycle(
  booking: RentalBooking, vehicle: FleetVehicle | null, transaction: Transaction,
  action: 'cancelar' | 'entregar', actor: number | null,
): Promise<void> {
    const now = new Date();
    const state = rentalState(booking, now);
    if (action === 'cancelar' && !booking.entregadoAt && (state === 'activo' || state === 'pendiente')) {
      if (booking.depositoInformadoAt && !booking.depositoConfirmadoAt && !booking.depositoRechazado) {
        throw ApiError.conflict('Finanzas debe revisar el depósito informado antes de cancelar');
      }
      await booking.update({ canceladoAt: now }, { transaction });
      const contract = await RentalContract.findByPk(booking.id, { transaction, lock: transaction.LOCK.UPDATE });
      if (contract) await contract.update({ estado: 'anulado', revision: contract.revision + 1, ...(actor && { updatedBy: actor }) }, { transaction });
      await RentalContractEvent.create({ reservationId: booking.id, actorId: actor, kind: 'contrato_anulado', detail: {} }, { transaction });
      return;
    }
    if (action === 'entregar' && (state === 'activo' || state === 'pendiente') && !booking.entregadoAt) {
      await assertRentalContractSigned(booking, transaction);
      const { assertRentalActSigned } = await import('./rental-act.service.js');
      await assertRentalActSigned(booking.id, 'entrega', transaction);
      if (!isEligible(vehicle)) throw ApiError.conflict('El vehículo ya no está disponible en Flota');
      if (now < booking.retiroAt) throw ApiError.conflict('Aún no llega la hora de retiro pactada');
      if (now >= booking.devolucionAt) throw ApiError.conflict('La fecha de devolución ya pasó. Extiende el arriendo antes de entregar el vehículo.');
      const inUse = await RentalBooking.findOne({
        where: { fleetVehicleId: vehicle.id, entregadoAt: { [Op.ne]: null }, devueltoAt: null },
        attributes: ['id'], transaction, lock: transaction.LOCK.UPDATE,
      });
      if (inUse) throw ApiError.conflict('El vehículo aún figura entregado en otra reserva');
      await assertAvailability(vehicle.id, new Date(Math.max(booking.retiroAt.getTime(), now.getTime())), booking.devolucionAt, now, transaction, booking.id);
      const currentDetail = booking.detalle;
      const detalle = await revalueRentalBookingUf(currentDetail, now, transaction);
      await booking.update({ entregadoAt: now }, { transaction });
      const { finalizeRentalActForBooking } = await import('./rental-act.service.js');
      const act = await finalizeRentalActForBooking(booking, 'entrega', actor, transaction);
      // The signed act keeps its reference amount; the operational balance uses the delivery-day UF.
      if (currentDetail.uf) await booking.update({ detalle: { ...detalle, ufReserva: currentDetail.uf } }, { transaction });
      await enqueueRentalStageEmail(booking, 'entrega', actor, transaction, { stage: 'entrega', revision: act.revision });
      return;
    }
    throw ApiError.conflict('La acción no corresponde al estado actual de la reserva');
}

/** The act and the operation commit together; a missing photo cannot close the rental. */
export const confirmRentalAct = (id: number, stage: RentalActStage, revision: number, actor: number) =>
  changeBooking(id, async (booking, vehicle, transaction) => {
    const { getRentalAct, assertRentalActRevision } = await import('./rental-act.service.js');
    const act = await getRentalAct(id, stage, transaction);
    if (act.estado === 'confirmada') return;
    await assertRentalActRevision(id, stage, revision, transaction);
    if (stage === 'entrega') {
      await applyRentalLifecycle(booking, vehicle, transaction, 'entregar', actor);
    } else {
      await applyRentalReturn(booking, {
        ...(act.campos.fecha ? { devueltoAt: act.campos.fecha } : {}), notas: act.campos.observaciones.slice(0, 500),
      }, actor, transaction);
    }
  });

async function enqueueRentalStageEmail(
  booking: RentalBooking, stage: 'confirmacion' | 'entrega', actor: number | null, transaction: Transaction,
  rentalAct?: { stage: RentalActStage; revision: number },
): Promise<void> {
  const contract = stage === 'entrega' ? await RentalContract.findByPk(booking.id, { transaction }) : null;
  const signed = contract?.signedSnapshot;
  const resources = await snapshotRentalResources(stage, transaction, signed?.campos.documentosCliente);
  await enqueueCustomerEmail({
    kind: 'rental_reservation', entityId: booking.id, userId: actor,
    dedupeKey: `rental:${stage}:${booking.id}`,
    subject: `${stage === 'confirmacion' ? 'Depósito confirmado' : 'Arriendo iniciado'} ${rentalCode(booking)} | UNITHOR`,
    target: {
      recipient: signed ? signed.campos.email : booking.detalle.email,
      name: signed ? signed.campos.nombre : booking.detalle.nombre,
      code: rentalCode(booking),
    },
    payload: {
      rentalStage: stage, rentalState: rentalState(booking), rentalResources: resources,
      ...(rentalAct ? { rentalAct } : {}),
      ...(signed ? { rentalSignedContract: true } : {}),
      message: stage === 'confirmacion'
        ? 'Confirmamos la recepción de su depósito. Adjuntamos el estado de su reserva y la documentación para preparar el retiro. Para consultas o coordinación, puede responder a este correo.'
        : 'El vehículo fue entregado y su arriendo ya está en curso. Adjuntamos la documentación para su viaje. Para consultas o asistencia, puede responder a este correo.',
    },
  }, transaction);
}
