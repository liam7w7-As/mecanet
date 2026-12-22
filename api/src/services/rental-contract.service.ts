import { createHash, randomUUID } from 'node:crypto';

import { calculateRentalDiscount, DEFAULT_RENTAL_CONTRACT_CONDITIONS, isPrivateRentalDocument, RENTAL_FEES, rentalContractWriteSchema, rentalPersonNameMismatch, rentalSignatureInputSchema, resolveRentalLocationId, withRentalTax } from '@unithor/shared';
import sharp from 'sharp';

import { readStoredFile, removeStoredFile, storeFile } from './file-storage.service.js';
import { detectDocumentFile } from './fleet-document.service.js';
import { withRentalCategoryImageSnapshot } from './rental-category-image.service.js';
import { getRentalConfiguration } from './rental-configuration.service.js';
import { getRentalContractBalance } from './rental-contract-finance.service.js';
import { assertRentalContractMutable, getRentalContractState } from './rental-contract-lifecycle.service.js';
import { getRentalGuaranteeVoucherVerification } from './rental-guarantee-voucher.service.js';
import { prepareRentalContractGuarantee } from './rental-guarantee.service.js';
import { validateRentalResourceSelection } from './rental-resource.service.js';
import { hashRentalSignedSnapshot, prepareRentalSignature } from './rental-signature.service.js';
import { assertAvailability, getRentalBooking, resolveRentalBookingDetails, serializeRentalBooking } from './rental.service.js';
import { sequelize } from '../config/database.js';
import { env } from '../config/env.js';
import { Client } from '../models/Client.js';
import { FleetVehicle } from '../models/FleetVehicle.js';
import { RentalBooking } from '../models/Rental.js';
import { RentalAgreementClient } from '../models/RentalAgreement.js';
import { RentalContract, RentalDocument } from '../models/RentalContract.js';
import { RentalContractEvent } from '../models/RentalContractFinance.js';
import { ApiError } from '../utils/ApiError.js';

import type {
  CreateRentalReservation, RentalAdditionalCharge, RentalBookingDetails, RentalContractDetail, RentalContractFields,
  RentalContractPrices, RentalContractSignedSnapshot, RentalContractWrite, RentalDocumentInfo, RentalDocumentType, RentalSignatureInput,
} from '@unithor/shared';
import type { Transaction } from 'sequelize';

const lockReservation = async (id: number, transaction: Transaction) => {
  const row = await RentalBooking.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  if (!row) throw ApiError.notFound('No se encontró la reserva');
  return row;
};

const revisionError = () => ApiError.conflict(
  'Otro usuario guardó una versión más reciente. Vuelve a abrir el contrato antes de guardar.', 'RENTAL_CONTRACT_REVISION',
);
const lockContract = async (id: number, revision: number, transaction: Transaction): Promise<RentalContract | null> => {
  const contract = await RentalContract.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  if ((contract?.revision ?? 0) !== revision) throw revisionError();
  return contract;
};
const audit = (id: number, kind: string, actor: number, detail: Record<string, unknown>, transaction: Transaction) =>
  RentalContractEvent.create({ reservationId: id, kind, actorId: actor, detail }, { transaction });

const signatureInfo = async (contract: RentalContract | null, privateDocuments: boolean): Promise<RentalContractDetail['firma']> => {
  if (!contract?.signedAt || !contract.signatureSha256 || !contract.signedSnapshot) return null;
  const event = await RentalContractEvent.findOne({
    where: { reservationId: contract.reservationId, kind: 'contract_signed' }, order: [['id', 'DESC']],
  });
  return {
    signedAt: contract.signedAt.toISOString(),
    nombre: typeof event?.detail.nombre === 'string' ? event.detail.nombre : contract.signedSnapshot.campos.nombre,
    sha256: contract.signatureSha256, documentHash: hashRentalSignedSnapshot(contract.signedSnapshot),
    ...(privateDocuments ? { url: `/api/rent-a-car/reservations/${contract.reservationId}/contract/signature` } : {}),
  };
};

export const initialRentalContractFields = async (booking: RentalBooking, transaction?: Transaction): Promise<RentalContractFields> => {
  const { nombre, rut, email, telefono, notas } = booking.detalle;
  const client = booking.agreementClientId ? await RentalAgreementClient.findByPk(booking.agreementClientId, { attributes: ['direccion'], transaction })
    : booking.clientId ? await Client.findByPk(booking.clientId, { attributes: ['direccion'], transaction }) : null;
  return prepareRentalContractGuarantee(booking, {
    nombre, rut, email, telefono, domicilio: client?.direccion?.slice(0, 220) ?? '',
    conductor: { nombre: booking.agreementClientId ? '' : nombre, licencia: '', clase: '', vencimiento: '' }, conductoresAdicionales: [],
    kilometrajeSalida: null, combustibleSalida: '', montoGarantia: null, ultimosCuatro: '',
    titularTarjeta: '', marcaTarjeta: '', bancoTarjeta: '', autorizacion: '', notas, condiciones: DEFAULT_RENTAL_CONTRACT_CONDITIONS,
  }, transaction);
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
  const campos = contract?.campos ?? await initialRentalContractFields(booking);
  const reserva = serializeRentalBooking(booking);
  if (!contract?.signedAt && contract?.tipo !== 'convenio' && !booking.agreementClientId)
    reserva.detalle = withRentalTax(reserva.detalle);
  return {
    reserva,
    campos,
    revision: contract?.revision ?? 0,
    updatedAt: contract?.updatedAt.toISOString() ?? null,
    documentos: documents.filter(({ tipo }) => privateDocuments || !isPrivateRentalDocument(tipo)).map(serializeDocument),
    maxFileSizeMb: env.MAX_FLEET_DOCUMENT_SIZE_MB,
    estado: getRentalContractState(booking, contract), tipo: contract?.tipo ?? 'normal',
    ...(contract?.tipo === 'convenio' ? {
      convenioAprobado: Boolean(booking.agreementClientId &&
        (await (await import('./rental-agreement.service.js')).getRentalAgreementState(booking.agreementClientId)) === 'aprobado'),
    } : {}),
    garantia: {
      estado: contract?.garantiaEstado ?? 'pendiente', retenidaAt: contract?.garantiaRetenidaAt?.toISOString() ?? null,
      liberadaAt: contract?.garantiaLiberadaAt?.toISOString() ?? null, monto: campos.montoGarantia ?? 0,
      referenciaLiberacion: contract?.garantiaLiberacionReferencia ?? null,
      voucher: await getRentalGuaranteeVoucherVerification(id, campos.montoGarantia),
    },
    firma: await signatureInfo(contract, privateDocuments), signedSnapshot: contract?.signedSnapshot ?? null,
    balance: await getRentalContractBalance(booking, contract),
  };
};

const checkedAmount = (value: number): number => {
  if (!Number.isSafeInteger(value) || value < 0 || value > 999_999_999) throw ApiError.unprocessable('El importe del contrato supera el máximo permitido.');
  return value;
};

/** Only prices/inclusion come from the request. Quantities, charge modes and labels stay frozen. */
export const applyRentalContractPrices = (detail: RentalBookingDetails, input: RentalContractPrices): RentalBookingDetails => {
  const changes = new Map(input.lineas.map((line) => [line.id, line]));
  if (changes.size !== input.lineas.length) throw ApiError.badRequest('No repitas conceptos del contrato.');
  const known = new Set<string>([...RENTAL_FEES, ...(detail.adicionales ?? []).map((line) => line.conceptoId)]);
  for (const id of changes.keys()) if (!known.has(id)) throw ApiError.unprocessable(`El concepto ${id} no pertenece al contrato.`);
  const reprice = (line: RentalAdditionalCharge): RentalAdditionalCharge => {
    const change = changes.get(line.conceptoId);
    if (!change) return { ...line };
    const precioUnitario = checkedAmount(change.precioUnitario);
    const incluido = change.incluido ?? line.incluido ?? false;
    const previousPrice = line.incluido ? line.precioReferencia ?? line.precioUnitario : line.precioUnitario;
    if (precioUnitario === previousPrice && incluido === (line.incluido ?? false)) return { ...line };
    return {
      ...line, precioUnitario, incluido, renta: undefined,
      total: incluido ? 0
        : checkedAmount(precioUnitario * line.cantidad * (line.cobro === 'diario' ? detail.dias : 1)),
      precioReferencia: incluido ? precioUnitario : undefined,
    };
  };
  const cargos = { ...detail.cargos };
  const cargosDetalle = (detail.cargosDetalle ?? []).map(reprice);
  let seguro = detail.seguro ? { ...detail.seguro } : undefined;
  for (const fee of RENTAL_FEES) {
    const change = changes.get(fee);
    if (!change) continue;
    if (fee === 'seguro' && seguro) {
      const precioUnitario = checkedAmount(change.precioUnitario); const incluido = change.incluido ?? seguro.incluido;
      seguro = { ...seguro, precioUnitario, incluido, total: incluido ? 0 : checkedAmount(precioUnitario * (seguro.cobro === 'diario' ? detail.dias : 1)) };
      cargos.seguro = seguro.total;
    } else {
      // Legacy records without charge metadata were unique charges with quantity one.
      // New zero-valued known fees are allowed, without importing any live catalog data.
      let line = cargosDetalle.find((entry) => entry.conceptoId === fee);
      if (!line) {
        line = reprice({ conceptoId: fee, categoria: fee, nombre: detail.cargoNombres?.[fee] ?? fee,
          cantidad: 1, cobro: 'unico', precioUnitario: detail.cargos[fee] ?? 0, total: detail.cargos[fee] ?? 0 });
        cargosDetalle.push(line);
      }
      cargos[fee] = line.total;
    }
  }
  const adicionales = (detail.adicionales ?? []).map(reprice);
  const precioDiario = input.precioDiario ?? detail.precioDiario;
  if (checkedAmount(precioDiario) === 0) throw ApiError.unprocessable('Ingresa una tarifa diaria mayor a cero.');
  const renta = precioDiario === detail.precioDiario ? detail.renta : undefined;
  const rentSubtotal = checkedAmount(renta?.subtotal ?? precioDiario * detail.dias);
  const discount = input.descuento === undefined ? detail.descuento : input.descuento;
  let discountAmount: number;
  try { discountAmount = calculateRentalDiscount(rentSubtotal, discount); }
  catch (error) { throw ApiError.unprocessable(error instanceof Error ? error.message : 'Revisa el descuento'); }
  const total = checkedAmount(rentSubtotal - discountAmount
    + Object.values(cargos).reduce((sum, amount) => sum + (amount ?? 0), 0)
    + adicionales.reduce((sum, line) => sum + line.total, 0));
  const repriced = {
    ...detail, precioDiario, cargos, cargosDetalle, adicionales, ...(seguro ? { seguro } : {}),
    descuento: discount && discountAmount > 0 ? { tipo: discount.tipo, valor: discount.valor, monto: discountAmount } : undefined,
    renta, uf: renta?.uf ?? adicionales.find((line) => !line.incluido && line.renta?.uf)?.renta?.uf ?? undefined, total,
  };
  return detail.impuestos ? withRentalTax(repriced) : repriced;
};

const editableGuaranteeFields = ['montoGarantia', 'garantiaTarifaId', 'garantiaCategoriaId', 'garantiaNombre',
  'titularTarjeta', 'marcaTarjeta', 'bancoTarjeta', 'ultimosCuatro', 'autorizacion'] as const;
const assertRetainedGuaranteeUnchanged = (contract: RentalContract | null, fields: RentalContractFields): void => {
  if ((contract?.garantiaEstado === 'retenida' || contract?.garantiaEstado === 'liberada')
    && editableGuaranteeFields.some((key) => (contract.campos[key] ?? '') !== (fields[key] ?? ''))) {
    throw ApiError.conflict('La garantía procesada y sus datos de tarjeta no admiten cambios.', 'RENTAL_CONTRACT_GUARANTEE_RETAINED');
  }
};

const updateDraftBooking = async (booking: RentalBooking, input: CreateRentalReservation, transaction: Transaction): Promise<RentalBookingDetails> => {
  // The route and locked booking identify an edit. The creation UUID is never replaced.
  const update = { ...input, requestId: booking.requestId, clientId: input.clientId ?? booking.clientId };
  const vehicle = await FleetVehicle.findByPk(input.fleetVehicleId, { transaction, lock: transaction.LOCK.UPDATE });
  if (!vehicle || vehicle.estadoOperativo !== 'disponible') throw ApiError.conflict('El vehículo no está habilitado en Flota.');
  const retiroAt = new Date(input.retiroAt); const devolucionAt = new Date(input.devolucionAt);
  await assertAvailability(vehicle.id, retiroAt, devolucionAt, new Date(), transaction, booking.id);
  if (!update.lugarRetiroId || !update.lugarDevolucionId) {
    const { configuration } = await getRentalConfiguration(transaction);
    update.lugarRetiroId = resolveRentalLocationId(configuration, update.lugarRetiroId, update.lugarRetiro);
    update.lugarDevolucionId = resolveRentalLocationId(configuration, update.lugarDevolucionId, update.lugarDevolucion);
  }
  const detail = booking.agreementClientId
    ? await resolveRentalBookingDetails(update, transaction, vehicle, false, true)
    : await resolveRentalBookingDetails(update, transaction, vehicle, true, true);
  const detalle = await withRentalCategoryImageSnapshot({ ...detail,
    ...(booking.detalle.origen ? { origen: booking.detalle.origen } : {}) }, booking.detalle, transaction);
  if (booking.agreementClientId) delete detalle.impuestos;
  await booking.update({ fleetVehicleId: vehicle.id, clientId: update.clientId, patente: vehicle.patente, nombre: input.nombre,
    retiroAt, devolucionAt, detalle }, { transaction });
  return detalle;
};

export const saveRentalContract = async (id: number, rawInput: RentalContractWrite, actor: number) => {
  const input = rentalContractWriteSchema.parse(rawInput);
  const initial = input.arriendo ? await getRentalBooking(id) : null;
  return sequelize.transaction(async (transaction) => {
    // Booking/finance operations lock vehicles before bookings. Keep that order when editing a schedule.
    if (input.arriendo && initial) {
      for (const vehicleId of [...new Set([initial.fleetVehicleId, input.arriendo.fleetVehicleId])].sort((a, b) => a - b)) {
        await FleetVehicle.findByPk(vehicleId, { transaction, lock: transaction.LOCK.UPDATE });
      }
    }
    const booking = await lockReservation(id, transaction);
    if (initial && booking.fleetVehicleId !== initial.fleetVehicleId) throw revisionError();
    const current = await lockContract(id, input.revision, transaction);
    await assertRentalContractMutable(booking, transaction);
    assertRetainedGuaranteeUnchanged(current, input.campos);
    await validateRentalResourceSelection(input.campos.documentosCliente, transaction);
    const tipo = input.tipo ?? current?.tipo ?? 'normal';
    if (Boolean(booking.agreementClientId) !== (tipo === 'convenio') || (tipo === 'convenio' && input.arriendo?.clientId)) {
      throw ApiError.conflict('El tipo de contrato debe corresponder al registro de cliente con el que se creó.', 'RENTAL_AGREEMENT_APPROVAL_REQUIRED');
    }
    let detail = input.arriendo ? await updateDraftBooking(booking, input.arriendo, transaction) : booking.detalle;
    if (input.precios) {
      detail = applyRentalContractPrices(detail, input.precios);
    }
    if (tipo === 'normal') {
      detail = withRentalTax(detail);
      checkedAmount(detail.impuestos!.total);
    } else if (detail.impuestos) {
      const { impuestos: _tax, ...agreement } = detail;
      detail = agreement;
    }
    if (input.precios || tipo === 'normal' || detail !== booking.detalle) await booking.update({ detalle: detail }, { transaction });
    const campos = current && (current.garantiaEstado === 'retenida' || current.garantiaEstado === 'liberada')
      ? editableGuaranteeFields.reduce((fields, key) => ({ ...fields, [key]: current.campos[key] }), { ...input.campos })
      : await prepareRentalContractGuarantee(booking, input.campos, transaction);
    assertRetainedGuaranteeUnchanged(current, campos);
    const data = { campos, tipo, estado: 'borrador' as const,
      updatedBy: actor, revision: input.revision + 1 };
    const saved = current ? await current.update(data, { transaction }) :
      await RentalContract.create({ ...data, reservationId: id }, { transaction });
    await audit(id, 'contract_saved', actor, { revision: saved.revision, tipo: saved.tipo,
      arriendoModificado: Boolean(input.arriendo), preciosModificados: Boolean(input.precios) }, transaction);
    return { campos: saved.campos, revision: saved.revision, updatedAt: saved.updatedAt.toISOString(),
      estado: getRentalContractState(booking, saved), tipo: saved.tipo, reserva: serializeRentalBooking(booking) };
  });
};

const assertGuaranteeHolderMatchesIdentity = (fields: RentalContractFields): void => {
  if (rentalPersonNameMismatch(fields.nombreDocumentoIdentidad ?? '', fields.titularTarjeta ?? '')) {
    throw ApiError.unprocessable('El titular de la tarjeta no coincide con el documento de identidad revisado.');
  }
};

export const retainRentalContractGuarantee = async (id: number, revision: number, actor: number) => {
  return sequelize.transaction(async (transaction) => {
    const booking = await lockReservation(id, transaction);
    const contract = await lockContract(id, revision, transaction);
    await assertRentalContractMutable(booking, transaction);
    if (!contract || contract.revision < 1) throw ApiError.conflict('Guarda el borrador antes de retener la garantía.');
    if (contract.garantiaEstado === 'retenida' || contract.garantiaEstado === 'liberada') throw ApiError.conflict('La garantía ya fue procesada.');
    const fields = contract.campos;
    const staleGuarantee = () => ApiError.conflict(
      'La garantía debe corresponder a la configuración vigente de la categoría. Guarda el borrador actualizado antes de retenerla.',
      'RENTAL_CONTRACT_GUARANTEE_STALE',
    );
    let canonical: RentalContractFields;
    try {
      canonical = await prepareRentalContractGuarantee(booking, fields, transaction);
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === 422) throw staleGuarantee();
      throw error;
    }
    if (!canonical.garantiaTarifaId || !canonical.garantiaCategoriaId || !Number.isSafeInteger(canonical.montoGarantia)
      || (canonical.montoGarantia ?? 0) <= 0 || canonical.montoGarantia !== fields.montoGarantia
      || canonical.garantiaTarifaId !== fields.garantiaTarifaId || canonical.garantiaCategoriaId !== fields.garantiaCategoriaId) {
      throw staleGuarantee();
    }
    if (!fields.titularTarjeta?.trim() || !fields.marcaTarjeta?.trim() || !/^\d{4}$/.test(fields.ultimosCuatro)) {
      throw ApiError.unprocessable('Completa el titular, marca y últimos cuatro dígitos para retener la garantía.');
    }
    assertGuaranteeHolderMatchesIdentity(fields);
    const voucher = await getRentalGuaranteeVoucherVerification(id, canonical.montoGarantia, transaction);
    if (voucher.estado !== 'coincide') {
      throw ApiError.unprocessable('Adjunta el voucher y completa una lectura IA legible cuyo importe coincida con la garantía configurada.',
        { voucher }, 'RENTAL_CONTRACT_GUARANTEE_VOUCHER_REQUIRED');
    }
    await contract.update({ garantiaEstado: 'retenida', garantiaRetenidaAt: new Date(), garantiaRetenidaPor: actor,
      revision: revision + 1, updatedBy: actor }, { transaction });
    await audit(id, 'guarantee_retained', actor, { revision: contract.revision, monto: fields.montoGarantia,
      revisionDocumento: voucher.revisionDocumento, montoLeido: voucher.montoLeido }, transaction);
    return { revision: contract.revision, estado: getRentalContractState(booking, contract),
      garantia: { estado: contract.garantiaEstado, retenidaAt: contract.garantiaRetenidaAt!.toISOString(),
        liberadaAt: null, monto: fields.montoGarantia, referenciaLiberacion: null, voucher } };
  });
};

export const releaseRentalContractGuarantee = async (id: number, revision: number, referencia: string, actor: number) => {
  const reference = referencia.trim();
  if (!reference || reference.length > 100) throw ApiError.badRequest('Indica la referencia de liberación de la garantía.');
  return sequelize.transaction(async (transaction) => {
    const booking = await lockReservation(id, transaction);
    const contract = await lockContract(id, revision, transaction);
    const state = getRentalContractState(booking, contract);
    const annulledWithoutDelivery = state === 'anulado' && !booking.entregadoAt;
    const returned = state === 'devuelto_por_cobrar' && booking.devueltoAt && contract?.signedAt;
    if (!contract || contract.garantiaEstado !== 'retenida' || (!annulledWithoutDelivery && !returned)) {
      throw ApiError.conflict('Solo puedes liberar una garantía retenida después de devolver el vehículo o al anular un contrato sin entrega.');
    }
    const balance = await getRentalContractBalance(booking, contract, transaction);
    if (!annulledWithoutDelivery && balance.saldo !== 0) {
      throw ApiError.conflict('El saldo del contrato debe estar en cero antes de liberar la garantía.', 'RENTAL_CONTRACT_BALANCE_PENDING');
    }
    await contract.update({ garantiaEstado: 'liberada', garantiaLiberadaAt: new Date(), garantiaLiberadaPor: actor,
      garantiaLiberacionReferencia: reference, revision: revision + 1, updatedBy: actor }, { transaction });
    await audit(id, 'guarantee_released', actor, { revision: contract.revision, referencia: reference,
      estadoContrato: state, anuladoSinEntrega: annulledWithoutDelivery }, transaction);
    return { revision: contract.revision, estado: getRentalContractState(booking, contract), balance,
      garantia: { estado: contract.garantiaEstado, retenidaAt: contract.garantiaRetenidaAt?.toISOString() ?? null,
        liberadaAt: contract.garantiaLiberadaAt!.toISOString(), monto: contract.campos.montoGarantia ?? 0, referenciaLiberacion: reference } };
  });
};

export const signRentalContract = async (id: number, rawInput: RentalSignatureInput, actor: number) => {
  const input = rentalSignatureInputSchema.parse(rawInput);
  // Decode before holding row locks; storage/database writes only happen after the guards.
  const prepared = await prepareRentalSignature(input.firma);
  const initial = await getRentalBooking(id);
  let storageKey: string | undefined;
  try {
    return await sequelize.transaction(async (transaction) => {
      const vehicle = await FleetVehicle.findByPk(initial.fleetVehicleId, { transaction, lock: transaction.LOCK.UPDATE });
      const booking = await lockReservation(id, transaction);
      if (booking.fleetVehicleId !== initial.fleetVehicleId) throw revisionError();
      const contract = await lockContract(id, input.revision, transaction);
      await assertRentalContractMutable(booking, transaction);
      if (!contract || contract.revision < 1) throw ApiError.conflict('Guarda el borrador antes de firmar.');
      if (contract.garantiaEstado !== 'retenida') throw ApiError.conflict('Confirma la retención de la garantía antes de firmar.', 'RENTAL_CONTRACT_GUARANTEE_REQUIRED');
      const signerName = contract.tipo === 'convenio' ? input.nombre : contract.campos.nombre;
      assertGuaranteeHolderMatchesIdentity(contract.campos);
      const signedAt = new Date();
      if (!vehicle || vehicle.estadoOperativo !== 'disponible') throw ApiError.conflict('El vehículo no está habilitado en Flota.');
      await assertAvailability(vehicle.id, booking.retiroAt, booking.devolucionAt, signedAt, transaction, id);
      if (contract.tipo === 'convenio') {
        if (!booking.agreementClientId) throw ApiError.conflict('Selecciona una empresa aprobada para firmar por convenio.', 'RENTAL_AGREEMENT_APPROVAL_REQUIRED');        if (booking.depositoConfirmadoAt || (booking.depositoInformadoAt && !booking.depositoRechazado)) {
          throw ApiError.conflict('El contrato tiene un depósito de reserva. Usa un contrato normal o crea un borrador de convenio aparte.');
        }
        const { assertApprovedRentalAgreement } = await import('./rental-agreement.service.js');
        const { client } = await assertApprovedRentalAgreement(booking.agreementClientId, transaction);
        const normalizeRut = (value: string | null) => (value ?? '').replace(/[^0-9K]/gi, '').toUpperCase();
        if (!normalizeRut(client.rut)
          || normalizeRut(client.rut) !== normalizeRut(contract.campos.rut)
          || client.nombre.trim().toLocaleLowerCase('es') !== contract.campos.nombre.trim().toLocaleLowerCase('es')) {
          throw ApiError.conflict('El nombre y RUT del arrendatario deben coincidir con la empresa aprobada.');
        }
        const monthlyPrice = contract.campos.tarifaMensual;
        if (!monthlyPrice) throw ApiError.unprocessable('Indica la mensualidad pactada antes de firmar.');
        const { createAgreementBillingSchedule } = await import('./rental-agreement-billing.service.js');
        const total = await createAgreementBillingSchedule(booking, monthlyPrice, transaction);
        await booking.update({ detalle: { ...booking.detalle, tarifaMensual: monthlyPrice, total } }, { transaction });
      } else {
        const detalle = withRentalTax(booking.detalle);
        checkedAmount(detalle.impuestos.total);
        await booking.update({ detalle }, { transaction });
      }
      const snapshot: RentalContractSignedSnapshot = JSON.parse(JSON.stringify({ reserva: serializeRentalBooking(booking, signedAt), campos: contract.campos }));
      const documentHash = hashRentalSignedSnapshot(snapshot);
      storageKey = `rental-signatures/${id}/${randomUUID()}.png`;
      await storeFile(storageKey, prepared.bytes, 'image/png');
      await contract.update({ signedAt, signedBy: actor, signatureStorageKey: storageKey, signatureSha256: prepared.sha256,
        signedSnapshot: snapshot, estado: 'activo', revision: input.revision + 1, updatedBy: actor }, { transaction });
      await audit(id, 'contract_signed', actor, { revision: contract.revision, nombre: signerName, sha256: prepared.sha256, documentHash }, transaction);
      return { revision: contract.revision, estado: getRentalContractState(booking, contract), signedSnapshot: snapshot,
        firma: { signedAt: signedAt.toISOString(), nombre: signerName, sha256: prepared.sha256, documentHash,
          url: `/api/rent-a-car/reservations/${id}/contract/signature` } };
    });
  } catch (error) {
    if (storageKey) await removeStoredFile(storageKey, false);
    throw error;
  }
};

export const readRentalContractSignature = async (id: number) => {
  const contract = await RentalContract.findByPk(id);
  if (!contract?.signedAt || !contract.signatureStorageKey) throw ApiError.notFound('No se encontró la firma del contrato.');
  return { bytes: await readStoredFile(contract.signatureStorageKey, 'No se encontró la imagen de la firma.'), mimeType: 'image/png' };
};

const prepareRentalDocument = async (file: Express.Multer.File, imageOnly = false) => {
  const type = detectDocumentFile(file.buffer);
  if (type.mimeType !== file.mimetype.toLowerCase()) throw ApiError.badRequest('El tipo del archivo no coincide con su contenido');
  if (type.extension === 'pdf') {
    if (imageOnly) throw ApiError.badRequest('La tarjeta debe ser una imagen con los datos sensibles ocultos.');
    return { bytes: file.buffer, ...type };
  }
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
  const booking = await lockReservation(id, transaction);
  const contract = await RentalContract.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  const state = getRentalContractState(booking, contract);
  if (state !== 'borrador' && state !== 'activo') {
    throw ApiError.conflict('El estado del contrato no permite modificar sus documentos.', 'RENTAL_CONTRACT_DOCUMENTS_IMMUTABLE');
  }
  const existing = await RentalDocument.findOne({
    where: { reservationId: id, tipo }, transaction, lock: transaction.LOCK.UPDATE,
  });
  if ((existing?.revision ?? 0) !== revision) {
    throw ApiError.conflict('El archivo cambió desde que abriste la ficha. Actualiza la lista y vuelve a intentarlo.');
  }
  if (existing && tipo === 'garantia_voucher' && (contract?.garantiaEstado === 'retenida' || contract?.garantiaEstado === 'liberada')) {
    throw ApiError.conflict('El voucher de una garantía procesada no se puede reemplazar.', 'RENTAL_CONTRACT_DOCUMENTS_IMMUTABLE');
  }
  if (existing && (tipo === 'tarjeta_credito' || tipo === 'garantia_voucher' || tipo === 'contrato_firmado')
    && (contract?.signedAt || contract?.signatureStorageKey || contract?.signedSnapshot)) {
    throw ApiError.conflict('Los documentos financieros de un contrato firmado no se pueden reemplazar.', 'RENTAL_CONTRACT_DOCUMENTS_IMMUTABLE');
  }
  return existing;
};

export const saveRentalDocument = async (
  id: number, tipo: RentalDocumentType, revision: number, file: Express.Multer.File, actor: number, masked?: '1',
) => {
  if (tipo === 'tarjeta_credito' && masked !== '1') {
    throw ApiError.badRequest('Oculta los datos sensibles de la tarjeta antes de adjuntar la imagen.', undefined, 'RENTAL_CARD_MASK_REQUIRED');
  }
  await getRentalBooking(id);
  const prepared = await prepareRentalDocument(file, tipo === 'tarjeta_credito');
  const storageKey = `rental-documents/${id}/${randomUUID()}.${prepared.extension}`;
  let stored = false;
  const result = await sequelize.transaction(async (transaction) => {
    const existing = await lockDocument(id, tipo, revision, transaction);
    await storeFile(storageKey, prepared.bytes, prepared.mimeType);
    stored = true;
    const oldKey = existing?.storageKey;
    const data = {
      storageKey, mimeType: prepared.mimeType, sizeBytes: prepared.bytes.length, uploadedBy: actor,
      revision: revision + 1,
    };
    const document = existing ? await existing.update(data, { transaction }) :
      await RentalDocument.create({ ...data, reservationId: id, tipo }, { transaction });
    await audit(id, 'document_saved', actor, { tipo, revision: document.revision, storageKey,
      ...(tipo === 'garantia_voucher' ? { sha256Original: createHash('sha256').update(file.buffer).digest('hex') } : {}),
      ...(tipo === 'tarjeta_credito' ? { masked: true } : {}) }, transaction);
    return { document: serializeDocument(document), oldKey };
  }).catch(async (error: unknown) => {
    if (stored) await removeStoredFile(storageKey, false);
    throw error;
  });
  if (result.oldKey) await removeStoredFile(result.oldKey);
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
