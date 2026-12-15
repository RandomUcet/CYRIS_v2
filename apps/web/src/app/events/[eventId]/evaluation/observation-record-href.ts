import type { EvaluationObservationRecordType } from '@cyris/contracts';

const observationRecordRoutes: Record<EvaluationObservationRecordType, string> = {
  evidence: 'evidence',
  incident: 'incidents',
  operational_task: 'tasks',
  case: 'cases',
};

export function observationRecordHref(eventId: string, type?: string, id?: string | null): string | null {
  if (!id || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return null;
  if (!type || !Object.hasOwn(observationRecordRoutes, type)) return null;
  return `/events/${eventId}/${observationRecordRoutes[type as EvaluationObservationRecordType]}/${id}`;
}
