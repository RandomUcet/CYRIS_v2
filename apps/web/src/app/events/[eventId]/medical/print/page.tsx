'use client';

import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import type { MedicalEncounterItem } from '@cyris/contracts';
import { apiClient } from '@/lib/api-client';
import { useEvent } from '@/contexts/EventContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { PrintSheet, PrintSection } from '@/components/print/PrintSheet';
import { filterMedicalRunSheet, parseMedicalRunSheetView } from '@/lib/medical-run-sheet';
import styles from './medical-run-sheet.module.css';

export default function PrintableMedicalRunSheet() {
  const { eventId } = useParams() as { eventId: string };
  const query = useSearchParams();
  const { currentEvent } = useEvent();
  const { locale, formatTime, t } = usePreferences();
  const tr = (c: string, e: string, d: string, p: string) =>
    locale === 'cs' ? c : locale === 'de' ? d : locale === 'pl' ? p : e;

  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{
    eventId: string;
    retry: number;
    items: MedicalEncounterItem[] | null;
    error?: 'denied' | 'unavailable';
  } | null>(null);
  const scoped = result?.eventId === eventId && result.retry === retry ? result : null;
  const items = scoped?.items;

  useEffect(() => {
    let active = true;
    const failure = (error: 'denied' | 'unavailable') => {
      if (active) setResult({ eventId, retry, items: null, error });
    };
    void apiClient.listMedicalEncounters(eventId).then((response) => {
      if (!active) return;
      const status = 'status' in response && typeof response.status === 'number' ? response.status : 0;
      if ([401, 403, 404].includes(status)) { failure('denied'); return; }
      if (!response.ok || !Array.isArray(response.data)) { failure('unavailable'); return; }
      setResult({ eventId, retry, items: response.data });
    }).catch(() => failure('unavailable'));
    return () => { active = false; };
  }, [eventId, retry]);

  if (scoped?.error) {
    return (
      <div>
        <p role="alert">
          {scoped.error === 'denied'
            ? tr('Zdravotnické záznamy nejsou přístupné.', 'Medical records are not accessible.', 'Sanitätsakten sind nicht zugänglich.', 'Karty medyczne są niedostępne.')
            : tr('Zdravotnický přehled se nepodařilo načíst.', 'Unable to load the medical run sheet.', 'Die Sanitätsübersicht konnte nicht geladen werden.', 'Nie udało się wczytać zestawienia medycznego.')}
        </p>
        {scoped.error === 'unavailable' && (
          <button type="button" className="btn btn-secondary" onClick={() => setRetry(value => value + 1)}>
            {tr('Zkusit znovu', 'Try again', 'Erneut versuchen', 'Spróbuj ponownie')}
          </button>
        )}
      </div>
    );
  }
  if (!items) {
    return (
      <p>
        {tr(
          'Načítám zdravotnický přehled…',
          'Loading medical run sheet…',
          'Sanitätsübersicht wird geladen…',
          'Wczytywanie zestawienia medycznego…'
        )}
      </p>
    );
  }

  // API already limits the rows to medical resources accessible to this user.
  // Never fetch administrative totals here: they may reveal other teams' patients.
  const view = parseMedicalRunSheetView(query.get('view'));
  const visible = filterMedicalRunSheet(items, {
    view,
    search: query.get('search') ?? '',
    triage: query.get('triage') ?? '',
  });

  const viewNames = {
    active: tr('Aktivní', 'Active', 'Aktiv', 'Aktywne'),
    triage: tr('Třídění (Triage)', 'Triage', 'Triage', 'Triaż'),
    transfers: tr('Předané', 'Transferred', 'Übergeben', 'Przekazane'),
    all: tr('Všechny', 'All', 'Alle', 'Wszystkie'),
  };

  const triageLabel = (cat: string) => {
    const map: Record<string, string> = {
      IMMEDIATE: tr('NEODKLADNÝ (Červená)', 'IMMEDIATE (Red)', 'SOFORT (Rot)', 'PILNY (Czerwony)'),
      DELAYED: tr('ODLOŽITELNÝ (Žlutá)', 'DELAYED (Yellow)', 'VERZÖGERT (Gelb)', 'ODROCZONY (Żółty)'),
      MINOR: tr('LEHKÝ (Zelená)', 'MINOR (Green)', 'LEICHT (Grün)', 'LEKKI (Zielony)'),
      EXPECTANT: tr('KRITICKÝ / OČEKÁVANÝ (Černá)', 'EXPECTANT (Black)', 'EXPEKTATIV (Schwarz)', 'KRYTYCZNY (Czarny)'),
      UNKNOWN: tr('NEURČENO', 'UNKNOWN', 'UNBEKANNT', 'NIEOKREŚLONY'),
    };
    return map[cat] ?? cat;
  };

  const statusLabel = (status: string) => {
    const key = `status.${status.toLowerCase().replace(/_([a-z])/g, (_, g: string) => g.toUpperCase())}`;
    const translated = t(key);
    return translated === key ? status.replace(/_/g, ' ') : translated;
  };

  const opName =
    currentEvent?.id === eventId
      ? currentEvent.name
      : tr('Zdravotnická služba', 'Medical Service', 'Sanitätsdienst', 'Służba medyczna');

  return (
    <PrintSheet
      title={tr('Zdravotnický přehled zásahů', 'Medical Run Sheet', 'Sanitäts-Einsatzübersicht', 'Zestawienie zdarzeń medycznych')}
      identifier={opName}
      institution={tr('Záchranná a zdravotnická služba', 'Emergency Medical Service', 'Rettungs- und Sanitätsdienst', 'Służba ratownictwa medycznego')}
      subtitle={`${tr('Filtr', 'Filter', 'Filter', 'Filtr')}: ${viewNames[view]} · ${tr('Zobrazeno', 'Shown', 'Angezeigt', 'Wyświetlono')}: ${visible.length} / ${items.length}`}
      metadata={[
        { label: tr('Pohled', 'View', 'Ansicht', 'Widok'), value: viewNames[view] },
        { label: tr('Zobrazené záznamy', 'Visible records', 'Angezeigte Einträge', 'Widoczne karty'), value: `${visible.length} / ${items.length}` },
      ]}
    >
      <PrintSection title={tr('Evidence dostupných zdravotnických záznamů', 'Accessible Medical Encounters', 'Zugängliche Sanitätsakten', 'Dostępne karty medyczne')}>
        {visible.length === 0 ? (
          <p>{tr('Pro zvolené filtry nejsou dostupné žádné záznamy.', 'No records match the selected filters.', 'Für die gewählten Filter liegen keine Einträge vor.', 'Brak kart spełniających wybrane filtry.')}</p>
        ) : (
          <table className={styles.table}>
            <thead>
              <tr>
                <th>{tr('Číslo', 'Number', 'Nummer', 'Numer')}</th>
                <th>{tr('Osoba', 'Patient', 'Person', 'Pacjent')}</th>
                <th>{tr('Třídění', 'Triage', 'Triage', 'Triaż')}</th>
                <th>{tr('Stav', 'Status', 'Status', 'Status')}</th>
                <th>{tr('Hlavní potíže', 'Chief complaint', 'Hauptbeschwerde', 'Główna dolegliwość')}</th>
                <th>{tr('Tým', 'Unit', 'Team', 'Zespół')}</th>
                <th>{tr('Založeno', 'Opened', 'Eröffnet', 'Otwarto')}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((item) => (
                <tr key={item.id}>
                  <td>{item.medicalNumber}</td>
                  <td>{item.personDisplayName || '—'}</td>
                  <td>{triageLabel(item.triageCategory)}</td>
                  <td>{statusLabel(item.status)}</td>
                  <td>{item.chiefComplaint || '—'}</td>
                  <td>{item.assignedUnitName || '—'}</td>
                  <td>{item.openedAt ? formatTime(item.openedAt) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </PrintSection>
      <p className={styles.note}>
        {tr(
          'Důvěrný dokument zdravotnické služby. Obsahuje pouze záznamy dostupné přihlášenému uživateli v okamžiku načtení.',
          'Confidential medical service document. Contains only records accessible to the signed-in user at load time.',
          'Vertrauliches Dokument des Sanitätsdienstes. Enthält ausschließlich Einträge, die für den angemeldeten Benutzer zugänglich sind.',
          'Poufny dokument służby medycznej. Zawiera wyłącznie karty dostępne dla zalogowanego użytkownika w momencie wczytania.'
        )}
      </p>
    </PrintSheet>
  );
}
