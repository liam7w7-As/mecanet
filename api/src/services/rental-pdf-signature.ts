import { createHash } from 'node:crypto';

import { hashRentalSignedSnapshot } from './rental-signature.service.js';
import { ApiError } from '../utils/ApiError.js';

import type { RentalActDetail, RentalContractDetail, RentalContractSignedSnapshot } from '@unithor/shared';

export interface RentalPdfSignature {
  png: Buffer;
  signedAt: string;
  nombre: string;
  sha256: string;
  documentHash?: string;
}

interface StoredSignature {
  signedAt: Date | string | null;
  signatureStorageKey: string | null;
  signatureSha256: string | null;
}

const invalidSignature = () => ApiError.conflict('No se pudo verificar la firma guardada del documento.', 'RENTAL_PDF_SIGNATURE');
const hashPattern = /^[a-f0-9]{64}$/i;
const pngHeader = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

/** The key stays on the server. Public URLs (including firma.url) are never fetched or printed. */
const readSignature = async (
  row: StoredSignature, nombre: string, documentHash?: string,
): Promise<RentalPdfSignature> => {
  const instant = row.signedAt ? new Date(row.signedAt) : null;
  if (!instant || !Number.isFinite(instant.getTime()) || !nombre.trim()
    || !row.signatureStorageKey || !row.signatureSha256 || !hashPattern.test(row.signatureSha256)) throw invalidSignature();
  // Signing dependencies are deliberately lazy: importing a draft PDF must not initialize storage or Sequelize models.
  const { readStoredFile } = await import('./file-storage.service.js');
  const png = await readStoredFile(row.signatureStorageKey, 'No se encontró la imagen de la firma.');
  const sha256 = createHash('sha256').update(png).digest('hex');
  if (sha256 !== row.signatureSha256.toLowerCase() || !png.subarray(0, 8).equals(pngHeader)) throw invalidSignature();
  return {
    png, signedAt: instant.toISOString(), nombre, sha256,
    ...(documentHash ? { documentHash } : {}),
  };
};

const frozenContract = (value: unknown, reservationId: number): RentalContractSignedSnapshot => {
  let snapshot: RentalContractSignedSnapshot | null;
  try {
    snapshot = (typeof value === 'string' ? JSON.parse(value) : value) as RentalContractSignedSnapshot | null;
  } catch { snapshot = null; }
  if (!snapshot?.reserva?.detalle || snapshot.reserva.id !== reservationId || !snapshot.campos?.conductor
    || !Array.isArray(snapshot.campos.conductoresAdicionales) || typeof snapshot.campos.nombre !== 'string') {
    throw ApiError.conflict('Falta la copia inmutable del contrato firmado.', 'RENTAL_CONTRACT_SIGNED_SNAPSHOT');
  }
  return snapshot;
};

export const getRentalContractPdfSource = async (detail: RentalContractDetail) => {
  const expectsSignature = Boolean(detail.firma || detail.signedSnapshot)
    || (detail.estado !== undefined && detail.estado !== 'borrador' && detail.estado !== 'anulado');
  // Re-read even for a stale draft DTO: signing may have completed since that DTO was built.
  const { RentalContract } = await import('../models/RentalContract.js');
  const row = await RentalContract.findByPk(detail.reserva.id);
  if (!row?.signedAt) {
    if (expectsSignature) throw invalidSignature();
    return {
      reserva: detail.reserva, campos: detail.campos, revision: detail.revision,
      tipo: detail.tipo ?? 'normal', signature: null,
    };
  }
  // Only the persisted signing copy is authoritative, even if a caller supplies a different snapshot or reservation.
  const snapshot = frozenContract(row.signedSnapshot, detail.reserva.id);
  return {
    ...snapshot, revision: row.revision, tipo: row.tipo ?? 'normal',
    signature: await readSignature(row, snapshot.campos.nombre, hashRentalSignedSnapshot(snapshot)),
  };
};

export const getRentalActPdfSignature = async (act: RentalActDetail): Promise<RentalPdfSignature | null> => {
  const { RentalAct } = await import('../models/RentalAct.js');
  const row = await RentalAct.findOne({ where: { reservationId: act.reservationId, stage: act.stage } });
  if (!row?.signedAt) {
    if (act.firma) throw invalidSignature();
    return null;
  }
  if (row.revision !== act.revision || (act.firma && (row.signatureSha256?.toLowerCase() !== act.firma.sha256.toLowerCase()
    || new Date(row.signedAt).getTime() !== new Date(act.firma.signedAt).getTime()))) throw invalidSignature();
  return readSignature(row, row.signerName ?? '');
};
