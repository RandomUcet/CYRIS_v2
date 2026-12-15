export const TASK_QUICK_FILTERS = ['ALL', 'MINE', 'MY_TEAM', 'MY_SUBTEAM', 'UNASSIGNED', 'OPEN', 'BLOCKED', 'COMPLETED'] as const;
export type TaskQuickFilter = (typeof TASK_QUICK_FILTERS)[number];
const priorities = new Set(['LOW', 'NORMAL', 'HIGH', 'CRITICAL', 'URGENT']);
export const TASK_SEARCH_MAX_LENGTH = 200;

export function parseTaskQueuePage(value?: string | null): number {
  return value && /^[1-9][0-9]{0,4}$/.test(value) ? Number(value) : 1;
}

export function taskQueueParams(input: { tab?: string | null; q?: string | null; priority?: string | null; deadline?: string | null; page?: string | null }) {
  const params = new URLSearchParams();
  if (input.tab && input.tab !== 'ALL' && (TASK_QUICK_FILTERS as readonly string[]).includes(input.tab)) params.set('tab', input.tab);
  const query = input.q?.trim().slice(0, TASK_SEARCH_MAX_LENGTH);
  if (query) params.set('q', query);
  if (input.priority && priorities.has(input.priority)) params.set('priority', input.priority);
  if (input.deadline === 'overdue') params.set('deadline', input.deadline);
  const page = parseTaskQueuePage(input.page);
  if (page > 1) params.set('page', String(page));
  return params;
}

export function taskQueueReturnHref(eventId: string, search: Pick<URLSearchParams, 'get'>) {
  const root = '/events/' + encodeURIComponent(eventId) + '/tasks';
  if (search.get('from') !== 'task-queue') return root;
  const query = taskQueueParams({ tab: search.get('tab'), q: search.get('q'), priority: search.get('priority'), deadline: search.get('deadline'), page: search.get('page') });
  return query.size ? root + '?' + query.toString() : root;
}
