import { z } from 'zod';

/** A suggestion is never a price instruction. Only an explicitly submitted discount is charged. */
const discountFields = {
  tipo: z.enum(['porcentaje', 'monto']),
  valor: z.number().finite().min(0).max(999_999_999),
};
const validDiscount = (value: { tipo: 'porcentaje' | 'monto'; valor: number }) =>
  value.tipo === 'porcentaje'
    ? value.valor <= 100 && Math.abs(value.valor * 100 - Math.round(value.valor * 100)) < 1e-6
    : Number.isSafeInteger(value.valor);
export const rentalDiscountSchema = z.object(discountFields).strict()
  .refine(validDiscount, 'Usa un porcentaje de 0 a 100 con hasta dos decimales o un monto entero en pesos');
export const rentalDiscountRuleSchema = z.object({
  ...discountFields,
  desdeDias: z.number().int().min(1).max(3650),
  hastaDias: z.number().int().min(1).max(3650).nullable(),
}).strict().refine(validDiscount, 'Revisa el porcentaje o monto del descuento');
export type RentalDiscount = z.infer<typeof rentalDiscountSchema>;
export type RentalDiscountRule = z.infer<typeof rentalDiscountRuleSchema>;
export type RentalDiscountSnapshot = RentalDiscount & { monto: number };
