import { z } from 'zod';
import type { RentalBookingDetails } from './rental.schema.js';
export declare const RENTAL_QUOTATION_STATES: readonly ["cotizada", "reservada", "cancelada"];
export type RentalQuotationState = typeof RENTAL_QUOTATION_STATES[number];
export declare const RENTAL_QUOTATION_STATE_LABELS: Record<RentalQuotationState, string>;
export declare const createRentalQuotationSchema: z.ZodEffects<z.ZodIntersection<z.ZodEffects<z.ZodObject<{
    requestId: z.ZodString;
    fleetVehicleId: z.ZodNumber;
    clientId: z.ZodNullable<z.ZodNumber>;
    nombre: z.ZodString;
    rut: z.ZodString;
    email: z.ZodString;
    telefono: z.ZodString;
    retiroAt: z.ZodString;
    devolucionAt: z.ZodString;
    lugarRetiro: z.ZodString;
    lugarDevolucion: z.ZodString;
    precioDiario: z.ZodNumber;
    descuento: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodObject<{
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
    }>>>;
    cargos: z.ZodEffects<z.ZodArray<z.ZodEnum<["seguro", "extra", "entrega", "devolucion"]>, "many">, ("entrega" | "devolucion" | "seguro" | "extra")[], ("entrega" | "devolucion" | "seguro" | "extra")[]>;
    seguroId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    extras: z.ZodOptional<z.ZodEffects<z.ZodArray<z.ZodObject<{
        conceptoId: z.ZodString;
        cantidad: z.ZodNumber;
    }, "strict", z.ZodTypeAny, {
        cantidad: number;
        conceptoId: string;
    }, {
        cantidad: number;
        conceptoId: string;
    }>, "many">, {
        cantidad: number;
        conceptoId: string;
    }[], {
        cantidad: number;
        conceptoId: string;
    }[]>>;
    configurationRevision: z.ZodOptional<z.ZodNumber>;
    tariffRevision: z.ZodOptional<z.ZodString>;
    lugarRetiroId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    lugarDevolucionId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    horarioRetiro: z.ZodOptional<z.ZodEnum<["normal", "fueraHorario", "feriado"]>>;
    horarioDevolucion: z.ZodOptional<z.ZodEnum<["normal", "fueraHorario", "feriado"]>>;
    fechaUfPresupuesto: z.ZodOptional<z.ZodEffects<z.ZodString, string, string>>;
    notas: z.ZodString;
}, "strip", z.ZodTypeAny, {
    nombre: string;
    email: string;
    rut: string;
    telefono: string;
    notas: string;
    clientId: number | null;
    fleetVehicleId: number;
    requestId: string;
    precioDiario: number;
    retiroAt: string;
    devolucionAt: string;
    lugarRetiro: string;
    lugarDevolucion: string;
    cargos: ("entrega" | "devolucion" | "seguro" | "extra")[];
    configurationRevision?: number | undefined;
    seguroId?: string | null | undefined;
    descuento?: {
        tipo: "porcentaje" | "monto";
        valor: number;
    } | null | undefined;
    extras?: {
        cantidad: number;
        conceptoId: string;
    }[] | undefined;
    tariffRevision?: string | undefined;
    lugarRetiroId?: string | null | undefined;
    lugarDevolucionId?: string | null | undefined;
    horarioRetiro?: "normal" | "fueraHorario" | "feriado" | undefined;
    horarioDevolucion?: "normal" | "fueraHorario" | "feriado" | undefined;
    fechaUfPresupuesto?: string | undefined;
}, {
    nombre: string;
    email: string;
    rut: string;
    telefono: string;
    notas: string;
    clientId: number | null;
    fleetVehicleId: number;
    requestId: string;
    precioDiario: number;
    retiroAt: string;
    devolucionAt: string;
    lugarRetiro: string;
    lugarDevolucion: string;
    cargos: ("entrega" | "devolucion" | "seguro" | "extra")[];
    configurationRevision?: number | undefined;
    seguroId?: string | null | undefined;
    descuento?: {
        tipo: "porcentaje" | "monto";
        valor: number;
    } | null | undefined;
    extras?: {
        cantidad: number;
        conceptoId: string;
    }[] | undefined;
    tariffRevision?: string | undefined;
    lugarRetiroId?: string | null | undefined;
    lugarDevolucionId?: string | null | undefined;
    horarioRetiro?: "normal" | "fueraHorario" | "feriado" | undefined;
    horarioDevolucion?: "normal" | "fueraHorario" | "feriado" | undefined;
    fechaUfPresupuesto?: string | undefined;
}>, {
    nombre: string;
    email: string;
    rut: string;
    telefono: string;
    notas: string;
    clientId: number | null;
    fleetVehicleId: number;
    requestId: string;
    precioDiario: number;
    retiroAt: string;
    devolucionAt: string;
    lugarRetiro: string;
    lugarDevolucion: string;
    cargos: ("entrega" | "devolucion" | "seguro" | "extra")[];
    configurationRevision?: number | undefined;
    seguroId?: string | null | undefined;
    descuento?: {
        tipo: "porcentaje" | "monto";
        valor: number;
    } | null | undefined;
    extras?: {
        cantidad: number;
        conceptoId: string;
    }[] | undefined;
    tariffRevision?: string | undefined;
    lugarRetiroId?: string | null | undefined;
    lugarDevolucionId?: string | null | undefined;
    horarioRetiro?: "normal" | "fueraHorario" | "feriado" | undefined;
    horarioDevolucion?: "normal" | "fueraHorario" | "feriado" | undefined;
    fechaUfPresupuesto?: string | undefined;
}, {
    nombre: string;
    email: string;
    rut: string;
    telefono: string;
    notas: string;
    clientId: number | null;
    fleetVehicleId: number;
    requestId: string;
    precioDiario: number;
    retiroAt: string;
    devolucionAt: string;
    lugarRetiro: string;
    lugarDevolucion: string;
    cargos: ("entrega" | "devolucion" | "seguro" | "extra")[];
    configurationRevision?: number | undefined;
    seguroId?: string | null | undefined;
    descuento?: {
        tipo: "porcentaje" | "monto";
        valor: number;
    } | null | undefined;
    extras?: {
        cantidad: number;
        conceptoId: string;
    }[] | undefined;
    tariffRevision?: string | undefined;
    lugarRetiroId?: string | null | undefined;
    lugarDevolucionId?: string | null | undefined;
    horarioRetiro?: "normal" | "fueraHorario" | "feriado" | undefined;
    horarioDevolucion?: "normal" | "fueraHorario" | "feriado" | undefined;
    fechaUfPresupuesto?: string | undefined;
}>, z.ZodObject<{
    rentalClientId: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
}, "strip", z.ZodTypeAny, {
    rentalClientId?: number | null | undefined;
}, {
    rentalClientId?: number | null | undefined;
}>>, {
    nombre: string;
    email: string;
    rut: string;
    telefono: string;
    notas: string;
    clientId: number | null;
    fleetVehicleId: number;
    requestId: string;
    precioDiario: number;
    retiroAt: string;
    devolucionAt: string;
    lugarRetiro: string;
    lugarDevolucion: string;
    cargos: ("entrega" | "devolucion" | "seguro" | "extra")[];
    configurationRevision?: number | undefined;
    seguroId?: string | null | undefined;
    descuento?: {
        tipo: "porcentaje" | "monto";
        valor: number;
    } | null | undefined;
    extras?: {
        cantidad: number;
        conceptoId: string;
    }[] | undefined;
    tariffRevision?: string | undefined;
    lugarRetiroId?: string | null | undefined;
    lugarDevolucionId?: string | null | undefined;
    horarioRetiro?: "normal" | "fueraHorario" | "feriado" | undefined;
    horarioDevolucion?: "normal" | "fueraHorario" | "feriado" | undefined;
    fechaUfPresupuesto?: string | undefined;
} & {
    rentalClientId?: number | null | undefined;
}, {
    nombre: string;
    email: string;
    rut: string;
    telefono: string;
    notas: string;
    clientId: number | null;
    fleetVehicleId: number;
    requestId: string;
    precioDiario: number;
    retiroAt: string;
    devolucionAt: string;
    lugarRetiro: string;
    lugarDevolucion: string;
    cargos: ("entrega" | "devolucion" | "seguro" | "extra")[];
    configurationRevision?: number | undefined;
    seguroId?: string | null | undefined;
    descuento?: {
        tipo: "porcentaje" | "monto";
        valor: number;
    } | null | undefined;
    extras?: {
        cantidad: number;
        conceptoId: string;
    }[] | undefined;
    tariffRevision?: string | undefined;
    lugarRetiroId?: string | null | undefined;
    lugarDevolucionId?: string | null | undefined;
    horarioRetiro?: "normal" | "fueraHorario" | "feriado" | undefined;
    horarioDevolucion?: "normal" | "fueraHorario" | "feriado" | undefined;
    fechaUfPresupuesto?: string | undefined;
} & {
    rentalClientId?: number | null | undefined;
}>;
export type CreateRentalQuotation = z.infer<typeof createRentalQuotationSchema>;
export declare const createRentalQuotationClientSchema: z.ZodObject<{
    nombre: z.ZodString;
    rut: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodEffects<z.ZodString, string, string>, string | null, string>>>;
    email: z.ZodString;
    telefono: z.ZodString;
}, "strict", z.ZodTypeAny, {
    nombre: string;
    email: string;
    telefono: string;
    rut?: string | null | undefined;
}, {
    nombre: string;
    email: string;
    telefono: string;
    rut?: string | null | undefined;
}>;
export type CreateRentalQuotationClient = z.infer<typeof createRentalQuotationClientSchema>;
export interface RentalQuotationClient {
    id: number;
    nombre: string;
    rut: string | null;
    email: string;
    telefono: string;
}
export declare const updateRentalQuotationSchema: z.ZodObject<{
    revision: z.ZodNumber;
    input: z.ZodEffects<z.ZodIntersection<z.ZodEffects<z.ZodObject<{
        requestId: z.ZodString;
        fleetVehicleId: z.ZodNumber;
        clientId: z.ZodNullable<z.ZodNumber>;
        nombre: z.ZodString;
        rut: z.ZodString;
        email: z.ZodString;
        telefono: z.ZodString;
        retiroAt: z.ZodString;
        devolucionAt: z.ZodString;
        lugarRetiro: z.ZodString;
        lugarDevolucion: z.ZodString;
        precioDiario: z.ZodNumber;
        descuento: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodObject<{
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
        }>>>;
        cargos: z.ZodEffects<z.ZodArray<z.ZodEnum<["seguro", "extra", "entrega", "devolucion"]>, "many">, ("entrega" | "devolucion" | "seguro" | "extra")[], ("entrega" | "devolucion" | "seguro" | "extra")[]>;
        seguroId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        extras: z.ZodOptional<z.ZodEffects<z.ZodArray<z.ZodObject<{
            conceptoId: z.ZodString;
            cantidad: z.ZodNumber;
        }, "strict", z.ZodTypeAny, {
            cantidad: number;
            conceptoId: string;
        }, {
            cantidad: number;
            conceptoId: string;
        }>, "many">, {
            cantidad: number;
            conceptoId: string;
        }[], {
            cantidad: number;
            conceptoId: string;
        }[]>>;
        configurationRevision: z.ZodOptional<z.ZodNumber>;
        tariffRevision: z.ZodOptional<z.ZodString>;
        lugarRetiroId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        lugarDevolucionId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        horarioRetiro: z.ZodOptional<z.ZodEnum<["normal", "fueraHorario", "feriado"]>>;
        horarioDevolucion: z.ZodOptional<z.ZodEnum<["normal", "fueraHorario", "feriado"]>>;
        fechaUfPresupuesto: z.ZodOptional<z.ZodEffects<z.ZodString, string, string>>;
        notas: z.ZodString;
    }, "strip", z.ZodTypeAny, {
        nombre: string;
        email: string;
        rut: string;
        telefono: string;
        notas: string;
        clientId: number | null;
        fleetVehicleId: number;
        requestId: string;
        precioDiario: number;
        retiroAt: string;
        devolucionAt: string;
        lugarRetiro: string;
        lugarDevolucion: string;
        cargos: ("entrega" | "devolucion" | "seguro" | "extra")[];
        configurationRevision?: number | undefined;
        seguroId?: string | null | undefined;
        descuento?: {
            tipo: "porcentaje" | "monto";
            valor: number;
        } | null | undefined;
        extras?: {
            cantidad: number;
            conceptoId: string;
        }[] | undefined;
        tariffRevision?: string | undefined;
        lugarRetiroId?: string | null | undefined;
        lugarDevolucionId?: string | null | undefined;
        horarioRetiro?: "normal" | "fueraHorario" | "feriado" | undefined;
        horarioDevolucion?: "normal" | "fueraHorario" | "feriado" | undefined;
        fechaUfPresupuesto?: string | undefined;
    }, {
        nombre: string;
        email: string;
        rut: string;
        telefono: string;
        notas: string;
        clientId: number | null;
        fleetVehicleId: number;
        requestId: string;
        precioDiario: number;
        retiroAt: string;
        devolucionAt: string;
        lugarRetiro: string;
        lugarDevolucion: string;
        cargos: ("entrega" | "devolucion" | "seguro" | "extra")[];
        configurationRevision?: number | undefined;
        seguroId?: string | null | undefined;
        descuento?: {
            tipo: "porcentaje" | "monto";
            valor: number;
        } | null | undefined;
        extras?: {
            cantidad: number;
            conceptoId: string;
        }[] | undefined;
        tariffRevision?: string | undefined;
        lugarRetiroId?: string | null | undefined;
        lugarDevolucionId?: string | null | undefined;
        horarioRetiro?: "normal" | "fueraHorario" | "feriado" | undefined;
        horarioDevolucion?: "normal" | "fueraHorario" | "feriado" | undefined;
        fechaUfPresupuesto?: string | undefined;
    }>, {
        nombre: string;
        email: string;
        rut: string;
        telefono: string;
        notas: string;
        clientId: number | null;
        fleetVehicleId: number;
        requestId: string;
        precioDiario: number;
        retiroAt: string;
        devolucionAt: string;
        lugarRetiro: string;
        lugarDevolucion: string;
        cargos: ("entrega" | "devolucion" | "seguro" | "extra")[];
        configurationRevision?: number | undefined;
        seguroId?: string | null | undefined;
        descuento?: {
            tipo: "porcentaje" | "monto";
            valor: number;
        } | null | undefined;
        extras?: {
            cantidad: number;
            conceptoId: string;
        }[] | undefined;
        tariffRevision?: string | undefined;
        lugarRetiroId?: string | null | undefined;
        lugarDevolucionId?: string | null | undefined;
        horarioRetiro?: "normal" | "fueraHorario" | "feriado" | undefined;
        horarioDevolucion?: "normal" | "fueraHorario" | "feriado" | undefined;
        fechaUfPresupuesto?: string | undefined;
    }, {
        nombre: string;
        email: string;
        rut: string;
        telefono: string;
        notas: string;
        clientId: number | null;
        fleetVehicleId: number;
        requestId: string;
        precioDiario: number;
        retiroAt: string;
        devolucionAt: string;
        lugarRetiro: string;
        lugarDevolucion: string;
        cargos: ("entrega" | "devolucion" | "seguro" | "extra")[];
        configurationRevision?: number | undefined;
        seguroId?: string | null | undefined;
        descuento?: {
            tipo: "porcentaje" | "monto";
            valor: number;
        } | null | undefined;
        extras?: {
            cantidad: number;
            conceptoId: string;
        }[] | undefined;
        tariffRevision?: string | undefined;
        lugarRetiroId?: string | null | undefined;
        lugarDevolucionId?: string | null | undefined;
        horarioRetiro?: "normal" | "fueraHorario" | "feriado" | undefined;
        horarioDevolucion?: "normal" | "fueraHorario" | "feriado" | undefined;
        fechaUfPresupuesto?: string | undefined;
    }>, z.ZodObject<{
        rentalClientId: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    }, "strip", z.ZodTypeAny, {
        rentalClientId?: number | null | undefined;
    }, {
        rentalClientId?: number | null | undefined;
    }>>, {
        nombre: string;
        email: string;
        rut: string;
        telefono: string;
        notas: string;
        clientId: number | null;
        fleetVehicleId: number;
        requestId: string;
        precioDiario: number;
        retiroAt: string;
        devolucionAt: string;
        lugarRetiro: string;
        lugarDevolucion: string;
        cargos: ("entrega" | "devolucion" | "seguro" | "extra")[];
        configurationRevision?: number | undefined;
        seguroId?: string | null | undefined;
        descuento?: {
            tipo: "porcentaje" | "monto";
            valor: number;
        } | null | undefined;
        extras?: {
            cantidad: number;
            conceptoId: string;
        }[] | undefined;
        tariffRevision?: string | undefined;
        lugarRetiroId?: string | null | undefined;
        lugarDevolucionId?: string | null | undefined;
        horarioRetiro?: "normal" | "fueraHorario" | "feriado" | undefined;
        horarioDevolucion?: "normal" | "fueraHorario" | "feriado" | undefined;
        fechaUfPresupuesto?: string | undefined;
    } & {
        rentalClientId?: number | null | undefined;
    }, {
        nombre: string;
        email: string;
        rut: string;
        telefono: string;
        notas: string;
        clientId: number | null;
        fleetVehicleId: number;
        requestId: string;
        precioDiario: number;
        retiroAt: string;
        devolucionAt: string;
        lugarRetiro: string;
        lugarDevolucion: string;
        cargos: ("entrega" | "devolucion" | "seguro" | "extra")[];
        configurationRevision?: number | undefined;
        seguroId?: string | null | undefined;
        descuento?: {
            tipo: "porcentaje" | "monto";
            valor: number;
        } | null | undefined;
        extras?: {
            cantidad: number;
            conceptoId: string;
        }[] | undefined;
        tariffRevision?: string | undefined;
        lugarRetiroId?: string | null | undefined;
        lugarDevolucionId?: string | null | undefined;
        horarioRetiro?: "normal" | "fueraHorario" | "feriado" | undefined;
        horarioDevolucion?: "normal" | "fueraHorario" | "feriado" | undefined;
        fechaUfPresupuesto?: string | undefined;
    } & {
        rentalClientId?: number | null | undefined;
    }>;
}, "strict", z.ZodTypeAny, {
    revision: number;
    input: {
        nombre: string;
        email: string;
        rut: string;
        telefono: string;
        notas: string;
        clientId: number | null;
        fleetVehicleId: number;
        requestId: string;
        precioDiario: number;
        retiroAt: string;
        devolucionAt: string;
        lugarRetiro: string;
        lugarDevolucion: string;
        cargos: ("entrega" | "devolucion" | "seguro" | "extra")[];
        configurationRevision?: number | undefined;
        seguroId?: string | null | undefined;
        descuento?: {
            tipo: "porcentaje" | "monto";
            valor: number;
        } | null | undefined;
        extras?: {
            cantidad: number;
            conceptoId: string;
        }[] | undefined;
        tariffRevision?: string | undefined;
        lugarRetiroId?: string | null | undefined;
        lugarDevolucionId?: string | null | undefined;
        horarioRetiro?: "normal" | "fueraHorario" | "feriado" | undefined;
        horarioDevolucion?: "normal" | "fueraHorario" | "feriado" | undefined;
        fechaUfPresupuesto?: string | undefined;
    } & {
        rentalClientId?: number | null | undefined;
    };
}, {
    revision: number;
    input: {
        nombre: string;
        email: string;
        rut: string;
        telefono: string;
        notas: string;
        clientId: number | null;
        fleetVehicleId: number;
        requestId: string;
        precioDiario: number;
        retiroAt: string;
        devolucionAt: string;
        lugarRetiro: string;
        lugarDevolucion: string;
        cargos: ("entrega" | "devolucion" | "seguro" | "extra")[];
        configurationRevision?: number | undefined;
        seguroId?: string | null | undefined;
        descuento?: {
            tipo: "porcentaje" | "monto";
            valor: number;
        } | null | undefined;
        extras?: {
            cantidad: number;
            conceptoId: string;
        }[] | undefined;
        tariffRevision?: string | undefined;
        lugarRetiroId?: string | null | undefined;
        lugarDevolucionId?: string | null | undefined;
        horarioRetiro?: "normal" | "fueraHorario" | "feriado" | undefined;
        horarioDevolucion?: "normal" | "fueraHorario" | "feriado" | undefined;
        fechaUfPresupuesto?: string | undefined;
    } & {
        rentalClientId?: number | null | undefined;
    };
}>;
export declare const convertRentalQuotationSchema: z.ZodObject<{
    revision: z.ZodNumber;
}, "strict", z.ZodTypeAny, {
    revision: number;
}, {
    revision: number;
}>;
export type UpdateRentalQuotation = z.infer<typeof updateRentalQuotationSchema>;
export type ConvertRentalQuotation = z.infer<typeof convertRentalQuotationSchema>;
export declare const rentalQuotationQuerySchema: z.ZodObject<{
    page: z.ZodDefault<z.ZodNumber>;
    categoriaRentacar: z.ZodOptional<z.ZodString>;
    fechaDesde: z.ZodOptional<z.ZodEffects<z.ZodString, string, string>>;
    fechaHasta: z.ZodOptional<z.ZodEffects<z.ZodString, string, string>>;
    q: z.ZodOptional<z.ZodString>;
    tipoVehiculo: z.ZodOptional<z.ZodString>;
    retiroDesde: z.ZodOptional<z.ZodEffects<z.ZodString, string, string>>;
    retiroHasta: z.ZodOptional<z.ZodEffects<z.ZodString, string, string>>;
    devolucionDesde: z.ZodOptional<z.ZodEffects<z.ZodString, string, string>>;
    devolucionHasta: z.ZodOptional<z.ZodEffects<z.ZodString, string, string>>;
} & {
    estado: z.ZodOptional<z.ZodEnum<["cotizada", "reservada", "cancelada"]>>;
    tamano: z.ZodOptional<z.ZodEnum<["S", "M", "L", "XL"]>>;
}, "strip", z.ZodTypeAny, {
    page: number;
    estado?: "cancelada" | "cotizada" | "reservada" | undefined;
    categoriaRentacar?: string | undefined;
    fechaDesde?: string | undefined;
    fechaHasta?: string | undefined;
    q?: string | undefined;
    tipoVehiculo?: string | undefined;
    tamano?: "L" | "S" | "M" | "XL" | undefined;
    retiroDesde?: string | undefined;
    retiroHasta?: string | undefined;
    devolucionDesde?: string | undefined;
    devolucionHasta?: string | undefined;
}, {
    page?: number | undefined;
    estado?: "cancelada" | "cotizada" | "reservada" | undefined;
    categoriaRentacar?: string | undefined;
    fechaDesde?: string | undefined;
    fechaHasta?: string | undefined;
    q?: string | undefined;
    tipoVehiculo?: string | undefined;
    tamano?: "L" | "S" | "M" | "XL" | undefined;
    retiroDesde?: string | undefined;
    retiroHasta?: string | undefined;
    devolucionDesde?: string | undefined;
    devolucionHasta?: string | undefined;
}>;
export type RentalQuotationQuery = z.infer<typeof rentalQuotationQuerySchema>;
export interface RentalQuotation {
    id: number;
    codigo: string;
    revision: number;
    estado: RentalQuotationState;
    fleetVehicleId: number;
    clientId: number | null;
    input: CreateRentalQuotation;
    detalle: RentalBookingDetails;
    reservationId: number | null;
    reservationCodigo: string | null;
    createdAt: string;
    updatedAt: string;
}
export interface RentalQuotationPage {
    items: RentalQuotation[];
    total: number;
    page: number;
    pageSize: number;
}
