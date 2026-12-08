import ExcelJS from 'exceljs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { FLEET_IMPORT_COLUMNS, aliasesOf } from '../import-columns.js';
import { buildImportTemplate } from '../import-template.service.js';
import { readSpreadsheet } from '../spreadsheet.service.js';

import type { RentalVehicleCategory } from '@unithor/shared';

const mocks = vi.hoisted(() => ({ categories: vi.fn() }));
vi.mock('../../rental-category.service.js', () => ({ listRentalVehicleCategories: mocks.categories }));
const load = async (bytes: Buffer) => {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(bytes as unknown as ExcelJS.Buffer);
  return book;
};
const categoryColumn = FLEET_IMPORT_COLUMNS.find((column) => column.key === 'categoriaRentacar')!;
const columnNumber = (sheet: ExcelJS.Worksheet, header: string): number => {
  let found = 0;
  sheet.getRow(1).eachCell((cell, column) => { if (cell.value === header) found = column; });
  return found;
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.categories.mockResolvedValue([
    { id: 'sedan', nombre: 'Sedán', activo: true },
    { id: 'vieja', nombre: 'Antigua', activo: false },
  ]);
});

describe('Plantilla de categoría Rent a Car, sin DB', () => {
  it('incluye la columna opcional con reglas explícitas y sin registros de ejemplo', async () => {
    const bytes = await buildImportTemplate('fleet-vehicles');
    const book = await load(bytes);
    const sheet = book.getWorksheet('Datos')!;
    const column = columnNumber(sheet, categoryColumn.header);
    expect(column).toBeGreaterThan(0);
    expect(categoryColumn.required).toBe(false);
    expect(sheet.getCell(1, column).note).toContain('Vacío conserva la categoría existente');
    expect(sheet.getCell(1, column).note).toContain('No se crean categorías');
    expect(sheet.getCell(1, column).note).toContain('inactiva');
    expect(sheet.getColumn(column).numFmt).toBe('@');
    await expect(readSpreadsheet(bytes, { aliases: aliasesOf(FLEET_IMPORT_COLUMNS), required: [] }))
      .rejects.toMatchObject({ message: 'El archivo no contiene filas de datos para importar' });
    sheet.getCell('A2').value = 7;
    sheet.getCell(2, column).value = 'Sedán';
    const data = await readSpreadsheet(Buffer.from(await book.xlsx.writeBuffer()), {
      aliases: aliasesOf(FLEET_IMPORT_COLUMNS), required: [],
    });
    expect(data.mappedColumns.categoriaRentacar).toBe('Categoría Rent a Car');
    expect(data.rows).toHaveLength(1);
    expect(data.rows[0].values.categoriaRentacar).toBe('Sedán');
    expect(columnNumber(sheet, 'Propietario')).toBe(0);
  });

  it('sugiere nombres activos actuales y permite escribir IDs o conservar una categoría inactiva', async () => {
    const book = await load(await buildImportTemplate('fleet-vehicles', true));
    const data = book.getWorksheet('Datos')!;
    const lookup = book.getWorksheet('Categorías Rent a Car')!;
    const column = columnNumber(data, categoryColumn.header);
    expect(columnNumber(data, 'Propietario')).toBeGreaterThan(0);
    expect(lookup.state).toBe('hidden');
    expect(lookup.getRow(2).values).toEqual([undefined, 'sedan', 'Sedán']);
    expect(lookup.rowCount).toBe(2);
    expect(book.definedNames.getRanges('RentalVehicleCategories').ranges)
      .toEqual(["'Categorías Rent a Car'!$B$2"]);
    for (const row of [2, 301]) {
      expect(data.getCell(row, column).dataValidation).toMatchObject({
        type: 'list', allowBlank: true, formulae: ['RentalVehicleCategories'], showInputMessage: true,
      });
      expect(data.getCell(row, column).dataValidation.showErrorMessage).not.toBe(true);
    }
  });

  it('soporta nombres con comas y catálogos que superan 255 caracteres sin lista inline', async () => {
    const categories: RentalVehicleCategory[] = Array.from({ length: 40 }, (_, index) => ({
      id: `tipo-${index}`, nombre: `Categoría ${index}, edición especial`, activo: true,
    }));
    mocks.categories.mockResolvedValue(categories);
    const book = await load(await buildImportTemplate('fleet-vehicles'));
    const lookup = book.getWorksheet('Categorías Rent a Car')!;
    expect(lookup.rowCount).toBe(41);
    expect(lookup.getCell('B41').value).toBe(categories[39].nombre);
    expect(book.definedNames.getRanges('RentalVehicleCategories').ranges)
      .toEqual(["'Categorías Rent a Car'!$B$2:$B$41"]);
  });

  it('mantiene la columna opcional aunque no existan categorías activas', async () => {
    mocks.categories.mockResolvedValue([{ id: 'antigua', nombre: 'Antigua', activo: false }]);
    const book = await load(await buildImportTemplate('fleet-vehicles'));
    const data = book.getWorksheet('Datos')!;
    expect(columnNumber(data, categoryColumn.header)).toBeGreaterThan(0);
    expect(book.getWorksheet('Categorías Rent a Car')).toBeUndefined();
  });

  it('no consulta categorías Rent a Car para plantillas de otros módulos', async () => {
    await buildImportTemplate('vehicles');
    expect(mocks.categories).not.toHaveBeenCalled();
  });
});
