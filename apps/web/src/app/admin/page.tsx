'use client';

import layout from '@/components/admin/AdminWorkspace.module.css';
import Link from 'next/link';
import { Activity, Calendar, ClipboardCheck, KeyRound, Users, Building2 } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { usePreferences } from '@/contexts/PreferencesContext';
import { useAuth } from '@/contexts/AuthContext';
import { useEvent } from '@/contexts/EventContext';
import { canAccessAdminRoute } from '@/lib/admin-route-guard';
import { StatusBadge } from '@/components/common/Badges';

const adminLinks = [
  { href: '/admin/events', icon: Calendar, titleKey: 'nav.events', descriptionKey: 'admin.overview.events' },
  { href: '/admin/units', icon: Building2, titleKey: 'nav.units', descriptionKey: 'admin.overview.units' },
  { href: '/admin/users', icon: Users, titleKey: 'nav.users', descriptionKey: 'admin.overview.users' },
  { href: '/admin/roles', icon: KeyRound, titleKey: 'nav.roles', descriptionKey: 'admin.overview.roles' },
  { href: '/admin/settings/modules', icon: Activity, titleKey: 'nav.modules', descriptionKey: 'admin.overview.modules' },
  { href: '/admin/settings/identity', icon: KeyRound, titleKey: 'nav.identity', descriptionKey: 'workspace.admin.identity' },
  { href: '/admin/settings/integrations', icon: Activity, titleKey: 'nav.integrations', descriptionKey: 'workspace.admin.integrations' },
  { href: '/admin/audit', icon: ClipboardCheck, titleKey: 'nav.audit', descriptionKey: 'admin.overview.audit' },
];

export default function AdminOverviewPage() {
  const { t } = usePreferences();
  const { events } = useEvent();
  const { isPlatformAdmin, viewAs, hasPermission } = useAuth();

  return (
    <AppShell breadcrumbs={[{ label: t('nav.administration') }, { label: t('nav.adminOverview') }]}>
      <div className={layout.workspace}>
        <header className={layout.header}>
          <div className={layout.heading}><h1>{t('nav.adminOverview')}</h1><p>{t('admin.overview.subtitle')}</p></div>
        </header>
        <section className={layout.section}>
          <h2>{t('admin.overview.eventsTitle')}</h2>
          <div className="admin-overview-events">
            {events.length === 0 ? (
              <p className="admin-overview-muted">{t('empty.events')}</p>
            ) : (
              events.map((event) => (
                <Link className="admin-overview-event-row" href="/admin/events" key={event.id}>
                  <span>
                    <strong>{event.name}</strong>
                    <small>{event.slug}</small>
                  </span>
                  <StatusBadge status={event.status} />
                </Link>
              ))
            )}
          </div>
        </section>
        <section className={layout.section}>
          <h2>{t('admin.overview.administrationTitle')}</h2>
        <div className="admin-overview-list">
          {adminLinks.filter(link => canAccessAdminRoute(link.href, { isPlatformAdmin, viewAs, hasPermission })).map(({ href, icon: Icon, titleKey, descriptionKey }) => (
            <Link className="admin-overview-row" href={href} key={href}>
              <span className="admin-overview-row-icon"><Icon size={18} /></span>
              <span>
                <strong>{t(titleKey)}</strong>
                <small>{t(descriptionKey)}</small>
              </span>
            </Link>
          ))}
          {canAccessAdminRoute('/admin/health', { isPlatformAdmin, viewAs, hasPermission }) && <Link className="admin-overview-row" href="/admin/health">
            <span className="admin-overview-row-icon"><Activity size={18}/></span>
            <span><strong>{t('workspace.admin.health')}</strong>
              <small>{t('workspace.admin.healthDescription')}</small></span>
          </Link>}
        </div>
        </section>
      </div>
    </AppShell>
  );
}
