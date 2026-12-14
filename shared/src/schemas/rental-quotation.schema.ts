import { z } from 'zod';

import { createRentalReservationSchema, rentalReservationQuerySchema, RENTAL_VEHICLE_SIZES } from './rental.schema.js';
import { rutSchema } from './client.schema.js';

import type { RentalBookingDetails } from './rental.schema.js';

export const RENTAL_QUOTATION_STATES = ['cotizada', 'reservada', 'cancelada'] as const;
export type RentalQuotationState = typeof RENTAL_QUOTATION_STATES[number];
export const RENTAL_QUOTATION_STATE_LABELS: Record<RentalQuotationState, string> = {
  cotizada: 'Cotizada', reservada: 'Reservada', cancelada: 'Cancelada',
};
export const createRentalQuotationSchema = createRentalReservationSchema.and(z.object({
  rentalClientId: z.number().int().positive().max(2_147_483_647).nullable().optional(),
})).refine((input) => !input.clientId || !input.rentalClientId, { message: 'Selecciona un solo cliente', path: ['rentalClientId'] });
export type CreateRentalQuotation = z.infer<typeof createRentalQuotationSchema>;
export const createRentalQuotationClientSchema = z.object({
  nombre: z.string().trim().min(1, 'Indica el nombre del cliente').max(180),
  rut: rutSchema,
  email: z.string().trim().email('Ingresa un correo válido').max(180),
  telefono: z.string().trim().max(30),
}).strict();
export type CreateRentalQuotationClient = z.infer<typeof createRentalQuotationClientSchema>;
export interface RentalQuotationClient {
  id: number;
  nombre: string;
  rut: string | null;
  email: string;
  telefono: string;
}
export const updateRentalQuotationSchema = z.object({
  revision: z.number().int().positive(), input: createRentalQuotationSchema,
}).strict();
export const convertRentalQuotationSchema = z.object({ revision: z.number().int().positive() }).strict();
export type UpdateRentalQuotation = z.infer<typeof updateRentalQuotationSchema>;
export type ConvertRentalQuotation = z.infer<typeof convertRentalQuotationSchema>;
export const rentalQuotationQuerySchema = rentalReservationQuerySchema.omit({ estado: true, modelo: true, etapa: true }).extend({
  estado: z.enum(RENTAL_QUOTATION_STATES).optional(),
  tamano: z.enum(RENTAL_VEHICLE_SIZES).optional(),
});
export type RentalQuotationQuery = z.infer<typeof rentalQuotationQuerySchema>;
export interface RentalQuotation {
  id: number;
  codigo: string;
  revision: number;
  estado: RentalQuotationState;
  fleetVehicleId: number;
  clientId: number | null;
  input: CreateRentalQuotation;
  detalle: RentalBookingDetails;
  reservationId: number | null;
  reservationCodigo: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface RentalQuotationPage {
  items: RentalQuotation[];
  total: number;
  page: number;
  pageSize: number;
}
