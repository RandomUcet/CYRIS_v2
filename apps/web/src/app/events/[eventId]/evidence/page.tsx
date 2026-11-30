'use client';
import workStyles from '@/components/common/OperationalWorkspace.module.css';

import React, { useEffect, useState, useMemo, useRef } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { AppShell } from '@/components/layout/AppShell';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import { DataTable, Column } from '@/components/common/DataTable';
import { FilterBar } from '@/components/common/FilterBar';
import { RecordIdentifier, StatusBadge } from '@/components/common/Badges';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import {EvidenceStatusSchema,evidenceChecklistItems,evidenceChecklistV1,type EvidenceStatus,type EvidenceChecklistSubmission,type PendingEvidenceCustody} from '@cyris/contracts';
import { FolderOpen, Plus, RefreshCw, X, ShieldAlert, ArrowRight } from 'lucide-react';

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
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const eventId = params.eventId as string;
  const { hasPermission, currentUser } = useAuth();
  const { formatDate,locale } = usePreferences();
  const cs=locale==='cs';
  const [checklist,setChecklist]=useState<Record<string,{state:EvidenceChecklistSubmission['answers'][number]['state'];note:string}>>({});

  const [evidenceList, setEvidenceList] = useState<EvidenceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [custodyFilter,setCustodyFilter]=useState('');

  // Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  useDialogAccessibility(showCreateModal, () => { if (!submitting) setShowCreateModal(false); });
  const [formError, setFormError] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    evidenceType: 'DIGITAL',
    caseId: '',
  });
  const [availableCases, setAvailableCases] = useState<Array<{ id: string; caseNumber?: string; title: string }>>([]);
  const [casesLoading, setCasesLoading] = useState(false);

  const canCreate = hasPermission('evidence.create');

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
    if (!showCreateModal || !eventId) return;
    setCasesLoading(true);
    apiClient
      .getCases(eventId)
      .then((res) => {
        if (res.ok && res.data) {
          setAvailableCases(res.data);
        }
      })
      .finally(() => setCasesLoading(false));
  }, [showCreateModal, eventId]);

  useEffect(() => {
    const caseId = searchParams.get('caseId');
    if (caseId && canCreate) {
      setFormData((current) => ({ ...current, caseId }));
      setShowCreateModal(true);
    }
  }, [searchParams, canCreate]);

  const filteredEvidence = useMemo(() => {
    return evidenceList.filter((e) => {
      const matchSearch =
        !search ||
        e.evidenceNumber?.toLowerCase().includes(search.toLowerCase()) ||
        e.title?.toLowerCase().includes(search.toLowerCase()) ||
        e.description?.toLowerCase().includes(search.toLowerCase()) ||
        e.evidenceType?.toLowerCase().includes(search.toLowerCase()) ||
        e.currentHolderName?.toLowerCase().includes(search.toLowerCase()) ||
        e.pendingCustody?.recipientName?.toLowerCase().includes(search.toLowerCase());

      const matchType = !typeFilter || e.evidenceType === typeFilter;
      const matchStatus = !statusFilter || e.status === statusFilter;

      const matchCustody=!custodyFilter||(custodyFilter==='PENDING'&&!!e.pendingCustody)||(custodyFilter==='INCOMING'&&!!e.pendingCustody?.canAccept)||(custodyFilter==='OUTGOING'&&!!e.pendingCustody?.canCancel);
      return matchSearch && matchType && matchStatus && matchCustody;
    });
  }, [evidenceList, search, typeFilter, statusFilter,custodyFilter]);

  const handleCreateEvidence = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreate || submittingRef.current) return;
    if (!formData.title.trim()) {
      setFormError('Evidence title is required');
      return;
    }

    const items=evidenceChecklistItems(formData.evidenceType);
    if(items.some(item=>!checklist[item.id]||(checklist[item.id]?.state!=='DONE'&&!checklist[item.id]?.note.trim()))){setFormError(cs?'Vyplň všechny body checklistu a zdůvodni výjimky.':'Complete all checklist items and explain exceptions.');return;}
    submittingRef.current = true;
    setSubmitting(true);
    setFormError(null);
    try {
      const res = await apiClient.createEvidence(eventId, {
        title: formData.title.trim(),
        description: formData.description.trim() || undefined,
        evidenceType: formData.evidenceType,
        collectionChecklist:{version:evidenceChecklistV1.version,answers:items.map(item=>({id:item.id,...checklist[item.id]!}))},
        currentHolderType: 'USER',
        currentHolderId: currentUser?.user.id ?? '',
        caseId: formData.caseId.trim() || undefined,
      });

      if (res.ok && res.data) {
        setShowCreateModal(false);
        setChecklist({});
        setFormData({ title: '', description: '', evidenceType: 'DIGITAL', caseId: '' });
        router.push(`/events/${eventId}/evidence/${res.data.id}`);
      } else {
        setFormError(res.error || 'Failed to register evidence');
      }
    } catch (err: any) {
      setFormError(err.message || 'Error registering evidence');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const columns: Column<EvidenceItem>[] = [
    {
      header: 'Identifier',
      accessor: (item) => <RecordIdentifier id={item.evidenceNumber || item.id} prefix="" />,
      sortKey: 'evidenceNumber',
      width: '120px',
    },
    {
      header: 'Title & Description',
      accessor: (item) => (
        <div>
          <div style={{ fontWeight: 600, color: 'var(--color-text-main)' }}>{item.title}</div>
          {item.description && (
            <div
              style={{
                fontSize: '11px',
                color: 'var(--color-text-dim)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                maxWidth: '380px',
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
      header: 'Type',
      accessor: (item) => <span className="badge badge-neutral">{item.evidenceType}</span>,
      sortKey: 'evidenceType',
      width: '120px',
    },
    {
      header: 'Status',
      accessor: (item) => <StatusBadge status={item.status} />,
      sortKey: 'status',
      width: '120px',
    },
    {
      header: cs?'Držitel / předání':'Holder / dispatch',
      accessor: (item) => (
        <div style={{fontSize:12,color:'var(--color-text-muted)',display:'grid',gap:4}}>
          <span>{item.currentHolderName||(cs?'Držitel není dostupný':'Holder unavailable')}</span>
          {item.pendingCustody&&<span className="badge badge-neutral" style={{whiteSpace:'normal',width:'fit-content'}}>{item.pendingCustody.canAccept?(cs?'Převzít důkaz':'Receipt required'):item.pendingCustody.canCancel?(cs?'Odesláno – čeká na převzetí':'Sent – awaiting receipt'):(cs?'Čeká na převzetí':'Awaiting receipt')}{item.pendingCustody.recipientName?' · '+item.pendingCustody.recipientName:''}</span>}
        </div>
      ),
      width: '220px',
    },
    {
      header: 'Registered',
      accessor: (item) => (
        <span style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>
          {formatDate(item.createdAt)}
        </span>
      ),
      sortKey: 'createdAt',
      width: '100px',
    },
  ];

  return (
    <AppShell
      breadcrumbs={[
        { label: 'Operations Support' },
        { label: 'Evidence' },
      ]}
    >
      <div className={workStyles.page}>
        {/* Header */}
        <header className={workStyles.header}>
          <div className={workStyles.heading}><h1>{cs ? 'Registr důkazů' : 'Evidence register'}</h1><p>{cs ? 'Fyzické a digitální důkazy, předávání a laboratorní žádanky.' : 'Physical and digital evidence, custody and laboratory requests.'}</p></div>
          <div className={workStyles.actions}>
            <button
              onClick={fetchEvidence}
              className="btn btn-secondary"
              title="Refresh evidence registry"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <RefreshCw size={14} className={loading ? 'spin' : ''} />
              Refresh
            </button>
            {canCreate && (
              <button
                onClick={() => setShowCreateModal(true)}
                className="btn btn-primary"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <Plus size={15} />
                Register Evidence
              </button>
            )}
          </div>
        </header>

        {/* Filter Bar */}
        <FilterBar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder={cs?'Hledat číslo, název nebo držitele…':'Search evidence identifier, title or holder...'}
          filters={[
            {label:cs?'Předání':'Custody',value:custodyFilter,options:[
              {label:cs?'Všechna předání':'All custody states',value:''},
              {label:cs?'Čeká na převzetí':'Awaiting receipt',value:'PENDING'},
              {label:cs?'K mému převzetí':'My incoming receipts',value:'INCOMING'},
              {label:cs?'Moje odeslané':'My outgoing dispatches',value:'OUTGOING'},
            ],onChange:setCustodyFilter},
            {
              label: 'Type',
              value: typeFilter,
              options: [
                { label: cs ? 'Všechny typy' : 'All Types', value: '' },
                ...Object.entries(evidenceTypes).map(([value, labels]) => ({ value, label: cs ? labels.cs : labels.en })),
              ],
              onChange: setTypeFilter,
            },
            {
              label: 'Status',
              value: statusFilter,
              options: [
                { label: cs ? 'Všechny stavy' : 'All Statuses', value: '' },
                ...EvidenceStatusSchema.options.map(value => ({ value, label: cs ? evidenceStatusLabels[value].cs : evidenceStatusLabels[value].en })),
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
          <LoadingState message="Accessing evidence vault registry..." />
        ) : error ? (
          <ErrorState message={error} onRetry={fetchEvidence} />
        ) : evidenceList.length === 0 ? (
          <EmptyState
            title="Evidence vault is empty"
            description="No evidence has been formally secured or registered for this event."
            actionLabel={canCreate ? 'Register Evidence Item' : undefined}
            onAction={canCreate ? () => setShowCreateModal(true) : undefined}
          />
        ) : (
          <div style={{ background: 'var(--color-bg-surface)', border: '1px solid var(--color-border-subtle)', borderRadius: 'var(--radius-md)', overflow: 'hidden' }}>
            <DataTable
              columns={columns}
              data={filteredEvidence}
              keyExtractor={(item) => item.id}
              onRowClick={(item) => router.push(`/events/${eventId}/evidence/${item.id}`)}
              emptyMessage="No evidence items match your active filters."
            />
          </div>
        )}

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
              className="dialog-surface form-dialog-surface" role="dialog" aria-modal="true" aria-label="Register Evidence" style={{ maxWidth: '520px' }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '14px 18px',
                  background: 'var(--color-bg-panel)',
                  borderBottom: '1px solid var(--color-border-subtle)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <FolderOpen size={16} color="var(--color-accent-ops)" />
                  <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-main)' }}>
                    Register Evidence in Custody
                  </span>
                </div>
                <button
                  type="button" disabled={submitting} aria-label={cs ? 'Zavřít' : 'Close'}
                  onClick={() => setShowCreateModal(false)}
                  style={{ background: 'none', border: 'none', color: 'var(--color-text-dim)', cursor: 'pointer' }}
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
                      border: '1px solid var(--color-danger)',
                      borderRadius: 'var(--radius-sm)',
                      fontSize: '12px',
                      color: 'var(--color-danger)',
                    }}
                  >
                    {formError}
                  </div>
                )}

                <div className="dialog-body">
                <div style={{ marginBottom: '14px' }}>
                  <label htmlFor="evidence-title" style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                    {cs ? 'Název důkazu *' : 'Evidence Title *'}
                  </label>
                  <input
                    id="evidence-title" type="text" disabled={submitting}
                    required
                    placeholder="e.g. SanDisk 64GB USB Drive (Found at Server Room)"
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
                      {cs ? 'Typ důkazu' : 'Evidence Type'}
                    </label>
                    <select
                      id="evidence-type" disabled={submitting} value={formData.evidenceType}
                      onChange={(e) => {setFormData({ ...formData, evidenceType: e.target.value });setChecklist({});}}
                      className="select-field"
                      style={{ width: '100%' }}
                    >
                      {Object.entries(evidenceTypes).map(([value, labels]) => <option key={value} value={value}>{cs ? labels.cs : labels.en}</option>)}
                    </select>
                  </div>

                </div>

                <div style={{ marginBottom: '14px' }}>
                  <label htmlFor="evidence-case" style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                    {cs ? 'Propojený případ (nepovinné)' : 'Linked Case (Optional)'}
                  </label>
                  <select
                    id="evidence-case" value={formData.caseId}
                    onChange={(e) => setFormData({ ...formData, caseId: e.target.value })}
                    className="select-field"
                    style={{ width: '100%' }}
                    disabled={casesLoading || submitting}
                  >
                    <option value="">{casesLoading ? 'Loading cases...' : 'No linked case'}</option>
                    {availableCases.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.caseNumber ? `${item.caseNumber} — ` : ''}{item.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div style={{ marginBottom: '18px' }}>
                  <label htmlFor="evidence-description" style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                    {cs ? 'Popis / okolnosti zajištění' : 'Description / Seizure Notes'}
                  </label>
                  <textarea
                    id="evidence-description" disabled={submitting} rows={3}
                    placeholder="Physical condition, serial numbers, seizure circumstances..."
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    className="input-field"
                    style={{ width: '100%', resize: 'vertical' }}
                  />
                </div>
                <fieldset style={{border:'1px solid var(--color-border-subtle)',borderRadius:6,padding:12,marginBottom:16}}>
                  <legend>{cs?'Kontrola zajištění důkazu':'Evidence collection checklist'} · v1</legend>
                  <p style={{fontSize:12,color:'var(--color-text-dim)'}}>{cs?'Výchozí cvičební pomůcka k posouzení instruktorem, nikoliv schválený odborný postup. Zaznamenej skutečný stav; výjimky zdůvodni.':'Exercise starter for instructor review, not an approved forensic procedure. Record actual conditions and explain exceptions.'}</p>
                  {evidenceChecklistItems(formData.evidenceType).map(item=><div key={item.id} style={{display:'grid',gap:6,padding:'10px 0',borderBottom:'1px solid var(--color-border-subtle)'}}>
                    <label htmlFor={'collection-'+item.id}>{cs?item.cs:item.en}</label>
                    <select id={'collection-'+item.id} className="select-field" required disabled={submitting} value={checklist[item.id]?.state??''} onChange={e=>{const state=e.target.value as EvidenceChecklistSubmission['answers'][number]['state'];setChecklist(old=>({...old,[item.id]:{state,note:old[item.id]?.note??''}}));}}>
                      <option value="" disabled>{cs?'Vyber skutečný stav':'Select actual state'}</option>
                      <option value="DONE">{cs?'Splněno':'Done'}</option><option value="NOT_DONE">{cs?'Nesplněno':'Not done'}</option><option value="NOT_APPLICABLE">{cs?'Nevztahuje se':'Not applicable'}</option>
                    </select>
                    {checklist[item.id]?.state&&checklist[item.id]?.state!=='DONE'&&<input className="input-field" required maxLength={1000} aria-label={(cs?'Důvod: ':'Reason: ')+(cs?item.cs:item.en)} value={checklist[item.id]?.note??''} disabled={submitting} onChange={e=>{const note=e.target.value;setChecklist(old=>({...old,[item.id]:{...old[item.id]!,note}}));}} />}
                  </div>)}
                </fieldset>
                </div>
                <div className="dialog-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(false)}
                    className="btn btn-secondary"
                    disabled={submitting}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={submitting}>
                    {submitting ? 'Registering...' : 'Secure & Register'}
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
