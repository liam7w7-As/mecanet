import { randomUUID } from 'node:crypto';
import path from 'node:path';

import { RENTAL_RESOURCE_TRIGGERS, rentalResourceInputSchema } from '@unithor/shared';
import { Transaction } from 'sequelize';

import { readStoredFile, removeStoredFile, storeFile } from './file-storage.service.js';
import { detectDocumentFile } from './fleet-document.service.js';
import { getReportBranding } from './reports/report-branding.js';
import { ReportDocument } from './reports/report-layout.js';
import { sequelize } from '../config/database.js';
import { env } from '../config/env.js';
import { RentalConfiguration } from '../models/RentalConfiguration.js';
import { RentalResource } from '../models/RentalResource.js';
import { ApiError } from '../utils/ApiError.js';

import type {
  RentalResource as ResourceRecord, RentalResourceAttachment, RentalResourceInput,
  RentalResourceList, RentalResourceTrigger,
} from '@unithor/shared';

const MAX_ATTACHMENT_BYTES = 18 * 1024 * 1024;
const MAX_STAGE_BYTES = 16 * 1024 * 1024;
const resourceKeyPattern = /^rental-resources\/[0-9a-f-]{36}\.(pdf|jpg|png|webp)$/;

const safeFilename = (original: string, extension: string): string => {
  const name = Array.from(path.posix.basename(original.replace(/\\/g, '/')).normalize('NFC'))
    .filter((character) => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127)
    .join('').replace(/["\u202a-\u202e\u2066-\u2069]/g, '').trim();
  const stem = name.replace(/\.(pdf|jpe?g|png|webp)$/i, '').replace(/^\.+/, '').trim();
  return `${Array.from(stem || 'documento').slice(0, 240).join('')}.${extension}`;
};

const prepareFile = (file: Express.Multer.File) => {
  if (!file.buffer.length || file.buffer.length > env.MAX_FLEET_DOCUMENT_SIZE_MB * 1024 * 1024) {
    throw ApiError.badRequest(`Selecciona un archivo de hasta ${env.MAX_FLEET_DOCUMENT_SIZE_MB} MB`);
  }
  const detected = detectDocumentFile(file.buffer);
  if (file.mimetype.toLowerCase() !== detected.mimeType) {
    throw ApiError.badRequest('El tipo declarado del archivo no coincide con su contenido');
  }
  return {
    filename: safeFilename(file.originalname, detected.extension),
    storageKey: `rental-resources/${randomUUID()}.${detected.extension}`,
    mimeType: detected.mimeType,
    sizeBytes: file.buffer.length,
  };
};

const toRecord = (row: RentalResource): ResourceRecord => ({
  id: row.id, revision: row.revision, nombre: row.nombre, categoria: row.categoria,
  envios: [...row.envios], activo: row.activo, filename: row.filename,
  mimeType: row.mimeType, sizeBytes: row.sizeBytes, updatedAt: row.updatedAt.toISOString(),
});

const requireRevision = (revision: number): void => {
  if (!Number.isSafeInteger(revision) || revision < 1) throw ApiError.badRequest('Indica la revisión actual del documento');
};

async function lockResourceWrites(transaction: Transaction): Promise<void> {
  const configuration = await RentalConfiguration.findByPk(1, { transaction, lock: Transaction.LOCK.UPDATE });
  if (!configuration) throw ApiError.internal('La configuración Rent a Car no está inicializada');
}

async function validateStageBudget(input: RentalResourceInput, sizeBytes: number, transaction: Transaction, currentId?: number): Promise<void> {
  if (!input.activo || !input.envios.length) return;
  const active = await RentalResource.findAll({ where: { activo: true }, transaction, lock: Transaction.LOCK.SHARE });
  for (const trigger of input.envios) {
    const total = active.reduce((sum, row) => sum + (row.id !== currentId && row.envios.includes(trigger) ? row.sizeBytes : 0), sizeBytes);
    if (total > MAX_STAGE_BYTES) {
      const stage = trigger === 'confirmacion' ? 'confirmación' : 'entrega';
      throw ApiError.unprocessable(
        `Los documentos activos para ${stage} superan 16 MiB. Reduce su tamaño o desactiva otro documento; se reservan 2 MiB para el PDF de la reserva.`,
        undefined, 'RENTAL_RESOURCE_BUDGET_EXCEEDED',
      );
    }
  }
}

export async function listRentalResources(): Promise<RentalResourceList> {
  const rows = await RentalResource.findAll({ order: [['id', 'ASC']] });
  return { items: rows.map(toRecord), maxFileSizeMb: env.MAX_FLEET_DOCUMENT_SIZE_MB };
}

export async function validateRentalResourceSelection(ids: readonly number[] | undefined, transaction: Transaction): Promise<void> {
  if (!ids?.length) return;
  const rows = await RentalResource.findAll({
    where: { id: [...ids], activo: true }, attributes: ['id', 'sizeBytes'],
    transaction, lock: Transaction.LOCK.SHARE,
  });
  if (rows.length !== ids.length) throw ApiError.badRequest('Revisa los adjuntos: uno o más documentos ya no están activos.');
  if (rows.reduce((total, row) => total + row.sizeBytes, 0) > MAX_STAGE_BYTES) {
    throw ApiError.badRequest('Selecciona hasta 16 MiB de documentos para dejar espacio al contrato y acta de entrega.');
  }
}

export async function createRentalResource(input: RentalResourceInput, file: Express.Multer.File, userId: number): Promise<ResourceRecord> {
  const metadata = rentalResourceInputSchema.parse(input);
  if (!file) throw ApiError.badRequest('Adjunta un archivo en el campo file');
  const prepared = prepareFile(file);
  let attempted = false;
  try {
    return await sequelize.transaction(async (transaction) => {
      await lockResourceWrites(transaction);
      await validateStageBudget(metadata, prepared.sizeBytes, transaction);
      // Include PUT itself in cleanup: a failed provider request may have written bytes.
      attempted = true;
      await storeFile(prepared.storageKey, file.buffer, prepared.mimeType);
      const row = await RentalResource.create({ ...metadata, ...prepared, revision: 1, updatedBy: userId }, { transaction });
      return toRecord(row);
    });
  } catch (error) {
    if (attempted) await removeStoredFile(prepared.storageKey, false);
    throw error;
  }
}

export async function updateRentalResource(id: number, input: RentalResourceInput, revision: number, file: Express.Multer.File | undefined, userId: number): Promise<ResourceRecord> {
  const metadata = rentalResourceInputSchema.parse(input);
  requireRevision(revision);
  const prepared = file ? prepareFile(file) : null;
  let attemptedKey: string | undefined;
  try {
    return await sequelize.transaction(async (transaction) => {
      await lockResourceWrites(transaction);
      const row = await RentalResource.findByPk(id, { transaction, lock: Transaction.LOCK.UPDATE });
      if (!row) throw ApiError.notFound('Documento Rent a Car no encontrado');
      if (row.revision !== revision) {
        throw ApiError.conflict('El documento cambió en otra sesión. Recarga antes de guardar.', 'RENTAL_RESOURCE_CHANGED');
      }
      await validateStageBudget(metadata, prepared?.sizeBytes ?? row.sizeBytes, transaction, row.id);
      if (prepared && file) {
        attemptedKey = prepared.storageKey;
        await storeFile(prepared.storageKey, file.buffer, prepared.mimeType);
      }
      await row.update({ ...metadata, ...(prepared ?? {}), revision: row.revision + 1, updatedBy: userId }, { transaction });
      // Previous keys remain immutable and readable by already queued email snapshots.
      return toRecord(row);
    });
  } catch (error) {
    if (attemptedKey) await removeStoredFile(attemptedKey, false);
    throw error;
  }
}

export async function readRentalResourceFile(id: number): Promise<{ bytes: Buffer; filename: string; mimeType: string }> {
  const row = await RentalResource.findByPk(id);
  if (!row) throw ApiError.notFound('Documento Rent a Car no encontrado');
  return {
    bytes: await readStoredFile(row.storageKey, 'Archivo Rent a Car no encontrado'),
    filename: row.filename, mimeType: row.mimeType,
  };
}

/** Reference immutable objects in the SAME transaction that enqueues the email. */
export async function snapshotRentalResources(trigger: RentalResourceTrigger, transaction: Transaction, selectedIds?: readonly number[]): Promise<RentalResourceAttachment[]> {
  if (!RENTAL_RESOURCE_TRIGGERS.some((value) => value === trigger)) throw ApiError.badRequest('Momento de envío inválido');
  const rows = await RentalResource.findAll({
    where: { activo: true }, order: [['id', 'ASC']], transaction, lock: Transaction.LOCK.SHARE,
  });
  return rows.filter((row) => selectedIds ? selectedIds.includes(row.id) : row.envios.includes(trigger)).map((row) => ({
    storageKey: row.storageKey, filename: row.filename, mimeType: row.mimeType,
  }));
}

/** Never resolve current rows here: edits/deactivation must not alter queued mail. */
export async function loadRentalResourceAttachments(entries: RentalResourceAttachment[]): Promise<Array<{ filename: string; content: Buffer; contentType: string }>> {
  const attachments: Array<{ filename: string; content: Buffer; contentType: string }> = [];
  let size = 0;
  for (const entry of entries) {
    if (!resourceKeyPattern.test(entry.storageKey)) throw ApiError.badRequest('Referencia de documento Rent a Car inválida');
    const content = await readStoredFile(entry.storageKey, 'Adjunto Rent a Car no encontrado');
    size += content.length;
    if (size > MAX_ATTACHMENT_BYTES) throw ApiError.badRequest('Los adjuntos superan el límite de 18 MB');
    const detected = detectDocumentFile(content);
    if (entry.mimeType !== detected.mimeType) throw ApiError.badRequest('El contenido del adjunto no coincide con su tipo');
    attachments.push({ filename: safeFilename(entry.filename, detected.extension), content, contentType: detected.mimeType });
  }
  // The worker also checks the combined size with the reservation/contract PDF.
  return attachments;
}

const samples: Array<{ key: string; categoria: RentalResourceInput['categoria']; nombre: string; sections: Array<[string, string]> }> = [
  {
    key: 'manual', categoria: 'manual', nombre: 'Ejemplo - Manual de uso', sections: [
      ['Antes de conducir', 'Solicita una explicación de los mandos del vehículo y consulta el manual del fabricante. Revisa con el personal el estado del vehículo y registra las observaciones en la entrega.'],
      ['Durante el uso y la devolución', 'Consulta el combustible indicado por el fabricante y las condiciones de devolución de tu reserva. Coordina cualquier cambio de lugar u horario con la empresa.'],
    ],
  },
  {
    key: 'seguro', categoria: 'seguro', nombre: 'Ejemplo - Información de seguro', sections: [
      ['Información por completar', 'La empresa debe incorporar los datos verificados de la aseguradora, póliza vigente, coberturas, exclusiones, deducibles y procedimiento de aviso antes de utilizar este documento.'],
      ['Revisión con el cliente', 'Solicita el documento vigente y aclara tus dudas antes de la entrega. Este ejemplo no acredita cobertura, no establece obligaciones y no sustituye la póliza ni el contrato.'],
    ],
  },
  {
    key: 'emergencia', categoria: 'emergencia', nombre: 'Ejemplo - Guía de emergencia', sections: [
      ['Preparación', 'Antes de salir, solicita a la empresa sus canales de asistencia verificados y consulta los servicios oficiales correspondientes al lugar de circulación.'],
      ['Ante una incidencia', 'Prioriza tu seguridad y la de las demás personas. Cuando sea seguro, solicita ayuda mediante los canales oficiales locales y comunica la incidencia a la empresa. Sigue las indicaciones de los profesionales que te asistan.'],
      ['Datos pendientes', 'Completar y verificar los contactos locales y el procedimiento de asistencia antes de activar este documento. Este ejemplo no contiene números de emergencia.'],
    ],
  },
  {
    key: 'contactos', categoria: 'contactos', nombre: 'Ejemplo - Contactos útiles', sections: [
      ['Contactos por verificar', 'Completa los canales de atención de reservas, entrega, devolución y asistencia, junto con sus horarios reales. Verifica todos los datos con la empresa antes de publicar.'],
      ['Uso de esta plantilla', 'Distingue los canales habituales de atención de los servicios de emergencia locales. Los datos corporativos del membrete proceden de la configuración de la empresa.'],
    ],
  },
];

const pdfText = (value: string): string => value.normalize('NFC').replace(/[^\x20-\x7e\xA0-\xFF\n]/g, ' ').trim();

export async function createRentalResourceSamples(userId: number): Promise<RentalResourceList> {
  const attemptedKeys: string[] = [];
  try {
    await sequelize.transaction(async (transaction) => {
      // Serialize sample creation across requests/processes, including the empty-table case.
      await lockResourceWrites(transaction);
      const existing = await RentalResource.findAll({ transaction, lock: Transaction.LOCK.UPDATE });
      const missing = samples.filter((sample) => !existing.some((row) => row.sampleKey === sample.key));
      if (!missing.length) return;
      const branding = await getReportBranding();
      for (const sample of missing) {
        const pdf = await ReportDocument.create({
          title: sample.nombre, subtitle: 'Plantilla educativa para revisión de la empresa',
          company: pdfText(branding.companyName),
          companyDetail: pdfText([branding.rut, branding.contact].filter(Boolean).join(' | ')),
          logo: branding.logoPng, footer: `${pdfText(branding.companyName)} | Rent a Car | Ejemplo`,
        });
        pdf.paragraph('EJEMPLO EDUCATIVO. Revisar, completar y reemplazar el archivo antes de activarlo para envíos a clientes.', { bold: true });
        for (const [heading, text] of sample.sections) pdf.section(heading).paragraph(text);
        const bytes = Buffer.from(await pdf.finalize());
        const storageKey = `rental-resources/${randomUUID()}.pdf`;
        attemptedKeys.push(storageKey);
        await storeFile(storageKey, bytes, 'application/pdf');
        await RentalResource.create({
          nombre: sample.nombre, categoria: sample.categoria, envios: [], activo: false,
          sampleKey: sample.key, revision: 1, filename: `ejemplo-${sample.key}.pdf`,
          storageKey, mimeType: 'application/pdf', sizeBytes: bytes.length, updatedBy: userId,
        }, { transaction });
      }
    });
  } catch (error) {
    await Promise.all(attemptedKeys.map((key) => removeStoredFile(key, false)));
    throw error;
  }
  return listRentalResources();
}
