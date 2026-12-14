import { z } from 'zod';
export declare const RENTAL_IDENTITY_DOCUMENT_TYPES: readonly ["ci", "licencia", "pasaporte"];
export declare const rentalIdentityScanInputSchema: z.ZodObject<{
    tipo: z.ZodEnum<["ci", "licencia", "pasaporte"]>;
}, "strict", z.ZodTypeAny, {
    tipo: "licencia" | "pasaporte" | "ci";
}, {
    tipo: "licencia" | "pasaporte" | "ci";
}>;
export declare const rentalIdentityScanResultSchema: z.ZodObject<{
    documento: z.ZodEnum<["ci", "licencia", "pasaporte", "desconocido"]>;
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
    documento: "desconocido" | "licencia" | "pasaporte" | "ci";
    advertencias: string[];
    licencia: string | null;
    clase: string | null;
    domicilio: string | null;
}, {
    nombre: string | null;
    rut: string | null;
    vencimiento: string | null;
    documento: "desconocido" | "licencia" | "pasaporte" | "ci";
    advertencias: string[];
    licencia: string | null;
    clase: string | null;
    domicilio: string | null;
}>;
export type RentalIdentityDocumentType = typeof RENTAL_IDENTITY_DOCUMENT_TYPES[number];
export type RentalIdentityScanResult = z.infer<typeof rentalIdentityScanResultSchema>;
export declare const rentalGuaranteeScanInputSchema: z.ZodObject<{
    tipo: z.ZodEnum<["voucher", "tarjeta_enmascarada"]>;
    masked: z.ZodLiteral<"1">;
}, "strict", z.ZodTypeAny, {
    tipo: "voucher" | "tarjeta_enmascarada";
    masked: "1";
}, {
    tipo: "voucher" | "tarjeta_enmascarada";
    masked: "1";
}>;
export type RentalGuaranteeScanType = z.infer<typeof rentalGuaranteeScanInputSchema>['tipo'];
export declare const rentalGuaranteeScanResultSchema: z.ZodObject<{
    documento: z.ZodEnum<["voucher", "tarjeta_enmascarada", "desconocido"]>;
    titularTarjeta: z.ZodNullable<z.ZodString>;
    marcaTarjeta: z.ZodNullable<z.ZodString>;
    bancoTarjeta: z.ZodNullable<z.ZodString>;
    ultimosCuatro: z.ZodNullable<z.ZodString>;
    montoGarantia: z.ZodNullable<z.ZodNumber>;
}, "strict", z.ZodTypeAny, {
    documento: "desconocido" | "voucher" | "tarjeta_enmascarada";
    montoGarantia: number | null;
    ultimosCuatro: string | null;
    titularTarjeta: string | null;
    marcaTarjeta: string | null;
    bancoTarjeta: string | null;
}, {
    documento: "desconocido" | "voucher" | "tarjeta_enmascarada";
    montoGarantia: number | null;
    ultimosCuatro: string | null;
    titularTarjeta: string | null;
    marcaTarjeta: string | null;
    bancoTarjeta: string | null;
}>;
export type RentalGuaranteeScanResult = z.infer<typeof rentalGuaranteeScanResultSchema>;
export declare function normalizeRentalPersonName(value: string): string;
export declare function rentalPersonNameMismatch(expected: string, actual: string): boolean;
