import { z } from 'zod';
export const RENTAL_IDENTITY_DOCUMENT_TYPES = ['ci', 'licencia'];
export const rentalIdentityScanInputSchema = z.object({ tipo: z.enum(RENTAL_IDENTITY_DOCUMENT_TYPES) }).strict();
const text = (max) => z.string().trim().max(max).nullable();
export const rentalIdentityScanResultSchema = z.object({
    documento: z.enum(['ci', 'licencia', 'desconocido']),
    nombre: text(180), rut: text(20), domicilio: text(220), licencia: text(40), clase: text(24),
    vencimiento: z.string().date().nullable(),
    advertencias: z.array(z.string().trim().max(300)).max(10),
}).strict();
