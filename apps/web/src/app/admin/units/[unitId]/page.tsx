'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Shield, Sliders, Users, History, UserMinus, UserPlus } from 'lucide-react';
import { CAPABILITY_CATALOG, type MembershipResponse, type RoleResponse } from '@cyris/contracts';
import { AppShell } from '@/components/layout/AppShell';
import { AccessCheckerPanel } from '@/components/admin/AccessCheckerPanel';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { useEvent } from '@/contexts/EventContext';
import { usePreferences } from '@/contexts/PreferencesContext';

type DetailLocale = 'cs' | 'en' | 'de' | 'pl';
function pickLocale(locale?: string): DetailLocale {
  return locale === 'cs' || locale === 'de' || locale === 'pl' ? locale : 'en';
}

const COPY = {
  cs: {
    bcAdmin: 'Správa', bcAccess: 'Lidé a přístupy', bcTeams: 'Týmy',
    tabs: { members: 'Členové', agendas: 'Agendy', check: 'Ověřit přístup' },
    auditLink: 'Zobrazit v auditu',
    loading: 'Načítám detail týmu…',
    notFound: 'Tým v aktuální operaci nebyl nalezen.',
    saveAgendas: 'Uložit agendy', saving: 'Ukládám…', savedAgendas: 'Agendy uloženy.',
    addMember: 'Přidat člena do týmu', selectMember: 'Vyberte člena operace…',
    removeFromTeam: 'Odebrat z týmu',
    confirmRemove: (name: string, team: string) => `Odebrat ${name} z týmu ${team}? Členství v operaci zůstane zachováno.`,
    rolesInTeam: 'Role v týmu', noRole: 'Bez role',
    noMembers: 'V tomto týmu zatím nejsou žádní členové.',
  },
  en: {
    bcAdmin: 'Admin', bcAccess: 'People & access', bcTeams: 'Teams',
    tabs: { members: 'Members', agendas: 'Agendas', check: 'Check access' },
    auditLink: 'View in audit log',
    loading: 'Loading team detail…',
    notFound: 'Team not found in the current operation.',
    saveAgendas: 'Save agendas', saving: 'Saving…', savedAgendas: 'Agendas saved.',
    addMember: 'Add member to team', selectMember: 'Select operation member…',
    removeFromTeam: 'Remove from team',
    confirmRemove: (name: string, team: string) => `Remove ${name} from team ${team}? Operation membership will be kept.`,
    rolesInTeam: 'Roles in team', noRole: 'No role',
    noMembers: 'No members in this team yet.',
  },
  de: {
    bcAdmin: 'Verwaltung', bcAccess: 'Personen & Zugriff', bcTeams: 'Teams',
    tabs: { members: 'Mitglieder', agendas: 'Agenden', check: 'Zugriff prüfen' },
    auditLink: 'Im Prüfprotokoll öffnen',
    loading: 'Lade Teamdetails…',
    notFound: 'Team in der aktuellen Operation nicht gefunden.',
    saveAgendas: 'Agenden speichern', saving: 'Speichere…', savedAgendas: 'Agenden gespeichert.',
    addMember: 'Mitglied hinzufügen', selectMember: 'Mitglied wählen…',
    removeFromTeam: 'Aus Team entfernen',
    confirmRemove: (name: string, team: string) => `${name} aus Team ${team} entfernen? Die Mitgliedschaft in der Operation bleibt erhalten.`,
    rolesInTeam: 'Rollen im Team', noRole: 'Keine Rolle',
    noMembers: 'Noch keine Mitglieder in diesem Team.',
  },
  pl: {
    bcAdmin: 'Administracja', bcAccess: 'Ludzie i dostęp', bcTeams: 'Zespoły',
    tabs: { members: 'Członkowie', agendas: 'Agendy', check: 'Sprawdź dostęp' },
    auditLink: 'Zobacz w audycie',
    loading: 'Ładowanie szczegółów zespołu…',
    notFound: 'Nie znaleziono zespołu w bieżącej operacji.',
    saveAgendas: 'Zapisz agendy', saving: 'Zapisywanie…', savedAgendas: 'Agendy zapisane.',
    addMember: 'Dodaj członka do zespołu', selectMember: 'Wybierz członka operacji…',
    removeFromTeam: 'Usuń z zespołu',
    confirmRemove: (name: string, team: string) => `Usunąć ${name} z zespołu ${team}? Członkostwo w operacji pozostanie.`,
    rolesInTeam: 'Role w zespole', noRole: 'Bez roli',
    noMembers: 'Brak członków w tym zespole.',
  },
} as const;

export default function UnitDetailPage() {
  const params = useParams<{ unitId: string }>();
  const unitId = params.unitId;
  const { currentEvent, refreshWorkspace } = useEvent();
  const { hasPermission, viewAs } = useAuth();
  const { locale } = usePreferences();
  const lang = pickLocale(locale);
  const c = COPY[lang];

  const eventId = currentEvent?.id;
  const canManage = !viewAs && Boolean(eventId && hasPermission('unit.manage', eventId));

  const [tab, setTab] = useState<'members' | 'agendas' | 'check'>('members');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [unit, setUnit] = useState<{ id: string; name: string; slug: string; description?: string; capabilities?: string[] } | null>(null);
  const [allUnits, setAllUnits] = useState<Array<{ id: string; name: string }>>([]);
  const [memberships, setMemberships] = useState<MembershipResponse[]>([]);
  const [roles, setRoles] = useState<RoleResponse[]>([]);
  const [selectedCaps, setSelectedCaps] = useState<string[]>([]);
  const [savingCaps, setSavingCaps] = useState(false);
  const [addMemId, setAddMemId] = useState('');
  const [busyMem, setBusyMem] = useState(false);

  const loadData = useCallback(async () => {
    if (!eventId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const [uRes, mRes, rRes] = await Promise.all([
        apiClient.getUnits(eventId),
        apiClient.getMemberships(eventId),
        apiClient.getRoles(eventId),
      ]);
      if (!uRes.ok) {
        setError(uRes.error || c.loading);
        return;
      }
      const list = Array.isArray(uRes.data) ? uRes.data : [];
      setAllUnits(list.map((u: any) => ({ id: u.id, name: u.name })));
      const found = list.find((u: any) => u.id === unitId) ?? null;
      setUnit(found);
      setSelectedCaps(found?.capabilities ?? []);
      setMemberships(mRes.ok && Array.isArray(mRes.data) ? mRes.data : []);
      setRoles(rRes.ok && Array.isArray(rRes.data) ? (rRes.data as RoleResponse[]) : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : c.loading);
    } finally {
      setLoading(false);
    }
  }, [eventId, unitId, c.loading]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const teamMembers = memberships.filter((m) => m.units.some((u) => u.id === unitId));
  const eligibleToAdd = memberships.filter((m) => m.status === 'ACTIVE' && !m.units.some((u) => u.id === unitId));

  async function saveAgendas() {
    if (!eventId || !unit || savingCaps) return;
    setSavingCaps(true);
    setNotice('');
    setError('');
    const res = await apiClient.setUnitCapabilities(eventId, unit.id, selectedCaps);
    setSavingCaps(false);
    if (!res.ok) {
      setError(res.error || 'Failed to save agendas');
      return;
    }
    setNotice(c.savedAgendas);
    await loadData();
    await refreshWorkspace();
  }

  async function handleAddMember() {
    if (!eventId || !unit || !addMemId || busyMem) return;
    setBusyMem(true);
    setError('');
    const res = await apiClient.assignMembershipToUnit(eventId, unit.id, addMemId);
    setBusyMem(false);
    if (!res.ok) {
      setError(res.error || 'Failed to add member');
      return;
    }
    setAddMemId('');
    await loadData();
  }

  async function handleRemoveMember(m: MembershipResponse) {
    if (!eventId || !unit || busyMem) return;
    const name = m.user?.displayName || m.user?.email || m.userId;
    if (!window.confirm(c.confirmRemove(name, unit.name))) return;
    setBusyMem(true);
    setError('');
    const res = await apiClient.removeUnitMembership(eventId, unit.id, m.id);
    setBusyMem(false);
    if (!res.ok) {
      setError(res.error || 'Failed to remove member');
      return;
    }
    await loadData();
  }

  const breadcrumbs = [
    { label: c.bcAdmin, href: '/admin' },
    { label: c.bcAccess },
    { label: c.bcTeams, href: '/admin/units' },
    { label: unit?.name ?? '' },
  ].filter((b) => b.label);

  return (
    <AppShell
      title={unit?.name ?? c.bcTeams}
      breadcrumbs={breadcrumbs}
      actions={
        eventId && unit ? (
          <Link
            href={`/admin/audit?eventId=${encodeURIComponent(eventId)}&resourceType=unit&resourceId=${encodeURIComponent(unit.id)}`}
            className="btn btn-secondary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          >
            <History size={14} /> {c.auditLink}
          </Link>
        ) : undefined
      }
    >
      <div style={{ padding: '14px 22px', display: 'grid', gap: '14px', maxWidth: '1100px' }}>
        {loading ? (
          <LoadingState message={c.loading} />
        ) : error ? (
          <ErrorState message={error} onRetry={() => void loadData()} />
        ) : !unit ? (
          <EmptyState title={c.notFound} />
        ) : (
          <>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
              <code>{unit.slug}</code>
              {unit.description && <span>{unit.description}</span>}
              <span>{roles.length} roles</span>
            </div>

            {notice && <p role="status" style={{ margin: 0, color: 'var(--status-success)', fontSize: '12.5px' }}>{notice}</p>}

            <div className="module-section-nav" role="group">
              <button type="button" aria-pressed={tab === 'members'} onClick={() => setTab('members')}>
                <Users size={13} /> {c.tabs.members} ({teamMembers.length})
              </button>
              <button type="button" aria-pressed={tab === 'agendas'} onClick={() => setTab('agendas')}>
                <Sliders size={13} /> {c.tabs.agendas} ({selectedCaps.length})
              </button>
              <button type="button" aria-pressed={tab === 'check'} onClick={() => setTab('check')}>
                <Shield size={13} /> {c.tabs.check}
              </button>
            </div>

            {tab === 'members' && (
              <section style={{ display: 'grid', gap: '12px' }}>
                {canManage && eligibleToAdd.length > 0 && (
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                    <select value={addMemId} onChange={(e) => setAddMemId(e.target.value)}>
                      <option value="">{c.selectMember}</option>
                      {eligibleToAdd.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.user?.displayName || m.user?.email} ({m.user?.email})
                        </option>
                      ))}
                    </select>
                    <button type="button" className="btn btn-primary" disabled={!addMemId || busyMem} onClick={() => void handleAddMember()}>
                      <UserPlus size={14} /> {c.addMember}
                    </button>
                  </div>
                )}

                {teamMembers.length === 0 ? (
                  <EmptyState title={c.noMembers} />
                ) : (
                  <div style={{ border: '1px solid var(--border-default)', borderRadius: '4px', overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                      <thead>
                        <tr style={{ background: 'var(--bg-surface)', textAlign: 'left', borderBottom: '1px solid var(--border-default)' }}>
                          <th style={{ padding: '8px 12px' }}>{c.tabs.members}</th>
                          <th style={{ padding: '8px 12px' }}>{c.rolesInTeam}</th>
                          <th style={{ padding: '8px 12px', textAlign: 'right' }}></th>
                        </tr>
                      </thead>
                      <tbody>
                        {teamMembers.map((m) => {
                          const relevantRoles = m.roles.filter((r) => !r.unitId || r.unitId === unit.id);
                          return (
                            <tr key={m.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                              <td style={{ padding: '8px 12px' }}>
                                <strong>{m.user?.displayName || m.user?.email}</strong>
                                <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>{m.user?.email}</div>
                              </td>
                              <td style={{ padding: '8px 12px' }}>
                                {relevantRoles.length
                                  ? relevantRoles.map((r) => r.name).join(', ')
                                  : <span style={{ color: 'var(--text-muted)' }}>{c.noRole}</span>}
                              </td>
                              <td style={{ padding: '8px 12px', textAlign: 'right' }}>
                                {canManage && (
                                  <button
                                    type="button"
                                    className="btn btn-secondary"
                                    disabled={busyMem}
                                    onClick={() => void handleRemoveMember(m)}
                                  >
                                    <UserMinus size={13} /> {c.removeFromTeam}
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            {tab === 'agendas' && (
              <section style={{ display: 'grid', gap: '12px' }}>
                <div style={{ display: 'grid', gap: '6px', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' }}>
                  {CAPABILITY_CATALOG.map((cap) => {
                    const checked = selectedCaps.includes(cap.key);
                    return (
                      <label
                        key={cap.key}
                        style={{
                          display: 'flex',
                          gap: '8px',
                          alignItems: 'flex-start',
                          padding: '8px 10px',
                          border: checked ? '1px solid var(--accent-primary)' : '1px solid var(--border-subtle)',
                          background: checked ? 'var(--accent-subtle)' : 'var(--bg-surface)',
                          borderRadius: '3px',
                          cursor: canManage ? 'pointer' : 'default',
                          fontSize: '12.5px',
                        }}
                      >
                        <input
                          type="checkbox"
                          disabled={!canManage}
                          checked={checked}
                          onChange={() =>
                            setSelectedCaps((prev) =>
                              prev.includes(cap.key) ? prev.filter((k) => k !== cap.key) : [...prev, cap.key]
                            )
                          }
                        />
                        <span>
                          <strong>{cap.name}</strong>
                          <small style={{ display: 'block', color: 'var(--text-secondary)', fontSize: '11px' }}>{cap.description}</small>
                        </span>
                      </label>
                    );
                  })}
                </div>
                {canManage && (
                  <div>
                    <button type="button" className="btn btn-primary" disabled={savingCaps} onClick={() => void saveAgendas()}>
                      {savingCaps ? c.saving : c.saveAgendas}
                    </button>
                  </div>
                )}
              </section>
            )}

            {tab === 'check' && eventId && (
              <AccessCheckerPanel
                eventId={eventId}
                users={memberships.map((m) => ({
                  userId: m.userId,
                  displayName: m.user?.displayName || m.user?.email || m.userId,
                  email: m.user?.email,
                }))}
                units={allUnits}
                defaultUnitId={unit.id}
              />
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
