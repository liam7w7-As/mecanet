import { formatRentalUfAmount, RENTAL_ACT_EXTRA_STATE_LABELS, RENTAL_ACT_INVENTORY_LABELS } from '@unithor/shared';
import sharp from 'sharp';

import { getRentalAct, getRentalActSnapshot, readRentalActPhoto } from './rental-act.service.js';
import {
  RentalPdfDocument, rentalPdfClean as clean, rentalPdfContentWidth as contentWidth,
  rentalPdfDateTime, rentalPdfFileName, rentalPdfLine as line, rentalPdfMargin as margin,
  rentalPdfMuted as muted,
} from './rental-pdf-document.js';
import { getRentalActPdfSignature } from './rental-pdf-signature.js';
import { rentalActPdfCoverage, rentalCategoryPdfLabel, rentalInsurancePdfDetails } from './rental-pdf-snapshot.js';
import { getReportBranding } from './reports/report-branding.js';
import { ApiError } from '../utils/ApiError.js';

import type { RentalActPdfDetail, RentalActPdfSnapshot } from './rental-pdf-snapshot.js';
import type { RentalActDetail, RentalActStage } from '@unithor/shared';

export const MAX_RENTAL_ACT_PDF_BYTES = 2 * 1024 * 1024;
const MAX_THUMBNAIL_BYTES = 90 * 1024;
const money = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP' });

/** Full-resolution stored originals are only read; PDF copies have their own strict budget. */
const thumbnail = async (bytes: Buffer): Promise<Buffer> => {
  for (const edge of [650, 520, 400, 300]) {
    for (const quality of [70, 55, 40]) {
      const result = await sharp(bytes, { limitInputPixels: 36_000_000 }).rotate()
        .resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#ffffff' }).jpeg({ quality, mozjpeg: true }).toBuffer();
      if (result.length <= MAX_THUMBNAIL_BYTES) return result;
    }
  }
  throw ApiError.unprocessable('No se pudo comprimir una foto para el PDF del acta.');
};

class ActDocument extends RentalPdfDocument {
  async photos(act: RentalActDetail): Promise<void> {
    if (!act.fotos.length) return;
    this.newPage();
    this.section('Registro fotográfico del vehículo');
    const columns = act.fotos.length <= 4 ? 2 : 3;
    const gap = 12;
    const cellWidth = (contentWidth - gap * (columns - 1)) / columns;
    const cellHeight = columns === 2 ? 238 : 182;
    for (let start = 0; start < act.fotos.length; start += columns) {
      this.ensure(cellHeight + 10);
      const rowTop = this.y;
      for (let column = 0; column < columns && start + column < act.fotos.length; column++) {
        const photo = act.fotos[start + column];
        const original = await readRentalActPhoto(act.reservationId, act.stage, photo.slot);
        const image = await this.pdf.embedJpg(await thumbnail(original.bytes));
        const x = margin + column * (cellWidth + gap);
        const boxTop = rowTop - 17;
        const boxHeight = cellHeight - 27;
        this.page.drawText(`Foto ${photo.slot}`, { x, y: rowTop - 4, font: this.bold, size: 9, color: muted });
        this.page.drawRectangle({ x, y: boxTop - boxHeight, width: cellWidth, height: boxHeight, borderColor: line, borderWidth: 0.6 });
        const scale = Math.min((cellWidth - 10) / image.width, (boxHeight - 10) / image.height);
        this.page.drawImage(image, {
          x: x + (cellWidth - image.width * scale) / 2,
          y: boxTop - boxHeight + (boxHeight - image.height * scale) / 2,
          width: image.width * scale, height: image.height * scale,
        });
      }
      this.y = rowTop - cellHeight - 10;
    }
  }
}

const details = (pdf: ActDocument, act: RentalActPdfDetail, snapshot: RentalActPdfSnapshot, detail: ReturnType<typeof rentalActPdfCoverage>): void => {
  const reference = act.stage === 'entrega' && Boolean(snapshot.uf);
  const totalLabel = reference ? 'Total referencial' : 'Total del arriendo';
  pdf.dataBlocks([
    {
      title: 'Cliente',
      lines: [
        { text: snapshot.cliente, bold: true },
        { text: `RUT: ${snapshot.rut}` },
        { text: `Correo: ${snapshot.email}` },
        { text: `Teléfono: ${snapshot.telefono}` },
      ],
    },
    {
      title: 'Vehículo',
      lines: [
        { text: snapshot.patente, bold: true },
        { text: snapshot.vehiculo },
        { text: `Categoría Rent a Car: ${rentalCategoryPdfLabel(detail)}` },
      ],
    },
    {
      title: 'Fechas y precios',
      lines: [
        { text: `Retiro: ${rentalPdfDateTime(snapshot.retiroAt)}`, bold: true },
        { text: `Devolución: ${rentalPdfDateTime(snapshot.devolucionAt)}`, bold: true },
        { text: `Tarifa diaria: ${money.format(snapshot.precioDiario)}` },
        { text: `${totalLabel}: ${money.format(snapshot.total)}` },
      ],
    },
  ]);
  pdf.section('Inspección y responsables');
  pdf.pairs([
    ['Kilometraje', act.campos.kilometraje === null ? 'Sin registrar' : String(act.campos.kilometraje)],
    ['Combustible', act.campos.combustible],
    ['Estado general', act.campos.estadoGeneral],
    ['Entregado por', act.campos.entregadoPor],
    ['Recibido por', act.campos.recibidoPor],
  ]);
  pdf.totals([
    ['Recargo', money.format(snapshot.recargo)],
    [totalLabel, money.format(snapshot.total)],
  ], [reference ? 'Total firmado de referencia' : 'Total final', money.format(snapshot.totalFinal)]);
  if (snapshot.uf) pdf.paragraph(`UF ${reference ? 'de referencia' : 'aplicada'} (${snapshot.uf.fecha}): $${formatRentalUfAmount(snapshot.uf.valor)}.${reference ? ' El importe para cobro se fija con la UF del día de la entrega.' : ''}`);
  if (detail.seguro) {
    pdf.section('Seguro contratado');
    for (const [label, value] of rentalInsurancePdfDetails(detail.seguro)) {
      pdf.paragraph(clean(`${label}: ${value}`));
    }
  }
  if (act.campos.inventario) {
    pdf.section('Equipamiento del vehículo');
    pdf.paragraph(act.campos.inventario.map((item) => RENTAL_ACT_INVENTORY_LABELS[item]).join(', ') || 'Sin artículos marcados.');
  }
  if (act.campos.extras.length) {
    pdf.section('Extras');
    pdf.table([
      { header: 'Accesorio', width: 250 }, { header: 'Cantidad', width: 70, align: 'center' },
      { header: 'Estado', width: 110 }, { header: 'Observación', width: 85 },
    ], act.campos.extras.map((extra) => ({
      Accesorio: extra.nombre,
      Cantidad: String(extra.cantidad),
      Estado: RENTAL_ACT_EXTRA_STATE_LABELS[extra.estado],
      Observación: extra.notas ?? '-',
    })));
  }
  if (act.campos.observaciones) { pdf.section('Observaciones'); pdf.paragraph(act.campos.observaciones); }
  pdf.section('Estado del acta');
  pdf.paragraph(act.estado === 'confirmada'
    ? `Confirmada el ${rentalPdfDateTime(act.confirmedAt ?? act.campos.fecha)} | Revisión ${act.revision}`
    : 'Pendiente - Vista previa del borrador. Los datos y las fotografías pueden cambiar.', true);
  const missing = act.expectedPhotoSlots.filter((slot) => !act.fotos.some((photo) => photo.slot === slot));
  if (missing.length) pdf.paragraph(`Fotografías pendientes de carga: ${missing.join(', ')}`);
};

export const buildRentalActPdf = async (id: number, stage: RentalActStage) => {
  const act: RentalActPdfDetail = await getRentalAct(id, stage);
  let snapshot = act.snapshot;
  let coverage: ReturnType<typeof rentalActPdfCoverage>;
  if (act.estado === 'confirmada') {
    if (!snapshot) throw ApiError.conflict('Falta la copia guardada del acta confirmada.', 'RENTAL_ACT_PDF_SNAPSHOT');
    coverage = rentalActPdfCoverage(snapshot);
  } else {
    const { RentalBooking } = await import('../models/Rental.js');
    const booking = await RentalBooking.findByPk(id, {
      attributes: ['id', 'createdAt', 'patente', 'detalle', 'retiroAt', 'devolucionAt', 'cierreDevolucion'],
    });
    if (!booking) throw ApiError.notFound('No se encontró la reserva.');
    snapshot ??= await getRentalActSnapshot(booking);
    coverage = booking.detalle;
  }
  const signature = await getRentalActPdfSignature(act);
  const signatureState = act.estado !== 'confirmada' ? 'Borrador' : signature ? 'Firmada' : 'Sin firma registrada';
  const branding = await getReportBranding();
  const title = stage === 'entrega' ? 'Acta de entrega de vehículo' : 'Acta de devolución de vehículo';
  const emittedAt = signature?.signedAt ?? act.confirmedAt ?? act.campos.fecha ?? new Date();
  const layout = await ActDocument.create({
    title,
    documentCode: snapshot.codigo ?? '',
    rentalCode: snapshot.codigo ?? '',
    clientName: snapshot.cliente,
    emittedAt,
    state: `${act.estado === 'confirmada' ? 'Confirmada' : 'Pendiente'} | ${signatureState} | Revisión ${act.revision}`,
    company: clean(branding.companyName),
    legalName: clean(branding.legalName || branding.companyName),
    rut: branding.rut,
    address: clean(branding.address),
    contact: clean(branding.contact),
    logo: branding.logoPng,
    footerNote: title,
  });
  details(layout, act, snapshot, coverage);
  layout.paragraph(`Estado de firma: ${signatureState}`, true);
  await layout.signature(signature, signature ? rentalPdfDateTime(signature.signedAt) : '', 'Firmante del acta');
  await layout.photos(act);
  const content = Buffer.from(await layout.finalize());
  if (content.length > MAX_RENTAL_ACT_PDF_BYTES) throw ApiError.unprocessable('El acta PDF supera el límite de 2 MiB.');
  return {
    filename: rentalPdfFileName({
      code: snapshot.codigo, client: snapshot.cliente, at: emittedAt, suffix: `acta-${stage}`,
    }),
    contentType: 'application/pdf',
    content,
  };
};
