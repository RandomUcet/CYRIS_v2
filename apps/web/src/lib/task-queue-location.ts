export const TASK_QUICK_FILTERS = ['ALL', 'MINE', 'MY_TEAM', 'MY_SUBTEAM', 'UNASSIGNED', 'OPEN', 'BLOCKED', 'COMPLETED'] as const;
export type TaskQuickFilter = (typeof TASK_QUICK_FILTERS)[number];
const priorities = new Set(['LOW', 'NORMAL', 'HIGH', 'CRITICAL', 'URGENT']);
export const TASK_SEARCH_MAX_LENGTH = 200;

export function taskQueueParams(input: { tab?: string | null; q?: string | null; priority?: string | null; deadline?: string | null }) {
  const params = new URLSearchParams();
  if (input.tab && input.tab !== 'ALL' && (TASK_QUICK_FILTERS as readonly string[]).includes(input.tab)) params.set('tab', input.tab);
  const query = input.q?.trim().slice(0, TASK_SEARCH_MAX_LENGTH);
  if (query) params.set('q', query);
  if (input.priority && priorities.has(input.priority)) params.set('priority', input.priority);
  if (input.deadline === 'overdue') params.set('deadline', input.deadline);
  return params;
}

export function taskQueueReturnHref(eventId: string, search: Pick<URLSearchParams, 'get'>) {
  const root = '/events/' + encodeURIComponent(eventId) + '/tasks';
  if (search.get('from') !== 'task-queue') return root;
  const query = taskQueueParams({ tab: search.get('tab'), q: search.get('q'), priority: search.get('priority'), deadline: search.get('deadline') });
  return query.size ? root + '?' + query.toString() : root;
}
