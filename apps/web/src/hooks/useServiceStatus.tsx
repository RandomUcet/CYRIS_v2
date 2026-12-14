'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ServiceStatusResponseSchema, type ServiceModule, type ServiceStatusResponse } from '@cyris/contracts';
import { apiClient } from '@/lib/api-client';
import { arePayloadsStructurallyEqual, startScopedPoller, type ScopedPoller } from '@/lib/runtime-polling';

type ServiceStatusError = 'unavailable' | 'denied';
type ServiceStatus = { data: ServiceStatusResponse | null; error: boolean; denied: boolean; refresh: () => void };
const ServiceStatusContext = createContext<ServiceStatus>({ data: null, error: false, denied: false, refresh: () => {} });

interface ServiceStatusRecord {
  scope: string;
  data: ServiceStatusResponse | null;
  error: ServiceStatusError | null;
}

const EMPTY_RECORD: ServiceStatusRecord = { scope: '', data: null, error: null };

export function ServiceStatusProvider({
  eventId,
  scopeKey,
  children,
}: {
  eventId: string | null;
  scopeKey?: string;
  children: ReactNode;
}) {
  const activeScope = scopeKey ?? (eventId ?? '');
  const [record, setRecord] = useState<ServiceStatusRecord>(EMPTY_RECORD);
  const pollerRef = useRef<ScopedPoller | null>(null);
  const refresh = useCallback(() => {
    void pollerRef.current?.trigger({ force: true });
  }, []);

  useEffect(() => {
    if (!eventId) {
      pollerRef.current = null;
      setRecord((prev) => (prev.scope === '' && !prev.data && !prev.error ? prev : EMPTY_RECORD));
      return;
    }

    const id = eventId;
    const poller = startScopedPoller({
      intervalMs: 15000,
      focusCooldownMs: 3000,
      fetcher: async (signal) => {
        const fail = (error: ServiceStatusError) => {
          if (signal.aborted) return false;
          setRecord(prev => {
            const previous = error === 'unavailable' && prev.scope === activeScope ? prev.data : null;
            return prev.scope === activeScope && prev.data === previous && prev.error === error
              ? prev : { scope: activeScope, data: previous, error };
          });
          return false;
        };

        try {
          const response = await apiClient.getServiceStatus(id, signal);
          if (signal.aborted) return false;
          if (!response.ok) {
            return fail(response.status === 401 || response.status === 403 || response.status === 404
              ? 'denied' : 'unavailable');
          }
          const parsed = ServiceStatusResponseSchema.safeParse(response.data);
          if (!parsed.success || parsed.data.eventId !== id) return fail('unavailable');
          const nextData = parsed.data;
          const impact = nextData.items.some(item => item.impact === 'UNAVAILABLE') ? 'UNAVAILABLE'
            : nextData.items.length ? 'READ_ONLY' : 'NONE';
          if (nextData.current.impact !== impact || nextData.current.activeCount !== nextData.items.length ||
            new Set(nextData.items.map(item => item.service)).size !== nextData.items.length) {
            return fail('unavailable');
          }
          setRecord(prev => {
            if (prev.scope === activeScope && !prev.error && arePayloadsStructurallyEqual(prev.data, nextData)) return prev;
            return { scope: activeScope, data: nextData, error: null };
          });
          return true;
        } catch {
          return fail('unavailable');
        }
      },
    });

    pollerRef.current = poller;
    return () => {
      poller.stop();
      if (pollerRef.current === poller) pollerRef.current = null;
    };
  }, [eventId, activeScope]);

  const matchesScope = Boolean(eventId) && record.scope === activeScope;
  const scopedData = matchesScope && record.data?.eventId === eventId ? record.data : null;
  const scopedError = matchesScope ? record.error : null;

  const value = useMemo<ServiceStatus>(
    () => ({ data: scopedData, error: Boolean(scopedError), denied: scopedError === 'denied', refresh }),
    [scopedData, scopedError, refresh]
  );

  return <ServiceStatusContext.Provider value={value}>{children}</ServiceStatusContext.Provider>;
}

export function useServiceStatus() {
  return useContext(ServiceStatusContext);
}

export function useServiceReadOnly(module: ServiceModule) {
  const { data } = useServiceStatus();
  return data?.items.some((item) => item.service === module && item.impact === 'READ_ONLY') ?? false;
}
