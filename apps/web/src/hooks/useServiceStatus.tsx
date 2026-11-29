'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ServiceModule, ServiceStatusResponse } from '@cyris/contracts';
import { apiClient } from '@/lib/api-client';
import { arePayloadsStructurallyEqual, startScopedPoller, type ScopedPoller } from '@/lib/runtime-polling';

type ServiceStatus = { data: ServiceStatusResponse | null; error: boolean; refresh: () => void };
const ServiceStatusContext = createContext<ServiceStatus>({ data: null, error: false, refresh: () => {} });

interface ServiceStatusRecord {
  scope: string;
  data: ServiceStatusResponse | null;
  error: boolean;
}

const EMPTY_RECORD: ServiceStatusRecord = { scope: '', data: null, error: false };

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
        try {
          const response = await apiClient.getServiceStatus(id);
          if (signal.aborted) return false;
          if (response.ok && response.data?.eventId === id) {
            const nextData = response.data;
            setRecord((prev) => {
              if (
                prev.scope === activeScope &&
                !prev.error &&
                arePayloadsStructurallyEqual(prev.data, nextData)
              ) {
                return prev;
              }
              return { scope: activeScope, data: nextData, error: false };
            });
            return true;
          }
          setRecord((prev) => {
            const prevData = prev.scope === activeScope ? prev.data : null;
            if (prev.scope === activeScope && prev.data === prevData && prev.error) {
              return prev;
            }
            return { scope: activeScope, data: prevData, error: true };
          });
          return false;
        } catch {
          if (!signal.aborted) {
            setRecord((prev) => {
              const prevData = prev.scope === activeScope ? prev.data : null;
              if (prev.scope === activeScope && prev.data === prevData && prev.error) {
                return prev;
              }
              return { scope: activeScope, data: prevData, error: true };
            });
          }
          return false;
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
  const scopedError = matchesScope ? record.error : false;

  const value = useMemo<ServiceStatus>(
    () => ({ data: scopedData, error: scopedError, refresh }),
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
