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
const originalHash = (file: Express.Multer.File) => createHash('sha256').update(file.buffer).digest('hex');
const voucherEvidence = (result: RentalGuaranteeScanResult) => ({
  documento: result.documento === 'voucher' ? 'voucher' : 'desconocido',
  montoLeido: result.documento === 'voucher' && positiveAmount(result.montoGarantia) ? result.montoGarantia : null,
});
type Evidence = ReturnType<typeof voucherEvidence>;

// Direct contracts have no reservation yet. Keep only the server's verdict, never the image or card fields.
const transferTtl = 10 * 60_000;
const maxPendingScans = 512;
const pendingScans = new Map<string, { evidence: Evidence; expires: number; timer: NodeJS.Timeout }>();

function takePending(key: string) {
  const entry = pendingScans.get(key);
  if (!entry) return;
  pendingScans.delete(key);
  clearTimeout(entry.timer);
  if (entry.expires > Date.now()) return entry.evidence;
}

export function rememberRentalGuaranteeVoucherScan(file: Express.Multer.File, result: RentalGuaranteeScanResult, actor: number) {
  const key = `${actor}:${originalHash(file)}`;
  takePending(key);
  if (pendingScans.size >= maxPendingScans) takePending(pendingScans.keys().next().value!);
  const timer = setTimeout(() => pendingScans.delete(key), transferTtl).unref();
  pendingScans.set(key, { evidence: voucherEvidence(result), expires: Date.now() + transferTtl, timer });
}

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

const scanEvidence = (reservationId: number, revision: number, sha256Original: string, transaction?: Transaction) =>
  RentalContractEvent.findOne({
    where: { reservationId, kind: scanKind, 'detail.version': 1,
      'detail.sha256Original': sha256Original, [Op.or]: [
        { 'detail.revisionDocumento': revision }, { 'detail.revisionDocumentoSiguiente': revision },
      ] },
    order: [['id', 'DESC']], transaction,
  });

export async function transferRentalGuaranteeVoucherScan(reservationId: number, file: Express.Multer.File,
  uploadedRevision: number, actor: number): Promise<void> {
  if (!pendingScans.size || !Number.isSafeInteger(uploadedRevision) || uploadedRevision < 1) return;
  const hash = originalHash(file);
  // Consume synchronously after a successful upload, before any concurrent request can claim it.
  const evidence = takePending(`${actor}:${hash}`);
  if (evidence) await recordVoucherEvidence(reservationId, hash, evidence, actor, uploadedRevision);
}

/** Called exclusively with the server scanner result, never with request body amounts/flags. */
export async function recordRentalGuaranteeVoucherScan(reservationId: number, file: Express.Multer.File | undefined,
  tipo: RentalGuaranteeScanType, result: RentalGuaranteeScanResult, actor: number): Promise<void> {
  if (tipo !== 'voucher') return;
  if (!file?.buffer.length) throw ApiError.badRequest('Selecciona la foto del voucher de garantía.');
  await recordVoucherEvidence(reservationId, originalHash(file), voucherEvidence(result), actor);
}

async function recordVoucherEvidence(reservationId: number, sha256Original: string, evidence: Evidence, actor: number,
  uploadedRevision?: number): Promise<void> {
  await sequelize.transaction(async (transaction) => {
    // Serialize with upload/retention using their booking -> document lock order.
    const booking = await RentalBooking.findByPk(reservationId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!booking) throw ApiError.notFound('No se encontró la reserva');
    const document = await currentVoucher(reservationId, transaction);
    const uploaded = document ? await uploadEvidence(document, transaction) : null;
    const samePhoto = document && uploaded?.detail.sha256Original === sha256Original;
    if (uploadedRevision !== undefined) {
      // Never transfer across a concurrent replacement or supersede a reservation-specific scan.
      if (!samePhoto || document.revision !== uploadedRevision || uploaded?.actorId !== actor
        || await scanEvidence(reservationId, uploadedRevision, sha256Original, transaction)) return;
    }
    // Only a fresh reservation scan can also cover the immediately following upload of the same photo.
    const revisionDocumento = samePhoto ? document.revision : (document?.revision ?? 0) + 1;
    await RentalContractEvent.create({ reservationId, kind: scanKind, actorId: actor, detail: {
      version: 1, sha256Original, revisionDocumento,
      ...(samePhoto && uploadedRevision === undefined ? { revisionDocumentoSiguiente: document.revision + 1 } : {}),
      ...evidence,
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
  const scan = await scanEvidence(reservationId, document.revision, sha256Original, transaction);
  if (!scan) return pending;
  const amount = scan.detail.montoLeido;
  if (scan.detail.documento !== 'voucher' || !positiveAmount(amount)) return { ...pending, estado: 'ilegible' };
  return { ...pending, estado: positiveAmount(expectedAmount) && amount === expectedAmount ? 'coincide' : 'diferente', montoLeido: amount };
}
