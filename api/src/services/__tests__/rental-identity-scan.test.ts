import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { env } from '../../config/env.js';
import { rentalIdentityScannerConfigured, scanRentalGuarantee, scanRentalIdentity } from '../rental-identity-scan.service.js';

const original = env.OPENAI_API_KEY;
let file: Express.Multer.File;
let actor = 870000;
const identity = { documento: 'ci', nombre: 'CLIENTE PRUEBA', rut: '12345678-5', domicilio: 'Dirección QA',
  licencia: null, clase: null, vencimiento: null, advertencias: [] };
const success = (value: unknown = identity) => ({ ok: true, json: async () => ({ status: 'completed',
  output: [{ content: [{ type: 'output_text', text: JSON.stringify(value) }] }] }) }) as Response;
describe('Lectura de CI/licencia Rent a Car', () => {
  beforeAll(async () => {
    const buffer = await sharp({ create: { width: 50, height: 30, channels: 3, background: '#fff' } }).png().toBuffer();
    file = { buffer, mimetype: 'image/png', size: buffer.length, originalname: 'documento-qa.png' } as Express.Multer.File;
  });
  beforeEach(() => { actor += 1; env.OPENAI_API_KEY = 'key-for-tests'; vi.stubGlobal('fetch', vi.fn(async () => success())); });
  afterEach(() => { env.OPENAI_API_KEY = original; vi.unstubAllGlobals(); });
  it('usa la integración existente, imagen normalizada, JSON estricto y store:false', async () => {
    expect(await scanRentalIdentity(file, 'ci', actor)).toEqual(identity);
    const [url, options] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/responses');
    const body = JSON.parse(String(options?.body)) as { model: string; store: boolean; tools?: unknown;
      text: { format: { strict: boolean } }; input: Array<{ content: Array<{ image_url?: string }> }> };
    expect(body).toMatchObject({ model: env.OPENAI_PURCHASE_MODEL, store: false, text: { format: { strict: true } } });
    expect(body.tools).toBeUndefined(); expect(body.input[0].content[1].image_url).toMatch(/^data:image\/jpeg;base64,/);
  });
  it('conserva los datos visibles de licencia y su vencimiento', async () => {
    const license = { ...identity, documento: 'licencia', licencia: 'LIC-QA', clase: 'B', vencimiento: '2028-12-31' };
    vi.mocked(fetch).mockResolvedValue(success(license));
    expect(await scanRentalIdentity(file, 'licencia', actor)).toEqual(license);
  });
  it('lee el número de pasaporte sin asignar fechas ni datos de licencia', async () => {
    vi.mocked(fetch).mockResolvedValue(success({ ...identity, documento: 'pasaporte', rut: 'AA998877', vencimiento: '2030-01-01' }));
    expect(await scanRentalIdentity(file, 'pasaporte', actor)).toMatchObject({
      documento: 'pasaporte', rut: 'AA998877', vencimiento: null, licencia: null,
    });
  });
  it('lee monto y últimos cuatro del voucher, sin devolver secuencias de tarjeta en el nombre', async () => {
    vi.mocked(fetch).mockResolvedValue(success({
      documento: 'voucher', titularTarjeta: 'Ana 4111 1111 1111 1111', marcaTarjeta: 'Visa',
      bancoTarjeta: 'Banco', ultimosCuatro: '1234', montoGarantia: 150000,
    }));
    expect(await scanRentalGuarantee(file, 'voucher', actor)).toMatchObject({
      titularTarjeta: null, ultimosCuatro: '1234', montoGarantia: 150000,
    });
  });
  it('no permite que una CI aporte una fecha de nacimiento o vencimiento como vencimiento de licencia', async () => {
    vi.mocked(fetch).mockResolvedValue(success({ ...identity, licencia: 'inventada', clase: 'B', vencimiento: '2028-12-31' }));
    expect(await scanRentalIdentity(file, 'ci', actor)).toMatchObject({ licencia: null, clase: null, vencimiento: null });
  });
  it('limpia resultados de otro tipo de documento antes de ofrecerlos al contrato', async () => {
    vi.mocked(fetch).mockResolvedValue(success({ ...identity, documento: 'licencia' }));
    expect(await scanRentalIdentity(file, 'ci', actor)).toMatchObject({ documento: 'desconocido', nombre: null, rut: null });
  });
  it('permite completar manualmente sin una clave y no llama al proveedor', async () => {
    env.OPENAI_API_KEY = '';
    expect(rentalIdentityScannerConfigured()).toBe(false);
    await expect(scanRentalIdentity(file, 'ci', actor)).rejects.toMatchObject({ statusCode: 503 });
    expect(fetch).not.toHaveBeenCalled();
  });
  it('lee ambas caras de una licencia PDF sin enviar el nombre original y mantiene las garantías restringidas a imágenes', async () => {
    const pdf = await PDFDocument.create();
    pdf.setTitle('Datos privados');
    pdf.addPage(); pdf.addPage();
    const input = { ...file, buffer: Buffer.from(await pdf.save()), mimetype: 'application/pdf', originalname: 'personal.pdf' };
    vi.mocked(fetch).mockResolvedValue(success({ ...identity, documento: 'licencia', licencia: 'LIC-QA', clase: 'B' }));
    expect(await scanRentalIdentity(input, 'licencia', actor)).toMatchObject({ licencia: 'LIC-QA', clase: 'B' });
    const body = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
    expect(body.store).toBe(false);
    expect(body.input[0].content[1]).toMatchObject({ type: 'input_file', filename: 'identidad.pdf' });
    const sent = await PDFDocument.load(Buffer.from(body.input[0].content[1].file_data.split(',')[1], 'base64'));
    expect(sent.getPageCount()).toBe(2);
    expect(sent.getTitle()).toBeUndefined();
    await expect(scanRentalGuarantee(input, 'tarjeta_enmascarada', actor)).rejects.toMatchObject({ statusCode: 400 });
    await expect(scanRentalGuarantee(input, 'voucher', actor)).rejects.toMatchObject({ statusCode: 400 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('rechaza archivo ausente, contenido falso y PDF inválido antes de gastar una lectura', async () => {
    await expect(scanRentalIdentity(undefined, 'ci', actor)).rejects.toMatchObject({ statusCode: 400 });
    await expect(scanRentalIdentity({ ...file, buffer: Buffer.from('texto falso') }, 'ci', actor)).rejects.toMatchObject({ statusCode: 400 });
    await expect(scanRentalIdentity({ ...file, buffer: Buffer.from('%PDF-1.4'), mimetype: 'application/pdf' }, 'ci', actor)).rejects.toMatchObject({ statusCode: 400 });
    expect(fetch).not.toHaveBeenCalled();
  });
  it.each(['http', 'incomplete', 'invalid', 'refusal'])('retorna un error recuperable en %s sin datos inventados', async (mode) => {
    vi.mocked(fetch).mockResolvedValue({ ok: mode !== 'http', json: async () => ({ status: mode === 'incomplete' ? 'incomplete' : 'completed',
      output: [{ content: [{ type: mode === 'refusal' ? 'refusal' : 'output_text', text: '{"nombre":"inventado"}' }] }] }) } as Response);
    await expect(scanRentalIdentity(file, 'ci', actor)).rejects.toMatchObject({ statusCode: 502, code: 'RENTAL_SCAN_UNAVAILABLE' });
  });
  it('limita lecturas repetidas por usuario', async () => {
    for (let i = 0; i < 6; i++) await scanRentalIdentity(file, 'ci', actor);
    await expect(scanRentalIdentity(file, 'ci', actor)).rejects.toMatchObject({ statusCode: 429 });
    expect(fetch).toHaveBeenCalledTimes(6);
  });
});
