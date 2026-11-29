'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { serviceModuleLabels, type CurrentOperationalHolds } from '@cyris/contracts';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { arePayloadsStructurallyEqual, buildScopeKey, startScopedPoller } from '@/lib/runtime-polling';

interface HoldRecord {
  scope: string;
  status: CurrentOperationalHolds | null;
  unavailable: boolean;
}

const EMPTY_RECORD: HoldRecord = { scope: '', status: null, unavailable: false };

export function EventOperationalHoldNotice({ eventId }: { eventId: string }) {
  const { locale } = usePreferences();
  const { isPlatformAdmin, currentUser, viewAs } = useAuth();
  const scopeKey = buildScopeKey(currentUser?.user.id, viewAs?.id, eventId);
  const [record, setRecord] = useState<HoldRecord>(EMPTY_RECORD);

  useEffect(() => {
    if (!currentUser || !eventId) {
      setRecord((prev) => (prev.scope === '' && !prev.status && !prev.unavailable ? prev : EMPTY_RECORD));
      return;
    }

    const poller = startScopedPoller({
      intervalMs: 15000,
      focusCooldownMs: 3000,
      fetcher: async (signal) => {
        try {
          const response = await apiClient.getOperationalHoldsCurrent(eventId);
          if (signal.aborted) return false;
          const nextUnavailable = !response.ok;
          const nextStatus = response.ok && response.data ? response.data : null;
          setRecord((prev) => {
            if (
              prev.scope === scopeKey &&
              prev.unavailable === nextUnavailable &&
              arePayloadsStructurallyEqual(prev.status, nextStatus)
            ) {
              return prev;
            }
            return { scope: scopeKey, status: nextStatus, unavailable: nextUnavailable };
          });
          return response.ok;
        } catch {
          if (!signal.aborted) {
            setRecord((prev) => {
              if (prev.scope === scopeKey && prev.unavailable && prev.status === null) {
                return prev;
              }
              return { scope: scopeKey, status: null, unavailable: true };
            });
          }
          return false;
        }
      },
    });

    return () => {
      poller.stop();
    };
  }, [currentUser, eventId, scopeKey]);

  if (!currentUser) return null;
  const activeRecord = record.scope === scopeKey ? record : null;
  const status = activeRecord?.status ?? null;
  const unavailable = activeRecord?.unavailable ?? false;
  if (!status?.holds.length && !unavailable) return null;

  const cs = locale === 'cs';
  return (
    <aside
      role="status"
      aria-live="polite"
      style={{
        display: 'flex',
        gap: '.8rem',
        padding: '.8rem 1rem',
        margin: '1rem auto',
        maxWidth: '75rem',
        borderRadius: 'var(--radius-md)',
        border: '1px solid var(--status-warning)',
        color: 'var(--text-primary)',
        background: 'var(--bg-panel)',
      }}
    >
      <AlertTriangle size={22} aria-hidden />
      <div>
        <strong>{cs ? 'Provozní pauza cvičení' : 'Exercise operational pause'}</strong>
        <p>
          {unavailable
            ? cs
              ? 'Stav provozních omezení nelze ověřit. Před další prací obnovte spojení nebo kontaktujte podporu.'
              : 'Operational pause status is temporarily unavailable. Reconnect or contact support.'
            : isPlatformAdmin
              ? cs
                ? 'Provozní pauza je aktivní pro dotčené účastníky. Správa a obnovení provozu zůstávají dostupné.'
                : 'A pause is active for affected participants. Administrator recovery remains available.'
              : cs
                ? 'Změny a uploady jsou dočasně omezené. Záznamy lze dál číst.'
                : 'Writes and uploads are temporarily restricted. Reading remains available.'}
        </p>
        {status?.holds.map((hold) => (
          <p key={hold.id}>
            <strong>
              {hold.module === 'ALL'
                ? cs
                  ? 'Všechny funkce'
                  : 'All features'
                : serviceModuleLabels[hold.module][cs ? 'cs' : 'en']}
              :
            </strong>{' '}
            {hold.reason}
          </p>
        ))}
        <Link href={'/events/' + eventId + '/support'}>{cs ? 'Kontaktovat podporu' : 'Contact support'}</Link>
      </div>
    </aside>
  );
}
