'use client';

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Pencil, Plus, RefreshCw, Search, Shield, ShieldOff, X } from 'lucide-react';
import {
  EVENT_PERMISSION_SPECS,
  type EventPermissionScope,
  type MembershipResponse,
  type RoleResponse,
} from '@cyris/contracts';
import { AppShell } from '@/components/layout/AppShell';
import { useEvent } from '@/contexts/EventContext';
import { useAuth } from '@/contexts/AuthContext';
import { TeamRoleReview } from '@/components/admin/TeamRoleReview';
import { AccessCheckerPanel } from '@/components/admin/AccessCheckerPanel';
import { usePreferences } from '@/contexts/PreferencesContext';
import { apiClient } from '@/lib/api-client';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/StateViews';
import {
  rolePermissionKeys,
  roleScopes,
  roleDisplayName,
  roleDisplayDescription,
  roleMatchesSearch,
  permissionsWithinScope,
  permissionDisplay,
} from '@/lib/role-catalog';
import styles from './roles.module.css';

const ALL_SCOPES = ['ALL', 'EVENT', 'UNIT', 'OWN', 'ASSIGNED'] as const;
type ScopeFilter = (typeof ALL_SCOPES)[number];
type RLocale = 'cs' | 'en' | 'de' | 'pl';
function pickLocale(locale?: string): RLocale {
  return locale === 'cs' || locale === 'de' || locale === 'pl' ? locale : 'en';
}

const SCOPE_HUMAN: Record<EventPermissionScope, Record<RLocale, string>> = {
  EVENT: { cs: 'Celá operace', en: 'Whole operation', de: 'Gesamte Operation', pl: 'Cała operacja' },
  UNIT: { cs: 'Tým', en: 'Team', de: 'Team', pl: 'Zespół' },
  OWN: { cs: 'Vlastní', en: 'Own', de: 'Eigene', pl: 'Własne' },
  ASSIGNED: { cs: 'Přidělené', en: 'Assigned', de: 'Zugewiesen', pl: 'Przypisane' },
};

const EXTRA = {
  cs: {
    bcAccess: 'Lidé a přístupy',
    newRole: 'Nová role',
    checkTab: 'Ověřit přístup',
    edit: 'Upravit',
    copy: 'Kopie',
    usedBy: 'Přiřazení',
    save: 'Uložit role',
    create: 'Vytvořit roli',
    saving: 'Ukládám…',
    cancel: 'Zrušit',
    name: 'Název role',
    slug: 'Kód role',
    desc: 'Popis (volitelné)',
    onlyGranted: 'Jen přidělená',
    conflict: 'Roli mezitím upravil jiný správce. Obnovte seznam a zkontrolujte nejnovější verzi.',
    reloadLatest: 'Obnovit nejnovější verzi',
    sharedWarn: (n: number) => `Tuto roli má přiřazenou ${n} uživatelů. Bezpečnější volba je vytvořit kopii.`,
    all: 'Vše',
    clear: 'Vymazat filtry',
  },
  en: {
    bcAccess: 'People & access',
    newRole: 'New role',
    checkTab: 'Check access',
    edit: 'Edit',
    copy: 'Copy',
    usedBy: 'Assignments',
    save: 'Save role',
    create: 'Create role',
    saving: 'Saving…',
    cancel: 'Cancel',
    name: 'Role name',
    slug: 'Role code',
    desc: 'Description (optional)',
    onlyGranted: 'Granted only',
    conflict: 'Another administrator updated this role. Reload to review the latest version.',
    reloadLatest: 'Reload latest version',
    sharedWarn: (n: number) => `This role is assigned ${n} times. Creating a copy is safer.`,
    all: 'All',
    clear: 'Clear filters',
  },
  de: {
    bcAccess: 'Personen & Zugriff',
    newRole: 'Neue Rolle',
    checkTab: 'Zugriff prüfen',
    edit: 'Bearbeiten',
    copy: 'Kopieren',
    usedBy: 'Zuweisungen',
    save: 'Rolle speichern',
    create: 'Rolle erstellen',
    saving: 'Speichere…',
    cancel: 'Abbrechen',
    name: 'Rollenname',
    slug: 'Rollencode',
    desc: 'Beschreibung (optional)',
    onlyGranted: 'Nur vergebene',
    conflict: 'Ein anderer Administrator hat diese Rolle geändert. Neu laden, um die aktuelle Version zu prüfen.',
    reloadLatest: 'Aktuelle Version laden',
    sharedWarn: (n: number) => `Diese Rolle ist ${n}× zugewiesen. Eine Kopie ist sicherer.`,
    all: 'Alle',
    clear: 'Filter zurücksetzen',
  },
  pl: {
    bcAccess: 'Ludzie i dostęp',
    newRole: 'Nowa rola',
    checkTab: 'Sprawdź dostęp',
    edit: 'Edytuj',
    copy: 'Kopia',
    usedBy: 'Przypisania',
    save: 'Zapisz rolę',
    create: 'Utwórz rolę',
    saving: 'Zapisywanie…',
    cancel: 'Anuluj',
    name: 'Nazwa roli',
    slug: 'Kod roli',
    desc: 'Opis (opcjonalnie)',
    onlyGranted: 'Tylko nadane',
    conflict: 'Inny administrator zmodyfikował tę rolę. Odśwież, aby zobaczyć najnowszą wersję.',
    reloadLatest: 'Odśwież najnowszą wersję',
    sharedWarn: (n: number) => `Ta rola ma ${n} przypisań. Bezpieczniej jest utworzyć kopię.`,
    all: 'Wszystkie',
    clear: 'Wyczyść filtry',
  },
} as const;

function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 64);
}

interface RoleEditorState {
  mode: 'create' | 'edit';
  roleId?: string;
  expectedUpdatedAt?: string;
  assignmentCount?: number;
  name: string;
  slug: string;
  description: string;
  /** Map permissionKey -> set of scopes so multi-scope grants are NEVER lost on edit! */
  grants: Map<string, Set<EventPermissionScope>>;
}

export default function AdminRolesPage() {
  const { currentEvent } = useEvent();
  const { t, locale } = usePreferences();
  const { isPlatformAdmin, viewAs, hasPermission } = useAuth();
  const lang = pickLocale(locale);
  const ec = EXTRA[lang];
  const tRef = useRef(t);
  tRef.current = t;

  const eventId = currentEvent?.id;
  const canReview=isPlatformAdmin&&!viewAs;
  const canManage = !viewAs && Boolean(eventId && hasPermission('role.manage', eventId));

  const [section, setSection] = useState<'catalog' | 'review' | 'check'>('catalog');
  const activeSection=canReview?section:'catalog';
  const [expanded, setExpanded] = useState<string | null>(null);
  const [roles, setRoles] = useState<RoleResponse[]>([]);
  const [memberships, setMemberships] = useState<MembershipResponse[]>([]);
  const [units, setUnits] = useState<Array<{ id: string; name: string }>>([]);
  const [loadedEvent, setLoadedEvent] = useState('');
  const [lastLoadedAt, setLastLoadedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const searchField = useRef<HTMLInputElement>(null);
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>('ALL');
  const [revision, setRevision] = useState(0);

  // Role Editor Drawer
  const [editor, setEditor] = useState<RoleEditorState | null>(null);
  const [editorSearch, setEditorSearch] = useState('');
  const [editorOnlyGranted, setEditorOnlyGranted] = useState(false);
  const [editorSaving, setEditorSaving] = useState(false);
  const [editorError, setEditorError] = useState('');
  const [editorConflict, setEditorConflict] = useState(false);

  useEffect(() => {
    setQuery('');
    setScopeFilter('ALL');
    setEditor(null);
  }, [eventId]);

  useEffect(() => {
    if (!eventId) {
      setRoles([]);
      setLoadedEvent('');
      setLoading(false);
      return;
    }
    let alive = true;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setExpanded(null);
    void Promise.all([
      apiClient.getRoles(eventId, controller.signal),
      apiClient.getMemberships(eventId, controller.signal),
      apiClient.getUnits(eventId, controller.signal),
    ])
      .then(([rRes, mRes, uRes]) => {
        if (!alive) return;
        if (!rRes.ok || !Array.isArray(rRes.data)) {
          setError(rRes.error || tRef.current('roles.loadError'));
          return;
        }
        setRoles(rRes.data as RoleResponse[]);
        setMemberships(mRes.ok && Array.isArray(mRes.data) ? mRes.data : []);
        setUnits(uRes.ok && Array.isArray(uRes.data) ? uRes.data.map((u: any) => ({ id: u.id, name: u.name })) : []);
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
      controller.abort();
    };
  }, [currentEvent?.id, revision]);

  function openNewRole() {
    setEditorError('');
    setEditorConflict(false);
    setEditorSearch('');
    setEditorOnlyGranted(false);
    setEditor({
      mode: 'create',
      name: '',
      slug: '',
      description: '',
      grants: new Map(),
    });
  }

  function openCopyRole(role: RoleResponse) {
    const map = new Map<string, Set<EventPermissionScope>>();
    for (const p of role.permissions) {
      if (p.scope === 'PLATFORM') continue;
      const set = map.get(p.permissionKey) ?? new Set<EventPermissionScope>();
      set.add(p.scope as EventPermissionScope);
      map.set(p.permissionKey, set);
    }
    const copyName = `${role.name} (${ec.copy})`;
    setEditorError('');
    setEditorConflict(false);
    setEditorSearch('');
    setEditorOnlyGranted(false);
    setEditor({
      mode: 'create',
      name: copyName,
      slug: slugify(copyName),
      description: role.description ?? '',
      grants: map,
    });
  }

  function openEditRole(role: RoleResponse) {
    const map = new Map<string, Set<EventPermissionScope>>();
    for (const p of role.permissions) {
      if (p.scope === 'PLATFORM') continue;
      const set = map.get(p.permissionKey) ?? new Set<EventPermissionScope>();
      set.add(p.scope as EventPermissionScope);
      map.set(p.permissionKey, set);
    }
    setEditorError('');
    setEditorConflict(false);
    setEditorSearch('');
    setEditorOnlyGranted(false);
    setEditor({
      mode: 'edit',
      roleId: role.id,
      expectedUpdatedAt: role.updatedAt,
      assignmentCount: role.assignmentCount ?? 0,
      name: role.name,
      slug: role.slug,
      description: role.description ?? '',
      grants: map,
    });
  }

  function toggleGrant(permissionKey: string, scope: EventPermissionScope) {
    setEditor((prev) => {
      if (!prev) return prev;
      const next = new Map(prev.grants);
      const set = new Set(next.get(permissionKey) ?? []);
      if (set.has(scope)) set.delete(scope);
      else set.add(scope);
      if (set.size === 0) next.delete(permissionKey);
      else next.set(permissionKey, set);
      return { ...prev, grants: next };
    });
  }

  async function saveEditor(e: React.FormEvent) {
    e.preventDefault();
    if (!eventId || !editor || editorSaving) return;
    setEditorSaving(true);
    setEditorError('');
    setEditorConflict(false);
    const permissions = Array.from(editor.grants.entries()).flatMap(([permissionKey, scopes]) =>
      Array.from(scopes).map((scope) => ({ permissionKey, scope }))
    );
    try {
      if (editor.mode === 'create') {
        const res = await apiClient.createEventRole(eventId, {
          name: editor.name.trim(),
          slug: editor.slug.trim().toLowerCase(),
          description: editor.description.trim() || undefined,
          permissions,
        });
        if (!res.ok) {
          setEditorError(res.error || 'Failed to create role');
          return;
        }
      } else if (editor.roleId) {
        const res = await apiClient.updateEventRole(eventId, editor.roleId, {
          name: editor.name.trim(),
          description: editor.description.trim() || null,
          permissions,
          expectedUpdatedAt: editor.expectedUpdatedAt,
        });
        if (!res.ok) {
          if (res.status === 409 || res.code === 'ROLE_CONFLICT') {
            setEditorConflict(true);
            setEditorError(ec.conflict);
          } else {
            setEditorError(res.error || 'Failed to save role');
          }
          return;
        }
      }
      setEditor(null);
      setRevision((v) => v + 1);
    } finally {
      setEditorSaving(false);
    }
  }

  const records = loadedEvent === eventId ? roles : [];
  const matching = useMemo(() => {
    return records.filter((r) => {
      const grants = permissionsWithinScope(r.permissions, scopeFilter);
      if (scopeFilter !== 'ALL' && grants.length === 0) return false;
      if (!query.trim()) return true;
      const permissionKeys = rolePermissionKeys(grants);
      const scopes = roleScopes(grants);
      return roleMatchesSearch(query, [
        r.name,
        r.slug,
        r.description ?? '',
        roleDisplayDescription(locale, r.slug, r.name, r.description) ?? '',
        roleDisplayName(locale, r.slug, r.name),
        ...permissionKeys,
        ...permissionKeys.map((key) => permissionDisplay(locale, key)),
        ...scopes,
        ...scopes.map((scope) => t('roles.scope.' + scope)),
      ]);
    });
  }, [records, query, scopeFilter, t, locale]);

  const editorSpecs = useMemo(() => {
    const q = editorSearch.trim().toLowerCase();
    return EVENT_PERMISSION_SPECS.filter((spec) => {
      if (editorOnlyGranted && !editor?.grants.has(spec.permissionKey)) return false;
      if (q && !`${spec.labels[lang]} ${spec.permissionKey}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [editorSearch, editorOnlyGranted, editor?.grants, lang]);

  return (
    <AppShell
      title={t('roles.title')}
      breadcrumbs={[
        { label: t('nav.administration'), href: '/admin' },
        { label: ec.bcAccess },
        { label: t('roles.title') },
      ]}
      actions={
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          {lastLoadedAt && loadedEvent === eventId && (
            <small style={{ color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
              {new Date(lastLoadedAt).toLocaleTimeString(locale)}
            </small>
          )}
          <button type="button" className="btn btn-secondary" disabled={!eventId || loading} onClick={() => setRevision((v) => v + 1)}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> {t('action.refresh')}
          </button>
          {canManage && (
            <button type="button" className="btn btn-primary" onClick={openNewRole}>
              <Plus size={14} /> {ec.newRole}
            </button>
          )}
        </div>
      }
    >
      <div style={{ padding: '12px 22px', display: 'grid', gap: '12px' }}>
        <div className="module-section-nav" role="group" aria-label={t('roles.sections')}>
          <button type="button" aria-pressed={activeSection === 'catalog'} onClick={() => setSection('catalog')}>
            {t('roles.catalog')} ({records.length})
          </button>
          {canReview && (
            <button type="button" aria-pressed={activeSection === 'review'} onClick={() => setSection('review')}>
              {t('roles.review')}
            </button>
          )}
          <button type="button" aria-pressed={activeSection === 'check'} onClick={() => setSection('check')}>
            {ec.checkTab}
          </button>
        </div>

        {currentEvent?.id&&canReview&& (
          <div hidden={activeSection !== 'review'}>
            <TeamRoleReview key={currentEvent.id} eventId={currentEvent.id} onApplied={() => setRevision((v) => v + 1)} />
          </div>
        )}

        {activeSection === 'check' && eventId && (
          <AccessCheckerPanel
            eventId={eventId}
            users={memberships.map((m) => ({
              userId: m.userId,
              displayName: m.user?.displayName || m.user?.email || m.userId,
              email: m.user?.email,
            }))}
            units={units}
          />
        )}

        <div hidden={activeSection!=='catalog'} className={styles.catalog}>
          {eventId && (
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '4px 10px', border: '1px solid var(--border-default)', borderRadius: 'var(--radius-sm)', background: 'var(--bg-panel)', minWidth: 'min(300px, 100%)' }}>
                <Search size={14} aria-hidden="true" />
                <input
                  ref={searchField}
                  value={query}
                  maxLength={120}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t('roles.searchHint')}
                  aria-label={t('roles.search')}
                  style={{ border: 0, background: 'transparent', width: '100%', outline: 'none' }}
                />
              </label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }} role="group" aria-label={t('roles.scope')}>
                {ALL_SCOPES.map((scope) => (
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
                    {scope === 'ALL' ? ec.all : t('roles.scope.' + scope)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {loading ? (
            <LoadingState message={t('roles.loading')} />
          ) : !eventId ? (
            <EmptyState icon={<Shield size={25} />} title={t('roles.select')} description={t('roles.selectHelp')} />
          ) : error ? (
            <ErrorState message={error} onRetry={() => setRevision((v) => v + 1)} />
          ) : records.length === 0 ? (
            <EmptyState icon={<ShieldOff size={25} />} title={t('roles.noRoles')} description={t('roles.noRolesHelp')} />
          ) : matching.length === 0 ? (
            <EmptyState icon={<Search size={25} />} title={t('roles.noMatch')} description={t('roles.noMatchHelp')} actionLabel={ec.clear} onAction={() => { setQuery(''); setScopeFilter('ALL'); searchField.current?.focus(); }} />
          ) : (
            <section className={styles.tableWrap} tabIndex={0} aria-label={t('roles.catalog')}>
              <table>
                <thead>
                  <tr>
                    <th scope="col" className={styles.roleColumn}>{t('roles.name')}</th>
                    <th scope="col">{t('roles.scope')}</th>
                    <th scope="col">{ec.usedBy}</th>
                    <th scope="col">{t('roles.grants')}</th>
                    {canManage && <th scope="col" style={{ textAlign: 'right', width: '175px', whiteSpace: 'nowrap' }}></th>}
                  </tr>
                </thead>
                <tbody>
                  {matching.map((role) => {
                    const scopes = roleScopes(role.permissions);
                    const grants = permissionsWithinScope(role.permissions, scopeFilter);
                    const permissions = rolePermissionKeys(grants);
                    const open = expanded === role.id;
                    const description = roleDisplayDescription(locale, role.slug, role.name, role.description);
                    return (
                      <Fragment key={role.id}>
                        <tr>
                          <td>
                            <strong>{roleDisplayName(locale, role.slug, role.name)}</strong>
                            <div className={styles.roleCode}><code>{role.slug}</code></div>
                            {description && <p>{description}</p>}
                          </td>
                          <td>
                            <div className={styles.scopes}>
                              {scopes.length ? scopes.map((scope) => (
                                <span className={styles.scope} key={scope}>{t('roles.scope.' + scope)}</span>
                              )) : <span className={styles.emptyScope}>{t('roles.none')}</span>}
                            </div>
                          </td>
                          <td style={{ fontVariantNumeric: 'tabular-nums' }}>{role.assignmentCount ?? 0}</td>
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
                          {canManage && (
                            <td style={{ whiteSpace: 'nowrap' }}>
                              <div style={{ display: 'inline-flex', gap: '6px', justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                                <button type="button" className="btn btn-secondary" style={{ minHeight: '28px', padding: '2px 9px', fontSize: '12px', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: '4px' }} onClick={() => openCopyRole(role)}>
                                  <Copy size={12} /> {ec.copy}
                                </button>
                                <button type="button" className="btn btn-secondary" style={{ minHeight: '28px', padding: '2px 9px', fontSize: '12px', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: '4px' }} onClick={() => openEditRole(role)}>
                                  <Pencil size={12} /> {ec.edit}
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                        {open && (
                          <tr>
                            <td colSpan={canManage ? 5 : 4} className={styles.expandedCell}>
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
                                    .sort((a, b) => a.permissionKey.localeCompare(b.permissionKey) || a.scope.localeCompare(b.scope))
                                    .map((grant, index) => (
                                      <div className={styles.matrixEntry} key={`${grant.permissionKey}:${grant.scope}:${index}`}>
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
              <footer>{t('roles.displayed')}: {matching.length} / {records.length}</footer>
            </section>
          )}
        </div>
      </div>

      {/* Slide-over Role Editor */}
      {editor && (
        <div
          className="dialog-overlay dialog-overlay-top"
          role="presentation"
          onClick={() => { if (!editorSaving) setEditor(null); }}
          style={{ justifyContent: 'flex-end', padding: 0 }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-label={editor.mode === 'create' ? ec.newRole : ec.edit}
            onSubmit={(e) => void saveEditor(e)}
            onClick={(e) => e.stopPropagation()}
            style={{
              width: 'min(640px, 100vw)',
              height: '100vh',
              background: 'var(--bg-panel)',
              borderLeft: '1px solid var(--border-strong)',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', borderBottom: '1px solid var(--border-default)' }}>
              <strong style={{ fontSize: '15px' }}>{editor.mode === 'create' ? ec.newRole : `${ec.edit}: ${editor.name}`}</strong>
              <button type="button" className="btn btn-ghost" aria-label={ec.cancel} onClick={() => setEditor(null)}><X size={16} /></button>
            </div>
            <div style={{ flex: 1, overflowY: 'auto', padding: '14px 16px', display: 'grid', gap: '12px', alignContent: 'start' }}>
              {editor.mode === 'edit' && (editor.assignmentCount ?? 0) > 1 && (
                <div role="status" style={{ fontSize: '12px', padding: '8px 10px', border: '1px solid var(--status-warning)', borderRadius: '3px', background: 'rgba(152,85,0,0.08)' }}>
                  {ec.sharedWarn(editor.assignmentCount ?? 0)}
                </div>
              )}
              {editorError && (
                <div role="alert" style={{ fontSize: '12.5px', padding: '8px 10px', border: '1px solid var(--status-danger)', borderRadius: '3px', color: 'var(--status-danger)' }}>
                  <div>{editorError}</div>
                  {editorConflict && (
                    <button type="button" className="btn btn-secondary" style={{ marginTop: '6px' }} onClick={() => { setRevision((v) => v + 1); setEditor(null); }}>
                      {ec.reloadLatest}
                    </button>
                  )}
                </div>
              )}
              <div style={{ display: 'grid', gap: '8px', gridTemplateColumns: '1fr 1fr' }}>
                <label style={{ display: 'grid', gap: '3px', fontSize: '12px', fontWeight: 600 }}>
                  {ec.name} *
                  <input
                    type="text"
                    required
                    value={editor.name}
                    onChange={(e) => setEditor((p) => p ? { ...p, name: e.target.value, slug: p.mode === 'create' ? slugify(e.target.value) : p.slug } : p)}
                  />
                </label>
                <label style={{ display: 'grid', gap: '3px', fontSize: '12px', fontWeight: 600 }}>
                  {ec.slug} *
                  <input
                    type="text"
                    required
                    disabled={editor.mode === 'edit'}
                    value={editor.slug}
                    style={{ fontFamily: 'var(--font-mono)' }}
                    onChange={(e) => setEditor((p) => p ? { ...p, slug: e.target.value.toLowerCase() } : p)}
                  />
                </label>
              </div>
              <label style={{ display: 'grid', gap: '3px', fontSize: '12px', fontWeight: 600 }}>
                {ec.desc}
                <input type="text" value={editor.description} onChange={(e) => setEditor((p) => p ? { ...p, description: e.target.value } : p)} />
              </label>

              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                <input type="search" value={editorSearch} onChange={(e) => setEditorSearch(e.target.value)} placeholder={t('roles.searchHint')} style={{ flex: 1, minWidth: '180px' }} />
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}>
                  <input type="checkbox" checked={editorOnlyGranted} onChange={(e) => setEditorOnlyGranted(e.target.checked)} />
                  {ec.onlyGranted}
                </label>
              </div>

              <div style={{ display: 'grid', gap: '4px' }}>
                {editorSpecs.map((spec) => {
                  const held = editor.grants.get(spec.permissionKey);
                  return (
                    <div key={spec.permissionKey} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', padding: '6px 8px', border: '1px solid var(--border-subtle)', borderRadius: '3px', background: held?.size ? 'var(--accent-subtle)' : 'var(--bg-surface)', fontSize: '12px' }}>
                      <div>
                        <strong>{spec.labels[lang]}</strong>
                        <code style={{ display: 'block', fontSize: '10.5px', color: 'var(--text-muted)' }}>{spec.permissionKey}</code>
                      </div>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        {spec.allowedScopes.map((sc) => {
                          const checked = Boolean(held?.has(sc));
                          return (
                            <label key={sc} style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', cursor: 'pointer', fontSize: '11.5px' }}>
                              <input type="checkbox" checked={checked} onChange={() => toggleGrant(spec.permissionKey, sc)} />
                              {SCOPE_HUMAN[sc][lang]}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', padding: '10px 16px', borderTop: '1px solid var(--border-default)' }}>
              <button type="button" className="btn btn-secondary" disabled={editorSaving} onClick={() => setEditor(null)}>{ec.cancel}</button>
              <button type="submit" className="btn btn-primary" disabled={editorSaving || !editor.name.trim() || !editor.slug.trim()}>
                {editorSaving ? ec.saving : editor.mode === 'create' ? ec.create : ec.save}
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
