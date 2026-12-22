'use client';
import workStyles from '@/components/common/OperationalWorkspace.module.css';

import React, { useEffect, useState, useMemo, useRef } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useEvidenceView } from './evidence-view';
import { AppShell } from '@/components/layout/AppShell';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import { useUnsavedDraft } from '@/hooks/useUnsavedDraft';
import { DataTable, Column } from '@/components/common/DataTable';
import { FilterBar } from '@/components/common/FilterBar';
import { RecordInspector } from '@/components/common/RecordInspector';
import { RecordIdentifier, StatusBadge } from '@/components/common/Badges';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { useListScrollMemory } from '@/hooks/useListScrollMemory';
import { usePreferences } from '@/contexts/PreferencesContext';
import { getEvidenceDomainCopy } from '@/lib/domain-workspaces-copy';
import { getQueueInspectorCopy } from '@/lib/queue-inspector-copy';
import {EvidenceStatusSchema,evidenceChecklistItems,evidenceChecklistV1,type EvidenceStatus,type EvidenceChecklistSubmission,type PendingEvidenceCustody,type ResolvedTeamChecklist} from '@cyris/contracts';
import { ArrowRight, Eye, FolderOpen, Plus, RefreshCw, X } from 'lucide-react';

const evidenceTypes = {
  DIGITAL: { cs: 'Digitální', en: 'Digital' },
  PHYSICAL: { cs: 'Fyzický', en: 'Physical' },
  FINGERPRINT: { cs: 'Daktyloskopická stopa', en: 'Fingerprint' },
  DOCUMENT: { cs: 'Dokument', en: 'Document' },
  BIOLOGICAL: { cs: 'Biologický', en: 'Biological' },
  CHEMICAL: { cs: 'Chemický', en: 'Chemical' },
};
const evidenceStatusLabels: Record<EvidenceStatus, { cs: string; en: string }> = {
  REGISTERED: { cs: 'Registrován', en: 'Registered' },
  SECURED: { cs: 'Zajištěn', en: 'Secured' },
  IN_TRANSIT: { cs: 'V přepravě', en: 'In transit' },
  STORED: { cs: 'Uložen', en: 'Stored' },
  UNDER_ANALYSIS: { cs: 'Probíhá analýza', en: 'Under analysis' },
  RELEASED: { cs: 'Vydán', en: 'Released' },
  DISPOSED: { cs: 'Zlikvidován', en: 'Disposed' },
};

interface EvidenceItem {
  id: string;
  evidenceNumber: string;
  title: string;
  description?: string;
  evidenceType: string;
  status: string;
  caseId?: string;
  currentHolderId?: string;
  currentHolderName?: string|null;
  pendingCustody?:PendingEvidenceCustody|null;
  createdAt: string;
}

export default function EvidenceListPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const requestedCaseId = useSearchParams().get('caseId') || '';
  const { currentUser, viewAs, loading, previewInvalid } = useAuth();
  if (loading) return <AppShell><LoadingState /></AppShell>;
  const scope = JSON.stringify([eventId, requestedCaseId, currentUser?.user.id, viewAs?.id, previewInvalid,
    currentUser?.memberships.find(m => m.eventId === eventId)?.permissions, currentUser?.platformPermissions]);
  return <EvidenceListWorkspace key={scope} eventId={eventId} requestedCaseId={requestedCaseId} />;
}

function EvidenceListWorkspace({ eventId, requestedCaseId }: { eventId: string; requestedCaseId: string }) {
  const router = useRouter();
  const { rememberView } = useEvidenceView();
  const searchParams = useSearchParams();
  const { hasPermission, currentUser, viewAs, previewInvalid } = useAuth();
  const { formatDate,locale,t } = usePreferences();
  const cs=locale==='cs';
  const evCopy = getEvidenceDomainCopy(locale);
  const qCopy = getQueueInspectorCopy(locale);
  const [selectedId, setSelectedId] = useState<string | null>(() => searchParams.get('selected'));
  const canRequestLab = !viewAs && hasPermission('lab.request', eventId);
  const canRequestForensics = !viewAs && hasPermission('forensics.request', eventId);
  const [checklist,setChecklist]=useState<Record<string,{state:EvidenceChecklistSubmission['answers'][number]['state'];note:string}>>({});
  const [activeChecklist, setActiveChecklist] = useState<ResolvedTeamChecklist | null>(null);

  const [evidenceList, setEvidenceList] = useState<EvidenceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState(() => searchParams.get('q') || '');
  const [typeFilter, setTypeFilter] = useState(() => searchParams.get('type') || '');
  const [statusFilter, setStatusFilter] = useState(() => searchParams.get('status') || '');
  const [custodyFilter, setCustodyFilter] = useState(() => searchParams.get('custody') || '');
  const listQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (search.trim()) params.set('q', search.trim());
    if (typeFilter) params.set('type', typeFilter);
    if (statusFilter) params.set('status', statusFilter);
    if (custodyFilter) params.set('custody', custodyFilter);
    return params.toString();
  }, [search, typeFilter, statusFilter, custodyFilter]);
  const { rememberScroll } = useListScrollMemory({
    userId: currentUser?.user.id,
    viewAsId: viewAs?.id,
    eventId,
    listKey: 'evidence',
    query: listQuery,
    ready: !loading && !error,
  });

  useEffect(() => {
    const next = new URLSearchParams(searchParams.toString());
    if (search.trim()) next.set('q', search.trim());
    else next.delete('q');
    if (typeFilter) next.set('type', typeFilter);
    else next.delete('type');
    if (statusFilter) next.set('status', statusFilter);
    else next.delete('status');
    if (custodyFilter) next.set('custody', custodyFilter);
    else next.delete('custody');
    const nextQuery = next.toString();
    if (nextQuery !== searchParams.toString()) {
      router.replace(nextQuery ? `/events/${eventId}/evidence?${nextQuery}` : `/events/${eventId}/evidence`, { scroll: false });
    }
  }, [search, typeFilter, statusFilter, custodyFilter, eventId, router, searchParams]);

  // Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [confirmDiscardDraft, setConfirmDiscardDraft] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  useDialogAccessibility(showCreateModal, () => { if (!submitting) setShowCreateModal(false); });
  const [formError, setFormError] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    evidenceType: 'DIGITAL',
    caseId: requestedCaseId,
  });
  const [caseLookup, setCaseLookup] = useState<{
    status: 'idle' | 'loading' | 'ready' | 'error';
    cases: Array<{ id: string; caseNumber?: string; title: string }>;
  }>({ status: 'idle', cases: [] });
  const [caseRevision, setCaseRevision] = useState(0);
  const picker = evCopy.casePicker;
  const caseUnverified = Boolean(formData.caseId && (
    caseLookup.status !== 'ready' || !caseLookup.cases.some(item => item.id === formData.caseId)
  ));

  const canCreate = !viewAs && hasPermission('evidence.create', eventId) && !previewInvalid;
  const tr = (c: string, e: string, d: string, p: string) => locale === 'cs' ? c : locale === 'de' ? d : locale === 'pl' ? p : e;
  const draftDirty = Boolean(formData.title.trim() || formData.description.trim() ||
    formData.evidenceType !== 'DIGITAL' || formData.caseId !== requestedCaseId || Object.keys(checklist).length);
  const { hasRestoredDraft, clearDraft } = useUnsavedDraft<{ form: typeof formData; checks: typeof checklist }>({
    storageKey: canCreate && currentUser?.user.id ? `evidence-create:${eventId}:${currentUser.user.id}:${requestedCaseId}` : '',
    value: { form: formData, checks: checklist },
    isDirty: canCreate && draftDirty,
    onRestore: saved => {
      if (!saved.form || typeof saved.form.title !== 'string' || typeof saved.form.description !== 'string' ||
          typeof saved.form.caseId !== 'string' || !Object.hasOwn(evidenceTypes, saved.form.evidenceType)) return;
      setFormData(saved.form);
      const restored = Object.fromEntries(Object.entries(saved.checks ?? {}).flatMap(([id, answer]) => {
        return answer && ['DONE', 'NOT_DONE', 'NOT_APPLICABLE'].includes(answer.state) && typeof answer.note === 'string'
          ? [[id, answer] as const] : [];
      }));
      setChecklist(restored);
    },
  });
  const resetDraft = () => {
    clearDraft();
    setFormData({ title: '', description: '', evidenceType: 'DIGITAL', caseId: requestedCaseId });
    setChecklist({});
    setFormError(null);
  };
  const expectedItems = activeChecklist?.items ?? evidenceChecklistItems(formData.evidenceType);
  const answeredCount = expectedItems.filter(item => {
    const answer = checklist[item.id];
    return answer && (answer.state === 'DONE' || answer.note.trim());
  }).length;

  const fetchEvidence = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getEvidence(eventId);
      if (res.ok && res.data) {
        setEvidenceList(res.data);
      } else {
        setError(res.error || 'Failed to load evidence register');
      }
    } catch (err: any) {
      setError(err.message || 'Network error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (eventId) {
      fetchEvidence();
    }
  }, [eventId,currentUser?.user.id]);

  useEffect(() => {
    if (!showCreateModal || !canCreate) {
      setCaseLookup({ status: 'idle', cases: [] });
      return;
    }
    const controller = new AbortController();
    setCaseLookup({ status: 'loading', cases: [] });
    const fail = () => {
      if (!controller.signal.aborted) setCaseLookup({ status: 'error', cases: [] });
    };
    void apiClient.getCases(eventId, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      if (result.ok && Array.isArray(result.data)) {
        setCaseLookup({ status: 'ready', cases: result.data.filter(item => item.eventId === eventId) });
      } else {
        fail();
      }
    }).catch(fail);
    return () => controller.abort();
  }, [showCreateModal, canCreate, eventId, caseRevision]);

  useEffect(() => {
    if (requestedCaseId && canCreate) {
      setFormData(current => current.caseId === requestedCaseId ? current : { ...current, caseId: requestedCaseId });
      setShowCreateModal(true);
    }
  }, [requestedCaseId, canCreate]);

  useEffect(() => {
    if (!showCreateModal || !canCreate) {
      return;
    }
    const controller = new AbortController();
    void apiClient
      .getActiveTeamChecklist(
        eventId,
        {
          kind: 'EVIDENCE_COLLECTION',
          evidenceType: formData.evidenceType,
        },
        controller.signal
      )
      .then((res) => {
        if (controller.signal.aborted) return;
        if (res.ok && res.data) {
          const next = res.data;
          setActiveChecklist(next);
          const validIds = new Set(next.items.map((item) => item.id));
          setChecklist((old) =>
            Object.fromEntries(Object.entries(old).filter(([id]) => validIds.has(id)))
          );
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [showCreateModal, canCreate, eventId, formData.evidenceType]);

  function retryCases() {
    setCaseLookup({ status: 'loading', cases: [] });
    setCaseRevision(value => value + 1);
  }

  const filteredEvidence = useMemo(() => {
    const fold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const terms = fold(search.trim()).split(/\s+/).filter(Boolean);
    return evidenceList.filter((e) => {
      const searchable = fold([e.evidenceNumber, e.title, e.description, e.evidenceType,
        e.currentHolderName, e.pendingCustody?.recipientName].filter(Boolean).join(' '));
      const matchSearch = terms.every((term) => searchable.includes(term));
      const matchType = !typeFilter || e.evidenceType === typeFilter;
      const matchStatus = !statusFilter || e.status === statusFilter;

      const matchCustody=!custodyFilter||(custodyFilter==='PENDING'&&!!e.pendingCustody)||(custodyFilter==='INCOMING'&&!!e.pendingCustody?.canAccept)||(custodyFilter==='OUTGOING'&&!!e.pendingCustody?.canCancel);
      return matchSearch && matchType && matchStatus && matchCustody;
    });
  }, [evidenceList, search, typeFilter, statusFilter,custodyFilter]);

  const handleCreateEvidence = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreate || submittingRef.current || caseUnverified) return;
    if (!formData.title.trim()) {
      setFormError(evCopy.titleRequired);
      return;
    }

    const items = activeChecklist?.items ?? evidenceChecklistItems(formData.evidenceType);
    if(items.some(item=>!checklist[item.id]||(checklist[item.id]?.state!=='DONE'&&!checklist[item.id]?.note.trim()))){setFormError(t('evidence.collection.required'));return;}
    submittingRef.current = true;
    setSubmitting(true);
    setFormError(null);
    const checklistPayload =
      activeChecklist?.source === 'TEMPLATE' && activeChecklist.templateId
        ? {
            version: activeChecklist.versionCode,
            templateId: activeChecklist.templateId,
            answers: items.map((item) => ({
              id: item.id,
              state: checklist[item.id]!.state,
              ...(checklist[item.id]?.note.trim() ? { note: checklist[item.id]!.note.trim() } : {}),
            })),
          }
        : {
            version: evidenceChecklistV1.version,
            answers: items.map((item) => ({
              id: item.id,
              state: checklist[item.id]!.state,
              ...(checklist[item.id]?.note.trim() ? { note: checklist[item.id]!.note.trim() } : {}),
            })),
          };
    try {
      const res = await apiClient.createEvidence(eventId, {
        title: formData.title.trim(),
        description: formData.description.trim() || undefined,
        evidenceType: formData.evidenceType,
        collectionChecklist: checklistPayload,
        currentHolderType: 'USER',
        currentHolderId: currentUser?.user.id ?? '',
        caseId: formData.caseId.trim() || undefined,
      });

      if (res.ok && res.data) {
        setShowCreateModal(false);
        resetDraft();
        router.push(`/events/${eventId}/evidence/${res.data.id}`);
      } else {
        setFormError(res.error || evCopy.createError);
      }
    } catch {
      setFormError(evCopy.createError);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const custodyCounts = useMemo(() => {
    let pending = 0;
    let incoming = 0;
    let outgoing = 0;
    for (const item of evidenceList) {
      if (item.pendingCustody) pending++;
      if (item.pendingCustody?.canAccept) incoming++;
      if (item.pendingCustody?.canCancel) outgoing++;
    }
    return { pending, incoming, outgoing };
  }, [evidenceList]);

  const columns: Column<EvidenceItem>[] = [
    {
      header: evCopy.colIdentifier,
      accessor: (item) => <RecordIdentifier id={item.evidenceNumber || '—'} prefix="" />,
      sortKey: 'evidenceNumber',
      width: '125px',
    },
    {
      header: evCopy.colTitleDesc,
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
                maxWidth: '400px',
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
      header: evCopy.colType,
      accessor: (item) => <span className="badge badge-neutral">{evCopy.types[item.evidenceType] ?? item.evidenceType}</span>,
      sortKey: 'evidenceType',
      width: '120px',
    },
    {
      header: evCopy.colStatus,
      accessor: (item) => <StatusBadge status={item.status} />,
      sortKey: 'status',
      width: '115px',
    },
    {
      header: evCopy.colHolder,
      accessor: (item) => (
        <div style={{fontSize:12,color:'var(--text-secondary)',display:'grid',gap:4}}>
          <span>{item.currentHolderName||evCopy.holderUnavailable}</span>
          {item.pendingCustody&&<span className="badge badge-neutral" style={{whiteSpace:'normal',width:'fit-content'}}>{item.pendingCustody.canAccept?evCopy.receiptRequired:item.pendingCustody.canCancel?evCopy.sentAwaiting:evCopy.awaitingReceipt}{item.pendingCustody.recipientName?' · '+item.pendingCustody.recipientName:''}</span>}
        </div>
      ),
      width: '175px',
    },
    {
      header: evCopy.colRegistered,
      accessor: (item) => (
        <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
          {formatDate(item.createdAt)}
        </span>
      ),
      sortKey: 'createdAt',
      width: '105px',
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
            aria-label={`${qCopy.inspect}: ${item.evidenceNumber || item.title}`}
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
    <AppShell
      breadcrumbs={[
        { label: evCopy.breadcrumbSection },
        { label: evCopy.breadcrumbPage },
      ]}
    >
      <div className={workStyles.page}>
        {/* Header */}
        <header className={workStyles.header}>
          <div className={workStyles.heading}><h1>{evCopy.title}</h1><p>{evCopy.subtitle}</p></div>
          <div className={workStyles.actions}>
            <button
              type="button"
              onClick={fetchEvidence}
              className="btn btn-secondary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <RefreshCw size={14} className={loading ? 'spin' : ''} />
              {evCopy.refresh}
            </button>
            {canCreate && (
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="btn btn-primary"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <Plus size={15} />
                {evCopy.registerBtn}
              </button>
            )}
          </div>
        </header>

        {/* Custody Queue Quick-Tabs */}
        {evidenceList.length > 0 && (
          <div className={workStyles.views} role="group" aria-label={evCopy.custodyLabel}>
            <button type="button" className={workStyles.view} aria-pressed={custodyFilter === ''} onClick={() => setCustodyFilter('')}>
              {evCopy.custodyAll} ({evidenceList.length})
            </button>
            <button type="button" className={workStyles.view} aria-pressed={custodyFilter === 'INCOMING'} onClick={() => setCustodyFilter(custodyFilter === 'INCOMING' ? '' : 'INCOMING')}>
              {evCopy.custodyIncoming} ({custodyCounts.incoming})
            </button>
            <button type="button" className={workStyles.view} aria-pressed={custodyFilter === 'PENDING'} onClick={() => setCustodyFilter(custodyFilter === 'PENDING' ? '' : 'PENDING')}>
              {evCopy.custodyPending} ({custodyCounts.pending})
            </button>
            <button type="button" className={workStyles.view} aria-pressed={custodyFilter === 'OUTGOING'} onClick={() => setCustodyFilter(custodyFilter === 'OUTGOING' ? '' : 'OUTGOING')}>
              {evCopy.custodyOutgoing} ({custodyCounts.outgoing})
            </button>
          </div>
        )}

        {/* Filter Bar */}
        <FilterBar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder={evCopy.searchPlaceholder}
          filters={[
            {label:evCopy.custodyLabel,value:custodyFilter,options:[
              {label:evCopy.custodyAll,value:''},
              {label:evCopy.custodyPending,value:'PENDING'},
              {label:evCopy.custodyIncoming,value:'INCOMING'},
              {label:evCopy.custodyOutgoing,value:'OUTGOING'},
            ],onChange:setCustodyFilter},
            {
              label: evCopy.typeLabel,
              value: typeFilter,
              options: [
                { label: evCopy.allTypes, value: '' },
                ...Object.entries(evidenceTypes).map(([value, labels]) => ({ value, label: evCopy.types[value] ?? (cs ? labels.cs : labels.en) })),
              ],
              onChange: setTypeFilter,
            },
            {
              label: evCopy.statusLabel,
              value: statusFilter,
              options: [
                { label: evCopy.allStatuses, value: '' },
                ...EvidenceStatusSchema.options.map(value => ({ value, label: evCopy.statuses[value] ?? (cs ? evidenceStatusLabels[value].cs : evidenceStatusLabels[value].en) })),
              ],
              onChange: setStatusFilter,
            },
          ]}
          onReset={() => {
            setSearch('');
            setTypeFilter('');
            setStatusFilter('');
            setCustodyFilter('');
          }}
          totalResults={filteredEvidence.length}
        />

        {/* Table / Views */}
        {loading ? (
          <LoadingState message={evCopy.loading} />
        ) : error ? (
          <ErrorState message={error} onRetry={fetchEvidence} />
        ) : evidenceList.length === 0 ? (
          <EmptyState
            title={evCopy.emptyTitle}
            description={evCopy.emptyDesc}
            actionLabel={canCreate ? evCopy.emptyAction : undefined}
            onAction={canCreate ? () => setShowCreateModal(true) : undefined}
          />
        ) : (() => {
          const selectedEvidence = filteredEvidence.find((item) => item.id === selectedId) ?? null;
          const openEvidenceDetail = (item: EvidenceItem) => {
            const query = new URLSearchParams();
            if (search.trim()) query.set('q', search.trim());
            if (typeFilter) query.set('type', typeFilter);
            if (statusFilter) query.set('status', statusFilter);
            if (custodyFilter) query.set('custody', custodyFilter);
            rememberView({ evidenceId: item.id, query: query.toString() });
            rememberScroll();
            router.push(`/events/${eventId}/evidence/${item.id}`);
          };
          const tableNode = (
            <div className={workStyles.splitPanel}>
              <DataTable
                columns={columns}
                data={filteredEvidence}
                keyExtractor={(item) => item.id}
                selectedRowId={selectedEvidence?.id ?? null}
                onRowSelect={(item) => {
                  if (selectedId) setSelectedId(item.id);
                }}
                onRowClick={openEvidenceDetail}
                emptyMessage={evCopy.emptyFiltered}
                pageSize={50}
                pageResetKey={`${search}|${typeFilter}|${statusFilter}|${custodyFilter}`}
              />
            </div>
          );
          if (!selectedEvidence) return tableNode;
          return (
            <div className={workStyles.splitWorkspace}>
              <div className={workStyles.splitMain}>{tableNode}</div>
              <div className={workStyles.splitInspector}>
                <RecordInspector
                  title={selectedEvidence.title}
                  isOpen
                  onClose={() => setSelectedId(null)}
                  rows={[
                    { label: qCopy.identifier, value: selectedEvidence.evidenceNumber || '—', copyable: Boolean(selectedEvidence.evidenceNumber) },
                    { label: qCopy.type, value: evCopy.types[selectedEvidence.evidenceType] ?? selectedEvidence.evidenceType },
                    { label: qCopy.holder, value: selectedEvidence.currentHolderName || evCopy.holderUnavailable },
                    ...(selectedEvidence.pendingCustody
                      ? [{
                          label: qCopy.pendingCustody,
                          value: `${selectedEvidence.pendingCustody.canAccept ? evCopy.receiptRequired : selectedEvidence.pendingCustody.canCancel ? evCopy.sentAwaiting : evCopy.awaitingReceipt}${selectedEvidence.pendingCustody.recipientName ? ' · ' + selectedEvidence.pendingCustody.recipientName : ''}`,
                        }]
                      : []),
                    { label: qCopy.createdAt, value: formatDate(selectedEvidence.createdAt) },
                  ]}
                  actions={
                    <div className={workStyles.inspectorActions}>
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => openEvidenceDetail(selectedEvidence)}>
                        {qCopy.openFullRecord} <ArrowRight size={13} />
                      </button>
                      {canRequestLab && (
                        <Link href={`/events/${eventId}/lab?fromEvidence=${encodeURIComponent(selectedEvidence.id)}`} className="btn btn-secondary btn-sm">
                          {qCopy.requestLab}
                        </Link>
                      )}
                      {canRequestForensics && (
                        <Link href={`/events/${eventId}/forensics?fromEvidence=${encodeURIComponent(selectedEvidence.id)}`} className="btn btn-secondary btn-sm">
                          {qCopy.requestForensics}
                        </Link>
                      )}
                      <Link href={`/events/${eventId}/relationships?focus=${selectedEvidence.id}`} className="btn btn-secondary btn-sm">
                        {qCopy.openRelationships}
                      </Link>
                    </div>
                  }
                >
                  <div className={workStyles.inspectorBadges}>
                    <StatusBadge status={selectedEvidence.status} />
                  </div>
                  <div className={workStyles.inspectorSection}>
                    <h4 className={workStyles.inspectorSectionTitle}>{qCopy.description}</h4>
                    <p className={workStyles.inspectorSummary}>
                      {selectedEvidence.description || qCopy.noDescription}
                    </p>
                  </div>
                  <p className={workStyles.inspectorHint}>{qCopy.keyboardHint}</p>
                </RecordInspector>
              </div>
            </div>
          );
        })()}

        {/* Modal: Register Evidence */}
        {showCreateModal && canCreate && (
          <div
            className="dialog-overlay"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget && !submitting) setShowCreateModal(false);
            }}
          >
            <div
              className="dialog-surface form-dialog-surface" role="dialog" aria-modal="true" aria-label={evCopy.modalAria} style={{ maxWidth: '520px' }}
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
                  <FolderOpen size={16} color="var(--accent-primary)" />
                  <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {evCopy.modalTitle}
                  </span>
                </div>
                <button
                  type="button" disabled={submitting} aria-label={evCopy.closeLabel}
                  onClick={() => setShowCreateModal(false)}
                  style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleCreateEvidence} style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                {formError && (
                  <div role="alert"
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

                <div className="dialog-body">
                {hasRestoredDraft && <p role="status" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  {tr('Rozepsaná registrace byla obnovena.', 'Your registration draft was restored.', 'Ihr Registrierungsentwurf wurde wiederhergestellt.', 'Przywrócono szkic rejestracji.')}
                </p>}
                <div style={{ marginBottom: '14px' }}>
                  <label htmlFor="evidence-title" style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                    {evCopy.fieldTitle}
                  </label>
                  <input
                    id="evidence-title" type="text" disabled={submitting}
                    required
                    placeholder={evCopy.fieldTitlePlaceholder}
                    value={formData.title}
                    onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                    className="input-field"
                    style={{ width: '100%' }}
                    autoFocus
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                  <div>
                    <label htmlFor="evidence-type" style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                      {evCopy.registration.typeLabel}
                    </label>
                    <select
                      id="evidence-type" disabled={submitting} value={formData.evidenceType}
                      onChange={(e) => {setFormData({ ...formData, evidenceType: e.target.value });}}
                      className="select-field"
                      style={{ width: '100%' }}
                    >
                      {Object.entries(evidenceTypes).map(([value, labels]) => <option key={value} value={value}>{evCopy.types[value] ?? (cs ? labels.cs : labels.en)}</option>)}
                    </select>
                  </div>

                </div>

                <div style={{ marginBottom: '14px' }}>
                  <label htmlFor="evidence-case" style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                    {picker.label}
                  </label>
                  <select
                    id="evidence-case" value={formData.caseId}
                    onChange={(e) => setFormData({ ...formData, caseId: e.target.value })}
                    className="select-field"
                    style={{ width: '100%' }}
                    disabled={caseLookup.status !== 'ready' || submitting}
                    aria-describedby={caseLookup.status !== 'ready' || caseUnverified || !caseLookup.cases.length ? 'evidence-case-status' : undefined}
                  >
                    <option value="">{picker.none}</option>
                    {caseUnverified && <option value={formData.caseId} disabled>{picker.unverified}</option>}
                    {caseLookup.cases.map(item => (
                      <option key={item.id} value={item.id}>
                        {item.caseNumber ? item.caseNumber + ' · ' : ''}{item.title}
                      </option>
                    ))}
                  </select>
                  {caseLookup.status !== 'ready' || caseUnverified || !caseLookup.cases.length ? (
                    <p id="evidence-case-status" role="status" style={{ fontSize: 12, margin: '6px 0' }}>
                      {caseLookup.status === 'error' ? picker.failed
                        : caseLookup.status !== 'ready' ? picker.loading
                        : caseUnverified ? picker.unverified : picker.empty}
                    </p>
                  ) : null}
                  {caseLookup.status === 'error' && (
                    <button type="button" className="btn btn-secondary" disabled={submitting} onClick={retryCases}>
                      {picker.retry}
                    </button>
                  )}
                  {caseUnverified && caseLookup.status !== 'loading' && caseLookup.status !== 'idle' && (
                    <button type="button" className="btn btn-secondary" disabled={submitting} onClick={() => {
                      setFormData(current => ({ ...current, caseId: '' }));
                    }}>
                      {picker.unlink}
                    </button>
                  )}
                </div>

                <div style={{ marginBottom: '18px' }}>
                  <label htmlFor="evidence-description" style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                    {evCopy.registration.descriptionLabel}
                  </label>
                  <textarea
                    id="evidence-description" disabled={submitting} rows={3}
                    placeholder={evCopy.registration.descriptionPlaceholder}
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    className="input-field"
                    style={{ width: '100%', resize: 'vertical' }}
                  />
                </div>
                <fieldset style={{border:'1px solid var(--color-border-subtle)',borderRadius:6,padding:12,marginBottom:16}}>
                  <legend>
                    {activeChecklist?.source === 'TEMPLATE'
                      ? `${activeChecklist.title} · ${activeChecklist.versionCode}`
                      : `${t('evidence.collection.title')} · v1`} · {answeredCount}/{expectedItems.length}
                  </legend>
                  <p style={{fontSize:12,color:'var(--color-text-dim)'}}>{t('evidence.collection.help')}</p>
                  {(activeChecklist?.items ?? evidenceChecklistItems(formData.evidenceType)).map(item=><div key={item.id} style={{display:'grid',gap:6,padding:'10px 0',borderBottom:'1px solid var(--color-border-subtle)'}}>
                    <label htmlFor={'collection-'+item.id}>{item[locale] ?? item.en}</label>
                    <select id={'collection-'+item.id} className="select-field" required disabled={submitting} value={checklist[item.id]?.state??''} onChange={e=>{const state=e.target.value as EvidenceChecklistSubmission['answers'][number]['state'];setChecklist(old=>({...old,[item.id]:{state,note:old[item.id]?.note??''}}));}}>
                      <option value="" disabled>{t('lab.intake.select')}</option>
                      <option value="DONE">{t('lab.intake.done')}</option><option value="NOT_DONE">{t('lab.intake.notDone')}</option><option value="NOT_APPLICABLE">{t('lab.intake.na')}</option>
                    </select>
                    {checklist[item.id]?.state&&checklist[item.id]?.state!=='DONE'&&<input className="input-field" required maxLength={1000} aria-label={t('lab.intake.reason')+': '+(item[locale] ?? item.en)} value={checklist[item.id]?.note??''} disabled={submitting} onChange={e=>{const note=e.target.value;setChecklist(old=>({...old,[item.id]:{...old[item.id]!,note}}));}} />}
                  </div>)}
                </fieldset>
                </div>
                <div className="dialog-footer" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: '8px' }}>
                  {draftDirty && (confirmDiscardDraft ? (
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ fontSize: 12 }}>{tr('Zahodit koncept?', 'Discard draft?', 'Entwurf verwerfen?', 'Odrzucić szkic?')}</span>
                      <button type="button" className="btn btn-secondary" disabled={submitting}
                        onClick={() => { setConfirmDiscardDraft(false); resetDraft(); }}>
                        {tr('Ano, zahodit', 'Confirm discard', 'Verwerfen', 'Potwierdź')}
                      </button>
                      <button type="button" className="btn btn-ghost" disabled={submitting}
                        onClick={() => setConfirmDiscardDraft(false)}>
                        {evCopy.registration.cancel}
                      </button>
                    </div>
                  ) : (
                    <button type="button" className="btn btn-secondary" disabled={submitting}
                      onClick={() => setConfirmDiscardDraft(true)}>
                      {tr('Zahodit koncept', 'Discard draft', 'Entwurf verwerfen', 'Odrzuć szkic')}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(false)}
                    className="btn btn-secondary"
                    disabled={submitting}
                  >
                    {evCopy.registration.cancel}
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={submitting || caseUnverified || answeredCount !== expectedItems.length}>
                    {submitting ? evCopy.registration.submitting : evCopy.registration.submit}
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
