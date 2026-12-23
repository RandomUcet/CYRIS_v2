'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, RefreshCw, Shield } from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { useServiceReadOnly } from '@/hooks/useServiceStatus';
import type { CommandDefconLevel, CommandDefconSnapshot } from '@cyris/contracts';
import { acceptDefconSnapshot } from './defcon-live';
import { broadcastDefconUpdate } from '@/hooks/useDefconReadiness';
import { usePreferences } from '@/contexts/PreferencesContext';
import { levelLabel, levels } from './team-displays';
import styles from './DefconPanel.module.css';

const descendingLevels = [5, 4, 3, 2, 1] as const;

type DefconLocale = 'cs' | 'en' | 'de' | 'pl';

const DEFCON_COPY: Record<
  DefconLocale,
  {
    heading: string;
    refresh: string;
    unavailable: string;
    notPermitted: string;
    confirmPublish: (level: number) => string;
    saveFailed: string;
    changeFailed: string;
    loading: string;
    current: string;
    notSet: string;
    stale: string;
    lastChecked: string;
    levelToPublish: string;
    messageLabel: string;
    messagePlaceholder: string;
    reasonLabel: string;
    reasonPlaceholder: string;
    saving: string;
    publish: string;
    history: string;
  }
> = {
  cs: {
    heading: 'Operační připravenost',
    refresh: 'Obnovit DEFCON',
    unavailable: 'DEFCON stav není dostupný',
    notPermitted: 'Změna DEFCON není povolena.',
    confirmPublish: (lvl) => `Zveřejnit DEFCON ${lvl} pro všechny týmy?`,
    saveFailed: 'Změna se neuložila. Obnovte aktuální stav.',
    changeFailed: 'Změna DEFCON selhala',
    loading: 'Načítám stupeň připravenosti…',
    current: 'Aktuální DEFCON',
    notSet: 'Stupeň neurčen',
    stale: 'Spojení přerušeno. Zobrazuji poslední potvrzený stav.',
    lastChecked: 'Naposledy ověřeno',
    levelToPublish: 'Stupeň ke zveřejnění',
    messageLabel: 'Pokyn pro všechny týmy',
    messagePlaceholder: 'Volitelné sdělení na týmové obrazovky',
    reasonLabel: 'Interní důvod změny',
    reasonPlaceholder: 'Interní důvod změny (povinný)',
    saving: 'Ukládám…',
    publish: 'Zveřejnit DEFCON',
    history: 'Historie změn',
  },
  en: {
    heading: 'Operational readiness',
    refresh: 'Refresh DEFCON',
    unavailable: 'DEFCON status is unavailable',
    notPermitted: 'DEFCON changes are not permitted.',
    confirmPublish: (lvl) => `Publish DEFCON ${lvl} for every team?`,
    saveFailed: 'The change was not saved. Refresh the current level.',
    changeFailed: 'DEFCON change failed',
    loading: 'Loading readiness…',
    current: 'Current DEFCON',
    notSet: 'Level not set',
    stale: 'Disconnected. Showing the last confirmed state.',
    lastChecked: 'Last checked',
    levelToPublish: 'Level to publish',
    messageLabel: 'Message for every team',
    messagePlaceholder: 'Optional message for team displays',
    reasonLabel: 'Internal reason for the change',
    reasonPlaceholder: 'Internal reason (required)',
    saving: 'Saving…',
    publish: 'Publish DEFCON',
    history: 'History',
  },
  de: {
    heading: 'Einsatzbereitschaft',
    refresh: 'DEFCON aktualisieren',
    unavailable: 'DEFCON-Status nicht verfügbar',
    notPermitted: 'DEFCON-Änderungen sind nicht zulässig.',
    confirmPublish: (lvl) => `DEFCON ${lvl} für alle Teams veröffentlichen?`,
    saveFailed: 'Änderung nicht gespeichert. Aktuellen Stand aktualisieren.',
    changeFailed: 'DEFCON-Änderung fehlgeschlagen',
    loading: 'Bereitschaftsstufe wird geladen…',
    current: 'Aktuelles DEFCON',
    notSet: 'Stufe nicht festgelegt',
    stale: 'Verbindung unterbrochen. Letzter bestätigter Stand wird angezeigt.',
    lastChecked: 'Zuletzt geprüft',
    levelToPublish: 'Zu veröffentlichende Stufe',
    messageLabel: 'Hinweis für alle Teams',
    messagePlaceholder: 'Optionale Meldung für Team-Anzeigen',
    reasonLabel: 'Interner Grund der Änderung',
    reasonPlaceholder: 'Interner Grund (erforderlich)',
    saving: 'Wird gespeichert…',
    publish: 'DEFCON veröffentlichen',
    history: 'Änderungsverlauf',
  },
  pl: {
    heading: 'Gotowość operacyjna',
    refresh: 'Odśwież DEFCON',
    unavailable: 'Status DEFCON jest niedostępny',
    notPermitted: 'Zmiana DEFCON nie jest dozwolona.',
    confirmPublish: (lvl) => `Opublikować DEFCON ${lvl} dla wszystkich zespołów?`,
    saveFailed: 'Zmiana nie została zapisana. Odśwież aktualny poziom.',
    changeFailed: 'Zmiana DEFCON nie powiodła się',
    loading: 'Ładowanie poziomu gotowości…',
    current: 'Aktualny DEFCON',
    notSet: 'Poziom nieustawiony',
    stale: 'Połączenie przerwane. Wyświetlany jest ostatni potwierdzony stan.',
    lastChecked: 'Ostatnio sprawdzono',
    levelToPublish: 'Poziom do publikacji',
    messageLabel: 'Komunikat dla wszystkich zespołów',
    messagePlaceholder: 'Opcjonalny komunikat na ekrany zespołów',
    reasonLabel: 'Wewnętrzny powód zmiany',
    reasonPlaceholder: 'Wewnętrzny powód (wymagany)',
    saving: 'Zapisywanie…',
    publish: 'Opublikuj DEFCON',
    history: 'Historia zmian',
  },
};

function resolveLocale(loc: string | undefined): DefconLocale {
  if (loc === 'cs' || loc === 'en' || loc === 'de' || loc === 'pl') return loc;
  return 'en';
}

export function DefconPanel({ eventId }: { eventId: string }) {
  const { locale, formatTime } = usePreferences();
  const loc = resolveLocale(locale);
  const copy = DEFCON_COPY[loc];
  const copyRef = useRef(copy);
  copyRef.current = copy;

  const { hasPermission, currentUser, viewAs } = useAuth();
  const readOnly = useServiceReadOnly('command');
  const canChange = !viewAs && !currentUser?.viewAs && !readOnly && hasPermission('command.read', eventId) && hasPermission('command.defcon.change', eventId);
  const [snapshot, setSnapshot] = useState<CommandDefconSnapshot | null>(null);
  const [level, setLevel] = useState<CommandDefconLevel | null>(null);
  const [message, setMessage] = useState('');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [lastConfirmedAt, setLastConfirmedAt] = useState<string | null>(null);
  const draftDirtyRef = useRef(false);
  const requestId = useRef(0);
  const snapshotRef = useRef<CommandDefconSnapshot | null>(null);
  const savingRef = useRef(false);

  const acceptSnapshot = useCallback((next: CommandDefconSnapshot, id: number) => {
    if (id !== requestId.current || next.eventId !== eventId) return false;
    const previous = snapshotRef.current;
    const accepted = acceptDefconSnapshot(previous, next, eventId);
    if (!accepted || accepted !== next) return false;
    const supersededDraft = previous !== null && next.revision > previous.revision;
    snapshotRef.current = accepted;
    setSnapshot(accepted);
    if (!draftDirtyRef.current || supersededDraft) {
      setLevel(next.level);
      setMessage(next.publicMessage ?? '');
    }
    if (supersededDraft) {
      setReason('');
      draftDirtyRef.current = false;
    }
    setLastConfirmedAt(new Date().toISOString());
    setStale(false);
    return true;
  }, [eventId]);

  const load = useCallback(async (showError = true) => {
    if (savingRef.current) return;
    const id = ++requestId.current;
    if (!snapshotRef.current) setLoading(true);
    if (showError) setError(null);
    try {
      const result = await apiClient.getDefcon(eventId);
      if (result.ok && result.data && acceptSnapshot(result.data, id)) {
        setError(null);
      } else if (id === requestId.current) {
        setError(result.error || copyRef.current.unavailable);
        setStale(true);
      }
    } catch (cause) {
      if (id === requestId.current) {
        setError(cause instanceof Error ? cause.message : copyRef.current.unavailable);
        setStale(true);
      }
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [acceptSnapshot, eventId]);

  useEffect(() => {
    requestId.current += 1;
    snapshotRef.current = null;
    savingRef.current = false;
    setSnapshot(null);
    setLevel(null);
    setReason('');
    setSaving(false);
    setLastConfirmedAt(null);
    draftDirtyRef.current = false;
    setStale(false);
    void load();
    const onFocus = () => { if (!document.hidden) void load(false); };
    const interval = window.setInterval(onFocus, 10000);
    document.addEventListener('visibilitychange', onFocus);
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
      requestId.current += 1;
    };
  }, [eventId, load]);

  const submit = async () => {
    const initializing = snapshot && !snapshot.initialized;
    if (!canChange) {
      setError(copy.notPermitted);
      return;
    }
    if (!snapshot || stale || (!initializing && snapshot.level === null) || level === null || reason.trim().length < 3 || saving) return;
    if (!window.confirm(copy.confirmPublish(level))) return;
    savingRef.current = true;
    const id = ++requestId.current;
    setSaving(true);
    setError(null);
    try {
      const result = await apiClient.changeDefcon(eventId, {
        level,
        expectedRevision: snapshot.revision,
        publicMessage: message.trim(),
        reason: reason.trim(),
      });
      if (id !== requestId.current) return;
      if (result.ok && result.data) {
        acceptSnapshot(result.data, id);
        broadcastDefconUpdate(eventId);
        setReason('');
        draftDirtyRef.current = false;
      } else {
        setError(result.error || copy.saveFailed);
        setStale(true);
      }
    } catch (cause) {
      if (id !== requestId.current) return;
      setError(cause instanceof Error ? cause.message : copy.changeFailed);
      setStale(true);
    } finally {
      if (id === requestId.current) {
        savingRef.current = false;
        setSaving(false);
      }
    }
  };

  return (
    <section
      aria-label={copy.heading}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '12px',
        flexWrap: 'wrap',
        padding: '8px 14px',
        border: '1px solid var(--border-default)',
        borderLeft: `4px solid ${snapshot?.level ? levels[snapshot.level].color : 'var(--border-strong)'}`,
        borderRadius: '4px',
        background: 'var(--bg-panel)',
      }}
    >
      <h3 className="sr-only">{copy.heading} / DEFCON</h3>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', minWidth: 0 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 700, fontSize: '14px' }}>
          <Shield size={16} aria-hidden="true" style={{ color: snapshot?.level ? levels[snapshot.level].color : 'var(--text-secondary)' }} />
          {snapshot?.level ? `DEFCON ${snapshot.level}` : copy.notSet}
        </span>
        {snapshot?.level && (
          <span style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--text-secondary)' }}>
            {levelLabel(snapshot.level, loc)}
          </span>
        )}
        {snapshot?.publicMessage && (
          <span style={{ fontSize: '12.5px', color: 'var(--text-primary)' }}>· {snapshot.publicMessage}</span>
        )}
        {stale && (
          <span style={{ fontSize: '11.5px', color: 'var(--status-warning)' }} role="status">{copy.stale}</span>
        )}
        {error && (
          <span style={{ fontSize: '11.5px', color: 'var(--status-danger)' }} role="alert">{error}</span>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        {lastConfirmedAt && (
          <span style={{ fontSize: '11px', color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
            {formatTime(lastConfirmedAt)}
          </span>
        )}
        <button type="button" onClick={() => void load()} disabled={loading} className="btn btn-ghost" style={{ minHeight: '28px', padding: '2px 6px' }} aria-label={copy.refresh}>
          <RefreshCw size={13} className={loading ? 'command-defcon-spin' : ''} />
        </button>
        {(canChange || (snapshot?.history.length ?? 0) > 0) && (
          <button
            type="button"
            className="btn btn-secondary"
            style={{ minHeight: '28px', padding: '2px 10px', fontSize: '12px' }}
            onClick={() => setDrawerOpen(true)}
          >
            {canChange ? copy.publish : copy.history}
          </button>
        )}
      </div>

      {drawerOpen && snapshot && (
        <div
          className="dialog-overlay dialog-overlay-top"
          role="presentation"
          onClick={() => { if (!saving) setDrawerOpen(false); }}
          style={{ justifyContent: 'flex-end', padding: 0 }}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={copy.heading}
            onClick={(e) => e.stopPropagation()}
            style={{
              width: 'min(500px, 100vw)',
              height: '100vh',
              background: 'var(--bg-panel)',
              borderLeft: '1px solid var(--border-strong)',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', borderBottom: '1px solid var(--border-default)' }}>
              <strong>{copy.heading} / DEFCON</strong>
              <button type="button" className="btn btn-ghost" disabled={saving} onClick={() => setDrawerOpen(false)}>×</button>
            </div>
            <div style={{ flex: 1, overflowY: 'auto', padding: '14px 16px', display: 'grid', gap: '14px', alignContent: 'start' }}>
              {error && <div className="command-defcon-error" role="alert"><AlertTriangle size={14} />{error}</div>}
              {canChange && (
                <>
                  <div role="group" aria-label={copy.levelToPublish} className={styles.picker}>
                    {descendingLevels.map((n) => (
                      <button
                        type="button"
                        key={n}
                        disabled={saving || loading || stale}
                        aria-pressed={level === n}
                        onClick={() => { setLevel(n); draftDirtyRef.current = true; }}
                      >
                        <i style={{ background: levels[n].color }} aria-hidden />{n} · {levelLabel(n, loc)}
                      </button>
                    ))}
                  </div>
                  <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                    <span>{copy.messageLabel}</span>
                    <input
                      className="command-defcon-reason"
                      maxLength={400}
                      value={message}
                      onChange={(e) => { draftDirtyRef.current = true; setMessage(e.target.value); }}
                      placeholder={copy.messagePlaceholder}
                    />
                  </label>
                  <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                    <span>{copy.reasonLabel}</span>
                    <input
                      aria-label={copy.reasonLabel}
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                      placeholder={copy.reasonPlaceholder}
                      className="command-defcon-reason"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => void submit()}
                    disabled={saving || loading || stale || level === null || reason.trim().length < 3}
                    className="btn btn-primary"
                  >
                    {saving ? copy.saving : copy.publish}
                  </button>
                </>
              )}
              {snapshot.history.length > 0 && (
                <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '12px', display: 'grid', gap: '6px' }}>
                  <strong style={{ fontSize: '12.5px' }}>{copy.history} ({snapshot.history.length})</strong>
                  {snapshot.history.map((entry) => (
                    <div key={entry.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', fontSize: '12px', borderBottom: '1px solid var(--border-subtle)', paddingBottom: '4px' }}>
                      <span><strong>DEFCON {entry.level}</strong> · {entry.reason}</span>
                      <time dateTime={entry.occurredAt} style={{ color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{formatTime(entry.occurredAt)}</time>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}
