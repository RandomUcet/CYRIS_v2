'use client';
import workStyles from '@/components/common/OperationalWorkspace.module.css';
import styles from './CaseList.module.css';
import Link from 'next/link';

import React, { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { AppShell } from '@/components/layout/AppShell';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import { DataTable, Column } from '@/components/common/DataTable';
import { FilterBar } from '@/components/common/FilterBar';
import { RecordInspector } from '@/components/common/RecordInspector';
import { RecordIdentifier, StatusBadge, PriorityBadge } from '@/components/common/Badges';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { useListScrollMemory } from '@/hooks/useListScrollMemory';
import { usePreferences } from '@/contexts/PreferencesContext';
import { caseSearchTerms, matchesCaseSearch } from '@/lib/case-list-search';
import { CASE_LIST_SEARCH_MAX, caseHrefFromList, caseListParams } from '@/lib/case-list-location';
import { getCasesCopy } from '@/lib/investigation-copy';
import { getQueueInspectorCopy } from '@/lib/queue-inspector-copy';
import { ArrowRight, Briefcase, Eye, Plus, RefreshCw, X, Sparkles, Share2 } from 'lucide-react';
import { WritingAssistModal } from '@/components/intelligence/WritingAssistModal';

interface CaseItem {
  id: string;
  caseNumber: string;
  title: string;
  summary?: string | null;
  status: 'OPEN' | 'INVESTIGATING' | 'PENDING' | 'REFERRED' | 'CLOSED' | 'ARCHIVED';
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  owningUnitId?: string;
  leadUserId?: string;
  createdAt: string;
}

export default function CasesPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const { currentUser, viewAs } = useAuth();
  const scope = JSON.stringify([eventId, currentUser?.user.id, viewAs?.id,
    currentUser?.memberships.find(membership => membership.eventId === eventId),
    currentUser?.platformPermissions]);
  return <CasesWorkspace key={scope} eventId={eventId} />;
}

function CasesWorkspace({ eventId }: { eventId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { currentUser, hasPermission, viewAs } = useAuth();
  const { formatDate, locale } = usePreferences();
  const copy = getCasesCopy(locale);

  const [cases, setCases] = useState<CaseItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<'failed' | 'forbidden' | null>(null);
  const request = useRef<AbortController | null>(null);
  const listCurrent = !loading && !error;

  // Filters
  const initialFilters = caseListParams({ q: searchParams.get('q'), status: searchParams.get('status'), priority: searchParams.get('priority') });
  const [search, setSearch] = useState(() => initialFilters.get('q') || '');
  const [statusFilter, setStatusFilter] = useState(() => initialFilters.get('status') || '');
  const [priorityFilter, setPriorityFilter] = useState(() => initialFilters.get('priority') || '');
  const [selectedId, setSelectedId] = useState<string | null>(() => searchParams.get('selected'));
  const qCopy = getQueueInspectorCopy(locale);
  const listQuery = caseListParams({ q: search, status: statusFilter, priority: priorityFilter }).toString();
  const { rememberScroll } = useListScrollMemory({
    userId: currentUser?.user.id,
    viewAsId: viewAs?.id,
    eventId,
    listKey: 'cases',
    query: listQuery,
    ready: listCurrent,
  });
  const caseHref = (id: string) => caseHrefFromList(eventId, id, { q: search, status: statusFilter, priority: priorityFilter });

  useEffect(() => {
    const next = new URLSearchParams(searchParams.toString());
    const filters = caseListParams({ q: search, status: statusFilter, priority: priorityFilter });
    for (const key of ['q', 'status', 'priority']) {
      const value = filters.get(key);
      if (value) next.set(key, value);
      else next.delete(key);
    }
    const nextQuery = next.toString();
    if (nextQuery !== searchParams.toString()) {
      router.replace(nextQuery ? `/events/${eventId}/cases?${nextQuery}` : `/events/${eventId}/cases`, { scroll: false });
    }
  }, [search, statusFilter, priorityFilter, eventId, router, searchParams]);

  // Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showWritingAssist, setShowWritingAssist] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  useDialogAccessibility(showCreateModal, () => {
    if (!submitting) setShowCreateModal(false);
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    title: '',
    summary: '',
    priority: 'MEDIUM',
  });

  const canCreate = !viewAs && hasPermission('case.create', eventId);

  const fetchCases = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError(null);
    const fail = (status?: number) => {
      setCases([]);
      setError(status === 401 || status === 403 || status === 404 ? 'forbidden' : 'failed');
    };
    try {
      const res = await apiClient.getCases(eventId, controller.signal);
      if (controller.signal.aborted) return;
      if (res.ok && Array.isArray(res.data)) setCases(res.data);
      else fail(res.status);
    } catch {
      if (!controller.signal.aborted) fail();
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    void fetchCases();
    return () => request.current?.abort();
  }, [fetchCases]);

  const statusCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const c of cases) map[c.status] = (map[c.status] ?? 0) + 1;
    return map;
  }, [cases]);

  const filteredCases = useMemo(() => {
    const terms = caseSearchTerms(search);
    return cases.filter((c) => {
      const matchSearch = matchesCaseSearch(c, terms);

      const matchStatus = !statusFilter || c.status === statusFilter;
      const matchPriority = !priorityFilter || c.priority === priorityFilter;

      return matchSearch && matchStatus && matchPriority;
    });
  }, [cases, search, statusFilter, priorityFilter]);

  const handleCreateCase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title.trim()) {
      setFormError(copy.titleRequired);
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      const res = await apiClient.createCase(eventId, {
        title: formData.title.trim(),
        summary: formData.summary.trim() || undefined,
        priority: formData.priority,
      });

      if (res.ok && res.data) {
        setShowCreateModal(false);
        setFormData({ title: '', summary: '', priority: 'MEDIUM' });
        router.push(`/events/${eventId}/cases/${res.data.id}`);
      } else {
        setFormError(res.error || copy.createError);
      }
    } catch (err: any) {
      setFormError(err.message || copy.createError);
    } finally {
      setSubmitting(false);
    }
  };

  const columns: Column<CaseItem>[] = [
    {
      header: copy.colIdentifier,
      accessor: (item) => <RecordIdentifier id={item.caseNumber || '—'} prefix="" />,
      sortKey: 'caseNumber',
      width: '130px',
    },
    {
      header: copy.colTitleSummary,
      accessor: (item) => (
        <div>
          <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{item.title}</div>
          {item.summary && (
            <div
              style={{
                fontSize: '11.5px',
                color: 'var(--text-secondary)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                maxWidth: '460px',
              }}
            >
              {item.summary}
            </div>
          )}
        </div>
      ),
      sortKey: 'title',
    },
    {
      header: copy.colStatus,
      accessor: (item) => <StatusBadge status={item.status} />,
      sortKey: 'status',
      width: '120px',
    },
    {
      header: copy.colPriority,
      accessor: (item) => <PriorityBadge priority={item.priority} />,
      sortKey: 'priority',
      width: '110px',
    },
    {
      header: copy.colOpened,
      accessor: (item) => (
        <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{formatDate(item.createdAt)}</span>
      ),
      sortKey: 'createdAt',
      width: '110px',
    },
    {
      header: '',
      accessor: (item) => {
        const isSelected = selectedId === item.id;
        return (
          <button
            type="button"
            className={`${workStyles.rowInspectBtn} ${isSelected ? workStyles.rowInspectBtnActive : ''}`}
            aria-pressed={isSelected}
            aria-label={`${qCopy.inspect}: ${item.caseNumber || item.title}`}
            onClick={(e) => {
              e.stopPropagation();
              setSelectedId((prev) => (prev === item.id ? null : item.id));
            }}
          >
            <Eye size={13} />
            {qCopy.inspect}
          </button>
        );
      },
      width: '105px',
    },
  ];

  return (
    <AppShell breadcrumbs={[{ label: copy.breadcrumbSection }, { label: copy.breadcrumbPage }]}>
      <div className={workStyles.page}>
        <header className={workStyles.header}>
          <div className={workStyles.heading}>
            <h1>{copy.title}</h1>
            <p>{copy.subtitle}</p>
          </div>
          <div className={workStyles.actions}>
            <button
              type="button"
              onClick={() => router.push(`/events/${eventId}/relationships`)}
              className="btn btn-secondary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <Share2 size={14} />
              {copy.openGraph}
            </button>
            <button
              type="button"
              onClick={fetchCases}
              className="btn btn-secondary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <RefreshCw size={14} className={loading ? 'spin' : ''} />
              {copy.refresh}
            </button>
            {canCreate && (
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="btn btn-primary"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <Plus size={15} />
                {copy.newCase}
              </button>
            )}
          </div>
        </header>

        {/* Compact Status Quick-Pills */}
        {listCurrent && cases.length > 0 && (
          <div className={workStyles.views} role="group" aria-label={copy.statusLabel}>
            <button
              type="button"
              className={workStyles.view}
              aria-pressed={statusFilter === ''}
              onClick={() => setStatusFilter('')}
            >
              {copy.allStatuses} ({cases.length})
            </button>
            {(['OPEN', 'INVESTIGATING', 'PENDING', 'REFERRED', 'CLOSED'] as const)
              .filter((st) => (statusCounts[st] ?? 0) > 0 || statusFilter === st)
              .map((st) => (
                <button
                  key={st}
                  type="button"
                  className={workStyles.view}
                  aria-pressed={statusFilter === st}
                  onClick={() => setStatusFilter(statusFilter === st ? '' : st)}
                >
                  {copy.statuses[st] || st} ({statusCounts[st] ?? 0})
                </button>
              ))}
          </div>
        )}

        <FilterBar
          searchValue={search}
          onSearchChange={value => setSearch(value.slice(0, CASE_LIST_SEARCH_MAX))}
          searchPlaceholder={copy.searchPlaceholder}
          filters={[
            {
              label: copy.statusLabel,
              value: statusFilter,
              options: [
                { label: copy.allStatuses, value: '' },
                { label: copy.statuses.OPEN, value: 'OPEN' },
                { label: copy.statuses.INVESTIGATING, value: 'INVESTIGATING' },
                { label: copy.statuses.PENDING, value: 'PENDING' },
                { label: copy.statuses.REFERRED, value: 'REFERRED' },
                { label: copy.statuses.CLOSED, value: 'CLOSED' },
                { label: copy.statuses.ARCHIVED, value: 'ARCHIVED' },
              ],
              onChange: setStatusFilter,
            },
            {
              label: copy.priorityLabel,
              value: priorityFilter,
              options: [
                { label: copy.allPriorities, value: '' },
                { label: copy.priorities.CRITICAL, value: 'CRITICAL' },
                { label: copy.priorities.HIGH, value: 'HIGH' },
                { label: copy.priorities.MEDIUM, value: 'MEDIUM' },
                { label: copy.priorities.LOW, value: 'LOW' },
              ],
              onChange: setPriorityFilter,
            },
          ]}
          onReset={() => {
            setSearch('');
            setStatusFilter('');
            setPriorityFilter('');
          }}
          totalResults={listCurrent ? filteredCases.length : undefined}
        />

        {loading ? (
          <LoadingState message={copy.loading} />
        ) : error ? (
          <ErrorState message={error === 'forbidden' ? copy.listUnavailable : copy.loadError} onRetry={fetchCases} />
        ) : cases.length === 0 ? (
          <EmptyState
            title={copy.emptyTitle}
            description={copy.emptyDesc}
            actionLabel={canCreate ? copy.emptyAction : undefined}
            onAction={canCreate ? () => setShowCreateModal(true) : undefined}
          />
        ) : (() => {
          const selectedCase = filteredCases.find((c) => c.id === selectedId) ?? null;
          const tableNode = (
            <div className={workStyles.splitPanel}>
              <DataTable
                columns={columns}
                data={filteredCases}
                keyExtractor={(item) => item.id}
                selectedRowId={selectedCase?.id ?? null}
                onRowSelect={(item) => {
                  if (selectedId) setSelectedId(item.id);
                }}
                onRowClick={(item) => { rememberScroll(); router.push(caseHref(item.id)); }}
                compact={{
                  label: copy.title,
                  renderRow: item => (
                    <article className={styles.caseEntry}>
                      <Link href={caseHref(item.id)} onClick={rememberScroll} className={styles.caseLink}>
                        <RecordIdentifier id={item.caseNumber || '—'} prefix="" />
                        <strong>{item.title}</strong>
                      </Link>
                      {item.summary && <p className={styles.summary}>{item.summary}</p>}
                      <div className={styles.metadata}>
                        <StatusBadge status={item.status} />
                        <PriorityBadge priority={item.priority} />
                        <span className={styles.opened}>{copy.colOpened}: <time dateTime={item.createdAt}>{formatDate(item.createdAt)}</time></span>
                      </div>
                    </article>
                  ),
                }}
                emptyMessage={copy.emptyFiltered}
                pageSize={50}
                pageResetKey={`${search}|${statusFilter}|${priorityFilter}`}
              />
            </div>
          );
          if (!selectedCase) return tableNode;
          return (
            <div className={workStyles.splitWorkspace}>
              <div className={workStyles.splitMain}>{tableNode}</div>
              <div className={workStyles.splitInspector}>
                <RecordInspector
                  title={selectedCase.title}
                  isOpen
                  onClose={() => setSelectedId(null)}
                  rows={[
                    { label: qCopy.identifier, value: selectedCase.caseNumber || '—', copyable: Boolean(selectedCase.caseNumber) },
                    { label: qCopy.createdAt, value: formatDate(selectedCase.createdAt) },
                  ]}
                  actions={
                    <div className={workStyles.inspectorActions}>
                      <Link href={caseHref(selectedCase.id)} className="btn btn-primary btn-sm">
                        {qCopy.openFullRecord} <ArrowRight size={13} />
                      </Link>
                      <Link href={`/events/${eventId}/relationships?focus=${selectedCase.id}`} className="btn btn-secondary btn-sm">
                        {qCopy.openRelationships}
                      </Link>
                    </div>
                  }
                >
                  <div className={workStyles.inspectorBadges}>
                    <StatusBadge status={selectedCase.status} />
                    <PriorityBadge priority={selectedCase.priority} />
                  </div>
                  <div className={workStyles.inspectorSection}>
                    <h4 className={workStyles.inspectorSectionTitle}>{qCopy.summary}</h4>
                    <p className={workStyles.inspectorSummary}>
                      {selectedCase.summary || qCopy.noDescription}
                    </p>
                  </div>
                  <p className={workStyles.inspectorHint}>{qCopy.keyboardHint}</p>
                </RecordInspector>
              </div>
            </div>
          );
        })()}

        {showCreateModal && (
          <div
            className="dialog-overlay"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget && !submitting) setShowCreateModal(false);
            }}
          >
            <div
              className="dialog-surface form-dialog-surface"
              role="dialog"
              aria-modal="true"
              aria-label={copy.modalAria}
              style={{ maxWidth: '540px' }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '14px 18px',
                  background: 'var(--bg-inset)',
                  borderBottom: '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Briefcase size={16} color="var(--accent-primary)" />
                  <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {copy.modalTitle}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--text-muted)',
                    cursor: 'pointer',
                    padding: '4px',
                  }}
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleCreateCase} style={{ padding: '18px' }}>
                {formError && (
                  <div
                    role="alert"
                    style={{
                      padding: '8px 12px',
                      marginBottom: '14px',
                      background: 'rgba(239, 68, 68, 0.12)',
                      border: '1px solid var(--status-danger)',
                      borderRadius: 'var(--radius-sm)',
                      fontSize: '12px',
                      color: 'var(--status-danger)',
                    }}
                  >
                    {formError}
                  </div>
                )}

                <div style={{ marginBottom: '14px' }}>
                  <label
                    style={{
                      display: 'block',
                      fontSize: '11.5px',
                      fontWeight: 600,
                      color: 'var(--text-secondary)',
                      marginBottom: '6px',
                    }}
                  >
                    {copy.fieldTitle}
                  </label>
                  <input
                    type="text"
                    required
                    placeholder={copy.fieldTitlePlaceholder}
                    value={formData.title}
                    onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                    className="input-field"
                    style={{ width: '100%' }}
                    autoFocus
                  />
                </div>

                <div style={{ marginBottom: '14px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                    <label
                      style={{
                        fontSize: '11.5px',
                        fontWeight: 600,
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {copy.fieldSummary}
                    </label>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setShowWritingAssist(true)}
                      disabled={!formData.summary.trim()}
                      style={{ fontSize: '11px', padding: '3px 8px' }}
                    >
                      <Sparkles size={11} />
                      {copy.writingAssist}
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    placeholder={copy.fieldSummaryPlaceholder}
                    value={formData.summary}
                    onChange={(e) => setFormData({ ...formData, summary: e.target.value })}
                    className="input-field"
                    style={{ width: '100%', resize: 'vertical' }}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '18px' }}>
                  <div>
                    <label
                      style={{
                        display: 'block',
                        fontSize: '11.5px',
                        fontWeight: 600,
                        color: 'var(--text-secondary)',
                        marginBottom: '6px',
                      }}
                    >
                      {copy.fieldPriority}
                    </label>
                    <select
                      value={formData.priority}
                      onChange={(e) => setFormData({ ...formData, priority: e.target.value })}
                      className="select-field"
                      style={{ width: '100%' }}
                    >
                      <option value="LOW">{copy.priorities.LOW}</option>
                      <option value="MEDIUM">{copy.priorities.MEDIUM}</option>
                      <option value="HIGH">{copy.priorities.HIGH}</option>
                      <option value="CRITICAL">{copy.priorities.CRITICAL}</option>
                    </select>
                  </div>
                </div>

                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'flex-end',
                    gap: '8px',
                    borderTop: '1px solid var(--border-subtle)',
                    paddingTop: '14px',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(false)}
                    className="btn btn-secondary"
                    disabled={submitting}
                  >
                    {copy.cancel}
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={submitting}>
                    {submitting ? copy.creating : copy.createSubmit}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
        <WritingAssistModal
          isOpen={showWritingAssist}
          onClose={() => setShowWritingAssist(false)}
          initialText={formData.summary}
          fieldLabel={copy.fieldSummary}
          context="case_scope"
          onApply={(summary) => {
            setFormData((current) => ({ ...current, summary }));
            setShowWritingAssist(false);
          }}
        />
      </div>
    </AppShell>
  );
}
