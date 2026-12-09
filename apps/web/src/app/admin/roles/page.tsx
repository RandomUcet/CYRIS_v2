'use client';

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, Search, Shield, ShieldOff } from 'lucide-react';
import type { RoleResponse } from '@cyris/contracts';
import layout from '@/components/admin/AdminWorkspace.module.css';
import { AppShell } from '@/components/layout/AppShell';
import { useEvent } from '@/contexts/EventContext';
import { useAuth } from '@/contexts/AuthContext';
import { TeamRoleReview } from '@/components/admin/TeamRoleReview';
import { usePreferences } from '@/contexts/PreferencesContext';
import { apiClient } from '@/lib/api-client';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/StateViews';
import { rolePermissionKeys, roleScopes, roleDisplayName, roleDisplayDescription, roleSearchText, filterRoleGrants, permissionDisplay } from '@/lib/role-catalog';
import styles from './roles.module.css';

const ALL_SCOPES = ['ALL', 'PLATFORM', 'EVENT', 'UNIT', 'OWN', 'ASSIGNED'] as const;
type ScopeFilter = (typeof ALL_SCOPES)[number];

export default function AdminRolesPage() {
  const { currentEvent, events, selectEvent, loadingEvents } = useEvent();
  const { t, locale, formatTime } = usePreferences();
  const tRef = useRef(t);
  tRef.current = t;

  const [expanded, setExpanded] = useState<string | null>(null);
  const { isPlatformAdmin, viewAs } = useAuth();
  const [section, setSection] = useState<'catalog' | 'review'>('catalog');
  const canReview=isPlatformAdmin&&!viewAs;
  const activeSection=canReview?section:'catalog';
  const [roles, setRoles] = useState<RoleResponse[]>([]);
  const [loadedEvent, setLoadedEvent] = useState('');
  const [lastLoadedAt, setLastLoadedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const searchField = useRef<HTMLInputElement>(null);
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>('ALL');
  const [permissionKey, setPermissionKey] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    setQuery('');
    setScopeFilter('ALL');
    setPermissionKey('');
    setExpanded(null);
  }, [currentEvent?.id]);

  function clearFilters() {
    setQuery('');
    setScopeFilter('ALL');
    setPermissionKey('');
    setExpanded(null);
    searchField.current?.focus();
  }

  useEffect(() => {
    let alive = true;
    setRoles([]);
    setLoadedEvent('');
    setError('');
    setExpanded(null);
    if (!currentEvent?.id) {
      setLoading(false);
      return;
    }
    const eventId = currentEvent.id;
    setLoading(true);
    void apiClient
      .getRoles(eventId)
      .then((result) => {
        if (!alive) return;
        if (!result.ok || !Array.isArray(result.data)) {
          setError(result.error || tRef.current('roles.loadError'));
          return;
        }
        setRoles(result.data.filter(role => role.eventId === eventId));
        setLoadedEvent(eventId);
        setLastLoadedAt(new Date().toISOString());
      })
      .catch((err) => {
        if (alive) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [currentEvent?.id, revision]);

  const records = loadedEvent === currentEvent?.id ? roles : [];
  const availableScopes = useMemo(() => {
    const present = new Set<string>();
    for (const r of records) {
      for (const s of roleScopes(r.permissions)) present.add(s);
    }
    return ALL_SCOPES.filter((s) => s === 'ALL' || present.has(s));
  }, [records]);

  const availablePermissions = useMemo(
    () => rolePermissionKeys(records.flatMap(role => role.permissions ?? []))
      .map(key => ({ key, label: permissionDisplay(locale, key) }))
      .sort((a, b) => a.label.localeCompare(b.label, locale) || a.key.localeCompare(b.key)),
    [records, locale],
  );

  const matching = useMemo(() => {
    const text = roleSearchText(query);
    return records.flatMap(role => {
      const grants = filterRoleGrants(role.permissions ?? [], scopeFilter, permissionKey);
      if ((scopeFilter !== 'ALL' || permissionKey) && grants.length === 0) return [];
      if (text) {
        const keys = rolePermissionKeys(grants);
        const scopes = roleScopes(grants);
        const found = [
          role.name,
          role.slug,
          role.description ?? '',
          roleDisplayDescription(locale, role.slug, role.name, role.description) ?? '',
          roleDisplayName(locale, role.slug, role.name),
          ...keys,
          ...keys.map(key => permissionDisplay(locale, key)),
          ...scopes,
          ...scopes.map(scope => t('roles.scope.' + scope)),
        ].some(part => roleSearchText(part).includes(text));
        if (!found) return [];
      }
      return [{ role, grants }];
    });
  }, [records, query, scopeFilter, permissionKey, t, locale]);

  const allLabel = locale === 'cs' ? 'Vše' : locale === 'de' ? 'Alle' : locale === 'pl' ? 'Wszystkie' : 'All';
  const clearLabel = locale === 'cs' ? 'Vymazat filtry' : locale === 'de' ? 'Filter zurücksetzen' : locale === 'pl' ? 'Wyczyść filtry' : 'Clear filters';
  const permissionFilterCopy = {
    cs: { label: 'Konkrétní oprávnění', all: 'Všechna oprávnění' },
    en: { label: 'Specific permission', all: 'All permissions' },
    de: { label: 'Bestimmte Berechtigung', all: 'Alle Berechtigungen' },
    pl: { label: 'Konkretne uprawnienie', all: 'Wszystkie uprawnienia' },
  };
  const filterCopy = permissionFilterCopy[locale as keyof typeof permissionFilterCopy] ?? permissionFilterCopy.en;
  const updatedLabel = locale === 'cs' ? 'Aktualizováno' : locale === 'de' ? 'Aktualisiert' : locale === 'pl' ? 'Zaktualizowano' : 'Updated';

  return (
    <AppShell breadcrumbs={[{ label: t('nav.administration'), href: '/admin' }, { label: t('roles.title') }]}>
      <div className={layout.workspace}>
        <header className={layout.header}>
          <div className={layout.heading}>
            <div>
              <h1>{t('roles.title')}</h1>
              <p>{t('roles.description')}</p>
            </div>
          </div>
          <div className={layout.actions}>
            {lastLoadedAt && loadedEvent === currentEvent?.id && (
              <small style={{ color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                {updatedLabel}: {formatTime(lastLoadedAt)}
              </small>
            )}
            <label htmlFor="admin-role-exercise">
              {t('roles.scope.EVENT')}
              <select
                id="admin-role-exercise"
                aria-label={t('roles.scope.EVENT')}
                value={currentEvent?.id ?? ''}
                onChange={(e) => selectEvent(e.target.value)}
                disabled={loadingEvents || !events.length}
              >
                <option value="" disabled>
                  {t('roles.select')}
                </option>
                {events.map((event) => (
                  <option value={event.id} key={event.id}>
                    {event.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={!currentEvent?.id || loading}
              onClick={() => setRevision((v) => v + 1)}
            >
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
              {t('action.refresh')}
            </button>
          </div>
        </header>
        {canReview && (
          <div className="module-section-nav" role="group" aria-label={t('roles.sections')}>
            <button
              type="button"
              aria-pressed={activeSection === 'catalog'}
              onClick={() => setSection('catalog')}
            >
              {t('roles.catalog')}
            </button>
            <button
              type="button"
              aria-pressed={activeSection === 'review'}
              onClick={() => setSection('review')}
            >
              {t('roles.review')}
            </button>
          </div>
        )}
        {currentEvent?.id&&canReview&& (
          <div hidden={activeSection !== 'review'}>
            <TeamRoleReview
              key={currentEvent.id}
              eventId={currentEvent.id}
              onApplied={() => setRevision((v) => v + 1)}
            />
          </div>
        )}
        {activeSection === 'review' && !currentEvent && (
          <EmptyState title={t('roles.select')} description={t('roles.selectHelp')} />
        )}
        <div hidden={activeSection!=='catalog'} className={styles.catalog}>
          {currentEvent?.id && (
            <div className={styles.summary}>
              <div>
                <span>{t('roles.count')}</span>
                <strong>{loadedEvent === currentEvent.id ? records.length : '—'}</strong>
              </div>
              <div>
                <span>{t('roles.entries')}</span>
                <strong>{loadedEvent === currentEvent.id ? records.reduce((sum, r) => sum + (r.permissions?.length ?? 0), 0) : '—'}</strong>
              </div>
              <label>
                <Search size={15} aria-hidden="true" />
                <input
                  ref={searchField}
                  value={query}
                  maxLength={120}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t('roles.searchHint')}
                  aria-label={t('roles.search')}
                />
              </label>
            </div>
          )}
          {records.length > 0 && (
            <div className={styles.filters}>
              {availablePermissions.length > 0 && (
                <label className={styles.permissionFilter}>
                  {filterCopy.label}
                  <select value={permissionKey} onChange={(e) => {
                    setPermissionKey(e.target.value);
                    setExpanded(null);
                  }}>
                    <option value="">{filterCopy.all}</option>
                    {availablePermissions.map(({ key, label }) => (
                      <option key={key} value={key}>{label === key ? key : label + ' (' + key + ')'}</option>
                    ))}
                  </select>
                </label>
              )}
              {availableScopes.length > 1 && (
                <div className={styles.scopeFilters} role="group" aria-label={t('roles.scope')}>
                  {availableScopes.map((scope) => (
                    <button
                      key={scope}
                      type="button"
                      className="btn btn-secondary"
                      aria-pressed={scopeFilter === scope}
                      style={{
                        minHeight: '30px',
                        fontSize: '12px',
                        padding: '3px 10px',
                        borderColor: scopeFilter === scope ? 'var(--accent-primary)' : undefined,
                        background: scopeFilter === scope ? 'var(--accent-subtle)' : undefined,
                      }}
                      onClick={() => setScopeFilter(scope)}
                    >
                      {scope === 'ALL' ? allLabel : t('roles.scope.' + scope)}
                    </button>
                  ))}
                </div>
              )}
              {matching.length > 0 && Boolean(query || permissionKey || scopeFilter !== 'ALL') && (
                <button type="button" className="btn btn-secondary" onClick={clearFilters}>{clearLabel}</button>
              )}
            </div>
          )}
          {loadingEvents || loading || (currentEvent && !loadedEvent && !error) ? (
            <LoadingState message={t('roles.loading')} />
          ) : !currentEvent ? (
            <EmptyState icon={<Shield size={25} />} title={t('roles.select')} description={t('roles.selectHelp')} />
          ) : error ? (
            <ErrorState message={error} onRetry={() => setRevision((v) => v + 1)} />
          ) : records.length === 0 ? (
            <EmptyState icon={<ShieldOff size={25} />} title={t('roles.noRoles')} description={t('roles.noRolesHelp')} />
          ) : matching.length === 0 ? (
            <EmptyState icon={<Search size={25} />} title={t('roles.noMatch')} description={t('roles.noMatchHelp')} actionLabel={clearLabel} onAction={clearFilters} />
          ) : (
            <section className={styles.tableWrap} tabIndex={0} aria-label={t('roles.catalog')}>
              <table>
                <thead>
                  <tr>
                    <th scope="col" className={styles.roleColumn}>{t('roles.name')}</th>
                    <th scope="col">{t('roles.scope')}</th>
                    <th scope="col">{t('roles.grants')}</th>
                  </tr>
                </thead>
                <tbody>
                  {matching.map(({ role, grants }) => {
                    const scopes = roleScopes(grants);
                    const permissions = rolePermissionKeys(grants);
                    const open = expanded === role.id;
                    const description = roleDisplayDescription(locale, role.slug, role.name, role.description);
                    return (
                      <Fragment key={role.id}>
                        <tr>
                          <td>
                            <strong>{roleDisplayName(locale, role.slug, role.name)}</strong>
                            <div className={styles.roleCode}>
                              <span>{t('roles.code')}: </span><code>{role.slug}</code>
                            </div>
                            {description && <p>{description}</p>}
                          </td>
                          <td>
                            <div className={styles.scopes}>
                              {scopes.length ? (
                                scopes.map((scope) => (
                                  <span className={styles.scope} key={scope}>
                                    {t('roles.scope.' + scope)}
                                  </span>
                                ))
                              ) : (
                                <span className={styles.emptyScope}>{t('roles.none')}</span>
                              )}
                            </div>
                          </td>
                          <td>
                            {permissions.length === 0 ? (
                              <span className={styles.emptyScope}>{t('roles.noPermissions')}</span>
                            ) : (
                              <button
                                type="button"
                                className={styles.expand}
                                aria-expanded={open}
                                aria-controls={open ? 'role-permissions-' + role.id : undefined}
                                onClick={() => setExpanded(open ? null : role.id)}
                              >
                                {t('roles.permissions', { count: permissions.length })}
                              </button>
                            )}
                          </td>
                        </tr>
                        {open && (
                          <tr>
                            <td colSpan={3} className={styles.expandedCell}>
                              <section
                                id={'role-permissions-' + role.id}
                                className={styles.matrix}
                                aria-label={
                                  roleDisplayName(locale, role.slug, role.name) +
                                  ' · ' +
                                  t('roles.permissions', { count: permissions.length }) +
                                  (scopeFilter === 'ALL' ? '' : ' · ' + t('roles.scope.' + scopeFilter))
                                }
                              >
                                <div className={styles.matrixGrid}>
                                  {[...grants]
                                    .sort(
                                      (a, b) =>
                                        a.permissionKey.localeCompare(b.permissionKey) ||
                                        a.scope.localeCompare(b.scope)
                                    )
                                    .map((grant, index) => (
                                      <div
                                        className={styles.matrixEntry}
                                        key={grant.permissionKey + ':' + grant.scope + ':' + index}
                                      >
                                        <div>
                                          <strong>{permissionDisplay(locale, grant.permissionKey)}</strong>
                                          <code>{grant.permissionKey}</code>
                                        </div>
                                        <span>{t('roles.scope.' + grant.scope)}</span>
                                      </div>
                                    ))}
                                </div>
                              </section>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
              <footer>
                {t('roles.displayed')}: {matching.length} / {records.length}
              </footer>
            </section>
          )}
        </div>
      </div>
    </AppShell>
  );
}
