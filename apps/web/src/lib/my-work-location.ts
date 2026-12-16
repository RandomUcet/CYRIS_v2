import { MyWorkKindSchema, MyWorkQuerySchema, MyWorkViewSchema, type MyWorkKind, type MyWorkView } from '@cyris/contracts';

type SearchParams = Pick<URLSearchParams, 'get'>;

export interface MyWorkLocation {
  view: MyWorkView;
  unitId: string;
  page: number;
  kind: MyWorkKind | '';
}

export function readMyWorkLocation(search: SearchParams): MyWorkLocation {
  const view = MyWorkViewSchema.safeParse(search.get('view'));
  const unitId = MyWorkQuerySchema.shape.unitId.safeParse(search.get('unitId'));
  const kind = MyWorkKindSchema.safeParse(search.get('kind'));
  const page = Number(search.get('page'));

  return {
    view: view.data ?? 'personal',
    unitId: view.data === 'unit' ? unitId.data ?? '' : '',
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
    kind: kind.data ?? '',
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

export function myWorkDetailReturnHref(eventId: string, search: SearchParams): string | null {
  return search.get('from') === 'my-work' ? myWorkHref(eventId, readMyWorkLocation(search)) : null;
}

export const myWorkReturnLabel = {
  cs: 'Zpět do přehledu Moje práce',
  en: 'Back to My Work',
  de: 'Zurück zu „Meine Aufgaben“',
  pl: 'Wróć do Mojej pracy',
} as const;

function locationParams({ view, unitId, page, kind }: MyWorkLocation): URLSearchParams {
  const query = new URLSearchParams();
  if (view !== 'personal') query.set('view', view);
  if (view === 'unit' && unitId) query.set('unitId', unitId);
  if (kind) query.set('kind', kind);
  if (page > 1) query.set('page', String(page));
  return query;
}
