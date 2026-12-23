import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { withRentalTax } from '@unithor/shared';
import { PDFDocument, PDFPage } from 'pdf-lib';
import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { phase2ContractFields, phase2Detail, phase2Input } from './rental-phase2.fixtures.js';
import { buildRentalActPdf } from '../rental-act-pdf.service.js';
import { buildRentalContractPdf } from '../rental-contract-pdf.service.js';
import { buildRentalPdf } from '../rental-pdf.service.js';
import { buildRentalQuotationPdf, buildRentalQuotationsPdf } from '../rental-quotation-pdf.service.js';

import type { RentalBooking } from '../../models/Rental.js';
import type { RentalActPdfDetail, RentalActPdfSnapshot } from '../rental-pdf-snapshot.js';
import type { RentalBookingDetails, RentalContractDetail, RentalQuotation, RentalReservation } from '@unithor/shared';

const db = vi.hoisted(() => ({ configuration: vi.fn(), vehicle: vi.fn(), booking: vi.fn(), contract: vi.fn(), actRecord: vi.fn(), act: vi.fn(), actSnapshot: vi.fn(), images: vi.fn() }));
vi.mock('../reports/report-branding.js', () => ({ getReportBranding: async () => ({
  companyName: 'Unithor QA', legalName: 'Unithor QA', rut: '12345', contact: 'qa@example.com', address: 'Central', logoPng: null,
}) }));
vi.mock('../rental.service.js', () => ({ rentalCode: () => 'RAC-26-73', rentalState: () => 'pendiente' }));
vi.mock('../rental-configuration.service.js', () => ({ getRentalConfiguration: db.configuration }));
vi.mock('../../models/FleetVehicle.js', () => ({ FleetVehicle: { findByPk: db.vehicle } }));
vi.mock('../../models/Rental.js', () => ({ RentalBooking: { findByPk: db.booking } }));
vi.mock('../../models/RentalContract.js', () => ({ RentalContract: { findByPk: db.contract } }));
vi.mock('../../models/RentalAct.js', () => ({ RentalAct: { findOne: db.actRecord } }));
vi.mock('../rental-act.service.js', () => ({ getRentalAct: db.act, getRentalActSnapshot: db.actSnapshot, readRentalActPhoto: vi.fn() }));
vi.mock('../rental-category-image.service.js', () => ({ readRentalReservationReferenceImages: db.images, readRentalQuotationReferenceImages: async () => Promise.all([
  sharp({ create: { width: 480, height: 160, channels: 3, background: '#1e3b6c' } }).jpeg().toBuffer(),
  sharp({ create: { width: 160, height: 480, channels: 3, background: '#b3e4d8' } }).jpeg().toBuffer(),
]) }));

const drawText = vi.spyOn(PDFPage.prototype, 'drawText');
let booking: RentalBooking;
let reservation: RentalReservation;
let quote: RentalQuotation;
let contract: RentalContractDetail;
let act: RentalActPdfDetail;
const kinds = ['reserva', 'contrato', 'cotizacion', 'listado', 'acta'] as const;
type Kind = typeof kinds[number];

beforeEach(() => {
  vi.clearAllMocks();
  const detalle = phase2Detail();
  const retiroAt = new Date('2027-01-10T12:00:00Z'); const devolucionAt = new Date('2027-01-13T12:00:00Z');
  booking = { id: 73, detalle, patente: detalle.patente, createdAt: new Date('2026-12-08T12:00:00Z'), retiroAt, devolucionAt } as RentalBooking;
  reservation = {
    id: 73, codigo: 'RAC-26-73', fleetVehicleId: 7, detalle, estado: 'pendiente',
    retiroAt: retiroAt.toISOString(), devolucionAt: devolucionAt.toISOString(),
    entregadoAt: null, devueltoAt: null, cierreDevolucion: null, deposito: null, depositoConfirmadoAt: null,
    depositoRechazado: null, createdAt: booking.createdAt.toISOString(),
  };
  quote = {
    id: 31, codigo: 'COT-RAC-26-31', revision: 1, estado: 'cotizada', fleetVehicleId: 7, clientId: null,
    input: phase2Input({ retiroAt: retiroAt.toISOString(), devolucionAt: devolucionAt.toISOString() }), detalle,
    reservationId: null, reservationCodigo: null, createdAt: booking.createdAt.toISOString(), updatedAt: booking.createdAt.toISOString(),
  };
  contract = { reserva: reservation, campos: phase2ContractFields(), revision: 1, updatedAt: null, documentos: [], maxFileSizeMb: 8 };
  const snapshot: RentalActPdfSnapshot = {
    codigo: reservation.codigo, patente: detalle.patente, vehiculo: detalle.vehiculo, cliente: detalle.nombre,
    rut: detalle.rut, email: detalle.email, telefono: detalle.telefono,
    retiroAt: reservation.retiroAt, devolucionAt: reservation.devolucionAt,
    precioDiario: detalle.precioDiario, total: detalle.total, recargo: 0, totalFinal: detalle.total,
    detalle: structuredClone(detalle),
  };
  act = {
    reservationId: 73, stage: 'entrega', revision: 1, estado: 'confirmada',
    campos: { fecha: reservation.retiroAt, kilometraje: 1000, combustible: 'Lleno', estadoGeneral: 'Sin daños', observaciones: '', entregadoPor: 'Operador', recibidoPor: 'Cliente', extras: [] },
    expectedPhotoSlots: [], fotos: [], snapshot, confirmedAt: reservation.retiroAt, confirmedBy: 5, maxPhotos: 9, maxFileSizeMb: 8,
  };
  db.booking.mockResolvedValue(booking); db.act.mockResolvedValue(act); db.actSnapshot.mockResolvedValue(snapshot);
  db.contract.mockResolvedValue(null); db.actRecord.mockResolvedValue(null);
  db.configuration.mockRejectedValue(new Error('Historical PDF must not load configuration'));
  db.vehicle.mockRejectedValue(new Error('Historical PDF must not load current Fleet'));
  db.images.mockResolvedValue([]);
});

const render = async (kind: Kind) => {
  switch (kind) {
    case 'reserva': return buildRentalPdf(booking);
    case 'contrato': return buildRentalContractPdf(contract);
    case 'cotizacion': return buildRentalQuotationPdf(quote);
    case 'listado': return buildRentalQuotationsPdf([quote], { page: 1 });
    case 'acta': return buildRentalActPdf(73, 'entrega');
  }
};
const text = () => drawText.mock.calls.map(([value]) => value).join(' ').replace(/\s+/g, ' ');
const preview = async (name: string, content: Buffer) => {
  const directory = process.env.RENTAL_PHASE2_PDF_PREVIEW_DIR;
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, `${name}.pdf`), content);
};

describe('Rental PDFs use saved category and coverage snapshots', () => {
  it('includes horizontal and vertical reference images without cropping, while keeping prices and plate privacy', async () => {
    quote.detalle.imagenesReferenciales = ['horizontal', 'vertical'].map((id) => ({ id, categoryId: 'sedan', nombre: id, url: `/api/rent-a-car/category-images/${id}/file` }));
    const drawImage = vi.spyOn(PDFPage.prototype, 'drawImage');
    const result = await render('cotizacion');
    expect(text()).toContain('IMÁGENES REFERENCIALES');
    expect(text()).toContain('TOTAL CON IVA');
    expect(text()).not.toContain(quote.detalle.patente);
    const images = drawImage.mock.calls.map(([image, options]) => ({ image, options })).filter(({ image }) => image.width === 480 || image.height === 480);
    expect(images).toHaveLength(2);
    for (const { image, options } of images) {
      expect(options!.width! / options!.height!).toBeCloseTo(image.width / image.height);
      expect(options!.y!).toBeGreaterThan(62);
    }
    await preview('reference-images-cotizacion', result.content);
    drawImage.mockRestore();
  });

  it.each(kinds)('%s renders saved names, amount, charge mode, coverage and deductible exactly once', async (kind) => {
    const result = await render(kind);
    expect(result.content.subarray(0, 5).toString()).toBe('%PDF-');
    expect((await PDFDocument.load(result.content)).getPageCount()).toBeGreaterThan(0);
    expect(text()).toContain('SEDAN guardado');
    expect(text()).toContain('Daños y robo según póliza guardada.');
    expect(text()).toContain('Diario'); expect(text()).toContain('$9.000'); expect(text()).toContain('10 UF');
    expect(text().match(/Cobertura completa guardada/g)).toHaveLength(1);
    expect(db.configuration).not.toHaveBeenCalled(); expect(db.vehicle).not.toHaveBeenCalled();
    await preview(`insured-${kind}`, result.content);
  });

  it.each(kinds)('%s prints included insurance even when its saved total is zero', async (kind) => {
    booking.detalle.seguro = { ...booking.detalle.seguro!, nombre: 'Seguro incluido guardado', cobro: 'unico', total: 0, incluido: true };
    booking.detalle.cargos.seguro = 0;
    booking.detalle.total = booking.detalle.precioDiario * booking.detalle.dias;
    act.snapshot!.total = booking.detalle.total; act.snapshot!.totalFinal = booking.detalle.total;
    act.snapshot!.detalle = structuredClone(booking.detalle);
    const result = await render(kind);
    expect(text()).toContain('Seguro incluido guardado'); expect(text()).toContain('$0 (incluido en la tarifa)');
    expect(text()).toContain('Único por arriendo');
    expect(text().match(/Seguro incluido guardado/g)).toHaveLength(1);
    await preview(`included-${kind}`, result.content);
  });

  it.each(['reserva', 'contrato', 'cotizacion'] as const)('%s keeps legacy insurance amounts when no snapshot exists', async (kind) => {
    delete booking.detalle.seguro; delete booking.detalle.categoriaRentacar; delete booking.detalle.categoriaRentacarNombre;
    await render(kind);
    expect(text()).toContain('Sin categoría'); expect(text()).toContain('$9.000');
    expect(text()).not.toContain('Cobertura:');
  });

  it.each(['reserva', 'contrato', 'cotizacion', 'acta'] as const)('%s wraps long saved coverage and deductible without dropping their final words', async (kind) => {
    booking.detalle.seguro!.descripcion = `${'Cobertura verificada de daños, robo y responsabilidad civil. '.repeat(8)}FIN COBERTURA`;
    booking.detalle.seguro!.deducible = `${'Condición guardada del deducible. '.repeat(5)}FIN DEDUCIBLE`;
    act.snapshot!.detalle = structuredClone(booking.detalle);
    const result = await render(kind);
    expect(text()).toContain('FIN COBERTURA'); expect(text()).toContain('FIN DEDUCIBLE');
    expect(db.configuration).not.toHaveBeenCalled();
    await preview(`long-${kind}`, result.content);
  });

  it('prints the quotation without its plate and totals the net amount plus IVA', async () => {
    booking.detalle.total = 129000;
    await render('cotizacion');
    expect(text()).not.toContain(booking.detalle.patente);
    expect(text()).toContain('TOTAL CON IVA');
    expect(text()).toContain('$24.510');
    expect(text()).toContain('$153.510');
  });

  it('lists the quotation gross total consistently with its individual PDF without changing stored net amounts', async () => {
    const before = structuredClone(quote.detalle);
    await render('listado');
    expect(text()).toContain('$153.510'); expect(text()).not.toContain('$129.000');
    expect(quote.detalle).toEqual(before);
  });

  it('matches the quotation price table, shows days instead of blocks and preserves the base net without the plate', async () => {
    booking.detalle = { ...booking.detalle, precioDiario: 85000, dias: 3, total: 264000 };
    const before = structuredClone(booking.detalle);
    const result = await render('reserva');
    expect(text()).toContain('N.º Concepto Días Precio por día Subtotal 1 Arriendo del vehículo 3 $85.000 $255.000');
    expect(text()).not.toMatch(/bloques|Tarifa cada 24 h/);
    expect(text()).not.toContain(booking.detalle.patente);
    expect(text()).toContain('Neto $264.000 IVA $50.160 TOTAL CON IVA $314.160');
    expect(text().match(/Cobertura completa guardada/g)).toHaveLength(1);
    expect(text()).toContain('CONFIRMACIÓN DE LA RESERVA');
    expect(text()).toContain('Para reservar, realice un depósito de $40.000. Saldo después del abono: $274.160.');
    expect(text()).toContain('El vehículo se apartará cuando Finanzas confirme el depósito.');
    expect(booking.detalle).toEqual(before);
    await preview('reserva-precios-85000', result.content);
  });

  it('does not request another deposit while Finance reviews the reported amount', async () => {
    booking.depositoInformadoAt = new Date();
    booking.deposito = { monto: 30000, banco: 'Banco', referencia: 'REF' };
    await render('reserva');
    expect(text()).toContain('Finanzas está revisando el abono informado.');
    expect(text()).not.toContain('realice un depósito');
    expect(booking.deposito.monto).toBe(30000);
  });

  it('renders reservation reference images from its snapshot without cropping or exposing the plate', async () => {
    booking.detalle.imagenesReferenciales = ['horizontal', 'vertical'].map((id) => ({ id, categoryId: 'sedan', nombre: id, url: `/api/rent-a-car/category-images/${id}/file` }));
    db.images.mockResolvedValue(await Promise.all([
      sharp({ create: { width: 480, height: 160, channels: 3, background: '#1e3b6c' } }).jpeg().toBuffer(),
      sharp({ create: { width: 160, height: 480, channels: 3, background: '#b3e4d8' } }).jpeg().toBuffer(),
    ]));
    const drawImage = vi.spyOn(PDFPage.prototype, 'drawImage');
    const result = await render('reserva');
    const images = drawImage.mock.calls.map(([image, options]) => ({ image, options })).filter(({ image }) => image.width === 480 || image.height === 480);
    expect(images).toHaveLength(2);
    for (const { image, options } of images) {
      expect(options!.width! / options!.height!).toBeCloseTo(image.width / image.height);
      expect(options!.y!).toBeGreaterThan(62);
    }
    expect(db.images).toHaveBeenCalledWith(booking.detalle);
    expect(text()).toContain('IMÁGENES REFERENCIALES');
    expect(text()).toContain(booking.detalle.vehiculo);
    expect(text()).not.toContain(booking.detalle.patente);
    expect(db.configuration).not.toHaveBeenCalled(); expect(db.vehicle).not.toHaveBeenCalled();
    await preview('reference-images-reserva', result.content);
    drawImage.mockRestore();
  });

  it('renders the requested 85000 screenshot example with delivery, baby seat, IVA and reference images', async () => {
    booking.detalle = { ...booking.detalle, precioDiario: 85000, dias: 3, total: 330000, seguro: undefined,
      cargos: { entrega: 30000 }, cargoNombres: { entrega: 'Entrega' }, cargosDetalle: [],
      adicionales: [{ conceptoId: 'silla', nombre: 'Silla de bebé', categoria: 'extra', cobro: 'diario', cantidad: 1, precioUnitario: 15000, total: 45000 }],
      imagenesReferenciales: [{ id: 'horizontal', categoryId: 'sedan', nombre: 'Imagen referencial', url: '/saved-image' }],
    };
    db.images.mockResolvedValue([await sharp({ create: { width: 480, height: 160, channels: 3, background: '#1e3b6c' } }).jpeg().toBuffer()]);
    const result = await render('reserva');
    expect(text()).toContain('1 Arriendo del vehículo 3 $85.000 $255.000 2 Entrega - - $30.000 3 Silla de bebé 3 $15.000 $45.000');
    expect(text()).toContain('Neto $330.000 IVA $62.700 TOTAL CON IVA $392.700');
    expect(text()).toContain('Para reservar, realice un depósito de $40.000. Saldo después del abono: $352.700.');
    expect(text()).toContain('El vehículo se apartará cuando Finanzas confirme el depósito.');
    expect(text()).toContain('IMÁGENES REFERENCIALES');
    await preview('reserva-85000-entrega-silla-imagen', result.content);
    quote.detalle = structuredClone(booking.detalle);
    const quoted = await render('cotizacion');
    await preview('cotizacion-85000-entrega-silla-imagen', quoted.content);
  });

  it('uses the same saved weekly/UF rows as the quotation without recomputing prices', async () => {
    booking.detalle = { ...booking.detalle, dias: 39, precioDiario: 85000, cargos: {}, seguro: undefined,
      renta: { meses: 1, semanas: 1, dias: 2, precioDiario: 85000, precioSemanal: 400000, precioMensualUF: 10,
        uf: { fecha: '2026-12-08', valor: 40000 }, subtotal: 970000 },
      uf: { fecha: '2026-12-08', valor: 40000 }, total: 970000 };
    const before = structuredClone(booking.detalle);
    const result = await render('reserva');
    expect(text()).toContain('Arriendo del vehículo · 1 mes');
    expect(text()).toContain('10 UF + 1 semana 37 - $800.000');
    expect(text()).toContain('Arriendo del vehículo · días adicionales 2 $85.000 $170.000');
    expect(text()).toContain('UF aplicada (2026-12-08): $40.000.');
    expect(text()).toContain('TOTAL CON IVA $1.154.300');
    expect(booking.detalle).toEqual(before);
    await preview('reserva-semanas-uf', result.content);
  });

  it('keeps the return closure, surcharge, exemption and notes in the reservation PDF', async () => {
    booking.devueltoAt = new Date('2027-01-13T14:00:00Z');
    booking.cierreDevolucion = { tarifaDiaria: 30000, atrasoMs: 2 * 3600000, horasCobradas: 12, recargo: 15000,
      registradoAt: booking.devueltoAt.toISOString(), registradoPor: 9, notas: 'Recibido sin daños',
      exoneracion: { monto: 5000, motivo: 'Cortesía', autorizadoPor: 9, autorizadoAt: booking.devueltoAt.toISOString() } };
    const result = await buildRentalPdf(booking, 'devuelto');
    expect(text()).toContain('CIERRE DE DEVOLUCIÓN'); expect(text()).toContain('Horas de recargo 12');
    expect(text()).toContain('Recargo por atraso $15.000'); expect(text()).toContain('Exoneración (Adm.) $5.000');
    expect(text()).toContain('Neto final $139.000 IVA $26.410 TOTAL FINAL $165.410');
    expect(text()).toContain('Recibido sin daños');
    await preview('reserva-devuelta', result.content);
  });

  it.each([
    { label: 'signed legacy normal', signed: true, tipo: 'normal', marked: false, taxed: false },
    { label: 'unsigned legacy normal', signed: false, tipo: 'normal', marked: false, taxed: true },
    { label: 'signed fiscal normal', signed: true, tipo: 'normal', marked: true, taxed: true },
    { label: 'unsigned fiscal normal', signed: false, tipo: 'normal', marked: true, taxed: true },
    { label: 'signed convenio', signed: true, tipo: 'convenio', marked: false, taxed: false },
    { label: 'unsigned convenio', signed: false, tipo: 'convenio', marked: false, taxed: false },
    { label: 'convenio with fiscal metadata', signed: true, tipo: 'convenio', marked: true, taxed: false },
  ])('preserves the same fiscal policy for reservation and return totals: $label', async ({ signed, tipo, marked, taxed }) => {
    db.contract.mockResolvedValue({ signedAt: signed ? new Date('2026-12-08T12:00:00Z') : null, tipo });
    if (marked) booking.detalle = withRentalTax(booking.detalle);
    booking.devueltoAt = new Date('2027-01-13T14:00:00Z');
    booking.cierreDevolucion = { tarifaDiaria: 30000, atrasoMs: 2 * 3600000, horasCobradas: 12, recargo: 15000,
      registradoAt: booking.devueltoAt.toISOString(), registradoPor: 9, notas: 'Recibido sin daños',
      exoneracion: { monto: 5000, motivo: 'Cortesía', autorizadoPor: 9, autorizadoAt: booking.devueltoAt.toISOString() } };
    const snapshot = structuredClone(booking.detalle);
    await buildRentalPdf(booking, 'devuelto');
    if (taxed) {
      expect(text()).toContain('Neto $129.000 IVA $24.510 TOTAL CON IVA $153.510');
      expect(text()).toContain('Neto final $139.000 IVA $26.410 TOTAL FINAL $165.410');
    } else {
      expect(text()).toContain('TOTAL DEL ARRIENDO $129.000');
      expect(text()).toContain('TOTAL FINAL $139.000');
      expect(text()).not.toMatch(/IVA|Neto|NETOS/);
    }
    expect(booking.detalle).toEqual(snapshot);
    expect(db.contract).toHaveBeenCalledOnce();
    expect(db.contract).toHaveBeenCalledWith(73, { attributes: ['signedAt', 'tipo'] });
    expect(db.configuration).not.toHaveBeenCalled(); expect(db.vehicle).not.toHaveBeenCalled();
  });

  it('numbers each charge once, separates daily prices and aligns net, tax and total with subtotals', async () => {
    quote.detalle = {
      ...quote.detalle, dias: 4, precioDiario: 95000, total: 562000, seguro: undefined,
      horarioRetiro: 'fueraHorario', horarioDevolucion: 'fueraHorario',
      cargos: { entrega: 12000, devolucion: 18000 }, cargoNombres: {}, cargosDetalle: [],
      adicionales: [
        { conceptoId: 'silla', nombre: 'Silla de bebé', categoria: 'extra', cobro: 'diario', cantidad: 1, precioUnitario: 15000, total: 60000 },
        { conceptoId: 'caja', nombre: 'Caja invierno', categoria: 'extra', cobro: 'diario', cantidad: 2, precioUnitario: 11500, total: 92000 },
      ],
    };
    const result = await render('cotizacion');
    expect(text()).toContain('N.º Concepto Días Precio por día Subtotal 1 Arriendo del vehículo 4 $95.000 $380.000');
    expect(text()).not.toContain('Tarifa cada 24 h');
    expect(text()).not.toContain(`N° ARRIENDO: ${quote.codigo}`);
    expect(text()).toMatch(/2 Entrega.*fuera de horario - - \$12\.000 3 Devolución.*fuera de horario - - \$18\.000/);
    expect(text()).toContain('4 Silla de bebé 4 $15.000 $60.000 5 Caja invierno (2 unidades) 4 $23.000 $92.000');
    const rightEdges = ['$380.000', '$562.000', '$106.780', '$668.780'].map((amount) => {
      const [, options] = drawText.mock.calls.find(([value]) => value === amount)!;
      return options!.x! + options!.font!.widthOfTextAtSize(amount, options!.size!);
    });
    for (const edge of rightEdges) expect(edge).toBeCloseTo(rightEdges[0]);
    await preview('cotizacion-precios', result.content);
  });

  it('uses the saved booking when previewing an unconfirmed act and never reads current configuration', async () => {
    act.snapshot = null; act.estado = 'pendiente';
    const result = await render('acta');
    expect(db.actSnapshot).toHaveBeenCalledWith(booking);
    expect(text()).toContain('SEDAN guardado'); expect(text()).toContain('Daños y robo según póliza guardada.');
    expect(result.content.length).toBeLessThan(2 * 1024 * 1024);
  });
});

describe('Rental PDF discount snapshots', () => {
  const money = (value: number) => new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP' }).format(value);
  const setDetail = (patch: Partial<RentalBookingDetails> = {}) => {
    booking.detalle = withRentalTax(phase2Detail({
      precioDiario: 85000, dias: 3, seguro: undefined,
      cargos: { entrega: 30000 }, cargoNombres: { entrega: 'Entrega' }, cargosDetalle: [],
      adicionales: [{ conceptoId: 'silla', nombre: 'Silla de bebé', categoria: 'extra', cobro: 'diario', cantidad: 1, precioUnitario: 15000, total: 45000 }],
      total: 330000, ...patch,
    }));
    reservation.detalle = booking.detalle;
    quote.detalle = booking.detalle;
  };

  for (const kind of ['reserva', 'cotizacion', 'contrato'] as const) {
    it.each([
      { tipo: 'porcentaje', valor: 10, monto: 25500, net: 304500, iva: 57855, gross: 362355 },
      { tipo: 'porcentaje', valor: 12.5, monto: 31875, net: 298125, iva: 56644, gross: 354769 },
      { tipo: 'monto', valor: 80000, monto: 80000, net: 250000, iva: 47500, gross: 297500 },
      { tipo: 'porcentaje', valor: 100, monto: 255000, net: 75000, iva: 14250, gross: 89250 },
      // The recorded applied amount is authoritative, including historical caps/rounding.
      { tipo: 'monto', valor: 999999, monto: 255000, net: 75000, iva: 14250, gross: 89250 },
    ] as const)(`${kind} shows the applied $tipo discount once and taxes the saved net total ($valor)`, async ({ tipo, valor, monto, net, iva, gross }) => {
      setDetail({ descuento: { tipo, valor, monto }, total: net });
      const before = structuredClone(booking.detalle);
      const result = await render(kind);
      const label = `Descuento de arriendo${tipo === 'porcentaje' ? ` (${valor.toLocaleString('es-CL')}%)` : ''}`;
      expect(text().match(/Descuento de arriendo/g)).toHaveLength(1);
      expect(text()).toContain(`${label} ${kind === 'contrato' ? '' : '- - '}${money(-monto)}`);
      expect(text()).toContain('Arriendo del vehículo'); expect(text()).toContain('$255.000');
      expect(text()).toContain('Entrega'); expect(text()).toContain('$30.000');
      expect(text()).toContain('Silla de bebé'); expect(text()).toContain('$45.000');
      if (kind !== 'contrato') {
        expect(text()).toContain('1 Arriendo del vehículo 3 $85.000 $255.000 2 Entrega - - $30.000 3 Silla de bebé 3 $15.000 $45.000');
      }
      expect(text()).toContain(`Neto ${money(net)} IVA ${money(iva)} ${kind === 'contrato' ? 'TOTAL DEL ARRIENDO' : 'TOTAL CON IVA'} ${money(gross)}`);
      expect(booking.detalle).toEqual(before);
      expect(db.configuration).not.toHaveBeenCalled(); expect(db.vehicle).not.toHaveBeenCalled();
      await preview(`discount-${tipo}-${valor}-${kind}`, result.content);
    });

    it.each([
      undefined,
      { tipo: 'porcentaje', valor: 10, monto: 0 },
      { tipo: 'monto', valor: 0, monto: 0 },
      { tipo: 'monto', valor: 100, monto: -100 },
    ] as const)(`${kind} omits discounts whose applied amount is not positive (%j)`, async (descuento) => {
      setDetail({ descuento });
      await render(kind);
      expect(text()).not.toContain('Descuento');
      expect(text()).toContain('Neto $330.000 IVA $62.700');
      expect(text()).toContain('$392.700');
    });
  }

  it.each(['reserva', 'cotizacion'] as const)('%s keeps monthly/weekly/daily rent and extra snapshots intact with a discount', async (kind) => {
    const renta = { meses: 1, semanas: 1, dias: 2, precioDiario: 85000, precioSemanal: 400000, precioMensualUF: 10,
      uf: { fecha: '2026-12-08', valor: 40000 }, subtotal: 970000 };
    setDetail({ dias: 39, renta, uf: renta.uf, descuento: { tipo: 'porcentaje', valor: 10, monto: 97000 }, total: 1223000,
      adicionales: [{ conceptoId: 'equipo', nombre: 'Equipo guardado', categoria: 'extra', cobro: 'diario', cantidad: 2,
        precioUnitario: 5000, total: 320000,
        renta: { meses: 1, semanas: 1, dias: 2, precioDiario: 5000, precioSemanal: 50000, precioMensualUF: 2.5,
          uf: renta.uf, subtotal: 160000 } }],
    });
    const before = structuredClone(booking.detalle);
    const result = await render(kind);
    expect(text()).toContain('Arriendo del vehículo · 1 mes');
    expect(text()).toContain('10 UF + 1 semana 37 - $800.000');
    expect(text()).toContain('Arriendo del vehículo · días adicionales 2 $85.000 $170.000');
    expect(text()).toContain('Equipo guardado (2 unidades) · 1 mes');
    expect(text()).toContain('2,5 UF + 1 semana 37 - $300.000');
    expect(text()).toContain('Equipo guardado (2 unidades) · días adicionales 2 $10.000 $20.000');
    expect(text()).toContain(`Descuento de arriendo (10%) - - ${money(-97000)}`);
    expect(text()).toContain('Neto $1.223.000 IVA $232.370 TOTAL CON IVA $1.455.370');
    expect(booking.detalle).toEqual(before);
    await preview(`discount-saved-blocks-${kind}`, result.content);
  });

  it.each(['reserva', 'cotizacion'] as const)('%s preserves reference images and daily fee amounts with a discount', async (kind) => {
    setDetail({ descuento: { tipo: 'porcentaje', valor: 10, monto: 25500 }, total: 313500,
      cargos: { entrega: 30000, seguro: 9000 }, seguro: phase2Detail().seguro,
      imagenesReferenciales: [{ id: 'horizontal', categoryId: 'sedan', nombre: 'Imagen guardada', url: '/saved-image' }],
    });
    db.images.mockResolvedValue([await sharp({ create: { width: 480, height: 160, channels: 3, background: '#1e3b6c' } }).jpeg().toBuffer()]);
    const drawImage = vi.spyOn(PDFPage.prototype, 'drawImage');
    try {
      const result = await render(kind);
      expect(text()).toContain('Cobertura completa guardada 3 $3.000 $9.000');
      expect(text()).toContain(`Descuento de arriendo (10%) - - ${money(-25500)}`);
      expect(text()).toContain('Neto $313.500 IVA $59.565 TOTAL CON IVA $373.065');
      expect(text()).toContain('IMÁGENES REFERENCIALES');
      const images = drawImage.mock.calls.filter(([image]) => image.width === 480 || image.height === 480);
      expect(images).toHaveLength(kind === 'reserva' ? 1 : 2);
      for (const [image, options] of images) {
        expect(options!.width! / options!.height!).toBeCloseTo(image.width / image.height);
        expect(options!.y!).toBeGreaterThan(62);
      }
      await preview(`discount-images-${kind}`, result.content);
    } finally { drawImage.mockRestore(); }
  });

  it('exports the quotation discounted net plus IVA without subtracting its discount again', async () => {
    setDetail({ descuento: { tipo: 'porcentaje', valor: 10, monto: 25500 }, total: 304500 });
    const before = structuredClone(quote.detalle);
    await render('listado');
    expect(text()).toContain('$362.355');
    expect(text()).not.toContain('$332.010');
    expect(quote.detalle).toEqual(before);
  });

  it('keeps the full saved monthly/weekly rent beside the contract discount and net totals', async () => {
    setDetail({ dias: 39, renta: { meses: 1, semanas: 1, dias: 2, precioDiario: 85000,
      precioSemanal: 400000, precioMensualUF: 10, uf: { fecha: '2026-12-08', valor: 40000 }, subtotal: 970000 },
      descuento: { tipo: 'porcentaje', valor: 10, monto: 97000 }, total: 948000 });
    const before = structuredClone(booking.detalle);
    const result = await render('contrato');
    expect(text()).toContain('1 mes'); expect(text()).toContain('10 UF + 1 semana + 2 días $970.000');
    expect(text()).toContain(`Descuento de arriendo (10%) ${money(-97000)}`);
    expect(text()).toContain('Neto $948.000 IVA $180.120 TOTAL DEL ARRIENDO $1.128.120');
    expect(booking.detalle).toEqual(before);
    await preview('discount-saved-blocks-contrato', result.content);
  });

  it('keeps the agreed monthly billing amount when a convenio has a saved discount', async () => {
    setDetail({ descuento: { tipo: 'porcentaje', valor: 10, monto: 25500 }, total: 304500 });
    contract.tipo = 'convenio'; contract.campos.tarifaMensual = 304500;
    await render('contrato');
    expect(text()).toContain('Mensualidad pactada $304.500');
    expect(text()).toContain(`Descuento de arriendo (10%) ${money(-25500)} MENSUALIDAD $304.500`);
    expect(text()).not.toMatch(/IVA|Neto/);
  });

  it('preserves recorded discounted amounts for a signed legacy reservation without adding IVA', async () => {
    setDetail({ descuento: { tipo: 'monto', valor: 80000, monto: 80000 }, total: 250000 });
    delete booking.detalle.impuestos;
    db.contract.mockResolvedValue({ signedAt: new Date('2026-12-08T12:00:00Z'), tipo: 'normal' });
    await render('reserva');
    expect(text()).toContain(`Descuento de arriendo - - ${money(-80000)}`);
    expect(text()).toContain('TOTAL DEL ARRIENDO $250.000');
    expect(text()).not.toMatch(/IVA|Neto|NETOS/);
  });

  it('uses the discounted net once before applying return surcharges, exemptions and IVA', async () => {
    setDetail({ descuento: { tipo: 'porcentaje', valor: 10, monto: 25500 }, total: 304500 });
    booking.devueltoAt = new Date('2027-01-13T14:00:00Z');
    booking.cierreDevolucion = { tarifaDiaria: 85000, atrasoMs: 2 * 3600000, horasCobradas: 12, recargo: 15000,
      registradoAt: booking.devueltoAt.toISOString(), registradoPor: 9, notas: '',
      exoneracion: { monto: 5000, motivo: 'Cortesía', autorizadoPor: 9, autorizadoAt: booking.devueltoAt.toISOString() } };
    await buildRentalPdf(booking, 'devuelto');
    expect(text()).toContain('Neto $304.500 IVA $57.855 TOTAL CON IVA $362.355');
    expect(text()).toContain('Neto final $314.500 IVA $59.755 TOTAL FINAL $374.255');
    expect(text().match(/Descuento de arriendo/g)).toHaveLength(1);
  });
});
