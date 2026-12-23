'use client';

import { AppShell } from '@/components/layout/AppShell';
import { ErrorState, LoadingState } from '@/components/common/StateViews';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { LegalCorpusPanel } from '../ai/LegalCorpusPanel';

export default function AdminLegalCorpusPage() {
  const { isPlatformAdmin, loading: authLoading } = useAuth();
  const { locale, t } = usePreferences();
  const title =
    locale === 'cs' ? 'Česká legislativa'
    : locale === 'de' ? 'Rechtskorpus'
    : locale === 'pl' ? 'Korpus prawny'
    : 'Legal Corpus';
  const opsLabel =
    locale === 'cs' ? 'Systém a provoz'
    : locale === 'de' ? 'System & Betrieb'
    : locale === 'pl' ? 'System i działanie'
    : 'System & operations';

  if (authLoading) return <AppShell><LoadingState /></AppShell>;
  if (!isPlatformAdmin) {
    return (
      <AppShell>
        <ErrorState title={t('ai.settings.denied')} message={t('ai.settings.denied')} />
      </AppShell>
    );
  }

  return (
    <AppShell
      title={title}
      breadcrumbs={[
        { label: t('nav.administration'), href: '/admin' },
        { label: opsLabel },
        { label: title },
      ]}
    >
      <div style={{ padding: '14px 22px', maxWidth: '1180px' }}>
        <LegalCorpusPanel />
      </div>
    </AppShell>
  );
}
