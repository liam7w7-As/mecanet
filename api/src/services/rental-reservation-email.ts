import { getRentalReservationPayment, RENTAL_RESERVATION_DEPOSIT, toRentalLocalTime } from '@unithor/shared';

import { escapeHtml } from '../utils/escape-html.js';

import type { RentalBookingDetails } from '@unithor/shared';

const money = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP' });
const months = ['ene.', 'feb.', 'mar.', 'abr.', 'may.', 'jun.', 'jul.', 'ago.', 'sept.', 'oct.', 'nov.', 'dic.'];
const intro = 'Hemos recibido su solicitud de reserva. A continuación, presentamos los detalles de su arriendo.';
const prompt = 'Para confirmar la reserva, deberá realizar el abono correspondiente.';
const heading = '¿Cómo confirmar su reserva?';

export const rentalReservationNotice = (code: string) => ({
  subject: `ACCIÓN REQUERIDA: Reserva no confirmada | ${code} | UNITHOR`,
  message: [
    `Realice un depósito de ${money.format(RENTAL_RESERVATION_DEPOSIT)}. Para coordinar el pago o enviar el comprobante, responda a este correo con el código ${code}.`,
    'El vehículo se apartará una vez que Finanzas confirme el depósito.',
    'Adjuntamos el PDF con los detalles de su reserva pendiente de depósito.',
  ].join('\n\n'),
});

interface ReservationEmail {
  code: string;
  name: string;
  detalle: Pick<RentalBookingDetails, 'vehiculo' | 'categoriaRentacarNombre' | 'tipoVehiculo' | 'dias' | 'lugarRetiro' | 'lugarDevolucion' | 'total'>;
  retiroAt: Date;
  devolucionAt: Date;
  imageCid?: string;
}

const schedule = (label: string, date: Date, place: string) => {
  const local = toRentalLocalTime(date);
  return {
    label,
    date: `${Number(local.slice(8, 10))} ${months[Number(local.slice(5, 7)) - 1]} ${local.slice(0, 4)}`,
    time: `${local.slice(11)} h`,
    place,
  };
};

const table = 'role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"';
const card = 'border:1px solid #e3e4e6;border-radius:9px;border-collapse:separate;';
const section = 'padding:18px 0;font-size:16px;line-height:22px;font-weight:bold;';
const line = 'border-top:1px solid #e3e4e6;';
const muted = '#606060';

function scheduleCell({ label, date, time, place }: ReturnType<typeof schedule>) {
  return `<td class="rac-stop" width="50%" valign="top" style="padding:23px 6px 0 0;">
    <div style="font-size:14px;line-height:20px;color:${muted};text-transform:uppercase;">
      <span aria-hidden="true" style="display:inline-block;width:9px;height:7px;border:1px solid #686868;border-top-width:3px;border-radius:2px;"></span>
      ${label}</div>
    <div style="font-size:16px;line-height:24px;font-weight:bold;">${date}</div>
    <div style="font-size:20px;line-height:26px;font-weight:bold;padding:9px 0;">${time}</div>
    <div style="font-size:14px;line-height:20px;">
      <span aria-hidden="true" style="display:inline-block;width:8px;height:8px;border:1px solid;border-radius:50% 50% 50% 0;transform:rotate(-45deg);line-height:8px;font-size:11px;text-align:center;">&middot;</span>
      ${escapeHtml(place)}</div>
  </td>`;
}

export function renderRentalReservationEmail({ code, name, detalle, retiroAt, devolucionAt, imageCid }: ReservationEmail) {
  const { subject, message } = rentalReservationNotice(code);
  const { total, abono, saldo } = getRentalReservationPayment(detalle.total);
  const vehicle = detalle.vehiculo || 'Vehículo de arriendo';
  const category = detalle.categoriaRentacarNombre || detalle.tipoVehiculo;
  const duration = `Duración del arriendo: ${detalle.dias} ${detalle.dias === 1 ? 'día' : 'días'}`;
  const stops = [
    schedule('Retiro del vehículo', retiroAt, detalle.lugarRetiro),
    schedule('Devolución del vehículo', devolucionAt, detalle.lugarDevolucion),
  ];
  const payments = [
    ['Valor total del arriendo (IVA incluido)', money.format(total)],
    ['Abono requerido', money.format(abono)],
    ['Saldo después del abono', money.format(saldo)],
  ];
  const due = `${money.format(abono)} CLP`;
  const text = [
    'UNITHOR · RENT A CAR', 'RESERVA NO CONFIRMADA', 'Pendiente de abono', '',
    `Hola, ${name}:`, '', intro, prompt, '', `Solicitud de reserva · ${code}`, vehicle, category, duration,
    ...stops.map((stop) => `\n${stop.label}\n${stop.date} · ${stop.time}\n${stop.place}`),
    '', 'Resumen de pago', ...payments.map(([label, value]) => `${label}: ${value}`),
    '', `MONTO A PAGAR PARA CONFIRMAR: ${due}`, '', heading, message, '', 'UNITHOR · Rent a Car',
  ].join('\n');

  const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<title>${escapeHtml(subject)}</title>
<style>
  table {mso-table-lspace:0pt;mso-table-rspace:0pt;}
  td {font-family:Arial,Helvetica,sans-serif;overflow-wrap:anywhere;word-break:break-word;}
  @media only screen and (max-width:540px) {
    .rac-pad {padding:14px!important;}
    .rac-stop {display:block!important;width:100%!important;padding:15px 0 0!important;}
    .rac-stop + .rac-stop {margin-top:14px;border-top:1px solid #e3e4e6;}
    .rac-photo {width:86px!important;}
    .rac-photo img {width:84px!important;height:auto!important;}
    .rac-row {font-size:14px!important;}
  }
  @media only screen and (max-width:355px) {
    .rac-photo {width:70px!important;}
    .rac-photo img {width:68px!important;}
  }
</style>
</head>
<body style="margin:0;padding:0;background:#fbfbfb;color:#141414;font-family:Arial,Helvetica,sans-serif;">
<table ${table} bgcolor="#fbfbfb"><tr><td align="center" style="padding:0 4px 20px;">
<!--[if mso]><table role="presentation" width="768" align="center"><tr><td><![endif]-->
<table ${table} align="center" bgcolor="#ffffff" style="max-width:768px;table-layout:fixed;${card}">
  <tr><td bgcolor="#142c4e" style="border-radius:11px 11px 0 0;border-bottom:5px solid #ffd400;padding:22px 20px 20px;color:#ffffff;">
    <div style="font-size:24px;line-height:30px;font-weight:bold;">UNITHOR</div>
    <div style="font-size:12px;line-height:16px;padding-top:4px;color:#dce3ef;">RENT A CAR</div>
  </td></tr>
  <tr><td class="rac-pad" style="padding:20px;font-size:16px;line-height:26px;">
    <table ${table}><tr><td align="center" bgcolor="#fff1f0" style="border-radius:8px;padding:18px 6px;color:#b41e1b;">
      <div aria-hidden="true" style="width:16px;height:16px;line-height:16px;border:2px solid #b41e1b;border-radius:50%;font-size:14px;font-weight:bold;margin:0 auto;">!</div>
      <h1 style="font-size:20px;line-height:24px;margin:8px 0;">RESERVA NO CONFIRMADA</h1>
      <div style="font-size:16px;line-height:22px;color:#92211d;">Pendiente de abono</div>
    </td></tr></table>
    <p style="margin:17px 0 15px;font-weight:bold;">Hola, ${escapeHtml(name)}:</p>
    <p style="margin:0;">${intro}<br>${prompt}</p>
    <table ${table}><tr>
      <td style="${section}">Solicitud de reserva</td>
      <td align="right" style="color:${muted};font-size:16px;line-height:22px;">${escapeHtml(code)}</td>
    </tr></table>
    <table ${table} style="${card}"><tr><td style="padding:12px;">
      <table ${table} style="table-layout:fixed;"><tr>
        ${imageCid ? `<td class="rac-photo" width="122" valign="middle">
          <img src="cid:${escapeHtml(imageCid)}" width="118" height="88" alt="Imagen referencial de ${escapeHtml(category || vehicle)}"
            style="display:block;border:1px solid #f0f0f0;border-radius:16px;color:#555555;font-size:12px;line-height:16px;">
        </td>` : ''}
        <td valign="middle" style="padding-left:${imageCid ? 6 : 0}px;font-size:14px;line-height:23px;">
          <div style="font-size:16px;line-height:26px;font-weight:bold;">${escapeHtml(vehicle)}</div>
          ${category ? `<div style="color:${muted};">${escapeHtml(category)}</div>` : ''}
          <div>${escapeHtml(duration)}</div>
        </td>
      </tr></table>
      <div style="height:24px;line-height:24px;font-size:1px;">&nbsp;</div>
      <table ${table} style="${line}table-layout:fixed;"><tr>${stops.map(scheduleCell).join('')}</tr></table>
    </td></tr></table>
    <div style="${section}">Resumen de pago</div>
    <table ${table} style="${card}"><tr><td style="padding:10px 16px 16px;">
      <table ${table}>
        ${payments.map(([label, value]) => `<tr>
          <td class="rac-row" style="font-size:16px;color:${muted};line-height:22px;padding:8px 8px 8px 0;">${label}</td>
          <td class="rac-row" align="right" style="font-size:16px;font-weight:bold;white-space:nowrap;">${value}</td>
        </tr>`).join('')}
      </table>
      <div style="height:12px;line-height:12px;font-size:1px;">&nbsp;</div>
      <table ${table} style="${line}"><tr><td style="padding-top:20px;">
        <table ${table}><tr><td align="center" bgcolor="#f0f4fa" style="padding:12px 6px;border-radius:8px;color:#142c4e;">
          <div style="font-size:14px;line-height:20px;">MONTO A PAGAR PARA CONFIRMAR</div>
          <div style="font-size:24px;line-height:30px;padding-top:6px;font-weight:bold;">${due}</div>
        </td></tr></table>
      </td></tr></table>
    </td></tr></table>
    <div style="${section}">${heading}</div>
    ${message.split('\n\n').map((paragraph) => `<p style="margin:0 0 12px;">${escapeHtml(paragraph)}</p>`).join('')}
    <div style="${line}padding-top:14px;font-size:14px;color:#142c4e;"><strong>UNITHOR</strong> &middot; Rent a Car</div>
  </td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body>
</html>`;
  return { subject, text, html };
}
