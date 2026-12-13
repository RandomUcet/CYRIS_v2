import type { AfterActionReviewResponse } from '@cyris/contracts';
import { usePreferences } from '@/contexts/PreferencesContext';
import styles from './review.module.css';

const metricCopy = {
  en: {
    operational: 'Operational task completion', completed: 'Completed / eligible', cancelled: 'Cancelled separately',
    taskBasis: 'Eligible tasks are readable non-cancelled task records in this operation.',
    evaluator: 'Evaluator scoring coverage', scored: 'Scored / recorded observations',
    scoreBasis: 'Scored observations contain a score entered by an evaluator.',
    taskEmpty: 'No eligible tasks to calculate completion.', scoreEmpty: 'No observations to calculate scoring coverage.',
    share: 'Share',
    team: 'Team', recordedColumn: 'Recorded', scoredColumn: 'Scored', unassigned: 'Without a team',
  },
  cs: {
    operational: 'Plnění operačních úkolů', completed: 'Dokončeno / zahrnuto', cancelled: 'Zrušeno mimo součet',
    taskBasis: 'Zahrnuty jsou dostupné nezrušené úkoly z této operace.',
    evaluator: 'Pokrytí bodovým hodnocením', scored: 'Bodovaná / zaznamenaná pozorování',
    scoreBasis: 'Bodované pozorování obsahuje body zadané hodnotitelem.',
    taskEmpty: 'Nejsou žádné úkoly, z nichž lze vypočítat podíl dokončení.', scoreEmpty: 'Zatím není z čeho vypočítat podíl bodovaných pozorování.',
    share: 'Podíl',
    team: 'Tým', recordedColumn: 'Zaznamenáno', scoredColumn: 'Bodováno', unassigned: 'Bez týmu',
  },
  de: {
    operational: 'Abschluss operativer Aufgaben', completed: 'Abgeschlossen / berücksichtigt', cancelled: 'Separat erfasste Stornierungen',
    taskBasis: 'Berücksichtigt werden sichtbare, nicht stornierte Aufgaben dieses Einsatzes.',
    evaluator: 'Abdeckung durch Bewertung', scored: 'Bewertete / erfasste Beobachtungen',
    scoreBasis: 'Bei einer bewerteten Beobachtung wurden Punkte durch eine bewertende Person eingetragen.',
    taskEmpty: 'Keine geeigneten Aufgaben zur Berechnung der Abschlussquote.', scoreEmpty: 'Keine Beobachtungen zur Berechnung der Bewertungsquote.',
    share: 'Anteil',
    team: 'Team', recordedColumn: 'Erfasst', scoredColumn: 'Bewertet', unassigned: 'Ohne Team',
  },
  pl: {
    operational: 'Realizacja zadań operacyjnych', completed: 'Ukończone / uwzględnione', cancelled: 'Anulowane osobno',
    taskBasis: 'Uwzględniono dostępne i nieanulowane zadania w tej operacji.',
    evaluator: 'Pokrycie ocenami punktowymi', scored: 'Ocenione / zapisane obserwacje',
    scoreBasis: 'Oceniona obserwacja zawiera punkty wpisane przez oceniającego.',
    taskEmpty: 'Brak zadań do obliczenia wskaźnika ukończenia.', scoreEmpty: 'Brak obserwacji do obliczenia wskaźnika ocen.',
    share: 'Udział',
    team: 'Zespół', recordedColumn: 'Zapisane', scoredColumn: 'Ocenione', unassigned: 'Bez zespołu',
  },
};

export function ReviewMetrics({ review }: { review: AfterActionReviewResponse }) {
  const { locale } = usePreferences();
  const copy = metricCopy[locale];
  const number = new Intl.NumberFormat(locale);
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 });
  const { taskCompletion, scoresRecorded } = review;
  const unassignedCount = review.observationsCount - review.unitSummaries.reduce((total, unit) => total + unit.observationsCount, 0);
  const unassignedScored = (scoresRecorded ?? 0) - review.unitSummaries.reduce((total, unit) => total + unit.scoresRecorded, 0);

  if (!taskCompletion && scoresRecorded === undefined) return null;
  return <div className={styles.metricsLayout}>
    {taskCompletion && <section className={styles.metric} aria-label={copy.operational}>
      <h3>{copy.operational}</h3>
      <dl className={styles.metricValues}>
        <div>
          <dt>{copy.completed}</dt>
          <dd>
            {number.format(taskCompletion.completed)} / {number.format(taskCompletion.eligible)}

          </dd>
        </div>
        <div>
          <dt>{copy.cancelled}</dt>
          <dd>{number.format(taskCompletion.cancelled)}</dd>
        </div>
      </dl>
      <MetricShare value={taskCompletion.completed} total={taskCompletion.eligible} label={copy.share} format={percent} empty={copy.taskEmpty}/>
      <p>{copy.taskBasis}</p>
    </section>}
    {scoresRecorded !== undefined && <section className={styles.metric} aria-label={copy.evaluator}>
      <h3>{copy.evaluator}</h3>
      <dl className={styles.metricValues}>
        <div>
          <dt>{copy.scored}</dt>
          <dd>{number.format(scoresRecorded)} / {number.format(review.observationsCount)}</dd>
        </div>
      </dl>
      <MetricShare value={scoresRecorded} total={review.observationsCount} label={copy.share} format={percent} empty={copy.scoreEmpty}/>
      <p>{copy.scoreBasis}</p>
      {review.observationsCount > 0 && <table>
        <thead>
          <tr><th scope="col">{copy.team}</th><th scope="col">{copy.recordedColumn}</th><th scope="col">{copy.scoredColumn}</th></tr>
        </thead>
        <tbody>
          {review.unitSummaries.map((unit) => <tr key={unit.unitId}>
            <th scope="row">{unit.unitName}</th>
            <td>{number.format(unit.observationsCount)}</td>
            <td>{number.format(unit.scoresRecorded)}</td>
          </tr>)}
          {unassignedCount > 0 && <tr>
            <th scope="row">{copy.unassigned}</th>
            <td>{number.format(unassignedCount)}</td>
            <td>{number.format(unassignedScored)}</td>
          </tr>}
        </tbody>
      </table>}
    </section>}
  </div>;
}

function MetricShare({value,total,label,format,empty}:{
  value:number; total:number; label:string; format:Intl.NumberFormat; empty:string;
}) {
  if (total === 0) return <p className={styles.metricEmpty}>{empty}</p>;
  if (value > total) return null;
  return <div className={styles.metricShare}>
    <span>{label}: <strong>{format.format(value/total)}</strong></span>
    <div className={styles.metricTrack} aria-hidden="true">
      <div className={styles.metricFill} style={{width: `${100*value/total}%`}} />
    </div>
  </div>;
}
