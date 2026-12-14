import { RENTAL_TIMEZONE } from '@unithor/shared';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

import { ApiError } from '../utils/ApiError.js';

import type { RentalPdfSignature } from './rental-pdf-signature.js';
import type { PDFFont, PDFImage, PDFPage, RGB } from 'pdf-lib';

export const rentalPdfClean = (text: string): string => text.normalize('NFC').replace(/[^\x20-\x7e\xa0-\xff\n]/g, ' ').trim();
export const rentalPdfInk = rgb(33 / 255, 37 / 255, 41 / 255);
export const rentalPdfPrimary = rgb(14 / 255, 43 / 255, 78 / 255);
export const rentalPdfMuted = rgb(95 / 255, 103 / 255, 112 / 255);
export const rentalPdfLine = rgb(222 / 255, 226 / 255, 230 / 255);
export const rentalPdfPale = rgb(240 / 255, 244 / 255, 248 / 255);
export const rentalPdfZebra = rgb(248 / 255, 250 / 255, 252 / 255);
export const rentalPdfWidth = 595.28;
export const rentalPdfHeight = 841.89;
export const rentalPdfMargin = 40;
export const rentalPdfContentWidth = rentalPdfWidth - rentalPdfMargin * 2;

export interface RentalPdfDataLine {
  text: string;
  bold?: boolean;
}

export interface RentalPdfDataBlock {
  title: string;
  lines: RentalPdfDataLine[];
}

export interface RentalPdfColumn {
  header: string;
  width: number;
  align?: 'left' | 'right' | 'center';
  key?: string;
}

export interface RentalPdfOptions {
  /** Título del documento, en mayúsculas (p. ej. CONTRATO DE ARRIENDO). */
  title: string;
  /** Código del documento (p. ej. CTR-2026-0073). */
  documentCode: string;
  /** Número de arriendo al que pertenece el documento. */
  rentalCode?: string;
  /** Cliente al que se emite el documento. */
  clientName: string;
  /** Momento de emisión (ISO). */
  emittedAt: string | Date;
  /** Estado visible del documento (p. ej. Activo (firmado)). */
  state?: string;
  revision?: number | null;
  company: string;
  legalName: string;
  rut: string | null;
  address: string;
  contact: string;
  logo: Buffer | null;
  /** Nota al pie de cada página. */
  footerNote?: string;
}

const wrap = (value: string, font: PDFFont, size: number, maxWidth: number): string[] => {  const result: string[] = [];
  for (const paragraph of rentalPdfClean(value).split('\n')) {
    let current = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) { current = candidate; continue; }
      if (current) { result.push(current); current = ''; }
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

const dateTimeFormatter = new Intl.DateTimeFormat('es-CL', {
  timeZone: RENTAL_TIMEZONE, day: '2-digit', month: '2-digit', year: '2-digit',
  hour: '2-digit', minute: '2-digit', hour12: false,
});
const fileStampFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: RENTAL_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hour12: false,
});

/** Fecha y hora de emisión en la zona horaria del arriendo (dd-mm-aa hh:mm). */
export const rentalPdfDateTime = (value: string | Date | null | undefined): string => {
  if (!value) return '-';
  const parts = dateTimeFormatter.formatToParts(new Date(value));
  const part = (type: string): string => parts.find((entry) => entry.type === type)?.value ?? '';
  return `${part('day')}-${part('month')}-${part('year')} ${part('hour')}:${part('minute')}`;
};

/** Nombre de archivo con cliente, fecha y hora y número de arriendo. */
export const rentalPdfFileName = (parts: {
  code: string; client: string; at: string | Date; suffix?: string;
}): string => {
  const moment = new Date(parts.at instanceof Date ? parts.at.getTime() : parts.at);
  const stampParts = fileStampFormatter.formatToParts(moment);
  const part = (type: string): string => stampParts.find((entry) => entry.type === type)?.value ?? '';
  const stamp = `${part('year')}-${part('month')}-${part('day')}-${part('hour')}${part('minute')}`;
  const client = rentalPdfClean(parts.client)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return [parts.code, client, stamp, parts.suffix].filter(Boolean).join('-').replace(/-+/g, '-') + '.pdf';
};

/**
 * Maquetación formal de los documentos de Rent a Car: cabecera corporativa,
 * banda de datos, secciones, tablas, totales y firmas. Sigue el mismo
 * lenguaje visual de las OT y cotizaciones (navy #0E2B4E, bloques con borde,
 * filas alternadas y pie con numeración).
 */
export class RentalPdfDocument {
  protected page!: PDFPage;
  protected y = 0;
  private readonly pages: PDFPage[] = [];
  private readonly logo: PDFImage | null;

  constructor(
    protected readonly pdf: PDFDocument,
    protected readonly regular: PDFFont,
    protected readonly bold: PDFFont,
    private readonly options: RentalPdfOptions,
    logo: PDFImage | null,
  ) {
    this.logo = logo;
  }

  static async create<T extends RentalPdfDocument>(
    this: new (pdf: PDFDocument, regular: PDFFont, bold: PDFFont, options: RentalPdfOptions, logo: PDFImage | null) => T,
    options: RentalPdfOptions,
  ): Promise<T> {
    const pdf = await PDFDocument.create();
    const regular = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const logo = options.logo ? await pdf.embedPng(options.logo) : null;
    pdf.setTitle(rentalPdfClean(`${options.title} | ${options.documentCode}`));
    pdf.setAuthor(rentalPdfClean(options.legalName || options.company));
    pdf.setSubject(rentalPdfClean(`${options.rentalCode ? `Arriendo ${options.rentalCode}` : options.documentCode} | Cliente ${options.clientName}`));
    pdf.setCreationDate(new Date(options.emittedAt instanceof Date ? options.emittedAt.getTime() : options.emittedAt));
    const document = new this(pdf, regular, bold, options, logo);
    document.newPage();
    return document;
  }

  protected get contentWidth(): number { return rentalPdfContentWidth; }

  newPage(): void {
    this.page = this.pdf.addPage([rentalPdfWidth, rentalPdfHeight]);
    this.pages.push(this.page);
    if (this.pages.length === 1) this.drawCoverHeader();
    else this.drawCompactHeader();
  }

  /** Left column: logo, razón social and contact data. */
  private drawCoverHeader(): void {
    const { options } = this;
    const leftWidth = 270;
    let y = rentalPdfHeight - rentalPdfMargin;
    if (this.logo) {
      const scale = Math.min(92 / this.logo.width, 34 / this.logo.height);
      this.page.drawImage(this.logo, {
        x: rentalPdfMargin, y: y - 26, width: this.logo.width * scale, height: this.logo.height * scale,
      });
      y -= 40;
    }
    this.text(options.legalName || options.company, rentalPdfMargin, y, { size: 8.5, font: this.bold, color: rentalPdfInk });
    y -= 11;
    const companyLines = [
      [options.rut ? `RUT ${options.rut}` : '', options.address].filter(Boolean).join(' · '),
      options.contact,
    ].filter(Boolean).join('\n');
    for (const row of wrap(companyLines, this.regular, 7, leftWidth)) {
      this.text(row, rentalPdfMargin, y, { size: 7, color: rentalPdfMuted });
      y -= 9;
    }

    // Right column: document identity, rental number, client and emission.
    const right = rentalPdfWidth - rentalPdfMargin;
    const rightWidth = rentalPdfWidth - rentalPdfMargin - (rentalPdfMargin + leftWidth);
    let rightY = rentalPdfHeight - rentalPdfMargin - 2;
    const title = rentalPdfClean(options.title).toUpperCase();
    for (const row of wrap(title, this.bold, 13, rightWidth).slice(0, 2)) {
      this.text(row, right - this.bold.widthOfTextAtSize(row, 13), rightY, { size: 13, font: this.bold, color: rentalPdfPrimary });
      rightY -= 16;
    }
    rightY -= 4;
    const code = rentalPdfClean(options.documentCode);
    this.text(code, right - this.bold.widthOfTextAtSize(code, 11), rightY, { size: 11, font: this.bold, color: rentalPdfPrimary });
    rightY -= 13;
    if (options.rentalCode) {
      const rental = `N° ARRIENDO: ${rentalPdfClean(options.rentalCode)}`;
      this.text(rental, right - this.regular.widthOfTextAtSize(rental, 7.5), rightY, { size: 7.5, color: rentalPdfMuted });
      rightY -= 10;
    }
    const client = `CLIENTE: ${rentalPdfClean(options.clientName)}`;
    const clientFit = this.fit(client, this.bold, 9, rightWidth);
    this.text(clientFit, right - this.bold.widthOfTextAtSize(clientFit, 9), rightY, { size: 9, font: this.bold, color: rentalPdfInk });
    rightY -= 11;
    const emitted = `EMISIÓN: ${rentalPdfDateTime(options.emittedAt)}`;
    this.text(emitted, right - this.regular.widthOfTextAtSize(emitted, 7.5), rightY, { size: 7.5, color: rentalPdfMuted });
    if (options.state) {
      rightY -= 10;
      const state = rentalPdfClean(options.state);
      this.text(state, right - this.regular.widthOfTextAtSize(state, 7.5), rightY, { size: 7.5, color: rentalPdfMuted });
    }

    this.rule(Math.min(y, rightY) - 10, rentalPdfPrimary, 1.6);
    this.y = Math.min(y, rightY) - 24;
  }

  private drawCompactHeader(): void {
    const { options } = this;
    let x = rentalPdfMargin;
    if (this.logo) {
      const scale = Math.min(48 / this.logo.width, 18 / this.logo.height);
      this.page.drawImage(this.logo, {
        x, y: rentalPdfHeight - rentalPdfMargin - 12, width: this.logo.width * scale, height: this.logo.height * scale,
      });
      x += 58;
    }
    const title = rentalPdfClean(options.title).toUpperCase();
    this.text(this.fit(title, this.bold, 8, rentalPdfContentWidth - (x - rentalPdfMargin) - 120), x, rentalPdfHeight - rentalPdfMargin - 8,
      { size: 8, font: this.bold, color: rentalPdfInk });
    const code = rentalPdfClean(options.documentCode);
    this.text(code, rentalPdfWidth - rentalPdfMargin - this.regular.widthOfTextAtSize(code, 8), rentalPdfHeight - rentalPdfMargin - 8,
      { size: 8, color: rentalPdfMuted });
    this.rule(rentalPdfHeight - rentalPdfMargin - 16);
    this.y = rentalPdfHeight - rentalPdfMargin - 30;
  }

  private text(value: string, x: number, y: number, opts: { size?: number; font?: PDFFont; color?: RGB } = {}): void {
    if (!value) return;
    this.page.drawText(value, {
      x, y, size: opts.size ?? 9, font: opts.font ?? this.regular, color: opts.color ?? rentalPdfInk,
    });
  }

  private rule(y: number, color: RGB = rentalPdfLine, thickness = 0.6): void {
    this.page.drawLine({
      start: { x: rentalPdfMargin, y }, end: { x: rentalPdfWidth - rentalPdfMargin, y }, thickness, color,
    });
  }

  private fit(value: string, font: PDFFont, size: number, width: number): string {
    if (font.widthOfTextAtSize(value, size) <= width) return value;
    let out = value;
    while (out.length > 1 && font.widthOfTextAtSize(`${out}…`, size) > width) out = out.slice(0, -1);
    return `${out}…`;
  }

  protected ensure(space: number): void { if (this.y - space < 62) this.newPage(); }

  /** Fit reference photographs without cropping; every row stays clear of the page footer. */
  async referenceImages(images: readonly Uint8Array[]): Promise<this> {
    if (!images.length) return this;
    const columns = Math.min(images.length, 3);
    const gap = 10;
    const width = (rentalPdfContentWidth - gap * (columns - 1)) / columns;
    const height = columns < 3 ? 115 : 95;
    const embedded = await Promise.all(images.map((bytes) => this.pdf.embedJpg(bytes)));
    this.ensure(height + 48);
    this.section('Imágenes referenciales');
    for (let start = 0; start < embedded.length; start += columns) {
      this.ensure(height + 14);
      for (const [index, image] of embedded.slice(start, start + columns).entries()) {
        const x = rentalPdfMargin + index * (width + gap);
        this.page.drawRectangle({ x, y: this.y - height, width, height, borderColor: rentalPdfLine, borderWidth: 0.5 });
        const size = image.scaleToFit(width - 12, height - 12);
        this.page.drawImage(image, { x: x + (width - size.width) / 2, y: this.y - height + (height - size.height) / 2, ...size });
      }
      this.y -= height + gap;
    }
    this.y -= 4;
    return this;
  }

  /** Título de sección en mayúsculas con filete, al estilo de las OT. */
  section(title: string): this {
    this.ensure(40);
    this.y -= 4;
    this.text(rentalPdfClean(title).toUpperCase(), rentalPdfMargin, this.y, { size: 9.5, font: this.bold, color: rentalPdfPrimary });
    this.y -= 6;
    this.rule(this.y, rentalPdfPrimary, 0.9);
    this.y -= 13;
    return this;
  }

  paragraph(value: string, bold = false, size = 9): this {
    const font = bold ? this.bold : this.regular;
    for (const row of wrap(value || '-', font, size, rentalPdfContentWidth)) {
      this.ensure(size + 5);
      this.text(row, rentalPdfMargin, this.y, { size, font, color: rentalPdfInk });
      this.y -= size + 4;
    }
    this.y -= 3;
    return this;
  }

  /** Bloques de datos en columnas, con borde y título (cliente, vehículo, arriendo). */
  dataBlocks(blocks: RentalPdfDataBlock[]): this {
    const visible = blocks.filter((block) => block.lines.length > 0);
    if (!visible.length) return this;
    const gap = 12;
    const columnWidth = (rentalPdfContentWidth - gap * (visible.length - 1)) / visible.length;
    const prepared = visible.map((block) => {
      const lines: Array<{ text: string; bold: boolean; size: number }> = [];
      for (const line of block.lines) {
        const font = line.bold ? this.bold : this.regular;
        const size = line.bold ? 10 : 8.5;
        for (const row of wrap(line.text || '-', font, size, columnWidth - 16)) {
          lines.push({ text: row, bold: Boolean(line.bold), size });
        }
      }
      return { title: rentalPdfClean(block.title).toUpperCase(), lines };
    });
    const contentHeight = Math.max(...prepared.map((block) => block.lines.length * 11));
    const height = 24 + contentHeight + 10;
    this.ensure(height + 12);
    const top = this.y;
    prepared.forEach((block, index) => {
      const x = rentalPdfMargin + index * (columnWidth + gap);
      this.page.drawRectangle({
        x, y: top - height, width: columnWidth, height, borderColor: rentalPdfLine, borderWidth: 0.7, color: rentalPdfPale,
      });
      this.text(block.title, x + 8, top - 15, { size: 7, font: this.bold, color: rentalPdfPrimary });
      let lineY = top - 27;
      for (const line of block.lines) {
        this.text(line.text, x + 8, lineY, {
          size: line.size, font: line.bold ? this.bold : this.regular, color: line.bold ? rentalPdfPrimary : rentalPdfInk,
        });
        lineY -= 11;
      }
    });
    this.y = top - height - 14;
    return this;
  }

  /** Pares clave/valor a dos columnas. El valor se envuelve: nunca se corta. */
  pairs(pairs: Array<[string, string]>): this {
    if (!pairs.length) return this;
    const columnWidth = rentalPdfContentWidth / 2;
    const wrapped = pairs.map(([, value]) => wrap(value || '-', this.bold, 9, columnWidth - 96));
    for (let index = 0; index < pairs.length; index += 2) {
      const lines = Math.max(wrapped[index]?.length ?? 1, wrapped[index + 1]?.length ?? 1);
      let offset = 0;
      while (offset < lines) {
        this.ensure(25);
        const count = Math.min(lines - offset, Math.max(1, Math.floor((this.y - 70) / 11) + 1));
        for (let column = 0; column < 2; column++) {
          const pair = pairs[index + column];
          const values = wrapped[index + column];
          if (!pair || !values || offset >= values.length) continue;
          const x = rentalPdfMargin + column * columnWidth;
          this.text(rentalPdfClean(pair[0]), x, this.y, { size: 7.5, color: rentalPdfMuted });
          values.slice(offset, offset + count).forEach((line, lineIndex) => {
            this.text(line, x + 92, this.y - lineIndex * 11, { size: 9, font: this.bold, color: rentalPdfInk });
          });
        }
        this.y -= Math.max(15, count * 11 + 4);
        offset += count;
        if (offset < lines) this.newPage();
      }
    }
    this.y -= 4;
    return this;
  }

  /** Tabla con encabezado navy y filas alternadas, como en la cotización. */
  table(columns: RentalPdfColumn[], rows: Array<Record<string, unknown>>): this {
    if (!rows.length) {
      this.paragraph('Sin registros.', false, 8.5);
      return this;
    }
    const total = columns.reduce((sum, column) => sum + column.width, 0);
    const scale = rentalPdfContentWidth / total;
    const widths = columns.map((column) => column.width * scale);
    const xOf = (index: number): number =>
      rentalPdfMargin + widths.slice(0, index).reduce((sum, width) => sum + width, 0);
    const headerHeight = 16;
    const rowHeight = 13;

    const drawHeader = (): void => {
      const y = this.y;
      this.page.drawRectangle({
        x: rentalPdfMargin, y: y - headerHeight + 4, width: rentalPdfContentWidth, height: headerHeight, color: rentalPdfPrimary,
      });
      columns.forEach((column, index) => {
        const value = rentalPdfClean(column.header);
        const width = this.bold.widthOfTextAtSize(value, 7.6);
        const x = column.align === 'right' ? xOf(index) + widths[index] - width - 6
          : column.align === 'center' ? xOf(index) + (widths[index] - width) / 2
            : xOf(index) + 6;
        this.text(value, x, y - 7, { size: 7.6, font: this.bold, color: rgb(1, 1, 1) });
      });
      this.y -= headerHeight + 4;
    };

    this.ensure(headerHeight + rowHeight * 2 + 12);
    drawHeader();
    rows.forEach((row, rowIndex) => {
      const cells = columns.map((column, index) => wrap(String(row[column.key ?? column.header] ?? '-') || '-', this.regular, 8, widths[index] - 12));
      const lines = Math.max(...cells.map((cell) => cell.length));
      const fullHeight = Math.max(rowHeight, lines * 11 + 2);
      if (fullHeight < 650 && this.y - fullHeight <= 66) { this.newPage(); drawHeader(); }
      let offset = 0;
      while (offset < lines) {
        if (this.y < 80) { this.newPage(); drawHeader(); }
        const count = Math.min(lines - offset, Math.max(1, Math.floor((this.y - 72) / 11) + 1));
        const height = Math.max(rowHeight, count * 11 + 2);
        if (rowIndex % 2 === 1) this.page.drawRectangle({
          x: rentalPdfMargin, y: this.y - height + 9, width: rentalPdfContentWidth, height, color: rentalPdfZebra,
        });
        columns.forEach((column, index) => {
          const values = cells[index].slice(offset, offset + count);
          if (!values.length && index === 0 && offset > 0) values.push(cells[index][0]);
          values.forEach((value, lineIndex) => {
            const width = this.regular.widthOfTextAtSize(value, 8);
            const x = column.align === 'right' ? xOf(index) + widths[index] - width - 6
              : column.align === 'center' ? xOf(index) + (widths[index] - width) / 2 : xOf(index) + 6;
            this.text(value, x, this.y - lineIndex * 11, { size: 8, color: rentalPdfInk });
          });
        });
        this.rule(this.y - height + 8, rentalPdfLine, 0.4);
        this.y -= height;
        offset += count;
        if (offset < lines) { this.newPage(); drawHeader(); }
      }
    });
    this.y -= 8;
    return this;
  }

  /** Totales alineados a la derecha con filete navy, como en la cotización. */
  totals(rows: Array<[string, string]>, total?: [string, string], rightInset = 0): this {
    const width = 250;
    const x = rentalPdfWidth - rentalPdfMargin - width;
    const right = x + width - rightInset;
    this.ensure(rows.length * 13 + (total ? 26 : 14));
    const start = this.y;
    rows.forEach(([label, value], index) => {
      const y = start - index * 13;
      this.text(rentalPdfClean(label), x, y, { size: 8.5, color: rentalPdfMuted });
      const amount = this.fit(rentalPdfClean(value), this.bold, 8.5, width - 120);
      this.text(amount, right - this.bold.widthOfTextAtSize(amount, 8.5), y, { size: 8.5, font: this.bold, color: rentalPdfInk });
    });
    let y = start - rows.length * 13 - 6;
    if (total) {
      this.page.drawLine({
        start: { x, y: y + 4 }, end: { x: x + width, y: y + 4 }, thickness: 1.4, color: rentalPdfPrimary,
      });
      y -= 8;
      this.text(rentalPdfClean(total[0]).toUpperCase(), x, y, { size: 10, font: this.bold, color: rentalPdfPrimary });
      const value = this.fit(rentalPdfClean(total[1]), this.bold, 11, width - 120);
      this.text(value, right - this.bold.widthOfTextAtSize(value, 11), y, { size: 11, font: this.bold, color: rentalPdfPrimary });
      y -= 8;
    }
    this.y = y - 8;
    return this;
  }

  async signature(signature: RentalPdfSignature | null, signedTime: string, role: string, secondRole?: string): Promise<void> {
    let image: PDFImage | null = null;
    if (signature) {
      try { image = await this.pdf.embedPng(signature.png); }
      catch { throw ApiError.conflict('No se pudo leer la imagen PNG de la firma.', 'RENTAL_PDF_SIGNATURE'); }
    }
    const metadata = signature ? [
      `Nombre: ${signature.nombre}`, `Firmado el: ${signedTime}`,
      `SHA-256 de la firma: ${signature.sha256}`,
      ...(signature.documentHash ? [`SHA-256 del documento: ${signature.documentHash}`] : []),
    ] : [];
    const rows = metadata.flatMap((value) => wrap(value, this.regular, 8, rentalPdfContentWidth));
    const imageHeight = signature ? 85 : 55;
    this.ensure(23 + imageHeight + 28 + rows.length * 12 + 12);
    this.section(secondRole ? 'Firmas' : 'Firma de conformidad');
    const boxWidth = secondRole ? (rentalPdfContentWidth - 24) / 2 : rentalPdfContentWidth;
    const imageBottom = this.y - imageHeight;
    if (image) {
      const scale = Math.min((boxWidth - 12) / image.width, imageHeight / image.height);
      this.page.drawImage(image, {
        x: rentalPdfMargin + (boxWidth - image.width * scale) / 2,
        y: imageBottom + (imageHeight - image.height * scale) / 2,
        width: image.width * scale, height: image.height * scale,
      });
    }
    this.y = imageBottom - 8;
    const roles = secondRole ? [role, secondRole] : [role];
    for (const [index, label] of roles.entries()) {
      const x = rentalPdfMargin + index * (boxWidth + 24);
      this.page.drawLine({ start: { x, y: this.y }, end: { x: x + boxWidth, y: this.y }, color: rentalPdfLine, thickness: 0.7 });
      this.text(label, x, this.y - 13, { size: 9, color: rentalPdfMuted });
    }
    this.y -= 29;
    for (const row of rows) {
      this.text(row, rentalPdfMargin, this.y, { size: 8, color: rentalPdfInk });
      this.y -= 12;
    }
    this.y -= 12;
  }

  footers(): void {
    const note = rentalPdfClean(this.options.footerNote ?? `${this.options.company} | Rent a Car`);
    this.pages.forEach((page, index) => {
      page.drawLine({
        start: { x: rentalPdfMargin, y: 45 }, end: { x: rentalPdfWidth - rentalPdfMargin, y: 45 },
        color: rentalPdfLine, thickness: 0.5,
      });
      const label = this.options.rentalCode ? `${note} | Arriendo ${rentalPdfClean(this.options.rentalCode)}` : note;
      const footer = wrap(label, this.regular, 7, rentalPdfContentWidth - 90)[0];
      page.drawText(footer, { x: rentalPdfMargin, y: 31, font: this.regular, size: 7, color: rentalPdfMuted });
      const counter = `Página ${index + 1} de ${this.pages.length}`;
      page.drawText(counter, {
        x: rentalPdfWidth - rentalPdfMargin - this.regular.widthOfTextAtSize(counter, 7), y: 31,
        font: this.regular, size: 7, color: rentalPdfMuted,
      });
    });
  }

  async finalize(): Promise<Uint8Array> {
    this.footers();
    return this.pdf.save();
  }
}
