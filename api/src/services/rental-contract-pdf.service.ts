import { RENTAL_FEES, RENTAL_FEE_LABELS, RENTAL_STATE_LABELS, RENTAL_TIMEZONE } from '@unithor/shared';

import { getReportBranding } from './reports/report-branding.js';
import { ReportDocument } from './reports/report-layout.js';

import type { RentalContractDetail, RentalContractFields } from '@unithor/shared';

const currency = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP' });
const dateTime = new Intl.DateTimeFormat('es-CL', { timeZone: RENTAL_TIMEZONE, dateStyle: 'short', timeStyle: 'short' });
const clean = (value: string) => value.normalize('NFC').replace(/[^\x20-\x7E\xA0-\xFF\n]/g, ' ').trim();
const line = (label: string, value: string) => value ? `${label}: ${value}` : '';
const driverLines = (driver: RentalContractFields['conductor']) => [
  driver.nombre, line('Licencia', driver.licencia), line('Clase', driver.clase), line('Vence', driver.vencimiento),
].filter(Boolean).join('  |  ');

export const buildRentalContractPdf = async ({ reserva, campos, revision }: RentalContractDetail) => {
  const branding = await getReportBranding();
  const { detalle, deposito, depositoConfirmadoAt } = reserva;
  const code = reserva.codigo.replace(/^RAC-/, 'CTR-');
  const state = reserva.estado === 'pendiente' ? 'Pendiente de depósito' : RENTAL_STATE_LABELS[reserva.estado];
  const pdf = await ReportDocument.create({
    title: 'Contrato de arriendo de vehículo',
    subtitle: `${code}  |  Reserva ${reserva.codigo}  |  ${state}${revision ? `  |  Rev. ${revision}` : ''}`,
    company: clean(branding.companyName),
    companyDetail: clean([branding.rut, branding.contact].filter(Boolean).join(' | ')).replace(/\n/g, ' '),
    logo: branding.logoPng,
    footer: clean(branding.companyName).replace(/\n/g, ' ') + ' | Rent a Car',
  });
  const details = (items: string[]) => pdf.paragraph(clean(items.filter(Boolean).join('\n')));

  pdf.section('Arrendador y arrendatario');
  details([
    [branding.legalName || branding.companyName, branding.rut, branding.address].filter(Boolean).join('  |  '),
    [campos.nombre, campos.rut].filter(Boolean).join('  |  '),
    [campos.email, campos.telefono].filter(Boolean).join('  |  '),
    line('Domicilio del arrendatario', campos.domicilio),
  ]);
  pdf.section('Vehículo y conductores');
  details([
    [detalle.patente, detalle.vehiculo, detalle.tipoVehiculo].filter(Boolean).join('  |  '),
    detalle.tarifaNombre ? `Tarifa: ${detalle.tarifaNombre}` : '',
    [
      campos.kilometrajeSalida === null ? '' : `Kilometraje de salida: ${campos.kilometrajeSalida.toLocaleString('es-CL')} km`,
      line('Combustible de salida', campos.combustibleSalida),
    ].filter(Boolean).join('  |  '),
    line('Conductor principal', driverLines(campos.conductor)),
    ...campos.conductoresAdicionales.map((driver, index) => line(`Conductor adicional ${index + 1}`, driverLines(driver))),
  ]);
  pdf.section('Plazo, tarifa y garantía');
  details([
    `Retiro: ${dateTime.format(new Date(reserva.retiroAt))}  |  ${detalle.lugarRetiro}`,
    `Devolución pactada: ${dateTime.format(new Date(reserva.devolucionAt))}  |  ${detalle.lugarDevolucion}`,
    `${detalle.dias} ${detalle.dias === 1 ? 'bloque' : 'bloques'} de 24 h × ${currency.format(detalle.precioDiario)}`,
    ...RENTAL_FEES.flatMap((fee) => detalle.cargos[fee] ? [line(detalle.cargoNombres?.[fee] ?? RENTAL_FEE_LABELS[fee], currency.format(detalle.cargos[fee]))] : []),
    ...(detalle.adicionales ?? []).map((charge) => line(`${charge.nombre} (${charge.cantidad}${charge.cobro === 'diario' ? ` x ${detalle.dias} días` : ''})`, currency.format(charge.total))),
    depositoConfirmadoAt && deposito ? `Depósito confirmado: ${currency.format(deposito.monto)}` : '',
    campos.montoGarantia === null ? '' : `Garantía: ${currency.format(campos.montoGarantia)}`,
    [
      campos.ultimosCuatro ? `Tarjeta terminada en ${campos.ultimosCuatro}` : '',
      line('Autorización', campos.autorizacion),
    ].filter(Boolean).join('  |  '),
  ]);
  pdf.paragraph(`Total del arriendo: ${currency.format(detalle.total)}`, { bold: true, size: 11 });
  if (campos.notas) pdf.section('Observaciones').paragraph(clean(campos.notas));
  if (campos.condiciones) pdf.section('Condiciones generales').paragraph(clean(campos.condiciones));
  pdf.section('Firmas');
  pdf.paragraph('\n_____________________________                          _____________________________');
  pdf.paragraph('Arrendatario                                                              Arrendador');
  return { filename: `${code}.pdf`, content: Buffer.from(await pdf.finalize()) };
};
