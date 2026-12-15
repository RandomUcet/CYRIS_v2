'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import type { ExerciseBroadcastPlanResponse } from '@cyris/contracts';
import { AppShell } from '@/components/layout/AppShell';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { apiClient } from '@/lib/api-client';
import { getExconOpsCopy } from '../../excon/excon-ops-copy';
import { getBroadcastCopy } from '../broadcast-copy';
import styles from '../BroadcastWorkspace.module.css';

const labels = {
  cs: {
    back: 'Zpět do EXCON', empty: 'V této operaci nejsou žádné neúspěšné plány.',
    limit: 'Zobrazeno je nejvýše 100 nejnovějších neúspěšných plánů.',
    reasons: {EVENT_CLOSED:'Operace už byla uzavřena.',UNIT_ARCHIVED:'Cílový tým už nebyl dostupný.',NO_RECIPIENTS:'Zpráva neměla žádné způsobilé příjemce.',AUDIENCE_TOO_LARGE:'Počet příjemců překročil limit.'},
  },
  en: {
    back: 'Back to EXCON', empty: 'There are no failed plans in this exercise.',
    limit: 'Shows up to the 100 newest failed plans.',
    reasons: {EVENT_CLOSED:'The exercise had already closed.',UNIT_ARCHIVED:'The selected team was no longer available.',NO_RECIPIENTS:'The message had no eligible recipients.',AUDIENCE_TOO_LARGE:'The number of recipients exceeded the limit.'},
  },
  de: {
    back: 'Zurück zu EXCON', empty: 'In dieser Übung gibt es keine fehlgeschlagenen Pläne.',
    limit: 'Es werden bis zu 100 der neuesten fehlgeschlagenen Pläne angezeigt.',
    reasons: {EVENT_CLOSED:'Die Übung war bereits abgeschlossen.',UNIT_ARCHIVED:'Das ausgewählte Team war nicht mehr verfügbar.',NO_RECIPIENTS:'Es gab keine berechtigten Empfänger.',AUDIENCE_TOO_LARGE:'Die Anzahl der Empfänger überschritt das Limit.'},
  },
  pl: {
    back: 'Wróć do EXCON', empty: 'W tym ćwiczeniu nie ma planów, które zakończyły się niepowodzeniem.',
    limit: 'Wyświetlanych jest do 100 najnowszych planów zakończonych niepowodzeniem.',
    reasons: {EVENT_CLOSED:'Ćwiczenie zostało już zakończone.',UNIT_ARCHIVED:'Wybrany zespół nie był już dostępny.',NO_RECIPIENTS:'Wiadomość nie miała uprawnionych odbiorców.',AUDIENCE_TOO_LARGE:'Liczba odbiorców przekroczyła limit.'},
  },
} as const;

export default function BroadcastFailuresPage() {
  const { eventId } = useParams<{eventId: string}>();
  const { loading, hasPermission, viewAs, currentUser } = useAuth();
  const { locale } = usePreferences();
  const copy = getBroadcastCopy(locale);
  const excon = getExconOpsCopy(locale);
  const local = labels[locale] ?? labels.en;
  return (
    <AppShell breadcrumbs={[{label:'EXCON',href:'/events/'+encodeURIComponent(eventId)+'/excon'}]}>
      <div className={styles.workspace}>
        <header className={styles.header}>
          <div className={styles.heading}>
            <h1>{excon.attentionLabels.failed}</h1>
            <p>{local.limit}</p>
          </div>
          <Link className={styles.btnSecondary} href={'/events/'+encodeURIComponent(eventId)+'/excon'}>{local.back}</Link>
        </header>
        {loading ? <p role="status">{copy.loading}</p>
          : viewAs || !hasPermission('scenario.manage',eventId) ? <p role="alert">{excon.deniedBody}</p>
          : <FailureList key={JSON.stringify([eventId,currentUser?.user.id])} eventId={eventId} />}
      </div>
    </AppShell>
  );
}

function FailureList({eventId}: {eventId:string}) {
  const { locale, formatTime } = usePreferences();
  const copy = getBroadcastCopy(locale);
  const excon = getExconOpsCopy(locale);
  const local = labels[locale] ?? labels.en;
  const [result,setResult] = useState<ExerciseBroadcastPlanResponse[] | 'denied' | 'unavailable' | null>(null);
  const [attempt,retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void apiClient.getExerciseBroadcastPlans(eventId,'FAILED',controller.signal).then(({ok,status,data}) => {
      if (controller.signal.aborted) return;
      if (status === 401 || status === 403 || status === 404) { setResult('denied'); return; }
      if (!ok || !Array.isArray(data) || data.some(plan => !plan || plan.eventId !== eventId ||
        plan.status !== 'FAILED' || typeof plan.id !== 'string' || typeof plan.title !== 'string' ||
        typeof plan.message !== 'string' || (plan.scheduledAt !== null && typeof plan.scheduledAt !== 'string'))) {
        setResult('unavailable');
        return;
      }
      setResult(data);
    }).catch(() => { if (!controller.signal.aborted) setResult('unavailable'); });
    return () => controller.abort();
  }, [eventId,attempt]);

  if (result === null) return <p role="status">{copy.loading}</p>;
  if (result === 'denied') return <p role="alert">{excon.deniedBody}</p>;
  return (
    <>
      <div>
        <button type="button" className={styles.btnSecondary} onClick={() => {setResult(null);retry(n=>n+1);}}>{copy.refresh}</button>
      </div>
      {result === 'unavailable' ? <p role="alert" className={styles.bannerError}>{copy.plansUnavailable}</p>
        : result.length === 0 ? <p role="status">{local.empty}</p>
        : <div className={styles.feedList}>{result.map(plan => {
          const reason = typeof plan.failureCode === 'string' && Object.hasOwn(local.reasons,plan.failureCode)
            ? local.reasons[plan.failureCode as keyof typeof local.reasons] : plan.failureCode;
          return (
            <article key={plan.id} className={styles.card} aria-label={plan.title}>
              <div className={styles.cardHead}>
                <strong className={styles.cardTitle}>{plan.title}</strong>
                {plan.scheduledAt && <time className={styles.cardTime} dateTime={plan.scheduledAt}>{formatTime(plan.scheduledAt)}</time>}
              </div>
              <p className={styles.cardBody}>{plan.message}</p>
              {typeof reason === 'string' && reason && <p className={styles.cardMeta}>{copy.issueLabel}: {reason}</p>}
            </article>
          );
        })}</div>}
    </>
  );
}
