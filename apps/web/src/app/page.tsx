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
import { Shield, ArrowRight, Calendar, AlertCircle, Globe, Eye, EyeOff, ChevronDown } from 'lucide-react';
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

  const { currentUser, loading, login, refreshSession, isPlatformAdmin, logout } = useAuth();
  const { events, selectedEventId, selectEvent, loadingEvents } = useEvent();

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

  useEffect(() => {
    if (!loading && currentUser) {
      if (isPlatformAdmin) router.replace('/admin');
      else if (selectedEventId) router.replace(`/events/${selectedEventId}/my-work`);
    }
  }, [loading, currentUser, selectedEventId, isPlatformAdmin, router]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) return;

    setSubmitting(true);
    setShowPassword(false);
    setLoginError(null);

    const res = ldapProviderId && !teamPage
      ? await apiClient.loginLdap({ providerId: ldapProviderId, username: email.trim(), password })
      : await login({ identifier: email, password });
    if (res.ok && ldapProviderId && !teamPage) await refreshSession();
    if (!res.ok) {
      setLoginError(res.error || label('auth.failed'));
    }
    setSubmitting(false);
  };

  if (loading) {
    return null;
  }

  // If authenticated but no event selected or waiting for redirect
  if (currentUser) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-canvas)' }}>
        <div
          style={{
            width: '480px',
            maxWidth: '92vw',
            background: 'var(--bg-panel)',
            border: '1px solid var(--border-default)',
            borderTop: '3px solid var(--cylab-orange)',
            borderRadius: 'var(--radius-md)',
            padding: '24px',
            boxShadow: '0 2px 10px rgba(0, 0, 0, 0.06)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ width: '8px', height: '8px', background: 'var(--cylab-orange)', borderRadius: '2px' }} />
              <h2 style={{ fontSize: '15px', fontWeight: 600, margin: 0, color: 'var(--text-primary)' }}>{cs ? 'Výběr cvičení' : 'Select an exercise'}</h2>
            </div>
            <button
              type="button"
              onClick={() => void logout()}
              style={{
                fontSize: '11px',
                color: 'var(--text-muted)',
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                padding: '4px 8px',
              }}
              title="Sign out of operator session"
            >
              {cs ? 'Odhlásit se' : 'Sign out'}
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {events.length === 0 ? (
              <div style={{ padding: '24px 16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '13px' }}>
                <Calendar size={28} style={{ margin: '0 auto 8px', color: 'var(--text-dim)', opacity: 0.6 }} />
                <div>{loadingEvents ? (cs ? 'Načítání cvičení…' : 'Loading exercises…') : (cs ? 'Zatím nemáte přidělené cvičení.' : 'You have not been assigned to an exercise yet.')}</div>
                {!isPlatformAdmin && !loadingEvents && <>
                  <p>{cs ? 'Požádejte správce o přiřazení k týmu. Potom obnovte seznam.' : 'Ask your administrator for a team assignment, then refresh the list.'}</p>
                  <button type="button" className="btn btn-secondary" onClick={() => void refreshSession()}>
                    {cs ? 'Obnovit seznam' : 'Refresh list'}
                  </button>
                </>}
                {isPlatformAdmin && (
                  <button
                    type="button"
                    onClick={() => router.push('/admin/events')}
                    className="btn-primary"
                    style={{ marginTop: '12px', fontSize: '12px' }}
                  >
                    Create Initial Event in Admin Console
                  </button>
                )}
              </div>
            ) : (
              events.map((ev) => (
                <Link
                  key={ev.id}
                  href={`/events/${ev.id}/my-work`}
                  onClick={() => selectEvent(ev.id)}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '12px 14px',
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-default)',
                    borderRadius: 'var(--radius-sm)',
                    cursor: 'pointer',
                    textDecoration: 'none',
                    transition: 'border-color 0.15s ease, background-color 0.15s ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.borderColor = 'var(--accent-primary)';
                    e.currentTarget.style.backgroundColor = 'var(--bg-active)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.borderColor = 'var(--border-default)';
                    e.currentTarget.style.backgroundColor = 'var(--bg-surface)';
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600, fontSize: '13px', color: 'var(--text-primary)' }}>{ev.name}</div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>/{ev.slug}</div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <StatusBadge status={ev.status} />
                    <ArrowRight size={14} style={{ color: 'var(--text-muted)' }} />
                  </div>
                </Link>
              ))
            )}
          </div>

          {isPlatformAdmin && (
            <div style={{ marginTop: '16px', paddingTop: '12px', borderTop: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <button
                type="button"
                onClick={() => router.push('/admin')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '12px',
                  fontWeight: 600,
                  color: 'var(--accent-primary)',
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  padding: 0,
                }}
              >
                <Shield size={14} /> Open Platform Administration
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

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
        <footer className="login-footer"><span>CzechCybertron</span><CylabLogo /></footer>
      </section>
    </main>
  );
}
