'use client';

import React from 'react';
import type { MedicalTriageCategory } from '@cyris/contracts';
import { usePreferences } from '@/contexts/PreferencesContext';

const BADGE_BASE_STYLE: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  padding: '2px 7px',
  borderRadius: 'var(--radius-sm)',
  fontSize: '11px',
  fontWeight: 600,
  fontFamily: 'var(--font-mono)',
  letterSpacing: '0.03em',
  lineHeight: 1.35,
};

export function TriageBadge({ category }: { category?: MedicalTriageCategory | string | null }) {
  const { locale } = usePreferences();
  const tr = (c: string, e: string, d: string, p: string) =>
    locale === 'cs' ? c : locale === 'de' ? d : locale === 'pl' ? p : e;

  if (!category) {
    return (
      <span
        style={{
          ...BADGE_BASE_STYLE,
          background: 'var(--bg-elevated)',
          color: 'var(--text-secondary)',
          border: '1px solid var(--border-default)',
        }}
      >
        {tr('NEURČENO', 'UNKNOWN', 'UNBEKANNT', 'NIEZNANY')}
      </span>
    );
  }

  switch (category) {
    case 'IMMEDIATE':
      return (
        <span
          style={{
            ...BADGE_BASE_STYLE,
            background: 'var(--status-danger-bg)',
            color: 'var(--status-danger)',
            border: '1px solid var(--status-danger)',
          }}
        >
          {tr('OKAMŽITÝ (ČERVENÁ)', 'IMMEDIATE (RED)', 'SOFORT (ROT)', 'NATYCHMIASTOWY (CZERWONY)')}
        </span>
      );
    case 'DELAYED':
      return (
        <span
          style={{
            ...BADGE_BASE_STYLE,
            background: 'var(--status-warning-bg)',
            color: 'var(--status-warning)',
            border: '1px solid var(--status-warning)',
          }}
        >
          {tr('ODLOŽITELNÝ (ŽLUTÁ)', 'DELAYED (YELLOW)', 'VERZÖGERT (GELB)', 'OPÓŹNIONY (ŻÓŁTY)')}
        </span>
      );
    case 'MINOR':
      return (
        <span
          style={{
            ...BADGE_BASE_STYLE,
            background: 'var(--status-success-bg)',
            color: 'var(--status-success)',
            border: '1px solid var(--status-success)',
          }}
        >
          {tr('LEHKÝ (ZELENÁ)', 'MINOR (GREEN)', 'LEICHT (GRÜN)', 'LEKKI (ZIELONY)')}
        </span>
      );
    case 'EXPECTANT':
      return (
        <span
          style={{
            ...BADGE_BASE_STYLE,
            background: 'var(--bg-elevated)',
            color: 'var(--text-primary)',
            border: '1px solid var(--border-strong)',
          }}
        >
          {tr('PALIATIVNÍ (ČERNÁ)', 'EXPECTANT (BLACK)', 'ABWARTEND (SCHWARZ)', 'OCZEKUJĄCY (CZARNY)')}
        </span>
      );
    default:
      return (
        <span
          style={{
            ...BADGE_BASE_STYLE,
            background: 'var(--bg-elevated)',
            color: 'var(--text-secondary)',
            border: '1px solid var(--border-default)',
          }}
        >
          {category}
        </span>
      );
  }
}
