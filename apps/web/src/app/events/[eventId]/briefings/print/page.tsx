'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { apiClient } from '@/lib/api-client';
import { useEvent } from '@/contexts/EventContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { PrintField, PrintSection, PrintSheet } from '@/components/print/PrintSheet';
import type { ParticipantBriefing, ParticipantBriefingsListResponse } from '@cyris/contracts';

export default function PrintableBriefings() {
  const params = useParams();
  const eventId = params.eventId as string;
  const { currentEvent } = useEvent();
  const { locale, formatTime } = usePreferences();
  const tr = (c: string, e: string, d: string, p: string) =>
    locale === 'cs' ? c : locale === 'de' ? d : locale === 'pl' ? p : e;
  const [data, setData] = useState<ParticipantBriefingsListResponse | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void apiClient
      .getParticipantBriefings(eventId)
      .then((result) => {
        if (!active) return;
        if (!result.ok || !result.data) {
          throw new Error(
            result.error ||
              tr(
                'Briefingy nejsou přístupné',
                'Briefings are unavailable',
                'Briefings sind nicht verfügbar',
                'Odprawy są niedostępne'
              )
          );
        }
        setData(result.data);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : tr('Chyba načítání', 'Loading error', 'Ladefehler', 'Błąd ładowania'));
      });
    return () => {
      active = false;
    };
  }, [eventId]);

  if (error) {
    return (
      <p role="alert">
        {tr(
          'Nelze vytvořit tiskový náhled briefingů:',
          'Unable to prepare briefing print view:',
          'Druckansicht der Briefings konnte nicht erstellt werden:',
          'Nie można przygotować widoku wydruku odpraw:'
        )}{' '}
        {error}
      </p>
    );
  }
  if (!data) {
    return (
      <p>
        {tr('Načítám briefingy…', 'Loading briefings…', 'Briefings werden geladen…', 'Wczytywanie odpraw…')}
      </p>
    );
  }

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
