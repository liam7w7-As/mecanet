import { z } from 'zod';

import { createRentalReservationSchema, rentalReservationQuerySchema, RENTAL_VEHICLE_SIZES } from './rental.schema.js';

import type { CreateRentalReservation, RentalBookingDetails } from './rental.schema.js';

export const RENTAL_QUOTATION_STATES = ['cotizada', 'reservada', 'cancelada'] as const;
export type RentalQuotationState = typeof RENTAL_QUOTATION_STATES[number];
export const RENTAL_QUOTATION_STATE_LABELS: Record<RentalQuotationState, string> = {
  cotizada: 'Cotizada', reservada: 'Reservada', cancelada: 'Cancelada',
};
export const createRentalQuotationSchema = createRentalReservationSchema;
export type CreateRentalQuotation = CreateRentalReservation;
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
