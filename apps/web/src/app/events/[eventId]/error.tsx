'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { usePreferences } from '@/contexts/PreferencesContext';

const ERROR_COPY: Record<
  string,
  { title: string; body: string; retry: string; myWork: string; home: string }
> = {
  cs: {
    title: 'Chyba pracovního prostoru',
    body: 'Tuto sekci se nepodařilo vykreslit. Zkuste ji načíst znovu nebo se vraťte do pracovního prostoru.',
    retry: 'Zkusit znovu',
    myWork: 'Moje práce',
    home: 'Úvodní stránka',
  },
  en: {
    title: 'Workspace error',
    body: 'This section failed to render. Retry loading or return to your workspace.',
    retry: 'Retry',
    myWork: 'My work',
    home: 'Home',
  },
  de: {
    title: 'Fehler im Arbeitsbereich',
    body: 'Dieser Bereich konnte nicht geladen werden. Bitte erneut versuchen oder zum Arbeitsbereich zurückkehren.',
    retry: 'Erneut versuchen',
    myWork: 'Meine Aufgaben',
    home: 'Startseite',
  },
  pl: {
    title: 'Błąd obszaru roboczego',
    body: 'Nie udało się wyświetlić tej sekcji. Spróbuj odświeżyć lub wróć do obszaru roboczego.',
    retry: 'Spróbuj ponownie',
    myWork: 'Moja praca',
    home: 'Strona główna',
  },
};

export default function EventError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const params = useParams();
  const eventId = typeof params?.eventId === 'string' ? params.eventId : '';
  const { locale } = usePreferences();
  const copy = ERROR_COPY[locale] ?? ERROR_COPY.en!;

  useEffect(() => {
    console.error('CYRIS event route error:', error);
  }, [error]);

  return (
    <main
      role="alert"
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
        background: 'var(--bg-canvas)',
        color: 'var(--text-primary)',
      }}
    >
      <section
        style={{
          width: '100%',
          maxWidth: '480px',
          background: 'var(--bg-panel)',
          border: '1px solid var(--border-default)',
          borderTop: '2px solid var(--status-danger)',
          borderRadius: 'var(--radius-sm)',
          padding: '20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--status-danger)' }}>
          <AlertCircle size={18} aria-hidden="true" />
          <h1 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: 'var(--text-primary)' }}>
            {copy.title}
          </h1>
        </div>
        <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          {copy.body}
        </p>
        {error.digest && (
          <div style={{ fontSize: '11px', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
            REF: {error.digest}
          </div>
        )}
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', paddingTop: '4px' }}>
          <button type="button" className="btn btn-primary" onClick={reset}>
            <RefreshCw size={14} aria-hidden="true" />
            {copy.retry}
          </button>
          {eventId && (
            <Link href={`/events/${eventId}/my-work`} className="btn btn-secondary">
              {copy.myWork}
            </Link>
          )}
          <Link href="/" className="btn btn-secondary">
            {copy.home}
          </Link>
        </div>
      </section>
    </main>
  );
}
