import { z } from 'zod';

import { rentalDiscountRuleSchema, rentalDiscountSchema } from './rental-discount.schema.js';
import { workshopDateSchema } from './workshop-personnel.schema.js';

export const RENTAL_STATES = ['pendiente', 'activo', 'cancelado', 'vencido', 'devuelto'] as const;
export type RentalState = (typeof RENTAL_STATES)[number];
export const RENTAL_STATE_LABELS: Record<RentalState, string> = {
  pendiente: 'Pendiente', activo: 'Activo', cancelado: 'Cancelado', vencido: 'Vencido', devuelto: 'Devuelto',
};
export const RENTAL_TIMEZONE = 'America/Santiago';
export const RENTAL_NO_SHOW_MS = 2 * 60 * 60 * 1000;
export const RENTAL_RETURN_GRACE_MS = 60 * 60 * 1000;
export const RENTAL_RETURN_HALF_DAY_LIMIT_MS = 3 * RENTAL_RETURN_GRACE_MS;

const amount = z.number().int('Ingresa un monto en pesos').nonnegative().max(999_999_999);
export const rentalUfAmountSchema = z.number().finite().nonnegative().max(99_999.99)
  .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, 'Usa como máximo dos decimales de UF');
const id = z.number().int().positive();
const location = z.string().trim().min(1, 'Indica el lugar').max(180);
const instant = z.string().datetime();
export const RENTAL_FEE_LABELS = {
  seguro: 'Seguro',
  extra: 'Extra',
  entrega: 'Entrega fuera de central',
  devolucion: 'Devolución fuera de central',
} as const;
export type RentalFee = keyof typeof RENTAL_FEE_LABELS;
export const RENTAL_FEES = ['seguro', 'extra', 'entrega', 'devolucion'] as const;
export const RENTAL_LOCATION_SCHEDULES = ['normal', 'fueraHorario', 'feriado'] as const;
export type RentalLocationSchedule = (typeof RENTAL_LOCATION_SCHEDULES)[number];
export const RENTAL_VEHICLE_SIZES = ['S', 'M', 'L', 'XL'] as const;
export const rentalCategoryFilterSchema = z.string().trim().min(1).max(60).regex(/^[a-z0-9_-]+$/).optional();
export type RentalVehicleSize = (typeof RENTAL_VEHICLE_SIZES)[number];
const rateTier = z.object({ desdeDias: z.number().int().min(1).max(3650), hastaDias: z.number().int().min(1).max(3650).nullable(), precioDiario: amount.min(1) }).strict();

export const rentalTariffSchema = z.object({
  tipoVehiculo: z.string().trim().min(1, 'Indica el tipo de vehículo').max(80),
  tamano: z.enum(RENTAL_VEHICLE_SIZES).nullable().optional(),
  precioDiario: amount.min(1, 'Ingresa una tarifa diaria mayor a cero'),
  precioSemanal: amount.nullable().optional(),
  precioMensualUF: rentalUfAmountSchema.nullable().optional(),
  seguro: amount,
  extra: amount,
  entrega: amount,
  devolucion: amount,
  conceptos: z.record(z.string().max(60).regex(/^[a-z0-9_-]+$/), amount).optional(),
  // Datos efectivos de la tarifa central aplicada. No se guardan como tarifa histórica.
  tarifaId: z.string().trim().max(60).regex(/^[a-z0-9_-]+$/).nullable().optional(),
  tarifaNombre: z.string().trim().max(120).nullable().optional(),
  tarifaNota: z.string().trim().max(300).nullable().optional(),
  tarifaModo: z.enum(['auto', 'fija', 'propia']).optional(),
  incluidos: z.array(z.string().max(60).regex(/^[a-z0-9_-]+$/)).max(60).optional(),
  esExcepcion: z.boolean().optional(),
  precioDiarioExcepcion: z.boolean().optional(),
  conceptosExcepcion: z.array(z.string().max(60).regex(/^[a-z0-9_-]+$/)).max(60).optional(),
  categoriaRentacar: z.string().max(60).regex(/^[a-z0-9_-]+$/).nullable().optional(),
  categoriaRentacarNombre: z.string().max(100).nullable().optional(),
  tramos: z.array(rateTier).max(30).optional(),
  descuentos: z.array(rentalDiscountRuleSchema).max(30).optional(),
  precioBase: amount.min(1).optional(), factor: z.number().positive().max(100).optional(),
  seguroIncluidoId: z.string().max(60).regex(/^[a-z0-9_-]+$/).nullable().optional(),
  seguroObligatorio: z.boolean().optional(),
});

export const createRentalReservationSchema = z.object({
  requestId: z.string().uuid(),
  fleetVehicleId: id,
  clientId: id.nullable(),
  nombre: z.string().trim().min(1, 'Indica el nombre del cliente').max(180),
  rut: z.string().trim().max(20),
  email: z.string().trim().email('Ingresa un correo válido').max(180),
  telefono: z.string().trim().max(30),
  retiroAt: instant,
  devolucionAt: instant,
  lugarRetiro: location,
  lugarDevolucion: location,
  precioDiario: amount.min(1, 'Ingresa una tarifa diaria mayor a cero'),
  descuento: rentalDiscountSchema.nullable().optional(),
  cargos: z.array(z.enum(RENTAL_FEES)).max(RENTAL_FEES.length)
    .refine((cargos) => new Set(cargos).size === cargos.length, 'Revisa los cargos seleccionados'),
  seguroId: z.string().trim().min(1).max(60).regex(/^[a-z0-9_-]+$/).nullable().optional(),
  extras: z.array(z.object({ conceptoId: z.string().min(1).max(60).regex(/^[a-z0-9_-]+$/), cantidad: z.number().int().min(1).max(99) }).strict()).max(60)
    .refine((entries) => new Set(entries.map((entry) => entry.conceptoId)).size === entries.length, 'No repitas los extras').optional(),
  configurationRevision: z.number().int().positive().optional(),
  tariffRevision: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  lugarRetiroId: z.string().max(60).nullable().optional(),
  lugarDevolucionId: z.string().max(60).nullable().optional(),
  horarioRetiro: z.enum(RENTAL_LOCATION_SCHEDULES).optional(),
  horarioDevolucion: z.enum(RENTAL_LOCATION_SCHEDULES).optional(),
  fechaUfPresupuesto: workshopDateSchema.optional(),
  notas: z.string().trim().max(2000),
}).refine((value) => Date.parse(value.devolucionAt) > Date.parse(value.retiroAt), {
  path: ['devolucionAt'], message: 'La devolución debe ser posterior al retiro',
});

export const rentalDepositSchema = z.object({
  monto: amount.min(1, 'Ingresa el monto del depósito'),
  banco: z.string().trim().min(1, 'Indica el banco').max(80),
  referencia: z.string().trim().min(1, 'Indica el número de transacción').max(100),
});

export const rentalDepositDecisionSchema = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('confirmar') }),
  z.object({ decision: z.literal('rechazar'), motivo: z.string().trim().min(1).max(300) }),
]);

export const rentalReturnSchema = z.object({
  devueltoAt: instant.optional(),
  notas: z.string().trim().max(500, 'Las observaciones admiten hasta 500 caracteres').default(''),
}).default({});

export const rentalReservationQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  categoriaRentacar: rentalCategoryFilterSchema,
  estado: z.enum(RENTAL_STATES).optional(),
  modelo: z.string().trim().max(161).optional(),
  tamano: z.enum(RENTAL_VEHICLE_SIZES).optional(),
  tipoVehiculo: z.string().trim().min(1).max(80).optional(),
  etapa: z.enum(['sin_entregar', 'en_arriendo', 'devuelto']).optional(),
  fechaDesde: workshopDateSchema.optional(),
  fechaHasta: workshopDateSchema.optional(),
  retiroDesde: workshopDateSchema.optional(),
  retiroHasta: workshopDateSchema.optional(),
  devolucionDesde: workshopDateSchema.optional(),
  devolucionHasta: workshopDateSchema.optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
});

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
  exoneracion?: { monto: number; motivo: string; autorizadoPor: number; autorizadoAt: string };
}

export const getRentalSurcharge = (planned: Date, actual: Date, dailyRate: number): RentalSurcharge => {
  const atrasoMs = Math.max(0, actual.getTime() - planned.getTime());
  const horasCobradas = atrasoMs <= RENTAL_RETURN_GRACE_MS ? 0 :
    atrasoMs <= RENTAL_RETURN_HALF_DAY_LIMIT_MS ? 12 : 24;
  return { atrasoMs, horasCobradas, recargo: Math.round(dailyRate * horasCobradas / 24) };
};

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

export type RentalBookingDetails = Pick<CreateRentalReservation,
  'nombre' | 'rut' | 'email' | 'telefono' | 'lugarRetiro' | 'lugarDevolucion' | 'precioDiario' | 'notas'
> & {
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
  impuestos?: { neto: number; iva: number; total: number };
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

export const getRentalDays = (start: Date, end: Date): number =>
  Math.max(0, Math.ceil((end.getTime() - start.getTime()) / 86_400_000));

const rentalClock = new Intl.DateTimeFormat('en-CA', {
  timeZone: RENTAL_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
export const toRentalLocalTime = (date: Date): string => {
  const parts = Object.fromEntries(rentalClock.formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
};

/** Resolve Santiago wall time consistently across operation devices and the API. */
export const fromRentalLocalTime = (value: string): Date | null => {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const wall = Date.parse(`${value}:00Z`);
  if (!Number.isFinite(wall)) return null;
  for (const hours of [-36, 36]) {
    const probe = wall + hours * 3_600_000;
    const offset = Date.parse(`${toRentalLocalTime(new Date(probe))}:00Z`) - probe;
    const candidate = new Date(wall - offset);
    if (toRentalLocalTime(candidate) === value) return candidate;
  }
  return null;
};
