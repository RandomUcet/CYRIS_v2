'use client';

import { useEffect, useState } from 'react';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import type { DisplayTeam } from '@/components/command/team-displays';
import { arePayloadsStructurallyEqual, buildScopeKey, startScopedPoller } from '@/lib/runtime-polling';

interface TeamDisplaysRecord {
  scopeKey: string;
  userId: string;
  eventId: string;
  teams: DisplayTeam[];
  error: string;
}

export function useTeamDisplays(eventId: string) {
  const { currentUser, previewInvalid, viewAs } = useAuth();
  const userId = currentUser?.user.id;
  const scopeKey = buildScopeKey(userId, viewAs?.id, eventId);
  const [result, setResult] = useState<TeamDisplaysRecord | null>(null);

  useEffect(() => {
    if (!userId || previewInvalid || !eventId) {
      setResult((prev) => (prev ? null : prev));
      return;
    }

    const poller = startScopedPoller({
      intervalMs: 15000,
      focusCooldownMs: 3000,
      fetcher: async (signal) => {
        try {
          const response = await apiClient.getTeamDisplays(eventId);
          if (signal.aborted) return false;
          setResult((previous) => {
            const denied = [401, 403, 404].includes(response.status ?? 0);
            const cached =
              previous?.scopeKey === scopeKey &&
              previous.userId === userId &&
              previous.eventId === eventId &&
              !denied
                ? previous.teams
                : [];
            const nextTeams = response.ok ? (response.data ?? []) : cached;
            const nextError = response.ok ? '' : response.error || 'Unavailable';
            if (
              previous &&
              previous.scopeKey === scopeKey &&
              previous.userId === userId &&
              previous.eventId === eventId &&
              previous.error === nextError &&
              arePayloadsStructurallyEqual(previous.teams, nextTeams)
            ) {
              return previous;
            }
            return { scopeKey, userId, eventId, teams: nextTeams, error: nextError };
          });
          return response.ok;
        } catch {
          if (!signal.aborted) {
            setResult((previous) => {
              const cached =
                previous?.scopeKey === scopeKey &&
                previous.userId === userId &&
                previous.eventId === eventId
                  ? previous.teams
                  : [];
              if (
                previous &&
                previous.scopeKey === scopeKey &&
                previous.error === 'Unavailable' &&
                previous.teams === cached
              ) {
                return previous;
              }
              return { scopeKey, userId, eventId, teams: cached, error: 'Unavailable' };
            });
          }
          return false;
        }
      },
    });

    return () => {
      poller.stop();
    };
  }, [userId, previewInvalid, eventId, scopeKey]);

  return userId &&
    !previewInvalid &&
    result?.scopeKey === scopeKey &&
    result.userId === userId &&
    result.eventId === eventId
    ? result
    : null;
}
