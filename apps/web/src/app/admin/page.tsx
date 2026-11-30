'use client';

import layout from '@/components/admin/AdminWorkspace.module.css';
import styles from './admin-overview.module.css';
import Link from 'next/link';
import { Activity, Calendar, ClipboardCheck, KeyRound, Users, Building2, ArrowRight, Database, RefreshCw } from 'lucide-react';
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
  const { events,selectedEvent,loadingEvents,refreshEvents } = useEvent();
  const { isPlatformAdmin, viewAs, hasPermission } = useAuth();

  const access={isPlatformAdmin,viewAs,hasPermission};
  const canList=canAccessAdminRoute('/admin/events',access);
  const links=adminLinks.filter(link=>canAccessAdminRoute(link.href,access));
  const ordered=[...events].sort((a,b)=>Number(b.id===selectedEvent?.id)-Number(a.id===selectedEvent?.id));
  const canOperate=(eventId:string)=>!viewAs&&hasPermission('scenario.manage',eventId);
  return (
    <AppShell breadcrumbs={[{ label: t('nav.administration') }, { label: t('nav.adminOverview') }]}>
      <div className={layout.workspace}>
        <header className={layout.header}>
          <div className={layout.heading}><h1>{t('nav.adminOverview')}</h1><p>{t('admin.overview.subtitle')}</p></div>
          <div className={layout.actions}><button className="btn btn-secondary" type="button" disabled={loadingEvents} onClick={()=>void refreshEvents()}><RefreshCw size={15}/>{t('action.refresh')}</button>{canList&&<Link className="btn btn-primary" href="/admin/events">{t('admin.dashboard.manageEvents')}</Link>}</div>
        </header>
        <div className={styles.workspaceGrid}>
          <section aria-labelledby="admin-operations">
            <div className={styles.sectionHeading}><h2 id="admin-operations">{t('admin.overview.eventsTitle')}</h2><span>{events.length}</span></div>
            {loadingEvents?<p role="status">{t('state.loading')}</p>:ordered.length===0?<p>{t('admin.dashboard.noContext')}</p>:<ul className={styles.eventList}>
              {ordered.map(event=><li key={event.id}>
                <div className={styles.eventHeading}><div><strong>{event.name}</strong>{event.id===selectedEvent?.id&&<small>{t('admin.dashboard.selected')}</small>}</div><StatusBadge status={event.status}/></div>
                <div className={styles.eventActions}>
                  {canOperate(event.id)&&<><Link className="btn btn-secondary" href={`/events/${event.id}/scenario-data`}><Database size={15}/>{t('admin.dashboard.dataPreparation')}</Link><Link className="btn btn-secondary" href={`/events/${event.id}/scenario/control`}>{t('nav.scenario')}</Link></>}
                  {canAccessAdminRoute(`/admin/events/${event.id}/data`,access)&&<Link className="btn btn-secondary" href={`/admin/events/${event.id}/data`}>{t('admin.dashboard.retention')}</Link>}
                  {canList&&<Link className="btn btn-ghost" href="/admin/events">{t('admin.dashboard.manageEvents')}<ArrowRight size={14}/></Link>}
                </div>
              </li>)}
            </ul>}
          </section>
          <section aria-labelledby="admin-tools">
            <h2 id="admin-tools">{t('admin.overview.administrationTitle')}</h2>
            <div className={styles.toolList}>{links.map(({href,icon:Icon,titleKey,descriptionKey})=><Link className={styles.toolRow} href={href} key={href}><Icon size={18}/><span><strong>{t(titleKey)}</strong><small>{t(descriptionKey)}</small></span><ArrowRight size={16}/></Link>)}
              {canAccessAdminRoute('/admin/health',access)&&<Link className={styles.toolRow} href="/admin/health"><Activity size={18}/><span><strong>{t('workspace.admin.health')}</strong><small>{t('workspace.admin.healthDescription')}</small></span><ArrowRight size={16}/></Link>}
            </div>
          </section>
        </div>
      </div>
    </AppShell>
  );
}
