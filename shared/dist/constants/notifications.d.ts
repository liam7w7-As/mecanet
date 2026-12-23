export declare const NOTIFICATION_TYPES: readonly ["solicitud_creada", "solicitud_aprobada", "solicitud_rechazada", "repuesto_por_entregar", "repuesto_entregado", "traslado_solicitado", "pago_por_verificar", "pago_verificado", "pago_rechazado", "ot_estado_cambiado", "ot_entregada", "mecanico_asignado", "reingreso_creado", "fecha_entrega_vencida", "cotizacion_creada", "cotizacion_convertida", "acceso_compartido"];
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];
export declare const NOTIFICATION_LEVELS: readonly ["info", "warning", "critical"];
export type NotificationLevel = (typeof NOTIFICATION_LEVELS)[number];
/**
 * Destinatarios por tipo cuando el aviso es un broadcast por rol. El backend
 * resuelve los roles a usuarios concretos.
 *
 * Los tipos dirigidos a una sola persona se dejan vacíos a propósito: su
 * destinatario se calcula en el servicio (el solicitante, el mecánico
 * asignado) y se envía con `notifyUsers`. Una lista vacía hace que un
 * `notifyByType` accidental no notifique a nadie, en vez de repartir el aviso
 * entre todo el rol.
 */
export declare const NOTIFICATION_RECIPIENT_ROLES: Record<NotificationType, readonly string[]>;
