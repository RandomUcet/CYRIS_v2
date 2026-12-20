'use client';

import React, { useState, useEffect } from 'react';
import { CyrisWordmark, CylabLogo } from '@/components/layout/Brand';
import { SignInArtwork } from '@/components/layout/SignInArtwork';
import { previewTeams, previewTeamEmail } from '@cyris/contracts';
import { usePreferences } from '@/contexts/PreferencesContext';
import { SUPPORTED_LOCALES, translate } from '@/lib/i18n';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { useEvent } from '@/contexts/EventContext';
import { ArrowRight, LogOut, RefreshCw, AlertCircle, Globe, Eye, EyeOff, ChevronDown } from 'lucide-react';
import { StatusBadge } from '@/components/common/Badges';
import { apiClient } from '@/lib/api-client';

export default function RootPage() {
  const router = useRouter();
  const { locale, setLocale } = usePreferences();
  const teamPage = usePathname() === '/login/teams';
  const [languageChosen, setLanguageChosen] = useState(false);
  const [previewEnabled, setPreviewEnabled] = useState(false);
  const preview = teamPage && previewEnabled;
  useEffect(() => {
    if (!teamPage) return;
    let active = true;
    apiClient.getPreviewAccess().then(result => {
      if (!active) return;
      if (result.ok && result.data?.enabled) setPreviewEnabled(true);
      else router.replace('/');
    });
    return () => { active = false; };
  }, [teamPage, router]);
  const cs = locale === 'cs' || (preview && !languageChosen && locale === 'en' && typeof window !== 'undefined' && !window.localStorage.getItem('cyris_locale'));

  const loginLocale = cs ? 'cs' : locale;
  const label = (key: string) => translate(loginLocale, key);

  const { currentUser, loading, login, refreshSession, isPlatformAdmin, viewAs, logout } = useAuth();
  const { events, selectEvent, loadingEvents, eventsLoadError, refreshEvents } = useEvent();
  const [query, setQuery] = useState('');

  // Login form state
  const [email, setEmail] = useState('');
  const [ldapProviderId, setLdapProviderId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [publicProviders, setPublicProviders] = useState<Array<{ id: string; name: string; category: string; displayName: string }>>([]);
  const [systemVersion, setSystemVersion] = useState<string>(
    process.env.NEXT_PUBLIC_CYRIS_VERSION ? `v${process.env.NEXT_PUBLIC_CYRIS_VERSION.replace(/^v/, '')}` : 'v2.0'
  );

  useEffect(() => {
    apiClient
      .getHealth()
      .then((res) => {
        if (res.ok && res.data?.version) {
          setSystemVersion(`v${res.data.version.replace(/^v/, '')}`);
        }
      })
      .catch(() => {});

    apiClient
      .getPublicAuthProviders()
      .then((res) => {
        if (res.ok && res.data) {
          setPublicProviders(res.data);
        }
      })
      .catch(() => {});
  }, []);

  // Single-operation users and scoped previews keep the direct route.
  const assigned = viewAs ? events.filter(event => event.id === viewAs.eventId) : events;
  const directId = !loadingEvents && !eventsLoadError && assigned.length === 1 ? assigned[0]?.id : null;
  const destination = isPlatformAdmin ? '/admin' : directId ? `/events/${directId}/my-work` : null;
  useEffect(() => {
    if (!loading && currentUser && destination) router.replace(destination);
  }, [loading, currentUser, destination, router]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) return;

    setSubmitting(true);
    setShowPassword(false);
    setLoginError(null);

    const res = ldapProviderId && !teamPage
      ? await apiClient.loginLdap({ providerId: ldapProviderId, username: email.trim(), password })
      : await login({ identifier: email, password });
    if (res.ok) {
      setPassword('');
      if (ldapProviderId && !teamPage) await refreshSession();
    } else {
      setLoginError(res.error || label('auth.failed'));
    }
    setSubmitting(false);
  };

  const reloadAssignments = () => {
    void refreshEvents();
    if (!eventsLoadError) void refreshSession();
  };

  const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const search = normalize(query.trim());
  // Keep the API's recency order within each group. Never auto-open a search result.
  const matches = assigned
    .filter(ev => !search || normalize(`${ev.name} ${ev.slug}`).includes(search))
    .sort((a, b) => Number(b.status === 'ACTIVE') - Number(a.status === 'ACTIVE'));
  const pending = loading || (!!currentUser && (loadingEvents || !!destination));

  const ldapProviders = publicProviders.filter(provider => provider.category === 'LDAP');
  const oidcProviders = publicProviders.filter(provider => provider.category === 'OIDC');

  return (
    <main className="login-page" lang={loginLocale}>
      <header className="login-brand">
        <SignInArtwork />
        <CyrisWordmark />
        <div className="login-caption">
          <span lang="en">Cybertron Registry &amp; Intelligence System</span>
          <span>{systemVersion}</span>
        </div>
      </header>
      <section className="login-panel" aria-labelledby="login-title">
        <div className="entry-tools">
          {currentUser && (
            <button type="button" onClick={() => void logout()}>
              <LogOut size={15} aria-hidden="true" />{label('action.signOut')}
            </button>
          )}
          <div className="login-language">
            <Globe size={16} aria-hidden="true" />
            <select aria-label={label('pref.language')} value={loginLocale} disabled={submitting}
              onChange={event => {
                const next = SUPPORTED_LOCALES.find(item => item.code === event.target.value);
                if (!next) return;
                setLanguageChosen(true);
                void setLocale(next.code);
                setLoginError(null);
              }}>
              {SUPPORTED_LOCALES.map(item => <option key={item.code} value={item.code} lang={item.code}>{item.name}</option>)}
            </select>
            <ChevronDown size={14} aria-hidden="true" />
          </div>
        </div>
        {pending ? (
          <div className="login-body" role="status">
            <h1 id="login-title" className="entry-progress">
              {label(loading ? 'entry.session' : destination ? 'entry.opening' : 'events.loading')}
            </h1>
          </div>
        ) : currentUser ? (
          <div className="login-body operation-entry">
            {eventsLoadError || !assigned.length ? (
              <>
                <h1 id="login-title" role={eventsLoadError ? 'alert' : undefined}>
                  {label(eventsLoadError ? 'entry.unavailable' : 'entry.unassigned')}
                </h1>
                {!eventsLoadError && <p>{label('entry.assignmentHint')}</p>}
                <button className="btn-primary" type="button" onClick={reloadAssignments}>
                  {label(eventsLoadError ? 'entry.retry' : 'action.refresh')}<RefreshCw size={17} aria-hidden="true" />
                </button>
              </>
            ) : (
              <>
                <h1 id="login-title">{label('entry.choose')}</h1>
                <input type="search" aria-label={label('events.search')} placeholder={label('events.search')}
                  value={query} onChange={event => setQuery(event.target.value)} />
                {!matches.length ? (
                  <div className="entry-empty">
                    <span role="status">{label('events.noMatch')}</span>
                    <button type="button" onClick={() => setQuery('')}>{label('events.clear')}</button>
                  </div>
                ) : (
                  <ul className="entry-list">
                    {matches.map(ev => (
                      <li key={ev.id}>
                        <Link href={`/events/${ev.id}/my-work`} prefetch={false} onClick={() => selectEvent(ev.id)}>
                          <span><strong>{ev.name}</strong><small>{ev.slug}</small></span>
                          <StatusBadge status={ev.status} />
                          <ArrowRight size={17} aria-hidden="true" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        ) : (
          <div className="login-body">
            <h1 id="login-title">{label('auth.title')}</h1>
            {oidcProviders.map(provider => (
              <a key={provider.id} href={`/api/auth/oidc/${provider.id}/authorize`} className="btn-secondary">
                {label('auth.with')} {provider.displayName}
              </a>
            ))}
            <form onSubmit={handleLogin}>
              {!teamPage && ldapProviders.length > 0 && (
                <label>{label('auth.method')}
                  <select value={ldapProviderId} disabled={submitting} onChange={event => {
                    setLdapProviderId(event.target.value);
                    setEmail('');
                    setShowPassword(false);
                    setPassword('');
                    setLoginError(null);
                  }}>
                    <option value="">{label('auth.local')}</option>
                    {ldapProviders.map(provider => <option key={provider.id} value={provider.id}>LDAP · {provider.displayName}</option>)}
                  </select>
                </label>
              )}
              {preview && (
                <label>{label('auth.team')}
                  <select value={previewTeams.some(team => previewTeamEmail(team.login) === email) ? email : ''}
                    onChange={event => { setEmail(event.target.value); setShowPassword(false); setPassword(''); setLoginError(null); }}
                    disabled={submitting}>
                    <option value="">{label('auth.own')}</option>
                    {previewTeams.map(team => <option key={team.slug} value={previewTeamEmail(team.login)}>{team.name}</option>)}
                  </select>
                </label>
              )}
              <label>{label(ldapProviderId && !teamPage ? 'auth.directory' : 'auth.username')}
                <input name="identifier" autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} required disabled={submitting} />
              </label>
              <div className="login-password">
                <label htmlFor="login-password">{label('auth.password')}</label>
                <input id="login-password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required disabled={submitting} />
                <button type="button" aria-label={label(showPassword ? 'auth.hide' : 'auth.show')}
                  onClick={() => setShowPassword(value => !value)} disabled={submitting}>
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              {preview && previewTeams.some(team => previewTeamEmail(team.login) === email) && (
                <p className="login-hint">{label('auth.hint')} <code>pnpm teams:list</code>.</p>
              )}
              {loginError && <p role="alert" className="login-error"><AlertCircle size={16} />{loginError}</p>}
              <button type="submit" className="btn-primary" disabled={submitting}>
                {label(submitting ? 'auth.pending' : 'auth.signInButton')}<ArrowRight size={19} aria-hidden="true" />
              </button>
            </form>
          </div>
        )}
        <footer className="login-footer"><span>CzechCybertron</span><CylabLogo /></footer>
      </section>
    </main>
  );
}
