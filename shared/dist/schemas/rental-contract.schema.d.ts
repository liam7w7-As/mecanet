import { z } from 'zod';
import type { RentalReservation } from './rental.schema.js';
export declare const RENTAL_CONTRACT_STATES: readonly ["borrador", "activo", "devuelto_por_cobrar", "finalizado", "anulado"];
export type RentalContractState = typeof RENTAL_CONTRACT_STATES[number];
export declare const RENTAL_CONTRACT_STATE_LABELS: Record<RentalContractState, string>;
export declare const rentalSignatureInputSchema: z.ZodObject<{
    revision: z.ZodNumber;
    nombre: z.ZodString;
    firma: z.ZodString;
}, "strict", z.ZodTypeAny, {
    revision: number;
    nombre: string;
    firma: string;
}, {
    revision: number;
    nombre: string;
    firma: string;
}>;
export type RentalSignatureInput = z.infer<typeof rentalSignatureInputSchema>;
export interface RentalSignatureInfo {
    signedAt: string;
    nombre: string;
    sha256: string;
    documentHash?: string;
    url?: string;
}
export declare const rentalContractPricesSchema: z.ZodObject<{
    precioDiario: z.ZodOptional<z.ZodNumber>;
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
    lineas: z.ZodEffects<z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        precioUnitario: z.ZodNumber;
        incluido: z.ZodOptional<z.ZodBoolean>;
    }, "strict", z.ZodTypeAny, {
        precioUnitario: number;
        id: string;
        incluido?: boolean | undefined;
    }, {
        precioUnitario: number;
        id: string;
        incluido?: boolean | undefined;
    }>, "many">, {
        precioUnitario: number;
        id: string;
        incluido?: boolean | undefined;
    }[], {
        precioUnitario: number;
        id: string;
        incluido?: boolean | undefined;
    }[]>;
}, "strict", z.ZodTypeAny, {
    lineas: {
        precioUnitario: number;
        id: string;
        incluido?: boolean | undefined;
    }[];
    precioDiario?: number | undefined;
    descuento?: {
        tipo: "porcentaje" | "monto";
        valor: number;
    } | null | undefined;
}, {
    lineas: {
        precioUnitario: number;
        id: string;
        incluido?: boolean | undefined;
    }[];
    precioDiario?: number | undefined;
    descuento?: {
        tipo: "porcentaje" | "monto";
        valor: number;
    } | null | undefined;
}>;
export type RentalContractPrices = z.infer<typeof rentalContractPricesSchema>;
export declare const DEFAULT_RENTAL_CONTRACT_CONDITIONS = "El veh\u00EDculo se entrega en el estado que consta en el acta de entrega. Solo podr\u00E1n conducirlo las personas autorizadas en este contrato con licencia vigente. El arrendatario deber\u00E1 respetar las normas de tr\u00E1nsito, informar sin demora cualquier incidente y devolver el veh\u00EDculo en el lugar, fecha y hora acordados. La devoluci\u00F3n y el estado del veh\u00EDculo se registrar\u00E1n en el acta correspondiente. La garant\u00EDa se gestionar\u00E1 conforme a las condiciones pactadas en este contrato.";
export declare const RENTAL_ADDITIONAL_LICENSE_TYPES: readonly ["licencia_extra_1", "licencia_extra_2", "licencia_extra_3"];
export declare const rentalContractFieldsSchema: z.ZodObject<{
    nombre: z.ZodString;
    nombreDocumentoIdentidad: z.ZodOptional<z.ZodString>;
    rut: z.ZodString;
    email: z.ZodUnion<[z.ZodString, z.ZodLiteral<"">]>;
    telefono: z.ZodString;
    domicilio: z.ZodString;
    conductor: z.ZodObject<{
        nombre: z.ZodString;
        licencia: z.ZodString;
        clase: z.ZodString;
        vencimiento: z.ZodUnion<[z.ZodString, z.ZodLiteral<"">]>;
    }, "strip", z.ZodTypeAny, {
        nombre: string;
        vencimiento: string;
        licencia: string;
        clase: string;
    }, {
        nombre: string;
        vencimiento: string;
        licencia: string;
        clase: string;
    }>;
    conductoresAdicionales: z.ZodEffects<z.ZodArray<z.ZodObject<{
        licencia: z.ZodString;
        clase: z.ZodString;
        vencimiento: z.ZodUnion<[z.ZodString, z.ZodLiteral<"">]>;
    } & {
        nombre: z.ZodString;
        documentoLicencia: z.ZodOptional<z.ZodEnum<["licencia_extra_1", "licencia_extra_2", "licencia_extra_3"]>>;
    }, "strip", z.ZodTypeAny, {
        nombre: string;
        vencimiento: string;
        licencia: string;
        clase: string;
        documentoLicencia?: "licencia_extra_1" | "licencia_extra_2" | "licencia_extra_3" | undefined;
    }, {
        nombre: string;
        vencimiento: string;
        licencia: string;
        clase: string;
        documentoLicencia?: "licencia_extra_1" | "licencia_extra_2" | "licencia_extra_3" | undefined;
    }>, "many">, {
        nombre: string;
        vencimiento: string;
        licencia: string;
        clase: string;
        documentoLicencia?: "licencia_extra_1" | "licencia_extra_2" | "licencia_extra_3" | undefined;
    }[], {
        nombre: string;
        vencimiento: string;
        licencia: string;
        clase: string;
        documentoLicencia?: "licencia_extra_1" | "licencia_extra_2" | "licencia_extra_3" | undefined;
    }[]>;
    kilometrajeSalida: z.ZodNullable<z.ZodNumber>;
    combustibleSalida: z.ZodString;
    montoGarantia: z.ZodNullable<z.ZodNumber>;
    garantiaTarifaId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    garantiaCategoriaId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    garantiaNombre: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    tarifaMensual: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    ultimosCuatro: z.ZodString;
    titularTarjeta: z.ZodOptional<z.ZodString>;
    marcaTarjeta: z.ZodOptional<z.ZodString>;
    bancoTarjeta: z.ZodOptional<z.ZodString>;
    autorizacion: z.ZodEffects<z.ZodString, string, string>;
    notas: z.ZodString;
    condiciones: z.ZodString;
    documentosCliente: z.ZodOptional<z.ZodEffects<z.ZodArray<z.ZodNumber, "many">, number[], number[]>>;
}, "strict", z.ZodTypeAny, {
    nombre: string;
    email: string;
    rut: string;
    telefono: string;
    notas: string;
    kilometrajeSalida: number | null;
    domicilio: string;
    conductor: {
        nombre: string;
        vencimiento: string;
        licencia: string;
        clase: string;
    };
    conductoresAdicionales: {
        nombre: string;
        vencimiento: string;
        licencia: string;
        clase: string;
        documentoLicencia?: "licencia_extra_1" | "licencia_extra_2" | "licencia_extra_3" | undefined;
    }[];
    combustibleSalida: string;
    montoGarantia: number | null;
    ultimosCuatro: string;
    autorizacion: string;
    condiciones: string;
    nombreDocumentoIdentidad?: string | undefined;
    garantiaTarifaId?: string | null | undefined;
    garantiaCategoriaId?: string | null | undefined;
    garantiaNombre?: string | null | undefined;
    tarifaMensual?: number | null | undefined;
    titularTarjeta?: string | undefined;
    marcaTarjeta?: string | undefined;
    bancoTarjeta?: string | undefined;
    documentosCliente?: number[] | undefined;
}, {
    nombre: string;
    email: string;
    rut: string;
    telefono: string;
    notas: string;
    kilometrajeSalida: number | null;
    domicilio: string;
    conductor: {
        nombre: string;
        vencimiento: string;
        licencia: string;
        clase: string;
    };
    conductoresAdicionales: {
        nombre: string;
        vencimiento: string;
        licencia: string;
        clase: string;
        documentoLicencia?: "licencia_extra_1" | "licencia_extra_2" | "licencia_extra_3" | undefined;
    }[];
    combustibleSalida: string;
    montoGarantia: number | null;
    ultimosCuatro: string;
    autorizacion: string;
    condiciones: string;
    nombreDocumentoIdentidad?: string | undefined;
    garantiaTarifaId?: string | null | undefined;
    garantiaCategoriaId?: string | null | undefined;
    garantiaNombre?: string | null | undefined;
    tarifaMensual?: number | null | undefined;
    titularTarjeta?: string | undefined;
    marcaTarjeta?: string | undefined;
    bancoTarjeta?: string | undefined;
    documentosCliente?: number[] | undefined;
}>;
export declare const rentalContractWriteSchema: z.ZodObject<{
    revision: z.ZodNumber;
    campos: z.ZodObject<{
        nombre: z.ZodString;
        nombreDocumentoIdentidad: z.ZodOptional<z.ZodString>;
        rut: z.ZodString;
        email: z.ZodUnion<[z.ZodString, z.ZodLiteral<"">]>;
        telefono: z.ZodString;
        domicilio: z.ZodString;
        conductor: z.ZodObject<{
            nombre: z.ZodString;
            licencia: z.ZodString;
            clase: z.ZodString;
            vencimiento: z.ZodUnion<[z.ZodString, z.ZodLiteral<"">]>;
        }, "strip", z.ZodTypeAny, {
            nombre: string;
            vencimiento: string;
            licencia: string;
            clase: string;
        }, {
            nombre: string;
            vencimiento: string;
            licencia: string;
            clase: string;
        }>;
        conductoresAdicionales: z.ZodEffects<z.ZodArray<z.ZodObject<{
            licencia: z.ZodString;
            clase: z.ZodString;
            vencimiento: z.ZodUnion<[z.ZodString, z.ZodLiteral<"">]>;
        } & {
            nombre: z.ZodString;
            documentoLicencia: z.ZodOptional<z.ZodEnum<["licencia_extra_1", "licencia_extra_2", "licencia_extra_3"]>>;
        }, "strip", z.ZodTypeAny, {
            nombre: string;
            vencimiento: string;
            licencia: string;
            clase: string;
            documentoLicencia?: "licencia_extra_1" | "licencia_extra_2" | "licencia_extra_3" | undefined;
        }, {
            nombre: string;
            vencimiento: string;
            licencia: string;
            clase: string;
            documentoLicencia?: "licencia_extra_1" | "licencia_extra_2" | "licencia_extra_3" | undefined;
        }>, "many">, {
            nombre: string;
            vencimiento: string;
            licencia: string;
            clase: string;
            documentoLicencia?: "licencia_extra_1" | "licencia_extra_2" | "licencia_extra_3" | undefined;
        }[], {
            nombre: string;
            vencimiento: string;
            licencia: string;
            clase: string;
            documentoLicencia?: "licencia_extra_1" | "licencia_extra_2" | "licencia_extra_3" | undefined;
        }[]>;
        kilometrajeSalida: z.ZodNullable<z.ZodNumber>;
        combustibleSalida: z.ZodString;
        montoGarantia: z.ZodNullable<z.ZodNumber>;
        garantiaTarifaId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        garantiaCategoriaId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        garantiaNombre: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        tarifaMensual: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
        ultimosCuatro: z.ZodString;
        titularTarjeta: z.ZodOptional<z.ZodString>;
        marcaTarjeta: z.ZodOptional<z.ZodString>;
        bancoTarjeta: z.ZodOptional<z.ZodString>;
        autorizacion: z.ZodEffects<z.ZodString, string, string>;
        notas: z.ZodString;
        condiciones: z.ZodString;
        documentosCliente: z.ZodOptional<z.ZodEffects<z.ZodArray<z.ZodNumber, "many">, number[], number[]>>;
    }, "strict", z.ZodTypeAny, {
        nombre: string;
        email: string;
        rut: string;
        telefono: string;
        notas: string;
        kilometrajeSalida: number | null;
        domicilio: string;
        conductor: {
            nombre: string;
            vencimiento: string;
            licencia: string;
            clase: string;
        };
        conductoresAdicionales: {
            nombre: string;
            vencimiento: string;
            licencia: string;
            clase: string;
            documentoLicencia?: "licencia_extra_1" | "licencia_extra_2" | "licencia_extra_3" | undefined;
        }[];
        combustibleSalida: string;
        montoGarantia: number | null;
        ultimosCuatro: string;
        autorizacion: string;
        condiciones: string;
        nombreDocumentoIdentidad?: string | undefined;
        garantiaTarifaId?: string | null | undefined;
        garantiaCategoriaId?: string | null | undefined;
        garantiaNombre?: string | null | undefined;
        tarifaMensual?: number | null | undefined;
        titularTarjeta?: string | undefined;
        marcaTarjeta?: string | undefined;
        bancoTarjeta?: string | undefined;
        documentosCliente?: number[] | undefined;
    }, {
        nombre: string;
        email: string;
        rut: string;
        telefono: string;
        notas: string;
        kilometrajeSalida: number | null;
        domicilio: string;
        conductor: {
            nombre: string;
            vencimiento: string;
            licencia: string;
            clase: string;
        };
        conductoresAdicionales: {
            nombre: string;
            vencimiento: string;
            licencia: string;
            clase: string;
            documentoLicencia?: "licencia_extra_1" | "licencia_extra_2" | "licencia_extra_3" | undefined;
        }[];
        combustibleSalida: string;
        montoGarantia: number | null;
        ultimosCuatro: string;
        autorizacion: string;
        condiciones: string;
        nombreDocumentoIdentidad?: string | undefined;
        garantiaTarifaId?: string | null | undefined;
        garantiaCategoriaId?: string | null | undefined;
        garantiaNombre?: string | null | undefined;
        tarifaMensual?: number | null | undefined;
        titularTarjeta?: string | undefined;
        marcaTarjeta?: string | undefined;
        bancoTarjeta?: string | undefined;
        documentosCliente?: number[] | undefined;
    }>;
    tipo: z.ZodOptional<z.ZodEnum<["normal", "convenio"]>>;
    arriendo: z.ZodOptional<z.ZodEffects<z.ZodObject<{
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
    }>>;
    precios: z.ZodOptional<z.ZodObject<{
        precioDiario: z.ZodOptional<z.ZodNumber>;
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
        lineas: z.ZodEffects<z.ZodArray<z.ZodObject<{
            id: z.ZodString;
            precioUnitario: z.ZodNumber;
            incluido: z.ZodOptional<z.ZodBoolean>;
        }, "strict", z.ZodTypeAny, {
            precioUnitario: number;
            id: string;
            incluido?: boolean | undefined;
        }, {
            precioUnitario: number;
            id: string;
            incluido?: boolean | undefined;
        }>, "many">, {
            precioUnitario: number;
            id: string;
            incluido?: boolean | undefined;
        }[], {
            precioUnitario: number;
            id: string;
            incluido?: boolean | undefined;
        }[]>;
    }, "strict", z.ZodTypeAny, {
        lineas: {
            precioUnitario: number;
            id: string;
            incluido?: boolean | undefined;
        }[];
        precioDiario?: number | undefined;
        descuento?: {
            tipo: "porcentaje" | "monto";
            valor: number;
        } | null | undefined;
    }, {
        lineas: {
            precioUnitario: number;
            id: string;
            incluido?: boolean | undefined;
        }[];
        precioDiario?: number | undefined;
        descuento?: {
            tipo: "porcentaje" | "monto";
            valor: number;
        } | null | undefined;
    }>>;
}, "strict", z.ZodTypeAny, {
    revision: number;
    campos: {
        nombre: string;
        email: string;
        rut: string;
        telefono: string;
        notas: string;
        kilometrajeSalida: number | null;
        domicilio: string;
        conductor: {
            nombre: string;
            vencimiento: string;
            licencia: string;
            clase: string;
        };
        conductoresAdicionales: {
            nombre: string;
            vencimiento: string;
            licencia: string;
            clase: string;
            documentoLicencia?: "licencia_extra_1" | "licencia_extra_2" | "licencia_extra_3" | undefined;
        }[];
        combustibleSalida: string;
        montoGarantia: number | null;
        ultimosCuatro: string;
        autorizacion: string;
        condiciones: string;
        nombreDocumentoIdentidad?: string | undefined;
        garantiaTarifaId?: string | null | undefined;
        garantiaCategoriaId?: string | null | undefined;
        garantiaNombre?: string | null | undefined;
        tarifaMensual?: number | null | undefined;
        titularTarjeta?: string | undefined;
        marcaTarjeta?: string | undefined;
        bancoTarjeta?: string | undefined;
        documentosCliente?: number[] | undefined;
    };
    tipo?: "normal" | "convenio" | undefined;
    arriendo?: {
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
    } | undefined;
    precios?: {
        lineas: {
            precioUnitario: number;
            id: string;
            incluido?: boolean | undefined;
        }[];
        precioDiario?: number | undefined;
        descuento?: {
            tipo: "porcentaje" | "monto";
            valor: number;
        } | null | undefined;
    } | undefined;
}, {
    revision: number;
    campos: {
        nombre: string;
        email: string;
        rut: string;
        telefono: string;
        notas: string;
        kilometrajeSalida: number | null;
        domicilio: string;
        conductor: {
            nombre: string;
            vencimiento: string;
            licencia: string;
            clase: string;
        };
        conductoresAdicionales: {
            nombre: string;
            vencimiento: string;
            licencia: string;
            clase: string;
            documentoLicencia?: "licencia_extra_1" | "licencia_extra_2" | "licencia_extra_3" | undefined;
        }[];
        combustibleSalida: string;
        montoGarantia: number | null;
        ultimosCuatro: string;
        autorizacion: string;
        condiciones: string;
        nombreDocumentoIdentidad?: string | undefined;
        garantiaTarifaId?: string | null | undefined;
        garantiaCategoriaId?: string | null | undefined;
        garantiaNombre?: string | null | undefined;
        tarifaMensual?: number | null | undefined;
        titularTarjeta?: string | undefined;
        marcaTarjeta?: string | undefined;
        bancoTarjeta?: string | undefined;
        documentosCliente?: number[] | undefined;
    };
    tipo?: "normal" | "convenio" | undefined;
    arriendo?: {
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
    } | undefined;
    precios?: {
        lineas: {
            precioUnitario: number;
            id: string;
            incluido?: boolean | undefined;
        }[];
        precioDiario?: number | undefined;
        descuento?: {
            tipo: "porcentaje" | "monto";
            valor: number;
        } | null | undefined;
    } | undefined;
}>;
export declare const createDirectRentalContractSchema: z.ZodObject<{
    arriendo: z.ZodEffects<z.ZodObject<{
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
    campos: z.ZodOptional<z.ZodObject<{
        nombre: z.ZodString;
        nombreDocumentoIdentidad: z.ZodOptional<z.ZodString>;
        rut: z.ZodString;
        email: z.ZodUnion<[z.ZodString, z.ZodLiteral<"">]>;
        telefono: z.ZodString;
        domicilio: z.ZodString;
        conductor: z.ZodObject<{
            nombre: z.ZodString;
            licencia: z.ZodString;
            clase: z.ZodString;
            vencimiento: z.ZodUnion<[z.ZodString, z.ZodLiteral<"">]>;
        }, "strip", z.ZodTypeAny, {
            nombre: string;
            vencimiento: string;
            licencia: string;
            clase: string;
        }, {
            nombre: string;
            vencimiento: string;
            licencia: string;
            clase: string;
        }>;
        conductoresAdicionales: z.ZodEffects<z.ZodArray<z.ZodObject<{
            licencia: z.ZodString;
            clase: z.ZodString;
            vencimiento: z.ZodUnion<[z.ZodString, z.ZodLiteral<"">]>;
        } & {
            nombre: z.ZodString;
            documentoLicencia: z.ZodOptional<z.ZodEnum<["licencia_extra_1", "licencia_extra_2", "licencia_extra_3"]>>;
        }, "strip", z.ZodTypeAny, {
            nombre: string;
            vencimiento: string;
            licencia: string;
            clase: string;
            documentoLicencia?: "licencia_extra_1" | "licencia_extra_2" | "licencia_extra_3" | undefined;
        }, {
            nombre: string;
            vencimiento: string;
            licencia: string;
            clase: string;
            documentoLicencia?: "licencia_extra_1" | "licencia_extra_2" | "licencia_extra_3" | undefined;
        }>, "many">, {
            nombre: string;
            vencimiento: string;
            licencia: string;
            clase: string;
            documentoLicencia?: "licencia_extra_1" | "licencia_extra_2" | "licencia_extra_3" | undefined;
        }[], {
            nombre: string;
            vencimiento: string;
            licencia: string;
            clase: string;
            documentoLicencia?: "licencia_extra_1" | "licencia_extra_2" | "licencia_extra_3" | undefined;
        }[]>;
        kilometrajeSalida: z.ZodNullable<z.ZodNumber>;
        combustibleSalida: z.ZodString;
        montoGarantia: z.ZodNullable<z.ZodNumber>;
        garantiaTarifaId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        garantiaCategoriaId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        garantiaNombre: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        tarifaMensual: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
        ultimosCuatro: z.ZodString;
        titularTarjeta: z.ZodOptional<z.ZodString>;
        marcaTarjeta: z.ZodOptional<z.ZodString>;
        bancoTarjeta: z.ZodOptional<z.ZodString>;
        autorizacion: z.ZodEffects<z.ZodString, string, string>;
        notas: z.ZodString;
        condiciones: z.ZodString;
        documentosCliente: z.ZodOptional<z.ZodEffects<z.ZodArray<z.ZodNumber, "many">, number[], number[]>>;
    }, "strict", z.ZodTypeAny, {
        nombre: string;
        email: string;
        rut: string;
        telefono: string;
        notas: string;
        kilometrajeSalida: number | null;
        domicilio: string;
        conductor: {
            nombre: string;
            vencimiento: string;
            licencia: string;
            clase: string;
        };
        conductoresAdicionales: {
            nombre: string;
            vencimiento: string;
            licencia: string;
            clase: string;
            documentoLicencia?: "licencia_extra_1" | "licencia_extra_2" | "licencia_extra_3" | undefined;
        }[];
        combustibleSalida: string;
        montoGarantia: number | null;
        ultimosCuatro: string;
        autorizacion: string;
        condiciones: string;
        nombreDocumentoIdentidad?: string | undefined;
        garantiaTarifaId?: string | null | undefined;
        garantiaCategoriaId?: string | null | undefined;
        garantiaNombre?: string | null | undefined;
        tarifaMensual?: number | null | undefined;
        titularTarjeta?: string | undefined;
        marcaTarjeta?: string | undefined;
        bancoTarjeta?: string | undefined;
        documentosCliente?: number[] | undefined;
    }, {
        nombre: string;
        email: string;
        rut: string;
        telefono: string;
        notas: string;
        kilometrajeSalida: number | null;
        domicilio: string;
        conductor: {
            nombre: string;
            vencimiento: string;
            licencia: string;
            clase: string;
        };
        conductoresAdicionales: {
            nombre: string;
            vencimiento: string;
            licencia: string;
            clase: string;
            documentoLicencia?: "licencia_extra_1" | "licencia_extra_2" | "licencia_extra_3" | undefined;
        }[];
        combustibleSalida: string;
        montoGarantia: number | null;
        ultimosCuatro: string;
        autorizacion: string;
        condiciones: string;
        nombreDocumentoIdentidad?: string | undefined;
        garantiaTarifaId?: string | null | undefined;
        garantiaCategoriaId?: string | null | undefined;
        garantiaNombre?: string | null | undefined;
        tarifaMensual?: number | null | undefined;
        titularTarjeta?: string | undefined;
        marcaTarjeta?: string | undefined;
        bancoTarjeta?: string | undefined;
        documentosCliente?: number[] | undefined;
    }>>;
    tipo: z.ZodOptional<z.ZodEnum<["normal", "convenio"]>>;
    tarifaMensual: z.ZodOptional<z.ZodNumber>;
    agreementClientId: z.ZodOptional<z.ZodNumber>;
}, "strict", z.ZodTypeAny, {
    arriendo: {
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
    };
    tipo?: "normal" | "convenio" | undefined;
    tarifaMensual?: number | undefined;
    campos?: {
        nombre: string;
        email: string;
        rut: string;
        telefono: string;
        notas: string;
        kilometrajeSalida: number | null;
        domicilio: string;
        conductor: {
            nombre: string;
            vencimiento: string;
            licencia: string;
            clase: string;
        };
        conductoresAdicionales: {
            nombre: string;
            vencimiento: string;
            licencia: string;
            clase: string;
            documentoLicencia?: "licencia_extra_1" | "licencia_extra_2" | "licencia_extra_3" | undefined;
        }[];
        combustibleSalida: string;
        montoGarantia: number | null;
        ultimosCuatro: string;
        autorizacion: string;
        condiciones: string;
        nombreDocumentoIdentidad?: string | undefined;
        garantiaTarifaId?: string | null | undefined;
        garantiaCategoriaId?: string | null | undefined;
        garantiaNombre?: string | null | undefined;
        tarifaMensual?: number | null | undefined;
        titularTarjeta?: string | undefined;
        marcaTarjeta?: string | undefined;
        bancoTarjeta?: string | undefined;
        documentosCliente?: number[] | undefined;
    } | undefined;
    agreementClientId?: number | undefined;
}, {
    arriendo: {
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
    };
    tipo?: "normal" | "convenio" | undefined;
    tarifaMensual?: number | undefined;
    campos?: {
        nombre: string;
        email: string;
        rut: string;
        telefono: string;
        notas: string;
        kilometrajeSalida: number | null;
        domicilio: string;
        conductor: {
            nombre: string;
            vencimiento: string;
            licencia: string;
            clase: string;
        };
        conductoresAdicionales: {
            nombre: string;
            vencimiento: string;
            licencia: string;
            clase: string;
            documentoLicencia?: "licencia_extra_1" | "licencia_extra_2" | "licencia_extra_3" | undefined;
        }[];
        combustibleSalida: string;
        montoGarantia: number | null;
        ultimosCuatro: string;
        autorizacion: string;
        condiciones: string;
        nombreDocumentoIdentidad?: string | undefined;
        garantiaTarifaId?: string | null | undefined;
        garantiaCategoriaId?: string | null | undefined;
        garantiaNombre?: string | null | undefined;
        tarifaMensual?: number | null | undefined;
        titularTarjeta?: string | undefined;
        marcaTarjeta?: string | undefined;
        bancoTarjeta?: string | undefined;
        documentosCliente?: number[] | undefined;
    } | undefined;
    agreementClientId?: number | undefined;
}>;
export type CreateDirectRentalContract = z.infer<typeof createDirectRentalContractSchema>;
export declare const RENTAL_DOCUMENT_TYPES: readonly ["ci_frente", "ci_reverso", "licencia_frente", "licencia_reverso", "contrato_firmado", "manual", "siniestro", "advertencias", "tarjeta_credito", "garantia_voucher", "pasaporte", "licencia_extra_1", "licencia_extra_2", "licencia_extra_3"];
export type RentalDocumentType = (typeof RENTAL_DOCUMENT_TYPES)[number];
export declare const RENTAL_DOCUMENT_LABELS: Record<RentalDocumentType, string>;
export declare const isPrivateRentalDocument: (type: RentalDocumentType) => boolean;
export type RentalContractFields = z.infer<typeof rentalContractFieldsSchema>;
export type RentalContractWrite = z.infer<typeof rentalContractWriteSchema>;
export interface RentalDocumentInfo {
    tipo: RentalDocumentType;
    mimeType: string;
    sizeBytes: number;
    revision: number;
    updatedAt: string;
}
export interface RentalGuaranteeVoucherVerification {
    estado: 'pendiente' | 'coincide' | 'diferente' | 'ilegible';
    montoLeido: number | null;
    revisionDocumento: number | null;
}
export interface RentalContractDetail {
    reserva: RentalReservation;
    campos: RentalContractFields;
    revision: number;
    updatedAt: string | null;
    documentos: RentalDocumentInfo[];
    maxFileSizeMb: number;
    estado?: RentalContractState;
    tipo?: 'normal' | 'convenio';
    convenioAprobado?: boolean;
    garantia?: {
        estado: 'pendiente' | 'retenida' | 'liberada';
        retenidaAt: string | null;
        liberadaAt: string | null;
        monto: number;
        referenciaLiberacion?: string | null;
        voucher?: RentalGuaranteeVoucherVerification;
    };
    firma?: RentalSignatureInfo | null;
    signedSnapshot?: RentalContractSignedSnapshot | null;
    balance?: RentalContractBalance;
}
export interface RentalContractSignedSnapshot {
    reserva: RentalReservation;
    campos: RentalContractFields;
}
export interface RentalContractPayment {
    id: number;
    monto: number;
    metodo: 'efectivo' | 'transferencia' | 'tarjeta';
    referencia: string;
    createdAt: string;
}
export interface RentalContractCharge {
    id: number;
    nombre: string;
    monto: number;
    createdAt?: string;
}
export interface RentalContractBalance {
    total: number;
    pagado: number;
    saldo: number;
    depositoAplicado: number;
    pagos: RentalContractPayment[];
    cargos: RentalContractCharge[];
    aFavor?: number;
}
export declare const rentalContractPaymentSchema: z.ZodObject<{
    requestId: z.ZodString;
    monto: z.ZodNumber;
    metodo: z.ZodEnum<["efectivo", "transferencia", "tarjeta"]>;
    referencia: z.ZodString;
    notas: z.ZodString;
}, "strict", z.ZodTypeAny, {
    notas: string;
    referencia: string;
    monto: number;
    metodo: "transferencia" | "efectivo" | "tarjeta";
    requestId: string;
}, {
    notas: string;
    referencia: string;
    monto: number;
    metodo: "transferencia" | "efectivo" | "tarjeta";
    requestId: string;
}>;
export type RentalContractPaymentInput = z.infer<typeof rentalContractPaymentSchema>;
export declare const rentalContractChargeSchema: z.ZodObject<{
    requestId: z.ZodString;
    nombre: z.ZodString;
    monto: z.ZodNumber;
}, "strict", z.ZodTypeAny, {
    nombre: string;
    monto: number;
    requestId: string;
}, {
    nombre: string;
    monto: number;
    requestId: string;
}>;
export type RentalContractChargeInput = z.infer<typeof rentalContractChargeSchema>;
export declare const rentalContractExtensionSchema: z.ZodObject<{
    requestId: z.ZodString;
    devolucionAt: z.ZodString;
    motivo: z.ZodString;
}, "strict", z.ZodTypeAny, {
    motivo: string;
    requestId: string;
    devolucionAt: string;
}, {
    motivo: string;
    requestId: string;
    devolucionAt: string;
}>;
export type RentalContractExtensionInput = z.infer<typeof rentalContractExtensionSchema>;
export declare const rentalContractDirectoryQuerySchema: z.ZodObject<{
    fechaDesde: z.ZodOptional<z.ZodString>;
    fechaHasta: z.ZodOptional<z.ZodString>;
    categoriaRentacar: z.ZodOptional<z.ZodString>;
    q: z.ZodOptional<z.ZodString>;
    page: z.ZodDefault<z.ZodNumber>;
}, "strict", z.ZodTypeAny, {
    page: number;
    categoriaRentacar?: string | undefined;
    fechaDesde?: string | undefined;
    fechaHasta?: string | undefined;
    q?: string | undefined;
}, {
    page?: number | undefined;
    categoriaRentacar?: string | undefined;
    fechaDesde?: string | undefined;
    fechaHasta?: string | undefined;
    q?: string | undefined;
}>;
export type RentalContractDirectoryQuery = z.infer<typeof rentalContractDirectoryQuerySchema>;
