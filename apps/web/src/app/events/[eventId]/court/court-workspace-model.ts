import type { CourtCaseDetail, CourtFilingTypeValue, CreateCourtRequest } from '@cyris/contracts';
import type { CourtMessageKey } from './court-i18n';

export type CourtRolePosture = 'PROSECUTOR' | 'JUDGE' | 'DEFENCE' | 'SPECIALIST' | 'OBSERVER';

export interface CourtPermissionSnapshot {
  viewAsActive: boolean;
  canCreateCase: boolean;
  canUpdateCase: boolean;
  canAssignParty: boolean;
  canManageCharges: boolean;
  canSubmitExhibit: boolean;
  canDecideExhibit: boolean;
  canManageHearing: boolean;
  canCreateFiling: boolean;
  canCreateDecision: boolean;
  canReadRequests: boolean;
  canCreateRequest: boolean;
  canRespondRequest: boolean;
}

export interface CourtRoleProfile {
  posture: CourtRolePosture;
  labelKey: CourtMessageKey;
  canGrantDisclosure: boolean;
  allowedFilingTypes: CourtFilingTypeValue[];
  canUpdateChargeDisposition: boolean;
}

export function resolveCourtRoleProfile(perms: CourtPermissionSnapshot): CourtRoleProfile {
  const interactive = !perms.viewAsActive;

  let posture: CourtRolePosture = 'OBSERVER';
  let labelKey: CourtMessageKey = 'role.observer';

  if (interactive && perms.canCreateDecision) {
    posture = 'JUDGE';
    labelKey = 'role.judge';
  } else if (interactive && perms.canManageCharges) {
    posture = 'PROSECUTOR';
    labelKey = 'role.prosecutor';
  } else if (interactive && perms.canCreateFiling) {
    posture = 'DEFENCE';
    labelKey = 'role.defence';
  } else if (interactive && perms.canRespondRequest) {
    posture = 'SPECIALIST';
    labelKey = 'role.specialist';
  }

  const allowedFilingTypes: CourtFilingTypeValue[] = [];
  if (interactive && perms.canCreateFiling) {
    if (perms.canManageCharges) {
      allowedFilingTypes.push('INDICTMENT');
    }
    allowedFilingTypes.push('MOTION', 'EVIDENCE_SUBMISSION', 'DEFENCE_BRIEF', 'EXPERT_OPINION');
    if (perms.canCreateDecision) {
      allowedFilingTypes.push('ORDER', 'JUDGMENT');
    }
  }

  const canGrantDisclosure =
    interactive &&
    (perms.canSubmitExhibit || perms.canDecideExhibit || perms.canUpdateCase || perms.canRespondRequest);

  return {
    posture,
    labelKey,
    canGrantDisclosure,
    allowedFilingTypes,
    canUpdateChargeDisposition: interactive && perms.canCreateDecision,
  };
}

export type CourtLinkableResourceType =
  | 'document'
  | 'evidence'
  | 'lab_analysis'
  | 'forensic_analysis'
  | 'medical_encounter';

export function defaultLinkTypeForRequestKind(kind: CreateCourtRequest['kind']): CourtLinkableResourceType {
  switch (kind) {
    case 'EVIDENCE':
      return 'evidence';
    case 'DOCUMENT':
      return 'document';
    case 'LAB_REPORT':
      return 'lab_analysis';
    case 'FORENSIC_REPORT':
      return 'forensic_analysis';
    case 'MEDICAL_REPORT':
      return 'medical_encounter';
    default:
      return 'document';
  }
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

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isRawUuid(value: string | null | undefined): boolean {
  return Boolean(value && UUID_PATTERN.test(value.trim()));
}

export function formatHumanLabel(
  identifier: string | null | undefined,
  title: string | null | undefined,
  fallback: string
): string {
  const cleanId = identifier && !isRawUuid(identifier) ? identifier.trim() : '';
  const cleanTitle = title && !isRawUuid(title) ? title.trim() : '';
  if (cleanId && cleanTitle && cleanId !== cleanTitle) return `${cleanId} · ${cleanTitle}`;
  return cleanId || cleanTitle || fallback;
}

export interface CourtDisclosureView {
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
  status: 'ACTIVE' | 'REVOKED' | 'HISTORICAL';
  active: boolean;
  canRevoke: boolean;
  revokedAt: string | null;
  revokedByUserId: string | null;
  revokedByDisplayName: string | null;
  revokedActorRoles: string[];
  revokedActorUnits: string[];
  revocationReason: string | null;
}

export interface CourtAuditEntryView {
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

export interface CourtRequestReportView {
  id: string;
  kind: string;
  subject: string;
  details: string;
  status: string;
  dueAt: string | null;
  response: string | null;
  requestedFromUnitName?: string | null;
  requestedByDisplayName?: string | null;
  respondedByDisplayName?: string | null;
  linkedResource?: {
    type: string;
    identifier: string;
    title: string;
    href: string;
  } | null;
  createdAt: string;
  respondedAt: string | null;
  history: Array<{
    status: string;
    response: string;
    createdAt: string;
    actorDisplayName?: string | null;
    linkedResource?: {
      type: string;
      identifier: string;
      title: string;
    } | null;
  }>;
}

export interface CourtPrintableReportView {
  simulationOnly: true;
  generatedAt: string;
  generatedBy: string;
  redactionNotice: string;
  courtCase: CourtCaseDetail;
  requestsIncluded: boolean;
  requests: CourtRequestReportView[];
  disclosures: CourtDisclosureView[];
  auditHistory: CourtAuditEntryView[];
}

export function isCompleteCourtReport(data: CourtPrintableReportView | undefined, eventId: string, id: string): data is CourtPrintableReportView {
  const c = data?.courtCase;
  return Boolean(data && data.simulationOnly === true && typeof data.generatedAt === 'string' &&
    typeof data.generatedBy === 'string' && typeof data.redactionNotice === 'string' &&
    typeof data.requestsIncluded === 'boolean' &&
    c && c.id === id && c.eventId === eventId && typeof c.courtCaseNumber === 'string' && typeof c.title === 'string' &&
    [data.requests,data.disclosures,data.auditHistory,c.parties,c.charges,c.exhibits,c.hearings,c.filings,c.decisions].every(Array.isArray) &&
    data.requests.every(request => Array.isArray(request?.history)));
}

/**
 * Produces a clean, UUID-free structured JSON export of ONLY authorized court case data.
 * Strips internal user/account UUID fields while preserving canonical identifiers and provenance.
 */
export function buildSanitizedCourtExport(report: CourtPrintableReportView) {
  const c = report.courtCase;
  return {
    simulationOnly: true as const,
    generatedAt: report.generatedAt,
    generatedBy: report.generatedBy,
    redactionNotice: report.redactionNotice,
    docket: {
      courtCaseNumber: c.courtCaseNumber,
      title: c.title,
      status: c.status,
      summary: c.summary ?? null,
      originatingCaseNumber: c.originatingCaseNumber ?? null,
      openedAt: c.openedAt,
      closedAt: c.closedAt ?? null,
    },
    parties: c.parties.map((p) => ({
      role: p.partyRole,
      name: formatHumanLabel(null, p.partyName, 'Unnamed party'),
      type: p.partyType ?? null,
      notes: p.notes ?? null,
    })),
    charges: c.charges.map((ch) => ({
      code: ch.code ?? null,
      title: ch.title,
      description: ch.description,
      status: ch.status,
      createdAt: ch.createdAt,
    })),
    exhibits: c.exhibits.map((ex) => ({
      exhibitNumber: ex.exhibitNumber,
      evidenceNumber: ex.evidenceNumber ?? null,
      description: ex.evidenceDescription ?? null,
      documentTitle: ex.documentTitle ?? null,
      status: ex.status,
      decisionReason: ex.decisionReason ?? null,
      chainOfCustodyCount: ex.chainOfCustodyCount,
      proposedAt: ex.proposedAt,
      decidedAt: ex.decidedAt ?? null,
    })),
    hearings: c.hearings.map((h) => ({
      title: h.title,
      status: h.status,
      scheduledAt: h.scheduledAt,
      startedAt: h.startedAt ?? null,
      endedAt: h.endedAt ?? null,
      locationName: h.locationName ?? null,
      notes: h.notes ?? null,
    })),
    filings: c.filings.map((f) => ({
      filingType: f.filingType,
      documentNumber: f.documentNumber ?? null,
      documentTitle: f.documentTitle ?? null,
      filedAt: f.filedAt,
      notes: f.notes ?? null,
    })),
    decisions: c.decisions.map((d) => ({
      decisionType: d.decisionType,
      summary: d.summary,
      reasoning: d.reasoning ?? null,
      decidedAt: d.decidedAt,
    })),
    disclosures: report.disclosures.map((dis) => ({
      targetIdentifier: dis.targetIdentifier,
      targetTitle: dis.targetTitle,
      targetType: dis.targetResourceType,
      recipientType: dis.principalType,
      recipientLabel: dis.principalLabel,
      reason: dis.reason,
      disclosedBy: dis.actorDisplayName,
      actorRoles: dis.actorRoles,
      disclosedAt: dis.disclosedAt,
      status: dis.status,
      active: dis.active,
      revokedAt: dis.revokedAt,
      revokedBy: dis.revokedByDisplayName,
      revokedActorRoles: dis.revokedActorRoles,
      revocationReason: dis.revocationReason,
    })),
    requestsIncluded: report.requestsIncluded,
    requests: report.requests.map((r) => ({
      kind: r.kind,
      subject: r.subject,
      status: r.status,
      receivingTeam: r.requestedFromUnitName ?? null,
      requestedBy: r.requestedByDisplayName ?? null,
      respondedBy: r.respondedByDisplayName ?? null,
      dueAt: r.dueAt,
      response: r.response,
      deliveredRecord: r.linkedResource
        ? `${r.linkedResource.identifier} · ${r.linkedResource.title}`
        : null,
      createdAt: r.createdAt,
      respondedAt: r.respondedAt,
      history: r.history.map((h) => ({
        status: h.status,
        response: h.response,
        actor: h.actorDisplayName ?? null,
        deliveredRecord: h.linkedResource
          ? `${h.linkedResource.identifier} · ${h.linkedResource.title}`
          : null,
        createdAt: h.createdAt,
      })),
    })),
    auditHistory: report.auditHistory.map((a) => ({
      occurredAt: a.occurredAt,
      action: a.action,
      actor: a.actorDisplayName,
      actorRoles: a.actorRoles,
      target: a.targetLabel,
      summary: a.summary,
      reason: a.reason,
    })),
  };
}
