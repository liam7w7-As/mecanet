import { z } from 'zod';
import { createRentalReservationSchema } from './rental.schema.js';
const text = (max) => z.string().trim().max(max);
const driverSchema = z.object({
    nombre: text(180),
    licencia: text(40),
    clase: text(24),
    vencimiento: z.union([z.string().date(), z.literal('')]),
});
export const rentalContractFieldsSchema = z.object({
    nombre: text(180).min(1, 'Indica el nombre del arrendatario'),
    rut: text(20),
    email: z.union([z.string().trim().email('Ingresa un correo válido').max(180), z.literal('')]),
    telefono: text(30),
    domicilio: text(220),
    conductor: driverSchema,
    conductoresAdicionales: z.array(driverSchema.extend({ nombre: text(180).min(1, 'Indica el nombre del conductor adicional') })).max(3),
    kilometrajeSalida: z.number().int().min(0).max(9_999_999).nullable(),
    combustibleSalida: text(24),
    montoGarantia: z.number().int().min(0).max(999_999_999).nullable(),
    ultimosCuatro: z.string().regex(/^(?:[0-9]{4})?$/, 'Ingresa solo los últimos cuatro dígitos'),
    autorizacion: z.string().trim().max(40)
        .regex(/^[-A-Za-z0-9 ]*$/, 'Usa la referencia de autorización del terminal')
        .refine((value) => !/^\d{12,19}$/.test(value.replace(/[- ]/g, '')), 'Ingresa la referencia de autorización, no el número de tarjeta'),
    notas: text(2000),
    condiciones: text(16000),
}).strict();
export const rentalContractWriteSchema = z.object({
    revision: z.number().int().nonnegative(),
    campos: rentalContractFieldsSchema,
});
export const createDirectRentalContractSchema = z.object({
    arriendo: createRentalReservationSchema, campos: rentalContractFieldsSchema.optional(),
}).strict();
export const RENTAL_DOCUMENT_TYPES = [
    'ci_frente', 'ci_reverso', 'licencia_frente', 'licencia_reverso',
    'contrato_firmado', 'manual', 'siniestro', 'advertencias',
];
export const RENTAL_DOCUMENT_LABELS = {
    ci_frente: 'Cédula de identidad · Frente',
    ci_reverso: 'Cédula de identidad · Reverso',
    licencia_frente: 'Licencia de conducir · Frente',
    licencia_reverso: 'Licencia de conducir · Reverso',
    contrato_firmado: 'Contrato firmado',
    manual: 'Manual',
    siniestro: 'Procedimiento de siniestro',
    advertencias: 'Advertencias',
};
export const isPrivateRentalDocument = (type) => type === 'contrato_firmado' || type.startsWith('ci_') || type.startsWith('licencia_');
