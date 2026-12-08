'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { ScenarioDataBatchResponse } from '@cyris/contracts';
import { apiClient } from '@/lib/api-client';
import { usePreferences } from '@/contexts/PreferencesContext';
import { useAuth } from '@/contexts/AuthContext';
import { useServiceReadOnly } from '@/hooks/useServiceStatus';
import { getExconOpsCopy, intlLocaleTag } from '@/app/events/[eventId]/excon/excon-ops-copy';
import styles from './ExconGenerationJobs.module.css';

const isActive = (row: ScenarioDataBatchResponse) =>
  ['QUEUED', 'RUNNING'].includes(row.generation?.state ?? '');

export function ExconGenerationJobs({
  eventId,
  writable,
}: {
  eventId: string;
  writable: boolean;
}) {
  const { t, locale } = usePreferences();
  const copy = getExconOpsCopy(locale);
  const intlTag = intlLocaleTag(locale);
  const { viewAs, hasPermission, loading } = useAuth();
  const readOnly = useServiceReadOnly('scenario');
  const allowed = !loading && !viewAs && hasPermission('scenario.manage', eventId);
  const [rows, setRows] = useState<ScenarioDataBatchResponse[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const lastCheck = useRef(0);
  const mutation = useRef(false);
  const epoch = useRef(0);
  const alive = useRef(false);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      epoch.current++;
    };
  }, [eventId]);

  useEffect(() => {
    let active = true;
    let pending = false;
    const load = async () => {
      if (!active || !allowed || pending || mutation.current || document.hidden) return;
      pending = true;
      const request = epoch.current;
      try {
        const result = await apiClient.getScenarioDataBatches(eventId);
        if (!active || request !== epoch.current) return;
        if (!result.ok || !result.data) {
          setRows(null);setFailed(true);
          lastCheck.current = 0;
          return;
        }
        setRows(result.data.filter((row) => row.eventId===eventId && isActive(row)));
        setFailed(false);
        lastCheck.current = Date.now();
      } catch {
        if (active && request === epoch.current) {
          setRows(null);setFailed(true);
          lastCheck.current = 0;
        }
      } finally {
        pending = false;
      }
    };
    if (!allowed) {
      setRows(null);
      lastCheck.current = 0;
      return;
    }
    void load();
    const timer = window.setInterval(load, 30000);
    document.addEventListener('visibilitychange', load);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, [eventId, revision, allowed]);

  async function pause(row: ScenarioDataBatchResponse) {
    if (
      !allowed ||
      !writable ||
      readOnly ||
      mutation.current ||
      failed ||
      Date.now()-lastCheck.current>60000 ||
      row.eventId!==eventId ||
      !isActive(row) ||
      row.generation?.pauseRequested
    )
      return;
    if (!window.confirm(t('control.jobsPauseConfirm') + ' ' + row.identifier + '?')) return;
    mutation.current = true;
    epoch.current++;
    setBusy(row.id);
    setNotice('');
    setActionError('');
    try {
      const result = await apiClient.pauseScenarioDraft(eventId,row.id);
      if (!alive.current) return;
      if (!result.ok || !result.data || result.data.eventId !== eventId || result.data.id !== row.id)
        throw Error(result.error || t('control.jobsError'));
      const next = result.data;
      setRows(
        (previous) =>
          previous?.flatMap((item) =>
            item.id === row.id ? (isActive(next) ? [next] : []) : [item]
          ) ?? null
      );
      setNotice(row.identifier + ' · ' + t('control.jobsPauseSent'));
    } catch (cause) {
      if (alive.current) {
        setActionError(cause instanceof Error ? cause.message : t('control.jobsError'));
        lastCheck.current = 0;
        setRows(null);
      }
    } finally {
      mutation.current = false;
      if (alive.current) {
        setBusy(null);
        setRevision((n) => n + 1);
      }
    }
  }

  if (!allowed) return null;

  return (
    <section className={styles.jobs} aria-labelledby="excon-generation-jobs">
      <header>
        <h2 id="excon-generation-jobs">
          {t('control.jobs')}
          {rows ? ` · ${rows.length}` : ''}
        </h2>
        <div>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={Boolean(busy)}
            onClick={() => setRevision((n) => n + 1)}
          >
            {t('control.jobsRefresh')}
          </button>
          <Link href={'/events/' + eventId + '/scenario-data'}>
            {t('admin.dashboard.dataPreparation')}
          </Link>
        </div>
      </header>
      {actionError && <p role="alert" className={styles.alert}>{actionError}</p>}
      {notice && <p role="status" className={styles.notice}>{notice}</p>}
      {failed ? (
        <p role="alert" className={styles.alert}>{t('control.jobsError')}</p>
      ) : rows === null ? (
        <p role="status">{t('state.loading')}</p>
      ) : rows.length === 0 ? (
        <p>{t('control.jobsEmpty')}</p>
      ) : (
        <ul>
          {rows.map((row) => {
            const total = Object.values(row.configuration).reduce(
              (sum, n) => sum + (typeof n === 'number' ? n : 0),
              0
            );
            const done = row.prepared ?? 0;
            return (
              <li key={row.id}>
                <Link
                  className={styles.batchLink}
                  href={`/events/${eventId}/scenario-data#scenario-batch-${encodeURIComponent(row.id)}`}
                  scroll={false}
                >
                  {row.identifier}
                </Link>
                <span className={styles.state}>
                  {row.generation?.pauseRequested
                    ? t('control.jobsPausePending')
                    : row.generation?.state === 'QUEUED'
                      ? copy.jobQueued
                      : copy.jobRunning}
                </span>
                <span className={styles.count}>
                  {done.toLocaleString(intlTag)} / {total.toLocaleString(intlTag)}
                </span>
                {writable && !readOnly && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={Boolean(busy) || row.generation?.pauseRequested || failed}
                    onClick={() => void pause(row)}
                    aria-label={t('control.jobsPause') + ' ' + row.identifier}
                  >
                    {t('control.jobsPause')}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
