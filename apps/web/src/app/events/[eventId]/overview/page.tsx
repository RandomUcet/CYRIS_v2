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
import { UnitCapabilityKeys, type MyWorkResponse, type TimelineResponse } from '@cyris/contracts';

type TimelineState =
  | { kind: 'loading' | 'unavailable' | 'error' }
  | { kind: 'ready'; items: TimelineResponse['items'] };

export default function OverviewPage() {
  const params = useParams();
  const eventId = params['eventId'] as string;
  const { currentUser, viewAs } = useAuth();
  const scope = JSON.stringify([eventId, currentUser?.user.id, viewAs?.id]);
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
  const [cases, setCases] = useState<any[]>([]);
  const [evidence, setEvidence] = useState<any[]>([]);
  const [labAnalyses, setLabAnalyses] = useState<any[]>([]);
  const [myWork, setMyWork] = useState<MyWorkResponse | null>(null);
  const [timeline, setTimeline] = useState<TimelineState>({ kind: 'loading' });
  const [timelineAttempt, setTimelineAttempt] = useState(0);

  useEffect(() => {
    if (!eventId || authLoading || !hasUser) return;

    let active = true;
    const loadOverview = async () => {
      setLoading(true);
      try {
        const [incRes, caseRes, evRes, labRes, myWorkRes] = await Promise.all([
          apiClient.getIncidents(eventId),
          apiClient.getCases(eventId),
          apiClient.getEvidence(eventId),
          apiClient.getLabAnalyses(eventId),
          apiClient.listMyWork(eventId, { view: 'personal', sort: 'urgency', limit: 5 }).catch(() => null),
        ]);

        if (!active) return;
        if (incRes.ok && incRes.data) setIncidents(incRes.data);
        if (caseRes.ok && caseRes.data) setCases(caseRes.data);
        if (evRes.ok && evRes.data) setEvidence(evRes.data);
        if (labRes.ok && labRes.data) setLabAnalyses(labRes.data);
        if (myWorkRes && myWorkRes.ok && myWorkRes.data) setMyWork(myWorkRes.data);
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
  const activeCases = cases
    .filter((c) => c.status === 'INVESTIGATING' || c.status === 'ACTIVE' || c.priority === 'CRITICAL' || c.priority === 'HIGH')
    .slice(0, 5);
  const activeIncidents = incidents
    .filter((i) => i.status !== 'CLOSED' && i.status !== 'RESOLVED')
    .slice(0, 5);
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
            {/* 0. MY WORK & DEADLINES (Compact operational queue, silent skip when unavailable) */}
            {myWork && (
              <div>
                <div className="cyris-section-header">
                  <span className="cyris-section-title">
                    <span className="cyris-signal-marker" />
                    {copy('myWorkTitle')}
                  </span>
                  <Link
                    href={`/events/${eventId}/my-work`}
                    style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                  >
                    {copy('openMyWork')} <ArrowRight size={11} />
                  </Link>
                </div>
                {myWork.summary && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', fontSize: '11.5px', color: 'var(--text-secondary)', marginBottom: '8px' }}>
                    <Link href={`/events/${eventId}/my-work?overdue=1`} style={{ color: myWork.summary.overdueCount > 0 ? 'var(--status-danger)' : 'inherit', fontWeight: myWork.summary.overdueCount > 0 ? 600 : 400 }}>
                      {copy('overdueLabel')}: {myWork.summary.overdueCount}
                    </Link>
                    <Link href={`/events/${eventId}/my-work?view=requested`}>
                      {copy('resultsReadyLabel')}: {myWork.summary.resultsReadyCount}
                    </Link>
                    <Link href={`/events/${eventId}/communications`}>
                      {copy('unreadMessagesLabel')}: {myWork.summary.unreadMessagesCount}
                    </Link>
                    <Link href={`/events/${eventId}/briefings`}>
                      {copy('pendingBriefingsLabel')}: {myWork.summary.pendingBriefingsCount}
                    </Link>
                  </div>
                )}
                <div className="workspace-sheet">
                  {myWork.items.length === 0 ? (
                    <div style={{ padding: '14px 16px', fontSize: '12px', color: 'var(--text-dim)' }}>
                      {copy('noMyWork')}
                    </div>
                  ) : (
                    myWork.items.map((item) => {
                      const overdue = Boolean(
                        item.dueAt &&
                        Date.parse(item.dueAt) < Date.now() &&
                        !['COMPLETED', 'CANCELLED', 'APPROVED', 'REJECTED', 'FULFILLED', 'DECLINED', 'CLOSED', 'DECEASED'].includes(item.status)
                      );
                      return (
                        <Link
                          key={`${item.kind}-${item.id}`}
                          href={item.href}
                          className="workspace-row"
                        >
                          <div style={{ minWidth: '90px' }}>
                            <RecordIdentifier value={item.identifier} prefix="" />
                          </div>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
                              {item.title}
                            </div>
                            <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                              {[item.assignedUnitName, item.assignedToDisplayName, item.reportAvailable ? copy('approvedReport') : ''].filter(Boolean).join(' · ')}
                            </div>
                          </div>
                          {item.dueAt && (
                            <span style={{ fontSize: '11px', fontFamily: 'var(--font-mono)', color: overdue ? 'var(--status-danger)' : 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                              {copy('duePrefix')} {formatTime(item.dueAt)}
                            </span>
                          )}
                          {item.priority && <PriorityBadge priority={item.priority} />}
                          <StatusBadge status={item.status} />
                        </Link>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* 1. INVESTIGATION SECTION (If user has investigation capability or platform admin) */}
            {hasInvestigation && (
              <div>
                <div className="cyris-section-header">
                  <span className="cyris-section-title">
                    <span className="cyris-signal-marker" />
                    {t('overview.investigations')}
                  </span>
                  <Link
                    href={`/events/${eventId}/cases`}
                    style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                  >
                    {t('overview.allCases')} <ArrowRight size={11} />
                  </Link>
                </div>

                <div className="workspace-sheet">
                  {activeCases.length === 0 ? (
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
            {(hasChemical || hasForensics) && (
              <div>
                <div className="cyris-section-header">
                  <span className="cyris-section-title">
                    <span className="cyris-signal-marker" />
                    {copy('analysis')}
                  </span>
                  <Link
                    href={`/events/${eventId}/lab`}
                    style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                  >
                    {copy('allRequests')} <ArrowRight size={11} />
                  </Link>
                </div>

                <div className="workspace-sheet">
                  {activeLabRequests.length === 0 ? (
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
                            {lab.title || lab.analysisType}
                          </div>
                          <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                            {lab.analysisType}
                          </div>
                        </div>
                        <PriorityBadge priority={lab.priority || 'MEDIUM'} />
                        <StatusBadge status={lab.status} />
                      </Link>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* 4. COMPLETED DETERMINATIONS (For Laboratory context) */}
            {hasChemical && !hasInvestigation && (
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
                            {lab.title || lab.analysisType}
                          </div>
                          {lab.reportAvailable && lab.conclusion && (
                            <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                              {lab.conclusion}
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
