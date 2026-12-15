import { DEFAULT_REGISTRY_PAGE_LIMIT, MAX_REGISTRY_PAGE_OFFSET } from '@cyris/contracts';

export function parseRegistryOffset(value: string | null) {
  if (!value || !/^[1-9][0-9]{0,5}$/.test(value)) return 0;
  const offset = Number(value);
  return offset <= MAX_REGISTRY_PAGE_OFFSET && offset % DEFAULT_REGISTRY_PAGE_LIMIT === 0 ? offset : 0;
}

type RegistryOrigin = {
  eventId: string; entityType: string; recordId: string; accountId?: string; previewId?: string;
};
type RegistryFilters = { q: string; provenance: string; offset: number };

function originKey(origin: RegistryOrigin) {
  return JSON.stringify([origin.eventId, origin.entityType, origin.recordId, origin.accountId, origin.previewId]);
}

// Keep only the most recent list navigation in memory, never in the record URL or storage.
let lastList: { key: string; filters: RegistryFilters } | undefined;

export function rememberRegistryList(origin: RegistryOrigin, filters: RegistryFilters) {
  lastList = origin.accountId ? { key: originKey(origin), filters } : undefined;
}

export function registryReturnHref(origin: RegistryOrigin, fromRegistry: boolean) {
  const params = new URLSearchParams();
  if (origin.entityType !== 'persons') params.set('tab', origin.entityType);
  if (fromRegistry && origin.accountId && lastList?.key === originKey(origin)) {
    const { q, provenance, offset } = lastList.filters;
    if (q) params.set('q', q);
    if (provenance) params.set('provenance', provenance);
    if (offset > 0) params.set('offset', String(offset));
  }
  const root = '/events/' + encodeURIComponent(origin.eventId) + '/registry';
  return params.size ? root + '?' + params.toString() : root;
}
