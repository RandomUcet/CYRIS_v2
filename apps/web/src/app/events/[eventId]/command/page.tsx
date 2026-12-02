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
import type { OperationalPictureResponse } from '@cyris/contracts';
import { DefconPanel } from '@/components/command/DefconPanel';
import { useServiceReadOnly } from '@/hooks/useServiceStatus';
import { formatActivityType, getCommandCopy } from './command-copy';
import styles from './CommandWorkspace.module.css';

const COMMAND_LIST_LIMIT = 20;
const COMMAND_ACTIVITY_LIMIT = 25;

export default function CommandPage() {
  const params = useParams();
  const router = useRouter();
  const eventId = params.eventId as string;
  const { hasPermission, isPlatformAdmin, viewAs } = useAuth();
  const readOnly = useServiceReadOnly('command');
  const { formatTime, locale } = usePreferences();
  const copy = getCommandCopy(locale);
  const copyRef = useRef(copy);
  copyRef.current = copy;

  const [data, setData] = useState<OperationalPictureResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastLoadedAt, setLastLoadedAt] = useState<string | null>(null);
  const [showAllIncidents, setShowAllIncidents] = useState(false);
  const [showAllTasks, setShowAllTasks] = useState(false);
  const [showAllActivities, setShowAllActivities] = useState(false);

  const [showSitrepModal, setShowSitrepModal] = useState(false);
  const [sitrepTitle, setSitrepTitle] = useState('');
  const [sitrepSummary, setSitrepSummary] = useState('');
  const [submittingSitrep, setSubmittingSitrep] = useState(false);
  useDialogAccessibility(showSitrepModal, () => {
    if (!submittingSitrep) setShowSitrepModal(false);
  });
  const [sitrepResult, setSitrepResult] = useState<string | null>(null);
  const [sitrepError, setSitrepError] = useState<string | null>(null);

  const fetchOperationalPicture = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getOperationalPicture(eventId);
      if (res.ok && res.data) {
        setData(res.data);
        setLastLoadedAt(new Date().toISOString());
      } else {
        setError(res.error || copyRef.current.loadError);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : copyRef.current.networkError);
    } finally {
      setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    if (eventId) {
      void fetchOperationalPicture();
    }
  }, [eventId, fetchOperationalPicture]);

  const handleCreateSitrep = async (e: React.FormEvent) => {
    e.preventDefault();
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
        incidentIds: data?.criticalIncidents.map((i) => i.id) ?? [],
        taskIds: data?.priorityTasks.map((t) => t.id) ?? [],
        includeMedicalSummary: true,
        visibility: 'EVENT',
      });

      if (res.ok && res.data) {
        setSitrepResult(copy.sitrepCreated(res.data.documentNumber || res.data.title));
        setTimeout(() => {
          setShowSitrepModal(false);
          setSitrepResult(null);
          setSitrepTitle('');
          setSitrepSummary('');
        }, 1500);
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
                  {copy.updatedLabel}: {formatTime(lastLoadedAt)}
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
                disabled={readOnly}
                onClick={() => {
                  setSitrepTitle(`SITREP — ${formatTime(new Date())}`);
                  setShowSitrepModal(true);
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
                {error}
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

              <section className={styles.card}>
                <div className={styles.cardHeader}>
                  <h2 className={styles.cardTitle}>
                    <CheckSquare size={14} aria-hidden="true" />
                    {copy.tasksHeading} ({data.priorityTasks.length})
                  </h2>
                  <button
                    type="button"
                    onClick={() => router.push(`/events/${eventId}/tasks`)}
                    className={styles.cardLink}
                  >
                    {copy.viewAll} <ExternalLink size={12} aria-hidden="true" />
                  </button>
                </div>

                {data.priorityTasks.length === 0 ? (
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
                            ? data.priorityTasks
                            : data.priorityTasks.slice(0, COMMAND_LIST_LIMIT)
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
                    {data.priorityTasks.length > COMMAND_LIST_LIMIT && (
                      <div className={styles.cardFooter}>
                        <button
                          type="button"
                          className={styles.cardLink}
                          onClick={() => setShowAllTasks((v) => !v)}
                        >
                          {showAllTasks
                            ? copy.showLess
                            : copy.showMore(COMMAND_LIST_LIMIT, data.priorityTasks.length)}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </section>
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

      {!readOnly && showSitrepModal && (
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
                onClick={() => setShowSitrepModal(false)}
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
                {sitrepResult}
              </div>
            )}

            <div className="dialog-body form-dialog-body">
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

              <div className={styles.snapshotMeta}>
                <strong>{copy.sitrepAutoIncluded}</strong>
                <span>• {copy.sitrepIncidentsLine(data?.criticalIncidents.length || 0)}</span>
                <span>• {copy.sitrepTasksLine(data?.priorityTasks.length || 0)}</span>
                <span>
                  • {copy.sitrepMedicalLine(data?.medicalSummary?.activeCasualties || 0)}
                </span>
                <span>• {copy.sitrepArchiveLine}</span>
              </div>
            </div>

            <div className="dialog-footer">
              <button
                type="button"
                onClick={() => setShowSitrepModal(false)}
                className="btn btn-secondary"
              >
                {copy.cancel}
              </button>
              <button type="submit" disabled={submittingSitrep} className="btn btn-primary">
                {submittingSitrep ? copy.publishing : copy.generateArchive}
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
