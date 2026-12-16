import {
  effectiveLicenceStatus,
  isLicenceExpiringSoon,
  LicenceStatusSchema,
  type LicenceEffectiveStatus,
  type LicenceResponse,
} from '@cyris/contracts';
import { getLicenceDictionary, normalizeLicenceLocale, type LicenceLocale } from './licence-i18n';

export type LicenceStatusValue = 'ISSUED' | 'SUSPENDED' | 'REVOKED' | 'ARCHIVED';

export interface LicencePrincipalRef {
  id: string;
  resourceType: string;
  identifier: string | null;
  label: string;
  relationshipId: string;
}

export interface LicenceLinkedObjectItem {
  relationshipId: string;
  relationshipType: string;
  direction: 'OUTGOING' | 'INCOMING';
  createdAt: string;
  note: string | null;
  confersAuthority: boolean;
  resource: {
    id: string;
    resourceType: string;
    identifier: string | null;
    label: string;
    subtitle: string | null;
  };
}

export interface HolderOwnedWeaponAuthorityItem {
  weaponId: string;
  identifier: string | null;
  label: string;
  category: string;
  serialNumber: string | null;
  ownershipRelationshipId: string;
  explicitlyCoveredByThisLicence: boolean;
  licenceConfersAuthority: boolean;
  authorityAssessment:
    | 'AUTHORIZED_BY_THIS_LICENCE'
    | 'OWNED_WITHOUT_ACTIVE_AUTHORITY'
    | 'OWNED_NOT_COVERED_BY_THIS_LICENCE';
}

export interface LicenceHistoryPrincipalSummary {
  id: string;
  resourceType: string;
  identifier: string | null;
  label: string;
}

export interface LicenceHistoryEntry {
  id: string;
  occurredAt: string;
  action: string;
  actorDisplayName: string | null;
  reason: string | null;
  previousStatus: string | null;
  nextStatus: string | null;
  changedFields: string[];
  asOfDate: string | null;
  relationshipType: string | null;
  holderChange: {
    from: LicenceHistoryPrincipalSummary | null;
    to: LicenceHistoryPrincipalSummary | null;
  } | null;
  issuerChange: {
    from: LicenceHistoryPrincipalSummary | null;
    to: LicenceHistoryPrincipalSummary | null;
  } | null;
  linkedTarget: LicenceHistoryPrincipalSummary | null;
}

export interface LicenceDossierData {
  licence: LicenceResponse;
  scenarioClock: {
    asOfDate: string | null;
    asOfTimestamp: string;
    timezone: string;
    mode: string;
    paused: boolean;
    speedMultiplier: number;
  };
  authority: {
    effectiveStatus: LicenceEffectiveStatus | null;
    hasActiveLegalAuthority: boolean;
    reasonCode: string;
    ownershipDistinctNotice: true;
  };
  holder: LicencePrincipalRef | null;
  issuer: LicencePrincipalRef | null;
  linkedObjects: LicenceLinkedObjectItem[];
  holderOwnedWeapons: HolderOwnedWeaponAuthorityItem[];
  history: LicenceHistoryEntry[];
  permissions: {
    canEdit: boolean;
    canManageLinks: boolean;
    canViewTimeline: boolean;
  };
}

export type ValidityBadgeTone = 'valid' | 'warning' | 'danger' | 'muted';

export interface LicenceValidityViewModel {
  effectiveStatus: LicenceEffectiveStatus | null;
  expiringSoon: boolean;
  badgeLabel: string;
  tone: ValidityBadgeTone;
  hasActiveLegalAuthority: boolean;
  authorityLabel: string;
  asOfDate: string | null;
  checkDateStatus: LicenceEffectiveStatus | null;
  checkDateLabel: string | null;
  checkDateTone: ValidityBadgeTone | null;
}

export function toneForEffectiveStatus(status: LicenceEffectiveStatus | null): ValidityBadgeTone {
  switch (status) {
    case 'VALID':
      return 'valid';
    case 'NOT_YET_VALID':
    case 'SUSPENDED':
      return 'warning';
    case 'EXPIRED':
    case 'REVOKED':
      return 'danger';
    default:
      return 'muted';
  }
}

export function buildLicenceValidityViewModel(
  licence: Pick<LicenceResponse, 'status' | 'validFrom' | 'validUntil' | 'asOfDate' | 'effectiveStatus' | 'expiringSoon'>,
  checkDate: string,
  localeInput: string | null | undefined
): LicenceValidityViewModel {
  const dict = getLicenceDictionary(localeInput);
  const parsedStatus = LicenceStatusSchema.safeParse(licence.status);
  const effectiveStatus: LicenceEffectiveStatus | null =
    licence.effectiveStatus ??
    (parsedStatus.success && licence.asOfDate
      ? effectiveLicenceStatus(parsedStatus.data, licence.validFrom, licence.validUntil ?? null, licence.asOfDate)
      : null);

  const badgeLabel = effectiveStatus ? (dict.effectiveStatuses[effectiveStatus] ?? effectiveStatus) : '—';
  const tone = toneForEffectiveStatus(effectiveStatus);
  const expiringSoon =
    licence.expiringSoon ?? isLicenceExpiringSoon(effectiveStatus, licence.validUntil, licence.asOfDate);
  const hasActiveLegalAuthority = effectiveStatus === 'VALID';
  const authorityLabel = hasActiveLegalAuthority
    ? dict.legalAuthorityActive
    : dict.legalAuthorityInactive;

  let checkDateStatus: LicenceEffectiveStatus | null = null;
  let checkDateLabel: string | null = null;
  let checkDateTone: ValidityBadgeTone | null = null;

  if (checkDate && /^\d{4}-\d{2}-\d{2}$/.test(checkDate) && parsedStatus.success) {
    checkDateStatus = effectiveLicenceStatus(
      parsedStatus.data,
      licence.validFrom,
      licence.validUntil ?? null,
      checkDate
    );
    checkDateLabel = dict.effectiveStatuses[checkDateStatus] ?? checkDateStatus;
    checkDateTone = toneForEffectiveStatus(checkDateStatus);
  }

  return {
    effectiveStatus,
    expiringSoon,
    badgeLabel,
    tone,
    hasActiveLegalAuthority,
    authorityLabel,
    asOfDate: licence.asOfDate ?? null,
    checkDateStatus,
    checkDateLabel,
    checkDateTone,
  };
}

export function getAllowedTransitions(status: string): LicenceStatusValue[] {
  switch (status) {
    case 'ISSUED':
      return ['SUSPENDED', 'REVOKED', 'ARCHIVED'];
    case 'SUSPENDED':
      return ['ISSUED', 'REVOKED', 'ARCHIVED'];
    case 'REVOKED':
      return ['ARCHIVED'];
    default:
      return [];
  }
}

export function transitionRequiresReason(fromStatus: string, toStatus: LicenceStatusValue): boolean {
  if (toStatus === 'SUSPENDED' || toStatus === 'REVOKED') return true;
  if (fromStatus === 'SUSPENDED' && toStatus === 'ISSUED') return true;
  return false;
}

export interface OwnershipAuthorityRowViewModel {
  weaponId: string;
  identifier: string;
  label: string;
  serialNumber: string;
  ownershipLabel: string;
  authorityLabel: string;
  tone: ValidityBadgeTone;
  licenceConfersAuthority: boolean;
}

export function buildOwnershipAuthorityRows(
  dossier: LicenceDossierData,
  localeInput: string | null | undefined
): OwnershipAuthorityRowViewModel[] {
  const dict = getLicenceDictionary(localeInput);
  return dossier.holderOwnedWeapons.map((item) => {
    let authorityLabel = dict.authorityNotCovered;
    let tone: ValidityBadgeTone = 'warning';
    if (item.authorityAssessment === 'AUTHORIZED_BY_THIS_LICENCE') {
      authorityLabel = dict.authorityAuthorized;
      tone = 'valid';
    } else if (item.authorityAssessment === 'OWNED_WITHOUT_ACTIVE_AUTHORITY') {
      authorityLabel = dict.authorityInactive;
      tone = 'danger';
    }
    return {
      weaponId: item.weaponId,
      identifier: item.identifier || '—',
      label: item.label,
      serialNumber: item.serialNumber || '—',
      ownershipLabel: dict.ownershipBadge,
      authorityLabel,
      tone,
      licenceConfersAuthority: item.licenceConfersAuthority,
    };
  });
}

export function formatLicenceHistorySummary(
  entry: LicenceHistoryEntry,
  localeInput: string | null | undefined
): {
  actionLabel: string;
  actorLabel: string;
  detailLine: string;
} {
  const dict = getLicenceDictionary(localeInput);
  const actionLabel = dict.historyActions[entry.action] ?? entry.action;
  const actorLabel = entry.actorDisplayName || dict.historySystemActor;
  const parts: string[] = [];

  if (entry.previousStatus && entry.nextStatus) {
    const fromLabel = dict.statuses[entry.previousStatus] ?? entry.previousStatus;
    const toLabel = dict.statuses[entry.nextStatus] ?? entry.nextStatus;
    parts.push(`${fromLabel} → ${toLabel}`);
  } else if (entry.nextStatus && entry.action === 'registry.licence.created') {
    parts.push(dict.statuses[entry.nextStatus] ?? entry.nextStatus);
  }

  if (entry.holderChange) {
    const fromText = entry.holderChange.from?.label ?? '—';
    const toText = entry.holderChange.to?.label ?? '—';
    parts.push(`${dict.holderLabel}: ${fromText} → ${toText}`);
  }
  if (entry.issuerChange) {
    const fromText = entry.issuerChange.from?.label ?? '—';
    const toText = entry.issuerChange.to?.label ?? '—';
    parts.push(`${dict.issuerLabel}: ${fromText} → ${toText}`);
  }
  if (entry.linkedTarget) {
    const linkLabel = entry.relationshipType
      ? (dict.linkTypes[entry.relationshipType] ?? entry.relationshipType)
      : '';
    const refText = [entry.linkedTarget.identifier, entry.linkedTarget.label]
      .filter(Boolean)
      .join(' · ');
    parts.push(linkLabel ? `${linkLabel}: ${refText}` : refText);
  }
  if (entry.changedFields.length > 0 && !entry.previousStatus && !entry.holderChange && !entry.issuerChange) {
    parts.push(entry.changedFields.join(', '));
  }
  if (entry.reason) {
    parts.push(entry.reason);
  }

  return {
    actionLabel,
    actorLabel,
    detailLine: parts.join(' · ') || '—',
  };
}

export interface LicencePrintModel {
  locale: LicenceLocale;
  banner: string;
  documentTitle: string;
  identifier: string;
  title: string;
  categoryLabel: string;
  licenceNumber: string;
  storedStatusLabel: string;
  effectiveStatusLabel: string;
  authorityStatusLabel: string;
  hasActiveLegalAuthority: boolean;
  validFrom: string;
  validUntil: string;
  asOfDate: string;
  timezone: string;
  clockModeLabel: string;
  holderDisplay: string;
  issuerDisplay: string;
  description: string;
  ownershipDistinctTitle: string;
  ownershipDistinctBody: string;
  linkedObjects: Array<{
    identifier: string;
    label: string;
    resourceTypeLabel: string;
    relationshipLabel: string;
    authorityLabel: string;
  }>;
  ownershipRows: OwnershipAuthorityRowViewModel[];
  historyRows: Array<{
    occurredAt: string;
    actionLabel: string;
    actorLabel: string;
    detailLine: string;
  }>;
  footer: string;
}

export function buildLicencePrintModel(
  dossier: LicenceDossierData,
  localeInput: string | null | undefined
): LicencePrintModel {
  const locale = normalizeLicenceLocale(localeInput);
  const dict = getLicenceDictionary(locale);
  const validity = buildLicenceValidityViewModel(dossier.licence, '', locale);

  const formatPrincipal = (p: LicencePrincipalRef | null): string => {
    if (!p) return dict.notVisibleOrUnassigned;
    return [p.identifier, p.label].filter(Boolean).join(' · ');
  };

  return {
    locale,
    banner: dict.printSimulationBanner,
    documentTitle: dict.printDocumentTitle,
    identifier: dossier.licence.identifier,
    title: dossier.licence.title,
    categoryLabel: dict.categories[dossier.licence.category] ?? dossier.licence.category,
    licenceNumber: dossier.licence.licenceNumber || '—',
    storedStatusLabel: dict.statuses[dossier.licence.status] ?? dossier.licence.status,
    effectiveStatusLabel: validity.badgeLabel,
    authorityStatusLabel: validity.authorityLabel,
    hasActiveLegalAuthority: validity.hasActiveLegalAuthority,
    validFrom: dossier.licence.validFrom,
    validUntil: dossier.licence.validUntil || dict.openEndedValidity,
    asOfDate: dossier.scenarioClock.asOfDate || '—',
    timezone: dossier.scenarioClock.timezone,
    clockModeLabel:
      dossier.scenarioClock.mode === 'SCENARIO_TIME'
        ? dict.clockModeScenario
        : dict.clockModeReal,
    holderDisplay: formatPrincipal(dossier.holder),
    issuerDisplay: formatPrincipal(dossier.issuer),
    description: dossier.licence.description || '—',
    ownershipDistinctTitle: dict.ownershipDistinctTitle,
    ownershipDistinctBody: dict.ownershipDistinctBody,
    linkedObjects: dossier.linkedObjects.map((item) => ({
      identifier: item.resource.identifier || '—',
      label: item.resource.label,
      resourceTypeLabel:
        dict.resourceTypes[item.resource.resourceType] ?? item.resource.resourceType,
      relationshipLabel: dict.linkTypes[item.relationshipType] ?? item.relationshipType,
      authorityLabel: item.confersAuthority ? dict.confersAuthorityYes : dict.confersAuthorityNo,
    })),
    ownershipRows: buildOwnershipAuthorityRows(dossier, locale),
    historyRows: dossier.history.map((entry) => ({
      occurredAt: entry.occurredAt,
      ...formatLicenceHistorySummary(entry, locale),
    })),
    footer: dict.printFooter,
  };
}
