import { z } from 'zod';
import { rentalCategoryFilterSchema, RENTAL_VEHICLE_SIZES } from './rental.schema.js';
export const rentalCalendarMonthSchema = z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/, 'Indica un mes en formato AAAA-MM');
export const rentalCalendarQuerySchema = z.object({
    mes: rentalCalendarMonthSchema,
    pendientes: z.enum(['0', '1']).default('0').transform((value) => value === '1'),
    categoriaRentacar: rentalCategoryFilterSchema,
    tamano: z.enum(RENTAL_VEHICLE_SIZES).optional(),
    tipoVehiculo: z.string().trim().min(1).max(80).optional(),
    estado: z.enum(['pendiente', 'activo', 'devuelto']).optional(),
});
export const getDaysInRentalMonth = (month) => {
    const [year, number] = month.split('-').map(Number);
    return new Date(Date.UTC(year, number, 0)).getUTCDate();
};
