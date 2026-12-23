import type { PendingWorkOrderPart, WorkOrderWorksheetItem } from '../../types/entities';
import type { WorkshopTimeEligibleItem } from '@unithor/shared';

export function partsMessage(parts: PendingWorkOrderPart[]) {
  const descriptions = parts.map((part) =>
    `${part.descripcion} (${part.entregadoBodega ? 'falta confirmar recepción' : 'pendiente de bodega'})`,
  );
  return `Espera repuestos · ${descriptions.join(', ')}`;
}

export const previousStage = 'Espera la etapa anterior';

export function timeBlockReason(item: WorkshopTimeEligibleItem, row?: WorkOrderWorksheetItem): string {
  if (item.pendingParts?.length) return partsMessage(item.pendingParts);
  if (row?.pendingParts?.length) return partsMessage(row.pendingParts);
  if (!item.blocked) return '';
  if (item.division === 'ACC') return 'Espera entrega y recepción en taller';
  return item.dpStageId || item.division === 'DP' ? previousStage : 'Espera recepción de repuestos';
}
