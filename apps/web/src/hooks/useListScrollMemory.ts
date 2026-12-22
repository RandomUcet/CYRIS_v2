'use client';

import { useCallback, useEffect, useMemo } from 'react';
import {
  restoreListScrollPosition,
  saveListScrollPosition,
  type ListScrollScope,
} from '@/lib/list-location';

/**
 * Restores and persists the scrollable workspace position for a specific
 * user / viewAs / event / list / filter query combination.
 */
export function useListScrollMemory(params: {
  userId?: string | null;
  viewAsId?: string | null;
  eventId?: string | null;
  listKey: string;
  query: string;
  ready: boolean;
}) {
  const scope = useMemo<ListScrollScope>(
    () => ({
      userId: params.userId ?? '',
      viewAsId: params.viewAsId ?? null,
      eventId: params.eventId ?? '',
      listKey: params.listKey,
      query: params.query,
    }),
    [params.userId, params.viewAsId, params.eventId, params.listKey, params.query],
  );

  useEffect(() => {
    if (!params.ready || !scope.userId || !scope.eventId) return;
    const id = window.requestAnimationFrame(() => {
      restoreListScrollPosition(scope);
    });
    return () => {
      window.cancelAnimationFrame(id);
    };
  }, [params.ready, scope]);

  const rememberScroll = useCallback(() => {
    saveListScrollPosition(scope);
  }, [scope]);

  return { rememberScroll };
}
