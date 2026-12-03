import { z } from 'zod';
export const rentalCalendarMonthSchema = z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/, 'Indica un mes en formato AAAA-MM');
export const rentalCalendarQuerySchema = z.object({
    mes: rentalCalendarMonthSchema,
    pendientes: z.enum(['0', '1']).default('0').transform((value) => value === '1'),
});
export const getDaysInRentalMonth = (month) => {
    const [year, number] = month.split('-').map(Number);
    return new Date(Date.UTC(year, number, 0)).getUTCDate();
};
