'use client';
import workStyles from '@/components/common/OperationalWorkspace.module.css';
import overviewStyles from './OverviewActivity.module.css';

import React, { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { AppShell } from '@/components/layout/AppShell';
import { apiClient } from '@/lib/api-client';
import { useEvent } from '@/contexts/EventContext';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { StatusBadge, PriorityBadge, RecordIdentifier } from '@/components/common/Badges';
import { LoadingState } from '@/components/common/StateViews';
import { CatchMeUpWidget } from '@/components/intelligence/CatchMeUpWidget';
import { ArrowRight } from 'lucide-react';
import { overviewActivityLabel, overviewCopy } from '@/lib/overview-copy';
import { selectOverviewCases } from '@/lib/overview-cases';
import { UnitCapabilityKeys, type CaseResponse, type LabAnalysisResponse, type TimelineResponse } from '@cyris/contracts';

type OverviewFeed<T> =
  | { kind: 'loading' | 'error' | 'unavailable' }
  | { kind: 'ready'; records: T[] };

type TimelineState =
  | { kind: 'loading' | 'unavailable' | 'error' }
  | { kind: 'ready'; items: TimelineResponse['items'] };

export default function OverviewPage() {
  const params = useParams();
  const eventId = params['eventId'] as string;
  const { currentUser, viewAs } = useAuth();
  const scope = JSON.stringify([
    eventId, currentUser?.user.id, viewAs?.id,
    currentUser?.memberships.find((membership) => membership.eventId === eventId)?.permissions,
  ]);
  return <EventOverview key={scope} eventId={eventId} />;
}

function EventOverview({ eventId }: { eventId: string }) {
  const { selectedEvent: contextEvent, workspace: contextWorkspace } = useEvent();
  const selectedEvent = contextEvent?.id === eventId ? contextEvent : null;
  const workspace = contextWorkspace?.eventId === eventId ? contextWorkspace : null;
  const { currentUser, isPlatformAdmin, loading: authLoading } = useAuth();
  const hasUser = Boolean(currentUser);
  const { formatTime, locale, t } = usePreferences();
  const copy = overviewCopy(locale);

  const [loading, setLoading] = useState(true);
  const [incidents, setIncidents] = useState<any[]>([]);
  const [caseFeed, setCaseFeed] = useState<OverviewFeed<CaseResponse>>({ kind: 'loading' });
  const [caseAttempt, setCaseAttempt] = useState(0);
  const [evidence, setEvidence] = useState<any[]>([]);
  const [labFeed, setLabFeed] = useState<OverviewFeed<LabAnalysisResponse>>({ kind: 'loading' });
  const [labAttempt, setLabAttempt] = useState(0);
  const [timeline, setTimeline] = useState<TimelineState>({ kind: 'loading' });
  const [timelineAttempt, setTimelineAttempt] = useState(0);

  useEffect(() => {
    if (!eventId || authLoading || !hasUser) return;

    let active = true;
    const loadOverview = async () => {
      setLoading(true);
      try {
        const [incRes, evRes] = await Promise.all([
          apiClient.getIncidents(eventId),
          apiClient.getEvidence(eventId),
        ]);

        if (!active) return;
        if (incRes.ok && incRes.data) setIncidents(incRes.data);
        if (evRes.ok && evRes.data) setEvidence(evRes.data);
      } catch (err) {
        console.error('Failed to load overview data:', err);
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadOverview();
    return () => {
      active = false;
    };
  }, [eventId, authLoading, hasUser]);

  // Timeline availability is independent of the other overview modules.
  useEffect(() => {
    if (!eventId || authLoading || !hasUser) return;
    let active = true;
    setTimeline({ kind: 'loading' });
    void apiClient.getEventTimeline(eventId).then(result => {
      if (!active) return;
      if (result.ok && Array.isArray(result.data?.items)) {
        setTimeline({ kind: 'ready', items: result.data.items });
      } else {
        const denied = result.status === 401 || result.status === 403 || result.status === 404;
        setTimeline({ kind: denied ? 'unavailable' : 'error' });
      }
    }).catch(() => {
      if (active) setTimeline({ kind: 'error' });
    });
    return () => { active = false; };
  }, [eventId, authLoading, hasUser, timelineAttempt]);

  // Operational capabilities resolved for the current user in this event
  const caps = workspace?.capabilities ?? [];
  const hasOperationalContext = isPlatformAdmin || Boolean(workspace?.unitIds.length);
  const hasInvestigation = isPlatformAdmin || (hasOperationalContext && caps.includes(UnitCapabilityKeys.INVESTIGATION));
  const hasChemical = isPlatformAdmin || (hasOperationalContext && caps.includes(UnitCapabilityKeys.CHEMICAL_ANALYSIS));
  const hasForensics = isPlatformAdmin || (hasOperationalContext && caps.includes(UnitCapabilityKeys.DIGITAL_FORENSICS));
  const showLab = hasChemical || hasForensics;

  useEffect(() => {
    if (!hasInvestigation || !eventId || authLoading || !hasUser) return;
    const controller = new AbortController();
    setCaseFeed({ kind: 'loading' });
    void apiClient.getCases(eventId, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      if (result.ok && Array.isArray(result.data)) {
        setCaseFeed({ kind: 'ready', records: result.data });
      } else {
        const denied = [401, 403, 404].includes(result.status ?? 0);
        setCaseFeed({ kind: denied ? 'unavailable' : 'error' });
      }
    });
    return () => controller.abort();
  }, [eventId, authLoading, hasUser, hasInvestigation, caseAttempt]);

  useEffect(() => {
    if (!showLab || !eventId || authLoading || !hasUser) return;
    const controller = new AbortController();
    setLabFeed({ kind: 'loading' });
    void apiClient.getLabAnalyses(eventId, undefined, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      if (result.ok && Array.isArray(result.data)) {
        setLabFeed({ kind: 'ready', records: result.data });
      } else {
        const denied = [401, 403, 404].includes(result.status ?? 0);
        setLabFeed({ kind: denied ? 'unavailable' : 'error' });
      }
    });
    return () => controller.abort();
  }, [eventId, authLoading, hasUser, showLab, labAttempt]);
  const hasOps =
    isPlatformAdmin ||
    (hasOperationalContext &&
      (caps.includes(UnitCapabilityKeys.INCIDENT_OPERATIONS) ||
        caps.includes(UnitCapabilityKeys.TECHNICAL_OPERATIONS) ||
        caps.includes(UnitCapabilityKeys.CRISIS_MANAGEMENT)));
  const hasEvidence =
    isPlatformAdmin ||
    (hasOperationalContext &&
      (caps.includes(UnitCapabilityKeys.EVIDENCE) ||
      hasInvestigation ||
      hasChemical ||
      hasForensics));

  // Filtered operational datasets
  const activeCases = caseFeed.kind === 'ready' ? selectOverviewCases(caseFeed.records) : [];
  const activeIncidents = incidents
    .filter((i) => i.status !== 'CLOSED' && i.status !== 'RESOLVED')
    .slice(0, 5);
  const labAnalyses = labFeed.kind === 'ready' ? labFeed.records : [];
  const activeLabRequests = labAnalyses
    .filter((l) => l.status === 'REQUESTED' || l.status === 'IN_PROGRESS' || l.status === 'ACCEPTED')
    .slice(0, 5);
  const completedLabRequests = labAnalyses
    .filter((l) => l.status === 'COMPLETED' || l.status === 'APPROVED')
    .slice(0, 4);
  const recentEvidence = evidence.slice(0, 5);
  const recentActivity = timeline.kind === 'ready' ? timeline.items.slice(0, 7) : [];

  const unitContextStr = workspace?.unitNames && workspace.unitNames.length > 0
    ? workspace.unitNames.join(' · ')
    : isPlatformAdmin
    ? copy('administration')
    : copy('operator');

  return (
    <AppShell breadcrumbs={[{ label: copy('overview') }]}>
      <div className={workStyles.page}>
        {/* Clean Operational Page Context (No decorative KPI boxes) */}
        <header className={workStyles.overviewHeader}>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span className="cyris-signal-marker" />
              <h1>
                {selectedEvent?.name ?? copy('operation')}
              </h1>
              {selectedEvent&&<StatusBadge status={selectedEvent.status} />}
            </div>
            <div style={{ fontSize: '11px', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
              {formatTime(new Date())}
            </div>
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px' }}>
            {unitContextStr} {selectedEvent?.description ? `— ${selectedEvent.description}` : ''}
          </div>
        </header>

        {/* Ambient Briefing Trigger Bar */}
        <CatchMeUpWidget eventId={eventId} />

        {loading ? (
          <LoadingState message={copy('loading')} />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '28px' }}>
            {/* 1. INVESTIGATION SECTION (If user has investigation capability or platform admin) */}
            {hasInvestigation && (
              <div>
                <div className="cyris-section-header">
                  <span className="cyris-section-title">
                    <span className="cyris-signal-marker" />
                    {t('overview.investigations')}
                  </span>
                  {caseFeed.kind !== 'unavailable' && (
                    <Link
                      href={`/events/${eventId}/cases`}
                      style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                    >
                      {t('overview.allCases')} <ArrowRight size={11} />
                    </Link>
                  )}
                </div>

                <div className="workspace-sheet">
                  {caseFeed.kind === 'loading' ? (
                    <p className={overviewStyles.feedMessage} role="status">{copy('loadingCases')}</p>
                  ) : caseFeed.kind === 'unavailable' ? (
                    <p className={overviewStyles.feedMessage}>{copy('casesUnavailable')}</p>
                  ) : caseFeed.kind === 'error' ? (
                    <div className={overviewStyles.feedMessage}>
                      <p role="status">{copy('casesError')}</p>
                      <button type="button" className="btn btn-secondary" onClick={() => setCaseAttempt((n) => n + 1)}>
                        {copy('retryCases')}
                      </button>
                    </div>
                  ) : activeCases.length === 0 ? (
                    <div style={{ padding: '16px', fontSize: '12px', color: 'var(--text-dim)' }}>
                      {t('overview.noInvestigations')}
                    </div>
                  ) : (
                    activeCases.map((c) => (
                      <Link
                        key={c.id}
                        href={`/events/${eventId}/cases/${c.id}`}
                        className="workspace-row"
                      >
                        <div style={{ minWidth: '90px' }}>
                          <RecordIdentifier value={c.caseNumber} id={c.id} prefix="CASE" />
                        </div>
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
                            {c.title}
                          </div>
                          {c.summary && (
                            <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                              {c.summary}
                            </div>
                          )}
                        </div>
                        <PriorityBadge priority={c.priority} />
                        <StatusBadge status={c.status} />
                      </Link>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* 2. ACTIVE INCIDENTS (If user has investigation, ops, or platform admin) */}
            {(hasInvestigation || hasOps) && (
              <div>
                <div className="cyris-section-header">
                  <span className="cyris-section-title">
                    <span className="cyris-signal-marker" />
                    {copy('incidents')}
                  </span>
                  <Link
                    href={`/events/${eventId}/incidents`}
                    style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                  >
                    {copy('allIncidents')} <ArrowRight size={11} />
                  </Link>
                </div>

                <div className="workspace-sheet">
                  {activeIncidents.length === 0 ? (
                    <div style={{ padding: '16px', fontSize: '12px', color: 'var(--text-dim)' }}>
                      {t('overview.noIncidents')}
                    </div>
                  ) : (
                    activeIncidents.map((inc) => (
                      <Link
                        key={inc.id}
                        href={`/events/${eventId}/incidents/${inc.id}`}
                        className="workspace-row"
                      >
                        <div style={{ minWidth: '90px' }}>
                          <RecordIdentifier value={inc.incidentNumber} id={inc.id} prefix="INC" />
                        </div>
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
                            {inc.title}
                          </div>
                        </div>
                        <PriorityBadge priority={inc.severity || 'MEDIUM'} />
                        <StatusBadge status={inc.status} />
                      </Link>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* 3. SPECIALIST ANALYSIS / LABORATORY WORK QUEUE (If user has chemical, forensics, or platform admin) */}
            {showLab && (
              <div>
                <div className="cyris-section-header">
                  <span className="cyris-section-title">
                    <span className="cyris-signal-marker" />
                    {copy('analysis')}
                  </span>
                  {labFeed.kind !== 'unavailable' && (
                    <Link
                      href={`/events/${eventId}/lab`}
                      style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                    >
                      {copy('allRequests')} <ArrowRight size={11} />
                    </Link>
                  )}
                </div>

                <div className="workspace-sheet">
                  {labFeed.kind === 'loading' ? (
                    <p className={overviewStyles.feedMessage} role="status">{copy('loadingLab')}</p>
                  ) : labFeed.kind === 'unavailable' ? (
                    <p className={overviewStyles.feedMessage}>{copy('labUnavailable')}</p>
                  ) : labFeed.kind === 'error' ? (
                    <div className={overviewStyles.feedMessage}>
                      <p role="status">{copy('labError')}</p>
                      <button type="button" className="btn btn-secondary" onClick={() => setLabAttempt((n) => n + 1)}>
                        {copy('retryLab')}
                      </button>
                    </div>
                  ) : activeLabRequests.length === 0 ? (
                    <div style={{ padding: '16px', fontSize: '12px', color: 'var(--text-dim)' }}>
                      {t('overview.noAnalysis')}
                    </div>
                  ) : (
                    activeLabRequests.map((lab) => (
                      <Link
                        key={lab.id}
                        href={`/events/${eventId}/lab/${lab.id}`}
                        className="workspace-row"
                      >
                        <div style={{ minWidth: '90px' }}>
                          <RecordIdentifier value={lab.analysisNumber} id={lab.id} prefix="LAB" />
                        </div>
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
                            {lab.analysisType}
                          </div>
                          {lab.purpose && (
                            <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                              {lab.purpose}
                            </div>
                          )}
                        </div>
                        <StatusBadge status={lab.status} />
                      </Link>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* 4. COMPLETED DETERMINATIONS (For Laboratory context) */}
            {hasChemical && !hasInvestigation && labFeed.kind === 'ready' && (
              <div>
                <div className="cyris-section-header">
                  <span className="cyris-section-title">
                    <span className="cyris-signal-marker" />
                    {copy('determinations')}
                  </span>
                </div>

                <div className="workspace-sheet">
                  {completedLabRequests.length === 0 ? (
                    <div style={{ padding: '16px', fontSize: '12px', color: 'var(--text-dim)' }}>
                      {copy('noDeterminations')}
                    </div>
                  ) : (
                    completedLabRequests.map((lab) => (
                      <Link key={lab.id} href={`/events/${eventId}/lab/${lab.id}`} className="workspace-row">
                        <div style={{ minWidth: '90px' }}>
                          <RecordIdentifier value={lab.analysisNumber} id={lab.id} prefix="LAB" />
                        </div>
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
                            {lab.analysisType}
                          </div>
                        </div>
                        <StatusBadge status={lab.status} />
                      </Link>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* 5. EVIDENCE (If user has evidence capability, or specialist/investigator) */}
            {hasEvidence && (
              <div>
                <div className="cyris-section-header">
                  <span className="cyris-section-title">
                    <span className="cyris-signal-marker" />
                    {copy('evidence')}
                  </span>
                  <Link
                    href={`/events/${eventId}/evidence`}
                    style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                  >
                    {copy('allEvidence')} <ArrowRight size={11} />
                  </Link>
                </div>

                <div className="workspace-sheet">
                  {recentEvidence.length === 0 ? (
                    <div style={{ padding: '16px', fontSize: '12px', color: 'var(--text-dim)' }}>
                      {t('overview.noEvidence')}
                    </div>
                  ) : (
                    recentEvidence.map((ev) => (
                      <Link
                        key={ev.id}
                        href={`/events/${eventId}/evidence/${ev.id}`}
                        className="workspace-row"
                      >
                        <div style={{ minWidth: '90px' }}>
                          <RecordIdentifier value={ev.evidenceNumber} id={ev.id} prefix="E" />
                        </div>
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
                            {ev.title}
                          </div>
                          <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                            {ev.kind} {ev.storageLocation ? `· ${copy('stored')}: ${ev.storageLocation}` : ''}
                          </div>
                        </div>
                        <StatusBadge status={ev.status} />
                      </Link>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* 6. RECENT OPERATIONAL ACTIVITY */}
            <div>
              <div className="cyris-section-header">
                <span className="cyris-section-title">
                  <span className="cyris-signal-marker" />
                  {t('overview.recentActivity')}
                </span>
                <Link
                  href={`/events/${eventId}/timeline`}
                  style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                >
                  {copy('timeline')} <ArrowRight size={11} />
                </Link>
              </div>

              <div className="workspace-sheet">
                {timeline.kind === 'loading' ? (
                  <p className={overviewStyles.state} role="status">{copy('loadingActivity')}</p>
                ) : timeline.kind === 'unavailable' ? (
                  <p className={overviewStyles.state}>{copy('activityUnavailable')}</p>
                ) : timeline.kind === 'error' ? (
                  <div className={overviewStyles.state}>
                    <span role="alert">{copy('activityError')}</span>
                    <button
                      className="btn btn-secondary"
                      type="button"
                      onClick={() => {
                        setTimeline({ kind: 'loading' });
                        setTimelineAttempt(attempt => attempt + 1);
                      }}
                    >
                      {copy('retryActivity')}
                    </button>
                  </div>
                ) : recentActivity.length === 0 ? (
                  <p className={overviewStyles.state}>{copy('noActivity')}</p>
                ) : (
                  <ul className={overviewStyles.list} role="list">
                    {recentActivity.map((act) => (
                      <li key={act.id} className={overviewStyles.row}>
                        <time className={overviewStyles.date} dateTime={act.occurredAt}>
                          {formatTime(act.occurredAt)}
                        </time>
                        <div className={overviewStyles.record}>
                          <div className={overviewStyles.title}>{act.title}</div>
                          {act.summary && <div className={overviewStyles.summary}>{act.summary}</div>}
                        </div>
                        <span className={overviewStyles.kind}>{overviewActivityLabel(locale, act.activityType)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
