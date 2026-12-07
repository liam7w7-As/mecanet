import { createDefaultRentalConfiguration } from '@unithor/shared';
import { describe, expect, it, vi } from 'vitest';

import { up } from '../../database/migrations/080-rental-configuration.js';

import type { QueryInterface } from 'sequelize';

function fixture(initialTables: string[] = [], initialRevision: number | null = null) {
  const tables = new Set(initialTables);
  const indexes = new Set<string>();
  let saved = initialRevision === null ? null : { revision: initialRevision, configuration: { customized: true } as unknown };
  const qi = {
    showAllTables: vi.fn(async () => [...tables]),
    createTable: vi.fn(async (name: string) => { tables.add(name); }),
    showIndex: vi.fn(async () => [...indexes].map((name) => ({ name }))),
    addIndex: vi.fn(async (_table: string, _fields: string[], options: { name: string }) => { indexes.add(options.name); }),
    sequelize: { query: vi.fn(async (sql: string, options: { replacements: { configuration: string } }) => {
      if (!/^INSERT IGNORE INTO rental_configurations/.test(sql)) throw new Error('Unexpected mutation');
      if (!saved) saved = { revision: 1, configuration: JSON.parse(options.replacements.configuration) as unknown };
    }) },
  };
  return { qi, saved: () => saved };
}

describe('RentACar configuration migration 080 (no DB)', () => {
  it('creates the tables, unique sample identity, and shared defaults only once', async () => {
    const { qi, saved } = fixture();
    await up(qi as unknown as QueryInterface); await up(qi as unknown as QueryInterface);
    expect(qi.createTable).toHaveBeenCalledTimes(2); expect(qi.addIndex).toHaveBeenCalledTimes(1);
    expect(saved()).toEqual({ revision: 1, configuration: createDefaultRentalConfiguration() });
  });
  it('never overwrites an existing configuration or resources during repeated bootstrap', async () => {
    const { qi, saved } = fixture(['rental_configurations', 'rental_resources'], 8);
    await up(qi as unknown as QueryInterface); await up(qi as unknown as QueryInterface);
    expect(qi.createTable).not.toHaveBeenCalled();
    expect(saved()).toEqual({ revision: 8, configuration: { customized: true } });
    expect(qi.sequelize.query.mock.calls.every(([sql]) => !/\b(UPDATE|DELETE|DROP|REPLACE)\b/.test(sql))).toBe(true);
  });
  it('recovers an interrupted migration missing the index and singleton seed', async () => {
    const { qi, saved } = fixture(['rental_configurations', 'rental_resources']);
    await up(qi as unknown as QueryInterface);
    expect(qi.addIndex).toHaveBeenCalledWith('rental_resources', ['sample_key'], { name: 'rental_resources_sample_key_unique', unique: true });
    expect(saved()?.revision).toBe(1); expect(qi.createTable).not.toHaveBeenCalled();
  });
});
