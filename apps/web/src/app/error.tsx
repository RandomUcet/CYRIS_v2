'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { usePreferences } from '@/contexts/PreferencesContext';

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { locale } = usePreferences();
  const cs = locale === 'cs';

  useEffect(() => {
    console.error('CYRIS unhandled route error:', error);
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
          maxWidth: '460px',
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
            {cs ? 'Neočekávaná chyba rozhraní' : 'Unexpected workspace error'}
          </h1>
        </div>
        <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          {cs
            ? 'Aktuální zobrazení narazilo na chybu. Zkuste akci opakovat nebo se vraťte na úvodní stránku.'
            : 'The current view encountered an error. Retry the view or return to the workspace entry page.'}
        </p>
        {error.digest && (
          <div style={{ fontSize: '11px', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
            REF: {error.digest}
          </div>
        )}
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', paddingTop: '4px' }}>
          <button type="button" className="btn btn-primary" onClick={reset}>
            <RefreshCw size={14} aria-hidden="true" />
            {cs ? 'Zkusit znovu' : 'Retry'}
          </button>
          <Link href="/" className="btn btn-secondary">
            {cs ? 'Úvodní stránka' : 'Return home'}
          </Link>
        </div>
      </section>
    </main>
  );
}
