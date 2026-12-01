import { Op } from 'sequelize';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getQuotationGrossTotal, PAYMENT_METHODS } from '@unithor/shared';

import { sequelize } from '../../config/database.js';
import { app } from '../../main.js';
import { Client } from '../../models/Client.js';
import { Notification } from '../../models/Notification.js';
import { Payment } from '../../models/Payment.js';
import { Quotation } from '../../models/Quotation.js';
import { RefreshToken } from '../../models/RefreshToken.js';
import { Role } from '../../models/Role.js';
import { User } from '../../models/User.js';
import { hashPassword } from '../../utils/password.js';

const TEST_PASSWORD = 'Desarrollador2026!';
const TEST_EMAIL_PREFIX = 'phase53-';
const TEST_YEAR = new Date().getFullYear();
const TEST_COT_PREFIX = `COT-${TEST_YEAR}-53`;

interface LoginCookies {
  accessToken: string;
  csrfToken: string;
}

const extractCookies = (res: request.Response): Record<string, string> => {
  const rawHeader = res.headers['set-cookie'];
  const rawCookies: string[] = Array.isArray(rawHeader)
    ? rawHeader
    : typeof rawHeader === 'string'
      ? [rawHeader]
      : [];

  return rawCookies.reduce<Record<string, string>>((cookies, cookieStr) => {
    const [pair] = cookieStr.split(';');
    const separatorIndex = pair.indexOf('=');
    if (separatorIndex <= 0) {
      return cookies;
    }

    cookies[pair.slice(0, separatorIndex).trim()] = pair.slice(separatorIndex + 1).trim();
    return cookies;
  }, {});
};

const loginAs = async (email: string): Promise<LoginCookies> => {
  const response = await request(app)
    .post('/api/auth/login')
    .send({ email, password: TEST_PASSWORD });

  expect(response.status).toBe(200);
  const cookies = extractCookies(response);

  return {
    accessToken: cookies.access_token,
    csrfToken: cookies.csrf_token,
  };
};

const authCookie = (cookies: LoginCookies): string[] => [
  `access_token=${cookies.accessToken}`,
  `csrf_token=${cookies.csrfToken}`,
];

const createQuotationFixture = async (
  suffix: string,
  clientId: number,
  total: number,
): Promise<Quotation> => {
  return Quotation.create({
    codigo: `${TEST_COT_PREFIX}${suffix}`,
    clientId,
    estadoPago: 'por_pagar',
    subtotal: total,
    total,
    pagado: 0,
    notas: `Cotización pagos fase 53 ${suffix}`,
  });
};

const deleteTestQuotations = async (): Promise<void> => {
  const quotations = await Quotation.findAll({
    where: { codigo: { [Op.like]: `${TEST_COT_PREFIX}%` } },
    paranoid: false,
  });
  const quotationIds = quotations.map((quotation) => quotation.id);

  if (quotationIds.length > 0) {
    await Payment.destroy({ where: { quotationId: quotationIds } });
    await Quotation.destroy({ where: { id: quotationIds }, force: true });
  }
};

describe('Payment Routes (E2E)', () => {
  let devUserId: number;
  let bodegueroUserId: number;
  let financeUserId: number;
  let clientId: number;

  beforeAll(async () => {
    await sequelize.authenticate();
    await deleteTestQuotations();

    const existingClients = await Client.findAll({
      where: { email: { [Op.like]: `${TEST_EMAIL_PREFIX}%` } },
      paranoid: false,
    });
    await Client.destroy({
      where: { id: existingClients.map((client) => client.id) },
      force: true,
    });

    const testUsers = await User.findAll({
      where: { email: { [Op.like]: `${TEST_EMAIL_PREFIX}%` } },
      paranoid: false,
    });
    await RefreshToken.destroy({
      where: { userId: testUsers.map((user) => user.id) },
      force: true,
    });
    await User.destroy({
      where: { id: testUsers.map((user) => user.id) },
      force: true,
    });

    const passwordHash = await hashPassword(TEST_PASSWORD);
    const [devUser, bodegueroRole, financeRole] = await Promise.all([
      User.findOne({ where: { email: 'dev@unithor.local' } }),
      Role.findOne({ where: { nombre: 'bodeguero' } }),
      Role.findOne({ where: { nombre: 'finanzas' } }),
    ]);

    if (!devUser || !bodegueroRole || !financeRole) {
      throw new Error('No se encontraron usuarios o roles base para payment.routes.test');
    }

    await devUser.update({ passwordHash, activo: true });
    devUserId = devUser.id;

    const [bodegueroUser, financeUser, client] = await Promise.all([
      User.create({
        nombre: 'Bodeguero Fase 53',
        email: `${TEST_EMAIL_PREFIX}bodeguero@unithor.local`,
        passwordHash,
        roleId: bodegueroRole.id,
        activo: true,
      }),
      User.create({
        nombre: 'Finanzas Fase 53',
        email: `${TEST_EMAIL_PREFIX}finanzas@unithor.local`,
        passwordHash,
        roleId: financeRole.id,
        activo: true,
      }),
      Client.create({
        rut: '76530001',
        nombre: 'Cliente Pagos Fase 53',
        tipo: 'cliente',
        email: `${TEST_EMAIL_PREFIX}client@unithor.local`,
        telefono: '+56 9 5300 0001',
      }),
    ]);

    bodegueroUserId = bodegueroUser.id;
    financeUserId = financeUser.id;
    clientId = client.id;
  });

  afterAll(async () => {
    await deleteTestQuotations();

    const testClients = await Client.findAll({
      where: { email: { [Op.like]: `${TEST_EMAIL_PREFIX}%` } },
      paranoid: false,
    });
    await Client.destroy({
      where: { id: testClients.map((client) => client.id) },
      force: true,
    });

    await Notification.destroy({ where: { userId: financeUserId } });
    await RefreshToken.destroy({
      where: { userId: [devUserId, bodegueroUserId, financeUserId] },
      force: true,
    });
    await User.destroy({
      where: { id: [bodegueroUserId, financeUserId] },
      force: true,
    });
  });

  it('requiere autenticación y permiso comercial:create', async () => {
    const noSessionResponse = await request(app).get('/api/payments');
    expect(noSessionResponse.status).toBe(401);

    const bodegueroCookies = await loginAs(`${TEST_EMAIL_PREFIX}bodeguero@unithor.local`);
    const forbiddenResponse = await request(app)
      .post('/api/payments')
      .set('Cookie', authCookie(bodegueroCookies))
      .set('X-CSRF-Token', bodegueroCookies.csrfToken)
      .send({
        quotationId: 1,
        monto: 1000,
        metodo: 'efectivo',
      });

    expect(forbiddenResponse.status).toBe(403);
  });

  it('actualiza el saldo y completa la cotización solo al confirmar cada abono', async () => {
    const devCookies = await loginAs('dev@unithor.local');
    const quotation = await createQuotationFixture('01', clientId, 100000);
    // El saldo se cobra sobre el total con IVA, igual que el PDF.
    const grossTotal = getQuotationGrossTotal(100000);
    const firstAmount = 40000;
    const secondAmount = grossTotal - firstAmount;

    const firstResponse = await request(app)
      .post('/api/payments')
      .set('Cookie', authCookie(devCookies))
      .set('X-CSRF-Token', devCookies.csrfToken)
      .send({
        quotationId: quotation.id,
        monto: firstAmount,
        metodo: 'efectivo',
      });

    expect(firstResponse.status).toBe(201);
    expect(firstResponse.body.payment).toMatchObject({
      quotationId: quotation.id,
      monto: firstAmount,
      metodo: 'efectivo',
      estado: 'por_verificar',
      createdBy: devUserId,
    });
    expect(firstResponse.body.quotation).toMatchObject({
      id: quotation.id,
      total: grossTotal,
      pagado: 0,
      saldoPendiente: grossTotal,
      estadoPago: 'por_verificar',
    });

    const firstApproval = await request(app)
      .patch(`/api/payments/${firstResponse.body.payment.id as number}/verify`)
      .set('Cookie', authCookie(devCookies))
      .set('X-CSRF-Token', devCookies.csrfToken)
      .send({ decision: 'aprobar' });
    expect(firstApproval.status).toBe(200);
    expect(firstApproval.body.quotation).toMatchObject({
      pagado: firstAmount, saldoPendiente: secondAmount, estadoPago: 'parcial',
    });

    const secondResponse = await request(app)
      .post('/api/payments')
      .set('Cookie', authCookie(devCookies))
      .set('X-CSRF-Token', devCookies.csrfToken)
      .send({
        quotationId: quotation.id,
        monto: secondAmount,
        metodo: 'tarjeta_debito',
      });

    expect(secondResponse.status).toBe(201);
    expect(secondResponse.body.quotation).toMatchObject({
      id: quotation.id,
      total: grossTotal,
      pagado: firstAmount,
      saldoPendiente: secondAmount,
      estadoPago: 'por_verificar',
    });

    const secondApproval = await request(app)
      .patch(`/api/payments/${secondResponse.body.payment.id as number}/verify`)
      .set('Cookie', authCookie(devCookies))
      .set('X-CSRF-Token', devCookies.csrfToken)
      .send({ decision: 'aprobar' });
    expect(secondApproval.status).toBe(200);
    expect(secondApproval.body.quotation).toMatchObject({
      pagado: grossTotal,
      saldoPendiente: 0,
      estadoPago: 'total',
    });

    const reloadedQuotation = await Quotation.findByPk(quotation.id);
    expect(Number(reloadedQuotation?.pagado)).toBe(grossTotal);
    expect(reloadedQuotation?.estadoPago).toBe('total');

    const historyResponse = await request(app)
      .get(`/api/quotations/${quotation.id}/payments`)
      .set('Cookie', authCookie(devCookies));

    expect(historyResponse.status).toBe(200);
    expect(historyResponse.body).toMatchObject({
      quotationId: quotation.id,
      total: grossTotal,
      pagado: grossTotal,
      saldoPendiente: 0,
      estadoPago: 'total',
    });
    expect(historyResponse.body.payments).toHaveLength(2);
  });

  it('rechaza abonar sobre una cotización ya pagada', async () => {
    const devCookies = await loginAs('dev@unithor.local');
    const quotation = await createQuotationFixture('02', clientId, 50000);
    const grossTotal = getQuotationGrossTotal(50000);
    await quotation.update({ pagado: grossTotal, estadoPago: 'total' });

    const response = await request(app)
      .post('/api/payments')
      .set('Cookie', authCookie(devCookies))
      .set('X-CSRF-Token', devCookies.csrfToken)
      .send({
        quotationId: quotation.id,
        monto: 1000,
        metodo: 'efectivo',
      });

    expect(response.status).toBe(400);
    expect(response.body.error.message).toBe(
      'La cotización ya se encuentra pagada en su totalidad',
    );
  });

  it('rechaza pagos superiores al saldo pendiente', async () => {
    const devCookies = await loginAs('dev@unithor.local');
    const quotation = await createQuotationFixture('03', clientId, 50000);
    const grossTotal = getQuotationGrossTotal(50000);

    const response = await request(app)
      .post('/api/payments')
      .set('Cookie', authCookie(devCookies))
      .set('X-CSRF-Token', devCookies.csrfToken)
      .send({
        quotationId: quotation.id,
        monto: grossTotal + 1,
        metodo: 'cheque',
      });

    expect(response.status).toBe(400);
    expect(response.body.error.message).toContain(
      `El abono supera el saldo pendiente disponible. Saldo restante: ${grossTotal}`,
    );

    const paymentCount = await Payment.count({ where: { quotationId: quotation.id } });
    expect(paymentCount).toBe(0);
  });

  it('anula un pago y recalcula saldo y estado de la cotización', async () => {
    const devCookies = await loginAs('dev@unithor.local');
    const quotation = await createQuotationFixture('04', clientId, 80000);
    const grossTotal = getQuotationGrossTotal(80000);

    const createResponse = await request(app)
      .post('/api/payments')
      .set('Cookie', authCookie(devCookies))
      .set('X-CSRF-Token', devCookies.csrfToken)
      .send({
        quotationId: quotation.id,
        monto: 30000,
        metodo: 'efectivo',
      });
    expect(createResponse.status).toBe(201);

    const paymentId = createResponse.body.payment.id as number;
    const approval = await request(app)
      .patch(`/api/payments/${paymentId}/verify`)
      .set('Cookie', authCookie(devCookies))
      .set('X-CSRF-Token', devCookies.csrfToken)
      .send({ decision: 'aprobar' });
    expect(approval.status).toBe(200);
    const deleteResponse = await request(app)
      .delete(`/api/payments/${paymentId}`)
      .set('Cookie', authCookie(devCookies))
      .set('X-CSRF-Token', devCookies.csrfToken);

    expect(deleteResponse.status).toBe(200);
    expect(deleteResponse.body).toMatchObject({
      message: 'Pago anulado correctamente',
      quotation: {
        id: quotation.id,
        total: grossTotal,
        pagado: 0,
        saldoPendiente: grossTotal,
        estadoPago: 'por_pagar',
      },
    });

    const deletedPayment = await Payment.findByPk(paymentId);
    expect(deletedPayment).toBeNull();

    const reloadedQuotation = await Quotation.findByPk(quotation.id);
    expect(Number(reloadedQuotation?.pagado)).toBe(0);
    expect(reloadedQuotation?.estadoPago).toBe('por_pagar');
  });

  it('mantiene consistencia ante pagos concurrentes', async () => {
    const devCookies = await loginAs('dev@unithor.local');
    const quotation = await createQuotationFixture('05', clientId, 100);

    const [firstResponse, secondResponse] = await Promise.all([
      request(app)
        .post('/api/payments')
        .set('Cookie', authCookie(devCookies))
        .set('X-CSRF-Token', devCookies.csrfToken)
        .send({
          quotationId: quotation.id,
          monto: 80,
          metodo: 'efectivo',
        }),
      request(app)
        .post('/api/payments')
        .set('Cookie', authCookie(devCookies))
        .set('X-CSRF-Token', devCookies.csrfToken)
        .send({
          quotationId: quotation.id,
          monto: 80,
          metodo: 'tarjeta_credito',
        }),
    ]);

    const statuses = [firstResponse.status, secondResponse.status].sort();
    expect(statuses).toEqual([201, 400]);

    const reloadedQuotation = await Quotation.findByPk(quotation.id);
    expect(Number(reloadedQuotation?.pagado)).toBe(0);
    expect(reloadedQuotation?.estadoPago).toBe('por_verificar');

    const payments = await Payment.findAll({ where: { quotationId: quotation.id } });
    expect(payments).toHaveLength(1);
    expect(Number(payments[0]?.monto)).toBe(80);
  });

  it.each(PAYMENT_METHODS)('requiere confirmación de Finanzas para %s y permite rechazar sin cobrar', async (metodo) => {
    const creator = await loginAs('dev@unithor.local');
    const finance = await loginAs(`${TEST_EMAIL_PREFIX}finanzas@unithor.local`);
    const quotation = await createQuotationFixture(`METHOD-${metodo}`, clientId, 10000);
    const total = getQuotationGrossTotal(10000);
    const payload = {
      quotationId: quotation.id, monto: 1000, metodo,
      ...(metodo === 'transferencia' ? {
        bancoOrigen: 'Banco de Chile', numeroTransaccion: 'ALL-METHODS',
        comprobantePago: 'method-receipt.pdf',
      } : {}),
    };
    const created = await request(app).post('/api/payments')
      .set('Cookie', authCookie(creator)).set('X-CSRF-Token', creator.csrfToken)
      .send({ ...payload, estado: 'confirmado' });
    expect(created.status).toBe(201);
    expect(created.body.payment).toMatchObject({ metodo, estado: 'por_verificar', reviewedBy: null });
    expect(created.body.quotation).toMatchObject({ pagado: 0, saldoPendiente: total, estadoPago: 'por_verificar' });
    const paymentId = created.body.payment.id as number;
    expect(await Notification.findOne({
      where: { userId: financeUserId, paymentId, tipo: 'pago_por_verificar' },
    })).toMatchObject({ href: '/finance?tab=verifications' });
    const pending = await request(app).get('/api/payments')
      .set('Cookie', authCookie(finance)).query({ quotationId: quotation.id, estado: 'por_verificar' });
    expect(pending.status).toBe(200);
    expect(pending.body.items).toEqual([expect.objectContaining({ id: paymentId, metodo })]);
    const approved = await request(app).patch(`/api/payments/${paymentId}/verify`)
      .set('Cookie', authCookie(finance)).set('X-CSRF-Token', finance.csrfToken)
      .send({ decision: 'aprobar' });
    expect(approved.status).toBe(200);
    expect(approved.body.payment).toMatchObject({ estado: 'confirmado', reviewedBy: financeUserId });
    expect(approved.body.quotation).toMatchObject({ pagado: 1000, saldoPendiente: total - 1000, estadoPago: 'parcial' });
    const second = await request(app).post('/api/payments')
      .set('Cookie', authCookie(creator)).set('X-CSRF-Token', creator.csrfToken).send(payload);
    expect(second.status).toBe(201);
    const rejected = await request(app).patch(`/api/payments/${second.body.payment.id as number}/verify`)
      .set('Cookie', authCookie(finance)).set('X-CSRF-Token', finance.csrfToken)
      .send({ decision: 'rechazar', comentario: 'Pago no recibido' });
    expect(rejected.status).toBe(200);
    expect(rejected.body.payment).toMatchObject({ estado: 'rechazado', reviewedBy: financeUserId });
    expect(rejected.body.quotation).toMatchObject({ pagado: 1000, saldoPendiente: total - 1000, estadoPago: 'parcial' });
  });

  it('mantiene transferencias pendientes hasta que finanzas las aprueba o rechaza', async () => {
    const devCookies = await loginAs('dev@unithor.local');
    const bodegueroCookies = await loginAs(`${TEST_EMAIL_PREFIX}bodeguero@unithor.local`);
    const financeCookies = await loginAs(`${TEST_EMAIL_PREFIX}finanzas@unithor.local`);
    const quotation = await createQuotationFixture('06', clientId, 100000);
    const grossTotal = getQuotationGrossTotal(100000);

    const receiptBytes = Buffer.from('%PDF-1.4\n% comprobante test\n');
    const createResponse = await request(app)
      .post('/api/payments')
      .set('Cookie', authCookie(devCookies))
      .set('X-CSRF-Token', devCookies.csrfToken)
      .field('quotationId', String(quotation.id))
      .field('monto', '40000')
      .field('metodo', 'transferencia')
      .field('bancoOrigen', 'Banco Santander')
      .field('numeroTransaccion', 'TRX-53006')
      .field('referencia', 'Cartola inicial')
      .attach('comprobantePago', receiptBytes, {
        filename: 'comprobante-53006.pdf',
        contentType: 'application/pdf',
      });

    expect(createResponse.status).toBe(201);
    expect(createResponse.body.payment).toMatchObject({
      estado: 'por_verificar',
      referencia: 'Cartola inicial',
      bancoOrigen: 'Banco Santander',
      numeroTransaccion: 'TRX-53006',
    });
    expect(createResponse.body.payment.comprobantePago).toMatch(
      /^payment-receipts\/\d{4}\/\d{2}\/[0-9a-f-]+\.pdf$/,
    );
    expect(createResponse.body.quotation).toMatchObject({
      pagado: 0,
      saldoPendiente: grossTotal,
      estadoPago: 'por_verificar',
    });

    const paymentId = createResponse.body.payment.id as number;
    const verificationNotification = await Notification.findOne({
      where: { userId: financeUserId, paymentId, tipo: 'pago_por_verificar' },
    });
    expect(verificationNotification).toMatchObject({
      href: '/finance?tab=verifications',
      quotationId: quotation.id,
    });

    const pendingResponse = await request(app)
      .get('/api/payments')
      .set('Cookie', authCookie(financeCookies))
      .query({ estado: 'por_verificar', quotationId: quotation.id });
    expect(pendingResponse.status).toBe(200);
    expect(pendingResponse.body.total).toBe(1);
    expect(pendingResponse.body.items[0]).toMatchObject({
      id: paymentId,
      estado: 'por_verificar',
    });

    const receiptResponse = await request(app)
      .get(`/api/payments/${paymentId}/receipt`)
      .set('Cookie', authCookie(devCookies));
    expect(receiptResponse.status).toBe(200);
    expect(receiptResponse.headers['content-type']).toContain('application/pdf');
    expect(receiptResponse.body.subarray(0, 5).toString('ascii')).toBe('%PDF-');

    const forbiddenResponse = await request(app)
      .patch(`/api/payments/${paymentId}/verify`)
      .set('Cookie', authCookie(bodegueroCookies))
      .set('X-CSRF-Token', bodegueroCookies.csrfToken)
      .send({ decision: 'aprobar' });
    expect(forbiddenResponse.status).toBe(403);

    const approveResponse = await request(app)
      .patch(`/api/payments/${paymentId}/verify`)
      .set('Cookie', authCookie(financeCookies))
      .set('X-CSRF-Token', financeCookies.csrfToken)
      .send({ decision: 'aprobar', comentario: 'Abono confirmado en cartola' });

    expect(approveResponse.status).toBe(200);
    expect(approveResponse.body.payment).toMatchObject({
      estado: 'confirmado',
      reviewNote: 'Abono confirmado en cartola',
    });
    expect(approveResponse.body.quotation).toMatchObject({
      pagado: 40000,
      saldoPendiente: grossTotal - 40000,
      estadoPago: 'parcial',
    });

    const rejectedCreateResponse = await request(app)
      .post('/api/payments')
      .set('Cookie', authCookie(devCookies))
      .set('X-CSRF-Token', devCookies.csrfToken)
      .send({
        quotationId: quotation.id,
        monto: 20000,
        metodo: 'transferencia',
        bancoOrigen: 'Banco Estado',
        numeroTransaccion: 'TRX-53007',
        comprobantePago: 'comprobante-rechazo.pdf',
      });
    const rejectResponse = await request(app)
      .patch(`/api/payments/${rejectedCreateResponse.body.payment.id as number}/verify`)
      .set('Cookie', authCookie(devCookies))
      .set('X-CSRF-Token', devCookies.csrfToken)
      .send({ decision: 'rechazar', comentario: 'No aparece en cartola' });

    expect(rejectResponse.status).toBe(200);
    expect(rejectResponse.body.payment.estado).toBe('rechazado');
    expect(rejectResponse.body.quotation).toMatchObject({
      pagado: 40000,
      estadoPago: 'parcial',
    });
  });
  it('busca abonos por cotización, cliente y transacción sin perder la paginación', async () => {
    const cookies = await loginAs('dev@unithor.local');
    const quotation = await createQuotationFixture('BUSQUEDA', clientId, 10000);
    await Payment.bulkCreate(Array.from({ length: 12 }, (_, index) => ({
      quotationId: quotation.id,
      monto: 100,
      metodo: 'efectivo',
      estado: 'confirmado' as const,
      referencia: 'BUSQUEDA-LECTURA-' + index,
      numeroTransaccion: 'TRANSACCION-' + index + '-FIN',
      fecha: new Date(),
      createdBy: devUserId,
    })));

    const paged = await request(app).get('/api/payments')
      .set('Cookie', authCookie(cookies))
      .query({ search: quotation.codigo, estado: 'confirmado', page: 2, pageSize: 5 });
    expect(paged.status).toBe(200);
    expect(paged.body).toMatchObject({ total: 12, page: 2, totalPages: 3 });
    expect(paged.body.items).toHaveLength(5);
    expect(paged.body.items.every((payment: { quotationId: number }) => payment.quotationId === quotation.id)).toBe(true);

    const clientSearch = await request(app).get('/api/payments')
      .set('Cookie', authCookie(cookies))
      .query({ search: 'Cliente Pagos Fase 53', quotationId: quotation.id });
    expect(clientSearch.status).toBe(200);
    expect(clientSearch.body.total).toBe(12);

    const transactionSearch = await request(app).get('/api/payments')
      .set('Cookie', authCookie(cookies))
      .query({ search: 'TRANSACCION-4-FIN', quotationId: quotation.id });
    expect(transactionSearch.status).toBe(200);
    expect(transactionSearch.body.items).toHaveLength(1);
    expect(transactionSearch.body.items[0].numeroTransaccion).toBe('TRANSACCION-4-FIN');

    const mismatch = await request(app).get('/api/payments')
      .set('Cookie', authCookie(cookies))
      .query({ search: quotation.codigo, estado: 'rechazado' });
    expect(mismatch.status).toBe(200);
    expect(mismatch.body.total).toBe(0);
  });

});
