import { getQuotationGrossTotal, QUOTATION_MAX_PHOTOS } from '@unithor/shared';
import { Op } from 'sequelize';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { sequelize } from '../../config/database.js';
import { up as classifyQuotationOrigins } from '../../database/migrations/074-quotation-origin.js';
import { app } from '../../main.js';
import { Client } from '../../models/Client.js';
import { Payment } from '../../models/Payment.js';
import { Quotation } from '../../models/Quotation.js';
import { QuotationItem } from '../../models/QuotationItem.js';
import { RefreshToken } from '../../models/RefreshToken.js';
import { Role } from '../../models/Role.js';
import { User } from '../../models/User.js';
import { Vehicle } from '../../models/Vehicle.js';
import { WorkOrder } from '../../models/WorkOrder.js';
import { WorkOrderItem } from '../../models/WorkOrderItem.js';
import { removeStoredFile } from '../../services/file-storage.service.js';
import { hashPassword } from '../../utils/password.js';

const TEST_PASSWORD = 'Desarrollador2026!';
const TEST_EMAIL_PREFIX = 'phase51-';
const TEST_PLATE_PREFIX = 'PH51';
const TEST_YEAR = new Date().getFullYear();
const TEST_COT_PREFIX = `COT-${TEST_YEAR}-`;
const TEST_OT_PREFIX = `OT-${TEST_YEAR}-51`;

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

    cookies[pair.slice(0, separatorIndex).trim()] = pair
      .slice(separatorIndex + 1)
      .trim();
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

const deleteCurrentYearQuotations = async (): Promise<void> => {
  const quotations = await Quotation.findAll({
    where: { codigo: { [Op.like]: `${TEST_COT_PREFIX}%` } },
    paranoid: false,
  });
  const quotationIds = quotations.map((quotation) => quotation.id);

  if (quotationIds.length > 0) {
    await Payment.destroy({ where: { quotationId: quotationIds } });
    await QuotationItem.destroy({ where: { quotationId: quotationIds } });
    await Quotation.destroy({ where: { id: quotationIds }, force: true });
  }
};

const deleteTestWorkOrders = async (): Promise<void> => {
  const workOrders = await WorkOrder.findAll({
    where: { codigo: { [Op.like]: `${TEST_OT_PREFIX}%` } },
    paranoid: false,
  });
  const workOrderIds = workOrders.map((workOrder) => workOrder.id);

  if (workOrderIds.length > 0) {
    await WorkOrderItem.destroy({ where: { workOrderId: workOrderIds } });
    await WorkOrder.destroy({ where: { id: workOrderIds }, force: true });
  }
};

describe('Quotation Routes (E2E)', () => {
  let devUserId: number;
  let vendedorUserId: number;
  let bodegueroUserId: number;
  let clientId: number;
  let vehicleId: number;
  let workOrderId: number;

  beforeAll(async () => {
    await sequelize.authenticate();
    await deleteCurrentYearQuotations();
    await deleteTestWorkOrders();

    const existingVehicles = await Vehicle.findAll({
      where: { patente: { [Op.like]: `${TEST_PLATE_PREFIX}%` } },
      paranoid: false,
    });
    await Vehicle.destroy({
      where: { id: existingVehicles.map((vehicle) => vehicle.id) },
      force: true,
    });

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
    const [devUser, vendedorRole, bodegueroRole] = await Promise.all([
      User.findOne({ where: { email: 'dev@unithor.local' } }),
      Role.findOne({ where: { nombre: 'vendedor' } }),
      Role.findOne({ where: { nombre: 'bodeguero' } }),
    ]);

    if (!devUser || !vendedorRole || !bodegueroRole) {
      throw new Error('No se encontraron usuarios o roles base para quotation.routes.test');
    }

    await devUser.update({ passwordHash, activo: true });
    devUserId = devUser.id;

    const [vendedorUser, bodegueroUser, client] = await Promise.all([
      User.create({
        nombre: 'Vendedor Fase 51',
        email: `${TEST_EMAIL_PREFIX}vendedor@unithor.local`,
        passwordHash,
        roleId: vendedorRole.id,
        activo: true,
      }),
      User.create({
        nombre: 'Bodeguero Fase 51',
        email: `${TEST_EMAIL_PREFIX}bodeguero@unithor.local`,
        passwordHash,
        roleId: bodegueroRole.id,
        activo: true,
      }),
      Client.create({
        rut: '76510001',
        nombre: 'Cliente Cotización Fase 51',
        tipo: 'cliente',
        email: `${TEST_EMAIL_PREFIX}client@unithor.local`,
        telefono: '+56 9 5100 0001',
      }),
    ]);

    vendedorUserId = vendedorUser.id;
    bodegueroUserId = bodegueroUser.id;
    clientId = client.id;

    const vehicle = await Vehicle.create({
      patente: 'PH5101',
      marca: 'Mazda',
      modelo: 'BT-50',
      clientId,
    });
    vehicleId = vehicle.id;

    const workOrder = await WorkOrder.create({
      codigo: `${TEST_OT_PREFIX}01`,
      clientId,
      vehicleId,
      estado: 'en_progreso',
      descripcion: 'OT espejo para cotización fase 51',
      createdBy: vendedorUserId,
    });
    workOrderId = workOrder.id;

    await WorkOrderItem.bulkCreate([
      {
        workOrderId,
        descripcion: 'Diagnóstico motor',
        cantidad: 1,
        precioUnitario: 25000,
        subtotal: 25000,
      },
      {
        workOrderId,
        descripcion: 'Kit mantención',
        cantidad: 2,
        precioUnitario: 18000,
        subtotal: 36000,
      },
    ]);
  });

  afterAll(async () => {
    await deleteCurrentYearQuotations();
    await deleteTestWorkOrders();

    const testVehicles = await Vehicle.findAll({
      where: { patente: { [Op.like]: `${TEST_PLATE_PREFIX}%` } },
      paranoid: false,
    });
    await Vehicle.destroy({
      where: { id: testVehicles.map((vehicle) => vehicle.id) },
      force: true,
    });

    const testClients = await Client.findAll({
      where: { email: { [Op.like]: `${TEST_EMAIL_PREFIX}%` } },
      paranoid: false,
    });
    await Client.destroy({
      where: { id: testClients.map((client) => client.id) },
      force: true,
    });

    await RefreshToken.destroy({
      where: { userId: [devUserId, vendedorUserId, bodegueroUserId] },
      force: true,
    });
    await User.destroy({
      where: { id: [vendedorUserId, bodegueroUserId] },
      force: true,
    });
  });

  it('requiere autenticación y permiso comercial:create', async () => {
    const noSessionResponse = await request(app).get('/api/quotations');
    expect(noSessionResponse.status).toBe(401);

    const bodegueroCookies = await loginAs(`${TEST_EMAIL_PREFIX}bodeguero@unithor.local`);
    const forbiddenResponse = await request(app)
      .post('/api/quotations')
      .set('Cookie', authCookie(bodegueroCookies))
      .set('X-CSRF-Token', bodegueroCookies.csrfToken)
      .send({
        clientId,
        notas: 'Intento sin permiso comercial create',
      });
    expect(forbiddenResponse.status).toBe(403);
  });

  it('crea COT independiente con correlativo secuencial único', async () => {
    const vendedorCookies = await loginAs(`${TEST_EMAIL_PREFIX}vendedor@unithor.local`);

    const firstResponse = await request(app)
      .post('/api/quotations')
      .set('Cookie', authCookie(vendedorCookies))
      .set('X-CSRF-Token', vendedorCookies.csrfToken)
      .send({
        clientId,
        vehicleId,
        notas: 'Cotización independiente uno',
      });

    expect(firstResponse.status).toBe(201);
    expect(firstResponse.body.quotation.codigo).toBe(`COT-${String(TEST_YEAR).slice(-2)}-1`);

    const secondResponse = await request(app)
      .post('/api/quotations')
      .set('Cookie', authCookie(vendedorCookies))
      .set('X-CSRF-Token', vendedorCookies.csrfToken)
      .send({
        clientId,
        notas: 'Cotización independiente dos',
      });

    expect(secondResponse.status).toBe(201);
    expect(secondResponse.body.quotation.codigo).toBe(`COT-${String(TEST_YEAR).slice(-2)}-2`);
  });

  it('crea COT vinculada a OT copiando items, cliente y vehículo', async () => {
    const vendedorCookies = await loginAs(`${TEST_EMAIL_PREFIX}vendedor@unithor.local`);

    const response = await request(app)
      .post('/api/quotations')
      .set('Cookie', authCookie(vendedorCookies))
      .set('X-CSRF-Token', vendedorCookies.csrfToken)
      .send({
        workOrderId,
        notas: 'Cotización espejo desde OT',
      });

    expect(response.status).toBe(201);
    expect(response.body.quotation).toMatchObject({
      workOrderId,
      clientId,
      vehicleId,
      subtotal: 61000,
      total: 61000,
      pagado: 0,
      estadoPago: 'por_pagar',
    });
    expect(response.body.quotation.items).toEqual([
      expect.objectContaining({
        descripcion: 'Diagnóstico motor',
        cantidad: 1,
        precioUnitario: 25000,
        subtotal: 25000,
      }),
      expect.objectContaining({
        descripcion: 'Kit mantención',
        cantidad: 2,
        precioUnitario: 18000,
        subtotal: 36000,
      }),
    ]);
  });

  it('sincroniza cambios de items de una COT vinculada hacia su OT espejo', async () => {
    const vendedorCookies = await loginAs(`${TEST_EMAIL_PREFIX}vendedor@unithor.local`);
    const mirroredWorkOrder = await WorkOrder.create({
      codigo: `${TEST_OT_PREFIX}88`,
      clientId,
      vehicleId,
      estado: 'en_progreso',
      descripcion: 'OT para sincronización inversa COT',
      createdBy: vendedorUserId,
    });
    await WorkOrderItem.bulkCreate([
      {
        workOrderId: mirroredWorkOrder.id,
        descripcion: 'Servicio original',
        cantidad: 1,
        precioUnitario: 15000,
        subtotal: 15000,
        estadoOperativo: 'pendiente',
      },
      {
        workOrderId: mirroredWorkOrder.id,
        descripcion: 'Repuesto original',
        cantidad: 1,
        precioUnitario: 9000,
        subtotal: 9000,
        estadoOperativo: 'pendiente',
      },
    ]);

    const createResponse = await request(app)
      .post('/api/quotations')
      .set('Cookie', authCookie(vendedorCookies))
      .set('X-CSRF-Token', vendedorCookies.csrfToken)
      .send({ workOrderId: mirroredWorkOrder.id });
    expect(createResponse.status).toBe(201);

    const quotationId = createResponse.body.quotation.id as number;
    const updateResponse = await request(app)
      .patch(`/api/quotations/${quotationId}`)
      .set('Cookie', authCookie(vendedorCookies))
      .set('X-CSRF-Token', vendedorCookies.csrfToken)
      .send({
        items: [
          {
            descripcion: 'Servicio original',
            cantidad: 1,
            precioUnitario: 15000,
            estadoOperativo: 'completado',
            notasOperativas: 'Marcado desde cotización',
          },
          {
            descripcion: 'Repuesto adicional aprobado',
            cantidad: 2,
            precioUnitario: 12000,
            estadoOperativo: 'pendiente',
          },
        ],
      });

    expect(updateResponse.status).toBe(200);
    expect(updateResponse.body.quotation.total).toBe(39000);

    const syncedItems = await WorkOrderItem.findAll({
      where: { workOrderId: mirroredWorkOrder.id },
      order: [['id', 'ASC']],
    });
    expect(syncedItems).toHaveLength(2);
    expect(syncedItems[0]).toMatchObject({
      descripcion: 'Servicio original',
      estadoOperativo: 'completado',
      notasOperativas: 'Marcado desde cotización',
    });
    expect(Number(syncedItems[0]?.subtotal)).toBe(15000);
    expect(syncedItems[1]).toMatchObject({
      descripcion: 'Repuesto adicional aprobado',
      estadoOperativo: 'pendiente',
    });
    expect(Number(syncedItems[1]?.subtotal)).toBe(24000);
  });

  it('rechaza vincular una segunda COT a la misma OT', async () => {
    const vendedorCookies = await loginAs(`${TEST_EMAIL_PREFIX}vendedor@unithor.local`);

    const response = await request(app)
      .post('/api/quotations')
      .set('Cookie', authCookie(vendedorCookies))
      .set('X-CSRF-Token', vendedorCookies.csrfToken)
      .send({ workOrderId });

    expect(response.status).toBe(409);
    expect(response.body.error.message).toBe(
      'La orden de trabajo ya tiene una cotización vinculada',
    );
  });

  it('calcula total automáticamente a partir de items y permite reemplazarlos', async () => {
    const vendedorCookies = await loginAs(`${TEST_EMAIL_PREFIX}vendedor@unithor.local`);

    const createResponse = await request(app)
      .post('/api/quotations')
      .set('Cookie', authCookie(vendedorCookies))
      .set('X-CSRF-Token', vendedorCookies.csrfToken)
      .send({
        clientId,
        items: [
          { descripcion: 'Servicio A', cantidad: 2, precioUnitario: 10000 },
          { descripcion: 'Servicio B', cantidad: 1, precioUnitario: 5000 },
        ],
      });
    expect(createResponse.status).toBe(201);
    expect(createResponse.body.quotation.total).toBe(25000);

    const quotationId = createResponse.body.quotation.id as number;
    const updateResponse = await request(app)
      .patch(`/api/quotations/${quotationId}`)
      .set('Cookie', authCookie(vendedorCookies))
      .set('X-CSRF-Token', vendedorCookies.csrfToken)
      .send({
        notas: 'Items reemplazados',
        items: [{ descripcion: 'Servicio C', cantidad: 3, precioUnitario: 7000 }],
      });

    expect(updateResponse.status).toBe(200);
    expect(updateResponse.body.quotation.total).toBe(21000);
    expect(updateResponse.body.quotation.items).toHaveLength(1);
    expect(updateResponse.body.quotation.items[0]).toMatchObject({
      descripcion: 'Servicio C',
      subtotal: 21000,
    });
  });

  it('busca cotizaciones por cliente y aplica el rango de emisión', async () => {
    const vendedorCookies = await loginAs(`${TEST_EMAIL_PREFIX}vendedor@unithor.local`);
    const marker = 'Filtro relacional fase 81';
    await Quotation.create({
      codigo: `COT-${TEST_YEAR}-9100`,
      asesorId: vendedorUserId,
      clientId,
      estadoPago: 'por_pagar',
      subtotal: 0,
      total: 0,
      pagado: 0,
      notas: marker,
      createdAt: new Date('2020-01-15T12:00:00.000Z'),
      updatedAt: new Date('2020-01-15T12:00:00.000Z'),
    });
    const currentResponse = await request(app)
      .post('/api/quotations')
      .set('Cookie', authCookie(vendedorCookies))
      .set('X-CSRF-Token', vendedorCookies.csrfToken)
      .send({ clientId, notas: marker });
    expect(currentResponse.status).toBe(201);

    const emissionDate = String(currentResponse.body.quotation.createdAt).slice(0, 10);
    const byDate = await request(app)
      .get('/api/quotations')
      .query({ search: marker, fechaDesde: emissionDate, fechaHasta: emissionDate })
      .set('Cookie', authCookie(vendedorCookies));
    const byClient = await request(app)
      .get('/api/quotations')
      .query({ search: 'Cliente Cotización Fase 51' })
      .set('Cookie', authCookie(vendedorCookies));

    expect(byDate.status).toBe(200);
    expect(byDate.body.total).toBe(1);
    expect(byDate.body.items[0].id).toBe(currentResponse.body.quotation.id);
    expect(byClient.status).toBe(200);
    expect(byClient.body.total).toBeGreaterThan(0);
  });

  it('filtra cotizaciones con OT y sin OT', async () => {
    const vendedorCookies = await loginAs(`${TEST_EMAIL_PREFIX}vendedor@unithor.local`);
    const linked = await Quotation.create({
      codigo: `COT-${TEST_YEAR}-9300`,
      asesorId: vendedorUserId,
      workOrderId,
      clientId,
      vehicleId,
      estadoPago: 'por_pagar',
      subtotal: 0,
      total: 0,
      pagado: 0,
      notas: 'Filtro con OT fase 51',
    });
    const unlinked = await Quotation.create({
      codigo: `COT-${TEST_YEAR}-9301`,
      asesorId: vendedorUserId,
      clientId,
      vehicleId,
      estadoPago: 'por_pagar',
      subtotal: 0,
      total: 0,
      pagado: 0,
      notas: 'Filtro sin OT fase 51',
    });

    const withWorkOrder = await request(app)
      .get('/api/quotations')
      .query({ search: 'Filtro', workOrderLinked: true })
      .set('Cookie', authCookie(vendedorCookies));
    const withoutWorkOrder = await request(app)
      .get('/api/quotations')
      .query({ search: 'Filtro', workOrderLinked: false })
      .set('Cookie', authCookie(vendedorCookies));

    expect(withWorkOrder.status).toBe(200);
    expect(withWorkOrder.body.items.map((item: { id: number }) => item.id)).toContain(linked.id);
    expect(withWorkOrder.body.items.map((item: { id: number }) => item.id)).not.toContain(unlinked.id);
    expect(withoutWorkOrder.status).toBe(200);
    expect(withoutWorkOrder.body.items.map((item: { id: number }) => item.id)).toContain(unlinked.id);
    expect(withoutWorkOrder.body.items.map((item: { id: number }) => item.id)).not.toContain(linked.id);
  });

  it('archiva solo COT sin OT ni abonos a los 5 días desde la emisión, aunque se editen', async () => {
    const vendedorCookies = await loginAs(`${TEST_EMAIL_PREFIX}vendedor@unithor.local`);
    const oldDate = new Date(Date.now() - 5 * 86_400_000);
    const marker = 'Archivo automático fase 51';
    const archived = await Quotation.create({
      codigo: `COT-${TEST_YEAR}-9400`,
      asesorId: vendedorUserId,
      clientId,
      estadoPago: 'por_pagar',
      subtotal: 10000,
      total: 10000,
      pagado: 0,
      notas: marker,
      createdAt: oldDate,
      updatedAt: oldDate,
    });
    const linked = await Quotation.create({
      codigo: `COT-${TEST_YEAR}-9401`,
      asesorId: vendedorUserId,
      workOrderId,
      clientId,
      estadoPago: 'por_pagar',
      subtotal: 10000,
      total: 10000,
      pagado: 0,
      notas: marker,
      createdAt: oldDate,
      updatedAt: oldDate,
    });
    const paid = await Quotation.create({
      codigo: `COT-${TEST_YEAR}-9402`,
      asesorId: vendedorUserId,
      clientId,
      estadoPago: 'parcial',
      subtotal: 10000,
      total: 10000,
      pagado: 1000,
      notas: marker,
      createdAt: oldDate,
      updatedAt: oldDate,
    });
    const fresh = await Quotation.create({
      codigo: `COT-${TEST_YEAR}-9403`,
      asesorId: vendedorUserId,
      clientId,
      estadoPago: 'por_pagar',
      subtotal: 10000,
      total: 10000,
      pagado: 0,
      notas: marker,
      createdAt: new Date(Date.now() - 4 * 86_400_000),
    });
    await sequelize.query(
      'UPDATE quotations SET updated_at = :oldDate WHERE id IN (:ids)',
      { replacements: { oldDate, ids: [archived.id, linked.id, paid.id] } },
    );
    await archived.update({ notas: marker + ' editada' });

    const activeResponse = await request(app)
      .get('/api/quotations')
      .query({ search: marker, archiveStatus: 'active' })
      .set('Cookie', authCookie(vendedorCookies));
    const archivedResponse = await request(app)
      .get('/api/quotations')
      .query({ search: marker, archiveStatus: 'archived' })
      .set('Cookie', authCookie(vendedorCookies));

    expect(activeResponse.status).toBe(200);
    expect(activeResponse.body.items.map((item: { id: number }) => item.id)).toEqual(expect.arrayContaining([linked.id, paid.id, fresh.id]));
    expect(activeResponse.body.items.map((item: { id: number }) => item.id)).not.toContain(archived.id);
    expect(archivedResponse.status).toBe(200);
    expect(archivedResponse.body.items.map((item: { id: number }) => item.id)).toEqual([archived.id]);
    expect(archivedResponse.body.total).toBe(1);
    expect(await Quotation.findByPk(archived.id)).not.toBeNull();
  });

  it('archiva manualmente sin eliminar datos, con permisos y CSRF, y conserva la fecha al repetir', async () => {
    const cookies = await loginAs(`${TEST_EMAIL_PREFIX}vendedor@unithor.local`);
    const denied = await loginAs(`${TEST_EMAIL_PREFIX}bodeguero@unithor.local`);
    const quotation = await Quotation.create({ asesorId: vendedorUserId, codigo: `COT-${TEST_YEAR}-9500`, clientId, notas: 'Archivo manual', total: 1000 });
    const url = `/api/quotations/${quotation.id}/archive`;
    expect((await request(app).patch(url).set('Cookie', [`csrf_token=${cookies.csrfToken}`]).set('X-CSRF-Token', cookies.csrfToken)).status).toBe(401);
    expect((await request(app).patch(url).set('Cookie', authCookie(cookies))).status).toBe(403);
    expect((await request(app).patch(url).set('Cookie', authCookie(denied)).set('X-CSRF-Token', denied.csrfToken)).status).toBe(403);
    const response = await request(app).patch(url).set('Cookie', authCookie(cookies)).set('X-CSRF-Token', cookies.csrfToken);
    expect(response.status).toBe(200);
    expect(response.body.quotation.archivedAt).toBeTruthy();
    const repeat = await request(app).patch(url).set('Cookie', authCookie(cookies)).set('X-CSRF-Token', cookies.csrfToken);
    expect(repeat.body.quotation.archivedAt).toBe(response.body.quotation.archivedAt);
    const active = await request(app).get('/api/quotations').query({ search: quotation.codigo, archiveStatus: 'active' }).set('Cookie', authCookie(cookies));
    const archived = await request(app).get('/api/quotations').query({ search: quotation.codigo, archiveStatus: 'archived' }).set('Cookie', authCookie(cookies));
    expect(active.body.total).toBe(0);
    expect(archived.body.items.map((item: { id: number }) => item.id)).toEqual([quotation.id]);
    expect(await Quotation.findByPk(quotation.id)).not.toBeNull();
    expect((await request(app).get(`/api/quotations/${quotation.id}`).set('Cookie', authCookie(cookies))).status).toBe(200);
  });

  it('impide archivar manualmente con OT o abonos, incluyendo transferencias pendientes', async () => {
    const cookies = await loginAs(`${TEST_EMAIL_PREFIX}vendedor@unithor.local`);
    const linked = await Quotation.create({ asesorId: vendedorUserId, codigo: `COT-${TEST_YEAR}-9501`, clientId, workOrderId, total: 1000 });
    const paid = await Quotation.create({ asesorId: vendedorUserId, codigo: `COT-${TEST_YEAR}-9502`, clientId, total: 1000, pagado: 500, estadoPago: 'parcial' });
    const pending = await Quotation.create({ asesorId: vendedorUserId, codigo: `COT-${TEST_YEAR}-9503`, clientId, total: 1000, createdAt: new Date(Date.now() - 6 * 86_400_000) });
    await Payment.create({ quotationId: pending.id, monto: 500, metodo: 'transferencia', estado: 'por_verificar', fecha: new Date(), createdBy: vendedorUserId });
    for (const quotation of [linked, paid, pending]) {
      const response = await request(app).patch(`/api/quotations/${quotation.id}/archive`).set('Cookie', authCookie(cookies)).set('X-CSRF-Token', cookies.csrfToken);
      expect(response.status).toBe(400);
      expect((await quotation.reload()).archivedAt).toBeNull();
    }
    const active = await request(app).get('/api/quotations').query({ search: pending.codigo, archiveStatus: 'active' }).set('Cookie', authCookie(cookies));
    expect(active.body.items.map((item: { id: number }) => item.id)).toEqual([pending.id]);
    expect((await request(app).patch('/api/quotations/999999/archive').set('Cookie', authCookie(cookies)).set('X-CSRF-Token', cookies.csrfToken)).status).toBe(404);
  });

  it('desarchiva una cotización manual y es idempotente si ya está activa', async () => {
    const cookies = await loginAs(`${TEST_EMAIL_PREFIX}vendedor@unithor.local`);
    const denied = await loginAs(`${TEST_EMAIL_PREFIX}bodeguero@unithor.local`);
    const quotation = await Quotation.create({ asesorId: vendedorUserId, codigo: `COT-${TEST_YEAR}-9504`, clientId, total: 1000 });
    const url = `/api/quotations/${quotation.id}/unarchive`;
    expect((await request(app).patch(url).set('Cookie', [`csrf_token=${cookies.csrfToken}`]).set('X-CSRF-Token', cookies.csrfToken)).status).toBe(401);
    expect((await request(app).patch(url).set('Cookie', authCookie(denied)).set('X-CSRF-Token', denied.csrfToken)).status).toBe(403);
    expect((await request(app).patch('/api/quotations/999999/unarchive').set('Cookie', authCookie(cookies)).set('X-CSRF-Token', cookies.csrfToken)).status).toBe(404);
    const idle = await request(app).patch(url).set('Cookie', authCookie(cookies)).set('X-CSRF-Token', cookies.csrfToken);
    expect(idle.status).toBe(200);
    expect(idle.body.quotation.archivedAt).toBeNull();
    await quotation.update({ archivedAt: new Date() });
    const response = await request(app).patch(url).set('Cookie', authCookie(cookies)).set('X-CSRF-Token', cookies.csrfToken);
    expect(response.status).toBe(200);
    expect(response.body.quotation.archivedAt).toBeNull();
    expect((await quotation.reload()).archivedAt).toBeNull();
    const active = await request(app).get('/api/quotations').query({ search: quotation.codigo, archiveStatus: 'active' }).set('Cookie', authCookie(cookies));
    expect(active.body.items.map((item: { id: number }) => item.id)).toEqual([quotation.id]);
  });

  it('rechaza fechas invertidas y permite asociar un vehículo con otro responsable', async () => {
    const vendedorCookies = await loginAs(`${TEST_EMAIL_PREFIX}vendedor@unithor.local`);
    const invalidDates = await request(app)
      .get('/api/quotations')
      .query({ fechaDesde: '2026-09-20', fechaHasta: '2026-09-10' })
      .set('Cookie', authCookie(vendedorCookies));
    expect(invalidDates.status).toBe(400);

    const otherClient = await Client.create({
      rut: '76510002',
      nombre: 'Cliente Cotización Incorrecto',
      tipo: 'cliente',
      email: `${TEST_EMAIL_PREFIX}other-client@unithor.local`,
    });
    const mismatch = await request(app)
      .post('/api/quotations')
      .set('Cookie', authCookie(vendedorCookies))
      .set('X-CSRF-Token', vendedorCookies.csrfToken)
      .send({ clientId: otherClient.id, vehicleId });

    expect(mismatch.status).toBe(201);
    expect(mismatch.body.quotation.clientId).toBe(otherClient.id);
  });

  it('impide asignar un estado financiero incompatible con los montos', async () => {
    const vendedorCookies = await loginAs(`${TEST_EMAIL_PREFIX}vendedor@unithor.local`);
    const quotation = await Quotation.create({
      codigo: `COT-${TEST_YEAR}-9200`,
      asesorId: vendedorUserId,
      clientId,
      estadoPago: 'por_pagar',
      subtotal: 10000,
      total: 10000,
      pagado: 0,
    });

    const invalidStatus = await request(app)
      .patch(`/api/quotations/${quotation.id}`)
      .set('Cookie', authCookie(vendedorCookies))
      .set('X-CSRF-Token', vendedorCookies.csrfToken)
      .send({ estadoPago: 'total' });
    const specialStatus = await request(app)
      .patch(`/api/quotations/${quotation.id}`)
      .set('Cookie', authCookie(vendedorCookies))
      .set('X-CSRF-Token', vendedorCookies.csrfToken)
      .send({ estadoPago: 'por_verificar' });

    expect(invalidStatus.status).toBe(400);
    expect(invalidStatus.body.error.message).toBe(
      "El estado de pago debe ser 'por_pagar' según los montos registrados",
    );
    expect(specialStatus.status).toBe(200);
    expect(specialStatus.body.quotation.estadoPago).toBe('por_verificar');

    const partiallyPaid = await Quotation.create({
      asesorId: vendedorUserId,
      codigo: `COT-${TEST_YEAR}-9201`,
      clientId,
      estadoPago: 'parcial',
      subtotal: 10000,
      total: 10000,
      pagado: getQuotationGrossTotal(5000),
    });
    const recalculated = await request(app)
      .patch(`/api/quotations/${partiallyPaid.id}`)
      .set('Cookie', authCookie(vendedorCookies))
      .set('X-CSRF-Token', vendedorCookies.csrfToken)
      .send({
        items: [{ descripcion: 'Total ajustado', cantidad: 1, precioUnitario: 5000 }],
      });

    expect(recalculated.status).toBe(200);
    expect(recalculated.body.quotation.total).toBe(5000);
    expect(recalculated.body.quotation.estadoPago).toBe('total');
  });

  it('rechaza borrar cotización con pagos simulados', async () => {
    const devCookies = await loginAs('dev@unithor.local');
    const quotation = await Quotation.create({
      codigo: `COT-${TEST_YEAR}-9001`,
      clientId,
      estadoPago: 'parcial',
      subtotal: 10000,
      total: 10000,
      pagado: 5000,
    });

    const response = await request(app)
      .delete(`/api/quotations/${quotation.id}`)
      .set('Cookie', authCookie(devCookies))
      .set('X-CSRF-Token', devCookies.csrfToken);

    expect(response.status).toBe(400);
    expect(response.body.error.message).toBe(
      'No se puede eliminar una cotización con pagos registrados',
    );
  });

  it('guarda condiciones y descuentos por línea y general con totales exactos', async () => {
    const cookies = await loginAs('dev@unithor.local');
    const response = await request(app).post('/api/quotations')
      .set('Cookie', authCookie(cookies)).set('X-CSRF-Token', cookies.csrfToken)
      .send({ clientId, formaPago: 'transferencia', disponibilidadTrabajo: 'En 48 horas', validezDias: 10,
        descuentoTipo: 'porcentaje', descuentoValor: 5,
        items: [
          { descripcion: 'Accesorio con descuento', tipoLinea: 'parte', cantidad: 2, precioUnitario: 10000, descuentoTipo: 'porcentaje', descuentoValor: 10 },
          { descripcion: 'Repuesto con descuento', tipoLinea: 'parte', cantidad: 1, precioUnitario: 5000, descuentoTipo: 'fijo', descuentoValor: 1000 },
        ],
      });
    expect(response.status).toBe(201);
    expect(response.body.quotation).toMatchObject({ subtotal: 25000, total: 20900, validezDias: 10, formaPago: 'transferencia', disponibilidadTrabajo: 'En 48 horas' });
    expect(response.body.quotation.items).toMatchObject([{ subtotal: 18000, descuentoValor: 10 }, { subtotal: 4000, descuentoValor: 1000 }]);
    const quotationId = response.body.quotation.id as number;
    const stored = await Quotation.findByPk(quotationId);
    expect(Number(stored?.total)).toBe(20900);
    const fixed = await request(app).patch(`/api/quotations/${quotationId}`)
      .set('Cookie', authCookie(cookies)).set('X-CSRF-Token', cookies.csrfToken)
      .send({ descuentoTipo: 'fijo', descuentoValor: 2000 });
    expect(fixed.status).toBe(200);
    expect(fixed.body.quotation.total).toBe(20000);
    // Older operational editors don't include commercial fields in their item payload.
    const operational = await request(app).patch(`/api/quotations/${quotationId}`)
      .set('Cookie', authCookie(cookies)).set('X-CSRF-Token', cookies.csrfToken)
      .send({ items: [
        { descripcion: 'Accesorio con descuento', tipoLinea: 'parte', cantidad: 2, precioUnitario: 10000, estadoOperativo: 'completado' },
        { descripcion: 'Repuesto con descuento', tipoLinea: 'parte', cantidad: 1, precioUnitario: 5000 },
      ] });
    expect(operational.status).toBe(200);
    expect(operational.body.quotation.total).toBe(20000);
    expect(operational.body.quotation.items[0].descuentoValor).toBe(10);
  });

  it('rechaza descuentos excesivos y no deja un total inferior al monto abonado', async () => {
    const cookies = await loginAs('dev@unithor.local');
    const quotation = await Quotation.create({ codigo: 'COT-DISCOUNT-LIMIT', clientId, subtotal: 10000, total: 10000, pagado: getQuotationGrossTotal(7000) + 1, estadoPago: 'parcial' });
    await QuotationItem.create({ quotationId: quotation.id, descripcion: 'Servicio probado', cantidad: 1, precioUnitario: 10000, subtotal: 10000 });
    for (const data of [
      { descuentoTipo: 'fijo', descuentoValor: 10001 },
      { descuentoTipo: 'porcentaje', descuentoValor: 101 },
      { descuentoTipo: 'fijo', descuentoValor: 3000 },
    ]) {
      const response = await request(app).patch(`/api/quotations/${quotation.id}`)
        .set('Cookie', authCookie(cookies)).set('X-CSRF-Token', cookies.csrfToken).send(data);
      expect(response.status).toBe(400);
      expect(Number((await quotation.reload()).total)).toBe(10000);
    }
    await quotation.update({ pagado: getQuotationGrossTotal(10000), estadoPago: 'total' });
    const paidResponse = await request(app).patch(`/api/quotations/${quotation.id}`)
      .set('Cookie', authCookie(cookies)).set('X-CSRF-Token', cookies.csrfToken)
      .send({ descuentoTipo: 'porcentaje', descuentoValor: 10 });
    expect(paidResponse.status).toBe(400);
  });

  it('archiva automáticamente según la vigencia individual, no siempre a los cinco días', async () => {
    const cookies = await loginAs('dev@unithor.local');
    const createdAt = new Date(Date.now() - 6 * 86400000);
    const active = await Quotation.create({ codigo: 'COT-VALIDITY-10', clientId, validezDias: 10, createdAt });
    const expired = await Quotation.create({ codigo: 'COT-VALIDITY-3', clientId, validezDias: 3, createdAt });
    const response = await request(app).get('/api/quotations?archiveStatus=archived&search=COT-VALIDITY').set('Cookie', authCookie(cookies));
    expect(response.status).toBe(200);
    expect(response.body.items.map((item: { id: number }) => item.id)).toEqual([expired.id]);
    const visible = await request(app).get('/api/quotations?archiveStatus=active&search=COT-VALIDITY').set('Cookie', authCookie(cookies));
    expect(visible.body.items.map((item: { id: number }) => item.id)).toEqual([active.id]);
  });

  it('aplica soft delete a cotización sin pagos', async () => {
    const devCookies = await loginAs('dev@unithor.local');
    const quotation = await Quotation.create({
      codigo: `COT-${TEST_YEAR}-9002`,
      clientId,
      estadoPago: 'por_pagar',
      subtotal: 0,
      total: 0,
      pagado: 0,
    });

    const response = await request(app)
      .delete(`/api/quotations/${quotation.id}`)
      .set('Cookie', authCookie(devCookies))
      .set('X-CSRF-Token', devCookies.csrfToken);

    expect(response.status).toBe(204);

    const deleted = await Quotation.findByPk(quotation.id, { paranoid: false });
    expect(deleted?.deletedAt).not.toBeNull();
  });
  it('adjunta varias fotos a una COT, protege su lectura y conserva el acceso histórico', async () => {
    const devCookies = await loginAs('dev@unithor.local');
    const sellerCookies = await loginAs(`${TEST_EMAIL_PREFIX}vendedor@unithor.local`);
    const photo = await sharp({ create: { width: 2, height: 2, channels: 3, background: 'blue' } }).png().toBuffer();
    const secondPhoto = await sharp({ create: { width: 3, height: 3, channels: 3, background: 'red' } }).png().toBuffer();
    const payload = JSON.stringify({
      clientId, dpBodyTypeId: 'suv', dpSizeId: 'M', dpVehicleRef: 'XYZZ-55',
      items: [{ descripcion: 'Pulido', cantidad: 1, precioUnitario: 10000 }],
    });
    const submit = (images: Buffer[], csrf = true) => {
      const operation = request(app).post('/api/quotations').set('Cookie', authCookie(devCookies));
      if (csrf) operation.set('X-CSRF-Token', devCookies.csrfToken);
      operation.field('payload', payload);
      images.forEach((bytes, index) => operation.attach('foto', bytes, {
        filename: `pieza-${index + 1}.png`, contentType: 'image/png',
      }));
      return operation;
    };
    const count = await Quotation.count();
    const boundary = 'unithor-quotation-upload-test';
    const incompleteBody = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="payload"\r\n\r\n${payload}\r\n`),
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="foto"; filename="pieza.png"\r\nContent-Type: image/png\r\n\r\n`),
      photo,
    ]);
    const incomplete = await request(app)
      .post('/api/quotations')
      .set('Cookie', authCookie(devCookies))
      .set('X-CSRF-Token', devCookies.csrfToken)
      .set('Content-Type', `multipart/form-data; boundary=${boundary}`)
      .send(incompleteBody);
    expect(incomplete.status).toBe(400);
    expect(incomplete.body.error).toMatchObject({
      code: 'INCOMPLETE_QUOTATION_UPLOAD',
      message: expect.stringContaining('El borrador se conserva'),
    });
    expect((await submit([photo, secondPhoto], false)).status).toBe(403);
    const invalid = await submit([photo, Buffer.from('no es una imagen')]);
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.message).toContain('pieza-2.png');
    const tooMany = await submit(Array.from({ length: QUOTATION_MAX_PHOTOS + 1 }, () => photo));
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.error.message).toContain(String(QUOTATION_MAX_PHOTOS));
    expect(await Quotation.count()).toBe(count);

    const response = await submit([photo, secondPhoto]);
    expect(response.status).toBe(201);
    const { id, fotoUrl, fotoUrls } = response.body.quotation;
    expect(fotoUrl).toBe(`/api/quotations/${id}/foto`);
    expect(fotoUrls).toEqual([fotoUrl, `/api/quotations/${id}/fotos/2`]);
    expect(response.body.quotation).not.toHaveProperty('fotoStorageKey');
    expect(response.body.quotation).not.toHaveProperty('fotosAdicionalesStorageKeys');
    const quotation = await Quotation.findByPk(Number(id), { rejectOnEmpty: true });
    const keys = quotation.photoStorageKeys;
    try {
      for (const [index, url] of (fotoUrls as string[]).entries()) {
        const attachment = await request(app).get(url).set('Cookie', authCookie(devCookies));
        expect(attachment.status).toBe(200);
        expect(attachment.headers['content-type']).toBe('image/webp');
        expect(attachment.headers['cache-control']).toBe('private, no-store');
        expect(await sharp(attachment.body).metadata()).toMatchObject({ width: index + 2, format: 'webp' });
      }
      expect((await request(app).get(fotoUrl)).status).toBe(401);
      expect((await request(app).get(fotoUrls[1]).set('Cookie', authCookie(sellerCookies))).status).toBe(404);
      expect((await request(app).get(`/api/quotations/${id}/fotos/3`).set('Cookie', authCookie(devCookies))).status).toBe(404);

      await quotation.update({ fotosAdicionalesStorageKeys: null });
      const detail = await request(app).get(`/api/quotations/${id}`).set('Cookie', authCookie(devCookies));
      expect(detail.body.quotation.fotoUrls).toEqual([fotoUrl]);
      expect((await request(app).get(fotoUrl).set('Cookie', authCookie(devCookies))).status).toBe(200);
    } finally {
      await Promise.all(keys.map((key) => removeStoredFile(key, false)));
    }
  });

  it('separa la lista D&P de la general y recupera cotizaciones históricas del configurador', async () => {
    const cookies = await loginAs('dev@unithor.local');
    const marker = 'separacion-listado-dp';
    const create = (data: { origen?: 'dp'; dpVehicleRef?: string }) => request(app).post('/api/quotations')
      .set('Cookie', authCookie(cookies)).set('X-CSRF-Token', cookies.csrfToken)
      .send({ vehicleId, notas: marker, items: [{ descripcion: 'Pulido', cantidad: 1, precioUnitario: 10000 }], ...data });
    const dp = await create({ origen: 'dp', dpVehicleRef: 'ABCD-12' });
    const general = await create({});
    expect(dp.status).toBe(201);
    expect(general.status).toBe(201);
    const historical = await Quotation.create({
      codigo: `COT-${TEST_YEAR}-9981`, clientId, notas: marker, dpVehicleRef: 'SUV de referencia',
    });
    await classifyQuotationOrigins(sequelize.getQueryInterface());
    const list = (origen: string) => request(app)
      .get('/api/quotations').query({ origen, search: marker }).set('Cookie', authCookie(cookies));
    const dpList = await list('dp');
    const generalList = await list('general');
    expect(dpList.status).toBe(200);
    expect(generalList.status).toBe(200);
    expect(dpList.body.items.map((item: { id: number }) => item.id))
      .toEqual(expect.arrayContaining([Number(dp.body.quotation.id), historical.id]));
    expect(dpList.body.total).toBe(2);
    expect(generalList.body.items).toMatchObject([{ id: general.body.quotation.id, origen: 'general' }]);
  });
});
