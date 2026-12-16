import { z } from 'zod';
export declare const rentalDiscountSchema: z.ZodEffects<z.ZodObject<{
    tipo: z.ZodEnum<["porcentaje", "monto"]>;
    valor: z.ZodNumber;
}, "strict", z.ZodTypeAny, {
    tipo: "porcentaje" | "monto";
    valor: number;
}, {
    tipo: "porcentaje" | "monto";
    valor: number;
}>, {
    tipo: "porcentaje" | "monto";
    valor: number;
}, {
    tipo: "porcentaje" | "monto";
    valor: number;
}>;
export declare const rentalDiscountRuleSchema: z.ZodEffects<z.ZodObject<{
    desdeDias: z.ZodNumber;
    hastaDias: z.ZodNullable<z.ZodNumber>;
    tipo: z.ZodEnum<["porcentaje", "monto"]>;
    valor: z.ZodNumber;
}, "strict", z.ZodTypeAny, {
    tipo: "porcentaje" | "monto";
    valor: number;
    desdeDias: number;
    hastaDias: number | null;
}, {
    tipo: "porcentaje" | "monto";
    valor: number;
    desdeDias: number;
    hastaDias: number | null;
}>, {
    tipo: "porcentaje" | "monto";
    valor: number;
    desdeDias: number;
    hastaDias: number | null;
}, {
    tipo: "porcentaje" | "monto";
    valor: number;
    desdeDias: number;
    hastaDias: number | null;
}>;
export type RentalDiscount = z.infer<typeof rentalDiscountSchema>;
export type RentalDiscountRule = z.infer<typeof rentalDiscountRuleSchema>;
export type RentalDiscountSnapshot = RentalDiscount & {
    monto: number;
};
