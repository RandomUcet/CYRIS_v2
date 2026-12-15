import type { OperationalTaskItem } from '@cyris/contracts';

export function isTaskOverdue(task: Pick<OperationalTaskItem, 'dueAt' | 'status'>, now: number): boolean {
  if (task.status === 'COMPLETED' || task.status === 'CANCELLED' || !task.dueAt) return false;
  const due = Date.parse(task.dueAt);
  return Number.isFinite(due) && due < now;
}
