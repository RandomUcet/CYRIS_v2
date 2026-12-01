'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { usePreferences } from '@/contexts/PreferencesContext';
import styles from './PrintSheet.module.css';

export interface PrintMetadataItem {
  label: string;
  value: ReactNode;
}

/** Authenticated records only; text stays React-escaped. No printable server URL bypass. */
export function PrintSheet({
  title,
  identifier,
  subtitle,
  institution,
  documentStatus,
  metadata,
  children,
}: {
  title: string;
  identifier: string;
  subtitle?: string;
  institution?: string | null;
  documentStatus?: string | null;
  metadata?: PrintMetadataItem[];
  children: ReactNode;
}) {
  const { locale, formatTime } = usePreferences();
  const tr = (csText: string, enText: string, deText: string, plText: string) =>
    locale === 'cs' ? csText : locale === 'de' ? deText : locale === 'pl' ? plText : enText;

  const [generatedIso, setGeneratedIso] = useState('');
  useEffect(() => {
    setGeneratedIso(new Date().toISOString());
  }, []);

  const visibleMetadata = (metadata ?? []).filter(
    (item) => item.value !== null && item.value !== undefined && item.value !== ''
  );

  return (
    <main className={'cyris-print-root ' + styles.sheet}>
      <div className={styles.toolbar}>
        <button type="button" onClick={() => window.print()}>
          {tr('Tisknout / uložit jako PDF', 'Print / Save as PDF', 'Drucken / Als PDF speichern', 'Drukuj / Zapisz jako PDF')}
        </button>
        <button type="button" onClick={() => window.close()}>
          {tr('Zavřít náhled', 'Close preview', 'Vorschau schließen', 'Zamknij podgląd')}
        </button>
      </div>

      <header className={styles.header}>
        <div className={styles.headerTopRow}>
          <p className={styles.simulation}>
            {institution ? `${institution} · ` : ''}CYRIS · CzechCybertron ·{' '}
            {tr('POUZE SIMULACE / EXERCISE ONLY', 'SIMULATION / EXERCISE ONLY', 'NUR SIMULATION / EXERCISE ONLY', 'TYLKO SYMULACJA / EXERCISE ONLY')}
          </p>
          {documentStatus ? <span className={styles.statusPill}>{documentStatus}</span> : null}
        </div>
        <h1>{title}</h1>
        <p className={styles.idLine}>
          <strong>{identifier}</strong>
          {subtitle ? ` · ${subtitle}` : ''}
        </p>
        <p className={styles.generated}>
          {tr('Vytištěno', 'Generated', 'Erstellt', 'Wygenerowano')}:{' '}
          {generatedIso ? formatTime(generatedIso) : '—'}
        </p>
        {visibleMetadata.length > 0 && (
          <dl className={styles.metaGrid}>
            {visibleMetadata.map((item) => (
              <div key={item.label} className={styles.metaItem}>
                <dt>{item.label}</dt>
                <dd>{item.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </header>

      {children}

      <footer className={styles.footer}>
        {tr(
          'CYRIS · pouze údaje simulovaného cvičení · obsah odpovídá oprávněním přihlášeného uživatele v okamžiku vygenerování',
          'CYRIS · simulated training records only · contents reflect the authenticated user permissions at generation time',
          'CYRIS · nur simulierte Übungsdaten · Inhalt entspricht den Berechtigungen zum Erstellungszeitpunkt',
          'CYRIS · wyłącznie dane symulacji · zakres odpowiada uprawnieniom zalogowanego użytkownika w chwili wygenerowania'
        )}
      </footer>
    </main>
  );
}

export function PrintSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.section}>
      <h2>{title}</h2>
      <div>{children}</div>
    </section>
  );
}

export function PrintField({ label, value }: { label: string; value: ReactNode }) {
  return (
    <dl className={styles.field}>
      <dt>{label}</dt>
      <dd>{value ?? '—'}</dd>
    </dl>
  );
}
