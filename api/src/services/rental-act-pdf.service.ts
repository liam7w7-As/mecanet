import { RENTAL_ACT_EXTRA_STATE_LABELS, RENTAL_TIMEZONE } from '@unithor/shared';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import sharp from 'sharp';

import { getRentalAct, getRentalActSnapshot, readRentalActPhoto } from './rental-act.service.js';
import { getReportBranding } from './reports/report-branding.js';
import { RentalBooking } from '../models/Rental.js';
import { ApiError } from '../utils/ApiError.js';

import type { RentalActDetail, RentalActSnapshot, RentalActStage } from '@unithor/shared';
import type { PDFFont, PDFImage, PDFPage } from 'pdf-lib';

export const MAX_RENTAL_ACT_PDF_BYTES = 2 * 1024 * 1024;
const MAX_THUMBNAIL_BYTES = 90 * 1024;
const clean = (text: string): string => text.normalize('NFC').replace(/[^\x20-\x7e\xa0-\xff\n]/g, ' ').trim();
const dateTime = new Intl.DateTimeFormat('es-CL', { timeZone: RENTAL_TIMEZONE, dateStyle: 'short', timeStyle: 'short' });
const time = (instant: string | null): string => instant ? dateTime.format(new Date(instant)) : '-';
const money = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP' });
const ink = rgb(0.165, 0.208, 0.278);
const accent = rgb(0.365, 0.529, 1);
const muted = rgb(0.353, 0.416, 0.522);
const line = rgb(0.839, 0.886, 0.937);
const width = 595.28;
const height = 841.89;
const margin = 40;
const contentWidth = width - margin * 2;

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

const wrap = (value: string, font: PDFFont, size: number, maxWidth: number): string[] => {
  const result: string[] = [];
  for (const paragraph of clean(value).split('\n')) {
    let current = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) { current = candidate; continue; }
      if (current) { result.push(current); current = ''; }
      // Split long unbroken notes/IDs as well as normal words.
      for (const character of word) {
        if (current && font.widthOfTextAtSize(current + character, size) > maxWidth) {
          result.push(current); current = '';
        }
        current += character;
      }
    }
    result.push(current);
  }
  return result;
};

/** Local layout: leaves the shared ReportDocument and every other report unchanged. */
class ActDocument {
  private page!: PDFPage;
  private y = 0;
  constructor(
    private readonly pdf: PDFDocument, private readonly regular: PDFFont, private readonly bold: PDFFont,
    private readonly company: string, private readonly contacts: string, private readonly title: string,
    private readonly subtitle: string, private readonly logo: PDFImage | null,
  ) {}

  newPage(): void {
    this.page = this.pdf.addPage([width, height]);
    let x = margin;
    if (this.logo) {
      const scale = Math.min(90 / this.logo.width, 38 / this.logo.height);
      this.page.drawImage(this.logo, { x, y: height - 77, width: this.logo.width * scale, height: this.logo.height * scale });
      x += 104;
    }
    const available = width - margin - x;
    let headerY = height - 40;
    for (const [text, font, size, gap] of [
      [this.company, this.bold, 9, 22], [this.title, this.bold, 16, 20], [this.subtitle, this.regular, 9, 14],
      [this.contacts, this.regular, 7, 10],
    ] as const) {
      if (!text) continue;
      for (const row of wrap(text, font, size, available)) {
        this.page.drawText(row, { x, y: headerY, font, size, color: ink });
        headerY -= gap;
      }
    }
    this.y = Math.min(headerY - 10, height - 116);
    this.page.drawLine({ start: { x: margin, y: this.y }, end: { x: width - margin, y: this.y }, color: accent, thickness: 1.4 });
    this.y -= 22;
  }

  private ensure(space: number): void { if (this.y - space < 60) this.newPage(); }

  section(title: string): void {
    this.ensure(48);
    this.y -= 5;
    this.page.drawText(clean(title), { x: margin, y: this.y, font: this.bold, size: 11, color: ink });
    this.y -= 18;
  }

  paragraph(value: string, bold = false, size = 9): void {
    const font = bold ? this.bold : this.regular;
    for (const row of wrap(value || '-', font, size, contentWidth)) {
      this.ensure(14);
      this.page.drawText(row, { x: margin, y: this.y, font, size, color: ink });
      this.y -= 13;
    }
    this.y -= 4;
  }

  pairs(pairs: Array<[string, string]>): void {
    for (const [label, value] of pairs) this.paragraph(`${label}: ${value || '-'}`);
  }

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

  footers(): void {
    const pages = this.pdf.getPages();
    for (const [index, page] of pages.entries()) {
      page.drawLine({ start: { x: margin, y: 43 }, end: { x: width - margin, y: 43 }, color: line, thickness: 0.5 });
      const footer = wrap(`${this.company} | Rent a Car`, this.regular, 7, contentWidth - 85)[0];
      page.drawText(footer, { x: margin, y: 29, font: this.regular, size: 7, color: muted });
      const counter = `Página ${index + 1} de ${pages.length}`;
      page.drawText(counter, { x: width - margin - this.regular.widthOfTextAtSize(counter, 7), y: 29, font: this.regular, size: 7, color: muted });
    }
  }
}

const details = (pdf: ActDocument, act: RentalActDetail, snapshot: RentalActSnapshot): void => {
  pdf.section('Cliente y vehículo');
  pdf.pairs([
    ['Cliente', snapshot.cliente], ['RUT', snapshot.rut], ['Correo', snapshot.email], ['Teléfono', snapshot.telefono],
    ['Patente', snapshot.patente], ['Vehículo', snapshot.vehiculo],
  ]);
  pdf.section('Fechas y precios del arriendo');
  pdf.pairs([
    ['Retiro programado', time(snapshot.retiroAt)], ['Devolución programada', time(snapshot.devolucionAt)],
    ['Fecha de esta operación', time(act.campos.fecha)], ['Tarifa diaria', money.format(snapshot.precioDiario)],
    ['Total del arriendo', money.format(snapshot.total)], ['Recargo', money.format(snapshot.recargo)], ['Total final', money.format(snapshot.totalFinal)],
  ]);
  pdf.section('Inspección y responsables');
  pdf.pairs([
    ['Kilometraje', act.campos.kilometraje === null ? 'Sin registrar' : String(act.campos.kilometraje)],
    ['Combustible', act.campos.combustible], ['Estado general', act.campos.estadoGeneral],
    ['Entregado por', act.campos.entregadoPor], ['Recibido por', act.campos.recibidoPor],
  ]);
  if (act.campos.extras.length) {
    pdf.section('Extras');
    for (const extra of act.campos.extras) {
      pdf.paragraph(`${extra.nombre} | Cantidad: ${extra.cantidad} | ${RENTAL_ACT_EXTRA_STATE_LABELS[extra.estado]}`, true);
      if (extra.notas) pdf.paragraph(extra.notas);
    }
  }
  if (act.campos.observaciones) { pdf.section('Observaciones'); pdf.paragraph(act.campos.observaciones); }
  pdf.section('Estado del acta');
  pdf.paragraph(act.estado === 'confirmada'
    ? `Confirmada el ${time(act.confirmedAt)} | Revisión ${act.revision}`
    : 'Pendiente - Vista previa del borrador. Los datos y las fotografías pueden cambiar.', true);
  const missing = act.expectedPhotoSlots.filter((slot) => !act.fotos.some((photo) => photo.slot === slot));
  if (missing.length) pdf.paragraph(`Fotografías pendientes de carga: ${missing.join(', ')}`);
};

export const buildRentalActPdf = async (id: number, stage: RentalActStage) => {
  const act = await getRentalAct(id, stage);
  let snapshot = act.snapshot;
  if (!snapshot) {
    const booking = await RentalBooking.findByPk(id);
    if (!booking) throw ApiError.notFound('No se encontró la reserva.');
    snapshot = await getRentalActSnapshot(booking);
  }
  const branding = await getReportBranding();
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo = branding.logoPng ? await pdf.embedJpg(await thumbnail(branding.logoPng)) : null;
  const title = `Acta de ${stage === 'entrega' ? 'entrega' : 'devolución'}`;
  pdf.setTitle(`${title} | ${snapshot.codigo}`);
  pdf.setAuthor(clean(branding.companyName));
  const layout = new ActDocument(pdf, regular, bold, clean(branding.companyName),
    clean([branding.rut, branding.address, branding.contact].filter(Boolean).join(' | ')), title,
    `${snapshot.codigo} | ${act.estado === 'confirmada' ? 'Confirmada' : 'Pendiente'} | Revisión ${act.revision}`, logo);
  layout.newPage();
  details(layout, act, snapshot);
  await layout.photos(act);
  layout.footers();
  const content = Buffer.from(await pdf.save());
  if (content.length > MAX_RENTAL_ACT_PDF_BYTES) throw ApiError.unprocessable('El acta PDF supera el límite de 2 MiB.');
  return { filename: `${snapshot.codigo}-acta-${stage}.pdf`, contentType: 'application/pdf', content };
};
