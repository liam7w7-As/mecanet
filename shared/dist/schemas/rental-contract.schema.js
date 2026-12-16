import { z } from 'zod';
import { rentalDiscountSchema } from './rental-discount.schema.js';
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
    descuento: rentalDiscountSchema.nullable().optional(),
    lineas: z.array(z.object({ id: text(60).min(1), precioUnitario: money, incluido: z.boolean().optional() }).strict()).max(64)
        .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length, 'No repitas conceptos'),
}).strict();
const driverSchema = z.object({
    nombre: text(180),
    licencia: text(40),
    clase: text(24),
    vencimiento: z.union([z.string().date(), z.literal('')]),
});
export const DEFAULT_RENTAL_CONTRACT_CONDITIONS = 'El vehículo se entrega en el estado que consta en el acta de entrega. Solo podrán conducirlo las personas autorizadas en este contrato con licencia vigente. El arrendatario deberá respetar las normas de tránsito, informar sin demora cualquier incidente y devolver el vehículo en el lugar, fecha y hora acordados. La devolución y el estado del vehículo se registrarán en el acta correspondiente. La garantía se gestionará conforme a las condiciones pactadas en este contrato.';
export const RENTAL_ADDITIONAL_LICENSE_TYPES = ['licencia_extra_1', 'licencia_extra_2', 'licencia_extra_3'];
export const rentalContractFieldsSchema = z.object({
    nombre: text(180).min(1, 'Indica el nombre del arrendatario'),
    nombreDocumentoIdentidad: text(180).optional(),
    rut: text(20),
    email: z.union([z.string().trim().email('Ingresa un correo válido').max(180), z.literal('')]),
    telefono: text(30),
    domicilio: text(220),
    conductor: driverSchema,
    conductoresAdicionales: z.array(driverSchema.extend({
        nombre: text(180).min(1, 'Indica el nombre del conductor adicional'),
        documentoLicencia: z.enum(RENTAL_ADDITIONAL_LICENSE_TYPES).optional(),
    })).max(3).refine((drivers) => {
        const documents = drivers.flatMap(({ documentoLicencia }) => documentoLicencia ? [documentoLicencia] : []);
        return new Set(documents).size === documents.length;
    }, 'No asignes el mismo adjunto a dos conductores'),
    kilometrajeSalida: z.number().int().min(0).max(9_999_999).nullable(),
    combustibleSalida: text(24),
    montoGarantia: z.number().int().min(0).max(999_999_999).nullable(),
    garantiaTarifaId: z.string().trim().min(1).max(60).regex(/^[a-z0-9_-]+$/).nullable().optional(),
    garantiaCategoriaId: z.string().trim().min(1).max(60).regex(/^[a-z0-9_-]+$/).nullable().optional(),
    garantiaNombre: text(100).nullable().optional(),
    tarifaMensual: money.min(1).nullable().optional(),
    ultimosCuatro: z.string().regex(/^(?:[0-9]{4})?$/, 'Ingresa solo los últimos cuatro dígitos'),
    titularTarjeta: text(180).optional(), marcaTarjeta: text(40).optional(), bancoTarjeta: text(100).optional(),
    autorizacion: z.string().trim().max(40)
        .regex(/^[-A-Za-z0-9 ]*$/, 'Usa la referencia de autorización del terminal')
        .refine((value) => !/^\d{12,19}$/.test(value.replace(/[- ]/g, '')), 'Ingresa la referencia de autorización, no el número de tarjeta'),
    notas: text(2000),
    condiciones: text(16000),
    documentosCliente: z.array(z.number().int().positive()).max(30)
        .refine((ids) => new Set(ids).size === ids.length, 'No repitas documentos').optional(),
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
    'pasaporte', ...RENTAL_ADDITIONAL_LICENSE_TYPES,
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
    tarjeta_credito: 'Tarjeta de crédito o débito', garantia_voucher: 'Voucher de garantía',
    pasaporte: 'Pasaporte',
    licencia_extra_1: 'Licencia de conductor adicional · 1',
    licencia_extra_2: 'Licencia de conductor adicional · 2',
    licencia_extra_3: 'Licencia de conductor adicional · 3',
};
export const isPrivateRentalDocument = (type) => type === 'contrato_firmado' || type === 'tarjeta_credito' || type === 'garantia_voucher' || type === 'pasaporte' || type.startsWith('ci_') || type.startsWith('licencia_');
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
