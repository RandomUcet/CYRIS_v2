'use client';
import workStyles from '@/components/common/OperationalWorkspace.module.css';

import React, { useEffect, useRef, useState, useMemo } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { AppShell } from '@/components/layout/AppShell';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import { useUnsavedDraft } from '@/hooks/useUnsavedDraft';
import { DataTable, Column } from '@/components/common/DataTable';
import { FilterBar } from '@/components/common/FilterBar';
import { RecordInspector } from '@/components/common/RecordInspector';
import { RecordIdentifier, StatusBadge } from '@/components/common/Badges';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { ResourcePicker } from '@/components/common/ResourcePicker';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { getLabDomainCopy } from '@/lib/domain-workspaces-copy';
import { getQueueInspectorCopy } from '@/lib/queue-inspector-copy';
import { ArrowRight, Eye, FlaskConical, Plus, RefreshCw, X } from 'lucide-react';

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
  const searchParams = useSearchParams();
  const sourceEvidence = searchParams.get('fromEvidence');
  const [evidenceLabel, setEvidenceLabel] = useState('');

  const [analyses, setAnalyses] = useState<LabItem[]>([]);
  const [labUnits, setLabUnits] = useState<Array<{ id: string; name: string }>>([]);
  const [workspace, setWorkspace] = useState<'all' | 'mine' | 'requested' | 'unassigned' | 'unit' | 'completed'>('all');
  const [selectedUnitId, setSelectedUnitId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(() => searchParams.get('selected'));
  const qCopy = getQueueInspectorCopy(locale);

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
  const requestAbort = useRef<AbortController | null>(null);
  const isLabDraftDirty = Boolean(
    formData.analysisType.trim() || formData.purpose.trim() || formData.evidenceId.trim() || formData.assignedUnitId
  );
  const { hasRestoredDraft: hasLabDraft, clearDraft: clearLabDraft } = useUnsavedDraft({
    storageKey: `lab-create:${eventId}`,
    value: { ...formData, evidenceLabel },
    isDirty: isLabDraftDirty,
    onRestore: (saved: typeof formData & { evidenceLabel?: string }) => {
      setFormData({
        analysisType: saved.analysisType ?? '',
        purpose: saved.purpose ?? '',
        evidenceId: saved.evidenceId ?? '',
        assignedUnitId: saved.assignedUnitId ?? '',
      });
      if (saved.evidenceLabel) setEvidenceLabel(saved.evidenceLabel);
    },
  });

  useEffect(() => {
    if (!sourceEvidence || !canRequest) return;
    let active = true;
    apiClient.getEvidenceItem(eventId, encodeURIComponent(sourceEvidence)).then((response) => {
      if (!active) return;
      setShowCreateModal(true);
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
  }, [sourceEvidence, canRequest, eventId, router]);

  const fetchAnalyses = async () => {
    requestAbort.current?.abort();
    const controller = new AbortController();
    requestAbort.current = controller;
    setLoading(true);
    setError(null);
    try {
      const [analysesRes, unitsRes] = await Promise.allSettled([
        apiClient.getLabAnalyses(eventId, undefined, controller.signal),
        apiClient.getLabUnits(eventId, controller.signal),
      ]);
      if (controller.signal.aborted) return;
      if (analysesRes.status === 'fulfilled' && analysesRes.value.ok && analysesRes.value.data) {
        setAnalyses(analysesRes.value.data);
      } else {
        const message =
          analysesRes.status === 'fulfilled'
            ? analysesRes.value.error || copy.loadError
            : analysesRes.reason instanceof Error
              ? analysesRes.reason.message
              : copy.networkError;
        setError(message);
      }
      if (unitsRes.status === 'fulfilled' && unitsRes.value.ok && unitsRes.value.data) {
        setLabUnits(unitsRes.value.data);
      }
    } catch (err: any) {
      if (!controller.signal.aborted) {
        setError(err.message || copy.networkError);
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    if (eventId) {
      void fetchAnalyses();
    }
    return () => requestAbort.current?.abort();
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
    if (!canRequest || submitting) return;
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
        assignedUnitId: formData.assignedUnitId || (labUnits.length === 1 ? labUnits[0]?.id : undefined),
      });

      if (res.ok && res.data) {
        clearLabDraft();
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
      accessor: (item) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
          <StatusBadge status={item.status} />
          {item.reportAvailable && (
            <span style={{ fontSize: '10.5px', fontWeight: 600, color: 'var(--status-success, #16a34a)' }}>
              {locale === 'cs' ? 'Schválená zpráva' : locale === 'de' ? 'Bericht freigegeben' : locale === 'pl' ? 'Raport zatwierdzony' : 'Approved report'}
            </span>
          )}
        </div>
      ),
      sortKey: 'status',
      width: '145px',
    },
    {
      header: copy.colAnalyst,
      accessor: (item) => (
        <div>
          <span style={{ fontSize: '12px', color: item.analystName ? 'var(--text-primary)' : 'var(--text-secondary)', fontWeight: item.analystName ? 500 : 400 }}>
            {item.analystName || (item.assignedToUserId ? copy.assignedAnalyst : copy.unassignedAnalyst)}
          </span>
          {item.unitName && (
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{item.unitName}</div>
          )}
        </div>
      ),
      width: '180px',
    },
    {
      header: copy.colRequested,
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
            aria-label={`${qCopy.inspect}: ${item.analysisNumber || item.analysisType}`}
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
              onClick={fetchAnalyses}
              className="btn btn-secondary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <RefreshCw size={14} className={loading ? 'spin' : ''} />
              {copy.refresh}
            </button>
            {canRequest && (
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="btn btn-primary"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <Plus size={15} />
                {copy.requestBtn}
              </button>
            )}
          </div>
        </header>

        {hasLabDraft && canRequest && !showCreateModal && (
          <div className="draft-notice" role="status">
            <span>
              {locale === 'cs'
                ? 'Rozpracovaná žádanka o laboratorní rozbor byla obnovena.'
                : locale === 'de'
                  ? 'Ein ungespeicherter Laborauftrags-Entwurf wurde wiederhergestellt.'
                  : locale === 'pl'
                    ? 'Przywrócono niezapisaną wersję roboczą zlecenia laboratoryjnego.'
                    : 'An unsaved laboratory request draft was restored.'}
            </span>
            <div style={{ display: 'flex', gap: '8px', flexShrink: 0 }}>
              <button type="button" className="btn btn-secondary" style={{ fontSize: '11px', padding: '3px 10px' }} onClick={() => setShowCreateModal(true)}>
                {copy.requestBtn}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ fontSize: '11px', padding: '3px 8px' }}
                onClick={() => {
                  clearLabDraft();
                  setEvidenceLabel('');
                  setFormData({ analysisType: '', purpose: '', evidenceId: '', assignedUnitId: '' });
                }}
              >
                {copy.cancel}
              </button>
            </div>
          </div>
        )}

        {/* Queue Work Views with live counters */}
        <div className={workStyles.views} role="group" aria-label={copy.workViewAria}>
          {(['all', 'mine', 'requested', 'unassigned', 'unit', 'completed'] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setWorkspace(value)}
              className={workStyles.view}
              aria-pressed={workspace === value}
            >
              {copy.views[value]} ({viewCounts[value]})
            </button>
          ))}
          {workspace === 'unit' && (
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
            onAction={canRequest ? () => setShowCreateModal(true) : undefined}
          />
        ) : (() => {
          const selectedAnalysis = filteredAnalyses.find((item) => item.id === selectedId) ?? null;
          const tableNode = (
            <div className={workStyles.splitPanel}>
              <DataTable
                columns={columns}
                data={filteredAnalyses}
                keyExtractor={(item) => item.id}
                selectedRowId={selectedAnalysis?.id ?? null}
                onRowSelect={(item) => {
                  if (selectedId) setSelectedId(item.id);
                }}
                onRowClick={(item) => router.push(`/events/${eventId}/lab/${item.id}`)}
                emptyMessage={copy.emptyFiltered}
                pageSize={25}
                pageResetKey={JSON.stringify([workspace, selectedUnitId, search, statusFilter])}
              />
            </div>
          );
          if (!selectedAnalysis) return tableNode;
          return (
            <div className={workStyles.splitWorkspace}>
              <div className={workStyles.splitMain}>{tableNode}</div>
              <div className={workStyles.splitInspector}>
                <RecordInspector
                  title={selectedAnalysis.analysisNumber || selectedAnalysis.analysisType}
                  isOpen
                  onClose={() => setSelectedId(null)}
                  rows={[
                    { label: qCopy.identifier, value: selectedAnalysis.analysisNumber || '—', copyable: Boolean(selectedAnalysis.analysisNumber) },
                    { label: qCopy.type, value: selectedAnalysis.analysisType },
                    { label: locale === 'cs' ? 'Žadatel' : locale === 'de' ? 'Auftraggeber' : locale === 'pl' ? 'Zlecający' : 'Requester', value: selectedAnalysis.requesterName || '—' },
                    { label: locale === 'cs' ? 'Žádající tým' : locale === 'de' ? 'Auftraggebendes Team' : locale === 'pl' ? 'Zespół zlecający' : 'Requesting team', value: selectedAnalysis.requestingUnitName || '—' },
                    { label: qCopy.unit, value: selectedAnalysis.unitName || '—' },
                    { label: qCopy.analyst, value: selectedAnalysis.analystName || (selectedAnalysis.assignedToUserId ? copy.assignedAnalyst : copy.unassignedAnalyst) },
                    { label: qCopy.requestedAt, value: formatDate(selectedAnalysis.createdAt) },
                  ]}
                  actions={
                    <div className={workStyles.inspectorActions}>
                      <Link href={`/events/${eventId}/lab/${selectedAnalysis.id}`} className="btn btn-primary btn-sm">
                        {qCopy.openFullRecord} <ArrowRight size={13} />
                      </Link>
                      {selectedAnalysis.reportAvailable && (
                        <Link
                          href={`/events/${eventId}/lab/${selectedAnalysis.id}/print`}
                          target={viewAs ? undefined : '_blank'}
                          rel={viewAs ? undefined : 'noopener noreferrer'}
                          className="btn btn-secondary btn-sm"
                        >
                          {locale === 'cs' ? 'Tisk zprávy' : locale === 'de' ? 'Bericht drucken' : locale === 'pl' ? 'Drukuj raport' : 'Print report'}
                        </Link>
                      )}
                    </div>
                  }
                >
                  <div className={workStyles.inspectorBadges}>
                    <StatusBadge status={selectedAnalysis.status} />
                    {selectedAnalysis.reportAvailable && (
                      <span className="badge badge-success">
                        {locale === 'cs' ? 'Schválená zpráva' : locale === 'de' ? 'Bericht freigegeben' : locale === 'pl' ? 'Raport zatwierdzony' : 'Approved report'}
                      </span>
                    )}
                  </div>
                  <div className={workStyles.inspectorSection}>
                    <h4 className={workStyles.inspectorSectionTitle}>{qCopy.purpose}</h4>
                    <p className={workStyles.inspectorSummary}>
                      {selectedAnalysis.purpose || qCopy.noDescription}
                    </p>
                  </div>
                  <p className={workStyles.inspectorHint}>{qCopy.keyboardHint}</p>
                </RecordInspector>
              </div>
            </div>
          );
        })()}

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
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                    {copy.responsibleLab}
                  </label>
                  <select
                    required={labUnits.length > 1}
                    value={formData.assignedUnitId}
                    onChange={(e) => setFormData({ ...formData, assignedUnitId: e.target.value })}
                    className="input-field"
                    style={{ width: '100%' }}
                  >
                    <option value="">
                      {labUnits.length > 1 ? copy.selectLab : labUnits[0]?.name ?? copy.autoAssign}
                    </option>
                    {labUnits.length > 1 &&
                      labUnits.map((unit) => (
                        <option key={unit.id} value={unit.id}>
                          {unit.name}
                        </option>
                      ))}
                  </select>
                </div>

                <div style={{ marginBottom: '14px' }}>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                    {copy.analysisTypeLabel}
                  </label>
                  <input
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
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                    {copy.purposeLabel}
                  </label>
                  <textarea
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
                  <button type="submit" className="btn btn-primary" disabled={submitting}>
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
