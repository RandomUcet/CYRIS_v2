'use client';

import Link from 'next/link';
import { AppShell } from '@/components/layout/AppShell';
import { EmptyState, LoadingState } from '@/components/common/StateViews';
import { OperationalHoldsPanel } from '@/components/admin/OperationalHoldsPanel';
import { ModuleAvailabilityPanel } from '@/components/admin/ModuleAvailabilityPanel';
import { useAuth } from '@/contexts/AuthContext';
import { useEvent } from '@/contexts/EventContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import styles from '@/components/admin/ModuleAvailability.module.css';

export default function ModuleAvailabilityPage() {
  const { isPlatformAdmin, viewAs, hasPermission, loading, currentUser } = useAuth();
  const { events, currentEvent, loadingEvents } = useEvent();
  const { locale, t } = usePreferences();
  const cs = locale === 'cs';
  const de = locale === 'de';
  const pl = locale === 'pl';
  const tr = (cz: string, en: string, ge: string, po: string) => (cs ? cz : de ? ge : pl ? po : en);

  if (loading) return <AppShell><LoadingState /></AppShell>;
  if (!isPlatformAdmin || viewAs) {
    return (
      <AppShell>
        <EmptyState
          title={tr('Přístup omezen', 'Restricted access', 'Zugriff eingeschränkt', 'Dostęp ograniczony')}
          description={tr('Nastavení dostupnosti modulů je dostupné pouze správci platformy.', 'Module availability settings are available to platform administrators only.', 'Modulverfügbarkeit ist nur für Plattformadministratoren verfügbar.', 'Dostępność modułów jest dostępna tylko dla administratorów platformy.')}
          action={
            <Link className="btn btn-secondary" href={currentEvent ? `/events/${currentEvent.id}/my-work` : '/events'}>
              {tr('Otevřít pracovní prostor', 'Open workspace', 'Arbeitsbereich öffnen', 'Otwórz obszar roboczy')}
            </Link>
          }
        />
      </AppShell>
    );
  }

  const canManage = Boolean(currentEvent && hasPermission('scenario.manage', currentEvent.id));

  return (
    <AppShell
      title={t('control.availability')}
      breadcrumbs={[
        { label: t('nav.administration'), href: '/admin' },
        { label: tr('Systém a provoz', 'System & operations', 'System & Betrieb', 'System i działanie') },
        { label: t('control.availability') },
      ]}
    >
      <div className={styles.page} key={`${currentEvent?.id ?? 'none'}:${currentUser?.user.id ?? ''}`}>
        {loadingEvents ? (
          <LoadingState />
        ) : !currentEvent ? (
          <EmptyState
            title={events.length ? tr('Vyberte operaci v horní liště', 'Select an operation in the top bar', 'Operation oben auswählen', 'Wybierz operację na górnym pasku') : tr('Žádné operace', 'No operations', 'Keine Operationen', 'Brak operacji')}
            description={events.length ? tr('Zobrazí se přímé ovládání dostupnosti modulů a provozních pauz.', 'Direct module availability and operational hold controls will appear here.', 'Direkte Steuerung der Modulverfügbarkeit und Betriebspausen erscheint hier.', 'Tutaj pojawi się bezpośrednie sterowanie dostępnością modułów i przerwami.') : tr('Pro nastavení modulů nejprve vytvořte operaci.', 'Create an operation first.', 'Erstellen Sie zuerst eine Operation.', 'Najpierw utwórz operację.')}
            action={events.length ? undefined : <Link href="/admin/events" className="btn btn-secondary">{tr('Správa operací', 'Manage operations', 'Operationen verwalten', 'Zarządzaj operacjami')}</Link>}
          />
        ) : !canManage ? (
          <EmptyState
            title={tr('Omezené oprávnění', 'Limited permission', 'Eingeschränkte Berechtigung', 'Ograniczone uprawnienia')}
            description={tr('Pro správu dostupnosti této operace je vyžadováno oprávnění scenario.manage.', 'Permission scenario.manage is required for this operation.', 'Für diese Operation ist scenario.manage erforderlich.', 'Dla tej operacji wymagane jest uprawnienie scenario.manage.')}
          />
        ) : (
          <div className={styles.availabilityGrid}>
            <OperationalHoldsPanel eventId={currentEvent.id} />
            <div className={styles.availabilityColumn}>
              <ModuleAvailabilityPanel eventId={currentEvent.id} />
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
