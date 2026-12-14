import { DataTypes } from 'sequelize';

import type { QueryInterface } from 'sequelize';

const columnExists = async (
  queryInterface: QueryInterface,
  table: string,
  column: string,
): Promise<boolean> => {
  try {
    const columns = await queryInterface.describeTable(table);
    return Boolean(columns[column]);
  } catch {
    return false;
  }
};

const hasIndex = async (
  queryInterface: QueryInterface,
  table: string,
  indexName: string,
): Promise<boolean> => {
  try {
    const indexes = (await queryInterface.showIndex(table)) as unknown as Array<{ name: string }>;
    return indexes.some((index) => index.name === indexName);
  } catch {
    return false;
  }
};

/**
 * Subcategoría comercial de los repuestos ACC. Es texto y no un ENUM de la
 * base para que sumar una subcategoría nueva sea solo un cambio de shared.
 */
export async function up(queryInterface: QueryInterface): Promise<void> {
  if (!(await columnExists(queryInterface, 'catalog_items', 'subcategoria'))) {
    await queryInterface.addColumn('catalog_items', 'subcategoria', {
      type: DataTypes.STRING(30),
      allowNull: true,
    });
  }
  if (!(await hasIndex(queryInterface, 'catalog_items', 'catalog_items_subcategoria_idx'))) {
    await queryInterface.addIndex('catalog_items', ['subcategoria'], {
      name: 'catalog_items_subcategoria_idx',
    });
  }
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  if (await hasIndex(queryInterface, 'catalog_items', 'catalog_items_subcategoria_idx')) {
    await queryInterface.removeIndex('catalog_items', 'catalog_items_subcategoria_idx');
  }
  if (await columnExists(queryInterface, 'catalog_items', 'subcategoria')) {
    await queryInterface.removeColumn('catalog_items', 'subcategoria');
  }
}
