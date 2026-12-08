import { RENTAL_NO_SHOW_MS } from '@unithor/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { assertRentalContractMutable, assertRentalContractSigned, getRentalContractState } from '../rental-contract-lifecycle.service.js';

import type { RentalBooking } from '../../models/Rental.js';
import type { RentalContract } from '../../models/RentalContract.js';
import type { Transaction } from 'sequelize';

const db = vi.hoisted(() => ({ contractFind: vi.fn() }));
vi.mock('../../models/RentalContract.js', () => ({ RentalContract: { findByPk: db.contractFind } }));
const tx = { LOCK: { UPDATE: 'UPDATE' } } as Transaction;
const now = new Date('2026-12-08T16:00:00Z');
const booking = (patch: Partial<RentalBooking> = {}) => ({ id: 7, retiroAt: new Date(now.getTime() + 3600000),
  depositoConfirmadoAt: null, entregadoAt: null, devueltoAt: null, canceladoAt: null, noShowAt: null, ...patch }) as RentalBooking;
const contract = (patch: Partial<RentalContract> = {}) => ({ estado: 'borrador', garantiaEstado: 'pendiente', ...patch }) as RentalContract;
const signed = () => contract({ estado: 'activo', garantiaEstado: 'retenida', signedAt: new Date(), signedBy: 9,
  signatureStorageKey: 'private/signature.png', signatureSha256: 'a'.repeat(64), signedSnapshot: { reserva: {}, campos: {} } as RentalContract['signedSnapshot'] });

describe('Contract lifecycle without finance or booking service dependencies', () => {
  beforeEach(() => vi.resetAllMocks());

  it('keeps returned contracts open after guarantee release until explicit finalization', () => {
    const returned = booking({ devueltoAt: now });
    expect(getRentalContractState(returned, contract({ estado: 'activo', garantiaEstado: 'liberada' }), now)).toBe('devuelto_por_cobrar');
    expect(getRentalContractState(returned, contract({ estado: 'finalizado', garantiaEstado: 'liberada' }), now)).toBe('finalizado');
  });

  it('does not void an unpaid undelivered draft just because pickup is in the past', () => {
    const old = booking({ retiroAt: new Date(now.getTime() - 3 * 86400000) });
    expect(getRentalContractState(old, null, now)).toBe('borrador');
    expect(getRentalContractState(old, contract(), now)).toBe('borrador');
    expect(getRentalContractState({ ...old, noShowAt: now } as RentalBooking, contract(), now)).toBe('anulado');
  });

  it('applies the two-hour cutoff only to a confirmed deposit and never to a delivered booking', () => {
    const confirmed = booking({ retiroAt: new Date(now.getTime() - RENTAL_NO_SHOW_MS), depositoConfirmadoAt: now });
    expect(getRentalContractState(confirmed, contract(), new Date(now.getTime() - 1))).toBe('borrador');
    expect(getRentalContractState(confirmed, contract(), now)).toBe('anulado');
    expect(getRentalContractState({ ...confirmed, entregadoAt: now } as RentalBooking, signed(), now)).toBe('activo');
  });

  it('maps cancellation, explicit terminal states and legacy deliveries without inventing a signature', () => {
    expect(getRentalContractState(booking({ canceladoAt: now }), signed(), now)).toBe('anulado');
    expect(getRentalContractState(booking(), contract({ estado: 'anulado' }), now)).toBe('anulado');
    expect(getRentalContractState(booking(), contract({ estado: 'devuelto_por_cobrar' }), now)).toBe('devuelto_por_cobrar');
    expect(getRentalContractState(booking({ entregadoAt: now }), null, now)).toBe('activo');
  });

  it('locks and allows only mutable drafts, including the unsaved draft', async () => {
    db.contractFind.mockResolvedValueOnce(null).mockResolvedValueOnce(contract());
    await expect(assertRentalContractMutable(booking(), tx)).resolves.toBeUndefined();
    await expect(assertRentalContractMutable(booking(), tx)).resolves.toBeUndefined();
    expect(db.contractFind).toHaveBeenCalledWith(7, { transaction: tx, lock: 'UPDATE' });
  });

  it.each(['signedAt', 'signedSnapshot', 'signatureSha256', 'signatureStorageKey'] as const)('rejects a draft with persisted signature evidence: %s', async (key) => {
    db.contractFind.mockResolvedValue(contract({ [key]: signed()[key] }));
    await expect(assertRentalContractMutable(booking(), tx)).rejects.toMatchObject({ code: 'RENTAL_CONTRACT_IMMUTABLE' });
  });

  it('requires an active complete signature and retained guarantee before delivery', async () => {
    db.contractFind.mockResolvedValue(null);
    await expect(assertRentalContractSigned(booking(), tx)).rejects.toMatchObject({ code: 'RENTAL_CONTRACT_SIGNATURE_REQUIRED' });
    db.contractFind.mockResolvedValue(signed());
    await expect(assertRentalContractSigned(booking(), tx)).resolves.toBeUndefined();
    db.contractFind.mockResolvedValue({ ...signed(), signatureSha256: null });
    await expect(assertRentalContractSigned(booking(), tx)).rejects.toMatchObject({ code: 'RENTAL_CONTRACT_SIGNATURE_REQUIRED' });
    db.contractFind.mockResolvedValue({ ...signed(), garantiaEstado: 'pendiente' });
    await expect(assertRentalContractSigned(booking(), tx)).rejects.toMatchObject({ code: 'RENTAL_CONTRACT_GUARANTEE_REQUIRED' });
  });
});
