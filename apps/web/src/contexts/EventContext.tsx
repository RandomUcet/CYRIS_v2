'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { apiClient } from '@/lib/api-client';
import type { EventResponse, WorkspaceResolutionResponse } from '@cyris/contracts';
import { useAuth } from './AuthContext';

export interface EventContextType {
  events: EventResponse[];
  selectedEventId: string | null;
  selectedEvent: EventResponse | null;
  currentEvent: EventResponse | null;
  workspace: WorkspaceResolutionResponse | null;
  loadingEvents: boolean;
  eventsLoadError: boolean;
  loadingWorkspace: boolean;
  selectEvent: (eventId: string) => void;
  refreshEvents: () => Promise<void>;
  refreshWorkspace: () => Promise<void>;
}

const EventContext = createContext<EventContextType | undefined>(undefined);

export function EventProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { currentUser, isPlatformAdmin, viewAs } = useAuth();
  const [events, setEvents] = useState<EventResponse[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);

  // Synchronize eventId directly from URL route transitions
  useEffect(() => {
    if (pathname) {
      const match = pathname.match(/^\/events\/([0-9a-fA-F-]{36})/);
      if (match && match[1] && match[1] !== selectedEventId) {
        setSelectedEventId(match[1]);
        if (typeof window !== 'undefined' && !viewAs) {
          localStorage.setItem('cyris_selected_event', match[1]);
        }
      }
    }
  }, [pathname, selectedEventId, viewAs]);
  const [workspace, setWorkspace] = useState<WorkspaceResolutionResponse | null>(null);
  // Do not show a previous session's list or an empty state before the first request.
  const [fetchingEvents, setLoadingEvents] = useState(false);
  const [resolvedFor, setResolvedFor] = useState<typeof currentUser>(null);
  const loadingEvents = fetchingEvents || (!!currentUser && resolvedFor !== currentUser);
  const atEntry = pathname === '/' || pathname === '/login/teams';
  const [eventsLoadError, setEventsLoadError] = useState(false);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const workspaceRequest = useRef(0);
  const eventsRequest = useRef(0);
  const scope = useMemo(
    () =>
      JSON.stringify([
        currentUser?.user.id ?? null,
        viewAs?.id ?? null,
        viewAs?.eventId ?? null,
        selectedEventId,
        currentUser?.memberships ?? null,
        currentUser?.platformPermissions ?? null,
      ]),
    [
      currentUser?.user.id,
      viewAs?.id,
      viewAs?.eventId,
      selectedEventId,
      currentUser?.memberships,
      currentUser?.platformPermissions,
    ]
  );
  const latestScope = useRef(scope);
  latestScope.current = scope;
  const [loadedScope, setLoadedScope] = useState('');

  const refreshEvents = useCallback(async () => {
    const request = ++eventsRequest.current;
    if (!currentUser) {
      setEvents([]);
      setEventsLoadError(false);
      setResolvedFor(null);
      setLoadingEvents(false);
      setSelectedEventId(null);
      setWorkspace(null);
      return;
    }

    setLoadingEvents(true);
    try {
      const res = await apiClient.getEvents();
      if (request !== eventsRequest.current) return;
      if (res.ok && Array.isArray(res.data)) {
        setEventsLoadError(false);
        setEvents(res.data);
        if (atEntry && !isPlatformAdmin && !viewAs && res.data.length > 1) {
          // A remembered selection is not a request to enter an operation on a shared device.
          setSelectedEventId(null);
        } else if (res.data.length > 0) {
          const saved = viewAs?.eventId ?? (typeof window !== 'undefined' ? localStorage.getItem('cyris_selected_event') : null);
          const match = saved ? res.data.find((e) => e.id === saved) : null;
          const available=res.data;
          setSelectedEventId(previous=>previous && available.some(e=>e.id===previous) ? previous : match ? match.id : isPlatformAdmin ? null : available[0]!.id);
        } else {
          setSelectedEventId(null);
        }
      } else {
        setEventsLoadError(true);
      }
    } catch {
      if (request === eventsRequest.current) {
        setEvents([]);
        setEventsLoadError(true);
      }
    } finally {
      if (request === eventsRequest.current) {
        setResolvedFor(currentUser);
        setLoadingEvents(false);
      }
    }
  }, [currentUser, isPlatformAdmin, viewAs, atEntry]);

  const refreshWorkspace = useCallback(async () => {
    const request=++workspaceRequest.current;
    setWorkspace(null);
    if (!selectedEventId || !currentUser) {
      setWorkspace(null);
      setLoadingWorkspace(false);
      return;
    }

    setLoadingWorkspace(true);
    try {
      const res = await apiClient.getWorkspace(selectedEventId);
      if(request!==workspaceRequest.current || scope!==latestScope.current)return;
      if (res.ok && res.data?.eventId===selectedEventId) {
        setWorkspace(res.data);
        setLoadedScope(scope);
      } else {
        setWorkspace(null);
      }
    } catch {
      if(request===workspaceRequest.current)setWorkspace(null);
    } finally {
      if(request===workspaceRequest.current)setLoadingWorkspace(false);
    }
  }, [selectedEventId, currentUser, scope]);

  useEffect(() => {
    void refreshEvents();
    return ()=>{++eventsRequest.current;};
  }, [refreshEvents]);

  useEffect(() => {
    void refreshWorkspace();
    return ()=>{++workspaceRequest.current;};
  }, [refreshWorkspace]);

  const selectEvent = useCallback(
    (eventId: string) => {
      setSelectedEventId(eventId);
      if (typeof window !== 'undefined' && !viewAs) {
        localStorage.setItem('cyris_selected_event', eventId);
      }
    },
    [viewAs]
  );

  const selectedEvent = useMemo(
    () => events.find((e) => e.id === selectedEventId) ?? null,
    [events, selectedEventId]
  );
  const scopedWorkspace = loadedScope === scope ? workspace : null;

  const value = useMemo<EventContextType>(
    () => ({
      events,
      selectedEventId,
      selectedEvent,
      currentEvent: selectedEvent,
      workspace: scopedWorkspace,
      loadingEvents,
      eventsLoadError,
      loadingWorkspace,
      selectEvent,
      refreshEvents,
      refreshWorkspace,
    }),
    [
      events,
      selectedEventId,
      selectedEvent,
      scopedWorkspace,
      loadingEvents,
      eventsLoadError,
      loadingWorkspace,
      selectEvent,
      refreshEvents,
      refreshWorkspace,
    ]
  );

  return (
    <EventContext.Provider value={value}>
      {children}
    </EventContext.Provider>
  );
}

export function useEvent() {
  const context = useContext(EventContext);
  if (!context) {
    throw new Error('useEvent must be used within an EventProvider');
  }
  return context;
}
