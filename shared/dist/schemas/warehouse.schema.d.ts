import { z } from 'zod';
export declare const createWarehouseSchema: z.ZodObject<{
    codigo: z.ZodString;
    nombre: z.ZodString;
    direccion: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodString, string | null, string>>>;
    activo: z.ZodDefault<z.ZodOptional<z.ZodBoolean>>;
    bodegueroUserId: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
}, "strip", z.ZodTypeAny, {
    nombre: string;
    activo: boolean;
    codigo: string;
    direccion?: string | null | undefined;
    bodegueroUserId?: number | null | undefined;
}, {
    nombre: string;
    codigo: string;
    activo?: boolean | undefined;
    direccion?: string | null | undefined;
    bodegueroUserId?: number | null | undefined;
}>;
export declare const updateWarehouseSchema: z.ZodEffects<z.ZodObject<{
    nombre: z.ZodOptional<z.ZodString>;
    direccion: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodString, string | null, string>>>;
    activo: z.ZodOptional<z.ZodBoolean>;
    bodegueroUserId: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
}, "strip", z.ZodTypeAny, {
    nombre?: string | undefined;
    activo?: boolean | undefined;
    direccion?: string | null | undefined;
    bodegueroUserId?: number | null | undefined;
}, {
    nombre?: string | undefined;
    activo?: boolean | undefined;
    direccion?: string | null | undefined;
    bodegueroUserId?: number | null | undefined;
}>, {
    nombre?: string | undefined;
    activo?: boolean | undefined;
    direccion?: string | null | undefined;
    bodegueroUserId?: number | null | undefined;
}, {
    nombre?: string | undefined;
    activo?: boolean | undefined;
    direccion?: string | null | undefined;
    bodegueroUserId?: number | null | undefined;
}>;
export declare const warehouseQuerySchema: z.ZodObject<{
    page: z.ZodDefault<z.ZodNumber>;
    pageSize: z.ZodDefault<z.ZodNumber>;
} & {
    search: z.ZodOptional<z.ZodString>;
    soloActivos: z.ZodOptional<z.ZodEffects<z.ZodEnum<["true", "false"]>, boolean, "true" | "false">>;
}, "strip", z.ZodTypeAny, {
    page: number;
    pageSize: number;
    search?: string | undefined;
    soloActivos?: boolean | undefined;
}, {
    page?: number | undefined;
    pageSize?: number | undefined;
    search?: string | undefined;
    soloActivos?: "true" | "false" | undefined;
}>;
export declare const createStockMovementSchema: z.ZodEffects<z.ZodObject<{
    catalogItemId: z.ZodNumber;
    warehouseId: z.ZodNumber;
    tipo: z.ZodEnum<["ingreso", "salida", "ajuste"]>;
    cantidad: z.ZodNumber;
    motivo: z.ZodString;
}, "strip", z.ZodTypeAny, {
    cantidad: number;
    tipo: "ajuste" | "ingreso" | "salida";
    warehouseId: number;
    motivo: string;
    catalogItemId: number;
}, {
    cantidad: number;
    tipo: "ajuste" | "ingreso" | "salida";
    warehouseId: number;
    motivo: string;
    catalogItemId: number;
}>, {
    cantidad: number;
    tipo: "ajuste" | "ingreso" | "salida";
    warehouseId: number;
    motivo: string;
    catalogItemId: number;
}, {
    cantidad: number;
    tipo: "ajuste" | "ingreso" | "salida";
    warehouseId: number;
    motivo: string;
    catalogItemId: number;
}>;
export declare const createStockTransferSchema: z.ZodEffects<z.ZodObject<{
    catalogItemId: z.ZodNumber;
    originWarehouseId: z.ZodNumber;
    destinationWarehouseId: z.ZodNumber;
    cantidad: z.ZodNumber;
    motivo: z.ZodString;
}, "strip", z.ZodTypeAny, {
    cantidad: number;
    motivo: string;
    catalogItemId: number;
    originWarehouseId: number;
    destinationWarehouseId: number;
}, {
    cantidad: number;
    motivo: string;
    catalogItemId: number;
    originWarehouseId: number;
    destinationWarehouseId: number;
}>, {
    cantidad: number;
    motivo: string;
    catalogItemId: number;
    originWarehouseId: number;
    destinationWarehouseId: number;
}, {
    cantidad: number;
    motivo: string;
    catalogItemId: number;
    originWarehouseId: number;
    destinationWarehouseId: number;
}>;
export declare const stockMovementQuerySchema: z.ZodObject<{
    page: z.ZodDefault<z.ZodNumber>;
    pageSize: z.ZodDefault<z.ZodNumber>;
} & {
    catalogItemId: z.ZodOptional<z.ZodNumber>;
    warehouseId: z.ZodOptional<z.ZodNumber>;
    tipo: z.ZodOptional<z.ZodEnum<["ingreso", "salida", "ajuste", "traslado_salida", "traslado_ingreso", "consumo_ot"]>>;
    fechaDesde: z.ZodOptional<z.ZodString>;
    fechaHasta: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    page: number;
    pageSize: number;
    tipo?: "ajuste" | "ingreso" | "salida" | "traslado_salida" | "traslado_ingreso" | "consumo_ot" | undefined;
    warehouseId?: number | undefined;
    catalogItemId?: number | undefined;
    fechaDesde?: string | undefined;
    fechaHasta?: string | undefined;
}, {
    tipo?: "ajuste" | "ingreso" | "salida" | "traslado_salida" | "traslado_ingreso" | "consumo_ot" | undefined;
    page?: number | undefined;
    pageSize?: number | undefined;
    warehouseId?: number | undefined;
    catalogItemId?: number | undefined;
    fechaDesde?: string | undefined;
    fechaHasta?: string | undefined;
}>;
export declare const warehouseRequestQuerySchema: z.ZodObject<{
    page: z.ZodDefault<z.ZodNumber>;
    pageSize: z.ZodDefault<z.ZodNumber>;
} & {
    estado: z.ZodDefault<z.ZodOptional<z.ZodEnum<["pendiente", "aprobada", "entregada", "rechazada", "cancelada"]>>>;
    search: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    page: number;
    pageSize: number;
    estado: "entregada" | "cancelada" | "pendiente" | "aprobada" | "rechazada";
    search?: string | undefined;
}, {
    page?: number | undefined;
    pageSize?: number | undefined;
    search?: string | undefined;
    estado?: "entregada" | "cancelada" | "pendiente" | "aprobada" | "rechazada" | undefined;
}>;
export declare const deliverWarehouseRequestSchema: z.ZodObject<{
    warehouseId: z.ZodOptional<z.ZodNumber>;
    comentario: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    warehouseId?: number | undefined;
    comentario?: string | undefined;
}, {
    warehouseId?: number | undefined;
    comentario?: string | undefined;
}>;
export type CreateWarehouseInput = z.infer<typeof createWarehouseSchema>;
export type UpdateWarehouseInput = z.infer<typeof updateWarehouseSchema>;
export type WarehouseQueryInput = z.infer<typeof warehouseQuerySchema>;
export type CreateStockMovementInput = z.infer<typeof createStockMovementSchema>;
export type CreateStockTransferInput = z.infer<typeof createStockTransferSchema>;
export type StockMovementQueryInput = z.infer<typeof stockMovementQuerySchema>;
export type WarehouseRequestQueryInput = z.infer<typeof warehouseRequestQuerySchema>;
export type DeliverWarehouseRequestInput = z.infer<typeof deliverWarehouseRequestSchema>;
