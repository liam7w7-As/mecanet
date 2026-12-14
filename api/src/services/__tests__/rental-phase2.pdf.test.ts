import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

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
import type { RentalContractDetail, RentalQuotation, RentalReservation } from '@unithor/shared';

const db = vi.hoisted(() => ({ configuration: vi.fn(), vehicle: vi.fn(), booking: vi.fn(), contract: vi.fn(), actRecord: vi.fn(), act: vi.fn(), actSnapshot: vi.fn() }));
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
vi.mock('../rental-category-image.service.js', () => ({ readRentalQuotationReferenceImages: async () => Promise.all([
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
