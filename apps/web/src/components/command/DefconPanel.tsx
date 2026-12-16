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
    <section className="command-defcon-panel">
      <div className="command-defcon-header">
        <div className="command-defcon-title">
          <Shield size={17} className="command-defcon-icon" />
          <h3 className="command-defcon-heading">{copy.heading} / DEFCON</h3>
        </div>
        <button onClick={() => void load()} disabled={loading} className="command-defcon-refresh" aria-label={copy.refresh}>
          <RefreshCw size={14} className={loading ? 'command-defcon-spin' : ''} />
        </button>
      </div>
      {error && <div className="command-defcon-error" role="alert"><AlertTriangle size={14} />{error}</div>}
      {loading ? <p className="command-defcon-loading">{copy.loading}</p> : snapshot ? (
        <div className="command-defcon-content">
          <section className={styles.signal} aria-label={copy.current}>
            <div className={styles.liveNumber} style={{ color: snapshot.level ? levels[snapshot.level].color : undefined }}>{snapshot.level ?? '—'}</div>
            <div className={styles.signalText}>
              <span>{copy.current}</span>
              <strong>{snapshot.level ? levelLabel(snapshot.level, loc) : copy.notSet}</strong>
              {snapshot.publicMessage && <p>{snapshot.publicMessage}</p>}
            </div>
            <div className={styles.scale} aria-hidden>{descendingLevels.map(n => <i key={n} style={{ borderColor: levels[n].color }} data-active={snapshot.level === n}>{n}</i>)}</div>
          </section>
          <div className="command-defcon-meta">
            {stale && <span className="command-defcon-stale" role="status">{copy.stale}</span>}
            {lastConfirmedAt && <span>{copy.lastChecked} {formatTime(lastConfirmedAt)}</span>}
          </div>
          {canChange && <div role="group" aria-label={copy.levelToPublish} className={styles.picker}>
            {descendingLevels.map(n => <button type="button" key={n} disabled={saving || loading || stale}
              aria-pressed={level === n} onClick={() => { setLevel(n); draftDirtyRef.current = true; }}>
              <i style={{ background: levels[n].color }} aria-hidden/>{n} · {levelLabel(n, loc)}
            </button>)}
          </div>}
          {canChange && ((snapshot.initialized && !stale) || !snapshot.initialized) && <div className="command-defcon-mutation">
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 240px', fontSize: 12 }}>
              <span>{copy.messageLabel}</span>
              <input className="command-defcon-reason" maxLength={400} value={message}
                onChange={e => { draftDirtyRef.current = true; setMessage(e.target.value); }} placeholder={copy.messagePlaceholder} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 220px', fontSize: 12 }}>
              <span>{copy.reasonLabel}</span>
              <input aria-label={copy.reasonLabel} value={reason} onChange={(event) => setReason(event.target.value)} placeholder={copy.reasonPlaceholder}
                className="command-defcon-reason" />
            </label>
            <button onClick={() => void submit()} disabled={saving || loading || stale || level === null || reason.trim().length < 3}
              className="command-defcon-submit" style={{ alignSelf: 'flex-end' }}>
              {saving ? copy.saving : copy.publish}
            </button>
          </div>}
          {snapshot.history.length > 0 && (
            <details className="command-defcon-history">
              <summary>
                {copy.history} ({snapshot.history.length})
              </summary>
              <div className="command-defcon-history-list">
                {snapshot.history.map((entry) => (
                  <div key={entry.id} className="command-defcon-history-row">
                    <span className="command-defcon-history-level">DEFCON {entry.level}</span>
                    <span className="command-defcon-history-reason">{entry.reason}</span>
                    <time dateTime={entry.occurredAt}>
                      {formatTime(entry.occurredAt)}
                    </time>
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      ) : null}
    </section>
  );
}
