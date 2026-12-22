type QueryLike = Pick<URLSearchParams, 'get'>;

export const LIST_STATE_KEYS = [
  'q',
  'status',
  'priority',
  'type',
  'category',
  'tab',
  'view',
  'unitId',
  'kind',
  'sort',
  'dir',
  'page',
  'overdue',
] as const;

export type ListStateKey = (typeof LIST_STATE_KEYS)[number];
const MAX_VALUE_LENGTH = 160;
const SCROLL_STORAGE_PREFIX = 'cyris.listScroll.v1:';
const FORBIDDEN_VALUE_PATTERN = /[\u0000-\u001f\u007f]|(?:bearer|token|password|secret)=/i;

export interface ListScrollScope {
  userId: string;
  viewAsId?: string | null;
  eventId: string;
  listKey: string;
  query: string;
}

/**
 * Serializes only whitelisted, bounded navigation/filter keys for safe return-to-list URLs.
 * Never persists draft text, secrets, or arbitrary caller-supplied parameters.
 */
export function serializeListState(
  values: Partial<Record<ListStateKey, string | number | boolean | null | undefined>>,
  allowedKeys: readonly ListStateKey[] = LIST_STATE_KEYS,
): URLSearchParams {
  const params = new URLSearchParams();
  for (const key of allowedKeys) {
    const raw = values[key];
    if (raw === null || raw === undefined || raw === '' || raw === false) continue;
    const str = raw === true ? '1' : String(raw).trim().slice(0, MAX_VALUE_LENGTH);
    if (!str || FORBIDDEN_VALUE_PATTERN.test(str)) continue;
    if (key === 'page' && (!/^[1-9][0-9]{0,4}$/.test(str) || str === '1')) continue;
    params.set(key, str);
  }
  return params;
}

export function buildDetailHrefWithReturn(
  detailPath: string,
  fromKey: string,
  values: Partial<Record<ListStateKey, string | number | boolean | null | undefined>>,
  allowedKeys: readonly ListStateKey[] = LIST_STATE_KEYS,
): string {
  const params = serializeListState(values, allowedKeys);
  if (!params.size) return detailPath;
  params.set('from', fromKey);
  return `${detailPath}${detailPath.includes('?') ? '&' : '?'}${params.toString()}`;
}

export function resolveSafeReturnHref(
  baseListPath: string,
  fromKey: string,
  search: QueryLike,
  allowedKeys: readonly ListStateKey[] = LIST_STATE_KEYS,
): string {
  if (search.get('from') !== fromKey) return baseListPath;
  const collected: Partial<Record<ListStateKey, string | null>> = {};
  for (const key of allowedKeys) {
    collected[key] = search.get(key);
  }
  const params = serializeListState(collected, allowedKeys);
  return params.size ? `${baseListPath}?${params.toString()}` : baseListPath;
}

export function listScrollStorageKey(scope: ListScrollScope): string {
  const clean = (part: string) => part.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  const query = scope.query.trim().slice(0, 300);
  return `${SCROLL_STORAGE_PREFIX}${clean(scope.userId)}:${clean(scope.viewAsId || 'self')}:${clean(scope.eventId)}:${clean(scope.listKey)}:${query}`;
}

export function saveListScrollPosition(scope: ListScrollScope, containerId = 'workspace-main'): void {
  if (typeof window === 'undefined' || !scope.userId || !scope.eventId) return;
  try {
    const el = document.getElementById(containerId);
    const scrollTop = el ? el.scrollTop : window.scrollY;
    if (Number.isFinite(scrollTop) && scrollTop >= 0) {
      window.sessionStorage.setItem(listScrollStorageKey(scope), String(Math.round(scrollTop)));
    }
  } catch {
    // Ignore storage quota/privacy mode failures.
  }
}

export function restoreListScrollPosition(scope: ListScrollScope, containerId = 'workspace-main'): number | null {
  if (typeof window === 'undefined' || !scope.userId || !scope.eventId) return null;
  try {
    const raw = window.sessionStorage.getItem(listScrollStorageKey(scope));
    if (!raw) return null;
    const pos = Number(raw);
    if (!Number.isFinite(pos) || pos < 0 || pos > 200_000) return null;
    const el = document.getElementById(containerId);
    if (el) el.scrollTop = pos;
    else window.scrollTo(0, pos);
    return pos;
  } catch {
    return null;
  }
}
