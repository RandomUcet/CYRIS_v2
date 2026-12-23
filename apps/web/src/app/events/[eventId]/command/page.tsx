'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { AppShell } from '@/components/layout/AppShell';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import { RecordIdentifier, StatusBadge, PriorityBadge } from '@/components/common/Badges';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import {
  Activity,
  AlertTriangle,
  CheckSquare,
  Clock,
  ExternalLink,
  FileText,
  Heart,
  Radio,
  RefreshCw,
  X,
} from 'lucide-react';
import { DocumentItemSchema, OperationalPictureResponseSchema, type OperationalPictureResponse } from '@cyris/contracts';
import { DefconPanel } from '@/components/command/DefconPanel';
import { useServiceReadOnly } from '@/hooks/useServiceStatus';
import { formatActivityType, getCommandCopy } from './command-copy';
import styles from './CommandWorkspace.module.css';

const SavedReportIdentity = DocumentItemSchema.pick({ id: true, eventId: true });
const COMMAND_LIST_LIMIT = 20;
const COMMAND_ACTIVITY_LIMIT = 25;

export default function CommandPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const { currentUser, viewAs, loading } = useAuth();
  if (loading) return <AppShell><LoadingState /></AppShell>;
  const scope = JSON.stringify([eventId, currentUser?.user.id, viewAs?.id,
    currentUser?.memberships.find(m => m.eventId === eventId)?.permissions, currentUser?.platformPermissions]);
  return <CommandWorkspace key={scope} eventId={eventId} />;
}

function CommandWorkspace({ eventId }: { eventId: string }) {
  const router = useRouter();
  const { hasPermission, isPlatformAdmin, viewAs } = useAuth();
  const readOnly = useServiceReadOnly('command');
  const { formatTime, locale } = usePreferences();
  const copy = getCommandCopy(locale);
  const copyRef = useRef(copy);
  copyRef.current = copy;

  const [data, setData] = useState<OperationalPictureResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const pictureRequest = useRef<AbortController | null>(null);
  const [lastLoadedAt, setLastLoadedAt] = useState<string | null>(null);
  const [showAllIncidents, setShowAllIncidents] = useState(false);
  const [showAllTasks, setShowAllTasks] = useState(false);
  const [showAllActivities, setShowAllActivities] = useState(false);

  const [showSitrepModal, setShowSitrepModal] = useState(false);
  const [sitrepTitle, setSitrepTitle] = useState('');
  const [sitrepSummary, setSitrepSummary] = useState('');
  const [submittingSitrep, setSubmittingSitrep] = useState(false);
  const [sitrepResult, setSitrepResult] = useState<{ label: string; href: string | null } | null>(null);
  const reportLink = useRef<HTMLAnchorElement>(null);
  const reportClose = useRef<HTMLButtonElement>(null);
  const closeSitrep = () => {
    if (submittingSitrep) return;
    setShowSitrepModal(false);
    if (sitrepResult) {
      setSitrepResult(null);
      setSitrepTitle('');
      setSitrepSummary('');
    }
  };
  useDialogAccessibility(showSitrepModal, closeSitrep);
  useEffect(() => {
    if (sitrepResult) (reportLink.current ?? reportClose.current)?.focus();
  }, [sitrepResult]);
  const [sitrepError, setSitrepError] = useState<string | null>(null);

  const fetchOperationalPicture = useCallback(async () => {
    pictureRequest.current?.abort();
    const request = new AbortController();
    pictureRequest.current = request;
    setLoading(true);
    setError(null);
    const clearPicture = () => {
      setData(null);
      setLastLoadedAt(null);
    };
    try {
      const res = await apiClient.getOperationalPicture(eventId, request.signal);
      if (request.signal.aborted) return;
      const parsed = OperationalPictureResponseSchema.safeParse(res.data);
      if (res.ok && parsed.success && parsed.data.eventId === eventId &&
        (!parsed.data.medicalSummary || parsed.data.medicalSummary.eventId === eventId) &&
        Number.isFinite(Date.parse(parsed.data.generatedAt))) {
        setData(parsed.data);
        setLastLoadedAt(parsed.data.generatedAt);
      } else {
        if (res.status === 401 || res.status === 403 || res.status === 404 ||
          (parsed.success && (parsed.data.eventId !== eventId ||
            (parsed.data.medicalSummary && parsed.data.medicalSummary.eventId !== eventId)))) {
          clearPicture();
        }
        setError(copyRef.current.loadError);
      }
    } catch {
      if (!request.signal.aborted) setError(copyRef.current.networkError);
    } finally {
      if (!request.signal.aborted) setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    if (eventId) void fetchOperationalPicture();
    return () => pictureRequest.current?.abort();
  }, [eventId, fetchOperationalPicture]);

  const pictureReady = !loading && !error && data !== null;
  const canDraftSitrep = !readOnly && !viewAs;
  const handleCreateSitrep = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pictureReady || !data || !canDraftSitrep || submittingSitrep || sitrepResult) return;
    if (!sitrepTitle.trim()) {
      setSitrepError(copy.sitrepTitleRequired);
      return;
    }
    setSubmittingSitrep(true);
    setSitrepError(null);
    try {
      const res = await apiClient.createSitrep(eventId, {
        title: sitrepTitle.trim(),
        summary: sitrepSummary.trim() || copy.heading,
        incidentIds: data.criticalIncidents.map((i) => i.id),
        taskIds: data.priorityTasks.map((t) => t.id),
        includeMedicalSummary: data.medicalSummary !== null,
        visibility: 'EVENT',
      });

      if (res.ok && res.data) {
        const document = SavedReportIdentity.safeParse(res.data);
        setSitrepResult({
          label: copy.sitrepCreated(res.data.documentNumber || res.data.title || sitrepTitle),
          href: document.success && document.data.eventId === eventId
            ? `/events/${eventId}/documents?document=${encodeURIComponent(document.data.id)}` : null,
        });
      } else {
        setSitrepError(res.error || copy.sitrepFailed);
      }
    } catch (err: unknown) {
      setSitrepError(err instanceof Error ? err.message : copy.sitrepFailed);
    } finally {
      setSubmittingSitrep(false);
    }
  };

  const canManageScenario = !viewAs && hasPermission('scenario.manage', eventId);

  return (
    <AppShell breadcrumbs={[{ label: copy.breadcrumb, href: `/events/${eventId}/command` }]}>
      <div className={`command-workspace ${styles.workspace}`}>
        <DefconPanel eventId={eventId} />

        <section className={styles.banner}>
          <div className={styles.bannerTop}>
            <div className={styles.identity}>
              <div className={styles.iconBox}>
                <Radio size={18} aria-hidden="true" />
              </div>
              <div>
                <h1 className={styles.heading}>{copy.heading}</h1>
                <p className={styles.subtitle}>{copy.subtitle}</p>
              </div>
            </div>

            <div className={styles.actions}>
              {lastLoadedAt && (
                <span className={styles.freshMeta}>
                  {error ? copy.lastVerified : copy.updatedLabel}: {formatTime(lastLoadedAt)}
                </span>
              )}
              {canManageScenario && (
                <Link href={`/events/${eventId}/excon`} className="btn btn-secondary">
                  <Activity size={13} aria-hidden="true" /> EXCON
                </Link>
              )}
              {canManageScenario && (
                <Link href={`/events/${eventId}/scenario/control`} className="btn btn-secondary">
                  {copy.runSheet}
                </Link>
              )}
              {canManageScenario && isPlatformAdmin && (
                <Link href={`/events/${eventId}/excon/availability`} className="btn btn-secondary">
                  {copy.availability}
                </Link>
              )}
              <button
                type="button"
                onClick={() => void fetchOperationalPicture()}
                disabled={loading}
                className="btn btn-secondary"
              >
                <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
                {copy.refresh}
              </button>
              <button
                type="button"
                disabled={!canDraftSitrep || !pictureReady}
                onClick={() => {
                  if (!sitrepTitle) setSitrepTitle(`SITREP — ${formatTime(new Date())}`);
                  setShowSitrepModal(true);
                  void fetchOperationalPicture();
                }}
                className="btn btn-primary"
              >
                <FileText size={14} aria-hidden="true" />
                {copy.produceSitrep}
              </button>
            </div>
          </div>

          {data?.medicalSummary && (
            <div className={styles.medicalStrip}>
              <span className={styles.medicalLabel}>
                <Heart size={13} aria-hidden="true" />
                {copy.medicalStatus}:
              </span>
              <span className={styles.medicalStat}>
                <strong>{data.medicalSummary.activeCasualties}</strong> {copy.activeCasualties}
              </span>
              <span aria-hidden="true">·</span>
              <span className={styles.medicalStat}>
                <strong>{data.medicalSummary.transferredCasualties}</strong> {copy.transferred}
              </span>
              <span aria-hidden="true">·</span>
              <span className={styles.medicalStat}>
                <strong>{data.medicalSummary.stabilizedCasualties}</strong> {copy.stabilized}
              </span>
            </div>
          )}
        </section>

        {loading && !data ? (
          <div className={styles.loadingPlaceholder}>
            <LoadingState message={copy.loading} />
          </div>
        ) : error && !data ? (
          <ErrorState message={error} onRetry={() => void fetchOperationalPicture()} />
        ) : !data ? (
          <EmptyState title={copy.emptyTitle} description={copy.emptyDesc} />
        ) : (
          <>
            {error && (
              <div role="alert" className={styles.modalAlert}>
                {copy.stalePicture}
              </div>
            )}

            <div className={styles.twoCol}>
              <section className={styles.card}>
                <div className={styles.cardHeader}>
                  <h2 className={styles.cardTitle}>
                    <AlertTriangle size={14} aria-hidden="true" />
                    {copy.incidentsHeading} ({data.criticalIncidents.length})
                  </h2>
                  <button
                    type="button"
                    onClick={() => router.push(`/events/${eventId}/incidents`)}
                    className={styles.cardLink}
                  >
                    {copy.viewAll} <ExternalLink size={12} aria-hidden="true" />
                  </button>
                </div>

                {data.criticalIncidents.length === 0 ? (
                  <div className={styles.emptyCell}>{copy.noIncidents}</div>
                ) : (
                  <>
                    <div className={styles.tableWrap}>
                      <table className={styles.table}>
                        <thead>
                          <tr>
                            <th>{copy.colCode}</th>
                            <th>{copy.colTitle}</th>
                            <th>{copy.colSeverity}</th>
                            <th>{copy.colStatus}</th>
                            <th>{copy.colReported}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(showAllIncidents
                            ? data.criticalIncidents
                            : data.criticalIncidents.slice(0, COMMAND_LIST_LIMIT)
                          ).map((inc) => {
                            const incHref = `/events/${eventId}/incidents/${inc.id}`;
                            return (
                              <tr
                                key={inc.id}
                                onClick={() => router.push(incHref)}
                                className={styles.clickableRow}
                              >
                                <td className={styles.codeCell}>
                                  <RecordIdentifier code={inc.incidentNumber} />
                                </td>
                                <td>
                                  <Link
                                    href={incHref}
                                    onClick={(e) => e.stopPropagation()}
                                    className={styles.rowLink}
                                  >
                                    {inc.title}
                                  </Link>
                                </td>
                                <td>
                                  <PriorityBadge priority={inc.priority} />
                                </td>
                                <td>
                                  <StatusBadge status={inc.status} />
                                </td>
                                <td className={styles.timeCell}>{formatTime(inc.createdAt)}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    {data.criticalIncidents.length > COMMAND_LIST_LIMIT && (
                      <div className={styles.cardFooter}>
                        <button
                          type="button"
                          className={styles.cardLink}
                          onClick={() => setShowAllIncidents((v) => !v)}
                        >
                          {showAllIncidents
                            ? copy.showLess
                            : copy.showMore(COMMAND_LIST_LIMIT, data.criticalIncidents.length)}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </section>

              {(() => {
                const openTasks = data.priorityTasks.filter((t) => !['COMPLETED', 'CANCELLED'].includes(t.status));
                const closedTasks = data.priorityTasks.filter((t) => ['COMPLETED', 'CANCELLED'].includes(t.status));
                return (
              <section className={styles.card}>
                <div className={styles.cardHeader}>
                  <h2 className={styles.cardTitle}>
                    <CheckSquare size={14} aria-hidden="true" />
                    {copy.tasksHeading} ({openTasks.length})
                  </h2>
                  <button
                    type="button"
                    onClick={() => router.push(`/events/${eventId}/tasks`)}
                    className={styles.cardLink}
                  >
                    {copy.viewAll} <ExternalLink size={12} aria-hidden="true" />
                  </button>
                </div>

                {openTasks.length === 0 ? (
                  <div className={styles.emptyCell}>{copy.noTasks}</div>
                ) : (
                  <>
                    <div className={styles.tableWrap}>
                      <table className={styles.table}>
                        <thead>
                          <tr>
                            <th>{copy.colIdentifier}</th>
                            <th>{copy.colTitle}</th>
                            <th>{copy.colPriority}</th>
                            <th>{copy.colStatus}</th>
                            <th>{copy.colAssignedUnit}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(showAllTasks
                            ? openTasks
                            : openTasks.slice(0, COMMAND_LIST_LIMIT)
                          ).map((task) => {
                            const taskHref = `/events/${eventId}/tasks/${task.id}`;
                            return (
                              <tr
                                key={task.id}
                                onClick={() => router.push(taskHref)}
                                className={styles.clickableRow}
                              >
                                <td className={styles.codeCell}>
                                  <RecordIdentifier code={task.taskNumber} />
                                </td>
                                <td>
                                  <Link
                                    href={taskHref}
                                    onClick={(e) => e.stopPropagation()}
                                    className={styles.rowLink}
                                  >
                                    {task.title}
                                  </Link>
                                  {task.blockedReason && (
                                    <div className={styles.blockedNote}>
                                      {copy.blockedPrefix}: {task.blockedReason}
                                    </div>
                                  )}
                                </td>
                                <td>
                                  <PriorityBadge priority={task.priority} />
                                </td>
                                <td>
                                  <StatusBadge status={task.status} />
                                </td>
                                <td>{task.assignedUnitName || '—'}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    {openTasks.length > COMMAND_LIST_LIMIT && (
                      <div className={styles.cardFooter}>
                        <button
                          type="button"
                          className={styles.cardLink}
                          onClick={() => setShowAllTasks((v) => !v)}
                        >
                          {showAllTasks
                            ? copy.showLess
                            : copy.showMore(COMMAND_LIST_LIMIT, openTasks.length)}
                        </button>
                      </div>
                    )}
                  </>
                )}
                {closedTasks.length > 0 && (
                  <details style={{ marginTop: '8px', padding: '0 12px 10px', fontSize: '12px' }}>
                    <summary style={{ cursor: 'pointer', color: 'var(--text-secondary)', fontWeight: 500 }}>
                      {locale === 'cs' ? 'Dokončené / zrušené v historii' : locale === 'de' ? 'Abgeschlossene im Verlauf' : locale === 'pl' ? 'Zakończone w historii' : 'Completed / cancelled history'} ({closedTasks.length})
                    </summary>
                    <ul style={{ listStyle: 'none', padding: '6px 0 0', margin: 0, display: 'grid', gap: '4px' }}>
                      {closedTasks.map((task) => (
                        <li key={task.id} style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                          <RecordIdentifier code={task.taskNumber} />
                          <Link href={`/events/${eventId}/tasks/${task.id}`} className={styles.rowLink}>{task.title}</Link>
                          <StatusBadge status={task.status} />
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </section>
                );
              })()}
            </div>

            <section className={styles.card}>
              <div className={styles.cardHeader}>
                <h2 className={styles.cardTitle}>
                  <Clock size={14} aria-hidden="true" />
                  {copy.recentHeading}
                </h2>
                <button
                  type="button"
                  onClick={() => router.push(`/events/${eventId}/timeline`)}
                  className={styles.cardLink}
                >
                  {copy.fullTimeline} <ExternalLink size={12} aria-hidden="true" />
                </button>
              </div>

              {data.recentActivities.length === 0 ? (
                <div className={styles.emptyCell}>{copy.noEvents}</div>
              ) : (
                <>
                  <div className={styles.activityList}>
                    {(showAllActivities
                      ? data.recentActivities
                      : data.recentActivities.slice(0, COMMAND_ACTIVITY_LIMIT)
                    ).map((act) => (
                      <div key={act.id} className={styles.activityRow}>
                        <div className={styles.activityTime}>{formatTime(act.occurredAt)}</div>
                        <div className={styles.activityBody}>
                          <span className={styles.activityTitle}>{act.title}</span>
                          {act.summary && (
                            <span className={styles.activitySummary}>{act.summary}</span>
                          )}
                        </div>
                        <span className={styles.activityTag}>
                          {formatActivityType(act.activityType, locale)}
                        </span>
                      </div>
                    ))}
                  </div>
                  {data.recentActivities.length > COMMAND_ACTIVITY_LIMIT && (
                    <div className={styles.cardFooter}>
                      <button
                        type="button"
                        className={styles.cardLink}
                        onClick={() => setShowAllActivities((v) => !v)}
                      >
                        {showAllActivities
                          ? copy.showLess
                          : copy.showMore(COMMAND_ACTIVITY_LIMIT, data.recentActivities.length)}
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
          </>
        )}
      </div>

      {canDraftSitrep && showSitrepModal && (
        <div className="dialog-overlay dialog-overlay-top" role="presentation">
          <form
            onSubmit={handleCreateSitrep}
            className="dialog-surface form-dialog-surface"
            role="dialog"
            aria-modal="true"
            aria-label={copy.sitrepAria}
          >
            <div className="dialog-header">
              <h3 className={styles.cardTitle}>
                <FileText size={16} aria-hidden="true" />
                {copy.sitrepHeading}
              </h3>
              <button
                type="button"
                aria-label={copy.close}
                onClick={closeSitrep} disabled={submittingSitrep}
                className="btn btn-secondary"
              >
                <X size={15} />
              </button>
            </div>

            {sitrepError && (
              <div role="alert" className={styles.modalAlert}>
                {sitrepError}
              </div>
            )}

            {sitrepResult && (
              <div role="status" className={styles.modalSuccess}>
                {sitrepResult.label}
              </div>
            )}

            {!sitrepResult && <div className="dialog-body form-dialog-body">
              <div className={styles.field}>
                <label htmlFor="sitrep-title-input">{copy.sitrepTitleLabel} *</label>
                <input
                  id="sitrep-title-input"
                  type="text"
                  value={sitrepTitle}
                  onChange={(e) => setSitrepTitle(e.target.value)}
                  required
                />
              </div>

              <div className={styles.field}>
                <label htmlFor="sitrep-summary-input">{copy.sitrepNotesLabel}</label>
                <textarea
                  id="sitrep-summary-input"
                  value={sitrepSummary}
                  onChange={(e) => setSitrepSummary(e.target.value)}
                  rows={4}
                  placeholder={copy.sitrepNotesPlaceholder}
                />
              </div>

              {pictureReady && data ? (
                <div className={styles.snapshotMeta}>
                  <strong>{copy.sitrepAutoIncluded}</strong>
                  <span>• {copy.sitrepIncidentsLine(data.criticalIncidents.length)}</span>
                  <span>• {copy.sitrepTasksLine(data.priorityTasks.length)}</span>
                  <span>• {data.medicalSummary ? copy.sitrepMedicalLine(data.medicalSummary.activeCasualties) : copy.medicalNotIncluded}</span>
                  <span>• {copy.sitrepArchiveLine}</span>
                  <button type="button" className="btn btn-secondary" disabled={submittingSitrep || Boolean(sitrepResult)}
                    onClick={() => void fetchOperationalPicture()}>{copy.refreshPicture}</button>
                </div>
              ) : (
                <div className={styles.snapshotMeta} aria-live="polite">
                  <span>{loading ? copy.loading : copy.sitrepRequiresPicture}</span>
                  {!loading && <button type="button" className="btn btn-secondary"
                    onClick={() => void fetchOperationalPicture()}>{copy.refreshPicture}</button>}
                </div>
              )}
            </div>}

            <div className="dialog-footer">
              {sitrepResult ? (
                <>
                  <button type="button" ref={reportClose} onClick={closeSitrep} className="btn btn-secondary">{copy.close}</button>
                  {sitrepResult.href && <Link ref={reportLink} className="btn btn-primary" href={sitrepResult.href} onClick={closeSitrep}>{copy.openSavedReport}</Link>}
                </>
              ) : <>
              <button
                type="button"
                onClick={closeSitrep} disabled={submittingSitrep}
                className="btn btn-secondary"
              >
                {copy.cancel}
              </button>
              <button type="submit" disabled={!pictureReady || submittingSitrep} className="btn btn-primary">
                {submittingSitrep ? copy.publishing : copy.generateArchive}
              </button>
              </>}
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
