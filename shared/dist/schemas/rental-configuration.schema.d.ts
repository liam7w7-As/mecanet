import { z } from 'zod';
import type { RentalFee, RentalLocationSchedule, RentalTariff } from './rental.schema.js';
import type { RentalRentBreakdown, RentalUfSnapshot } from '../utils/rental-duration.js';
export declare const normalizeRentalCategoryName: (value: string) => string;
export declare const rentalVehicleCategorySchema: z.ZodObject<{
    id: z.ZodEffects<z.ZodString, string, string>;
    nombre: z.ZodEffects<z.ZodString, string, string>;
    activo: z.ZodBoolean;
}, "strict", z.ZodTypeAny, {
    id: string;
    nombre: string;
    activo: boolean;
}, {
    id: string;
    nombre: string;
    activo: boolean;
}>;
export type RentalVehicleCategory = z.infer<typeof rentalVehicleCategorySchema>;
export declare const createDefaultRentalVehicleCategories: () => RentalVehicleCategory[];
export declare const RENTAL_CHARGE_MODES: readonly ["unico", "diario"];
export declare const rentalConceptSchema: z.ZodObject<{
    id: z.ZodString;
    nombre: z.ZodString;
    categoria: z.ZodEnum<["seguro", "extra", "entrega", "devolucion"]>;
    cobro: z.ZodEnum<["unico", "diario"]>;
    precio: z.ZodNumber;
    activo: z.ZodBoolean;
    precioSemanal: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    precioMensualUF: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodNumber, number, number>>>;
    precioMensual: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
}, "strict", z.ZodTypeAny, {
    id: string;
    nombre: string;
    activo: boolean;
    precio: number;
    categoria: "entrega" | "devolucion" | "seguro" | "extra";
    cobro: "unico" | "diario";
    precioSemanal?: number | null | undefined;
    precioMensualUF?: number | null | undefined;
    precioMensual?: number | null | undefined;
}, {
    id: string;
    nombre: string;
    activo: boolean;
    precio: number;
    categoria: "entrega" | "devolucion" | "seguro" | "extra";
    cobro: "unico" | "diario";
    precioSemanal?: number | null | undefined;
    precioMensualUF?: number | null | undefined;
    precioMensual?: number | null | undefined;
}>;
export declare const rentalLocationSchema: z.ZodObject<{
    id: z.ZodString;
    nombre: z.ZodString;
    entrega: z.ZodNumber;
    devolucion: z.ZodNumber;
    activo: z.ZodBoolean;
    entregaFueraHorario: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    devolucionFueraHorario: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    entregaFeriado: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    devolucionFeriado: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
}, "strict", z.ZodTypeAny, {
    entrega: number;
    id: string;
    nombre: string;
    activo: boolean;
    devolucion: number;
    entregaFueraHorario?: number | null | undefined;
    devolucionFueraHorario?: number | null | undefined;
    entregaFeriado?: number | null | undefined;
    devolucionFeriado?: number | null | undefined;
}, {
    entrega: number;
    id: string;
    nombre: string;
    activo: boolean;
    devolucion: number;
    entregaFueraHorario?: number | null | undefined;
    devolucionFueraHorario?: number | null | undefined;
    entregaFeriado?: number | null | undefined;
    devolucionFeriado?: number | null | undefined;
}>;
export declare const rentalInsuranceTypeSchema: z.ZodObject<{
    id: z.ZodString;
    nombre: z.ZodString;
    descripcion: z.ZodString;
    activo: z.ZodBoolean;
    precio: z.ZodNumber;
    cobro: z.ZodEnum<["unico", "diario"]>;
    categorias: z.ZodOptional<z.ZodArray<z.ZodString, "many">>;
    preciosPorCategoria: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodNumber>>;
    deducible: z.ZodOptional<z.ZodString>;
}, "strict", z.ZodTypeAny, {
    id: string;
    nombre: string;
    activo: boolean;
    descripcion: string;
    precio: number;
    cobro: "unico" | "diario";
    categorias?: string[] | undefined;
    preciosPorCategoria?: Record<string, number> | undefined;
    deducible?: string | undefined;
}, {
    id: string;
    nombre: string;
    activo: boolean;
    descripcion: string;
    precio: number;
    cobro: "unico" | "diario";
    categorias?: string[] | undefined;
    preciosPorCategoria?: Record<string, number> | undefined;
    deducible?: string | undefined;
}>;
export type RentalInsuranceType = z.infer<typeof rentalInsuranceTypeSchema>;
export declare const rentalGuaranteeScheduleSchema: z.ZodObject<{
    id: z.ZodString;
    nombre: z.ZodString;
    seguroId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    activo: z.ZodBoolean;
    montosPorCategoria: z.ZodEffects<z.ZodRecord<z.ZodString, z.ZodNumber>, Record<string, number>, Record<string, number>>;
}, "strict", z.ZodTypeAny, {
    id: string;
    nombre: string;
    activo: boolean;
    montosPorCategoria: Record<string, number>;
    seguroId?: string | null | undefined;
}, {
    id: string;
    nombre: string;
    activo: boolean;
    montosPorCategoria: Record<string, number>;
    seguroId?: string | null | undefined;
}>;
export type RentalGuaranteeSchedule = z.infer<typeof rentalGuaranteeScheduleSchema>;
export declare function createDefaultRentalGuarantees(categories?: {
    id: string;
    nombre: string;
    activo: boolean;
}[]): RentalGuaranteeSchedule[];
export declare const rentalRateTierSchema: z.ZodObject<{
    desdeDias: z.ZodNumber;
    hastaDias: z.ZodNullable<z.ZodNumber>;
    precioDiario: z.ZodNumber;
}, "strict", z.ZodTypeAny, {
    desdeDias: number;
    hastaDias: number | null;
    precioDiario: number;
}, {
    desdeDias: number;
    hastaDias: number | null;
    precioDiario: number;
}>;
export type RentalRateTier = z.infer<typeof rentalRateTierSchema>;
/** Named central rate card. Empty type and null size make it a fallback for any vehicle. */
export declare const rentalRateCardSchema: z.ZodObject<{
    id: z.ZodString;
    nombre: z.ZodString;
    descripcion: z.ZodDefault<z.ZodString>;
    activa: z.ZodDefault<z.ZodBoolean>;
    prioridad: z.ZodDefault<z.ZodNumber>;
    tipoVehiculo: z.ZodDefault<z.ZodString>;
    tamano: z.ZodDefault<z.ZodNullable<z.ZodEnum<["S", "M", "L", "XL"]>>>;
    categoriaRentacar: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    modoPrecio: z.ZodOptional<z.ZodEnum<["fijo", "factor"]>>;
    precioBase: z.ZodOptional<z.ZodNumber>;
    factor: z.ZodOptional<z.ZodNumber>;
    tramos: z.ZodOptional<z.ZodArray<z.ZodObject<{
        desdeDias: z.ZodNumber;
        hastaDias: z.ZodNullable<z.ZodNumber>;
        precioDiario: z.ZodNumber;
    }, "strict", z.ZodTypeAny, {
        desdeDias: number;
        hastaDias: number | null;
        precioDiario: number;
    }, {
        desdeDias: number;
        hastaDias: number | null;
        precioDiario: number;
    }>, "many">>;
    descuentos: z.ZodOptional<z.ZodArray<z.ZodEffects<z.ZodObject<{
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
    }>, "many">>;
    seguroIncluidoId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    seguroObligatorio: z.ZodOptional<z.ZodBoolean>;
    precioDiario: z.ZodNumber;
    precioSemanal: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    precioMensualUF: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodNumber, number, number>>>;
    precioMensual: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    conceptos: z.ZodDefault<z.ZodEffects<z.ZodRecord<z.ZodString, z.ZodNumber>, Record<string, number>, Record<string, number>>>;
    incluidos: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
}, "strict", z.ZodTypeAny, {
    id: string;
    nombre: string;
    descripcion: string;
    precioDiario: number;
    activa: boolean;
    prioridad: number;
    tipoVehiculo: string;
    tamano: "L" | "S" | "M" | "XL" | null;
    conceptos: Record<string, number>;
    incluidos: string[];
    factor?: number | undefined;
    categoriaRentacar?: string | null | undefined;
    precioSemanal?: number | null | undefined;
    precioMensualUF?: number | null | undefined;
    precioMensual?: number | null | undefined;
    modoPrecio?: "fijo" | "factor" | undefined;
    precioBase?: number | undefined;
    tramos?: {
        desdeDias: number;
        hastaDias: number | null;
        precioDiario: number;
    }[] | undefined;
    descuentos?: {
        tipo: "porcentaje" | "monto";
        valor: number;
        desdeDias: number;
        hastaDias: number | null;
    }[] | undefined;
    seguroIncluidoId?: string | null | undefined;
    seguroObligatorio?: boolean | undefined;
}, {
    id: string;
    nombre: string;
    precioDiario: number;
    factor?: number | undefined;
    categoriaRentacar?: string | null | undefined;
    descripcion?: string | undefined;
    precioSemanal?: number | null | undefined;
    precioMensualUF?: number | null | undefined;
    precioMensual?: number | null | undefined;
    activa?: boolean | undefined;
    prioridad?: number | undefined;
    tipoVehiculo?: string | undefined;
    tamano?: "L" | "S" | "M" | "XL" | null | undefined;
    modoPrecio?: "fijo" | "factor" | undefined;
    precioBase?: number | undefined;
    tramos?: {
        desdeDias: number;
        hastaDias: number | null;
        precioDiario: number;
    }[] | undefined;
    descuentos?: {
        tipo: "porcentaje" | "monto";
        valor: number;
        desdeDias: number;
        hastaDias: number | null;
    }[] | undefined;
    seguroIncluidoId?: string | null | undefined;
    seguroObligatorio?: boolean | undefined;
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
    precioDiario: number | null;
    tipoVehiculo: string;
    tamano: "L" | "S" | "M" | "XL" | null;
    conceptos: Record<string, number>;
    tarifaId: string | null;
    nota: string;
}, {
    version: 2;
    tipoVehiculo: string;
    precioDiario?: number | null | undefined;
    tamano?: "L" | "S" | "M" | "XL" | null | undefined;
    conceptos?: Record<string, number> | undefined;
    tarifaId?: string | null | undefined;
    nota?: string | undefined;
}>;
export declare const RENTAL_BUSINESS_DAYS: readonly ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"];
declare const businessHoursSchema: z.ZodObject<{
    dias: z.ZodRecord<z.ZodEnum<["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"]>, z.ZodNullable<z.ZodEffects<z.ZodObject<{
        desde: z.ZodString;
        hasta: z.ZodString;
    }, "strip", z.ZodTypeAny, {
        desde: string;
        hasta: string;
    }, {
        desde: string;
        hasta: string;
    }>, {
        desde: string;
        hasta: string;
    }, {
        desde: string;
        hasta: string;
    }>>>;
    feriados: z.ZodEffects<z.ZodArray<z.ZodString, "many">, string[], string[]>;
}, "strict", z.ZodTypeAny, {
    dias: Partial<Record<"lunes" | "martes" | "miercoles" | "jueves" | "viernes" | "sabado" | "domingo", {
        desde: string;
        hasta: string;
    } | null>>;
    feriados: string[];
}, {
    dias: Partial<Record<"lunes" | "martes" | "miercoles" | "jueves" | "viernes" | "sabado" | "domingo", {
        desde: string;
        hasta: string;
    } | null>>;
    feriados: string[];
}>;
export type RentalBusinessHours = z.infer<typeof businessHoursSchema>;
export declare function getRentalBusinessSchedule(hours: RentalBusinessHours | undefined, date: Date): RentalLocationSchedule;
export declare const rentalConfigurationSchema: z.ZodEffects<z.ZodObject<{
    categorias: z.ZodDefault<z.ZodArray<z.ZodObject<{
        id: z.ZodEffects<z.ZodString, string, string>;
        nombre: z.ZodEffects<z.ZodString, string, string>;
        activo: z.ZodBoolean;
    }, "strict", z.ZodTypeAny, {
        id: string;
        nombre: string;
        activo: boolean;
    }, {
        id: string;
        nombre: string;
        activo: boolean;
    }>, "many">>;
    seguros: z.ZodDefault<z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        nombre: z.ZodString;
        descripcion: z.ZodString;
        activo: z.ZodBoolean;
        precio: z.ZodNumber;
        cobro: z.ZodEnum<["unico", "diario"]>;
        categorias: z.ZodOptional<z.ZodArray<z.ZodString, "many">>;
        preciosPorCategoria: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodNumber>>;
        deducible: z.ZodOptional<z.ZodString>;
    }, "strict", z.ZodTypeAny, {
        id: string;
        nombre: string;
        activo: boolean;
        descripcion: string;
        precio: number;
        cobro: "unico" | "diario";
        categorias?: string[] | undefined;
        preciosPorCategoria?: Record<string, number> | undefined;
        deducible?: string | undefined;
    }, {
        id: string;
        nombre: string;
        activo: boolean;
        descripcion: string;
        precio: number;
        cobro: "unico" | "diario";
        categorias?: string[] | undefined;
        preciosPorCategoria?: Record<string, number> | undefined;
        deducible?: string | undefined;
    }>, "many">>;
    garantias: z.ZodOptional<z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        nombre: z.ZodString;
        seguroId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        activo: z.ZodBoolean;
        montosPorCategoria: z.ZodEffects<z.ZodRecord<z.ZodString, z.ZodNumber>, Record<string, number>, Record<string, number>>;
    }, "strict", z.ZodTypeAny, {
        id: string;
        nombre: string;
        activo: boolean;
        montosPorCategoria: Record<string, number>;
        seguroId?: string | null | undefined;
    }, {
        id: string;
        nombre: string;
        activo: boolean;
        montosPorCategoria: Record<string, number>;
        seguroId?: string | null | undefined;
    }>, "many">>;
    conceptos: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        nombre: z.ZodString;
        categoria: z.ZodEnum<["seguro", "extra", "entrega", "devolucion"]>;
        cobro: z.ZodEnum<["unico", "diario"]>;
        precio: z.ZodNumber;
        activo: z.ZodBoolean;
        precioSemanal: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
        precioMensualUF: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodNumber, number, number>>>;
        precioMensual: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    }, "strict", z.ZodTypeAny, {
        id: string;
        nombre: string;
        activo: boolean;
        precio: number;
        categoria: "entrega" | "devolucion" | "seguro" | "extra";
        cobro: "unico" | "diario";
        precioSemanal?: number | null | undefined;
        precioMensualUF?: number | null | undefined;
        precioMensual?: number | null | undefined;
    }, {
        id: string;
        nombre: string;
        activo: boolean;
        precio: number;
        categoria: "entrega" | "devolucion" | "seguro" | "extra";
        cobro: "unico" | "diario";
        precioSemanal?: number | null | undefined;
        precioMensualUF?: number | null | undefined;
        precioMensual?: number | null | undefined;
    }>, "many">;
    lugares: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        nombre: z.ZodString;
        entrega: z.ZodNumber;
        devolucion: z.ZodNumber;
        activo: z.ZodBoolean;
        entregaFueraHorario: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
        devolucionFueraHorario: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
        entregaFeriado: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
        devolucionFeriado: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    }, "strict", z.ZodTypeAny, {
        entrega: number;
        id: string;
        nombre: string;
        activo: boolean;
        devolucion: number;
        entregaFueraHorario?: number | null | undefined;
        devolucionFueraHorario?: number | null | undefined;
        entregaFeriado?: number | null | undefined;
        devolucionFeriado?: number | null | undefined;
    }, {
        entrega: number;
        id: string;
        nombre: string;
        activo: boolean;
        devolucion: number;
        entregaFueraHorario?: number | null | undefined;
        devolucionFueraHorario?: number | null | undefined;
        entregaFeriado?: number | null | undefined;
        devolucionFeriado?: number | null | undefined;
    }>, "many">;
    tarifas: z.ZodDefault<z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        nombre: z.ZodString;
        descripcion: z.ZodDefault<z.ZodString>;
        activa: z.ZodDefault<z.ZodBoolean>;
        prioridad: z.ZodDefault<z.ZodNumber>;
        tipoVehiculo: z.ZodDefault<z.ZodString>;
        tamano: z.ZodDefault<z.ZodNullable<z.ZodEnum<["S", "M", "L", "XL"]>>>;
        categoriaRentacar: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        modoPrecio: z.ZodOptional<z.ZodEnum<["fijo", "factor"]>>;
        precioBase: z.ZodOptional<z.ZodNumber>;
        factor: z.ZodOptional<z.ZodNumber>;
        tramos: z.ZodOptional<z.ZodArray<z.ZodObject<{
            desdeDias: z.ZodNumber;
            hastaDias: z.ZodNullable<z.ZodNumber>;
            precioDiario: z.ZodNumber;
        }, "strict", z.ZodTypeAny, {
            desdeDias: number;
            hastaDias: number | null;
            precioDiario: number;
        }, {
            desdeDias: number;
            hastaDias: number | null;
            precioDiario: number;
        }>, "many">>;
        descuentos: z.ZodOptional<z.ZodArray<z.ZodEffects<z.ZodObject<{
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
        }>, "many">>;
        seguroIncluidoId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        seguroObligatorio: z.ZodOptional<z.ZodBoolean>;
        precioDiario: z.ZodNumber;
        precioSemanal: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
        precioMensualUF: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodNumber, number, number>>>;
        precioMensual: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
        conceptos: z.ZodDefault<z.ZodEffects<z.ZodRecord<z.ZodString, z.ZodNumber>, Record<string, number>, Record<string, number>>>;
        incluidos: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    }, "strict", z.ZodTypeAny, {
        id: string;
        nombre: string;
        descripcion: string;
        precioDiario: number;
        activa: boolean;
        prioridad: number;
        tipoVehiculo: string;
        tamano: "L" | "S" | "M" | "XL" | null;
        conceptos: Record<string, number>;
        incluidos: string[];
        factor?: number | undefined;
        categoriaRentacar?: string | null | undefined;
        precioSemanal?: number | null | undefined;
        precioMensualUF?: number | null | undefined;
        precioMensual?: number | null | undefined;
        modoPrecio?: "fijo" | "factor" | undefined;
        precioBase?: number | undefined;
        tramos?: {
            desdeDias: number;
            hastaDias: number | null;
            precioDiario: number;
        }[] | undefined;
        descuentos?: {
            tipo: "porcentaje" | "monto";
            valor: number;
            desdeDias: number;
            hastaDias: number | null;
        }[] | undefined;
        seguroIncluidoId?: string | null | undefined;
        seguroObligatorio?: boolean | undefined;
    }, {
        id: string;
        nombre: string;
        precioDiario: number;
        factor?: number | undefined;
        categoriaRentacar?: string | null | undefined;
        descripcion?: string | undefined;
        precioSemanal?: number | null | undefined;
        precioMensualUF?: number | null | undefined;
        precioMensual?: number | null | undefined;
        activa?: boolean | undefined;
        prioridad?: number | undefined;
        tipoVehiculo?: string | undefined;
        tamano?: "L" | "S" | "M" | "XL" | null | undefined;
        modoPrecio?: "fijo" | "factor" | undefined;
        precioBase?: number | undefined;
        tramos?: {
            desdeDias: number;
            hastaDias: number | null;
            precioDiario: number;
        }[] | undefined;
        descuentos?: {
            tipo: "porcentaje" | "monto";
            valor: number;
            desdeDias: number;
            hastaDias: number | null;
        }[] | undefined;
        seguroIncluidoId?: string | null | undefined;
        seguroObligatorio?: boolean | undefined;
        conceptos?: Record<string, number> | undefined;
        incluidos?: string[] | undefined;
    }>, "many">>;
    horario: z.ZodOptional<z.ZodObject<{
        dias: z.ZodRecord<z.ZodEnum<["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"]>, z.ZodNullable<z.ZodEffects<z.ZodObject<{
            desde: z.ZodString;
            hasta: z.ZodString;
        }, "strip", z.ZodTypeAny, {
            desde: string;
            hasta: string;
        }, {
            desde: string;
            hasta: string;
        }>, {
            desde: string;
            hasta: string;
        }, {
            desde: string;
            hasta: string;
        }>>>;
        feriados: z.ZodEffects<z.ZodArray<z.ZodString, "many">, string[], string[]>;
    }, "strict", z.ZodTypeAny, {
        dias: Partial<Record<"lunes" | "martes" | "miercoles" | "jueves" | "viernes" | "sabado" | "domingo", {
            desde: string;
            hasta: string;
        } | null>>;
        feriados: string[];
    }, {
        dias: Partial<Record<"lunes" | "martes" | "miercoles" | "jueves" | "viernes" | "sabado" | "domingo", {
            desde: string;
            hasta: string;
        } | null>>;
        feriados: string[];
    }>>;
}, "strict", z.ZodTypeAny, {
    categorias: {
        id: string;
        nombre: string;
        activo: boolean;
    }[];
    conceptos: {
        id: string;
        nombre: string;
        activo: boolean;
        precio: number;
        categoria: "entrega" | "devolucion" | "seguro" | "extra";
        cobro: "unico" | "diario";
        precioSemanal?: number | null | undefined;
        precioMensualUF?: number | null | undefined;
        precioMensual?: number | null | undefined;
    }[];
    seguros: {
        id: string;
        nombre: string;
        activo: boolean;
        descripcion: string;
        precio: number;
        cobro: "unico" | "diario";
        categorias?: string[] | undefined;
        preciosPorCategoria?: Record<string, number> | undefined;
        deducible?: string | undefined;
    }[];
    lugares: {
        entrega: number;
        id: string;
        nombre: string;
        activo: boolean;
        devolucion: number;
        entregaFueraHorario?: number | null | undefined;
        devolucionFueraHorario?: number | null | undefined;
        entregaFeriado?: number | null | undefined;
        devolucionFeriado?: number | null | undefined;
    }[];
    tarifas: {
        id: string;
        nombre: string;
        descripcion: string;
        precioDiario: number;
        activa: boolean;
        prioridad: number;
        tipoVehiculo: string;
        tamano: "L" | "S" | "M" | "XL" | null;
        conceptos: Record<string, number>;
        incluidos: string[];
        factor?: number | undefined;
        categoriaRentacar?: string | null | undefined;
        precioSemanal?: number | null | undefined;
        precioMensualUF?: number | null | undefined;
        precioMensual?: number | null | undefined;
        modoPrecio?: "fijo" | "factor" | undefined;
        precioBase?: number | undefined;
        tramos?: {
            desdeDias: number;
            hastaDias: number | null;
            precioDiario: number;
        }[] | undefined;
        descuentos?: {
            tipo: "porcentaje" | "monto";
            valor: number;
            desdeDias: number;
            hastaDias: number | null;
        }[] | undefined;
        seguroIncluidoId?: string | null | undefined;
        seguroObligatorio?: boolean | undefined;
    }[];
    garantias?: {
        id: string;
        nombre: string;
        activo: boolean;
        montosPorCategoria: Record<string, number>;
        seguroId?: string | null | undefined;
    }[] | undefined;
    horario?: {
        dias: Partial<Record<"lunes" | "martes" | "miercoles" | "jueves" | "viernes" | "sabado" | "domingo", {
            desde: string;
            hasta: string;
        } | null>>;
        feriados: string[];
    } | undefined;
}, {
    conceptos: {
        id: string;
        nombre: string;
        activo: boolean;
        precio: number;
        categoria: "entrega" | "devolucion" | "seguro" | "extra";
        cobro: "unico" | "diario";
        precioSemanal?: number | null | undefined;
        precioMensualUF?: number | null | undefined;
        precioMensual?: number | null | undefined;
    }[];
    lugares: {
        entrega: number;
        id: string;
        nombre: string;
        activo: boolean;
        devolucion: number;
        entregaFueraHorario?: number | null | undefined;
        devolucionFueraHorario?: number | null | undefined;
        entregaFeriado?: number | null | undefined;
        devolucionFeriado?: number | null | undefined;
    }[];
    categorias?: {
        id: string;
        nombre: string;
        activo: boolean;
    }[] | undefined;
    seguros?: {
        id: string;
        nombre: string;
        activo: boolean;
        descripcion: string;
        precio: number;
        cobro: "unico" | "diario";
        categorias?: string[] | undefined;
        preciosPorCategoria?: Record<string, number> | undefined;
        deducible?: string | undefined;
    }[] | undefined;
    garantias?: {
        id: string;
        nombre: string;
        activo: boolean;
        montosPorCategoria: Record<string, number>;
        seguroId?: string | null | undefined;
    }[] | undefined;
    tarifas?: {
        id: string;
        nombre: string;
        precioDiario: number;
        factor?: number | undefined;
        categoriaRentacar?: string | null | undefined;
        descripcion?: string | undefined;
        precioSemanal?: number | null | undefined;
        precioMensualUF?: number | null | undefined;
        precioMensual?: number | null | undefined;
        activa?: boolean | undefined;
        prioridad?: number | undefined;
        tipoVehiculo?: string | undefined;
        tamano?: "L" | "S" | "M" | "XL" | null | undefined;
        modoPrecio?: "fijo" | "factor" | undefined;
        precioBase?: number | undefined;
        tramos?: {
            desdeDias: number;
            hastaDias: number | null;
            precioDiario: number;
        }[] | undefined;
        descuentos?: {
            tipo: "porcentaje" | "monto";
            valor: number;
            desdeDias: number;
            hastaDias: number | null;
        }[] | undefined;
        seguroIncluidoId?: string | null | undefined;
        seguroObligatorio?: boolean | undefined;
        conceptos?: Record<string, number> | undefined;
        incluidos?: string[] | undefined;
    }[] | undefined;
    horario?: {
        dias: Partial<Record<"lunes" | "martes" | "miercoles" | "jueves" | "viernes" | "sabado" | "domingo", {
            desde: string;
            hasta: string;
        } | null>>;
        feriados: string[];
    } | undefined;
}>, {
    categorias: {
        id: string;
        nombre: string;
        activo: boolean;
    }[];
    conceptos: {
        id: string;
        nombre: string;
        activo: boolean;
        precio: number;
        categoria: "entrega" | "devolucion" | "seguro" | "extra";
        cobro: "unico" | "diario";
        precioSemanal?: number | null | undefined;
        precioMensualUF?: number | null | undefined;
        precioMensual?: number | null | undefined;
    }[];
    seguros: {
        id: string;
        nombre: string;
        activo: boolean;
        descripcion: string;
        precio: number;
        cobro: "unico" | "diario";
        categorias?: string[] | undefined;
        preciosPorCategoria?: Record<string, number> | undefined;
        deducible?: string | undefined;
    }[];
    lugares: {
        entrega: number;
        id: string;
        nombre: string;
        activo: boolean;
        devolucion: number;
        entregaFueraHorario?: number | null | undefined;
        devolucionFueraHorario?: number | null | undefined;
        entregaFeriado?: number | null | undefined;
        devolucionFeriado?: number | null | undefined;
    }[];
    tarifas: {
        id: string;
        nombre: string;
        descripcion: string;
        precioDiario: number;
        activa: boolean;
        prioridad: number;
        tipoVehiculo: string;
        tamano: "L" | "S" | "M" | "XL" | null;
        conceptos: Record<string, number>;
        incluidos: string[];
        factor?: number | undefined;
        categoriaRentacar?: string | null | undefined;
        precioSemanal?: number | null | undefined;
        precioMensualUF?: number | null | undefined;
        precioMensual?: number | null | undefined;
        modoPrecio?: "fijo" | "factor" | undefined;
        precioBase?: number | undefined;
        tramos?: {
            desdeDias: number;
            hastaDias: number | null;
            precioDiario: number;
        }[] | undefined;
        descuentos?: {
            tipo: "porcentaje" | "monto";
            valor: number;
            desdeDias: number;
            hastaDias: number | null;
        }[] | undefined;
        seguroIncluidoId?: string | null | undefined;
        seguroObligatorio?: boolean | undefined;
    }[];
    garantias?: {
        id: string;
        nombre: string;
        activo: boolean;
        montosPorCategoria: Record<string, number>;
        seguroId?: string | null | undefined;
    }[] | undefined;
    horario?: {
        dias: Partial<Record<"lunes" | "martes" | "miercoles" | "jueves" | "viernes" | "sabado" | "domingo", {
            desde: string;
            hasta: string;
        } | null>>;
        feriados: string[];
    } | undefined;
}, {
    conceptos: {
        id: string;
        nombre: string;
        activo: boolean;
        precio: number;
        categoria: "entrega" | "devolucion" | "seguro" | "extra";
        cobro: "unico" | "diario";
        precioSemanal?: number | null | undefined;
        precioMensualUF?: number | null | undefined;
        precioMensual?: number | null | undefined;
    }[];
    lugares: {
        entrega: number;
        id: string;
        nombre: string;
        activo: boolean;
        devolucion: number;
        entregaFueraHorario?: number | null | undefined;
        devolucionFueraHorario?: number | null | undefined;
        entregaFeriado?: number | null | undefined;
        devolucionFeriado?: number | null | undefined;
    }[];
    categorias?: {
        id: string;
        nombre: string;
        activo: boolean;
    }[] | undefined;
    seguros?: {
        id: string;
        nombre: string;
        activo: boolean;
        descripcion: string;
        precio: number;
        cobro: "unico" | "diario";
        categorias?: string[] | undefined;
        preciosPorCategoria?: Record<string, number> | undefined;
        deducible?: string | undefined;
    }[] | undefined;
    garantias?: {
        id: string;
        nombre: string;
        activo: boolean;
        montosPorCategoria: Record<string, number>;
        seguroId?: string | null | undefined;
    }[] | undefined;
    tarifas?: {
        id: string;
        nombre: string;
        precioDiario: number;
        factor?: number | undefined;
        categoriaRentacar?: string | null | undefined;
        descripcion?: string | undefined;
        precioSemanal?: number | null | undefined;
        precioMensualUF?: number | null | undefined;
        precioMensual?: number | null | undefined;
        activa?: boolean | undefined;
        prioridad?: number | undefined;
        tipoVehiculo?: string | undefined;
        tamano?: "L" | "S" | "M" | "XL" | null | undefined;
        modoPrecio?: "fijo" | "factor" | undefined;
        precioBase?: number | undefined;
        tramos?: {
            desdeDias: number;
            hastaDias: number | null;
            precioDiario: number;
        }[] | undefined;
        descuentos?: {
            tipo: "porcentaje" | "monto";
            valor: number;
            desdeDias: number;
            hastaDias: number | null;
        }[] | undefined;
        seguroIncluidoId?: string | null | undefined;
        seguroObligatorio?: boolean | undefined;
        conceptos?: Record<string, number> | undefined;
        incluidos?: string[] | undefined;
    }[] | undefined;
    horario?: {
        dias: Partial<Record<"lunes" | "martes" | "miercoles" | "jueves" | "viernes" | "sabado" | "domingo", {
            desde: string;
            hasta: string;
        } | null>>;
        feriados: string[];
    } | undefined;
}>;
export declare const updateRentalConfigurationSchema: z.ZodObject<{
    expectedRevision: z.ZodNumber;
    configuration: z.ZodEffects<z.ZodObject<{
        categorias: z.ZodDefault<z.ZodArray<z.ZodObject<{
            id: z.ZodEffects<z.ZodString, string, string>;
            nombre: z.ZodEffects<z.ZodString, string, string>;
            activo: z.ZodBoolean;
        }, "strict", z.ZodTypeAny, {
            id: string;
            nombre: string;
            activo: boolean;
        }, {
            id: string;
            nombre: string;
            activo: boolean;
        }>, "many">>;
        seguros: z.ZodDefault<z.ZodArray<z.ZodObject<{
            id: z.ZodString;
            nombre: z.ZodString;
            descripcion: z.ZodString;
            activo: z.ZodBoolean;
            precio: z.ZodNumber;
            cobro: z.ZodEnum<["unico", "diario"]>;
            categorias: z.ZodOptional<z.ZodArray<z.ZodString, "many">>;
            preciosPorCategoria: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodNumber>>;
            deducible: z.ZodOptional<z.ZodString>;
        }, "strict", z.ZodTypeAny, {
            id: string;
            nombre: string;
            activo: boolean;
            descripcion: string;
            precio: number;
            cobro: "unico" | "diario";
            categorias?: string[] | undefined;
            preciosPorCategoria?: Record<string, number> | undefined;
            deducible?: string | undefined;
        }, {
            id: string;
            nombre: string;
            activo: boolean;
            descripcion: string;
            precio: number;
            cobro: "unico" | "diario";
            categorias?: string[] | undefined;
            preciosPorCategoria?: Record<string, number> | undefined;
            deducible?: string | undefined;
        }>, "many">>;
        garantias: z.ZodOptional<z.ZodArray<z.ZodObject<{
            id: z.ZodString;
            nombre: z.ZodString;
            seguroId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            activo: z.ZodBoolean;
            montosPorCategoria: z.ZodEffects<z.ZodRecord<z.ZodString, z.ZodNumber>, Record<string, number>, Record<string, number>>;
        }, "strict", z.ZodTypeAny, {
            id: string;
            nombre: string;
            activo: boolean;
            montosPorCategoria: Record<string, number>;
            seguroId?: string | null | undefined;
        }, {
            id: string;
            nombre: string;
            activo: boolean;
            montosPorCategoria: Record<string, number>;
            seguroId?: string | null | undefined;
        }>, "many">>;
        conceptos: z.ZodArray<z.ZodObject<{
            id: z.ZodString;
            nombre: z.ZodString;
            categoria: z.ZodEnum<["seguro", "extra", "entrega", "devolucion"]>;
            cobro: z.ZodEnum<["unico", "diario"]>;
            precio: z.ZodNumber;
            activo: z.ZodBoolean;
            precioSemanal: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
            precioMensualUF: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodNumber, number, number>>>;
            precioMensual: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
        }, "strict", z.ZodTypeAny, {
            id: string;
            nombre: string;
            activo: boolean;
            precio: number;
            categoria: "entrega" | "devolucion" | "seguro" | "extra";
            cobro: "unico" | "diario";
            precioSemanal?: number | null | undefined;
            precioMensualUF?: number | null | undefined;
            precioMensual?: number | null | undefined;
        }, {
            id: string;
            nombre: string;
            activo: boolean;
            precio: number;
            categoria: "entrega" | "devolucion" | "seguro" | "extra";
            cobro: "unico" | "diario";
            precioSemanal?: number | null | undefined;
            precioMensualUF?: number | null | undefined;
            precioMensual?: number | null | undefined;
        }>, "many">;
        lugares: z.ZodArray<z.ZodObject<{
            id: z.ZodString;
            nombre: z.ZodString;
            entrega: z.ZodNumber;
            devolucion: z.ZodNumber;
            activo: z.ZodBoolean;
            entregaFueraHorario: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
            devolucionFueraHorario: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
            entregaFeriado: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
            devolucionFeriado: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
        }, "strict", z.ZodTypeAny, {
            entrega: number;
            id: string;
            nombre: string;
            activo: boolean;
            devolucion: number;
            entregaFueraHorario?: number | null | undefined;
            devolucionFueraHorario?: number | null | undefined;
            entregaFeriado?: number | null | undefined;
            devolucionFeriado?: number | null | undefined;
        }, {
            entrega: number;
            id: string;
            nombre: string;
            activo: boolean;
            devolucion: number;
            entregaFueraHorario?: number | null | undefined;
            devolucionFueraHorario?: number | null | undefined;
            entregaFeriado?: number | null | undefined;
            devolucionFeriado?: number | null | undefined;
        }>, "many">;
        tarifas: z.ZodDefault<z.ZodArray<z.ZodObject<{
            id: z.ZodString;
            nombre: z.ZodString;
            descripcion: z.ZodDefault<z.ZodString>;
            activa: z.ZodDefault<z.ZodBoolean>;
            prioridad: z.ZodDefault<z.ZodNumber>;
            tipoVehiculo: z.ZodDefault<z.ZodString>;
            tamano: z.ZodDefault<z.ZodNullable<z.ZodEnum<["S", "M", "L", "XL"]>>>;
            categoriaRentacar: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            modoPrecio: z.ZodOptional<z.ZodEnum<["fijo", "factor"]>>;
            precioBase: z.ZodOptional<z.ZodNumber>;
            factor: z.ZodOptional<z.ZodNumber>;
            tramos: z.ZodOptional<z.ZodArray<z.ZodObject<{
                desdeDias: z.ZodNumber;
                hastaDias: z.ZodNullable<z.ZodNumber>;
                precioDiario: z.ZodNumber;
            }, "strict", z.ZodTypeAny, {
                desdeDias: number;
                hastaDias: number | null;
                precioDiario: number;
            }, {
                desdeDias: number;
                hastaDias: number | null;
                precioDiario: number;
            }>, "many">>;
            descuentos: z.ZodOptional<z.ZodArray<z.ZodEffects<z.ZodObject<{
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
            }>, "many">>;
            seguroIncluidoId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
            seguroObligatorio: z.ZodOptional<z.ZodBoolean>;
            precioDiario: z.ZodNumber;
            precioSemanal: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
            precioMensualUF: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodNumber, number, number>>>;
            precioMensual: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
            conceptos: z.ZodDefault<z.ZodEffects<z.ZodRecord<z.ZodString, z.ZodNumber>, Record<string, number>, Record<string, number>>>;
            incluidos: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
        }, "strict", z.ZodTypeAny, {
            id: string;
            nombre: string;
            descripcion: string;
            precioDiario: number;
            activa: boolean;
            prioridad: number;
            tipoVehiculo: string;
            tamano: "L" | "S" | "M" | "XL" | null;
            conceptos: Record<string, number>;
            incluidos: string[];
            factor?: number | undefined;
            categoriaRentacar?: string | null | undefined;
            precioSemanal?: number | null | undefined;
            precioMensualUF?: number | null | undefined;
            precioMensual?: number | null | undefined;
            modoPrecio?: "fijo" | "factor" | undefined;
            precioBase?: number | undefined;
            tramos?: {
                desdeDias: number;
                hastaDias: number | null;
                precioDiario: number;
            }[] | undefined;
            descuentos?: {
                tipo: "porcentaje" | "monto";
                valor: number;
                desdeDias: number;
                hastaDias: number | null;
            }[] | undefined;
            seguroIncluidoId?: string | null | undefined;
            seguroObligatorio?: boolean | undefined;
        }, {
            id: string;
            nombre: string;
            precioDiario: number;
            factor?: number | undefined;
            categoriaRentacar?: string | null | undefined;
            descripcion?: string | undefined;
            precioSemanal?: number | null | undefined;
            precioMensualUF?: number | null | undefined;
            precioMensual?: number | null | undefined;
            activa?: boolean | undefined;
            prioridad?: number | undefined;
            tipoVehiculo?: string | undefined;
            tamano?: "L" | "S" | "M" | "XL" | null | undefined;
            modoPrecio?: "fijo" | "factor" | undefined;
            precioBase?: number | undefined;
            tramos?: {
                desdeDias: number;
                hastaDias: number | null;
                precioDiario: number;
            }[] | undefined;
            descuentos?: {
                tipo: "porcentaje" | "monto";
                valor: number;
                desdeDias: number;
                hastaDias: number | null;
            }[] | undefined;
            seguroIncluidoId?: string | null | undefined;
            seguroObligatorio?: boolean | undefined;
            conceptos?: Record<string, number> | undefined;
            incluidos?: string[] | undefined;
        }>, "many">>;
        horario: z.ZodOptional<z.ZodObject<{
            dias: z.ZodRecord<z.ZodEnum<["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"]>, z.ZodNullable<z.ZodEffects<z.ZodObject<{
                desde: z.ZodString;
                hasta: z.ZodString;
            }, "strip", z.ZodTypeAny, {
                desde: string;
                hasta: string;
            }, {
                desde: string;
                hasta: string;
            }>, {
                desde: string;
                hasta: string;
            }, {
                desde: string;
                hasta: string;
            }>>>;
            feriados: z.ZodEffects<z.ZodArray<z.ZodString, "many">, string[], string[]>;
        }, "strict", z.ZodTypeAny, {
            dias: Partial<Record<"lunes" | "martes" | "miercoles" | "jueves" | "viernes" | "sabado" | "domingo", {
                desde: string;
                hasta: string;
            } | null>>;
            feriados: string[];
        }, {
            dias: Partial<Record<"lunes" | "martes" | "miercoles" | "jueves" | "viernes" | "sabado" | "domingo", {
                desde: string;
                hasta: string;
            } | null>>;
            feriados: string[];
        }>>;
    }, "strict", z.ZodTypeAny, {
        categorias: {
            id: string;
            nombre: string;
            activo: boolean;
        }[];
        conceptos: {
            id: string;
            nombre: string;
            activo: boolean;
            precio: number;
            categoria: "entrega" | "devolucion" | "seguro" | "extra";
            cobro: "unico" | "diario";
            precioSemanal?: number | null | undefined;
            precioMensualUF?: number | null | undefined;
            precioMensual?: number | null | undefined;
        }[];
        seguros: {
            id: string;
            nombre: string;
            activo: boolean;
            descripcion: string;
            precio: number;
            cobro: "unico" | "diario";
            categorias?: string[] | undefined;
            preciosPorCategoria?: Record<string, number> | undefined;
            deducible?: string | undefined;
        }[];
        lugares: {
            entrega: number;
            id: string;
            nombre: string;
            activo: boolean;
            devolucion: number;
            entregaFueraHorario?: number | null | undefined;
            devolucionFueraHorario?: number | null | undefined;
            entregaFeriado?: number | null | undefined;
            devolucionFeriado?: number | null | undefined;
        }[];
        tarifas: {
            id: string;
            nombre: string;
            descripcion: string;
            precioDiario: number;
            activa: boolean;
            prioridad: number;
            tipoVehiculo: string;
            tamano: "L" | "S" | "M" | "XL" | null;
            conceptos: Record<string, number>;
            incluidos: string[];
            factor?: number | undefined;
            categoriaRentacar?: string | null | undefined;
            precioSemanal?: number | null | undefined;
            precioMensualUF?: number | null | undefined;
            precioMensual?: number | null | undefined;
            modoPrecio?: "fijo" | "factor" | undefined;
            precioBase?: number | undefined;
            tramos?: {
                desdeDias: number;
                hastaDias: number | null;
                precioDiario: number;
            }[] | undefined;
            descuentos?: {
                tipo: "porcentaje" | "monto";
                valor: number;
                desdeDias: number;
                hastaDias: number | null;
            }[] | undefined;
            seguroIncluidoId?: string | null | undefined;
            seguroObligatorio?: boolean | undefined;
        }[];
        garantias?: {
            id: string;
            nombre: string;
            activo: boolean;
            montosPorCategoria: Record<string, number>;
            seguroId?: string | null | undefined;
        }[] | undefined;
        horario?: {
            dias: Partial<Record<"lunes" | "martes" | "miercoles" | "jueves" | "viernes" | "sabado" | "domingo", {
                desde: string;
                hasta: string;
            } | null>>;
            feriados: string[];
        } | undefined;
    }, {
        conceptos: {
            id: string;
            nombre: string;
            activo: boolean;
            precio: number;
            categoria: "entrega" | "devolucion" | "seguro" | "extra";
            cobro: "unico" | "diario";
            precioSemanal?: number | null | undefined;
            precioMensualUF?: number | null | undefined;
            precioMensual?: number | null | undefined;
        }[];
        lugares: {
            entrega: number;
            id: string;
            nombre: string;
            activo: boolean;
            devolucion: number;
            entregaFueraHorario?: number | null | undefined;
            devolucionFueraHorario?: number | null | undefined;
            entregaFeriado?: number | null | undefined;
            devolucionFeriado?: number | null | undefined;
        }[];
        categorias?: {
            id: string;
            nombre: string;
            activo: boolean;
        }[] | undefined;
        seguros?: {
            id: string;
            nombre: string;
            activo: boolean;
            descripcion: string;
            precio: number;
            cobro: "unico" | "diario";
            categorias?: string[] | undefined;
            preciosPorCategoria?: Record<string, number> | undefined;
            deducible?: string | undefined;
        }[] | undefined;
        garantias?: {
            id: string;
            nombre: string;
            activo: boolean;
            montosPorCategoria: Record<string, number>;
            seguroId?: string | null | undefined;
        }[] | undefined;
        tarifas?: {
            id: string;
            nombre: string;
            precioDiario: number;
            factor?: number | undefined;
            categoriaRentacar?: string | null | undefined;
            descripcion?: string | undefined;
            precioSemanal?: number | null | undefined;
            precioMensualUF?: number | null | undefined;
            precioMensual?: number | null | undefined;
            activa?: boolean | undefined;
            prioridad?: number | undefined;
            tipoVehiculo?: string | undefined;
            tamano?: "L" | "S" | "M" | "XL" | null | undefined;
            modoPrecio?: "fijo" | "factor" | undefined;
            precioBase?: number | undefined;
            tramos?: {
                desdeDias: number;
                hastaDias: number | null;
                precioDiario: number;
            }[] | undefined;
            descuentos?: {
                tipo: "porcentaje" | "monto";
                valor: number;
                desdeDias: number;
                hastaDias: number | null;
            }[] | undefined;
            seguroIncluidoId?: string | null | undefined;
            seguroObligatorio?: boolean | undefined;
            conceptos?: Record<string, number> | undefined;
            incluidos?: string[] | undefined;
        }[] | undefined;
        horario?: {
            dias: Partial<Record<"lunes" | "martes" | "miercoles" | "jueves" | "viernes" | "sabado" | "domingo", {
                desde: string;
                hasta: string;
            } | null>>;
            feriados: string[];
        } | undefined;
    }>, {
        categorias: {
            id: string;
            nombre: string;
            activo: boolean;
        }[];
        conceptos: {
            id: string;
            nombre: string;
            activo: boolean;
            precio: number;
            categoria: "entrega" | "devolucion" | "seguro" | "extra";
            cobro: "unico" | "diario";
            precioSemanal?: number | null | undefined;
            precioMensualUF?: number | null | undefined;
            precioMensual?: number | null | undefined;
        }[];
        seguros: {
            id: string;
            nombre: string;
            activo: boolean;
            descripcion: string;
            precio: number;
            cobro: "unico" | "diario";
            categorias?: string[] | undefined;
            preciosPorCategoria?: Record<string, number> | undefined;
            deducible?: string | undefined;
        }[];
        lugares: {
            entrega: number;
            id: string;
            nombre: string;
            activo: boolean;
            devolucion: number;
            entregaFueraHorario?: number | null | undefined;
            devolucionFueraHorario?: number | null | undefined;
            entregaFeriado?: number | null | undefined;
            devolucionFeriado?: number | null | undefined;
        }[];
        tarifas: {
            id: string;
            nombre: string;
            descripcion: string;
            precioDiario: number;
            activa: boolean;
            prioridad: number;
            tipoVehiculo: string;
            tamano: "L" | "S" | "M" | "XL" | null;
            conceptos: Record<string, number>;
            incluidos: string[];
            factor?: number | undefined;
            categoriaRentacar?: string | null | undefined;
            precioSemanal?: number | null | undefined;
            precioMensualUF?: number | null | undefined;
            precioMensual?: number | null | undefined;
            modoPrecio?: "fijo" | "factor" | undefined;
            precioBase?: number | undefined;
            tramos?: {
                desdeDias: number;
                hastaDias: number | null;
                precioDiario: number;
            }[] | undefined;
            descuentos?: {
                tipo: "porcentaje" | "monto";
                valor: number;
                desdeDias: number;
                hastaDias: number | null;
            }[] | undefined;
            seguroIncluidoId?: string | null | undefined;
            seguroObligatorio?: boolean | undefined;
        }[];
        garantias?: {
            id: string;
            nombre: string;
            activo: boolean;
            montosPorCategoria: Record<string, number>;
            seguroId?: string | null | undefined;
        }[] | undefined;
        horario?: {
            dias: Partial<Record<"lunes" | "martes" | "miercoles" | "jueves" | "viernes" | "sabado" | "domingo", {
                desde: string;
                hasta: string;
            } | null>>;
            feriados: string[];
        } | undefined;
    }, {
        conceptos: {
            id: string;
            nombre: string;
            activo: boolean;
            precio: number;
            categoria: "entrega" | "devolucion" | "seguro" | "extra";
            cobro: "unico" | "diario";
            precioSemanal?: number | null | undefined;
            precioMensualUF?: number | null | undefined;
            precioMensual?: number | null | undefined;
        }[];
        lugares: {
            entrega: number;
            id: string;
            nombre: string;
            activo: boolean;
            devolucion: number;
            entregaFueraHorario?: number | null | undefined;
            devolucionFueraHorario?: number | null | undefined;
            entregaFeriado?: number | null | undefined;
            devolucionFeriado?: number | null | undefined;
        }[];
        categorias?: {
            id: string;
            nombre: string;
            activo: boolean;
        }[] | undefined;
        seguros?: {
            id: string;
            nombre: string;
            activo: boolean;
            descripcion: string;
            precio: number;
            cobro: "unico" | "diario";
            categorias?: string[] | undefined;
            preciosPorCategoria?: Record<string, number> | undefined;
            deducible?: string | undefined;
        }[] | undefined;
        garantias?: {
            id: string;
            nombre: string;
            activo: boolean;
            montosPorCategoria: Record<string, number>;
            seguroId?: string | null | undefined;
        }[] | undefined;
        tarifas?: {
            id: string;
            nombre: string;
            precioDiario: number;
            factor?: number | undefined;
            categoriaRentacar?: string | null | undefined;
            descripcion?: string | undefined;
            precioSemanal?: number | null | undefined;
            precioMensualUF?: number | null | undefined;
            precioMensual?: number | null | undefined;
            activa?: boolean | undefined;
            prioridad?: number | undefined;
            tipoVehiculo?: string | undefined;
            tamano?: "L" | "S" | "M" | "XL" | null | undefined;
            modoPrecio?: "fijo" | "factor" | undefined;
            precioBase?: number | undefined;
            tramos?: {
                desdeDias: number;
                hastaDias: number | null;
                precioDiario: number;
            }[] | undefined;
            descuentos?: {
                tipo: "porcentaje" | "monto";
                valor: number;
                desdeDias: number;
                hastaDias: number | null;
            }[] | undefined;
            seguroIncluidoId?: string | null | undefined;
            seguroObligatorio?: boolean | undefined;
            conceptos?: Record<string, number> | undefined;
            incluidos?: string[] | undefined;
        }[] | undefined;
        horario?: {
            dias: Partial<Record<"lunes" | "martes" | "miercoles" | "jueves" | "viernes" | "sabado" | "domingo", {
                desde: string;
                hasta: string;
            } | null>>;
            feriados: string[];
        } | undefined;
    }>;
}, "strict", z.ZodTypeAny, {
    expectedRevision: number;
    configuration: {
        categorias: {
            id: string;
            nombre: string;
            activo: boolean;
        }[];
        conceptos: {
            id: string;
            nombre: string;
            activo: boolean;
            precio: number;
            categoria: "entrega" | "devolucion" | "seguro" | "extra";
            cobro: "unico" | "diario";
            precioSemanal?: number | null | undefined;
            precioMensualUF?: number | null | undefined;
            precioMensual?: number | null | undefined;
        }[];
        seguros: {
            id: string;
            nombre: string;
            activo: boolean;
            descripcion: string;
            precio: number;
            cobro: "unico" | "diario";
            categorias?: string[] | undefined;
            preciosPorCategoria?: Record<string, number> | undefined;
            deducible?: string | undefined;
        }[];
        lugares: {
            entrega: number;
            id: string;
            nombre: string;
            activo: boolean;
            devolucion: number;
            entregaFueraHorario?: number | null | undefined;
            devolucionFueraHorario?: number | null | undefined;
            entregaFeriado?: number | null | undefined;
            devolucionFeriado?: number | null | undefined;
        }[];
        tarifas: {
            id: string;
            nombre: string;
            descripcion: string;
            precioDiario: number;
            activa: boolean;
            prioridad: number;
            tipoVehiculo: string;
            tamano: "L" | "S" | "M" | "XL" | null;
            conceptos: Record<string, number>;
            incluidos: string[];
            factor?: number | undefined;
            categoriaRentacar?: string | null | undefined;
            precioSemanal?: number | null | undefined;
            precioMensualUF?: number | null | undefined;
            precioMensual?: number | null | undefined;
            modoPrecio?: "fijo" | "factor" | undefined;
            precioBase?: number | undefined;
            tramos?: {
                desdeDias: number;
                hastaDias: number | null;
                precioDiario: number;
            }[] | undefined;
            descuentos?: {
                tipo: "porcentaje" | "monto";
                valor: number;
                desdeDias: number;
                hastaDias: number | null;
            }[] | undefined;
            seguroIncluidoId?: string | null | undefined;
            seguroObligatorio?: boolean | undefined;
        }[];
        garantias?: {
            id: string;
            nombre: string;
            activo: boolean;
            montosPorCategoria: Record<string, number>;
            seguroId?: string | null | undefined;
        }[] | undefined;
        horario?: {
            dias: Partial<Record<"lunes" | "martes" | "miercoles" | "jueves" | "viernes" | "sabado" | "domingo", {
                desde: string;
                hasta: string;
            } | null>>;
            feriados: string[];
        } | undefined;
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
            precioSemanal?: number | null | undefined;
            precioMensualUF?: number | null | undefined;
            precioMensual?: number | null | undefined;
        }[];
        lugares: {
            entrega: number;
            id: string;
            nombre: string;
            activo: boolean;
            devolucion: number;
            entregaFueraHorario?: number | null | undefined;
            devolucionFueraHorario?: number | null | undefined;
            entregaFeriado?: number | null | undefined;
            devolucionFeriado?: number | null | undefined;
        }[];
        categorias?: {
            id: string;
            nombre: string;
            activo: boolean;
        }[] | undefined;
        seguros?: {
            id: string;
            nombre: string;
            activo: boolean;
            descripcion: string;
            precio: number;
            cobro: "unico" | "diario";
            categorias?: string[] | undefined;
            preciosPorCategoria?: Record<string, number> | undefined;
            deducible?: string | undefined;
        }[] | undefined;
        garantias?: {
            id: string;
            nombre: string;
            activo: boolean;
            montosPorCategoria: Record<string, number>;
            seguroId?: string | null | undefined;
        }[] | undefined;
        tarifas?: {
            id: string;
            nombre: string;
            precioDiario: number;
            factor?: number | undefined;
            categoriaRentacar?: string | null | undefined;
            descripcion?: string | undefined;
            precioSemanal?: number | null | undefined;
            precioMensualUF?: number | null | undefined;
            precioMensual?: number | null | undefined;
            activa?: boolean | undefined;
            prioridad?: number | undefined;
            tipoVehiculo?: string | undefined;
            tamano?: "L" | "S" | "M" | "XL" | null | undefined;
            modoPrecio?: "fijo" | "factor" | undefined;
            precioBase?: number | undefined;
            tramos?: {
                desdeDias: number;
                hastaDias: number | null;
                precioDiario: number;
            }[] | undefined;
            descuentos?: {
                tipo: "porcentaje" | "monto";
                valor: number;
                desdeDias: number;
                hastaDias: number | null;
            }[] | undefined;
            seguroIncluidoId?: string | null | undefined;
            seguroObligatorio?: boolean | undefined;
            conceptos?: Record<string, number> | undefined;
            incluidos?: string[] | undefined;
        }[] | undefined;
        horario?: {
            dias: Partial<Record<"lunes" | "martes" | "miercoles" | "jueves" | "viernes" | "sabado" | "domingo", {
                desde: string;
                hasta: string;
            } | null>>;
            feriados: string[];
        } | undefined;
    };
}>;
export type RentalConcept = z.infer<typeof rentalConceptSchema>;
export type RentalRateCard = z.infer<typeof rentalRateCardSchema>;
export type RentalVehicleRateAssignment = z.infer<typeof rentalVehicleRateAssignmentSchema>;
export type RentalConfiguration = z.infer<typeof rentalConfigurationSchema>;
/** Legacy free-text locations are matched only when one active location has that exact name. */
export declare function resolveRentalLocationId(configuration: Pick<RentalConfiguration, 'lugares'>, id: string | null | undefined, name: string): string | null;
export type UpdateRentalConfiguration = z.infer<typeof updateRentalConfigurationSchema>;
export interface RentalConfigurationRecord {
    revision: number;
    configuration: RentalConfiguration;
    updatedAt: string;
    updatedBy: number | null;
}
export declare const createDefaultRentalConfiguration: () => RentalConfiguration;
/** Missing tables are legacy configurations; an explicitly empty table stays empty. */
export declare function getRentalGuaranteeSchedules(configuration: Pick<RentalConfiguration, 'categorias' | 'garantias'>): RentalGuaranteeSchedule[];
export interface RentalGuaranteeSelection {
    id: string;
    nombre: string;
    categoriaRentacar: string;
    categoriaNombre: string;
    monto: number;
}
export declare function resolveRentalGuarantee(configuration: RentalConfiguration, categoryId?: string | null, insuranceId?: string | null, scheduleId?: string | null): RentalGuaranteeSelection | null;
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
    precioSemanal?: number | null;
    precioMensualUF?: number | null;
    renta?: RentalRentBreakdown;
    incluido?: boolean;
    precioReferencia?: number;
    /** Normal inclusion before a special location price and any subsequent commercial edits. */
    incluidoHorarioNormal?: boolean;
}
export interface RentalInsuranceSnapshot {
    id: string;
    nombre: string;
    descripcion: string;
    cobro: 'unico' | 'diario';
    precioUnitario: number;
    total: number;
    incluido: boolean;
    deducible?: string;
}
export declare function rentalInsuranceApplies(insurance: RentalInsuranceType, categoriaRentacar?: string | null): boolean;
/** The unit price remains available for commercial edits even when the service is included. */
export declare function resolveRentalLocationCharge(place: z.infer<typeof rentalLocationSchema>, fee: 'entrega' | 'devolucion', schedule?: RentalLocationSchedule, normalIncluded?: boolean): {
    incluidoHorarioNormal?: boolean | undefined;
    precioUnitario: number;
    incluido: boolean;
};
export declare function getRentalLocationPrice(place: z.infer<typeof rentalLocationSchema> | undefined, fee: 'entrega' | 'devolucion', schedule?: RentalLocationSchedule): number;
/** Resolves current charges; saved reservations retain the resulting amounts and labels. */
export declare function calculateRentalCharges(configuration: RentalConfiguration, tariff: RentalTariff, days: number, selection: {
    cargos: readonly RentalFee[];
    extras?: readonly RentalExtraSelection[];
    lugarRetiroId?: string | null;
    lugarDevolucionId?: string | null;
    horarioRetiro?: RentalLocationSchedule;
    horarioDevolucion?: RentalLocationSchedule;
    useDurationRates?: boolean;
    seguroId?: string | null;
}, _uf?: RentalUfSnapshot | null): {
    cargos: Partial<Record<RentalFee, number>>;
    cargoNombres: Partial<Record<RentalFee, string>>;
    cargosDetalle: RentalAdditionalCharge[];
    adicionales: RentalAdditionalCharge[];
    total: number;
    seguro?: RentalInsuranceSnapshot;
};
export {};
