import { Op } from 'sequelize';

import { sequelize } from '../config/database.js';
import { Role } from '../models/Role.js';
import { StockBalance } from '../models/StockBalance.js';
import { User } from '../models/User.js';
import { Warehouse } from '../models/Warehouse.js';
import { ApiError } from '../utils/ApiError.js';

import type { Transaction } from 'sequelize';

/** null is unrestricted; [] deliberately grants no warehouse data. Never take this scope from request parameters. */
export async function getWarehouseScope(actorUserId?: number, transaction?: Transaction): Promise<number[] | null> {
  if (actorUserId === undefined) return null; // Trusted internal operations may omit the actor.
  const user = await User.findOne({ where: { id: actorUserId, activo: true }, include: [{ model: Role, attributes: ['nombre'] }], transaction });
  if (!user?.role) throw ApiError.unauthorized('Usuario inactivo o no encontrado');
  if (user.role.nombre !== 'bodeguero') return null;
  return (await Warehouse.findAll({ where: { bodegueroUserId: actorUserId }, attributes: ['id'], transaction })).map(({ id }) => id);
}

export async function assertWarehouseAccess(warehouseId: number, actorUserId: number, transaction?: Transaction): Promise<void> {
  const scope = await getWarehouseScope(actorUserId, transaction);
  if (scope !== null && !scope.includes(warehouseId)) throw ApiError.forbidden('No tienes asignado este almacén.');
}

/** An inventory row at zero still belongs to its warehouse. This permits replenishment and photo updates. */
export async function assertCatalogWarehouseAccess(catalogItemId: number, actorUserId: number, transaction?: Transaction, mode: 'read' | 'write' = 'write'): Promise<void> {
  const scope = await getWarehouseScope(actorUserId, transaction);
  if (scope === null || (mode === 'read' && scope.length)) return;
  if (!scope.length || !await StockBalance.findOne({ where: { catalogItemId, warehouseId: { [Op.in]: scope } }, attributes: ['id'], transaction })) {
    throw ApiError.forbidden('Este producto no pertenece a tus almacenes asignados.');
  }
}

/** SQL subquery uses database-issued integer IDs only, including the deliberately empty scope. */
export const warehouseCatalogItemIds = (ids: readonly number[], inStock = false) => {
  if (ids.some((id) => !Number.isSafeInteger(id) || id <= 0)) throw ApiError.internal('Alcance de almacenes inválido');
  return sequelize.literal(`(SELECT catalog_item_id FROM stock_balances WHERE warehouse_id IN (${ids.length ? ids.join(',') : 'NULL'})${inStock ? ' AND cantidad > 0' : ''})`);
};

export async function assertWarehouseAssignment(actorUserId: number | undefined, responsibleId: number | null | undefined): Promise<void> {
  if (responsibleId === undefined) return;
  if (actorUserId !== undefined) {
    const actor = await User.findOne({ where: { id: actorUserId, activo: true }, include: [{ model: Role, attributes: ['nombre'] }] });
    if (!actor?.role || !['admin', 'desarrollador'].includes(actor.role.nombre)) throw ApiError.forbidden('Solo administración puede asignar el bodeguero responsable.');
  }
  if (responsibleId === null) return;
  const responsible = await User.findOne({ where: { id: responsibleId, activo: true }, include: [{ model: Role, attributes: ['nombre'] }] });
  if (responsible?.role?.nombre !== 'bodeguero') throw ApiError.badRequest('Selecciona un bodeguero activo.');
}

export async function listWarehouseResponsibles(actorUserId: number) {
  await assertWarehouseAssignment(actorUserId, null);
  return (await User.findAll({ where: { activo: true }, attributes: ['id', 'nombre'], include: [{ model: Role, required: true, where: { nombre: 'bodeguero' }, attributes: [] }], order: [['nombre', 'ASC'], ['id', 'ASC']] }))
    .map(({ id, nombre }) => ({ id, nombre }));
}

export async function getScopedCatalogStocks(itemIds: number[], warehouseIds: number[], transaction?: Transaction) {
  const stocks = new Map<number, number>();
  if (!itemIds.length || !warehouseIds.length) return stocks;
  const rows = await StockBalance.findAll({ where: { catalogItemId: { [Op.in]: itemIds }, warehouseId: { [Op.in]: warehouseIds } }, attributes: ['catalogItemId', 'cantidad'], transaction });
  for (const row of rows) stocks.set(row.catalogItemId, (stocks.get(row.catalogItemId) ?? 0) + Number(row.cantidad));
  return stocks;
}
