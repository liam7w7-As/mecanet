import { createHash } from 'node:crypto';

import { Op } from 'sequelize';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getRentalGuaranteeVoucherVerification, recordRentalGuaranteeVoucherScan } from '../rental-guarantee-voucher.service.js';

import type { RentalDocument } from '../../models/RentalContract.js';
import type { RentalGuaranteeScanResult } from '@unithor/shared';
import type { Transaction } from 'sequelize';

const db = vi.hoisted(() => ({ transaction: vi.fn(), booking: vi.fn(), document: vi.fn(), event: vi.fn(), create: vi.fn() }));
vi.mock('../../config/database.js', () => ({ sequelize: { transaction: db.transaction } }));
vi.mock('../../models/Rental.js', () => ({ RentalBooking: { findByPk: db.booking } }));
vi.mock('../../models/RentalContract.js', () => ({ RentalDocument: { findOne: db.document } }));
vi.mock('../../models/RentalContractFinance.js', () => ({ RentalContractEvent: { findOne: db.event, create: db.create } }));

const tx = { LOCK: { UPDATE: 'UPDATE' } } as Transaction;
const bytes = Buffer.from('original image before storage normalization');
const sha256Original = createHash('sha256').update(bytes).digest('hex');
const file = (buffer = bytes) => ({ buffer }) as Express.Multer.File;
const result = (montoGarantia: number | null = 400000): RentalGuaranteeScanResult => ({
  documento: 'voucher', montoGarantia, titularTarjeta: null, marcaTarjeta: null, bancoTarjeta: null, ultimosCuatro: null,
});
type Event = { reservationId: number; kind: string; detail: Record<string, unknown> };
let events: Event[];
let document: RentalDocument | null;
const upload = (revision = 1, hash = sha256Original) => {
  document = { reservationId: 7, tipo: 'garantia_voucher', revision, storageKey: `voucher/${revision}.jpg` } as RentalDocument;
  events.push({ reservationId: 7, kind: 'document_saved', detail: {
    tipo: 'garantia_voucher', revision, storageKey: document.storageKey, sha256Original: hash,
  } });
};
const scan = (amount: number | null = 400000, buffer = bytes) => recordRentalGuaranteeVoucherScan(7, file(buffer), 'voucher', result(amount), 9);

beforeEach(() => {
  vi.resetAllMocks(); document = null; events = [];
  db.transaction.mockImplementation(async (callback) => callback(tx)); db.booking.mockResolvedValue({ id: 7 });
  db.document.mockImplementation(async () => document);
  db.event.mockImplementation(async ({ where }: { where: Record<PropertyKey, unknown> }) => {
    const matches = (event: Event, clause: Record<PropertyKey, unknown>): boolean => Reflect.ownKeys(clause).every((key) => {
      if (key === Op.or) return (clause[key] as Record<PropertyKey, unknown>[]).some((entry) => matches(event, entry));
      return typeof key === 'string' && (key.startsWith('detail.') ? event.detail[key.slice(7)] === clause[key]
        : event[key as keyof Event] === clause[key]);
    });
    return [...events].reverse().find((event) => matches(event, where)) ?? null;
  });
  db.create.mockImplementation(async (event: Event) => { events.push(event); return event; });
});

describe('Server voucher evidence without database setup or AI calls', () => {
  it('requires an uploaded voucher even when a matching positive scan already exists', async () => {
    await scan();
    expect(await getRentalGuaranteeVoucherVerification(7, 400000)).toEqual({ estado: 'pendiente', montoLeido: null, revisionDocumento: null });
    expect(db.create).toHaveBeenCalledWith(expect.objectContaining({ reservationId: 7, actorId: 9, kind: 'guarantee_voucher_scanned',
      detail: { version: 1, sha256Original, revisionDocumento: 1, documento: 'voucher', montoLeido: 400000 } }), { transaction: tx });
  });

  it('accepts the same original photo scanned before uploading, through server upload evidence', async () => {
    await scan(); upload();
    expect(await getRentalGuaranteeVoucherVerification(7, 400000, tx)).toEqual({ estado: 'coincide', montoLeido: 400000, revisionDocumento: 1 });
    expect(db.document).toHaveBeenLastCalledWith({ where: { reservationId: 7, tipo: 'garantia_voucher' }, transaction: tx, lock: 'UPDATE' });
    expect(db.event).toHaveBeenLastCalledWith(expect.objectContaining({ transaction: tx, order: [['id', 'DESC']],
      where: { reservationId: 7, kind: 'guarantee_voucher_scanned', 'detail.version': 1,
        'detail.sha256Original': sha256Original, [Op.or]: [{ 'detail.revisionDocumento': 1 }, { 'detail.revisionDocumentoSiguiente': 1 }] } }));
  });

  it('accepts a scan after upload and recomputes comparison for the expected amount', async () => {
    upload(); await scan();
    expect(await getRentalGuaranteeVoucherVerification(7, 400000)).toMatchObject({ estado: 'coincide' });
    expect(await getRentalGuaranteeVoucherVerification(7, 300000)).toEqual({ estado: 'diferente', montoLeido: 400000, revisionDocumento: 1 });
    expect(await getRentalGuaranteeVoucherVerification(7, null)).toMatchObject({ estado: 'diferente' });
  });

  it.each([null, 0, -20, 1.5, Number.NaN])('preserves unreadable evidence for invalid or missing AI amount %s', async (amount) => {
    upload(); await scan(amount);
    expect(await getRentalGuaranteeVoucherVerification(7, 400000)).toEqual({ estado: 'ilegible', montoLeido: null, revisionDocumento: 1 });
    expect(events.at(-1)?.detail.montoLeido).toBeNull();
  });

  it.each(['desconocido', 'tarjeta_enmascarada'] as const)('does not trust an amount from an image identified as %s', async (documento) => {
    upload(); await recordRentalGuaranteeVoucherScan(7, file(), 'voucher', { ...result(), documento }, 9);
    expect(await getRentalGuaranteeVoucherVerification(7, 400000)).toMatchObject({ estado: 'ilegible', montoLeido: null });
  });

  it('does not register card scans as evidence, even if their result carries a positive amount', async () => {
    await recordRentalGuaranteeVoucherScan(7, file(), 'tarjeta_enmascarada', result(), 9);
    expect(db.transaction).not.toHaveBeenCalled(); expect(db.create).not.toHaveBeenCalled();
  });

  it('does not accept a different photo, reservation, revision, storage key or legacy audit without a hash', async () => {
    await scan(); upload(1, 'a'.repeat(64));
    expect(await getRentalGuaranteeVoucherVerification(7, 400000)).toMatchObject({ estado: 'pendiente' });
    events.at(-1)!.detail.sha256Original = sha256Original;
    expect(await getRentalGuaranteeVoucherVerification(8, 400000)).toMatchObject({ estado: 'pendiente' });
    document!.revision = 2;
    expect(await getRentalGuaranteeVoucherVerification(7, 400000)).toMatchObject({ estado: 'pendiente' });
    document!.revision = 1; document!.storageKey = 'another-file.jpg';
    expect(await getRentalGuaranteeVoucherVerification(7, 400000)).toMatchObject({ estado: 'pendiente' });
    document!.storageKey = 'voucher/1.jpg'; delete events.at(-1)!.detail.sha256Original;
    expect(await getRentalGuaranteeVoucherVerification(7, 400000)).toMatchObject({ estado: 'pendiente' });
  });

  it('invalidates old proof on replacement even if exactly the same original is uploaded again', async () => {
    await scan(); upload(); upload(2);
    expect(await getRentalGuaranteeVoucherVerification(7, 400000)).toEqual({ estado: 'pendiente', montoLeido: null, revisionDocumento: 2 });
    await scan();
    expect(await getRentalGuaranteeVoucherVerification(7, 400000)).toMatchObject({ estado: 'coincide', revisionDocumento: 2 });
  });

  it('accepts the same pending File scanned before saving over the current voucher, only for current and next revisions', async () => {
    upload(); await scan();
    expect(await getRentalGuaranteeVoucherVerification(7, 400000)).toMatchObject({ estado: 'coincide', revisionDocumento: 1 });
    expect(events.at(-1)?.detail).toMatchObject({ revisionDocumento: 1, revisionDocumentoSiguiente: 2 });
    upload(2);
    expect(await getRentalGuaranteeVoucherVerification(7, 400000)).toMatchObject({ estado: 'coincide', revisionDocumento: 2 });
    upload(3);
    expect(await getRentalGuaranteeVoucherVerification(7, 400000)).toMatchObject({ estado: 'pendiente', revisionDocumento: 3 });
  });

  it('never applies current/next evidence to a replacement with different original bytes', async () => {
    upload(); await scan(); upload(2, 'b'.repeat(64));
    expect(await getRentalGuaranteeVoucherVerification(7, 400000)).toMatchObject({ estado: 'pendiente', revisionDocumento: 2 });
  });

  it('associates a new photo scanned before replacement with the next document revision', async () => {
    upload(); await scan();
    const other = Buffer.from('replacement photo'); await scan(300000, other);
    expect(events.at(-1)?.detail.revisionDocumento).toBe(2);
    expect(await getRentalGuaranteeVoucherVerification(7, 400000)).toMatchObject({ estado: 'coincide', revisionDocumento: 1 });
    upload(2, createHash('sha256').update(other).digest('hex'));
    expect(await getRentalGuaranteeVoucherVerification(7, 300000)).toMatchObject({ estado: 'coincide', revisionDocumento: 2 });
  });

  it('uses the latest result for the same photo and revision, including a later unreadable result', async () => {
    upload(); await scan(); await scan(null);
    expect(await getRentalGuaranteeVoucherVerification(7, 400000)).toMatchObject({ estado: 'ilegible', montoLeido: null });
    await scan(300000);
    expect(await getRentalGuaranteeVoucherVerification(7, 400000)).toMatchObject({ estado: 'diferente', montoLeido: 300000 });
  });

  it('does not trust client-style verified flags or manually entered amounts on the document/upload event', async () => {
    upload(); Object.assign(document!, { verified: true, montoLeido: 400000, estado: 'coincide' });
    Object.assign(events[0].detail, { verified: true, montoLeido: 400000, estado: 'coincide' });
    expect(await getRentalGuaranteeVoucherVerification(7, 400000)).toMatchObject({ estado: 'pendiente' });
  });

  it('requires a real reservation and original photo before recording proof', async () => {
    await expect(recordRentalGuaranteeVoucherScan(7, undefined, 'voucher', result(), 9)).rejects.toMatchObject({ statusCode: 400 });
    db.booking.mockResolvedValueOnce(null);
    await expect(scan()).rejects.toMatchObject({ statusCode: 404 });
    expect(db.create).not.toHaveBeenCalled();
  });
});
