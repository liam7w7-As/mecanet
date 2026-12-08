import ExcelJS from 'exceljs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { importFleetVehicles, previewFleetImport } from '../fleet-import.service.js';

import type { RentalVehicleCategory } from '@unithor/shared';

const mocks = vi.hoisted(() => ({
  categories: [] as RentalVehicleCategory[],
  fleet: [] as Record<string, unknown>[],
  findFleet: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  configuration: vi.fn(),
  transaction: { LOCK: { UPDATE: 'UPDATE' } },
  query: vi.fn(),
}));
vi.mock('../../../config/database.js', () => ({
  sequelize: {
    transaction: async (run: (transaction: object) => Promise<unknown>) => run(mocks.transaction),
    query: mocks.query,
  },
}));
vi.mock('../../../config/env.js', () => ({ env: { JWT_ACCESS_SECRET: 'fleet-category-isolated-test' } }));
vi.mock('../../../models/FleetVehicle.js', () => ({
  FleetVehicle: { findAll: mocks.findFleet, create: mocks.create },
}));
vi.mock('../../../models/Vehicle.js', () => ({ Vehicle: { findAll: async () => [] } }));
vi.mock('../../permission.service.js', () => ({ hasPermission: async () => true }));
vi.mock('../../rental-configuration.service.js', () => ({ getRentalConfiguration: mocks.configuration }));

const actor = { userId: 41, role: 'admin' };
const spreadsheet = async (values: Record<string, string | number | null>): Promise<Buffer> => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Datos');
  sheet.addRow(Object.keys(values));
  sheet.addRow(Object.values(values));
  return Buffer.from(await book.xlsx.writeBuffer());
};
const existing = (overrides: Record<string, unknown> = {}) => {
  const data = {
    id: 7, patente: 'AB-CD-12', codigoInterno: 'FL-007', marca: 'Toyota', modelo: 'Corolla',
    ano: 2024, color: null, vinChasis: null, motor: null, kilometraje: 1200,
    combustible: null, transmision: null, sucursal: null, responsable: null,
    propietario: 'Propietario privado', estadoOperativo: 'disponible',
    categoriaRentacar: 'sedan', motivoBaja: null, fechaBaja: null, deletedAt: null,
    updatedAt: new Date('2026-12-01T12:00:00Z'), ...overrides,
  };
  return { ...data, get: () => ({ ...data }), update: mocks.update };
};
const commit = async (file: Buffer) => {
  const preview = await previewFleetImport(file, 'flota.xlsx', actor);
  return importFleetVehicles(file, 'flota.xlsx', false, { ...actor, previewToken: preview.previewToken });
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.categories = [
    { id: 'sedan', nombre: 'Sedán', activo: true },
    { id: 'pickup-24', nombre: 'Pickup 2.4', activo: true },
    { id: 'suv-m', nombre: 'SUV Mediano', activo: true },
    { id: 'retirada', nombre: 'Antigua', activo: false },
  ];
  mocks.fleet = [];
  mocks.findFleet.mockImplementation(async () => mocks.fleet);
  mocks.configuration.mockImplementation(async () => ({ configuration: { categorias: mocks.categories } }));
  mocks.create.mockResolvedValue({ id: 20 });
});

describe('Categoría Rent a Car al importar flota, sin DB', () => {
  it.each([
    ['Categoría Rent a Car', '  SEDAN  ', 'sedan'],
    ['categoria_rentacar', 'PICKUP-24', 'pickup-24'],
    ['category', 'suv   mediano', 'suv-m'],
    ['categoria', 'sedán', 'sedan'],
    ['rental category', 'PÍCKUP-24', 'pickup-24'],
    ['rent a car category', 'Pickup 2.4', 'pickup-24'],
    ['categoriaRentacarNombre', 'Sedán', 'sedan'],
  ])('resuelve %s=%s a ID estable %s', async (header, value, id) => {
    const file = await spreadsheet({ Patente: 'ABCD12', [header]: value });
    const preview = await previewFleetImport(file, 'flota.xlsx', actor);
    expect(preview.rows[0]).toMatchObject({ status: 'valid', values: { categoriaRentacar: id } });
    expect(mocks.create).not.toHaveBeenCalled();
    const result = await importFleetVehicles(file, 'flota.xlsx', false, {
      ...actor, previewToken: preview.previewToken,
    });
    expect(result.created).toBe(1);
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({ categoriaRentacar: id }), { transaction: mocks.transaction },
    );
    expect(mocks.configuration).toHaveBeenCalledWith(mocks.transaction);
  });

  it('prioriza el ID sobre otro nombre coincidente', async () => {
    mocks.categories.push({ id: 'otro', nombre: 'sedan', activo: true });
    const preview = await previewFleetImport(
      await spreadsheet({ Patente: 'ABCD12', category: 'sedan' }), 'flota.xlsx', actor,
    );
    expect(preview.rows[0].values.categoriaRentacar).toBe('sedan');
  });

  it.each(['', '   ', null])('crea sin categoría cuando la celda está vacía (%s)', async (value) => {
    const result = await commit(await spreadsheet({ Patente: 'ABCD12', category: value }));
    expect(result.created).toBe(1);
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({ categoriaRentacar: null }), expect.anything(),
    );
  });

  it('crea sin categoría con una plantilla antigua', async () => {
    await commit(await spreadsheet({ Patente: 'ABCD12', Marca: 'Toyota' }));
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({ categoriaRentacar: null }), expect.anything(),
    );
  });

  it.each(['sedan', 'retirada', 'eliminada', null])(
    'conserva la categoría existente %s con columna vacía o ausente', async (id) => {
      mocks.fleet = [existing({ categoriaRentacar: id })];
      const categoryCells: Record<string, string | null>[] = [
        {}, { category: '' }, { category: '   ' }, { category: null },
      ];
      for (const category of categoryCells) {
        const result = await commit(await spreadsheet({ ID: 7, Marca: 'Ford', ...category }));
        expect(result.updated).toBe(1);
        expect(mocks.update).toHaveBeenLastCalledWith({ marca: 'Ford' }, { transaction: mocks.transaction });
        expect(result.rows[0].values.categoriaRentacar).toBe(id);
      }
    },
  );

  it('actualiza la categoría por ID sin modificar otros campos', async () => {
    mocks.fleet = [existing()];
    const result = await commit(await spreadsheet({ ID: 7, category: 'PICKUP-24' }));
    expect(result.updated).toBe(1);
    expect(mocks.update).toHaveBeenCalledWith({ categoriaRentacar: 'pickup-24' }, { transaction: mocks.transaction });
    expect(result.rows[0].changes).toContainEqual({
      field: 'categoriaRentacar', label: 'Categoría Rent a Car', before: 'sedan', after: 'pickup-24',
    });
  });

  it('reimporta el nombre de la misma categoría sin escribir', async () => {
    mocks.fleet = [existing()];
    const result = await commit(await spreadsheet({ ID: 7, category: 'SEDÁN' }));
    expect(result).toMatchObject({ unchanged: 1, created: 0, updated: 0 });
    expect(result.rows[0].changes).toEqual([]);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it.each(['Antigua', 'RETIRADA'])('permite conservar la categoría inactiva asignada por %s', async (value) => {
    mocks.fleet = [existing({ categoriaRentacar: 'retirada' })];
    const result = await commit(await spreadsheet({ ID: 7, category: value, Marca: 'Ford' }));
    expect(result.updated).toBe(1);
    expect(mocks.update).toHaveBeenCalledWith(
      { categoriaRentacar: 'retirada', marca: 'Ford' }, { transaction: mocks.transaction },
    );
  });

  it.each(['No existe', 'Antigua', 'retirada'])(
    'presenta conflicto legible por %s sin crear categorías', async (value) => {
      const preview = await previewFleetImport(
        await spreadsheet({ Patente: 'ABCD12', category: value }), 'flota.xlsx', actor,
      );
      expect(preview).toMatchObject({ conflictRows: 1, errorRows: 0, validRows: 0 });
      expect(preview.rows[0].messages.join(' ')).toContain('categoría Rent a Car');
      expect(preview.rows[0].messages.join(' ')).toContain(value === 'No existe' ? 'no existe' : 'inactiva');
      expect(mocks.create).not.toHaveBeenCalled();
    },
  );

  it('impide reasignar una categoría inactiva a otro vehículo', async () => {
    mocks.fleet = [existing()];
    const result = await commit(await spreadsheet({ ID: 7, category: 'Antigua' }));
    expect(result.conflicts).toBe(1);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it.each(['inactive', 'deleted', 'name-reassigned'] as const)(
    'vuelve a resolver al confirmar y rechaza una vista previa obsoleta (%s)', async (change) => {
      mocks.categories[0].nombre = 'Sedán clásico';
      const file = await spreadsheet({ Patente: 'ABCD12', category: 'Sedán clásico' });
      const preview = await previewFleetImport(file, 'flota.xlsx', actor);
      if (change === 'inactive') mocks.categories[0].activo = false;
      if (change === 'deleted') mocks.categories.shift();
      if (change === 'name-reassigned') {
        mocks.categories[0].nombre = 'Nuevo nombre';
        mocks.categories.push({ id: 'nuevo', nombre: 'Sedán clásico', activo: true });
      }
      await expect(importFleetVehicles(file, 'flota.xlsx', false, {
        ...actor, previewToken: preview.previewToken,
      })).rejects.toMatchObject({ statusCode: 409, code: 'IMPORT_PREVIEW_CHANGED' });
      expect(mocks.configuration).toHaveBeenLastCalledWith(mocks.transaction);
      expect(mocks.create).not.toHaveBeenCalled();
      expect(mocks.update).not.toHaveBeenCalled();
    },
  );

  it('permite confirmar un ID estable aunque cambie su nombre', async () => {
    const file = await spreadsheet({ Patente: 'ABCD12', category: 'sedan' });
    const preview = await previewFleetImport(file, 'flota.xlsx', actor);
    mocks.categories[0].nombre = 'Sedán renovado';
    const result = await importFleetVehicles(file, 'flota.xlsx', false, {
      ...actor, previewToken: preview.previewToken,
    });
    expect(result.created).toBe(1);
  });

  it('ejecuta también el validador vigente inmediatamente antes de escribir', async () => {
    const file = await spreadsheet({ Patente: 'ABCD12', category: 'sedan' });
    const preview = await previewFleetImport(file, 'flota.xlsx', actor);
    const current = mocks.categories.map((category) => ({ ...category }));
    mocks.configuration
      .mockResolvedValueOnce({ configuration: { categorias: current } })
      .mockResolvedValueOnce({ configuration: { categorias: [] } });
    const result = await importFleetVehicles(file, 'flota.xlsx', false, {
      ...actor, previewToken: preview.previewToken,
    });
    expect(result).toMatchObject({ created: 0, failed: 1 });
    expect(result.rows[0].messages.join(' ')).toContain('ya no existe');
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('protege al propietario privado al importar la categoría con permisos de flota', async () => {
    mocks.fleet = [existing()];
    const file = await spreadsheet({ ID: 7, category: 'Pickup 2.4' });
    const publicActor = { userId: 42, role: 'asesor' };
    const preview = await previewFleetImport(file, 'flota.xlsx', publicActor);
    expect(mocks.findFleet).toHaveBeenCalledWith(expect.objectContaining({
      attributes: { exclude: ['propietario'] },
    }));
    expect(preview.rows[0].values).not.toHaveProperty('propietario');
    expect(preview.rows[0].changes).not.toContainEqual(expect.objectContaining({ field: 'propietario' }));
    const result = await importFleetVehicles(file, 'flota.xlsx', false, {
      ...publicActor, previewToken: preview.previewToken,
    });
    expect(result.updated).toBe(1);
    expect(mocks.update).toHaveBeenCalledWith({ categoriaRentacar: 'pickup-24' }, expect.anything());
  });

  it('rechaza una columna privada antes de leer registros o configuración', async () => {
    const file = await spreadsheet({ Patente: 'ABCD12', category: 'Sedán', Propietario: 'Privado' });
    await expect(previewFleetImport(file, 'flota.xlsx', { userId: 42, role: 'asesor' }))
      .rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.findFleet).not.toHaveBeenCalled();
    expect(mocks.configuration).not.toHaveBeenCalled();
  });
});
