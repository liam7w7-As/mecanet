import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { authorize } from '../../middlewares/authorize.js';
import { ApiError } from '../../utils/ApiError.js';
import { rentalContractRouter } from '../rental-contract.routes.js';

import type { ErrorRequestHandler } from 'express';

const state = vi.hoisted(() => ({ retain: vi.fn(), release: vi.fn(), sign: vi.fn(), signature: vi.fn(), document: vi.fn(), upload: vi.fn() }));
vi.mock('../../services/rental-contract.service.js', () => ({
  getRentalContract: vi.fn(), readRentalDocument: state.document, saveRentalContract: vi.fn(), saveRentalDocument: state.upload,
  retainRentalContractGuarantee: state.retain, releaseRentalContractGuarantee: state.release, signRentalContract: state.sign, readRentalContractSignature: state.signature,
}));
vi.mock('../../services/rental.service.js', () => ({ getRentalBooking: vi.fn(), listRentalBookings: vi.fn() }));
vi.mock('../../services/rental-contract-pdf.service.js', () => ({ buildRentalContractPdf: vi.fn() }));
vi.mock('../../services/rental-identity-scan.service.js', () => ({ rentalIdentityScannerConfigured: () => true, scanRentalIdentity: vi.fn() }));
vi.mock('../../services/permission.service.js', () => ({ hasPermission: async (id: number, _module: string, action: string) => id === 1 || (id === 2 && action === 'read') }));

const app = express();
app.use(express.json());
app.use((req, res, next) => {
  const id = Number(req.header('X-QA-User'));
  if (!id) { res.sendStatus(401); return; }
  req.user = { id, nombre: 'QA', email: 'qa@example.invalid', role: 'qa' }; next();
});
app.use(authorize('rent_a_car', 'read'), rentalContractRouter);
const errors: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
  const failure = error instanceof ApiError ? error : ApiError.internal();
  res.status(failure.statusCode).json({ code: failure.code });
};
app.use(errors);
const url = '/reservations/7/contract';
const firma = `data:image/png;base64,${Buffer.from('route validation delegates actual PNG decoding to the signature service'.repeat(3)).toString('base64')}`;

describe('Contract guarantee and signature routes with authenticated module permissions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.retain.mockResolvedValue({ revision: 2, garantia: { estado: 'retenida' } });
    state.release.mockResolvedValue({ revision: 3, garantia: { estado: 'liberada' } });
    state.sign.mockResolvedValue({ revision: 4, firma: { nombre: 'Firmante' } });
    state.signature.mockResolvedValue({ bytes: Buffer.from('private-png'), mimeType: 'image/png' });
    state.document.mockResolvedValue({ bytes: Buffer.from('private-document'), mimeType: 'image/jpeg', name: 'documento.jpg' });
  });

  it.each(['guarantee/retain', 'guarantee/release', 'sign'])('requires a session and update permission before %s', async (path) => {
    expect((await request(app).post(`${url}/${path}`).send({})).status).toBe(401);
    expect((await request(app).post(`${url}/${path}`).set('X-QA-User', '2').send({})).status).toBe(403);
    expect((await request(app).post(`${url}/${path}`).set('X-QA-User', '3').send({})).status).toBe(403);
    expect(state.retain).not.toHaveBeenCalled(); expect(state.release).not.toHaveBeenCalled(); expect(state.sign).not.toHaveBeenCalled();
  });

  it('allows office update permission to retain without a separate finance permission', async () => {
    const response = await request(app).post(`${url}/guarantee/retain`).set('X-QA-User', '1').send({ revision: 1 });
    expect(response.status).toBe(200); expect(response.headers['cache-control']).toBe('private, no-store');
    expect(state.retain).toHaveBeenCalledWith(7, 1, 1);
  });

  it('requires numeric revisions and a nonblank trimmed release reference', async () => {
    expect((await request(app).post(`${url}/guarantee/retain`).set('X-QA-User', '1').send({ revision: '1' })).status).toBe(400);
    expect((await request(app).post(`${url}/guarantee/retain`).set('X-QA-User', '1').send({ revision: 1, bypass: true })).status).toBe(400);
    expect((await request(app).post(`${url}/guarantee/release`).set('X-QA-User', '1').send({ revision: 2, referencia: '  ' })).status).toBe(400);
    const response = await request(app).post(`${url}/guarantee/release`).set('X-QA-User', '1').send({ revision: 2, referencia: ' REF ' });
    expect(response.status).toBe(200); expect(state.release).toHaveBeenCalledWith(7, 2, 'REF', 1);
  });

  it('uses the Shared firma body property and rejects mismatched legacy property names', async () => {
    const valid = await request(app).post(`${url}/sign`).set('X-QA-User', '1').send({ revision: 3, firma, nombre: ' Firmante ' });
    expect(valid.status).toBe(200); expect(valid.body.firma.nombre).toBe('Firmante');
    expect(state.sign).toHaveBeenCalledWith(7, { revision: 3, firma, nombre: 'Firmante' }, 1);
    expect((await request(app).post(`${url}/sign`).set('X-QA-User', '1').send({ revision: 3, firmaPNGdataUrl: firma, nombre: 'Firmante' })).status).toBe(400);
    expect((await request(app).post(`${url}/sign`).set('X-QA-User', '1').send({ revision: 3, firma, nombre: '' })).status).toBe(400);
  });

  it('serves signature pixels only to authorized editors with private no-store and nosniff headers', async () => {
    expect((await request(app).get(`${url}/signature`).set('X-QA-User', '2')).status).toBe(403);
    expect(state.signature).not.toHaveBeenCalled();
    const response = await request(app).get(`${url}/signature`).set('X-QA-User', '1');
    expect(response.status).toBe(200); expect(response.headers['content-type']).toBe('image/png');
    expect(response.headers['cache-control']).toBe('private, no-store'); expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(state.signature).toHaveBeenCalledWith(7);
  });

  it.each(['tarjeta_credito', 'garantia_voucher'])('keeps %s private and validates upload mask flags', async (tipo) => {
    const path = `/reservations/7/documents/${tipo}`;
    expect((await request(app).get(path).set('X-QA-User', '2')).status).toBe(403);
    expect(state.document).not.toHaveBeenCalled();
    expect((await request(app).get(path).set('X-QA-User', '1')).status).toBe(200);
    expect((await request(app).put(path).set('X-QA-User', '1').field('revision', '0').field('masked', 'true')
      .attach('file', Buffer.from('pixels'), { filename: 'card.png', contentType: 'image/png' })).status).toBe(400);
    const response = await request(app).put(path).set('X-QA-User', '1').field('revision', '0').field('masked', '1')
      .attach('file', Buffer.from('pixels'), { filename: 'card.png', contentType: 'image/png' });
    expect(response.status).toBe(200);
    expect(state.upload).toHaveBeenCalledWith(7, tipo, 0, expect.objectContaining({ mimetype: 'image/png' }), 1, '1');
  });
});
