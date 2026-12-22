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
import { BinarySwitch } from '@/components/common/BinarySwitch';
import {
  EXCON_QUICK_RELEASE_TIMEOUT_MS,
  evaluateQuickReleaseGate,
  exconAttention,
  exconInfrastructureStatus,
  isUncertainReleaseOutcome,
  snapshotFreshness,
  type ExconInfrastructureStatus,
  type ExconQuickReleaseBlockReason,
} from '@/lib/excon-workspace';
import { ExconGenerationJobs } from '@/components/excon/ExconGenerationJobs';
import { useServiceReadOnly, useServiceStatus } from '@/hooks/useServiceStatus';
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
type QuickReleaseConfirmTarget = {
  eventId: string;
  injectId: string;
  number: string;
  title: string;
};
type QuickReleaseFeedback = {
  tone: 'info' | 'warning' | 'error' | 'success';
  message: string;
  showRefresh?: boolean;
};

function releaseBlockMessage(
  reason: ExconQuickReleaseBlockReason,
  autoRefresh: boolean,
  copy: ReturnType<typeof getExconOpsCopy>,
): string {
  switch (reason) {
    case 'view_as':
      return copy.releaseBlockedViewAs;
    case 'permission':
      return copy.releaseBlockedPermission;
    case 'event_closed':
      return copy.releaseBlockedEventClosed;
    case 'service_unavailable':
      return copy.releaseBlockedServiceUnavailable;
    case 'service_read_only':
      return copy.releaseBlockedServiceReadOnly;
    case 'operational_hold':
      return copy.releaseBlockedOperationalHold;
    case 'outage':
      return copy.releaseBlockedOutage;
    case 'stale':
    case 'no_snapshot':
    case 'wrong_event':
      return autoRefresh ? copy.releaseBlockedStale : copy.releaseBlockedAutoRefreshStale;
    case 'target_missing':
    case 'target_not_ready':
      return copy.releaseInjectFailed;
    default:
      return '';
  }
}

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
  const { hasPermission, viewAs, isPlatformAdmin, loading: authLoading, refreshSession } = useAuth();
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

  const serviceStatus = useServiceStatus();
  const clockReadOnly = useServiceReadOnly('scenario');
  const scenarioUnavailable =
    serviceStatus.data?.items.some((item) => item.service === 'scenario' && item.impact === 'UNAVAILABLE') ?? false;
  const clockMutation = useRef(false);
  const [clockBusy, setClockBusy] = useState(false);
  const [clockError, setClockError] = useState('');
  const [clockConfirmAction, setClockConfirmAction] = useState<'PAUSE' | 'RESUME' | null>(null);
  const releaseMutation = useRef(false);
  const [releasingInjectId, setReleasingInjectId] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<QuickReleaseConfirmTarget | null>(null);
  const [releaseFeedback, setReleaseFeedback] = useState<QuickReleaseFeedback | null>(null);
  const canControlDefcon=allowed&&hasPermission('command.read',eventId)&&hasPermission('command.defcon.change',eventId);
  const hasReleasePermission = hasPermission('scenario.release', eventId);

  const [now, setNow] = useState(() => Date.now());
  const scopeEpoch = useRef(0);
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

  const refresh = useCallback(async (options?: { force?: boolean; allowDuringRelease?: boolean }): Promise<Dashboard | null> => {
    if (authLoading || !allowed || clockMutation.current) return null;
    if (!options?.allowDuringRelease && releaseMutation.current) return null;
    if (inFlight.current !== null) {
      if (!options?.force) return null;
      controllerRef.current?.abort();
      controllerRef.current = null;
      inFlight.current = null;
    }
    const request = ++generation.current;
    inFlight.current = request;
    const controller = new AbortController();
    controllerRef.current = controller;
    setRefreshing(true);
    try {
      const result = await apiClient.getExconDashboard(eventId, controller.signal);
      if (generation.current !== request) return null;
      const parsed = result.ok ? ExconDashboardResponseSchema.safeParse(result.data) : null;
      if (parsed?.success && parsed.data.event.id === eventId) {
        setSnapshot(parsed.data);
        setNow(Date.now());
        setError('');
        return parsed.data;
      }
      const responseEventId = result.ok ? result.data?.event?.id : null;
      if ([401, 403, 404].includes(result.status ?? 0) || (responseEventId && responseEventId !== eventId)) {
        setSnapshot(null);
      }
      setError(copyRef.current.loadError);
      return null;
    } catch {
      if (!controller.signal.aborted && generation.current === request) {
        setError(copyRef.current.connectionError);
      }
      return null;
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
    setConfirmTarget(null);
    setClockConfirmAction(null);
    setReleaseFeedback(null);
    if (!authLoading && allowed) {
      void refresh();
    }
    return () => {
      scopeEpoch.current++;
      generation.current++;
      inFlight.current = null;
      releaseMutation.current = false;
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

  const panelReleaseGate = evaluateQuickReleaseGate({
    eventId,
    allowed,
    hasReleasePermission,
    viewAs: Boolean(viewAs),
    isPlatformAdmin,
    serviceReadOnly: clockReadOnly,
    serviceUnavailable: scenarioUnavailable,
    snapshot,
    now,
    autoRefresh,
    hasError: Boolean(error),
    refreshing,
    releasing: Boolean(releasingInjectId),
  });
  const canReleaseInject = panelReleaseGate.allowed;

  useEffect(() => {
    if (clockConfirmAction && !canChangeClock) {
      setClockConfirmAction(null);
    }
  }, [clockConfirmAction, canChangeClock]);

  useEffect(() => {
    if (!confirmTarget) return;
    if (confirmTarget.eventId !== eventId || activeTab !== 'injects') {
      setConfirmTarget(null);
      return;
    }
    const targetGate = evaluateQuickReleaseGate({
      eventId,
      allowed,
      hasReleasePermission,
      viewAs: Boolean(viewAs),
      isPlatformAdmin,
      serviceReadOnly: clockReadOnly,
      serviceUnavailable: scenarioUnavailable,
      snapshot,
      now,
      autoRefresh,
      hasError: Boolean(error),
      refreshing,
      releasing: Boolean(releasingInjectId),
      targetInjectId: confirmTarget.injectId,
    });
    if (targetGate.allowed || targetGate.reason === 'refreshing' || targetGate.reason === 'releasing') return;
    setConfirmTarget(null);
    const activeCopy = copyRef.current;
    if (targetGate.reason === 'target_missing' || targetGate.reason === 'target_not_ready') {
      setReleaseFeedback({
        tone: 'warning',
        message: activeCopy.releaseCancelledTargetChanged(confirmTarget.number),
        showRefresh: true,
      });
    } else if (targetGate.reason === 'permission' || targetGate.reason === 'view_as') {
      setReleaseFeedback({
        tone: 'error',
        message: activeCopy.releaseCancelledPermission,
      });
    } else if (
      targetGate.reason === 'operational_hold' ||
      targetGate.reason === 'service_read_only' ||
      targetGate.reason === 'service_unavailable'
    ) {
      setReleaseFeedback({
        tone: 'warning',
        message: activeCopy.releaseCancelledRestriction,
        showRefresh: targetGate.canRefresh,
      });
    } else if (targetGate.reason === 'stale' || targetGate.reason === 'outage' || targetGate.reason === 'no_snapshot') {
      setReleaseFeedback({
        tone: 'warning',
        message: activeCopy.releaseCancelledStale,
        showRefresh: true,
      });
    } else {
      setReleaseFeedback({
        tone: 'error',
        message: releaseBlockMessage(targetGate.reason, autoRefresh, activeCopy),
        showRefresh: targetGate.canRefresh,
      });
    }
  }, [
    confirmTarget,
    eventId,
    activeTab,
    allowed,
    hasReleasePermission,
    viewAs,
    isPlatformAdmin,
    clockReadOnly,
    scenarioUnavailable,
    snapshot,
    now,
    autoRefresh,
    error,
    refreshing,
    releasingInjectId,
  ]);

  const handleManualRefresh = () => {
    void refresh({ force: true });
    void checkInfra();
    serviceStatus.refresh();
  };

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

  function openQuickReleaseConfirm(item: { id: string; number: string; title: string }) {
    if (releaseMutation.current) return;
    const checkNow = Date.now();
    setNow(checkNow);
    const gate = evaluateQuickReleaseGate({
      eventId,
      allowed,
      hasReleasePermission,
      viewAs: Boolean(viewAs),
      isPlatformAdmin,
      serviceReadOnly: clockReadOnly,
      serviceUnavailable: scenarioUnavailable,
      snapshot,
      now: checkNow,
      autoRefresh,
      hasError: Boolean(error),
      refreshing,
      releasing: Boolean(releasingInjectId),
      targetInjectId: item.id,
    });
    if (!gate.allowed) {
      setConfirmTarget(null);
      setReleaseFeedback({
        tone: gate.reason === 'permission' || gate.reason === 'view_as' ? 'error' : 'warning',
        message:
          gate.reason === 'target_missing' || gate.reason === 'target_not_ready'
            ? copy.releaseCancelledTargetChanged(item.number)
            : releaseBlockMessage(gate.reason, autoRefresh, copy),
        showRefresh: gate.canRefresh,
      });
      return;
    }
    setReleaseFeedback(null);
    setConfirmTarget({ eventId, injectId: item.id, number: item.number, title: item.title });
  }

  async function handleQuickRelease(target: QuickReleaseConfirmTarget) {
    if (releaseMutation.current) return;
    const checkNow = Date.now();
    setNow(checkNow);
    if (target.eventId !== eventId || confirmTarget?.eventId !== eventId || confirmTarget?.injectId !== target.injectId) {
      setConfirmTarget(null);
      return;
    }
    const gate = evaluateQuickReleaseGate({
      eventId,
      allowed,
      hasReleasePermission,
      viewAs: Boolean(viewAs),
      isPlatformAdmin,
      serviceReadOnly: clockReadOnly,
      serviceUnavailable: scenarioUnavailable,
      snapshot,
      now: checkNow,
      autoRefresh,
      hasError: Boolean(error),
      refreshing,
      releasing: false,
      targetInjectId: target.injectId,
    });
    if (!gate.allowed) {
      setConfirmTarget(null);
      setReleaseFeedback({
        tone: gate.reason === 'permission' || gate.reason === 'view_as' ? 'error' : 'warning',
        message:
          gate.reason === 'target_missing' || gate.reason === 'target_not_ready'
            ? copy.releaseCancelledTargetChanged(target.number)
            : releaseBlockMessage(gate.reason, autoRefresh, copy),
        showRefresh: gate.canRefresh,
      });
      return;
    }

    releaseMutation.current = true;
    const epoch = scopeEpoch.current;
    setReleasingInjectId(target.injectId);
    setReleaseFeedback(null);

    let timeoutId: number | undefined;
    try {
      const outcome = await Promise.race([
        apiClient
          .releaseScenarioInject(eventId, target.injectId)
          .then((res) => ({
            ok: res.ok,
            data: res.data,
            error: res.error,
            status: 'status' in res && typeof res.status === 'number' ? res.status : undefined,
            timedOut: false,
          }))
          .catch((cause: unknown) => ({
            ok: false,
            data: undefined,
            error: cause instanceof Error ? cause.message : copyRef.current.releaseInjectFailed,
            status: undefined,
            timedOut: false,
          })),
        new Promise<{ ok: false; data: undefined; error: string; status: undefined; timedOut: true }>((resolve) => {
          timeoutId = window.setTimeout(
            () =>
              resolve({
                ok: false,
                data: undefined,
                error: copyRef.current.releaseInjectFailed,
                status: undefined,
                timedOut: true,
              }),
            EXCON_QUICK_RELEASE_TIMEOUT_MS,
          );
        }),
      ]);
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      if (scopeEpoch.current !== epoch) return;

      setConfirmTarget(null);
      if (outcome.ok) {
        const alreadyReleased = Boolean(
          outcome.data &&
            typeof outcome.data === 'object' &&
            'alreadyReleased' in outcome.data &&
            (outcome.data as { alreadyReleased?: unknown }).alreadyReleased === true,
        );
        const refreshed = await refresh({ force: true, allowDuringRelease: true });
        if (scopeEpoch.current !== epoch) return;
        if (refreshed) {
          setReleaseFeedback({
            tone: 'success',
            message: alreadyReleased
              ? copyRef.current.releaseAlreadyReleased(target.number)
              : copyRef.current.releaseSuccess(target.number),
          });
        } else {
          setReleaseFeedback({
            tone: 'warning',
            message: copyRef.current.releaseRefreshFailedAfterSuccess(target.number),
            showRefresh: true,
          });
        }
        return;
      }

      if (isUncertainReleaseOutcome(outcome)) {
        // Never auto-retry an ambiguous or timed-out release; reload state to verify the real outcome.
        setReleaseFeedback({
          tone: 'warning',
          message: copyRef.current.releaseTimeoutChecking(target.number),
        });
        const verified = await refresh({ force: true, allowDuringRelease: true });
        if (scopeEpoch.current !== epoch) return;
        if (!verified) {
          setReleaseFeedback({
            tone: 'error',
            message: copyRef.current.releaseTimeoutRefreshFailed(target.number),
            showRefresh: true,
          });
          return;
        }
        const stillReady = verified.upcomingInjects.some(
          (inject) => inject.id === target.injectId && inject.status === 'READY',
        );
        setReleaseFeedback({
          tone: stillReady ? 'warning' : 'info',
          message: stillReady
            ? copyRef.current.releaseTimeoutStillReady(target.number)
            : copyRef.current.releaseTimeoutConfirmedGone(target.number),
        });
        return;
      }

      setReleaseFeedback({
        tone: 'error',
        message: outcome.error || copyRef.current.releaseInjectFailed,
        showRefresh: true,
      });
      if (outcome.status === 401 || outcome.status === 403) {
        void refreshSession();
        serviceStatus.refresh();
      }
      await refresh({ force: true, allowDuringRelease: true });
    } finally {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      releaseMutation.current = false;
      if (scopeEpoch.current === epoch) {
        setReleasingInjectId(null);
      }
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
            <div className={styles.liveToggle}>
              <span>{copy.liveRefresh}</span>
              <BinarySwitch
                checked={autoRefresh}
                variant="onOff"
                label={copy.liveRefresh}
                onToggle={(next) => setAutoRefresh(next)}
              />
            </div>
            <div className={styles.updatedMeta}>
              <span>{copy.updated}</span>
              <strong>{snapshot ? format(snapshot.asOf) : '—'}</strong>
            </div>
            <button
              type="button"
              disabled={refreshing || authLoading || Boolean(releasingInjectId)}
              onClick={handleManualRefresh}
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
                      {snapshot.scenarioClock?.paused && hasReleasePermission && !viewAs && (
                        <p role="status" className={`${styles.injectNoticeRow} ${styles.injectNoticeInfo}`}>
                          <span>{copy.clockPausedManualReleaseNote}</span>
                        </p>
                      )}
                      {hasReleasePermission &&
                        !viewAs &&
                        snapshot.upcomingInjects.some((item) => item.status === 'READY') &&
                        !panelReleaseGate.allowed &&
                        !['refreshing', 'releasing', 'event_closed'].includes(panelReleaseGate.reason) && (
                          <div role="alert" className={styles.injectNoticeRow}>
                            <span>{releaseBlockMessage(panelReleaseGate.reason, autoRefresh, copy)}</span>
                            {panelReleaseGate.canRefresh && (
                              <button
                                type="button"
                                className="btn btn-secondary"
                                disabled={refreshing || authLoading || Boolean(releasingInjectId)}
                                onClick={handleManualRefresh}
                              >
                                <RefreshCw size={13} aria-hidden="true" className={refreshing ? 'animate-spin' : ''} />
                                {copy.refresh}
                              </button>
                            )}
                          </div>
                        )}
                      {releaseFeedback && (
                        <div
                          role={releaseFeedback.tone === 'error' || releaseFeedback.tone === 'warning' ? 'alert' : 'status'}
                          className={`${styles.injectNoticeRow} ${
                            releaseFeedback.tone === 'success'
                              ? styles.injectNoticeSuccess
                              : releaseFeedback.tone === 'info'
                                ? styles.injectNoticeInfo
                                : releaseFeedback.tone === 'error'
                                  ? styles.injectNoticeError
                                  : ''
                          }`}
                        >
                          <span>{releaseFeedback.message}</span>
                          {releaseFeedback.showRefresh && (
                            <button
                              type="button"
                              className="btn btn-secondary"
                              disabled={refreshing || authLoading || Boolean(releasingInjectId)}
                              onClick={handleManualRefresh}
                            >
                              <RefreshCw size={13} aria-hidden="true" className={refreshing ? 'animate-spin' : ''} />
                              {copy.refresh}
                            </button>
                          )}
                        </div>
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
                            {hasReleasePermission && !viewAs && item.status === 'READY' && !['CLOSED', 'ARCHIVED'].includes(snapshot.event.status) && (
                              <div className={styles.injectQuickActions}>
                                {confirmTarget?.eventId === eventId && confirmTarget.injectId === item.id ? (
                                  <>
                                    <span className={styles.injectConfirmText}>
                                      {copy.releaseConfirmPrompt(item.number, item.title)}
                                    </span>
                                    <button
                                      type="button"
                                      className={styles.injectReleaseBtn}
                                      disabled={Boolean(releasingInjectId) || !canReleaseInject}
                                      onClick={() => void handleQuickRelease(confirmTarget)}
                                    >
                                      {releasingInjectId === item.id ? copy.releasingNow : copy.releaseNow}
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-secondary"
                                      disabled={Boolean(releasingInjectId)}
                                      onClick={() => setConfirmTarget(null)}
                                    >
                                      {copy.cancel}
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    className="btn btn-secondary"
                                    disabled={!canReleaseInject}
                                    onClick={() => openQuickReleaseConfirm(item)}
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
