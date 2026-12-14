import { z } from 'zod';

import { rentalSignatureInputSchema } from './rental-contract.schema.js';
import { VEHICLE_INVENTORY_ITEMS } from '../constants/work-order-inspection.js';

const text = (max: number) => z.string().trim().max(max);
export const RENTAL_ACT_STAGES = ['entrega', 'devolucion'] as const;
export const RENTAL_ACT_INVENTORY = [...VEHICLE_INVENTORY_ITEMS, 'soat'] as const;
export const RENTAL_ACT_INVENTORY_LABELS: Record<(typeof RENTAL_ACT_INVENTORY)[number], string> = {
  botiquin: 'Botiquín', chaleco_reflectante: 'Chaleco reflectante', extintor: 'Extintor',
  triangulo: 'Triángulo', control_remoto: 'Control remoto', manual: 'Manual', radio: 'Radio',
  usb: 'USB', rueda_repuesto: 'Rueda de repuesto', llave_ruedas: 'Llave de ruedas', gata: 'Gata',
  herramientas: 'Herramientas', perno_seguridad: 'Perno de seguridad', enganche: 'Enganche',
  antena: 'Antena', tapa_combustible: 'Tapa de combustible', tapas_ruedas: 'Tapas de ruedas',
  limpiaparabrisas: 'Limpiaparabrisas', soat: 'SOAT / seguro obligatorio',
};
export type RentalActStage = typeof RENTAL_ACT_STAGES[number];
export const RENTAL_ACT_EXTRA_STATES = ['entregado', 'devuelto', 'faltante', 'observado'] as const;
export const RENTAL_ACT_EXTRA_STATE_LABELS = {
  entregado: 'Entregado', devuelto: 'Devuelto', faltante: 'Faltante', observado: 'Con observaciones',
} as const;
export const rentalActExtraSchema = z.object({
  id: text(60).min(1).regex(/^[A-Za-z0-9_-]+$/),
  nombre: text(120).min(1, 'Indica el nombre del extra'), cantidad: z.number().int().min(1).max(99),
  estado: z.enum(RENTAL_ACT_EXTRA_STATES), notas: text(500),
}).strict();
export const rentalActFieldsSchema = z.object({
  fecha: z.string().datetime().nullable(),
  kilometraje: z.number().int().min(0).max(9_999_999).nullable(),
  combustible: text(24), estadoGeneral: text(2000), observaciones: text(4000),
  entregadoPor: text(180), recibidoPor: text(180),
  responsableId: z.number().int().positive().optional(),
  inventario: z.array(z.enum(RENTAL_ACT_INVENTORY)).max(RENTAL_ACT_INVENTORY.length)
    .refine((items) => new Set(items).size === items.length, 'No repitas artículos del vehículo').optional(),
  extras: z.array(rentalActExtraSchema).max(60).refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length, 'No repitas los extras'),
}).strict();
export const rentalActWriteSchema = z.object({
  revision: z.number().int().nonnegative(), campos: rentalActFieldsSchema,
  expectedPhotoSlots: z.array(z.number().int().min(1).max(9)).max(9)
    .refine((slots) => new Set(slots).size === slots.length, 'No repitas las fotografías'),
}).strict();
export const rentalActConfirmSchema = z.object({ revision: z.number().int().nonnegative() }).strict();
export const rentalActSignatureSchema = rentalSignatureInputSchema;
export type RentalActSignatureInput = z.infer<typeof rentalActSignatureSchema>;
export type RentalActExtra = z.infer<typeof rentalActExtraSchema>;
export type RentalActFields = z.infer<typeof rentalActFieldsSchema>;
export type RentalActWrite = z.infer<typeof rentalActWriteSchema>;
export interface RentalActPhoto {
  slot: number; revision: number; mimeType: string; sizeBytes: number; url: string;
}
export interface RentalActSnapshot {
  codigo: string; patente: string; vehiculo: string; cliente: string; rut: string; email: string; telefono: string;
  retiroAt: string; devolucionAt: string; precioDiario: number; total: number; recargo: number; totalFinal: number;
  uf?: import('../utils/rental-duration.js').RentalUfSnapshot;
}
export interface RentalActDetail {
  reservationId: number; stage: RentalActStage; revision: number; estado: 'pendiente' | 'confirmada';
  campos: RentalActFields; expectedPhotoSlots: number[]; fotos: RentalActPhoto[];
  snapshot: RentalActSnapshot | null; confirmedAt: string | null; confirmedBy: number | null;
  firma?: { signedAt: string; nombre: string; sha256: string; url?: string };
  maxPhotos: number; maxFileSizeMb: number;
}
