'use client';

import { useEffect, useState } from 'react';
import type { CourtTimelineEvent } from '@cyris/contracts';
import { usePreferences } from '@/contexts/PreferencesContext';
import { apiClient } from '@/lib/api-client';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/StateViews';
import { ct } from '@/app/events/[eventId]/court/court-i18n';
import { courtApi } from '@/app/events/[eventId]/court/court-api';
import type { CourtAuditEntryView } from '@/app/events/[eventId]/court/court-workspace-model';

export function CourtCaseTimeline({ eventId, courtCaseId }: { eventId: string; courtCaseId: string }) {
  const { formatTime, locale } = usePreferences();
  const tr = (key: Parameters<typeof ct>[1]) => ct(locale, key);
  const [entries, setEntries] = useState<CourtTimelineEvent[] | null>(null);
  const [auditEntries, setAuditEntries] = useState<CourtAuditEntryView[] | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setEntries(null);
    setAuditEntries(null);
    setError('');
    void Promise.all([
      apiClient.getCourtTimeline(eventId, courtCaseId),
      courtApi.getAuditHistory(eventId, courtCaseId),
    ])
      .then(([timelineRes, auditRes]) => {
        if (!active) return;
        if (timelineRes.ok && timelineRes.data) setEntries(timelineRes.data);
        else setEntries([]);
        if (auditRes.ok && auditRes.data) setAuditEntries(auditRes.data);
        else setAuditEntries([]);
        if (!timelineRes.ok && !auditRes.ok) {
          setError(timelineRes.error || auditRes.error || 'Could not load case history.');
        }
      })
      .catch(() => {
        if (active) setError('Could not load case history.');
      });
    return () => {
      active = false;
    };
  }, [eventId, courtCaseId, attempt]);

  return (
    <div style={{ display: 'grid', gap: '16px' }}>
      <section className="card" aria-labelledby="court-audit-title" style={{ padding: '20px' }}>
        <h3 id="court-audit-title" style={{ fontSize: '1rem', marginBottom: '12px' }}>
          {tr('audit.title')}
        </h3>
        {error ? (
          <ErrorState message={error} onRetry={() => setAttempt((value) => value + 1)} />
        ) : auditEntries === null ? (
          <LoadingState message={tr('docket.loading')} />
        ) : auditEntries.length === 0 ? (
          <EmptyState title={tr('audit.empty')} description={tr('role.boundaryNote')} />
        ) : (
          <ol className="timeline-container" style={{ listStyle: 'none', padding: 0, display: 'grid', gap: '10px' }}>
            {auditEntries.map((entry) => (
              <li
                key={entry.id}
                className="timeline-entry"
                style={{ borderBottom: '1px solid var(--border-subtle)', paddingBottom: '10px' }}
              >
                <div className="timeline-content" style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', fontSize: '12px', color: 'var(--color-text-dim)' }}>
                    <time dateTime={entry.occurredAt}>{formatTime(entry.occurredAt)}</time>
                    <span>·</span>
                    <strong>{entry.actorDisplayName}</strong>
                    {entry.actorRoles.length > 0 && (
                      <span className="badge badge-neutral" style={{ fontSize: '11px' }}>
                        {entry.actorRoles.join(', ')}
                      </span>
                    )}
                    {entry.actorUnits.length > 0 && (
                      <span className="badge badge-neutral" style={{ fontSize: '11px' }}>
                        {entry.actorUnits.join(', ')}
                      </span>
                    )}
                  </div>
                  <div style={{ fontWeight: 600, marginTop: '4px', color: 'var(--color-text-bright)' }}>
                    {entry.summary}
                  </div>
                  {entry.reason && (
                    <p className="timeline-body" style={{ marginTop: '4px', fontSize: '13px', color: 'var(--color-text-dim)' }}>
                      {entry.reason}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="card" aria-labelledby="court-history-title" style={{ padding: '20px' }}>
        <h3 id="court-history-title" style={{ fontSize: '1rem', marginBottom: '12px' }}>
          {tr('audit.lifecycleTitle')}
        </h3>
        {entries === null ? (
          <LoadingState message={tr('docket.loading')} />
        ) : entries.length === 0 ? (
          <EmptyState title={tr('audit.empty')} description={tr('role.boundaryNote')} />
        ) : (
          <ol className="timeline-container" style={{ listStyle: 'none', padding: 0 }}>
            {entries.map((entry) => (
              <li key={entry.id} className="timeline-entry">
                <div className="timeline-content" style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                  <time dateTime={entry.occurredAt} className="timeline-type">
                    {formatTime(entry.occurredAt)}
                  </time>
                  <strong className="timeline-title">{entry.title}</strong>
                  {entry.summary && <p className="timeline-body">{entry.summary}</p>}
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
