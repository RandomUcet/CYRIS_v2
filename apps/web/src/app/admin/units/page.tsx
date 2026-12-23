'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Plus, RefreshCw, Search, ArrowRight } from 'lucide-react';
import { CAPABILITY_CATALOG } from '@cyris/contracts';
import { AppShell } from '@/components/layout/AppShell';
import { DataTable, type Column } from '@/components/common/DataTable';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { useEvent } from '@/contexts/EventContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { getAdminUnitsCopy } from './admin-units-copy';

interface UnitItem {
  id: string;
  name: string;
  slug: string;
  description?: string;
  parentUnitId?: string | null;
  kind?: string;
  capabilities?: string[];
  memberCount?: number;
  createdAt: string;
}

const CAP_NAME_MAP = new Map<string, string>(CAPABILITY_CATALOG.map((c) => [c.key, c.name]));

const EXTRA_COPY = {
  cs: {
    bcAccess: 'Lidé a přístupy',
    bcTeams: 'Týmy',
    newTeam: 'Nový tým',
    colName: 'Název',
    colCode: 'Kód',
    colMembers: 'Členové',
    colAgendas: 'Agendy',
    openDetail: 'Detail',
    noOp: 'Vyberte operaci v horní liště.',
  },
  en: {
    bcAccess: 'People & access',
    bcTeams: 'Teams',
    newTeam: 'New team',
    colName: 'Name',
    colCode: 'Code',
    colMembers: 'Members',
    colAgendas: 'Agendas',
    openDetail: 'Detail',
    noOp: 'Select an operation in the top bar.',
  },
  de: {
    bcAccess: 'Personen & Zugriff',
    bcTeams: 'Teams',
    newTeam: 'Neues Team',
    colName: 'Name',
    colCode: 'Code',
    colMembers: 'Mitglieder',
    colAgendas: 'Agenden',
    openDetail: 'Details',
    noOp: 'Wählen Sie oben eine Operation aus.',
  },
  pl: {
    bcAccess: 'Ludzie i dostęp',
    bcTeams: 'Zespoły',
    newTeam: 'Nowy zespół',
    colName: 'Nazwa',
    colCode: 'Kod',
    colMembers: 'Członkowie',
    colAgendas: 'Agendy',
    openDetail: 'Szczegóły',
    noOp: 'Wybierz operację na górnym pasku.',
  },
} as const;

export default function AdminUnitsPage() {
  const { currentUser, viewAs, hasPermission } = useAuth();
  const { currentEvent } = useEvent();
  const { locale } = usePreferences();
  const copy = getAdminUnitsCopy(locale);
  const lang = locale === 'cs' || locale === 'de' || locale === 'pl' ? locale : 'en';
  const ec = EXTRA_COPY[lang];

  const eventId = currentEvent?.id;
  const canManage = !viewAs && Boolean(eventId && hasPermission('unit.manage', eventId));
  const [units, setUnits] = useState<UnitItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const listRequest = useRef<AbortController | null>(null);

  const fetchUnits = useCallback(async () => {
    listRequest.current?.abort();
    if (!eventId) {
      setUnits([]);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    listRequest.current = controller;
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getUnits(eventId, controller.signal);
      if (controller.signal.aborted) return;
      if (res.ok && Array.isArray(res.data)) {
        setUnits(res.data);
      } else {
        setUnits([]);
        setError(res.error || copy.loadError);
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setUnits([]);
        setError(err instanceof Error ? err.message : copy.networkError);
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [eventId, copy.loadError, copy.networkError]);

  useEffect(() => {
    void fetchUnits();
    return () => listRequest.current?.abort();
  }, [fetchUnits, currentUser?.user.id, viewAs?.id]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return units;
    return units.filter((u) => `${u.name} ${u.slug} ${u.description ?? ''}`.toLowerCase().includes(q));
  }, [units, query]);

  const columns: Column<UnitItem>[] = [
    {
      header: ec.colName,
      accessor: (u) => (
        <Link href={`/admin/units/${u.id}`} style={{ fontWeight: 600, color: 'var(--text-primary)', textDecoration: 'none' }}>
          {u.name}
        </Link>
      ),
      sortKey: 'name',
    },
    {
      header: ec.colCode,
      accessor: (u) => <code style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{u.slug}</code>,
      sortKey: 'slug',
    },
    {
      header: ec.colMembers,
      accessor: (u) => <span style={{ fontVariantNumeric: 'tabular-nums' }}>{u.memberCount ?? 0}</span>,
      width: '100px',
    },
    {
      header: ec.colAgendas,
      accessor: (u) => {
        const caps = u.capabilities ?? [];
        if (!caps.length) return <span style={{ color: 'var(--text-muted)' }}>—</span>;
        return (
          <span title={caps.map((k) => CAP_NAME_MAP.get(k) ?? k).join(', ')} style={{ fontSize: '12.5px' }}>
            {caps.slice(0, 2).map((k) => CAP_NAME_MAP.get(k) ?? k).join(', ')}
            {caps.length > 2 ? ` +${caps.length - 2}` : ''}
          </span>
        );
      },
    },
    {
      header: '',
      accessor: (u) => (
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Link href={`/admin/units/${u.id}`} className="btn btn-secondary" style={{ fontSize: '12px', minHeight: '28px', padding: '2px 10px' }}>
            {ec.openDetail} <ArrowRight size={12} />
          </Link>
        </div>
      ),
      width: '110px',
    },
  ];

  return (
    <AppShell
      title={ec.bcTeams}
      breadcrumbs={[
        { label: copy.breadcrumbAdmin, href: '/admin' },
        { label: ec.bcAccess },
        { label: ec.bcTeams },
      ]}
      actions={
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void fetchUnits()}
            disabled={!eventId || loading}
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> {copy.refresh}
          </button>
          {canManage && (
            <Link href="/admin/units/new" className="btn btn-primary" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <Plus size={14} /> {ec.newTeam}
            </Link>
          )}
        </div>
      }
    >
      <div style={{ padding: '12px 22px', display: 'grid', gap: '10px' }}>
        {!eventId ? (
          <EmptyState title={ec.bcTeams} description={ec.noOp} />
        ) : (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '4px 10px',
                  border: '1px solid var(--border-default)',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-panel)',
                  minWidth: 'min(320px, 100%)',
                }}
              >
                <Search size={14} aria-hidden="true" style={{ color: 'var(--text-secondary)' }} />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={copy.searchPlaceholder}
                  aria-label={copy.searchAria}
                  style={{ border: 0, background: 'transparent', width: '100%', fontSize: '12.5px', outline: 'none' }}
                />
              </label>
            </div>

            {loading ? (
              <LoadingState message={copy.loading} />
            ) : error ? (
              <ErrorState message={error} onRetry={() => void fetchUnits()} />
            ) : units.length === 0 ? (
              <EmptyState
                title={copy.emptyTitle}
                description={copy.emptyDesc}
                action={
                  canManage ? (
                    <Link href="/admin/units/new" className="btn btn-primary">
                      {ec.newTeam}
                    </Link>
                  ) : undefined
                }
              />
            ) : filtered.length === 0 ? (
              <EmptyState title={copy.noMatchTitle} description={copy.noMatchDesc} actionLabel={copy.clearSearch} onAction={() => setQuery('')} />
            ) : (
              <DataTable columns={columns} data={filtered} keyExtractor={(u) => u.id} />
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
