import { withRentalTax } from '@unithor/shared';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { phase2Detail } from './rental-phase2.fixtures.js';
import { processCustomerEmailQueue } from '../customer-email-worker.service.js';
import { renderRentalReservationEmail } from '../rental-reservation-email.js';

const fake = vi.hoisted(() => ({
  send: vi.fn(), claim: vi.fn(), update: vi.fn(), booking: vi.fn(), images: vi.fn(), resources: vi.fn(),
}));
vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail: fake.send }) } }));
vi.mock('../../config/env.js', () => ({ env: {
  MAIL_ENABLED: true, MAIL_FROM_ADDRESS: 'test@example.invalid', MAIL_FROM_NAME: 'UNITHOR',
} }));
vi.mock('../../config/database.js', () => ({
  sequelize: { transaction: (callback: (tx: unknown) => unknown) => callback({ LOCK: { UPDATE: 'UPDATE' } }) },
}));
vi.mock('../../models/CustomerEmail.js', () => ({ CustomerEmail: { findOne: fake.claim, update: fake.update } }));
vi.mock('../../models/Rental.js', () => ({ RentalBooking: { findByPk: fake.booking }, RentalVehicleTariff: {} }));
vi.mock('../../models/RentalContract.js', () => ({ RentalContract: { findByPk: async () => null } }));
vi.mock('../../utils/logger.js', () => ({ logger: { warn: vi.fn() } }));
vi.mock('../customer-document-pdf.service.js', () => ({}));
vi.mock('../customer-email-queue.service.js', () => ({ setEmailQueueWakeup: vi.fn(), enqueueCustomerEmail: vi.fn() }));
vi.mock('../file-storage.service.js', () => ({ readStoredFile: vi.fn(), removeStoredFile: vi.fn(), storeFile: vi.fn() }));
vi.mock('../exports/export-renderer.service.js', () => ({ generateListExportExcel: vi.fn() }));
vi.mock('../workshop-personnel.service.js', () => ({ getCivilDayRange: vi.fn() }));
vi.mock('../rental-configuration.service.js', () => ({ getRentalConfiguration: vi.fn() }));
vi.mock('../rental-category-image.service.js', () => ({ readRentalReservationReferenceImages: fake.images }));
vi.mock('../rental-resource.service.js', () => ({ loadRentalResourceAttachments: fake.resources }));
vi.mock('../reports/report-branding.js', () => ({ getReportBranding: async () => ({
  companyName: 'UNITHOR', legalName: 'UNITHOR', rut: '', contact: '', address: '', logoPng: null,
}) }));

const booking = () => ({
  id: 15, createdAt: new Date('2026-12-01T12:00:00Z'),
  retiroAt: new Date('2026-12-28T13:00:00Z'), devolucionAt: new Date('2026-12-31T14:15:00Z'),
  detalle: withRentalTax(phase2Detail({
    vehiculo: 'Toyota Hilux 4x4', categoriaRentacarNombre: 'Camioneta doble cabina', total: 210000,
    lugarRetiro: 'Oficina A & B', lugarDevolucion: 'Aeropuerto', notas: 'Solo interno',
  })),
});
const job = () => ({
  id: 42, kind: 'rental_reservation', entityId: 15, category: 'document', attempts: 0,
  recipient: 'test@example.invalid', recipientName: 'Clara <QA>', createdAt: new Date(),
  payload: { rentalState: 'pendiente' }, update: vi.fn(),
});

beforeEach(() => {
  vi.resetAllMocks();
  fake.claim.mockResolvedValue(job());
  fake.booking.mockResolvedValue(booking());
  fake.images.mockResolvedValue([]);
  fake.resources.mockResolvedValue([]);
  fake.send.mockResolvedValue({ accepted: ['test@example.invalid'] });
});

describe('Correo inicial de Rent a Car con transporte simulado', () => {
  it('conserva el PDF y usa la misma imagen como JPEG inline, con IVA y sin patente en ambas versiones', async () => {
    const image = await sharp({ create: { width: 480, height: 120, channels: 3, background: '#224466' } }).jpeg().toBuffer();
    fake.images.mockResolvedValue([image]);
    expect(await processCustomerEmailQueue(1)).toBe(1);
    expect(fake.images).toHaveBeenCalledOnce();
    const [mail] = fake.send.mock.calls[0];
    expect(mail.subject).toBe('ACCIÓN REQUERIDA: Reserva no confirmada | RAC-26-15 | UNITHOR');
    for (const body of [mail.text, mail.html]) {
      for (const value of ['RESERVA NO CONFIRMADA', 'Pendiente de abono', 'RAC-26-15', 'Toyota Hilux 4x4',
        'Camioneta doble cabina', 'Duración del arriendo: 3 días', '28 dic. 2026', '10:00 h', '31 dic. 2026',
        '11:15 h', 'Aeropuerto', '$249.900', '$40.000 CLP', '$209.900', 'responda a este correo',
        'se apartará una vez que Finanzas confirme el depósito', 'Adjuntamos el PDF']) expect(body).toContain(value);
      expect(body).not.toMatch(/ABCD12|patente|Solo interno|\$30\.000/i);
    }
    expect(mail.text).toContain('Hola, Clara <QA>:');
    expect(mail.html).toContain('Clara &lt;QA&gt;');
    expect(mail.html).toContain('Oficina A &amp; B');
    expect(mail.html).toContain('alt="Imagen referencial de Camioneta doble cabina"');
    expect(mail.html).not.toMatch(/<QA>|src="(?:https?:|data:|\/api)/);
    const [pdf, photo] = mail.attachments;
    expect(pdf.contentType).toBe('application/pdf');
    expect((await PDFDocument.load(pdf.content)).getPageCount()).toBeGreaterThan(0);
    expect(photo).toMatchObject({ contentType: 'image/jpeg', contentDisposition: 'inline' });
    expect(await sharp(photo.content).metadata()).toMatchObject({ width: 240, height: 180 });
    expect(mail.html).toContain(`src="cid:${photo.cid}"`);
  });

  it.each([false, true])('conserva el PDF sin imagen ni CID roto en solicitudes antiguas (error de lectura %s)', async (error) => {
    fake.claim.mockResolvedValue({ ...job(), payload: { message: 'Depósito de $30.000' } });
    if (error) fake.images.mockRejectedValue(new Error('missing image'));
    expect(await processCustomerEmailQueue(1)).toBe(1);
    const [mail] = fake.send.mock.calls[0];
    expect(mail.attachments).toHaveLength(1);
    expect(mail.attachments[0].contentType).toBe('application/pdf');
    expect(mail.html).not.toMatch(/<img|cid:|\$30\.000/);
    expect(mail.text).toContain('$40.000 CLP');
  });

  it.each(['depositoInformadoAt', 'depositoConfirmadoAt', 'entregadoAt', 'devueltoAt', 'canceladoAt'])(
    'cancela la solicitud atrasada si ya existe %s', async (field) => {
      fake.booking.mockResolvedValue({ ...booking(), [field]: new Date() });
      expect(await processCustomerEmailQueue(1)).toBe(0);
      expect(fake.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'cancelled' }), expect.anything());
      expect(fake.send).not.toHaveBeenCalled();
    },
  );

  it.each(['confirmacion', 'entrega'])('mantiene el asunto, mensaje y adjuntos de %s', async (rentalStage) => {
    fake.booking.mockResolvedValue({ ...booking(), depositoConfirmadoAt: new Date() });
    fake.claim.mockResolvedValue({ ...job(), subject: 'Estado posterior', payload: {
      rentalState: 'activo', rentalStage, message: 'Documentos de la etapa',
    } });
    fake.resources.mockResolvedValue([{ filename: 'guia.pdf', content: Buffer.from('guia') }]);
    expect(await processCustomerEmailQueue(1)).toBe(1);
    const [mail] = fake.send.mock.calls[0];
    expect(mail.subject).toBe('Estado posterior');
    expect(mail.text).toContain('Documentos de la etapa');
    expect(mail.html).not.toMatch(/RESERVA NO CONFIRMADA|Abono requerido/);
    expect(mail.attachments[1].filename).toBe('guia.pdf');
  });

  it('escapa datos dinámicos, usa singular y evita saldos negativos en arriendos pequeños', () => {
    const { text, html } = renderRentalReservationEmail({
      ...booking(), code: 'RAC-27-9', name: 'Cliente', detalle: phase2Detail({
        dias: 1, total: 10000, categoriaRentacarNombre: null, tipoVehiculo: 'SUV', vehiculo: '<b>Auto</b>',
        lugarDevolucion: 'Lugar <script>',
      }),
    });
    expect(html).toContain('&lt;b&gt;Auto&lt;/b&gt;');
    expect(html).toContain('Lugar &lt;script&gt;');
    expect(text).toContain('Duración del arriendo: 1 día\n');
    expect(text).toContain('Saldo después del abono: $0');
    expect(text).toContain('SUV');
  });
});
