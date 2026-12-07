import { describe, expect, it, vi } from 'vitest';

import { down, up } from '../../database/migrations/082-rental-acts.js';

import type { QueryInterface } from 'sequelize';

describe('082 rental acts migration (no DB)', () => {
  const harness = (existing: string[] = [], hasCompositeKey = false) => {
    const tables = [...existing];
    const qi = {
      showAllTables: vi.fn(async () => tables),
      createTable: vi.fn(async (name: string) => { tables.push(name); }),
      getForeignKeyReferencesForTable: vi.fn(async () => hasCompositeKey ? [{ constraintName: 'rental_act_photos_act_fk' }] : []),
      addConstraint: vi.fn(async () => { hasCompositeKey = true; }), dropTable: vi.fn(),
    };
    return { qi, run: () => up(qi as unknown as QueryInterface) };
  };

  it('creates composite keys, private metadata and safe FKs without touching permissions or bookings', async () => {
    const { qi, run } = harness();
    await run();
    expect(qi.createTable.mock.calls.map(([name]) => name)).toEqual(['rental_acts', 'rental_act_photos']);
    expect(qi.createTable).toHaveBeenCalledWith('rental_acts', expect.objectContaining({
      reservation_id: expect.objectContaining({ primaryKey: true, onDelete: 'RESTRICT', references: { model: 'rental_reservations', key: 'id' } }),
      stage: expect.objectContaining({ primaryKey: true }), campos: expect.objectContaining({ allowNull: false }),
      expected_photo_slots: expect.objectContaining({ allowNull: false }), snapshot: expect.objectContaining({ allowNull: true }),
      confirmed_by: expect.objectContaining({ onDelete: 'RESTRICT' }),
    }), expect.objectContaining({ charset: 'utf8mb4' }));
    expect(qi.addConstraint).toHaveBeenCalledWith('rental_act_photos', expect.objectContaining({
      fields: ['reservation_id', 'stage'], references: { table: 'rental_acts', fields: ['reservation_id', 'stage'] }, onDelete: 'RESTRICT',
    }));
    await run();
    expect(qi.createTable).toHaveBeenCalledTimes(2); expect(qi.addConstraint).toHaveBeenCalledTimes(1);
  });

  it('repairs only the missing composite FK after interrupted creation', async () => {
    const { qi, run } = harness(['rental_acts', 'rental_act_photos']);
    await run(); expect(qi.createTable).not.toHaveBeenCalled(); expect(qi.addConstraint).toHaveBeenCalledOnce();
  });

  it('leaves existing tables and foreign keys intact and drops in child-first order', async () => {
    const { qi, run } = harness(['rental_acts', 'rental_act_photos'], true);
    await run(); expect(qi.createTable).not.toHaveBeenCalled(); expect(qi.addConstraint).not.toHaveBeenCalled();
    await down(qi as unknown as QueryInterface);
    expect(qi.dropTable.mock.calls.map(([name]) => name)).toEqual(['rental_act_photos', 'rental_acts']);
  });
});
