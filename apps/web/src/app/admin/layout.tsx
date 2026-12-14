'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ShieldAlert } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { LoadingState } from '@/components/common/StateViews';
import { useAuth } from '@/contexts/AuthContext';
import { useEvent } from '@/contexts/EventContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { canAccessAdminRoute, getAdminDenialCopy } from '@/lib/admin-route-guard';

const ADMIN_LAYOUT_LABELS = {
  cs: { title: 'Administrace', backToEvent: 'Zpět do pracovního prostoru', home: 'Úvodní stránka' },
  en: { title: 'Administration', backToEvent: 'Back to exercise workspace', home: 'Return home' },
  de: { title: 'Verwaltung', backToEvent: 'Zurück zum Arbeitsbereich', home: 'Zur Startseite' },
  pl: { title: 'Administracja', backToEvent: 'Powrót do obszaru roboczego', home: 'Strona główna' },
} as const;

export default function AdminLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname() || '/admin';
  const { currentUser, loading, isPlatformAdmin, viewAs, previewInvalid, hasPermission } = useAuth();
  const { selectedEventId } = useEvent();
  const { locale } = usePreferences();
  const labels = ADMIN_LAYOUT_LABELS[locale] ?? ADMIN_LAYOUT_LABELS.en;

  if (loading || !currentUser) {
    return (
      <AppShell>
        <LoadingState />
      </AppShell>
    );
  }

  const allowed = !previewInvalid && canAccessAdminRoute(pathname, { isPlatformAdmin, viewAs, hasPermission });
  if (!allowed) {
    const returnHref = selectedEventId ? `/events/${selectedEventId}/my-work` : '/';
    const denial = getAdminDenialCopy(pathname, { viewAs, locale });
    return (
      <AppShell
        title={labels.title}
        breadcrumbs={[{ label: labels.title }]}
      >
        <section
          role="alert"
          style={{
            maxWidth: '520px',
            margin: '32px auto',
            padding: '20px',
            background: 'var(--bg-panel)',
            border: '1px solid var(--border-default)',
            borderLeft: '3px solid var(--status-warning)',
            borderRadius: 'var(--radius-sm)',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-primary)' }}>
            <ShieldAlert size={18} aria-hidden="true" style={{ color: 'var(--status-warning)' }} />
            <h2 style={{ margin: 0, fontSize: '14px', fontWeight: 600 }}>{denial.title}</h2>
          </div>
          <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            {denial.detail}
          </p>
          <div style={{ paddingTop: '4px' }}>
            <Link href={returnHref} className="btn btn-secondary">
              {selectedEventId ? labels.backToEvent : labels.home}
            </Link>
          </div>
        </section>
      </AppShell>
    );
  }

  return <>{children}</>;
}
