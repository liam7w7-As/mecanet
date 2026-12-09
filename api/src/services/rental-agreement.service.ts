import { randomUUID } from 'node:crypto';

import { normalizeRut } from '@unithor/shared';
import { Op, UniqueConstraintError } from 'sequelize';

import { readStoredFile, removeStoredFile, storeFile } from './file-storage.service.js';
import { sequelize } from '../config/database.js';
import { RentalAgreement, RentalAgreementClient, RentalAgreementDecision, RentalAgreementDocument } from '../models/RentalAgreement.js';
import { ApiError } from '../utils/ApiError.js';

import type { RentalAgreementStage, RentalAgreementState } from '../models/RentalAgreement.js';
import type { Transaction } from 'sequelize';

type Actor = { id: number; role: string };
type DecisionInput = {
  etapa: RentalAgreementStage;
  decision: 'aprobar' | 'rechazar';
  motivo?: string | null;
};

export type RentalAgreementApproval = {
  clientId: number;
  estado: 'aprobado';
  financeApprovedBy: number;
  adminApprovedBy: number;
  approvedAt: Date;
};

export const MAX_RENTAL_AGREEMENT_DOCUMENT_BYTES = 10 * 1024 * 1024;

const companyFilter = (search: string) => {
  const q = search.replace(/[%_\\]/g, '').trim();
  return {
    ...(q && { [Op.or]: [{ nombre: { [Op.like]: `%${q}%` } }, { rut: { [Op.like]: `%${normalizeRut(q) || q}%` } }] }),
  };
};

const companyJoin = (search = '') => ({
  association: 'client',
  required: true,
  attributes: ['id', 'nombre', 'rut', 'email', 'telefono', 'direccion'],
  where: companyFilter(search),
});

const companyItem = ({ id, nombre, rut, email, telefono, direccion }: RentalAgreementClient) => ({ clientId: id, nombre, rut, email, telefono, direccion });
const summary = (agreement: RentalAgreement, client: RentalAgreementClient) => ({
  clientId: client.id, nombre: client.nombre, rut: client.rut,
  estado: agreement.estado,
});

const documentItem = ({ id, clientId, nombre }: RentalAgreementDocument) => ({
  id, nombre, url: `/api/rent-a-car/agreements/${clientId}/documents/${id}`,
});

async function detail(agreement: RentalAgreement, client: RentalAgreementClient, transaction: Transaction) {
  const decisions = await RentalAgreementDecision.findAll({
    where: { clientId: agreement.clientId }, order: [['id', 'ASC']], transaction,
  });
  const documents = await RentalAgreementDocument.findAll({
    where: { clientId: agreement.clientId }, order: [['id', 'ASC']], transaction,
  });
  return {
    ...summary(agreement, client),
    ...companyItem(client),
    decisiones: decisions.map(({ etapa, decision, motivo, createdAt, actorId }) => ({
      etapa, decision, motivo, createdAt, actorId,
    })),
    documentos: documents.map(documentItem),
  };
}

const agreementMissing = () => ApiError.notFound('Convenio de empresa no encontrado.');
const approvalRequired = () => ApiError.conflict(
  'La empresa necesita un convenio aprobado por Finanzas y Administración.',
  'RENTAL_AGREEMENT_APPROVAL_REQUIRED',
);

async function lockCompany(clientId: number, transaction: Transaction) {
  return RentalAgreementClient.findByPk(clientId, { transaction, lock: transaction.LOCK.UPDATE });
}

// Serialize decisions and approval checks against the company and then the agreement.
async function lockAgreement(clientId: number, transaction: Transaction) {
  return RentalAgreement.findByPk(clientId, { transaction, lock: transaction.LOCK.UPDATE });
}

async function lockRegisteredCompany(clientId: number, transaction: Transaction) {
  const client = await lockCompany(clientId, transaction);
  if (!client) throw agreementMissing();
  const agreement = await lockAgreement(clientId, transaction);
  if (!agreement) throw agreementMissing();
  return { agreement, client };
}

function approvalFor(agreement: RentalAgreement | null): RentalAgreementApproval | null {
  if (!agreement || agreement.estado !== 'aprobado' || !agreement.approvedAt ||
    !agreement.financeApprovedBy || !agreement.adminApprovedBy ||
    agreement.financeApprovedBy === agreement.adminApprovedBy) return null;

  return {
    clientId: agreement.clientId,
    estado: 'aprobado',
    financeApprovedBy: agreement.financeApprovedBy,
    adminApprovedBy: agreement.adminApprovedBy,
    approvedAt: agreement.approvedAt,
  };
}

export async function assertApprovedRentalAgreement(
  clientId: number | null, transaction: Transaction,
): Promise<RentalAgreementApproval & { client: RentalAgreementClient }> {
  const client = clientId === null ? null : await lockCompany(clientId, transaction);
  if (!client || !client.rut || clientId === null) throw approvalRequired();
  const approval = approvalFor(await lockAgreement(clientId, transaction));
  if (!approval) throw approvalRequired();
  return { ...approval, client };
}

export async function getRentalAgreementState(clientId: number | null): Promise<RentalAgreementState | null> {
  if (clientId === null) return null;
  const agreement = await RentalAgreement.findByPk(clientId, {
    attributes: ['clientId', 'estado', 'financeApprovedBy', 'adminApprovedBy', 'approvedAt'],
    include: [{ ...companyJoin(), attributes: ['rut'] }],
  });
  if (agreement?.estado === 'aprobado' && (!approvalFor(agreement) || !agreement.client?.rut)) return null;
  return agreement?.estado ?? null;
}

export async function listRentalAgreements(search: string) {
  const agreements = await RentalAgreement.findAll({
    include: [companyJoin(search)],
    order: [[{ model: RentalAgreementClient, as: 'client' }, 'nombre', 'ASC'], ['clientId', 'ASC']],
  });
  return { items: agreements.map((agreement) => summary(agreement, agreement.client!)) };
}

export async function findRentalAgreementClients(search: string) {
  const agreements = await RentalAgreement.findAll({
    where: { estado: 'aprobado' },
    include: [companyJoin(search)],
    order: [[{ model: RentalAgreementClient, as: 'client' }, 'nombre', 'ASC'], ['clientId', 'ASC']],
    limit: 20,
  });
  return { items: agreements.filter((agreement) => approvalFor(agreement) && agreement.client?.rut)
    .map((agreement) => companyItem(agreement.client!)) };
}

type CompanyInput = { nombre: string; rut: string; email: string; telefono?: string; direccion?: string };
export async function registerRentalAgreement(input: CompanyInput, actorId: number) {
  const duplicate = () => ApiError.conflict('Ya existe un cliente de convenio con ese RUT.');
  try {
    return await sequelize.transaction(async (transaction) => {
      if (await RentalAgreementClient.findOne({ where: { rut: input.rut }, attributes: ['id'], transaction })) throw duplicate();
      const client = await RentalAgreementClient.create({
        ...input, rutKey: input.rut, telefono: input.telefono || null, direccion: input.direccion || null,
      }, { transaction });
      const agreement = await RentalAgreement.create({
        clientId: client.id, registeredBy: actorId, financeApprovedBy: null, adminApprovedBy: null, approvedAt: null,
      }, { transaction });
      return summary(agreement, client);
    });
  } catch (error) {
    if (error instanceof UniqueConstraintError) throw duplicate();
    throw error;
  }
}

export async function getRentalAgreement(clientId: number) {
  return sequelize.transaction(async (transaction) => {
    const agreement = await RentalAgreement.findByPk(clientId, { include: [companyJoin()], transaction });
    if (!agreement) throw agreementMissing();
    return detail(agreement, agreement.client!, transaction);
  });
}

function requireStageActor(actor: Actor, stage: RentalAgreementStage) {
  if (actor.role !== stage || !Number.isSafeInteger(actor.id) || actor.id <= 0) {
    throw ApiError.forbidden('La decisión requiere una sesión personal del rol responsable de esta etapa.');
  }
}

function decisionReason(reason: string | null | undefined, required: boolean) {
  const motivo = reason?.trim() || null;
  if (required && !motivo) throw ApiError.badRequest('Indica el motivo de la decisión.');
  if (motivo && motivo.length > 500) throw ApiError.badRequest('El motivo admite hasta 500 caracteres.');
  return motivo;
}

export async function decideRentalAgreement(clientId: number, input: DecisionInput, actor: Actor) {
  requireStageActor(actor, input.etapa);
  const motivo = decisionReason(input.motivo, input.decision === 'rechazar');

  return sequelize.transaction(async (transaction) => {
    const { agreement, client } = await lockRegisteredCompany(clientId, transaction);
    if (input.etapa === 'finanzas') {
      if (!['pendiente_finanzas', 'rechazado', 'revocado'].includes(agreement.estado)) {
        throw ApiError.conflict('El convenio no está pendiente de una decisión de Finanzas.');
      }
    } else {
      if (agreement.estado !== 'pendiente_admin' || agreement.financeApprovedBy === null) {
        throw ApiError.conflict('La decisión de Administración requiere la aprobación previa de Finanzas.');
      }
      if (agreement.financeApprovedBy === actor.id) {
        throw ApiError.conflict('Finanzas y Administración deben decidir con usuarios distintos.');
      }
    }

    const approved = input.decision === 'aprobar';
    const financeStage = input.etapa === 'finanzas';
    const completed = approved && !financeStage;
    const approvedState = financeStage ? 'pendiente_admin' : 'aprobado';
    const financeActor = financeStage ? actor.id : agreement.financeApprovedBy;
    await RentalAgreementDecision.create({
      clientId, etapa: input.etapa, decision: input.decision, motivo, actorId: actor.id,
    }, { transaction });
    await agreement.update({
      estado: approved ? approvedState : 'rechazado',
      financeApprovedBy: approved ? financeActor : null,
      adminApprovedBy: completed ? actor.id : null,
      approvedAt: completed ? new Date() : null,
    }, { transaction });
    return detail(agreement, client, transaction);
  });
}

export async function revokeRentalAgreement(clientId: number, reason: string, actor: Actor) {
  requireStageActor(actor, 'admin');
  const motivo = decisionReason(reason, true);
  return sequelize.transaction(async (transaction) => {
    const { agreement, client } = await lockRegisteredCompany(clientId, transaction);
    if (agreement.estado !== 'aprobado') throw ApiError.conflict('Solo se puede revocar un convenio aprobado.');
    await RentalAgreementDecision.create({
      clientId, etapa: 'admin', decision: 'revocar', motivo, actorId: actor.id,
    }, { transaction });
    await agreement.update({
      estado: 'revocado', financeApprovedBy: null, adminApprovedBy: null, approvedAt: null,
    }, { transaction });
    return detail(agreement, client, transaction);
  });
}

const documentTypes = [
  { mimeType: 'application/pdf', extension: 'pdf', signature: Buffer.from('%PDF-') },
  { mimeType: 'image/png', extension: 'png', signature: Buffer.from('89504e470d0a1a0a', 'hex') },
  { mimeType: 'image/jpeg', extension: 'jpg', signature: Buffer.from('ffd8ff', 'hex') },
];

export async function saveRentalAgreementDocument(clientId: number, nombre: string, bytes: Buffer, actorId: number) {
  if (bytes.length > MAX_RENTAL_AGREEMENT_DOCUMENT_BYTES) {
    throw ApiError.badRequest('El documento supera el límite de 10 MB.');
  }
  const type = documentTypes.find(({ signature }) =>
    bytes.length > signature.length && bytes.subarray(0, signature.length).equals(signature));
  if (!type) throw ApiError.badRequest('Selecciona un documento PDF, PNG o JPEG.');

  const agreement = await RentalAgreement.findByPk(clientId, {
    attributes: ['clientId'], include: [{ ...companyJoin(), attributes: [] }],
  });
  if (!agreement) throw agreementMissing();
  const key = `rental-agreements/${clientId}/${randomUUID()}.${type.extension}`;
  try {
    await storeFile(key, bytes, type.mimeType);
    const document = await sequelize.transaction(async (transaction) => {
      await lockRegisteredCompany(clientId, transaction);
      return RentalAgreementDocument.create({
        clientId, nombre, storageKey: key, mimeType: type.mimeType, uploadedBy: actorId,
      }, { transaction });
    });
    return documentItem(document);
  } catch (error) {
    await removeStoredFile(key, false);
    throw error;
  }
}

export async function readRentalAgreementDocument(clientId: number, id: number) {
  const agreement = await RentalAgreement.findByPk(clientId, { include: [companyJoin()] });
  if (!agreement) throw agreementMissing();
  const missing = 'Documento de convenio no encontrado.';
  const document = await RentalAgreementDocument.findOne({ where: { clientId, id } });
  if (!document) throw ApiError.notFound(missing);
  const type = documentTypes.find(({ mimeType }) => mimeType === document.mimeType);
  return {
    bytes: await readStoredFile(document.storageKey, missing),
    mimeType: type?.mimeType ?? 'application/octet-stream',
    filename: `documento-${document.id}.${type?.extension ?? 'bin'}`,
  };
}
