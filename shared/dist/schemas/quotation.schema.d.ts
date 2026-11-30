import { z } from 'zod';
export declare const QUOTATION_MAX_PHOTOS = 9;
export declare const QUOTATION_ORIGINS: readonly ["general", "dp"];
export type QuotationOrigin = (typeof QUOTATION_ORIGINS)[number];
export declare const quotationItemInputSchema: z.ZodEffects<z.ZodObject<{
    dpPricing: z.ZodOptional<z.ZodEffects<z.ZodObject<{
        configurationRevision: z.ZodNumber;
        bodyTypeId: z.ZodString;
        sizeId: z.ZodString;
        pieceId: z.ZodOptional<z.ZodString>;
        positionId: z.ZodOptional<z.ZodString>;
        damageLevelId: z.ZodOptional<z.ZodString>;
        scope: z.ZodDefault<z.ZodEnum<["piece", "global"]>>;
        operations: z.ZodArray<z.ZodObject<{
            descuentoTipo: z.ZodOptional<z.ZodNullable<z.ZodEnum<["porcentaje", "fijo"]>>>;
            descuentoValor: z.ZodOptional<z.ZodNumber>;
            operationId: z.ZodString;
        }, "strict", z.ZodTypeAny, {
            operationId: string;
            descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
            descuentoValor?: number | undefined;
        }, {
            operationId: string;
            descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
            descuentoValor?: number | undefined;
        }>, "many">;
    }, "strict", z.ZodTypeAny, {
        bodyTypeId: string;
        scope: "piece" | "global";
        operations: {
            operationId: string;
            descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
            descuentoValor?: number | undefined;
        }[];
        configurationRevision: number;
        sizeId: string;
        pieceId?: string | undefined;
        positionId?: string | undefined;
        damageLevelId?: string | undefined;
    }, {
        bodyTypeId: string;
        operations: {
            operationId: string;
            descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
            descuentoValor?: number | undefined;
        }[];
        configurationRevision: number;
        sizeId: string;
        pieceId?: string | undefined;
        positionId?: string | undefined;
        scope?: "piece" | "global" | undefined;
        damageLevelId?: string | undefined;
    }>, {
        bodyTypeId: string;
        scope: "piece" | "global";
        operations: {
            operationId: string;
            descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
            descuentoValor?: number | undefined;
        }[];
        configurationRevision: number;
        sizeId: string;
        pieceId?: string | undefined;
        positionId?: string | undefined;
        damageLevelId?: string | undefined;
    }, {
        bodyTypeId: string;
        operations: {
            operationId: string;
            descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
            descuentoValor?: number | undefined;
        }[];
        configurationRevision: number;
        sizeId: string;
        pieceId?: string | undefined;
        positionId?: string | undefined;
        scope?: "piece" | "global" | undefined;
        damageLevelId?: string | undefined;
    }>>;
    catalogItemId: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    tipoLinea: z.ZodDefault<z.ZodEnum<["parte", "estandar", "especifico"]>>;
    division: z.ZodOptional<z.ZodEnum<["DP", "ACC", "MEC"]>>;
    subtipo: z.ZodOptional<z.ZodEnum<["servicio_dp", "en_stock", "a_pedido", "estandar", "especifico"]>>;
    descripcion: z.ZodString;
    cantidad: z.ZodDefault<z.ZodNumber>;
    unidadMedida: z.ZodDefault<z.ZodEnum<["unidad", "litro", "mililitro", "kilogramo", "juego", "servicio"]>>;
    precioUnitario: z.ZodDefault<z.ZodNumber>;
    estadoOperativo: z.ZodDefault<z.ZodEnum<["pendiente", "en_proceso", "completado", "omitido"]>>;
    notasOperativas: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodString, string | null, string>>>;
    descuentoTipo: z.ZodOptional<z.ZodNullable<z.ZodEnum<["porcentaje", "fijo"]>>>;
    descuentoValor: z.ZodOptional<z.ZodNumber>;
    id: z.ZodOptional<z.ZodNumber>;
}, "strip", z.ZodTypeAny, {
    cantidad: number;
    precioUnitario: number;
    estadoOperativo: "pendiente" | "completado" | "omitido" | "en_proceso";
    descripcion: string;
    unidadMedida: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio";
    tipoLinea: "parte" | "estandar" | "especifico";
    division?: "DP" | "ACC" | "MEC" | undefined;
    subtipo?: "estandar" | "especifico" | "servicio_dp" | "en_stock" | "a_pedido" | undefined;
    id?: number | undefined;
    descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
    descuentoValor?: number | undefined;
    dpPricing?: {
        bodyTypeId: string;
        scope: "piece" | "global";
        operations: {
            operationId: string;
            descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
            descuentoValor?: number | undefined;
        }[];
        configurationRevision: number;
        sizeId: string;
        pieceId?: string | undefined;
        positionId?: string | undefined;
        damageLevelId?: string | undefined;
    } | undefined;
    catalogItemId?: number | null | undefined;
    notasOperativas?: string | null | undefined;
}, {
    descripcion: string;
    cantidad?: number | undefined;
    precioUnitario?: number | undefined;
    division?: "DP" | "ACC" | "MEC" | undefined;
    subtipo?: "estandar" | "especifico" | "servicio_dp" | "en_stock" | "a_pedido" | undefined;
    id?: number | undefined;
    descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
    descuentoValor?: number | undefined;
    estadoOperativo?: "pendiente" | "completado" | "omitido" | "en_proceso" | undefined;
    unidadMedida?: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio" | undefined;
    dpPricing?: {
        bodyTypeId: string;
        operations: {
            operationId: string;
            descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
            descuentoValor?: number | undefined;
        }[];
        configurationRevision: number;
        sizeId: string;
        pieceId?: string | undefined;
        positionId?: string | undefined;
        scope?: "piece" | "global" | undefined;
        damageLevelId?: string | undefined;
    } | undefined;
    catalogItemId?: number | null | undefined;
    tipoLinea?: "parte" | "estandar" | "especifico" | undefined;
    notasOperativas?: string | null | undefined;
}>, {
    cantidad: number;
    precioUnitario: number;
    estadoOperativo: "pendiente" | "completado" | "omitido" | "en_proceso";
    descripcion: string;
    unidadMedida: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio";
    tipoLinea: "parte" | "estandar" | "especifico";
    division?: "DP" | "ACC" | "MEC" | undefined;
    subtipo?: "estandar" | "especifico" | "servicio_dp" | "en_stock" | "a_pedido" | undefined;
    id?: number | undefined;
    descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
    descuentoValor?: number | undefined;
    dpPricing?: {
        bodyTypeId: string;
        scope: "piece" | "global";
        operations: {
            operationId: string;
            descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
            descuentoValor?: number | undefined;
        }[];
        configurationRevision: number;
        sizeId: string;
        pieceId?: string | undefined;
        positionId?: string | undefined;
        damageLevelId?: string | undefined;
    } | undefined;
    catalogItemId?: number | null | undefined;
    notasOperativas?: string | null | undefined;
}, {
    descripcion: string;
    cantidad?: number | undefined;
    precioUnitario?: number | undefined;
    division?: "DP" | "ACC" | "MEC" | undefined;
    subtipo?: "estandar" | "especifico" | "servicio_dp" | "en_stock" | "a_pedido" | undefined;
    id?: number | undefined;
    descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
    descuentoValor?: number | undefined;
    estadoOperativo?: "pendiente" | "completado" | "omitido" | "en_proceso" | undefined;
    unidadMedida?: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio" | undefined;
    dpPricing?: {
        bodyTypeId: string;
        operations: {
            operationId: string;
            descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
            descuentoValor?: number | undefined;
        }[];
        configurationRevision: number;
        sizeId: string;
        pieceId?: string | undefined;
        positionId?: string | undefined;
        scope?: "piece" | "global" | undefined;
        damageLevelId?: string | undefined;
    } | undefined;
    catalogItemId?: number | null | undefined;
    tipoLinea?: "parte" | "estandar" | "especifico" | undefined;
    notasOperativas?: string | null | undefined;
}>;
export declare const createQuotationSchema: z.ZodEffects<z.ZodEffects<z.ZodEffects<z.ZodObject<{
    workOrderId: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    origen: z.ZodOptional<z.ZodEnum<["general", "dp"]>>;
    clientId: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    vehicleId: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    dpBodyTypeId: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodString, string | null, string>>>;
    dpSizeId: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodString, string | null, string>>>;
    dpVehicleRef: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodString, string | null, string>>>;
    notas: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodString, string | null, string>>>;
    items: z.ZodDefault<z.ZodArray<z.ZodEffects<z.ZodObject<{
        dpPricing: z.ZodOptional<z.ZodEffects<z.ZodObject<{
            configurationRevision: z.ZodNumber;
            bodyTypeId: z.ZodString;
            sizeId: z.ZodString;
            pieceId: z.ZodOptional<z.ZodString>;
            positionId: z.ZodOptional<z.ZodString>;
            damageLevelId: z.ZodOptional<z.ZodString>;
            scope: z.ZodDefault<z.ZodEnum<["piece", "global"]>>;
            operations: z.ZodArray<z.ZodObject<{
                descuentoTipo: z.ZodOptional<z.ZodNullable<z.ZodEnum<["porcentaje", "fijo"]>>>;
                descuentoValor: z.ZodOptional<z.ZodNumber>;
                operationId: z.ZodString;
            }, "strict", z.ZodTypeAny, {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }, {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }>, "many">;
        }, "strict", z.ZodTypeAny, {
            bodyTypeId: string;
            scope: "piece" | "global";
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            damageLevelId?: string | undefined;
        }, {
            bodyTypeId: string;
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            scope?: "piece" | "global" | undefined;
            damageLevelId?: string | undefined;
        }>, {
            bodyTypeId: string;
            scope: "piece" | "global";
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            damageLevelId?: string | undefined;
        }, {
            bodyTypeId: string;
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            scope?: "piece" | "global" | undefined;
            damageLevelId?: string | undefined;
        }>>;
        catalogItemId: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
        tipoLinea: z.ZodDefault<z.ZodEnum<["parte", "estandar", "especifico"]>>;
        division: z.ZodOptional<z.ZodEnum<["DP", "ACC", "MEC"]>>;
        subtipo: z.ZodOptional<z.ZodEnum<["servicio_dp", "en_stock", "a_pedido", "estandar", "especifico"]>>;
        descripcion: z.ZodString;
        cantidad: z.ZodDefault<z.ZodNumber>;
        unidadMedida: z.ZodDefault<z.ZodEnum<["unidad", "litro", "mililitro", "kilogramo", "juego", "servicio"]>>;
        precioUnitario: z.ZodDefault<z.ZodNumber>;
        estadoOperativo: z.ZodDefault<z.ZodEnum<["pendiente", "en_proceso", "completado", "omitido"]>>;
        notasOperativas: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodString, string | null, string>>>;
        descuentoTipo: z.ZodOptional<z.ZodNullable<z.ZodEnum<["porcentaje", "fijo"]>>>;
        descuentoValor: z.ZodOptional<z.ZodNumber>;
        id: z.ZodOptional<z.ZodNumber>;
    }, "strip", z.ZodTypeAny, {
        cantidad: number;
        precioUnitario: number;
        estadoOperativo: "pendiente" | "completado" | "omitido" | "en_proceso";
        descripcion: string;
        unidadMedida: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio";
        tipoLinea: "parte" | "estandar" | "especifico";
        division?: "DP" | "ACC" | "MEC" | undefined;
        subtipo?: "estandar" | "especifico" | "servicio_dp" | "en_stock" | "a_pedido" | undefined;
        id?: number | undefined;
        descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
        descuentoValor?: number | undefined;
        dpPricing?: {
            bodyTypeId: string;
            scope: "piece" | "global";
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            damageLevelId?: string | undefined;
        } | undefined;
        catalogItemId?: number | null | undefined;
        notasOperativas?: string | null | undefined;
    }, {
        descripcion: string;
        cantidad?: number | undefined;
        precioUnitario?: number | undefined;
        division?: "DP" | "ACC" | "MEC" | undefined;
        subtipo?: "estandar" | "especifico" | "servicio_dp" | "en_stock" | "a_pedido" | undefined;
        id?: number | undefined;
        descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
        descuentoValor?: number | undefined;
        estadoOperativo?: "pendiente" | "completado" | "omitido" | "en_proceso" | undefined;
        unidadMedida?: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio" | undefined;
        dpPricing?: {
            bodyTypeId: string;
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            scope?: "piece" | "global" | undefined;
            damageLevelId?: string | undefined;
        } | undefined;
        catalogItemId?: number | null | undefined;
        tipoLinea?: "parte" | "estandar" | "especifico" | undefined;
        notasOperativas?: string | null | undefined;
    }>, {
        cantidad: number;
        precioUnitario: number;
        estadoOperativo: "pendiente" | "completado" | "omitido" | "en_proceso";
        descripcion: string;
        unidadMedida: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio";
        tipoLinea: "parte" | "estandar" | "especifico";
        division?: "DP" | "ACC" | "MEC" | undefined;
        subtipo?: "estandar" | "especifico" | "servicio_dp" | "en_stock" | "a_pedido" | undefined;
        id?: number | undefined;
        descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
        descuentoValor?: number | undefined;
        dpPricing?: {
            bodyTypeId: string;
            scope: "piece" | "global";
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            damageLevelId?: string | undefined;
        } | undefined;
        catalogItemId?: number | null | undefined;
        notasOperativas?: string | null | undefined;
    }, {
        descripcion: string;
        cantidad?: number | undefined;
        precioUnitario?: number | undefined;
        division?: "DP" | "ACC" | "MEC" | undefined;
        subtipo?: "estandar" | "especifico" | "servicio_dp" | "en_stock" | "a_pedido" | undefined;
        id?: number | undefined;
        descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
        descuentoValor?: number | undefined;
        estadoOperativo?: "pendiente" | "completado" | "omitido" | "en_proceso" | undefined;
        unidadMedida?: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio" | undefined;
        dpPricing?: {
            bodyTypeId: string;
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            scope?: "piece" | "global" | undefined;
            damageLevelId?: string | undefined;
        } | undefined;
        catalogItemId?: number | null | undefined;
        tipoLinea?: "parte" | "estandar" | "especifico" | undefined;
        notasOperativas?: string | null | undefined;
    }>, "many">>;
    formaPago: z.ZodOptional<z.ZodEnum<["transferencia", "efectivo", "efectivo_transferencia", "a_convenir"]>>;
    disponibilidadTrabajo: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodString, string | null, string>>>;
    validezDias: z.ZodOptional<z.ZodNumber>;
    descuentoTipo: z.ZodOptional<z.ZodNullable<z.ZodEnum<["porcentaje", "fijo"]>>>;
    descuentoValor: z.ZodOptional<z.ZodNumber>;
}, "strip", z.ZodTypeAny, {
    items: {
        cantidad: number;
        precioUnitario: number;
        estadoOperativo: "pendiente" | "completado" | "omitido" | "en_proceso";
        descripcion: string;
        unidadMedida: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio";
        tipoLinea: "parte" | "estandar" | "especifico";
        division?: "DP" | "ACC" | "MEC" | undefined;
        subtipo?: "estandar" | "especifico" | "servicio_dp" | "en_stock" | "a_pedido" | undefined;
        id?: number | undefined;
        descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
        descuentoValor?: number | undefined;
        dpPricing?: {
            bodyTypeId: string;
            scope: "piece" | "global";
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            damageLevelId?: string | undefined;
        } | undefined;
        catalogItemId?: number | null | undefined;
        notasOperativas?: string | null | undefined;
    }[];
    descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
    descuentoValor?: number | undefined;
    notas?: string | null | undefined;
    dpBodyTypeId?: string | null | undefined;
    dpSizeId?: string | null | undefined;
    clientId?: number | null | undefined;
    vehicleId?: number | null | undefined;
    workOrderId?: number | null | undefined;
    origen?: "general" | "dp" | undefined;
    dpVehicleRef?: string | null | undefined;
    formaPago?: "transferencia" | "efectivo" | "efectivo_transferencia" | "a_convenir" | undefined;
    disponibilidadTrabajo?: string | null | undefined;
    validezDias?: number | undefined;
}, {
    descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
    descuentoValor?: number | undefined;
    notas?: string | null | undefined;
    items?: {
        descripcion: string;
        cantidad?: number | undefined;
        precioUnitario?: number | undefined;
        division?: "DP" | "ACC" | "MEC" | undefined;
        subtipo?: "estandar" | "especifico" | "servicio_dp" | "en_stock" | "a_pedido" | undefined;
        id?: number | undefined;
        descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
        descuentoValor?: number | undefined;
        estadoOperativo?: "pendiente" | "completado" | "omitido" | "en_proceso" | undefined;
        unidadMedida?: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio" | undefined;
        dpPricing?: {
            bodyTypeId: string;
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            scope?: "piece" | "global" | undefined;
            damageLevelId?: string | undefined;
        } | undefined;
        catalogItemId?: number | null | undefined;
        tipoLinea?: "parte" | "estandar" | "especifico" | undefined;
        notasOperativas?: string | null | undefined;
    }[] | undefined;
    dpBodyTypeId?: string | null | undefined;
    dpSizeId?: string | null | undefined;
    clientId?: number | null | undefined;
    vehicleId?: number | null | undefined;
    workOrderId?: number | null | undefined;
    origen?: "general" | "dp" | undefined;
    dpVehicleRef?: string | null | undefined;
    formaPago?: "transferencia" | "efectivo" | "efectivo_transferencia" | "a_convenir" | undefined;
    disponibilidadTrabajo?: string | null | undefined;
    validezDias?: number | undefined;
}>, {
    items: {
        cantidad: number;
        precioUnitario: number;
        estadoOperativo: "pendiente" | "completado" | "omitido" | "en_proceso";
        descripcion: string;
        unidadMedida: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio";
        tipoLinea: "parte" | "estandar" | "especifico";
        division?: "DP" | "ACC" | "MEC" | undefined;
        subtipo?: "estandar" | "especifico" | "servicio_dp" | "en_stock" | "a_pedido" | undefined;
        id?: number | undefined;
        descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
        descuentoValor?: number | undefined;
        dpPricing?: {
            bodyTypeId: string;
            scope: "piece" | "global";
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            damageLevelId?: string | undefined;
        } | undefined;
        catalogItemId?: number | null | undefined;
        notasOperativas?: string | null | undefined;
    }[];
    descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
    descuentoValor?: number | undefined;
    notas?: string | null | undefined;
    dpBodyTypeId?: string | null | undefined;
    dpSizeId?: string | null | undefined;
    clientId?: number | null | undefined;
    vehicleId?: number | null | undefined;
    workOrderId?: number | null | undefined;
    origen?: "general" | "dp" | undefined;
    dpVehicleRef?: string | null | undefined;
    formaPago?: "transferencia" | "efectivo" | "efectivo_transferencia" | "a_convenir" | undefined;
    disponibilidadTrabajo?: string | null | undefined;
    validezDias?: number | undefined;
}, {
    descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
    descuentoValor?: number | undefined;
    notas?: string | null | undefined;
    items?: {
        descripcion: string;
        cantidad?: number | undefined;
        precioUnitario?: number | undefined;
        division?: "DP" | "ACC" | "MEC" | undefined;
        subtipo?: "estandar" | "especifico" | "servicio_dp" | "en_stock" | "a_pedido" | undefined;
        id?: number | undefined;
        descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
        descuentoValor?: number | undefined;
        estadoOperativo?: "pendiente" | "completado" | "omitido" | "en_proceso" | undefined;
        unidadMedida?: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio" | undefined;
        dpPricing?: {
            bodyTypeId: string;
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            scope?: "piece" | "global" | undefined;
            damageLevelId?: string | undefined;
        } | undefined;
        catalogItemId?: number | null | undefined;
        tipoLinea?: "parte" | "estandar" | "especifico" | undefined;
        notasOperativas?: string | null | undefined;
    }[] | undefined;
    dpBodyTypeId?: string | null | undefined;
    dpSizeId?: string | null | undefined;
    clientId?: number | null | undefined;
    vehicleId?: number | null | undefined;
    workOrderId?: number | null | undefined;
    origen?: "general" | "dp" | undefined;
    dpVehicleRef?: string | null | undefined;
    formaPago?: "transferencia" | "efectivo" | "efectivo_transferencia" | "a_convenir" | undefined;
    disponibilidadTrabajo?: string | null | undefined;
    validezDias?: number | undefined;
}>, {
    items: {
        cantidad: number;
        precioUnitario: number;
        estadoOperativo: "pendiente" | "completado" | "omitido" | "en_proceso";
        descripcion: string;
        unidadMedida: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio";
        tipoLinea: "parte" | "estandar" | "especifico";
        division?: "DP" | "ACC" | "MEC" | undefined;
        subtipo?: "estandar" | "especifico" | "servicio_dp" | "en_stock" | "a_pedido" | undefined;
        id?: number | undefined;
        descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
        descuentoValor?: number | undefined;
        dpPricing?: {
            bodyTypeId: string;
            scope: "piece" | "global";
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            damageLevelId?: string | undefined;
        } | undefined;
        catalogItemId?: number | null | undefined;
        notasOperativas?: string | null | undefined;
    }[];
    descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
    descuentoValor?: number | undefined;
    notas?: string | null | undefined;
    dpBodyTypeId?: string | null | undefined;
    dpSizeId?: string | null | undefined;
    clientId?: number | null | undefined;
    vehicleId?: number | null | undefined;
    workOrderId?: number | null | undefined;
    origen?: "general" | "dp" | undefined;
    dpVehicleRef?: string | null | undefined;
    formaPago?: "transferencia" | "efectivo" | "efectivo_transferencia" | "a_convenir" | undefined;
    disponibilidadTrabajo?: string | null | undefined;
    validezDias?: number | undefined;
}, {
    descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
    descuentoValor?: number | undefined;
    notas?: string | null | undefined;
    items?: {
        descripcion: string;
        cantidad?: number | undefined;
        precioUnitario?: number | undefined;
        division?: "DP" | "ACC" | "MEC" | undefined;
        subtipo?: "estandar" | "especifico" | "servicio_dp" | "en_stock" | "a_pedido" | undefined;
        id?: number | undefined;
        descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
        descuentoValor?: number | undefined;
        estadoOperativo?: "pendiente" | "completado" | "omitido" | "en_proceso" | undefined;
        unidadMedida?: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio" | undefined;
        dpPricing?: {
            bodyTypeId: string;
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            scope?: "piece" | "global" | undefined;
            damageLevelId?: string | undefined;
        } | undefined;
        catalogItemId?: number | null | undefined;
        tipoLinea?: "parte" | "estandar" | "especifico" | undefined;
        notasOperativas?: string | null | undefined;
    }[] | undefined;
    dpBodyTypeId?: string | null | undefined;
    dpSizeId?: string | null | undefined;
    clientId?: number | null | undefined;
    vehicleId?: number | null | undefined;
    workOrderId?: number | null | undefined;
    origen?: "general" | "dp" | undefined;
    dpVehicleRef?: string | null | undefined;
    formaPago?: "transferencia" | "efectivo" | "efectivo_transferencia" | "a_convenir" | undefined;
    disponibilidadTrabajo?: string | null | undefined;
    validezDias?: number | undefined;
}>, {
    items: {
        cantidad: number;
        precioUnitario: number;
        estadoOperativo: "pendiente" | "completado" | "omitido" | "en_proceso";
        descripcion: string;
        unidadMedida: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio";
        tipoLinea: "parte" | "estandar" | "especifico";
        division?: "DP" | "ACC" | "MEC" | undefined;
        subtipo?: "estandar" | "especifico" | "servicio_dp" | "en_stock" | "a_pedido" | undefined;
        id?: number | undefined;
        descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
        descuentoValor?: number | undefined;
        dpPricing?: {
            bodyTypeId: string;
            scope: "piece" | "global";
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            damageLevelId?: string | undefined;
        } | undefined;
        catalogItemId?: number | null | undefined;
        notasOperativas?: string | null | undefined;
    }[];
    descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
    descuentoValor?: number | undefined;
    notas?: string | null | undefined;
    dpBodyTypeId?: string | null | undefined;
    dpSizeId?: string | null | undefined;
    clientId?: number | null | undefined;
    vehicleId?: number | null | undefined;
    workOrderId?: number | null | undefined;
    origen?: "general" | "dp" | undefined;
    dpVehicleRef?: string | null | undefined;
    formaPago?: "transferencia" | "efectivo" | "efectivo_transferencia" | "a_convenir" | undefined;
    disponibilidadTrabajo?: string | null | undefined;
    validezDias?: number | undefined;
}, {
    descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
    descuentoValor?: number | undefined;
    notas?: string | null | undefined;
    items?: {
        descripcion: string;
        cantidad?: number | undefined;
        precioUnitario?: number | undefined;
        division?: "DP" | "ACC" | "MEC" | undefined;
        subtipo?: "estandar" | "especifico" | "servicio_dp" | "en_stock" | "a_pedido" | undefined;
        id?: number | undefined;
        descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
        descuentoValor?: number | undefined;
        estadoOperativo?: "pendiente" | "completado" | "omitido" | "en_proceso" | undefined;
        unidadMedida?: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio" | undefined;
        dpPricing?: {
            bodyTypeId: string;
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            scope?: "piece" | "global" | undefined;
            damageLevelId?: string | undefined;
        } | undefined;
        catalogItemId?: number | null | undefined;
        tipoLinea?: "parte" | "estandar" | "especifico" | undefined;
        notasOperativas?: string | null | undefined;
    }[] | undefined;
    dpBodyTypeId?: string | null | undefined;
    dpSizeId?: string | null | undefined;
    clientId?: number | null | undefined;
    vehicleId?: number | null | undefined;
    workOrderId?: number | null | undefined;
    origen?: "general" | "dp" | undefined;
    dpVehicleRef?: string | null | undefined;
    formaPago?: "transferencia" | "efectivo" | "efectivo_transferencia" | "a_convenir" | undefined;
    disponibilidadTrabajo?: string | null | undefined;
    validezDias?: number | undefined;
}>;
export declare const updateQuotationSchema: z.ZodEffects<z.ZodObject<{
    dpBodyTypeId: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodString, string | null, string>>>;
    dpSizeId: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodString, string | null, string>>>;
    dpVehicleRef: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodString, string | null, string>>>;
    notas: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodString, string | null, string>>>;
    items: z.ZodOptional<z.ZodArray<z.ZodEffects<z.ZodObject<{
        dpPricing: z.ZodOptional<z.ZodEffects<z.ZodObject<{
            configurationRevision: z.ZodNumber;
            bodyTypeId: z.ZodString;
            sizeId: z.ZodString;
            pieceId: z.ZodOptional<z.ZodString>;
            positionId: z.ZodOptional<z.ZodString>;
            damageLevelId: z.ZodOptional<z.ZodString>;
            scope: z.ZodDefault<z.ZodEnum<["piece", "global"]>>;
            operations: z.ZodArray<z.ZodObject<{
                descuentoTipo: z.ZodOptional<z.ZodNullable<z.ZodEnum<["porcentaje", "fijo"]>>>;
                descuentoValor: z.ZodOptional<z.ZodNumber>;
                operationId: z.ZodString;
            }, "strict", z.ZodTypeAny, {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }, {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }>, "many">;
        }, "strict", z.ZodTypeAny, {
            bodyTypeId: string;
            scope: "piece" | "global";
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            damageLevelId?: string | undefined;
        }, {
            bodyTypeId: string;
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            scope?: "piece" | "global" | undefined;
            damageLevelId?: string | undefined;
        }>, {
            bodyTypeId: string;
            scope: "piece" | "global";
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            damageLevelId?: string | undefined;
        }, {
            bodyTypeId: string;
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            scope?: "piece" | "global" | undefined;
            damageLevelId?: string | undefined;
        }>>;
        catalogItemId: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
        tipoLinea: z.ZodDefault<z.ZodEnum<["parte", "estandar", "especifico"]>>;
        division: z.ZodOptional<z.ZodEnum<["DP", "ACC", "MEC"]>>;
        subtipo: z.ZodOptional<z.ZodEnum<["servicio_dp", "en_stock", "a_pedido", "estandar", "especifico"]>>;
        descripcion: z.ZodString;
        cantidad: z.ZodDefault<z.ZodNumber>;
        unidadMedida: z.ZodDefault<z.ZodEnum<["unidad", "litro", "mililitro", "kilogramo", "juego", "servicio"]>>;
        precioUnitario: z.ZodDefault<z.ZodNumber>;
        estadoOperativo: z.ZodDefault<z.ZodEnum<["pendiente", "en_proceso", "completado", "omitido"]>>;
        notasOperativas: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodString, string | null, string>>>;
        descuentoTipo: z.ZodOptional<z.ZodNullable<z.ZodEnum<["porcentaje", "fijo"]>>>;
        descuentoValor: z.ZodOptional<z.ZodNumber>;
        id: z.ZodOptional<z.ZodNumber>;
    }, "strip", z.ZodTypeAny, {
        cantidad: number;
        precioUnitario: number;
        estadoOperativo: "pendiente" | "completado" | "omitido" | "en_proceso";
        descripcion: string;
        unidadMedida: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio";
        tipoLinea: "parte" | "estandar" | "especifico";
        division?: "DP" | "ACC" | "MEC" | undefined;
        subtipo?: "estandar" | "especifico" | "servicio_dp" | "en_stock" | "a_pedido" | undefined;
        id?: number | undefined;
        descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
        descuentoValor?: number | undefined;
        dpPricing?: {
            bodyTypeId: string;
            scope: "piece" | "global";
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            damageLevelId?: string | undefined;
        } | undefined;
        catalogItemId?: number | null | undefined;
        notasOperativas?: string | null | undefined;
    }, {
        descripcion: string;
        cantidad?: number | undefined;
        precioUnitario?: number | undefined;
        division?: "DP" | "ACC" | "MEC" | undefined;
        subtipo?: "estandar" | "especifico" | "servicio_dp" | "en_stock" | "a_pedido" | undefined;
        id?: number | undefined;
        descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
        descuentoValor?: number | undefined;
        estadoOperativo?: "pendiente" | "completado" | "omitido" | "en_proceso" | undefined;
        unidadMedida?: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio" | undefined;
        dpPricing?: {
            bodyTypeId: string;
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            scope?: "piece" | "global" | undefined;
            damageLevelId?: string | undefined;
        } | undefined;
        catalogItemId?: number | null | undefined;
        tipoLinea?: "parte" | "estandar" | "especifico" | undefined;
        notasOperativas?: string | null | undefined;
    }>, {
        cantidad: number;
        precioUnitario: number;
        estadoOperativo: "pendiente" | "completado" | "omitido" | "en_proceso";
        descripcion: string;
        unidadMedida: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio";
        tipoLinea: "parte" | "estandar" | "especifico";
        division?: "DP" | "ACC" | "MEC" | undefined;
        subtipo?: "estandar" | "especifico" | "servicio_dp" | "en_stock" | "a_pedido" | undefined;
        id?: number | undefined;
        descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
        descuentoValor?: number | undefined;
        dpPricing?: {
            bodyTypeId: string;
            scope: "piece" | "global";
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            damageLevelId?: string | undefined;
        } | undefined;
        catalogItemId?: number | null | undefined;
        notasOperativas?: string | null | undefined;
    }, {
        descripcion: string;
        cantidad?: number | undefined;
        precioUnitario?: number | undefined;
        division?: "DP" | "ACC" | "MEC" | undefined;
        subtipo?: "estandar" | "especifico" | "servicio_dp" | "en_stock" | "a_pedido" | undefined;
        id?: number | undefined;
        descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
        descuentoValor?: number | undefined;
        estadoOperativo?: "pendiente" | "completado" | "omitido" | "en_proceso" | undefined;
        unidadMedida?: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio" | undefined;
        dpPricing?: {
            bodyTypeId: string;
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            scope?: "piece" | "global" | undefined;
            damageLevelId?: string | undefined;
        } | undefined;
        catalogItemId?: number | null | undefined;
        tipoLinea?: "parte" | "estandar" | "especifico" | undefined;
        notasOperativas?: string | null | undefined;
    }>, "many">>;
    estadoPago: z.ZodOptional<z.ZodEnum<["total", "parcial", "por_verificar", "por_pagar", "ot_finalizado"]>>;
    formaPago: z.ZodOptional<z.ZodEnum<["transferencia", "efectivo", "efectivo_transferencia", "a_convenir"]>>;
    disponibilidadTrabajo: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodString, string | null, string>>>;
    validezDias: z.ZodOptional<z.ZodNumber>;
    descuentoTipo: z.ZodOptional<z.ZodNullable<z.ZodEnum<["porcentaje", "fijo"]>>>;
    descuentoValor: z.ZodOptional<z.ZodNumber>;
}, "strip", z.ZodTypeAny, {
    descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
    descuentoValor?: number | undefined;
    notas?: string | null | undefined;
    estadoPago?: "total" | "parcial" | "por_verificar" | "por_pagar" | "ot_finalizado" | undefined;
    items?: {
        cantidad: number;
        precioUnitario: number;
        estadoOperativo: "pendiente" | "completado" | "omitido" | "en_proceso";
        descripcion: string;
        unidadMedida: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio";
        tipoLinea: "parte" | "estandar" | "especifico";
        division?: "DP" | "ACC" | "MEC" | undefined;
        subtipo?: "estandar" | "especifico" | "servicio_dp" | "en_stock" | "a_pedido" | undefined;
        id?: number | undefined;
        descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
        descuentoValor?: number | undefined;
        dpPricing?: {
            bodyTypeId: string;
            scope: "piece" | "global";
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            damageLevelId?: string | undefined;
        } | undefined;
        catalogItemId?: number | null | undefined;
        notasOperativas?: string | null | undefined;
    }[] | undefined;
    dpBodyTypeId?: string | null | undefined;
    dpSizeId?: string | null | undefined;
    dpVehicleRef?: string | null | undefined;
    formaPago?: "transferencia" | "efectivo" | "efectivo_transferencia" | "a_convenir" | undefined;
    disponibilidadTrabajo?: string | null | undefined;
    validezDias?: number | undefined;
}, {
    descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
    descuentoValor?: number | undefined;
    notas?: string | null | undefined;
    estadoPago?: "total" | "parcial" | "por_verificar" | "por_pagar" | "ot_finalizado" | undefined;
    items?: {
        descripcion: string;
        cantidad?: number | undefined;
        precioUnitario?: number | undefined;
        division?: "DP" | "ACC" | "MEC" | undefined;
        subtipo?: "estandar" | "especifico" | "servicio_dp" | "en_stock" | "a_pedido" | undefined;
        id?: number | undefined;
        descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
        descuentoValor?: number | undefined;
        estadoOperativo?: "pendiente" | "completado" | "omitido" | "en_proceso" | undefined;
        unidadMedida?: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio" | undefined;
        dpPricing?: {
            bodyTypeId: string;
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            scope?: "piece" | "global" | undefined;
            damageLevelId?: string | undefined;
        } | undefined;
        catalogItemId?: number | null | undefined;
        tipoLinea?: "parte" | "estandar" | "especifico" | undefined;
        notasOperativas?: string | null | undefined;
    }[] | undefined;
    dpBodyTypeId?: string | null | undefined;
    dpSizeId?: string | null | undefined;
    dpVehicleRef?: string | null | undefined;
    formaPago?: "transferencia" | "efectivo" | "efectivo_transferencia" | "a_convenir" | undefined;
    disponibilidadTrabajo?: string | null | undefined;
    validezDias?: number | undefined;
}>, {
    descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
    descuentoValor?: number | undefined;
    notas?: string | null | undefined;
    estadoPago?: "total" | "parcial" | "por_verificar" | "por_pagar" | "ot_finalizado" | undefined;
    items?: {
        cantidad: number;
        precioUnitario: number;
        estadoOperativo: "pendiente" | "completado" | "omitido" | "en_proceso";
        descripcion: string;
        unidadMedida: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio";
        tipoLinea: "parte" | "estandar" | "especifico";
        division?: "DP" | "ACC" | "MEC" | undefined;
        subtipo?: "estandar" | "especifico" | "servicio_dp" | "en_stock" | "a_pedido" | undefined;
        id?: number | undefined;
        descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
        descuentoValor?: number | undefined;
        dpPricing?: {
            bodyTypeId: string;
            scope: "piece" | "global";
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            damageLevelId?: string | undefined;
        } | undefined;
        catalogItemId?: number | null | undefined;
        notasOperativas?: string | null | undefined;
    }[] | undefined;
    dpBodyTypeId?: string | null | undefined;
    dpSizeId?: string | null | undefined;
    dpVehicleRef?: string | null | undefined;
    formaPago?: "transferencia" | "efectivo" | "efectivo_transferencia" | "a_convenir" | undefined;
    disponibilidadTrabajo?: string | null | undefined;
    validezDias?: number | undefined;
}, {
    descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
    descuentoValor?: number | undefined;
    notas?: string | null | undefined;
    estadoPago?: "total" | "parcial" | "por_verificar" | "por_pagar" | "ot_finalizado" | undefined;
    items?: {
        descripcion: string;
        cantidad?: number | undefined;
        precioUnitario?: number | undefined;
        division?: "DP" | "ACC" | "MEC" | undefined;
        subtipo?: "estandar" | "especifico" | "servicio_dp" | "en_stock" | "a_pedido" | undefined;
        id?: number | undefined;
        descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
        descuentoValor?: number | undefined;
        estadoOperativo?: "pendiente" | "completado" | "omitido" | "en_proceso" | undefined;
        unidadMedida?: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio" | undefined;
        dpPricing?: {
            bodyTypeId: string;
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            scope?: "piece" | "global" | undefined;
            damageLevelId?: string | undefined;
        } | undefined;
        catalogItemId?: number | null | undefined;
        tipoLinea?: "parte" | "estandar" | "especifico" | undefined;
        notasOperativas?: string | null | undefined;
    }[] | undefined;
    dpBodyTypeId?: string | null | undefined;
    dpSizeId?: string | null | undefined;
    dpVehicleRef?: string | null | undefined;
    formaPago?: "transferencia" | "efectivo" | "efectivo_transferencia" | "a_convenir" | undefined;
    disponibilidadTrabajo?: string | null | undefined;
    validezDias?: number | undefined;
}>;
export declare const quotationQuerySchema: z.ZodEffects<z.ZodObject<{
    page: z.ZodDefault<z.ZodNumber>;
    pageSize: z.ZodDefault<z.ZodNumber>;
} & {
    search: z.ZodOptional<z.ZodString>;
    estadoPago: z.ZodOptional<z.ZodEnum<["total", "parcial", "por_verificar", "por_pagar", "ot_finalizado"]>>;
    clientId: z.ZodOptional<z.ZodNumber>;
    vehicleId: z.ZodOptional<z.ZodNumber>;
    workOrderId: z.ZodOptional<z.ZodNumber>;
    workOrderLinked: z.ZodOptional<z.ZodUnion<[z.ZodBoolean, z.ZodEffects<z.ZodEnum<["true", "false"]>, boolean, "true" | "false">]>>;
    origen: z.ZodOptional<z.ZodEnum<["general", "dp"]>>;
    archiveStatus: z.ZodOptional<z.ZodEnum<["active", "archived"]>>;
    fechaDesde: z.ZodOptional<z.ZodString>;
    fechaHasta: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    page: number;
    pageSize: number;
    search?: string | undefined;
    estadoPago?: "total" | "parcial" | "por_verificar" | "por_pagar" | "ot_finalizado" | undefined;
    clientId?: number | undefined;
    vehicleId?: number | undefined;
    fechaDesde?: string | undefined;
    fechaHasta?: string | undefined;
    workOrderId?: number | undefined;
    origen?: "general" | "dp" | undefined;
    workOrderLinked?: boolean | undefined;
    archiveStatus?: "active" | "archived" | undefined;
}, {
    page?: number | undefined;
    pageSize?: number | undefined;
    search?: string | undefined;
    estadoPago?: "total" | "parcial" | "por_verificar" | "por_pagar" | "ot_finalizado" | undefined;
    clientId?: number | undefined;
    vehicleId?: number | undefined;
    fechaDesde?: string | undefined;
    fechaHasta?: string | undefined;
    workOrderId?: number | undefined;
    origen?: "general" | "dp" | undefined;
    workOrderLinked?: boolean | "true" | "false" | undefined;
    archiveStatus?: "active" | "archived" | undefined;
}>, {
    page: number;
    pageSize: number;
    search?: string | undefined;
    estadoPago?: "total" | "parcial" | "por_verificar" | "por_pagar" | "ot_finalizado" | undefined;
    clientId?: number | undefined;
    vehicleId?: number | undefined;
    fechaDesde?: string | undefined;
    fechaHasta?: string | undefined;
    workOrderId?: number | undefined;
    origen?: "general" | "dp" | undefined;
    workOrderLinked?: boolean | undefined;
    archiveStatus?: "active" | "archived" | undefined;
}, {
    page?: number | undefined;
    pageSize?: number | undefined;
    search?: string | undefined;
    estadoPago?: "total" | "parcial" | "por_verificar" | "por_pagar" | "ot_finalizado" | undefined;
    clientId?: number | undefined;
    vehicleId?: number | undefined;
    fechaDesde?: string | undefined;
    fechaHasta?: string | undefined;
    workOrderId?: number | undefined;
    origen?: "general" | "dp" | undefined;
    workOrderLinked?: boolean | "true" | "false" | undefined;
    archiveStatus?: "active" | "archived" | undefined;
}>;
export declare const convertQuotationToWorkOrderSchema: z.ZodObject<Omit<{
    emailPhotoSlots: z.ZodOptional<z.ZodEffects<z.ZodArray<z.ZodEnum<["frontal", "trasera", "lateral_izquierdo", "lateral_derecho", "frontal_izquierdo", "frontal_derecho", "trasero_izquierdo", "trasero_derecho", "interior"]>, "many">, ("frontal" | "trasera" | "lateral_izquierdo" | "lateral_derecho" | "frontal_izquierdo" | "frontal_derecho" | "trasero_izquierdo" | "trasero_derecho" | "interior")[], ("frontal" | "trasera" | "lateral_izquierdo" | "lateral_derecho" | "frontal_izquierdo" | "frontal_derecho" | "trasero_izquierdo" | "trasero_derecho" | "interior")[]>>;
    clientId: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    contactClientId: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    billingClientId: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    billing: z.ZodOptional<z.ZodObject<Omit<{
        rut: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodEffects<z.ZodString, string, string>, string | null, string>>>;
        nombre: z.ZodString;
        tipo: z.ZodEnum<["cliente", "empresa"]>;
        email: z.ZodOptional<z.ZodNullable<z.ZodPipeline<z.ZodEffects<z.ZodString, string | null, string>, z.ZodNullable<z.ZodString>>>>;
        telefono: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodString, string | null, string>>>;
        direccion: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodString, string | null, string>>>;
        region: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodString, string | null, string>>>;
        comuna: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodString, string | null, string>>>;
        notas: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodString, string | null, string>>>;
    }, "notas">, "strip", z.ZodTypeAny, {
        tipo: "cliente" | "empresa";
        nombre: string;
        email?: string | null | undefined;
        rut?: string | null | undefined;
        telefono?: string | null | undefined;
        direccion?: string | null | undefined;
        region?: string | null | undefined;
        comuna?: string | null | undefined;
    }, {
        tipo: "cliente" | "empresa";
        nombre: string;
        email?: string | null | undefined;
        rut?: string | null | undefined;
        telefono?: string | null | undefined;
        direccion?: string | null | undefined;
        region?: string | null | undefined;
        comuna?: string | null | undefined;
    }>>;
    vehicleId: z.ZodNumber;
    assignedMechanicId: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    kilometrajeIngreso: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    descripcion: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodString, string | null, string>>>;
    fechaIngreso: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    fechaEntrega: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    items: z.ZodDefault<z.ZodArray<z.ZodObject<{
        dpPricing: z.ZodOptional<z.ZodEffects<z.ZodObject<{
            configurationRevision: z.ZodNumber;
            bodyTypeId: z.ZodString;
            sizeId: z.ZodString;
            pieceId: z.ZodOptional<z.ZodString>;
            positionId: z.ZodOptional<z.ZodString>;
            damageLevelId: z.ZodOptional<z.ZodString>;
            scope: z.ZodDefault<z.ZodEnum<["piece", "global"]>>;
            operations: z.ZodArray<z.ZodObject<{
                descuentoTipo: z.ZodOptional<z.ZodNullable<z.ZodEnum<["porcentaje", "fijo"]>>>;
                descuentoValor: z.ZodOptional<z.ZodNumber>;
                operationId: z.ZodString;
            }, "strict", z.ZodTypeAny, {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }, {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }>, "many">;
        }, "strict", z.ZodTypeAny, {
            bodyTypeId: string;
            scope: "piece" | "global";
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            damageLevelId?: string | undefined;
        }, {
            bodyTypeId: string;
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            scope?: "piece" | "global" | undefined;
            damageLevelId?: string | undefined;
        }>, {
            bodyTypeId: string;
            scope: "piece" | "global";
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            damageLevelId?: string | undefined;
        }, {
            bodyTypeId: string;
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            scope?: "piece" | "global" | undefined;
            damageLevelId?: string | undefined;
        }>>;
        id: z.ZodOptional<z.ZodNumber>;
        catalogItemId: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
        tipoLinea: z.ZodDefault<z.ZodEnum<["parte", "estandar", "especifico"]>>;
        division: z.ZodOptional<z.ZodEnum<["DP", "ACC", "MEC"]>>;
        subtipo: z.ZodOptional<z.ZodEnum<["servicio_dp", "en_stock", "a_pedido", "estandar", "especifico"]>>;
        esAPedido: z.ZodOptional<z.ZodBoolean>;
        descripcion: z.ZodString;
        cantidad: z.ZodDefault<z.ZodNumber>;
        unidadMedida: z.ZodDefault<z.ZodEnum<["unidad", "litro", "mililitro", "kilogramo", "juego", "servicio"]>>;
        precioUnitario: z.ZodDefault<z.ZodNumber>;
        horasHombreEstimadas: z.ZodOptional<z.ZodEffects<z.ZodNullable<z.ZodNumber>, number | null, unknown>>;
        estadoOperativo: z.ZodDefault<z.ZodEnum<["pendiente", "en_proceso", "completado", "omitido"]>>;
        notasOperativas: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodString, string | null, string>>>;
        descuentoTipo: z.ZodOptional<z.ZodNullable<z.ZodEnum<["porcentaje", "fijo"]>>>;
        descuentoValor: z.ZodOptional<z.ZodNumber>;
    } & {
        assignedUserId: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
        teamMembers: z.ZodOptional<z.ZodEffects<z.ZodArray<z.ZodObject<{
            userId: z.ZodNumber;
            specialtyId: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
            estimatedHours: z.ZodNullable<z.ZodNumber>;
        }, "strict", z.ZodTypeAny, {
            userId: number;
            estimatedHours: number | null;
            specialtyId?: number | null | undefined;
        }, {
            userId: number;
            estimatedHours: number | null;
            specialtyId?: number | null | undefined;
        }>, "many">, {
            userId: number;
            estimatedHours: number | null;
            specialtyId?: number | null | undefined;
        }[], {
            userId: number;
            estimatedHours: number | null;
            specialtyId?: number | null | undefined;
        }[]>>;
    }, "strip", z.ZodTypeAny, {
        cantidad: number;
        precioUnitario: number;
        estadoOperativo: "pendiente" | "completado" | "omitido" | "en_proceso";
        descripcion: string;
        unidadMedida: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio";
        tipoLinea: "parte" | "estandar" | "especifico";
        division?: "DP" | "ACC" | "MEC" | undefined;
        subtipo?: "estandar" | "especifico" | "servicio_dp" | "en_stock" | "a_pedido" | undefined;
        id?: number | undefined;
        descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
        descuentoValor?: number | undefined;
        dpPricing?: {
            bodyTypeId: string;
            scope: "piece" | "global";
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            damageLevelId?: string | undefined;
        } | undefined;
        catalogItemId?: number | null | undefined;
        esAPedido?: boolean | undefined;
        horasHombreEstimadas?: number | null | undefined;
        notasOperativas?: string | null | undefined;
        assignedUserId?: number | null | undefined;
        teamMembers?: {
            userId: number;
            estimatedHours: number | null;
            specialtyId?: number | null | undefined;
        }[] | undefined;
    }, {
        descripcion: string;
        cantidad?: number | undefined;
        precioUnitario?: number | undefined;
        division?: "DP" | "ACC" | "MEC" | undefined;
        subtipo?: "estandar" | "especifico" | "servicio_dp" | "en_stock" | "a_pedido" | undefined;
        id?: number | undefined;
        descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
        descuentoValor?: number | undefined;
        estadoOperativo?: "pendiente" | "completado" | "omitido" | "en_proceso" | undefined;
        unidadMedida?: "unidad" | "litro" | "mililitro" | "kilogramo" | "juego" | "servicio" | undefined;
        dpPricing?: {
            bodyTypeId: string;
            operations: {
                operationId: string;
                descuentoTipo?: "porcentaje" | "fijo" | null | undefined;
                descuentoValor?: number | undefined;
            }[];
            configurationRevision: number;
            sizeId: string;
            pieceId?: string | undefined;
            positionId?: string | undefined;
            scope?: "piece" | "global" | undefined;
            damageLevelId?: string | undefined;
        } | undefined;
        catalogItemId?: number | null | undefined;
        tipoLinea?: "parte" | "estandar" | "especifico" | undefined;
        esAPedido?: boolean | undefined;
        horasHombreEstimadas?: unknown;
        notasOperativas?: string | null | undefined;
        assignedUserId?: number | null | undefined;
        teamMembers?: {
            userId: number;
            estimatedHours: number | null;
            specialtyId?: number | null | undefined;
        }[] | undefined;
    }>, "many">>;
    inspection: z.ZodOptional<z.ZodObject<{
        inventario: z.ZodDefault<z.ZodEffects<z.ZodArray<z.ZodEnum<["botiquin", "chaleco_reflectante", "extintor", "triangulo", "control_remoto", "manual", "radio", "usb", "rueda_repuesto", "llave_ruedas", "gata", "herramientas", "perno_seguridad", "enganche", "antena", "tapa_combustible", "tapas_ruedas", "limpiaparabrisas"]>, "many">, ("botiquin" | "chaleco_reflectante" | "extintor" | "triangulo" | "control_remoto" | "manual" | "radio" | "usb" | "rueda_repuesto" | "llave_ruedas" | "gata" | "herramientas" | "perno_seguridad" | "enganche" | "antena" | "tapa_combustible" | "tapas_ruedas" | "limpiaparabrisas")[], ("botiquin" | "chaleco_reflectante" | "extintor" | "triangulo" | "control_remoto" | "manual" | "radio" | "usb" | "rueda_repuesto" | "llave_ruedas" | "gata" | "herramientas" | "perno_seguridad" | "enganche" | "antena" | "tapa_combustible" | "tapas_ruedas" | "limpiaparabrisas")[]>>;
        nivelCombustible: z.ZodOptional<z.ZodNullable<z.ZodEnum<["vacio", "cuarto", "medio", "tres_cuartos", "lleno"]>>>;
        llantaDelanteraIzquierda: z.ZodOptional<z.ZodNullable<z.ZodEnum<["no_revisado", "bueno", "regular", "desgaste_severo", "baja_presion"]>>>;
        llantaDelanteraDerecha: z.ZodOptional<z.ZodNullable<z.ZodEnum<["no_revisado", "bueno", "regular", "desgaste_severo", "baja_presion"]>>>;
        llantaTraseraIzquierda: z.ZodOptional<z.ZodNullable<z.ZodEnum<["no_revisado", "bueno", "regular", "desgaste_severo", "baja_presion"]>>>;
        llantaTraseraDerecha: z.ZodOptional<z.ZodNullable<z.ZodEnum<["no_revisado", "bueno", "regular", "desgaste_severo", "baja_presion"]>>>;
        objetosValor: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodString, string | null, string>>>;
        observaciones: z.ZodOptional<z.ZodNullable<z.ZodEffects<z.ZodString, string | null, string>>>;
    }, "strip", z.ZodTypeAny, {
        inventario: ("botiquin" | "chaleco_reflectante" | "extintor" | "triangulo" | "control_remoto" | "manual" | "radio" | "usb" | "rueda_repuesto" | "llave_ruedas" | "gata" | "herramientas" | "perno_seguridad" | "enganche" | "antena" | "tapa_combustible" | "tapas_ruedas" | "limpiaparabrisas")[];
        nivelCombustible?: "vacio" | "cuarto" | "medio" | "tres_cuartos" | "lleno" | null | undefined;
        llantaDelanteraIzquierda?: "no_revisado" | "bueno" | "regular" | "desgaste_severo" | "baja_presion" | null | undefined;
        llantaDelanteraDerecha?: "no_revisado" | "bueno" | "regular" | "desgaste_severo" | "baja_presion" | null | undefined;
        llantaTraseraIzquierda?: "no_revisado" | "bueno" | "regular" | "desgaste_severo" | "baja_presion" | null | undefined;
        llantaTraseraDerecha?: "no_revisado" | "bueno" | "regular" | "desgaste_severo" | "baja_presion" | null | undefined;
        objetosValor?: string | null | undefined;
        observaciones?: string | null | undefined;
    }, {
        inventario?: ("botiquin" | "chaleco_reflectante" | "extintor" | "triangulo" | "control_remoto" | "manual" | "radio" | "usb" | "rueda_repuesto" | "llave_ruedas" | "gata" | "herramientas" | "perno_seguridad" | "enganche" | "antena" | "tapa_combustible" | "tapas_ruedas" | "limpiaparabrisas")[] | undefined;
        nivelCombustible?: "vacio" | "cuarto" | "medio" | "tres_cuartos" | "lleno" | null | undefined;
        llantaDelanteraIzquierda?: "no_revisado" | "bueno" | "regular" | "desgaste_severo" | "baja_presion" | null | undefined;
        llantaDelanteraDerecha?: "no_revisado" | "bueno" | "regular" | "desgaste_severo" | "baja_presion" | null | undefined;
        llantaTraseraIzquierda?: "no_revisado" | "bueno" | "regular" | "desgaste_severo" | "baja_presion" | null | undefined;
        llantaTraseraDerecha?: "no_revisado" | "bueno" | "regular" | "desgaste_severo" | "baja_presion" | null | undefined;
        objetosValor?: string | null | undefined;
        observaciones?: string | null | undefined;
    }>>;
    descuentoTipo: z.ZodOptional<z.ZodNullable<z.ZodEnum<["porcentaje", "fijo"]>>>;
    descuentoValor: z.ZodOptional<z.ZodNumber>;
}, "descuentoTipo" | "descuentoValor" | "items"> & {
    itemAssignments: z.ZodOptional<z.ZodEffects<z.ZodArray<z.ZodObject<{
        quotationItemId: z.ZodNumber;
        teamMembers: z.ZodOptional<z.ZodEffects<z.ZodArray<z.ZodObject<{
            userId: z.ZodNumber;
            specialtyId: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
            estimatedHours: z.ZodNullable<z.ZodNumber>;
        }, "strict", z.ZodTypeAny, {
            userId: number;
            estimatedHours: number | null;
            specialtyId?: number | null | undefined;
        }, {
            userId: number;
            estimatedHours: number | null;
            specialtyId?: number | null | undefined;
        }>, "many">, {
            userId: number;
            estimatedHours: number | null;
            specialtyId?: number | null | undefined;
        }[], {
            userId: number;
            estimatedHours: number | null;
            specialtyId?: number | null | undefined;
        }[]>>;
        assignedUserId: z.ZodNullable<z.ZodNumber>;
    }, "strict", z.ZodTypeAny, {
        assignedUserId: number | null;
        quotationItemId: number;
        teamMembers?: {
            userId: number;
            estimatedHours: number | null;
            specialtyId?: number | null | undefined;
        }[] | undefined;
    }, {
        assignedUserId: number | null;
        quotationItemId: number;
        teamMembers?: {
            userId: number;
            estimatedHours: number | null;
            specialtyId?: number | null | undefined;
        }[] | undefined;
    }>, "many">, {
        assignedUserId: number | null;
        quotationItemId: number;
        teamMembers?: {
            userId: number;
            estimatedHours: number | null;
            specialtyId?: number | null | undefined;
        }[] | undefined;
    }[], {
        assignedUserId: number | null;
        quotationItemId: number;
        teamMembers?: {
            userId: number;
            estimatedHours: number | null;
            specialtyId?: number | null | undefined;
        }[] | undefined;
    }[]>>;
}, "strict", z.ZodTypeAny, {
    vehicleId: number;
    fechaIngreso?: string | null | undefined;
    clientId?: number | null | undefined;
    descripcion?: string | null | undefined;
    emailPhotoSlots?: ("frontal" | "trasera" | "lateral_izquierdo" | "lateral_derecho" | "frontal_izquierdo" | "frontal_derecho" | "trasero_izquierdo" | "trasero_derecho" | "interior")[] | undefined;
    contactClientId?: number | null | undefined;
    billingClientId?: number | null | undefined;
    billing?: {
        tipo: "cliente" | "empresa";
        nombre: string;
        email?: string | null | undefined;
        rut?: string | null | undefined;
        telefono?: string | null | undefined;
        direccion?: string | null | undefined;
        region?: string | null | undefined;
        comuna?: string | null | undefined;
    } | undefined;
    assignedMechanicId?: number | null | undefined;
    kilometrajeIngreso?: number | null | undefined;
    fechaEntrega?: string | null | undefined;
    inspection?: {
        inventario: ("botiquin" | "chaleco_reflectante" | "extintor" | "triangulo" | "control_remoto" | "manual" | "radio" | "usb" | "rueda_repuesto" | "llave_ruedas" | "gata" | "herramientas" | "perno_seguridad" | "enganche" | "antena" | "tapa_combustible" | "tapas_ruedas" | "limpiaparabrisas")[];
        nivelCombustible?: "vacio" | "cuarto" | "medio" | "tres_cuartos" | "lleno" | null | undefined;
        llantaDelanteraIzquierda?: "no_revisado" | "bueno" | "regular" | "desgaste_severo" | "baja_presion" | null | undefined;
        llantaDelanteraDerecha?: "no_revisado" | "bueno" | "regular" | "desgaste_severo" | "baja_presion" | null | undefined;
        llantaTraseraIzquierda?: "no_revisado" | "bueno" | "regular" | "desgaste_severo" | "baja_presion" | null | undefined;
        llantaTraseraDerecha?: "no_revisado" | "bueno" | "regular" | "desgaste_severo" | "baja_presion" | null | undefined;
        objetosValor?: string | null | undefined;
        observaciones?: string | null | undefined;
    } | undefined;
    itemAssignments?: {
        assignedUserId: number | null;
        quotationItemId: number;
        teamMembers?: {
            userId: number;
            estimatedHours: number | null;
            specialtyId?: number | null | undefined;
        }[] | undefined;
    }[] | undefined;
}, {
    vehicleId: number;
    fechaIngreso?: string | null | undefined;
    clientId?: number | null | undefined;
    descripcion?: string | null | undefined;
    emailPhotoSlots?: ("frontal" | "trasera" | "lateral_izquierdo" | "lateral_derecho" | "frontal_izquierdo" | "frontal_derecho" | "trasero_izquierdo" | "trasero_derecho" | "interior")[] | undefined;
    contactClientId?: number | null | undefined;
    billingClientId?: number | null | undefined;
    billing?: {
        tipo: "cliente" | "empresa";
        nombre: string;
        email?: string | null | undefined;
        rut?: string | null | undefined;
        telefono?: string | null | undefined;
        direccion?: string | null | undefined;
        region?: string | null | undefined;
        comuna?: string | null | undefined;
    } | undefined;
    assignedMechanicId?: number | null | undefined;
    kilometrajeIngreso?: number | null | undefined;
    fechaEntrega?: string | null | undefined;
    inspection?: {
        inventario?: ("botiquin" | "chaleco_reflectante" | "extintor" | "triangulo" | "control_remoto" | "manual" | "radio" | "usb" | "rueda_repuesto" | "llave_ruedas" | "gata" | "herramientas" | "perno_seguridad" | "enganche" | "antena" | "tapa_combustible" | "tapas_ruedas" | "limpiaparabrisas")[] | undefined;
        nivelCombustible?: "vacio" | "cuarto" | "medio" | "tres_cuartos" | "lleno" | null | undefined;
        llantaDelanteraIzquierda?: "no_revisado" | "bueno" | "regular" | "desgaste_severo" | "baja_presion" | null | undefined;
        llantaDelanteraDerecha?: "no_revisado" | "bueno" | "regular" | "desgaste_severo" | "baja_presion" | null | undefined;
        llantaTraseraIzquierda?: "no_revisado" | "bueno" | "regular" | "desgaste_severo" | "baja_presion" | null | undefined;
        llantaTraseraDerecha?: "no_revisado" | "bueno" | "regular" | "desgaste_severo" | "baja_presion" | null | undefined;
        objetosValor?: string | null | undefined;
        observaciones?: string | null | undefined;
    } | undefined;
    itemAssignments?: {
        assignedUserId: number | null;
        quotationItemId: number;
        teamMembers?: {
            userId: number;
            estimatedHours: number | null;
            specialtyId?: number | null | undefined;
        }[] | undefined;
    }[] | undefined;
}>;
export type QuotationItemInput = z.infer<typeof quotationItemInputSchema>;
export type CreateQuotationInput = z.infer<typeof createQuotationSchema>;
export type UpdateQuotationInput = z.infer<typeof updateQuotationSchema>;
export type QuotationQueryInput = z.infer<typeof quotationQuerySchema>;
export type ConvertQuotationInput = z.infer<typeof convertQuotationToWorkOrderSchema>;
