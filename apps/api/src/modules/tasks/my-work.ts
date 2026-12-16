import type { MyWorkItem, MyWorkSort, MyWorkView } from '@cyris/contracts';

const TERMINAL_WORK_STATUSES = new Set([
  'COMPLETED', 'CANCELLED', 'APPROVED', 'REJECTED', 'FULFILLED', 'DECLINED', 'CLOSED', 'DECEASED',
]);

export function isActionableMyWorkItem(item: Pick<MyWorkItem, 'kind' | 'status'>): boolean {
  if(item.kind==='MEDICAL_ENCOUNTER')return ['RECEIVED','TRIAGED','UNDER_CARE','STABILIZED','TRANSFERRED'].includes(item.status);
  if(item.kind==='COURT_REQUEST')return item.status==='OPEN'||item.status==='IN_PROGRESS';
  return item.kind === 'TASK'
    ? !['COMPLETED', 'CANCELLED'].includes(item.status)
    : !['APPROVED', 'REJECTED', 'CANCELLED'].includes(item.status);
}

export function isMyWorkItemOverdue(item: Pick<MyWorkItem, 'dueAt' | 'status'>, nowMs = Date.now()): boolean {
  if (!item.dueAt || TERMINAL_WORK_STATUSES.has(item.status)) return false;
  const dueMs = Date.parse(item.dueAt);
  return Number.isFinite(dueMs) && dueMs < nowMs;
}

function priorityRank(item: Pick<MyWorkItem, 'priority' | 'status'>): number {
  if (item.status === 'BLOCKED' || item.priority === 'URGENT') return 0;
  if (item.priority === 'HIGH') return 1;
  if (item.priority === 'NORMAL' || !item.priority) return 2;
  return 3;
}

export function isMyWorkViewAllowed(
  view: MyWorkView,
  canViewUnit: boolean,
  canViewEvent: boolean,
  unitSelected: boolean,
  canApprove = false
): boolean {
  return view === 'personal' || view === 'requested' || view === 'completed' || (view === 'approval' && canApprove) ||
    (view === 'unit' && canViewUnit && unitSelected) ||
    (view === 'event' && canViewEvent);
}

export function sortAndPaginateMyWork(
  items: MyWorkItem[],
  page: number,
  limit: number,
  sortMode: MyWorkSort = 'updated',
  nowMs = Date.now(),
): { items: MyWorkItem[]; total: number } {
  const sorted = [...items].sort((a, b) => {
    if (sortMode === 'urgency') {
      const overdueDiff = (isMyWorkItemOverdue(a, nowMs) ? 0 : 1) - (isMyWorkItemOverdue(b, nowMs) ? 0 : 1);
      if (overdueDiff !== 0) return overdueDiff;
      const prioDiff = priorityRank(a) - priorityRank(b);
      if (prioDiff !== 0) return prioDiff;
      const aDue = a.dueAt ? Date.parse(a.dueAt) : Number.POSITIVE_INFINITY;
      const bDue = b.dueAt ? Date.parse(b.dueAt) : Number.POSITIVE_INFINITY;
      if (aDue !== bDue) return aDue - bDue;
    }
    const time = b.updatedAt.localeCompare(a.updatedAt);
    return time || b.id.localeCompare(a.id);
  });
  const start = (page - 1) * limit;
  return { items: sorted.slice(start, start + limit), total: sorted.length };
}
