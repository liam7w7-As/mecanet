import { createHash, randomUUID } from 'node:crypto';

import { toRentalLocalTime } from '@unithor/shared';
import { Transaction, UniqueConstraintError } from 'sequelize';

import { readStoredFile, removeStoredFile, storeFile } from './file-storage.service.js';
import { detectDocumentFile } from './fleet-document.service.js';
import { getRentalContractState } from './rental-contract-lifecycle.service.js';
import { sequelize } from '../config/database.js';
import { env } from '../config/env.js';
import { RentalBooking } from '../models/Rental.js';
import { RentalAgreementBillingPayment, RentalAgreementBillingPeriod } from '../models/RentalAgreementBilling.js';
import { RentalContract } from '../models/RentalContract.js';
import { ApiError } from '../utils/ApiError.js';

const DAY_MS = 86_400_000;
export const MAX_AGREEMENT_BILLING_AMOUNT = 999_999_999;
export const AGREEMENT_BILLING_BASE = '/agreements/:clientId/billing';
const toCivilDate = (date: Date) => toRentalLocalTime(date).slice(0, 10);

interface AgreementBillingDates {
  retiroAt: Date;
  devolucionAt: Date;
}

interface SchedulePeriod {
  desde: string;
  hasta: string;
  facturarAt: string;
  monto: number;
}

/** UTC is used as a calendar coordinate after converting the instants to Chilean civil dates. */
export function buildAgreementBillingSchedule(booking: AgreementBillingDates, monthlyPrice: number) {
  if (!Number.isSafeInteger(monthlyPrice) || monthlyPrice <= 0 || monthlyPrice > MAX_AGREEMENT_BILLING_AMOUNT) {
    throw ApiError.unprocessable('La tarifa mensual del convenio no es válida.');
  }
  const civilDate = (date: Date) => new Date(`${toCivilDate(date)}T00:00:00Z`);
  const start = civilDate(booking.retiroAt);
  const end = civilDate(booking.devolucionAt);
  if (!(end > start)) throw ApiError.unprocessable('El convenio debe abarcar al menos un día calendario.');

  const anchor = start.getUTCDate();
  const periods: SchedulePeriod[] = [];
  let total = 0;
  let from = start;
  for (let offset = 1; from < end; offset++) {
    const anniversary = new Date(start);
    anniversary.setUTCDate(1);
    anniversary.setUTCMonth(start.getUTCMonth() + offset + 1, 0);
    anniversary.setUTCDate(Math.min(anchor, anniversary.getUTCDate()));
    const until = end < anniversary ? end : anniversary;
    const days = (until.getTime() - from.getTime()) / DAY_MS;
    const fullDays = (anniversary.getTime() - from.getTime()) / DAY_MS;
    const amount = Math.round(monthlyPrice * days / fullDays);
    total += amount;
    if (total > MAX_AGREEMENT_BILLING_AMOUNT) throw ApiError.unprocessable('El importe del convenio supera el máximo permitido.');
    const hasta = until.toISOString().slice(0, 10);
    periods.push({ desde: from.toISOString().slice(0, 10), hasta, facturarAt: hasta, monto: amount });
    from = until;
  }
  return { periods, total };
}

/** The caller holds the booking lock and commits the schedule together with the signature. */
export async function createAgreementBillingSchedule(booking: RentalBooking, monthlyPrice: number, transaction: Transaction): Promise<number> {
  if (!booking.agreementClientId) throw ApiError.conflict('Selecciona el cliente del convenio antes de firmar.');
  const { periods, total } = buildAgreementBillingSchedule(booking, monthlyPrice);
  await RentalAgreementBillingPeriod.bulkCreate(periods.map((period) => ({ ...period, reservationId: booking.id })), { transaction });
  return total;
}

const paid = (payments: readonly { monto: number }[]) => payments.reduce((sum, payment) => sum + payment.monto, 0);

export async function getAgreementBillingTotals(reservationId: number, transaction?: Transaction) {
  const periods = await RentalAgreementBillingPeriod.findAll({
    where: { reservationId }, attributes: ['id', 'monto'],
    include: [{ association: 'payments', attributes: ['id', 'monto'] }], transaction,
  });
  return periods.reduce((totals, period) => {
    const pagado = paid(period.payments ?? []);
    totals.total += period.monto;
    totals.pagado += pagado;
    totals.saldo += Math.max(0, period.monto - pagado);
    return totals;
  }, { total: 0, pagado: 0, saldo: 0, periodCount: periods.length });
}

const periodNotFound = () => ApiError.notFound('No se encontró el período de facturación del convenio.');
function serializePeriod(clientId: number, period: RentalAgreementBillingPeriod, payments: RentalAgreementBillingPayment[], booking: RentalBooking) {
  const pagado = paid(payments);
  const saldo = Math.max(0, period.monto - pagado);
  const root = `/api/rent-a-car/agreements/${clientId}/billing/${period.id}`;
  const estado = booking.canceladoAt ? 'anulado' : saldo === 0 ? 'pagado' : pagado > 0 ? 'parcial' : period.invoiceFolio ? 'facturado' : 'pendiente';
  return {
    id: period.id, reservationId: period.reservationId, desde: period.desde, hasta: period.hasta,
    facturarAt: period.facturarAt, monto: period.monto, pagado, saldo, estado, entregadoAt: booking.entregadoAt?.toISOString() ?? null,
    ...(period.invoiceFolio && {
      factura: { folio: period.invoiceFolio, fecha: period.invoiceFecha, archivoUrl: period.invoiceStorageKey ? `${root}/invoice` : null },
    }),
    pagos: payments.map((payment) => ({
      id: payment.id, requestId: payment.requestId, monto: payment.monto, fecha: payment.fecha,
      metodo: payment.metodo, referencia: payment.referencia, comprobanteUrl: `${root}/payments/${payment.id}`,
    })),
  };
}

const bookingForClient = (clientId: number) => ({
  association: 'booking', required: true, where: { agreementClientId: clientId }, attributes: ['id', 'canceladoAt', 'entregadoAt'],
});

export async function listAgreementBilling(clientId: number) {
  const periods = await RentalAgreementBillingPeriod.findAll({
    include: [bookingForClient(clientId), { association: 'payments' }],
    order: [['desde', 'ASC'], ['id', 'ASC'], ['payments', 'fecha', 'ASC'], ['payments', 'id', 'ASC']],
  });
  return { items: periods.map((period) => serializePeriod(clientId, period, period.payments ?? [], period.booking!)) };
}

type InvoiceInput = { folio: string; fecha: string };
type PaymentInput = {
  requestId: string; monto: number; fecha: string; metodo: RentalAgreementBillingPayment['metodo']; referencia: string;
};

function prepareFile(bytes: Buffer, invoice: boolean) {
  if (bytes.length > env.MAX_FLEET_DOCUMENT_SIZE_MB * 1024 * 1024) {
    throw ApiError.badRequest(`El archivo supera el límite de ${env.MAX_FLEET_DOCUMENT_SIZE_MB} MB.`);
  }
  const type = detectDocumentFile(bytes);
  if (invoice && type.mimeType !== 'application/pdf') throw ApiError.badRequest('Adjunta la factura en formato PDF.');
  return { ...type, bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
}

type PreparedFile = ReturnType<typeof prepareFile>;

async function mutatePeriod(
  clientId: number, periodId: number,
  action: (context: {
    booking: RentalBooking; contract: RentalContract; period: RentalAgreementBillingPeriod;
    payments: RentalAgreementBillingPayment[]; transaction: Transaction; saveFile: (file: PreparedFile) => Promise<string>;
  }) => Promise<void>,
) {
  const initial = await RentalAgreementBillingPeriod.findOne({ where: { id: periodId }, include: [bookingForClient(clientId)] });
  if (!initial) throw periodNotFound();
  let storageKey: string | undefined;
  try {
    return await sequelize.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED }, async (transaction) => {
      // Match the contract finance lock order so settlement and period writes serialize.
      const lock = transaction.LOCK.UPDATE;
      const booking = await RentalBooking.findByPk(initial.reservationId, { transaction, lock });
      if (booking?.agreementClientId !== clientId) throw periodNotFound();
      const contract = await RentalContract.findByPk(booking.id, { transaction, lock });
      const period = await RentalAgreementBillingPeriod.findByPk(periodId, { transaction, lock });
      if (!period || period.reservationId !== booking.id || contract?.tipo !== 'convenio' || !contract.signedAt) throw periodNotFound();
      const payments = await RentalAgreementBillingPayment.findAll({
        where: { periodId }, order: [['fecha', 'ASC'], ['id', 'ASC']], transaction,
      });
      const saveFile = async (file: PreparedFile) => {
        storageKey = `rental-agreement-billing/${period.id}/${randomUUID()}.${file.extension}`;
        await storeFile(storageKey, file.bytes, file.mimeType);
        return storageKey;
      };
      await action({ booking, contract, period, payments, transaction, saveFile });
      return serializePeriod(clientId, period, payments, booking);
    });
  } catch (error) {
    if (storageKey) await removeStoredFile(storageKey, false);
    throw error;
  }
}

export async function registerAgreementInvoice(clientId: number, periodId: number, input: InvoiceInput, actor: number, bytes?: Buffer) {
  const file = bytes && prepareFile(bytes, true);
  return mutatePeriod(clientId, periodId, async ({ booking, contract, period, transaction, saveFile }) => {
    if (period.invoiceFolio) {
      if (period.invoiceFolio !== input.folio || period.invoiceFecha !== input.fecha
        || (file && period.invoiceSha256 && period.invoiceSha256 !== file.sha256)) {
        throw ApiError.conflict('El período ya tiene una factura registrada.');
      }
      if (!file || period.invoiceStorageKey) return;
    }
    if (!booking.entregadoAt || getRentalContractState(booking, contract) === 'anulado') {
      throw ApiError.conflict('Confirma la entrega del vehículo antes de registrar la factura.');
    }
    const today = toCivilDate(new Date());
    if (today < period.facturarAt) throw ApiError.conflict('El período aún no alcanza su fecha de facturación.');
    if (input.fecha < period.facturarAt || input.fecha > today) {
      throw ApiError.unprocessable('La fecha de la factura debe estar entre la fecha de facturación del período y hoy.');
    }
    if (!period.invoiceFolio) period.set({ invoiceFolio: input.folio, invoiceFecha: input.fecha, invoiceActorId: actor });
    if (file) period.set({ invoiceStorageKey: await saveFile(file), invoiceSha256: file.sha256 });
    await period.save({ transaction });
  });
}

const paymentConflict = () => ApiError.conflict('La solicitud de pago ya se utilizó.');

export async function recordAgreementBillingPayment(clientId: number, periodId: number, input: PaymentInput, actor: number, bytes: Buffer) {
  const file = prepareFile(bytes, false);
  const requestId = input.requestId.toLowerCase();
  try {
    return await mutatePeriod(clientId, periodId, async ({ booking, contract, period, payments, transaction, saveFile }) => {
      const previous = await RentalAgreementBillingPayment.findOne({ where: { requestId }, transaction });
      if (previous) {
        if (previous.periodId !== periodId || previous.actorId !== actor || previous.monto !== input.monto
          || previous.fecha !== input.fecha || previous.metodo !== input.metodo || previous.referencia !== input.referencia
          || previous.proofSha256 !== file.sha256) throw paymentConflict();
        return;
      }
      const state = getRentalContractState(booking, contract);
      if (!booking.entregadoAt || (state !== 'activo' && state !== 'devuelto_por_cobrar')) {
        throw ApiError.conflict('Registra la entrega del vehículo y verifica que el convenio siga abierto.');
      }
      if (!period.invoiceFolio || !period.invoiceFecha) {
        throw ApiError.conflict('Registra la factura del período antes de ingresar un pago.');
      }
      if (input.fecha < period.invoiceFecha || input.fecha > toCivilDate(new Date())) {
        throw ApiError.unprocessable('La fecha del pago debe estar entre la fecha de la factura y hoy.');
      }
      if (!Number.isSafeInteger(input.monto) || input.monto <= 0 || input.monto > period.monto - paid(payments)) {
        throw ApiError.unprocessable('El pago debe ser positivo y no puede superar el saldo del período.');
      }
      const payment = await RentalAgreementBillingPayment.create({
        ...input, requestId, periodId, actorId: actor, proofStorageKey: await saveFile(file),
        proofMimeType: file.mimeType, proofSha256: file.sha256,
      }, { transaction });
      payments.push(payment);
      payments.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id - b.id);
      await contract.update({ revision: contract.revision + 1, updatedBy: actor }, { transaction });
    });
  } catch (error) {
    // Different periods can race on the same request id without sharing a period lock.
    if (error instanceof UniqueConstraintError) throw paymentConflict();
    throw error;
  }
}

export async function readAgreementInvoiceFile(clientId: number, periodId: number) {
  const period = await RentalAgreementBillingPeriod.findOne({ where: { id: periodId }, include: [bookingForClient(clientId)] });
  if (!period?.invoiceStorageKey) throw ApiError.notFound('No se encontró el archivo de la factura.');
  return { bytes: await readStoredFile(period.invoiceStorageKey, 'No se encontró el archivo de la factura.'), mimeType: 'application/pdf', filename: 'factura.pdf' };
}

export async function readAgreementPaymentProof(clientId: number, periodId: number, paymentId: number) {
  const period = await RentalAgreementBillingPeriod.findOne({ where: { id: periodId }, include: [
    bookingForClient(clientId), { association: 'payments', where: { id: paymentId }, required: true },
  ] });
  const payment = period?.payments?.[0];
  if (!payment) throw ApiError.notFound('No se encontró el comprobante del pago.');
  const bytes = await readStoredFile(payment.proofStorageKey, 'No se encontró el comprobante del pago.');
  const extension = payment.proofStorageKey.split('.').at(-1);
  return { bytes, mimeType: payment.proofMimeType, filename: `comprobante.${extension}` };
}
