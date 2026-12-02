'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import type { LabAnalysisDetail } from '@cyris/contracts';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { apiClient } from '@/lib/api-client';
import { PrintField, PrintSection, PrintSheet } from '@/components/print/PrintSheet';

export default function PrintableLabReport() {
  const { eventId, analysisId: id } = useParams<{ eventId: string; analysisId: string }>();
  const { currentUser, viewAs, loading } = useAuth();
  const { locale } = usePreferences();
  const tr = (c: string, e: string, d: string, p: string) =>
    locale === 'cs' ? c : locale === 'de' ? d : locale === 'pl' ? p : e;

  if (loading) return <p>{tr('Načítám…', 'Loading…', 'Wird geladen…', 'Wczytywanie…')}</p>;
  return (
    <Report
      key={JSON.stringify([
        eventId,
        id,
        currentUser?.user.id,
        viewAs?.id,
        currentUser?.memberships.find((m) => m.eventId === eventId)?.permissions,
      ])}
      eventId={eventId}
      id={id}
    />
  );
}

function Report({ eventId, id }: { eventId: string; id: string }) {
  const { locale, formatTime, t } = usePreferences();
  const tr = (c: string, e: string, d: string, p: string) =>
    locale === 'cs' ? c : locale === 'de' ? d : locale === 'pl' ? p : e;

  const [data, setData] = useState<LabAnalysisDetail | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void apiClient.getLabAnalysis(eventId, id).then((res) => {
      if (!active) return;
      if (!res.ok || !res.data) {
        throw new Error(res.error || tr('Přístup odepřen', 'Access denied', 'Zugriff verweigert', 'Brak dostępu'));
      }
      if (!res.data.reportAvailable) {
        throw new Error(
          tr(
            'Protokol zatím nebyl schválen',
            'Report not approved yet',
            'Protokoll wurde noch nicht freigegeben',
            'Raport nie został jeszcze zatwierdzony'
          )
        );
      }
      setData(res.data);
    }).catch((e) => {
      if (active) setError(e instanceof Error ? e.message : tr('Chyba načítání', 'Error', 'Fehler', 'Błąd'));
    });
    return () => {
      active = false;
    };
  }, [eventId, id]);

  if (error) return <p role="alert">{error}</p>;
  if (!data) {
    return (
      <p>
        {tr('Načítám laboratorní zprávu…', 'Loading laboratory report…', 'Laborbericht wird geladen…', 'Wczytywanie raportu laboratoryjnego…')}
      </p>
    );
  }

  const at = (value: string | null | undefined) => (value ? formatTime(value) : '—');
  const statusLabel = (status: string) => {
    const key = `status.${status.toLowerCase().replace(/_([a-z])/g, (_, g: string) => g.toUpperCase())}`;
    const translated = t(key);
    return translated === key ? status.replace(/_/g, ' ') : translated;
  };

  return (
    <PrintSheet
      title={tr('Laboratorní protokol', 'Laboratory Analysis Report', 'Laboranalysebericht', 'Raport laboratoryjny')}
      identifier={data.analysisNumber}
      subtitle={data.analysisType}
      institution={data.unitName || tr('Laboratorní pracoviště', 'Laboratory Unit', 'Laboreinheit', 'Jednostka laboratoryjna')}
      documentStatus={statusLabel(data.status)}
      metadata={[
        { label: tr('Zadávající žadatel', 'Requester', 'Antragsteller', 'Zleceniodawca'), value: data.requesterName || '—' },
        { label: tr('Zpracovatel / analytik', 'Analyst', 'Analytiker', 'Analityk'), value: data.analystName || '—' },
        { label: tr('Požadováno', 'Requested at', 'Angefordert am', 'Zlecono'), value: at(data.requestedAt) },
        { label: tr('Schváleno', 'Approved at', 'Freigegeben am', 'Zatwierdzono'), value: at(data.approvedAt) },
      ]}
    >
      <PrintSection title={tr('Identifikace a závěry analýzy', 'Identification & Analysis Findings', 'Identifikation & Analyseergebnisse', 'Identyfikacja i wyniki analizy')}>
        <PrintField label={tr('Stav protokolu', 'Status', 'Status', 'Status')} value={statusLabel(data.status)} />
        <PrintField label={tr('Typ analýzy', 'Analysis type', 'Analyseart', 'Rodzaj analizy')} value={data.analysisType} />
        <PrintField label={tr('Požadováno', 'Requested', 'Angefordert', 'Zlecono')} value={at(data.requestedAt)} />
        <PrintField label={tr('Žadatel', 'Requester', 'Antragsteller', 'Zleceniodawca')} value={data.requesterName || '—'} />
        <PrintField label={tr('Schváleno', 'Approved', 'Freigegeben', 'Zatwierdzono')} value={at(data.approvedAt)} />
        <PrintField label={tr('Zpracovatel', 'Analyst', 'Analytiker', 'Analityk')} value={data.analystName || '—'} />
        <PrintField label={tr('Laboratoř / jednotka', 'Laboratory unit', 'Laboreinheit', 'Jednostka')} value={data.unitName || '—'} />
        <PrintField label={tr('Účel rozboru', 'Purpose', 'Zweck', 'Cel badania')} value={data.purpose || '—'} />
        <PrintField label={tr('Použitá metoda', 'Method', 'Methode', 'Zastosowana metoda')} value={data.method || '—'} />
        <PrintField label={tr('Zjištění', 'Findings', 'Befunde', 'Ustalenia')} value={data.findings || '—'} />
        <PrintField label={tr('Závěr', 'Conclusion', 'Schlussfolgerung', 'Wnioski')} value={data.conclusion || '—'} />
      </PrintSection>

      <PrintSection title={`${tr('Analyzované důkazy a vzorky', 'Examined Evidence & Samples', 'Untersuchte Beweismittel & Proben', 'Badane dowody i próbki')} (${data.evidenceItems.length})`}>
        {data.evidenceItems.length === 0 ? (
          <p>{tr('K rozboru nejsou připojeny žádné vzorky.', 'No samples linked to this analysis.', 'Keine Proben verknüpft.', 'Brak powiązanych próbek.')}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>{tr('Identifikátor', 'Evidence ID', 'Kennung', 'Identyfikator')}</th>
                <th>{tr('Název vzorku / důkazu', 'Sample / Evidence Title', 'Bezeichnung', 'Nazwa próbki / dowodu')}</th>
                <th>{tr('Stav', 'Status', 'Status', 'Status')}</th>
              </tr>
            </thead>
            <tbody>
              {data.evidenceItems.map((x) => (
                <tr key={x.id}>
                  <td>{x.evidenceNumber}</td>
                  <td>{x.title}</td>
                  <td>{statusLabel(x.status)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </PrintSection>
    </PrintSheet>
  );
}
