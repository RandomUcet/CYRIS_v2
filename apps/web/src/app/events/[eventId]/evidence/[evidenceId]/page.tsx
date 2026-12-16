'use client';

import React, { useEffect, useState, useRef } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useEvidenceView } from '../evidence-view';
import { AppShell } from '@/components/layout/AppShell';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import {EvidenceForensicRequests} from './EvidenceForensicRequests';
import { EvidenceLabRequests } from './EvidenceLabRequests';
import { CustodyRecipientPicker } from './CustodyRecipientPicker';
import { ResourcePicker } from '@/components/common/ResourcePicker';
import { RecordHeader } from '@/components/common/RecordHeader';
import { RecordTabs } from '@/components/common/RecordTabs';
import { RecordInspector } from '@/components/common/RecordInspector';
import { RecordIdentifier, StatusBadge } from '@/components/common/Badges';
import { caseHrefFromEvidence } from '@/lib/case-list-location';
import { TimelineResponseSchema, type ActivityEventItem } from '@cyris/contracts';
import { TimelineView } from '@/components/common/TimelineView';
import { RelationshipGraph } from '@/components/common/RelationshipGraph';
import { EvidenceLabel } from '@/components/common/EvidenceLabel';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import { getEvidenceDomainCopy } from '@/lib/domain-workspaces-copy';
import { useAuth } from '@/contexts/AuthContext';
import { useEvent } from '@/contexts/EventContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { relationshipTypeLabel } from '@/lib/investigation-copy';
import {
  FolderOpen,
  ShieldCheck,
  Clock,
  Share2,
  Printer,
  ArrowLeft,
  ArrowRightLeft,
  ArrowRight,
  Briefcase,
  Layers,
  MapPin,
  X,
  User,
  Plus,
} from 'lucide-react';

// Web Crypto randomUUID is restricted to secure contexts. getRandomValues is
// also available on internal HTTP deployments; never use Math.random for a retry key.
function newDispatchId():string {
  const bytes=crypto.getRandomValues(new Uint8Array(16));
  bytes[6]=(bytes[6]! & 0x0f)|0x40;
  bytes[8]=(bytes[8]! & 0x3f)|0x80;
  const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}

export default function EvidenceDetailPage() {
  const {eventId,evidenceId}=useParams<{eventId:string;evidenceId:string}>();
  const {currentUser,viewAs,loading}=useAuth();
  if(loading)return <AppShell><LoadingState message="Loading workspace…"/></AppShell>;
  return <EvidenceWorkspace key={JSON.stringify([eventId,evidenceId,currentUser?.user.id,viewAs?.id])} eventId={eventId} evidenceId={evidenceId}/>;
}
function EvidenceWorkspace({eventId,evidenceId}:{eventId:string;evidenceId:string}) {
  const router = useRouter();
  const { hasPermission, user,viewAs } = useAuth();
  const { currentEvent } = useEvent();
  const { formatTime, locale,t } = usePreferences();
  const { returnView } = useEvidenceView();
  const returnQuery = returnView?.evidenceId === evidenceId ? returnView.query : '';
  const listPath = `/events/${eventId}/evidence${returnQuery ? `?${returnQuery}` : ''}`;

  const searchParams = useSearchParams();
  const canSeeForensics = hasPermission('forensics.request',eventId)||hasPermission('forensics.read',eventId);
  const canSeeLab = hasPermission('lab.request',eventId)||hasPermission('lab.read',eventId);
  const validTabs = ['overview','custody','timeline','relations',...(canSeeForensics?['forensics']:[]),...(canSeeLab?['lab']:[])];
  const paramTab = searchParams.get('tab');
  const activeTab = paramTab && validTabs.includes(paramTab) ? paramTab : 'overview';
  const selectTab = (tab: string) => {
    if (!validTabs.includes(tab) || tab === activeTab) return;
    const url = new URL(window.location.href);
    if (tab === 'overview') url.searchParams.delete('tab');
    else url.searchParams.set('tab',tab);
    window.history.pushState(null,'',url.pathname+url.search+url.hash);
  };
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [evidenceData, setEvidenceData] = useState<any>(null);
  const [timeline, setTimeline] = useState<
    { kind: 'loading' | 'unavailable' | 'denied' } | { kind: 'ready'; items: ActivityEventItem[] }
  >({ kind: 'loading' });
  const [timelineAttempt, setTimelineAttempt] = useState(0);
  const timelineText = (c: string, e: string, d: string, p: string) =>
    locale === 'cs' ? c : locale === 'de' ? d : locale === 'pl' ? p : e;

  // Inspector & Modals
  const [inspectorOverride, setInspectorOpen] = useState<boolean | null>(null);
  const [desktopInspector, setDesktopInspector] = useState(false);
  const inspectorOpen = inspectorOverride ?? desktopInspector;
  useEffect(() => {
    const query = window.matchMedia('(min-width: 1025px)');
    const update = () => setDesktopInspector(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [transferData, setTransferData] = useState<{type:'USER'|'UNIT'|'STORAGE';id:string;reason:string}>({type:'USER',id:'',reason:''});
  const [transferError,setTransferError]=useState('');
  const [transferring, setTransferring] = useState(false);
  const retryDispatch=useRef<{key:string;id:string}|null>(null);
  const [resolution,setResolution]=useState<'ACCEPT'|'CANCEL'|'ADMIN_CANCEL'|null>(null);
  const [resolutionError,setResolutionError]=useState('');
  const [showCorrection,setShowCorrection]=useState(false);
  const [correctionReason,setCorrectionReason]=useState('');
  const cs=locale==='cs';

  // Add Relationship Modal
  const [showRelModal, setShowRelModal] = useState(false);
  const [targetResourceId, setTargetResourceId] = useState('');
  const [relType, setRelType] = useState('RELATED_TO');
  const [addingRel, setAddingRel] = useState(false);
  const [relError, setRelError] = useState<string | null>(null);

  const canTransfer = !viewAs&&hasPermission('evidence.transfer', eventId);
  const canLink = !viewAs&&hasPermission('registry.relationship.manage', eventId);

  useDialogAccessibility(showTransferModal || showRelModal || showPrintModal, () => {
    if (!transferring && !addingRel) {
      setShowTransferModal(false);
      setShowRelModal(false);
      setShowPrintModal(false);
      setRelError(null);
    }
  });

  const fetchEvidenceDetails = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getEvidenceItem(eventId, evidenceId);
      if (res.ok && res.data) {
        setEvidenceData(res.data);
      } else {
        setError(res.error || 'Failed to load evidence item');
      }
    } catch (err: any) {
      setError(err.message || 'Network error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (eventId && evidenceId) {
      fetchEvidenceDetails();
    }
  }, [eventId, evidenceId]);

  useEffect(() => {
    if (!evidenceId || activeTab !== 'timeline') {
      setTimeline({ kind: 'loading' });
      return;
    }
    let active = true;
    setTimeline({ kind: 'loading' });
    void apiClient.getResourceTimeline(evidenceId).then(response => {
      if (!active) return;
      if ([401, 403, 404].includes(response.status ?? 0)) { setTimeline({ kind: 'denied' }); return; }
      const parsed = TimelineResponseSchema.safeParse(response.data);
      if (!response.ok || !parsed.success || parsed.data.items.some(item => item.eventId !== eventId || !Number.isFinite(Date.parse(item.occurredAt)))) {
        setTimeline({ kind: 'unavailable' });
        return;
      }
      setTimeline({ kind: 'ready', items: parsed.data.items });
    }).catch(() => { if (active) setTimeline({ kind: 'unavailable' }); });
    return () => { active = false; };
  }, [eventId, evidenceId, activeTab, timelineAttempt]);

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if(!canTransfer||transferring)return;
    if(!transferData.reason.trim()||!transferData.id.trim()){setTransferError(cs?'Vyberte příjemce nebo úložiště a uveďte důvod.':'Choose a recipient or storage location and enter a reason.');return;}
    setTransferError('');

    setTransferring(true);
    try {
      const payload={toHolderId:transferData.id.trim(),reason:transferData.reason.trim()};
      let res;
      if(transferData.type==='STORAGE'){
        res=await apiClient.transferEvidence(eventId,evidenceId,{...payload,toHolderType:'STORAGE'});
      }else{
        const key=JSON.stringify([transferData.type,payload]);
        if(retryDispatch.current?.key!==key)retryDispatch.current={key,id:newDispatchId()};
        res=await apiClient.dispatchEvidence(eventId,evidenceId,{...payload,toHolderType:transferData.type,dispatchId:retryDispatch.current.id});
      }

      if (res.ok) {
        retryDispatch.current=null;
        setShowTransferModal(false);
        setTransferData({type:'USER',id:'',reason:''});
        fetchEvidenceDetails();
      } else {
        setTransferError(res.error || (cs?'Předání důkazu se nezdařilo.':'Custody transfer failed'));
      }
    } catch (err: any) {
      setTransferError(err.message||(cs?'Předání důkazu se nezdařilo.':'Custody transfer failed'));
    } finally {
      setTransferring(false);
    }
  };

  const handleResolve=async(action:'ACCEPT'|'CANCEL'|'ADMIN_CANCEL',dispatchId:string)=>{
    if(viewAs||resolution)return;
    if(action==='ADMIN_CANCEL'&&correctionReason.trim().length<3){setResolutionError(cs?'Uveďte důvod nejméně o třech znacích.':'Enter a reason of at least three characters.');return;}
    setResolution(action);setResolutionError('');
    try {
      const result=await apiClient.resolveEvidenceDispatch(eventId,evidenceId,dispatchId,action==='ADMIN_CANCEL'?{action,reason:correctionReason.trim()}:{action});
      if(!result.ok){setResolutionError(result.error||(cs?'Předání se nepodařilo vyřídit.':'Could not resolve the dispatch.'));return;}
      setShowCorrection(false);setCorrectionReason('');
      await fetchEvidenceDetails();
    } catch {setResolutionError(cs?'Předání se nepodařilo vyřídit. Zkuste to znovu.':'Could not resolve the dispatch. Please retry.');}
    finally{setResolution(null);}
  };

  const handleAddRelationship = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canLink||!targetResourceId.trim()||targetResourceId===evidenceId||addingRel) return;
    setAddingRel(true);
    setRelError(null);
    try {
      const res = await apiClient.createRelationship(evidenceId, {
        targetResourceId: targetResourceId.trim(),
        relationshipType: relType,
      });
      if (res.ok) {
        setShowRelModal(false);
        setTargetResourceId('');
        setRelError(null);
        fetchEvidenceDetails();
      } else {
        setRelError(res.error || (cs ? 'Vazbu se nepodařilo vytvořit.' : 'Failed to create relationship.'));
      }
    } catch (err: any) {
      setRelError(err.message || (cs ? 'Chyba sítě.' : 'Network error.'));
    } finally {
      setAddingRel(false);
    }
  };

  if (loading) {
    return (
      <AppShell
        breadcrumbs={[
          { label: 'Operations Support', href: listPath },
          { label: 'Evidence', href: listPath },
          { label: 'Loading...' },
        ]}
      >
        <div style={{ padding: '40px' }}>
          <LoadingState message="Accessing evidence vault & chain of custody..." />
        </div>
      </AppShell>
    );
  }

  if (error || !evidenceData) {
    return (
      <AppShell
        breadcrumbs={[
          { label: 'Operations Support', href: listPath },
          { label: 'Evidence', href: listPath },
          { label: 'Error' },
        ]}
      >
        <div style={{ padding: '40px' }}>
          <ErrorState message={error || 'Evidence not found'} onRetry={fetchEvidenceDetails} />
        </div>
      </AppShell>
    );
  }

  const evidence = evidenceData.evidence || evidenceData;
  const evCopy = getEvidenceDomainCopy(locale);
  const typeCode = evidence.evidenceType ?? evidence.type;
  const typeLabel = typeCode ? evCopy.types[typeCode] ?? typeCode : '—';
  const custodyHistory = evidenceData.custodyHistory ?? evidenceData.custody ?? evidenceData.transfers ?? [];
  const pending:import('@cyris/contracts').PendingEvidenceCustody|null=evidence.pendingCustody??null;
  const holderLabel=evidence.currentHolderName||(evidence.currentHolderType==='STORAGE'?(evidence.currentHolderId||'Storage'):evCopy.holderUnavailable);
  const linkedCase = evidenceData.case;
  const relationships = evidenceData.relationships || [];

  return (
    <AppShell
      breadcrumbs={[
        { label: 'Operations Support', href: listPath },
        { label: 'Evidence', href: listPath },
        { label: evidence.evidenceNumber || evidence.id },
      ]}
    >
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        {/* Record Header */}
        <RecordHeader
          identifier={evidence.evidenceNumber || evidence.id}
          title={evidence.title}
          status={<StatusBadge status={evidence.status} />}
          priority={<span className="badge badge-neutral">{typeLabel}</span>}
          classification={<span className="badge badge-neutral">{t('evidence.detail.custodyBadge')}</span>}
          lead={holderLabel}
          leadLabel={t('evidence.detail.holder')}
          actions={
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              <Link className="btn btn-secondary" href={listPath} scroll={false}>
                <ArrowLeft size={14} aria-hidden />
                {timelineText('Zpět do evidence', 'Back to evidence', 'Zurück zu Beweismitteln', 'Wróć do dowodów')}
              </Link>
              {!viewAs&&hasPermission('lab.request', eventId) && (
                <Link className="btn btn-secondary" href={`/events/${eventId}/lab?fromEvidence=${evidenceId}`}>
                  {locale === 'cs'
                    ? 'Zadat laboratorní rozbor'
                    : locale === 'de'
                      ? 'Laboranalyse anfordern'
                      : locale === 'pl'
                        ? 'Zleć analizę laboratoryjną'
                        : 'Request lab analysis'}
                </Link>
              )}
              <button
                onClick={() => setShowPrintModal(true)}
                className="btn btn-secondary"
                style={{ fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
              >
                <Printer size={13} />
                {t('evidence.detail.openLabel')}
              </button>
              <Link className="btn btn-secondary" href={`/events/${eventId}/evidence/${evidenceId}/print`} target="_blank" rel="noopener noreferrer">
                <Printer size={13} /> {locale === 'cs' ? 'Protokol důkazu' : locale === 'de' ? 'Beweismittelprotokoll' : locale === 'pl' ? 'Protokół dowodu' : 'Evidence report'}
              </Link>
              {canTransfer && !pending && (
                <button
                  onClick={() => setShowTransferModal(true)}
                  className="btn btn-primary"
                  style={{ fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                >
                  <ArrowRightLeft size={13} />
                  {cs?'Předat důkaz':'Dispatch evidence'}
                </button>
              )}
              <button
                onClick={() => setInspectorOpen(!inspectorOpen)}
                className={`btn ${inspectorOpen ? 'btn-secondary' : 'btn-ghost'}`}
                style={{ fontSize: '12px' }}
              >
                <Layers size={13} style={{ marginRight: '4px' }} />
                {t(inspectorOpen ? 'evidence.detail.hideInspector' : 'evidence.detail.inspect')}
              </button>
            </div>
          }
        />

        {pending&&<section aria-label={cs?'Čekající předání':'Pending custody dispatch'} style={{padding:'14px 20px',borderBottom:'1px solid var(--color-border-subtle)',background:'var(--color-bg-surface)'}}>
          <strong>{cs?'Čeká na potvrzení převzetí':'Awaiting receipt'}</strong>
          <p style={{margin:'6px 0'}}>{cs?'Aktuální držitel':'Current custodian'}: {holderLabel}</p>
          <p style={{margin:'6px 0'}}>{cs?'Příjemce':'Recipient'}: {pending.recipientName||(cs?'Jméno není dostupné':'Name unavailable')} · {formatTime(pending.dispatchedAt)}</p>
          <p style={{fontSize:13}}>{cs?'Držitel se změní až po nezávislém potvrzení příjemcem.':'Custody changes only after independent recipient confirmation.'}</p>
          {!viewAs&&<div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
            {pending.canAccept&&<button type="button" className="btn btn-primary" disabled={!!resolution} onClick={()=>void handleResolve('ACCEPT',pending.dispatchId)}>{cs?'Potvrdit fyzické převzetí':'Confirm physical receipt'}</button>}
            {pending.canCancel&&<button type="button" className="btn btn-secondary" disabled={!!resolution} onClick={()=>void handleResolve('CANCEL',pending.dispatchId)}>{cs?'Zrušit předání':'Cancel dispatch'}</button>}
          </div>}
          {!viewAs&&pending.canAdminCancel&&<div style={{marginTop:12}}>
            {!showCorrection?<button type="button" className="btn btn-secondary" disabled={!!resolution} onClick={()=>{setShowCorrection(true);setResolutionError('');}}>{cs?'Nápravné zrušení':'Corrective cancellation'}</button>:
              <form onSubmit={e=>{e.preventDefault();void handleResolve('ADMIN_CANCEL',pending.dispatchId);}} style={{display:'grid',gap:8,maxWidth:560}}>
                <p style={{fontSize:13}}>{cs?'Použijte pouze při nedokončeném nebo chybném předání. Držitel se nezmění; důvod bude zaznamenán do auditu.':'Use for stranded or erroneous dispatches only. The holder will not change; the reason is recorded in the audit.'}</p>
                <label htmlFor="custody-correction-reason">{cs?'Důvod nápravného zrušení':'Reason for corrective cancellation'}</label>
                <textarea id="custody-correction-reason" className="input-field" required minLength={3} maxLength={2000} rows={3} value={correctionReason} disabled={!!resolution} onChange={e=>setCorrectionReason(e.target.value)}/>
                <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
                  <button type="submit" className="btn btn-secondary" disabled={!!resolution||correctionReason.trim().length<3}>{cs?'Potvrdit nápravné zrušení':'Confirm corrective cancellation'}</button>
                  <button type="button" className="btn btn-secondary" disabled={!!resolution} onClick={()=>{setShowCorrection(false);setCorrectionReason('');setResolutionError('');}}>{cs?'Zpět':'Back'}</button>
                </div>
              </form>}
          </div>}
          {resolution&&<p role="status">{cs?'Ukládám…':'Saving…'}</p>}
          {resolutionError&&<p role="alert">{resolutionError}</p>}
        </section>}

        {/* Local Navigation Tabs */}
        <RecordTabs
          ariaLabel={t('evidence.detail.sections')}
          tabs={[
            { id: 'overview', label: t('evidence.detail.overview'), icon: <FolderOpen size={14} /> },
            { id: 'custody', label: t('evidence.detail.custody'), count: custodyHistory.length, icon: <ShieldCheck size={14} /> },
            { id: 'timeline', label: t('evidence.detail.timeline'), count: timeline.kind === 'ready' ? timeline.items.length : undefined, icon: <Clock size={14} /> },
            { id: 'relations', label: t('evidence.detail.relations'), count: relationships.length, icon: <Share2 size={14} /> },
            ...(canSeeForensics?[{id:'forensics',label:t('evidence.detail.forensics')}]:[]),
            ...(canSeeLab?[{id:'lab',label:t('evidence.detail.lab')}]:[]),
          ]}
          activeTab={activeTab}
          onChange={selectTab}
        />

        {/* Workbench Body */}
        <div style={{ flex: 1, display: 'flex', position: 'relative', overflow: 'hidden' }}>
          <div style={{ flex: 1, overflowY: 'auto', padding: '20px 24px' }}>
            {/* OVERVIEW TAB */}
            {activeTab === 'overview' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                {/* Description & Storage */}
                <div
                  style={{
                    background: 'var(--color-bg-surface)',
                    border: '1px solid var(--color-border-subtle)',
                    borderRadius: 'var(--radius-md)',
                    padding: '16px 20px',
                  }}
                >
                  <div
                    style={{
                      fontSize: '11px',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      color: 'var(--color-text-dim)',
                      letterSpacing: '0.06em',
                      marginBottom: '8px',
                    }}
                  >
                    Physical & Forensic Description
                  </div>
                  <div style={{ fontSize: '13px', color: 'var(--color-text-main)', lineHeight: '1.6' }}>
                    {evidence.description || 'No physical description recorded.'}
                  </div>
                </div>

                <section style={{border:'1px solid var(--color-border-subtle)',borderRadius:6,padding:16}}>
                  <h3 style={{fontSize:15}}>{t('evidence.collection.receipt')}</h3>
                  {evidenceData.collectionChecklist?<><p style={{fontSize:12,color:'var(--color-text-dim)'}}>{evidenceData.collectionChecklist.templateTitle ? `${evidenceData.collectionChecklist.templateTitle} · ` : ''}{evidenceData.collectionChecklist.version} · {formatTime(evidenceData.collectionChecklist.recordedAt)} · {t('evidence.collection.immutable')}</p>
                    {evidenceData.collectionChecklist.answers.map((answer:import('@cyris/contracts').EvidenceChecklistReceipt['answers'][number])=><div key={answer.id} style={{padding:'8px 0',borderTop:'1px solid var(--color-border-subtle)'}}>
                      <strong>{answer[locale]??answer.en}</strong><div style={{fontSize:13}}>{answer.state==='DONE'?t('lab.intake.done'):answer.state==='NOT_DONE'?t('lab.intake.notDone'):t('lab.intake.na')}{answer.note?' · '+answer.note:''}</div>
                    </div>)}</>:<p style={{fontSize:13}}>{t('evidence.collection.missing')}</p>}
                </section>
                {/* Storage & Holder Card */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                  <div
                    style={{
                      background: 'var(--color-bg-surface)',
                      border: '1px solid var(--color-border-subtle)',
                      borderRadius: 'var(--radius-md)',
                      padding: '14px 18px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                      <MapPin size={15} color="var(--color-accent-ops)" />
                      <span style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-text-dim)' }}>
                        Current Storage Location
                      </span>
                    </div>
                    <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-main)' }}>
                      {evidence.currentHolderType==='STORAGE'?holderLabel:'—'}
                    </div>
                  </div>

                  <div
                    style={{
                      background: 'var(--color-bg-surface)',
                      border: '1px solid var(--color-border-subtle)',
                      borderRadius: 'var(--radius-md)',
                      padding: '14px 18px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                      <User size={15} color="var(--color-accent-ops)" />
                      <span style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-text-dim)' }}>
                        Current Responsible Custodian
                      </span>
                    </div>
                    <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-main)' }}>
                      {holderLabel}
                    </div>
                  </div>
                </div>

                {/* Linked Case Reference */}
                {linkedCase && (
                  <div
                    style={{
                      background: 'rgba(2, 132, 199, 0.05)',
                      border: '1px solid var(--color-border-subtle)',
                      borderLeft: '3px solid var(--color-accent-ops)',
                      borderRadius: 'var(--radius-md)',
                      padding: '14px 18px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                        <Briefcase size={14} color="var(--color-accent-ops)" />
                        <span style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-accent-ops)' }}>
                          Associated Investigation Case
                        </span>
                        <RecordIdentifier id={linkedCase.caseNumber || linkedCase.id} prefix="" />
                        <StatusBadge status={linkedCase.status} />
                      </div>
                      <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-main)' }}>
                        {linkedCase.title}
                      </div>
                    </div>
                    <Link
                      href={caseHrefFromEvidence(eventId, linkedCase.id, searchParams)}
                      className="btn btn-secondary"
                      style={{ fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                    >
                      Open Case <ArrowRight size={12} />
                    </Link>
                  </div>
                )}
              </div>
            )}

            {activeTab==='forensics'&&canSeeForensics&&<EvidenceForensicRequests eventId={eventId} evidenceId={evidenceId} cs={locale==='cs'} canRequest={!viewAs&&hasPermission('forensics.request',eventId)}/>}
            {activeTab==='lab'&&canSeeLab&&<EvidenceLabRequests eventId={eventId} evidenceId={evidenceId} cs={locale==='cs'} canRequest={!viewAs&&hasPermission('lab.request',eventId)}/>}
            {/* CHAIN OF CUSTODY TAB */}
            {activeTab === 'custody' && (
              <div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '16px',
                  }}
                >
                  <div>
                    <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 700, color: 'var(--color-text-main)' }}>
                      Legal Chain of Custody Record
                    </h3>
                    <p style={{ margin: '3px 0 0 0', fontSize: '12px', color: 'var(--color-text-dim)' }}>
                      Unbroken provenance verification from initial scene seizure through forensic custody transfers.
                    </p>
                  </div>
                  {canTransfer && !pending && (
                    <button
                      onClick={() => setShowTransferModal(true)}
                      className="btn btn-primary"
                      style={{ fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                    >
                      <ArrowRightLeft size={13} />
                      {cs?'Předat důkaz':'Dispatch evidence'}
                    </button>
                  )}
                </div>

                {custodyHistory.length === 0 ? (
                  <div
                    style={{
                      background: 'var(--color-bg-surface)',
                      border: '1px solid var(--color-border-subtle)',
                      borderRadius: 'var(--radius-md)',
                      padding: '30px',
                      textAlign: 'center',
                      color: 'var(--color-text-dim)',
                    }}
                  >
                    No transfer events registered yet. Item remains in initial seizure state.
                  </div>
                ) : (
                  <div className="custody-stream" style={{ maxWidth: '800px' }}>
                    {custodyHistory.map((entry: any, index: number) => {
                      const timeStr = formatTime(entry.occurredAt);
                      const fromStr = entry.fromHolderName??(entry.fromHolderType==='STORAGE'?entry.fromHolderId:evCopy.holderUnavailable);
                      const toStr=entry.toHolderName??(entry.toHolderType==='STORAGE'?entry.toHolderId:evCopy.holderUnavailable);
                      const action=entry.fromHolderId==='SCENE_ORIGIN'?'SECURED':'TRANSFER';

                      return (
                        <div key={entry.id || index} className="custody-stream-item">
                          <div className="custody-time">{timeStr}</div>
                          <div className="custody-action">{action}</div>
                          <div style={{ flex: 1 }}>
                            <div className="custody-flow">
                              <span>{fromStr}</span>
                              <span style={{ color: 'var(--text-muted)' }}>→</span>
                              <span>{toStr}</span>
                            </div>
                            {entry.reason && <div className="custody-meta">Reason: {entry.reason}</div>}
                            {entry.storageLocation && (
                              <div className="custody-meta" style={{ color: 'var(--text-dim)' }}>
                                Storage: {entry.storageLocation}
                              </div>
                            )}
                          </div>
                          <div style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: 'var(--text-dim)' }}>
                            #{index + 1}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* TIMELINE TAB */}
            {activeTab === 'timeline' && (
              <div>
                <div style={{ marginBottom: '14px', fontSize: '13px', color: 'var(--color-text-dim)' }}>
                  {timelineText('Historie důkazu', 'Evidence activity history', 'Verlauf des Beweismittels', 'Historia dowodu')}{' '}
                  <strong style={{ color: 'var(--color-text-main)' }}>{evidence.evidenceNumber}</strong>
                </div>
                {timeline.kind === 'loading' ? (
                  <LoadingState message={timelineText('Načítám historii důkazu…', 'Loading evidence history…', 'Der Verlauf wird geladen…', 'Wczytywanie historii dowodu…')} />
                ) : timeline.kind === 'ready' ? (
                  <TimelineView items={timeline.items}
                    emptyTitle={timelineText('Žádné události v historii důkazu', 'No evidence history events', 'Keine Ereignisse im Verlauf', 'Brak zdarzeń w historii dowodu')}
                    emptyDescription={timelineText('U tohoto důkazu zatím nejsou zaznamenané dostupné události.', 'There are no recorded events available for this item.', 'Für dieses Beweismittel sind keine aufgezeichneten Ereignisse verfügbar.', 'Dla tego dowodu nie ma dostępnych zapisanych zdarzeń.')} />
                ) : (
                  <div>
                    <p role="alert">{timeline.kind === 'denied'
                      ? timelineText('Historie důkazu není přístupná.', 'Evidence history is not accessible.', 'Der Verlauf ist nicht zugänglich.', 'Historia dowodu jest niedostępna.')
                      : timelineText('Historii důkazu se nepodařilo načíst.', 'Unable to load evidence history.', 'Der Verlauf konnte nicht geladen werden.', 'Nie udało się wczytać historii dowodu.')}</p>
                    {timeline.kind === 'unavailable' && (
                      <button type="button" className="btn btn-secondary" onClick={() => {
                        setTimeline({ kind: 'loading' });
                        setTimelineAttempt(attempt => attempt + 1);
                      }}>{timelineText('Zkusit znovu', 'Try again', 'Erneut versuchen', 'Spróbuj ponownie')}</button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* RELATIONS TAB */}
            {activeTab === 'relations' && (
              <div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '14px',
                  }}
                >
                  <div style={{ fontSize: '13px', color: 'var(--color-text-dim)' }}>
                    Resource topology and relationship graph centered on this evidence item.
                  </div>
                  {canLink && (
                    <button
                      onClick={() => setShowRelModal(true)}
                      className="btn btn-primary"
                      style={{ fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                    >
                      <Plus size={14} /> Add Relationship
                    </button>
                  )}
                </div>

                <RelationshipGraph
                  eventId={eventId}
                  centerResourceId={evidenceId}
                  relationships={relationships}
                  currentResourceTitle={evidence.title}
                  currentResourceType="EVIDENCE"
                  height="540px"
                />
              </div>
            )}
          </div>

          {/* Contextual Right Inspector */}
          <RecordInspector
            title={t('evidence.detail.inspector')}
            isOpen={inspectorOpen}
            onClose={() => setInspectorOpen(false)}
            rows={[
              { label: evCopy.colIdentifier, value: evidence.evidenceNumber || evidence.id, copyable: true },
              
              { label: evCopy.typeLabel, value: typeLabel },
              { label: evCopy.statusLabel, value: <StatusBadge status={evidence.status} /> },
              { label: 'Associated Case', value: linkedCase?.caseNumber || 'None' },
              { label: t('evidence.detail.holder'), value: holderLabel },
              { label: 'Storage Location', value: evidence.currentHolderType==='STORAGE'?holderLabel:'—' },
              { label: t('evidence.detail.securedAt'), value: evidence.securedAt ? <time dateTime={evidence.securedAt}>{formatTime(evidence.securedAt)}</time> : '—' },
            ]}
            actions={
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <button
                  onClick={() => setShowPrintModal(true)}
                  className="btn btn-secondary"
                  style={{ width: '100%', justifyContent: 'center' }}
                >
                  <Printer size={13} style={{ marginRight: '6px' }} />
                  {t('evidence.detail.openLabel')}
                </button>
                {canTransfer && !pending && (
                  <button
                    onClick={() => setShowTransferModal(true)}
                    className="btn btn-primary"
                    style={{ width: '100%', justifyContent: 'center' }}
                  >
                    {cs?'Předat důkaz':'Dispatch evidence'}
                  </button>
                )}
              </div>
            }
          />
        </div>

        {/* Modal: Transfer Custody */}
        {showTransferModal && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(0, 0, 0, 0.7)',
              backdropFilter: 'blur(2px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 1000,
              padding: '16px',
            }}
          >
            <div
              style={{
                width: '100%',
                maxWidth: '480px',
                background: 'var(--color-bg-surface)',
                border: '1px solid var(--color-border-strong)',
                borderRadius: 'var(--radius-md)',
                boxShadow: 'var(--shadow-lg)',
                overflow: 'hidden',
              }}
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
                  <ArrowRightLeft size={16} color="var(--color-accent-ops)" />
                  <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-main)' }}>
                    {cs?'Předání důkazu':'Evidence custody dispatch'}
                  </span>
                </div>
                <button
                  onClick={() => setShowTransferModal(false)}
                  disabled={transferring}
                  aria-label={cs?'Zavřít předání':'Close dispatch'}
                  style={{ background: 'none', border: 'none', color: 'var(--color-text-dim)', cursor: 'pointer' }}
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleTransfer} style={{ padding: '18px' }}>
                <p style={{marginBottom:14,fontSize:13}}>{transferData.type==='STORAGE'?(cs?'Uložení do úložiště se zaznamená okamžitě.':'Storage placement is recorded immediately.'):(cs?'Odesláním se nezmění držitel. Příjemce musí potvrdit fyzické převzetí.':'Dispatch does not change the custodian. The recipient must confirm physical receipt.')}</p>
                <div style={{ marginBottom: '14px' }}>
                  <label htmlFor="custody-dispatch-reason" style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                    {cs?'Důvod předání (povinný)':'Reason for transfer (required)'} *
                  </label>
                  <input
                    type="text"
                    required
                    id="custody-dispatch-reason"
                    maxLength={2000}
                    disabled={transferring}
                    placeholder={cs?'Důvod předání':'Reason for dispatch'}
                    value={transferData.reason}
                    onChange={(e) => setTransferData({ ...transferData, reason: e.target.value })}
                    className="input-field"
                    style={{ width: '100%' }}
                    autoFocus
                  />
                </div>

                <div style={{display:'grid',gap:12,marginBottom:18}}>
                  <label htmlFor="custody-recipient-type">{cs?'Typ příjemce':'Recipient type'}</label><select id="custody-recipient-type" aria-label={cs?'Typ příjemce':'Recipient type'} className="input-field" style={{display:'block',width:'100%'}} value={transferData.type} disabled={transferring} onChange={e=>{setTransferData(old=>({...old,type:e.target.value as typeof old.type,id:''}));setTransferError('');}}><option value="USER">{cs?'Uživatel':'User'}</option><option value="UNIT">{cs?'Tým / útvar':'Team / unit'}</option><option value="STORAGE">{cs?'Úložiště':'Storage location'}</option></select>
                  {transferData.type==='STORAGE'?<label>{cs?'Úložiště':'Storage location'}<input className="input-field" style={{display:'block',width:'100%'}} required maxLength={255} value={transferData.id} disabled={transferring} onChange={e=>setTransferData(old=>({...old,id:e.target.value}))}/></label>:<CustodyRecipientPicker cs={cs} key={transferData.type} eventId={eventId} evidenceId={evidenceId} type={transferData.type} value={transferData.id} disabled={transferring} onChange={id=>setTransferData(old=>({...old,id}))}/>}
                  {transferError&&<p role="alert">{transferError}</p>}
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setShowTransferModal(false)}
                    className="btn btn-secondary"
                    disabled={transferring}
                  >
                    {cs?'Zrušit':'Cancel'}
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={transferring||!transferData.id.trim()||!transferData.reason.trim()}>
                    {transferring?(cs?'Ukládám…':'Saving…'):transferData.type==='STORAGE'?(cs?'Potvrdit uložení':'Confirm storage'):(cs?'Odeslat k převzetí':'Dispatch for receipt')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal: Print Evidence Identification Label */}
        {showPrintModal && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(0, 0, 0, 0.75)',
              backdropFilter: 'blur(2px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 1000,
              padding: '16px',
            }}
          >
            <div
              role="dialog" aria-modal="true" aria-label={t('evidence.detail.labelTitle')}
              style={{
                width: '100%',
                maxWidth: '460px',
                background: 'var(--color-bg-surface)',
                border: '1px solid var(--color-border-strong)',
                borderRadius: 'var(--radius-md)',
                boxShadow: 'var(--shadow-lg)',
                padding: '20px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: '16px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Printer size={16} color="var(--color-accent-ops)" />
                  <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-main)' }}>
                    {t('evidence.detail.labelTitle')}
                  </span>
                </div>
                <button
                  onClick={() => setShowPrintModal(false)}
                  aria-label={t('evidence.detail.closeLabel')}
                  style={{ background: 'none', border: 'none', color: 'var(--color-text-dim)', cursor: 'pointer' }}
                >
                  <X size={16} />
                </button>
              </div>

              {/* The SVG QR & Barcode Evidence Label */}
              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '16px' }}>
                <EvidenceLabel
                  evidenceNumber={evidence.evidenceNumber || evidence.id}
                  evidenceType={typeLabel}
                  title={evidence.title}
                  eventName={currentEvent?.name || 'CZECH CYBERTRON 2027'}
                  caseNumber={linkedCase?.caseNumber}
                  securedAt={evidence.securedAt}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button
                  onClick={() => setShowPrintModal(false)}
                  className="btn btn-secondary"
                >
                  {t('evidence.detail.closeLabel')}
                </button>
                <button
                  onClick={() => window.print()}
                  className="btn btn-primary"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  <Printer size={14} />
                  {t('evidence.detail.printLabel')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal: Add Relationship */}
        {showRelModal && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(0, 0, 0, 0.7)',
              backdropFilter: 'blur(2px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 1000,
              padding: '16px',
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={cs ? 'Propojit důkaz se záznamem' : 'Connect Evidence to Resource'}
              style={{
                width: '100%',
                maxWidth: '460px',
                background: 'var(--color-bg-surface)',
                border: '1px solid var(--color-border-strong)',
                borderRadius: 'var(--radius-md)',
                boxShadow: 'var(--shadow-lg)',
                overflow: 'hidden',
              }}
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
                  <Share2 size={15} color="var(--color-accent-ops)" />
                  <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-main)' }}>
                    Connect Evidence to Resource
                  </span>
                </div>
                <button
                  onClick={() => setShowRelModal(false)}
                  style={{ background: 'none', border: 'none', color: 'var(--color-text-dim)', cursor: 'pointer' }}
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleAddRelationship} style={{ padding: '18px' }}>
                {relError && (
                  <div role="alert" style={{ marginBottom: '12px', padding: '8px 10px', borderRadius: 4, border: '1px solid var(--status-danger)', background: 'var(--status-danger-bg)', color: 'var(--status-danger)', fontSize: 12 }}>
                    {relError}
                  </div>
                )}
                <div style={{ marginBottom: '14px' }}>
                  <ResourcePicker eventId={eventId} label="Related record" required disabled={addingRel} value={targetResourceId} onChange={setTargetResourceId} placeholder="Search by name, title or identifier…"/>
                </div>

                <div style={{ marginBottom: '18px' }}>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                    Relationship Type
                  </label>
                  <select
                    value={relType}
                    onChange={(e) => setRelType(e.target.value)}
                    className="select-field"
                    style={{ width: '100%' }}
                  >
                    <option value="RELATED_TO">{relationshipTypeLabel(locale, 'RELATED_TO')}</option>
                    <option value="ATTACHED_TO">{relationshipTypeLabel(locale, 'ATTACHED_TO')}</option>
                    <option value="EXTRACTED_FROM">{relationshipTypeLabel(locale, 'EXTRACTED_FROM')}</option>
                    <option value="USED_IN">{relationshipTypeLabel(locale, 'USED_IN')}</option>
                    <option value="FOUND_AT">{relationshipTypeLabel(locale, 'FOUND_AT')}</option>
                    <option value="BELONGS_TO">{relationshipTypeLabel(locale, 'BELONGS_TO')}</option>
                  </select>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setShowRelModal(false)}
                    className="btn btn-secondary"
                    disabled={addingRel}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={addingRel}>
                    {addingRel ? 'Linking...' : 'Connect Link'}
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
