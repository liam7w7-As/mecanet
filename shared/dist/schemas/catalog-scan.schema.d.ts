import { z } from 'zod';
/**
 * Resultado de leer una foto de etiqueta o recibo. No crea nada por sí solo:
 * la UI lo muestra editable y solo después se envía el alta masiva.
 */
export declare const catalogScanItemSchema: z.ZodObject<{
    nombre: z.ZodString;
    codigo: z.ZodNullable<z.ZodString>;
    descripcion: z.ZodNullable<z.ZodString>;
    precio: z.ZodNullable<z.ZodNumber>;
    cantidad: z.ZodNullable<z.ZodNumber>;
    aPedido: z.ZodBoolean;
    subcategoria: z.ZodNullable<z.ZodEnum<["actualizaciones", "insumos", "accesorios", "aros"]>>;
    unidadMedida: z.ZodEnum<["unidad", "litro", "mililitro", "kilogramo", "juego", "servicio"]>;
}, "strip", z.ZodTypeAny, {
    cantidad: number | null;
    nombre: string;
    codigo: string | null;
    subcategoria: "actualizaciones" | "insumos" | "accesorios" | "aros" | null;
    descripcion: string | null;
    unidadMedida: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio";
    precio: number | null;
    aPedido: boolean;
}, {
    cantidad: number | null;
    nombre: string;
    codigo: string | null;
    subcategoria: "actualizaciones" | "insumos" | "accesorios" | "aros" | null;
    descripcion: string | null;
    unidadMedida: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio";
    precio: number | null;
    aPedido: boolean;
}>;
export declare const catalogScanResultSchema: z.ZodObject<{
    documento: z.ZodEnum<["etiqueta", "recibo", "desconocido"]>;
    proveedorNombre: z.ZodNullable<z.ZodString>;
    items: z.ZodArray<z.ZodObject<{
        nombre: z.ZodString;
        codigo: z.ZodNullable<z.ZodString>;
        descripcion: z.ZodNullable<z.ZodString>;
        precio: z.ZodNullable<z.ZodNumber>;
        cantidad: z.ZodNullable<z.ZodNumber>;
        aPedido: z.ZodBoolean;
        subcategoria: z.ZodNullable<z.ZodEnum<["actualizaciones", "insumos", "accesorios", "aros"]>>;
        unidadMedida: z.ZodEnum<["unidad", "litro", "mililitro", "kilogramo", "juego", "servicio"]>;
    }, "strip", z.ZodTypeAny, {
        cantidad: number | null;
        nombre: string;
        codigo: string | null;
        subcategoria: "actualizaciones" | "insumos" | "accesorios" | "aros" | null;
        descripcion: string | null;
        unidadMedida: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio";
        precio: number | null;
        aPedido: boolean;
    }, {
        cantidad: number | null;
        nombre: string;
        codigo: string | null;
        subcategoria: "actualizaciones" | "insumos" | "accesorios" | "aros" | null;
        descripcion: string | null;
        unidadMedida: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio";
        precio: number | null;
        aPedido: boolean;
    }>, "many">;
    advertencias: z.ZodArray<z.ZodString, "many">;
}, "strip", z.ZodTypeAny, {
    items: {
        cantidad: number | null;
        nombre: string;
        codigo: string | null;
        subcategoria: "actualizaciones" | "insumos" | "accesorios" | "aros" | null;
        descripcion: string | null;
        unidadMedida: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio";
        precio: number | null;
        aPedido: boolean;
    }[];
    documento: "recibo" | "etiqueta" | "desconocido";
    proveedorNombre: string | null;
    advertencias: string[];
}, {
    items: {
        cantidad: number | null;
        nombre: string;
        codigo: string | null;
        subcategoria: "actualizaciones" | "insumos" | "accesorios" | "aros" | null;
        descripcion: string | null;
        unidadMedida: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio";
        precio: number | null;
        aPedido: boolean;
    }[];
    documento: "recibo" | "etiqueta" | "desconocido";
    proveedorNombre: string | null;
    advertencias: string[];
}>;
export declare const createCatalogItemsBulkSchema: z.ZodObject<{
    /** Destino del stock inicial. Si falta se usa el almacén por defecto. */
    warehouseId: z.ZodOptional<z.ZodNumber>;
    items: z.ZodArray<z.ZodObject<{
        nombre: z.ZodString;
        codigo: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        descripcion: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        precio: z.ZodDefault<z.ZodNumber>;
        cantidad: z.ZodDefault<z.ZodNumber>;
        aPedido: z.ZodDefault<z.ZodBoolean>;
        subcategoria: z.ZodOptional<z.ZodNullable<z.ZodEnum<["actualizaciones", "insumos", "accesorios", "aros"]>>>;
        unidadMedida: z.ZodDefault<z.ZodEnum<["unidad", "litro", "mililitro", "kilogramo", "juego", "servicio"]>>;
    }, "strict", z.ZodTypeAny, {
        cantidad: number;
        nombre: string;
        unidadMedida: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio";
        precio: number;
        aPedido: boolean;
        codigo?: string | null | undefined;
        subcategoria?: "actualizaciones" | "insumos" | "accesorios" | "aros" | null | undefined;
        descripcion?: string | null | undefined;
    }, {
        nombre: string;
        cantidad?: number | undefined;
        codigo?: string | null | undefined;
        subcategoria?: "actualizaciones" | "insumos" | "accesorios" | "aros" | null | undefined;
        descripcion?: string | null | undefined;
        unidadMedida?: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio" | undefined;
        precio?: number | undefined;
        aPedido?: boolean | undefined;
    }>, "many">;
}, "strict", z.ZodTypeAny, {
    items: {
        cantidad: number;
        nombre: string;
        unidadMedida: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio";
        precio: number;
        aPedido: boolean;
        codigo?: string | null | undefined;
        subcategoria?: "actualizaciones" | "insumos" | "accesorios" | "aros" | null | undefined;
        descripcion?: string | null | undefined;
    }[];
    warehouseId?: number | undefined;
}, {
    items: {
        nombre: string;
        cantidad?: number | undefined;
        codigo?: string | null | undefined;
        subcategoria?: "actualizaciones" | "insumos" | "accesorios" | "aros" | null | undefined;
        descripcion?: string | null | undefined;
        unidadMedida?: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio" | undefined;
        precio?: number | undefined;
        aPedido?: boolean | undefined;
    }[];
    warehouseId?: number | undefined;
}>;
export type CatalogScanItem = z.infer<typeof catalogScanItemSchema>;
export type CatalogScanResult = z.infer<typeof catalogScanResultSchema>;
export type CreateCatalogItemsBulkInput = z.infer<typeof createCatalogItemsBulkSchema>;
