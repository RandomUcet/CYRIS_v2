'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import type { CommandReadinessSnapshot } from '@cyris/contracts';
import { useAuth } from './AuthContext';
import { useEvent } from './EventContext';
import { usePreferences } from './PreferencesContext';
import { publicReadinessChanged } from '@/components/command/team-displays';
import { useDefconReadiness } from '@/hooks/useDefconReadiness';
import { buildScopeKey } from '@/lib/runtime-polling';

const Context = createContext<{ snapshot: CommandReadinessSnapshot | null; stale: boolean }>({ snapshot: null, stale: false });
export const useReadiness = () => useContext(Context);

export function ReadinessProvider({ children }: { children: ReactNode }) {
  const { currentUser, isPlatformAdmin, previewInvalid, viewAs } = useAuth();
  const { selectedEventId } = useEvent();
  const { locale } = usePreferences();
  const path = usePathname();
  const id = path.match(/^\/events\/([^/]+)/)?.[1] ?? selectedEventId;
  const allowed = Boolean(
    currentUser &&
      !previewInvalid &&
      id &&
      (isPlatformAdmin ||
        currentUser.memberships.some((member) => member.status === 'ACTIVE' && member.eventId === id))
  );
  const activeEventId = allowed && id ? id : '';
  const scopeKey = buildScopeKey(currentUser?.user.id, viewAs?.id, activeEventId);

  const state = useDefconReadiness(activeEventId, scopeKey);
  const previousScope = useRef(scopeKey);
  const previousSnapshot = useRef<CommandReadinessSnapshot | null>(null);
  const [noticeState, setNoticeState] = useState<{ scope: string; snapshot: CommandReadinessSnapshot } | null>(null);

  // Synchronously reset tracked snapshot on scope transitions so stale readiness
  // never triggers a bulletin or leaks across user/event/view-as switches.
  if (previousScope.current !== scopeKey) {
    previousScope.current = scopeKey;
    previousSnapshot.current = null;
  }

  useEffect(() => {
    const next = state.snapshot;
    const last = previousSnapshot.current;
    previousSnapshot.current = next;
    if (!next) {
      setNoticeState((prev) => (prev ? null : prev));
      return;
    }
    if (publicReadinessChanged(last, next)) {
      setNoticeState({ scope: scopeKey, snapshot: next });
    }
  }, [state.snapshot, scopeKey]);

  const [fullscreen, setFullscreen] = useState<Element | null>(null);
  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  const trReadiness = (csText: string, enText: string, deText: string, plText: string) =>
    locale === 'cs' ? csText : locale === 'de' ? deText : locale === 'pl' ? plText : enText;
  const notice = noticeState && noticeState.scope === scopeKey ? noticeState.snapshot : null;
  const bulletin = notice && (
    <aside role="alert" className="readiness-bulletin">
      <div>
        <strong>
          {trReadiness('Změna stupně pohotovosti', 'Readiness level changed', 'Bereitschaftsstufe geändert', 'Zmiana poziomu gotowości')} · DEFCON {notice.level}
        </strong>
        {notice.publicMessage && <p>{notice.publicMessage}</p>}
      </div>
      <button
        aria-label={trReadiness('Zavřít upozornění', 'Dismiss alert', 'Warnung schließen', 'Zamknij powiadomienie')}
        onClick={() => setNoticeState(null)}
      >
        ×
      </button>
    </aside>
  );

  return (
    <Context.Provider value={state}>
      {children}
      {bulletin && (fullscreen ? createPortal(bulletin, fullscreen) : bulletin)}
    </Context.Provider>
  );
}
