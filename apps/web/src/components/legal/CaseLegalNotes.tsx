'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ExternalLink, FileText } from 'lucide-react';
import { OfficialLegalUrlSchema, type LegalResearchNote } from '@cyris/contracts';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { apiClient } from '@/lib/api-client';
import { legalCitationHref } from '@/lib/legal-citation-location';
import styles from './CaseLegalNotes.module.css';

const messages = {
  cs: {
    title: 'Připojené právní poznámky', asOf: 'Právní stav k', loading: 'Načítám poznámky…',
    empty: 'K tomuto případu nejsou připojené žádné právní poznámky.',
    denied: 'K právním poznámkám pro tento případ nemáte přístup.',
    error: 'Poznámky se nepodařilo načíst.', retry: 'Načíst znovu', effective: 'Účinné od',
    citation: 'Otevřít znění v e-Sbírce (nová karta)', internalCitation: 'Citované znění v CYRIS',
  },
  en: {
    title: 'Attached legal notes', asOf: 'Law as of', loading: 'Loading notes…',
    empty: 'No legal notes are attached to this case.',
    denied: 'You do not have access to legal notes for this case.',
    error: 'Unable to load the notes.', retry: 'Retry', effective: 'Effective from',
    citation: 'Open text in e-Sbírka (new tab)', internalCitation: 'Cited wording in CYRIS',
  },
  de: {
    title: 'Verknüpfte Rechtsnotizen', asOf: 'Rechtsstand am', loading: 'Notizen werden geladen…',
    empty: 'Mit diesem Fall sind keine Rechtsnotizen verknüpft.',
    denied: 'Sie haben keinen Zugriff auf die Rechtsnotizen dieses Falls.',
    error: 'Die Notizen konnten nicht geladen werden.', retry: 'Erneut laden', effective: 'Gültig ab',
    citation: 'Fassung in e-Sbírka öffnen (neuer Tab)', internalCitation: 'Zitierte Fassung in CYRIS',
  },
  pl: {
    title: 'Dołączone notatki prawne', asOf: 'Stan prawny na', loading: 'Ładowanie notatek…',
    empty: 'Do tej sprawy nie dołączono żadnych notatek prawnych.',
    denied: 'Nie masz dostępu do notatek prawnych tej sprawy.',
    error: 'Nie udało się wczytać notatek.', retry: 'Spróbuj ponownie', effective: 'Obowiązuje od',
    citation: 'Otwórz tekst w e-Sbírka (nowa karta)', internalCitation: 'Cytowane brzmienie w CYRIS',
  },
} as const;

type Props = {
  eventId: string;
  targetId: string;
  targetType: NonNullable<LegalResearchNote['targetType']>;
};
type Result = { notes: LegalResearchNote[] } | 'denied' | 'error' | null;

export function CaseLegalNotes(props: Props) {
  const { currentUser, viewAs } = useAuth();
  const scope = [props.eventId, props.targetType, props.targetId, currentUser?.user.id, viewAs?.id].join('/');
  return <ScopedNotes key={scope} {...props} />;
}

function ScopedNotes({ eventId, targetType, targetId }: Props) {
  const { locale } = usePreferences();
  const copy = locale === 'cs' || locale === 'de' || locale === 'pl' ? messages[locale] : messages.en;
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<Result>(null);
  const [revision, retry] = useState(0);
  const [requestedNote, setRequestedNote] = useState<string | null>(null);
  const completedJump = useRef(false);

  useEffect(() => {
    const requested = /^#(legal-note-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.exec(window.location.hash)?.[1];
    if (requested) {
      setRequestedNote(requested);
      setOpen(true);
    }
  }, []);

  useEffect(() => {
    if (!requestedNote || !result || typeof result !== 'object' || completedJump.current) return;
    completedJump.current = true;
    const target = document.getElementById(requestedNote);
    const summary = (target ?? document.getElementById('case-legal-notes'))?.firstElementChild;
    if (target instanceof HTMLDetailsElement) target.open = true;
    if (summary instanceof HTMLElement) {
      summary.scrollIntoView({ block: 'center' });
      summary.focus({ preventScroll: true });
    }
  }, [requestedNote, result]);


  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void apiClient.listLegalResearchNotes(eventId, { targetType, targetId }, controller.signal)
      .then(({ ok, status, data }) => {
        if (controller.signal.aborted) return;
        if (ok && Array.isArray(data)) {
          setResult({ notes: data.filter(note =>
            note.eventId === eventId && note.targetType === targetType && note.targetId === targetId
          ) });
        } else {
          setResult(status === 401 || status === 403 ? 'denied' : 'error');
        }
      }, () => {
        if (!controller.signal.aborted) setResult('error');
      });
    return () => controller.abort();
  }, [eventId, targetId, targetType, open, revision]);

  return (
    <details id="case-legal-notes" className={styles.panel} open={open} onToggle={(event) => {
      const next = event.currentTarget.open;
      setOpen(next);
      if (!next) setResult(null);
    }}>
      <summary className={styles.summary}>
        <FileText size={15} aria-hidden="true" /> {copy.title}
      </summary>
      {open && (
        <div className={styles.content}>
          {result === null ? <p role="status">{copy.loading}</p>
            : result === 'denied' ? <p role="status">{copy.denied}</p>
            : result === 'error' ? (
              <>
                <p role="alert">{copy.error}</p>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => {
                  setResult(null);
                  retry(previous => previous + 1);
                }}>{copy.retry}</button>
              </>
            ) : result.notes.length === 0 ? <p role="status">{copy.empty}</p>
            : result.notes.map(note => (
              <details key={note.id} id={`legal-note-${note.id}`} className={styles.note}>
                <summary>
                  <strong>{note.title}</strong>
                  <small>{note.authorName} · {copy.asOf} <time dateTime={note.asOf}>{note.asOf}</time></small>
                </summary>
                <p className={styles.body}>{note.body}</p>
                {note.citations.length > 0 && (
                  <ul className={styles.citations}>
                    {note.citations.map((citation, index) => {
                      const label = `${citation.provision} · ${citation.act} Sb.`;
                      const url = OfficialLegalUrlSchema.safeParse(citation.sourceUrl);
                      const internalHref = legalCitationHref(eventId, citation, note.asOf);
                      return (
                        <li key={citation.sourceId + '/' + index}>
                          {url.success ? (
                            <a href={url.data} target="_blank" rel="noopener noreferrer"
                              aria-label={`${label}: ${copy.citation}`}>
                              {label} <ExternalLink size={12} aria-hidden="true" />
                            </a>
                          ) : <span>{label}</span>}
                          {internalHref && <div>
                            <Link href={internalHref} prefetch={false} aria-label={`${label}: ${copy.internalCitation}`}>
                              {copy.internalCitation}
                            </Link>
                          </div>}
                          <small>{copy.effective} <time dateTime={citation.effectiveFrom}>{citation.effectiveFrom}</time></small>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </details>
            ))}
        </div>
      )}
    </details>
  );
}
