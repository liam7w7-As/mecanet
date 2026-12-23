import { Op, Transaction } from 'sequelize';

import { catalogProductMainImages } from './catalog-product-image.service.js';
import { getSalesScope } from './sales-access.service.js';
import { assertCatalogWarehouseAccess, assertWarehouseAccess, assertWarehouseAssignment, getScopedCatalogStocks, getWarehouseScope, warehouseCatalogItemIds } from './warehouse-access.service.js';
import { withWorkshopTransaction } from './workshop-transaction.js';
import { sequelize } from '../config/database.js';
import { CatalogItem } from '../models/CatalogItem.js';
import { Client } from '../models/Client.js';
import { StockBalance } from '../models/StockBalance.js';
import { StockMovement } from '../models/StockMovement.js';
import { User } from '../models/User.js';
import { Vehicle } from '../models/Vehicle.js';
import { Warehouse } from '../models/Warehouse.js';
import { WorkOrder } from '../models/WorkOrder.js';
import { WorkOrderEvent } from '../models/WorkOrderEvent.js';
import { WorkOrderItem } from '../models/WorkOrderItem.js';
import { WorkOrderRequest } from '../models/WorkOrderRequest.js';
import { ApiError } from '../utils/ApiError.js';
import { getPagination } from '../utils/paginate.js';
import { plateSearch } from '../utils/plate-search.js';

import type {
  CreateStockMovementInput,
  CreateStockTransferInput,
  CreateWarehouseInput,
  DeliverWarehouseRequestInput,
  StockMovementQueryInput,
  StockMovementType,
  UpdateWarehouseInput,
  WarehouseRequestQueryInput,
  WarehouseQueryInput,
} from '@unithor/shared';
import type { WorkOrderRequestStatus } from '@unithor/shared';
import type { InferAttributes, WhereOptions } from 'sequelize';

type WarehouseWhere = WhereOptions<InferAttributes<Warehouse>> & {
  [Op.or]?: WhereOptions<InferAttributes<Warehouse>>[];
};

export interface WarehousePublic {
  id: number;
  codigo: string;
  nombre: string;
  direccion: string | null;
  activo: boolean;
  totalItems: number;
  totalUnidades: number;
  bodegueroUserId: number | null;
  bodegueroNombre: string | null;
}

export interface ListWarehousesResult {
  items: WarehousePublic[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface StockBalancePublic {
  imagenPrincipal?: { id: string; nombre: string; url: string };
  warehouseId: number;
  catalogItemId: number;
  cantidad: number;
  codigo: string | null;
  nombre: string;
  precio: number;
  stockMinimo: number;
  bajoMinimo: boolean;
}

export interface StockMovementPublic {
  id: number;
  catalogItemId: number;
  warehouseId: number;
  tipo: StockMovementType;
  cantidad: number;
  saldoResultante: number;
  motivo: string;
  referencia: string | null;
  createdBy: number | null;
  fecha: Date;
  codigo: string | null;
  nombre: string;
  warehouseCodigo: string;
  warehouseNombre: string;
}

export interface ListStockMovementsResult {
  items: StockMovementPublic[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface WarehouseWorkOrderRequestPublic {
  directPurchase?: boolean;
  id: number;
  workOrderId: number;
  workOrderItemId: number | null;
  catalogItemId: number;
  estado: WorkOrderRequestStatus;
  motivo: string;
  cantidad: number;
  precioAprobado: number | null;
  createdAt: Date;
  reviewedAt: Date | null;
  deliveredAt: Date | null;
  deliveryNote: string | null;
  workOrder: {
    id: number;
    codigo: string;
    estado: string;
    client: { id: number; nombre: string } | null;
    vehicle: { id: number; patente: string; marca: string | null; modelo: string | null } | null;
    mechanic: { id: number; nombre: string } | null;
  };
  catalogItem: { id: number; codigo: string | null; nombre: string; stock: number; subtipo?: string | null; division?: string | null };
  requester: { id: number; nombre: string } | null;
  reviewer: { id: number; nombre: string } | null;
  deliveredWarehouse: { id: number; codigo: string; nombre: string } | null;
  deliverer: { id: number; nombre: string } | null;
}

export interface ListWarehouseWorkOrderRequestsResult {
  items: WarehouseWorkOrderRequestPublic[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

const toWarehousePublic = (
  warehouse: Warehouse,
  totals?: { totalItems: number; totalUnidades: number },
): WarehousePublic => ({
  id: warehouse.id,
  codigo: warehouse.codigo,
  nombre: warehouse.nombre,
  direccion: warehouse.direccion,
  activo: warehouse.activo,
  totalItems: totals?.totalItems ?? 0,
  totalUnidades: totals?.totalUnidades ?? 0,
  bodegueroUserId: warehouse.bodegueroUserId ?? null,
  bodegueroNombre: warehouse.bodeguero?.nombre ?? null,
});

const toMovementPublic = (movement: StockMovement): StockMovementPublic => ({
  id: movement.id,
  catalogItemId: movement.catalogItemId,
  warehouseId: movement.warehouseId,
  tipo: movement.tipo,
  cantidad: Number(movement.cantidad),
  saldoResultante: Number(movement.saldoResultante),
  motivo: movement.motivo,
  referencia: movement.referencia,
  createdBy: movement.createdBy,
  fecha: movement.fecha,
  codigo: movement.catalogItem?.codigo ?? null,
  nombre: movement.catalogItem?.nombre ?? 'Ítem eliminado',
  warehouseCodigo: movement.warehouse?.codigo ?? '',
  warehouseNombre: movement.warehouse?.nombre ?? '',
});

const getOrCreateBalance = async (
  warehouseId: number,
  catalogItemId: number,
  transaction: Transaction,
): Promise<StockBalance> => {
  const [balance] = await StockBalance.findOrCreate({
    where: { warehouseId, catalogItemId },
    defaults: { warehouseId, catalogItemId, cantidad: 0 },
    transaction,
  });
  await balance.reload({ transaction, lock: Transaction.LOCK.UPDATE });
  return balance;
};

/**
 * Mantiene el stock global de catalog_items como suma de los saldos
 * por almacén, para que el catálogo, el dashboard y la OT sigan viendo
 * un total coherente.
 */
export const syncGlobalStock = async (
  catalogItemId: number,
  transaction: Transaction,
): Promise<number> => {
  const balances = await StockBalance.findAll({
    where: { catalogItemId },
    transaction,
    lock: Transaction.LOCK.UPDATE,
  });
  const cantidad = balances.reduce((total, balance) => total + Number(balance.cantidad), 0);
  await CatalogItem.update({ stock: cantidad }, { where: { id: catalogItemId }, transaction });
  return cantidad;
};

export const getDefaultWarehouse = async (transaction: Transaction): Promise<Warehouse> => {
  const central = await Warehouse.findOne({
    where: { codigo: 'CENTRAL', activo: true },
    transaction,
  });
  if (central) return central;
  const first = await Warehouse.findOne({
    where: { activo: true },
    order: [['id', 'ASC']],
    transaction,
  });
  if (!first) {
    throw ApiError.badRequest('No hay almacenes activos para descontar stock');
  }
  return first;
};

export interface WorkOrderConsumption {
  warehouseId: number;
  warehouseCodigo: string;
}

/**
 * Descuenta stock de un repuesto desde el almacén por defecto y lo
 * registra como consumo_ot con la referencia de la OT. Retorna el
 * almacén usado para poder devolverlo al mismo lugar.
 */
export const consumeForWorkOrder = async (
  args: {
    catalogItemId: number;
    cantidad: number;
    referencia: string;
    motivo: string;
    userId: number;
    warehouseId?: number;
  },
  transaction: Transaction,
): Promise<WorkOrderConsumption> => {
  if (!Number.isSafeInteger(args.cantidad) || args.cantidad <= 0) {
    throw ApiError.badRequest('La cantidad a consumir debe ser un entero positivo');
  }
  const catalogItem = await CatalogItem.findByPk(args.catalogItemId, {
    transaction,
    lock: Transaction.LOCK.UPDATE,
  });
  if (!catalogItem || catalogItem.tipo !== 'parte') {
    throw ApiError.badRequest('Solo los repuestos (tipo parte) manejan stock por almacén');
  }

  const warehouse =
    args.warehouseId === undefined
      ? await getDefaultWarehouse(transaction)
      : await Warehouse.findByPk(args.warehouseId, {
          transaction,
          lock: Transaction.LOCK.UPDATE,
        });
  if (!warehouse || !warehouse.activo) {
    throw ApiError.badRequest('El almacén seleccionado no existe o está inactivo');
  }
  await assertWarehouseAccess(warehouse.id, args.userId, transaction);
  const balance = await getOrCreateBalance(warehouse.id, catalogItem.id, transaction);
  if (balance.cantidad < args.cantidad) {
    throw ApiError.badRequest(
      `Stock insuficiente en ${warehouse.codigo} para ${catalogItem.nombre}. Disponible: ${balance.cantidad}, requerido: ${args.cantidad}`,
    );
  }

  const nuevoSaldo = balance.cantidad - args.cantidad;
  await balance.update({ cantidad: nuevoSaldo }, { transaction });
  await StockMovement.create(
    {
      catalogItemId: catalogItem.id,
      warehouseId: warehouse.id,
      tipo: 'consumo_ot',
      cantidad: args.cantidad,
      saldoResultante: nuevoSaldo,
      motivo: args.motivo,
      referencia: args.referencia,
      createdBy: args.userId,
    },
    { transaction },
  );
  await syncGlobalStock(catalogItem.id, transaction);

  return { warehouseId: warehouse.id, warehouseCodigo: warehouse.codigo };
};

/**
 * Devuelve al almacén donde se consumió (ingreso por devolución) y
 * sincroniza el stock global.
 */
export const restoreForWorkOrder = async (
  args: {
    catalogItemId: number;
    cantidad: number;
    warehouseId: number | null;
    referencia: string;
    motivo: string;
    userId: number;
  },
  transaction: Transaction,
): Promise<void> => {
  if (!Number.isSafeInteger(args.cantidad) || args.cantidad < 0) {
    throw ApiError.badRequest('La cantidad a devolver debe ser un entero no negativo');
  }
  if (args.cantidad <= 0) return;
  await CatalogItem.findByPk(args.catalogItemId, {
    transaction,
    lock: Transaction.LOCK.UPDATE,
  });
  const warehouse =
    args.warehouseId !== null ? await Warehouse.findByPk(args.warehouseId, { transaction }) : null;
  const target = warehouse ?? (await getDefaultWarehouse(transaction));

  const balance = await getOrCreateBalance(target.id, args.catalogItemId, transaction);
  const nuevoSaldo = balance.cantidad + args.cantidad;
  await balance.update({ cantidad: nuevoSaldo }, { transaction });
  await StockMovement.create(
    {
      catalogItemId: args.catalogItemId,
      warehouseId: target.id,
      tipo: 'ingreso',
      cantidad: args.cantidad,
      saldoResultante: nuevoSaldo,
      motivo: args.motivo,
      referencia: args.referencia,
      createdBy: args.userId,
    },
    { transaction },
  );
  await syncGlobalStock(args.catalogItemId, transaction);
};

export const listWarehouses = async (
  query: WarehouseQueryInput,
  userId?: number,
): Promise<ListWarehousesResult> => {
  const pagination = getPagination(query);
  const where: WarehouseWhere = {};
  const access = await getWarehouseScope(userId);
  if (access !== null) where.id = { [Op.in]: access };

  if (query.soloActivos === true) {
    where.activo = true;
  }
  if (query.search) {
    const pattern = `%${query.search}%`;
    where[Op.or] = [{ nombre: { [Op.like]: pattern } }, { codigo: { [Op.like]: pattern } }];
  }

  const { rows, count } = await Warehouse.findAndCountAll({
    where,
    include: [{ model: User, as: 'bodeguero', attributes: ['id', 'nombre'], required: false }],
    limit: pagination.limit,
    offset: pagination.offset,
    order: [['nombre', 'ASC']],
  });

  const balances = await StockBalance.findAll({
    where: { warehouseId: rows.map((row) => row.id) },
    attributes: ['warehouseId', 'catalogItemId', 'cantidad'],
  });
  const totalsByWarehouse = new Map<number, { totalItems: number; totalUnidades: number }>();
  for (const balance of balances) {
    const entry = totalsByWarehouse.get(balance.warehouseId) ?? { totalItems: 0, totalUnidades: 0 };
    if (balance.cantidad > 0) entry.totalItems += 1;
    entry.totalUnidades += balance.cantidad;
    totalsByWarehouse.set(balance.warehouseId, entry);
  }

  return {
    items: rows.map((row) => toWarehousePublic(row, totalsByWarehouse.get(row.id))),
    total: count,
    page: pagination.page,
    pageSize: pagination.limit,
    totalPages: count > 0 ? Math.ceil(count / pagination.limit) : 0,
  };
};

export const createWarehouse = async (data: CreateWarehouseInput, userId?: number): Promise<WarehousePublic> => {
  const access = await getWarehouseScope(userId);
  if (access === null) await assertWarehouseAssignment(userId, data.bodegueroUserId);
  else if (data.bodegueroUserId !== undefined) await assertWarehouseAssignment(userId, data.bodegueroUserId);
  const existing = await Warehouse.findOne({ where: { codigo: data.codigo } });
  if (existing) {
    throw ApiError.conflict('Ya existe un almacén con ese código');
  }
  const warehouse = await Warehouse.create({ ...data, ...(access !== null && { bodegueroUserId: userId }) });
  await warehouse.reload({ include: [{ model: User, as: 'bodeguero', attributes: ['id', 'nombre'] }] });
  return toWarehousePublic(warehouse);
};

export const updateWarehouse = async (
  id: number,
  data: UpdateWarehouseInput,
  userId?: number,
): Promise<WarehousePublic> => {
  if (userId !== undefined) await assertWarehouseAccess(id, userId);
  await assertWarehouseAssignment(userId, data.bodegueroUserId);
  const warehouse = await Warehouse.findByPk(id);
  if (!warehouse) {
    throw ApiError.notFound('Almacén no encontrado');
  }
  await warehouse.update({ ...data });
  await warehouse.reload({ include: [{ model: User, as: 'bodeguero', attributes: ['id', 'nombre'] }] });
  return toWarehousePublic(warehouse);
};

export const getWarehouseBalances = async (warehouseId: number, userId?: number): Promise<StockBalancePublic[]> => {
  if (userId !== undefined) await assertWarehouseAccess(warehouseId, userId);
  const warehouse = await Warehouse.findByPk(warehouseId);
  if (!warehouse) {
    throw ApiError.notFound('Almacén no encontrado');
  }
  const balances = await StockBalance.findAll({
    where: { warehouseId },
    include: [{ model: CatalogItem, attributes: ['codigo', 'nombre', 'precio', 'stockMinimo'] }],
    order: [[{ model: CatalogItem, as: 'catalogItem' }, 'nombre', 'ASC']],
  });
  const mainImages = await catalogProductMainImages(balances.map((balance) => balance.catalogItemId));
  return balances.map((balance) => {
    const minimo = Number(balance.catalogItem?.stockMinimo ?? 0);
    return {
      warehouseId: balance.warehouseId,
      catalogItemId: balance.catalogItemId,
      cantidad: balance.cantidad,
      codigo: balance.catalogItem?.codigo ?? null,
      nombre: balance.catalogItem?.nombre ?? 'Ítem eliminado',
      precio: Number(balance.catalogItem?.precio ?? 0),
      stockMinimo: minimo,
      bajoMinimo: balance.cantidad <= minimo,
      ...(mainImages.has(balance.catalogItemId) && { imagenPrincipal: mainImages.get(balance.catalogItemId) }),
    };
  });
};

export interface RegisterMovementOptions {
  /** Permite encadenar el movimiento a una transacción mayor (compras, anulaciones). */
  transaction?: Transaction;
  /** Referencia de trazabilidad; por ejemplo el código COMP-000001. */
  referencia?: string | null;
}

export const registerMovement = async (
  data: CreateStockMovementInput,
  userId: number,
  options: RegisterMovementOptions = {},
): Promise<StockMovementPublic> => {
  const run = async (transaction: Transaction): Promise<StockMovementPublic> => {
    await assertWarehouseAccess(data.warehouseId, userId, transaction);
    const catalogItem = await CatalogItem.findByPk(data.catalogItemId, {
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    const warehouse = await Warehouse.findByPk(data.warehouseId, { transaction });
    if (!warehouse) {
      throw ApiError.notFound('Almacén no encontrado');
    }
    if (!warehouse.activo) {
      throw ApiError.badRequest('El almacén está inactivo');
    }
    if (!catalogItem) {
      throw ApiError.notFound('Ítem de catálogo no encontrado');
    }
    if (catalogItem.tipo !== 'parte') {
      throw ApiError.badRequest('Solo los repuestos (tipo parte) manejan stock por almacén');
    }

    const cantidad = Number(data.cantidad);
    if (
      !Number.isSafeInteger(cantidad) ||
      cantidad < 0 ||
      (cantidad === 0 && data.tipo !== 'ajuste')
    ) {
      throw ApiError.badRequest(
        'La cantidad del movimiento debe ser un entero positivo (o cero para ajuste)',
      );
    }

    const balance = await getOrCreateBalance(data.warehouseId, data.catalogItemId, transaction);
    let nuevoSaldo: number;

    if (data.tipo === 'ingreso') {
      nuevoSaldo = balance.cantidad + cantidad;
    } else if (data.tipo === 'salida') {
      if (balance.cantidad < cantidad) {
        throw ApiError.badRequest(
          `Stock insuficiente en ${warehouse.codigo}. Disponible: ${balance.cantidad}, solicitado: ${cantidad}`,
        );
      }
      nuevoSaldo = balance.cantidad - cantidad;
    } else {
      nuevoSaldo = cantidad;
    }

    await balance.update({ cantidad: nuevoSaldo }, { transaction });
    await syncGlobalStock(data.catalogItemId, transaction);
    const movement = await StockMovement.create(
      {
        catalogItemId: data.catalogItemId,
        warehouseId: data.warehouseId,
        tipo: data.tipo === 'ajuste' ? 'ajuste' : data.tipo,
        cantidad,
        saldoResultante: nuevoSaldo,
        motivo: data.motivo,
        referencia: options.referencia ?? null,
        createdBy: userId,
      },
      { transaction },
    );

    const full = await StockMovement.findByPk(movement.id, {
      include: [
        { model: CatalogItem, attributes: ['codigo', 'nombre'] },
        { model: Warehouse, attributes: ['codigo', 'nombre'] },
      ],
      transaction,
    });
    if (!full) {
      throw ApiError.internal('No fue posible registrar el movimiento');
    }
    return toMovementPublic(full);
  };

  if (options.transaction) {
    return run(options.transaction);
  }

  return sequelize.transaction(run);
};

export interface StockTransferResult {
  salida: StockMovementPublic;
  ingreso: StockMovementPublic;
  referencia: string;
}

/**
 * Traslado entre almacenes con doble entrada atómica: salida en origen
 * y ingreso en destino con la misma referencia de trazabilidad.
 */
export const registerTransfer = async (
  data: CreateStockTransferInput,
  userId: number,
): Promise<StockTransferResult> => {
  await assertWarehouseAccess(data.originWarehouseId, userId);
  await assertWarehouseAccess(data.destinationWarehouseId, userId);
  const cantidad = Number(data.cantidad);
  if (!Number.isSafeInteger(cantidad) || cantidad <= 0) {
    throw ApiError.badRequest('La cantidad del traslado debe ser un entero positivo');
  }
  if (data.originWarehouseId === data.destinationWarehouseId) {
    throw ApiError.badRequest('El origen y el destino deben ser almacenes distintos');
  }
  const referencia = `TRAS-${Date.now().toString(36).toUpperCase()}`;

  const [salida, ingreso] = await sequelize.transaction(async (transaction) => {
    const catalogItem = await CatalogItem.findByPk(data.catalogItemId, {
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    const warehouses = await Warehouse.findAll({
      where: { id: [data.originWarehouseId, data.destinationWarehouseId] },
      order: [['id', 'ASC']],
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    const origin = warehouses.find((warehouse) => warehouse.id === data.originWarehouseId);
    const destination = warehouses.find(
      (warehouse) => warehouse.id === data.destinationWarehouseId,
    );

    if (!origin) {
      throw ApiError.notFound('Almacén origen no encontrado');
    }
    if (!destination) {
      throw ApiError.notFound('Almacén destino no encontrado');
    }
    if (!origin.activo || !destination.activo) {
      throw ApiError.badRequest('Origen y destino deben estar activos');
    }
    if (!catalogItem) {
      throw ApiError.notFound('Ítem de catálogo no encontrado');
    }
    if (catalogItem.tipo !== 'parte') {
      throw ApiError.badRequest('Solo los repuestos (tipo parte) manejan stock por almacén');
    }

    const originBalance = await getOrCreateBalance(origin.id, catalogItem.id, transaction);
    if (originBalance.cantidad < cantidad) {
      throw ApiError.badRequest(
        `Stock insuficiente en ${origin.codigo}. Disponible: ${originBalance.cantidad}, solicitado: ${cantidad}`,
      );
    }

    const nuevoSaldoOrigen = originBalance.cantidad - cantidad;
    await originBalance.update({ cantidad: nuevoSaldoOrigen }, { transaction });
    const salidaMovement = await StockMovement.create(
      {
        catalogItemId: catalogItem.id,
        warehouseId: origin.id,
        tipo: 'traslado_salida',
        cantidad,
        saldoResultante: nuevoSaldoOrigen,
        motivo: data.motivo,
        referencia,
        createdBy: userId,
      },
      { transaction },
    );

    const destinationBalance = await getOrCreateBalance(
      destination.id,
      catalogItem.id,
      transaction,
    );
    const nuevoSaldoDestino = destinationBalance.cantidad + cantidad;
    await destinationBalance.update({ cantidad: nuevoSaldoDestino }, { transaction });
    await syncGlobalStock(catalogItem.id, transaction);
    const ingresoMovement = await StockMovement.create(
      {
        catalogItemId: catalogItem.id,
        warehouseId: destination.id,
        tipo: 'traslado_ingreso',
        cantidad,
        saldoResultante: nuevoSaldoDestino,
        motivo: data.motivo,
        referencia,
        createdBy: userId,
      },
      { transaction },
    );

    return [salidaMovement, ingresoMovement];
  });

  const [fullSalida, fullIngreso] = await Promise.all([
    StockMovement.findByPk(salida.id, {
      include: [
        { model: CatalogItem, attributes: ['codigo', 'nombre'] },
        { model: Warehouse, attributes: ['codigo', 'nombre'] },
      ],
    }),
    StockMovement.findByPk(ingreso.id, {
      include: [
        { model: CatalogItem, attributes: ['codigo', 'nombre'] },
        { model: Warehouse, attributes: ['codigo', 'nombre'] },
      ],
    }),
  ]);
  if (!fullSalida || !fullIngreso) {
    throw ApiError.internal('No fue posible registrar el traslado');
  }

  return {
    salida: toMovementPublic(fullSalida),
    ingreso: toMovementPublic(fullIngreso),
    referencia,
  };
};

export const listMovements = async (
  query: StockMovementQueryInput,
  userId?: number,
): Promise<ListStockMovementsResult> => {
  const pagination = getPagination(query);
  const where: WhereOptions<InferAttributes<StockMovement>> = {};
  const access = await getWarehouseScope(userId);
  if (access !== null) {
    if (query.warehouseId !== undefined && !access.includes(query.warehouseId)) throw ApiError.forbidden('No tienes asignado este almacén.');
    where.warehouseId = { [Op.in]: access };
  }

  if (query.catalogItemId !== undefined) where.catalogItemId = query.catalogItemId;
  if (query.warehouseId !== undefined) where.warehouseId = query.warehouseId;
  if (query.tipo !== undefined) where.tipo = query.tipo;
  if (query.fechaDesde || query.fechaHasta) {
    const range: { [Op.gte]?: Date; [Op.lte]?: Date } = {};
    if (query.fechaDesde) range[Op.gte] = new Date(`${query.fechaDesde}T00:00:00.000Z`);
    if (query.fechaHasta) range[Op.lte] = new Date(`${query.fechaHasta}T23:59:59.999Z`);
    where.fecha = range;
  }

  const { rows, count } = await StockMovement.findAndCountAll({
    where,
    include: [
      { model: CatalogItem, attributes: ['codigo', 'nombre'] },
      { model: Warehouse, attributes: ['codigo', 'nombre'] },
    ],
    limit: pagination.limit,
    offset: pagination.offset,
    order: [['fecha', 'DESC']],
  });

  return {
    items: rows.map(toMovementPublic),
    total: count,
    page: pagination.page,
    pageSize: pagination.limit,
    totalPages: count > 0 ? Math.ceil(count / pagination.limit) : 0,
  };
};

const warehouseRequestInclude = [
  { model: WorkOrderItem, as: 'workOrderItem', attributes: ['id', 'expressPurchaseId'], required: false },
  {
    model: WorkOrder,
    as: 'workOrder',
    required: true,
    attributes: ['id', 'codigo', 'estado'],
    include: [
      { model: Client, as: 'client', attributes: ['id', 'nombre'] },
      { model: Vehicle, as: 'vehicle', attributes: ['id', 'patente', 'marca', 'modelo'] },
      { model: User, as: 'assignedMechanic', attributes: ['id', 'nombre'] },
    ],
  },
  {
    model: CatalogItem,
    as: 'catalogItem',
    required: true,
    attributes: ['id', 'codigo', 'nombre', 'stock', 'subtipo', 'division'],
  },
  { model: User, as: 'requester', attributes: ['id', 'nombre'] },
  { model: User, as: 'reviewer', attributes: ['id', 'nombre'] },
  { model: Warehouse, as: 'deliveredWarehouse', attributes: ['id', 'codigo', 'nombre'] },
  { model: User, as: 'deliverer', attributes: ['id', 'nombre'] },
];

const toWarehouseRequestPublic = (
  request: WorkOrderRequest,
): WarehouseWorkOrderRequestPublic => {
  if (!request.workOrder || !request.catalogItem || request.catalogItemId === null) {
    throw ApiError.internal('La solicitud de repuesto no tiene sus relaciones disponibles');
  }

  return {
    id: request.id,
    directPurchase: request.workOrderItem?.expressPurchaseId != null,
    workOrderId: request.workOrderId,
    workOrderItemId: request.workOrderItemId,
    catalogItemId: request.catalogItemId,
    estado: request.estado,
    motivo: request.motivo,
    cantidad: Number(request.cantidad ?? 0),
    precioAprobado:
      request.precioAprobado === null ? null : Number(request.precioAprobado),
    createdAt: request.createdAt,
    reviewedAt: request.reviewedAt,
    deliveredAt: request.deliveredAt ?? null,
    deliveryNote: request.deliveryNote ?? null,
    workOrder: {
      id: request.workOrder.id,
      codigo: request.workOrder.codigo,
      estado: request.workOrder.estado,
      client: request.workOrder.client
        ? { id: request.workOrder.client.id, nombre: request.workOrder.client.nombre }
        : null,
      vehicle: request.workOrder.vehicle
        ? {
            id: request.workOrder.vehicle.id,
            patente: request.workOrder.vehicle.patente,
            marca: request.workOrder.vehicle.marca,
            modelo: request.workOrder.vehicle.modelo,
          }
        : null,
      mechanic: request.workOrder.assignedMechanic
        ? {
            id: request.workOrder.assignedMechanic.id,
            nombre: request.workOrder.assignedMechanic.nombre,
          }
        : null,
    },
    catalogItem: {
      id: request.catalogItem.id,
      codigo: request.catalogItem.codigo,
      nombre: request.catalogItem.nombre,
      stock: Number(request.catalogItem.stock),
      subtipo: request.catalogItem.subtipo ?? null,
      division: request.catalogItem.division ?? null,
    },
    requester: request.requester
      ? { id: request.requester.id, nombre: request.requester.nombre }
      : null,
    reviewer: request.reviewer
      ? { id: request.reviewer.id, nombre: request.reviewer.nombre }
      : null,
    deliveredWarehouse: request.deliveredWarehouse
      ? {
          id: request.deliveredWarehouse.id,
          codigo: request.deliveredWarehouse.codigo,
          nombre: request.deliveredWarehouse.nombre,
        }
      : null,
    deliverer: request.deliverer
      ? { id: request.deliverer.id, nombre: request.deliverer.nombre }
      : null,
  };
};

export const listWorkOrderRequests = async (
  query: WarehouseRequestQueryInput,
  userId?: number,
): Promise<ListWarehouseWorkOrderRequestsResult> => {
  const pagination = getPagination(query);
  type RequestWhere = WhereOptions<InferAttributes<WorkOrderRequest>> & {
    [Op.and]?: Array<Record<string, unknown>>;
    [Op.or]?: WhereOptions<InferAttributes<WorkOrderRequest>>[];
  };
  const where: RequestWhere = { tipo: 'repuesto', estado: query.estado };
  const warehouseScope = await getWarehouseScope(userId);
  if (warehouseScope !== null) {
    where.catalogItemId = { [Op.in]: warehouseCatalogItemIds(warehouseScope) };
    if (query.estado === 'entregada') where.deliveredWarehouseId = { [Op.in]: warehouseScope };
  }
  const scope = await getSalesScope(userId);
  if (scope) {
    const visibility: Array<Record<string, unknown>> = [
      { '$workOrder.created_by$': scope.userId },
    ];
    if (scope.workOrderIds.length > 0) {
      visibility.push({ '$workOrder.id$': { [Op.in]: scope.workOrderIds } });
    }
    where[Op.and] = [{ [Op.or]: visibility }];
  }

  if (query.search && /^OT-\d{2,4}-\d+$/i.test(query.search)) {
    // A link to OT-26-12 must not include dispatches from OT-26-120.
    where[Op.and] = [...(where[Op.and] ?? []), { '$workOrder.codigo$': query.search }];
  } else if (query.search) {
    const pattern = `%${query.search}%`;
    where[Op.or] = [
      { '$workOrder.codigo$': { [Op.like]: pattern } },
      { '$workOrder.client.nombre$': { [Op.like]: pattern } },
      plateSearch('workOrder->vehicle.patente', query.search),
      { '$catalogItem.nombre$': { [Op.like]: pattern } },
      { '$catalogItem.codigo$': { [Op.like]: pattern } },
    ];
  }

  const { rows, count } = await WorkOrderRequest.findAndCountAll({
    where,
    include: warehouseRequestInclude,
    distinct: true,
    subQuery: false,
    limit: pagination.limit,
    offset: pagination.offset,
    order: [['reviewedAt', 'ASC'], ['id', 'ASC']],
  });

  const visibleStocks = warehouseScope === null ? null : await getScopedCatalogStocks(rows.flatMap((row) => row.catalogItemId === null ? [] : [row.catalogItemId]), warehouseScope);

  return {
    items: rows.map((row) => {
      const result = toWarehouseRequestPublic(row);
      if (visibleStocks) result.catalogItem.stock = visibleStocks.get(result.catalogItemId) ?? 0;
      return result;
    }),
    total: count,
    page: pagination.page,
    pageSize: pagination.limit,
    totalPages: count > 0 ? Math.ceil(count / pagination.limit) : 0,
  };
};

export const deliverWorkOrderRequest = async (
  requestId: number,
  data: DeliverWarehouseRequestInput,
  userId: number,
): Promise<WarehouseWorkOrderRequestPublic> => {
  const source = await WorkOrderRequest.findByPk(requestId, { attributes: ['workOrderId'] });
  if (!source) throw ApiError.notFound('Solicitud de repuesto no encontrada');
  await withWorkshopTransaction(async (transaction) => {
    const workOrder = await WorkOrder.findByPk(source.workOrderId, {
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    const request = await WorkOrderRequest.findByPk(requestId, {
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (!request || request.tipo !== 'repuesto') {
      throw ApiError.notFound('Solicitud de repuesto no encontrada');
    }
    if (request.workOrderId !== source.workOrderId) throw ApiError.conflict('La solicitud cambió de OT. Actualiza la vista antes de entregarla');
    if (request.estado !== 'aprobada') {
      throw ApiError.badRequest('La solicitud debe estar aprobada y pendiente de entrega');
    }
    if (
      request.catalogItemId === null ||
      request.workOrderItemId === null ||
      request.cantidad === null
    ) {
      throw ApiError.badRequest('La solicitud aprobada no tiene un repuesto asociado a la OT');
    }

    const item = await WorkOrderItem.findOne({
      where: { id: request.workOrderItemId, workOrderId: request.workOrderId },
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (!workOrder || !item) {
      throw ApiError.badRequest('La Orden de Trabajo o su repuesto asociado ya no existe');
    }
    if (['finalizada', 'entregada', 'cancelada'].includes(workOrder.estado)) {
      throw ApiError.badRequest('No se pueden entregar repuestos a una orden cerrada');
    }
    if (item.stockConsumido) {
      throw ApiError.badRequest('El repuesto ya fue entregado y descontado de inventario');
    }

    const quantity = Number(request.cantidad);
    if (!Number.isInteger(quantity) || quantity <= 0) {
      throw ApiError.badRequest('La cantidad solicitada debe ser un número entero positivo');
    }
    if (
      item.tipoLinea !== 'parte' ||
      item.catalogItemId !== request.catalogItemId ||
      Number(item.cantidad) !== quantity
    ) {
      throw ApiError.badRequest(
        'El repuesto o la cantidad de la OT ya no coincide con la solicitud aprobada',
      );
    }
    if (item.estadoOperativo === 'omitido' || item.estadoOperativo === 'completado') {
      throw ApiError.badRequest(
        'No se pueden entregar repuestos de una línea completada u omitida',
      );
    }

    if (item.expressPurchaseId == null && data.warehouseId === undefined) {
      throw ApiError.badRequest('Selecciona el almacén de salida para un repuesto de inventario');
    }
    await assertCatalogWarehouseAccess(request.catalogItemId, userId, transaction);
    const consumption = item.expressPurchaseId != null ? null : await consumeForWorkOrder(
      {
        catalogItemId: request.catalogItemId,
        cantidad: quantity,
        referencia: workOrder.codigo,
        motivo: `Entrega de bodega para ${workOrder.codigo} - solicitud #${request.id}`,
        userId,
        warehouseId: data.warehouseId,
      },
      transaction,
    );
    const deliveredAt = new Date();
    await item.update(
      {
        stockConsumido: consumption !== null,
        stockConsumidoCantidad: consumption ? quantity : 0,
        stockConsumidoAt: consumption ? deliveredAt : null,
        stockConsumidoWarehouseId: consumption?.warehouseId ?? null,
        entregadoBodega: true,
        entregadoBodegaAt: deliveredAt,
        bodegueroUserId: userId,
      },
      { transaction },
    );
    await request.update(
      {
        estado: 'entregada',
        deliveredWarehouseId: consumption?.warehouseId ?? null,
        deliveredBy: userId,
        deliveredAt,
        deliveryNote: data.comentario?.trim() || null,
      },
      { transaction },
    );
    await WorkOrderEvent.create(
      {
        workOrderId: workOrder.id,
        actorUserId: userId,
        tipo: 'actualizacion',
        descripcion: `Bodega entregó ${quantity} unidad(es) de ${item.descripcion}`.slice(0, 255),
        metadata: {
          requestId: request.id,
          workOrderItemId: item.id,
          catalogItemId: request.catalogItemId,
          warehouseId: consumption?.warehouseId ?? null,
          expressPurchaseId: item.expressPurchaseId ?? null,
          cantidad: quantity,
        },
      },
      { transaction },
    );
  });

  const delivered = await WorkOrderRequest.findByPk(requestId, {
    include: warehouseRequestInclude,
  });
  if (!delivered) {
    throw ApiError.internal('No fue posible recuperar la solicitud entregada');
  }
  return toWarehouseRequestPublic(delivered);
};
