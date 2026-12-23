import type { WorkOrderWorksheetItem } from '../../types/entities';

export function assignedToService(
  item: WorkOrderWorksheetItem,
  userId: number,
  coordinator?: number | null,
  unfinishedOnly = false,
) {
  if (item.division === 'DP' || item.dpStages?.length) {
    return item.dpStages?.some((stage) =>
      stage.assignedUserId === userId && (!unfinishedOnly || stage.status !== 'completado'),
    ) ?? false;
  }
  if (item.assignments?.length || ('teamManaged' in item && item.teamManaged)) {
    return item.assignments?.some((member) =>
      member.active && member.userId === userId && (!unfinishedOnly || !member.completedAt),
    ) ?? false;
  }
  if (item.assignedUser) return item.assignedUser.id === userId;
  return item.canWork ?? coordinator === userId;
}

export function isArmador(item: WorkOrderWorksheetItem, userId: number) {
  return item.dpStages?.some((stage) =>
    stage.assignedUserId === userId && ['armador_desarme', 'armador_montaje'].includes(stage.stageKey),
  ) ?? false;
}
