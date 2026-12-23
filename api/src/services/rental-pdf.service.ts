import { formatRentalUfAmount, getQuotationTaxBreakdown, getRentalReservationPayment, RENTAL_STATE_LABELS } from '@unithor/shared';

import { RentalPdfDocument, rentalPdfClean as clean, rentalPdfDateTime, rentalPdfFileName } from './rental-pdf-document.js';
import { rentalPdfPrices } from './rental-pdf-prices.js';
import { rentalCategoryPdfLabel, rentalInsurancePdfDetails } from './rental-pdf-snapshot.js';
import { rentalCode, rentalState } from './rental.service.js';
import { getReportBranding } from './reports/report-branding.js';
import { RentalContract } from '../models/RentalContract.js';

import type { RentalBooking } from '../models/Rental.js';
import type { RentalState } from '@unithor/shared';

const currency = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP' });

export const buildRentalPdf = async (
  booking: RentalBooking, state: RentalState = rentalState(booking), referenceImages?: readonly Buffer[],
) => {
  const branding = await getReportBranding();
  const code = rentalCode(booking);
  const { detalle } = booking;
  const contract = await RentalContract.findByPk(booking.id, { attributes: ['signedAt', 'tipo'] });
  const preserveRecordedAmounts = contract?.tipo === 'convenio' || (!detalle.impuestos && Boolean(contract?.signedAt));
  const pending = state === 'pendiente' && !preserveRecordedAmounts;
  const inReview = pending && booking.depositoInformadoAt && !booking.depositoRechazado;
  const payment = getRentalReservationPayment(detalle.total);
  const pdf = await RentalPdfDocument.create({
    title: 'Reserva de vehículo',
    documentCode: code,
    rentalCode: code,
    clientName: detalle.nombre,
    emittedAt: booking.createdAt,
    state: inReview ? 'Abono en revisión' : pending ? 'Pendiente de depósito' : RENTAL_STATE_LABELS[state],
    company: clean(branding.companyName),
    legalName: clean(branding.legalName || branding.companyName),
    rut: branding.rut,
    address: clean(branding.address),
    contact: clean(branding.contact),
    logo: branding.logoPng,
    footerNote: 'Reserva de vehículo',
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
        { text: [detalle.tipoVehiculo, detalle.vehiculo].filter(Boolean).join(' / '), bold: true },
        { text: `Categoría Rent a Car: ${rentalCategoryPdfLabel(detalle)}` },
        ...(detalle.tarifaNombre ? [{ text: `Tarifa aplicada: ${detalle.tarifaNombre}` }] : []),
      ],
    },
    {
      title: 'Retiro y devolución',
      lines: [
        { text: `Retiro: ${rentalPdfDateTime(booking.retiroAt)}`, bold: true },
        { text: `Lugar: ${detalle.lugarRetiro}` },
        { text: `Devolución: ${rentalPdfDateTime(booking.devolucionAt)}`, bold: true },
        { text: `Lugar: ${detalle.lugarDevolucion}` },
      ],
    },
  ]);

  rentalPdfPrices(pdf, detalle, `Precios y servicios reservados${preserveRecordedAmounts ? '' : ' · netos'}`);
  if (preserveRecordedAmounts) {
    pdf.totals([], ['Total del arriendo', currency.format(detalle.total)], 6);
  } else {
    const { neto, iva, total } = payment;
    pdf.totals([['Neto', currency.format(neto)], ['IVA', currency.format(iva)]], ['Total con IVA', currency.format(total)], 6);
  }
  if (detalle.uf) pdf.paragraph(`UF aplicada (${detalle.uf.fecha}): $${formatRentalUfAmount(detalle.uf.valor)}.${booking.entregadoAt ? '' : ' El monto en pesos se ajustará con la UF del día de la entrega.'}`);

  const { readRentalReservationReferenceImages } = await import('./rental-category-image.service.js');
  await pdf.referenceImages(referenceImages ?? await readRentalReservationReferenceImages(detalle));

  if (detalle.seguro) {
    pdf.section('Seguro contratado');
    for (const [label, value] of rentalInsurancePdfDetails(detalle.seguro)) {
      if (label === 'Seguro') continue;
      pdf.paragraph(clean(`${label}: ${value}`));
    }
  }
  if (pending) {
    pdf.section('Confirmación de la reserva');
    pdf.paragraph(inReview ? 'Finanzas está revisando el abono informado.' :
      `Para reservar, realice un depósito de ${currency.format(payment.abono)}. Saldo después del abono: ${currency.format(payment.saldo)}.`);
    pdf.paragraph('El vehículo se apartará cuando Finanzas confirme el depósito.');
  }
  if (state === 'devuelto' && booking.devueltoAt) {
    const cierre = booking.cierreDevolucion;
    pdf.section('Cierre de devolución');
    pdf.pairs([
      ['Recibido el', rentalPdfDateTime(booking.devueltoAt)],
      ...(cierre ? [
        ['Horas de recargo', String(cierre.horasCobradas)],
        ['Recargo por atraso', currency.format(cierre.recargo)],
        ...(cierre.exoneracion ? [['Exoneración (Adm.)', currency.format(cierre.exoneracion.monto)], ['Motivo', cierre.exoneracion.motivo]] as [string, string][] : []),
      ] as [string, string][] : []),
    ]);
    const finalAmount = detalle.total + (cierre?.recargo ?? 0) - (cierre?.exoneracion?.monto ?? 0);
    if (preserveRecordedAmounts) {
      pdf.totals([], ['Total final', currency.format(finalAmount)], 6);
    } else {
      const final = getQuotationTaxBreakdown(finalAmount);
      pdf.totals([['Neto final', currency.format(final.neto)], ['IVA', currency.format(final.iva)]], ['Total final', currency.format(final.total)], 6);
    }
    if (cierre?.notas) pdf.paragraph(clean(cierre.notas));
  }
  if (detalle.notas) {
    pdf.section('Observaciones');
    pdf.paragraph(clean(detalle.notas));
  }
  return {
    filename: rentalPdfFileName({ code, client: detalle.nombre, at: booking.createdAt }),
    content: Buffer.from(await pdf.finalize()),
    contentType: 'application/pdf',
  };
};
