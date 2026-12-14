'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Maximize, Minimize, Volume2, VolumeX, X } from 'lucide-react';
import type { CommandReadinessSnapshot } from '@cyris/contracts';
import { useAuth } from '@/contexts/AuthContext';
import { useEvent } from '@/contexts/EventContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { useReadiness } from '@/contexts/ReadinessContext';
import { defconLevelChanged, levelLabel, levels, teamBrand, type DisplayTeam } from './team-displays';
import styles from './TeamWallboard.module.css';

const cities = [
  { city: 'Prague', zone: 'Europe/Prague', label: 'CET/CEST' },
  { city: 'London', zone: 'Europe/London', label: 'GMT/BST' },
  { city: 'UTC', zone: 'UTC', label: 'UNIVERSAL' },
  { city: 'New York', zone: 'America/New_York', label: 'EST/EDT' },
  { city: 'Dubai', zone: 'Asia/Dubai', label: 'GST' },
  { city: 'Tokyo', zone: 'Asia/Tokyo', label: 'JST' },
];
const clockOptions = { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' } as const;

type BoardProps = { eventId: string; team?: DisplayTeam };

export function TeamWallboard({ eventId, team }: BoardProps) {
  const { currentUser, loading, isPlatformAdmin, previewInvalid } = useAuth();
  const locale = usePreferences().locale;
  const trBoard = (c: string, e: string, d: string, p: string) =>
    locale === 'cs' ? c : locale === 'de' ? d : locale === 'pl' ? p : e;
  if (!currentUser) return <main className="display-directory">{loading ? '…' : <Link href="/">{trBoard('Přihlásit se', 'Sign in', 'Anmelden', 'Zaloguj się')}</Link>}</main>;
  if (previewInvalid || (!isPlatformAdmin && !currentUser.memberships.some(member => member.eventId === eventId && member.status === 'ACTIVE'))) {
    return <main className="display-directory"><p role="alert">{trBoard('Tato obrazovka není dostupná.', 'This display is unavailable.', 'Diese Anzeige ist nicht verfügbar.', 'Ten ekran jest niedostępny.')}</p></main>;
  }
  return <SignalBoard eventId={eventId} team={team} loc={locale}/>;
}

function SignalBoard({ eventId, team, loc }: BoardProps & { loc: string }) {
  const { selectedEvent } = useEvent();
  const { snapshot, stale } = useReadiness();
  const state = snapshot?.eventId === eventId ? snapshot : null;
  const level = state?.level ? levels[state.level] : null;
  const brand = team && teamBrand(team);
  const tr = (cz: string, en: string, de: string, pl: string) =>
    loc === 'cs' ? cz : loc === 'de' ? de : loc === 'pl' ? pl : en;
  const [now, setNow] = useState<Date | null>(null);
  const [sound, setSound] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [full, setFull] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const previous = useRef<CommandReadinessSnapshot | null>(null);
  const intlLocale = loc === 'cs' ? 'cs-CZ' : loc === 'de' ? 'de-DE' : loc === 'pl' ? 'pl-PL' : 'en-GB';
  const prague = useMemo(() => new Intl.DateTimeFormat(intlLocale, {
    timeZone: 'Europe/Prague', day: '2-digit', month: '2-digit', year: 'numeric', ...clockOptions,
  }), [intlLocale]);
  const clocks = useMemo(() => cities.map(({ city, zone, label }) => ({
    city, label,
    time: new Intl.DateTimeFormat(intlLocale, { timeZone: zone, ...clockOptions }),
    date: new Intl.DateTimeFormat(intlLocale, { timeZone: zone, day: '2-digit', month: '2-digit', weekday: 'short' }),
  })), [intlLocale]);

  useEffect(() => {
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    const onFullscreen = () => setFull(document.fullscreenElement === panel.current);
    document.addEventListener('fullscreenchange', onFullscreen);
    return () => {
      clearInterval(timer);
      document.removeEventListener('fullscreenchange', onFullscreen);
      audio.current?.pause();
    };
  }, []);

  useEffect(() => {
    const changed = defconLevelChanged(previous.current, state);
    previous.current = state;
    if (changed && state?.level) {
      const nextLabel = levelLabel(state.level, loc);
      setFeedback(
        loc === 'cs'
          ? `Stupeň pohotovosti změněn: DEFCON ${state.level} · ${nextLabel}`
          : loc === 'de'
            ? `Bereitschaftsstufe geändert: DEFCON ${state.level} · ${nextLabel}`
            : loc === 'pl'
              ? `Zmiana poziomu gotowości: DEFCON ${state.level} · ${nextLabel}`
              : `Readiness changed: DEFCON ${state.level} · ${nextLabel}`
      );
      if (sound && audio.current) {
        audio.current.currentTime = 0;
        void audio.current.play().catch(() => {
          setSound(false);
          setFeedback(
            loc === 'cs'
              ? 'Zvuk se nepodařilo přehrát.'
              : loc === 'de'
                ? 'Tonwiedergabe fehlgeschlagen.'
                : loc === 'pl'
                  ? 'Nie udało się odtworzyć dźwięku.'
                  : 'Sound playback failed.'
          );
        });
      }
    }
  }, [state, sound, loc]);

  async function toggleSound() {
    const player = audio.current ??= new Audio('/sounds/defcon.mp3');
    setFeedback('');
    player.pause();
    player.currentTime = 0;
    if (sound) { setSound(false); return; }
    // Prime audio permission using a *silent* playback within the user's gesture.
    // Enabling sound must not emit an alert; alerts belong to DEFCON changes.
    player.muted = true;
    try {
      await player.play();
      player.pause();
      player.currentTime = 0;
      player.muted = false;
      setSound(true);
    } catch {
      player.pause();
      player.muted = false;
      setSound(false);
      setFeedback(tr('Zvuk není dostupný. Zkuste ho povolit znovu.', 'Sound unavailable. Try enabling it again.', 'Ton nicht verfügbar. Erneut versuchen.', 'Dźwięk niedostępny. Spróbuj ponownie.'));
    }
  }
  async function toggleFull() {
    setFeedback('');
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (panel.current?.requestFullscreen) await panel.current.requestFullscreen();
      else throw new Error();
    } catch { setFeedback(tr('Použijte celou obrazovku v nabídce prohlížeče.', 'Use the fullscreen option in your browser.', 'Vollbildmodus im Browsermenü verwenden.', 'Użyj trybu pełnoekranowego w menu przeglądarki.')); }
  }

  const isPublic = !team;
  const title = team?.name ?? 'Czech Cybertron';
  const soundLabel = sound ? tr('Vypnout zvuk', 'Mute', 'Stummschalten', 'Wycisz') : tr('Zapnout upozornění na změny DEFCON', 'Enable DEFCON change alerts', 'DEFCON-Alarme aktivieren', 'Włącz alerty DEFCON');
  const fullLabel = full ? tr('Ukončit celou obrazovku', 'Exit fullscreen', 'Vollbild beenden', 'Zakończ pełny ekran') : tr('Celá obrazovka', 'Fullscreen', 'Vollbild', 'Pełny ekran');
  const status = stale ? tr('Spojení přerušeno', 'Disconnected', 'Getrennt', 'Rozłączono') : state ? 'LIVE' : tr('Připojování…', 'Connecting…', 'Verbindung…', 'Łączenie…');
  const unknownLevel = state ? tr('Stupeň neurčen', 'Level not set', 'Stufe nicht festgelegt', 'Nie ustawiono') : stale ? tr('Stav nedostupný', 'State unavailable', 'Status nicht verfügbar', 'Stan niedostępny') : tr('Načítám stav…', 'Loading state…', 'Status wird geladen…', 'Ładowanie stanu…');
  const updated = state?.updatedAt ? new Date(state.updatedAt) : null;
  const iso = now?.toISOString();

  return <main className={styles.board} ref={panel} lang={loc}>
    <header className={`${styles.panel} ${styles.masthead}`}>
      <div className={styles.mastheadLeft}>
        <span>{brand ? brand.masthead ?? `${brand.code} OPS CENTER` : 'PUBLIC SIGNAL'}</span>
        <div className={styles.controls}>
          <Link href={`/events/${eventId}/my-work`} aria-label={tr('Moje práce', 'My work', 'Meine Aufgaben', 'Moja praca')} title={tr('Moje práce', 'My work', 'Meine Aufgaben', 'Moja praca')}><ArrowLeft/></Link>
          <button type="button" aria-pressed={sound} aria-label={soundLabel} title={soundLabel} onClick={toggleSound}>{sound ? <Volume2/> : <VolumeX/>}</button>
          <button type="button" aria-pressed={full} aria-label={fullLabel} title={fullLabel} onClick={toggleFull}>{full ? <Minimize/> : <Maximize/>}</button>
        </div>
      </div>
      <div className={styles.mastheadCenter} title={selectedEvent?.id === eventId ? selectedEvent.name : undefined}>{brand?.mastheadCenter ?? 'CZECHCYBERTRON'}</div>
      <div className={styles.mastheadRight}>
        <time className={styles.localTime} dateTime={iso} title="Europe/Prague">{now ? prague.format(now) : '––.––.–––– ––:––:––'}</time>
        <span className={styles.liveBadge} data-status={stale ? 'offline' : state ? 'live' : 'pending'} role="status"><i/>{status}</span>
      </div>
    </header>

    <div className={`${styles.stage} ${isPublic ? styles.publicStage : ''}`}>
      <section className={`${styles.panel} ${styles.identity}`}>
        <img className={styles.emblem} src={`/brand/teams/${brand?.emblem ?? 'cct.png'}`} alt={brand?.emblem ? title : 'Czech Cybertron'}/>
        <h1 className={styles.identityTitle}>{title}</h1>
        {isPublic && <p className={styles.identitySubtitle}>{tr('Veřejná informační brána', 'Public information gateway', 'Öffentliches Informationsportal', 'Publiczna brama informacyjna')}</p>}
        {(brand?.motto || isPublic) && <p className={styles.identityMotto}>{brand?.motto ?? tr('Aktuální stav, upozornění a veřejný přehled', 'Current status, alerts and public overview', 'Aktueller Stand, Warnungen und Übersicht', 'Aktualny stan, alerty i przegląd')}</p>}
      </section>

      <section className={`${styles.panel} ${styles.defcon}`} aria-label="DEFCON" data-level={state?.level ?? undefined}>
        <div className={styles.label}>CURRENT DEFCON</div>
        <div className={styles.numberWrap}>
          <strong className={styles.number} style={{ color: level?.color }}>{state?.level ?? '—'}</strong>
          <h2 className={styles.stateTitle}>{level && state?.level ? levelLabel(state.level, loc) : unknownLevel}</h2>
        </div>
        <div className={styles.noteWrap}>
          <div className={styles.noteLabel}>NOTE</div>
          <p className={styles.note}>{state?.publicMessage || (state?.initialized ? tr('Bez poznámky.', 'No note.', 'Keine Notiz.', 'Brak notatki.') : '—')}</p>
        </div>
        <div className={styles.footerRow}>
          <div className={styles.updated}>
            {updated && !Number.isNaN(updated.getTime()) ? <time dateTime={updated.toISOString()}>{tr('Aktualizováno', 'Updated', 'Aktualisiert', 'Zaktualizowano')} {prague.format(updated)}</time> : '—'}
            {stale && state && <p className={styles.stale} role="status">{tr('Zobrazen poslední potvrzený stav.', 'Showing the last confirmed state.', 'Letzter bestätigter Stand wird angezeigt.', 'Wyświetlany jest ostatni potwierdzony stan.')}</p>}
          </div>
          <ol className={styles.scale} aria-label={tr('Stupnice DEFCON', 'DEFCON scale', 'DEFCON-Skala', 'Skala DEFCON')}>{([5, 4, 3, 2, 1] as const).map(n =>
            <li key={n} className={styles.segment} data-level={n} aria-current={state?.level === n ? 'true' : undefined}>{n}</li>)}</ol>
        </div>
      </section>
    </div>

    <footer className={`${styles.panel} ${styles.clockStrip}`} aria-label={tr('Světové hodiny', 'World clocks', 'Weltuhren', 'Zegary światowe')}>
      {clocks.map(clock => <article className={styles.clockTile} key={clock.city}>
        <div className={styles.clockCity}>{clock.city}</div>
        <time className={styles.clockTime} dateTime={iso}>{now ? clock.time.format(now) : '––:––:––'}</time>
        <div className={styles.clockDate}>{now ? clock.date.format(now) : '––.––.'}</div>
        <div className={styles.clockZone}>{clock.label}</div>
      </article>)}
    </footer>
    {feedback && <aside className={styles.feedback} role="status">{feedback}
      <button type="button" aria-label={tr('Zavřít', 'Dismiss', 'Schließen', 'Zamknij')} onClick={() => setFeedback('')}><X size={16}/></button></aside>}
  </main>;
}
