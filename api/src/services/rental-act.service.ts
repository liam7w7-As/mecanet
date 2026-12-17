import { createHash, randomUUID } from 'node:crypto';

import { getRentalPayableAmount, getRentalPayableTotal, RENTAL_NO_SHOW_MS, rentalActSignatureSchema, rentalActWriteSchema, toRentalLocalTime } from '@unithor/shared';
import sharp from 'sharp';

import { readStoredFile, removeStoredFile, storeFile } from './file-storage.service.js';
import { hashRentalSignedSnapshot, prepareRentalSignature } from './rental-signature.service.js';
import { sequelize } from '../config/database.js';
import { env } from '../config/env.js';
import { RentalBooking } from '../models/Rental.js';
import { RentalAct, RentalActPhoto } from '../models/RentalAct.js';
import { RentalContract } from '../models/RentalContract.js';
import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';

import type { RentalActPdfSnapshot } from './rental-pdf-snapshot.js';
import type { RentalActDetail, RentalActExtra, RentalActFields, RentalActSignatureInput, RentalActStage, RentalActWrite } from '@unithor/shared';
import type { Transaction } from 'sequelize';

const actWhere = (reservationId: number, stage: RentalActStage) => ({ reservationId, stage });
const revisionError = () => ApiError.conflict(
  'El acta cambió. Vuelve a abrirla y revisa sus datos antes de guardar.', 'RENTAL_ACT_REVISION',
);
const lockBooking = async (id: number, transaction: Transaction): Promise<RentalBooking> => {
  const booking = await RentalBooking.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  if (!booking) throw ApiError.notFound('No se encontró la reserva');
  return booking;
};
const findAct = (id: number, stage: RentalActStage, transaction: Transaction) => RentalAct.findOne({
  where: actWhere(id, stage), transaction, lock: transaction.LOCK.UPDATE,
});
const photosFor = (id: number, stage: RentalActStage, transaction: Transaction) => RentalActPhoto.findAll({
  where: actWhere(id, stage), order: [['slot', 'ASC']], transaction,
});

const bookingExtras = (booking: RentalBooking): RentalActExtra[] => {
  const extras: RentalActExtra[] = (booking.detalle.adicionales ?? [])
    .filter((charge) => charge.categoria === 'extra')
    .map((charge) => ({ id: charge.conceptoId, nombre: charge.nombre, cantidad: charge.cantidad, estado: 'entregado', notas: '' }));
  if (booking.detalle.cargos.extra !== undefined && !extras.some(({ id }) => id === 'extra')) {
    extras.push({ id: 'extra', nombre: booking.detalle.cargoNombres?.extra ?? 'Extra', cantidad: 1, estado: 'entregado', notas: '' });
  }
  return extras;
};

const deliveryFields = async (booking: RentalBooking, transaction: Transaction) => {
  const delivery = await RentalAct.findOne({ where: actWhere(booking.id, 'entrega'), transaction });
  return delivery?.campos ?? null;
};

const initialFields = async (booking: RentalBooking, stage: RentalActStage, transaction: Transaction): Promise<RentalActFields> => {
  const contract = await RentalContract.findByPk(booking.id, { transaction });
  const delivery = stage === 'devolucion' ? await deliveryFields(booking, transaction) : null;
  const extras = delivery?.extras ?? bookingExtras(booking);
  return {
    fecha: (stage === 'entrega' ? booking.entregadoAt ?? booking.retiroAt : booking.devueltoAt ?? booking.devolucionAt).toISOString(),
    kilometraje: stage === 'entrega' ? contract?.campos.kilometrajeSalida ?? null : null,
    combustible: delivery?.combustible ?? contract?.campos.combustibleSalida ?? '',
    estadoGeneral: '', observaciones: stage === 'devolucion' ? booking.cierreDevolucion?.notas ?? '' : booking.detalle.notas,
    entregadoPor: stage === 'devolucion' ? contract?.campos.nombre ?? booking.detalle.nombre : '',
    recibidoPor: stage === 'entrega' ? contract?.campos.nombre ?? booking.detalle.nombre : delivery?.entregadoPor ?? '',
    extras: extras.map((extra) => ({ ...extra, estado: stage === 'entrega' ? 'entregado' : 'devuelto', notas: '' })),
  };
};

/** Also used for pending PDF previews; confirmed PDFs always use the saved snapshot. */
export const getRentalActSnapshot = async (booking: RentalBooking, transaction?: Transaction): Promise<RentalActPdfSnapshot> => {
  const contract = await RentalContract.findByPk(booking.id, { transaction });
  const fields = contract?.campos;
  const detail = booking.detalle;
  const payable = contract?.tipo === 'convenio' || booking.agreementClientId ? { ...detail, impuestos: undefined } : detail;
  const surcharge = booking.cierreDevolucion?.recargo ?? 0;
  const waived = booking.cierreDevolucion?.exoneracion?.monto ?? 0;
  const total = getRentalPayableTotal(payable);
  // Use the same combined net base as the balance, including IVA rounding.
  const recargo = getRentalPayableAmount(payable, detail.total + surcharge) - total;
  const totalFinal = getRentalPayableAmount(payable, detail.total + surcharge - waived);
  return {
    codigo: `RAC-${toRentalLocalTime(booking.createdAt).slice(2, 4)}-${booking.id}`,
    patente: booking.patente, vehiculo: detail.vehiculo,
    categoriaRentacar: detail.categoriaRentacar, categoriaRentacarNombre: detail.categoriaRentacarNombre,
    cliente: fields?.nombre ?? detail.nombre, rut: fields?.rut ?? detail.rut,
    email: fields?.email ?? detail.email, telefono: fields?.telefono ?? detail.telefono,
    retiroAt: booking.retiroAt.toISOString(), devolucionAt: booking.devolucionAt.toISOString(),
    precioDiario: detail.precioDiario, total, recargo, totalFinal,
    ...(detail.uf ? { uf: detail.uf } : {}),
  };
};

const signatureBinding = async (booking: RentalBooking, act: RentalAct, transaction: Transaction, photos?: RentalActPhoto[]): Promise<string> => {
  const snapshot: RentalActPdfSnapshot | null = act.estado === 'confirmada' ? act.snapshot : await getRentalActSnapshot(booking, transaction);
  if (!snapshot) throw ApiError.conflict('Falta el snapshot del acta firmada.', 'RENTAL_ACT_SIGNATURE_INVALID');
  // Preserve the original signature payload: category is newly saved display metadata.
  const { recargo: _recargo, totalFinal: _totalFinal,
    categoriaRentacar: _category, categoriaRentacarNombre: _categoryName, ...header } = snapshot;
  return hashRentalSignedSnapshot({
    reservationId: booking.id, stage: act.stage, header, campos: act.campos,
    expectedPhotoSlots: [...act.expectedPhotoSlots].sort((a, b) => a - b),
    fotos: (photos ?? await photosFor(booking.id, act.stage, transaction)).map(({ slot, revision, storageKey, mimeType, sizeBytes }) =>
      ({ slot, revision, storageKey, mimeType, sizeBytes })),
  });
};
const signaturePrefix = (act: RentalAct, binding: string) =>
  `rental-acts/${act.reservationId}/${act.stage}/signatures/${act.revision}/${binding}/`;
const matchesSignatureBinding = async (booking: RentalBooking, act: RentalAct, transaction: Transaction, photos?: RentalActPhoto[]): Promise<boolean> =>
  Boolean(act.signatureStorageKey?.startsWith(signaturePrefix(act, await signatureBinding(booking, act, transaction, photos))));

const detailFor = async (
  booking: RentalBooking, stage: RentalActStage, act: RentalAct | null, transaction: Transaction,
): Promise<RentalActDetail> => {
  const photos = await photosFor(booking.id, stage, transaction);
  const signed = act?.signedAt && act.signerName && act.signatureStorageKey && act.signatureSha256
    && (act.estado === 'confirmada' || await matchesSignatureBinding(booking, act, transaction, photos));
  return {
    reservationId: booking.id, stage, revision: act?.revision ?? 0, estado: act?.estado ?? 'pendiente',
    campos: act?.campos ?? await initialFields(booking, stage, transaction),
    expectedPhotoSlots: act?.expectedPhotoSlots ?? [],
    fotos: photos.map((photo) => ({
      slot: photo.slot, revision: photo.revision, mimeType: photo.mimeType, sizeBytes: photo.sizeBytes,
      url: `/api/rent-a-car/reservations/${booking.id}/acts/${stage}/photos/${photo.slot}?revision=${photo.revision}`,
    })),
    snapshot: act?.snapshot ?? null, confirmedAt: act?.confirmedAt?.toISOString() ?? null,
    confirmedBy: act?.confirmedBy ?? null, maxPhotos: 9, maxFileSizeMb: env.MAX_INSPECTION_PHOTO_SIZE_MB,
    ...(signed && act ? {
      firma: { signedAt: act.signedAt!.toISOString(), nombre: act.signerName!, sha256: act.signatureSha256!,
        url: `/api/rent-a-car/reservations/${booking.id}/acts/${stage}/signature?sha256=${act.signatureSha256}` },
    } : {}),
  };
};

export const getRentalAct = async (id: number, stage: RentalActStage, transaction?: Transaction): Promise<RentalActDetail> => {
  const read = async (tx: Transaction) => detailFor(await lockBooking(id, tx), stage, await findAct(id, stage, tx), tx);
  return transaction ? read(transaction) : sequelize.transaction(read);
};

const assertDraft = (act: RentalAct | null): void => {
  if (act?.estado === 'confirmada') {
    throw ApiError.conflict('El acta está confirmada y no admite cambios.', 'RENTAL_ACT_CONFIRMED');
  }
};
const assertEditable = (booking: RentalBooking, stage: RentalActStage, act: RentalAct | null): void => {
  assertDraft(act);
  const expired = !booking.entregadoAt && booking.depositoConfirmadoAt && booking.retiroAt.getTime() + RENTAL_NO_SHOW_MS <= Date.now();
  if (booking.canceladoAt || booking.devueltoAt || booking.noShowAt || expired || (stage === 'devolucion' && !booking.entregadoAt)) {
    throw ApiError.conflict('El estado de la reserva no permite modificar esta acta.', 'RENTAL_ACT_LIFECYCLE');
  }
};

/** All mutations lock the booking first, including callers that already hold that lock. */
export const assertRentalActRevision = async (id: number, stage: RentalActStage, revision: number, transaction: Transaction): Promise<void> => {
  const booking = await lockBooking(id, transaction);
  const act = await findAct(id, stage, transaction);
  if ((act?.revision ?? 0) !== revision) throw revisionError();
  // Preparing a pending delivery act must not register a historical delivery twice.
  assertEditable(booking, stage, act);
  if (stage === 'entrega' && booking.entregadoAt) {
    throw ApiError.conflict('La entrega ya fue registrada.', 'RENTAL_ACT_LIFECYCLE');
  }
};

const validateFields = async (booking: RentalBooking, stage: RentalActStage, fields: RentalActFields, transaction: Transaction): Promise<void> => {
  const permitted = stage === 'entrega' ? ['entregado', 'observado'] : ['devuelto', 'faltante', 'observado'];
  if (fields.extras.some(({ estado }) => !permitted.includes(estado))) {
    throw ApiError.unprocessable('Revisa el estado de los extras para esta etapa.');
  }
  if (stage !== 'devolucion') return;
  const delivery = await deliveryFields(booking, transaction);
  const expected = delivery?.extras ?? bookingExtras(booking);
  for (const extra of expected) {
    const returned = fields.extras.find(({ id }) => id === extra.id);
    if (!returned || returned.nombre !== extra.nombre || returned.cantidad !== extra.cantidad) {
      throw ApiError.unprocessable('Conserva el identificador, nombre y cantidad de cada extra entregado.', { id: extra.id }, 'RENTAL_ACT_EXTRAS');
    }
  }
  const contract = await RentalContract.findByPk(booking.id, { transaction });
  const departureKm = delivery?.kilometraje ?? contract?.campos.kilometrajeSalida ?? null;
  if (departureKm !== null && fields.kilometraje !== null && fields.kilometraje < departureKm) {
    throw ApiError.unprocessable('El kilometraje de devolución no puede ser menor al de entrega.', undefined, 'RENTAL_ACT_KILOMETRAJE');
  }
};

const createDraft = async (booking: RentalBooking, stage: RentalActStage, actor: number | null, transaction: Transaction) => RentalAct.create({
  reservationId: booking.id, stage, revision: 0, estado: 'pendiente', campos: await initialFields(booking, stage, transaction),
  expectedPhotoSlots: [], snapshot: null, confirmedAt: null, confirmedBy: null, updatedBy: actor,
  signedAt: null, signerName: null, signatureStorageKey: null, signatureSha256: null,
}, { transaction });

const unsigned = { signedAt: null, signerName: null, signatureStorageKey: null, signatureSha256: null };
const assertPhotosComplete = async (act: RentalAct, transaction: Transaction): Promise<void> => {
  const photos = await photosFor(act.reservationId, act.stage, transaction);
  const missing = act.expectedPhotoSlots.filter((slot) => !photos.some((photo) => photo.slot === slot));
  if (missing.length || photos.some(({ slot }) => !act.expectedPhotoSlots.includes(slot))) {
    throw ApiError.unprocessable('Completa las fotos seleccionadas antes de firmar o confirmar el acta.', { missingSlots: missing }, 'RENTAL_ACT_PHOTOS_PENDING');
  }
};
const assertSignedContent = async (booking: RentalBooking, act: RentalAct | null, transaction: Transaction): Promise<void> => {
  if (act) await assertPhotosComplete(act, transaction);
  if (!act?.signedAt || !act.signerName?.trim() || !act.signatureStorageKey || !/^[a-f0-9]{64}$/.test(act.signatureSha256 ?? '')) {
    throw ApiError.unprocessable('El cliente debe firmar la versión guardada del acta.', undefined, 'RENTAL_ACT_SIGNATURE_REQUIRED');
  }
  if (!await matchesSignatureBinding(booking, act, transaction)) {
    throw ApiError.conflict('La reserva o el acta cambió desde la firma. Revisa los datos y vuelve a firmar.', 'RENTAL_ACT_SIGNATURE_STALE');
  }
  const bytes = await readStoredFile(act.signatureStorageKey, 'No se encontró la firma del acta.');
  if (createHash('sha256').update(bytes).digest('hex') !== act.signatureSha256) {
    throw ApiError.conflict('La firma del acta no es válida. Vuelve a firmar.', 'RENTAL_ACT_SIGNATURE_INVALID');
  }
};

/** Read guard for actual operations and financial closure; confirmed acts use their frozen snapshot. */
export const assertRentalActSigned = async (id: number, stage: RentalActStage, transaction: Transaction): Promise<void> => {
  const booking = await lockBooking(id, transaction);
  const act = await findAct(id, stage, transaction);
  await assertSignedContent(booking, act, transaction);
};

/** Signing changes the revision; any later fields/photo mutation clears this signature. */
export const saveRentalActSignature = async (
  id: number, stage: RentalActStage, input: RentalActSignatureInput, actor: number,
): Promise<RentalActDetail> => {
  const parsed = rentalActSignatureSchema.safeParse(input);
  if (!parsed.success) throw ApiError.unprocessable('Revisa la firma y el nombre del cliente.', parsed.error.flatten());
  const { revision, firma, nombre } = parsed.data;
  const { bytes, sha256 } = await prepareRentalSignature(firma);
  let storageKey = '';
  let result: { detail: RentalActDetail; oldKey: string | null };
  try {
    result = await sequelize.transaction(async (transaction) => {
      const booking = await lockBooking(id, transaction);
      const act = await findAct(id, stage, transaction);
      assertEditable(booking, stage, act);
      if ((act?.revision ?? 0) !== revision) throw revisionError();
      if (!act) throw ApiError.unprocessable('Guarda los campos y fotos antes de firmar el acta.', undefined, 'RENTAL_ACT_SAVE_REQUIRED');
      await validateFields(booking, stage, act.campos, transaction);
      await assertPhotosComplete(act, transaction);
      const binding = await signatureBinding(booking, act, transaction);
      storageKey = `rental-acts/${id}/${stage}/signatures/${revision + 1}/${binding}/${randomUUID()}.png`;
      await storeFile(storageKey, bytes, 'image/png');
      const oldKey = act.signatureStorageKey;
      await act.update({ signedAt: new Date(Math.floor(Date.now() / 1000) * 1000), signerName: nombre,
        signatureStorageKey: storageKey, signatureSha256: sha256, revision: revision + 1, updatedBy: actor }, { transaction });
      return { detail: await detailFor(booking, stage, act, transaction), oldKey };
    });
  } catch (error) {
    if (storageKey) await removeStoredFile(storageKey, false);
    throw error;
  }
  if (result.oldKey) await removeStoredFile(result.oldKey, false);
  return result.detail;
};

export const readRentalActSignature = async (id: number, stage: RentalActStage) => {
  const act = await RentalAct.findOne({ where: actWhere(id, stage) });
  if (!act?.signedAt || !act.signatureStorageKey || !act.signatureSha256) throw ApiError.notFound('No se encontró la firma del acta.');
  const bytes = await readStoredFile(act.signatureStorageKey, 'No se encontró la firma del acta.');
  if (createHash('sha256').update(bytes).digest('hex') !== act.signatureSha256) {
    throw ApiError.conflict('La firma del acta no es válida.', 'RENTAL_ACT_SIGNATURE_INVALID');
  }
  return { bytes, mimeType: 'image/png' };
};

export const saveRentalAct = async (id: number, stage: RentalActStage, input: RentalActWrite, actor: number): Promise<RentalActDetail> => {
  const parsed = rentalActWriteSchema.safeParse(input);
  if (!parsed.success) throw ApiError.unprocessable('Revisa los datos del acta.', parsed.error.flatten());
  const data = parsed.data;
  const result = await sequelize.transaction(async (transaction) => {
    const booking = await lockBooking(id, transaction);
    const current = await findAct(id, stage, transaction);
    assertEditable(booking, stage, current);
    if ((current?.revision ?? 0) !== data.revision) throw revisionError();
    const staffField = stage === 'entrega' ? 'entregadoPor' : 'recibidoPor';
    if (data.campos.responsableId && data.campos.responsableId !== current?.campos.responsableId) {
      const staff = await User.findByPk(data.campos.responsableId, { transaction, lock: transaction.LOCK.SHARE });
      if (!staff?.activo || (!staff.rentalStaff && staff.id !== actor)) {
        throw ApiError.badRequest('Selecciona un usuario activo de Rent a Car para el acta.');
      }
      data.campos[staffField] = staff.nombre;
    } else if (data.campos.responsableId && current) {
      data.campos[staffField] = current.campos[staffField];
    }
    await validateFields(booking, stage, data.campos, transaction);
    const photos = await photosFor(id, stage, transaction);
    const removed = photos.filter(({ slot }) => !data.expectedPhotoSlots.includes(slot));
    for (const photo of removed) await photo.destroy({ transaction });
    const act = current ?? await createDraft(booking, stage, actor, transaction);
    const signatureKey = act.signatureStorageKey;
    await act.update({ ...unsigned, campos: data.campos, expectedPhotoSlots: data.expectedPhotoSlots, revision: data.revision + 1, updatedBy: actor }, { transaction });
    return { detail: await detailFor(booking, stage, act, transaction), removedKeys: [...removed.map(({ storageKey }) => storageKey), ...(signatureKey ? [signatureKey] : [])] };
  });
  for (const key of result.removedKeys) await removeStoredFile(key, false);
  return result.detail;
};

/** Called AFTER the booking update, inside the caller's transaction. No booking state changes here. */
export const finalizeRentalActForBooking = async (
  booking: RentalBooking, stage: RentalActStage, actor: number | null, transaction: Transaction,
): Promise<RentalActDetail> => {
  await lockBooking(booking.id, transaction);
  const current = await findAct(booking.id, stage, transaction);
  if (current?.estado === 'confirmada') return detailFor(booking, stage, current, transaction);
  const actual = stage === 'entrega' ? booking.entregadoAt : booking.devueltoAt;
  if (!actual || !Number.isFinite(actual.getTime())) throw ApiError.unprocessable('Falta la fecha real de la operación.');
  await assertSignedContent(booking, current, transaction);
  const act = current!;
  await validateFields(booking, stage, act.campos, transaction);
  // Preserve the exact fields, photos and revision the client signed. The actual
  // operation time belongs to the booking; finalization only freezes its snapshot.
  await act.update({
    snapshot: await getRentalActSnapshot(booking, transaction), estado: 'confirmada',
    confirmedAt: new Date(Math.floor(Date.now() / 1000) * 1000), confirmedBy: actor, updatedBy: actor,
  }, { transaction });
  return detailFor(booking, stage, act, transaction);
};

const assertSlot = (slot: number): void => {
  if (!Number.isInteger(slot) || slot < 1 || slot > 9) throw ApiError.badRequest('El espacio de foto debe estar entre 1 y 9.');
};
const preparePhoto = async (file: Express.Multer.File): Promise<Buffer> => {
  const bytes = file.buffer;
  if (!bytes?.length || bytes.length > env.MAX_INSPECTION_PHOTO_SIZE_MB * 1024 * 1024) {
    throw ApiError.badRequest(`La foto debe pesar hasta ${env.MAX_INSPECTION_PHOTO_SIZE_MB} MB.`);
  }
  const mime = bytes.length >= 5 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff && bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9
    ? 'image/jpeg' : bytes.length >= 20 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      && bytes.subarray(-8).equals(Buffer.from([73, 69, 78, 68, 174, 66, 96, 130])) ? 'image/png'
      : bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
        && bytes.readUInt32LE(4) + 8 === bytes.length ? 'image/webp' : null;
  if (!mime || mime !== file.mimetype.toLowerCase()) throw ApiError.badRequest('La foto debe contener una imagen JPEG, PNG o WebP válida del tipo declarado.');
  try {
    return await sharp(bytes, { limitInputPixels: 36_000_000 }).rotate()
      .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
  } catch {
    throw ApiError.badRequest('No se pudo leer la foto. Usa una imagen JPEG, PNG o WebP de hasta 36 megapíxeles.');
  }
};

export const saveRentalActPhoto = async (
  id: number, stage: RentalActStage, slot: number, revision: number, file: Express.Multer.File, actor: number,
): Promise<RentalActDetail> => {
  assertSlot(slot);
  const bytes = await preparePhoto(file);
  const storageKey = `rental-acts/${id}/${stage}/${randomUUID()}.webp`;
  let result: { detail: RentalActDetail; oldKey?: string; signatureKey: string | null };
  try {
    await storeFile(storageKey, bytes, 'image/webp');
    result = await sequelize.transaction(async (transaction) => {
      const booking = await lockBooking(id, transaction);
      const current = await findAct(id, stage, transaction);
      assertEditable(booking, stage, current);
      if ((current?.revision ?? 0) !== revision) throw revisionError();
      if (!current?.expectedPhotoSlots.includes(slot)) {
        throw ApiError.unprocessable('Guarda primero la selección de fotos del acta.', undefined, 'RENTAL_ACT_PHOTO_NOT_PLANNED');
      }
      const existing = await RentalActPhoto.findOne({ where: { ...actWhere(id, stage), slot }, transaction });
      const oldKey = existing?.storageKey;
      const data = { storageKey, mimeType: 'image/webp', sizeBytes: bytes.length, uploadedBy: actor, revision: revision + 1 };
      if (existing) await existing.update(data, { transaction });
      else await RentalActPhoto.create({ ...data, reservationId: id, stage, slot }, { transaction });
      const signatureKey = current.signatureStorageKey;
      await current.update({ ...unsigned, revision: revision + 1, updatedBy: actor }, { transaction });
      return { detail: await detailFor(booking, stage, current, transaction), oldKey, signatureKey };
    });
  } catch (error: unknown) {
    await removeStoredFile(storageKey, false);
    throw error;
  }
  if (result.oldKey) await removeStoredFile(result.oldKey, false);
  if (result.signatureKey) await removeStoredFile(result.signatureKey, false);
  return result.detail;
};

export const deleteRentalActPhoto = async (
  id: number, stage: RentalActStage, slot: number, revision: number, actor: number,
): Promise<RentalActDetail> => {
  assertSlot(slot);
  const result = await sequelize.transaction(async (transaction) => {
    const booking = await lockBooking(id, transaction);
    const current = await findAct(id, stage, transaction);
    assertEditable(booking, stage, current);
    if ((current?.revision ?? 0) !== revision) throw revisionError();
    if (!current) throw ApiError.notFound('No se encontró la foto seleccionada.');
    const photo = await RentalActPhoto.findOne({ where: { ...actWhere(id, stage), slot }, transaction });
    const oldKey = photo?.storageKey;
    if (photo) await photo.destroy({ transaction });
    const signatureKey = current.signatureStorageKey;
    await current.update({ ...unsigned, revision: revision + 1, expectedPhotoSlots: current.expectedPhotoSlots.filter((entry) => entry !== slot), updatedBy: actor }, { transaction });
    return { detail: await detailFor(booking, stage, current, transaction), oldKey, signatureKey };
  });
  if (result.oldKey) await removeStoredFile(result.oldKey, false);
  if (result.signatureKey) await removeStoredFile(result.signatureKey, false);
  return result.detail;
};

export const readRentalActPhoto = async (id: number, stage: RentalActStage, slot: number) => {
  assertSlot(slot);
  const photo = await RentalActPhoto.findOne({ where: { ...actWhere(id, stage), slot } });
  if (!photo) throw ApiError.notFound('No se encontró la foto del acta.');
  return { mimeType: photo.mimeType, bytes: await readStoredFile(photo.storageKey, 'No se encontró la foto del acta.') };
};
