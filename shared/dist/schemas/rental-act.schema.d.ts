import { z } from 'zod';
export declare const RENTAL_ACT_STAGES: readonly ["entrega", "devolucion"];
export declare const RENTAL_ACT_INVENTORY: readonly ["botiquin", "chaleco_reflectante", "extintor", "triangulo", "control_remoto", "manual", "radio", "usb", "rueda_repuesto", "llave_ruedas", "gata", "herramientas", "perno_seguridad", "enganche", "antena", "tapa_combustible", "tapas_ruedas", "limpiaparabrisas", "soat"];
export declare const RENTAL_ACT_INVENTORY_LABELS: Record<(typeof RENTAL_ACT_INVENTORY)[number], string>;
export type RentalActStage = typeof RENTAL_ACT_STAGES[number];
export declare const RENTAL_ACT_EXTRA_STATES: readonly ["entregado", "devuelto", "faltante", "observado"];
export declare const RENTAL_ACT_EXTRA_STATE_LABELS: {
    readonly entregado: "Entregado";
    readonly devuelto: "Devuelto";
    readonly faltante: "Faltante";
    readonly observado: "Con observaciones";
};
export declare const rentalActExtraSchema: z.ZodObject<{
    id: z.ZodString;
    nombre: z.ZodString;
    cantidad: z.ZodNumber;
    estado: z.ZodEnum<["entregado", "devuelto", "faltante", "observado"]>;
    notas: z.ZodString;
}, "strict", z.ZodTypeAny, {
    cantidad: number;
    id: string;
    nombre: string;
    notas: string;
    estado: "entregado" | "devuelto" | "faltante" | "observado";
}, {
    cantidad: number;
    id: string;
    nombre: string;
    notas: string;
    estado: "entregado" | "devuelto" | "faltante" | "observado";
}>;
export declare const rentalActFieldsSchema: z.ZodObject<{
    fecha: z.ZodNullable<z.ZodString>;
    kilometraje: z.ZodNullable<z.ZodNumber>;
    combustible: z.ZodString;
    estadoGeneral: z.ZodString;
    observaciones: z.ZodString;
    entregadoPor: z.ZodString;
    recibidoPor: z.ZodString;
    responsableId: z.ZodOptional<z.ZodNumber>;
    inventario: z.ZodOptional<z.ZodEffects<z.ZodArray<z.ZodEnum<["botiquin", "chaleco_reflectante", "extintor", "triangulo", "control_remoto", "manual", "radio", "usb", "rueda_repuesto", "llave_ruedas", "gata", "herramientas", "perno_seguridad", "enganche", "antena", "tapa_combustible", "tapas_ruedas", "limpiaparabrisas", "soat"]>, "many">, ("botiquin" | "chaleco_reflectante" | "extintor" | "triangulo" | "control_remoto" | "manual" | "radio" | "usb" | "rueda_repuesto" | "llave_ruedas" | "gata" | "herramientas" | "perno_seguridad" | "enganche" | "antena" | "tapa_combustible" | "tapas_ruedas" | "limpiaparabrisas" | "soat")[], ("botiquin" | "chaleco_reflectante" | "extintor" | "triangulo" | "control_remoto" | "manual" | "radio" | "usb" | "rueda_repuesto" | "llave_ruedas" | "gata" | "herramientas" | "perno_seguridad" | "enganche" | "antena" | "tapa_combustible" | "tapas_ruedas" | "limpiaparabrisas" | "soat")[]>>;
    extras: z.ZodEffects<z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        nombre: z.ZodString;
        cantidad: z.ZodNumber;
        estado: z.ZodEnum<["entregado", "devuelto", "faltante", "observado"]>;
        notas: z.ZodString;
    }, "strict", z.ZodTypeAny, {
        cantidad: number;
        id: string;
        nombre: string;
        notas: string;
        estado: "entregado" | "devuelto" | "faltante" | "observado";
    }, {
        cantidad: number;
        id: string;
        nombre: string;
        notas: string;
        estado: "entregado" | "devuelto" | "faltante" | "observado";
    }>, "many">, {
        cantidad: number;
        id: string;
        nombre: string;
        notas: string;
        estado: "entregado" | "devuelto" | "faltante" | "observado";
    }[], {
        cantidad: number;
        id: string;
        nombre: string;
        notas: string;
        estado: "entregado" | "devuelto" | "faltante" | "observado";
    }[]>;
}, "strict", z.ZodTypeAny, {
    kilometraje: number | null;
    combustible: string;
    observaciones: string;
    fecha: string | null;
    extras: {
        cantidad: number;
        id: string;
        nombre: string;
        notas: string;
        estado: "entregado" | "devuelto" | "faltante" | "observado";
    }[];
    estadoGeneral: string;
    entregadoPor: string;
    recibidoPor: string;
    inventario?: ("botiquin" | "chaleco_reflectante" | "extintor" | "triangulo" | "control_remoto" | "manual" | "radio" | "usb" | "rueda_repuesto" | "llave_ruedas" | "gata" | "herramientas" | "perno_seguridad" | "enganche" | "antena" | "tapa_combustible" | "tapas_ruedas" | "limpiaparabrisas" | "soat")[] | undefined;
    responsableId?: number | undefined;
}, {
    kilometraje: number | null;
    combustible: string;
    observaciones: string;
    fecha: string | null;
    extras: {
        cantidad: number;
        id: string;
        nombre: string;
        notas: string;
        estado: "entregado" | "devuelto" | "faltante" | "observado";
    }[];
    estadoGeneral: string;
    entregadoPor: string;
    recibidoPor: string;
    inventario?: ("botiquin" | "chaleco_reflectante" | "extintor" | "triangulo" | "control_remoto" | "manual" | "radio" | "usb" | "rueda_repuesto" | "llave_ruedas" | "gata" | "herramientas" | "perno_seguridad" | "enganche" | "antena" | "tapa_combustible" | "tapas_ruedas" | "limpiaparabrisas" | "soat")[] | undefined;
    responsableId?: number | undefined;
}>;
export declare const rentalActWriteSchema: z.ZodObject<{
    revision: z.ZodNumber;
    campos: z.ZodObject<{
        fecha: z.ZodNullable<z.ZodString>;
        kilometraje: z.ZodNullable<z.ZodNumber>;
        combustible: z.ZodString;
        estadoGeneral: z.ZodString;
        observaciones: z.ZodString;
        entregadoPor: z.ZodString;
        recibidoPor: z.ZodString;
        responsableId: z.ZodOptional<z.ZodNumber>;
        inventario: z.ZodOptional<z.ZodEffects<z.ZodArray<z.ZodEnum<["botiquin", "chaleco_reflectante", "extintor", "triangulo", "control_remoto", "manual", "radio", "usb", "rueda_repuesto", "llave_ruedas", "gata", "herramientas", "perno_seguridad", "enganche", "antena", "tapa_combustible", "tapas_ruedas", "limpiaparabrisas", "soat"]>, "many">, ("botiquin" | "chaleco_reflectante" | "extintor" | "triangulo" | "control_remoto" | "manual" | "radio" | "usb" | "rueda_repuesto" | "llave_ruedas" | "gata" | "herramientas" | "perno_seguridad" | "enganche" | "antena" | "tapa_combustible" | "tapas_ruedas" | "limpiaparabrisas" | "soat")[], ("botiquin" | "chaleco_reflectante" | "extintor" | "triangulo" | "control_remoto" | "manual" | "radio" | "usb" | "rueda_repuesto" | "llave_ruedas" | "gata" | "herramientas" | "perno_seguridad" | "enganche" | "antena" | "tapa_combustible" | "tapas_ruedas" | "limpiaparabrisas" | "soat")[]>>;
        extras: z.ZodEffects<z.ZodArray<z.ZodObject<{
            id: z.ZodString;
            nombre: z.ZodString;
            cantidad: z.ZodNumber;
            estado: z.ZodEnum<["entregado", "devuelto", "faltante", "observado"]>;
            notas: z.ZodString;
        }, "strict", z.ZodTypeAny, {
            cantidad: number;
            id: string;
            nombre: string;
            notas: string;
            estado: "entregado" | "devuelto" | "faltante" | "observado";
        }, {
            cantidad: number;
            id: string;
            nombre: string;
            notas: string;
            estado: "entregado" | "devuelto" | "faltante" | "observado";
        }>, "many">, {
            cantidad: number;
            id: string;
            nombre: string;
            notas: string;
            estado: "entregado" | "devuelto" | "faltante" | "observado";
        }[], {
            cantidad: number;
            id: string;
            nombre: string;
            notas: string;
            estado: "entregado" | "devuelto" | "faltante" | "observado";
        }[]>;
    }, "strict", z.ZodTypeAny, {
        kilometraje: number | null;
        combustible: string;
        observaciones: string;
        fecha: string | null;
        extras: {
            cantidad: number;
            id: string;
            nombre: string;
            notas: string;
            estado: "entregado" | "devuelto" | "faltante" | "observado";
        }[];
        estadoGeneral: string;
        entregadoPor: string;
        recibidoPor: string;
        inventario?: ("botiquin" | "chaleco_reflectante" | "extintor" | "triangulo" | "control_remoto" | "manual" | "radio" | "usb" | "rueda_repuesto" | "llave_ruedas" | "gata" | "herramientas" | "perno_seguridad" | "enganche" | "antena" | "tapa_combustible" | "tapas_ruedas" | "limpiaparabrisas" | "soat")[] | undefined;
        responsableId?: number | undefined;
    }, {
        kilometraje: number | null;
        combustible: string;
        observaciones: string;
        fecha: string | null;
        extras: {
            cantidad: number;
            id: string;
            nombre: string;
            notas: string;
            estado: "entregado" | "devuelto" | "faltante" | "observado";
        }[];
        estadoGeneral: string;
        entregadoPor: string;
        recibidoPor: string;
        inventario?: ("botiquin" | "chaleco_reflectante" | "extintor" | "triangulo" | "control_remoto" | "manual" | "radio" | "usb" | "rueda_repuesto" | "llave_ruedas" | "gata" | "herramientas" | "perno_seguridad" | "enganche" | "antena" | "tapa_combustible" | "tapas_ruedas" | "limpiaparabrisas" | "soat")[] | undefined;
        responsableId?: number | undefined;
    }>;
    expectedPhotoSlots: z.ZodEffects<z.ZodArray<z.ZodNumber, "many">, number[], number[]>;
}, "strict", z.ZodTypeAny, {
    revision: number;
    campos: {
        kilometraje: number | null;
        combustible: string;
        observaciones: string;
        fecha: string | null;
        extras: {
            cantidad: number;
            id: string;
            nombre: string;
            notas: string;
            estado: "entregado" | "devuelto" | "faltante" | "observado";
        }[];
        estadoGeneral: string;
        entregadoPor: string;
        recibidoPor: string;
        inventario?: ("botiquin" | "chaleco_reflectante" | "extintor" | "triangulo" | "control_remoto" | "manual" | "radio" | "usb" | "rueda_repuesto" | "llave_ruedas" | "gata" | "herramientas" | "perno_seguridad" | "enganche" | "antena" | "tapa_combustible" | "tapas_ruedas" | "limpiaparabrisas" | "soat")[] | undefined;
        responsableId?: number | undefined;
    };
    expectedPhotoSlots: number[];
}, {
    revision: number;
    campos: {
        kilometraje: number | null;
        combustible: string;
        observaciones: string;
        fecha: string | null;
        extras: {
            cantidad: number;
            id: string;
            nombre: string;
            notas: string;
            estado: "entregado" | "devuelto" | "faltante" | "observado";
        }[];
        estadoGeneral: string;
        entregadoPor: string;
        recibidoPor: string;
        inventario?: ("botiquin" | "chaleco_reflectante" | "extintor" | "triangulo" | "control_remoto" | "manual" | "radio" | "usb" | "rueda_repuesto" | "llave_ruedas" | "gata" | "herramientas" | "perno_seguridad" | "enganche" | "antena" | "tapa_combustible" | "tapas_ruedas" | "limpiaparabrisas" | "soat")[] | undefined;
        responsableId?: number | undefined;
    };
    expectedPhotoSlots: number[];
}>;
export declare const rentalActConfirmSchema: z.ZodObject<{
    revision: z.ZodNumber;
}, "strict", z.ZodTypeAny, {
    revision: number;
}, {
    revision: number;
}>;
export declare const rentalActSignatureSchema: z.ZodObject<{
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
export type RentalActSignatureInput = z.infer<typeof rentalActSignatureSchema>;
export type RentalActExtra = z.infer<typeof rentalActExtraSchema>;
export type RentalActFields = z.infer<typeof rentalActFieldsSchema>;
export type RentalActWrite = z.infer<typeof rentalActWriteSchema>;
export interface RentalActPhoto {
    slot: number;
    revision: number;
    mimeType: string;
    sizeBytes: number;
    url: string;
}
export interface RentalActSnapshot {
    codigo: string;
    patente: string;
    vehiculo: string;
    cliente: string;
    rut: string;
    email: string;
    telefono: string;
    retiroAt: string;
    devolucionAt: string;
    precioDiario: number;
    total: number;
    recargo: number;
    totalFinal: number;
    uf?: import('../utils/rental-duration.js').RentalUfSnapshot;
}
export interface RentalActDetail {
    reservationId: number;
    stage: RentalActStage;
    revision: number;
    estado: 'pendiente' | 'confirmada';
    campos: RentalActFields;
    expectedPhotoSlots: number[];
    fotos: RentalActPhoto[];
    snapshot: RentalActSnapshot | null;
    confirmedAt: string | null;
    confirmedBy: number | null;
    firma?: {
        signedAt: string;
        nombre: string;
        sha256: string;
        url?: string;
    };
    maxPhotos: number;
    maxFileSizeMb: number;
}
