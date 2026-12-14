import {
  createCatalogItemSchema,
  createCatalogItemsBulkSchema,
  resolveCatalogClassification,
} from '@unithor/shared';
import { Op, Transaction } from 'sequelize';

import { publishCatalogChange } from './catalog-events.service.js';
import { catalogProductMainImages } from './catalog-product-image.service.js';
import { hasPermission } from './permission.service.js';
import { assertCatalogWarehouseAccess, assertWarehouseAccess, getScopedCatalogStocks, getWarehouseScope, warehouseCatalogItemIds } from './warehouse-access.service.js';
import { getDefaultWarehouse, registerMovement } from './warehouse.service.js';
import { sequelize } from '../config/database.js';
import { CatalogItem } from '../models/CatalogItem.js';
import { StockBalance } from '../models/StockBalance.js';
import { Warehouse } from '../models/Warehouse.js';
import { ApiError } from '../utils/ApiError.js';
import { getPagination } from '../utils/paginate.js';

import type { CatalogProductMainImage } from './catalog-product-image.service.js';
import type {
  CatalogAccSubcategory,
  CatalogDivision,
  CatalogItemQueryInput,
  CatalogSubtype,
  CatalogType,
  CreateCatalogItemInput,
  CreateCatalogItemsBulkInput,
  UnitMeasure,
  UpdateCatalogItemInput,
} from '@unithor/shared';
import type { InferAttributes, WhereOptions } from 'sequelize';

export interface CatalogStockByWarehouse {
  warehouseId: number;
  codigo: string;
  nombre: string;
  cantidad: number;
}

export interface CatalogItemPublic {
  id: number;
  tipo: CatalogType;
  division: CatalogDivision;
  subtipo: CatalogSubtype;
  subcategoria: CatalogAccSubcategory | null;
  codigo: string | null;
  nombre: string;
  descripcion: string | null;
  unidadMedida: UnitMeasure;
  precio: number;
  stock: number;
  stockMinimo: number;
  horasHombreEstandar: number | null;
  /** Presente en el listado; permite mostrar existencias por almacén. */
  stockPorAlmacen?: CatalogStockByWarehouse[];
  imagenPrincipal?: CatalogProductMainImage;
  createdAt: Date;
  updatedAt: Date;
}

export interface ListCatalogItemsResult {
  items: CatalogItemPublic[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface StockAdjustmentResult {
  item: CatalogItemPublic;
  stockAnterior: number;
  nuevoStock: number;
  delta: number;
  motivo: string | null;
}

type CatalogItemWhere = WhereOptions<InferAttributes<CatalogItem>> & {
  [Op.or]?: WhereOptions<InferAttributes<CatalogItem>>[];
};

const toCatalogItemPublic = (item: CatalogItem): CatalogItemPublic => ({
  id: item.id,
  tipo: item.tipo,
  division: item.division ?? (item.tipo === 'parte' ? 'ACC' : 'MEC'),
  subtipo: item.subtipo ?? (item.tipo === 'parte' ? 'en_stock' : item.tipo === 'especifico' ? 'especifico' : 'estandar'),
  subcategoria: item.subcategoria ?? null,
  codigo: item.codigo,
  nombre: item.nombre,
  descripcion: item.descripcion,
  unidadMedida: item.unidadMedida,
  precio: Number(item.precio),
  stock: Number(item.stock),
  stockMinimo: Number(item.stockMinimo ?? 0),
  horasHombreEstandar:
    item.horasHombreEstandar === null || item.horasHombreEstandar === undefined
      ? null
      : Number(item.horasHombreEstandar),
  createdAt: item.createdAt,
  updatedAt: item.updatedAt,
});

const normalizeCode = (code: string | null | undefined): string | null | undefined => {
  if (code === undefined || code === null) {
    return code;
  }

  const normalized = code.trim().toUpperCase();
  return normalized === '' ? null : normalized;
};

const assertCodeAvailable = async (
  code: string | null,
  excludeId?: number,
  transaction?: Transaction,
): Promise<void> => {
  if (code === null) {
    return;
  }

  const where: CatalogItemWhere = { codigo: code };
  if (excludeId !== undefined) {
    where.id = { [Op.ne]: excludeId };
  }

  const existing = await CatalogItem.findOne({ where, paranoid: false, transaction });
  if (existing) {
    throw ApiError.conflict('Ya existe un item con ese código');
  }
};

const assertStockPermission = async (userId?: number): Promise<number> => {
  if (!userId) throw ApiError.forbidden('Se requiere un usuario para modificar stock');
  const [canRead, canCreate] = await Promise.all([
    hasPermission(userId, 'almacen', 'read'),
    hasPermission(userId, 'almacen', 'create'),
  ]);
  if (!canRead || !canCreate) {
    throw ApiError.forbidden(
      'Necesitas permisos almacen.read y almacen.create para modificar stock',
    );
  }
  return userId;
};

const assertNoStock = async (item: CatalogItem, transaction: Transaction): Promise<void> => {
  const balance = await StockBalance.findOne({
    where: { catalogItemId: item.id, cantidad: { [Op.gt]: 0 } },
    transaction,
    lock: Transaction.LOCK.UPDATE,
  });
  if (Number(item.stock) > 0 || balance) {
    throw ApiError.conflict(
      'No se puede eliminar ni convertir en servicio un repuesto con existencias',
    );
  }
};

/**
 * Destino del stock inicial. Si la instalación todavía no tiene ningún
 * almacén, crea el almacén por defecto "Almacén Central"; si ya existen,
 * respeta el almacén elegido o el que `getDefaultWarehouse` determine.
 */
const resolveInitialWarehouse = async (
  warehouseId: number | undefined,
  transaction: Transaction,
): Promise<Warehouse> => {
  if (warehouseId !== undefined) {
    const warehouse = await Warehouse.findByPk(warehouseId, {
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (!warehouse || !warehouse.activo) {
      throw ApiError.badRequest('El almacén seleccionado no existe o está inactivo');
    }
    return warehouse;
  }

  try {
    return await getDefaultWarehouse(transaction);
  } catch (error) {
    const warehouseCount = await Warehouse.count({ transaction });
    if (warehouseCount > 0) throw error;

    return Warehouse.create(
      {
        codigo: 'CENTRAL',
        nombre: 'Almacén Central',
        direccion: 'Casa Matriz',
        activo: true,
      },
      { transaction },
    );
  }
};

export const listCatalogItems = async (
  query: CatalogItemQueryInput,
  userId?: number,
): Promise<ListCatalogItemsResult> => {
  const pagination = getPagination(query);
  const where: CatalogItemWhere = {};
  const scope = await getWarehouseScope(userId);
  if (scope !== null) where.id = { [Op.in]: warehouseCatalogItemIds(scope, query.soloConStock === true) };

  if (query.tipo !== undefined) {
    where.tipo = query.tipo;
  }

  if (query.division !== undefined) {
    where.division = query.division;
  }

  if (query.subtipo !== undefined) {
    where.subtipo = query.subtipo;
  }

  if (query.subcategoria !== undefined) {
    where.subcategoria = query.subcategoria;
    if (query.division === undefined) where.division = 'ACC';
  }

  if (query.search) {
    const pattern = `%${query.search}%`;
    where[Op.or] = [{ nombre: { [Op.like]: pattern } }, { codigo: { [Op.like]: pattern } }];
  }

  if (query.soloConStock === true) {
    if (query.tipo === undefined) {
      where.tipo = 'parte';
    }
    if (scope === null) where.stock = { [Op.gt]: 0 };
  }

  const { rows, count } = await CatalogItem.findAndCountAll({
    where,
    limit: pagination.limit,
    offset: pagination.offset,
    order: [
      ['nombre', 'ASC'],
      ['id', 'ASC'],
    ],
  });

  const balances = rows.length === 0
    ? []
    : await StockBalance.findAll({
        where: {
          catalogItemId: { [Op.in]: rows.map((item) => item.id) },
          cantidad: { [Op.gt]: 0 },
          ...(scope !== null && { warehouseId: { [Op.in]: scope } }),
        },
        include: [{ model: Warehouse, attributes: ['id', 'codigo', 'nombre'] }],
        order: [
          ['catalogItemId', 'ASC'],
          ['warehouseId', 'ASC'],
        ],
      });
  const stockByItem = new Map<number, CatalogStockByWarehouse[]>();
  const mainImages = await catalogProductMainImages(rows.filter((item) => item.tipo === 'parte').map((item) => item.id));
  for (const balance of balances) {
    const warehouse = balance.warehouse;
    if (!warehouse) continue;
    stockByItem.set(balance.catalogItemId, [
      ...(stockByItem.get(balance.catalogItemId) ?? []),
      {
        warehouseId: warehouse.id,
        codigo: warehouse.codigo,
        nombre: warehouse.nombre,
        cantidad: Number(balance.cantidad),
      },
    ]);
  }

  return {
    items: rows.map((item) => ({
      ...toCatalogItemPublic(item),
      ...(scope !== null && { stock: (stockByItem.get(item.id) ?? []).reduce((sum, balance) => sum + balance.cantidad, 0) }),
      stockPorAlmacen: stockByItem.get(item.id) ?? [],
      ...(mainImages.has(item.id) && { imagenPrincipal: mainImages.get(item.id) }),
    })),
    total: count,
    page: pagination.page,
    pageSize: pagination.limit,
    totalPages: count > 0 ? Math.ceil(count / pagination.limit) : 0,
  };
};

export const getCatalogItemById = async (id: number, userId?: number): Promise<CatalogItemPublic> => {
  if (userId !== undefined) await assertCatalogWarehouseAccess(id, userId);
  const item = await CatalogItem.findByPk(id);
  if (!item) {
    throw ApiError.notFound('Item de catálogo no encontrado');
  }

  const result = toCatalogItemPublic(item);
  if (item.tipo === 'parte') result.imagenPrincipal = (await catalogProductMainImages([id])).get(id);
  const scope = await getWarehouseScope(userId);
  if (scope !== null) result.stock = (await getScopedCatalogStocks([id], scope)).get(id) ?? 0;
  return result;
};

const createCatalogItemRecord = async (
  data: CreateCatalogItemInput,
  actorId: number | undefined,
  transaction: Transaction,
): Promise<CatalogItem> => {
  const codigo = normalizeCode(data.codigo) ?? null;
  await assertCodeAvailable(codigo, undefined, transaction);
  const initialStock = data.tipo === 'parte' ? data.stock : 0;
  if (initialStock > 0 && !actorId) {
    throw ApiError.forbidden('Se requiere un usuario para modificar stock');
  }

  const item = await CatalogItem.create(
    {
      tipo: data.tipo,
      division: data.division,
      subtipo: data.subtipo,
      subcategoria: data.subcategoria ?? null,
      codigo,
      nombre: data.nombre,
      descripcion: data.descripcion ?? null,
      unidadMedida: data.unidadMedida,
      precio: data.precio,
      stock: 0,
      stockMinimo: data.tipo === 'parte' ? data.stockMinimo : 0,
      horasHombreEstandar: data.horasHombreEstandar ?? null,
    },
    { transaction },
  );

  const scope = await getWarehouseScope(actorId, transaction);
  let initialWarehouse: Warehouse | undefined;
  if (data.tipo === 'parte' && (initialStock > 0 || data.warehouseId !== undefined || scope !== null)) {
    if (scope !== null && !scope.length) throw ApiError.forbidden('Necesitas un almacén asignado para registrar productos.');
    const targetId = data.warehouseId ?? (scope !== null ? scope[0] : undefined);
    if (targetId !== undefined && actorId !== undefined) await assertWarehouseAccess(targetId, actorId, transaction);
    initialWarehouse = await resolveInitialWarehouse(targetId, transaction);
    if (initialStock === 0) await StockBalance.findOrCreate({ where: { warehouseId: initialWarehouse.id, catalogItemId: item.id }, defaults: { warehouseId: initialWarehouse.id, catalogItemId: item.id, cantidad: 0 }, transaction });
  }
  if (initialStock > 0) {
    const warehouse = initialWarehouse!;
    await registerMovement(
      {
        catalogItemId: item.id,
        warehouseId: warehouse.id,
        tipo: 'ingreso',
        cantidad: initialStock,
        motivo: 'Stock inicial de catálogo',
      },
      actorId!,
      { transaction },
    );
    await item.reload({ transaction });
  }

  return item;
};

export const createCatalogItem = async (
  input: Omit<CreateCatalogItemInput, 'division' | 'subtipo' | 'subcategoria'> &
    Partial<Pick<CreateCatalogItemInput, 'division' | 'subtipo' | 'subcategoria'>>,
  userId?: number,
): Promise<CatalogItemPublic> => {
  const data = createCatalogItemSchema.parse(input);
  const initialStock = data.tipo === 'parte' ? data.stock : 0;
  return sequelize.transaction(async (transaction) => {
    const scope = await getWarehouseScope(userId, transaction);
    if (scope !== null && data.tipo !== 'parte') throw ApiError.forbidden('Desde almacén solo puedes registrar productos.');
    const actorId = initialStock > 0 ? await assertStockPermission(userId) : userId;
    const item = await createCatalogItemRecord(data, actorId, transaction);
    transaction.afterCommit(publishCatalogChange);
    return toCatalogItemPublic(item);
  });
};

/**
 * Alta masiva del escaneo de etiquetas/recibos. Todo el lote comparte el
 * almacén destino y se confirma en una sola transacción: si una fila falla,
 * no queda un catálogo parcialmente creado.
 */
export const createCatalogItemsBulk = async (
  input: CreateCatalogItemsBulkInput,
  userId?: number,
): Promise<CatalogItemPublic[]> => {
  const bulk = createCatalogItemsBulkSchema.parse(input);
  const rows = bulk.items.map((item) =>
    createCatalogItemSchema.parse({
      division: 'ACC',
      subtipo: item.aPedido ? 'a_pedido' : 'en_stock',
      subcategoria: item.subcategoria ?? null,
      codigo: item.codigo ?? null,
      nombre: item.nombre,
      descripcion: item.descripcion ?? null,
      unidadMedida: item.unidadMedida,
      precio: item.precio,
      stock: item.aPedido ? 0 : item.cantidad,
      stockMinimo: 0,
      warehouseId: bulk.warehouseId,
    }),
  );

  return sequelize.transaction(async (transaction) => {
    const actorId = rows.some((row) => row.stock > 0)
      ? await assertStockPermission(userId)
      : userId;
    const items: CatalogItem[] = [];
    for (const row of rows) {
      items.push(await createCatalogItemRecord(row, actorId, transaction));
    }
    transaction.afterCommit(publishCatalogChange);
    return items.map(toCatalogItemPublic);
  });
};

export const updateCatalogItem = async (
  id: number,
  data: UpdateCatalogItemInput,
  userId?: number,
): Promise<CatalogItemPublic> => {
  if (userId !== undefined) await assertCatalogWarehouseAccess(id, userId);
  return sequelize.transaction(async (transaction) => {
    const item = await CatalogItem.findByPk(id, { transaction, lock: Transaction.LOCK.UPDATE });
    if (!item) {
      throw ApiError.notFound('Item de catálogo no encontrado');
    }

    const classification = resolveCatalogClassification(data, {
      tipo: item.tipo, division: item.division, subtipo: item.subtipo,
    });
    const nextSubcategoria: CatalogAccSubcategory | null =
      classification.division === 'ACC'
        ? data.subcategoria === undefined
          ? item.subcategoria ?? null
          : data.subcategoria
        : null;
    const validated = createCatalogItemSchema.safeParse({
      ...data, ...classification, subcategoria: nextSubcategoria,
      nombre: data.nombre ?? item.nombre,
    });
    if (!validated.success) {
      throw ApiError.badRequest(validated.error.issues.map((issue) => issue.message).join('. '));
    }
    const nextType = classification.tipo;
    const scope = await getWarehouseScope(userId, transaction);
    if (scope !== null && nextType !== 'parte') throw ApiError.forbidden('Desde almacén solo puedes editar productos.');
    if (item.tipo === 'parte' && nextType !== 'parte') await assertNoStock(item, transaction);
    if (item.subtipo !== 'a_pedido' && classification.subtipo === 'a_pedido') {
      await assertNoStock(item, transaction);
    }
    const visibleStock = scope === null ? Number(item.stock) : (await getScopedCatalogStocks([id], scope, transaction)).get(id) ?? 0;
    if (nextType === 'parte' && data.stock !== undefined && data.stock !== visibleStock) {
      throw ApiError.badRequest(
        'Modifica el stock mediante movimientos de almacén, no desde el catálogo',
      );
    }
    const updatePayload: Partial<
      Pick<
        CatalogItem,
        | 'tipo'
        | 'division'
        | 'subtipo'
        | 'subcategoria'
        | 'codigo'
        | 'nombre'
        | 'descripcion'
        | 'unidadMedida'
        | 'precio'
        | 'stock'
        | 'stockMinimo'
        | 'horasHombreEstandar'
      >
    > = { ...classification, subcategoria: nextSubcategoria };

    if (data.codigo !== undefined) {
      const codigo = normalizeCode(data.codigo) ?? null;
      if (codigo !== item.codigo) {
        await assertCodeAvailable(codigo, item.id, transaction);
      }
      updatePayload.codigo = codigo;
    }

    if (data.nombre !== undefined) {
      updatePayload.nombre = data.nombre;
    }

    if (data.descripcion !== undefined) {
      updatePayload.descripcion = data.descripcion;
    }

    if (data.unidadMedida !== undefined) {
      updatePayload.unidadMedida = data.unidadMedida;
    }

    if (data.precio !== undefined) {
      updatePayload.precio = data.precio;
    }

    if (data.horasHombreEstandar !== undefined) {
      updatePayload.horasHombreEstandar = data.horasHombreEstandar;
    }

    if (nextType !== 'parte') {
      updatePayload.stock = 0;
      updatePayload.stockMinimo = 0;
    } else {
      if (data.stockMinimo !== undefined) {
        updatePayload.stockMinimo = data.stockMinimo;
      }
    }

    await item.update(updatePayload, { transaction });
    transaction.afterCommit(publishCatalogChange);
    const result = toCatalogItemPublic(item);
    if (scope !== null) result.stock = visibleStock;
    return result;
  });
};

export const adjustStock = async (
  id: number,
  delta: number,
  motivo?: string,
  userId?: number,
): Promise<StockAdjustmentResult> => {
  if (await getWarehouseScope(userId) !== null) throw ApiError.forbidden('Registra el ajuste desde tu almacén para indicar dónde se aplica.');
  return sequelize.transaction(async (transaction) => {
    const item = await CatalogItem.findByPk(id, {
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });

    if (!item) {
      throw ApiError.notFound('Item de catálogo no encontrado');
    }

    if (item.tipo !== 'parte') {
      throw ApiError.badRequest('Solo los repuestos (tipo parte) manejan inventario de stock');
    }

    const stockAnterior = Number(item.stock);
    if (!Number.isSafeInteger(delta))
      throw ApiError.badRequest('El ajuste debe ser un número entero');
    const nuevoStock = stockAnterior + delta;
    if (nuevoStock < 0) {
      throw ApiError.badRequest(
        `Stock insuficiente. Stock actual: ${stockAnterior}, intento de rebaja: ${Math.abs(delta)}`,
      );
    }

    const actorId = await assertStockPermission(userId);
    const balances = await StockBalance.findAll({
      where: { catalogItemId: id },
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });
    if (
      balances.reduce((total, balance) => total + Number(balance.cantidad), 0) !== stockAnterior
    ) {
      throw ApiError.conflict(
        'El stock global no coincide con los saldos por almacén. Requiere conciliación previa',
      );
    }
    if (delta !== 0) {
      const warehouse = await getDefaultWarehouse(transaction);
      await registerMovement(
        {
          catalogItemId: id,
          warehouseId: warehouse.id,
          tipo: delta > 0 ? 'ingreso' : 'salida',
          cantidad: Math.abs(delta),
          motivo: motivo ?? 'Ajuste de stock desde catálogo',
        },
        actorId,
        { transaction },
      );
      await item.reload({ transaction });
      transaction.afterCommit(publishCatalogChange);
    }

    return {
      item: toCatalogItemPublic(item),
      stockAnterior,
      nuevoStock,
      delta,
      motivo: motivo ?? null,
    };
  });
};

export const deleteCatalogItem = async (id: number, userId?: number): Promise<void> => {
  if (userId !== undefined) await assertCatalogWarehouseAccess(id, userId);
  await sequelize.transaction(async (transaction) => {
    const item = await CatalogItem.findByPk(id, { transaction, lock: Transaction.LOCK.UPDATE });
    if (!item) {
      throw ApiError.notFound('Item de catálogo no encontrado');
    }

    await assertNoStock(item, transaction);
    await item.destroy({ transaction });
    transaction.afterCommit(publishCatalogChange);
  });
};
