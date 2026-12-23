'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppShell } from '@/components/layout/AppShell';
import { DataTable, type Column } from '@/components/common/DataTable';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { auditActionLabel, auditOutcomeLabel, auditResourceTypeLabel } from '@/lib/audit-labels';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { ArrowLeft, Copy, Filter, RefreshCw, Search, X } from 'lucide-react';
import type { AuditEventItem as AuditEntry } from '@cyris/contracts';

const AUDIT_PAGE_SIZE = 100;
type ALocale = 'cs' | 'en' | 'de' | 'pl';
function pickLocale(locale?: string): ALocale {
  return locale === 'cs' || locale === 'de' || locale === 'pl' ? locale : 'en';
}

const COPY = {
  cs: {
    bcAdmin: 'Správa', bcOps: 'Systém a provoz', title: 'Auditní záznamy',
    refresh: 'Obnovit záznamy', searchPlaceholder: 'Hledat akci, osobu, cíl nebo IP…',
    moreFilters: 'Další filtry', clearFilters: 'Zrušit filtry', backFilter: 'Zpět na předchozí filtr',
    colWhen: 'Kdy', colWho: 'Kdo', colAction: 'Akce', colTarget: 'Cíl', colOutcome: 'Výsledek',
    allOutcomes: 'Všechny výsledky', allCategories: 'Všechny kategorie',
    from: 'Od', to: 'Do', category: 'Kategorie',
    results: (n: number) => `${n} záznamů`,
    pagerAria: 'Stránkování auditních záznamů',
    systemActor: 'Systém', unknownActor: 'Neznámý aktér',
    prev: 'Předchozí', next: 'Další', page: 'Strana',
    inspectorTitle: 'Detail záznamu', close: 'Zavřít',
    beforeAfter: 'Změna (Před / Po)', historicalNote: 'Historický název',
    filterByActor: 'Filtrovat podle aktéra', filterByTarget: 'Filtrovat podle cíle',
    techDetails: 'Technické údaje', copyId: 'Kopírovat ID', copied: 'Zkopírováno',
    empty: 'Žádné auditní záznamy neodpovídají filtrům.',
    loading: 'Načítám auditní záznamy…',
    noAccess: 'Pro zobrazení auditu je vyžadováno oprávnění audit.read.',
    sentence: (who: string, what: string, target: string, outcome: string) =>
      `${who} — ${what}${target && target !== '—' ? ` (${target})` : ''} · ${outcome}.`,
    ip: 'IP adresa', timestamp: 'Přesný čas', outcome: 'Výsledek',
  },
  en: {
    bcAdmin: 'Admin', bcOps: 'System & operations', title: 'Audit Log',
    refresh: 'Refresh logs', searchPlaceholder: 'Search action, actor, target or IP…',
    moreFilters: 'More filters', clearFilters: 'Clear filters', backFilter: 'Back to previous filter',
    colWhen: 'When', colWho: 'Who', colAction: 'Action', colTarget: 'Target', colOutcome: 'Outcome',
    allOutcomes: 'All outcomes', allCategories: 'All categories',
    from: 'From', to: 'To', category: 'Category',
    results: (n: number) => `${n} records`,
    pagerAria: 'Audit pagination',
    systemActor: 'System', unknownActor: 'Unknown actor',
    prev: 'Previous', next: 'Next', page: 'Page',
    inspectorTitle: 'Entry detail', close: 'Close',
    beforeAfter: 'Change (Before / After)', historicalNote: 'Historical label',
    filterByActor: 'Filter by actor', filterByTarget: 'Filter by target',
    techDetails: 'Technical details', copyId: 'Copy ID', copied: 'Copied',
    empty: 'No audit entries match the current filters.',
    loading: 'Loading audit entries…',
    noAccess: 'Permission audit.read is required to view audit records.',
    sentence: (who: string, what: string, target: string, outcome: string) =>
      `${who} — ${what}${target && target !== '—' ? ` (${target})` : ''} · ${outcome}.`,
    ip: 'IP address', timestamp: 'Exact timestamp', outcome: 'Outcome',
  },
  de: {
    bcAdmin: 'Verwaltung', bcOps: 'System & Betrieb', title: 'Prüfprotokoll',
    refresh: 'Aktualisieren', searchPlaceholder: 'Aktion, Person, Ziel oder IP suchen…',
    moreFilters: 'Weitere Filter', clearFilters: 'Filter zurücksetzen', backFilter: 'Zum vorherigen Filter',
    colWhen: 'Wann', colWho: 'Wer', colAction: 'Aktion', colTarget: 'Ziel', colOutcome: 'Ergebnis',
    allOutcomes: 'Alle Ergebnisse', allCategories: 'Alle Kategorien',
    from: 'Von', to: 'Bis', category: 'Kategorie',
    results: (n: number) => `${n} Einträge`,
    pagerAria: 'Seitennavigation Prüfprotokoll',
    systemActor: 'System', unknownActor: 'Unbekannter Akteur',
    prev: 'Zurück', next: 'Weiter', page: 'Seite',
    inspectorTitle: 'Eintragsdetails', close: 'Schließen',
    beforeAfter: 'Änderung (Vorher / Nachher)', historicalNote: 'Historische Bezeichnung',
    filterByActor: 'Nach Akteur filtern', filterByTarget: 'Nach Ziel filtern',
    techDetails: 'Technische Daten', copyId: 'ID kopieren', copied: 'Kopiert',
    empty: 'Keine Protokolleinträge entsprechen den Filtern.',
    loading: 'Lade Prüfprotokoll…',
    noAccess: 'Berechtigung audit.read ist erforderlich.',
    sentence: (who: string, what: string, target: string, outcome: string) =>
      `${who} — ${what}${target && target !== '—' ? ` (${target})` : ''} · ${outcome}.`,
    ip: 'IP-Adresse', timestamp: 'Genauer Zeitstempel', outcome: 'Ergebnis',
  },
  pl: {
    bcAdmin: 'Administracja', bcOps: 'System i działanie', title: 'Dziennik audytu',
    refresh: 'Odśwież', searchPlaceholder: 'Szukaj akcji, osoby, celu lub IP…',
    moreFilters: 'Więcej filtrów', clearFilters: 'Wyczyść filtry', backFilter: 'Wróć do poprzedniego filtra',
    colWhen: 'Kiedy', colWho: 'Kto', colAction: 'Akcja', colTarget: 'Cel', colOutcome: 'Wynik',
    allOutcomes: 'Wszystkie wyniki', allCategories: 'Wszystkie kategorie',
    from: 'Od', to: 'Do', category: 'Kategoria',
    results: (n: number) => `${n} zapisów`,
    pagerAria: 'Stronicowanie audytu',
    systemActor: 'System', unknownActor: 'Nieznany aktor',
    prev: 'Poprzednia', next: 'Następna', page: 'Strona',
    inspectorTitle: 'Szczegóły wpisu', close: 'Zamknij',
    beforeAfter: 'Zmiana (Przed / Po)', historicalNote: 'Nazwa historyczna',
    filterByActor: 'Filtruj wg aktora', filterByTarget: 'Filtruj wg celu',
    techDetails: 'Dane techniczne', copyId: 'Kopiuj ID', copied: 'Skopiowano',
    empty: 'Brak wpisów spełniających kryteria.',
    loading: 'Ładowanie dziennika audytu…',
    noAccess: 'Wymagane uprawnienie audit.read.',
    sentence: (who: string, what: string, target: string, outcome: string) =>
      `${who} — ${what}${target && target !== '—' ? ` (${target})` : ''} · ${outcome}.`,
    ip: 'Adres IP', timestamp: 'Dokładny czas', outcome: 'Wynik',
  },
} as const;

interface FilterSnapshot {
  category: string;
  outcome: string;
  from: string;
  to: string;
  eventId: string;
  actorUserId: string;
  resourceType: string;
  resourceId: string;
  search: string;
}

const EMPTY_FILTERS: FilterSnapshot = {
  category: '', outcome: '', from: '', to: '', eventId: '', actorUserId: '', resourceType: '', resourceId: '', search: '',
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function AdminAuditPage() {
  const { currentUser, viewAs, loading } = useAuth();
  const { locale } = usePreferences();
  const c = COPY[pickLocale(locale)];
  if (loading) return <AppShell><LoadingState message={c.loading} /></AppShell>;
  const permissions = currentUser?.platformPermissions ?? [];
  if (!currentUser || viewAs || !permissions.some((p) => p === 'audit.read' || p === 'platform.manage')) {
    return <AppShell><ErrorState message={c.noAccess} /></AppShell>;
  }
  return <AuditWorkspace key={JSON.stringify([currentUser.user.id, permissions])} platformAdmin={permissions.includes('platform.manage')} />;
}

function AuditWorkspace({ platformAdmin }: { platformAdmin: boolean }) {
  const { formatTime, locale } = usePreferences();
  const lang = pickLocale(locale);
  const c = COPY[lang];

  const [ready, setReady] = useState(false);
  const [filters, setFilters] = useState<FilterSnapshot>(EMPTY_FILTERS);
  const [filterHistory, setFilterHistory] = useState<FilterSnapshot[]>([]);
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<AuditEntry | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const reqSeq = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const validUuid = (v: string | null) => (v && UUID_RE.test(v) ? v : '');
    setFilters({
      ...EMPTY_FILTERS,
      eventId: platformAdmin ? validUuid(params.get('eventId')) : '',
      actorUserId: validUuid(params.get('actorUserId')),
      resourceType: params.get('resourceType') || '',
      resourceId: params.get('resourceId') || '',
    });
    setReady(true);
  }, [platformAdmin]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(filters.search.trim()), 280);
    return () => window.clearTimeout(timer);
  }, [filters.search]);

  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelected(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected]);

  const actorLabel = (item: AuditEntry) => {
    if (item.actorDisplayName?.trim()) return item.actorDisplayName.trim();
    if (item.actorType === 'SYSTEM') return c.systemActor;
    // Never show raw "USER" or "UNKNOWN" as a person's name.
    return c.unknownActor;
  };

  const targetLabel = (item: AuditEntry) => {
    if (item.resourceDisplayName?.trim()) return item.resourceDisplayName.trim();
    if (item.historicalResourceLabel?.trim()) return item.historicalResourceLabel.trim();
    if (item.resourceType) return auditResourceTypeLabel(item.resourceType, lang);
    return '—';
  };

  const fetchAudit = useCallback(async () => {
    if (!ready) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++reqSeq.current;
    setLoading(true);
    setError(null);
    try {
      const fromIso = filters.from ? new Date(filters.from).toISOString() : undefined;
      const toIso = filters.to ? new Date(filters.to).toISOString() : undefined;
      const res = await apiClient.getAudit(
        {
          limit: AUDIT_PAGE_SIZE,
          page,
          eventId: filters.eventId || undefined,
          actorUserId: filters.actorUserId || undefined,
          category: filters.category || undefined,
          outcome: filters.outcome || undefined,
          resourceType: filters.resourceType || undefined,
          resourceId: filters.resourceId || undefined,
          from: fromIso,
          to: toIso,
          q: debouncedSearch || undefined,
        },
        controller.signal
      );
      if (controller.signal.aborted || seq !== reqSeq.current) return;
      if (res.ok && res.data && Array.isArray(res.data.items)) {
        const lastPage = Math.max(1, Math.ceil(res.data.total / AUDIT_PAGE_SIZE));
        if (page > lastPage) {
          setPage(lastPage);
          return;
        }
        setEntries(res.data.items);
        setTotal(res.data.total);
      } else {
        setEntries([]);
        setTotal(0);
        setError(res.error || 'Failed to load audit log');
      }
    } catch (err) {
      if (!controller.signal.aborted && seq === reqSeq.current) {
        setEntries([]);
        setTotal(0);
        setError(err instanceof Error ? err.message : 'Network error');
      }
    } finally {
      if (!controller.signal.aborted && seq === reqSeq.current) setLoading(false);
    }
  }, [ready, page, filters.eventId, filters.actorUserId, filters.category, filters.outcome, filters.resourceType, filters.resourceId, filters.from, filters.to, debouncedSearch]);

  useEffect(() => {
    void fetchAudit();
    return () => abortRef.current?.abort();
  }, [fetchAudit]);

  function pivotFilters(patch: Partial<FilterSnapshot>) {
    setFilterHistory((h) => [...h, filters]);
    setFilters((f) => ({ ...f, ...patch }));
    setPage(1);
    setSelected(null);
  }

  function restorePreviousFilters() {
    setFilterHistory((h) => {
      if (h.length === 0) return h;
      const prev = h[h.length - 1]!;
      setFilters(prev);
      setPage(1);
      setSelected(null);
      return h.slice(0, -1);
    });
  }

  const activeChips: Array<{ key: keyof FilterSnapshot; label: string }> = [];
  if (filters.category) activeChips.push({ key: 'category', label: `${c.category}: ${filters.category}` });
  if (filters.outcome) activeChips.push({ key: 'outcome', label: `${c.outcome}: ${auditOutcomeLabel(filters.outcome, lang)}` });
  if (filters.actorUserId) activeChips.push({ key: 'actorUserId', label: `${c.colWho}: ${filters.actorUserId.slice(0, 8)}…` });
  if (filters.resourceType) activeChips.push({ key: 'resourceType', label: `${c.colTarget}: ${auditResourceTypeLabel(filters.resourceType, lang)}` });
  if (filters.resourceId) activeChips.push({ key: 'resourceId', label: `ID: ${filters.resourceId.slice(0, 8)}…` });
  if (filters.eventId) activeChips.push({ key: 'eventId', label: `Op: ${filters.eventId.slice(0, 8)}…` });
  if (filters.from) activeChips.push({ key: 'from', label: `${c.from}: ${filters.from}` });
  if (filters.to) activeChips.push({ key: 'to', label: `${c.to}: ${filters.to}` });

  const columns: Column<AuditEntry>[] = [
    {
      header: c.colWhen,
      accessor: (item) => (
        <time dateTime={item.occurredAt} title={item.occurredAt} style={{ fontVariantNumeric: 'tabular-nums', fontSize: '12px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
          {formatTime(item.occurredAt)}
        </time>
      ),
      width: '150px',
    },
    {
      header: c.colWho,
      accessor: (item) => <span style={{ fontSize: '12.5px', fontWeight: item.actorDisplayName ? 500 : 400 }}>{actorLabel(item)}</span>,
      width: '170px',
    },
    {
      header: c.colAction,
      accessor: (item) => (
        <span style={{ fontWeight: 600, fontSize: '12.5px', color: 'var(--text-primary)' }}>
          {auditActionLabel(item.action, lang)}
        </span>
      ),
    },
    {
      header: c.colTarget,
      accessor: (item) => (
        <span style={{ fontSize: '12.5px', overflowWrap: 'anywhere' }}>
          {targetLabel(item)}
          {item.historicalResourceLabel && item.resourceDisplayName && item.historicalResourceLabel !== item.resourceDisplayName && (
            <small style={{ display: 'block', fontSize: '11px', color: 'var(--text-muted)' }}>
              ({c.historicalNote}: {item.historicalResourceLabel})
            </small>
          )}
        </span>
      ),
    },
    {
      header: c.colOutcome,
      accessor: (item) => (
        <span
          style={{
            fontSize: '12px',
            fontWeight: 600,
            color:
              item.outcome === 'SUCCESS'
                ? 'var(--status-success)'
                : item.outcome === 'DENIED'
                  ? 'var(--status-warning)'
                  : 'var(--status-danger)',
          }}
        >
          {auditOutcomeLabel(item.outcome, lang)}
        </span>
      ),
      width: '110px',
    },
  ];

  const changeEntries = selected?.changes ? Object.entries(selected.changes) : [];
  const totalPages = Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE));

  return (
    <AppShell
      title={c.title}
      breadcrumbs={[
        { label: c.bcAdmin, href: '/admin' },
        { label: c.bcOps },
        { label: c.title },
      ]}
      actions={
        <button type="button" className="btn btn-secondary" onClick={() => void fetchAudit()} disabled={loading}>
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> {c.refresh}
        </button>
      }
    >
      <div style={{ padding: '12px 22px', display: 'grid', gap: '10px' }}>
        {/* Compact Filter Strip */}
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '4px 10px', border: '1px solid var(--border-default)', borderRadius: 'var(--radius-sm)', background: 'var(--bg-panel)', minWidth: 'min(280px, 100%)', flex: '1 1 240px' }}>
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              value={filters.search}
              onChange={(e) => { setFilters((f) => ({ ...f, search: e.target.value })); setPage(1); }}
              placeholder={c.searchPlaceholder}
              aria-label={c.searchPlaceholder}
              style={{ border: 0, background: 'transparent', width: '100%', fontSize: '12.5px', outline: 'none' }}
            />
          </label>
          <input
            type="datetime-local"
            aria-label={c.from}
            value={filters.from}
            onChange={(e) => { setFilters((f) => ({ ...f, from: e.target.value })); setPage(1); }}
            style={{ fontSize: '12px' }}
          />
          <input
            type="datetime-local"
            aria-label={c.to}
            value={filters.to}
            onChange={(e) => { setFilters((f) => ({ ...f, to: e.target.value })); setPage(1); }}
            style={{ fontSize: '12px' }}
          />
          <select
            aria-label={c.outcome}
            value={filters.outcome}
            onChange={(e) => { setFilters((f) => ({ ...f, outcome: e.target.value })); setPage(1); }}
          >
            <option value="">{c.allOutcomes}</option>
            <option value="SUCCESS">{auditOutcomeLabel('SUCCESS', lang)}</option>
            <option value="DENIED">{auditOutcomeLabel('DENIED', lang)}</option>
            <option value="FAILURE">{auditOutcomeLabel('FAILURE', lang)}</option>
          </select>
          <button type="button" className="btn btn-secondary" aria-expanded={moreOpen} onClick={() => setMoreOpen((v) => !v)}>
            <Filter size={13} /> {c.moreFilters}
          </button>
          {!loading && !error && (
            <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums', marginInlineStart: 'auto' }}>
              {c.results(total)}
            </span>
          )}
        </div>

        {moreOpen && (
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', padding: '8px 10px', border: '1px solid var(--border-default)', borderRadius: '3px', background: 'var(--bg-surface)' }}>
            <select aria-label={c.category} value={filters.category} onChange={(e) => { setFilters((f) => ({ ...f, category: e.target.value })); setPage(1); }}>
              <option value="">{c.allCategories}</option>
              {['auth', 'authorization', 'identity', 'integrations', 'membership', 'unit', 'role', 'event', 'registry', 'briefing', 'command', 'evidence', 'task', 'scenario', 'medical', 'support', 'system'].map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
            <select aria-label={c.colTarget} value={filters.resourceType} onChange={(e) => { setFilters((f) => ({ ...f, resourceType: e.target.value })); setPage(1); }}>
              <option value="">{c.colTarget}: —</option>
              {['user', 'unit', 'role', 'membership', 'event', 'vehicle', 'briefing', 'evidence', 'operational_task', 'session'].map((rt) => (
                <option key={rt} value={rt}>{auditResourceTypeLabel(rt, lang)}</option>
              ))}
            </select>
          </div>
        )}

        {(activeChips.length > 0 || filterHistory.length > 0) && (
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
            {filterHistory.length > 0 && (
              <button type="button" className="btn btn-secondary" style={{ minHeight: '26px', fontSize: '11.5px', padding: '2px 8px' }} onClick={restorePreviousFilters}>
                <ArrowLeft size={12} /> {c.backFilter}
              </button>
            )}
            {activeChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={() => { setFilters((f) => ({ ...f, [chip.key]: '' })); setPage(1); }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  fontSize: '11.5px',
                  padding: '2px 8px',
                  border: '1px solid var(--border-default)',
                  background: 'var(--bg-surface)',
                  borderRadius: '3px',
                  cursor: 'pointer',
                }}
              >
                {chip.label} <X size={11} />
              </button>
            ))}
            {activeChips.length > 0 && (
              <button
                type="button"
                className="btn btn-ghost"
                style={{ fontSize: '11.5px', minHeight: '26px', padding: '2px 8px' }}
                onClick={() => { setFilters(EMPTY_FILTERS); setFilterHistory([]); setPage(1); window.history.replaceState(null, '', '/admin/audit'); }}
              >
                {c.clearFilters}
              </button>
            )}
          </div>
        )}

        {/* Table + Side Detail Panel */}
        <div style={{ display: 'grid', gridTemplateColumns: selected ? 'minmax(0, 1fr) 380px' : 'minmax(0, 1fr)', gap: '12px', alignItems: 'start' }}>
          <div>
            {loading ? (
              <LoadingState message={c.loading} />
            ) : error ? (
              <ErrorState message={error} onRetry={() => void fetchAudit()} />
            ) : entries.length === 0 ? (
              <EmptyState title={c.empty} />
            ) : (
              <DataTable
                columns={columns}
                data={entries}
                keyExtractor={(item) => item.id}
                onRowClick={(item) => { setSelected(item); setCopiedId(false); }}
              />
            )}
            {!loading && !error && total > AUDIT_PAGE_SIZE && (
              <nav aria-label={c.pagerAria} style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '12px', padding: '12px 0' }}>
                <button type="button" className="btn btn-secondary" disabled={page <= 1} onClick={() => { setSelected(null); setPage((p) => Math.max(1, p - 1)); }}>{c.prev}</button>
                <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{c.page} {page} / {totalPages}</span>
                <button type="button" className="btn btn-secondary" disabled={page >= totalPages} onClick={() => { setSelected(null); setPage((p) => p + 1); }}>{c.next}</button>
              </nav>
            )}
          </div>

          {selected && (
            <aside
              aria-label={c.inspectorTitle}
              style={{
                border: '1px solid var(--border-strong)',
                background: 'var(--bg-panel)',
                borderRadius: '4px',
                padding: '14px',
                display: 'grid',
                gap: '12px',
                position: 'sticky',
                top: '12px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: '13.5px' }}>{c.inspectorTitle}</strong>
                <button type="button" className="btn btn-ghost" aria-label={c.close} onClick={() => setSelected(null)}><X size={15} /></button>
              </div>
              <p style={{ margin: 0, fontSize: '13px', fontWeight: 500, lineHeight: 1.4 }}>
                {c.sentence(actorLabel(selected), auditActionLabel(selected.action, lang), targetLabel(selected), auditOutcomeLabel(selected.outcome, lang))}
              </p>
              <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '110px 1fr', gap: '6px 10px', fontSize: '12px' }}>
                <dt style={{ color: 'var(--text-secondary)' }}>{c.timestamp}</dt>
                <dd style={{ margin: 0, fontVariantNumeric: 'tabular-nums' }}>{formatTime(selected.occurredAt)}</dd>
                <dt style={{ color: 'var(--text-secondary)' }}>{c.colWho}</dt>
                <dd style={{ margin: 0 }}>{actorLabel(selected)}</dd>
                <dt style={{ color: 'var(--text-secondary)' }}>{c.colTarget}</dt>
                <dd style={{ margin: 0, overflowWrap: 'anywhere' }}>{targetLabel(selected)}</dd>
                <dt style={{ color: 'var(--text-secondary)' }}>{c.outcome}</dt>
                <dd style={{ margin: 0 }}>{auditOutcomeLabel(selected.outcome, lang)}</dd>
                {selected.ipAddress && (
                  <>
                    <dt style={{ color: 'var(--text-secondary)' }}>{c.ip}</dt>
                    <dd style={{ margin: 0, fontFamily: 'var(--font-mono)' }}>{selected.ipAddress}</dd>
                  </>
                )}
              </dl>

              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {selected.actorUserId && (
                  <button type="button" className="btn btn-secondary" style={{ fontSize: '11.5px', minHeight: '28px' }} onClick={() => pivotFilters({ actorUserId: selected.actorUserId! })}>
                    {c.filterByActor}
                  </button>
                )}
                {selected.resourceId && (
                  <button type="button" className="btn btn-secondary" style={{ fontSize: '11.5px', minHeight: '28px' }} onClick={() => pivotFilters({ resourceId: selected.resourceId!, resourceType: selected.resourceType ?? '' })}>
                    {c.filterByTarget}
                  </button>
                )}
              </div>

              {changeEntries.length > 0 && (
                <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '10px', display: 'grid', gap: '6px' }}>
                  <strong style={{ fontSize: '12px' }}>{c.beforeAfter}</strong>
                  {changeEntries.map(([key, val]) => {
                    const diff = val && typeof val === 'object' && ('from' in val || 'to' in val)
                      ? (val as { from?: unknown; to?: unknown })
                      : null;
                    return (
                      <div key={key} style={{ fontSize: '12px', background: 'var(--bg-surface)', padding: '6px 8px', borderRadius: '3px' }}>
                        <strong>{key}</strong>
                        {diff ? (
                          <div style={{ display: 'grid', gap: '2px', fontFamily: 'var(--font-mono)', fontSize: '11px', marginTop: '2px', overflowWrap: 'anywhere' }}>
                            <span style={{ color: 'var(--text-muted)' }}>− {JSON.stringify(diff.from ?? null)}</span>
                            <span style={{ color: 'var(--text-primary)' }}>+ {JSON.stringify(diff.to ?? null)}</span>
                          </div>
                        ) : (
                          <div style={{ fontFamily: 'var(--font-mono)', fontSize: '11px' }}>{JSON.stringify(val)}</div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <details style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '8px', fontSize: '11.5px', overflowWrap: 'anywhere' }}>
                <summary style={{ cursor: 'pointer', color: 'var(--text-secondary)' }}>{c.techDetails}</summary>
                <div style={{ marginTop: '6px', display: 'grid', gap: '4px' }}>
                  <div><code>{selected.action}</code></div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <code>{selected.id}</code>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      style={{ padding: '1px 6px', fontSize: '11px', minHeight: '22px' }}
                      onClick={() => {
                        void navigator.clipboard?.writeText(selected.id);
                        setCopiedId(true);
                      }}
                    >
                      <Copy size={11} /> {copiedId ? c.copied : c.copyId}
                    </button>
                  </div>
                </div>
              </details>
            </aside>
          )}
        </div>
      </div>
    </AppShell>
  );
}
