'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Activity, AlertTriangle, CircleCheck, RefreshCw } from 'lucide-react';
import { serviceModuleLabels } from '@cyris/contracts';
import { AppShell } from '@/components/layout/AppShell';
import { LoadingState, ErrorState } from '@/components/common/StateViews';
import { usePreferences } from '@/contexts/PreferencesContext';
import { useServiceStatus } from '@/hooks/useServiceStatus';
import styles from './ServiceStatus.module.css';

const SERVICE_COPY: Record<
  string,
  {
    breadcrumbSection: string;
    breadcrumbPage: string;
    loadError: string;
    denied: string;
    lastKnown: string;
    staleHint: string;
    restrictedTitle: string;
    allAvailableTitle: string;
    updatedLabel: string;
    readOnlyDesc: string;
    unavailableDesc: string;
    myWork: string;
    contactSupport: string;
  }
> = {
  cs: {
    breadcrumbSection: 'Podpora',
    breadcrumbPage: 'Stav služeb',
    loadError: 'Aktuální stav služeb se nepodařilo načíst.',
    denied: 'Stav služeb pro tuto operaci nemáte oprávnění zobrazit.',
    lastKnown: 'Poslední známý stav (neověřeno)',
    staleHint: 'Zobrazená data nemusí být aktuální — poslední pokus o obnovení selhal.',
    restrictedTitle: 'Služby s omezenou dostupností',
    allAvailableTitle: 'Všechny vaše služby jsou dostupné',
    updatedLabel: 'Aktualizováno',
    readOnlyDesc: 'Záznamy můžete prohlížet. Ukládání změn je dočasně nedostupné.',
    unavailableDesc: 'Služba je dočasně nedostupná. Zkuste ji otevřít později.',
    myWork: 'Moje práce',
    contactSupport: 'Kontaktovat podporu',
  },
  en: {
    breadcrumbSection: 'Support',
    breadcrumbPage: 'Service status',
    loadError: 'The current service status could not be loaded.',
    denied: 'You do not have access to service status for this operation.',
    lastKnown: 'Last known status (unverified)',
    staleHint: 'Displayed status may be stale because the latest refresh failed.',
    restrictedTitle: 'Services with limited availability',
    allAvailableTitle: 'All your services are available',
    updatedLabel: 'Updated',
    readOnlyDesc: 'You can view records. Saving changes is temporarily unavailable.',
    unavailableDesc: 'This service is temporarily unavailable. Try opening it again later.',
    myWork: 'My work',
    contactSupport: 'Contact support',
  },
  de: {
    breadcrumbSection: 'Support',
    breadcrumbPage: 'Dienststatus',
    loadError: 'Der aktuelle Dienststatus konnte nicht geladen werden.',
    denied: 'Sie haben keinen Zugriff auf den Dienststatus für diesen Einsatz.',
    lastKnown: 'Zuletzt bekannter Status (nicht bestätigt)',
    staleHint: 'Die angezeigten Daten sind möglicherweise veraltet, da die letzte Aktualisierung fehlgeschlagen ist.',
    restrictedTitle: 'Eingeschränkt verfügbare Dienste',
    allAvailableTitle: 'Alle Ihre Dienste sind verfügbar',
    updatedLabel: 'Aktualisiert',
    readOnlyDesc: 'Einträge können angesehen werden. Änderungen sind vorübergehend nicht möglich.',
    unavailableDesc: 'Der Dienst ist vorübergehend nicht verfügbar. Bitte versuchen Sie es später erneut.',
    myWork: 'Meine Aufgaben',
    contactSupport: 'Support kontaktieren',
  },
  pl: {
    breadcrumbSection: 'Wsparcie',
    breadcrumbPage: 'Status usług',
    loadError: 'Nie udało się pobrać aktualnego statusu usług.',
    denied: 'Nie masz dostępu do statusu usług dla tej operacji.',
    lastKnown: 'Ostatni znany stan (niezweryfikowany)',
    staleHint: 'Wyświetlane dane mogą być nieaktualne — ostatnie odświeżenie nie powiodło się.',
    restrictedTitle: 'Usługi z ograniczoną dostępnością',
    allAvailableTitle: 'Wszystkie Twoje usługi są dostępne',
    updatedLabel: 'Zaktualizowano',
    readOnlyDesc: 'Możesz przeglądać rekordy. Zapisywanie zmian jest tymczasowo niedostępne.',
    unavailableDesc: 'Usługa jest tymczasowo niedostępna. Spróbuj otworzyć ją ponownie później.',
    myWork: 'Moja praca',
    contactSupport: 'Kontakt ze wsparciem',
  },
};

export default function ServiceStatusPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const { locale, t, formatTime } = usePreferences();
  const { data, error, denied, refresh } = useServiceStatus();
  const cs = locale === 'cs';
  const copy = SERVICE_COPY[locale] ?? SERVICE_COPY.en!;

  return (
    <AppShell
      title={t('serviceStatus.title')}
      breadcrumbs={[{ label: copy.breadcrumbSection }, { label: copy.breadcrumbPage }]}
      actions={
        <button type="button" className="btn btn-secondary" onClick={refresh}>
          <RefreshCw size={15} />
          {t('action.refresh')}
        </button>
      }
    >
      <div className={styles.page}>
        {error && <ErrorState message={denied ? copy.denied : copy.loadError} onRetry={denied ? undefined : refresh} />}
        {!data && !error && <LoadingState />}
        {data && (
          <section className={styles.panel} aria-live="polite">
            <header className={styles.heading}>
              {error ? (
                <AlertTriangle size={21} aria-hidden />
              ) : data.items.length ? (
                <Activity size={21} aria-hidden />
              ) : (
                <CircleCheck size={21} aria-hidden />
              )}
              <div>
                <h2>
                  {error
                    ? copy.lastKnown
                    : data.items.length
                    ? copy.restrictedTitle
                    : copy.allAvailableTitle}
                </h2>
                <small>
                  {copy.updatedLabel} <time dateTime={data.generatedAt}>{formatTime(data.generatedAt)}</time>
                  {error ? ` · ${copy.staleHint}` : ''}
                </small>
              </div>
            </header>
            {data.items.map((item) => (
              <article key={item.service} className={styles.row}>
                <div>
                  <strong>{serviceModuleLabels[item.service][cs ? 'cs' : 'en']}</strong>
                  <p>{item.impact === 'READ_ONLY' ? copy.readOnlyDesc : copy.unavailableDesc}</p>
                </div>
                <span className="service-pill restricted">
                  {t('serviceStatus.impact.' + item.impact.toLowerCase())}
                </span>
              </article>
            ))}
          </section>
        )}
        <div className={styles.links}>
          <Link href={`/events/${eventId}/my-work`}>{copy.myWork}</Link>
          <Link href={`/events/${eventId}/support`}>{copy.contactSupport}</Link>
        </div>
      </div>
    </AppShell>
  );
}
