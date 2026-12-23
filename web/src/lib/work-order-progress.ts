import { useEffect, useState } from 'react';

import type { WorkOrder, WorkOrderItem } from '../types/entities';
import type { WorkOrderStatus } from '@unithor/shared';

// ─── Card colour tier ────────────────────────────────────────────────────────
/**
 * Colour tier for a workshop card, evaluated by business rules:
 *
 * Priority (highest first):
 *  cancelada       → 'cancelled'   (grey)
 *  entregada       → 'delivered'   (dark-grey / black)
 *  finalizada + qualityApprovedAt → 'done' (dark green)
 *  esperando_repuesto → 'waiting'  (pulsing lemon yellow)
 *  finalizada without quality, or all measurable tasks completed → 'review'
 *  active > 30 d, real work < 48 h ago → 'warning' (static yellow)
 *  active > 30 d                  → 'danger'   (red)
 *  active > 20 d                  → 'warning'  (static yellow)
 *  active, progress < 100 %       → 'active'   (light green)
 *  fallback                       → 'neutral'
 */
export type CardColourTier =
  | 'done'
  | 'review'
  | 'active'
  | 'warning'
  | 'danger'
  | 'waiting'
  | 'delivered'
  | 'cancelled'
  | 'neutral';

const MS_PER_DAY = 86_400_000;

export const getCardColourTier = (
  workOrder: Pick<WorkOrder, 'estado' | 'fechaIngreso' | 'updatedAt' | 'items' | 'lastWorkActivityAt' | 'awaitingParts'> & { qualityApprovedAt?: string | null },
  now: number,
): CardColourTier => {
  const { estado, fechaIngreso, lastWorkActivityAt } = workOrder;

  if (estado === 'cancelada') return 'cancelled';
  if (estado === 'entregada') return 'delivered';
  if (estado === 'finalizada' && workOrder.qualityApprovedAt) return 'done';
  const progress = getWorkOrderProgress(workOrder);
  if (estado === 'esperando_repuesto' || (estado === 'en_progreso' && workOrder.awaitingParts)) return 'waiting';
  // A completed checklist still needs explicit quality confirmation.
  if (estado === 'finalizada' || (progress.total > 0 && progress.completed === progress.total)) return 'review';

  // For active orders (en_progreso) calculate elapsed days
  const start = fechaIngreso ? new Date(fechaIngreso).getTime() : null;
  if (!start || Number.isNaN(start)) return 'active';

  const elapsedDays = (now - start) / MS_PER_DAY;

  if (elapsedDays > 30) {
    const lastActivity = lastWorkActivityAt ? Date.parse(lastWorkActivityAt) : NaN;
    const sinceActivity = now - lastActivity;
    if (lastActivity >= start && sinceActivity >= 0 && sinceActivity < 2 * MS_PER_DAY) return 'warning';
    return 'danger';
  }

  if (elapsedDays > 20) return 'warning';

  return 'active';
};

export type ProgressTier = 'done' | 'review' | 'good' | 'mid' | 'low' | 'none' | 'neutral';

export interface WorkOrderProgress {
  total: number;
  completed: number;
  inProgress: number;
  pending: number;
  omitted: number;
  percent: number;
  tier: ProgressTier;
}

const isTerminalStatus = (estado: WorkOrderStatus): boolean =>
  estado === 'finalizada' || estado === 'entregada' || estado === 'cancelada';

/**
 * Progreso por tareas: los omitidos no penalizan (se excluyen del total).
 * Sin tareas medibles -> tier neutral (diagnóstico, sin color de avance).
 */
export const getWorkOrderProgress = (workOrder: Pick<WorkOrder, 'estado' | 'items'> & { qualityApprovedAt?: string | null }): WorkOrderProgress => {
  const items: WorkOrderItem[] = workOrder.items ?? [];
  const omitted = items.filter((item) => item.estadoOperativo === 'omitido').length;
  const measurable = items.filter((item) => item.estadoOperativo !== 'omitido');
  const completed = measurable.filter((item) => item.estadoOperativo === 'completado').length;
  const inProgress = measurable.filter((item) => item.estadoOperativo === 'en_proceso').length;
  const pending = measurable.filter((item) => item.estadoOperativo === 'pendiente').length;
  const total = measurable.length;
  // Reserve 100% for an actually completed checklist, including large orders.
  const percent = total === 0 ? 0 : completed === total ? 100 : Math.min(99, Math.round((completed / total) * 100));

  let tier: ProgressTier;
  if (workOrder.estado === 'cancelada') {
    tier = 'neutral';
  } else if (total === 0) {
    tier = 'neutral';
  } else if (percent >= 100) {
    tier = workOrder.qualityApprovedAt ? 'done' : 'review';
  } else if (percent >= 70) {
    tier = 'good';
  } else if (percent >= 30) {
    tier = 'mid';
  } else if (percent > 0) {
    tier = 'low';
  } else {
    tier = 'none';
  }

  return { total, completed, inProgress, pending, omitted, percent, tier };
};

export const PROGRESS_TIER_STYLES: Record<ProgressTier, { bar: string; ring: string; chip: string; label: string }> = {
  done: { bar: 'bg-brand-mint', ring: 'ring-brand-mint border-brand-line', chip: 'bg-brand-mintPale text-brand-mintInk', label: 'Listo para entregar' },
  review: { bar: 'bg-indigo-300', ring: 'ring-indigo-200 border-indigo-200', chip: 'bg-indigo-50 text-indigo-700', label: 'Pendiente de control de calidad' },
  good: { bar: 'bg-lime-500', ring: 'ring-lime-200 border-lime-200', chip: 'bg-lime-100 text-lime-800', label: 'Buen avance' },
  mid: { bar: 'bg-brand-gold', ring: 'ring-brand-line border-brand-line', chip: 'bg-brand-goldPale text-brand-goldInk', label: 'Avance medio' },
  low: { bar: 'bg-brand-coral', ring: 'ring-brand-line border-brand-coral/30', chip: 'bg-brand-coralPale text-brand-coralInk', label: 'Poco avance' },
  none: { bar: 'bg-brand-coralInk', ring: 'ring-brand-coral/40 border-brand-coral/40', chip: 'bg-brand-coralInk text-white', label: 'Sin iniciar' },
  neutral: { bar: 'bg-brand-line', ring: 'ring-brand-line border-brand-line', chip: 'bg-brand-pale text-brand-muted', label: 'Diagnóstico' },
};

export const TASK_DOT_STYLES: Record<string, string> = {
  pendiente: 'bg-brand-coral',
  en_proceso: 'bg-brand-gold',
  completado: 'bg-brand-mint',
  omitido: 'bg-brand-line',
};

const TERMINAL_FALLBACK_LABEL = 'Duración total';

interface ElapsedInfo {
  text: string;
  overdue: boolean;
  running: boolean;
}

/**
 * Reloj de taller: desde fechaIngreso hasta ahora (corriendo) o hasta
 * updatedAt cuando la OT está terminal (congelado). Si hay fechaEntrega
 * prometida y sigue activa vencida -> overdue para el chip de aviso.
 */
export const getElapsedInfo = (
  workOrder: Pick<WorkOrder, 'estado' | 'fechaIngreso' | 'fechaEntrega' | 'updatedAt'>,
  now: number,
): ElapsedInfo => {
  const start = workOrder.fechaIngreso ? new Date(workOrder.fechaIngreso).getTime() : null;
  if (!start || Number.isNaN(start)) {
    return { text: 'Sin hora de ingreso', overdue: false, running: false };
  }

  const terminal = isTerminalStatus(workOrder.estado);
  const end = terminal ? new Date(workOrder.updatedAt).getTime() : now;
  const safeEnd = Number.isNaN(end) ? now : Math.max(end, start);
  const diffMs = safeEnd - start;

  const minutes = Math.floor(diffMs / 60_000);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  let text: string;
  if (days > 0) {
    text = `${days}d ${hours % 24}h`;
  } else if (hours > 0) {
    text = `${hours}h ${minutes % 60}m`;
  } else {
    text = `${Math.max(minutes, 0)}m`;
  }
  text = terminal ? `${TERMINAL_FALLBACK_LABEL}: ${text}` : `En taller ${text}`;

  let overdue = false;
  if (!terminal && workOrder.fechaEntrega) {
    const promised = new Date(workOrder.fechaEntrega).getTime();
    overdue = !Number.isNaN(promised) && now > promised;
  }

  return { text, overdue, running: !terminal };
};

/** Reloj que se actualiza solo (cada minuto) para las cards. */
export const useNow = (intervalMs = 60_000): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
};
