import { z } from 'zod';

import { rentalCategoryFilterSchema, RENTAL_VEHICLE_SIZES } from './rental.schema.js';

import type { RentalState, RentalVehicleSize } from './rental.schema.js';

export const rentalCalendarMonthSchema = z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/, 'Indica un mes en formato AAAA-MM');
export const rentalCalendarQuerySchema = z.object({
  mes: rentalCalendarMonthSchema,
  pendientes: z.enum(['0', '1']).default('0').transform((value) => value === '1'),
  categoriaRentacar: rentalCategoryFilterSchema,
  tamano: z.enum(RENTAL_VEHICLE_SIZES).optional(),
  tipoVehiculo: z.string().trim().min(1).max(80).optional(),
  estado: z.enum(['pendiente', 'activo', 'devuelto']).optional(),
});

export type RentalCalendarQuery = z.infer<typeof rentalCalendarQuerySchema>;

export interface RentalCalendarVehicle {
  id: number;
  patente: string;
  modelo: string;
  disponibleEnFlota: boolean;
  tamano?: RentalVehicleSize | null;
  tipoVehiculo?: string | null;
}

export interface RentalCalendarBooking {
  id: number;
  codigo: string;
  fleetVehicleId: number;
  cliente: string;
  estado: Extract<RentalState, 'pendiente' | 'activo' | 'devuelto'>;
  retiroAt: string;
  devolucionAt: string;
  entregadoAt: string | null;
  devueltoAt: string | null;
  finOcupacionAt: string;
  lugarRetiro: string;
  lugarDevolucion: string;
  total: number;
  recargo: number;
}

export interface RentalCalendar {
  mes: string;
  dias: number;
  vehiculos: RentalCalendarVehicle[];
  reservas: RentalCalendarBooking[];
}

export const getDaysInRentalMonth = (month: string): number => {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number, 0)).getUTCDate();
};
