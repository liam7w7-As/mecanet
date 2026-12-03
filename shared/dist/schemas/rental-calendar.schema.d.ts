import { z } from 'zod';
import type { RentalState } from './rental.schema.js';
export declare const rentalCalendarMonthSchema: z.ZodString;
export declare const rentalCalendarQuerySchema: z.ZodObject<{
    mes: z.ZodString;
    pendientes: z.ZodEffects<z.ZodDefault<z.ZodEnum<["0", "1"]>>, boolean, "0" | "1" | undefined>;
}, "strip", z.ZodTypeAny, {
    mes: string;
    pendientes: boolean;
}, {
    mes: string;
    pendientes?: "0" | "1" | undefined;
}>;
export type RentalCalendarQuery = z.infer<typeof rentalCalendarQuerySchema>;
export interface RentalCalendarVehicle {
    id: number;
    patente: string;
    modelo: string;
    disponibleEnFlota: boolean;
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
export declare const getDaysInRentalMonth: (month: string) => number;
