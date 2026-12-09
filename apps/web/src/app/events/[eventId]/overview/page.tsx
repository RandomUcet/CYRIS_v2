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
import { getEvidenceDomainCopy } from '@/lib/domain-workspaces-copy';
import { UnitCapabilityKeys, type CaseResponse, type EvidenceResponse, type IncidentResponse, type LabAnalysisResponse, type TimelineResponse } from '@cyris/contracts';

type OverviewFeed<T> =
  | { kind: 'loading' | 'error' | 'unavailable' }
  | { kind: 'ready'; records: T[] };

type RecordFetch<T> = (eventId: string, signal: AbortSignal) =>
  Promise<{ ok: boolean; data?: T[]; status?: number }>;

const fetchCases: RecordFetch<CaseResponse> = (id, signal) => apiClient.getCases(id, signal);
const fetchIncidents: RecordFetch<IncidentResponse> = (id, signal) => apiClient.getIncidents(id, signal);
const fetchLab: RecordFetch<LabAnalysisResponse> = (id, signal) => apiClient.getLabAnalyses(id, undefined, signal);

const fetchEvidence: RecordFetch<EvidenceResponse> = (id, signal) => apiClient.getEvidence(id, signal);

function useOverviewFeed<T>(eventId: string, enabled: boolean, fetchRecords: RecordFetch<T>) {
  const [feed, setFeed] = useState<OverviewFeed<T>>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setFeed({ kind: 'loading' });
    if (!enabled || !eventId) return;
    const controller = new AbortController();
    void fetchRecords(eventId, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      if (result.ok && Array.isArray(result.data)) {
        setFeed({ kind: 'ready', records: result.data });
      } else {
        const denied = [401, 403, 404].includes(result.status ?? 0);
        setFeed({ kind: denied ? 'unavailable' : 'error' });
      }
    }).catch(() => {
      if (!controller.signal.aborted) setFeed({ kind: 'error' });
    });
    return () => controller.abort();
  }, [eventId, enabled, attempt, fetchRecords]);

  return { feed, retry: () => setAttempt((n) => n + 1) };
}

function OverviewFeedNotice({ kind, loadingText, unavailableText, errorText, retryText, retry }: {
  kind: OverviewFeed<unknown>['kind'];
  loadingText: string;
  unavailableText: string;
  errorText: string;
  retryText: string;
  retry: () => void;
}) {
  if (kind === 'ready') return null;
  if (kind === 'loading') return <p className={overviewStyles.feedMessage} role="status">{loadingText}</p>;
  if (kind === 'unavailable') return <p className={overviewStyles.feedMessage}>{unavailableText}</p>;
  return (
    <div className={overviewStyles.feedMessage}>
      <p role="status">{errorText}</p>
      <button type="button" className="btn btn-secondary" onClick={retry}>{retryText}</button>
    </div>
  );
}

type TimelineState =
  | { kind: 'loading' | 'unavailable' | 'error' }
  | { kind: 'ready'; items: TimelineResponse['items'] };

function OverviewRecordRow({ href, code, title, summary, children }: {
  href: string;
  code: React.ReactNode;
  title: string;
  summary?: string | null;
  children: React.ReactNode;
}) {
  return (
    <Link href={href} className={`workspace-row ${overviewStyles.recordRow}`}>
      <span className={overviewStyles.recordCode}>{code}</span>
      <span className={overviewStyles.recordText}>
        <span className={overviewStyles.title}>{title}</span>
        {summary && <span className={overviewStyles.recordSummary}>{summary}</span>}
      </span>
      <span className={overviewStyles.recordBadges}>{children}</span>
    </Link>
  );
}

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
  const evidenceTypes = getEvidenceDomainCopy(locale).types;

  const [timeline, setTimeline] = useState<TimelineState>({ kind: 'loading' });
  const [timelineAttempt, setTimelineAttempt] = useState(0);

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

  const showIncidents = hasInvestigation || hasOps;
  const sessionReady = !authLoading && hasUser;
  const { feed: caseFeed, retry: retryCases } = useOverviewFeed(eventId, sessionReady && hasInvestigation, fetchCases);
  const { feed: incidentFeed, retry: retryIncidents } = useOverviewFeed(eventId, sessionReady && showIncidents, fetchIncidents);
  const { feed: labFeed, retry: retryLab } = useOverviewFeed(eventId, sessionReady && showLab, fetchLab);
  const { feed: evidenceFeed, retry: retryEvidence } = useOverviewFeed(eventId, sessionReady && hasEvidence, fetchEvidence);

  // Filtered operational datasets
  const activeCases = caseFeed.kind === 'ready' ? selectOverviewCases(caseFeed.records) : [];
  const activeIncidents = (incidentFeed.kind === 'ready' ? incidentFeed.records : [])
    .filter((i) => i.status !== 'CLOSED' && i.status !== 'RESOLVED')
    .slice(0, 5);
  const labAnalyses = labFeed.kind === 'ready' ? labFeed.records : [];
  const activeLabRequests = labAnalyses
    .filter((l) => l.status === 'REQUESTED' || l.status === 'IN_PROGRESS' || l.status === 'ACCEPTED')
    .slice(0, 5);
  const completedLabRequests = labAnalyses
    .filter((l) => l.status === 'COMPLETED' || l.status === 'APPROVED')
    .slice(0, 4);
  const recentEvidence = evidenceFeed.kind === 'ready' ? evidenceFeed.records.slice(0, 5) : [];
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

        {authLoading ? (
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
                  {caseFeed.kind !== 'ready' ? (
                    <OverviewFeedNotice
                      kind={caseFeed.kind}
                      loadingText={copy('loadingCases')}
                      unavailableText={copy('casesUnavailable')}
                      errorText={copy('casesError')}
                      retryText={copy('retryCases')}
                      retry={retryCases}
                    />
                  ) : activeCases.length === 0 ? (
                    <div style={{ padding: '16px', fontSize: '12px', color: 'var(--text-dim)' }}>
                      {t('overview.noInvestigations')}
                    </div>
                  ) : (
                    activeCases.map((c) => (
                      <OverviewRecordRow
                        key={c.id}
                        href={`/events/${eventId}/cases/${c.id}`}
                        code={<RecordIdentifier value={c.caseNumber} id={c.id} prefix="CASE" />}
                        title={c.title}
                        summary={c.summary}
                      >
                        <PriorityBadge priority={c.priority} />
                        <StatusBadge status={c.status} />
                      </OverviewRecordRow>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* 2. ACTIVE INCIDENTS (If user has investigation, ops, or platform admin) */}
            {showIncidents && (
              <div>
                <div className="cyris-section-header">
                  <span className="cyris-section-title">
                    <span className="cyris-signal-marker" />
                    {copy('incidents')}
                  </span>
                  {incidentFeed.kind !== 'unavailable' && (
                    <Link
                      href={`/events/${eventId}/incidents`}
                      style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                    >
                      {copy('allIncidents')} <ArrowRight size={11} />
                    </Link>
                  )}
                </div>

                <div className="workspace-sheet">
                  {incidentFeed.kind !== 'ready' ? (
                    <OverviewFeedNotice
                      kind={incidentFeed.kind}
                      loadingText={copy('loadingIncidents')}
                      unavailableText={copy('incidentsUnavailable')}
                      errorText={copy('incidentsError')}
                      retryText={copy('retryIncidents')}
                      retry={retryIncidents}
                    />
                  ) : activeIncidents.length === 0 ? (
                    <div style={{ padding: '16px', fontSize: '12px', color: 'var(--text-dim)' }}>
                      {t('overview.noIncidents')}
                    </div>
                  ) : (
                    activeIncidents.map((inc) => (
                      <OverviewRecordRow
                        key={inc.id}
                        href={`/events/${eventId}/incidents/${inc.id}`}
                        code={<RecordIdentifier value={inc.incidentNumber} id={inc.id} prefix="INC" />}
                        title={inc.title}
                      >
                        {inc.priority && <PriorityBadge priority={inc.priority} />}
                        <StatusBadge status={inc.status} />
                      </OverviewRecordRow>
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
                  {labFeed.kind !== 'ready' ? (
                    <OverviewFeedNotice
                      kind={labFeed.kind}
                      loadingText={copy('loadingLab')}
                      unavailableText={copy('labUnavailable')}
                      errorText={copy('labError')}
                      retryText={copy('retryLab')}
                      retry={retryLab}
                    />
                  ) : activeLabRequests.length === 0 ? (
                    <div style={{ padding: '16px', fontSize: '12px', color: 'var(--text-dim)' }}>
                      {t('overview.noAnalysis')}
                    </div>
                  ) : (
                    activeLabRequests.map((lab) => (
                      <OverviewRecordRow
                        key={lab.id}
                        href={`/events/${eventId}/lab/${lab.id}`}
                        code={<RecordIdentifier value={lab.analysisNumber} id={lab.id} prefix="LAB" />}
                        title={lab.analysisType}
                        summary={lab.purpose}
                      >
                        <StatusBadge status={lab.status} />
                      </OverviewRecordRow>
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
                      <OverviewRecordRow
                        key={lab.id}
                        href={`/events/${eventId}/lab/${lab.id}`}
                        code={<RecordIdentifier value={lab.analysisNumber} id={lab.id} prefix="LAB" />}
                        title={lab.analysisType}
                      >
                        <StatusBadge status={lab.status} />
                      </OverviewRecordRow>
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
                  {evidenceFeed.kind !== 'unavailable' && (
                    <Link
                      href={`/events/${eventId}/evidence`}
                      style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                    >
                      {copy('allEvidence')} <ArrowRight size={11} />
                    </Link>
                  )}
                </div>

                <div className="workspace-sheet">
                  {evidenceFeed.kind !== 'ready' ? (
                    <OverviewFeedNotice
                      kind={evidenceFeed.kind}
                      loadingText={copy('loadingEvidence')}
                      unavailableText={copy('evidenceUnavailable')}
                      errorText={copy('evidenceError')}
                      retryText={copy('retryEvidence')}
                      retry={retryEvidence}
                    />
                  ) : recentEvidence.length === 0 ? (
                    <div style={{ padding: '16px', fontSize: '12px', color: 'var(--text-dim)' }}>
                      {t('overview.noEvidence')}
                    </div>
                  ) : (
                    recentEvidence.map((ev) => (
                      <OverviewRecordRow
                        key={ev.id}
                        href={`/events/${eventId}/evidence/${ev.id}`}
                        code={<RecordIdentifier value={ev.evidenceNumber} id={ev.id} prefix="E" />}
                        title={ev.title}
                        summary={evidenceTypes[ev.evidenceType] ?? ev.evidenceType}
                      >
                        <StatusBadge status={ev.status} />
                      </OverviewRecordRow>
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
