import { Quotation } from '../models/Quotation.js';
import { hasPermission } from '../services/permission.service.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

import type { Action, PermissionDefinition, QuotationOrigin, QuotationQueryInput } from '@unithor/shared';

const can = (userId: number, permissions: PermissionDefinition[]) =>
  Promise.all(permissions.map(({ modulo, accion }) => hasPermission(userId, modulo, accion)))
    .then((checks) => checks.some(Boolean));

export const scopeQuotationList = async (userId: number, query: QuotationQueryInput): Promise<QuotationQueryInput> => {
  if (query.origen === 'dp') {
    if (!await hasPermission(userId, 'cotizaciones_dp', 'read')) throw ApiError.forbidden('No tienes acceso a Cotizaciones D&P.');
    return query;
  }
  const [general, dp] = await Promise.all([
    can(userId, [{ modulo: 'comercial', accion: 'read' }, { modulo: 'finanzas', accion: 'read' }]),
    query.origen === undefined && hasPermission(userId, 'cotizaciones_dp', 'read'),
  ]);
  if (!general && !dp) throw ApiError.forbidden('No tienes permiso para consultar cotizaciones.');
  return general && dp ? query : { ...query, origen: general ? 'general' : 'dp' };
};

export const assertQuotationPermission = async (
  userId: number, origen: QuotationOrigin, accion: Action, alternatives: PermissionDefinition[] = [],
) => {
  const modulo = origen === 'dp' ? 'cotizaciones_dp' : 'comercial';
  if (!await can(userId, [{ modulo, accion }, ...alternatives])) throw ApiError.forbidden('No tienes permiso para esta acción en la cotización.');
};

/** The origin of an existing record is saved in the database, independent of request input. */
export const authorizeQuotation = (accion: Action, alternatives: PermissionDefinition[] = [], dpAlternatives = alternatives) =>
  asyncHandler(async (req, _res, next) => {
    if (!req.user) throw ApiError.unauthorized();
    const quotation = await Quotation.findByPk(Number(req.params.id), { attributes: ['origen'] });
    if (!quotation) throw ApiError.notFound('Cotización no encontrada');
    const origin = quotation.origen ?? 'general';
    await assertQuotationPermission(req.user.id, origin, accion, origin === 'dp' ? dpAlternatives : alternatives);
    next();
  });
