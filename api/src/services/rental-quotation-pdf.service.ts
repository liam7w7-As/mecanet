import { formatRentalUfAmount, getQuotationGrossTotal, getQuotationTaxBreakdown, RENTAL_QUOTATION_STATE_LABELS } from '@unithor/shared';

import { RentalPdfDocument, rentalPdfClean as clean, rentalPdfDateTime, rentalPdfFileName } from './rental-pdf-document.js';
import { rentalPdfPrices } from './rental-pdf-prices.js';
import { rentalCategoryPdfLabel, rentalInsurancePdfDetails } from './rental-pdf-snapshot.js';
import { getReportBranding } from './reports/report-branding.js';

import type { RentalQuotation, RentalQuotationQuery } from '@unithor/shared';

const money = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP' });
const conditions = 'Esta cotización no bloquea la disponibilidad del vehículo. La reserva está sujeta a disponibilidad al momento de solicitarla. El vehículo se apartará únicamente cuando Finanzas confirme el depósito.';

const document = async (options: {
  title: string; documentCode: string; rentalCode?: string; clientName: string; emittedAt: string | Date; state?: string;
}) => {
  const branding = await getReportBranding();
  return RentalPdfDocument.create({
    title: options.title,
    documentCode: options.documentCode,
    rentalCode: options.rentalCode,
    clientName: options.clientName,
    emittedAt: options.emittedAt,
    state: options.state,
    company: clean(branding.companyName),
    legalName: clean(branding.legalName || branding.companyName),
    rut: branding.rut,
    address: clean(branding.address),
    contact: clean(branding.contact),
    logo: branding.logoPng,
    footerNote: 'Cotización de arriendo',
  });
};

export const buildRentalQuotationPdf = async (quote: RentalQuotation) => {
  const { detalle, input } = quote;
  const pdf = await document({
    title: 'Cotización de arriendo',
    documentCode: quote.codigo,
    rentalCode: quote.reservationCodigo ?? undefined,
    clientName: detalle.nombre,
    emittedAt: quote.createdAt,
    state: `${RENTAL_QUOTATION_STATE_LABELS[quote.estado]} | Revisión ${quote.revision}`,
  });

  pdf.dataBlocks([
    {
      title: 'Cliente',
      lines: [
        { text: detalle.nombre, bold: true },
        { text: `RUT: ${detalle.rut}` },
        { text: `Correo: ${detalle.email}` },
        { text: `Teléfono: ${detalle.telefono}` },
      ],
    },
    {
      title: 'Vehículo',
      lines: [
        { text: [detalle.vehiculo, detalle.tipoVehiculo].filter(Boolean).join(' · '), bold: true },
        { text: `Tamaño: ${detalle.tamano ?? '-'}` },
        { text: `Categoría Rent a Car: ${rentalCategoryPdfLabel(detalle)}` },
        ...(detalle.tarifaNombre ? [{ text: `Tarifa: ${detalle.tarifaNombre}` }] : []),
      ],
    },
    {
      title: 'Retiro y devolución',
      lines: [
        { text: `Retiro: ${rentalPdfDateTime(input.retiroAt)}`, bold: true },
        { text: `Lugar: ${detalle.lugarRetiro}` },
        { text: `Devolución: ${rentalPdfDateTime(input.devolucionAt)}`, bold: true },
        { text: `Lugar: ${detalle.lugarDevolucion}` },
      ],
    },
  ]);

  rentalPdfPrices(pdf, detalle, 'Precios y servicios cotizados · netos', input);
  const { neto, iva, total } = getQuotationTaxBreakdown(detalle.total);
  pdf.totals([['Neto', money.format(neto)], ['IVA', money.format(iva)]], ['Total con IVA', money.format(total)], 6);

  if (detalle.imagenesReferenciales?.length) {
    const { readRentalQuotationReferenceImages } = await import('./rental-category-image.service.js');
    await pdf.referenceImages(await readRentalQuotationReferenceImages(detalle.imagenesReferenciales));
  }

  if (detalle.seguro) {
    pdf.section('Seguro cotizado');
    for (const [label, value] of rentalInsurancePdfDetails(detalle.seguro)) {
      if (label === 'Seguro') continue;
      pdf.paragraph(clean(`${label}: ${value}`));
    }
  }
  pdf.section('Condiciones de la cotización');
  pdf.paragraph(conditions);
  if (detalle.uf) pdf.paragraph(`UF de referencia (${detalle.uf.fecha}): $${formatRentalUfAmount(detalle.uf.valor)}. Se actualiza al reservar y queda fija con la UF del día de la entrega.`);
  if (quote.reservationCodigo) pdf.paragraph(`Reserva vinculada: ${quote.reservationCodigo}`);
  if (detalle.notas) pdf.section('Observaciones').paragraph(clean(detalle.notas));
  return {
    filename: rentalPdfFileName({ code: quote.codigo, client: detalle.nombre, at: quote.createdAt }),
    contentType: 'application/pdf',
    content: Buffer.from(await pdf.finalize()),
  };
};

export const buildRentalQuotationsPdf = async (quotes: RentalQuotation[], query: RentalQuotationQuery) => {
  const filters = [
    query.q && `Búsqueda: ${query.q}`, query.estado && `Estado: ${RENTAL_QUOTATION_STATE_LABELS[query.estado]}`,
    query.categoriaRentacar && `Categoría: ${query.categoriaRentacar}`,
    query.tamano && `Tamaño: ${query.tamano}`, query.fechaDesde && `Desde: ${query.fechaDesde}`, query.fechaHasta && `Hasta: ${query.fechaHasta}`,
  ].filter(Boolean).join(' | ');
  const pdf = await document({
    title: 'Cotizaciones de arriendo',
    documentCode: 'Cotizaciones',
    clientName: quotes[0]?.detalle.nombre ?? 'Varios clientes',
    emittedAt: quotes[0]?.createdAt ?? new Date(),
    state: `${quotes.length} cotizaciones | ${filters || 'Todos los registros'}`,
  });
  pdf.table([
    { header: 'Cotización', width: 100 }, { header: 'Cliente', width: 137 }, { header: 'Patente', width: 62 },
    { header: 'Tamaño', width: 42 }, { header: 'Estado', width: 72 }, { header: 'Total', width: 102, align: 'right' },
  ], quotes.map((quote) => ({
    Cotización: quote.codigo, Cliente: clean(quote.detalle.nombre), Patente: clean(quote.detalle.patente),
    Tamaño: quote.detalle.tamano ?? '-', Estado: RENTAL_QUOTATION_STATE_LABELS[quote.estado], Total: money.format(getQuotationGrossTotal(quote.detalle.total)),
  })));
  for (const quote of quotes) {
    if (quote.detalle.categoriaRentacar === undefined && !quote.detalle.seguro) continue;
    pdf.section(`${quote.codigo} | ${clean(quote.detalle.patente)}`);
    pdf.paragraph(clean(`Categoría Rent a Car: ${rentalCategoryPdfLabel(quote.detalle)}`));
    for (const [label, value] of rentalInsurancePdfDetails(quote.detalle.seguro)) pdf.paragraph(clean(`${label}: ${value}`));
  }
  pdf.paragraph(conditions);
  return {
    filename: 'cotizaciones-rent-a-car.pdf',
    contentType: 'application/pdf',
    content: Buffer.from(await pdf.finalize()),
  };
};
