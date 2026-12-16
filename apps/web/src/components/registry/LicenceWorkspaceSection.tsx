'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Printer, Link2, RefreshCw, ShieldAlert, X } from 'lucide-react';
import { ResourcePicker } from '@/components/common/ResourcePicker';
import { RecordIdentifier } from '@/components/common/Badges';
import { ErrorState, LoadingState } from '@/components/common/StateViews';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import { relationshipRecordHref } from '@/lib/relationship-routing';
import { getLicenceDictionary } from './licence-i18n';
import {
  buildLicenceValidityViewModel,
  buildOwnershipAuthorityRows,
  formatLicenceHistorySummary,
  getAllowedTransitions,
  transitionRequiresReason,
  type LicenceDossierData,
  type LicenceStatusValue,
  type ValidityBadgeTone,
} from './licence-view-model';
import {
  addLicenceObjectLink,
  fetchLicenceDossier,
  reassignLicencePrincipals,
  renewLicence,
  transitionLicenceStatus,
  unlinkLicenceObject,
} from './licence-client';
import { LicencePrintView } from './LicencePrintView';
import styles from './LicenceWorkspaceSection.module.css';

interface LicenceWorkspaceSectionProps {
  eventId: string;
  licenceId: string;
  locale: string;
  readOnlyPreview: boolean;
  refreshSignal: number;
  formatTime: (date: Date | string | null | undefined) => string;
  onMutated: () => void;
}

function toneClass(tone: ValidityBadgeTone): string {
  switch (tone) {
    case 'valid':
      return styles.toneValid;
    case 'warning':
      return styles.toneWarning;
    case 'danger':
      return styles.toneDanger;
    default:
      return styles.toneMuted;
  }
}

export function LicenceWorkspaceSection({
  eventId,
  licenceId,
  locale,
  readOnlyPreview,
  refreshSignal,
  formatTime,
  onMutated,
}: LicenceWorkspaceSectionProps) {
  const dict = getLicenceDictionary(locale);
  const [dossier, setDossier] = useState<LicenceDossierData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [checkDate, setCheckDate] = useState('');
  const [showPrint, setShowPrint] = useState(false);

  // Lifecycle transition state
  const [pendingTransition, setPendingTransition] = useState<LicenceStatusValue | null>(null);
  const [transitionReason, setTransitionReason] = useState('');
  const [transitionBusy, setTransitionBusy] = useState(false);
  const [transitionError, setTransitionError] = useState<string | null>(null);

  // Renew validity state
  const [showRenew, setShowRenew] = useState(false);
  const [renewValidUntil, setRenewValidUntil] = useState('');
  const [renewReason, setRenewReason] = useState('');
  const [renewBusy, setRenewBusy] = useState(false);
  const [renewError, setRenewError] = useState<string | null>(null);

  // Unlink regulated object state
  const [confirmUnlinkId, setConfirmUnlinkId] = useState<string | null>(null);
  const [unlinkBusy, setUnlinkBusy] = useState(false);
  const [unlinkError, setUnlinkError] = useState<string | null>(null);

  // Reassign modal state
  const [showReassign, setShowReassign] = useState(false);
  const [nextHolderId, setNextHolderId] = useState('');
  const [nextIssuerId, setNextIssuerId] = useState('');
  const [reassignReason, setReassignReason] = useState('');
  const [reassignBusy, setReassignBusy] = useState(false);
  const [reassignError, setReassignError] = useState<string | null>(null);
  useDialogAccessibility(showReassign, () => {
    if (!reassignBusy) setShowReassign(false);
  });

  // Link regulated object modal state
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [linkTargetKind, setLinkTargetKind] = useState<'weapon' | 'document' | 'person' | 'organisation' | 'vehicle' | 'device' | 'location'>('weapon');
  const [linkTargetId, setLinkTargetId] = useState('');
  const [linkType, setLinkType] = useState<'AUTHORIZES' | 'LICENSED_FOR' | 'SUPPORTED_BY' | 'RELATED_TO'>('AUTHORIZES');
  const [linkNote, setLinkNote] = useState('');
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  useDialogAccessibility(showLinkModal, () => {
    if (!linkBusy) setShowLinkModal(false);
  });

  const abortRef = useRef<AbortController | null>(null);

  const loadDossier = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);
    const res = await fetchLicenceDossier(eventId, licenceId, controller.signal);
    if (controller.signal.aborted) return;
    if (res.ok && res.data) {
      setDossier(res.data);
    } else {
      setError(res.error || dict.loadError);
    }
    setLoading(false);
  }, [eventId, licenceId, dict.loadError]);

  useEffect(() => {
    void loadDossier();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadDossier, refreshSignal]);

  if (loading && !dossier) {
    return <LoadingState message={dict.working} />;
  }

  if (error && !dossier) {
    return <ErrorState message={error} onRetry={() => void loadDossier()} />;
  }

  if (!dossier) return null;

  const canEdit = !readOnlyPreview && dossier.permissions.canEdit;
  const canManageLinks = !readOnlyPreview && dossier.permissions.canManageLinks;
  const validity = buildLicenceValidityViewModel(dossier.licence, checkDate, locale);
  const ownershipRows = buildOwnershipAuthorityRows(dossier, locale);
  const allowedTransitions = canEdit ? getAllowedTransitions(dossier.licence.status) : [];

  const transitionActionLabel = (status: LicenceStatusValue): string => {
    if (status === 'SUSPENDED') return dict.actionSuspend;
    if (status === 'REVOKED') return dict.actionRevoke;
    if (status === 'ISSUED') return dict.actionReinstate;
    return dict.actionArchive;
  };

  const handleConfirmTransition = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!pendingTransition || transitionBusy || !canEdit) return;
    const requiresReason = transitionRequiresReason(dossier.licence.status, pendingTransition);
    if (requiresReason && transitionReason.trim().length < 3) {
      setTransitionError(dict.reasonRequiredHint);
      return;
    }
    setTransitionBusy(true);
    setTransitionError(null);
    const res = await transitionLicenceStatus(eventId, licenceId, {
      status: pendingTransition,
      reason: transitionReason.trim() || undefined,
    });
    setTransitionBusy(false);
    if (res.ok && res.data) {
      setDossier(res.data);
      setPendingTransition(null);
      setTransitionReason('');
      onMutated();
    } else {
      setTransitionError(res.error || dict.loadError);
    }
  };

  const handleConfirmReassign = async (event: React.FormEvent) => {
    event.preventDefault();
    if (reassignBusy || !canEdit || !canManageLinks) return;
    if (!nextHolderId && !nextIssuerId) {
      setReassignError(dict.reassignSelectPrincipalError);
      return;
    }
    if (reassignReason.trim().length < 3) {
      setReassignError(dict.reasonRequiredHint);
      return;
    }
    setReassignBusy(true);
    setReassignError(null);
    const res = await reassignLicencePrincipals(eventId, licenceId, {
      holderId: nextHolderId || undefined,
      issuerId: nextIssuerId || undefined,
      reason: reassignReason.trim(),
    });
    setReassignBusy(false);
    if (res.ok && res.data) {
      setDossier(res.data);
      setShowReassign(false);
      setNextHolderId('');
      setNextIssuerId('');
      setReassignReason('');
      onMutated();
    } else {
      setReassignError(res.error || dict.loadError);
    }
  };

  const handleConfirmLink = async (event: React.FormEvent) => {
    event.preventDefault();
    if (linkBusy || !canManageLinks || !linkTargetId) return;
    setLinkBusy(true);
    setLinkError(null);
    const res = await addLicenceObjectLink(eventId, licenceId, {
      targetResourceId: linkTargetId,
      relationshipType: linkType,
      note: linkNote.trim() || undefined,
    });
    setLinkBusy(false);
    if (res.ok && res.data) {
      setDossier(res.data);
      setShowLinkModal(false);
      setLinkTargetId('');
      setLinkNote('');
      onMutated();
    } else {
      setLinkError(res.error || dict.loadError);
    }
  };

  const handleConfirmRenew = async (event: React.FormEvent) => {
    event.preventDefault();
    if (renewBusy || !canEdit || !renewValidUntil) return;
    if (renewReason.trim().length > 0 && renewReason.trim().length < 3) {
      setRenewError(dict.reasonRequiredHint);
      return;
    }
    setRenewBusy(true);
    setRenewError(null);
    const res = await renewLicence(eventId, licenceId, {
      validUntil: renewValidUntil,
      reason: renewReason.trim() || undefined,
    });
    setRenewBusy(false);
    if (res.ok && res.data) {
      setDossier(res.data);
      setShowRenew(false);
      setRenewReason('');
      onMutated();
    } else {
      setRenewError(res.error || dict.loadError);
    }
  };

  const handleConfirmUnlink = async (relationshipId: string) => {
    if (unlinkBusy || !canManageLinks) return;
    setUnlinkBusy(true);
    setUnlinkError(null);
    const res = await unlinkLicenceObject(eventId, licenceId, relationshipId);
    setUnlinkBusy(false);
    if (res.ok && res.data) {
      setDossier(res.data);
      setConfirmUnlinkId(null);
      onMutated();
    } else {
      setUnlinkError(res.error || dict.loadError);
    }
  };

  const renderPrincipal = (principal: LicenceDossierData['holder']) => {
    if (!principal) {
      return <span style={{ color: 'var(--color-text-dim)', fontWeight: 400 }}>{dict.notVisibleOrUnassigned}</span>;
    }
    const href = relationshipRecordHref(eventId, { id: principal.id, type: principal.resourceType });
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        {principal.identifier && <RecordIdentifier id={principal.identifier} prefix="" />}
        {href ? <Link href={href}>{principal.label}</Link> : <span>{principal.label}</span>}
      </div>
    );
  };

  return (
    <div className={styles.workspace}>
      {/* 1. Scenario-Time Validity & Legal Authority */}
      <section className={styles.panel} aria-label={dict.sectionValidityTitle}>
        <div className={styles.panelHeader}>
          <h2 className={styles.panelTitle}>{dict.sectionValidityTitle}</h2>
          <div className={styles.actionRow}>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}
              onClick={() => setShowPrint(true)}
            >
              <Printer size={13} />
              {dict.printButton}
            </button>
          </div>
        </div>
        <div className={styles.panelBody}>
          <div className={styles.validityTop}>
            <div>
              <div className={styles.statusRow} role="status">
                <span className={`${styles.badge} ${toneClass(validity.tone)}`}>
                  {validity.badgeLabel}
                </span>
                {validity.expiringSoon && (
                  <span className={`${styles.badge} ${styles.toneWarning}`}>
                    {dict.expiringSoonBadge}
                  </span>
                )}
                <span
                  className={`${styles.badge} ${
                    validity.hasActiveLegalAuthority ? styles.toneValid : styles.toneDanger
                  }`}
                >
                  {validity.authorityLabel}
                </span>
              </div>
              <div className={styles.clockMeta}>
                {dict.exerciseDateLabel}: <strong>{dossier.scenarioClock.asOfDate ?? '—'}</strong> ·{' '}
                {dict.timezoneLabel}: <strong>{dossier.scenarioClock.timezone}</strong> ·{' '}
                {dossier.scenarioClock.mode === 'SCENARIO_TIME'
                  ? dict.clockModeScenario
                  : dict.clockModeReal}
                {dossier.scenarioClock.paused ? ` (${dict.clockPaused})` : ''}
              </div>
            </div>

            <div className={styles.dateCheck}>
              <label>
                {dict.checkAnotherDateLabel}
                <input
                  type="date"
                  className="input-field"
                  value={checkDate}
                  onChange={(e) => setCheckDate(e.target.value)}
                />
              </label>
              {validity.checkDateLabel && validity.checkDateTone && (
                <span
                  role="status"
                  className={`${styles.badge} ${toneClass(validity.checkDateTone)}`}
                >
                  {dict.statusOnSelectedDate}: {validity.checkDateLabel}
                </span>
              )}
            </div>
          </div>

          <div className={styles.noticeBox} role="note">
            <strong>
              <ShieldAlert size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} />
              {dict.ownershipDistinctTitle}
            </strong>
            {dict.ownershipDistinctBody}
          </div>
          <p className={styles.simNote}>{dict.simulationNotice}</p>

          {/* Lifecycle transition & renewal actions */}
          {(allowedTransitions.length > 0 ||
            (canEdit && dossier.licence.status !== 'REVOKED' && dossier.licence.status !== 'ARCHIVED')) && (
            <div className={styles.lifecycleBar}>
              <span className={styles.panelTitle}>{dict.lifecycleTitle}:</span>
              {canEdit && dossier.licence.status !== 'REVOKED' && dossier.licence.status !== 'ARCHIVED' && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ fontSize: 12 }}
                  onClick={() => {
                    setPendingTransition(null);
                    setShowRenew(true);
                    setRenewValidUntil(dossier.licence.validUntil || dossier.licence.validFrom);
                    setRenewReason('');
                    setRenewError(null);
                  }}
                >
                  {dict.renewButton}
                </button>
              )}
              {allowedTransitions.map((targetStatus) => (
                <button
                  key={targetStatus}
                  type="button"
                  className={targetStatus === 'REVOKED' ? 'btn btn-secondary' : 'btn btn-ghost'}
                  style={{
                    fontSize: 12,
                    border: '1px solid var(--color-border-subtle)',
                    color: targetStatus === 'REVOKED' ? 'var(--status-danger, #b4232b)' : undefined,
                  }}
                  onClick={() => {
                    setShowRenew(false);
                    setPendingTransition(targetStatus);
                    setTransitionReason('');
                    setTransitionError(null);
                  }}
                >
                  {transitionActionLabel(targetStatus)}
                </button>
              ))}
            </div>
          )}

          {showRenew && (
            <form className={styles.inlineForm} onSubmit={handleConfirmRenew}>
              <div style={{ fontSize: 12, fontWeight: 650 }}>{dict.renewDialogTitle}</div>
              {renewError && (
                <div role="alert" className={styles.errorAlert}>
                  {renewError}
                </div>
              )}
              <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                {dict.renewValidUntilLabel}
                <input
                  type="date"
                  className="input-field"
                  required
                  min={dossier.licence.validFrom}
                  value={renewValidUntil}
                  onChange={(e) => setRenewValidUntil(e.target.value)}
                />
              </label>
              <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                {dict.reasonLabel}
                <textarea
                  rows={2}
                  className="input-field"
                  placeholder={dict.reasonPlaceholder}
                  value={renewReason}
                  onChange={(e) => setRenewReason(e.target.value)}
                />
              </label>
              <div className={styles.inlineFormActions}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={renewBusy}
                  onClick={() => setShowRenew(false)}
                >
                  {dict.cancel}
                </button>
                <button type="submit" className="btn btn-primary" disabled={renewBusy || !renewValidUntil}>
                  {renewBusy ? dict.working : dict.submitRenew}
                </button>
              </div>
            </form>
          )}

          {pendingTransition && (
            <form className={styles.inlineForm} onSubmit={handleConfirmTransition}>
              <div style={{ fontSize: 12, fontWeight: 650 }}>
                {dict.lifecycleTitle}: {dict.statuses[dossier.licence.status] ?? dossier.licence.status} →{' '}
                {dict.statuses[pendingTransition] ?? pendingTransition}
              </div>
              {transitionError && (
                <div role="alert" className={styles.errorAlert}>
                  {transitionError}
                </div>
              )}
              <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                {dict.reasonLabel}
                {transitionRequiresReason(dossier.licence.status, pendingTransition) ? ' *' : ''}
                <textarea
                  rows={2}
                  className="input-field"
                  required={transitionRequiresReason(dossier.licence.status, pendingTransition)}
                  placeholder={dict.reasonPlaceholder}
                  value={transitionReason}
                  onChange={(e) => setTransitionReason(e.target.value)}
                />
                <span style={{ fontSize: 11, color: 'var(--color-text-dim)' }}>
                  {dict.reasonRequiredHint}
                </span>
              </label>
              <div className={styles.inlineFormActions}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={transitionBusy}
                  onClick={() => setPendingTransition(null)}
                >
                  {dict.cancel}
                </button>
                <button type="submit" className="btn btn-primary" disabled={transitionBusy}>
                  {transitionBusy ? dict.working : dict.confirmTransition}
                </button>
              </div>
            </form>
          )}
        </div>
      </section>

      {/* 2. Holder, Issuing Authority & Core Metadata */}
      <section className={styles.panel} aria-label={dict.sectionPrincipalsTitle}>
        <div className={styles.panelHeader}>
          <h2 className={styles.panelTitle}>{dict.sectionPrincipalsTitle}</h2>
          {canEdit && canManageLinks && dossier.licence.status !== 'REVOKED' && dossier.licence.status !== 'ARCHIVED' && (
            <button
              type="button"
              className="btn btn-secondary"
              style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}
              onClick={() => {
                setNextHolderId('');
                setNextIssuerId('');
                setReassignReason('');
                setReassignError(null);
                setShowReassign(true);
              }}
            >
              <RefreshCw size={12} />
              {dict.reassignButton}
            </button>
          )}
        </div>
        <div className={styles.panelBody}>
          <div className={styles.principalsGrid}>
            <div className={styles.principalCell}>
              <div className={styles.cellLabel}>{dict.holderLabel}</div>
              <div className={styles.cellValue}>{renderPrincipal(dossier.holder)}</div>
            </div>
            <div className={styles.principalCell}>
              <div className={styles.cellLabel}>{dict.issuerLabel}</div>
              <div className={styles.cellValue}>{renderPrincipal(dossier.issuer)}</div>
            </div>
            <div className={styles.principalCell}>
              <div className={styles.cellLabel}>{dict.categoryLabel}</div>
              <div className={styles.cellValue}>
                {dict.categories[dossier.licence.category] ?? dossier.licence.category}
              </div>
            </div>
            <div className={styles.principalCell}>
              <div className={styles.cellLabel}>{dict.licenceNumberLabel}</div>
              <div className={`${styles.cellValue} ${styles.mono}`}>
                {dossier.licence.licenceNumber || '—'}
              </div>
            </div>
            <div className={styles.principalCell}>
              <div className={styles.cellLabel}>{dict.validFromLabel}</div>
              <div className={`${styles.cellValue} ${styles.mono}`}>{dossier.licence.validFrom}</div>
            </div>
            <div className={styles.principalCell}>
              <div className={styles.cellLabel}>{dict.validUntilLabel}</div>
              <div className={`${styles.cellValue} ${styles.mono}`}>
                {dossier.licence.validUntil || dict.openEndedValidity}
              </div>
            </div>
            <div className={styles.principalCell}>
              <div className={styles.cellLabel}>{dict.storedStatusLabel}</div>
              <div className={styles.cellValue}>
                {dict.statuses[dossier.licence.status] ?? dossier.licence.status}
              </div>
            </div>
            <div className={styles.principalCell}>
              <div className={styles.cellLabel}>{dict.visibilityLabel}</div>
              <div className={styles.cellValue}>{dossier.licence.visibility}</div>
            </div>
          </div>
          {dossier.licence.description && (
            <div style={{ marginTop: 12 }}>
              <div className={styles.cellLabel}>{dict.descriptionLabel}</div>
              <div style={{ fontSize: 13, whiteSpace: 'pre-wrap' }}>{dossier.licence.description}</div>
            </div>
          )}
        </div>
      </section>

      {/* 3. Asset Ownership vs Active Legal Authority */}
      <section className={styles.panel} aria-label={dict.sectionOwnershipVsAuthorityTitle}>
        <div className={styles.panelHeader}>
          <h2 className={styles.panelTitle}>{dict.sectionOwnershipVsAuthorityTitle}</h2>
        </div>
        <div className={styles.panelBody}>
          {ownershipRows.length === 0 ? (
            <p className={styles.emptyText}>{dict.noOwnedWeapons}</p>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>{dict.weaponColAsset}</th>
                    <th>{dict.weaponColSerial}</th>
                    <th>{dict.weaponColOwnership}</th>
                    <th>{dict.weaponColAuthority}</th>
                  </tr>
                </thead>
                <tbody>
                  {ownershipRows.map((row) => {
                    const href = relationshipRecordHref(eventId, { id: row.weaponId, type: 'weapon' });
                    return (
                      <tr key={row.weaponId}>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <RecordIdentifier id={row.identifier} prefix="" />
                            {href ? <Link href={href}>{row.label}</Link> : <span>{row.label}</span>}
                          </div>
                        </td>
                        <td className={styles.mono}>{row.serialNumber}</td>
                        <td>
                          <span className={`${styles.badge} ${styles.toneMuted}`}>
                            {row.ownershipLabel}
                          </span>
                        </td>
                        <td>
                          <span className={`${styles.badge} ${toneClass(row.tone)}`}>
                            {row.authorityLabel}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* 4. Linked Regulated Objects & Supporting Records */}
      <section className={styles.panel} aria-label={dict.sectionLinkedObjectsTitle}>
        <div className={styles.panelHeader}>
          <h2 className={styles.panelTitle}>
            {dict.sectionLinkedObjectsTitle} ({dossier.linkedObjects.length})
          </h2>
          {canManageLinks && (
            <button
              type="button"
              className="btn btn-secondary"
              style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}
              onClick={() => {
                setLinkTargetId('');
                setLinkType('AUTHORIZES');
                setLinkNote('');
                setLinkError(null);
                setShowLinkModal(true);
              }}
            >
              <Link2 size={12} />
              {dict.linkObjectButton}
            </button>
          )}
        </div>
        <div className={styles.panelBody}>
          {unlinkError && (
            <div role="alert" className={styles.errorAlert} style={{ marginBottom: 10 }}>
              {unlinkError}
            </div>
          )}
          {dossier.linkedObjects.length === 0 ? (
            <p className={styles.emptyText}>{dict.noLinkedObjects}</p>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>{dict.tableColIdentifier}</th>
                    <th>{dict.linkTargetLabel}</th>
                    <th>{dict.linkTypeLabel}</th>
                    <th>{dict.effectiveStatusLabel}</th>
                    {canManageLinks && dossier.licence.status !== 'ARCHIVED' && <th />}
                  </tr>
                </thead>
                <tbody>
                  {dossier.linkedObjects.map((item) => {
                    const href = relationshipRecordHref(eventId, {
                      id: item.resource.id,
                      type: item.resource.resourceType,
                    });
                    return (
                      <tr key={item.relationshipId}>
                        <td className={styles.mono}>
                          <RecordIdentifier
                            id={item.resource.identifier || '—'}
                            prefix=""
                          />
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>
                            {href ? <Link href={href}>{item.resource.label}</Link> : item.resource.label}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--color-text-dim)' }}>
                            {dict.resourceTypes[item.resource.resourceType] ?? item.resource.resourceType}
                            {item.resource.subtitle ? ` · ${item.resource.subtitle}` : ''}
                            {item.note ? ` · ${item.note}` : ''}
                          </div>
                        </td>
                        <td>{dict.linkTypes[item.relationshipType] ?? item.relationshipType}</td>
                        <td>
                          <span
                            className={`${styles.badge} ${
                              item.confersAuthority ? styles.toneValid : styles.toneMuted
                            }`}
                          >
                            {item.confersAuthority ? dict.confersAuthorityYes : dict.confersAuthorityNo}
                          </span>
                        </td>
                        {canManageLinks && dossier.licence.status !== 'ARCHIVED' && (
                          <td>
                            {confirmUnlinkId === item.relationshipId ? (
                              <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                                <button
                                  type="button"
                                  className="btn btn-secondary"
                                  style={{ fontSize: 11, padding: '2px 7px', color: 'var(--status-danger, #b4232b)' }}
                                  disabled={unlinkBusy}
                                  onClick={() => void handleConfirmUnlink(item.relationshipId)}
                                >
                                  {unlinkBusy ? dict.working : dict.confirmUnlink}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-ghost"
                                  style={{ fontSize: 11, padding: '2px 7px' }}
                                  disabled={unlinkBusy}
                                  onClick={() => setConfirmUnlinkId(null)}
                                >
                                  {dict.cancel}
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-ghost"
                                style={{ fontSize: 11, padding: '2px 7px' }}
                                onClick={() => {
                                  setUnlinkError(null);
                                  setConfirmUnlinkId(item.relationshipId);
                                }}
                              >
                                {dict.unlinkObjectButton}
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* 5. Immutable Status & Assignment History */}
      <section className={styles.panel} aria-label={dict.sectionHistoryTitle}>
        <div className={styles.panelHeader}>
          <h2 className={styles.panelTitle}>
            {dict.sectionHistoryTitle} ({dossier.history.length})
          </h2>
        </div>
        <div className={styles.panelBody}>
          {dossier.history.length === 0 ? (
            <p className={styles.emptyText}>{dict.noHistory}</p>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>{dict.historyColTime}</th>
                    <th>{dict.historyColAction}</th>
                    <th>{dict.historyColActor}</th>
                    <th>{dict.historyColDetails}</th>
                  </tr>
                </thead>
                <tbody>
                  {dossier.history.map((entry) => {
                    const row = formatLicenceHistorySummary(entry, locale);
                    return (
                      <tr key={entry.id}>
                        <td className={styles.mono}>{formatTime(entry.occurredAt)}</td>
                        <td style={{ fontWeight: 600 }}>{row.actionLabel}</td>
                        <td>{row.actorLabel}</td>
                        <td>{row.detailLine}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* Reassign Holder / Issuer Modal */}
      {showReassign && canEdit && canManageLinks && (
        <div className={styles.modalBackdrop} role="presentation">
          <div className={styles.modalCard} role="dialog" aria-modal="true" aria-label={dict.reassignDialogTitle}>
            <div className={styles.modalHeader}>
              <h3>{dict.reassignDialogTitle}</h3>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={reassignBusy}
                onClick={() => setShowReassign(false)}
              >
                <X size={15} />
              </button>
            </div>
            <form className={styles.modalBody} onSubmit={handleConfirmReassign}>
              {reassignError && (
                <div role="alert" className={styles.errorAlert}>
                  {reassignError}
                </div>
              )}
              <ResourcePicker
                eventId={eventId}
                label={dict.newHolderLabel}
                types="person,organisation"
                disabled={reassignBusy}
                value={nextHolderId}
                onChange={(val) => setNextHolderId(val)}
              />
              <ResourcePicker
                eventId={eventId}
                label={dict.newIssuerLabel}
                types="organisation"
                disabled={reassignBusy}
                value={nextIssuerId}
                onChange={(val) => setNextIssuerId(val)}
              />
              <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                {dict.reasonLabel} *
                <textarea
                  rows={3}
                  required
                  className="input-field"
                  placeholder={dict.reasonPlaceholder}
                  value={reassignReason}
                  onChange={(e) => setReassignReason(e.target.value)}
                />
                <span style={{ fontSize: 11, color: 'var(--color-text-dim)' }}>
                  {dict.reasonRequiredHint}
                </span>
              </label>
              <div className={styles.inlineFormActions}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={reassignBusy}
                  onClick={() => setShowReassign(false)}
                >
                  {dict.cancel}
                </button>
                <button type="submit" className="btn btn-primary" disabled={reassignBusy}>
                  {reassignBusy ? dict.working : dict.submitReassign}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Link Regulated Object / Supporting Record Modal */}
      {showLinkModal && canManageLinks && (
        <div className={styles.modalBackdrop} role="presentation">
          <div className={styles.modalCard} role="dialog" aria-modal="true" aria-label={dict.linkDialogTitle}>
            <div className={styles.modalHeader}>
              <h3>{dict.linkDialogTitle}</h3>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={linkBusy}
                onClick={() => setShowLinkModal(false)}
              >
                <X size={15} />
              </button>
            </div>
            <form className={styles.modalBody} onSubmit={handleConfirmLink}>
              {linkError && (
                <div role="alert" className={styles.errorAlert}>
                  {linkError}
                </div>
              )}
              <p className={styles.emptyText}>{dict.linkOwnershipReminder}</p>
              <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                {dict.categoryLabel}
                <select
                  className="select-field"
                  value={linkTargetKind}
                  disabled={linkBusy}
                  onChange={(e) => {
                    setLinkTargetKind(e.target.value as typeof linkTargetKind);
                    setLinkTargetId('');
                  }}
                >
                  {(['weapon', 'document', 'person', 'organisation', 'vehicle', 'device', 'location'] as const).map((kind) => (
                    <option key={kind} value={kind}>
                      {dict.resourceTypes[kind] ?? kind}
                    </option>
                  ))}
                </select>
              </label>
              <ResourcePicker
                eventId={eventId}
                label={dict.linkTargetLabel}
                types={linkTargetKind}
                required
                disabled={linkBusy}
                value={linkTargetId}
                onChange={(val) => setLinkTargetId(val)}
              />
              <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                {dict.linkTypeLabel}
                <select
                  className="select-field"
                  value={linkType}
                  onChange={(e) => setLinkType(e.target.value as typeof linkType)}
                >
                  {(['AUTHORIZES', 'LICENSED_FOR', 'SUPPORTED_BY', 'RELATED_TO'] as const).map((t) => (
                    <option key={t} value={t}>
                      {dict.linkTypes[t] ?? t}
                    </option>
                  ))}
                </select>
              </label>
              <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                {dict.linkNoteLabel}
                <input
                  type="text"
                  maxLength={500}
                  className="input-field"
                  value={linkNote}
                  onChange={(e) => setLinkNote(e.target.value)}
                />
              </label>
              <div className={styles.inlineFormActions}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={linkBusy}
                  onClick={() => setShowLinkModal(false)}
                >
                  {dict.cancel}
                </button>
                <button type="submit" className="btn btn-primary" disabled={linkBusy || !linkTargetId}>
                  {linkBusy ? dict.working : dict.submitLink}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Print / PDF Certificate Modal */}
      {showPrint && (
        <LicencePrintView
          dossier={dossier}
          locale={locale}
          formatTime={formatTime}
          onClose={() => setShowPrint(false)}
        />
      )}
    </div>
  );
}
