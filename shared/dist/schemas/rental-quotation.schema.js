import { z } from 'zod';
import { createRentalReservationSchema, rentalReservationQuerySchema, RENTAL_VEHICLE_SIZES } from './rental.schema.js';
import { rutSchema } from './client.schema.js';
export const RENTAL_QUOTATION_STATES = ['cotizada', 'reservada', 'cancelada'];
export const RENTAL_QUOTATION_STATE_LABELS = {
    cotizada: 'Cotizada', reservada: 'Reservada', cancelada: 'Cancelada',
};
export const createRentalQuotationSchema = createRentalReservationSchema.and(z.object({
    rentalClientId: z.number().int().positive().max(2_147_483_647).nullable().optional(),
})).refine((input) => !input.clientId || !input.rentalClientId, { message: 'Selecciona un solo cliente', path: ['rentalClientId'] });
export const createRentalQuotationClientSchema = z.object({
    nombre: z.string().trim().min(1, 'Indica el nombre del cliente').max(180),
    rut: rutSchema,
    email: z.string().trim().email('Ingresa un correo válido').max(180),
    telefono: z.string().trim().max(30),
}).strict();
export const updateRentalQuotationSchema = z.object({
    revision: z.number().int().positive(), input: createRentalQuotationSchema,
}).strict();
export const convertRentalQuotationSchema = z.object({ revision: z.number().int().positive() }).strict();
export const rentalQuotationQuerySchema = rentalReservationQuerySchema.omit({ estado: true, modelo: true, etapa: true }).extend({
    estado: z.enum(RENTAL_QUOTATION_STATES).optional(),
    tamano: z.enum(RENTAL_VEHICLE_SIZES).optional(),
});
