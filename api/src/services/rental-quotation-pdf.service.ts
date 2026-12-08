import { RENTAL_FEES, RENTAL_FEE_LABELS, RENTAL_QUOTATION_STATE_LABELS, RENTAL_TIMEZONE } from '@unithor/shared';

import { getReportBranding } from './reports/report-branding.js';
import { ReportDocument } from './reports/report-layout.js';

import type { RentalQuotation, RentalQuotationQuery } from '@unithor/shared';

const dateTime = new Intl.DateTimeFormat('es-CL', { timeZone: RENTAL_TIMEZONE, dateStyle: 'short', timeStyle: 'short' });
const money = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP' });
const clean = (value: string) => value.normalize('NFC').replace(/[^\x20-\x7E\xA0-\xFF\n]/g, ' ').trim();
const conditions = 'Esta cotización no bloquea la disponibilidad del vehículo. La reserva está sujeta a disponibilidad al momento de solicitarla. El vehículo se apartará únicamente cuando Finanzas confirme el depósito.';

const document = async (title: string, subtitle: string) => {
  const branding = await getReportBranding();
  return ReportDocument.create({
    title, subtitle: clean(subtitle).replace(/\n/g, ' '), company: clean(branding.companyName).replace(/\n/g, ' '),
    companyDetail: clean([branding.rut, branding.address, branding.contact].filter(Boolean).join(' | ')).replace(/\n/g, ' '),
    logo: branding.logoPng, footer: `${clean(branding.companyName)} | Rent a Car`,
  });
};
const file = async (pdf: ReportDocument, filename: string) => ({
  filename, contentType: 'application/pdf', content: Buffer.from(await pdf.finalize()),
});

export const buildRentalQuotationPdf = async (quote: RentalQuotation) => {
  const pdf = await document('Cotización de arriendo', `${quote.codigo} | ${RENTAL_QUOTATION_STATE_LABELS[quote.estado]} | Revisión ${quote.revision}`);
  const { detalle, input } = quote;
  // Paragraphs wrap even long client names, locations, and saved service labels.
  const details = (pairs: [string, string][]) => {
    for (const [label, value] of pairs) pdf.paragraph(clean(`${label}: ${value || '-'}`));
  };
  pdf.section('Cliente y vehículo');
  details([
    ['Cliente', detalle.nombre], ['RUT', detalle.rut], ['Correo', detalle.email], ['Teléfono', detalle.telefono],
    ['Patente', detalle.patente], ['Vehículo', detalle.vehiculo], ['Tipo', detalle.tipoVehiculo], ['Tamaño', detalle.tamano ?? '-'],
    ...(detalle.tarifaNombre ? [['Tarifa', detalle.tarifaNombre] as [string, string]] : []),
  ]);
  pdf.section('Retiro y devolución');
  details([
    ['Retiro', `${dateTime.format(new Date(input.retiroAt))} | ${detalle.lugarRetiro}`],
    ['Devolución', `${dateTime.format(new Date(input.devolucionAt))} | ${detalle.lugarDevolucion}`],
  ]);
  pdf.section('Precios y servicios cotizados');
  details([
    ['Tarifa cada 24 h', money.format(detalle.precioDiario)], ['Bloques de 24 h', String(detalle.dias)],
    ['Subtotal arriendo', money.format(detalle.precioDiario * detalle.dias)],
    ...RENTAL_FEES.flatMap((fee): [string, string][] => detalle.cargos[fee] !== undefined
      ? [[detalle.cargoNombres?.[fee] ?? RENTAL_FEE_LABELS[fee], money.format(detalle.cargos[fee]!)]] : []),
    ...(detalle.adicionales ?? []).map((charge): [string, string] => [
      `${charge.nombre} (${charge.cantidad} x ${money.format(charge.precioUnitario)}${charge.cobro === 'diario' ? ` x ${detalle.dias} días` : ''})`, money.format(charge.total),
    ]),
  ]);
  pdf.paragraph(`Total cotizado: ${money.format(detalle.total)}`, { bold: true, size: 12 });
  pdf.section('Condiciones de la cotización');
  pdf.paragraph(conditions);
  if (quote.reservationCodigo) pdf.paragraph(`Reserva vinculada: ${quote.reservationCodigo}`);
  if (detalle.notas) pdf.section('Observaciones').paragraph(clean(detalle.notas));
  return file(pdf, `${quote.codigo}.pdf`);
};

export const buildRentalQuotationsPdf = async (quotes: RentalQuotation[], query: RentalQuotationQuery) => {
  const filters = [
    query.q && `Búsqueda: ${query.q}`, query.estado && `Estado: ${RENTAL_QUOTATION_STATE_LABELS[query.estado]}`,
    query.tamano && `Tamaño: ${query.tamano}`, query.fechaDesde && `Desde: ${query.fechaDesde}`, query.fechaHasta && `Hasta: ${query.fechaHasta}`,
  ].filter(Boolean).join(' | ');
  const pdf = await document('Cotizaciones de arriendo', `${quotes.length} cotizaciones | ${filters || 'Todos los registros'}`);
  pdf.table([
    { header: 'Cotización', width: 100 }, { header: 'Cliente', width: 137 }, { header: 'Patente', width: 62 },
    { header: 'Tamaño', width: 42 }, { header: 'Estado', width: 72 }, { header: 'Total', width: 102, align: 'right' },
  ], quotes.map((quote) => ({
    Cotización: quote.codigo, Cliente: clean(quote.detalle.nombre), Patente: clean(quote.detalle.patente),
    Tamaño: quote.detalle.tamano ?? '-', Estado: RENTAL_QUOTATION_STATE_LABELS[quote.estado], Total: money.format(quote.detalle.total),
  })));
  pdf.paragraph(conditions);
  return file(pdf, 'cotizaciones-rent-a-car.pdf');
};
