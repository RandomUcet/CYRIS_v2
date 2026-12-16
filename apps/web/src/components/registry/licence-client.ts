import { readViewAs, VIEW_AS_INVALID_EVENT } from '@/lib/view-as';
import type { LicenceDossierData, LicenceStatusValue } from './licence-view-model';

export interface LicenceApiResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

async function licenceRequest<T>(
  path: string,
  init?: RequestInit
): Promise<LicenceApiResult<T>> {
  const headers = new Headers(init?.headers);
  let preview: ReturnType<typeof readViewAs> = null;
  try {
    preview = readViewAs();
  } catch {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(VIEW_AS_INVALID_EVENT));
    }
    return { ok: false, error: 'Invalid preview session' };
  }
  if (preview) {
    headers.set('X-Cyris-View-As', preview.id);
  }
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  try {
    const response = await fetch(`/api${path}`, {
      ...init,
      headers,
      credentials: 'include',
      cache: 'no-store',
    });

    if (preview && response.status === 403) {
      const errBody = await response.clone().json().catch(() => null);
      if (errBody?.code === 'VIEW_AS_INVALID' && typeof window !== 'undefined') {
        window.dispatchEvent(new Event(VIEW_AS_INVALID_EVENT));
      }
    }

    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        ok: false,
        error:
          (typeof body?.message === 'string' && body.message) ||
          (Array.isArray(body?.message) ? body.message.join(', ') : null) ||
          `HTTP ${response.status}`,
      };
    }

    return { ok: true, data: body as T };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error',
    };
  }
}

export function fetchLicenceDossier(
  eventId: string,
  licenceId: string,
  signal?: AbortSignal
): Promise<LicenceApiResult<LicenceDossierData>> {
  return licenceRequest<LicenceDossierData>(
    `/events/${encodeURIComponent(eventId)}/registry/licences/${encodeURIComponent(licenceId)}/dossier`,
    { method: 'GET', signal }
  );
}

export function transitionLicenceStatus(
  eventId: string,
  licenceId: string,
  payload: { status: LicenceStatusValue; reason?: string }
): Promise<LicenceApiResult<LicenceDossierData>> {
  return licenceRequest<LicenceDossierData>(
    `/events/${encodeURIComponent(eventId)}/registry/licences/${encodeURIComponent(licenceId)}/transition`,
    { method: 'POST', body: JSON.stringify(payload) }
  );
}

export function reassignLicencePrincipals(
  eventId: string,
  licenceId: string,
  payload: { holderId?: string; issuerId?: string; reason: string }
): Promise<LicenceApiResult<LicenceDossierData>> {
  return licenceRequest<LicenceDossierData>(
    `/events/${encodeURIComponent(eventId)}/registry/licences/${encodeURIComponent(licenceId)}/reassign`,
    { method: 'POST', body: JSON.stringify(payload) }
  );
}

export function addLicenceObjectLink(
  eventId: string,
  licenceId: string,
  payload: {
    targetResourceId: string;
    relationshipType: 'AUTHORIZES' | 'LICENSED_FOR' | 'SUPPORTED_BY' | 'RELATED_TO';
    note?: string;
  }
): Promise<LicenceApiResult<LicenceDossierData>> {
  return licenceRequest<LicenceDossierData>(
    `/events/${encodeURIComponent(eventId)}/registry/licences/${encodeURIComponent(licenceId)}/links`,
    { method: 'POST', body: JSON.stringify(payload) }
  );
}

export function renewLicence(
  eventId: string,
  licenceId: string,
  payload: { validUntil: string; reason?: string }
): Promise<LicenceApiResult<LicenceDossierData>> {
  return licenceRequest<LicenceDossierData>(
    `/events/${encodeURIComponent(eventId)}/registry/licences/${encodeURIComponent(licenceId)}/renew`,
    { method: 'POST', body: JSON.stringify(payload) }
  );
}

export function unlinkLicenceObject(
  eventId: string,
  licenceId: string,
  relationshipId: string
): Promise<LicenceApiResult<LicenceDossierData>> {
  return licenceRequest<LicenceDossierData>(
    `/events/${encodeURIComponent(eventId)}/registry/licences/${encodeURIComponent(licenceId)}/links/${encodeURIComponent(relationshipId)}`,
    { method: 'DELETE' }
  );
}
