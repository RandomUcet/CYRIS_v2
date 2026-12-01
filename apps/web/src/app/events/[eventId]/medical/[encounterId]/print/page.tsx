'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import type { MedicalEncounterDetail } from '@cyris/contracts';
import { apiClient } from '@/lib/api-client';
import { usePreferences } from '@/contexts/PreferencesContext';
import { PrintField, PrintSection, PrintSheet } from '@/components/print/PrintSheet';

export default function PrintableMedicalReport() {
  const p = useParams();
  const eventId = p.eventId as string;
  const id = p.encounterId as string;
  return <MedicalPrintRecord key={eventId + ':' + id} eventId={eventId} id={id} />;
}

function MedicalPrintRecord({ eventId, id }: { eventId: string; id: string }) {
  const { locale, formatTime, t } = usePreferences();
  const tr = (c: string, e: string, d: string, p: string) =>
    locale === 'cs' ? c : locale === 'de' ? d : locale === 'pl' ? p : e;

  const [record, setRecord] = useState<MedicalEncounterDetail | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void apiClient.getMedicalEncounter(eventId,id).then((res) => {
      if (!active) return;
      if (!res.ok || !res.data) {
        throw new Error(
          res.error ||
            tr(
              'Zdravotnický záznam není přístupný',
              'Medical record is unavailable',
              'Sanitätsakte ist nicht zugänglich',
              'Karta medyczna jest niedostępna'
            )
        );
      }
      setRecord(res.data);
    }).catch((err) => {
      if (active) {
        setError(
          err instanceof Error
            ? err.message
            : tr('Chyba načítání', 'Loading error', 'Ladefehler', 'Błąd wczytywania')
        );
      }
    });
    return () => {
      active = false;
    };
  }, [eventId, id]);

  if (error) {
    return (
      <p role="alert">
        {tr(
          'Nelze otevřít zdravotnický tiskový náhled:',
          'Unable to open medical print view:',
          'Druckansicht der Sanitätsakte konnte nicht geöffnet werden:',
          'Nie można otworzyć widoku wydruku karty medycznej:'
        )}{' '}
        {error}
      </p>
    );
  }
  if (!record) {
    return (
      <p>
        {tr('Načítám zdravotnickou zprávu…', 'Loading medical report…', 'Sanitätsbericht wird geladen…', 'Wczytywanie raportu medycznego…')}
      </p>
    );
  }

  const at = (date: string | null | undefined) => (date ? formatTime(date) : '—');
  const statusLabel = (status: string) => {
    const key = `status.${status.toLowerCase()}`;
    const translated = t(key);
    return translated === key ? status : translated;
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

  return (
    <PrintSheet
      title={tr('Zdravotnická zpráva', 'Medical Encounter Report', 'Sanitätsbericht', 'Raport medyczny')}
      identifier={record.medicalNumber}
      subtitle={record.personDisplayName || tr('Neidentifikovaná osoba', 'Unidentified patient', 'Unbekannte Person', 'Osoba niezidentyfikowana')}
      institution={record.assignedUnitName || tr('Záchranná a zdravotnická služba', 'Emergency Medical Service', 'Rettungs- und Sanitätsdienst', 'Służba ratownictwa medycznego')}
      documentStatus={statusLabel(record.status)}
      metadata={[
        { label: tr('Kategorie třídění', 'Triage category', 'Triage-Kategorie', 'Kategoria triażu'), value: triageLabel(record.triageCategory) },
        { label: tr('Založeno', 'Opened', 'Eröffnet', 'Otwarto'), value: at(record.openedAt) },
        { label: tr('Zasahující tým', 'Responding unit', 'Einsatzteam', 'Zespół medyczny'), value: record.assignedUnitName || '—' },
        { label: tr('Lokalita', 'Location', 'Einsatzort', 'Lokalizacja'), value: record.locationName || '—' },
      ]}
    >
      <PrintSection title={tr('Identifikace a klinické zhodnocení', 'Patient Identification & Clinical Assessment', 'Identifikation & klinische Beurteilung', 'Identyfikacja i ocena kliniczna')}>
        <PrintField label={tr('Osoba', 'Patient', 'Person', 'Pacjent')} value={record.personDisplayName || tr('Neidentifikovaná osoba', 'Unidentified patient', 'Unbekannte Person', 'Osoba niezidentyfikowana')} />
        <PrintField label={tr('Stav záznamu', 'Status', 'Status', 'Status')} value={statusLabel(record.status)} />
        <PrintField label={tr('Třídění (Triage)', 'Triage', 'Triage', 'Triaż')} value={triageLabel(record.triageCategory)} />
        <PrintField label={tr('Založeno', 'Opened at', 'Eröffnet am', 'Otwarto')} value={at(record.openedAt)} />
        <PrintField label={tr('Zasahující tým', 'Responding team', 'Einsatzteam', 'Zespół medyczny')} value={record.assignedUnitName || '—'} />
        <PrintField label={tr('Lokalita', 'Location', 'Einsatzort', 'Lokalizacja')} value={record.locationName || '—'} />
        <PrintField label={tr('Hlavní potíže', 'Chief complaint', 'Hauptbeschwerde', 'Główna dolegliwość')} value={record.chiefComplaint || '—'} />
        <PrintField label={tr('Mechanismus zranění', 'Mechanism of injury', 'Verletzungsmechanismus', 'Mechanizm urazu')} value={record.mechanismOfInjury || '—'} />
        <PrintField label={tr('Klinické zhodnocení', 'Clinical assessment', 'Klinische Beurteilung', 'Ocena kliniczna')} value={record.assessmentSummary || '—'} />
        <PrintField label={tr('Dispozice / předání', 'Disposition / handoff', 'Verbleib / Übergabe', 'Dyspozycja / przekazanie')} value={record.disposition || '—'} />
      </PrintSection>

      <PrintSection title={`${tr('Vitální funkce a pozorování', 'Vitals & Observations', 'Vitalwerte & Beobachtungen', 'Parametry życiowe i obserwacje')} (${record.observations.length})`}>
        {record.observations.length === 0 ? (
          <p>{tr('Nebyla zaznamenána žádná pozorování.', 'No observations recorded.', 'Keine Beobachtungen dokumentiert.', 'Nie zapisano żadnych obserwacji.')}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>{tr('Čas', 'Time', 'Zeit', 'Czas')}</th>
                <th>{tr('Parametr', 'Observation', 'Parameter', 'Parametr')}</th>
                <th>{tr('Hodnota', 'Value', 'Wert', 'Wartość')}</th>
                <th>{tr('Poznámka', 'Note', 'Hinweis', 'Uwagi')}</th>
              </tr>
            </thead>
            <tbody>
              {record.observations.map((o) => (
                <tr key={o.id}>
                  <td>{at(o.observedAt)}</td>
                  <td>{o.observationType}</td>
                  <td>{[o.value, o.unit].filter(Boolean).join(' ') || '—'}</td>
                  <td>{o.note || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </PrintSection>

      <PrintSection title={`${tr('Provedené zákroky', 'Interventions & Procedures', 'Durchgeführte Maßnahmen', 'Wykonane interwencje')} (${record.interventions.length})`}>
        {record.interventions.length === 0 ? (
          <p>{tr('Nebyly zaznamenány žádné zákroky.', 'No interventions recorded.', 'Keine Maßnahmen dokumentiert.', 'Nie zapisano żadnych interwencji.')}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>{tr('Čas', 'Time', 'Zeit', 'Czas')}</th>
                <th>{tr('Typ zákroku', 'Procedure', 'Maßnahme', 'Rodzaj')}</th>
                <th>{tr('Popis', 'Description', 'Beschreibung', 'Opis')}</th>
                <th>{tr('Výsledek', 'Outcome', 'Ergebnis', 'Wynik')}</th>
              </tr>
            </thead>
            <tbody>
              {record.interventions.map((o) => (
                <tr key={o.id}>
                  <td>{at(o.performedAt)}</td>
                  <td>{o.interventionType}</td>
                  <td>{o.description || '—'}</td>
                  <td>{o.outcome || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </PrintSection>

      <PrintSection title={`${tr('Připojené dokumenty', 'Attached Documents', 'Angehängte Dokumente', 'Załączone dokumenty')} (${record.documents.length})`}>
        {record.documents.length === 0 ? (
          <p>{tr('Žádné připojené dokumenty.', 'No attached documents.', 'Keine angehängten Dokumente.', 'Brak załączonych dokumentów.')}</p>
        ) : (
          record.documents.map((d) => (
            <PrintField
              key={d.id}
              label={d.documentType}
              value={[d.documentNumber, d.title].filter(Boolean).join(' · ')}
            />
          ))
        )}
      </PrintSection>

      <PrintSection title={`${tr('Chronologický průběh péče', 'Care Timeline', 'Versorgungsverlauf', 'Przebieg opieki')} (${record.timeline.length})`}>
        {record.timeline.length === 0 ? (
          <p>{tr('Zatím bez záznamů v časové ose.', 'No timeline entries recorded.', 'Keine Verlaufseinträge dokumentiert.', 'Brak wpisów w osi czasu.')}</p>
        ) : (
          record.timeline.map((e) => (
            <PrintField
              key={e.id}
              label={`${at(e.occurredAt)} · ${e.activityType}`}
              value={[e.title, e.summary].filter(Boolean).join('\n')}
            />
          ))
        )}
      </PrintSection>
    </PrintSheet>
  );
}
