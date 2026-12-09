'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/contexts/AuthContext';
import { apiClient } from '@/lib/api-client';
import { useEvent } from '@/contexts/EventContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { PrintField, PrintSection, PrintSheet } from '@/components/print/PrintSheet';
import { ParticipantBriefingsListResponseSchema, type ParticipantBriefing, type ParticipantBriefingsListResponse } from '@cyris/contracts';

export default function PrintableBriefings() {
  const { eventId } = useParams<{ eventId: string }>();
  const { currentUser, viewAs, loading } = useAuth();
  const membership = currentUser?.memberships.find((m) => m.eventId === eventId);
  const scope = JSON.stringify([eventId, currentUser?.user.id, viewAs?.id, membership?.status, membership?.permissions]);

  return <BriefingPreview key={scope} eventId={eventId} authLoading={loading} />;
}

type PrintState =
  | { kind: 'loading' | 'unavailable' | 'failed' }
  | { kind: 'ready'; data: ParticipantBriefingsListResponse };

function BriefingPreview({ eventId, authLoading }: { eventId: string; authLoading: boolean }) {
  const { currentEvent } = useEvent();
  const { locale, formatTime } = usePreferences();
  const tr = (c: string, e: string, d: string, p: string) =>
    locale === 'cs' ? c : locale === 'de' ? d : locale === 'pl' ? p : e;
  const [result, setResult] = useState<PrintState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (authLoading) return;
    const controller = new AbortController();
    void apiClient.getParticipantBriefings(eventId, controller.signal).then((response) => {
      if (controller.signal.aborted) return;
      if (!response.ok) {
        const status = response.status;
        const retryable = status === undefined || status === 408 || status === 429 || status >= 500;
        setResult({ kind: retryable ? 'failed' : 'unavailable' });
        return;
      }
      const parsed = ParticipantBriefingsListResponseSchema.safeParse(response.data);
      if (!parsed.success || [...parsed.data.newBriefings, ...parsed.data.earlierBriefings].some((item) => item.eventId !== eventId)) {
        setResult({ kind: 'unavailable' });
        return;
      }
      setResult({ kind: 'ready', data: parsed.data });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ kind: 'failed' });
    });
    return () => controller.abort();
  }, [eventId, authLoading, attempt]);

  if (authLoading || result.kind === 'loading') {
    return <p role="status">{tr('Načítám briefingy…', 'Loading briefings…', 'Briefings werden geladen…', 'Wczytywanie odpraw…')}</p>;
  }
  if (result.kind !== 'ready') {
    return (
      <main style={{ padding: 24 }}>
        <p role="alert">
          {result.kind === 'failed'
            ? tr('Tiskový náhled briefingů se nepodařilo načíst. Zkuste to znovu.', 'Unable to load briefing print preview. Try again.', 'Die Druckansicht der Briefings konnte nicht geladen werden. Versuchen Sie es erneut.', 'Nie można wczytać podglądu wydruku odpraw. Spróbuj ponownie.')
            : tr('Tiskový náhled briefingů není dostupný.', 'The briefing print preview is unavailable.', 'Die Druckansicht der Briefings ist nicht verfügbar.', 'Podgląd wydruku odpraw jest niedostępny.')}
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 16 }}>
          {result.kind === 'failed' && (
            <button type="button" className="btn btn-primary" onClick={() => { setResult({ kind: 'loading' }); setAttempt((n) => n + 1); }}>
              {tr('Zkusit znovu', 'Try again', 'Erneut versuchen', 'Spróbuj ponownie')}
            </button>
          )}
          <Link className="btn btn-secondary" href={`/events/${eventId}/briefings`}>
            {tr('Zpět na briefingy', 'Back to briefings', 'Zurück zu den Briefings', 'Wróć do odpraw')}
          </Link>
        </div>
      </main>
    );
  }
  const { data } = result;

  const at = (date: string | null | undefined) => (date ? formatTime(date) : '—');
  const opName =
    currentEvent?.id === eventId
      ? currentEvent.name
      : tr('Operace', 'Operation', 'Einsatz', 'Operacja');

  // Render only participant-safe content returned by the authenticated briefing endpoint.
  const items = [...data.newBriefings, ...data.earlierBriefings].sort((a, b) =>
    b.deliveredAt.localeCompare(a.deliveredAt)
  );

  return (
    <PrintSheet
      title={tr('Operační briefingy', 'Operational briefings', 'Operative Briefings', 'Odprawy operacyjne')}
      identifier={opName}
      subtitle={`${tr('Přijaté', 'Received', 'Empfangen', 'Otrzymane')}: ${items.length} · ${tr('Nepřečtené', 'Unread', 'Ungelesen', 'Nieprzeczytane')}: ${data.unreadCount} · ${tr('Čeká potvrzení', 'Pending acknowledgement', 'Bestätigung offen', 'Do potwierdzenia')}: ${data.pendingAcknowledgementCount}`}
    >
      <PrintSection
        title={`${tr('Doručené briefingy', 'Delivered briefings', 'Zugestellte Briefings', 'Dostarczone odprawy')} (${items.length})`}
      >
        {items.length === 0 ? (
          <p>
            {tr(
              'Zatím nejsou dostupné žádné doručené briefingy.',
              'No delivered briefings are available yet.',
              'Es liegen noch keine zugestellten Briefings vor.',
              'Brak dostarczonych odpraw.'
            )}
          </p>
        ) : (
          items.map((item: ParticipantBriefing) => (
            <PrintField
              key={item.deliveryId}
              label={`${item.injectNumber} · ${at(item.deliveredAt)}`}
              value={
                <div style={{ whiteSpace: 'pre-wrap' }}>
                  <strong>{item.title}</strong>
                  {item.content ? <p>{item.content}</p> : null}
                  <p>
                    {tr('Jazyk', 'Language', 'Sprache', 'Język')}: {item.locale} ·{' '}
                    {tr('Přečteno', 'Read', 'Gelesen', 'Przeczytano')}: {at(item.readAt)} ·{' '}
                    {item.requiresAcknowledgement
                      ? `${tr('Potvrzeno', 'Acknowledged', 'Bestätigt', 'Potwierdzono')}: ${at(item.acknowledgedAt)}`
                      : tr('Potvrzení není vyžadováno', 'Acknowledgement not required', 'Keine Bestätigung erforderlich', 'Potwierdzenie niewymagane')}
                  </p>
                  {item.disclosedResources.length > 0 && (
                    <p>
                      {tr('Zpřístupněné zdroje', 'Disclosed resources', 'Freigegebene Unterlagen', 'Udostępnione materiały')}:{' '}
                      {item.disclosedResources.map((x) => x.identifier || x.resourceId).join(', ')}
                    </p>
                  )}
                </div>
              }
            />
          ))
        )}
      </PrintSection>
    </PrintSheet>
  );
}
