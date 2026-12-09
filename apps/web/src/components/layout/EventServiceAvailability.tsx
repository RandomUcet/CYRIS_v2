'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CirclePause, RefreshCw } from 'lucide-react';
import type { ServiceModule } from '@cyris/contracts';
import { serviceModuleLabel } from '@/lib/service-availability-labels';
import { AppShell } from './AppShell';
import { DefconPanel } from '@/components/command/DefconPanel';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { ServiceStatusProvider, useServiceStatus } from '@/hooks/useServiceStatus';
import { serviceModuleForPath } from '@/lib/service-module-route';
import { buildScopeKey } from '@/lib/runtime-polling';
import styles from './ServiceAvailability.module.css';

export function EventServiceAvailability({ eventId, children }: { eventId: string; children: ReactNode }) {
  const pathname = usePathname();
  const { currentUser, viewAs } = useAuth();
  const service = serviceModuleForPath(pathname);
  const scopeKey = buildScopeKey(currentUser?.user.id, viewAs?.id, eventId);

  return (
    <ServiceStatusProvider eventId={currentUser ? eventId : null} scopeKey={scopeKey}>
      <ModuleContent eventId={eventId} service={service}>
        {children}
      </ModuleContent>
    </ServiceStatusProvider>
  );
}

function ModuleContent({
  eventId,
  service,
  children,
}: {
  eventId: string;
  service: ServiceModule | null;
  children: ReactNode;
}) {
  const { data, refresh } = useServiceStatus();
  const { locale, t } = usePreferences();
  const { hasPermission, currentUser } = useAuth();
  if (!service || !currentUser) return <>{children}</>;

  const impact = data?.items.find((item) => item.service === service)?.impact;
  if (impact !== 'UNAVAILABLE') return <>{children}</>;

  const label = serviceModuleLabel(service, locale);

  return (
    <AppShell title={label} breadcrumbs={[{ label }]}>
      <div className={styles.fallback}>
        <section className={styles.message} aria-live="polite">
          <CirclePause size={25} aria-hidden />
          <div>
            <h2>{t('serviceStatus.unavailableTitle')}</h2>
            <p>
              {t('serviceStatus.unavailableHelp')}
            </p>
            <div className={styles.actions}>
              <button type="button" className="btn btn-secondary" onClick={refresh}>
                <RefreshCw size={14} />
                {t('state.retry')}
              </button>
              <Link href={`/events/${eventId}/service-status`}>{t('serviceStatus.title')}</Link>
              <Link href={`/events/${eventId}/support`}>{t('serviceStatus.contactSupport')}</Link>
            </div>
          </div>
        </section>
        {service === 'command' &&
          (hasPermission('command.read', eventId) || hasPermission('command.defcon.change', eventId)) && (
            <DefconPanel eventId={eventId} />
          )}
      </div>
    </AppShell>
  );
}
