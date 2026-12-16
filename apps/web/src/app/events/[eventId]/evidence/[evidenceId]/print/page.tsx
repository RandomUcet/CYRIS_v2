'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { EvidenceResponseSchema, type EvidenceResponse } from '@cyris/contracts';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { PrintField, PrintSection, PrintSheet } from '@/components/print/PrintSheet';

export default function EvidencePrintPage() {
  const { eventId, evidenceId } = useParams<{ eventId: string; evidenceId: string }>();
  const { currentUser, viewAs, loading, previewInvalid } = useAuth();
  const { locale } = usePreferences();
  if (loading) return <p role="status">{locale === 'cs' ? 'Načítám…' : locale === 'de' ? 'Wird geladen…' : locale === 'pl' ? 'Wczytywanie…' : 'Loading…'}</p>;
  if (!currentUser || previewInvalid) return <p role="alert">{locale === 'cs' ? 'Záznam není dostupný.' : locale === 'de' ? 'Datensatz nicht verfügbar.' : locale === 'pl' ? 'Rekord niedostępny.' : 'Record unavailable.'}</p>;
  const scope = JSON.stringify([eventId, evidenceId, currentUser.user.id, viewAs?.id,
    currentUser.memberships.find(m => m.eventId === eventId)?.permissions, currentUser.platformPermissions]);
  return <EvidenceReport key={scope} eventId={eventId} evidenceId={evidenceId} />;
}

function EvidenceReport({ eventId, evidenceId }: { eventId: string; evidenceId: string }) {
  const { locale, formatTime, t } = usePreferences();
  const tr = (c: string, e: string, d: string, p: string) =>
    locale === 'cs' ? c : locale === 'de' ? d : locale === 'pl' ? p : e;
  const [record, setRecord] = useState<EvidenceResponse | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setRecord(null);
    setError(false);
    void apiClient.getEvidenceItem(eventId, evidenceId).then(result => {
      if (!active) return;
      const parsed = EvidenceResponseSchema.safeParse(result.data);
      if (!result.ok || !parsed.success || parsed.data.id !== evidenceId || parsed.data.eventId !== eventId) {
        setError(true);
        return;
      }
      setRecord(parsed.data);
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [eventId, evidenceId, attempt]);

  if (error) return <div role="alert" style={{ padding: 16 }}>
    <p>{tr('Protokol nelze načíst.', 'Could not load the evidence report.', 'Beweismittelprotokoll konnte nicht geladen werden.', 'Nie udało się wczytać protokołu dowodu.')}</p>
    <button className="btn btn-secondary" type="button" onClick={() => { setError(false); setAttempt(n => n + 1); }}>{tr('Zkusit znovu', 'Retry', 'Erneut versuchen', 'Spróbuj ponownie')}</button>
    {' '}<Link href={`/events/${eventId}/evidence/${evidenceId}`}>{tr('Zpět k důkazu', 'Back to evidence', 'Zurück zum Beweismittel', 'Wróć do dowodu')}</Link>
  </div>;
  if (!record) return <p role="status">{tr('Načítám protokol…', 'Loading evidence report…', 'Protokoll wird geladen…', 'Wczytywanie protokołu…')}</p>;

  const unavailable = tr('Není dostupné', 'Unavailable', 'Nicht verfügbar', 'Niedostępne');
  const holder = (type: string, name?: string | null, storage?: string) =>
    name || (type === 'STORAGE' ? storage : null) || unavailable;
  const enumLabel = (prefix: string, value: string) => {
    const key = prefix + '.' + value.toLowerCase().replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
    const label = t(key);
    return label && label !== key ? label : value.replace(/_/g, ' ');
  };
  const history = [...(record.custodyHistory ?? [])].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const pending = record.pendingCustody;
  const checklist = record.collectionChecklist;
  const statusLabel = enumLabel('status', record.status);
  const time = (value?: string | null) => value ? formatTime(value) : '—';

  return <PrintSheet
    title={tr('Protokol důkazu', 'Evidence report', 'Beweismittelprotokoll', 'Protokół dowodu')}
    subtitle={record.title}
    identifier={record.evidenceNumber}
    institution="CYLAB"
    documentStatus={statusLabel}
    metadata={[
      { label: tr('Aktuální držitel', 'Current holder', 'Aktueller Verwahrer', 'Aktualny posiadacz'), value: holder(record.currentHolderType, record.currentHolderName, record.currentHolderId) },
      { label: tr('Registrace', 'Registered', 'Registriert', 'Zarejestrowano'), value: time(record.createdAt) },
      { label: tr('Aktualizováno', 'Updated', 'Aktualisiert', 'Zaktualizowano'), value: time(record.updatedAt) },
    ]}
  >
    <PrintSection title={tr('Údaje důkazu', 'Evidence details', 'Beweismitteldaten', 'Dane dowodu')}>
      <PrintField label={tr('Typ', 'Type', 'Typ', 'Typ')} value={enumLabel('evidence.type', record.evidenceType)} />
      <PrintField label={tr('Popis', 'Description', 'Beschreibung', 'Opis')} value={<span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{record.description || '—'}</span>} />
      <PrintField label={tr('Stav při evidenci', 'Recorded condition', 'Erfasster Zustand', 'Zapisany stan')} value={<span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{record.condition || '—'}</span>} />
      <PrintField label={tr('Čas zajištění', 'Secured at', 'Sicherstellungszeit', 'Czas zabezpieczenia')} value={time(record.securedAt)} />
    </PrintSection>
    <PrintSection title={t('evidence.collection.receipt')}>
      {checklist ? <>
        <p>{checklist.templateTitle ? `${checklist.templateTitle} · ` : ''}{checklist.version} · {time(checklist.recordedAt)} · {t('evidence.collection.immutable')}</p>
        {checklist.answers.map(answer => <PrintField key={answer.id}
          label={answer[locale] ?? answer.en}
          value={<span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
            {answer.state === 'DONE' ? t('lab.intake.done') : answer.state === 'NOT_DONE' ? t('lab.intake.notDone') : t('lab.intake.na')}
            {answer.note ? ' · ' + answer.note : ''}
          </span>} />)}
      </> : <p>{t('evidence.collection.missing')}</p>}
    </PrintSection>
    <PrintSection title={tr('Historie převzetí', 'Custody history', 'Verwahrungsverlauf', 'Historia przekazania') + ' (' + history.length + ')'}>
      {history.length ? history.map(entry => <PrintField key={entry.id} label={time(entry.occurredAt)}
        value={<div style={{ overflowWrap: 'anywhere' }}>
          <div>{holder(entry.fromHolderType, entry.fromHolderName, entry.fromHolderId)} → {holder(entry.toHolderType, entry.toHolderName, entry.toHolderId)}</div>
          {entry.reason && <div style={{ whiteSpace: 'pre-wrap' }}>{entry.reason}</div>}
          {entry.notes && <div style={{ whiteSpace: 'pre-wrap' }}>{entry.notes}</div>}
        </div>} />) : <p>{tr('Bez zaznamenaných předání.', 'No recorded transfers.', 'Keine erfassten Übergaben.', 'Brak zapisanych przekazań.')}</p>}
      {pending && <PrintField label={tr('Čeká na převzetí', 'Pending receipt', 'Annahme ausstehend', 'Oczekuje na odbiór')}
        value={holder(pending.toHolderType, pending.recipientName) + ' · ' + time(pending.dispatchedAt)} />}
      {pending && <p>{tr('Předání dosud nebylo potvrzeno. Aktuální držitel se nemění.', 'Receipt has not been confirmed. The current holder is unchanged.', 'Die Annahme ist noch nicht bestätigt. Der aktuelle Verwahrer bleibt unverändert.', 'Odbiór nie został potwierdzony. Aktualny posiadacz pozostaje bez zmian.')}</p>}
    </PrintSection>
  </PrintSheet>;
}
