import { MyWorkKindSchema, MyWorkQuerySchema, MyWorkSortSchema, MyWorkViewSchema, type MyWorkKind, type MyWorkSort, type MyWorkView } from '@cyris/contracts';

type SearchParams = Pick<URLSearchParams, 'get'>;

export interface MyWorkLocation {
  view: MyWorkView;
  unitId: string;
  page: number;
  kind: MyWorkKind | '';
  sort: MyWorkSort;
  q: string;
  overdueOnly: boolean;
  awaitingReceiptOnly?: boolean;
}

export function readMyWorkLocation(search: SearchParams): MyWorkLocation {
  const view = MyWorkViewSchema.safeParse(search.get('view'));
  const unitId = MyWorkQuerySchema.shape.unitId.safeParse(search.get('unitId'));
  const kind = MyWorkKindSchema.safeParse(search.get('kind'));
  const sort = MyWorkSortSchema.safeParse(search.get('sort'));
  const page = Number(search.get('page'));
  const q = (search.get('q') ?? '').trim().slice(0, 120);
  const rawOverdue = search.get('overdue');
  const rawAwaiting = search.get('awaitingReceipt');

  return {
    view: view.data ?? 'personal',
    unitId: view.data === 'unit' ? unitId.data ?? '' : '',
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
    kind: kind.data ?? '',
    sort: sort.data ?? 'urgency',
    q,
    overdueOnly: rawOverdue === '1' || rawOverdue === 'true',
    awaitingReceiptOnly: rawAwaiting === '1' || rawAwaiting === 'true',
  };
}

export function myWorkHref(eventId: string, location: MyWorkLocation): string {
  const query = locationParams(location).toString();
  return `/events/${eventId}/my-work${query ? '?' + query : ''}`;
}

export function taskFromMyWorkHref(eventId: string, taskId: string, location: MyWorkLocation): string {
  return detailFromMyWorkHref(eventId, 'tasks', taskId, location);
}

export function detailFromMyWorkHref(
  eventId: string,
  section: 'tasks' | 'lab' | 'forensics' | 'medical',
  id: string,
  location: MyWorkLocation,
): string {
  const query = locationParams(location);
  query.set('from', 'my-work');
  return `/events/${eventId}/${section}/${encodeURIComponent(id)}?${query}`;
}

export function courtRequestFromMyWorkHref(href: string, location: MyWorkLocation): string {
  if (!href.startsWith('/')) return href;
  const [pathAndHash, hash = ''] = href.split('#');
  const [pathname = '', existing = ''] = (pathAndHash ?? '').split('?');
  const query = new URLSearchParams(existing);
  const locParams = locationParams(location);
  locParams.forEach((value, key) => query.set(key, value));
  query.set('from', 'my-work');
  return `${pathname}?${query.toString()}${hash ? '#' + hash : ''}`;
}

export function myWorkDetailReturnHref(eventId: string, search: SearchParams): string | null {
  return search.get('from') === 'my-work' ? myWorkHref(eventId, readMyWorkLocation(search)) : null;
}

export const myWorkReturnLabel = {
  cs: 'Zpět do přehledu Moje práce',
  en: 'Back to My Work',
  de: 'Zurück zu „Meine Aufgaben“',
  pl: 'Wróć do Mojej pracy',
} as const;

function locationParams({ view, unitId, page, kind, sort, q, overdueOnly, awaitingReceiptOnly }: MyWorkLocation): URLSearchParams {
  const query = new URLSearchParams();
  if (view !== 'personal') query.set('view', view);
  if (view === 'unit' && unitId) query.set('unitId', unitId);
  if (kind) query.set('kind', kind);
  if (sort !== 'urgency') query.set('sort', sort);
  if (q.trim()) query.set('q', q.trim().slice(0, 120));
  if (overdueOnly) query.set('overdue', '1');
  if (awaitingReceiptOnly && view === 'requested') query.set('awaitingReceipt', '1');
  if (page > 1) query.set('page', String(page));
  return query;
}
