import { z } from 'zod';
export const RENTAL_IDENTITY_DOCUMENT_TYPES = ['ci', 'licencia', 'pasaporte'];
export const rentalIdentityScanInputSchema = z.object({ tipo: z.enum(RENTAL_IDENTITY_DOCUMENT_TYPES) }).strict();
const text = (max) => z.string().trim().max(max).nullable();
export const rentalIdentityScanResultSchema = z.object({
    documento: z.enum([...RENTAL_IDENTITY_DOCUMENT_TYPES, 'desconocido']),
    nombre: text(180), rut: text(20), domicilio: text(220), licencia: text(40), clase: text(24),
    vencimiento: z.string().date().nullable(),
    advertencias: z.array(z.string().trim().max(300)).max(10),
}).strict();
export const rentalGuaranteeScanInputSchema = z.object({
    tipo: z.enum(['voucher', 'tarjeta_enmascarada']),
    masked: z.literal('1'),
}).strict();
export const rentalGuaranteeScanResultSchema = z.object({
    documento: z.enum(['voucher', 'tarjeta_enmascarada', 'desconocido']),
    titularTarjeta: text(180), marcaTarjeta: text(40), bancoTarjeta: text(100),
    ultimosCuatro: z.string().regex(/^\d{4}$/).nullable(),
    montoGarantia: z.number().int().positive().max(999_999_999).nullable(),
}).strict();
export function normalizeRentalPersonName(value) {
    return value.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase()
        .split(/[^\p{L}]+/u).filter(Boolean).sort().join(' ');
}
export function rentalPersonNameMismatch(expected, actual) {
    const left = normalizeRentalPersonName(expected);
    const right = normalizeRentalPersonName(actual);
    return Boolean(left && right && left !== right);
}
