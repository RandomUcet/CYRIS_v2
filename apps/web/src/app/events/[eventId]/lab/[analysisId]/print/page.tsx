'use client';

import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';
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
  const revisionParam = useSearchParams().get('revision') || undefined;
  const tr = (c: string, e: string, d: string, p: string) =>
    locale === 'cs' ? c : locale === 'de' ? d : locale === 'pl' ? p : e;

  type ReportState = { kind: 'loading' | 'unavailable' | 'pending' | 'failed' | 'revoked' } | { kind: 'ready'; data: LabAnalysisDetail };
  const [result, setResult] = useState<ReportState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void apiClient.getLabAnalysis(eventId, id, controller.signal, revisionParam).then((res) => {
      if (controller.signal.aborted) return;
      if (!res.ok) {
        setResult({ kind: [401, 403, 404].includes(res.status ?? 0) ? 'unavailable' : 'failed' });
        return;
      }
      if (!res.data || res.data.id !== id || res.data.eventId !== eventId) {
        setResult({ kind: 'unavailable' });
        return;
      }
      if (res.data.selectedRevision?.status === 'REVOKED') {
        setResult({ kind: 'revoked' });
        return;
      }
      setResult(res.data.reportAvailable || res.data.selectedRevision ? { kind: 'ready', data: res.data } : { kind: 'pending' });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ kind: 'failed' });
    });
    return () => controller.abort();
  }, [eventId, id, revisionParam, attempt]);

  if (result.kind === 'loading') {
    return <p role="status">{tr('Načítám laboratorní zprávu…', 'Loading laboratory report…', 'Laborbericht wird geladen…', 'Wczytywanie raportu laboratoryjnego…')}</p>;
  }
  if (result.kind !== 'ready') {
    const message = result.kind === 'pending'
      ? tr('Protokol zatím nebyl schválen.', 'Report not approved yet.', 'Der Bericht wurde noch nicht freigegeben.', 'Raport nie został jeszcze zatwierdzony.')
      : result.kind === 'revoked'
        ? tr('Schválení této revize bylo odvoláno; protokol nelze tisknout jako platný výstup.', 'Approval for this revision was revoked; it cannot be printed as an active report.', 'Die Freigabe dieser Revision wurde widerrufen.', 'Zatwierdzenie tej rewizji zostało cofnięte.')
        : result.kind === 'unavailable'
          ? tr('Laboratorní protokol není dostupný.', 'The laboratory report is unavailable.', 'Der Laborbericht ist nicht verfügbar.', 'Raport laboratoryjny jest niedostępny.')
          : tr('Laboratorní protokol se nepodařilo načíst. Zkuste to znovu.', 'Unable to load the laboratory report. Try again.', 'Der Laborbericht konnte nicht geladen werden. Versuchen Sie es erneut.', 'Nie udało się wczytać raportu laboratoryjnego. Spróbuj ponownie.');
    return (
      <main style={{ padding: 24 }}>
        <p role={result.kind === 'pending' ? 'status' : 'alert'}>{message}</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 16 }}>
          {result.kind === 'failed' && <button type="button" className="btn btn-primary" onClick={() => { setResult({ kind: 'loading' }); setAttempt(n => n + 1); }}>
            {tr('Zkusit znovu', 'Try again', 'Erneut versuchen', 'Spróbuj ponownie')}
          </button>}
          <Link className="btn btn-secondary" href={`/events/${eventId}/lab/${id}`}>
            {tr('Zpět na žádanku', 'Back to request', 'Zurück zum Auftrag', 'Wróć do wniosku')}
          </Link>
        </div>
      </main>
    );
  }
  const { data } = result;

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
        { label: tr('Schváleno', 'Approved at', 'Freigegeben am', 'Zatwierdzono'), value: at(data.selectedRevision?.approvedAt ?? data.approvedAt) },
        ...(data.selectedRevision ? [{ label: tr('Revize', 'Revision', 'Revision', 'Rewizja'), value: `v${data.selectedRevision.revisionNumber} (${data.selectedRevision.status})` }] : []),
        ...(data.receiptState ? [{ label: tr('Převzetí', 'Receipt', 'Übernahme', 'Odbiór'), value: data.receiptState === 'ACKNOWLEDGED' ? `${tr('Převzato', 'Acknowledged', 'Übernommen', 'Odebrano')} · ${data.currentRevision?.receipt?.acknowledgedByName ?? '—'}` : data.receiptState === 'LEGACY_UNTRACKED' ? tr('Převzetí neevidováno', 'Not recorded', 'Nicht erfasst', 'Niezaewidencjonowano') : tr('Čeká na převzetí', 'Awaiting receipt', 'Wartet auf Übernahme', 'Oczekuje na odbiór') }] : []),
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
