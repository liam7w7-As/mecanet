import 'reflect-metadata';

import { DataTypes } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { describe, expect, it, vi } from 'vitest';

import { down, up } from '../../database/migrations/081-rental-quotations.js';
import { RentalQuotation } from '../../models/RentalQuotation.js';

import type { CreateRentalQuotation, RentalBookingDetails } from '@unithor/shared';
import type { QueryInterface } from 'sequelize';

function fixture(existing = false, existingIndexes: string[] = []) {
  const tables = new Set(existing ? ['rental_quotations'] : []); const indexes = new Set(existingIndexes);
  const qi = {
    showAllTables: vi.fn(async () => [...tables]),
    createTable: vi.fn(async (name: string) => { tables.add(name); }),
    showIndex: vi.fn(async () => [...indexes].map((name) => ({ name }))),
    addIndex: vi.fn(async (_table: string, _fields: string[], options: { name: string }) => { indexes.add(options.name); }),
    dropTable: vi.fn(),
  };
  return { qi, typed: qi as unknown as QueryInterface };
}

describe('Migración 081 de cotizaciones (sin DB)', () => {
  it('crea tabla aditiva, FK y únicos; repetición no altera datos ni permisos', async () => {
    const { qi, typed } = fixture(); await up(typed); await up(typed);
    expect(qi.createTable).toHaveBeenCalledTimes(1); expect(qi.addIndex).toHaveBeenCalledTimes(3);
    const columns = (qi.createTable.mock.calls[0] as unknown as [string, Record<string, unknown>])[1];
    expect(columns).toMatchObject({
      input: { type: DataTypes.JSON, allowNull: false }, detalle: { type: DataTypes.JSON, allowNull: false },
      reservation_id: { allowNull: true, references: { model: 'rental_reservations', key: 'id' }, onDelete: 'RESTRICT' },
      created_by: { references: { model: 'users', key: 'id' } },
    });
    for (const [name, fields] of [['rental_quotations_request_unique', ['request_id']], ['rental_quotations_reservation_unique', ['reservation_id']]] as const) {
      expect(qi.addIndex).toHaveBeenCalledWith('rental_quotations', fields, { name, unique: true });
    }
    expect(qi.dropTable).not.toHaveBeenCalled();
  });
  it('recupera índices pendientes sin reemplazar tabla existente; down solo quita su tabla', async () => {
    const { qi, typed } = fixture(true, ['rental_quotations_request_unique']);
    await up(typed); expect(qi.createTable).not.toHaveBeenCalled(); expect(qi.addIndex).toHaveBeenCalledTimes(2);
    await down(typed); expect(qi.dropTable).toHaveBeenCalledTimes(1); expect(qi.dropTable).toHaveBeenCalledWith('rental_quotations');
  });
  it('deserializa input y detalle JSON de MariaDB como objetos y conserva objetos MySQL', () => {
    // Register metadata only. No authenticate/query/sync is ever called.
    new Sequelize({ dialect: 'mysql', logging: false, models: [RentalQuotation] });
    const row = RentalQuotation.build();
    const input = { nombre: 'Cliente QA', email: 'qa@example.com' } as CreateRentalQuotation;
    const detalle = { total: 123000, tamano: 'L' } as RentalBookingDetails;
    row.setDataValue('input', JSON.stringify(input) as unknown as CreateRentalQuotation);
    row.setDataValue('detalle', JSON.stringify(detalle) as unknown as RentalBookingDetails);
    expect(row.input).toEqual(input); expect(row.detalle).toEqual(detalle);
    row.setDataValue('input', input); row.setDataValue('detalle', detalle);
    expect(row.input).toEqual(input); expect(row.detalle).toEqual(detalle);
  });
});
