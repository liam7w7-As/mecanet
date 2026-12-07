import { z } from 'zod';
import { RENTAL_FEES, RENTAL_FEE_LABELS } from './rental.schema.js';
const key = z.string().trim().min(1).max(60).regex(/^[a-z0-9_-]+$/, 'Usa letras minúsculas, números o guiones');
const money = z.number().int().min(0).max(999_999_999);
export const RENTAL_CHARGE_MODES = ['unico', 'diario'];
export const rentalConceptSchema = z.object({
    id: key, nombre: z.string().trim().min(1).max(100), categoria: z.enum(RENTAL_FEES),
    cobro: z.enum(RENTAL_CHARGE_MODES), precio: money, activo: z.boolean(),
}).strict();
export const rentalLocationSchema = z.object({
    id: key, nombre: z.string().trim().min(1).max(180), entrega: money, devolucion: money, activo: z.boolean(),
}).strict();
export const rentalConfigurationSchema = z.object({
    conceptos: z.array(rentalConceptSchema).min(4).max(60),
    lugares: z.array(rentalLocationSchema).min(1).max(100),
}).strict().superRefine((value, ctx) => {
    for (const field of ['conceptos', 'lugares']) {
        if (new Set(value[field].map((entry) => entry.id)).size !== value[field].length)
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message: 'Hay identificadores repetidos' });
    }
    for (const id of RENTAL_FEES) {
        if (!value.conceptos.some((entry) => entry.id === id && entry.categoria === id))
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['conceptos'], message: `Conserva el concepto ${RENTAL_FEE_LABELS[id]}; puedes desactivarlo` });
    }
    if (!value.lugares.some((entry) => entry.activo))
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['lugares'], message: 'Mantén al menos un lugar activo' });
});
export const updateRentalConfigurationSchema = z.object({
    expectedRevision: z.number().int().positive(), configuration: rentalConfigurationSchema,
}).strict();
export const createDefaultRentalConfiguration = () => ({
    conceptos: RENTAL_FEES.map((id) => ({ id, nombre: RENTAL_FEE_LABELS[id], categoria: id, cobro: 'unico', precio: 0, activo: true })),
    lugares: [{ id: 'central', nombre: 'Central', entrega: 0, devolucion: 0, activo: true }],
});
export const RENTAL_RESOURCE_CATEGORIES = ['manual', 'seguro', 'emergencia', 'contactos', 'advertencias', 'otro'];
export const RENTAL_RESOURCE_TRIGGERS = ['confirmacion', 'entrega'];
export const rentalResourceInputSchema = z.object({
    nombre: z.string().trim().min(1).max(150), categoria: z.enum(RENTAL_RESOURCE_CATEGORIES),
    envios: z.array(z.enum(RENTAL_RESOURCE_TRIGGERS)).max(2).refine((entries) => new Set(entries).size === entries.length, 'No repitas un momento de envío'),
    activo: z.boolean(),
}).strict();
export const rentalExtraSelectionSchema = z.object({ conceptoId: key, cantidad: z.number().int().min(1).max(99) }).strict();
/** Resolves current charges; saved reservations retain the resulting amounts and labels. */
export function calculateRentalCharges(configuration, tariff, days, selection) {
    if (!Number.isInteger(days) || days < 1)
        throw new Error('Revisa la duración del arriendo');
    const concepts = new Map(configuration.conceptos.map((entry) => [entry.id, entry]));
    const resolve = (id, cantidad) => {
        const concept = concepts.get(id);
        if (!concept?.activo)
            throw new Error('Cambió un cargo seleccionado. Revisa los servicios de la reserva');
        const legacy = RENTAL_FEES.find((fee) => fee === id);
        let price = tariff.conceptos?.[id] ?? (legacy ? tariff[legacy] : concept.precio);
        const locationId = id === 'entrega' ? selection.lugarRetiroId : id === 'devolucion' ? selection.lugarDevolucionId : null;
        if (locationId) {
            const place = configuration.lugares.find((entry) => entry.id === locationId && entry.activo);
            if (!place)
                throw new Error('El lugar seleccionado ya no está disponible');
            price = id === 'entrega' ? place.entrega : place.devolucion;
        }
        const total = price * cantidad * (concept.cobro === 'diario' ? days : 1);
        if (!Number.isSafeInteger(total) || total > 999_999_999)
            throw new Error('El importe de los cargos supera el máximo permitido');
        return { conceptoId: id, nombre: concept.nombre, categoria: concept.categoria, cobro: concept.cobro, cantidad, precioUnitario: price, total };
    };
    const cargos = {};
    const cargoNombres = {};
    for (const fee of selection.cargos) {
        const resolved = resolve(fee, 1);
        cargos[fee] = resolved.total;
        cargoNombres[fee] = resolved.nombre;
    }
    const seen = new Set(selection.cargos);
    const adicionales = (selection.extras ?? []).map((entry) => {
        if (seen.has(entry.conceptoId) || RENTAL_FEES.some((fee) => fee === entry.conceptoId))
            throw new Error('No repitas cargos de la reserva');
        seen.add(entry.conceptoId);
        return resolve(entry.conceptoId, entry.cantidad);
    });
    const total = Object.values(cargos).reduce((sum, value) => sum + (value ?? 0), 0) + adicionales.reduce((sum, entry) => sum + entry.total, 0);
    if (!Number.isSafeInteger(total) || total > 999_999_999)
        throw new Error('El importe de los cargos supera el máximo permitido');
    return { cargos, cargoNombres, adicionales, total };
}
