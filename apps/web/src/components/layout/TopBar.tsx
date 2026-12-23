'use client';

import React, { useEffect, useRef, useState } from 'react';
import styles from './TopBar.module.css';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { useEvent } from '@/contexts/EventContext';
import { usePreferences, type ThemePreference } from '@/contexts/PreferencesContext';
import { Menu, Search, ChevronDown, User, LogOut, Calendar, Shield, Send, Sun, Moon, Monitor } from 'lucide-react';
import { StatusBadge } from '../common/Badges';
import { OperationalHoldSlot } from './EventOperationalHoldNotice';
import { EventSwitcherModal } from './EventSwitcherModal';
import { NotificationCenter } from './NotificationCenter';
import { QuickBroadcastDrawer } from './QuickBroadcastDrawer';
import { SUPPORTED_LOCALES, COMMON_TIMEZONES } from '@/lib/i18n';
import { useReadiness } from '@/contexts/ReadinessContext';
import { workspaceLabel } from '@/lib/workspace-navigation';

const DEFCON_COLORS: Record<number, string> = {
  1: '#d62d2d',
  2: '#ff7a18',
  3: '#f3c53b',
  4: '#3b82f6',
  5: '#29c76f',
};

interface TopBarProps {
  menuOpen: boolean;
  menuButton: React.RefObject<HTMLButtonElement>;
  onOpenMenu: () => void;
  onOpenSearch: () => void;
  breadcrumbs?: { label: string; href?: string }[];
}

export function TopBar({ onOpenSearch, menuButton, menuOpen, onOpenMenu }: TopBarProps) {
  const pathname = usePathname();
  const isAdminRoute = pathname === '/admin' || pathname.startsWith('/admin/');
  const { currentUser, isPlatformAdmin, hasPermission, logout, viewAs } = useAuth();
  const { selectedEvent, events } = useEvent();
  const { locale, timezone, theme, setLocale, setTimezone, setTheme, t } = usePreferences();
  const trBar = (csText: string, enText: string, deText: string, plText: string) =>
    locale === 'cs' ? csText : locale === 'de' ? deText : locale === 'pl' ? plText : enText;
  const [isSwitcherOpen, setIsSwitcherOpen] = useState(false);
  const [quickBroadcastOpen,setQuickBroadcastOpen]=useState(false);
  const canBroadcast=!viewAs && events.some(event=>
    !['CLOSED','ARCHIVED'].includes(event.status) && hasPermission('scenario.manage',event.id));
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  const userMenuRootRef = useRef<HTMLDivElement>(null);
  const userMenuTriggerRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!isUserMenuOpen) return;
    const outside = (event: PointerEvent) => {
      if (!userMenuRootRef.current?.contains(event.target as Node)) setIsUserMenuOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsUserMenuOpen(false);
        userMenuTriggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [isUserMenuOpen]);
  // Fast EXCON access without leaving the current workspace.
  // Requires the same permissions as the toolbar action and never auto-sends.
  useEffect(() => {
    if (!canBroadcast) return;
    const openQuickComposer = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || !event.shiftKey || event.altKey ||
          event.key.toLowerCase() !== 'm' || event.repeat) return;
      event.preventDefault();
      setQuickBroadcastOpen(true);
    };
    window.addEventListener('keydown', openQuickComposer);
    return () => window.removeEventListener('keydown', openQuickComposer);
  }, [canBroadcast]);

  const { snapshot: readiness, stale: readinessStale } = useReadiness();

  return (
    <>
      <header
        className={`app-topbar ${styles.bar}`}
        style={{
          height: 'var(--topbar-height)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 16px',
          flexShrink: 0,
          position: 'relative',
          zIndex: 60,
        }}
      >
        {/* Left: Event Banner & Breadcrumbs */}
        <div className="workspace-topbar-context">
          <button ref={menuButton} type="button" className="mobile-nav-trigger" aria-expanded={menuOpen}
            aria-label={trBar('Otevřít navigaci', 'Open navigation', 'Navigation öffnen', 'Otwórz nawigację')} aria-controls="workspace-nav" onClick={onOpenMenu}><Menu size={19}/></button>
          {selectedEvent ? (
            <React.Fragment>
            <button
              type="button"
              onClick={() => setIsSwitcherOpen(true)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                background: 'transparent',
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-xs)',
                padding: '3px 8px',
                height: '28px',
                cursor: 'pointer',
              }}
              className={`workspace-event-button ${styles.event}`}
              aria-label={selectedEvent.name + ' · ' + t('status.'+selectedEvent.status.toLowerCase().replace(/_([a-z])/g,(_,letter)=>letter.toUpperCase())) + ' · ' + t('topbar.switchEvent')}
              aria-haspopup="dialog" aria-expanded={isSwitcherOpen}
              title={t('topbar.switchEvent')}
            >
              <Calendar size={12} style={{ color: 'var(--accent-active)' }} />
              <span className="workspace-event-name">
                {selectedEvent.name}
              </span>
              <StatusBadge status={selectedEvent.status} />
              <ChevronDown size={11} style={{ color: 'var(--text-muted)' }} />
            </button>

            {!isAdminRoute && readiness && readiness.eventId === selectedEvent.id && (
              <Link
                href={`/events/${readiness.eventId}/command${hasPermission('command.read', readiness.eventId) ? '' : '/wallboard'}`}
                className={`workspace-defcon-indicator ${styles.readiness}`}
                data-stale={readinessStale || !readiness.initialized || !readiness.level}
                title={trBar('Stupeň pohotovosti', 'Readiness level', 'Bereitschaftsstufe', 'Poziom gotowości')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '3px 8px',
                  height: '28px',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-xs)',
                  color: 'var(--text-sidebar)',
                  fontSize: '10px',
                  fontWeight: 700,
                  textDecoration: 'none',
                }}
              >
                <span aria-hidden="true" className={styles.signal} style={{backgroundColor:readinessStale||!readiness.initialized||!readiness.level?'var(--status-warning)':DEFCON_COLORS[readiness.level]}}/>
                {readinessStale ? trBar('DEFCON · neověřeno', 'DEFCON · stale', 'DEFCON · veraltet', 'DEFCON · nieaktualne') : readiness.initialized ? `DEFCON ${readiness.level ?? '?'}` : 'DEFCON ?'}
              </Link>
            )}
            </React.Fragment>
          ) : events.length > 0 ? (
            <button
              type="button"
              onClick={() => setIsSwitcherOpen(true)}
              className={`workspace-event-button ${styles.event}`}
              aria-haspopup="dialog"
              aria-expanded={isSwitcherOpen}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                background: 'transparent',
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-xs)',
                padding: '3px 8px',
                height: '28px',
                cursor: 'pointer',
              }}
            >
              <Calendar size={12} style={{ color: 'var(--accent-active)' }} />
              <span className="workspace-event-name">{t('topbar.noEvent')}</span>
              <ChevronDown size={11} style={{ color: 'var(--text-muted)' }} />
            </button>
          ) : (
            <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{t('topbar.noEvent')}</span>
          )}
        </div>

        {/* Right: Search, Notifications & User Controls */}
        <div className="workspace-topbar-actions">
          <button
            type="button"
            onClick={onOpenSearch}
            className={styles.search}
            aria-label={trBar('Vyhledat v CYRIS', 'Search CYRIS', 'In CYRIS suchen', 'Szukaj w CYRIS')}
            title={t('topbar.search')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '3px 10px',
              height: '30px',
              borderRadius: 'var(--radius-xs)',
              fontSize: '11.5px',
              cursor: 'pointer',
            }}
          >
            <Search size={12} style={{ color: 'var(--accent-active)' }} />
            <span>{trBar('Hledat v CYRIS', 'Search CYRIS', 'In CYRIS suchen', 'Szukaj w CYRIS')}</span>
            <kbd style={{ fontSize: '9px', padding: '1px 4px' }}>⌘K</kbd>
          </button>

          {canBroadcast&&<button type="button" className={`topbar-broadcast-trigger ${styles.broadcast}`}
            aria-label={trBar('Nová zpráva týmům', 'New operational notice', 'Neue Einsatzmeldung', 'Nowy komunikat operacyjny')}
            title={trBar('Odeslat zprávu týmům (⌘/Ctrl + Shift + M)', 'Send operational notice (⌘/Ctrl + Shift + M)', 'Einsatzmeldung senden (⌘/Ctrl + Shift + M)', 'Wyślij komunikat operacyjny (⌘/Ctrl + Shift + M)')}
            aria-haspopup="dialog" aria-expanded={quickBroadcastOpen}
            onClick={()=>setQuickBroadcastOpen(true)}>
            <Send size={14} aria-hidden="true"/>
            <span>{trBar('Nová zpráva', 'New notice', 'Neue Meldung', 'Nowa wiadomość')}</span>
          </button>}

          {/* View As cannot read or change personal notifications; hide them entirely. */}
          {!viewAs && <NotificationCenter />}

          {currentUser && (
            <div ref={userMenuRootRef} style={{ position: 'relative' }}>
              <button
                ref={userMenuTriggerRef}
                type="button"
                onClick={() => setIsUserMenuOpen((p) => !p)}
                aria-haspopup="dialog"
                aria-expanded={isUserMenuOpen}
                className={`workspace-user-button ${styles.account}`}
                aria-label={currentUser.user.displayName || currentUser.user.email}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '3px 8px',
                  height: '28px',
                  background: 'transparent',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-xs)',
                  fontSize: '11px',
                  cursor: 'pointer',
                }}
              >
                <User size={12} style={{ color: 'var(--text-muted)' }} />
                <span className="workspace-user-name">{currentUser.user.displayName || currentUser.user.email}</span>
                <ChevronDown size={10} style={{ color: 'var(--text-muted)' }} />
              </button>

              {isUserMenuOpen && (
                <div
                  style={{
                    position: 'absolute',
                    right: 0,
                    top: 'calc(100% + 6px)',
                    width: '240px',
                    background: 'var(--bg-panel)',
                    border: '1px solid var(--border-strong)',
                    borderRadius: 'var(--radius-sm)',
                    padding: '8px',
                    boxShadow: '0 5px 16px rgba(0, 0, 0, 0.15)',
                    zIndex: 100,
                  }}
                  className="workspace-user-menu"
                  role="dialog"
                  aria-modal={false}
                  aria-label={t('pref.userPreferences')}
                >
                  <div style={{ padding: '4px 8px', borderBottom: '1px solid var(--border-subtle)', marginBottom: '8px' }}>
                    <div style={{ fontWeight: 600, fontSize: '12px', color: 'var(--text-primary)' }}>
                      {currentUser.user.displayName}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{currentUser.user.email}</div>
                  </div>

                  {/* Language Selector */}
                  <div style={{ padding: '4px 8px', marginBottom: '8px' }}>
                    <div style={{ fontSize: '10px', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '4px', textTransform: 'uppercase' }}>
                      {t('pref.language')}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px' }}>
                      {SUPPORTED_LOCALES.map((l) => (
                        <button
                          key={l.code}
                          type="button"
                          aria-pressed={locale===l.code}
                          onClick={() => void setLocale(l.code)}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '4px 6px',
                            background: locale === l.code ? 'var(--accent-subtle)' : 'var(--bg-surface)',
                            border: locale === l.code ? '1px solid var(--accent-active)' : '1px solid var(--border-subtle)',
                            borderRadius: 'var(--radius-xs)',
                            fontSize: '11px',
                            cursor: 'pointer',
                            color: locale === l.code ? 'var(--accent-active)' : 'var(--text-secondary)',
                          }}
                        >
                          <span>{l.flag}</span>
                          <span>{l.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Appearance Theme Selector */}
                  <div style={{ padding: '4px 8px', marginBottom: '8px' }}>
                    <div style={{ fontSize: '10px', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '4px', textTransform: 'uppercase' }}>
                      {t('pref.theme')}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '4px' }}>
                      {(
                        [
                          { value: 'light' as ThemePreference, label: t('pref.themeLight'), Icon: Sun },
                          { value: 'dark' as ThemePreference, label: t('pref.themeDark'), Icon: Moon },
                          { value: 'system' as ThemePreference, label: t('pref.themeSystem'), Icon: Monitor },
                        ]
                      ).map(({ value, label, Icon }) => {
                        const active = theme === value;
                        return (
                          <button
                            key={value}
                            type="button"
                            aria-pressed={active}
                            data-theme-option={value}
                            onClick={() => setTheme(value)}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '4px',
                              padding: '4px 6px',
                              background: active ? 'var(--accent-subtle)' : 'var(--bg-surface)',
                              border: active ? '1px solid var(--accent-active)' : '1px solid var(--border-subtle)',
                              borderRadius: 'var(--radius-xs)',
                              fontSize: '11px',
                              cursor: 'pointer',
                              color: active ? 'var(--accent-active)' : 'var(--text-secondary)',
                            }}
                          >
                            <Icon size={11} aria-hidden="true" />
                            <span>{label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Timezone Selector */}
                  <div style={{ padding: '4px 8px', borderBottom: '1px solid var(--border-subtle)', paddingBottom: '8px', marginBottom: '8px' }}>
                    <div style={{ fontSize: '10px', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '4px', textTransform: 'uppercase' }}>
                      {t('pref.timezone')}
                    </div>
                    <select
                      value={timezone}
                      aria-label={t('pref.timezone')}
                      onChange={(e) => void setTimezone(e.target.value)}
                      style={{
                        width: '100%',
                        fontSize: '11px',
                        padding: '4px 6px',
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 'var(--radius-xs)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      {COMMON_TIMEZONES.map((tz) => (
                        <option key={tz.value} value={tz.value}>
                          {tz.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {isPlatformAdmin && (
                    <div style={{ padding: '0 8px 8px 8px' }}>
                      <Link
                        href="/admin"
                        prefetch={false}
                        onClick={() => setIsUserMenuOpen(false)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          fontSize: '12px',
                          fontWeight: 500,
                          padding: '6px 8px',
                          color: 'var(--accent-primary)',
                          textDecoration: 'none',
                          borderRadius: 'var(--radius-xs)',
                          backgroundColor: 'var(--bg-surface)',
                          border: '1px solid var(--border-subtle)',
                        }}
                      >
                        <Shield size={13} /> {workspaceLabel(locale, 'Platform Administration')}
                      </Link>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => { setLogoutError(false); void logout().catch(() => setLogoutError(true)); }}
                    className="btn-ghost"
                    style={{
                      width: '100%',
                      justifyContent: 'flex-start',
                      fontSize: '12px',
                      padding: '6px 8px',
                      color: 'var(--status-danger)',
                    }}
                  >
                    <LogOut size={13} /> {t('action.signOut')}
                  </button>
                  {logoutError && <p role="alert" style={{ padding: '0 8px', fontSize: 12, color: 'var(--status-danger)' }}>{trBar('Odhlášení se nepodařilo. Zkuste to znovu.', 'Unable to sign out. Please try again.', 'Abmeldung fehlgeschlagen. Bitte erneut versuchen.', 'Nie udało się wylogować. Spróbuj ponownie.')}</p>}
                </div>
              )}
            </div>
          )}
          <OperationalHoldSlot />
        </div>
      </header>

      <QuickBroadcastDrawer open={quickBroadcastOpen} onClose={()=>setQuickBroadcastOpen(false)}/>
      <EventSwitcherModal isOpen={isSwitcherOpen} onClose={() => setIsSwitcherOpen(false)} />
    </>
  );
}
