import { LegalDateSchema, type LegalNoteCitation, type LegalProvisionRecord } from '@cyris/contracts';

type CitationLocation = Pick<LegalNoteCitation, 'act' | 'provision' | 'sourceId' | 'origin' | 'sha256'> & { asOf: string };

export function parseLegalCitation(query: Pick<URLSearchParams, 'get'>): CitationLocation | null {
  const act = query.get('act') ?? '';
  const provision = query.get('provision')?.trim() ?? '';
  const sourceId = query.get('sourceId') ?? '';
  const sha256 = query.get('sha256') ?? '';
  const origin = query.get('origin');
  const date = LegalDateSchema.safeParse(query.get('asOf'));
  if (!/^\d{1,5}\/\d{4}$/.test(act) || !provision || provision.length > 100 ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(sourceId) ||
      !/^[a-f0-9]{64}$/.test(sha256) || !date.success ||
      (origin !== 'OFFICIAL_GLOBAL_CORPUS' && origin !== 'EXERCISE_CURATED_OVERRIDE')) return null;
  return { act, provision, sourceId, sha256, origin, asOf: date.data };
}

export function legalCitationHref(eventId: string, citation: LegalNoteCitation, asOf: string) {
  const {act, provision, sourceId, origin, sha256} = citation;
  const query = new URLSearchParams({act, provision, sourceId, origin, sha256, asOf});
  return parseLegalCitation(query)
    ? '/events/' + encodeURIComponent(eventId) + '/legal-library/citation?' + query.toString()
    : null;
}

export function isCitedWording(record: LegalProvisionRecord, cite: CitationLocation, eventId: string) {
  return record.id === cite.sourceId && record.act === cite.act && record.provision === cite.provision &&
    record.origin === cite.origin && record.sha256 === cite.sha256 &&
    (record.origin === 'OFFICIAL_GLOBAL_CORPUS' ? record.eventId === null : record.eventId === eventId) &&
    typeof record.effectiveFrom === 'string' && record.effectiveFrom <= cite.asOf &&
    (record.effectiveTo === null || (typeof record.effectiveTo === 'string' && record.effectiveTo > cite.asOf)) &&
    typeof record.text === 'string' && record.text.trim().length > 0;
}
