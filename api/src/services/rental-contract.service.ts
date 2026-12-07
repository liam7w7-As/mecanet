import { randomUUID } from 'node:crypto';

import { isPrivateRentalDocument } from '@unithor/shared';
import sharp from 'sharp';

import { readStoredFile, removeStoredFile, storeFile } from './file-storage.service.js';
import { detectDocumentFile } from './fleet-document.service.js';
import { getRentalBooking, serializeRentalBooking } from './rental.service.js';
import { sequelize } from '../config/database.js';
import { env } from '../config/env.js';
import { Client } from '../models/Client.js';
import { RentalBooking } from '../models/Rental.js';
import { RentalContract, RentalDocument } from '../models/RentalContract.js';
import { ApiError } from '../utils/ApiError.js';

import type { RentalContractDetail, RentalContractFields, RentalContractWrite, RentalDocumentInfo, RentalDocumentType } from '@unithor/shared';
import type { Transaction } from 'sequelize';

const lockReservation = async (id: number, transaction: Transaction) => {
  const row = await RentalBooking.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  if (!row) throw ApiError.notFound('No se encontró la reserva');
  return row;
};

export const initialRentalContractFields = async (booking: RentalBooking, transaction?: Transaction): Promise<RentalContractFields> => {
  const { nombre, rut, email, telefono, notas } = booking.detalle;
  const client = booking.clientId ? await Client.findByPk(booking.clientId, { attributes: ['direccion'], transaction }) : null;
  return {
    nombre, rut, email, telefono, domicilio: client?.direccion?.slice(0, 220) ?? '',
    conductor: { nombre, licencia: '', clase: '', vencimiento: '' }, conductoresAdicionales: [],
    kilometrajeSalida: null, combustibleSalida: '', montoGarantia: null, ultimosCuatro: '',
    autorizacion: '', notas, condiciones: '',
  };
};

const serializeDocument = (document: RentalDocument): RentalDocumentInfo => ({
  tipo: document.tipo, mimeType: document.mimeType, sizeBytes: document.sizeBytes, revision: document.revision,
  updatedAt: document.updatedAt.toISOString(),
});

export const getRentalContract = async (id: number, privateDocuments: boolean): Promise<RentalContractDetail> => {
  const booking = await getRentalBooking(id);
  const [contract, documents] = await Promise.all([
    RentalContract.findByPk(id),
    RentalDocument.findAll({ where: { reservationId: id } }),
  ]);
  return {
    reserva: serializeRentalBooking(booking),
    campos: contract?.campos ?? await initialRentalContractFields(booking),
    revision: contract?.revision ?? 0,
    updatedAt: contract?.updatedAt.toISOString() ?? null,
    documentos: documents.filter(({ tipo }) => privateDocuments || !isPrivateRentalDocument(tipo)).map(serializeDocument),
    maxFileSizeMb: env.MAX_FLEET_DOCUMENT_SIZE_MB,
  };
};

export const saveRentalContract = async (id: number, input: RentalContractWrite, actor: number) => {
  return sequelize.transaction(async (transaction) => {
    await lockReservation(id, transaction);
    const current = await RentalContract.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if ((current?.revision ?? 0) !== input.revision) {
      throw ApiError.conflict('Otro usuario guardó una versión más reciente. Vuelve a abrir el contrato antes de guardar.', 'RENTAL_CONTRACT_REVISION');
    }
    const data = { campos: input.campos, updatedBy: actor, revision: input.revision + 1 };
    const saved = current ? await current.update(data, { transaction }) :
      await RentalContract.create({ ...data, reservationId: id }, { transaction });
    return { campos: saved.campos, revision: saved.revision, updatedAt: saved.updatedAt.toISOString() };
  });
};

const prepareRentalDocument = async (file: Express.Multer.File) => {
  const type = detectDocumentFile(file.buffer);
  if (type.mimeType !== file.mimetype.toLowerCase()) throw ApiError.badRequest('El tipo del archivo no coincide con su contenido');
  if (type.extension === 'pdf') return { bytes: file.buffer, ...type };
  try {
    const bytes = await sharp(file.buffer, { limitInputPixels: 36_000_000 })
      .rotate().resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 90 }).toBuffer();
    return { bytes, mimeType: 'image/jpeg', extension: 'jpg' };
  } catch {
    throw ApiError.badRequest('No se pudo leer la foto. Vuelve a tomarla o elige un archivo JPG, PNG o WebP.');
  }
};

const lockDocument = async (id: number, tipo: RentalDocumentType, revision: number, transaction: Transaction) => {
  await lockReservation(id, transaction);
  const existing = await RentalDocument.findOne({
    where: { reservationId: id, tipo }, transaction, lock: transaction.LOCK.UPDATE,
  });
  if ((existing?.revision ?? 0) !== revision) {
    throw ApiError.conflict('El archivo cambió desde que abriste la ficha. Actualiza la lista y vuelve a intentarlo.');
  }
  return existing;
};

export const saveRentalDocument = async (
  id: number, tipo: RentalDocumentType, revision: number, file: Express.Multer.File, actor: number,
) => {
  await getRentalBooking(id);
  const prepared = await prepareRentalDocument(file);
  const storageKey = `rental-documents/${id}/${randomUUID()}.${prepared.extension}`;
  await storeFile(storageKey, prepared.bytes, prepared.mimeType);
  const result = await sequelize.transaction(async (transaction) => {
    const existing = await lockDocument(id, tipo, revision, transaction);
    const oldKey = existing?.storageKey;
    const data = {
      storageKey, mimeType: prepared.mimeType, sizeBytes: prepared.bytes.length, uploadedBy: actor,
      revision: revision + 1,
    };
    const document = existing ? await existing.update(data, { transaction }) :
      await RentalDocument.create({ ...data, reservationId: id, tipo }, { transaction });
    return { document: serializeDocument(document), oldKey };
  }).catch(async (error: unknown) => {
    await removeStoredFile(storageKey, false);
    throw error;
  });
  if (result.oldKey) await removeStoredFile(result.oldKey, false);
  return result.document;
};

export const readRentalDocument = async (id: number, tipo: RentalDocumentType) => {
  const document = await RentalDocument.findOne({ where: { reservationId: id, tipo } });
  if (!document) throw ApiError.notFound('No se encontró el documento');
  return {
    mimeType: document.mimeType, name: `${tipo}.${document.mimeType === 'application/pdf' ? 'pdf' : 'jpg'}`,
    bytes: await readStoredFile(document.storageKey, 'No se encontró el archivo del documento'),
  };
};
