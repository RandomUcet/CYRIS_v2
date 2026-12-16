const statuses = new Set(['OPEN', 'INVESTIGATING', 'PENDING', 'REFERRED', 'CLOSED', 'ARCHIVED']);
const priorities = new Set(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']);
export const CASE_LIST_SEARCH_MAX = 200;

type CaseFilters = { q?: string | null; status?: string | null; priority?: string | null };

export function caseListParams(filters: CaseFilters) {
  const params = new URLSearchParams();
  const search = filters.q?.trim().slice(0, CASE_LIST_SEARCH_MAX);
  if (search) params.set('q', search);
  if (filters.status && statuses.has(filters.status)) params.set('status', filters.status);
  if (filters.priority && priorities.has(filters.priority)) params.set('priority', filters.priority);
  return params;
}

export function caseListHref(eventId: string, search: Pick<URLSearchParams, 'get'>) {
  const root = '/events/' + encodeURIComponent(eventId) + '/cases';
  if (search.get('from') !== 'case-list') return root;
  const filters = caseListParams({ q: search.get('q'), status: search.get('status'), priority: search.get('priority') });
  return filters.size ? root + '?' + filters.toString() : root;
}

export function caseHrefFromList(eventId: string, caseId: string, filters: CaseFilters) {
  const root = '/events/' + encodeURIComponent(eventId) + '/cases/' + encodeURIComponent(caseId);
  const params = caseListParams(filters);
  if (!params.size) return root;
  params.set('from', 'case-list');
  return root + '?' + params.toString();
}

type Query = Pick<URLSearchParams, 'get'>;

function filtersFromQuery(search: Query) {
  return { q: search.get('q'), status: search.get('status'), priority: search.get('priority') };
}

export function evidenceHrefFromCase(eventId: string, evidenceId: string, caseId: string, search: Query) {
  const root = '/events/' + encodeURIComponent(eventId) + '/evidence/' + encodeURIComponent(evidenceId);
  if (search.get('from') !== 'case-list') return root;
  const params = caseListParams(filtersFromQuery(search));
  if (!params.size) return root;
  params.set('from', 'case-list');
  params.set('sourceCase', caseId);
  return root + '?' + params.toString();
}

export function caseHrefFromEvidence(eventId: string, linkedCaseId: string, search: Query) {
  const filters = search.get('from') === 'case-list' && search.get('sourceCase') === linkedCaseId
    ? filtersFromQuery(search) : {};
  return caseHrefFromList(eventId, linkedCaseId, filters);
}
