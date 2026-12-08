import { z } from 'zod';
export declare const RENTAL_IDENTITY_DOCUMENT_TYPES: readonly ["ci", "licencia"];
export declare const rentalIdentityScanInputSchema: z.ZodObject<{
    tipo: z.ZodEnum<["ci", "licencia"]>;
}, "strict", z.ZodTypeAny, {
    tipo: "licencia" | "ci";
}, {
    tipo: "licencia" | "ci";
}>;
export declare const rentalIdentityScanResultSchema: z.ZodObject<{
    documento: z.ZodEnum<["ci", "licencia", "desconocido"]>;
    nombre: z.ZodNullable<z.ZodString>;
    rut: z.ZodNullable<z.ZodString>;
    domicilio: z.ZodNullable<z.ZodString>;
    licencia: z.ZodNullable<z.ZodString>;
    clase: z.ZodNullable<z.ZodString>;
    vencimiento: z.ZodNullable<z.ZodString>;
    advertencias: z.ZodArray<z.ZodString, "many">;
}, "strict", z.ZodTypeAny, {
    nombre: string | null;
    rut: string | null;
    vencimiento: string | null;
    documento: "desconocido" | "licencia" | "ci";
    advertencias: string[];
    licencia: string | null;
    clase: string | null;
    domicilio: string | null;
}, {
    nombre: string | null;
    rut: string | null;
    vencimiento: string | null;
    documento: "desconocido" | "licencia" | "ci";
    advertencias: string[];
    licencia: string | null;
    clase: string | null;
    domicilio: string | null;
}>;
export type RentalIdentityDocumentType = typeof RENTAL_IDENTITY_DOCUMENT_TYPES[number];
export type RentalIdentityScanResult = z.infer<typeof rentalIdentityScanResultSchema>;
