'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import type { ForensicAnalysisDetail } from '@cyris/contracts';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { apiClient } from '@/lib/api-client';
import { PrintField, PrintSection, PrintSheet } from '@/components/print/PrintSheet';

export default function PrintableForensicReport() {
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

  type ReportState = { kind: 'loading' | 'unavailable' | 'pending' | 'failed' } | { kind: 'ready'; data: ForensicAnalysisDetail };
  const [result, setResult] = useState<ReportState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void apiClient.getForensicAnalysis(eventId, id, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (!res.ok) {
        setResult({ kind: [401, 403, 404].includes(res.status ?? 0) ? 'unavailable' : 'failed' });
        return;
      }
      if (!res.data || res.data.id !== id || res.data.eventId !== eventId) {
        setResult({ kind: 'unavailable' });
        return;
      }
      setResult(res.data.reportAvailable === true && res.data.status === 'APPROVED' && res.data.approvedAt ? { kind: 'ready', data: res.data } : { kind: 'pending' });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ kind: 'failed' });
    });
    return () => controller.abort();
  }, [eventId, id, attempt]);

  if (result.kind === 'loading') {
    return <p role="status">{tr('Načítám forenzní zprávu…', 'Loading forensic report…', 'Forensikbericht wird geladen…', 'Wczytywanie raportu kryminalistycznego…')}</p>;
  }
  if (result.kind !== 'ready') {
    const message = result.kind === 'pending'
      ? tr('Protokol zatím nebyl schválen.', 'Report not approved yet.', 'Der Bericht wurde noch nicht freigegeben.', 'Raport nie został jeszcze zatwierdzony.')
      : result.kind === 'unavailable'
        ? tr('Forenzní protokol není dostupný.', 'The forensic report is unavailable.', 'Der Forensikbericht ist nicht verfügbar.', 'Raport kryminalistyczny jest niedostępny.')
        : tr('Forenzní protokol se nepodařilo načíst. Zkuste to znovu.', 'Unable to load the forensic report. Try again.', 'Der Forensikbericht konnte nicht geladen werden. Versuchen Sie es erneut.', 'Nie udało się wczytać raportu kryminalistycznego. Spróbuj ponownie.');
    return (
      <main style={{ padding: 24 }}>
        <p role={result.kind === 'pending' ? 'status' : 'alert'}>{message}</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 16 }}>
          {result.kind === 'failed' && <button type="button" className="btn btn-primary" onClick={() => { setResult({ kind: 'loading' }); setAttempt(n => n + 1); }}>
            {tr('Zkusit znovu', 'Try again', 'Erneut versuchen', 'Spróbuj ponownie')}
          </button>}
          <Link className="btn btn-secondary" href={`/events/${eventId}/forensics/${id}`}>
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
  const priorityLabel = (priority: string) => {
    const key = `priority.${priority.toLowerCase()}`;
    const translated = t(key);
    return translated === key ? priority : translated;
  };

  return (
    <PrintSheet
      title={tr('Forenzní znalecký protokol', 'Digital Forensics Report', 'Digitalforensik-Bericht', 'Raport kryminalistyki cyfrowej')}
      identifier={data.analysisNumber}
      subtitle={data.analysisType}
      institution={tr('Kybernetický forenzní tým', 'Digital Forensics Unit', 'Digitale Forensik', 'Zespół kryminalistyki cyfrowej')}
      documentStatus={statusLabel(data.status)}
      metadata={[
        { label: tr('Typ analýzy', 'Analysis type', 'Analyseart', 'Rodzaj analizy'), value: data.analysisType },
        { label: tr('Priorita', 'Priority', 'Priorität', 'Priorytet'), value: priorityLabel(data.priority) },
        { label: tr('Požadováno', 'Requested at', 'Angefordert am', 'Zlecono'), value: at(data.requestedAt) },
        { label: tr('Schváleno', 'Approved at', 'Freigegeben am', 'Zatwierdzono'), value: at(data.approvedAt) },
      ]}
    >
      <PrintSection title={tr('Přehled a závěr zkoumání', 'Overview & Conclusion', 'Überblick & Fazit', 'Przegląd i wnioski')}>
        <PrintField label={tr('Stav', 'Status', 'Status', 'Status')} value={statusLabel(data.status)} />
        <PrintField label={tr('Typ analýzy', 'Analysis type', 'Analyseart', 'Rodzaj analizy')} value={data.analysisType} />
        <PrintField label={tr('Priorita', 'Priority', 'Priorität', 'Priorytet')} value={priorityLabel(data.priority)} />
        <PrintField label={tr('Požadováno', 'Requested', 'Angefordert', 'Zlecono')} value={at(data.requestedAt)} />
        <PrintField label={tr('Schváleno', 'Approved', 'Freigegeben', 'Zatwierdzono')} value={at(data.approvedAt)} />
        <PrintField label={tr('Účel zkoumání', 'Purpose', 'Zweck', 'Cel badania')} value={data.purpose || '—'} />
        <PrintField label={tr('Metodika', 'Methodology', 'Methodik', 'Metodologia')} value={data.methodology || '—'} />
        <PrintField label={tr('Zjištění', 'Findings', 'Befunde', 'Ustalenia')} value={data.findings || '—'} />
        <PrintField label={tr('Závěr', 'Conclusion', 'Schlussfolgerung', 'Wnioski')} value={data.conclusion || '—'} />
      </PrintSection>

      <PrintSection title={`${tr('Jednotlivá forenzní zjištění', 'Forensic Findings', 'Einzelbefunde', 'Szczegółowe ustalenia')} (${data.findingsList.length})`}>
        {data.findingsList.length === 0 ? (
          <p>{tr('Nebyla evidována žádná dílčí zjištění.', 'No individual findings recorded.', 'Keine Einzelbefunde dokumentiert.', 'Brak zapisanych ustaleń szczegółowych.')}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>{tr('Název', 'Title', 'Titel', 'Tytuł')}</th>
                <th>{tr('Typ', 'Type', 'Typ', 'Typ')}</th>
                <th>{tr('Spolehlivost', 'Confidence', 'Verlässlichkeit', 'Pewność')}</th>
                <th>{tr('Popis', 'Description', 'Beschreibung', 'Opis')}</th>
              </tr>
            </thead>
            <tbody>
              {data.findingsList.map((x) => (
                <tr key={x.id}>
                  <td>{x.title}</td>
                  <td>{x.findingType}</td>
                  <td>{x.confidence}</td>
                  <td>{x.description || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </PrintSection>

      <PrintSection title={`${tr('Forenzní akvizice a kontrolní součty', 'Forensic Acquisitions & Hashes', 'Forensische Sicherungen & Prüfsummen', 'Zabezpieczenia i sumy kontrolne')} (${data.acquisitions.length})`}>
        {data.acquisitions.length === 0 ? (
          <p>{tr('Nebyly zaznamenány žádné forenzní kopie.', 'No forensic acquisitions recorded.', 'Keine Sicherungen dokumentiert.', 'Brak zarejestrowanych kopii binarnych.')}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>{tr('Typ / čas', 'Type / Time', 'Art / Zeit', 'Typ / Czas')}</th>
                <th>{tr('Nástroj', 'Tool', 'Werkzeug', 'Narzędzie')}</th>
                <th>{tr('Hash zdroje', 'Source hash', 'Quell-Hash', 'Hash źródła')}</th>
                <th>{tr('Hash kopie', 'Image hash', 'Abbild-Hash', 'Hash kopii')}</th>
                <th>{tr('Poznámky', 'Notes', 'Hinweise', 'Uwagi')}</th>
              </tr>
            </thead>
            <tbody>
              {data.acquisitions.map((x) => (
                <tr key={x.id}>
                  <td>{`${x.acquisitionType}\n${at(x.startedAt)}`}</td>
                  <td>{x.toolName || '—'}</td>
                  <td>{x.sourceHash || '—'}</td>
                  <td>{x.imageHash || '—'}</td>
                  <td>{x.notes || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </PrintSection>

      <PrintSection title={`${tr('Související důkazy', 'Linked Evidence', 'Verknüpfte Beweismittel', 'Powiązane dowody')} (${data.evidenceLinks.length})`}>
        {data.evidenceLinks.length === 0 ? (
          <p>{tr('Žádné připojené důkazy.', 'No linked evidence.', 'Keine verknüpften Beweismittel.', 'Brak powiązanych dowodów.')}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>{tr('Identifikátor', 'Evidence ID', 'Kennung', 'Identyfikator')}</th>
                <th>{tr('Popis', 'Description', 'Beschreibung', 'Opis')}</th>
                <th>{tr('Stav', 'Status', 'Status', 'Status')}</th>
              </tr>
            </thead>
            <tbody>
              {data.evidenceLinks.map((x) => (
                <tr key={x.id}>
                  <td>{x.evidenceNumber}</td>
                  <td>{x.title || x.description}</td>
                  <td>{statusLabel(x.status)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </PrintSection>

      <PrintSection title={`${tr('Zkoumaná technika', 'Examined Devices', 'Untersuchte Geräte', 'Badane urządzenia')} (${data.deviceLinks.length})`}>
        {data.deviceLinks.length === 0 ? (
          <p>{tr('Žádná připojená zařízení.', 'No linked devices.', 'Keine verknüpften Geräte.', 'Brak powiązanych urządzeń.')}</p>
        ) : (
          data.deviceLinks.map((x) => (
            <PrintField key={x.id} label={x.name} value={x.deviceType} />
          ))
        )}
      </PrintSection>

      {data.intakeChecklistSnapshot && (
        <PrintSection
          title={`${tr('Vstupní kontrolní seznam', 'Forensic Intake Checklist', 'Forensische Aufnahmeliste', 'Lista przyjęcia kryminalistycznego')} (${data.intakeChecklistSnapshot.templateTitle} · ${data.intakeChecklistSnapshot.version})`}
        >
          <PrintField
            label={tr('Zapsáno', 'Recorded at', 'Erfasst am', 'Zapisano')}
            value={at(data.intakeChecklistSnapshot.recordedAt)}
          />
          <table>
            <thead>
              <tr>
                <th>{tr('Kontrolní krok', 'Checklist step', 'Prüfschritt', 'Krok kontrolny')}</th>
                <th>{tr('Stav', 'Status', 'Status', 'Stan')}</th>
                <th>{tr('Poznámka', 'Note', 'Hinweis', 'Uwaga')}</th>
              </tr>
            </thead>
            <tbody>
              {data.intakeChecklistSnapshot.answers.map((ans) => (
                <tr key={ans.id}>
                  <td>{(ans as Record<string, string | undefined>)[locale] ?? ans.en ?? ans.cs}</td>
                  <td>
                    {ans.state === 'DONE'
                      ? t('lab.intake.done')
                      : ans.state === 'NOT_APPLICABLE'
                        ? t('lab.intake.na')
                        : t('lab.intake.notDone')}
                  </td>
                  <td>{ans.note || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </PrintSection>
      )}
    </PrintSheet>
  );
}
