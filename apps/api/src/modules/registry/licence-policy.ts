import {
  LicenceCategorySchema,
  LicenceStatusSchema,
  effectiveLicenceStatus,
  isLicenceExpiringSoon,
  licenceExerciseDate,
  type LicenceEffectiveStatus,
} from '@cyris/contracts';
import { calculateScenarioTime, type scenarioClocks } from '@cyris/db';
import { Permissions, type PermissionKey } from '@cyris/shared';

export type LicenceStatus = 'ISSUED' | 'SUSPENDED' | 'REVOKED' | 'ARCHIVED';
export type LicenceCategory =
  | 'DRIVING'
  | 'FIREARMS'
  | 'PROFESSIONAL'
  | 'BUSINESS'
  | 'SECURITY'
  | 'OTHER';

export const LICENCE_STATUS_TRANSITIONS: Record<LicenceStatus, readonly LicenceStatus[]> = {
  ISSUED: ['SUSPENDED', 'REVOKED', 'ARCHIVED'],
  SUSPENDED: ['ISSUED', 'REVOKED', 'ARCHIVED'],
  REVOKED: ['ARCHIVED'],
  ARCHIVED: [],
};

export const LICENCE_LINK_RELATIONSHIP_TYPES = [
  'AUTHORIZES',
  'LICENSED_FOR',
  'SUPPORTED_BY',
  'RELATED_TO',
] as const;

export type LicenceLinkRelationshipType = (typeof LICENCE_LINK_RELATIONSHIP_TYPES)[number];

const LICENCE_LINK_TYPE_SET: ReadonlySet<string> = new Set(LICENCE_LINK_RELATIONSHIP_TYPES);

export const LICENCE_AUTHORITY_EDGE_TYPES: ReadonlySet<string> = new Set([
  'AUTHORIZES',
  'LICENSED_FOR',
]);

export const LICENCE_LINKABLE_RESOURCE_TYPES: ReadonlySet<string> = new Set([
  'weapon',
  'document',
  'person',
  'organisation',
  'vehicle',
  'device',
  'location',
]);

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ParseResult<T> = { success: true; data: T } | { success: false; message: string };

function asPlainObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function rejectUnknownKeys(obj: Record<string, unknown>, allowed: readonly string[]): string | null {
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(obj)) {
    if (!allowedSet.has(key)) {
      return `Unexpected field '${key}'`;
    }
  }
  return null;
}

export interface TransitionLicenceStatusRequest {
  status: LicenceStatus;
  reason?: string;
}

export function parseTransitionLicenceStatus(
  raw: unknown
): ParseResult<TransitionLicenceStatusRequest> {
  const obj = asPlainObject(raw);
  if (!obj) return { success: false, message: 'Invalid licence status transition payload' };
  const unknownKey = rejectUnknownKeys(obj, ['status', 'reason']);
  if (unknownKey) return { success: false, message: unknownKey };

  const statusParsed = LicenceStatusSchema.safeParse(obj.status);
  if (!statusParsed.success) {
    return { success: false, message: 'Invalid target licence status' };
  }

  let reason: string | undefined;
  if (obj.reason !== undefined && obj.reason !== null) {
    if (typeof obj.reason !== 'string') {
      return { success: false, message: 'Transition reason must be a string' };
    }
    const trimmed = obj.reason.trim();
    if (trimmed.length > 1000) {
      return { success: false, message: 'Transition reason must be at most 1000 characters' };
    }
    reason = trimmed.length > 0 ? trimmed : undefined;
  }

  return { success: true, data: { status: statusParsed.data, reason } };
}

export interface ReassignLicencePrincipalsRequest {
  holderId?: string;
  issuerId?: string;
  reason: string;
}

export function parseReassignLicencePrincipals(
  raw: unknown
): ParseResult<ReassignLicencePrincipalsRequest> {
  const obj = asPlainObject(raw);
  if (!obj) return { success: false, message: 'Invalid licence reassignment payload' };
  const unknownKey = rejectUnknownKeys(obj, ['holderId', 'issuerId', 'reason']);
  if (unknownKey) return { success: false, message: unknownKey };

  let holderId: string | undefined;
  if (obj.holderId !== undefined && obj.holderId !== null && obj.holderId !== '') {
    if (typeof obj.holderId !== 'string' || !UUID_REGEX.test(obj.holderId)) {
      return { success: false, message: 'holderId must be a valid UUID' };
    }
    holderId = obj.holderId;
  }

  let issuerId: string | undefined;
  if (obj.issuerId !== undefined && obj.issuerId !== null && obj.issuerId !== '') {
    if (typeof obj.issuerId !== 'string' || !UUID_REGEX.test(obj.issuerId)) {
      return { success: false, message: 'issuerId must be a valid UUID' };
    }
    issuerId = obj.issuerId;
  }

  if (!holderId && !issuerId) {
    return {
      success: false,
      message: 'Specify a new holder, a new issuing authority, or both',
    };
  }

  if (typeof obj.reason !== 'string') {
    return {
      success: false,
      message: 'A reassignment justification of at least 3 characters is required',
    };
  }
  const reason = obj.reason.trim();
  if (reason.length < 3 || reason.length > 1000) {
    return {
      success: false,
      message: 'A reassignment justification must be between 3 and 1000 characters',
    };
  }

  return { success: true, data: { holderId, issuerId, reason } };
}

export interface CreateLicenceLinkRequest {
  targetResourceId: string;
  relationshipType: LicenceLinkRelationshipType;
  note?: string;
}

export function parseCreateLicenceLink(raw: unknown): ParseResult<CreateLicenceLinkRequest> {
  const obj = asPlainObject(raw);
  if (!obj) return { success: false, message: 'Invalid licence link payload' };
  const unknownKey = rejectUnknownKeys(obj, ['targetResourceId', 'relationshipType', 'note']);
  if (unknownKey) return { success: false, message: unknownKey };

  if (typeof obj.targetResourceId !== 'string' || !UUID_REGEX.test(obj.targetResourceId)) {
    return { success: false, message: 'targetResourceId must be a valid UUID' };
  }

  if (typeof obj.relationshipType !== 'string') {
    return { success: false, message: 'relationshipType is required' };
  }
  if (obj.relationshipType.toUpperCase() === 'OWNS') {
    return {
      success: false,
      message:
        'Weapon/asset ownership (OWNS) cannot be assigned to a licence; use AUTHORIZES or LICENSED_FOR to separate legal authority from ownership.',
    };
  }
  if (!LICENCE_LINK_TYPE_SET.has(obj.relationshipType)) {
    return {
      success: false,
      message: `Unsupported licence link relationshipType '${obj.relationshipType}'`,
    };
  }

  let note: string | undefined;
  if (obj.note !== undefined && obj.note !== null) {
    if (typeof obj.note !== 'string') {
      return { success: false, message: 'Link note must be a string' };
    }
    const trimmed = obj.note.trim();
    if (trimmed.length > 500) {
      return { success: false, message: 'Link note must be at most 500 characters' };
    }
    note = trimmed.length > 0 ? trimmed : undefined;
  }

  return {
    success: true,
    data: {
      targetResourceId: obj.targetResourceId,
      relationshipType: obj.relationshipType as LicenceLinkRelationshipType,
      note,
    },
  };
}

export interface LicenceListExtraFilters {
  category?: LicenceCategory;
  status?: LicenceStatus;
}

export function parseLicenceListExtraFilters(raw?: unknown): ParseResult<LicenceListExtraFilters> {
  if (raw === undefined || raw === null) {
    return { success: true, data: {} };
  }
  const obj = asPlainObject(raw);
  if (!obj) {
    return { success: false, message: 'Invalid licence filter parameters' };
  }

  let category: LicenceCategory | undefined;
  if (obj.category !== undefined && obj.category !== null && obj.category !== '') {
    const parsedCat = LicenceCategorySchema.safeParse(obj.category);
    if (!parsedCat.success) {
      return { success: false, message: 'Invalid licence category filter' };
    }
    category = parsedCat.data;
  }

  let status: LicenceStatus | undefined;
  if (obj.status !== undefined && obj.status !== null && obj.status !== '') {
    const parsedStatus = LicenceStatusSchema.safeParse(obj.status);
    if (!parsedStatus.success) {
      return { success: false, message: 'Invalid licence status filter' };
    }
    status = parsedStatus.data;
  }

  return { success: true, data: { category, status } };
}

export interface RenewLicenceRequest {
  validUntil: string;
  reason?: string;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parseRenewLicence(raw: unknown): ParseResult<RenewLicenceRequest> {
  const obj = asPlainObject(raw);
  if (!obj) return { success: false, message: 'Invalid licence renewal payload' };
  const unknownKey = rejectUnknownKeys(obj, ['validUntil', 'reason']);
  if (unknownKey) return { success: false, message: unknownKey };

  if (typeof obj.validUntil !== 'string' || !ISO_DATE_RE.test(obj.validUntil)) {
    return { success: false, message: 'validUntil must be a YYYY-MM-DD date' };
  }
  const parsedDate = new Date(`${obj.validUntil}T00:00:00Z`);
  if (!Number.isFinite(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== obj.validUntil) {
    return { success: false, message: 'validUntil must be a valid calendar date' };
  }

  let reason: string | undefined;
  if (obj.reason !== undefined && obj.reason !== null) {
    if (typeof obj.reason !== 'string') {
      return { success: false, message: 'Renewal reason must be a string' };
    }
    const trimmed = obj.reason.trim();
    if (trimmed.length > 0 && trimmed.length < 3) {
      return { success: false, message: 'Renewal reason must be at least 3 characters when provided' };
    }
    if (trimmed.length > 1000) {
      return { success: false, message: 'Renewal reason must be at most 1000 characters' };
    }
    reason = trimmed.length > 0 ? trimmed : undefined;
  }

  return { success: true, data: { validUntil: obj.validUntil, reason } };
}

export function canTransitionLicenceStatus(from: LicenceStatus, to: LicenceStatus): boolean {
  return LICENCE_STATUS_TRANSITIONS[from].includes(to);
}

export function licenceTransitionRequiresReason(from: LicenceStatus, to: LicenceStatus): boolean {
  if (to === 'SUSPENDED' || to === 'REVOKED') return true;
  if (from === 'SUSPENDED' && to === 'ISSUED') return true;
  return false;
}

export function licenceTransitionAuditAction(from: LicenceStatus, to: LicenceStatus): string {
  if (to === 'SUSPENDED') return 'registry.licence.suspended';
  if (to === 'REVOKED') return 'registry.licence.revoked';
  if (from === 'SUSPENDED' && to === 'ISSUED') return 'registry.licence.reinstated';
  if (to === 'ARCHIVED') return 'registry.licence.archived';
  return 'registry.licence.updated';
}

export interface ExerciseClockSnapshot {
  asOfDate: string | null;
  asOfTimestamp: string;
  timezone: string;
  mode: string;
  paused: boolean;
  speedMultiplier: number;
}

export function resolveExerciseClockSnapshot(
  configuredTimezone: string | null | undefined,
  clock: Partial<typeof scenarioClocks.$inferSelect> | null | undefined,
  now = new Date()
): ExerciseClockSnapshot {
  // If a clock row was paused with pausedAt but lacks pausedScenarioTime, evaluate at pausedAt
  // so scenario time stays frozen rather than drifting with host wall-clock time.
  const effectiveNow =
    clock?.pausedAt && !clock.pausedScenarioTime ? clock.pausedAt : now;
  const scenarioInstant = calculateScenarioTime(clock, effectiveNow);
  const candidateTz = configuredTimezone?.trim() || 'UTC';
  const configuredDate = licenceExerciseDate(scenarioInstant, candidateTz);
  const resolvedTz = configuredDate ? candidateTz : 'UTC';
  const asOfDate = configuredDate ?? licenceExerciseDate(scenarioInstant, 'UTC');

  return {
    asOfDate,
    asOfTimestamp: scenarioInstant.toISOString(),
    timezone: resolvedTz,
    mode: clock?.mode ?? 'REAL_TIME',
    paused: Boolean(clock?.pausedAt || clock?.pausedScenarioTime),
    speedMultiplier: clock?.speedMultiplier ?? 1,
  };
}

export type LicenceAuthorityReasonCode =
  | 'ACTIVE_AUTHORITY'
  | 'NOT_YET_EFFECTIVE'
  | 'EXPIRED_ON_SCENARIO_DATE'
  | 'SUSPENDED'
  | 'REVOKED'
  | 'ARCHIVED'
  | 'CLOCK_UNAVAILABLE';

export interface LicenceAuthorityEvaluation {
  effectiveStatus: LicenceEffectiveStatus | null;
  expiringSoon: boolean;
  hasActiveLegalAuthority: boolean;
  reasonCode: LicenceAuthorityReasonCode;
  ownershipDistinctNotice: true;
}

export function evaluateLicenceAuthority(
  status: string,
  validFrom: string,
  validUntil: string | null,
  asOfDate: string | null
): LicenceAuthorityEvaluation {
  const parsedStatus = LicenceStatusSchema.safeParse(status);
  if (!parsedStatus.success || !asOfDate) {
    return {
      effectiveStatus: null,
      expiringSoon: false,
      hasActiveLegalAuthority: false,
      reasonCode: 'CLOCK_UNAVAILABLE',
      ownershipDistinctNotice: true,
    };
  }

  const effectiveStatus = effectiveLicenceStatus(parsedStatus.data, validFrom, validUntil, asOfDate);
  const reasonCodeMap: Record<LicenceEffectiveStatus, LicenceAuthorityReasonCode> = {
    VALID: 'ACTIVE_AUTHORITY',
    NOT_YET_VALID: 'NOT_YET_EFFECTIVE',
    EXPIRED: 'EXPIRED_ON_SCENARIO_DATE',
    SUSPENDED: 'SUSPENDED',
    REVOKED: 'REVOKED',
    ARCHIVED: 'ARCHIVED',
  };

  return {
    effectiveStatus,
    expiringSoon: isLicenceExpiringSoon(effectiveStatus, validUntil, asOfDate),
    hasActiveLegalAuthority: effectiveStatus === 'VALID',
    reasonCode: reasonCodeMap[effectiveStatus],
    ownershipDistinctNotice: true,
  };
}

export type WeaponAuthorityAssessment =
  | 'AUTHORIZED_BY_THIS_LICENCE'
  | 'OWNED_WITHOUT_ACTIVE_AUTHORITY'
  | 'OWNED_NOT_COVERED_BY_THIS_LICENCE';

export function assessWeaponOwnershipVsAuthority(params: {
  weaponId: string;
  licenceEffectiveStatus: LicenceEffectiveStatus | null;
  linkedAuthorizationWeaponIds: ReadonlySet<string>;
}): {
  explicitlyCoveredByThisLicence: boolean;
  licenceConfersAuthority: boolean;
  authorityAssessment: WeaponAuthorityAssessment;
} {
  const explicitlyCoveredByThisLicence = params.linkedAuthorizationWeaponIds.has(params.weaponId);
  const licenceConfersAuthority =
    params.licenceEffectiveStatus === 'VALID' && explicitlyCoveredByThisLicence;

  if (licenceConfersAuthority) {
    return {
      explicitlyCoveredByThisLicence: true,
      licenceConfersAuthority: true,
      authorityAssessment: 'AUTHORIZED_BY_THIS_LICENCE',
    };
  }

  if (explicitlyCoveredByThisLicence) {
    return {
      explicitlyCoveredByThisLicence: true,
      licenceConfersAuthority: false,
      authorityAssessment: 'OWNED_WITHOUT_ACTIVE_AUTHORITY',
    };
  }

  return {
    explicitlyCoveredByThisLicence: false,
    licenceConfersAuthority: false,
    authorityAssessment: 'OWNED_NOT_COVERED_BY_THIS_LICENCE',
  };
}

export function requiredReadPermissionForResourceType(resourceType: string): PermissionKey {
  switch (resourceType) {
    case 'document':
      return Permissions.DOCUMENT_READ;
    case 'evidence':
      return Permissions.EVIDENCE_READ;
    case 'case':
      return Permissions.CASE_READ;
    case 'incident':
      return Permissions.INCIDENT_READ;
    default:
      return Permissions.REGISTRY_READ;
  }
}
