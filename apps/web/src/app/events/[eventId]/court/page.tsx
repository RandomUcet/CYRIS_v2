'use client';
import workStyles from '@/components/common/OperationalWorkspace.module.css';

import React, { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { AppShell } from '@/components/layout/AppShell';
import { ResourcePicker } from '@/components/common/ResourcePicker';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import { DataTable, Column } from '@/components/common/DataTable';
import { FilterBar } from '@/components/common/FilterBar';
import { RecordIdentifier, StatusBadge } from '@/components/common/Badges';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { Award, Plus, RefreshCw, X, ArrowRight, BookOpen, FileText, Shield } from 'lucide-react';
import type { CourtCaseListItemDto } from '@cyris/contracts';
import { ct } from './court-i18n';
import { resolveCourtRoleProfile } from './court-workspace-model';

export default function CourtDocketPage() {
  const params = useParams();
  const eventId = params.eventId as string;
  const { currentUser, viewAs } = useAuth();
  const scope = JSON.stringify([eventId, currentUser?.user.id, viewAs?.id,
    currentUser?.memberships.find(membership => membership.eventId === eventId),
    currentUser?.platformPermissions]);
  return <CourtDocketWorkspace key={scope} eventId={eventId} />;
}

function CourtDocketWorkspace({ eventId }: { eventId: string }) {
  const router = useRouter();
  const { hasPermission, viewAs } = useAuth();
  const { formatDate, locale } = usePreferences();
  const tr = (key: Parameters<typeof ct>[1]) => ct(locale, key);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const [courtCases, setCourtCases] = useState<CourtCaseListItemDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<'unavailable' | 'forbidden' | null>(null);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const pageSize = 20;
  const request = useRef(0);
  const pager = useRef<HTMLElement>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const restorePagerFocus = useRef(false);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Modal: Create Court Case
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  useDialogAccessibility(showCreateModal, () => {
    if (!submitting) setShowCreateModal(false);
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    title: '',
    summary: '',
    originatingCaseId: '',
  });

  const canCreate = !viewAs && hasPermission('court.create', eventId);
  const roleProfile = resolveCourtRoleProfile({
    viewAsActive: Boolean(viewAs),
    canCreateCase: hasPermission('court.create', eventId),
    canUpdateCase: hasPermission('court.update', eventId),
    canAssignParty: hasPermission('court.assign', eventId),
    canManageCharges: hasPermission('court.charge.manage', eventId),
    canSubmitExhibit: hasPermission('court.exhibit.submit', eventId),
    canDecideExhibit: hasPermission('court.exhibit.decide', eventId),
    canManageHearing: hasPermission('court.hearing.manage', eventId),
    canCreateFiling: hasPermission('court.filing.create', eventId),
    canCreateDecision: hasPermission('court.decision.create', eventId),
    canReadRequests: hasPermission('court.request.read', eventId),
    canCreateRequest: hasPermission('court.request.create', eventId),
    canRespondRequest: hasPermission('court.request.respond', eventId),
  });

  const fetchCourtCases = useCallback(async () => {
    const current = ++request.current;
    setLoading(true);
    setError(null);
    const clear = (state: 'unavailable' | 'forbidden') => {
      setCourtCases([]);
      setTotal(0);
      setError(state);
    };
    try {
      const res = await apiClient.listCourtCases(eventId, { page, limit: pageSize, status: statusFilter || undefined });
      if (request.current !== current) return;
      const data = res.data;
      if (!res.ok || !data || data.page !== page || data.limit !== pageSize || !Array.isArray(data.items)
          || !Number.isSafeInteger(data.total) || data.total < 0 || !data.items.every(row => row?.eventId === eventId)) {
        clear(res.status === 401 || res.status === 403 || res.status === 404 ? 'forbidden' : 'unavailable');
        return;
      }
      const last = Math.max(1, Math.ceil(data.total / pageSize));
      if (page > last) {
        request.current++;
        setPage(last);
        return;
      }
      setCourtCases(data.items);
      setTotal(data.total);
    } catch {
      if (request.current === current) clear('unavailable');
    } finally {
      if (request.current === current) setLoading(false);
    }
  }, [eventId, page, statusFilter]);

  useEffect(() => {
    void fetchCourtCases();
    return () => { request.current++; };
  }, [fetchCourtCases]);

  useEffect(() => {
    if (loading || error || !restorePagerFocus.current) return;
    restorePagerFocus.current = false;
    (pager.current ?? refreshButton.current)?.focus();
  }, [loading, error]);

  function changePage(next: number) {
    restorePagerFocus.current = true;
    request.current++;
    setLoading(true);
    setPage(next);
  }

  function changeStatus(value: string) {
    if (value === statusFilter) return;
    restorePagerFocus.current = false;
    request.current++;
    setLoading(true);
    setStatusFilter(value);
    setPage(1);
  }

  const filteredCases = useMemo(() => {
    const fold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ł/g, 'l').replace(/ß/g, 'ss');
    const words = fold(search).trim().split(/\s+/).filter(Boolean);
    return courtCases.filter(row => {
      const text = fold([row.courtCaseNumber, row.title, row.summary, row.originatingCaseNumber].filter(Boolean).join(' '));
      return words.every(word => text.includes(word));
    });
  }, [courtCases, search]);

  const handleCreateCourtCase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreate || submitting) return;
    if (!formData.title.trim()) {
      setFormError(tr('docket.titleRequired'));
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      const res = await apiClient.createCourtCase(eventId, {
        title: formData.title.trim(),
        summary: formData.summary.trim() || undefined,
        originatingCaseId: formData.originatingCaseId.trim() || undefined,
        visibility: 'EVENT',
      });

      if (!mounted.current) return;
      if (res.ok && res.data) {
        setShowCreateModal(false);
        setFormData({ title: '', summary: '', originatingCaseId: '' });
        router.push(`/events/${eventId}/court/${res.data.id}`);
      } else {
        setFormError(res.error || tr('docket.createError'));
      }
    } catch {
      setFormError(tr('docket.createError'));
    } finally {
      setSubmitting(false);
    }
  };

  const columns: Column<CourtCaseListItemDto>[] = [
    {
      header: tr('docket.colNumber'),
      accessor: (row) => <RecordIdentifier value={row.courtCaseNumber} />,
      width: '130px',
    },
    {
      header: tr('docket.colTitle'),
      accessor: (row) => (
        <div>
          <div style={{ fontWeight: 600, color: 'var(--color-text-bright)' }}>{row.title}</div>
          {row.summary && (
            <div style={{ fontSize: '12px', color: 'var(--color-text-dim)', marginTop: '2px' }}>
              {row.summary.length > 100 ? `${row.summary.slice(0, 100)}…` : row.summary}
            </div>
          )}
        </div>
      ),
    },
    {
      header: tr('docket.colOrigin'),
      accessor: (row) =>
        row.originatingCaseId && row.originatingCaseNumber ? (
          <Link
            href={`/events/${eventId}/cases/${row.originatingCaseId}`}
            onClick={(e) => e.stopPropagation()}
            className="badge badge-neutral"
            style={{ textDecoration: 'none' }}
          >
            {row.originatingCaseNumber}
          </Link>
        ) : (
          <span style={{ color: 'var(--color-text-dim)', fontSize: '12px' }}>—</span>
        ),
      width: '140px',
    },
    {
      header: tr('docket.colStatus'),
      accessor: (row) => <StatusBadge status={row.status} />,
      width: '130px',
    },
    {
      header: tr('docket.colOpened'),
      accessor: (row) => (
        <span style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>{formatDate(row.openedAt)}</span>
      ),
      width: '110px',
    },
    {
      header: '',
      accessor: (row) => (
        <Link
          href={`/events/${eventId}/court/${row.id}`}
          className="btn btn-secondary btn-sm"
          style={{ padding: '3px 8px' }}
        >
          {tr('docket.openProceeding')} <ArrowRight size={13} style={{ marginLeft: '4px' }} />
        </Link>
      ),
      width: '135px',
    },
  ];

  return (
    <AppShell
      breadcrumbs={[
        { label: tr('breadcrumb.event'), href: `/events/${eventId}/overview` },
        { label: tr('breadcrumb.court'), href: `/events/${eventId}/court` },
      ]}
    >
      <div className={workStyles.page}>
        <header className={workStyles.header}>
          <div className={workStyles.heading}>
            <h1>{tr('docket.title')}</h1>
            <p>{tr('docket.subtitle')}</p>
          </div>
          <div className={workStyles.actions}>
            <button
              type="button"
              className="btn btn-secondary"
              ref={refreshButton}
              onClick={fetchCourtCases}
              disabled={loading}
              title={tr('docket.refresh')}
              aria-label={tr('docket.refresh')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <RefreshCw size={14} className={loading ? 'spin' : ''} />
              {tr('docket.refresh')}
            </button>
            {!viewAs &&
              (hasPermission('court.read', eventId) ||
                hasPermission('court.request.read', eventId) ||
                hasPermission('scenario.manage', eventId)) && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => router.push(`/events/${eventId}/legal-library`)}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  <BookOpen size={14} /> {tr('docket.legalLibrary')}
                </button>
              )}
            {hasPermission('court.request.read', eventId) && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => router.push(`/events/${eventId}/legal-requests`)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <FileText size={14} /> {tr('docket.requests')}
              </button>
            )}
            {canCreate && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setFormError(null);
                  setShowCreateModal(true);
                }}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <Plus size={14} />
                {tr('docket.create')}
              </button>
            )}
          </div>
        </header>

        <div
          style={{
            padding: '8px 12px',
            marginBottom: '10px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap',
            fontSize: '12.5px',
            background: 'var(--bg-panel)',
            border: '1px solid var(--border-default)',
            borderRadius: 'var(--radius-sm)',
          }}
        >
          <Shield size={14} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} aria-hidden />
          <strong>{tr(roleProfile.labelKey)}</strong>
          <span style={{ color: 'var(--text-secondary)' }}>{tr('role.boundaryNote')}</span>
        </div>

        <FilterBar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder={tr('docket.searchPlaceholder')}
          filters={[
            {
              label: tr('docket.statusFilter'),
              value: statusFilter,
              options: [
                { label: tr('docket.allStatuses'), value: '' },
                { label: tr('status.PREPARATION'), value: 'PREPARATION' },
                { label: tr('status.FILED'), value: 'FILED' },
                { label: tr('status.ACTIVE'), value: 'ACTIVE' },
                { label: tr('status.DELIBERATION'), value: 'DELIBERATION' },
                { label: tr('status.DECIDED'), value: 'DECIDED' },
                { label: tr('status.CLOSED'), value: 'CLOSED' },
              ],
              onChange: changeStatus,
            },
          ]}
        />

        {!loading && !error && total > pageSize && (
          <nav ref={pager} tabIndex={-1} className={workStyles.views} aria-label={tr('docket.pages')}>
            <button type="button" className={workStyles.view} disabled={page === 1}
              onClick={() => changePage(page - 1)}>{tr('docket.previous')}</button>
            <span role="status">{tr('docket.page')} {page} / {Math.ceil(total / pageSize)} · {total}</span>
            <button type="button" className={workStyles.view} disabled={page >= Math.ceil(total / pageSize)}
              onClick={() => changePage(page + 1)}>{tr('docket.next')}</button>
          </nav>
        )}

        {loading ? (
          <LoadingState message={tr('docket.loading')} />
        ) : error ? (
          <ErrorState message={tr(error === 'forbidden' ? 'docket.forbidden' : 'docket.unavailable')}
            onRetry={error === 'unavailable' ? fetchCourtCases : undefined} />
        ) : filteredCases.length === 0 ? (
          <EmptyState
            title={tr('docket.emptyTitle')}
            description={search.trim() && courtCases.length > 0 ? tr('docket.emptyPageSearch') : statusFilter ? tr('docket.emptyFiltered') : tr('docket.emptyDefault')}
          />
        ) : (
          <div style={{ marginTop: '16px' }}>
            <DataTable
              columns={columns}
              data={filteredCases}
              keyExtractor={(row) => row.id}
              onRowClick={(row) => router.push(`/events/${eventId}/court/${row.id}`)}
            />
          </div>
        )}

        {/* Modal: Create Court Case */}
        {showCreateModal && canCreate && (
          <div className="modal-backdrop" role="presentation">
            <div className="modal-dialog" role="dialog" aria-modal="true" aria-label={tr('docket.create')} style={{ maxWidth: '540px' }}>
              <div className="modal-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Award size={18} style={{ color: 'var(--color-accent-ops)' }} />
                  <h3 className="modal-title">{tr('docket.create')}</h3>
                </div>
                <button
                  type="button"
                  aria-label={tr('action.close')}
                  className="btn btn-ghost btn-sm"
                  disabled={submitting}
                  onClick={() => setShowCreateModal(false)}
                  style={{ padding: '4px' }}
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleCreateCourtCase} aria-busy={submitting}>
                <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  {formError && (
                    <div
                      role="alert"
                      style={{
                        padding: '10px 14px',
                        borderRadius: '4px',
                        background: 'rgba(239, 68, 68, 0.1)',
                        border: '1px solid var(--color-danger)',
                        color: 'var(--color-danger)',
                        fontSize: '13px',
                      }}
                    >
                      {formError}
                    </div>
                  )}

                  <div>
                    <label htmlFor="court-matter-title" className="field-label">
                      {tr('docket.caseTitleLabel')} *
                    </label>
                    <input
                      type="text"
                      className="field-input"
                      id="court-matter-title"
                      maxLength={255}
                      disabled={submitting}
                      value={formData.title}
                      onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                      required
                    />
                  </div>

                  <div>
                    <label htmlFor="court-matter-summary" className="field-label">
                      {tr('docket.summaryLabel')}
                    </label>
                    <textarea
                      className="field-input"
                      rows={3}
                      id="court-matter-summary"
                      maxLength={3000}
                      disabled={submitting}
                      value={formData.summary}
                      onChange={(e) => setFormData({ ...formData, summary: e.target.value })}
                    />
                  </div>

                  <div>
                    <ResourcePicker
                      eventId={eventId}
                      value={formData.originatingCaseId}
                      onChange={(value) => setFormData((current) => ({ ...current, originatingCaseId: value }))}
                      types="case"
                      disabled={submitting}
                      label={tr('docket.originLabel')}
                      placeholder={tr('docket.originPlaceholder')}
                    />
                  </div>
                </div>

                <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setShowCreateModal(false)}
                    disabled={submitting}
                  >
                    {tr('action.cancel')}
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={submitting}>
                    {submitting ? tr('action.saving') : tr('docket.create')}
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
