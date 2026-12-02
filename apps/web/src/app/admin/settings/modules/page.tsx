'use client';

import Link from 'next/link';
import { AppShell } from '@/components/layout/AppShell';
import { EmptyState, LoadingState } from '@/components/common/StateViews';
import { useAuth } from '@/contexts/AuthContext';
import { useEvent } from '@/contexts/EventContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import styles from '@/components/admin/ModuleAvailability.module.css';

export default function ModuleAvailabilityPage() {
  const { isPlatformAdmin, loading } = useAuth();
  const { events, currentEvent, selectEvent, loadingEvents } = useEvent();
  const { locale, t } = usePreferences();
  const cs = locale === 'cs';
  if (loading) return <AppShell><LoadingState /></AppShell>;
  if (!isPlatformAdmin) return <AppShell><EmptyState title={cs ? 'Stránka není dostupná' : 'Page unavailable'}
    description={cs ? 'Pokračujte ve svém pracovním prostoru.' : 'Continue in your workspace.'}
    action={<Link className="btn btn-secondary" href={currentEvent ? `/events/${currentEvent.id}/my-work` : '/events'}>{cs ? 'Otevřít pracovní prostor' : 'Open workspace'}</Link>} /></AppShell>;

  return <AppShell title={cs ? 'Dostupnost modulů' : 'Module availability'} breadcrumbs={[{ label: 'Administration', href: '/admin' }, { label: 'Module availability' }]}>
    <div className={styles.page}>
      <label className={styles.eventLabel}>{cs ? 'Událost' : 'Event'}
        <select value={currentEvent?.id ?? ''} onChange={e => selectEvent(e.target.value)} disabled={loadingEvents || !events.length}>
          <option value="" disabled>{cs ? 'Vyberte událost' : 'Select an event'}</option>
          {events.map(event => <option key={event.id} value={event.id}>{event.name}</option>)}
        </select>
      </label>
      {loadingEvents ? <LoadingState /> : currentEvent ? <section className={styles.panel}><h2>{currentEvent.name}</h2><p>{cs ? 'Dostupnost modulů a provozní pauzy jsou součástí řídicího centra této operace.' : 'Module availability and operational holds are managed in this operation’s control centre.'}</p><Link className="btn btn-primary" href={'/events/'+currentEvent.id+'/excon/availability'}>{t('control.availability')}</Link></section> :
        <EmptyState title={events.length ? (cs ? 'Vyberte událost' : 'Select an event') : (cs ? 'Žádné události' : 'No events')}
          description={events.length ? (cs ? 'Zobrazí se nastavení dostupnosti a historie změn pro vybranou událost.' : 'Choose an event to see its service availability settings and history.') : (cs ? 'Pro nastavení modulů nejprve vytvořte událost.' : 'Create an event to configure module availability.')}
          action={events.length ? undefined : <Link href="/admin/events" className="btn btn-secondary">{cs ? 'Správa událostí' : 'Manage events'}</Link>} />}
    </div>
  </AppShell>;
}
