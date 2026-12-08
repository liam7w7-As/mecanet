import { z } from 'zod';
import type { RentalFee, RentalTariff } from './rental.schema.js';
export declare const RENTAL_CHARGE_MODES: readonly ["unico", "diario"];
export declare const rentalConceptSchema: z.ZodObject<{
    id: z.ZodString;
    nombre: z.ZodString;
    categoria: z.ZodEnum<["seguro", "extra", "entrega", "devolucion"]>;
    cobro: z.ZodEnum<["unico", "diario"]>;
    precio: z.ZodNumber;
    activo: z.ZodBoolean;
}, "strict", z.ZodTypeAny, {
    id: string;
    nombre: string;
    activo: boolean;
    precio: number;
    categoria: "entrega" | "devolucion" | "seguro" | "extra";
    cobro: "unico" | "diario";
}, {
    id: string;
    nombre: string;
    activo: boolean;
    precio: number;
    categoria: "entrega" | "devolucion" | "seguro" | "extra";
    cobro: "unico" | "diario";
}>;
export declare const rentalLocationSchema: z.ZodObject<{
    id: z.ZodString;
    nombre: z.ZodString;
    entrega: z.ZodNumber;
    devolucion: z.ZodNumber;
    activo: z.ZodBoolean;
}, "strict", z.ZodTypeAny, {
    entrega: number;
    id: string;
    nombre: string;
    activo: boolean;
    devolucion: number;
}, {
    entrega: number;
    id: string;
    nombre: string;
    activo: boolean;
    devolucion: number;
}>;
/** Named central rate card. Empty type and null size make it a fallback for any vehicle. */
export declare const rentalRateCardSchema: z.ZodObject<{
    id: z.ZodString;
    nombre: z.ZodString;
    descripcion: z.ZodDefault<z.ZodString>;
    activa: z.ZodDefault<z.ZodBoolean>;
    prioridad: z.ZodDefault<z.ZodNumber>;
    tipoVehiculo: z.ZodDefault<z.ZodString>;
    tamano: z.ZodDefault<z.ZodNullable<z.ZodEnum<["S", "M", "L", "XL"]>>>;
    precioDiario: z.ZodNumber;
    conceptos: z.ZodDefault<z.ZodEffects<z.ZodRecord<z.ZodString, z.ZodNumber>, Record<string, number>, Record<string, number>>>;
    incluidos: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
}, "strict", z.ZodTypeAny, {
    id: string;
    nombre: string;
    descripcion: string;
    activa: boolean;
    prioridad: number;
    tipoVehiculo: string;
    tamano: "L" | "S" | "M" | "XL" | null;
    precioDiario: number;
    conceptos: Record<string, number>;
    incluidos: string[];
}, {
    id: string;
    nombre: string;
    precioDiario: number;
    descripcion?: string | undefined;
    activa?: boolean | undefined;
    prioridad?: number | undefined;
    tipoVehiculo?: string | undefined;
    tamano?: "L" | "S" | "M" | "XL" | null | undefined;
    conceptos?: Record<string, number> | undefined;
    incluidos?: string[] | undefined;
}>;
/** Stored per-vehicle assignment. A null card means automatic matching by type and size. */
export declare const rentalVehicleRateAssignmentSchema: z.ZodObject<{
    version: z.ZodLiteral<2>;
    tipoVehiculo: z.ZodString;
    tamano: z.ZodDefault<z.ZodNullable<z.ZodEnum<["S", "M", "L", "XL"]>>>;
    tarifaId: z.ZodDefault<z.ZodNullable<z.ZodString>>;
    precioDiario: z.ZodDefault<z.ZodNullable<z.ZodNumber>>;
    conceptos: z.ZodDefault<z.ZodEffects<z.ZodRecord<z.ZodString, z.ZodNumber>, Record<string, number>, Record<string, number>>>;
    nota: z.ZodDefault<z.ZodString>;
}, "strict", z.ZodTypeAny, {
    version: 2;
    tipoVehiculo: string;
    tamano: "L" | "S" | "M" | "XL" | null;
    precioDiario: number | null;
    conceptos: Record<string, number>;
    tarifaId: string | null;
    nota: string;
}, {
    version: 2;
    tipoVehiculo: string;
    tamano?: "L" | "S" | "M" | "XL" | null | undefined;
    precioDiario?: number | null | undefined;
    conceptos?: Record<string, number> | undefined;
    tarifaId?: string | null | undefined;
    nota?: string | undefined;
}>;
export declare const rentalConfigurationSchema: z.ZodEffects<z.ZodObject<{
    conceptos: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        nombre: z.ZodString;
        categoria: z.ZodEnum<["seguro", "extra", "entrega", "devolucion"]>;
        cobro: z.ZodEnum<["unico", "diario"]>;
        precio: z.ZodNumber;
        activo: z.ZodBoolean;
    }, "strict", z.ZodTypeAny, {
        id: string;
        nombre: string;
        activo: boolean;
        precio: number;
        categoria: "entrega" | "devolucion" | "seguro" | "extra";
        cobro: "unico" | "diario";
    }, {
        id: string;
        nombre: string;
        activo: boolean;
        precio: number;
        categoria: "entrega" | "devolucion" | "seguro" | "extra";
        cobro: "unico" | "diario";
    }>, "many">;
    lugares: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        nombre: z.ZodString;
        entrega: z.ZodNumber;
        devolucion: z.ZodNumber;
        activo: z.ZodBoolean;
    }, "strict", z.ZodTypeAny, {
        entrega: number;
        id: string;
        nombre: string;
        activo: boolean;
        devolucion: number;
    }, {
        entrega: number;
        id: string;
        nombre: string;
        activo: boolean;
        devolucion: number;
    }>, "many">;
    tarifas: z.ZodDefault<z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        nombre: z.ZodString;
        descripcion: z.ZodDefault<z.ZodString>;
        activa: z.ZodDefault<z.ZodBoolean>;
        prioridad: z.ZodDefault<z.ZodNumber>;
        tipoVehiculo: z.ZodDefault<z.ZodString>;
        tamano: z.ZodDefault<z.ZodNullable<z.ZodEnum<["S", "M", "L", "XL"]>>>;
        precioDiario: z.ZodNumber;
        conceptos: z.ZodDefault<z.ZodEffects<z.ZodRecord<z.ZodString, z.ZodNumber>, Record<string, number>, Record<string, number>>>;
        incluidos: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    }, "strict", z.ZodTypeAny, {
        id: string;
        nombre: string;
        descripcion: string;
        activa: boolean;
        prioridad: number;
        tipoVehiculo: string;
        tamano: "L" | "S" | "M" | "XL" | null;
        precioDiario: number;
        conceptos: Record<string, number>;
        incluidos: string[];
    }, {
        id: string;
        nombre: string;
        precioDiario: number;
        descripcion?: string | undefined;
        activa?: boolean | undefined;
        prioridad?: number | undefined;
        tipoVehiculo?: string | undefined;
        tamano?: "L" | "S" | "M" | "XL" | null | undefined;
        conceptos?: Record<string, number> | undefined;
        incluidos?: string[] | undefined;
    }>, "many">>;
}, "strict", z.ZodTypeAny, {
    conceptos: {
        id: string;
        nombre: string;
        activo: boolean;
        precio: number;
        categoria: "entrega" | "devolucion" | "seguro" | "extra";
        cobro: "unico" | "diario";
    }[];
    lugares: {
        entrega: number;
        id: string;
        nombre: string;
        activo: boolean;
        devolucion: number;
    }[];
    tarifas: {
        id: string;
        nombre: string;
        descripcion: string;
        activa: boolean;
        prioridad: number;
        tipoVehiculo: string;
        tamano: "L" | "S" | "M" | "XL" | null;
        precioDiario: number;
        conceptos: Record<string, number>;
        incluidos: string[];
    }[];
}, {
    conceptos: {
        id: string;
        nombre: string;
        activo: boolean;
        precio: number;
        categoria: "entrega" | "devolucion" | "seguro" | "extra";
        cobro: "unico" | "diario";
    }[];
    lugares: {
        entrega: number;
        id: string;
        nombre: string;
        activo: boolean;
        devolucion: number;
    }[];
    tarifas?: {
        id: string;
        nombre: string;
        precioDiario: number;
        descripcion?: string | undefined;
        activa?: boolean | undefined;
        prioridad?: number | undefined;
        tipoVehiculo?: string | undefined;
        tamano?: "L" | "S" | "M" | "XL" | null | undefined;
        conceptos?: Record<string, number> | undefined;
        incluidos?: string[] | undefined;
    }[] | undefined;
}>, {
    conceptos: {
        id: string;
        nombre: string;
        activo: boolean;
        precio: number;
        categoria: "entrega" | "devolucion" | "seguro" | "extra";
        cobro: "unico" | "diario";
    }[];
    lugares: {
        entrega: number;
        id: string;
        nombre: string;
        activo: boolean;
        devolucion: number;
    }[];
    tarifas: {
        id: string;
        nombre: string;
        descripcion: string;
        activa: boolean;
        prioridad: number;
        tipoVehiculo: string;
        tamano: "L" | "S" | "M" | "XL" | null;
        precioDiario: number;
        conceptos: Record<string, number>;
        incluidos: string[];
    }[];
}, {
    conceptos: {
        id: string;
        nombre: string;
        activo: boolean;
        precio: number;
        categoria: "entrega" | "devolucion" | "seguro" | "extra";
        cobro: "unico" | "diario";
    }[];
    lugares: {
        entrega: number;
        id: string;
        nombre: string;
        activo: boolean;
        devolucion: number;
    }[];
    tarifas?: {
        id: string;
        nombre: string;
        precioDiario: number;
        descripcion?: string | undefined;
        activa?: boolean | undefined;
        prioridad?: number | undefined;
        tipoVehiculo?: string | undefined;
        tamano?: "L" | "S" | "M" | "XL" | null | undefined;
        conceptos?: Record<string, number> | undefined;
        incluidos?: string[] | undefined;
    }[] | undefined;
}>;
export declare const updateRentalConfigurationSchema: z.ZodObject<{
    expectedRevision: z.ZodNumber;
    configuration: z.ZodEffects<z.ZodObject<{
        conceptos: z.ZodArray<z.ZodObject<{
            id: z.ZodString;
            nombre: z.ZodString;
            categoria: z.ZodEnum<["seguro", "extra", "entrega", "devolucion"]>;
            cobro: z.ZodEnum<["unico", "diario"]>;
            precio: z.ZodNumber;
            activo: z.ZodBoolean;
        }, "strict", z.ZodTypeAny, {
            id: string;
            nombre: string;
            activo: boolean;
            precio: number;
            categoria: "entrega" | "devolucion" | "seguro" | "extra";
            cobro: "unico" | "diario";
        }, {
            id: string;
            nombre: string;
            activo: boolean;
            precio: number;
            categoria: "entrega" | "devolucion" | "seguro" | "extra";
            cobro: "unico" | "diario";
        }>, "many">;
        lugares: z.ZodArray<z.ZodObject<{
            id: z.ZodString;
            nombre: z.ZodString;
            entrega: z.ZodNumber;
            devolucion: z.ZodNumber;
            activo: z.ZodBoolean;
        }, "strict", z.ZodTypeAny, {
            entrega: number;
            id: string;
            nombre: string;
            activo: boolean;
            devolucion: number;
        }, {
            entrega: number;
            id: string;
            nombre: string;
            activo: boolean;
            devolucion: number;
        }>, "many">;
        tarifas: z.ZodDefault<z.ZodArray<z.ZodObject<{
            id: z.ZodString;
            nombre: z.ZodString;
            descripcion: z.ZodDefault<z.ZodString>;
            activa: z.ZodDefault<z.ZodBoolean>;
            prioridad: z.ZodDefault<z.ZodNumber>;
            tipoVehiculo: z.ZodDefault<z.ZodString>;
            tamano: z.ZodDefault<z.ZodNullable<z.ZodEnum<["S", "M", "L", "XL"]>>>;
            precioDiario: z.ZodNumber;
            conceptos: z.ZodDefault<z.ZodEffects<z.ZodRecord<z.ZodString, z.ZodNumber>, Record<string, number>, Record<string, number>>>;
            incluidos: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
        }, "strict", z.ZodTypeAny, {
            id: string;
            nombre: string;
            descripcion: string;
            activa: boolean;
            prioridad: number;
            tipoVehiculo: string;
            tamano: "L" | "S" | "M" | "XL" | null;
            precioDiario: number;
            conceptos: Record<string, number>;
            incluidos: string[];
        }, {
            id: string;
            nombre: string;
            precioDiario: number;
            descripcion?: string | undefined;
            activa?: boolean | undefined;
            prioridad?: number | undefined;
            tipoVehiculo?: string | undefined;
            tamano?: "L" | "S" | "M" | "XL" | null | undefined;
            conceptos?: Record<string, number> | undefined;
            incluidos?: string[] | undefined;
        }>, "many">>;
    }, "strict", z.ZodTypeAny, {
        conceptos: {
            id: string;
            nombre: string;
            activo: boolean;
            precio: number;
            categoria: "entrega" | "devolucion" | "seguro" | "extra";
            cobro: "unico" | "diario";
        }[];
        lugares: {
            entrega: number;
            id: string;
            nombre: string;
            activo: boolean;
            devolucion: number;
        }[];
        tarifas: {
            id: string;
            nombre: string;
            descripcion: string;
            activa: boolean;
            prioridad: number;
            tipoVehiculo: string;
            tamano: "L" | "S" | "M" | "XL" | null;
            precioDiario: number;
            conceptos: Record<string, number>;
            incluidos: string[];
        }[];
    }, {
        conceptos: {
            id: string;
            nombre: string;
            activo: boolean;
            precio: number;
            categoria: "entrega" | "devolucion" | "seguro" | "extra";
            cobro: "unico" | "diario";
        }[];
        lugares: {
            entrega: number;
            id: string;
            nombre: string;
            activo: boolean;
            devolucion: number;
        }[];
        tarifas?: {
            id: string;
            nombre: string;
            precioDiario: number;
            descripcion?: string | undefined;
            activa?: boolean | undefined;
            prioridad?: number | undefined;
            tipoVehiculo?: string | undefined;
            tamano?: "L" | "S" | "M" | "XL" | null | undefined;
            conceptos?: Record<string, number> | undefined;
            incluidos?: string[] | undefined;
        }[] | undefined;
    }>, {
        conceptos: {
            id: string;
            nombre: string;
            activo: boolean;
            precio: number;
            categoria: "entrega" | "devolucion" | "seguro" | "extra";
            cobro: "unico" | "diario";
        }[];
        lugares: {
            entrega: number;
            id: string;
            nombre: string;
            activo: boolean;
            devolucion: number;
        }[];
        tarifas: {
            id: string;
            nombre: string;
            descripcion: string;
            activa: boolean;
            prioridad: number;
            tipoVehiculo: string;
            tamano: "L" | "S" | "M" | "XL" | null;
            precioDiario: number;
            conceptos: Record<string, number>;
            incluidos: string[];
        }[];
    }, {
        conceptos: {
            id: string;
            nombre: string;
            activo: boolean;
            precio: number;
            categoria: "entrega" | "devolucion" | "seguro" | "extra";
            cobro: "unico" | "diario";
        }[];
        lugares: {
            entrega: number;
            id: string;
            nombre: string;
            activo: boolean;
            devolucion: number;
        }[];
        tarifas?: {
            id: string;
            nombre: string;
            precioDiario: number;
            descripcion?: string | undefined;
            activa?: boolean | undefined;
            prioridad?: number | undefined;
            tipoVehiculo?: string | undefined;
            tamano?: "L" | "S" | "M" | "XL" | null | undefined;
            conceptos?: Record<string, number> | undefined;
            incluidos?: string[] | undefined;
        }[] | undefined;
    }>;
}, "strict", z.ZodTypeAny, {
    expectedRevision: number;
    configuration: {
        conceptos: {
            id: string;
            nombre: string;
            activo: boolean;
            precio: number;
            categoria: "entrega" | "devolucion" | "seguro" | "extra";
            cobro: "unico" | "diario";
        }[];
        lugares: {
            entrega: number;
            id: string;
            nombre: string;
            activo: boolean;
            devolucion: number;
        }[];
        tarifas: {
            id: string;
            nombre: string;
            descripcion: string;
            activa: boolean;
            prioridad: number;
            tipoVehiculo: string;
            tamano: "L" | "S" | "M" | "XL" | null;
            precioDiario: number;
            conceptos: Record<string, number>;
            incluidos: string[];
        }[];
    };
}, {
    expectedRevision: number;
    configuration: {
        conceptos: {
            id: string;
            nombre: string;
            activo: boolean;
            precio: number;
            categoria: "entrega" | "devolucion" | "seguro" | "extra";
            cobro: "unico" | "diario";
        }[];
        lugares: {
            entrega: number;
            id: string;
            nombre: string;
            activo: boolean;
            devolucion: number;
        }[];
        tarifas?: {
            id: string;
            nombre: string;
            precioDiario: number;
            descripcion?: string | undefined;
            activa?: boolean | undefined;
            prioridad?: number | undefined;
            tipoVehiculo?: string | undefined;
            tamano?: "L" | "S" | "M" | "XL" | null | undefined;
            conceptos?: Record<string, number> | undefined;
            incluidos?: string[] | undefined;
        }[] | undefined;
    };
}>;
export type RentalConcept = z.infer<typeof rentalConceptSchema>;
export type RentalRateCard = z.infer<typeof rentalRateCardSchema>;
export type RentalVehicleRateAssignment = z.infer<typeof rentalVehicleRateAssignmentSchema>;
export type RentalConfiguration = z.infer<typeof rentalConfigurationSchema>;
export type UpdateRentalConfiguration = z.infer<typeof updateRentalConfigurationSchema>;
export interface RentalConfigurationRecord {
    revision: number;
    configuration: RentalConfiguration;
    updatedAt: string;
    updatedBy: number | null;
}
export declare const createDefaultRentalConfiguration: () => RentalConfiguration;
export declare const RENTAL_RESOURCE_CATEGORIES: readonly ["manual", "seguro", "emergencia", "contactos", "advertencias", "otro"];
export declare const RENTAL_RESOURCE_TRIGGERS: readonly ["confirmacion", "entrega"];
export type RentalResourceTrigger = (typeof RENTAL_RESOURCE_TRIGGERS)[number];
export declare const rentalResourceInputSchema: z.ZodObject<{
    nombre: z.ZodString;
    categoria: z.ZodEnum<["manual", "seguro", "emergencia", "contactos", "advertencias", "otro"]>;
    envios: z.ZodEffects<z.ZodArray<z.ZodEnum<["confirmacion", "entrega"]>, "many">, ("entrega" | "confirmacion")[], ("entrega" | "confirmacion")[]>;
    activo: z.ZodBoolean;
}, "strict", z.ZodTypeAny, {
    nombre: string;
    activo: boolean;
    categoria: "manual" | "otro" | "advertencias" | "seguro" | "emergencia" | "contactos";
    envios: ("entrega" | "confirmacion")[];
}, {
    nombre: string;
    activo: boolean;
    categoria: "manual" | "otro" | "advertencias" | "seguro" | "emergencia" | "contactos";
    envios: ("entrega" | "confirmacion")[];
}>;
export type RentalResourceInput = z.infer<typeof rentalResourceInputSchema>;
export interface RentalResource extends RentalResourceInput {
    id: number;
    revision: number;
    filename: string;
    mimeType: string;
    sizeBytes: number;
    updatedAt: string;
}
export interface RentalResourceList {
    items: RentalResource[];
    maxFileSizeMb: number;
}
export interface RentalResourceAttachment {
    storageKey: string;
    filename: string;
    mimeType: string;
}
export declare const rentalExtraSelectionSchema: z.ZodObject<{
    conceptoId: z.ZodString;
    cantidad: z.ZodNumber;
}, "strict", z.ZodTypeAny, {
    cantidad: number;
    conceptoId: string;
}, {
    cantidad: number;
    conceptoId: string;
}>;
export type RentalExtraSelection = z.infer<typeof rentalExtraSelectionSchema>;
export interface RentalAdditionalCharge {
    conceptoId: string;
    nombre: string;
    categoria: RentalFee;
    cobro: 'unico' | 'diario';
    cantidad: number;
    precioUnitario: number;
    total: number;
}
/** Resolves current charges; saved reservations retain the resulting amounts and labels. */
export declare function calculateRentalCharges(configuration: RentalConfiguration, tariff: RentalTariff, days: number, selection: {
    cargos: readonly RentalFee[];
    extras?: readonly RentalExtraSelection[];
    lugarRetiroId?: string | null;
    lugarDevolucionId?: string | null;
}): {
    cargos: Partial<Record<RentalFee, number>>;
    cargoNombres: Partial<Record<RentalFee, string>>;
    adicionales: RentalAdditionalCharge[];
    total: number;
};
