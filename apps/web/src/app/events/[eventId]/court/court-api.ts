import { readViewAs, VIEW_AS_INVALID_EVENT } from '@/lib/view-as';
import type { Charge, UpdateChargeStatusRequest } from '@cyris/contracts';
import type {
  CourtAuditEntryView,
  CourtDisclosureView,
  CourtPrintableReportView,
} from './court-workspace-model';

const API_BASE =
  typeof window !== 'undefined'
    ? '/api'
    : (process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000').replace(/\/+$/, '');

async function courtRequest<T>(
  path: string,
  init?: RequestInit
): Promise<{ ok: boolean; status?: number; data?: T; error?: string }> {
  try {
    const headers = new Headers(init?.headers);
    let preview = null;
    try {
      preview = readViewAs();
    } catch {
      if (typeof window !== 'undefined') window.dispatchEvent(new Event(VIEW_AS_INVALID_EVENT));
      return { ok: false, error: 'Invalid preview context.' };
    }
    if (preview) {
      headers.set('X-Cyris-View-As', preview.id);
    }
    const res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers,
      credentials: 'include',
      cache: 'no-store',
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      if (preview && res.status === 403 && body?.code === 'VIEW_AS_INVALID' && typeof window !== 'undefined') {
        window.dispatchEvent(new Event(VIEW_AS_INVALID_EVENT));
      }
      const message =
        typeof body?.message === 'string'
          ? body.message
          : Array.isArray(body?.message)
          ? body.message.join(', ')
          : `HTTP ${res.status}`;
      return { ok: false, status: res.status, error: message };
    }
    return { ok: true, data: body as T };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}

export const courtApi = {
  getAuditHistory(eventId: string, courtCaseId: string) {
    return courtRequest<CourtAuditEntryView[]>(
      `/events/${encodeURIComponent(eventId)}/court/${encodeURIComponent(courtCaseId)}/audit`
    );
  },
  listDisclosures(eventId: string, courtCaseId: string) {
    return courtRequest<CourtDisclosureView[]>(
      `/events/${encodeURIComponent(eventId)}/court/${encodeURIComponent(courtCaseId)}/disclosures`
    );
  },
  grantDisclosure(
    eventId: string,
    courtCaseId: string,
    payload: {
      resourceId: string;
      principalType: 'USER' | 'UNIT';
      principalId: string;
      reason: string;
    }
  ) {
    return courtRequest<CourtDisclosureView>(
      `/events/${encodeURIComponent(eventId)}/court/${encodeURIComponent(courtCaseId)}/disclosures`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
  },
  revokeDisclosure(
    eventId: string,
    courtCaseId: string,
    disclosureId: string,
    payload: {
      reason: string;
    }
  ) {
    return courtRequest<CourtDisclosureView>(
      `/events/${encodeURIComponent(eventId)}/court/${encodeURIComponent(courtCaseId)}/disclosures/${encodeURIComponent(disclosureId)}/revoke`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
  },
  updateChargeStatus(
    eventId: string,
    courtCaseId: string,
    chargeId: string,
    payload: UpdateChargeStatusRequest
  ) {
    return courtRequest<Charge>(
      `/events/${encodeURIComponent(eventId)}/court/${encodeURIComponent(courtCaseId)}/charges/${encodeURIComponent(chargeId)}/status`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
  },
  getPrintableReport(eventId: string, courtCaseId: string, signal?: AbortSignal) {
    return courtRequest<CourtPrintableReportView>(
      `/events/${encodeURIComponent(eventId)}/court/${encodeURIComponent(courtCaseId)}/report`,
      { signal }
    );
  },
};
