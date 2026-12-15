import { createHash } from 'node:crypto';

import { Op } from 'sequelize';

import { sequelize } from '../config/database.js';
import { RentalBooking } from '../models/Rental.js';
import { RentalDocument } from '../models/RentalContract.js';
import { RentalContractEvent } from '../models/RentalContractFinance.js';
import { ApiError } from '../utils/ApiError.js';

import type { RentalGuaranteeScanResult, RentalGuaranteeScanType, RentalGuaranteeVoucherVerification } from '@unithor/shared';
import type { Transaction } from 'sequelize';

const scanKind = 'guarantee_voucher_scanned';
const hashPattern = /^[a-f0-9]{64}$/;
const positiveAmount = (amount: unknown): amount is number => typeof amount === 'number' && Number.isSafeInteger(amount) && amount > 0;

const currentVoucher = (reservationId: number, transaction?: Transaction) => RentalDocument.findOne({
  where: { reservationId, tipo: 'garantia_voucher' }, transaction,
  ...(transaction ? { lock: transaction.LOCK.UPDATE } : {}),
});

// Only the upload audit for this exact row/revision can attest the original bytes.
const uploadEvidence = (document: RentalDocument, transaction?: Transaction) => RentalContractEvent.findOne({
  where: { reservationId: document.reservationId, kind: 'document_saved',
    'detail.tipo': 'garantia_voucher', 'detail.revision': document.revision, 'detail.storageKey': document.storageKey },
  order: [['id', 'DESC']], transaction,
});

/** Called exclusively with the server scanner result, never with request body amounts/flags. */
export async function recordRentalGuaranteeVoucherScan(reservationId: number, file: Express.Multer.File | undefined,
  tipo: RentalGuaranteeScanType, result: RentalGuaranteeScanResult, actor: number): Promise<void> {
  if (tipo !== 'voucher') return;
  if (!file?.buffer.length) throw ApiError.badRequest('Selecciona la foto del voucher de garantía.');
  const sha256Original = createHash('sha256').update(file.buffer).digest('hex');
  await sequelize.transaction(async (transaction) => {
    // Serialize with upload/retention using their booking -> document lock order.
    const booking = await RentalBooking.findByPk(reservationId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!booking) throw ApiError.notFound('No se encontró la reserva');
    const document = await currentVoucher(reservationId, transaction);
    const uploaded = document ? await uploadEvidence(document, transaction) : null;
    // The UI scans a pending File before uploading it. If it is exactly the saved
    // photo, the fresh scan covers both this revision and the immediately next upload.
    // Evidence never covers any revision beyond that next upload.
    const samePhoto = document && uploaded?.detail.sha256Original === sha256Original;
    const revisionDocumento = samePhoto ? document.revision : (document?.revision ?? 0) + 1;
    await RentalContractEvent.create({ reservationId, kind: scanKind, actorId: actor, detail: {
      version: 1, sha256Original, revisionDocumento,
      ...(samePhoto ? { revisionDocumentoSiguiente: document.revision + 1 } : {}),
      documento: result.documento === 'voucher' ? 'voucher' : 'desconocido',
      montoLeido: result.documento === 'voucher' && positiveAmount(result.montoGarantia) ? result.montoGarantia : null,
    } }, { transaction });
  });
}

export async function getRentalGuaranteeVoucherVerification(reservationId: number, expectedAmount: number | null,
  transaction?: Transaction): Promise<RentalGuaranteeVoucherVerification> {
  const document = await currentVoucher(reservationId, transaction);
  const pending: RentalGuaranteeVoucherVerification = { estado: 'pendiente', montoLeido: null, revisionDocumento: document?.revision ?? null };
  if (!document) return pending;
  const uploaded = await uploadEvidence(document, transaction);
  const sha256Original = uploaded?.detail.sha256Original;
  if (typeof sha256Original !== 'string' || !hashPattern.test(sha256Original)) return pending;
  const scan = await RentalContractEvent.findOne({
    where: { reservationId, kind: scanKind, 'detail.version': 1,
      'detail.sha256Original': sha256Original, [Op.or]: [
        { 'detail.revisionDocumento': document.revision }, { 'detail.revisionDocumentoSiguiente': document.revision },
      ] },
    order: [['id', 'DESC']], transaction,
  });
  if (!scan) return pending;
  const amount = scan.detail.montoLeido;
  if (scan.detail.documento !== 'voucher' || !positiveAmount(amount)) return { ...pending, estado: 'ilegible' };
  return { ...pending, estado: positiveAmount(expectedAmount) && amount === expectedAmount ? 'coincide' : 'diferente', montoLeido: amount };
}
