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
import { canAccessAdminRoute } from '@/lib/admin-route-guard';

export default function AdminLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname() || '/admin';
  const { currentUser, loading, isPlatformAdmin, viewAs, previewInvalid, hasPermission } = useAuth();
  const { selectedEventId } = useEvent();
  const { locale } = usePreferences();
  const cs = locale === 'cs';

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
    return (
      <AppShell
        title={cs ? 'Administrace' : 'Administration'}
        breadcrumbs={[{ label: cs ? 'Administrace' : 'Administration' }]}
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
            <h2 style={{ margin: 0, fontSize: '14px', fontWeight: 600 }}>
              {viewAs
                ? cs
                  ? 'Administrace není v režimu náhledu dostupná'
                  : 'Administration is unavailable in participant preview'
                : cs
                  ? 'Přístup do administrace není povolen'
                  : 'Administration access required'}
            </h2>
          </div>
          <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            {viewAs
              ? cs
                ? 'Ukončete náhled účastníka v horní liště pro návrat do administrace.'
                : 'Exit participant preview in the top banner to return to administration.'
              : cs
                ? 'Váš účet nemá potřebná oprávnění pro tuto část administrace.'
                : 'Your account does not hold the required permissions for this administration section.'}
          </p>
          <div style={{ paddingTop: '4px' }}>
            <Link href={returnHref} className="btn btn-secondary">
              {selectedEventId
                ? cs
                  ? 'Zpět do pracovního prostoru'
                  : 'Back to exercise workspace'
                : cs
                  ? 'Úvodní stránka'
                  : 'Return home'}
            </Link>
          </div>
        </section>
      </AppShell>
    );
  }

  return <>{children}</>;
}
