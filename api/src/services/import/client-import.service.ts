import { createClientSchema, normalizeRut, updateClientSchema } from '@unithor/shared';

import { CLIENT_IMPORT_COLUMNS, aliasesOf } from './import-columns.js';
import {
  applyImportAccess, changesBetween, executePlannedImport, getImportAccess, importCell,
  importContext, importRecordId,
} from './import-plan.service.js';
import { normalizeKeyText, parseTextValue, readSpreadsheet } from './spreadsheet.service.js';
import { Client } from '../../models/Client.js';
import { ApiError } from '../../utils/ApiError.js';

import type { ImportAccess, ImportActor, ImportPlanRow } from './import-plan.service.js';
import type { SpreadsheetData } from './spreadsheet.service.js';
import type { Transaction } from 'sequelize';

const labels = Object.fromEntries(CLIENT_IMPORT_COLUMNS.map(({ key, header }) => [key, header]));
const nameKey = (nombre: string, tipo: string) => `${tipo}:${normalizeKeyText(nombre)}`;

const snapshot = (client: Client) => ({ id: client.id, updatedAt: client.updatedAt, deletedAt: client.deletedAt });

const addToGroup = <T>(groups: Map<string, T[]>, key: string, entry: T): void => {
  const group = groups.get(key);
  if (group) group.push(entry);
  else groups.set(key, [entry]);
};

const flagConflict = (plan: ImportPlanRow, message: string): void => {
  plan.status = 'conflict';
  plan.apply = undefined;
  if (!plan.messages.includes(message)) plan.messages.push(message);
};

const prepareRows = async (sheet: SpreadsheetData, access: ImportAccess, transaction?: Transaction) => {
  // Lock in the same order as vehicle imports that can also create clients.
  const clients = await Client.findAll({ paranoid: false, transaction, lock: transaction?.LOCK.UPDATE, order: [['id', 'ASC']] });
  const byId = new Map(clients.map((client) => [client.id, client]));
  const byRut = new Map<string, Client[]>();
  const byName = new Map<string, Client[]>();
  for (const client of clients) {
    if (client.rut) addToGroup(byRut, normalizeRut(client.rut), client);
    addToGroup(byName, nameKey(client.nombre, client.tipo), client);
  }

  const fileKeys = new Map<string, ImportPlanRow[]>();
  const fileNames = new Map<string, ImportPlanRow[]>();
  const rowsWithoutIdentifier = new Set<ImportPlanRow>();
  const plans = sheet.rows.map((row): ImportPlanRow => {
    const plan: ImportPlanRow = {
      row: row.rowNumber, label: parseTextValue(row.values.nombre) ?? `Fila ${row.rowNumber}`,
      status: 'error', values: row.values, messages: [], changes: [], snapshot: { access },
    };
    try {
      const id = importRecordId(row);
      const rawRut = parseTextValue(row.values.rut);
      const rut = rawRut ? normalizeRut(rawRut) : null;
      if (id !== null) addToGroup(fileKeys, `id:${id}`, plan);
      if (rut) addToGroup(fileKeys, `rut:${rut}`, plan);
      const matches = rut ? byRut.get(rut) ?? [] : [];
      const existing = id === null ? matches[0] : byId.get(id);
      if (existing) {
        plan.existingId = existing.id;
        addToGroup(fileKeys, `target:${existing.id}`, plan);
      }
      plan.snapshot = { access, existing: existing && snapshot(existing), matches: matches.map(snapshot) };
      if (id !== null && !existing) throw ApiError.conflict('El ID no corresponde a un cliente existente.');
      if (existing?.deletedAt || matches.some((client) => client.deletedAt)) {
        throw ApiError.conflict('El cliente está eliminado. La importación no restaura registros.');
      }
      if (matches.length > 1 || matches.some((client) => client.id !== existing?.id)) {
        throw ApiError.conflict('El RUN/RUT coincide con otro cliente o con varios registros.');
      }

      const fields: Record<string, string> = {};
      for (const { key } of CLIENT_IMPORT_COLUMNS) {
        const value = parseTextValue(row.values[key]);
        if (key !== 'id' && value !== null) fields[key] = value;
      }
      if (fields.tipo) {
        const tipo = normalizeKeyText(fields.tipo);
        if (['cliente', 'persona', 'persona natural'].includes(tipo)) fields.tipo = 'cliente';
        else if (['empresa', 'persona juridica'].includes(tipo)) fields.tipo = 'empresa';
        else throw ApiError.badRequest('Tipo debe ser Persona o Empresa.');
      }

      if (existing) {
        const parsed = updateClientSchema.safeParse(fields);
        if (!parsed.success && Object.keys(fields).length > 0) {
          throw ApiError.badRequest(parsed.error.issues.map((issue) => issue.message).join('. '));
        }
        const changes = parsed.success ? parsed.data : {};
        const before = existing.get({ plain: true });
        plan.label = changes.nombre ?? existing.nombre;
        plan.values = Object.fromEntries(Object.entries({ ...before, ...changes, id: existing.id })
          .filter(([key]) => key in labels).map(([key, value]) => [key, importCell(value)]));
        plan.changes = changesBetween(before, changes, labels);
        plan.status = plan.changes.length ? 'update' : 'unchanged';
        plan.apply = async (tx) => { await existing.update(changes, { transaction: tx }); };
        addToGroup(fileNames, nameKey(plan.label, changes.tipo ?? existing.tipo), plan);
        return plan;
      }

      if (!fields.nombre) throw ApiError.badRequest('Ingresa el nombre o razón social del cliente.');
      const parsed = createClientSchema.safeParse({ tipo: 'cliente', ...fields });
      if (!parsed.success) throw ApiError.badRequest(parsed.error.issues.map((issue) => issue.message).join('. '));
      const data = {
        rut: null, email: null, telefono: null, direccion: null, region: null, comuna: null, notas: null,
        ...parsed.data,
      };
      const name = nameKey(data.nombre, data.tipo);
      plan.label = data.nombre;
      plan.values = { ...data };
      addToGroup(fileNames, name, plan);
      if (!data.rut) {
        rowsWithoutIdentifier.add(plan);
        const sameName = byName.get(name) ?? [];
        plan.snapshot = { access, sameName: sameName.map(snapshot) };
        if (sameName.length) {
          const exact = sameName.length === 1 && !sameName[0].deletedAt && !sameName[0].rut
            && changesBetween(sameName[0].get({ plain: true }), data).length === 0;
          if (exact) {
            plan.existingId = sameName[0].id;
            addToGroup(fileKeys, `target:${sameName[0].id}`, plan);
            plan.status = 'unchanged';
            return plan;
          }
          throw ApiError.conflict('Ya existe un cliente con ese nombre y tipo. Indica su ID o RUN/RUT.');
        }
      }
      plan.status = 'valid';
      plan.apply = async (tx) => { await Client.create(data, { transaction: tx }); };
    } catch (error) {
      const message = error instanceof ApiError ? error.message : 'No se pudo validar esta fila.';
      if (error instanceof ApiError && error.statusCode === 409) flagConflict(plan, message);
      else plan.messages.push(message);
    }
    return plan;
  });

  for (const group of fileKeys.values()) {
    if (group.length > 1) group.forEach((plan) => flagConflict(plan, 'El archivo repite un ID, un RUN/RUT o el mismo cliente de destino.'));
  }
  for (const group of fileNames.values()) {
    if (group.length > 1) group.filter((plan) => rowsWithoutIdentifier.has(plan))
      .forEach((plan) => flagConflict(plan, 'El nombre aparece más de una vez. Identifica cada cliente por ID o RUN/RUT.'));
  }
  return plans.map((plan) => applyImportAccess(plan, access));
};

export const importClients = async (buffer: Buffer, fileName: string, dryRun: boolean, actor?: ImportActor) => {
  const context = importContext(actor);
  const sheet = await readSpreadsheet(buffer, { aliases: aliasesOf(CLIENT_IMPORT_COLUMNS), required: [], fileName });
  if (!sheet.mappedColumns.id && !sheet.mappedColumns.nombre && !sheet.mappedColumns.rut) {
    throw ApiError.badRequest('Incluye al menos una columna de identificación: Nombre o razón social, RUN/RUT o ID.');
  }
  return executePlannedImport('clients', buffer, fileName, dryRun, sheet, context,
    async (transaction) => prepareRows(sheet, await getImportAccess('clients', context), transaction));
};
