'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Eye, History, RefreshCw, Search, Shield, Users, UserMinus, X } from 'lucide-react';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import type { EffectiveUserAccessResponse, MembershipResponse, RoleResponse } from '@cyris/contracts';
import { AccessCheckerPanel } from '@/components/admin/AccessCheckerPanel';
import { LdapTeamAssignments } from '@/components/admin/LdapTeamAssignments';
import { PlatformAdministrators } from '@/components/admin/PlatformAdministrators';
import { AdminAccountsManager } from '@/components/admin/AdminAccountsManager';
import { TeamPreviewAccess } from '@/components/admin/TeamPreviewAccess';
import { AppShell } from '@/components/layout/AppShell';
import { DataTable, type Column } from '@/components/common/DataTable';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import { filterRoster, rosterCounts, rosterIdentityLabel, rosterRoleLabels, rosterStatus, type RosterStatusFilter } from '@/lib/admin-roster';
import { roleDisplayName } from '@/lib/role-catalog';
import { saveViewAs } from '@/lib/view-as';
import { useAuth } from '@/contexts/AuthContext';
import { useEvent } from '@/contexts/EventContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { getAdminUsersCopy } from './admin-users-copy';
import styles from './roster-actions.module.css';

export default function AdminUsersPage() {
  const { currentUser, isPlatformAdmin, hasPermission, viewAs, refreshSession } = useAuth();
  const { currentEvent, events, selectEvent, loadingEvents } = useEvent();
  const { formatDate, formatTime, locale, t } = usePreferences();
  const copy = getAdminUsersCopy(locale);
  const copyRef = useRef(copy);
  copyRef.current = copy;

  const [tab, setTab] = useState<'participants' | 'accounts' | 'ldap' | 'admins'>('participants');
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get('tab');
    if (!isPlatformAdmin) {
      setTab('participants');
      return;
    }
    if (requested === 'participants' || requested === 'accounts' || requested === 'ldap' || requested === 'admins') setTab(requested);
  }, [isPlatformAdmin]);
  function switchTab(next: 'participants' | 'accounts' | 'ldap' | 'admins') {
    setTab(next);
    const url = new URL(window.location.href);
    url.searchParams.set('tab',next);
    window.history.replaceState(null, '', url.pathname + url.search);
  }
  const [target, setTarget] = useState<MembershipResponse | null>(null);
  const [roleTarget, setRoleTarget] = useState<MembershipResponse | null>(null);
  const [detailMember, setDetailMember] = useState<MembershipResponse | null>(null);
  const [detailTab, setDetailTab] = useState<'account' | 'membership' | 'access' | 'history'>('access');
  const [effectiveAccess, setEffectiveAccess] = useState<EffectiveUserAccessResponse | null>(null);
  const [effectiveLoading, setEffectiveLoading] = useState(false);
  const [effectiveError, setEffectiveError] = useState('');
  const [roleSelection, setRoleSelection] = useState('');
  const [roleUnit, setRoleUnit] = useState('');
  const [roleCatalog, setRoleCatalog] = useState<RoleResponse[]>([]);
  const [roleCatalogError, setRoleCatalogError] = useState('');
  const [roleCatalogLoading, setRoleCatalogLoading] = useState(false);
  const [reason, setReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    message: string;
    onConfirm: () => Promise<boolean>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmError, setConfirmError] = useState('');
  const confirmLockRef = useRef(false);
  const [query, setQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [roleFilter, setRoleFilter] = useState('');
  const [status, setStatus] = useState<RosterStatusFilter>('ALL');
  const [team, setTeam] = useState('ALL');
  const [revision, setRevision] = useState(0);
  const [starting, setStarting] = useState<string | null>(null);
  const [activating, setActivating] = useState<string | null>(null);
  const rosterReadGranted = Boolean(currentEvent && hasPermission('membership.read', currentEvent.id));
  const scopeKey = JSON.stringify([currentUser?.user.id, currentEvent?.id, isPlatformAdmin, viewAs?.id, rosterReadGranted]);
  const scopeRef = useRef({ key: scopeKey, generation: 0 });
  if (scopeRef.current.key !== scopeKey) scopeRef.current = { key: scopeKey, generation: scopeRef.current.generation + 1 };
  const scope = scopeRef.current;
  const [snapshot, setSnapshot] = useState<{
    scope: typeof scope; members: MembershipResponse[]; loadedAt: string;
  } | null>(null);
  const [settled, setSettled] = useState<{
    scope: typeof scope; revision: number; error: string | null;
  } | null>(null);
  const scopedSnapshot = snapshot?.scope === scope ? snapshot : null;
  const result = settled?.scope === scope && settled.revision === revision ? settled : null;
  const loading = Boolean(currentEvent && !result);
  const error = result?.error;
  const rosterReady = Boolean(result && !error && scopedSnapshot);
  const scopedMembers = scopedSnapshot?.members ?? [];
  const operationRef = useRef<symbol | null>(null);
  const beginOperation = () => {
    if (operationRef.current) return null;
    const token = Symbol();
    operationRef.current = token;
    return token;
  };
  const finishOperation = (token: symbol) => {
    if (operationRef.current === token) operationRef.current = null;
  };

  useEffect(() => {
    let cancelled = false;
    setTarget(null);
    setRoleTarget(null);
    setActionError(null);
    if (!currentEvent || tab !== 'participants' || !currentUser || viewAs) {
      setSnapshot(null);
      setSettled(null);
      return;
    }
    const controller = new AbortController();
    const isCurrent = () => !cancelled && scopeRef.current === scope;
    const finishFailure = (message: string, keepSnapshot: boolean) => {
      if (!isCurrent()) return;
      if (!keepSnapshot) {
        setSnapshot(null);
        setQuery('');
        setStatus('ALL');
        setTeam('ALL');
        setRoleFilter('');
      }
      setSettled({ scope, revision, error: message });
    };
    void apiClient.getMemberships(currentEvent.id, controller.signal).then((res) => {
      if (!isCurrent()) return;
      if (res.ok && Array.isArray(res.data)) {
        setSnapshot({
          scope,
          members: res.data.filter((member) => member.eventId === currentEvent.id),
          loadedAt: new Date().toISOString(),
        });
        setSettled({ scope, revision, error: null });
      } else {
        const transient = res.status !== undefined && res.status >= 500 && res.status < 600;
        finishFailure(res.error || copyRef.current.loadMembersError, transient);
      }
    }).catch(() => finishFailure(copyRef.current.membersUnavailable, false));
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [currentEvent?.id, revision, scope, tab]);
  useEffect(() => {
    setTeam('ALL');
    setQuery('');
    setStatus('ALL');
  }, [scope]);
  useEffect(() => setRoleFilter(''), [scope, locale]);

  const [commandRole, setCommandRole] = useState<{ id: string; eventId: string } | null>(null);
  const [changingRole, setChangingRole] = useState(false);
  const eventId = currentEvent?.id;
  const canManageRoles = Boolean(
    !viewAs &&
      eventId &&
      hasPermission('role.manage', eventId) &&
      hasPermission('role.read', eventId) &&
      !['CLOSED', 'ARCHIVED'].includes(currentEvent?.status ?? '')
  );
  const canManageCommand = canManageRoles && currentEvent?.slug !== 'cyris-team-preview';
  useDialogAccessibility(Boolean(roleTarget && rosterReady && canManageRoles), () => {
    if (!changingRole) setRoleTarget(null);
  });
  useDialogAccessibility(Boolean(detailMember), () => {
    setDetailMember(null);
  });
  useEffect(() => {
    if (!detailMember || !eventId) {
      setEffectiveAccess(null);
      setEffectiveError('');
      return;
    }
    let alive = true;
    const controller = new AbortController();
    setEffectiveLoading(true);
    setEffectiveError('');
    void apiClient
      .getEffectiveUserAccess(eventId, detailMember.userId, controller.signal)
      .then((res) => {
        if (!alive) return;
        if (res.ok && res.data) setEffectiveAccess(res.data);
        else setEffectiveError(res.error || 'Failed to load access summary');
      })
      .catch((err) => {
        if (alive && !controller.signal.aborted) setEffectiveError(err instanceof Error ? err.message : 'Network error');
      })
      .finally(() => {
        if (alive) setEffectiveLoading(false);
      });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [detailMember, eventId, revision]);
  useDialogAccessibility(Boolean(confirmDialog), () => {
    if (!confirmBusy && !changingRole && !activating) {
      setConfirmDialog(null);
      setConfirmError('');
    }
  });
  useEffect(() => {
    let active = true;
    setCommandRole(null);
    setRoleCatalog([]);
    setRoleCatalogError('');
    setRoleCatalogLoading(false);
    const controller = new AbortController();
    if (eventId && canManageRoles && tab === 'participants' && !viewAs) {
      setRoleCatalogLoading(true);
      void apiClient
        .getRoles(eventId, controller.signal)
        .then((response) => {
          if (!active || scopeRef.current !== scope) return;
          if (!response.ok || !response.data) {
            setRoleCatalogError(response.error || copyRef.current.loadRolesError);
            return;
          }
          const catalog = (response.data as RoleResponse[]).filter(role=>role.eventId===eventId);
          setRoleCatalog(catalog);
          const role = catalog.find((role) => role.slug === 'exercise-command');
          if (canManageCommand && role) setCommandRole({ id: role.id, eventId });
        })
        .catch(() => {
          if (active && scopeRef.current === scope) setRoleCatalogError(copyRef.current.loadRolesError);
        })
        .finally(() => {
          if (active && scopeRef.current === scope) setRoleCatalogLoading(false);
        });
    }
    return () => {
      active = false;
      controller.abort();
    };
  }, [canManageRoles, canManageCommand, eventId, scope, tab, revision]);
  const mutationBusy = Boolean(starting || activating || changingRole);

  function openRoleManager(member: MembershipResponse) {
    if (!canManageRoles || !rosterReady || mutationBusy || member.eventId !== eventId) return;
    setRoleSelection('');
    setRoleUnit('');
    setActionError(null);
    setRoleTarget(member);
  }

  const selectedRole = roleCatalog.find((role) => role.id === roleSelection);
  const duplicateGrant = Boolean(
    roleTarget?.roles.some((role) => role.id === roleSelection && (role.unitId || '') === roleUnit)
  );
  const canAssignRole = Boolean(
    roleTarget &&
      roleTarget.status === 'ACTIVE' &&
      roleTarget.user?.status === 'ACTIVE' &&
      selectedRole &&
      !duplicateGrant &&
      (!roleUnit || roleTarget.units.some((unit) => unit.id === roleUnit))
  );
  async function executeMemberRoleChange(assignmentId?: string): Promise<boolean> {
    if (!roleTarget || !canManageRoles || !rosterReady || mutationBusy || roleTarget.eventId !== eventId || scopeRef.current !== scope) return false;
    if (assignmentId ? !roleTarget.roles.some(role=>role.assignmentId===assignmentId) : !canAssignRole) return false;
    const token = beginOperation();
    if (!token) return false;
    setChangingRole(true);
    setActionError(null);
    setConfirmError('');
    try {
      const result = assignmentId
        ? await apiClient.revokeRole(roleTarget.eventId, assignmentId)
        : await apiClient.assignRole(roleTarget.eventId, { roleId: roleSelection, membershipId:roleTarget.id,unitId:roleUnit||undefined });
      if (scopeRef.current !== scope) return false;
      if (!result.ok) throw new Error(result.error || copy.roleUpdateFailed);
      setRoleTarget(null);
      setRevision((value) => value + 1);
      if(roleTarget.userId===currentUser?.user.id)void refreshSession();
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : copy.roleUpdateFailed;
      if (scopeRef.current === scope) {
        setActionError(msg);
        if (assignmentId) setConfirmError(msg);
      }
      return false;
    } finally {
      finishOperation(token);
      setChangingRole(false);
    }
  }

  function changeMemberRole(assignmentId?: string) {
    if (!roleTarget || !canManageRoles || !rosterReady || mutationBusy || roleTarget.eventId !== eventId || scopeRef.current !== scope) return;
    if (assignmentId ? !roleTarget.roles.some(role=>role.assignmentId===assignmentId) : !canAssignRole) return;
    if (assignmentId) {
      setConfirmError('');
      setConfirmDialog({
        message: copy.confirmRevokeRole,
        onConfirm: () => executeMemberRoleChange(assignmentId),
      });
      return;
    }
    void executeMemberRoleChange();
  }

  function commandControl(member: MembershipResponse) {
    if (!rosterReady || !canManageCommand || !commandRole || commandRole.eventId !== member.eventId || ['CLOSED', 'ARCHIVED'].includes(currentEvent?.status ?? '')) return null;
    const grant = member.roles.find((role) => role.id === commandRole.id && !role.unitId);
    if (!grant && (!member.units.some((unit) => unit.slug === 'juniorsky-krizovy-stab') || member.status !== 'ACTIVE' || member.user?.status !== 'ACTIVE')) return null;
    const label = grant ? copy.removeCommandRole : copy.grantCommandRole;
    function requestRoleChange() {
      if (mutationBusy || !commandRole || member.eventId !== eventId || scopeRef.current !== scope) return;
      const targetName = rosterIdentityLabel(member.user, copy.unnamedAccount);
      const operation = grant ? copy.confirmRevokeCommand : copy.confirmGrantCommand;
      setConfirmError('');
      setConfirmDialog({
        message: operation + targetName + ' · ' + (currentEvent?.name ?? member.eventId) + '?',
        onConfirm: async () => {
          const token = beginOperation();
          if (!token) return false;
          setChangingRole(true);
          setActionError(null);
          setConfirmError('');
          try {
            const result = grant?.assignmentId
              ? await apiClient.revokeRole(member.eventId, grant.assignmentId)
              : await apiClient.assignRole(member.eventId, { roleId: commandRole.id, membershipId: member.id });
            if (scopeRef.current !== scope) return false;
            if (result.ok) {
              setRevision((value) => value + 1);
              if (member.userId === currentUser?.user.id) void refreshSession();
              return true;
            }
            const msg = result.error || copy.roleUpdateFailed;
            setActionError(msg);
            setConfirmError(msg);
            return false;
          } catch (err) {
            const msg = err instanceof Error ? err.message : copy.roleUpdateFailed;
            if (scopeRef.current === scope) {
              setActionError(msg);
              setConfirmError(msg);
            }
            return false;
          } finally {
            finishOperation(token);
            setChangingRole(false);
          }
        },
      });
    }
    return (
      <button className="btn btn-secondary" disabled={mutationBusy || Boolean(grant && !grant.assignmentId)} onClick={requestRoleChange}>
        {label}
      </button>
    );
  }

  const counts = useMemo(() => rosterCounts(scopedMembers), [scopedMembers]);
  const teams = useMemo(
    () =>
      Array.from(
        new Map(scopedMembers.flatMap((member) => member.units.map((unit) => [unit.id, unit.name] as const))).entries()
      ).sort((a, b) => a[1].localeCompare(b[1], locale)),
    [scopedMembers, locale]
  );
  const labelRole = useMemo(
    () => rosterRoleLabels(locale, canManageRoles ? eventId : undefined, roleCatalog),
    [locale, canManageRoles, eventId, roleCatalog],
  );
  const roleOptions = useMemo(
    () => [...new Set(scopedMembers.flatMap((member) => member.roles.map(labelRole)))]
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, locale)),
    [scopedMembers, labelRole, locale],
  );
  const selectedTeam = team === 'NONE' || teams.some(([id]) => id === team) ? team : 'ALL';
  const selectedRoleFilter = roleOptions.includes(roleFilter) ? roleFilter : '';
  const visible = useMemo(
    () => filterRoster(scopedMembers, query, status, selectedTeam, labelRole, selectedRoleFilter),
    [scopedMembers, query, status, selectedTeam, labelRole, selectedRoleFilter],
  );
  const filtersActive = Boolean(query || status !== 'ALL' || selectedTeam !== 'ALL' || selectedRoleFilter);

  function clearFilters() {
    setQuery('');
    setStatus('ALL');
    setTeam('ALL');
    setRoleFilter('');
    searchInputRef.current?.focus();
  }

  const startPreview = async (member: MembershipResponse) => {
    if (!currentEvent || mutationBusy || member.eventId !== currentEvent.id || scopeRef.current !== scope || !rosterReady) return;
    const token = beginOperation();
    if (!token) return;
    setStarting(member.id);
    setActionError(null);
    try {
      const res = await apiClient.startViewAs({ eventId: member.eventId, targetUserId: member.userId, reason: reason.trim() });
      if (scopeRef.current !== scope) return;
      if (!res.ok || !res.data) throw new Error(res.error || copy.previewOpenError);
      saveViewAs(res.data);
      window.location.assign(`/events/${currentEvent.id}/my-work`);
    } catch (err) {
      if (scopeRef.current === scope) setActionError(err instanceof Error ? err.message : copy.previewFailed);
    } finally {
      finishOperation(token);
      setStarting(null);
    }
  };

  function activate(member: MembershipResponse) {
    if (!rosterReady || mutationBusy || member.eventId !== eventId || scopeRef.current !== scope || member.status !== 'INACTIVE' || member.user?.status !== 'ACTIVE') return;
    const targetName = rosterIdentityLabel(member.user, copy.unnamedAccount);
    setConfirmError('');
    setConfirmDialog({
      message: copy.confirmReactivate(targetName, currentEvent?.name ?? member.eventId),
      onConfirm: async () => {
        const token = beginOperation();
        if (!token) return false;
        setActivating(member.id);
        setActionError(null);
        setConfirmError('');
        try {
          const result = await apiClient.activateMembership(member.eventId, member.id);
          if (scopeRef.current !== scope) return false;
          if (result.ok) {
            setRevision((value) => value + 1);
            return true;
          }
          const msg = result.error || copy.activateError;
          setActionError(msg);
          setConfirmError(msg);
          return false;
        } catch (err) {
          const msg = err instanceof Error ? err.message : copy.activateError;
          if (scopeRef.current === scope) {
            setActionError(msg);
            setConfirmError(msg);
          }
          return false;
        } finally {
          finishOperation(token);
          setActivating(null);
        }
      },
    });
  }

  function pauseMembership(member: MembershipResponse) {
    if (!rosterReady || mutationBusy || member.eventId !== eventId || scopeRef.current !== scope || member.status !== 'ACTIVE' || member.user?.status !== 'ACTIVE') return;
    const name = rosterIdentityLabel(member.user, copy.unnamedAccount);
    setConfirmError('');
    setConfirmDialog({
      message: copy.confirmPause(name, currentEvent?.name ?? ''),
      onConfirm: async () => {
        const token = beginOperation();
        if (!token) return false;
        setActivating(member.id);
        setActionError(null);
        setConfirmError('');
        try {
          const result = await apiClient.deactivateMembership(member.eventId,member.id);
          if (scopeRef.current !== scope) return false;
          if (!result.ok) throw new Error(result.error || copy.pauseError);
          setRevision((value) => value + 1);
          return true;
        } catch (err) {
          const msg = err instanceof Error ? err.message : copy.pauseError;
          if (scopeRef.current === scope) {
            setActionError(msg);
            setConfirmError(msg);
          }
          return false;
        } finally {
          finishOperation(token);
          setActivating(null);
        }
      },
    });
  }

  function renderRosterActions(member: MembershipResponse, inCompactCard = false) {
    if (!rosterReady) return null;
    const commandAction = commandControl(member);
    const canChangeMembership = isPlatformAdmin &&
      member.user?.status === 'ACTIVE' &&
      !['CLOSED', 'ARCHIVED'].includes(currentEvent?.status ?? '') &&
      (member.status === 'ACTIVE' || member.status === 'INACTIVE');
    if (!canManageRoles && !commandAction && !canChangeMembership && !isPlatformAdmin) return null;
    const targetLabel = rosterIdentityLabel(member.user, copy.unnamedAccount);
    return (
      <details className={inCompactCard ? `${styles.disclosure} ${styles.compactDisclosure}` : styles.disclosure}>
        <summary aria-label={`${copy.colActions}: ${targetLabel}`}>{copy.colActions}</summary>
        <div className={styles.actions}>
          {canManageRoles && (
            <button type="button" className="btn btn-secondary" disabled={mutationBusy || !rosterReady}
              onClick={() => openRoleManager(member)}>
              {copy.manageRoles}
            </button>
          )}
          {commandAction}
          {canChangeMembership && (
            <button type="button" className="btn btn-secondary" disabled={mutationBusy}
              onClick={() => void (member.status === 'ACTIVE' ? pauseMembership(member) : activate(member))}>
              {activating === member.id ? '…' : member.status === 'ACTIVE' ? copy.pauseMembership : copy.activateMembership}
            </button>
          )}
          {isPlatformAdmin && (
            <button type="button" className="btn btn-secondary"
              disabled={mutationBusy || member.status !== 'ACTIVE' || member.user?.status !== 'ACTIVE' ||
                member.platformRoles.length > 0 || member.userId === currentUser?.user.id}
              onClick={() => {
                setTarget(member);
                setReason('');
                setActionError(null);
              }}
              title={copy.previewTooltip}>
              <Eye size={14} aria-hidden="true" />
              {starting === member.id ? copy.opening : copy.viewAs}
            </button>
          )}
        </div>
      </details>
    );
  }

  const columns: Column<MembershipResponse>[] = [
    {
      header: copy.colParticipant,
      accessor: (member) => (
        <div className={`roster-identity ${styles.identity}`}>
          <button
            type="button"
            onClick={() => { setDetailTab('access'); setDetailMember(member); }}
            style={{ background: 'none', border: 0, padding: 0, textAlign: 'left', cursor: 'pointer', fontWeight: 600, color: 'var(--text-primary)' }}
          >
            {member.user?.displayName || member.user?.email || copy.unnamedAccount}
          </button>
          {member.user?.email?.endsWith('@test.cyris.invalid') ? (
            <details>
              <summary>{copy.localTempAccount}</summary>
              <code style={{ overflowWrap: 'anywhere' }}>{member.user.email}</code>
            </details>
          ) : (
            <span>{member.user?.email}</span>
          )}
        </div>
      ),
    },
    {
      header: copy.colTeams,
      accessor: (member) =>
        member.units.length ? (
          <div className={`roster-tags ${styles.tagList}`}>
            {member.units.slice(0, 2).map((unit) => (
              <span key={unit.id}>{unit.name}</span>
            ))}
            {member.units.length > 2 && <span title={member.units.map((u) => u.name).join(', ')}>+{member.units.length - 2}</span>}
          </div>
        ) : (
          <span className="roster-muted">{copy.noTeam}</span>
        ),
    },
    {
      header: copy.colOpRoles,
      accessor: (member) => (
        <div>
          {member.roles.length ? (
            <div className={`roster-tags ${styles.tagList}`}>
              {member.roles.slice(0, 2).map((role) => (
                <span key={`${role.id}:${role.unitId ?? ''}`}>
                  {labelRole(role)}
                  {role.unitId
                    ? ` · ${member.units.find((unit) => unit.id === role.unitId)?.name ?? copy.inactiveTeam}`
                    : ''}
                </span>
              ))}
              {member.roles.length > 2 && (
                <span title={member.roles.map((r) => labelRole(r)).join(', ')}>+{member.roles.length - 2}</span>
              )}
            </div>
          ) : (
            <span className="roster-muted">{copy.noAssignedRole}</span>
          )}
        </div>
      ),
    },
    ...(isPlatformAdmin
      ? [
          {
            header: copy.colPlatformRoles,
            accessor: (member: MembershipResponse) => member.platformRoles.map((role) => role.name).join(', ') || '—',
          },
        ]
      : []),
    {
      header: copy.colStatus,
      accessor: (member) => (
        <div>
          <span className={`roster-status ${rosterStatus(member) === 'ACTIVE' ? 'is-active' : ''}`}>
            {rosterStatus(member) === 'ACCOUNT_UNAVAILABLE'
              ? copy.accountUnavailable
              : rosterStatus(member) === 'ACTIVE'
                ? copy.active
                : copy.inactiveMembership}
          </span>
        </div>
      ),
    },
    ...(isPlatformAdmin || canManageRoles
      ? [{ header: copy.colActions, accessor: (member: MembershipResponse) => renderRosterActions(member) }]
      : []),
  ];

  if(viewAs)return <AppShell title={copy.pageTitle}><EmptyState icon={<Shield size={28}/>} title={copy.previewTitle} description={copy.previewBlockedDesc}/></AppShell>;

  return (
    <AppShell
      title={copy.pageTitle}
      breadcrumbs={[
        { label: t('nav.administration'), href: '/admin' },
        { label: locale === 'cs' ? 'Lidé a přístupy' : locale === 'de' ? 'Personen & Zugriff' : locale === 'pl' ? 'Ludzie i dostęp' : 'People & access' },
        { label: t('nav.users') },
      ]}
    >
      <div className="roster-page">
        <div className="access-workspace-tabs module-section-nav" role="group" aria-label={t('workspace.access.sections')}>
          <button type="button" aria-pressed={tab==='participants'} data-active={tab==='participants'} onClick={()=>switchTab('participants')}>
            {t('workspace.access.participants')}
          </button>
          {isPlatformAdmin && (
            <button type="button" aria-pressed={tab==='accounts'} data-active={tab==='accounts'} onClick={()=>switchTab('accounts')}>
              {copy.accountsTab}
            </button>
          )}
          {isPlatformAdmin && (
            <button type="button" aria-pressed={tab==='ldap'} data-active={tab==='ldap'} onClick={()=>switchTab('ldap')}>
              {t('workspace.access.directory')}
            </button>
          )}
          {isPlatformAdmin && (
            <button type="button" aria-pressed={tab==='admins'} data-active={tab==='admins'} onClick={()=>switchTab('admins')}>
              {t('workspace.access.admins')}
            </button>
          )}
        </div>
        {(tab === 'participants' || tab === 'ldap') && (
          <div className="roster-toolbar">
            <label className="roster-event-label">
              {copy.operationLabel}
              <select
                aria-label={copy.selectOpAria}
                value={currentEvent?.id ?? ''}
                onChange={(event) => selectEvent(event.target.value)}
                disabled={loadingEvents || mutationBusy}
              >
                <option value="" disabled={tab!=='ldap'}>
                  {copy.allLdapOption}
                </option>
                {events.map((event) => (
                  <option key={event.id} value={event.id}>
                    {event.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {tab === 'participants' && (
        <div className="roster-toolbar">
          {tab==='participants' && (
            <>
              <label className="roster-search">
                <Search size={16} aria-hidden="true" />
                <input
                  ref={searchInputRef}
                  aria-label={copy.searchAria}
                  placeholder={copy.searchPlaceholder}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              <select
                aria-label={copy.statusFilterAria}
                value={status}
                onChange={(event) => setStatus(event.target.value as RosterStatusFilter)}
              >
                <option value="ALL">{copy.allStatuses}</option>
                <option value="ACTIVE">{copy.active}</option>
                <option value="INACTIVE">{copy.inactiveMembership}</option>
                <option value="ACCOUNT_UNAVAILABLE">{copy.unavailableAccount}</option>
              </select>
              <select aria-label={copy.teamFilterAria} value={selectedTeam} onChange={(e) => setTeam(e.target.value)}>
                <option value="ALL">{copy.allTeams}</option>
                <option value="NONE">{copy.noTeam}</option>
                {teams.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
              <select
                className={styles.roleFilter}
                aria-label={copy.roleFilterAria}
                value={selectedRoleFilter}
                onChange={(event) => setRoleFilter(event.target.value)}
                disabled={!scopedSnapshot}
              >
                <option value="">{copy.allRoles}</option>
                {roleOptions.map((role) => <option key={role} value={role}>{role}</option>)}
              </select>
              {filtersActive && (
                <button type="button" className="btn btn-secondary" onClick={clearFilters}>
                  {copy.clearFilters}
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary"
                disabled={loading || mutationBusy || !currentEvent}
                onClick={() => setRevision((value) => value + 1)}
              >
                <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                {copy.refresh}
              </button>
            </>
          )}
        </div>
        )}
        {isPlatformAdmin && tab === 'accounts' && currentUser && (
          <AdminAccountsManager
            actorId={currentUser.user.id}
            events={events}
            onChanged={() => setRevision((value) => value + 1)}
          />
        )}
        {isPlatformAdmin && tab==='ldap' && !currentEvent && (
          <p role="status" className="roster-caption">
            {copy.ldapGlobalHint}
          </p>
        )}
        {isPlatformAdmin && tab==='ldap' && (
          <LdapTeamAssignments key={currentEvent?.id??'global'} event={currentEvent ?? undefined} onChanged={() => setRevision((value) => value + 1)} />
        )}
        {isPlatformAdmin && tab==='admins' && currentUser && (
          <>
            <PlatformAdministrators actorId={currentUser.user.id} onChanged={() => setRevision((value) => value + 1)} />
            <TeamPreviewAccess />
          </>
        )}
        {tab === 'participants' && (
          <>
            {rosterReady && actionError && (
              <div role="alert" className="roster-action-error">
                {actionError}
              </div>
            )}
            {loadingEvents || !currentUser || (currentEvent && loading && !scopedSnapshot) ? (
              <LoadingState />
            ) : !currentEvent ? (
              <EmptyState icon={<Users size={28} />} title={copy.selectOpTitle} description={copy.selectOpDesc} />
            ) : error && !scopedSnapshot ? (
              <ErrorState message={error} onRetry={() => setRevision((value) => value + 1)} />
            ) : (
              <>
                {!rosterReady && scopedSnapshot && (
                  <div role="status" className="roster-caption">
                    {loading ? copy.refreshingRoster : copy.staleRoster}
                  </div>
                )}
                <div className="roster-toolbar" aria-label={copy.overviewAria}>
                  <span>
                    {copy.active}: <strong>{counts.active}</strong>
                  </span>
                  <span>
                    {copy.inactiveMemberships}: <strong>{counts.inactive}</strong>
                  </span>
                  <span>
                    {copy.unavailableAccounts}: <strong>{counts.unavailable}</strong>
                  </span>
                  <span>
                    {copy.noTeam}: <strong>{counts.withoutTeam}</strong>
                  </span>
                  {scopedSnapshot && (
                    <span style={{ marginInlineStart: 'auto', fontSize: 12, color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                      {copy.updated}: {formatTime(scopedSnapshot.loadedAt)}
                    </span>
                  )}
                </div>
                <p className="roster-caption">
                  {visible.length} / {scopedMembers.length} {copy.participantsWord} · {currentEvent.name}
                </p>
                <DataTable
                  columns={columns}
                  data={visible}
                  keyField="id"
                  pageSize={50}
                  pageResetKey={JSON.stringify([scopeKey, query, status, team, roleFilter, revision])}
                  emptyTitle={copy.noParticipants}
                  emptyDescription={filtersActive ? copy.tryDiffFilter : copy.noParticipantsYet}
                  compact={{
                    label: copy.compactListLabel,
                    renderRow: (member) => (
                      <article className={styles.compactCard}>
                        <div className={styles.compactHeader}>
                          <div className={`roster-identity ${styles.compactIdentity}`}>
                            <strong>{member.user?.displayName || member.user?.email || copy.unnamedAccount}</strong>
                            {member.user?.email?.endsWith('@test.cyris.invalid') ? (
                              <details>
                                <summary>{copy.localTempAccount}</summary>
                                <code style={{ overflowWrap: 'anywhere' }}>{member.user.email}</code>
                              </details>
                            ) : (
                              <span>{member.user?.email}</span>
                            )}
                          </div>
                          <span className={`roster-status ${rosterStatus(member) === 'ACTIVE' ? 'is-active' : ''}`}>
                            {rosterStatus(member) === 'ACCOUNT_UNAVAILABLE'
                              ? copy.accountUnavailable
                              : rosterStatus(member) === 'ACTIVE'
                                ? copy.active
                                : copy.inactiveMembership}
                          </span>
                        </div>
                        {member.units.length > 0 && (
                          <div className={`roster-tags ${styles.compactTags}`}>
                            {member.units.map((unit) => (
                              <span key={unit.id}>{unit.name}</span>
                            ))}
                          </div>
                        )}
                        {member.roles.length > 0 && (
                          <div className={`roster-tags ${styles.compactTags}`}>
                            {member.roles.map((role) => (
                              <span key={`${role.id}:${role.unitId ?? ''}`}>
                                {labelRole(role)}
                                {role.unitId
                                  ? ` · ${member.units.find((unit) => unit.id === role.unitId)?.name ?? copy.inactiveTeam}`
                                  : ''}
                              </span>
                            ))}
                          </div>
                        )}
                        {isPlatformAdmin && member.platformRoles.length > 0 && (
                          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                            {member.platformRoles.map((role) => role.name).join(', ')}
                          </div>
                        )}
                        <div className={styles.compactFooter}>
                          <small style={{ color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                            {formatDate(member.joinedAt)}
                          </small>
                          {renderRosterActions(member, true)}
                        </div>
                      </article>
                    ),
                  }}
                />
              </>
            )}
          </>
        )}
      </div>
      {roleTarget && rosterReady && canManageRoles && roleTarget.eventId === eventId && tab === 'participants' && (
        <div className="modal-backdrop">
          <div className="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="role-manager-title" style={{ maxWidth: 620 }}>
            <div className="modal-header">
              <h2 id="role-manager-title">{copy.roleModalTitle}</h2>
              <button type="button" className="btn btn-ghost" disabled={changingRole} onClick={() => setRoleTarget(null)} aria-label={copy.close}>
                ×
              </button>
            </div>
            <p>
              <strong>{rosterIdentityLabel(roleTarget.user, copy.unnamedAccount)}</strong> · {currentEvent?.name}
            </p>
            <div style={{ display: 'grid', gap: 8, marginBottom: 16 }}>
              {roleTarget.roles.length === 0 && <p>{copy.noAssignedRolesPeriod}</p>}
              {roleTarget.roles.map((grant) => (
                <div
                  key={grant.assignmentId || grant.id + ':' + grant.unitId}
                  style={{ display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--border-subtle)' }}
                >
                  <div>
                    <strong>{labelRole(grant)}</strong>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      {grant.unitId
                        ? roleTarget.units.find((unit) => unit.id === grant.unitId)?.name || copy.inactiveTeamIneffective
                        : copy.notBoundTeam}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={mutationBusy || !grant.assignmentId}
                    onClick={() => void changeMemberRole(grant.assignmentId)}
                  >
                    {copy.remove}
                  </button>
                </div>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void changeMemberRole();
              }}
              style={{ display: 'grid', gap: 12 }}
            >
              <h3>{copy.addRole}</h3>
              {roleCatalogLoading && <p role="status">{copy.loadingRoles}</p>}
              {roleCatalogError && <p role="alert">{roleCatalogError}</p>}
              <label className="form-label">
                {copy.roleLabel}
                <select
                  className="input-field"
                  style={{ width: '100%' }}
                  required
                  value={roleSelection}
                  disabled={mutationBusy || roleCatalogLoading}
                  onChange={(e) => setRoleSelection(e.target.value)}
                >
                  <option value="">{copy.selectRole}</option>
                  {roleCatalog.map((role) => (
                    <option key={role.id} value={role.id}>
                      {roleDisplayName(locale, role.slug, role.name)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="form-label">
                {copy.teamBinding}
                <select
                  className="input-field"
                  style={{ width: '100%' }}
                  value={roleUnit}
                  disabled={mutationBusy}
                  onChange={(e) => setRoleUnit(e.target.value)}
                >
                  <option value="">{copy.noTeamBinding}</option>
                  {roleTarget.units.map((unit) => (
                    <option key={unit.id} value={unit.id}>
                      {unit.name}
                    </option>
                  ))}
                </select>
              </label>
              <p style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{copy.teamBindingNote}</p>
              {selectedRole && (
                <details>
                  <summary>
                    {selectedRole.permissions.length} {copy.permissionsInRole}
                  </summary>
                  <ul style={{ maxHeight: 160, overflowY: 'auto' }}>
                    {selectedRole.permissions.map((grant) => (
                      <li key={grant.permissionKey + ':' + grant.scope}>
                        <code>{grant.permissionKey}</code> · {t('roles.scope.' + grant.scope)}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {duplicateGrant && <p role="status">{copy.duplicateGrant}</p>}
              {actionError && <p role="alert">{actionError}</p>}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn btn-secondary" disabled={changingRole} onClick={() => setRoleTarget(null)}>
                  {copy.close}
                </button>
                <button type="submit" className="btn btn-primary" disabled={mutationBusy || !canAssignRole}>
                  {changingRole ? '…' : copy.assignRole}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {target&&rosterReady&&target.eventId===eventId&&tab==='participants' && (
        <div
          className="preview-dialog-backdrop"
          onClick={() => {
            if (!starting) setTarget(null);
          }}
        >
          <form
            className="preview-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="preview-title"
            onSubmit={(e) => {
              e.preventDefault();
              void startPreview(target);
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <Shield size={23} />
            <h2 id="preview-title">{copy.previewTitle}</h2>
            <strong>{rosterIdentityLabel(target.user, copy.unnamedAccount)}</strong>
            <p>{copy.previewDialogDesc}</p>
            <label>
              {copy.previewReason}
              <textarea required minLength={3} maxLength={500} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
            {actionError && (
              <p role="alert" className="error-text">
                {actionError}
              </p>
            )}
            <div className="preview-dialog-actions">
              <button type="button" disabled={Boolean(starting)} onClick={() => setTarget(null)}>
                {copy.cancel}
              </button>
              <button type="submit" disabled={mutationBusy || reason.trim().length < 3} className="btn btn-primary">
                <Eye size={16} />
                {starting ? '…' : copy.startPreview}
              </button>
            </div>
          </form>
        </div>
      )}
      {detailMember && (
        <div
          className="dialog-overlay dialog-overlay-top"
          role="presentation"
          onClick={() => setDetailMember(null)}
          style={{ justifyContent: 'flex-end', padding: 0 }}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={rosterIdentityLabel(detailMember.user, copy.unnamedAccount)}
            onClick={(e) => e.stopPropagation()}
            style={{
              width: 'min(620px, 100vw)',
              height: '100vh',
              background: 'var(--bg-panel)',
              borderLeft: '1px solid var(--border-strong)',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', borderBottom: '1px solid var(--border-default)' }}>
              <div>
                <strong style={{ fontSize: '15px' }}>{rosterIdentityLabel(detailMember.user, copy.unnamedAccount)}</strong>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{detailMember.user?.email}</div>
              </div>
              <button type="button" className="btn btn-ghost" aria-label={copy.close} onClick={() => setDetailMember(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="module-section-nav" role="group" style={{ padding: '8px 16px', borderBottom: '1px solid var(--border-subtle)' }}>
              <button type="button" aria-pressed={detailTab === 'account'} onClick={() => setDetailTab('account')}>
                {locale === 'cs' ? 'Účet' : locale === 'de' ? 'Konto' : locale === 'pl' ? 'Konto' : 'Account'}
              </button>
              <button type="button" aria-pressed={detailTab === 'membership'} onClick={() => setDetailTab('membership')}>
                {locale === 'cs' ? 'Členství' : locale === 'de' ? 'Mitgliedschaft' : locale === 'pl' ? 'Członkostwo' : 'Membership'}
              </button>
              <button type="button" aria-pressed={detailTab === 'access'} onClick={() => setDetailTab('access')}>
                {locale === 'cs' ? 'Přístupy' : locale === 'de' ? 'Zugriffe' : locale === 'pl' ? 'Uprawnienia' : 'Access'}
              </button>
              <button type="button" aria-pressed={detailTab === 'history'} onClick={() => setDetailTab('history')}>
                {locale === 'cs' ? 'Historie' : locale === 'de' ? 'Verlauf' : locale === 'pl' ? 'Historia' : 'History'}
              </button>
            </div>
            <div style={{ flex: 1, overflowY: 'auto', padding: '14px 16px', display: 'grid', gap: '12px', alignContent: 'start' }}>
              {detailTab === 'account' && (
                <dl style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: '8px 12px', fontSize: '13px', margin: 0 }}>
                  <dt style={{ color: 'var(--text-secondary)' }}>{copy.colStatus}</dt>
                  <dd style={{ margin: 0 }}>{detailMember.user?.status}</dd>
                  <dt style={{ color: 'var(--text-secondary)' }}>Email</dt>
                  <dd style={{ margin: 0 }}>{detailMember.user?.email}</dd>
                  {effectiveAccess?.authProviders?.length ? (
                    <>
                      <dt style={{ color: 'var(--text-secondary)' }}>Identity</dt>
                      <dd style={{ margin: 0 }}>{effectiveAccess.authProviders.join(', ')}</dd>
                    </>
                  ) : null}
                  {effectiveAccess?.testExpiresAt && (
                    <>
                      <dt style={{ color: 'var(--text-secondary)' }}>{locale === 'cs' ? 'Platnost do' : 'Expires'}</dt>
                      <dd style={{ margin: 0 }}>{formatDate(effectiveAccess.testExpiresAt)}</dd>
                    </>
                  )}
                </dl>
              )}
              {detailTab === 'membership' && (
                <div style={{ display: 'grid', gap: '10px' }}>
                  <div style={{ fontSize: '13px' }}>
                    <strong>{currentEvent?.name}</strong> · {detailMember.status}
                  </div>
                  {detailMember.units.length === 0 ? (
                    <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--text-muted)' }}>{copy.noTeam}</p>
                  ) : (
                    detailMember.units.map((u) => (
                      <div key={u.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px', border: '1px solid var(--border-subtle)', borderRadius: '3px' }}>
                        <Link href={`/admin/units/${u.id}`} style={{ fontWeight: 600, color: 'var(--text-primary)', textDecoration: 'none' }}>{u.name}</Link>
                        {isPlatformAdmin && eventId && (
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ fontSize: '12px', minHeight: '28px' }}
                            onClick={() => {
                              setConfirmError('');
                              setConfirmDialog({
                                message: `${locale === 'cs' ? 'Odebrat z týmu' : locale === 'de' ? 'Aus Team entfernen' : locale === 'pl' ? 'Usuń z zespołu' : 'Remove from team'}: ${u.name}?`,
                                onConfirm: async () => {
                                  const r = await apiClient.removeUnitMembership(eventId, u.id, detailMember.id);
                                  if (r.ok) {
                                    setRevision((v) => v + 1);
                                    setDetailMember(null);
                                    return true;
                                  }
                                  setConfirmError(r.error || 'Failed');
                                  return false;
                                },
                              });
                            }}
                          >
                            <UserMinus size={12} /> {locale === 'cs' ? 'Odebrat z týmu' : locale === 'de' ? 'Aus Team entfernen' : locale === 'pl' ? 'Usuń z zespołu' : 'Remove from team'}
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}
              {detailTab === 'access' && eventId && (
                <div style={{ display: 'grid', gap: '12px' }}>
                  {effectiveLoading ? (
                    <LoadingState />
                  ) : effectiveError ? (
                    <ErrorState message={effectiveError} />
                  ) : effectiveAccess ? (
                    <>
                      {effectiveAccess.warnings.length > 0 && (
                        <div style={{ border: '1px solid var(--status-warning)', borderRadius: '3px', padding: '8px 10px', fontSize: '12px', background: 'rgba(152,85,0,0.08)' }}>
                          {effectiveAccess.warnings.map((w, i) => (
                            <div key={i}>
                              {w.code === 'VISIBLE_AGENDA_WITHOUT_PERMISSION'
                                ? (locale === 'cs' ? `Viditelná agenda bez oprávnění: ${w.agendaKey}` : `Visible agenda without permission: ${w.agendaKey}`)
                                : w.code === 'PERMISSION_WITHOUT_VISIBLE_AGENDA'
                                  ? (locale === 'cs' ? `Oprávnění bez viditelné agendy: ${w.agendaKey} (${w.permissionKey})` : `Permission without visible agenda: ${w.agendaKey}`)
                                  : (locale === 'cs' ? `Oprávnění vázané na archivovaný tým: ${w.unitName ?? ''}` : `Grant bound to archived team: ${w.unitName ?? ''}`)}
                            </div>
                          ))}
                        </div>
                      )}
                      <div>
                        <strong style={{ fontSize: '12.5px' }}>{locale === 'cs' ? 'Udělené role a zdroje' : 'Assigned roles & sources'} ({effectiveAccess.assignments.length})</strong>
                        {effectiveAccess.assignments.length === 0 ? (
                          <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>{copy.noAssignedRolesPeriod}</p>
                        ) : (
                          <ul style={{ margin: '6px 0 0', paddingLeft: '18px', fontSize: '12.5px', display: 'grid', gap: '4px' }}>
                            {effectiveAccess.assignments.map((a) => (
                              <li key={a.assignmentId}>
                                <strong>{a.roleName}</strong> · {a.unitName ? `${a.unitName}${a.unitActive ? '' : ' (archived)'}` : (locale === 'cs' ? 'Celá operace' : 'Whole operation')} · {a.permissions.length}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </>
                  ) : null}
                  <AccessCheckerPanel
                    eventId={eventId}
                    users={scopedMembers.map((m) => ({
                      userId: m.userId,
                      displayName: m.user?.displayName || m.user?.email || m.userId,
                      email: m.user?.email,
                    }))}
                    units={teams.map(([id, name]) => ({ id, name }))}
                    defaultUserId={detailMember.userId}
                  />
                </div>
              )}
              {detailTab === 'history' && eventId && (
                <div style={{ display: 'grid', gap: '10px' }}>
                  <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                    {locale === 'cs'
                      ? 'Zobrazit všechny auditní záznamy provedené tímto uživatelem v této operaci.'
                      : 'View all audit log entries performed by this user in this operation.'}
                  </p>
                  <Link
                    href={`/admin/audit?eventId=${encodeURIComponent(eventId)}&actorUserId=${encodeURIComponent(detailMember.userId)}`}
                    className="btn btn-primary"
                    style={{ justifySelf: 'start', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                  >
                    <History size={14} /> {locale === 'cs' ? 'Otevřít audit uživatele' : 'Open user audit log'}
                  </Link>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
      {confirmDialog && (
        <div className="modal-backdrop">
          <div className="modal-dialog" role="alertdialog" aria-modal="true" aria-labelledby="users-confirm-title" style={{ maxWidth: 440 }}>
            <div className="modal-header">
              <h2 id="users-confirm-title">{copy.confirmActionTitle}</h2>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={confirmBusy || changingRole || Boolean(activating)}
                onClick={() => {
                  setConfirmDialog(null);
                  setConfirmError('');
                }}
                aria-label={copy.cancel}
              >
                ×
              </button>
            </div>
            <p>{confirmDialog.message}</p>
            {confirmError && (
              <p role="alert" className="roster-action-error">
                {confirmError}
              </p>
            )}
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={confirmBusy || changingRole || Boolean(activating)}
                onClick={() => {
                  setConfirmDialog(null);
                  setConfirmError('');
                }}
              >
                {copy.cancel}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={confirmBusy || changingRole || Boolean(activating)}
                onClick={() => {
                  if (confirmLockRef.current) return;
                  confirmLockRef.current = true;
                  setConfirmBusy(true);
                  setConfirmError('');
                  void confirmDialog.onConfirm().then((ok) => {
                    if (ok) {
                      setConfirmDialog(null);
                      setConfirmError('');
                    }
                  }).finally(() => {
                    confirmLockRef.current = false;
                    setConfirmBusy(false);
                  });
                }}
              >
                {confirmBusy ? '…' : copy.confirmAction}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
