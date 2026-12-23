import { Permissions, type PermissionKey } from '@cyris/shared';
import type { CourtCaseDetail, CourtRequestItem } from '@cyris/contracts';

export type DisclosableResourceType = 'evidence' | 'document' | 'lab_analysis' | 'forensic_analysis';

export const DISCLOSABLE_RESOURCE_PERMISSIONS: Readonly<Record<DisclosableResourceType, PermissionKey>> = {
  evidence: Permissions.EVIDENCE_READ,
  document: Permissions.DOCUMENT_READ,
  lab_analysis: Permissions.LAB_READ,
  forensic_analysis: Permissions.FORENSICS_READ,
};

export interface CreateCourtDisclosureRequest {
  resourceId: string;
  principalType: 'USER' | 'UNIT';
  principalId: string;
  reason: string;
}

export interface RevokeCourtDisclosureRequest {
  reason: string;
}

export type CourtDisclosureStatus = 'ACTIVE' | 'REVOKED' | 'HISTORICAL';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseCreateCourtDisclosure(
  body: unknown
): { ok: true; data: CreateCourtDisclosureRequest } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Invalid disclosure request payload' };
  }
  const raw = body as Record<string, unknown>;
  const resourceId = typeof raw.resourceId === 'string' ? raw.resourceId.trim() : '';
  const principalType = raw.principalType;
  const principalId = typeof raw.principalId === 'string' ? raw.principalId.trim() : '';
  const reason = typeof raw.reason === 'string' ? raw.reason.trim() : '';

  if (!UUID_REGEX.test(resourceId)) {
    return { ok: false, error: 'Valid resourceId UUID is required' };
  }
  if (principalType !== 'USER' && principalType !== 'UNIT') {
    return { ok: false, error: 'principalType must be USER or UNIT' };
  }
  if (!UUID_REGEX.test(principalId)) {
    return { ok: false, error: 'Valid principalId UUID is required' };
  }
  if (reason.length < 5 || reason.length > 1000) {
    return { ok: false, error: 'Disclosure reason must be between 5 and 1000 characters' };
  }
  return {
    ok: true,
    data: {
      resourceId,
      principalType,
      principalId,
      reason,
    },
  };
}

export function parseRevokeCourtDisclosure(
  body: unknown
): { ok: true; data: RevokeCourtDisclosureRequest } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Invalid disclosure revocation payload' };
  }
  const raw = body as Record<string, unknown>;
  const reason = typeof raw.reason === 'string' ? raw.reason.trim() : '';
  if (reason.length < 5 || reason.length > 1000) {
    return { ok: false, error: 'Revocation reason must be between 5 and 1000 characters' };
  }
  return {
    ok: true,
    data: { reason },
  };
}

export interface ResolvedLinkedResource {
  id: string;
  type: string;
  identifier: string;
  title: string;
  href: string;
  linkedRevisionId?: string | null;
  linkedRevisionNumber?: number | null;
  linkedRevisionStatus?: 'ACTIVE' | 'SUPERSEDED' | 'REVOKED' | null;
  currentActiveRevisionId?: string | null;
  currentActiveRevisionNumber?: number | null;
  currentHref?: string | null;
}

export interface CourtDisclosureItem {
  id: string;
  courtCaseId: string;
  courtCaseNumber: string;
  targetResourceId: string;
  targetResourceType: string;
  targetIdentifier: string;
  targetTitle: string;
  targetHref: string;
  principalType: 'USER' | 'UNIT';
  principalId: string;
  principalLabel: string;
  reason: string;
  actorUserId: string | null;
  actorDisplayName: string;
  actorRoles: string[];
  actorUnits: string[];
  disclosedAt: string;
  status: CourtDisclosureStatus;
  active: boolean;
  canRevoke: boolean;
  revokedAt: string | null;
  revokedByUserId: string | null;
  revokedByDisplayName: string | null;
  revokedActorRoles: string[];
  revokedActorUnits: string[];
  revocationReason: string | null;
}

export interface CourtAuditEntry {
  id: string;
  occurredAt: string;
  action: string;
  resourceType: string | null;
  actorDisplayName: string;
  actorRoles: string[];
  actorUnits: string[];
  targetLabel: string | null;
  summary: string;
  reason: string | null;
}

export interface CourtPrintableReport {
  simulationOnly: true;
  generatedAt: string;
  generatedBy: string;
  redactionNotice: string;
  courtCase: CourtCaseDetail;
  requestsIncluded: boolean;
  requests: EnrichedCourtRequestItem[];
  disclosures: CourtDisclosureItem[];
  auditHistory: CourtAuditEntry[];
}

export type EnrichedCourtRequestItem = CourtRequestItem & {
  linkedResource?: ResolvedLinkedResource | null;
  requestedFromUnitName?: string | null;
  requestedByDisplayName?: string | null;
  respondedByDisplayName?: string | null;
  history: Array<
    CourtRequestItem['history'][number] & {
      linkedResource?: ResolvedLinkedResource | null;
      actorDisplayName?: string | null;
    }
  >;
};

export const PROSECUTOR_ONLY_FILING_TYPES = new Set(['INDICTMENT', 'INDICTMENT_BRIEF']);
export const JUDICIAL_ONLY_FILING_TYPES = new Set(['ORDER', 'JUDGMENT']);

export function requiredFilingRolePermission(filingType: string): PermissionKey | null {
  const normalized = filingType.trim().toUpperCase();
  if (PROSECUTOR_ONLY_FILING_TYPES.has(normalized)) {
    return Permissions.COURT_CHARGE_MANAGE;
  }
  if (JUDICIAL_ONLY_FILING_TYPES.has(normalized)) {
    return Permissions.COURT_DECISION_CREATE;
  }
  return null;
}

export function requiredChargeStatusPermission(targetStatus: string, currentStatus?: string): PermissionKey {
  if (targetStatus === 'FILED' && (!currentStatus || currentStatus === 'FILED')) {
    return Permissions.COURT_CHARGE_MANAGE;
  }
  return Permissions.COURT_DECISION_CREATE;
}

export function buildCourtResourceHref(eventId: string, resourceType: string, resourceId: string): string {
  switch (resourceType) {
    case 'evidence':
      return `/events/${eventId}/evidence/${resourceId}`;
    case 'lab_analysis':
      return `/events/${eventId}/lab/${resourceId}`;
    case 'forensic_analysis':
      return `/events/${eventId}/forensics/${resourceId}`;
    case 'medical_encounter':
      return `/events/${eventId}/medical/${resourceId}`;
    case 'case':
      return `/events/${eventId}/cases/${resourceId}`;
    case 'document':
      return `/events/${eventId}/documents?document=${encodeURIComponent(resourceId)}`;
    case 'person':
      return `/events/${eventId}/registry/persons/${encodeURIComponent(resourceId)}`;
    case 'organisation':
      return `/events/${eventId}/registry/organisations/${encodeURIComponent(resourceId)}`;
    default:
      return `/events/${eventId}/court`;
  }
}
