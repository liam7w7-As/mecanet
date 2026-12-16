import { describeRentalBlocks, formatRentalUfAmount, getQuotationTaxBreakdown, getRentalPayableTotal, RENTAL_FEES, RENTAL_FEE_LABELS } from '@unithor/shared';

import {
  RentalPdfDocument, rentalPdfClean as clean, rentalPdfDateTime, rentalPdfFileName,
} from './rental-pdf-document.js';
import { rentalPdfDiscount } from './rental-pdf-prices.js';
import { getRentalContractPdfSource } from './rental-pdf-signature.js';
import { rentalCategoryPdfLabel, rentalInsurancePdfDetails } from './rental-pdf-snapshot.js';
import { getReportBranding } from './reports/report-branding.js';

import type { RentalContractDetail, RentalContractFields } from '@unithor/shared';

const currency = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP' });
const line = (label: string, value: string) => value ? `${label}: ${value}` : '';
const lastFour = (value?: string) => value && /^\d{4}$/.test(value) ? value : '';
const authorization = (value?: string) => value && /^[-A-Za-z0-9 ]{1,40}$/.test(value)
  && !/\d{12,19}/.test(value.replace(/[- ]/g, '')) ? value : '';
const driverLines = (driver: RentalContractFields['conductor']) => [
  driver.nombre, line('Licencia', driver.licencia), line('Clase', driver.clase), line('Vence', driver.vencimiento),
].filter(Boolean).join('  |  ');

export const buildRentalContractPdf = async (detail: RentalContractDetail) => {
  const { reserva, campos, revision, tipo, signature } = await getRentalContractPdfSource(detail);
  const branding = await getReportBranding();
  const { detalle, deposito, depositoConfirmadoAt } = reserva;
  const agreement = tipo === 'convenio';
  const discount = rentalPdfDiscount(detalle);
  const discountRows: Array<[string, string]> = discount ? [[discount.label, currency.format(discount.amount)]] : [];
  const code = reserva.codigo.replace(/^RAC-/, 'CTR-');
  const state = signature ? 'Activo (firmado)' : 'Borrador';
  const emittedAt = signature?.signedAt ?? reserva.createdAt;
  const pdf = await RentalPdfDocument.create({
    title: 'Contrato de arriendo de vehículo',
    documentCode: code,
    rentalCode: reserva.codigo,
    clientName: campos.nombre || detalle.nombre,
    emittedAt,
    state: `${state}${!signature && revision ? ` | Rev. ${revision}` : ''}`,
    company: clean(branding.companyName),
    legalName: clean(branding.legalName || branding.companyName),
    rut: branding.rut,
    address: clean(branding.address),
    contact: clean(branding.contact),
    logo: branding.logoPng,
    footerNote: 'Contrato de arriendo de vehículo',
  });

  pdf.dataBlocks([
    {
      title: 'Arrendatario',
      lines: [
        { text: campos.nombre || detalle.nombre, bold: true },
        { text: line('RUT', campos.rut || detalle.rut) },
        { text: line('Correo', campos.email || detalle.email) },
        { text: line('Teléfono', campos.telefono || detalle.telefono) },
        { text: line('Domicilio', campos.domicilio) },
      ],
    },
    {
      title: 'Vehículo',
      lines: [
        { text: detalle.patente, bold: true },
        { text: [detalle.vehiculo, detalle.tipoVehiculo].filter(Boolean).join(' · ') },
        { text: line('Categoría Rent a Car', rentalCategoryPdfLabel(detalle)) },
        { text: line('Tarifa', detalle.tarifaNombre ?? '') },
        { text: line('Kilometraje de salida', campos.kilometrajeSalida === null ? '' : `${campos.kilometrajeSalida.toLocaleString('es-CL')} km`) },
        { text: line('Combustible de salida', campos.combustibleSalida) },
      ],
    },
    {
      title: 'Arriendo',
      lines: [
        { text: `Retiro: ${rentalPdfDateTime(reserva.retiroAt)}`, bold: true },
        { text: line('Lugar de retiro', detalle.lugarRetiro) },
        { text: `Devolución: ${rentalPdfDateTime(reserva.devolucionAt)}`, bold: true },
        { text: line('Lugar de devolución', detalle.lugarDevolucion) },
        { text: `${detalle.dias} ${detalle.dias === 1 ? 'bloque' : 'bloques'} de 24 h` },
        { text: agreement && !signature
          ? (campos.tarifaMensual ? `Mensualidad: ${currency.format(campos.tarifaMensual)}` : 'Mensualidad por definir')
          : `${detalle.uf ? 'Total referencial' : 'Total'}: ${currency.format(agreement ? detalle.total : getRentalPayableTotal(detalle))}`, bold: true },
      ],
    },
  ]);

  pdf.section('Estado del contrato');
  pdf.paragraph(`Estado del contrato: ${state}`, true);
  pdf.paragraph(`Tipo de contrato: ${tipo === 'convenio' ? 'Convenio' : 'Normal'}`);
  pdf.paragraph(`Número de arriendo: ${reserva.codigo}`);
  pdf.paragraph(`Emitido el: ${rentalPdfDateTime(emittedAt)}`);

  pdf.section('Conductores');
  pdf.paragraph(clean([
    line('Conductor principal', driverLines(campos.conductor)),
    ...campos.conductoresAdicionales.map((driver, index) => line(`Conductor adicional ${index + 1}`, driverLines(driver))),
  ].filter(Boolean).join('\n')));

  const charges: Array<[string, string]> = RENTAL_FEES.flatMap((fee) => !(fee === 'seguro' && detalle.seguro) && detalle.cargos[fee] !== undefined
    ? [[detalle.cargoNombres?.[fee] ?? RENTAL_FEE_LABELS[fee], currency.format(detalle.cargos[fee]!)]] : []);
  const adicionales = (detalle.adicionales ?? []).map((charge): [string, string] => [
    `${charge.nombre} (${charge.cantidad}${charge.renta ? ` x ${describeRentalBlocks(charge.renta)}` : charge.cobro === 'diario' ? ` x ${detalle.dias} días` : ''})`,
    currency.format(charge.total),
  ]);
  if (charges.length || adicionales.length) {
    pdf.section(agreement ? 'Conceptos incluidos en la mensualidad' : 'Detalle de cobros');
    pdf.table([
      { header: 'Concepto', width: 320 }, { header: 'Importe', width: 150, align: 'right' },
    ], [...charges, ...adicionales].map(([label, value]) => ({ Concepto: label, Importe: agreement ? 'Incluido' : value })));
  }

  pdf.section('Garantía y medio de pago');
  pdf.pairs([
    ...(campos.garantiaNombre ? [['Garantía', clean(campos.garantiaNombre)] as [string, string]] : []),
    ['Monto en garantía', campos.montoGarantia === null ? '-' : currency.format(campos.montoGarantia)],
    ['Titular de la tarjeta', campos.titularTarjeta ?? '-'],
    ['Marca de la tarjeta', campos.marcaTarjeta ?? '-'],
    ['Banco', campos.bancoTarjeta ?? '-'],
    ['Tarjeta', lastFour(campos.ultimosCuatro) ? `terminada en ${lastFour(campos.ultimosCuatro)}` : '-'],
    ...(authorization(campos.autorizacion) ? [['Autorización', authorization(campos.autorizacion)] as [string, string]] : []),
    ...(agreement ? [] : [['Depósito', depositoConfirmadoAt && deposito ? currency.format(deposito.monto) : 'Pendiente'] as [string, string]]),
  ]);
  if (agreement && campos.tarifaMensual) pdf.totals([
    ['Mensualidad pactada', currency.format(campos.tarifaMensual)],
    ['Facturación', 'Mensual vencida'],
    ...discountRows,
  ], signature ? ['Total del contrato', currency.format(detalle.total)] : ['Mensualidad', currency.format(campos.tarifaMensual)]);
  if (!agreement) pdf.totals([
    ['Tarifa por 24 h', currency.format(detalle.precioDiario)],
    ['Bloques de 24 h', String(detalle.dias)],
    ...(detalle.renta ? [[describeRentalBlocks(detalle.renta), currency.format(detalle.renta.subtotal)] as [string, string]] : []),
    ...(discount && !detalle.renta ? [['Arriendo del vehículo', currency.format(detalle.precioDiario * detalle.dias)] as [string, string]] : []),
    ...discountRows,
    ...(detalle.impuestos ? [['Neto', currency.format(detalle.total)], ['IVA', currency.format(getQuotationTaxBreakdown(detalle.total).iva)]] as [string, string][] : []),
  ], [detalle.uf ? 'Total referencial' : 'Total del arriendo', currency.format(getRentalPayableTotal(detalle))]);
  if (!agreement && detalle.uf) pdf.paragraph(`UF de referencia (${detalle.uf.fecha}): $${formatRentalUfAmount(detalle.uf.valor)}. Los importes pactados en UF se convierten a pesos con la UF del día de la entrega.`);

  if (detalle.seguro) {
    pdf.section('Seguro contratado');
    for (const [label, value] of rentalInsurancePdfDetails(detalle.seguro)) {
      if (agreement && ['Cobro del seguro', 'Precio unitario del seguro', 'Importe del seguro'].includes(label)) continue;
      pdf.paragraph(clean(`${label}: ${value}`));
    }
    if (agreement) pdf.paragraph('Incluido en la mensualidad.');
  }
  if (campos.notas) pdf.section('Observaciones').paragraph(clean(campos.notas));
  if (campos.condiciones) pdf.section('Condiciones generales').paragraph(clean(campos.condiciones));
  await pdf.signature(signature, signature ? rentalPdfDateTime(signature.signedAt) : '', 'Arrendatario', 'Arrendador');
  const content = Buffer.from(await pdf.finalize());
  return {
    filename: rentalPdfFileName({ code, client: campos.nombre || detalle.nombre, at: emittedAt }),
    content,
  };
};
