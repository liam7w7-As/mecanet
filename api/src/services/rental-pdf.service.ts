import { RENTAL_FEES, RENTAL_FEE_LABELS, RENTAL_STATE_LABELS, RENTAL_TIMEZONE } from '@unithor/shared';

import { rentalCode, rentalState } from './rental.service.js';
import { getReportBranding } from './reports/report-branding.js';
import { ReportDocument } from './reports/report-layout.js';

import type { RentalBooking } from '../models/Rental.js';
import type { RentalState } from '@unithor/shared';

const dateTime = new Intl.DateTimeFormat('es-CL', {
  timeZone: RENTAL_TIMEZONE, dateStyle: 'short', timeStyle: 'short',
});
const currency = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP' });
const clean = (value: string) => value.normalize('NFC').replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ').trim();

export const buildRentalPdf = async (booking: RentalBooking, state: RentalState = rentalState(booking)) => {
  const branding = await getReportBranding();
  const code = rentalCode(booking);
  const { detalle } = booking;
  const pending = state === 'pendiente';
  const pdf = await ReportDocument.create({
    title: 'Reserva de vehículo',
    subtitle: `${code}  |  ${pending ? 'Pendiente de depósito' : RENTAL_STATE_LABELS[state]}`,
    company: clean(branding.companyName),
    companyDetail: clean([branding.rut, branding.contact].filter(Boolean).join(' | ')),
    logo: branding.logoPng,
    footer: clean(branding.companyName) + ' | Rent a Car',
  });
  const details = (pairs: [string, string][]) => pdf.table(
    [{ header: 'Dato', width: 122 }, { header: 'Información', width: 393 }],
    pairs.map(([label, value]) => ({ Dato: label, Información: clean(value) || '-' })),
  );
  pdf.section('Cliente y vehículo');
  details([
    ['Cliente', detalle.nombre], ['RUT', detalle.rut], ['Correo', detalle.email], ['Teléfono', detalle.telefono],
    ['Patente', detalle.patente], ['Tipo y modelo', [detalle.tipoVehiculo, detalle.vehiculo].filter(Boolean).join(' / ')],
    ...(detalle.tarifaNombre ? [['Tarifa aplicada', detalle.tarifaNombre] as [string, string]] : []),
  ]);
  pdf.section('Retiro y devolución');
  details([
    ['Retiro', dateTime.format(booking.retiroAt)], ['Lugar de retiro', detalle.lugarRetiro],
    ['Devolución pactada', dateTime.format(booking.devolucionAt)], ['Lugar de devolución', detalle.lugarDevolucion],
  ]);
  pdf.section('Tarifa');
  details([
    ['Tarifa cada 24 h', currency.format(detalle.precioDiario)],
    ['Bloques de 24 h', String(detalle.dias)],
    ...RENTAL_FEES.flatMap((fee): [string, string][] => detalle.cargos[fee]
      ? [[detalle.cargoNombres?.[fee] ?? RENTAL_FEE_LABELS[fee], currency.format(detalle.cargos[fee])]] : []),
    ...(detalle.adicionales ?? []).map((charge): [string, string] => [
      `${charge.nombre} (${charge.cantidad}${charge.cobro === 'diario' ? ` x ${detalle.dias} días` : ''})`, currency.format(charge.total),
    ]),
    ['Total', currency.format(detalle.total)],
  ]);
  if (pending) {
    pdf.section('Confirmación de la reserva');
    details([['Depósito', 'El vehículo se apartará cuando Finanzas confirme el depósito.']]);
  }
  if (state === 'devuelto' && booking.devueltoAt) {
    const cierre = booking.cierreDevolucion;
    pdf.section('Cierre de devolución');
    details([
      ['Recibido el', dateTime.format(booking.devueltoAt)],
      ...(cierre ? [
        ['Horas de recargo', String(cierre.horasCobradas)],
        ['Recargo por atraso', currency.format(cierre.recargo)],
        ['Total final', currency.format(detalle.total + cierre.recargo)],
      ] as [string, string][] : []),
    ]);
    if (cierre?.notas) pdf.paragraph(clean(cierre.notas));
  }
  if (detalle.notas) {
    pdf.section('Observaciones');
    const lines = clean(detalle.notas).match(/.{1,65}(?:\s+|$)|.{1,65}/g) ?? [];
    pdf.table([{ header: 'Notas', width: 515 }], lines.map((line) => ({ Notas: line.trim() })));
  }
  return { filename: `${code}.pdf`, content: Buffer.from(await pdf.finalize()), contentType: 'application/pdf' };
};
