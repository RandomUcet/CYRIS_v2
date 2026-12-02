'use client';

import Link from 'next/link';
import type { ExconDashboardResponse } from '@cyris/contracts';
import {
  formatPhaseStatus,
  getExconOpsCopy,
  intlLocaleTag,
} from '@/app/events/[eventId]/excon/excon-ops-copy';

type Props = {
  snapshot: ExconDashboardResponse;
  locale: string;
  freshness: 'fresh' | 'stale' | 'paused';
  href: string;
};

export function ExconScenarioTimeline({ snapshot, locale, freshness, href }: Props) {
  const copy = getExconOpsCopy(locale);
  const clock = snapshot.scenarioClock;
  const intlTag = intlLocaleTag(locale);

  const format = (value: string | null) => {
    if (!value) return '—';
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '—';
    try {
      return new Intl.DateTimeFormat(intlTag, {
        dateStyle: 'short',
        timeStyle: 'medium',
        timeZone: snapshot.event.timezone,
      }).format(date);
    } catch {
      return date.toISOString();
    }
  };

  return (
    <section className="excon-timeline" aria-label={copy.timelineAria}>
      <header>
        <h2>{copy.timelineHeading}</h2>
        <Link className="btn btn-secondary" href={href}>
          {copy.openRunSheet}
        </Link>
      </header>
      <div className="excon-clock-grid">
        <div>
          <small>{copy.timelineScenarioTime}</small>
          <strong>{format(clock?.scenarioTime ?? null)}</strong>
          <small>
            {clock
              ? clock.paused
                ? copy.clockPaused
                : clock.mode === 'REAL_TIME'
                  ? copy.clockRealTime
                  : copy.clockScenarioMode
              : '—'}
            {clock && !clock.paused && clock.mode === 'SCENARIO_TIME'
              ? ` · ${clock.speedMultiplier}×`
              : ''}
          </small>
        </div>
        <div>
          <small>{copy.timelineSnapshotTime}</small>
          <strong>{format(snapshot.asOf)}</strong>
          <small>
            {snapshot.event.timezone} ·{' '}
            {freshness === 'fresh' ? copy.freshCurrent : copy.timelineNotLiveClock}
          </small>
        </div>
      </div>
      <p className="excon-timeline-note">{copy.timelineNote}</p>
      {snapshot.phaseTimeline?.length ? (
        <ol className="excon-phase-list">
          {snapshot.phaseTimeline.map((phase) => (
            <li
              key={phase.id}
              data-active={phase.status === 'ACTIVE'}
              aria-current={phase.status === 'ACTIVE' ? 'step' : undefined}
            >
              <span>{phase.sequence}</span>
              <div>
                <strong>
                  {phase.code} · {phase.title}
                </strong>
                {(phase.plannedStartAt || phase.plannedEndAt) && (
                  <small>
                    {copy.timelinePlan}: {format(phase.plannedStartAt)} –{' '}
                    {format(phase.plannedEndAt)}
                  </small>
                )}
              </div>
              <span>{formatPhaseStatus(phase.status, locale)}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p>{copy.timelineEmpty}</p>
      )}
    </section>
  );
}
