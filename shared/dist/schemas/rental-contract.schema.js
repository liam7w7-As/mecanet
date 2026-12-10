import { z } from 'zod';
import { createRentalReservationSchema, rentalCategoryFilterSchema } from './rental.schema.js';
const text = (max) => z.string().trim().max(max);
const money = z.number().int().min(0).max(999_999_999);
export const RENTAL_CONTRACT_STATES = ['borrador', 'activo', 'devuelto_por_cobrar', 'finalizado', 'anulado'];
export const RENTAL_CONTRACT_STATE_LABELS = {
    borrador: 'Borrador', activo: 'Activo', devuelto_por_cobrar: 'Devuelto por cobrar', finalizado: 'Finalizado', anulado: 'Anulado',
};
export const rentalSignatureInputSchema = z.object({
    revision: z.number().int().nonnegative(), nombre: text(180).min(1, 'Indica quién firma'),
    firma: z.string().min(100, 'Dibuja la firma').max(1_000_000).regex(/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/, 'La firma debe ser una imagen PNG'),
}).strict();
export const rentalContractPricesSchema = z.object({
    precioDiario: money.min(1).optional(),
    lineas: z.array(z.object({ id: text(60).min(1), precioUnitario: money, incluido: z.boolean().optional() }).strict()).max(64)
        .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length, 'No repitas conceptos'),
}).strict();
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
    tarifaMensual: money.min(1).nullable().optional(),
    ultimosCuatro: z.string().regex(/^(?:[0-9]{4})?$/, 'Ingresa solo los últimos cuatro dígitos'),
    titularTarjeta: text(180).optional(), marcaTarjeta: text(40).optional(), bancoTarjeta: text(100).optional(),
    autorizacion: z.string().trim().max(40)
        .regex(/^[-A-Za-z0-9 ]*$/, 'Usa la referencia de autorización del terminal')
        .refine((value) => !/^\d{12,19}$/.test(value.replace(/[- ]/g, '')), 'Ingresa la referencia de autorización, no el número de tarjeta'),
    notas: text(2000),
    condiciones: text(16000),
}).strict();
export const rentalContractWriteSchema = z.object({
    revision: z.number().int().nonnegative(),
    campos: rentalContractFieldsSchema,
    tipo: z.enum(['normal', 'convenio']).optional(),
    arriendo: createRentalReservationSchema.optional(), precios: rentalContractPricesSchema.optional(),
}).strict();
export const createDirectRentalContractSchema = z.object({
    arriendo: createRentalReservationSchema, campos: rentalContractFieldsSchema.optional(),
    tipo: z.enum(['normal', 'convenio']).optional(),
    tarifaMensual: money.min(1).optional(),
    agreementClientId: z.number().int().positive().max(2_147_483_647).optional(),
}).strict();
export const RENTAL_DOCUMENT_TYPES = [
    'ci_frente', 'ci_reverso', 'licencia_frente', 'licencia_reverso',
    'contrato_firmado', 'manual', 'siniestro', 'advertencias',
    'tarjeta_credito', 'garantia_voucher',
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
    tarjeta_credito: 'Tarjeta de crédito', garantia_voucher: 'Voucher de garantía',
};
export const isPrivateRentalDocument = (type) => type === 'contrato_firmado' || type === 'tarjeta_credito' || type === 'garantia_voucher' || type.startsWith('ci_') || type.startsWith('licencia_');
export const rentalContractPaymentSchema = z.object({
    requestId: z.string().uuid(), monto: money.min(1), metodo: z.enum(['efectivo', 'transferencia', 'tarjeta']),
    referencia: text(100), notas: text(500),
}).strict();
export const rentalContractChargeSchema = z.object({ requestId: z.string().uuid(), nombre: text(180).min(1), monto: money.min(1) }).strict();
export const rentalContractExtensionSchema = z.object({ requestId: z.string().uuid(), devolucionAt: z.string().datetime(), motivo: text(500).min(1) }).strict();
export const rentalContractDirectoryQuerySchema = z.object({
    fechaDesde: z.string().date().optional(), fechaHasta: z.string().date().optional(),
    categoriaRentacar: rentalCategoryFilterSchema,
    q: text(100).optional(),
    page: z.coerce.number().int().min(1).max(100000).default(1),
}).strict();
