'use client';

import { useEffect, useState } from 'react';
import type { CourtTimelineEvent } from '@cyris/contracts';
import { usePreferences } from '@/contexts/PreferencesContext';
import { apiClient } from '@/lib/api-client';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/StateViews';

export function CourtCaseTimeline({ eventId, courtCaseId }: { eventId: string; courtCaseId: string }) {
  const { formatTime, locale } = usePreferences();
  const cs = locale === 'cs';
  const [entries, setEntries] = useState<CourtTimelineEvent[] | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const fallback = cs ? 'Průběh řízení se nepodařilo načíst.' : 'Could not load case history.';

  useEffect(() => {
    let active = true;
    setEntries(null);
    setError('');
    void apiClient.getCourtTimeline(eventId, courtCaseId).then(response => {
      if (!active) return;
      if (response.ok && response.data) setEntries(response.data);
      else setError(response.error || fallback);
    }).catch(() => { if (active) setError(fallback); });
    return () => { active = false; };
  }, [eventId, courtCaseId, attempt, fallback]);

  return (
    <section className="card" aria-labelledby="court-history-title" style={{ padding: '20px' }}>
      <h3 id="court-history-title" style={{ fontSize: '1rem', marginBottom: '12px' }}>
        {cs ? 'Průběh řízení' : 'Case history'}
      </h3>
      {error ? (
        <ErrorState message={error} onRetry={() => setAttempt(value => value + 1)} />
      ) : entries === null ? (
        <LoadingState message={cs ? 'Načítám průběh řízení…' : 'Loading case history…'} />
      ) : entries.length === 0 ? (
        <EmptyState
          title={cs ? 'Žádné události k zobrazení' : 'No events to display'}
          description={cs ? 'Ve spisu nejsou dostupné žádné záznamy o průběhu řízení.' : 'This case has no available history entries.'}
        />
      ) : (
        <ol className="timeline-container" style={{ listStyle: 'none', padding: 0 }}>
          {entries.map(entry => (
            <li key={entry.id} className="timeline-entry">
              <div className="timeline-content" style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                <time dateTime={entry.occurredAt} className="timeline-type">{formatTime(entry.occurredAt)}</time>
                <strong className="timeline-title">{entry.title}</strong>
                {entry.summary && <p className="timeline-body">{entry.summary}</p>}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
