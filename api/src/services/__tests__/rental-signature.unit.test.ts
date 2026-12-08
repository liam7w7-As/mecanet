import { createHash } from 'node:crypto';

import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { hashRentalSignedSnapshot, prepareRentalSignature } from '../rental-signature.service.js';

const dataUrl = (bytes: Buffer) => `data:image/png;base64,${bytes.toString('base64')}`;
const stroke = () => sharp(Buffer.from('<svg width="240" height="100"><path d="M20 72 Q55 10 72 65 T130 35 Q120 85 215 48" fill="none" stroke="black" stroke-width="3"/></svg>')).png().toBuffer();

describe('Canonical rental signatures', () => {
  it('produces a decodable PNG, strips metadata and hashes exactly the stored bytes', async () => {
    const input = await sharp(await stroke()).withMetadata({ density: 300 }).png().toBuffer();
    const prepared = await prepareRentalSignature(dataUrl(input));
    const metadata = await sharp(prepared.bytes).metadata();
    expect(metadata).toMatchObject({ format: 'png', width: 240, height: 100, channels: 3, hasAlpha: false });
    expect(metadata.exif).toBeUndefined(); expect(metadata.icc).toBeUndefined();
    expect(prepared.sha256).toBe(createHash('sha256').update(prepared.bytes).digest('hex'));
    expect(await prepareRentalSignature(dataUrl(prepared.bytes))).toEqual(prepared);
  });

  it.each([
    { r: 255, g: 255, b: 255, alpha: 1 },
    { r: 0, g: 0, b: 0, alpha: 0 },
    { r: 0, g: 0, b: 0, alpha: 1 },
    { r: 180, g: 180, b: 180, alpha: 1 },
  ])('rejects a uniform or invisible canvas %j', async (background) => {
    const bytes = await sharp({ create: { width: 100, height: 60, channels: 4, background } }).png().toBuffer();
    await expect(prepareRentalSignature(dataUrl(bytes))).rejects.toMatchObject({ code: 'RENTAL_SIGNATURE_INVALID' });
  });

  it('rejects dots and nearly white marks', async () => {
    for (const drawing of [
      '<circle cx="40" cy="40" r="1" fill="black"/>',
      '<path d="M10 50 L80 10" stroke="#fafafa" stroke-width="4"/>',
    ]) {
      const bytes = await sharp(Buffer.from(`<svg width="100" height="60">${drawing}</svg>`)).png().toBuffer();
      await expect(prepareRentalSignature(dataUrl(bytes))).rejects.toMatchObject({ code: 'RENTAL_SIGNATURE_INVALID' });
    }
  });

  it.each(['data:image/jpeg;base64,YWJj', 'data:image/png;base64,YWJj', 'data:image/png;base64,!!!', 'https://example.invalid/signature.png'])('rejects malformed or non-PNG input %s', async (value) => {
    await expect(prepareRentalSignature(value)).rejects.toMatchObject({ statusCode: 400 });
  });

  it('rejects oversized or truncated payloads and invalid dimensions', async () => {
    await expect(prepareRentalSignature(`data:image/png;base64,${'A'.repeat(3_000_000)}`)).rejects.toMatchObject({ statusCode: 400 });
    const bytes = await stroke();
    await expect(prepareRentalSignature(dataUrl(bytes.subarray(0, bytes.length - 16)))).rejects.toMatchObject({ statusCode: 400 });
    const tooWide = await sharp({ create: { width: 4100, height: 16, channels: 3, background: '#ffffff' } }).png().toBuffer();
    await expect(prepareRentalSignature(dataUrl(tooWide))).rejects.toMatchObject({ statusCode: 400 });
  });

  it('fingerprints JSON snapshots independently of database key ordering and detects content changes', () => {
    const first = { reserva: { detalle: { total: 123, adicionales: [{ cantidad: 2, nombre: 'Silla' }] } }, campos: { nombre: 'Firmante' } };
    const reordered = { campos: { nombre: 'Firmante' }, reserva: { detalle: { adicionales: [{ nombre: 'Silla', cantidad: 2 }], total: 123 } } };
    expect(hashRentalSignedSnapshot(first)).toBe(hashRentalSignedSnapshot(reordered));
    expect(hashRentalSignedSnapshot(first)).not.toBe(hashRentalSignedSnapshot({ ...first, campos: { nombre: 'Otro firmante' } }));
    expect(hashRentalSignedSnapshot({ a: undefined, b: 1 })).toBe(hashRentalSignedSnapshot({ b: 1 }));
  });
});
