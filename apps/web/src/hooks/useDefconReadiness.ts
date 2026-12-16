'use client';

import { useEffect, useMemo, useState } from 'react';
import { apiClient } from '@/lib/api-client';
import type { CommandReadinessSnapshot } from '@cyris/contracts';
import { stableReadinessSnapshot } from '@/lib/readiness-snapshot';
import { startScopedPoller } from '@/lib/runtime-polling';

interface ReadinessRecord {
  scope: string;
  snapshot: CommandReadinessSnapshot | null;
  stale: boolean;
}

const EMPTY_RECORD: ReadinessRecord = { scope: '', snapshot: null, stale: false };

const DEFCON_CHANNEL = 'cyris-defcon-sync';
const DEFCON_PING_KEY = 'cyris.defcon.ping';

/** Notifies same-tab and cross-tab listeners to refresh readiness immediately. */
export function broadcastDefconUpdate(eventId: string): void {
  if (typeof window === 'undefined' || !eventId) return;
  window.dispatchEvent(new Event('cyris:defcon-updated'));
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(DEFCON_CHANNEL);
      channel.postMessage({ eventId, at: Date.now() });
      channel.close();
    }
  } catch {}
  try {
    window.localStorage.setItem(DEFCON_PING_KEY, JSON.stringify({ eventId, at: Date.now() }));
  } catch {}
}

export function useDefconReadiness(eventId: string, scopeKey = eventId) {
  const [record, setRecord] = useState<ReadinessRecord>(EMPTY_RECORD);

  useEffect(() => {
    if (!eventId) {
      setRecord((prev) => (prev.scope === '' && !prev.snapshot && !prev.stale ? prev : EMPTY_RECORD));
      return;
    }

    const poller = startScopedPoller({
      intervalMs: 5000,
      focusCooldownMs: 3000,
      customEvents: ['cyris:defcon-updated'],
      fetcher: async (signal) => {
        try {
          const result = await apiClient.getCommandReadiness(eventId);
          if (signal.aborted) return false;
          if (result.ok && result.data?.eventId === eventId) {
            const next = result.data;
            setRecord((prev) => {
              const previousSnapshot = prev.scope === scopeKey ? prev.snapshot : null;
              const stableNext = stableReadinessSnapshot(previousSnapshot, next);
              if (prev.scope === scopeKey && prev.snapshot === stableNext && !prev.stale) {
                return prev;
              }
              return { scope: scopeKey, snapshot: stableNext, stale: false };
            });
            return true;
          }
          const denied = [401, 403, 404].includes(result.status ?? 0);
          setRecord((prev) => {
            const nextSnapshot = denied ? null : prev.scope === scopeKey ? prev.snapshot : null;
            if (prev.scope === scopeKey && prev.snapshot === nextSnapshot && prev.stale) {
              return prev;
            }
            return { scope: scopeKey, snapshot: nextSnapshot, stale: true };
          });
          return false;
        } catch {
          if (!signal.aborted) {
            setRecord((prev) => {
              const nextSnapshot = prev.scope === scopeKey ? prev.snapshot : null;
              if (prev.scope === scopeKey && prev.snapshot === nextSnapshot && prev.stale) {
                return prev;
              }
              return { scope: scopeKey, snapshot: nextSnapshot, stale: true };
            });
          }
          return false;
        }
      },
    });

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(DEFCON_CHANNEL);
        channel.onmessage = (event: MessageEvent<{ eventId?: string }>) => {
          if (event.data?.eventId === eventId) void poller.trigger({ force: true });
        };
      }
    } catch {}
    const onStorage = (event: StorageEvent) => {
      if (event.key !== DEFCON_PING_KEY || !event.newValue) return;
      try {
        const payload = JSON.parse(event.newValue) as { eventId?: string };
        if (payload.eventId === eventId) void poller.trigger({ force: true });
      } catch {}
    };
    window.addEventListener('storage', onStorage);

    return () => {
      window.removeEventListener('storage', onStorage);
      try {
        channel?.close();
      } catch {}
      poller.stop();
    };
  }, [eventId, scopeKey]);

  const matchesScope = Boolean(eventId) && record.scope === scopeKey;
  const snapshot = matchesScope && record.snapshot?.eventId === eventId ? record.snapshot : null;
  const stale = matchesScope ? record.stale : false;

  return useMemo(() => ({ snapshot, stale }), [snapshot, stale]);
}
