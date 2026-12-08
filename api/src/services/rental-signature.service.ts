import { createHash } from 'node:crypto';

import sharp from 'sharp';

import { ApiError } from '../utils/ApiError.js';

const MAX_SIGNATURE_BYTES = 2 * 1024 * 1024;
const MAX_SIGNATURE_PIXELS = 4_000_000;
const pngHeader = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const invalidSignature = () => ApiError.badRequest('Dibuja una firma legible en formato PNG.', undefined, 'RENTAL_SIGNATURE_INVALID');

/** Decodes visible pixels, rejects empty canvases and strips metadata before hashing/storage. */
export const prepareRentalSignature = async (dataUrl: string): Promise<{ bytes: Buffer; sha256: string }> => {
  if (typeof dataUrl !== 'string' || dataUrl.length > Math.ceil(MAX_SIGNATURE_BYTES / 3) * 4 + 22) throw invalidSignature();
  const encoded = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl)?.[1];
  if (!encoded) throw invalidSignature();
  const input = Buffer.from(encoded, 'base64');
  if (input.length > MAX_SIGNATURE_BYTES || !input.subarray(0, 8).equals(pngHeader) || input.toString('base64') !== encoded) {
    throw invalidSignature();
  }
  try {
    const image = sharp(input, { limitInputPixels: MAX_SIGNATURE_PIXELS, failOn: 'warning' });
    const metadata = await image.metadata();
    if (metadata.format !== 'png' || (metadata.pages ?? 1) !== 1
      || !metadata.width || !metadata.height || metadata.width < 16 || metadata.height < 16
      || metadata.width > 4096 || metadata.height > 4096) throw invalidSignature();
    const { data, info } = await image.flatten({ background: '#ffffff' }).toColourspace('srgb').removeAlpha()
      .raw().toBuffer({ resolveWithObject: true });
    let ink = 0; let darkest = 255; let lightest = 0;
    let left = info.width; let right = 0; let top = info.height; let bottom = 0;
    for (let index = 0; index < data.length; index += info.channels) {
      const shade = (data[index] + data[index + 1] + data[index + 2]) / 3;
      darkest = Math.min(darkest, shade); lightest = Math.max(lightest, shade);
      if (shade < 245) {
        const pixel = index / info.channels; const x = pixel % info.width; const y = Math.floor(pixel / info.width);
        ink++; left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
      }
    }
    if (ink < 24 || ink > info.width * info.height * 0.9 || lightest - darkest < 32 || right - left < 5 || bottom - top < 2) {
      throw invalidSignature();
    }
    const bytes = await sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } })
      .png({ compressionLevel: 9, adaptiveFiltering: false, palette: false }).toBuffer();
    return { bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw invalidSignature();
  }
};

const canonicalJson = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map((entry) => canonicalJson(entry ?? null)).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value).filter(([, entry]) => entry !== undefined).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
};

/** JSON column key ordering must not change the fingerprint of the signed document. */
export const hashRentalSignedSnapshot = (snapshot: unknown): string => createHash('sha256').update(canonicalJson(snapshot)).digest('hex');
