import { describeRentalBlocks, formatRentalUfAmount, RENTAL_FEES, RENTAL_FEE_LABELS, RENTAL_STATE_LABELS } from '@unithor/shared';

import { RentalPdfDocument, rentalPdfClean as clean, rentalPdfDateTime, rentalPdfFileName } from './rental-pdf-document.js';
import { rentalCategoryPdfLabel, rentalInsurancePdfDetails } from './rental-pdf-snapshot.js';
import { rentalCode, rentalState } from './rental.service.js';
import { getReportBranding } from './reports/report-branding.js';

import type { RentalBooking } from '../models/Rental.js';
import type { RentalState } from '@unithor/shared';

const currency = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP' });

export const buildRentalPdf = async (booking: RentalBooking, state: RentalState = rentalState(booking)) => {
  const branding = await getReportBranding();
  const code = rentalCode(booking);
  const { detalle } = booking;
  const pending = state === 'pendiente';
  const pdf = await RentalPdfDocument.create({
    title: 'Reserva de vehículo',
    documentCode: code,
    rentalCode: code,
    clientName: detalle.nombre,
    emittedAt: booking.createdAt,
    state: pending ? 'Pendiente de depósito' : RENTAL_STATE_LABELS[state],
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
        { text: detalle.patente, bold: true },
        { text: [detalle.tipoVehiculo, detalle.vehiculo].filter(Boolean).join(' / ') },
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

  const charges: Array<[string, string]> = RENTAL_FEES.flatMap((fee): Array<[string, string]> =>
    !(fee === 'seguro' && detalle.seguro) && detalle.cargos[fee] !== undefined
      ? [[detalle.cargoNombres?.[fee] ?? RENTAL_FEE_LABELS[fee], currency.format(detalle.cargos[fee]!)]] : []);
  const adicionales = (detalle.adicionales ?? []).map((charge): [string, string] => [
    `${charge.nombre} (${charge.cantidad}${charge.renta ? ` x ${describeRentalBlocks(charge.renta)}` : charge.cobro === 'diario' ? ` x ${detalle.dias} días` : ''})`,
    currency.format(charge.total),
  ]);
  pdf.section('Tarifa y cobros');
  pdf.table([
    { header: 'Concepto', width: 320 }, { header: 'Importe', width: 150, align: 'right' },
  ], [
    { Concepto: 'Tarifa cada 24 h', Importe: currency.format(detalle.precioDiario) },
    { Concepto: `Subtotal arriendo (${detalle.renta ? describeRentalBlocks(detalle.renta) : `${detalle.dias} bloques de 24 h`})`,
      Importe: currency.format(detalle.renta?.subtotal ?? detalle.precioDiario * detalle.dias) },
    ...charges.map(([label, value]) => ({ Concepto: label, Importe: value })),
    ...adicionales.map(([label, value]) => ({ Concepto: label, Importe: value })),
  ]);
  pdf.totals([], ['Total del arriendo', currency.format(detalle.total)]);
  if (detalle.uf) pdf.paragraph(`UF aplicada (${detalle.uf.fecha}): $${formatRentalUfAmount(detalle.uf.valor)}.${booking.entregadoAt ? '' : ' El monto en pesos se ajustará con la UF del día de la entrega.'}`);

  if (detalle.seguro) {
    pdf.section('Seguro contratado');
    for (const [label, value] of rentalInsurancePdfDetails(detalle.seguro)) {
      pdf.paragraph(clean(`${label}: ${value}`));
    }
  }
  if (pending) {
    pdf.section('Confirmación de la reserva');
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
        ...(cierre.exoneracion ? [['Exonerado por Administración', currency.format(cierre.exoneracion.monto)], ['Motivo', cierre.exoneracion.motivo]] as [string, string][] : []),
      ] as [string, string][] : []),
    ]);
    pdf.totals([], ['Total final', currency.format(detalle.total + (cierre?.recargo ?? 0) - (cierre?.exoneracion?.monto ?? 0))]);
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
