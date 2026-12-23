'use client';

import React, { useState, useEffect, useRef } from 'react';
import { SideNav } from './SideNav';
import Link from 'next/link';
import { useServiceStatus } from '@/hooks/useServiceStatus';
import { serviceModuleForPath } from '@/lib/service-module-route';
import availabilityStyles from './ServiceAvailability.module.css';
import { TopBar } from './TopBar';
import { CommandPalette } from '../common/CommandPalette';
import { useAuth } from '@/contexts/AuthContext';
import { LoadingState } from '../common/StateViews';
import { usePreferences } from '@/contexts/PreferencesContext';
import { workspaceLabel } from '@/lib/workspace-navigation';
import { usePathname } from 'next/navigation';
import { ViewAsBanner } from './ViewAsBanner';
import { OperationControlNav } from './OperationControlNav';

interface AppShellProps {
  children: React.ReactNode;
  breadcrumbs?: { label: string; href?: string }[];
  title?: React.ReactNode;
  actions?: React.ReactNode;
}

const mobileQuery = '(max-width: 700px)';
const narrowQuery = '(max-width: 1199px)';

function desktopCollapsed(narrow: boolean) {
  try {
    const saved = localStorage.getItem('cyris.sidebar');
    if (saved === 'rail' || saved === 'expanded') return saved === 'rail';
  } catch {}
  return narrow;
}

export function AppShell({ children, breadcrumbs, title, actions }: AppShellProps) {
  const { currentUser, loading, isPlatformAdmin, previewInvalid, viewAs } = useAuth();
  const { t, locale } = usePreferences();
  const pathname = usePathname();
  const { data: services } = useServiceStatus();
  const module = serviceModuleForPath(pathname);
  const readOnly = services?.items.some(item => item.service === module && item.impact === 'READ_ONLY');
  const paddedRoute = /\/(tasks|medical|documents|forensics|court)(\/[^/]+)?$/.test(pathname);
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const localBreadcrumbs = breadcrumbs
    ?.map((item) => ({ ...item, label: workspaceLabel(locale, item.label) }))
    .filter((item) => !uuidRegex.test(item.label.trim()));
  const parentCrumb = localBreadcrumbs && localBreadcrumbs.length > 1 ? localBreadcrumbs[localBreadcrumbs.length - 2] : undefined;
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const mainColumn = useRef<HTMLDivElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const closeDrawer = () => {
    setDrawer(false);
    requestAnimationFrame(() => menuButton.current?.focus());
  };
  const toggleSidebar = () => {
    if (mobile) { if (drawer) closeDrawer(); else setDrawer(true); return; }
    const next = !collapsed;
    setCollapsed(next);
    try { localStorage.setItem('cyris.sidebar', next ? 'rail' : 'expanded'); } catch {}
  };
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [showWorkspaceHelp, setShowWorkspaceHelp] = useState(false);

  // Global ⌘K / Ctrl+K listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        if (currentUser) {
          e.preventDefault();
          setIsSearchOpen((prev) => !prev);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentUser]);

  useEffect(() => {
    const small = window.matchMedia(mobileQuery);
    const narrow = window.matchMedia(narrowQuery);
    const sync = () => {
      setMobile(small.matches);
      setDrawer(false);
      setCollapsed(desktopCollapsed(narrow.matches));
    };
    sync();
    small.addEventListener('change', sync);
    narrow.addEventListener('change', sync);
    return () => { small.removeEventListener('change', sync); narrow.removeEventListener('change', sync); };
  }, []);
  useEffect(() => { setDrawer(false); }, [pathname]);
  useEffect(() => {
    if (!mobile || !drawer) return;
    mainColumn.current?.setAttribute('inert', '');
    const nav = document.getElementById('workspace-nav');
    nav?.querySelector<HTMLButtonElement>('.nav-toggle')?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); closeDrawer(); }
      if (event.key !== 'Tab') return;
      const controls = nav?.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]');
      const first = controls?.[0], last = controls?.[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    window.addEventListener('keydown', handleKey);
    return () => { mainColumn.current?.removeAttribute('inert'); window.removeEventListener('keydown', handleKey); };
  }, [mobile, drawer]);

  // Guard: if unauthenticated in AppShell, immediately redirect to login root
  useEffect(() => {
    if (!loading && !currentUser && !viewAs && !previewInvalid) {
      if (typeof window !== 'undefined') {
        window.location.href = '/';
      }
    }
  }, [loading, currentUser, viewAs, previewInvalid]);

  if (previewInvalid || (!loading && !currentUser && viewAs)) {
    return <div className="preview-unavailable"><ViewAsBanner /></div>;
  }

  const trShell = (csText: string, enText: string, deText: string, plText: string) =>
    locale === 'cs' ? csText : locale === 'de' ? deText : locale === 'pl' ? plText : enText;

  if (loading || !currentUser) {
    return (
      <div style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <LoadingState
          message={
            !currentUser
              ? trShell(
                  'Vyžadováno přihlášení. Přesměrovávám…',
                  'Session required. Redirecting to login...',
                  'Anmeldung erforderlich. Weiterleitung…',
                  'Wymagane logowanie. Przekierowywanie…'
                )
              : trShell(
                  'Ověřuji uživatelskou relaci CYRIS…',
                  'Authenticating CYRIS operator session...',
                  'CYRIS-Sitzung wird überprüft…',
                  'Weryfikacja sesji CYRIS…'
                )
          }
        />
      </div>
    );
  }

  return (
    <div className={`workspace-shell${drawer && mobile ? ' drawer-open' : ''}`}>
      <a
        className="workspace-skip-link"
        href="#workspace-main"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById('workspace-main')?.focus();
        }}
      >
        {trShell('Přejít na hlavní obsah', 'Skip to main content', 'Zum Hauptinhalt springen', 'Przejdź do głównej treści')}
      </a>
      <React.Suspense fallback={<div className="workspace-nav-placeholder" />}><SideNav collapsed={!mobile && collapsed} mobile={mobile} onToggleCollapse={toggleSidebar} onNavigate={() => { if (mobile) closeDrawer(); }} /></React.Suspense>

      {mobile && drawer && (
        <button
          type="button"
          className="nav-scrim"
          tabIndex={-1}
          aria-label={trShell('Zavřít navigaci', 'Close navigation', 'Navigation schließen', 'Zamknij nawigację')}
          onClick={closeDrawer}
        />
      )}
      <div ref={mainColumn} className="workspace-main-column">
        <ViewAsBanner />
        <TopBar menuOpen={mobile && drawer} menuButton={menuButton} onOpenMenu={() => setDrawer(true)} onOpenSearch={() => setIsSearchOpen(true)} breadcrumbs={localBreadcrumbs} />
        <main id="workspace-main" tabIndex={-1} className="workspace-main-sheet">
          {currentUser && !isPlatformAdmin && (
            <div className="workspace-help-bar">
              <button type="button" onClick={() => setShowWorkspaceHelp((value) => !value)} aria-expanded={showWorkspaceHelp}>
                {t('workspace.help')}
              </button>
              {showWorkspaceHelp && (
                <span className="workspace-help-panel" role="note">
                  {t('workspace.helpCopy')}
                </span>
              )}
            </div>
          )}
          {readOnly && services && <div className={availabilityStyles.notice} role="status">
            <strong>{t('serviceStatus.impact.read_only')}</strong>
            <span>
              {trShell(
                'Záznamy můžete prohlížet. Ukládání změn je dočasně nedostupné.',
                'You can view records. Saving changes is temporarily unavailable.',
                'Einträge können angesehen werden. Speichern ist vorübergehend nicht verfügbar.',
                'Możesz przeglądać zapisy. Zapisywanie zmian jest tymczasowo niedostępne.'
              )}
            </span>
            <Link href={`/events/${services.eventId}/service-status`}>{t('serviceStatus.title')}</Link>
          </div>}
          <OperationControlNav />
          {(title || actions || (localBreadcrumbs && localBreadcrumbs.length > 0)) && (
            <div className="workspace-page-header">
              <div className="workspace-page-title">
                {localBreadcrumbs && localBreadcrumbs.length > 0 && (
                  <>
                    <nav
                      className="workspace-inline-breadcrumbs"
                      aria-label={trShell('Drobečková navigace', 'Breadcrumb', 'Pfad', 'Ścieżka')}
                    >
                      {localBreadcrumbs.map((b, i) => (
                        <React.Fragment key={`${b.label}-${i}`}>
                          {i > 0 && <span className="workspace-crumb-sep" aria-hidden="true">/</span>}
                          {b.href && i < localBreadcrumbs.length - 1 ? (
                            <Link href={b.href} className="workspace-crumb-link">{b.label}</Link>
                          ) : (
                            <span className="workspace-crumb-current">{b.label}</span>
                          )}
                        </React.Fragment>
                      ))}
                    </nav>
                    {parentCrumb && (
                      <div className="workspace-mobile-breadcrumbs">
                        {parentCrumb.href ? (
                          <Link href={parentCrumb.href} className="workspace-crumb-back">← {parentCrumb.label}</Link>
                        ) : (
                          <span className="workspace-crumb-back">← {parentCrumb.label}</span>
                        )}
                        <details className="workspace-crumb-trail-menu">
                          <summary>{trShell('Cesta', 'Path', 'Pfad', 'Ścieżka')}</summary>
                          <ol>
                            {localBreadcrumbs.map((b, i) => (
                              <li key={`${b.label}-${i}`}>
                                {b.href && i < localBreadcrumbs.length - 1 ? (
                                  <Link href={b.href}>{b.label}</Link>
                                ) : (
                                  <span>{b.label}</span>
                                )}
                              </li>
                            ))}
                          </ol>
                        </details>
                      </div>
                    )}
                  </>
                )}
                {title && <h1>{typeof title === 'string' ? workspaceLabel(locale, title) : title}</h1>}
              </div>
              {actions && <div className="workspace-page-actions">{actions}</div>}
            </div>
          )}
          <div className={paddedRoute ? 'workspace-content workspace-content-padded' : 'workspace-content'}>{children}</div>
        </main>
      </div>

      <CommandPalette isOpen={isSearchOpen} onClose={() => setIsSearchOpen(false)} />
    </div>
  );
}
