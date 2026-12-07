'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Building2,
  Calendar,
  ClipboardCheck,
  Cpu,
  KeyRound,
  RefreshCw,
  Server,
  Users,
} from 'lucide-react';
import type {
  AIProviderResponse,
  HealthResponse,
  LegalCorpusAdminStatus,
  ReadinessResponse,
} from '@cyris/contracts';
import { AppShell } from '@/components/layout/AppShell';
import { StatusBadge } from '@/components/common/Badges';
import { usePreferences } from '@/contexts/PreferencesContext';
import { useAuth } from '@/contexts/AuthContext';
import { useEvent } from '@/contexts/EventContext';
import { apiClient } from '@/lib/api-client';
import { canAccessAdminRoute } from '@/lib/admin-route-guard';
import styles from './admin-overview.module.css';
import {
  DEPENDENCY_KEYS,
  OPERATION_FILTERS,
  filterAdminOperations,
  operationFilterLabels,
  type OperationFilter,
  buildPlatformAlerts,
  formatUptime,
  getAdminCopy,
  resolveAdminLocale,
} from './admin-overview-copy';

const adminLinks = [
  { href: '/admin/events', icon: Calendar, titleKey: 'nav.events', descriptionKey: 'admin.overview.events' },
  { href: '/admin/units', icon: Building2, titleKey: 'nav.units', descriptionKey: 'admin.overview.units' },
  { href: '/admin/users', icon: Users, titleKey: 'nav.users', descriptionKey: 'admin.overview.users' },
  { href: '/admin/roles', icon: KeyRound, titleKey: 'nav.roles', descriptionKey: 'admin.overview.roles' },
  { href: '/admin/settings/modules', icon: Activity, titleKey: 'nav.modules', descriptionKey: 'admin.overview.modules' },
  { href: '/admin/settings/identity', icon: KeyRound, titleKey: 'nav.identity', descriptionKey: 'workspace.admin.identity' },
  { href: '/admin/settings/integrations', icon: Cpu, titleKey: 'nav.integrations', descriptionKey: 'workspace.admin.integrations' },
  { href: '/admin/audit', icon: ClipboardCheck, titleKey: 'nav.audit', descriptionKey: 'admin.overview.audit' },
];

type TelemetryState = {
  health: HealthResponse | null;
  readiness: ReadinessResponse | null;
  healthProblem: boolean;
  providers: AIProviderResponse[] | null;
  providersProblem: boolean;
  corpus: LegalCorpusAdminStatus | null;
  corpusProblem: boolean;
  checkedAt: Date | null;
};

export default function AdminOverviewPage() {
  const { locale, t } = usePreferences();
  const activeLocale = resolveAdminLocale(locale);
  const copy = getAdminCopy(activeLocale);

  const { events, selectedEvent, loadingEvents, eventsLoadError, refreshEvents } = useEvent();
  const { isPlatformAdmin, viewAs, hasPermission } = useAuth();

  const access = { isPlatformAdmin, viewAs, hasPermission };
  const canList = canAccessAdminRoute('/admin/events', access);
  const canViewHealth = canAccessAdminRoute('/admin/health', access);
  const canViewIntegrations = canAccessAdminRoute('/admin/settings/integrations', access);
  const canViewCorpus = isPlatformAdmin && !viewAs && canViewIntegrations;
  const links = adminLinks.filter(link => canAccessAdminRoute(link.href, access));
  const canOperate = (eventId: string) => !viewAs && hasPermission('scenario.manage',eventId);

  const [telemetry, setTelemetry] = useState<TelemetryState>({
    health: null,
    readiness: null,
    healthProblem: false,
    providers: null,
    providersProblem: false,
    corpus: null,
    corpusProblem: false,
    checkedAt: null,
  });
  const [refreshing, setRefreshing] = useState(false);
  const [revision, setRevision] = useState(0);
  const [opsQuery, setOpsQuery] = useState('');
  const [opsFilter, setOpsFilter] = useState<OperationFilter>('ALL');

  const requestTicket = useRef(0);
  const operationsSearch = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!canViewHealth && !canViewIntegrations && !canViewCorpus) return;
    let alive = true;

    async function fetchTelemetry() {
      const ticket = ++requestTicket.current;
      setRefreshing(true);
      try {
        const [healthRes, readinessRes, providersRes, corpusRes] = await Promise.all([
          canViewHealth ? apiClient.getHealth().catch(() => ({ ok: false as const, data: undefined })) : Promise.resolve(null),
          canViewHealth ? apiClient.getReadiness().catch(() => ({ ok: false as const, data: undefined })) : Promise.resolve(null),
          canViewIntegrations ? apiClient.listAIProviders().catch(() => ({ ok: false as const, data: undefined })) : Promise.resolve(null),
          canViewCorpus ? apiClient.getLegalCorpusStatus().catch(() => ({ ok: false as const, data: undefined })) : Promise.resolve(null),
        ]);
        if (!alive || ticket !== requestTicket.current) return;
        setTelemetry({
          health: healthRes?.data ?? null,
          readiness: readinessRes?.data ?? null,
          healthProblem: Boolean(canViewHealth && !healthRes?.ok && !readinessRes?.data),
          providers: providersRes?.ok && Array.isArray(providersRes.data) ? providersRes.data : null,
          providersProblem: Boolean(canViewIntegrations && !providersRes?.ok),
          corpus: corpusRes?.ok && corpusRes.data ? corpusRes.data : null,
          corpusProblem: Boolean(canViewCorpus && !corpusRes?.ok),
          checkedAt: new Date(),
        });
      } finally {
        if (alive && ticket === requestTicket.current) setRefreshing(false);
      }
    }

    void fetchTelemetry();
    // Conservative 60s visibility-gated refresh keeps idle network overhead minimal.
    const timer = window.setInterval(() => {
      if (!document.hidden) void fetchTelemetry();
    }, 60_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [canViewHealth, canViewIntegrations, canViewCorpus, revision]);

  function handleRefreshAll() {
    void refreshEvents();
    if (canViewHealth || canViewIntegrations || canViewCorpus) {
      setRevision(n => n + 1);
    }
  }

  const ordered = [...events].sort((a, b) => Number(b.id === selectedEvent?.id) - Number(a.id === selectedEvent?.id));
  const operationLabels = operationFilterLabels(copy);
  const filteredEvents = filterAdminOperations(ordered, opsFilter, opsQuery, operationLabels);

  const alerts = telemetry.checkedAt
    ? buildPlatformAlerts({
        copy,
        canViewHealth,
        canViewIntegrations,
        canViewCorpus,
        health: telemetry.health,
        readiness: telemetry.readiness,
        healthProblem: telemetry.healthProblem,
        providers: telemetry.providers,
        corpus: telemetry.corpus,
      })
    : [];

  const readinessDeps = telemetry.readiness?.dependencies;
  const infraState = !telemetry.checkedAt || telemetry.healthProblem
    ? 'unverified'
    : telemetry.health?.status === 'ok' && telemetry.readiness?.status === 'ok'
      ? 'online'
      : telemetry.health?.status === 'ok'
        ? 'degraded'
        : 'down';

  const hasTelemetryStrip = canViewHealth || canViewIntegrations || canViewCorpus;

  return (
    <AppShell breadcrumbs={[{ label: t('nav.administration') }, { label: t('nav.adminOverview') }]}>
      <div className={styles.console}>
        <header className={styles.commandBar}>
          <div className={styles.titleGroup}>
            <h1>{t('nav.adminOverview')}</h1>
            <p>{t('admin.overview.subtitle')}</p>
          </div>
          <div className={styles.commandActions}>
            {hasTelemetryStrip && (
              <span className={styles.checkedStamp} role="status">
                {copy.lastCheckLabel}:{' '}
                {telemetry.checkedAt ? telemetry.checkedAt.toLocaleTimeString(activeLocale) : copy.notCheckedYet}
              </span>
            )}
            <button
              className="btn btn-secondary"
              type="button"
              disabled={loadingEvents || refreshing}
              onClick={handleRefreshAll}
            >
              <RefreshCw size={14} aria-hidden="true" />
              {t('action.refresh')}
            </button>
            {canList && (
              <Link className={styles.actionPrimary} href="/admin/events">
                {t('admin.dashboard.manageEvents')}
              </Link>
            )}
          </div>
        </header>

        {/* Verified Platform Alerts (only shown when real checks detect issues) */}
        {alerts.length > 0 && (
          <div className={styles.alertStack} role="alert" aria-label={copy.alertsAria}>
            {alerts.map(alert => (
              <div
                key={alert.id}
                className={alert.severity === 'danger' ? styles.alertDanger : styles.alertWarning}
              >
                <span className={styles.alertText}>
                  <AlertTriangle size={15} aria-hidden="true" />
                  <span>{alert.message}</span>
                </span>
                <Link href={alert.href} className={styles.alertLink}>
                  {alert.actionLabel}
                  <ArrowRight size={13} aria-hidden="true" />
                </Link>
              </div>
            ))}
          </div>
        )}

        {/* Main 2-column Operations & Administration Grid */}
        <div className={styles.workspaceGrid}>
          <section className={styles.card} aria-labelledby="admin-operations">
            <div className={styles.sectionHeading}>
              <div className={styles.sectionTitleWrap}>
                <h2 id="admin-operations">{t('admin.overview.eventsTitle')}</h2>
                {!eventsLoadError && <span className={styles.badgeNeutral}>{filteredEvents.length}/{events.length}</span>}
              </div>
              {!eventsLoadError && <div className={styles.filterChips} role="group" aria-label={copy.filterOperationsAria}>
                {OPERATION_FILTERS.map(status => (
                  <button
                    key={status}
                    type="button"
                    aria-pressed={opsFilter === status}
                    className={opsFilter === status ? styles.chipActive : styles.chip}
                    onClick={() => setOpsFilter(status)}
                  >
                    {operationLabels[status]}
                  </button>
                ))}
              </div>}
            </div>

            {!eventsLoadError && events.length > 0 && (
              <div className={styles.filterBar}>
                <input
                  ref={operationsSearch}
                  type="search"
                  className={styles.searchInput}
                  aria-label={copy.searchOperationsAria}
                  placeholder={copy.filterOperationsPlaceholder}
                  value={opsQuery}
                  onChange={e => setOpsQuery(e.target.value)}
                />
              </div>
            )}

            {loadingEvents ? (
              <p className={styles.emptyNote} role="status">{t('state.loading')}</p>
            ) : eventsLoadError ? (
              <div>
                <p className={styles.emptyNote} role="alert">{copy.operationsUnavailable}</p>
                <button type="button" className={styles.actionSecondary} onClick={() => void refreshEvents()}>
                  {copy.retryOperations}
                </button>
              </div>
            ) : ordered.length === 0 ? (
              <p className={styles.emptyNote}>{t('admin.dashboard.noContext')}</p>
            ) : filteredEvents.length === 0 ? (
              <div>
                <p className={styles.emptyNote} role="status">{copy.noMatchingOperations}</p>
                <button
                  type="button"
                  className={styles.actionSecondary}
                  onClick={() => {
                    setOpsQuery('');
                    setOpsFilter('ALL');
                    operationsSearch.current?.focus();
                  }}
                >
                  {copy.clearOperationsFilters}
                </button>
              </div>
            ) : (
              <ul className={styles.eventList}>
                {filteredEvents.map(event => (
                  <li
                    key={event.id}
                    className={
                      event.id === selectedEvent?.id
                        ? `${styles.eventRow} ${styles.eventRowSelected}`
                        : styles.eventRow
                    }
                  >
                    <div className={styles.eventInfo}>
                      <div className={styles.eventTitleLine}>
                        <strong>{event.name}</strong>
                        <StatusBadge status={event.status} />
                        {event.id === selectedEvent?.id && (
                          <span className={styles.badgeNeutral}>{t('admin.dashboard.selected')}</span>
                        )}
                      </div>
                      <span className={styles.eventSub}>/{event.slug}</span>
                    </div>
                    <div className={styles.eventActions}>
                      {canOperate(event.id) && (
                        <Link className={styles.actionPrimary} href={`/events/${event.id}/excon`}>
                          {t('workspace.excon.title')}
                          <ArrowRight size={13} aria-hidden="true" />
                        </Link>
                      )}
                      {canOperate(event.id) && (
                        <Link className={styles.actionSecondary} href={`/events/${event.id}/scenario-data`}>
                          {copy.dataPrepAction}
                        </Link>
                      )}
                      {canAccessAdminRoute(`/admin/events/${event.id}/data`, access) && (
                        <Link className={styles.actionSecondary} href={`/admin/events/${event.id}/data`}>
                          {t('admin.dashboard.retention')}
                        </Link>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className={styles.card} aria-labelledby="admin-tools">
            <div className={styles.sectionHeading}>
              <h2 id="admin-tools">{t('admin.overview.administrationTitle')}</h2>
            </div>
            <div className={styles.toolGrid}>
              {links.map(({ href, icon: Icon, titleKey, descriptionKey }) => (
                <Link className={styles.toolTile} href={href} key={href}>
                  <Icon size={17} aria-hidden="true" />
                  <span>
                    <strong>{t(titleKey)}</strong>
                    <small>{t(descriptionKey)}</small>
                  </span>
                  <ArrowRight size={14} aria-hidden="true" />
                </Link>
              ))}
              {canViewHealth && (
                <Link className={styles.toolTile} href="/admin/health">
                  <Activity size={17} aria-hidden="true" />
                  <span>
                    <strong>{t('workspace.admin.health')}</strong>
                    <small>{t('workspace.admin.healthDescription')}</small>
                  </span>
                  <ArrowRight size={14} aria-hidden="true" />
                </Link>
              )}
            </div>
          </section>
        </div>

        {/* Separated Infrastructure, Integrations & Background Sync Telemetry */}
        {hasTelemetryStrip && (
          <section className={styles.telemetryBand} aria-label={copy.infraSectionAria}>
            <p className={styles.bandNote}>{copy.infraSeparationNote}</p>
            <div className={styles.telemetryGrid}>
              {canViewHealth && (
                <article className={styles.card}>
                  <div className={styles.cardHead}>
                    <h2 className={styles.cardTitle}>
                      <Server size={14} aria-hidden="true" />
                      {copy.infraCardTitle}
                    </h2>
                    <div className={styles.eventActions}>
                      <span
                        className={
                          infraState === 'online'
                            ? styles.badgeOk
                            : infraState === 'degraded'
                              ? styles.badgeWarn
                              : infraState === 'down'
                                ? styles.badgeDanger
                                : styles.badgeNeutral
                        }
                      >
                        {infraState === 'online'
                          ? copy.statusOnline
                          : infraState === 'degraded'
                            ? copy.statusDegraded
                            : infraState === 'down'
                              ? copy.statusDown
                              : copy.statusUnverified}
                      </span>
                      <Link href="/admin/health" className={styles.cardLink}>
                        {copy.infraOpenDiag}
                        <ArrowRight size={12} aria-hidden="true" />
                      </Link>
                    </div>
                  </div>
                  <div className={styles.kvRow}>
                    <span>
                      {copy.apiLabel}: <strong>{telemetry.health?.version ?? '—'}</strong>
                    </span>
                    <span>
                      {copy.uptimeLabel}: <strong>{formatUptime(telemetry.health?.uptime)}</strong>
                    </span>
                  </div>
                  <div className={styles.depGrid}>
                    {DEPENDENCY_KEYS.map(key => {
                      const dep = readinessDeps?.[key];
                      const st = dep?.status;
                      const dotClass =
                        st === 'up'
                          ? styles.dotOk
                          : st === 'down'
                            ? key === 'mail'
                              ? styles.dotWarn
                              : styles.dotDown
                            : styles.dotUnknown;
                      return (
                        <div className={styles.depItem} key={key}>
                          <span className={styles.depName}>
                            <span className={dotClass} aria-hidden="true" />
                            <span>
                              {copy.depNames[key]}
                              {key === 'mail' ? ` (${copy.optionalTag})` : ''}
                            </span>
                          </span>
                          <span className={styles.depLatency}>
                            {typeof dep?.latencyMs === 'number' ? `${Math.round(dep.latencyMs)}ms` : st === 'up' ? 'ok' : '—'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </article>
              )}

              {canViewIntegrations && (
                <article className={styles.card}>
                  <div className={styles.cardHead}>
                    <h2 className={styles.cardTitle}>
                      <Cpu size={14} aria-hidden="true" />
                      {copy.aiCardTitle}
                    </h2>
                    <Link href="/admin/settings/integrations/ai" className={styles.cardLink}>
                      {copy.aiOpenIntegrations}
                      <ArrowRight size={12} aria-hidden="true" />
                    </Link>
                  </div>
                  {telemetry.providersProblem ? (
                    <p className={styles.emptyNote}>{copy.aiUnavailable}</p>
                  ) : !telemetry.providers ? (
                    <p className={styles.emptyNote}>{copy.statusUnverified}</p>
                  ) : telemetry.providers.length === 0 ? (
                    <p className={styles.emptyNote}>{copy.aiNotConfigured}</p>
                  ) : (
                    <div className={styles.providerList}>
                      {telemetry.providers.slice(0, 3).map(provider => {
                        const badgeClass = !provider.enabled
                          ? styles.badgeNeutral
                          : provider.status === 'OPERATIONAL'
                            ? styles.badgeOk
                            : provider.status === 'DEGRADED'
                              ? styles.badgeWarn
                              : provider.status === 'ERROR'
                                ? styles.badgeDanger
                                : styles.badgeNeutral;
                        const label = !provider.enabled
                          ? copy.aiDisabled
                          : provider.status === 'OPERATIONAL'
                            ? copy.aiOperational
                            : provider.status === 'DEGRADED'
                              ? copy.aiDegraded
                              : provider.status === 'ERROR'
                                ? copy.aiError
                                : copy.statusUnverified;
                        const chatModel = provider.chatModel || provider.providerType;
                        return (
                          <div className={styles.providerRow} key={provider.id}>
                            <div className={styles.providerMeta}>
                              <strong>{provider.name}</strong>
                              <small>{chatModel}</small>
                            </div>
                            <span className={badgeClass}>{label}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </article>
              )}

              {canViewCorpus && (
                <article className={styles.card}>
                  <div className={styles.cardHead}>
                    <h2 className={styles.cardTitle}>
                      <BookOpen size={14} aria-hidden="true" />
                      {copy.corpusCardTitle}
                    </h2>
                    <Link href="/admin/settings/integrations/ai" className={styles.cardLink}>
                      {copy.corpusOpenSettings}
                      <ArrowRight size={12} aria-hidden="true" />
                    </Link>
                  </div>
                  {telemetry.corpusProblem ? (
                    <p className={styles.emptyNote}>{copy.corpusUnavailable}</p>
                  ) : !telemetry.corpus ? (
                    <p className={styles.emptyNote}>{copy.statusUnverified}</p>
                  ) : (
                    <>
                      <div className={styles.kvRow}>
                        <span>
                          {telemetry.corpus.snapshot ? (
                            <>
                              <strong>{telemetry.corpus.snapshot.acts.toLocaleString(activeLocale)}</strong> {copy.corpusActsUnit}
                              {' · '}
                              <strong>{telemetry.corpus.snapshot.provisions.toLocaleString(activeLocale)}</strong> {copy.corpusProvisionsUnit}
                            </>
                          ) : (
                            copy.corpusNoSnapshot
                          )}
                        </span>
                        <span
                          className={
                            telemetry.corpus.sync.hasError
                              ? styles.badgeDanger
                              : telemetry.corpus.sync.paused
                                ? styles.badgeWarn
                                : styles.badgeOk
                          }
                        >
                          {telemetry.corpus.sync.hasError
                            ? copy.corpusSyncError
                            : telemetry.corpus.sync.paused
                              ? copy.corpusSyncPaused
                              : copy.corpusSyncActive}
                        </span>
                      </div>
                      <div className={styles.kvRow}>
                        <span>
                          {telemetry.corpus.index?.status === 'READY'
                            ? copy.corpusIndexReady
                            : copy.corpusIndexFallback}
                        </span>
                      </div>
                      {telemetry.corpus.job && telemetry.corpus.job.status === 'RUNNING' && (
                        <div className={styles.corpusProgress}>
                          <progress
                            aria-label={copy.corpusJobRunning}
                            max={Math.max(1, telemetry.corpus.job.totalActs)}
                            value={telemetry.corpus.job.completedActs}
                          />
                          <span>
                            {copy.corpusJobRunning}: {telemetry.corpus.job.completedActs}/{telemetry.corpus.job.totalActs}
                          </span>
                        </div>
                      )}
                    </>
                  )}
                </article>
              )}
            </div>
          </section>
        )}
      </div>
    </AppShell>
  );
}
