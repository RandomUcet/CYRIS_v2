'use client';
import workStyles from '@/components/common/OperationalWorkspace.module.css';

import React, { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { AppShell } from '@/components/layout/AppShell';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import { DataTable, Column } from '@/components/common/DataTable';
import { FilterBar } from '@/components/common/FilterBar';
import { RecordIdentifier, StatusBadge, PriorityBadge } from '@/components/common/Badges';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { useListScrollMemory } from '@/hooks/useListScrollMemory';
import { usePreferences } from '@/contexts/PreferencesContext';
import { getIncidentsCopy } from '@/lib/investigation-copy';
import { useIncidentView } from './incident-view';
import { IncidentPrioritySchema, IncidentResponseSchema, IncidentStatusSchema, type IncidentResponse } from '@cyris/contracts';
import { AlertTriangle, Plus, RefreshCw, X, Share2 } from 'lucide-react';

function initialStatus(value: string | null) {
  const parsed = IncidentStatusSchema.safeParse(value === 'REPORTED' ? 'NEW' : value === 'TRIAGED' ? 'ACTIVE' : value);
  return parsed.success ? parsed.data : '';
}

export default function IncidentsListPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const { rememberView } = useIncidentView();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { currentUser, hasPermission, viewAs } = useAuth();
  const { formatTime, t, locale } = usePreferences();
  const copy = getIncidentsCopy(locale);

  const [incidents, setIncidents] = useState<IncidentResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<'unavailable' | 'forbidden' | null>(null);
  const request = useRef(0);

  // Filters
  const [search, setSearch] = useState(() => searchParams.get('q') || '');
  const [statusFilter, setStatusFilter] = useState<string>(() => initialStatus(searchParams.get('status')));
  const [priorityFilter, setPriorityFilter] = useState<string>(() => {
    const parsed = IncidentPrioritySchema.safeParse(searchParams.get('priority'));
    return parsed.success ? parsed.data : '';
  });
  const listQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (search.trim()) params.set('q', search.trim());
    if (statusFilter) params.set('status', statusFilter);
    if (priorityFilter) params.set('priority', priorityFilter);
    return params.toString();
  }, [search, statusFilter, priorityFilter]);
  const { rememberScroll } = useListScrollMemory({
    userId: currentUser?.user.id,
    viewAsId: viewAs?.id,
    eventId,
    listKey: 'incidents',
    query: listQuery,
    ready: !loading && !error,
  });

  useEffect(() => {
    const next = new URLSearchParams(searchParams.toString());
    if (search.trim()) next.set('q', search.trim());
    else next.delete('q');
    if (statusFilter) next.set('status', statusFilter);
    else next.delete('status');
    if (priorityFilter) next.set('priority', priorityFilter);
    else next.delete('priority');
    const nextQuery = next.toString();
    if (nextQuery !== searchParams.toString()) {
      router.replace(nextQuery ? `/events/${eventId}/incidents?${nextQuery}` : `/events/${eventId}/incidents`, { scroll: false });
    }
  }, [search, statusFilter, priorityFilter, eventId, router, searchParams]);

  // Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  useDialogAccessibility(showCreateModal, () => {
    if (!submitting) setShowCreateModal(false);
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    title: '',
    summary: '',
    priority: 'HIGH',
    occurredAt: '',
  });

  const canCreate = !viewAs && hasPermission('incident.create', eventId);

  const fetchIncidents = useCallback(async () => {
    const current = ++request.current;
    setLoading(true);
    setError(null);
    const fail = (status?: number) => {
      setIncidents([]);
      setError(status === 401 || status === 403 || status === 404 ? 'forbidden' : 'unavailable');
    };
    try {
      const res = await apiClient.getIncidents(eventId);
      if (request.current !== current) return;
      const parsed = IncidentResponseSchema.array().safeParse(res.data);
      if (res.ok && parsed.success && parsed.data.every(row => row.eventId === eventId)) {
        setIncidents(parsed.data);
      } else {
        fail(res.status);
      }
    } catch {
      if (request.current === current) fail();
    } finally {
      if (request.current === current) setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    void fetchIncidents();
    return () => { request.current++; };
  }, [fetchIncidents]);

  const statusCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const inc of incidents) map[inc.status] = (map[inc.status] ?? 0) + 1;
    return map;
  }, [incidents]);

  const filteredIncidents = useMemo(() => {
    const fold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ł/g, 'l').replace(/ß/g, 'ss');
    const words = fold(search).trim().split(/\s+/).filter(Boolean);
    return incidents.filter(incident => {
      const text = fold([incident.incidentNumber, incident.title, incident.description].filter(Boolean).join(' '));
      return (!statusFilter || incident.status === statusFilter)
        && (!priorityFilter || incident.priority === priorityFilter)
        && words.every(word => text.includes(word));
    });
  }, [incidents, search, statusFilter, priorityFilter]);

  const handleCreateIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title.trim()) {
      setFormError(copy.titleRequired);
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      const res = await apiClient.createIncident(eventId, {
        title: formData.title.trim(),
        description: formData.summary.trim() || undefined,
        priority: formData.priority,
        occurredAt: formData.occurredAt ? new Date(formData.occurredAt).toISOString() : new Date().toISOString(),
      });

      if (res.ok && res.data) {
        setShowCreateModal(false);
        setFormData({ title: '', summary: '', priority: 'HIGH', occurredAt: '' });
        router.push(`/events/${eventId}/incidents/${res.data.id}`);
      } else {
        setFormError(res.error || copy.createError);
      }
    } catch (err: any) {
      setFormError(err.message || copy.createError);
    } finally {
      setSubmitting(false);
    }
  };

  const columns: Column<IncidentResponse>[] = [
    {
      header: copy.colIdentifier,
      accessor: (item) => <RecordIdentifier id={item.incidentNumber || '—'} prefix="" />,
      sortKey: 'incidentNumber',
      width: '125px',
    },
    {
      header: copy.colTitleImpact,
      accessor: (item) => (
        <div>
          <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{item.title}</div>
          {item.description && (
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
              {item.description}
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
      header: copy.colOccurred,
      accessor: (item) => (
        <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
          {formatTime(item.occurredAt || item.createdAt)}
        </span>
      ),
      sortKey: 'createdAt',
      width: '130px',
    },
  ];

  return (
    <AppShell breadcrumbs={[{ label: copy.breadcrumbSection }, { label: copy.breadcrumbPage }]}>
      <div className={workStyles.page}>
        <header className={workStyles.header}>
          <div className={workStyles.heading}>
            <h1>{t('page.incidents.title')}</h1>
            <p>{t('page.incidents.subtitle')}</p>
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
              onClick={fetchIncidents}
              disabled={loading}
              className="btn btn-secondary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <RefreshCw size={14} className={loading ? 'spin' : ''} />
              {t('action.refresh')}
            </button>
            {canCreate && (
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="btn btn-primary"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <Plus size={15} />
                {t('incidents.report')}
              </button>
            )}
          </div>
        </header>

        {!loading && !error && incidents.length > 0 && (
          <div className={workStyles.views} role="group" aria-label={copy.statusLabel}>
            <button
              type="button"
              className={workStyles.view}
              aria-pressed={statusFilter === ''}
              onClick={() => setStatusFilter('')}
            >
              {copy.allStatuses} ({incidents.length})
            </button>
            {IncidentStatusSchema.options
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
          onSearchChange={setSearch}
          searchPlaceholder={t('incidents.searchPlaceholder')}
          filters={[
            {
              label: copy.statusLabel,
              value: statusFilter,
              options: [
                { label: copy.allStatuses, value: '' },
                ...IncidentStatusSchema.options.map(value => ({ label: copy.statuses[value], value })),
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
          totalResults={!loading && !error ? filteredIncidents.length : undefined}
        />

        {loading ? (
          <LoadingState message={t('incidents.loading')} />
        ) : error ? (
          <ErrorState message={error === 'forbidden' ? copy.listForbidden : copy.listUnavailable}
            onRetry={error === 'unavailable' ? fetchIncidents : undefined} />
        ) : incidents.length === 0 ? (
          <EmptyState
            title={t('empty.incidents')}
            description={t('empty.incidents.desc')}
            actionLabel={canCreate ? t('incidents.report') : undefined}
            onAction={canCreate ? () => setShowCreateModal(true) : undefined}
          />
        ) : (
          <div
            style={{
              background: 'var(--bg-panel)',
              border: '1px solid var(--border-default)',
              borderRadius: 'var(--radius-sm)',
              overflow: 'hidden',
            }}
          >
            <DataTable
              columns={columns}
              data={filteredIncidents}
              keyExtractor={(item) => item.id}
              onRowClick={(item) => {
                const query = new URLSearchParams();
                if (search.trim()) query.set('q', search.trim());
                if (statusFilter) query.set('status', statusFilter);
                if (priorityFilter) query.set('priority', priorityFilter);
                rememberView({ incidentId: item.id, query: query.toString() });
                rememberScroll();
                router.push(`/events/${eventId}/incidents/${item.id}`);
              }}
              emptyMessage={copy.emptyFiltered}
              pageSize={50}
              pageResetKey={`${search}|${statusFilter}|${priorityFilter}`}
            />
          </div>
        )}

        {showCreateModal && (
          <div
            className="dialog-overlay dialog-overlay-top"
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
              style={{ maxWidth: '520px' }}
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
                  <AlertTriangle size={16} color="var(--accent-primary)" />
                  <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {copy.modalTitle}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleCreateIncident} style={{ padding: '18px' }}>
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
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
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

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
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

                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                      {copy.fieldOccurredAt}
                    </label>
                    <input
                      type="datetime-local"
                      value={formData.occurredAt}
                      onChange={(e) => setFormData({ ...formData, occurredAt: e.target.value })}
                      className="input-field"
                      style={{ width: '100%' }}
                    />
                  </div>
                </div>

                <div style={{ marginBottom: '18px' }}>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                    {copy.fieldSummary}
                  </label>
                  <textarea
                    rows={3}
                    placeholder={copy.fieldSummaryPlaceholder}
                    value={formData.summary}
                    onChange={(e) => setFormData({ ...formData, summary: e.target.value })}
                    className="input-field"
                    style={{ width: '100%', resize: 'vertical' }}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(false)}
                    className="btn btn-secondary"
                    disabled={submitting}
                  >
                    {copy.cancel}
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={submitting}>
                    {submitting ? copy.submitting : copy.submit}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
