'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { AppShell } from '@/components/layout/AppShell';
import styles from './MyWork.module.css';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { PriorityBadge, StatusBadge } from '@/components/common/Badges';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { useListScrollMemory } from '@/hooks/useListScrollMemory';
import { useServiceStatus } from '@/hooks/useServiceStatus';
import { useEvent } from '@/contexts/EventContext';
import { workspaceItemLabel } from '@/lib/workspace-navigation';
import { workViewCopy } from '@/lib/work-view-copy';
import { courtRequestFromMyWorkHref, detailFromMyWorkHref, myWorkHref, readMyWorkLocation, type MyWorkLocation } from '@/lib/my-work-location';
import { usePreferences } from '@/contexts/PreferencesContext';
import { serviceModuleLabels, type MyWorkResponse, type MyWorkSort, type MyWorkView, type MyWorkKind } from '@cyris/contracts';
import { getMyWorkCopy, resolveParticipantLocale } from './my-work-copy';

export default function MyWorkPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const { currentUser, viewAs, loading } = useAuth();
  if (loading) return <AppShell><LoadingState /></AppShell>;
  return (
    <WorkQueue
      key={JSON.stringify([
        eventId,
        currentUser?.user.id,
        viewAs?.id,
        currentUser?.memberships.find((m) => m.eventId === eventId)?.permissions,
        currentUser?.platformPermissions,
      ])}
      eventId={eventId}
    />
  );
}

function WorkQueue({ eventId }: { eventId: string }) {
  const { currentUser, viewAs, hasPermission } = useAuth();
  const { data: serviceStatus, error: serviceStatusError } = useServiceStatus();
  const [guideOpen, setGuideOpen] = useState(false);
  const { formatDate, formatTime, t, locale } = usePreferences();
  const loc = resolveParticipantLocale(locale);
  const copy = getMyWorkCopy(loc);
  const copyRef = useRef(copy);
  copyRef.current = copy;

  const { workspace } = useEvent();
  const team = workspace?.eventId === eventId ? workspace : null;
  const shortcuts = (team?.sections ?? [])
    .filter((section) =>
      [
        'analysis-section',
        'medical-section',
        'command-section',
        'forensics-section',
        'investigation-section',
        'prosecution-section',
        'evidence-section',
        'legal-request-inbox',
      ].includes(section.id)
    )
    .flatMap((section) => section.items.slice(0, 1))
    .filter((item) => item.href !== `/events/${eventId}/my-work` && item.href !== `/events/${eventId}/briefings`);
  const cs = loc === 'cs';
  const search = useSearchParams();
  const location = readMyWorkLocation(search);
  const { view, unitId, page, kind, sort: sortMode, q: urlQuery, overdueOnly, awaitingReceiptOnly = false } = location;
  const [searchQuery, setSearchQuery] = useState(urlQuery);
  useEffect(() => {
    setSearchQuery((current) => (current.trim() === urlQuery ? current : urlQuery));
  }, [urlQuery]);
  const replaceLocation = useCallback((next: MyWorkLocation) => {
    window.history.replaceState(null, '', myWorkHref(eventId, next));
  }, [eventId]);
  const [result, setResult] = useState<MyWorkResponse | null>(null);
  const [fetching, setFetching] = useState(true);
  const [resultKey, setResultKey] = useState('');
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const queryKey = JSON.stringify([eventId, view, view === 'unit' ? unitId : '', page, kind, sortMode, searchQuery.trim(), overdueOnly, view === 'requested' && awaitingReceiptOnly]);
  const needsUnitSelection = view === 'unit' && !unitId;
  const displayResult = !needsUnitSelection && resultKey === queryKey ? result : null;
  const loading = fetching && !displayResult && (!needsUnitSelection || !result);
  const refreshing = fetching && !!displayResult;
  const inFlight = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const { rememberScroll } = useListScrollMemory({
    userId: currentUser?.user.id,
    viewAsId: viewAs?.id,
    eventId,
    listKey: 'my-work',
    query: queryKey,
    ready: !loading && !error && !needsUnitSelection && Boolean(displayResult),
  });

  const requestSequence = useRef(0);
  const availableViews = result?.availableViews ?? ['personal', 'requested', 'completed'];
  const units = result?.availableUnits ?? [];
  const availableKinds = result?.availableKinds ?? [];
  const viewCopy = workViewCopy(view, loc);
  const canReadBriefings = hasPermission('briefing.read', eventId);
  const summary = result?.summary;
  const hasServiceRestriction = Boolean(serviceStatusError || (serviceStatus?.current.activeCount ?? 0) > 0);

  useEffect(() => {
    const refresh = () => {
      if (!inFlight.current) setRefreshNonce((n) => n + 1);
    };
    window.addEventListener('focus', refresh);
    const timer = window.setInterval(() => {
      if (!document.hidden) refresh();
    }, 20000);
    return () => {
      window.removeEventListener('focus', refresh);
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!eventId) return;
    const sequence = ++requestSequence.current;
    setFetching(true);
    setError(null);
    inFlight.current = true;
    apiClient
      .listMyWork(eventId, {
        view: needsUnitSelection ? 'personal' : view,
        unitId: unitId || undefined,
        page: needsUnitSelection ? 1 : page,
        limit: 50,
        kind: needsUnitSelection ? undefined : kind || undefined,
        sort: sortMode,
        q: searchQuery.trim() || undefined,
        overdueOnly: overdueOnly || undefined,
        awaitingReceiptOnly: view === 'requested' && awaitingReceiptOnly ? true : undefined,
      })
      .then((response) => {
        if (sequence !== requestSequence.current) return;
        if (response.ok && response.data) {
          setResult(response.data);
          setResultKey(queryKey);
          setLastUpdated(new Date().toISOString());
          if (needsUnitSelection) return;
          if (kind && response.data.availableKinds && !response.data.availableKinds.includes(kind)) {
            replaceLocation({ ...location, kind: '', page: 1 });
            return;
          }
          const lastPage = Math.max(1, Math.ceil(response.data.total / response.data.limit));
          if (page > lastPage) replaceLocation({ ...location, page: lastPage });
        } else {
          setResult(null);
          setError(response.error || copyRef.current.loadError);
        }
      })
      .catch((cause) => {
        if (sequence !== requestSequence.current) return;
        setResult(null);
        setError(cause instanceof Error ? cause.message : copyRef.current.loadError);
      })
      .finally(() => {
        if (sequence === requestSequence.current) {
          inFlight.current = false;
          setFetching(false);
        }
      });
    return () => {
      requestSequence.current++;
      inFlight.current = false;
    };
  }, [eventId, page, refreshNonce, unitId, view, kind, sortMode, searchQuery, overdueOnly, queryKey, needsUnitSelection, replaceLocation]);

  const selectView = (next: MyWorkView) => {
    replaceLocation({
      ...location,
      view: next,
      unitId: next === 'unit' ? unitId || (units.length > 0 ? units[0]!.id : '') : '',
      kind: '',
      awaitingReceiptOnly: false,
      page: 1,
    });
  };
  const hasActiveFilters = Boolean(kind || urlQuery || overdueOnly || (view === 'requested' && awaitingReceiptOnly));

  return (
    <AppShell breadcrumbs={[{ label: copy.breadcrumbOps }, { label: copy.title }]}>
      <div className={`my-work-page ${styles.page}`}>
        <header className={styles.header}>
          {team && team.unitNames.length > 0 && (
            <p className="work-team-name">{team.unitNames.join(' · ')}</p>
          )}
          <h1>{copy.title}</h1>
          <p className="my-work-subtitle">{t('myWork.subtitle')}</p>
        </header>

        <div className={styles.compactMetaRow}>
          {team && team.unitNames.length > 0 && (
            <Link
              className={styles.compactStatusLink}
              target={viewAs ? undefined : '_blank'}
              rel="noopener"
              href={`/events/${eventId}/boards${team.unitIds.length === 1 ? '/' + team.unitIds[0] : ''}`}
            >
              {copy.openTeamDisplay} ↗
            </Link>
          )}
          <Link className={styles.compactStatusLink} href={`/events/${eventId}/communications`}>
            {copy.messagesLink}
          </Link>
          {!hasServiceRestriction && (
            <Link className={styles.compactStatusLink} href={`/events/${eventId}/service-status`}>
              {copy.serviceNormalCompact}
            </Link>
          )}
        </div>

        {hasServiceRestriction && (
          <Link className="service-mini" href={`/events/${eventId}/service-status`}>
            <span>
              <strong>{t('serviceStatus.title')}</strong>
              <small>
                {serviceStatusError
                  ? copy.statusUnavailable
                  : serviceStatus?.items.length
                    ? serviceStatus.items
                        .map((item) => serviceModuleLabels[item.service][cs ? 'cs' : 'en'])
                        .join(' · ')
                    : copy.allServicesAvailable}
              </small>
            </span>
            <span className={'service-pill ' + (serviceStatusError ? 'unknown' : 'restricted')}>
              {serviceStatus && !serviceStatusError
                ? t('serviceStatus.impact.' + serviceStatus.current.impact.toLowerCase())
                : '—'}
            </span>
            <span aria-hidden="true">›</span>
          </Link>
        )}

        {summary && (
          <div className={styles.triageStrip} role="region" aria-label={copy.nextActionsAria}>
            {canReadBriefings && (
              <Link href={`/events/${eventId}/briefings`} className={styles.triagePill}>
                <span>{copy.briefingsPendingBtn}</span>
                <span className={styles.triageCount}>{summary.pendingBriefingsCount}</span>
              </Link>
            )}
            <Link href={`/events/${eventId}/communications`} className={styles.triagePill}>
              <span>{copy.unreadMessagesBtn}</span>
              <span className={styles.triageCount}>{summary.unreadMessagesCount}</span>
            </Link>
            <button
              type="button"
              className={styles.triagePill}
              aria-pressed={view === 'requested' && awaitingReceiptOnly}
              onClick={() =>
                replaceLocation({
                  ...location,
                  view: 'requested',
                  unitId: '',
                  kind: '',
                  awaitingReceiptOnly: true,
                  page: 1,
                })
              }
            >
              <span>{copy.awaitingReceiptFilterBtn}</span>
              <span className={styles.triageCount}>{summary.awaitingReceiptCount ?? 0}</span>
            </button>
            <button
              type="button"
              className={styles.triagePill}
              onClick={() => selectView('requested')}
            >
              <span>{copy.resultsReadyBtn}</span>
              <span className={styles.triageCount}>{summary.resultsReadyCount}</span>
            </button>
            <button
              type="button"
              aria-pressed={overdueOnly}
              className={styles.triagePill}
              onClick={() => {
                replaceLocation({ ...location, overdueOnly: !overdueOnly, page: 1 });
              }}
            >
              <span>{copy.urgentFilterBtn}</span>
              <span className={styles.triageCount}>{summary.overdueCount}</span>
            </button>
          </div>
        )}

        <div className={`my-work-toolbar ${styles.views}`} role="group" aria-label={copy.workViewAria}>
          {(availableViews as MyWorkView[]).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={view === option}
              onClick={() => selectView(option)}
              className={styles.viewButton}
            >
              {workViewCopy(option, loc).label}
            </button>
          ))}
          {view === 'unit' && (
            <select
              value={unitId}
              onChange={(event) => replaceLocation({ ...location, view, unitId: event.target.value, kind: '', page: 1 })}
              aria-label={copy.selectTeamAria}
            >
              <option value="">{copy.selectTeamPlaceholder}</option>
              {units.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.name}
                </option>
              ))}
            </select>
          )}
          {view === 'requested' && (
            <button
              type="button"
              aria-pressed={awaitingReceiptOnly}
              onClick={() => replaceLocation({ ...location, awaitingReceiptOnly: !awaitingReceiptOnly, page: 1 })}
              className={styles.viewButton}
              style={{
                borderColor: awaitingReceiptOnly ? 'var(--accent-primary)' : undefined,
                background: awaitingReceiptOnly ? 'var(--accent-subtle)' : undefined,
              }}
            >
              {copy.awaitingReceiptFilterBtn}
              {typeof summary?.awaitingReceiptCount === 'number' ? ` (${summary.awaitingReceiptCount})` : ''}
            </button>
          )}
          {(availableKinds.length > 1 || kind) && !needsUnitSelection && (
            <select
              value={kind}
              aria-label={copy.filterKindAria}
              onChange={(e) => replaceLocation({ ...location, kind: e.target.value as MyWorkKind | '', page: 1 })}
            >
              <option value="">{copy.allKinds}</option>
              {availableKinds.map((value) => (
                <option key={value} value={value}>
                  {copy.kindLabels[value]}
                </option>
              ))}
            </select>
          )}
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => {
              const nextQ = e.target.value;
              setSearchQuery(nextQ);
              replaceLocation({ ...location, q: nextQ.trim(), page: 1 });
            }}
            placeholder={copy.searchPlaceholder}
            aria-label={copy.searchPlaceholder}
            className={styles.searchInput}
            maxLength={120}
          />
          <select
            value={sortMode}
            onChange={(e) => replaceLocation({ ...location, sort: e.target.value as MyWorkSort, page: 1 })}
            aria-label={copy.sortAria}
          >
            <option value="urgency">{copy.sortUrgency}</option>
            <option value="updated">{copy.sortUpdated}</option>
          </select>
          <button
            type="button"
            disabled={fetching || needsUnitSelection}
            onClick={() => setRefreshNonce((n) => n + 1)}
          >
            {refreshing ? copy.refreshing : t('action.refresh')}
          </button>
        </div>

        <section className="work-results" aria-labelledby="work-results-heading" aria-busy={loading}>
          <header className="work-results-header">
            <div>
              <h2 id="work-results-heading">{viewCopy.label}</h2>
              <p>{viewCopy.description}</p>
            </div>
            {displayResult && !error && lastUpdated && (
              <small>
                {copy.updated} <time dateTime={lastUpdated}>{formatTime(lastUpdated)}</time>
                {refreshing ? ` · ${copy.refreshing}` : ''}
              </small>
            )}
          </header>
          {loading && <LoadingState />}
          {displayResult && !loading && !error && !needsUnitSelection && (
            <p className="work-result-count" role="status">
              {copy.accessibleRecords} {displayResult.total}
            </p>
          )}
          {!loading && error && (
            <ErrorState message={error} onRetry={() => setRefreshNonce((value) => value + 1)} />
          )}
          {!loading && !error && needsUnitSelection && (
            <EmptyState title={copy.selectTeamTitle} description={copy.selectTeamDesc} />
          )}
          {!loading && !error && !needsUnitSelection && displayResult && displayResult.items.length === 0 && (
            <div className={styles.emptyWork}>
              <EmptyState
                title={viewCopy.empty}
                description={hasActiveFilters ? copy.clearFilterDesc : copy.noRecordsDesc}
                actionLabel={hasActiveFilters ? copy.clearFilterBtn : undefined}
                onAction={
                  hasActiveFilters
                    ? () => {
                        setSearchQuery('');
                        replaceLocation({ ...location, kind: '', q: '', overdueOnly: false, awaitingReceiptOnly: false, page: 1 });
                      }
                    : undefined
                }
              />
              {!hasActiveFilters && canReadBriefings && (
                <nav className={styles.emptyActions} aria-label={copy.nextActionsAria}>
                  <Link className="btn btn-secondary" href={`/events/${eventId}/briefings`}>
                    {copy.briefingsLink}
                  </Link>
                  <Link className="btn btn-secondary" href={`/events/${eventId}/communications`}>
                    {copy.messagesLink}
                  </Link>
                </nav>
              )}
            </div>
          )}
          {!loading && !error && !needsUnitSelection && displayResult && displayResult.items.length > 0 && (
            <>
              <div className={`my-work-list ${styles.list}`}>
                {displayResult.items.map((item) => {
                  const isOverdue = Boolean(
                    item.dueAt &&
                    Date.parse(item.dueAt) < Date.now() &&
                    !['COMPLETED', 'CANCELLED', 'APPROVED', 'REJECTED', 'FULFILLED', 'DECLINED', 'CLOSED', 'DECEASED'].includes(item.status)
                  );
                  const baseDetailHref =
                    item.kind === 'TASK' ? detailFromMyWorkHref(eventId, 'tasks', item.id, location)
                      : item.kind === 'LAB_ANALYSIS' ? detailFromMyWorkHref(eventId, 'lab', item.id, location)
                      : item.kind === 'FORENSIC_ANALYSIS' ? detailFromMyWorkHref(eventId, 'forensics', item.id, location)
                      : item.kind === 'MEDICAL_ENCOUNTER' ? detailFromMyWorkHref(eventId, 'medical', item.id, location)
                      : item.kind === 'COURT_REQUEST' ? courtRequestFromMyWorkHref(item.href, location)
                      : item.href;
                  const itemHref =
                    (item.kind === 'LAB_ANALYSIS' || item.kind === 'FORENSIC_ANALYSIS') && item.latestRevisionId
                      ? `${baseDetailHref}${baseDetailHref.includes('?') ? '&' : '?'}revision=${encodeURIComponent(item.latestRevisionId)}`
                      : baseDetailHref;
                  return (
                  <Link
                    key={`${item.kind}-${item.id}`}
                    onClick={() => rememberScroll()}
                    href={itemHref}
                    className="my-work-item"
                  >
                    <span className="work-record-id">{item.identifier}</span>
                    <span className="work-record-title">
                      <strong>
                        {item.kind === 'MEDICAL_ENCOUNTER'
                          ? item.status === 'TRANSFERRED'
                            ? copy.patientHandover
                            : copy.medicalEncounter
                          : item.title}
                      </strong>
                      <small>
                        {copy.kindItemLabels[item.kind]}
                        {item.sourceCaseNumber ? ` · ${copy.sourceCasePrefix}: ${item.sourceCaseNumber}` : ''}
                        {item.assignedUnitName ? ' · ' + item.assignedUnitName : ''}
                        {item.assignedToDisplayName ? ' · ' + item.assignedToDisplayName : ''}
                        {item.reportAvailable ? ' · ' + copy.approvedReport : ''}
                        {item.latestRevisionNumber ? ` (v${item.latestRevisionNumber})` : ''}
                        {item.approvedAt ? ` · ${copy.approvedAtPrefix}: ${formatTime(item.approvedAt)}` : ''}
                        {item.receiptStatus === 'AWAITING_RECEIPT' ? ` · ${copy.nextStepAcknowledge}` : ''}
                      </small>
                    </span>
                    <span className="work-record-status">
                      <StatusBadge status={item.status} />
                      {item.receiptStatus === 'AWAITING_RECEIPT' && (
                        <span className={styles.overdueTag} style={{ background: 'var(--accent-subtle)', color: 'var(--accent-primary)', borderColor: 'var(--accent-primary)' }}>
                          {copy.awaitingReceiptBadge}
                        </span>
                      )}
                      {item.receiptStatus === 'ACKNOWLEDGED' && (
                        <span className="badge badge-success">{copy.acknowledgedBadge}</span>
                      )}
                      {item.receiptStatus === 'LEGACY_UNTRACKED' && (
                        <span className="badge badge-neutral">{copy.legacyReceiptBadge}</span>
                      )}
                      {item.kind === 'TASK' && item.priority && <PriorityBadge priority={item.priority} />}
                      {isOverdue && <span className={styles.overdueTag}>{copy.overdueBadge}</span>}
                    </span>
                    <span className="work-record-time">
                      {item.dueAt ? (
                        <time dateTime={item.dueAt}>
                          {copy.due} {formatTime(item.dueAt)}
                        </time>
                      ) : (
                        <time dateTime={item.updatedAt}>{formatDate(item.updatedAt)}</time>
                      )}
                    </span>
                  </Link>
                  );
                })}
              </div>
              <nav className="my-work-pagination" aria-label={copy.paginationAria}>
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => replaceLocation({ ...location, page: page - 1 })}
                >
                  {t('myWork.previous')}
                </button>
                <span style={{ padding: '6px 0' }}>
                  {t('myWork.page')} {displayResult.page} /{' '}
                  {Math.max(1, Math.ceil(displayResult.total / displayResult.limit))}
                </span>
                <button
                  type="button"
                  disabled={page * displayResult.limit >= displayResult.total}
                  onClick={() => replaceLocation({ ...location, page: page + 1 })}
                >
                  {t('myWork.next')}
                </button>
              </nav>
            </>
          )}
        </section>

        <aside className={styles.guides} aria-label={copy.guidanceAria}>
          <details className="work-guide" open={guideOpen} onToggle={(e) => setGuideOpen(e.currentTarget.open)}>
            <summary>{copy.howToStart}</summary>
            <div>
              <p>{copy.howToStartBody}</p>
              <Link href={`/events/${eventId}/support`}>{copy.needHelp}</Link>
            </div>
          </details>
          {!!team?.teamGuides?.length && (
            <details className="work-guide">
              <summary>{copy.teamGuidesSummary}</summary>
              <div style={{ display: 'grid', gap: 12 }}>
                <p style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{copy.teamGuidesNote}</p>
                {team.teamGuides.map((guide) => (
                  <section key={guide.unitId}>
                    <h3 style={{ fontSize: 14, marginBottom: 6 }}>
                      {guide.unitName} <small>{guide.version}</small>
                    </h3>
                    <ol style={{ paddingLeft: 20, display: 'grid', gap: 6 }}>
                      {guide.items.map((item, index) => (
                        <li key={index}>{cs ? item.cs : item.en}</li>
                      ))}
                    </ol>
                  </section>
                ))}
              </div>
            </details>
          )}
        </aside>
      </div>
    </AppShell>
  );
}
