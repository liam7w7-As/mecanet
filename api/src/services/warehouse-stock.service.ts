import { Op } from 'sequelize';

import { StockBalance } from '../models/StockBalance.js';
import { Warehouse } from '../models/Warehouse.js';

export interface CatalogStockByWarehouse {
  warehouseId: number;
  codigo: string;
  nombre: string;
  cantidad: number;
}

export async function stockByWarehouse(ids: number[], activeOnly = false) {
  const balances = ids.length === 0
    ? []
    : await StockBalance.findAll({
        where: {
          catalogItemId: { [Op.in]: ids },
          cantidad: { [Op.gt]: 0 },
        },
        include: [{ model: Warehouse, ...(activeOnly && { where: { activo: true } }), attributes: ['id', 'codigo', 'nombre'] }],
        order: [
          ['catalogItemId', 'ASC'],
          ['warehouseId', 'ASC'],
        ],
      });
  const stockByItem = new Map<number, CatalogStockByWarehouse[]>();
  for (const balance of balances) {
    const warehouse = balance.warehouse;
    if (!warehouse) continue;
    const stock = stockByItem.get(balance.catalogItemId) ?? [];
    stock.push({
      warehouseId: warehouse.id,
      codigo: warehouse.codigo,
      nombre: warehouse.nombre,
      cantidad: Number(balance.cantidad),
    });
    stockByItem.set(balance.catalogItemId, stock);
  }

  return stockByItem;
}
