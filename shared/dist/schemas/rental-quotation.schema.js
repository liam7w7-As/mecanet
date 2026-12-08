import { z } from 'zod';
import { createRentalReservationSchema, rentalReservationQuerySchema, RENTAL_VEHICLE_SIZES } from './rental.schema.js';
export const RENTAL_QUOTATION_STATES = ['cotizada', 'reservada', 'cancelada'];
export const RENTAL_QUOTATION_STATE_LABELS = {
    cotizada: 'Cotizada', reservada: 'Reservada', cancelada: 'Cancelada',
};
export const createRentalQuotationSchema = createRentalReservationSchema;
export const updateRentalQuotationSchema = z.object({
    revision: z.number().int().positive(), input: createRentalQuotationSchema,
}).strict();
export const convertRentalQuotationSchema = z.object({ revision: z.number().int().positive() }).strict();
export const rentalQuotationQuerySchema = rentalReservationQuerySchema.omit({ estado: true, modelo: true, etapa: true }).extend({
    estado: z.enum(RENTAL_QUOTATION_STATES).optional(),
    tamano: z.enum(RENTAL_VEHICLE_SIZES).optional(),
});
