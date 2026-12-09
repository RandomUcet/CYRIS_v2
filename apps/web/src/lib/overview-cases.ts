import type { CasePriority, CaseResponse } from '@cyris/contracts';

const activeStatuses = new Set(['OPEN', 'INVESTIGATING', 'PENDING', 'REFERRED']);
const priorityOrder: Record<CasePriority, number> = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };

function priorityRank(priority: string) {
  return Object.hasOwn(priorityOrder, priority) ? priorityOrder[priority as CasePriority] : 0;
}

/** Present urgent unresolved cases first; retain the API's recent-first order at equal priority. */
export function selectOverviewCases<T extends Pick<CaseResponse, 'status' | 'priority'>>(records: readonly T[]): T[] {
  return records
    .filter(({ status }) => activeStatuses.has(status))
    .sort((a, b) => priorityRank(b.priority) - priorityRank(a.priority))
    .slice(0, 5);
}
