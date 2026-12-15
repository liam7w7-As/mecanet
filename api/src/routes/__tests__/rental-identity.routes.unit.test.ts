import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { authorize } from '../../middlewares/authorize.js';
import { ApiError } from '../../utils/ApiError.js';
import { rentalContractRouter } from '../rental-contract.routes.js';

import type { ErrorRequestHandler } from 'express';

const state = vi.hoisted(() => ({ read: vi.fn(), scan: vi.fn(), saved: vi.fn() }));
vi.mock('../../services/rental.service.js', () => ({ getRentalBooking: state.read, listRentalBookings: vi.fn() }));
vi.mock('../../services/rental-contract.service.js', () => ({ getRentalContract: vi.fn(), readRentalDocument: vi.fn(), saveRentalContract: state.saved, saveRentalDocument: state.saved }));
vi.mock('../../services/rental-contract-pdf.service.js', () => ({ buildRentalContractPdf: vi.fn() }));
vi.mock('../../services/rental-identity-scan.service.js', () => ({ rentalIdentityScannerConfigured: () => true, scanRentalIdentity: state.scan }));
vi.mock('../../services/rental-guarantee-voucher.service.js', () => ({ recordRentalGuaranteeVoucherScan: vi.fn() }));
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
const url = '/reservations/1/identity';
const result = { documento: 'ci', nombre: 'Cliente QA', rut: null, domicilio: null, licencia: null, clase: null, vencimiento: null, advertencias: [] };
describe('Acceso a lectura IA de documentos de Rent a Car', () => {
  beforeEach(() => { vi.clearAllMocks(); state.read.mockResolvedValue({ id: 1 }); state.scan.mockResolvedValue(result); });
  it('requiere sesión, lectura del módulo y permiso de edición antes de procesar un archivo privado', async () => {
    expect((await request(app).get(`${url}/scanner`)).status).toBe(401);
    expect((await request(app).get(`${url}/scanner`).set('X-QA-User', '3')).status).toBe(403);
    expect((await request(app).post(`${url}/scan`).set('X-QA-User', '2')).status).toBe(403);
    expect(state.scan).not.toHaveBeenCalled();
  });
  it('expone solo disponibilidad y límites sin revelar credenciales ni cachear la respuesta', async () => {
    const response = await request(app).get(`${url}/scanner`).set('X-QA-User', '1');
    expect(response.status).toBe(200); expect(response.body).toEqual({ configured: true, maxFileSizeMb: expect.any(Number) });
    expect(response.headers['cache-control']).toBe('private, no-store');
  });
  it('rechaza un tipo desconocido antes de invocar el proveedor', async () => {
    const response = await request(app).post(`${url}/scan`).set('X-QA-User', '1').field('tipo', 'tarjeta');
    expect(response.status).toBe(400); expect(state.scan).not.toHaveBeenCalled();
  });
  it('comprueba la reserva antes de facturar una lectura', async () => {
    state.read.mockRejectedValue(ApiError.notFound());
    const response = await request(app).post(`${url}/scan`).set('X-QA-User', '1').field('tipo', 'ci');
    expect(response.status).toBe(404); expect(state.scan).not.toHaveBeenCalled();
  });
  it('entrega una propuesta para revisión sin guardar contrato ni documentos', async () => {
    const response = await request(app).post(`${url}/scan`).set('X-QA-User', '1').field('tipo', 'ci')
      .attach('file', Buffer.from('QA image validated in the scanner service'), { filename: 'ci.png', contentType: 'image/png' });
    expect(response.status).toBe(200); expect(response.body).toEqual(result);
    expect(state.scan).toHaveBeenCalledWith(expect.objectContaining({ mimetype: 'image/png' }), 'ci', 1);
    expect(state.saved).not.toHaveBeenCalled(); expect(response.headers['cache-control']).toBe('private, no-store');
  });
});
