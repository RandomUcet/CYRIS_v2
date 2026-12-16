'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  Clock3,
  Radio,
  RefreshCw,
  Server,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { ExconDashboardResponseSchema, type ExconDashboardResponse } from '@cyris/contracts';
import { AppShell } from '@/components/layout/AppShell';
import { exconAttention, exconInfrastructureStatus, snapshotFreshness, type ExconInfrastructureStatus } from '@/lib/excon-workspace';
import { ExconGenerationJobs } from '@/components/excon/ExconGenerationJobs';
import { useServiceReadOnly } from '@/hooks/useServiceStatus';
import { DefconPanel } from '@/components/command/DefconPanel';
import { ExconScenarioTimeline } from '@/components/excon/ExconScenarioTimeline';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { apiClient } from '@/lib/api-client';
import {
  formatBroadcastKind,
  formatHoldModule,
  formatInjectStatus,
  formatPriority,
  getExconOpsCopy,
  intlLocaleTag,
} from './excon-ops-copy';
import styles from './ExconConsole.module.css';

type Dashboard = ExconDashboardResponse;
type FeedTab = 'injects' | 'scheduled' | 'recent' | 'activity';
type InfraState = 'checking' | 'stale' | ExconInfrastructureStatus;

const FEED_TABS: readonly FeedTab[] = ['injects', 'scheduled', 'recent', 'activity'];

function percentage(n: number, total: number) {
  return total > 0 ? Math.max(0, Math.min(100, Math.round((100 * n) / total))) : 0;
}

function Progress({
  value,
  total,
  label,
}: {
  value: number;
  total: number;
  label: string;
}) {
  const pct = percentage(value, total);
  return (
    <div className={styles.progressBlock}>
      <div className={styles.progressHeader}>
        <span>{label}</span>
        <span className={styles.progressValue}>
          {value} / {total} · {total > 0 ? `${pct}%` : '—'}
        </span>
      </div>
      {total > 0 && (
        <div
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          className={styles.progressTrack}
        >
          <div className={styles.progressFill} style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}

function DashboardPage({ eventId }: { eventId: string }) {
  const { hasPermission, viewAs, isPlatformAdmin, loading: authLoading } = useAuth();
  const { locale, t, formatTime } = usePreferences();
  const copy = getExconOpsCopy(locale);
  const copyRef = useRef(copy);
  copyRef.current = copy;

  const allowed = !viewAs && hasPermission('scenario.manage',eventId);
  const [snapshot, setSnapshot] = useState<Dashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [showDefcon, setShowDefcon] = useState(false);
  const [activeTab, setActiveTab] = useState<FeedTab>('injects');
  const [infra, setInfra] = useState<{ status: ExconInfrastructureStatus; checkedAt: number } | null>(null);
  const infraRequest = useRef<AbortController | null>(null);

  const clockReadOnly = useServiceReadOnly('scenario');
  const clockMutation = useRef(false);
  const [clockBusy, setClockBusy] = useState(false);
  const [clockError, setClockError] = useState('');
  const [clockConfirmAction, setClockConfirmAction] = useState<'PAUSE' | 'RESUME' | null>(null);
  const [releasingInjectId, setReleasingInjectId] = useState<string | null>(null);
  const [confirmInjectId, setConfirmInjectId] = useState<string | null>(null);
  const [injectError, setInjectError] = useState('');
  const canControlDefcon=allowed&&hasPermission('command.read',eventId)&&hasPermission('command.defcon.change',eventId);
  const canReleaseInject = allowed && !clockReadOnly && hasPermission('scenario.release', eventId);

  const [now, setNow] = useState(() => Date.now());
  const controllerRef = useRef<AbortController | null>(null);
  const tabRefs = useRef<Record<FeedTab, HTMLButtonElement | null>>({
    injects: null,
    scheduled: null,
    recent: null,
    activity: null,
  });

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 10000);
    return () => window.clearInterval(timer);
  }, []);

  const generation = useRef(0);
  const inFlight = useRef<number | null>(null);
  const format = (value: string | null | undefined) => (value ? formatTime(value) : '—');

  const formatScenarioClock = (value: string | null | undefined, timeZone: string) => {
    if (!value) return '—';
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '—';
    try {
      return new Intl.DateTimeFormat(intlLocaleTag(locale), {
        dateStyle: 'short',
        timeStyle: 'short',
        timeZone,
      }).format(date);
    } catch {
      return format(value);
    }
  };

  const checkInfra = useCallback(async () => {
    if (authLoading || !allowed || !isPlatformAdmin || viewAs || infraRequest.current) return;
    const controller = new AbortController();
    infraRequest.current = controller;
    try {
      const result = await apiClient.getReadiness(controller.signal);
      if (!controller.signal.aborted) {
        setInfra({ status: exconInfrastructureStatus(result), checkedAt: Date.now() });
      }
    } finally {
      if (infraRequest.current === controller) infraRequest.current = null;
    }
  }, [authLoading, allowed, isPlatformAdmin, viewAs]);

  const refresh = useCallback(async () => {
    if (authLoading || !allowed || clockMutation.current || inFlight.current !== null) return;
    const request = ++generation.current;
    inFlight.current = request;
    const controller = new AbortController();
    controllerRef.current = controller;
    setRefreshing(true);
    try {
      const result = await apiClient.getExconDashboard(eventId, controller.signal);
      if (generation.current !== request) return;
      const parsed = result.ok ? ExconDashboardResponseSchema.safeParse(result.data) : null;
      if (parsed?.success && parsed.data.event.id === eventId) {
        setSnapshot(parsed.data);
        setNow(Date.now());
        setError('');
      } else {
        const responseEventId = result.ok ? result.data?.event?.id : null;
        if ([401, 403, 404].includes(result.status ?? 0) || (responseEventId && responseEventId !== eventId)) {
          setSnapshot(null);
        }
        setError(copyRef.current.loadError);
      }
    } catch {
      if (!controller.signal.aborted && generation.current === request) {
        setError(copyRef.current.connectionError);
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
      if (inFlight.current === request) inFlight.current = null;
      if (generation.current === request) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [eventId, authLoading, allowed]);

  useEffect(() => {
    setSnapshot(null);
    setError('');
    setLoading(true);
    setRefreshing(false);
    if (!authLoading && allowed) {
      void refresh();
    }
    return () => {
      generation.current++;
      inFlight.current = null;
      controllerRef.current?.abort();
      controllerRef.current = null;
    };
  }, [refresh, authLoading, allowed]);

  useEffect(() => {
    setInfra(null);
    void checkInfra();
    return () => {
      infraRequest.current?.abort();
      infraRequest.current = null;
    };
  }, [checkInfra]);

  useEffect(() => {
    if (authLoading || !allowed || !autoRefresh) return;
    const poll = () => {
      if (!document.hidden) {
        void refresh();
        void checkInfra();
      }
    };
    const timer = window.setInterval(poll, 20000);
    document.addEventListener('visibilitychange', poll);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', poll);
    };
  }, [refresh, checkInfra, authLoading, allowed, autoRefresh]);

  useEffect(() => {
    const changed = () => {
      if (!document.hidden) void refresh();
    };
    window.addEventListener('cyris:defcon-updated', changed);
    return () => window.removeEventListener('cyris:defcon-updated', changed);
  }, [refresh]);

  const base = '/events/' + eventId;

  if (!authLoading && !allowed) {
    return (
      <AppShell breadcrumbs={[{ label: 'EXCON' }]}>
        <div className="excon-optimized mx-auto max-w-5xl p-6">
          <h1 className={styles.title}>{copy.deniedTitle}</h1>
          <p role="alert" className={styles.deniedBox}>
            {copy.deniedBody}
          </p>
        </div>
      </AppShell>
    );
  }

  const attention = snapshot
    ? exconAttention(snapshot).filter(({ key }) => key !== 'holds').map((item) => ({
        ...item,
        href: item.route ? base + item.route : null,
        label: copy.attentionLabels[item.key] ?? (locale === 'cs' ? item.cs : item.en),
      }))
    : [];

  const freshness = snapshotFreshness(snapshot?.asOf, now, autoRefresh, Boolean(error));

  const canChangeClock =
    allowed &&
    !clockReadOnly &&
    Boolean(snapshot?.scenarioClock) &&
    !['CLOSED','ARCHIVED'].includes(snapshot?.event.status ?? '') &&
    freshness==='fresh' &&
    !refreshing &&
    !clockBusy;

  async function toggleClock(confirmedAction?: 'PAUSE' | 'RESUME') {
    if (!canChangeClock || !snapshot?.scenarioClock || clockMutation.current) return;
    const action = snapshot.scenarioClock.paused ? 'RESUME' : 'PAUSE';
    if (confirmedAction !== action) {
      setClockConfirmAction(action);
      return;
    }
    setClockConfirmAction(null);
    clockMutation.current = true;
    setClockBusy(true);
    setClockError('');
    try {
      const result = await apiClient.updateScenarioClock(eventId,{action});
      if (!result.ok || !result.data) {
        throw Error(result.error || copy.clockChangeFailed);
      }
    } catch (cause) {
      setClockError(cause instanceof Error ? cause.message : copy.clockChangeFailed);
    } finally {
      clockMutation.current = false;
      setClockBusy(false);
      void refresh();
    }
  }

  async function handleQuickRelease(injectId: string) {
    if (!canReleaseInject || releasingInjectId) return;
    setReleasingInjectId(injectId);
    setInjectError('');
    try {
      const res = await apiClient.releaseScenarioInject(eventId, injectId);
      if (!res.ok) throw new Error(res.error || copy.releaseInjectFailed);
      setConfirmInjectId(null);
      void refresh();
    } catch (cause) {
      setInjectError(cause instanceof Error ? cause.message : copy.releaseInjectFailed);
    } finally {
      setReleasingInjectId(null);
    }
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, current: FeedTab) {
    const idx = FEED_TABS.indexOf(current);
    let nextIdx = -1;
    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % FEED_TABS.length;
    else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + FEED_TABS.length) % FEED_TABS.length;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = FEED_TABS.length - 1;
    if (nextIdx >= 0) {
      event.preventDefault();
      const nextTab = FEED_TABS[nextIdx];
      setActiveTab(nextTab);
      tabRefs.current[nextTab]?.focus();
    }
  }

  const infraState: InfraState = !infra ? 'checking' : now - infra.checkedAt > 60000 ? 'stale' : infra.status;
  const infraStatusText =
    infraState === 'operational'
      ? copy.infraOperational
      : infraState === 'degraded'
        ? copy.infraDegraded
        : infraState === 'unavailable'
          ? copy.infraUnavailable
          : infraState === 'stale'
            ? copy.infraStale
            : copy.infraChecking;

  return (
    <AppShell
      breadcrumbs={[
        { label: copy.operationBreadcrumb, href: base + '/overview' },
        { label: 'EXCON' },
      ]}
    >
      <div className={`excon-optimized excon-console ${styles.console}`}>
        <header className={styles.header}>
          <div className={styles.headerIdentity}>
            <div className={styles.titleRow}>
              <h1 className={styles.title}>{t('workspace.excon.title')}</h1>
              <span className={styles.scopePill}>{copy.exerciseScopeTag}</span>
            </div>
            <p className={styles.subtitle}>
              <span>{snapshot ? snapshot.event.name : error ? '' : copy.loadingOperation}</span>
              {snapshot && <span>· {t('status.' + snapshot.event.status.toLowerCase())}</span>}
            </p>
          </div>
          <div className={styles.controls}>
            {isPlatformAdmin && !viewAs && (
              <Link
                href="/admin/health"
                className={styles.infraBadge}
                data-infra={infraState}
                title={copy.infraHint}
              >
                <Server size={13} aria-hidden="true" />
                <span className={styles.infraDot} aria-hidden="true" />
                <span>
                  {copy.infraLabel}: <strong>{infraStatusText}</strong>
                </span>
              </Link>
            )}
            <label className={styles.liveToggle}>
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
              />
              {copy.liveRefresh}
            </label>
            <div className={styles.updatedMeta}>
              <span>{copy.updated}</span>
              <strong>{snapshot ? format(snapshot.asOf) : '—'}</strong>
            </div>
            <button
              type="button"
              disabled={refreshing || authLoading}
              onClick={() => {
                void refresh();
                void checkInfra();
              }}
              aria-label={copy.refreshInfo}
              className={styles.refreshBtn}
            >
              <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
              {copy.refresh}
            </button>
          </div>
        </header>

        {snapshot && (
          <div className={styles.freshnessBar} data-state={freshness} role="status">
            <span className={styles.freshnessPrimary}>
              {freshness === 'fresh'
                ? copy.freshCurrent
                : freshness === 'paused'
                  ? copy.freshPaused
                  : copy.freshStale}
            </span>
            <span>{copy.activeAccountsNote}</span>
          </div>
        )}

        {!autoRefresh && (
          <p role="status" className={styles.alertBanner}>
            {copy.autoRefreshPausedNote}
          </p>
        )}

        {error && (
          <p role="alert" className={styles.alertBanner}>
            {error} {snapshot ? copy.showingLastSnapshot : ''}
          </p>
        )}

        {(() => {
          const totalScopedHolds = (snapshot?.holds.unitHolds ?? 0) + (snapshot?.holds.userHolds ?? 0);
          const renderHoldsStrip = () =>
            snapshot && (snapshot.holds.active + totalScopedHolds) > 0 ? (
              <div role="status" className={styles.holdsStrip}>
                <div className={styles.holdsText}>
                  <ShieldAlert size={14} aria-hidden="true" />
                  <strong>
                    {copy.holdsActive} · {snapshot.holds.active}
                  </strong>
                  {snapshot.holds.modules.length > 0 && (
                    <span>
                      {copy.affectedModules}:{' '}
                      {snapshot.holds.modules
                        .map((mod) => formatHoldModule(mod, locale))
                        .join(', ')}
                    </span>
                  )}
                  {totalScopedHolds > 0 && (
                    <span>· {copy.unitHoldsNote(snapshot.holds.unitHolds ?? 0, snapshot.holds.userHolds ?? 0)}</span>
                  )}
                  <span>· {copy.holdsDeliveryNote}</span>
                </div>
                {isPlatformAdmin && (
                  <Link href={base + '/excon/availability'} className={styles.holdsAction}>
                    {copy.manageAvailability}
                    <ArrowRight size={13} aria-hidden="true" />
                  </Link>
                )}
              </div>
            ) : null;

          return (
            <>
              {snapshot && (attention.length > 0 || snapshot.holds.active > 0) && (
                <section
                  className={styles.attentionBar}
                  aria-label={copy.needsAttention}
                >
                  {attention.length > 0 && (
                    <div className={styles.attentionTop}>
                      <h2 className={styles.attentionTitle}>
                        <AlertTriangle size={14} aria-hidden="true" />
                        {copy.needsAttention}
                      </h2>
                      <div className={styles.attentionChips}>
                        {attention.map((item) => {
                          const inner = (
                            <>
                              <span className={styles.attentionCount}>{item.count}</span>
                              <span>{item.label}</span>
                              {item.href && <ArrowRight size={12} aria-hidden="true" />}
                            </>
                          );
                          return item.href ? (
                            <Link key={item.key} href={item.href} className={styles.attentionChip}>
                              {inner}
                            </Link>
                          ) : (
                            <span key={item.key} className={styles.attentionChip}>
                              {inner}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  {renderHoldsStrip()}
                </section>
              )}
              {snapshot && attention.length === 0 && snapshot.holds.active === 0 && totalScopedHolds > 0 && (
                <section className={styles.attentionBar} aria-label={copy.holdsActive}>
                  {renderHoldsStrip()}
                </section>
              )}
            </>
          );
        })()}

        <div className={styles.contextLinks}>
          {allowed && snapshot?.scenarioClock && (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={!canChangeClock}
              onClick={() => void toggleClock()}
            >
              {t(snapshot.scenarioClock.paused ? 'control.clockResume' : 'control.clockPause')}
            </button>
          )}
          {canControlDefcon && (
            <button
              type="button"
              className="btn btn-secondary"
              aria-expanded={showDefcon}
              onClick={() => setShowDefcon((value) => !value)}
            >
              {t('control.defcon')}
            </button>
          )}
          {hasPermission('command.read', eventId) && (
            <Link href={base + '/command'}>
              {t('workspace.excon.command')}
              <ArrowRight size={13} aria-hidden="true" />
            </Link>
          )}
          <Link href={base + '/broadcast'}>
            {copy.composeNoticeLink}
            <ArrowRight size={13} aria-hidden="true" />
          </Link>
          <Link href={base + '/timeline'}>
            {copy.timelineLink}
            <ArrowRight size={13} aria-hidden="true" />
          </Link>
          {hasPermission('evaluation.read', eventId) && (
            <Link href={base + '/evaluation'}>
              {copy.evaluationLink}
              <ArrowRight size={13} aria-hidden="true" />
            </Link>
          )}
          {hasPermission('evaluation.read', eventId) && (
            <Link href={base + '/evaluation/observations'}>
              {copy.observationsLink}
              <ArrowRight size={13} aria-hidden="true" />
            </Link>
          )}
          <Link href={base + '/excon/checklists'}>
            {locale === 'cs' ? 'Kontrolní seznamy' : locale === 'de' ? 'Checklisten' : locale === 'pl' ? 'Listy kontrolne' : 'Team checklists'}
            <ArrowRight size={13} aria-hidden="true" />
          </Link>
          <Link href={base + '/support'}>
            {t('workspace.excon.support')}
            <ArrowRight size={13} aria-hidden="true" />
          </Link>
        </div>

        {clockConfirmAction && canChangeClock && (
          <div role="region" aria-label={t(clockConfirmAction === 'PAUSE' ? 'control.clockPause' : 'control.clockResume')} className={styles.alertBanner} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, justifyContent: 'space-between' }}>
            <span>{clockConfirmAction === 'PAUSE' ? copy.clockPauseConfirm : copy.clockResumeConfirm}</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={clockBusy}
                onClick={() => void toggleClock(clockConfirmAction)}
              >
                {t(clockConfirmAction === 'PAUSE' ? 'control.clockPause' : 'control.clockResume')}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={clockBusy}
                onClick={() => setClockConfirmAction(null)}
              >
                {locale === 'cs' ? 'Zrušit' : locale === 'de' ? 'Abbrechen' : locale === 'pl' ? 'Anuluj' : 'Cancel'}
              </button>
            </div>
          </div>
        )}
        {clockError && (
          <p role="alert" className={styles.alertBanner}>
            {clockError}
          </p>
        )}
        {canControlDefcon&&showDefcon&&<DefconPanel key={eventId} eventId={eventId}/>}

        {authLoading||loading&&!snapshot?(
          <div role="status" className={styles.loadingBox}>
            {copy.loadingSnapshot}
          </div>
        ) : snapshot ? (
          <>
            <section className={styles.statusStrip} aria-label={copy.operationStatusLabel}>
              <article className={styles.statusCell}>
                <div className={styles.statusLabel}>
                  <ShieldAlert size={13} aria-hidden="true" />
                  {copy.defconLabel}
                </div>
                <p
                  className={styles.metric}
                  data-defcon={snapshot.defcon.level ?? undefined}
                >
                  {snapshot.defcon.level
                    ? `DEFCON ${snapshot.defcon.level}`
                    : copy.defconNotSet}
                </p>
                <p className={styles.statusHint}>
                  {snapshot.defcon.updatedAt
                    ? format(snapshot.defcon.updatedAt)
                    : copy.defconNoChange}
                </p>
              </article>

              <article className={styles.statusCell}>
                <div className={styles.statusLabel}>
                  <Clock3 size={13} aria-hidden="true" />
                  {copy.scenarioClockLabel}
                </div>
                <p className={styles.metric}>
                  {formatScenarioClock(
                    snapshot.scenarioClock?.scenarioTime,
                    snapshot.event.timezone
                  )}
                </p>
                {snapshot.scenarioClock ? (
                  <div className={styles.clockMetaRow}>
                    <span
                      className={styles.clockStatePill}
                      data-state={snapshot.scenarioClock.paused ? 'paused' : 'active'}
                    >
                      {snapshot.scenarioClock.paused ? copy.clockPaused : copy.clockActiveState}
                    </span>
                    <span className={styles.clockModeBadge}>
                      {snapshot.scenarioClock.mode === 'REAL_TIME'
                        ? copy.clockRealTime
                        : `${copy.clockModeScenario} · ${snapshot.scenarioClock.speedMultiplier}×`}
                    </span>
                  </div>
                ) : (
                  <p className={styles.statusHint}>—</p>
                )}
              </article>

              <article className={styles.statusCell}>
                <div className={styles.statusLabel}>
                  <Radio size={13} aria-hidden="true" />
                  {copy.activePhaseLabel}
                </div>
                <p className={styles.metric}>
                  {snapshot.phases.completed} / {snapshot.phases.total}
                </p>
                <p className={styles.statusHint}>
                  {snapshot.activePhase
                    ? `${snapshot.activePhase.code} · ${snapshot.activePhase.title}`
                    : copy.noActivePhase}
                </p>
              </article>

              <article className={styles.statusCell}>
                <div className={styles.statusLabel}>
                  <Users size={13} aria-hidden="true" />
                  {copy.teamsAndMembersLabel}
                </div>
                <p className={styles.metric}>
                  {snapshot.participation.activeTeams} {copy.teamsWord} ·{' '}
                  {snapshot.participation.activeUsers}
                </p>
                <p className={styles.statusHint}>
                  {snapshot.participation.activeUsers} {copy.accountsWord}
                </p>
              </article>
            </section>

            {snapshot.operations && (
              <section className={styles.opsStrip} aria-label={copy.opsStripLabel}>
                <Link href={base + '/tasks'} className={styles.opsCell}>
                  <span className={styles.opsCellLabel}>{copy.opsOpenTasks}</span>
                  <span className={styles.opsCellValue}>
                    {snapshot.operations.tasks.open + snapshot.operations.tasks.inProgress}
                  </span>
                  <span className={styles.opsCellMeta}>
                    {copy.opsOverdueTasks}: {snapshot.operations.tasks.overdue} · {copy.opsUnassignedTasks}: {snapshot.operations.tasks.unassigned}
                  </span>
                </Link>
                <Link href={base + '/incidents'} className={styles.opsCell}>
                  <span className={styles.opsCellLabel}>{copy.opsCriticalIncidents}</span>
                  <span className={styles.opsCellValue}>{snapshot.operations.incidents.critical} / {snapshot.operations.incidents.open}</span>
                  <span className={styles.opsCellMeta}>
                    {copy.opsOpenCases}: {snapshot.operations.cases.open}
                  </span>
                </Link>
                <Link href={base + '/lab'} className={styles.opsCell}>
                  <span className={styles.opsCellLabel}>{copy.opsSpecialistQueues}</span>
                  <span className={styles.opsCellValue}>
                    {snapshot.operations.specialistQueues.labPending + snapshot.operations.specialistQueues.labAwaitingApproval + snapshot.operations.specialistQueues.forensicsPending + snapshot.operations.specialistQueues.forensicsAwaitingApproval}
                  </span>
                  <span className={styles.opsCellMeta}>
                    {copy.opsMedicalCourt}: {snapshot.operations.specialistQueues.medicalActive} / {snapshot.operations.specialistQueues.courtOpen}
                  </span>
                </Link>
                <Link href={base + (hasPermission('evaluation.read', eventId) ? '/evaluation/observations' : '/tasks')} className={styles.opsCell}>
                  <span className={styles.opsCellLabel}>{copy.opsEvaluationLabel}</span>
                  <span className={styles.opsCellValue}>
                    {snapshot.operations.evaluation.objectives} / {snapshot.operations.evaluation.observations}
                  </span>
                  <span className={styles.opsCellMeta}>
                    {copy.opsObservationsWord} · {snapshot.operations.evaluation.aarStatus}
                  </span>
                </Link>
              </section>
            )}

            <div className={styles.overviewGrid}>
              <div className={styles.column}>
                <section className={styles.panel} aria-label={copy.tabFeedLabel}>
                  <div role="tablist" aria-label={copy.tabFeedLabel} className={styles.tablist}>
                    <button
                      ref={(el) => {
                        tabRefs.current.injects = el;
                      }}
                      type="button"
                      role="tab"
                      id="excon-tab-injects"
                      aria-selected={activeTab === 'injects'}
                      aria-controls="excon-panel-injects"
                      tabIndex={activeTab === 'injects' ? 0 : -1}
                      className={styles.tabBtn}
                      onClick={() => setActiveTab('injects')}
                      onKeyDown={(e) => handleTabKeyDown(e, 'injects')}
                    >
                      <span>{copy.tabUpcomingInjects}</span>
                      <span className={styles.tabCount}>{snapshot.upcomingInjects.length}</span>
                    </button>
                    <button
                      ref={(el) => {
                        tabRefs.current.scheduled = el;
                      }}
                      type="button"
                      role="tab"
                      id="excon-tab-scheduled"
                      aria-selected={activeTab === 'scheduled'}
                      aria-controls="excon-panel-scheduled"
                      tabIndex={activeTab === 'scheduled' ? 0 : -1}
                      className={styles.tabBtn}
                      onClick={() => setActiveTab('scheduled')}
                      onKeyDown={(e) => handleTabKeyDown(e, 'scheduled')}
                    >
                      <span>{copy.tabScheduledMessages}</span>
                      <span className={styles.tabCount}>{snapshot.upcomingBroadcasts.length}</span>
                    </button>
                    <button
                      ref={(el) => {
                        tabRefs.current.recent = el;
                      }}
                      type="button"
                      role="tab"
                      id="excon-tab-recent"
                      aria-selected={activeTab === 'recent'}
                      aria-controls="excon-panel-recent"
                      tabIndex={activeTab === 'recent' ? 0 : -1}
                      className={styles.tabBtn}
                      onClick={() => setActiveTab('recent')}
                      onKeyDown={(e) => handleTabKeyDown(e, 'recent')}
                    >
                      <span>{copy.tabRecentBroadcasts}</span>
                      <span className={styles.tabCount}>{snapshot.recentBroadcasts.length}</span>
                    </button>
                    <button
                      ref={(el) => {
                        tabRefs.current.activity = el;
                      }}
                      type="button"
                      role="tab"
                      id="excon-tab-activity"
                      aria-selected={activeTab === 'activity'}
                      aria-controls="excon-panel-activity"
                      tabIndex={activeTab === 'activity' ? 0 : -1}
                      className={styles.tabBtn}
                      onClick={() => setActiveTab('activity')}
                      onKeyDown={(e) => handleTabKeyDown(e, 'activity')}
                    >
                      <span>{copy.tabLiveActivity}</span>
                      <span className={styles.tabCount}>{snapshot.recentActivity?.length ?? 0}</span>
                    </button>
                  </div>

                  {activeTab === 'injects' && (
                    <div
                      id="excon-panel-injects"
                      role="tabpanel"
                      aria-labelledby="excon-tab-injects"
                      className={styles.feedList}
                    >
                      <p className={styles.tabNote}>{copy.injectScheduleNote}</p>
                      {injectError && (
                        <p role="alert" className={styles.alertBanner}>{injectError}</p>
                      )}
                      {snapshot.upcomingInjects.length > 0 ? (
                        snapshot.upcomingInjects.map((item) => (
                          <div key={item.id} className={styles.injectRowWrap}>
                            <Link
                              href={base + '/scenario/control#scenario-inject-' + encodeURIComponent(item.id)}
                              className={styles.feedRow}
                            >
                              <div className={styles.feedMain}>
                                <div className={styles.feedMeta}>
                                  <span className={styles.feedCode}>{item.number}</span>
                                  <span
                                    className={styles.priorityBadge}
                                    data-priority={item.priority.toUpperCase()}
                                  >
                                    {formatPriority(item.priority, locale)}
                                  </span>
                                </div>
                                <p className={styles.feedTitle}>{item.title}</p>
                              </div>
                              <div className={styles.feedRight}>
                                <span
                                  className={styles.statusPill}
                                  data-status={item.status.toUpperCase()}
                                >
                                  {formatInjectStatus(item.status, locale)}
                                </span>
                                {item.scheduledAt && (
                                  <span className={styles.time}>
                                    {formatScenarioClock(item.scheduledAt, snapshot.event.timezone)}
                                  </span>
                                )}
                              </div>
                            </Link>
                            {canReleaseInject && item.status === 'READY' && !['CLOSED', 'ARCHIVED'].includes(snapshot.event.status) && (
                              <div className={styles.injectQuickActions}>
                                {confirmInjectId === item.id ? (
                                  <>
                                    <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{copy.releaseConfirmTitle}</span>
                                    <button
                                      type="button"
                                      className={styles.injectReleaseBtn}
                                      disabled={releasingInjectId === item.id}
                                      onClick={() => void handleQuickRelease(item.id)}
                                    >
                                      {copy.releaseNow}
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-secondary"
                                      disabled={releasingInjectId === item.id}
                                      onClick={() => setConfirmInjectId(null)}
                                    >
                                      {locale === 'cs' ? 'Zrušit' : locale === 'de' ? 'Abbrechen' : locale === 'pl' ? 'Anuluj' : 'Cancel'}
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    className="btn btn-secondary"
                                    onClick={() => setConfirmInjectId(item.id)}
                                  >
                                    {copy.releaseNow}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        ))
                      ) : (
                        <p className={styles.emptyText}>{copy.noPendingInjects}</p>
                      )}
                    </div>
                  )}

                  {activeTab === 'scheduled' && (
                    <div
                      id="excon-panel-scheduled"
                      role="tabpanel"
                      aria-labelledby="excon-tab-scheduled"
                      className={styles.feedList}
                    >
                      <p className={styles.tabNote}>{copy.messageScheduleNote}</p>
                      {snapshot.upcomingBroadcasts.length > 0 ? (
                        snapshot.upcomingBroadcasts.map((item) => (
                          <Link
                            key={item.id}
                            href={base + '/broadcast?inspectPlan=' + encodeURIComponent(item.id)}
                            className={styles.feedRow}
                          >
                            <div className={styles.feedMain}>
                              <p className={styles.feedTitle}>{item.title}</p>
                              <div className={styles.feedMeta}>
                                <span>{formatBroadcastKind(item.kind, locale)}</span>
                                <span>·</span>
                                <span>
                                  {item.audience === 'ALL'
                                    ? copy.allAudience
                                    : (item.unitName ?? copy.teamAudience)}
                                </span>
                              </div>
                            </div>
                            <div className={styles.feedRight}>
                              <span className={styles.time}>{format(item.scheduledAt)}</span>
                            </div>
                          </Link>
                        ))
                      ) : (
                        <p className={styles.emptyText}>{copy.noScheduledMessages}</p>
                      )}
                    </div>
                  )}

                  {activeTab === 'recent' && (
                    <div
                      id="excon-panel-recent"
                      role="tabpanel"
                      aria-labelledby="excon-tab-recent"
                      className={styles.feedList}
                    >
                      <p className={styles.tabNote}>{copy.recentAggregateNote}</p>
                      {snapshot.recentBroadcasts.length > 0 ? (
                        snapshot.recentBroadcasts.map((item, index) => (
                          <div key={item.id || index} className={styles.broadcastRow}>
                            <div className={styles.broadcastTop}>
                              <p className={styles.feedTitle}>{item.title}</p>
                              <span className={styles.time}>{format(item.sentAt)}</span>
                            </div>
                            <div className={styles.feedMeta}>
                              <span>{formatBroadcastKind(item.kind, locale)}</span>
                            </div>
                            <Progress
                              label={copy.readLabel}
                              value={item.read}
                              total={item.delivered}
                            />
                          </div>
                        ))
                      ) : (
                        <p className={styles.emptyText}>{copy.noRecentBroadcasts}</p>
                      )}
                    </div>
                  )}

                  {activeTab === 'activity' && (
                    <div
                      id="excon-panel-activity"
                      role="tabpanel"
                      aria-labelledby="excon-tab-activity"
                      className={styles.feedList}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <p className={styles.tabNote}>{copy.activityNote}</p>
                        <Link className={styles.sectionLink} href={base + '/timeline'}>
                          {copy.openTimeline}
                        </Link>
                      </div>
                      {(snapshot.recentActivity?.length ?? 0) > 0 ? (
                        snapshot.recentActivity!.map((act) => {
                          const lower = act.activityType.toLowerCase();
                          const href = lower.startsWith('case.') || lower.startsWith('case_') ? `${base}/cases`
                            : lower.startsWith('task.') || lower.startsWith('task_') ? `${base}/tasks`
                            : lower.startsWith('incident.') || lower.startsWith('incident_') ? `${base}/incidents`
                            : lower.startsWith('evidence.') || lower.startsWith('evidence_') ? `${base}/evidence`
                            : lower.startsWith('briefing.') || lower.startsWith('briefing_') ? `${base}/briefings`
                            : lower.startsWith('inject.') || lower.startsWith('inject_') ? `${base}/scenario/control`
                            : lower.startsWith('lab.') || lower.startsWith('lab_') ? `${base}/lab`
                            : lower.startsWith('forensic') ? `${base}/forensics`
                            : `${base}/timeline`;
                          return (
                            <Link key={act.id} href={href} className={styles.feedRow}>
                              <div className={styles.feedMain}>
                                <div className={styles.feedMeta}>
                                  <span className={styles.feedCode}>{act.activityType.replace(/[._]+/g, ' ')}</span>
                                  {act.actorName && <span>· {act.actorName}</span>}
                                </div>
                                <p className={styles.feedTitle}>{act.title}</p>
                                {act.summary && <p className={styles.activitySummary}>{act.summary}</p>}
                              </div>
                              <div className={styles.feedRight}>
                                <span className={styles.time}>{format(act.occurredAt)}</span>
                              </div>
                            </Link>
                          );
                        })
                      ) : (
                        <p className={styles.emptyText}>{copy.noRecentActivity}</p>
                      )}
                    </div>
                  )}
                </section>

                <section className={styles.panel}>
                  <div className={styles.sectionHeading}>
                    <h2>{copy.teamProgressHeading}</h2>
                    <Link className={styles.sectionLink} href={base + '/tasks'}>
                      {t('nav.tasks')}
                    </Link>
                  </div>
                  {(snapshot.teamProgress?.length ?? 0) > 0 ? (
                    <div className={styles.teamTableWrap}>
                      <table className={styles.teamTable}>
                        <thead>
                          <tr>
                            <th>{copy.teamColumn}</th>
                            <th>{copy.membersColumn}</th>
                            <th>{copy.tasksColumn}</th>
                            <th>{copy.blockedOverdueColumn}</th>
                            <th>{copy.holdsColumn}</th>
                            <th>{copy.briefingAckColumn}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {snapshot.teamProgress!.map((team) => {
                            const attentionTasks = team.blockedTasks + team.overdueTasks;
                            const taskDenominator = Math.max(1, team.openTasks + team.overdueTasks);
                            const attentionPct = attentionTasks > 0
                              ? Math.min(100, Math.round((attentionTasks / taskDenominator) * 100))
                              : 0;
                            const ackPct = team.briefingsTotal > 0
                              ? Math.min(100, Math.round((team.briefingsAcknowledged / team.briefingsTotal) * 100))
                              : 0;
                            return (
                              <tr key={team.unitId}>
                                <td><strong>{team.name}</strong></td>
                                <td>{team.memberCount}</td>
                                <td>{team.openTasks}</td>
                                <td>
                                  <div className={styles.miniBarWrap}>
                                    <span>{team.blockedTasks} / {team.overdueTasks}</span>
                                    {attentionTasks > 0 && (
                                      <span className={styles.miniBarTrack} aria-hidden="true">
                                        <span className={styles.miniBarFill} data-tone="warn" style={{ width: `${attentionPct}%` }} />
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td>{team.activeHolds}</td>
                                <td>
                                  <div className={styles.miniBarWrap}>
                                    <span>{team.briefingsAcknowledged} / {team.briefingsTotal}</span>
                                    {team.briefingsTotal > 0 && (
                                      <span className={styles.miniBarTrack} aria-hidden="true">
                                        <span
                                          className={styles.miniBarFill}
                                          data-tone={ackPct === 100 ? 'ok' : undefined}
                                          style={{ width: `${ackPct}%` }}
                                        />
                                      </span>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className={styles.emptyText}>{copy.noTeamsYet}</p>
                  )}
                </section>

                <ExconScenarioTimeline
                  snapshot={snapshot}
                  locale={locale}
                  freshness={freshness}
                  href={base + '/scenario/control'}
                />
              </div>

              <div className={styles.column}>
                <ExconGenerationJobs
                  key={eventId}
                  eventId={eventId}
                  writable={allowed && !['CLOSED','ARCHIVED'].includes(snapshot.event.status)}
                />

                <section className={styles.panel}>
                  <div className={styles.sectionHeading}>
                    <h2>{copy.pipelineHeading}</h2>
                    <Link className={styles.sectionLink} href={base + '/scenario/control'}>
                      {copy.openRunSheet}
                    </Link>
                  </div>
                  <div className={styles.metricsGrid6}>
                    {(
                      [
                        [copy.total, snapshot.injects.total],
                        [copy.ready, snapshot.injects.ready],
                        [copy.blocked, snapshot.injects.blocked],
                        [copy.scheduled, snapshot.injects.scheduled],
                        [copy.released, snapshot.injects.released],
                        [copy.drafts, snapshot.injects.draft],
                      ] as const
                    ).map(([name, value]) => (
                      <div key={name} className={styles.metricCell}>
                        <p className={styles.metricValue}>{value}</p>
                        <p className={styles.metricName}>{name}</p>
                      </div>
                    ))}
                  </div>
                  <Progress
                    value={snapshot.injects.released}
                    total={snapshot.injects.total}
                    label={copy.releasedInjects}
                  />

                  <hr className={styles.divider} />

                  <div className={styles.sectionHeading}>
                    <h2>{copy.messagingHeading}</h2>
                    <Link className={styles.sectionLink} href={base + '/broadcast'}>
                      {copy.manageNotices}
                    </Link>
                  </div>
                  <div className={styles.metricsGrid4}>
                    {(
                      [
                        [copy.drafts, snapshot.broadcasts.draft],
                        [copy.scheduled, snapshot.broadcasts.scheduled],
                        [copy.sent, snapshot.broadcasts.sent],
                        [copy.failed, snapshot.broadcasts.failed],
                      ] as const
                    ).map(([name, value]) => (
                      <div key={name} className={styles.metricCell}>
                        <p className={styles.metricValue}>{value}</p>
                        <p className={styles.metricName}>{name}</p>
                      </div>
                    ))}
                  </div>
                  <div className={styles.progressGroup}>
                    <Progress
                      label={copy.noticesRead}
                      value={snapshot.participation.broadcastsRead}
                      total={snapshot.participation.broadcastReceipts}
                    />
                    <Progress
                      label={copy.briefingsRead}
                      value={snapshot.participation.briefingsRead}
                      total={snapshot.participation.briefingReceipts}
                    />
                    <Progress
                      label={copy.briefingsAck}
                      value={snapshot.participation.briefingsAcknowledged}
                      total={snapshot.participation.briefingReceipts}
                    />
                  </div>
                </section>
              </div>
            </div>

            <footer className={styles.footer}>{copy.footerNote}</footer>
          </>
        ) : null}
      </div>
    </AppShell>
  );
}

export default function ExconPage() {
  const params = useParams<{ eventId: string }>();
  const { currentUser, viewAs } = useAuth();
  return (
    <DashboardPage
      key={JSON.stringify([params.eventId, currentUser?.user.id, viewAs?.id])}
      eventId={params.eventId}
    />
  );
}
