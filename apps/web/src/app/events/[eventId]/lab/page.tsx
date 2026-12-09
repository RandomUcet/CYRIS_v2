'use client';
import workStyles from '@/components/common/OperationalWorkspace.module.css';

import React, { useCallback, useEffect, useState, useMemo } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { AppShell } from '@/components/layout/AppShell';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import { DataTable, Column } from '@/components/common/DataTable';
import { FilterBar } from '@/components/common/FilterBar';
import { RecordIdentifier, StatusBadge } from '@/components/common/Badges';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { ResourcePicker } from '@/components/common/ResourcePicker';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { getLabDomainCopy } from '@/lib/domain-workspaces-copy';
import { FlaskConical, Plus, RefreshCw, X } from 'lucide-react';

type LabItem = import('@cyris/contracts').LabAnalysisResponse;

export default function LabListPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const { currentUser, viewAs, loading } = useAuth();
  if (loading) return <AppShell><LoadingState /></AppShell>;
  return (
    <LabWorkspace
      key={JSON.stringify([
        eventId,
        currentUser?.user.id,
        viewAs?.id,
        currentUser?.memberships.find((m) => m.eventId === eventId)?.permissions,
      ])}
      eventId={eventId}
    />
  );
}

function LabWorkspace({ eventId }: { eventId: string }) {
  const router = useRouter();
  const { hasPermission, user, viewAs } = useAuth();
  const { formatDate, locale } = usePreferences();
  const copy = getLabDomainCopy(locale);
  const sourceEvidence = useSearchParams().get('fromEvidence');
  const [evidenceLabel, setEvidenceLabel] = useState('');

  const [analyses, setAnalyses] = useState<LabItem[]>([]);
  const [unitsResult, setUnitsResult] = useState<{
    attempt: number;
    units: Array<{ id: string; name: string }> | null;
  } | null>(null);
  const [unitsAttempt, setUnitsAttempt] = useState(0);
  const [workspace, setWorkspace] = useState<'all' | 'mine' | 'requested' | 'unassigned' | 'unit' | 'completed'>('all');
  const [selectedUnitId, setSelectedUnitId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Request form
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  useDialogAccessibility(showCreateModal, () => {
    if (!submitting) setShowCreateModal(false);
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    analysisType: '',
    purpose: '',
    evidenceId: '',
    assignedUnitId: '',
  });

  const canRequest = !viewAs && hasPermission('lab.request', eventId);
  const needsUnits = (showCreateModal && canRequest) || workspace === 'unit';
  const unitLoad = unitsResult?.attempt === unitsAttempt ? unitsResult : null;
  const labUnits = unitLoad?.units ?? [];
  const selectedLab = formData.assignedUnitId
    ? labUnits.find(({ id }) => id === formData.assignedUnitId)
    : labUnits.length === 1 ? labUnits[0] : undefined;

  const retryUnits = useCallback(() => setUnitsAttempt((attempt) => attempt + 1), []);
  const openRequest = useCallback(() => {
    retryUnits();
    setShowCreateModal(true);
  }, [retryUnits]);

  useEffect(() => {
    if (!needsUnits) return;
    const controller = new AbortController();
    void apiClient.getLabUnits(eventId, controller.signal).then((response) => {
      if (!controller.signal.aborted) {
        const units = response.ok && Array.isArray(response.data) ? response.data : null;
        setUnitsResult({ attempt: unitsAttempt, units });
        if (units) setSelectedUnitId((current) => units.some(({ id }) => id === current) ? current : '');
      }
    });
    return () => controller.abort();
  }, [eventId, needsUnits, unitsAttempt]);

  useEffect(() => {
    if (!sourceEvidence || !canRequest) return;
    let active = true;
    apiClient.getEvidenceItem(eventId, encodeURIComponent(sourceEvidence)).then((response) => {
      if (!active) return;
      openRequest();
      const record = response.data?.evidence ?? response.data;
      if (response.ok && record?.id === sourceEvidence) {
        setFormData((current) => ({ ...current, evidenceId: record.id }));
        setEvidenceLabel(`${record.evidenceNumber} · ${record.title}`);
      } else {
        setFormError(copy.evidenceLoadError);
      }
      router.replace(`/events/${eventId}/lab`, { scroll: false });
    });
    return () => {
      active = false;
    };
  }, [sourceEvidence, canRequest, eventId, router, openRequest, copy.evidenceLoadError]);

  const fetchAnalyses = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getLabAnalyses(eventId);
      if (res.ok && res.data) {
        setAnalyses(res.data);
      } else {
        setError(res.error || copy.loadError);
      }
    } catch (err: any) {
      setError(err.message || copy.networkError);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (eventId) {
      fetchAnalyses();
    }
  }, [eventId]);

  const viewCounts = useMemo(() => {
    const uid = user?.user.id;
    return {
      all: analyses.length,
      mine: analyses.filter((a) => a.assignedToUserId === uid).length,
      requested: analyses.filter((a) => a.requestedByUserId === uid).length,
      unassigned: analyses.filter((a) => !a.assignedToUserId).length,
      unit: analyses.filter((a) => Boolean(a.assignedUnitId)).length,
      completed: analyses.filter((a) => ['COMPLETED', 'APPROVED'].includes(a.status)).length,
    };
  }, [analyses, user?.user.id]);

  const filteredAnalyses = useMemo(() => {
    return analyses.filter((a) => {
      const workspaceMatch =
        workspace === 'all' ||
        (workspace === 'mine' && a.assignedToUserId === user?.user.id) ||
        (workspace === 'requested' && a.requestedByUserId === user?.user.id) ||
        (workspace === 'unassigned' && !a.assignedToUserId) ||
        (workspace === 'unit' && Boolean(a.assignedUnitId) && (!selectedUnitId || a.assignedUnitId === selectedUnitId)) ||
        (workspace === 'completed' && ['COMPLETED', 'APPROVED'].includes(a.status));
      const q = search.trim().toLowerCase();
      const matchSearch =
        !q ||
        a.analysisNumber?.toLowerCase().includes(q) ||
        a.analysisType?.toLowerCase().includes(q) ||
        a.purpose?.toLowerCase().includes(q);

      const matchStatus = !statusFilter || a.status === statusFilter;
      return workspaceMatch && matchSearch && matchStatus;
    });
  }, [analyses, search, statusFilter, workspace, selectedUnitId, user?.user.id]);

  const handleCreateAnalysis = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canRequest || submitting || !selectedLab) return;
    if (!formData.analysisType.trim()) {
      setFormError(copy.typeRequired);
      return;
    }
    if (!formData.evidenceId.trim()) {
      setFormError(copy.evidenceRequired);
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      const res = await apiClient.createLabAnalysis(eventId, {
        analysisType: formData.analysisType.trim(),
        purpose: formData.purpose.trim() || undefined,
        evidenceIds: [formData.evidenceId.trim()],
        assignedUnitId: selectedLab.id,
      });

      if (res.ok && res.data) {
        setShowCreateModal(false);
        setEvidenceLabel('');
        setFormData({ analysisType: '', purpose: '', evidenceId: '', assignedUnitId: '' });
        router.push(`/events/${eventId}/lab/${res.data.id}`);
      } else {
        setFormError(res.error || copy.createError);
      }
    } catch (err: any) {
      setFormError(err.message || copy.createError);
    } finally {
      setSubmitting(false);
    }
  };

  const columns: Column<LabItem>[] = [
    {
      header: copy.colIdentifier,
      accessor: (item) => <RecordIdentifier id={item.analysisNumber || '—'} prefix="" />,
      sortKey: 'analysisNumber',
      width: '125px',
    },
    {
      header: copy.colTitleObjective,
      accessor: (item) => (
        <div>
          <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
            {item.analysisType}
          </div>
          {item.purpose && (
            <div
              style={{
                fontSize: '11.5px',
                color: 'var(--text-secondary)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                maxWidth: '420px',
              }}
            >
              {item.purpose}
            </div>
          )}
        </div>
      ),
      sortKey: 'title',
    },
    {
      header: copy.colStage,
      accessor: (item) => <StatusBadge status={item.status} />,
      sortKey: 'status',
      width: '130px',
    },
    {
      header: copy.colAnalyst,
      accessor: (item) => (
        <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
          {item.assignedToUserId ? copy.assignedAnalyst : copy.unassignedAnalyst}
        </span>
      ),
      width: '150px',
    },
    {
      header: copy.colRequested,
      accessor: (item) => (
        <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{formatDate(item.createdAt)}</span>
      ),
      sortKey: 'createdAt',
      width: '110px',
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
              onClick={() => { void fetchAnalyses(); if (needsUnits) retryUnits(); }}
              className="btn btn-secondary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <RefreshCw size={14} className={loading ? 'spin' : ''} />
              {copy.refresh}
            </button>
            {canRequest && (
              <button
                type="button"
                onClick={openRequest}
                className="btn btn-primary"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <Plus size={15} />
                {copy.requestBtn}
              </button>
            )}
          </div>
        </header>

        {/* Queue Work Views with live counters */}
        <div className={workStyles.views} role="group" aria-label={copy.workViewAria}>
          {(['all', 'mine', 'requested', 'unassigned', 'unit', 'completed'] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => {
                if (value === 'unit' && workspace !== 'unit' && !needsUnits) retryUnits();
                setWorkspace(value);
              }}
              className={workStyles.view}
              aria-pressed={workspace === value}
            >
              {copy.views[value]} ({viewCounts[value]})
            </button>
          ))}
          {workspace === 'unit' && unitLoad?.units && (
            <select
              aria-label={copy.labUnitAria}
              value={selectedUnitId}
              onChange={(e) => setSelectedUnitId(e.target.value)}
              className="input-field"
            >
              <option value="">{copy.allUnits}</option>
              {labUnits.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.name}
                </option>
              ))}
            </select>
          )}
          {workspace === 'unit' && !unitLoad && <span role="status">{copy.unitsLoading}</span>}
          {workspace === 'unit' && unitLoad && !unitLoad.units && (
            <button type="button" className="btn btn-secondary" onClick={retryUnits}>{copy.unitsRetry}</button>
          )}
        </div>

        <FilterBar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder={copy.searchPlaceholder}
          filters={[
            {
              label: copy.stageLabel,
              value: statusFilter,
              options: [
                { label: copy.allStages, value: '' },
                { label: copy.stages.REQUESTED, value: 'REQUESTED' },
                { label: copy.stages.ACCEPTED, value: 'ACCEPTED' },
                { label: copy.stages.IN_PROGRESS, value: 'IN_PROGRESS' },
                { label: copy.stages.COMPLETED, value: 'COMPLETED' },
                { label: copy.stages.APPROVED, value: 'APPROVED' },
              ],
              onChange: setStatusFilter,
            },
          ]}
          onReset={() => {
            setSearch('');
            setStatusFilter('');
          }}
          totalResults={filteredAnalyses.length}
        />

        {loading ? (
          <LoadingState message={copy.loading} />
        ) : error ? (
          <ErrorState message={error} onRetry={fetchAnalyses} />
        ) : analyses.length === 0 ? (
          <EmptyState
            title={copy.emptyTitle}
            description={copy.emptyDesc}
            actionLabel={canRequest ? copy.emptyAction : undefined}
            onAction={canRequest ? openRequest : undefined}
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
              data={filteredAnalyses}
              keyExtractor={(item) => item.id}
              onRowClick={(item) => router.push(`/events/${eventId}/lab/${item.id}`)}
              emptyMessage={copy.emptyFiltered}
            />
          </div>
        )}

        {/* Modal: Request Analysis */}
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
              aria-label={copy.modalTitle}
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
                  <FlaskConical size={16} color="var(--accent-primary)" />
                  <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {copy.modalTitle}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  disabled={submitting}
                  style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleCreateAnalysis} className="form-dialog-body" style={{ padding: '18px' }}>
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
                  <label htmlFor="lab-request-unit" style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                    {copy.responsibleLab}
                  </label>
                  <select
                    id="lab-request-unit"
                    required
                    disabled={submitting || !labUnits.length}
                    aria-describedby="lab-unit-status"
                    value={selectedLab?.id ?? ''}
                    onChange={(e) => setFormData((current) => ({ ...current, assignedUnitId: e.target.value }))}
                    className="input-field"
                    style={{ width: '100%' }}
                  >
                    <option value="" disabled>{copy.selectLab}</option>
                    {labUnits.map((unit) => <option key={unit.id} value={unit.id}>{unit.name}</option>)}
                  </select>
                  <div id="lab-unit-status">
                    {!unitLoad && <p role="status">{copy.unitsLoading}</p>}
                    {unitLoad && !unitLoad.units && <p role="alert">{copy.unitsError}</p>}
                    {unitLoad?.units?.length === 0 && <p role="status">{copy.unitsEmpty}</p>}
                    {labUnits.length > 0 && formData.assignedUnitId && !selectedLab && (
                      <p role="status">{copy.unitNoLongerAvailable}</p>
                    )}
                    {unitLoad && !labUnits.length && (
                      <button type="button" className="btn btn-secondary" onClick={retryUnits}>{copy.unitsRetry}</button>
                    )}
                  </div>
                </div>

                <div style={{ marginBottom: '14px' }}>
                  <label htmlFor="lab-request-type" style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                    {copy.analysisTypeLabel}
                  </label>
                  <input
                    id="lab-request-type"
                    type="text"
                    required
                    placeholder={copy.analysisTypePlaceholder}
                    maxLength={64}
                    list="laboratory-analysis-types"
                    value={formData.analysisType}
                    onChange={(e) => setFormData({ ...formData, analysisType: e.target.value })}
                    className="input-field"
                    style={{ width: '100%' }}
                    autoFocus
                  />
                </div>

                <datalist id="laboratory-analysis-types">
                  {copy.presets.map((type) => (
                    <option key={type} value={type} />
                  ))}
                </datalist>

                <div style={{ marginBottom: '14px' }}>
                  {evidenceLabel ? (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                      <strong>{evidenceLabel}</strong>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={() => {
                          setEvidenceLabel('');
                          setFormData((current) => ({ ...current, evidenceId: '' }));
                        }}
                      >
                        {copy.changeEvidence}
                      </button>
                    </div>
                  ) : (
                    <ResourcePicker
                      eventId={eventId}
                      value={formData.evidenceId}
                      onChange={(value) => setFormData({ ...formData, evidenceId: value })}
                      label={copy.evidenceLabel}
                      types="evidence"
                    />
                  )}
                </div>

                <div style={{ marginBottom: '18px' }}>
                  <label htmlFor="lab-request-purpose" style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                    {copy.purposeLabel}
                  </label>
                  <textarea
                    id="lab-request-purpose"
                    rows={4}
                    placeholder={copy.purposePlaceholder}
                    maxLength={10000}
                    value={formData.purpose}
                    onChange={(e) => setFormData({ ...formData, purpose: e.target.value })}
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
                  <button type="submit" className="btn btn-primary" disabled={submitting || !selectedLab}>
                    {submitting ? '…' : copy.submit}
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
