import { z } from 'zod';
import type { RentalReservation } from './rental.schema.js';
export declare const rentalContractFieldsSchema: z.ZodObject<{
    nombre: z.ZodString;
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
    conductoresAdicionales: z.ZodArray<z.ZodObject<{
        licencia: z.ZodString;
        clase: z.ZodString;
        vencimiento: z.ZodUnion<[z.ZodString, z.ZodLiteral<"">]>;
    } & {
        nombre: z.ZodString;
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
    }>, "many">;
    kilometrajeSalida: z.ZodNullable<z.ZodNumber>;
    combustibleSalida: z.ZodString;
    montoGarantia: z.ZodNullable<z.ZodNumber>;
    ultimosCuatro: z.ZodString;
    autorizacion: z.ZodEffects<z.ZodString, string, string>;
    notas: z.ZodString;
    condiciones: z.ZodString;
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
    }[];
    combustibleSalida: string;
    montoGarantia: number | null;
    ultimosCuatro: string;
    autorizacion: string;
    condiciones: string;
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
    }[];
    combustibleSalida: string;
    montoGarantia: number | null;
    ultimosCuatro: string;
    autorizacion: string;
    condiciones: string;
}>;
export declare const rentalContractWriteSchema: z.ZodObject<{
    revision: z.ZodNumber;
    campos: z.ZodObject<{
        nombre: z.ZodString;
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
        conductoresAdicionales: z.ZodArray<z.ZodObject<{
            licencia: z.ZodString;
            clase: z.ZodString;
            vencimiento: z.ZodUnion<[z.ZodString, z.ZodLiteral<"">]>;
        } & {
            nombre: z.ZodString;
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
        }>, "many">;
        kilometrajeSalida: z.ZodNullable<z.ZodNumber>;
        combustibleSalida: z.ZodString;
        montoGarantia: z.ZodNullable<z.ZodNumber>;
        ultimosCuatro: z.ZodString;
        autorizacion: z.ZodEffects<z.ZodString, string, string>;
        notas: z.ZodString;
        condiciones: z.ZodString;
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
        }[];
        combustibleSalida: string;
        montoGarantia: number | null;
        ultimosCuatro: string;
        autorizacion: string;
        condiciones: string;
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
        }[];
        combustibleSalida: string;
        montoGarantia: number | null;
        ultimosCuatro: string;
        autorizacion: string;
        condiciones: string;
    }>;
}, "strip", z.ZodTypeAny, {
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
        }[];
        combustibleSalida: string;
        montoGarantia: number | null;
        ultimosCuatro: string;
        autorizacion: string;
        condiciones: string;
    };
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
        }[];
        combustibleSalida: string;
        montoGarantia: number | null;
        ultimosCuatro: string;
        autorizacion: string;
        condiciones: string;
    };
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
        cargos: z.ZodEffects<z.ZodArray<z.ZodEnum<["seguro", "extra", "entrega", "devolucion"]>, "many">, ("entrega" | "devolucion" | "seguro" | "extra")[], ("entrega" | "devolucion" | "seguro" | "extra")[]>;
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
        extras?: {
            cantidad: number;
            conceptoId: string;
        }[] | undefined;
        tariffRevision?: string | undefined;
        lugarRetiroId?: string | null | undefined;
        lugarDevolucionId?: string | null | undefined;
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
        extras?: {
            cantidad: number;
            conceptoId: string;
        }[] | undefined;
        tariffRevision?: string | undefined;
        lugarRetiroId?: string | null | undefined;
        lugarDevolucionId?: string | null | undefined;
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
        extras?: {
            cantidad: number;
            conceptoId: string;
        }[] | undefined;
        tariffRevision?: string | undefined;
        lugarRetiroId?: string | null | undefined;
        lugarDevolucionId?: string | null | undefined;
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
        extras?: {
            cantidad: number;
            conceptoId: string;
        }[] | undefined;
        tariffRevision?: string | undefined;
        lugarRetiroId?: string | null | undefined;
        lugarDevolucionId?: string | null | undefined;
    }>;
    campos: z.ZodOptional<z.ZodObject<{
        nombre: z.ZodString;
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
        conductoresAdicionales: z.ZodArray<z.ZodObject<{
            licencia: z.ZodString;
            clase: z.ZodString;
            vencimiento: z.ZodUnion<[z.ZodString, z.ZodLiteral<"">]>;
        } & {
            nombre: z.ZodString;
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
        }>, "many">;
        kilometrajeSalida: z.ZodNullable<z.ZodNumber>;
        combustibleSalida: z.ZodString;
        montoGarantia: z.ZodNullable<z.ZodNumber>;
        ultimosCuatro: z.ZodString;
        autorizacion: z.ZodEffects<z.ZodString, string, string>;
        notas: z.ZodString;
        condiciones: z.ZodString;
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
        }[];
        combustibleSalida: string;
        montoGarantia: number | null;
        ultimosCuatro: string;
        autorizacion: string;
        condiciones: string;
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
        }[];
        combustibleSalida: string;
        montoGarantia: number | null;
        ultimosCuatro: string;
        autorizacion: string;
        condiciones: string;
    }>>;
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
        extras?: {
            cantidad: number;
            conceptoId: string;
        }[] | undefined;
        tariffRevision?: string | undefined;
        lugarRetiroId?: string | null | undefined;
        lugarDevolucionId?: string | null | undefined;
    };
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
        }[];
        combustibleSalida: string;
        montoGarantia: number | null;
        ultimosCuatro: string;
        autorizacion: string;
        condiciones: string;
    } | undefined;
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
        extras?: {
            cantidad: number;
            conceptoId: string;
        }[] | undefined;
        tariffRevision?: string | undefined;
        lugarRetiroId?: string | null | undefined;
        lugarDevolucionId?: string | null | undefined;
    };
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
        }[];
        combustibleSalida: string;
        montoGarantia: number | null;
        ultimosCuatro: string;
        autorizacion: string;
        condiciones: string;
    } | undefined;
}>;
export type CreateDirectRentalContract = z.infer<typeof createDirectRentalContractSchema>;
export declare const RENTAL_DOCUMENT_TYPES: readonly ["ci_frente", "ci_reverso", "licencia_frente", "licencia_reverso", "contrato_firmado", "manual", "siniestro", "advertencias"];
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
export interface RentalContractDetail {
    reserva: RentalReservation;
    campos: RentalContractFields;
    revision: number;
    updatedAt: string | null;
    documentos: RentalDocumentInfo[];
    maxFileSizeMb: number;
}
