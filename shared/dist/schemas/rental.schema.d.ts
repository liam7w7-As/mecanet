import { z } from 'zod';
export declare const RENTAL_STATES: readonly ["pendiente", "activo", "cancelado", "vencido", "devuelto"];
export type RentalState = (typeof RENTAL_STATES)[number];
export declare const RENTAL_STATE_LABELS: Record<RentalState, string>;
export declare const RENTAL_TIMEZONE = "America/Santiago";
export declare const RENTAL_NO_SHOW_MS: number;
export declare const RENTAL_RETURN_GRACE_MS: number;
export declare const RENTAL_RETURN_HALF_DAY_LIMIT_MS: number;
export declare const rentalUfAmountSchema: z.ZodEffects<z.ZodNumber, number, number>;
export declare const RENTAL_FEE_LABELS: {
    readonly seguro: "Seguro";
    readonly extra: "Extra";
    readonly entrega: "Entrega fuera de central";
    readonly devolucion: "Devolución fuera de central";
};
export type RentalFee = keyof typeof RENTAL_FEE_LABELS;
export declare const RENTAL_FEES: readonly ["seguro", "extra", "entrega", "devolucion"];
export declare const RENTAL_LOCATION_SCHEDULES: readonly ["normal", "fueraHorario", "feriado"];
export type RentalLocationSchedule = (typeof RENTAL_LOCATION_SCHEDULES)[number];
export declare const RENTAL_VEHICLE_SIZES: readonly ["S", "M", "L", "XL"];
export declare const rentalCategoryFilterSchema: z.ZodOptional<z.ZodString>;
export type RentalVehicleSize = (typeof RENTAL_VEHICLE_SIZES)[number];
export declare const rentalTariffSchema: z.ZodObject<{
    tipoVehiculo: z.ZodString;
    tamano: z.ZodOptional<z.ZodNullable<z.ZodEnum<["S", "M", "L", "XL"]>>>;
    precioDiario: z.ZodNumber;
    precioSemanal: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    precioMensualUF: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodNumber, number, number>>>;
    seguro: z.ZodNumber;
    extra: z.ZodNumber;
    entrega: z.ZodNumber;
    devolucion: z.ZodNumber;
    conceptos: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodNumber>>;
    tarifaId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    tarifaNombre: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    tarifaNota: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    tarifaModo: z.ZodOptional<z.ZodEnum<["auto", "fija", "propia"]>>;
    incluidos: z.ZodOptional<z.ZodArray<z.ZodString, "many">>;
    esExcepcion: z.ZodOptional<z.ZodBoolean>;
    precioDiarioExcepcion: z.ZodOptional<z.ZodBoolean>;
    conceptosExcepcion: z.ZodOptional<z.ZodArray<z.ZodString, "many">>;
    categoriaRentacar: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    categoriaRentacarNombre: z.ZodOptional<z.ZodNullable<z.ZodString>>;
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
    precioBase: z.ZodOptional<z.ZodNumber>;
    factor: z.ZodOptional<z.ZodNumber>;
    seguroIncluidoId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    seguroObligatorio: z.ZodOptional<z.ZodBoolean>;
}, "strip", z.ZodTypeAny, {
    entrega: number;
    devolucion: number;
    seguro: number;
    extra: number;
    precioDiario: number;
    tipoVehiculo: string;
    factor?: number | undefined;
    categoriaRentacar?: string | null | undefined;
    precioSemanal?: number | null | undefined;
    precioMensualUF?: number | null | undefined;
    tamano?: "L" | "S" | "M" | "XL" | null | undefined;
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
    tarifaId?: string | null | undefined;
    tarifaNombre?: string | null | undefined;
    tarifaNota?: string | null | undefined;
    tarifaModo?: "auto" | "fija" | "propia" | undefined;
    esExcepcion?: boolean | undefined;
    precioDiarioExcepcion?: boolean | undefined;
    conceptosExcepcion?: string[] | undefined;
    categoriaRentacarNombre?: string | null | undefined;
}, {
    entrega: number;
    devolucion: number;
    seguro: number;
    extra: number;
    precioDiario: number;
    tipoVehiculo: string;
    factor?: number | undefined;
    categoriaRentacar?: string | null | undefined;
    precioSemanal?: number | null | undefined;
    precioMensualUF?: number | null | undefined;
    tamano?: "L" | "S" | "M" | "XL" | null | undefined;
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
    tarifaId?: string | null | undefined;
    tarifaNombre?: string | null | undefined;
    tarifaNota?: string | null | undefined;
    tarifaModo?: "auto" | "fija" | "propia" | undefined;
    esExcepcion?: boolean | undefined;
    precioDiarioExcepcion?: boolean | undefined;
    conceptosExcepcion?: string[] | undefined;
    categoriaRentacarNombre?: string | null | undefined;
}>;
export declare const createRentalReservationSchema: z.ZodEffects<z.ZodObject<{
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
}>;
export declare const rentalDepositSchema: z.ZodObject<{
    monto: z.ZodNumber;
    banco: z.ZodString;
    referencia: z.ZodString;
}, "strip", z.ZodTypeAny, {
    referencia: string;
    monto: number;
    banco: string;
}, {
    referencia: string;
    monto: number;
    banco: string;
}>;
export declare const rentalDepositDecisionSchema: z.ZodDiscriminatedUnion<"decision", [z.ZodObject<{
    decision: z.ZodLiteral<"confirmar">;
}, "strip", z.ZodTypeAny, {
    decision: "confirmar";
}, {
    decision: "confirmar";
}>, z.ZodObject<{
    decision: z.ZodLiteral<"rechazar">;
    motivo: z.ZodString;
}, "strip", z.ZodTypeAny, {
    motivo: string;
    decision: "rechazar";
}, {
    motivo: string;
    decision: "rechazar";
}>]>;
export declare const rentalReturnSchema: z.ZodDefault<z.ZodObject<{
    devueltoAt: z.ZodOptional<z.ZodString>;
    notas: z.ZodDefault<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    notas: string;
    devueltoAt?: string | undefined;
}, {
    notas?: string | undefined;
    devueltoAt?: string | undefined;
}>>;
export declare const rentalReservationQuerySchema: z.ZodObject<{
    q: z.ZodOptional<z.ZodString>;
    categoriaRentacar: z.ZodOptional<z.ZodString>;
    estado: z.ZodOptional<z.ZodEnum<["pendiente", "activo", "cancelado", "vencido", "devuelto"]>>;
    modelo: z.ZodOptional<z.ZodString>;
    tamano: z.ZodOptional<z.ZodEnum<["S", "M", "L", "XL"]>>;
    tipoVehiculo: z.ZodOptional<z.ZodString>;
    etapa: z.ZodOptional<z.ZodEnum<["sin_entregar", "en_arriendo", "devuelto"]>>;
    fechaDesde: z.ZodOptional<z.ZodEffects<z.ZodString, string, string>>;
    fechaHasta: z.ZodOptional<z.ZodEffects<z.ZodString, string, string>>;
    retiroDesde: z.ZodOptional<z.ZodEffects<z.ZodString, string, string>>;
    retiroHasta: z.ZodOptional<z.ZodEffects<z.ZodString, string, string>>;
    devolucionDesde: z.ZodOptional<z.ZodEffects<z.ZodString, string, string>>;
    devolucionHasta: z.ZodOptional<z.ZodEffects<z.ZodString, string, string>>;
    page: z.ZodDefault<z.ZodNumber>;
}, "strip", z.ZodTypeAny, {
    page: number;
    estado?: "pendiente" | "vencido" | "activo" | "cancelado" | "devuelto" | undefined;
    modelo?: string | undefined;
    categoriaRentacar?: string | undefined;
    fechaDesde?: string | undefined;
    fechaHasta?: string | undefined;
    q?: string | undefined;
    tipoVehiculo?: string | undefined;
    tamano?: "L" | "S" | "M" | "XL" | undefined;
    etapa?: "devuelto" | "sin_entregar" | "en_arriendo" | undefined;
    retiroDesde?: string | undefined;
    retiroHasta?: string | undefined;
    devolucionDesde?: string | undefined;
    devolucionHasta?: string | undefined;
}, {
    page?: number | undefined;
    estado?: "pendiente" | "vencido" | "activo" | "cancelado" | "devuelto" | undefined;
    modelo?: string | undefined;
    categoriaRentacar?: string | undefined;
    fechaDesde?: string | undefined;
    fechaHasta?: string | undefined;
    q?: string | undefined;
    tipoVehiculo?: string | undefined;
    tamano?: "L" | "S" | "M" | "XL" | undefined;
    etapa?: "devuelto" | "sin_entregar" | "en_arriendo" | undefined;
    retiroDesde?: string | undefined;
    retiroHasta?: string | undefined;
    devolucionDesde?: string | undefined;
    devolucionHasta?: string | undefined;
}>;
export type RentalTariff = z.infer<typeof rentalTariffSchema>;
export type CreateRentalReservation = z.infer<typeof createRentalReservationSchema>;
export type RentalDeposit = z.infer<typeof rentalDepositSchema>;
export type RentalDepositDecision = z.infer<typeof rentalDepositDecisionSchema>;
export type RentalReturnInput = z.infer<typeof rentalReturnSchema>;
export type RentalReservationQuery = z.infer<typeof rentalReservationQuerySchema>;
export type RentalDepositView = 'pending' | 'history' | 'surcharges';
interface RentalSurcharge {
    atrasoMs: number;
    horasCobradas: 0 | 12 | 24;
    recargo: number;
}
export interface RentalReturnDetail extends RentalSurcharge {
    tarifaDiaria: number;
    notas: string;
    registradoAt: string;
    registradoPor: number;
    exoneracion?: {
        monto: number;
        motivo: string;
        autorizadoPor: number;
        autorizadoAt: string;
    };
}
export declare const getRentalSurcharge: (planned: Date, actual: Date, dailyRate: number) => RentalSurcharge;
export interface RentalVehicle {
    id: number;
    patente: string;
    marca: string | null;
    modelo: string | null;
    sucursal: string | null;
    tarifa: RentalTariff | null;
    fotoUrl?: string | null;
    tariffRevision?: string | null;
    categoriaRentacar?: string | null;
    categoriaRentacarNombre?: string | null;
}
export type RentalBookingDetails = Pick<CreateRentalReservation, 'nombre' | 'rut' | 'email' | 'telefono' | 'lugarRetiro' | 'lugarDevolucion' | 'precioDiario' | 'notas'> & {
    patente: string;
    vehiculo: string;
    tipoVehiculo: string;
    dias: number;
    cargos: Partial<Record<RentalFee, number>>;
    cargosDetalle?: import('./rental-configuration.schema.js').RentalAdditionalCharge[];
    cargoNombres?: Partial<Record<RentalFee, string>>;
    adicionales?: import('./rental-configuration.schema.js').RentalAdditionalCharge[];
    configurationRevision?: number;
    tarifaId?: string | null;
    tarifaNombre?: string | null;
    categoriaRentacar?: string | null;
    categoriaRentacarNombre?: string | null;
    imagenesReferenciales?: RentalCategoryReferenceImage[];
    seguro?: import('./rental-configuration.schema.js').RentalInsuranceSnapshot;
    renta?: import('../utils/rental-duration.js').RentalRentBreakdown;
    uf?: import('../utils/rental-duration.js').RentalUfSnapshot;
    ufReserva?: import('../utils/rental-duration.js').RentalUfSnapshot;
    lugarRetiroId?: string;
    lugarDevolucionId?: string;
    horarioRetiro?: RentalLocationSchedule;
    horarioDevolucion?: RentalLocationSchedule;
    total: number;
    descuento?: import('./rental-discount.schema.js').RentalDiscountSnapshot;
    /** Fiscal snapshot for net-priced rentals; historical signed records may omit it. */
    impuestos?: {
        neto: number;
        iva: number;
        total: number;
    };
    tamano?: typeof RENTAL_VEHICLE_SIZES[number] | null;
    origen?: 'reserva' | 'contrato_directo';
    tarifaMensual?: number;
};
export interface RentalCategoryReferenceImage {
    id: string;
    categoryId: string;
    nombre: string;
    url: string;
}
export interface RentalReservation {
    id: number;
    codigo: string;
    fleetVehicleId: number;
    detalle: RentalBookingDetails;
    estado: RentalState;
    retiroAt: string;
    devolucionAt: string;
    entregadoAt: string | null;
    devueltoAt: string | null;
    cierreDevolucion: RentalReturnDetail | null;
    deposito: RentalDeposit | null;
    depositoTieneComprobante?: boolean;
    depositoConfirmadoAt: string | null;
    depositoRechazado: string | null;
    createdAt: string;
    contratoEstado?: import('./rental-contract.schema.js').RentalContractState;
    contratoRevision?: number;
    noShowAt?: string | null;
    depositoPerdidoAt?: string | null;
}
export declare const getRentalDays: (start: Date, end: Date) => number;
export declare const toRentalLocalTime: (date: Date) => string;
/** Resolve Santiago wall time consistently across operation devices and the API. */
export declare const fromRentalLocalTime: (value: string) => Date | null;
export {};
