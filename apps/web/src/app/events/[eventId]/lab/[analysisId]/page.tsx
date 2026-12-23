'use client';

import {labIntakeChecklistV1,LabIntakeChecklistSubmissionSchema,TeamChecklistSubmissionSchema,type LabIntakeAnswer,type LabAnalysisDetail,type ResolvedTeamChecklist} from '@cyris/contracts';
import { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { myWorkDetailReturnHref, myWorkReturnLabel } from '@/lib/my-work-location';
import { resolveParticipantLocale } from '../../my-work/my-work-copy';
import { AppShell } from '@/components/layout/AppShell';
import { RecordHeader } from '@/components/common/RecordHeader';
import {ActionFeedback,type ActionMessage} from '@/components/common/ActionFeedback';
import { RecordTabs } from '@/components/common/RecordTabs';
import { RecordInspector } from '@/components/common/RecordInspector';
import { StatusBadge } from '@/components/common/Badges';
import { TimelineView } from '@/components/common/TimelineView';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { useUnsavedDraft } from '@/hooks/useUnsavedDraft';
import { labDetailCopy } from './lab-detail-copy';
import { AnalysisReceiptBar } from '@/components/analysis/AnalysisReceiptBar';
import styles from './lab-detail.module.css';
import {
  FlaskConical,
  CheckCircle2,
  Clock,
  Layers,
  ArrowRight,
  FolderOpen,
  Play,
  Check,
  Award,
  FileCheck,
} from 'lucide-react';

const STAGES = [
  { status: 'REQUESTED', label: 'status.requested' },
  { status: 'ACCEPTED', label: 'status.accepted' },
  { status: 'IN_PROGRESS', label: 'status.inProgress' },
  { status: 'COMPLETED', label: 'status.completed' },
  { status: 'APPROVED', label: 'status.approved' },
] as const;

export default function LabAnalysisDetailPage() {
  const {eventId,analysisId}=useParams<{eventId:string;analysisId:string}>();
  const {currentUser,viewAs,loading,previewInvalid}=useAuth();
  if(loading)return <AppShell><LoadingState/></AppShell>;
  return <LabDetailWorkspace key={JSON.stringify([eventId,analysisId,currentUser?.user.id,viewAs?.id,previewInvalid,currentUser?.memberships.find(m=>m.eventId===eventId)?.permissions,currentUser?.platformPermissions])} eventId={eventId} analysisId={analysisId}/>;
}
function LabDetailWorkspace({eventId,analysisId}:{eventId:string;analysisId:string}){
  const { hasPermission, viewAs, currentUser, previewInvalid } = useAuth();
  const { formatTime, locale, t } = usePreferences();
  const detailSearchParams = useSearchParams();
  const revisionId = detailSearchParams.get('revision') || undefined;
  const workReturnHref = myWorkDetailReturnHref(eventId, detailSearchParams);
  const workReturnLabel = myWorkReturnLabel[resolveParticipantLocale(locale)];
  const copy = labDetailCopy[locale];

  const [activeTab, setActiveTab] = useState<'workflow' | 'evidence' | 'timeline'>('workflow');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [analysisData, setAnalysisData] = useState<LabAnalysisDetail | null>(null);
  const [timelineItems, setTimelineItems] = useState<any[]>([]);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const inspectorTrigger = useRef<HTMLButtonElement>(null);

  // Workflow Editor State
  const [method, setMethod] = useState('');
  const [findings, setFindings] = useState('');
  const [conclusion, setConclusion] = useState('');
  const [updating, setUpdating] = useState(false);
  const [actionMessage,setActionMessage]=useState<ActionMessage|null>(null);
  const fail=(message:string)=>setActionMessage({kind:'error',message});
  const success=(message:string)=>setActionMessage({kind:'success',message});
  const [showCorrection,setShowCorrection]=useState(false);
  const [correctionReason,setCorrectionReason]=useState('');
  const [correctionError,setCorrectionError]=useState('');
  const correctionTrigger=useRef<HTMLButtonElement>(null);
  const correctionField=useRef<HTMLTextAreaElement>(null);
  useEffect(()=>{if(showCorrection)correctionField.current?.focus();},[showCorrection]);
  const [rejectionReason,setRejectionReason]=useState('');
  const [showReject,setShowReject]=useState(false);
  const [confirmCancel,setConfirmCancel]=useState(false);
  const [receiptNotes,setReceiptNotes]=useState<Record<string,string>>({});
  // Key the draft by dispatch, not evidence: a new dispatch must not reuse old answers.
  const [receiptChecks,setReceiptChecks]=useState<Record<string,Record<string,LabIntakeAnswer>>>({});
  const [activeIntakeChecklist, setActiveIntakeChecklist] = useState<ResolvedTeamChecklist | null>(null);
  const receiptLock=useRef(false);
  const activeIntakeSteps = activeIntakeChecklist?.items ?? labIntakeChecklistV1;
  const intakeDraftDirty = Object.keys(receiptNotes).length > 0 || Object.keys(receiptChecks).length > 0;
  const { hasRestoredDraft: intakeRestored } = useUnsavedDraft<{ notes: typeof receiptNotes; checks: typeof receiptChecks }>({
    storageKey: !viewAs && !previewInvalid && currentUser?.user.id ? `lab-intake:${eventId}:${analysisId}:${currentUser.user.id}` : '',
    value: { notes: receiptNotes, checks: receiptChecks },
    isDirty: !viewAs && !previewInvalid && intakeDraftDirty,
    onRestore: saved => {
      if (saved.notes && typeof saved.notes === 'object' && !Array.isArray(saved.notes)) setReceiptNotes(saved.notes);
      if (saved.checks && typeof saved.checks === 'object' && !Array.isArray(saved.checks)) setReceiptChecks(saved.checks);
    },
  });
  // A new dispatch cannot inherit the draft of a previously resolved dispatch.
  useEffect(() => {
    if (!analysisData) return;
    const pending = new Set((analysisData.evidenceItems ?? []).map(item => item.pendingReceiptTransferId).filter(Boolean));
    setReceiptNotes(old => Object.keys(old).some(id => !pending.has(id))
      ? Object.fromEntries(Object.entries(old).filter(([id]) => pending.has(id))) : old);
    setReceiptChecks(old => Object.keys(old).some(id => !pending.has(id))
      ? Object.fromEntries(Object.entries(old).filter(([id]) => pending.has(id))) : old);
  }, [analysisData]);
  function intakeSubmission(dispatchId:string){
    const byId = receiptChecks[dispatchId] ?? {};
    if (activeIntakeChecklist?.source === 'TEMPLATE' && activeIntakeChecklist.templateId) {
      if (
        activeIntakeSteps.some(
          (step) => !byId[step.id] || (byId[step.id]!.state !== 'DONE' && !byId[step.id]!.note?.trim())
        )
      ) {
        return { success: false as const };
      }
      return TeamChecklistSubmissionSchema.safeParse({
        version: activeIntakeChecklist.versionCode,
        templateId: activeIntakeChecklist.templateId,
        answers: activeIntakeSteps.map((step) => ({
          id: step.id,
          state: byId[step.id]!.state,
          ...(byId[step.id]?.note?.trim() ? { note: byId[step.id]!.note!.trim() } : {}),
        })),
      });
    }
    return LabIntakeChecklistSubmissionSchema.safeParse({version:'lab-intake-v1',answers:Object.values(byId)});
  }
  function updateIntakeAnswer(dispatchId:string,id:string,patch:Partial<Pick<LabIntakeAnswer,'state'|'note'>>){
    setReceiptChecks(old=>({...old,[dispatchId]:{...old[dispatchId],[id]:{...old[dispatchId]?.[id],state:patch.state??old[dispatchId]?.[id]?.state??'NOT_DONE',note:patch.note??old[dispatchId]?.[id]?.note,id}}}));
  }
  const [receiptError,setReceiptError]=useState('');
  const [labUnits, setLabUnits] = useState<Array<{ id: string; name: string }>>([]);
  const [eligibleWorkers, setEligibleWorkers] = useState<Array<{ id: string; displayName: string }>>([]);
  const [selectedUnitId, setSelectedUnitId] = useState('');
  const [selectedWorkerId, setSelectedWorkerId] = useState('');
  const [reassignReason, setReassignReason] = useState('');
  const [workersLoading,setWorkersLoading]=useState(false);
  const [workersError,setWorkersError]=useState('');
  const [workersRetry,setWorkersRetry]=useState(0);

  const cs = locale === 'cs';
  const canReassign = !viewAs && hasPermission('lab.reassign', eventId);
  const canCorrect = !viewAs && hasPermission('lab.correct', eventId);
  const labDraftDirty = Boolean(
    analysisData &&
      !viewAs &&
      ['ACCEPTED', 'IN_PROGRESS'].includes(analysisData.status) &&
      (method !== (analysisData.method || '') ||
        findings !== (analysisData.findings || '') ||
        conclusion !== (analysisData.conclusion || ''))
  );
  useUnsavedChangesGuard(labDraftDirty);

  const fetchReqSeq = useRef(0);
  const fetchAnalysisDetails = async (preserveDraft = false) => {
    const seq = ++fetchReqSeq.current;
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getLabAnalysis(eventId, analysisId, undefined, revisionId);
      if (seq !== fetchReqSeq.current) return;
      if (res.ok && res.data) {
        setAnalysisData(res.data);
        if (!preserveDraft) {
          setMethod(res.data.method || '');
          setFindings(res.data.findings || '');
          setConclusion(res.data.conclusion || '');
        }
      } else {
        setError(res.error || 'Failed to load analysis record');
      }
    } catch (err: any) {
      if (seq === fetchReqSeq.current) setError(err.message || 'Network error');
    } finally {
      if (seq === fetchReqSeq.current) setLoading(false);
    }
  };

  const fetchTimeline = async () => {
    setTimelineLoading(true);
    try {
      const res = await apiClient.getResourceTimeline(analysisId);
      if (res.ok && res.data) {
        setTimelineItems(Array.isArray(res.data.items) ? res.data.items.filter(item => item.eventId === eventId) : []);
      }
    } catch (err) {
      console.error('Failed to load lab timeline', err);
    } finally {
      setTimelineLoading(false);
    }
  };

  useEffect(() => {
    if (eventId && analysisId) {
      fetchAnalysisDetails();
      apiClient.getLabUnits(eventId).then((res) => {
        if (res.ok && res.data) setLabUnits(res.data);
      });
    }
  }, [eventId, analysisId, revisionId]);

  useEffect(() => {
    let active=true;
    setEligibleWorkers([]);
    setSelectedWorkerId('');
    setWorkersError('');
    setWorkersLoading(!!selectedUnitId);
    if (!selectedUnitId) return;
    apiClient.getLabWorkers(eventId, selectedUnitId).then((res) => {
      if (!active) return;
      if (res.ok && res.data) setEligibleWorkers(res.data);
      else setWorkersError(copy.actionsUi.workersError);
    }).catch(()=>{
      if(active)setWorkersError(copy.actionsUi.workersError);
    }).finally(()=>{if(active)setWorkersLoading(false);});
    return ()=>{active=false;};
  }, [eventId, selectedUnitId, workersRetry, copy.actionsUi.workersError]);

  useEffect(() => {
    if (!eventId || !analysisData?.id) return;
    const controller = new AbortController();
    void apiClient
      .getActiveTeamChecklist(
        eventId,
        {
          kind: 'LAB_INTAKE',
          unitId: analysisData.assignedUnitId ?? undefined,
        },
        controller.signal
      )
      .then((res) => {
        if (!controller.signal.aborted && res.ok && res.data) {
          setActiveIntakeChecklist(res.data);
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [eventId, analysisData?.id, analysisData?.assignedUnitId]);

  useEffect(() => {
    if (analysisId && activeTab === 'timeline') {
      fetchTimeline();
    }
  }, [analysisId, activeTab]);

  const handleStatusTransition = async (nextStatus: string) => {
    if(updating)return;
    if(nextStatus==='COMPLETED'&&!conclusion.trim()){setActiveTab('workflow');fail(copy.conclusionRequired);return;}
    setActionMessage(null);setUpdating(true);
    try {
      const res = await apiClient.updateLabAnalysis(eventId, analysisId, {
        status: nextStatus,
        ...(nextStatus==='COMPLETED'?{method,findings,conclusion}:{}),
        ...(nextStatus==='REJECTED'?{notes:rejectionReason.trim()}:{}),
      });

      if (res.ok) {
        if(nextStatus==='REJECTED'){setShowReject(false);setRejectionReason('');}
        if(nextStatus==='CANCELLED'){setConfirmCancel(false);}
        success(copy.statusUpdated);
        await fetchAnalysisDetails();
      } else {
        fail(res.error || copy.transitionError);
      }
    } catch (err: any) {
      fail(err.message||copy.actionsUi.connectionError);
    } finally {
      setUpdating(false);
    }
  };

  async function confirmReceipt(item:LabAnalysisDetail['evidenceItems'][number]){
    const dispatchId=item.pendingReceiptTransferId;
    const condition=dispatchId?receiptNotes[dispatchId]?.trim():undefined;
    if(!condition||!dispatchId||updating||viewAs||previewInvalid||receiptLock.current)return;
    const checklist=intakeSubmission(dispatchId);
    if(!checklist.success)return;
    receiptLock.current=true;
    setUpdating(true);setReceiptError('');
    try{
      const result=await apiClient.confirmLabSampleReceipt(eventId,analysisId,{evidenceId:item.id,transferId:dispatchId,condition,checklist:checklist.data});
      if(!result.ok)throw Error(result.error||'Receipt failed');
      setReceiptNotes(old=>{const next={...old};delete next[dispatchId];return next;});
      setReceiptChecks(old=>{const next={...old};delete next[dispatchId];return next;});
      await fetchAnalysisDetails(true);
    }catch(error){setReceiptError(error instanceof Error?error.message:String(error));}
    finally{receiptLock.current=false;setUpdating(false);}
  }
  const handleSaveDraft = async () => {
    if(updating)return;
    setActionMessage(null);setUpdating(true);
    try {
      const res = await apiClient.updateLabAnalysis(eventId, analysisId, {
        method,
        findings,
        conclusion,
      });

      if (res.ok) {
        success(copy.report.saved);
        await fetchAnalysisDetails();
      } else {
        fail(res.error || copy.report.saveError);
      }
    } catch (err: any) {
      fail(err.message||copy.actionsUi.connectionError);
    } finally {
      setUpdating(false);
    }
  };

  const closeCorrection=()=>{
    if(updating)return;
    setShowCorrection(false);
    setCorrectionError('');
    correctionTrigger.current?.focus();
  };
  const handleCorrection = async () => {
    if(updating||!canCorrect||!showCorrection)return;
    const reason=correctionReason.trim();
    if(reason.length<3){
      setCorrectionError(copy.actionsUi.reopenReasonMin);
      correctionField.current?.focus();
      return;
    }
    setCorrectionError('');setActionMessage(null);setUpdating(true);
    try {
      const res = await apiClient.correctLabAnalysis(eventId, analysisId, { status:'REQUESTED', reason });
      if (!res.ok) {
        setCorrectionError(res.error || copy.actionsUi.reopenError);
        return;
      }
      setShowCorrection(false);setCorrectionReason('');
      success(copy.actionsUi.reopenSuccess);
      await fetchAnalysisDetails();
    } catch(err) {
      setCorrectionError(err instanceof Error?err.message:copy.actionsUi.connectionError);
    } finally {
      setUpdating(false);
    }
  };

  const handleDistribute = async () => {
    if (updating || !canReassign || workersLoading || workersError || reassignReason.trim().length < 3 || !selectedUnitId) return;
    setUpdating(true);
    try {
      const res = await apiClient.reassignLabAnalysis(eventId, analysisId, {
        assignedToUserId: null,
        assignedUnitId: selectedUnitId,
        reason: reassignReason.trim(),
      });
      if (res.ok) {
        setReassignReason('');
        await fetchAnalysisDetails(true);
      }
      else fail(res.error || copy.actionsUi.distributeError);
    } catch { fail(copy.actionsUi.connectionError); } finally {
      setUpdating(false);
    }
  };

  const handleReassign = async () => {
    if (updating || !canReassign || workersLoading || workersError || !selectedUnitId || !eligibleWorkers.some(worker=>worker.id===selectedWorkerId) || reassignReason.trim().length < 3) return;
    setUpdating(true);
    try {
      const res = await apiClient.reassignLabAnalysis(eventId, analysisId, {
        assignedUnitId: selectedUnitId,
        assignedToUserId: selectedWorkerId,
        reason: reassignReason.trim(),
      });
      if (res.ok) {
        setReassignReason('');
        await fetchAnalysisDetails(true);
      } else fail(res.error || copy.actionsUi.reassignError);
    } catch { fail(copy.actionsUi.connectionError); } finally {
      setUpdating(false);
    }
  };

  if (loading) {
    return (
      <AppShell
        breadcrumbs={[
          { label: t('nav.operations'), href: `/events/${eventId}` },
          { label: t('nav.laboratory'), href: `/events/${eventId}/lab` },
          { label: copy.loading.breadcrumb },
        ]}
      >
        <div style={{ padding: '40px' }}>
          <LoadingState message={copy.loading.pageMessage} />
        </div>
      </AppShell>
    );
  }

  if (error || !analysisData) {
    return (
      <AppShell
        breadcrumbs={[
          { label: t('nav.operations'), href: `/events/${eventId}` },
          { label: t('nav.laboratory'), href: `/events/${eventId}/lab` },
          { label: copy.loading.errorBreadcrumb },
        ]}
      >
        <div style={{ padding: '40px' }}>
          <ErrorState message={error || copy.loading.notFound} onRetry={fetchAnalysisDetails} />
        </div>
      </AppShell>
    );
  }

  const currentStageIndex = STAGES.findIndex(({ status }) => status === analysisData.status);
  const evidenceItems: LabAnalysisDetail['evidenceItems'] = analysisData.evidenceItems ?? [];
  const actions: LabAnalysisDetail['actions'] = analysisData.actions;
  const canEdit = !viewAs && actions?.work && ['REQUESTED','ACCEPTED','IN_PROGRESS'].includes(analysisData.status);

  return (
    <AppShell
      breadcrumbs={[
        { label: t('nav.operations'), href: `/events/${eventId}` },
        { label: t('nav.laboratory'), href: `/events/${eventId}/lab` },
        { label: analysisData.analysisNumber || t('nav.laboratory') },
      ]}
    >
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        {/* Record Header */}
        <RecordHeader
          identifier={analysisData.analysisNumber}
          title={analysisData.analysisType || analysisData.analysisNumber || t('nav.laboratory')}
          status={<StatusBadge status={analysisData.status} />}
          owningUnit={analysisData.unitName}
          lead={analysisData.analystName}
          leadLabel={copy.record.analyst}
          actions={
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {/* Use a document navigation for dirty drafts so the existing unload guard applies. */}
              {workReturnHref && (labDraftDirty
                ? <a className="btn btn-secondary" href={workReturnHref}>{workReturnLabel}</a>
                : <Link className="btn btn-secondary" href={workReturnHref}>{workReturnLabel}</Link>
              )}
              {analysisData.reportAvailable && analysisData.selectedRevision?.status !== 'REVOKED' && (
                <Link
                  className="btn btn-secondary"
                  href={`/events/${eventId}/lab/${analysisId}/print${analysisData.selectedRevision ? `?revision=${analysisData.selectedRevision.id}` : ''}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {copy.print}
                </Link>
              )}
              <button
                ref={inspectorTrigger}
                type="button"
                aria-expanded={inspectorOpen}
                onClick={() => setInspectorOpen((open) => !open)}
                className={`btn ${inspectorOpen ? 'btn-secondary' : 'btn-ghost'}`}
                style={{ fontSize: '12px' }}
              >
                <Layers size={13} style={{ marginRight: '4px' }} />
                {inspectorOpen ? copy.hideDetails : copy.showDetails}
              </button>

              {canCorrect && (
                <button ref={correctionTrigger} type="button" aria-expanded={showCorrection} aria-controls={showCorrection?'lab-correction-form':undefined} onClick={()=>{setShowCorrection(true);correctionField.current?.focus();}} disabled={updating} className="btn btn-secondary">
                  {copy.actionsUi.reopen}
                </button>
              )}
            </div>
          }
        />

        <div style={{ padding: '10px 20px 0' }}>
          <AnalysisReceiptBar
            eventId={eventId}
            basePath={`/events/${eventId}/lab/${analysisId}`}
            receiptState={analysisData.receiptState}
            currentRevision={analysisData.currentRevision}
            selectedRevision={analysisData.selectedRevision}
            revisions={analysisData.revisions}
            canAcknowledgeReceipt={analysisData.canAcknowledgeReceipt}
            canRevokeApproval={analysisData.canRevokeApproval}
            requesterUnavailable={analysisData.requesterUnavailable}
            sourceCases={analysisData.sourceCases}
            readOnly={Boolean(viewAs)}
            onAcknowledge={(expectedRevisionId) =>
              apiClient.acknowledgeLabReceipt(eventId, analysisId, expectedRevisionId)
            }
            onRevokeApproval={(reason) =>
              apiClient.revokeLabApproval(eventId, analysisId, reason)
            }
            onReloadCurrent={() => void fetchAnalysisDetails(false)}
          />
        </div>

        {canCorrect&&showCorrection&&<form id="lab-correction-form" aria-labelledby="lab-correction-title" aria-busy={updating} onSubmit={event=>{event.preventDefault();void handleCorrection();}} style={{padding:16,display:'grid',gap:8,borderBottom:'1px solid var(--color-border-subtle)'}}>
          <h2 id="lab-correction-title" style={{fontSize:14,margin:0}}>{copy.actionsUi.reopenTitle}</h2>
          <p id="lab-correction-help" style={{margin:0,fontSize:13}}>{copy.actionsUi.reopenHelp}</p>
          <label htmlFor="lab-correction-reason">{copy.actionsUi.reopenReason}</label>
          <textarea ref={correctionField} id="lab-correction-reason" className="input-field" rows={3} required minLength={3} disabled={updating} aria-invalid={!!correctionError} aria-describedby={'lab-correction-help'+(correctionError?' lab-correction-error':'')} value={correctionReason} onChange={event=>{setCorrectionReason(event.target.value);setCorrectionError('');}}/>
          {correctionError&&<p id="lab-correction-error" role="alert" style={{margin:0,overflowWrap:'anywhere'}}>{correctionError}</p>}
          <div style={{display:'flex',flexWrap:'wrap',gap:8}}>
            <button type="button" className="btn btn-secondary" disabled={updating} onClick={closeCorrection}>{copy.actionsUi.cancel}</button>
            <button type="submit" className="btn btn-primary" disabled={updating}>{updating?copy.actionsUi.saving:copy.actionsUi.reopenConfirm}</button>
          </div>
        </form>}
        {currentStageIndex >= 0 && (
          <section className={styles.lifecycle} aria-label={copy.lifecycle}>
            <ol className={styles.stages}>
              {STAGES.map(({ status, label }, index) => (
                <li key={status} className={styles.stage} aria-current={index === currentStageIndex ? 'step' : undefined}>
                  {index < currentStageIndex && <Check size={12} aria-hidden="true" />}
                  {t(label)}
                </li>
              ))}
            </ol>
            {!viewAs && <div className={styles.actions}>
              {analysisData.status === 'REQUESTED' && actions?.accept && <>
                <button type="button" className="btn btn-primary" disabled={updating} onClick={() => handleStatusTransition('ACCEPTED')}>
                  <CheckCircle2 size={13} aria-hidden="true" /> {copy.accept}
                </button>
                <button type="button" className="btn btn-secondary" disabled={updating} onClick={() => setShowReject((open) => !open)}>
                  {copy.reject}
                </button>
              </>}
              {analysisData.status === 'ACCEPTED' && actions?.work && (
                <button type="button" className="btn btn-primary" disabled={updating} onClick={() => handleStatusTransition('IN_PROGRESS')}>
                  <Play size={13} aria-hidden="true" /> {copy.start}
                </button>
              )}
              {analysisData.status === 'IN_PROGRESS' && actions?.complete && (
                <button type="button" className="btn btn-primary" disabled={updating} onClick={() => handleStatusTransition('COMPLETED')}>
                  <FileCheck size={13} aria-hidden="true" /> {copy.complete}
                </button>
              )}
              {analysisData.status === 'COMPLETED' && actions?.approve && (
                <>
                  <button type="button" className="btn btn-primary" disabled={updating} onClick={() => handleStatusTransition('APPROVED')}>
                    <Award size={13} aria-hidden="true" /> {copy.approve}
                  </button>
                  <button type="button" className="btn btn-secondary" disabled={updating} onClick={() => handleStatusTransition('IN_PROGRESS')}>
                    {copy.report.returnForRevision}
                  </button>
                </>
              )}
              {['REQUESTED', 'ACCEPTED', 'IN_PROGRESS'].includes(analysisData.status) && actions?.work && (
                confirmCancel ? (
                  <>
                    <button type="button" className="btn btn-danger" disabled={updating} onClick={() => handleStatusTransition('CANCELLED')}>
                      {copy.report.confirmCancel}
                    </button>
                    <button type="button" className="btn btn-secondary" disabled={updating} onClick={() => setConfirmCancel(false)}>
                      {copy.report.keepRequest}
                    </button>
                  </>
                ) : (
                  <button type="button" className="btn btn-secondary" disabled={updating} onClick={() => setConfirmCancel(true)}>
                    {copy.report.cancelRequest}
                  </button>
                )
              )}
            </div>}
          </section>
        )}
        {showReject&&analysisData.status==='REQUESTED'&&!viewAs&&actions?.accept&&<section style={{padding:16,borderBottom:'1px solid var(--border-default)',display:'grid',gap:8}}>
          <label htmlFor="lab-rejection-reason">{copy.actionsUi.rejectReason}</label>
          <textarea id="lab-rejection-reason" className="input-field" rows={3} maxLength={2000} value={rejectionReason} onChange={event=>setRejectionReason(event.target.value)} />
          <div style={{display:'flex',gap:8}}><button type="button" className="btn btn-secondary" disabled={updating} onClick={()=>setShowReject(false)}>{copy.actionsUi.cancel}</button><button type="button" className="btn btn-primary" disabled={updating||!rejectionReason.trim()} onClick={()=>void handleStatusTransition('REJECTED')}>{copy.actionsUi.rejectConfirm}</button></div>
        </section>}
        {analysisData.status==='REJECTED'&&<section style={{padding:16,borderBottom:'1px solid var(--border-default)'}}>
          <strong>{copy.actionsUi.rejectReason}</strong>
          <p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{analysisData.rejectionReason||copy.actionsUi.rejectHistoryEmpty}</p>
        </section>}

        <ActionFeedback message={actionMessage} busy={updating} onDismiss={()=>setActionMessage(null)}/>

        {canReassign && (
          <form aria-labelledby="lab-assignment-title" aria-busy={updating} onSubmit={e=>{e.preventDefault();void (selectedWorkerId?handleReassign():handleDistribute());}} style={{padding:16,display:'grid',gap:10,borderBottom:'1px solid var(--color-border-subtle)'}}>
            <h2 id="lab-assignment-title" style={{fontSize:14,margin:0}}>{copy.actionsUi.assignTitle}</h2>
            <p style={{margin:0,fontSize:13}}>{copy.actionsUi.assignHelp}</p>
            <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,220px),1fr))',gap:10}}>
              <label style={{display:'grid',gap:4}}><span id="lab-assignment-unit-label">{copy.actionsUi.destLab}</span>
                <select aria-labelledby="lab-assignment-unit-label" className="input-field" required disabled={updating} value={selectedUnitId} onChange={e=>{setSelectedWorkerId('');setEligibleWorkers([]);setWorkersLoading(!!e.target.value);setSelectedUnitId(e.target.value);}}>
                  <option value="">{copy.actionsUi.selectLab}</option>
                  {labUnits.map(unit=><option key={unit.id} value={unit.id}>{unit.name}</option>)}
                </select>
              </label>
              <label style={{display:'grid',gap:4}}><span id="lab-assignment-worker-label">{copy.actionsUi.worker}</span>
                <select aria-labelledby="lab-assignment-worker-label" className="input-field" value={selectedWorkerId} onChange={e=>setSelectedWorkerId(e.target.value)} disabled={updating||!selectedUnitId||workersLoading||!!workersError}>
                  <option value="">{copy.actionsUi.unassignedQueue}</option>
                  {eligibleWorkers.map(worker=><option key={worker.id} value={worker.id}>{worker.displayName}</option>)}
                </select>
              </label>
              <label style={{display:'grid',gap:4}}><span id="lab-assignment-reason-label">{copy.actionsUi.reasonRequired}</span>
                <input aria-labelledby="lab-assignment-reason-label" className="input-field" required minLength={3} disabled={updating} value={reassignReason} onChange={e=>setReassignReason(e.target.value)}/>
              </label>
            </div>
            {workersLoading&&<p role="status">{copy.actionsUi.workersLoading}</p>}
            {workersError&&<div><p role="alert">{workersError}</p><button type="button" className="btn btn-secondary" onClick={()=>setWorkersRetry(n=>n+1)}>{copy.actionsUi.retry}</button></div>}
            <div><button type="submit" disabled={updating||workersLoading||!!workersError||!selectedUnitId||reassignReason.trim().length<3} className="btn btn-secondary">{updating?copy.actionsUi.saving:selectedWorkerId?copy.actionsUi.assignWorker:copy.actionsUi.placeInQueue}</button></div>
          </form>
        )}

        {/* Local Navigation Tabs */}
        <RecordTabs
          tabs={[
            { id: 'workflow', label: copy.tabs.workflow, icon: <FlaskConical size={14} /> },
            { id: 'evidence', label: copy.tabs.evidence, count: evidenceItems.length, icon: <FolderOpen size={14} /> },
            { id: 'timeline', label: copy.tabs.timeline, count: timelineItems.length, icon: <Clock size={14} /> },
          ]}
          activeTab={activeTab}
          onChange={(tab) => setActiveTab(tab as any)}
        />

        {/* Main Body */}
        <div style={{ flex: 1, display: 'flex', position: 'relative', overflow: 'hidden' }}>
          <div style={{ flex: 1, overflowY: 'auto', padding: '20px 24px' }}>
            {/* WORKFLOW TAB */}
            {activeTab === 'workflow' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                {/* Objective Card */}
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
                    {copy.report.objective}
                  </div>
                  <div style={{ fontSize: '13px', color: 'var(--color-text-main)', lineHeight: '1.6' }}>
                    {analysisData.purpose || copy.report.noPurpose}
                  </div>
                </div>

                {analysisData.reportAvailable && (
                  <div className={styles.approvedBanner} role="status">
                    <div className={styles.approvedBannerMeta}>
                      <strong>{copy.report.approvedTitle}</strong>
                      <span>
                        {analysisData.approvedAt ? `${copy.report.approvedAt}: ${formatTime(analysisData.approvedAt)}` : ''}
                        {analysisData.analystName ? ` · ${analysisData.analystName}` : ''}
                        {analysisData.unitName ? ` · ${analysisData.unitName}` : ''}
                      </span>
                    </div>
                    <Link
                      className="btn btn-secondary btn-sm"
                      href={'/events/' + eventId + '/lab/' + analysisId + '/print'}
                      target={viewAs ? undefined : '_blank'}
                      rel={viewAs ? undefined : 'noopener noreferrer'}
                    >
                      {copy.print}
                    </Link>
                  </div>
                )}

                {/* Method & Findings Editor / Read-only Approved Report */}
                <div
                  style={{
                    background: 'var(--color-bg-surface)',
                    border: '1px solid var(--color-border-subtle)',
                    borderRadius: 'var(--radius-md)',
                    padding: '18px 20px',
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
                    <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--color-text-main)' }}>
                      {copy.report.results}
                    </span>
                    {canEdit && (
                      <button
                        onClick={handleSaveDraft}
                        disabled={updating}
                        className="btn btn-secondary"
                        style={{ fontSize: '11px' }}
                      >
                        {copy.report.save}
                      </button>
                    )}
                  </div>

                  {!canEdit && !analysisData.reportAvailable && !actions?.complete && !actions?.approve ? (
                    <div className={styles.pendingNotice} role="status">
                      {copy.report.awaitingApprovalNotice}
                    </div>
                  ) : (
                    <>
                      <div style={{ marginBottom: '16px' }}>
                        <label htmlFor="lab-method" className={!canEdit ? styles.reportReadLabel : undefined} style={canEdit ? { display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' } : { display: 'block', marginBottom: '4px' }}>
                          {copy.report.method}
                        </label>
                        <textarea id="lab-method"
                          rows={canEdit ? 3 : Math.max(1, (analysisData.method || '').split('\n').length)}
                          placeholder={canEdit ? copy.report.methodHint : copy.report.noContentRecorded}
                          value={canEdit ? method : (analysisData.method ?? '')}
                          onChange={(e) => setMethod(e.target.value)}
                          readOnly={!canEdit}
                          className={canEdit ? 'input-field' : styles.reportReadonlyField}
                          style={canEdit ? { width: '100%', resize: 'vertical' } : undefined}
                        />
                      </div>

                      <div style={{ marginBottom: '16px' }}>
                        <label htmlFor="lab-findings" className={!canEdit ? styles.reportReadLabel : undefined} style={canEdit ? { display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' } : { display: 'block', marginBottom: '4px' }}>
                          {copy.report.findings}
                        </label>
                        <textarea id="lab-findings"
                          rows={canEdit ? 5 : Math.max(1, (analysisData.findings || '').split('\n').length)}
                          placeholder={canEdit ? copy.report.findingsHint : copy.report.noContentRecorded}
                          value={canEdit ? findings : (analysisData.findings ?? '')}
                          onChange={(e) => setFindings(e.target.value)}
                          readOnly={!canEdit}
                          className={canEdit ? 'input-field' : styles.reportReadonlyField}
                          style={canEdit ? { width: '100%', resize: 'vertical' } : undefined}
                        />
                      </div>

                      <div>
                        <label htmlFor="lab-conclusion" className={!canEdit ? styles.reportReadLabel : undefined} style={canEdit ? { display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' } : { display: 'block', marginBottom: '4px' }}>
                          {copy.report.conclusion}
                        </label>
                        <textarea id="lab-conclusion"
                          rows={canEdit ? 3 : Math.max(1, (analysisData.conclusion || '').split('\n').length)}
                          placeholder={canEdit ? copy.report.conclusionHint : copy.report.noContentRecorded}
                          value={canEdit ? conclusion : (analysisData.conclusion ?? '')}
                          onChange={(e) => setConclusion(e.target.value)}
                          readOnly={!canEdit}
                          className={canEdit ? 'input-field' : styles.reportReadonlyField}
                          style={canEdit ? { width: '100%', resize: 'vertical' } : undefined}
                        />
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* EVIDENCE TAB */}
            {activeTab === 'evidence' && (
              <div>
                <div style={{ marginBottom: '14px', fontSize: '13px', color: 'var(--color-text-dim)' }}>
                  {copy.sample.intro}
                </div>
                {receiptError&&<p role="alert">{receiptError}</p>}
                {evidenceItems.length?evidenceItems.map(item=><section key={item.id} style={{padding:12,border:'1px solid var(--border-default)',marginBottom:8,display:'grid',gap:8}}>
                  {item.canOpen===false?<div><strong>{item.evidenceNumber}</strong> · {item.title}<p style={{margin:'4px 0 0',fontSize:12}}>{copy.sample.identification}</p></div>:
                    <Link className="btn btn-secondary" href={`/events/${eventId}/evidence/${item.id}`}><FolderOpen size={15}/><strong>{item.evidenceNumber}</strong> {item.title} <ArrowRight size={12}/></Link>}
                  {item.receipt?<div role="status"><strong>{copy.sample.confirmed}</strong><p style={{fontSize:13}}><time dateTime={item.receipt.receivedAt}>{formatTime(item.receipt.receivedAt)}</time> · {item.receipt.condition}</p>
                    {item.receipt.checklist&&<details><summary>{t('lab.intake.history')}</summary><p>{'templateTitle' in item.receipt.checklist && item.receipt.checklist.templateTitle ? `${item.receipt.checklist.templateTitle} · ` : ''}{item.receipt.checklist.version}</p><ul>{item.receipt.checklist.answers.map(answer=><li key={answer.id}>{answer[locale] ?? answer.en} · {answer.state==='DONE'?t('lab.intake.done'):answer.state==='NOT_DONE'?t('lab.intake.notDone'):t('lab.intake.na')}{answer.note?' — '+answer.note:''}</li>)}</ul></details>}
                  </div>:
                    item.status==='IN_TRANSIT'&&<p>{copy.sample.pending}</p>}
                  {!viewAs&&!previewInvalid&&item.pendingReceiptTransferId&&<div style={{display:'grid',gap:6}}>
                    {intakeRestored && (receiptNotes[item.pendingReceiptTransferId] || receiptChecks[item.pendingReceiptTransferId]) && <p role="status" style={{fontSize:12,margin:0}}>{copy.actionsUi.draftRestored}</p>}
                    <label htmlFor={'sample-condition-'+item.id}>{copy.sample.condition}</label>
                    <textarea id={'sample-condition-'+item.id} className="input-field" rows={2} maxLength={2000} disabled={updating} value={receiptNotes[item.pendingReceiptTransferId]??''} onChange={event=>{const dispatchId=item.pendingReceiptTransferId;if(dispatchId)setReceiptNotes(old=>({...old,[dispatchId]:event.target.value}));}}/>
                    <fieldset disabled={updating} style={{display:'grid',gap:12,minWidth:0,padding:12,border:'1px solid var(--border-default)'}}>
                      <legend>
                        {activeIntakeChecklist?.source === 'TEMPLATE'
                          ? `${activeIntakeChecklist.title} · ${activeIntakeChecklist.versionCode}`
                          : t('lab.intake.title')} · {activeIntakeSteps.filter(step => {
                        const answer = receiptChecks[item.pendingReceiptTransferId!]?.[step.id];
                        return answer && (answer.state === 'DONE' || answer.note?.trim());
                      }).length}/{activeIntakeSteps.length}
                      </legend>
                      <p style={{fontSize:13,margin:0}}>{t('lab.intake.help')}</p>
                      {activeIntakeSteps.map(step=>{
                        const dispatchId=item.pendingReceiptTransferId!;
                        const answer=receiptChecks[dispatchId]?.[step.id];
                        const fieldId='intake-'+dispatchId+'-'+step.id;
                        return <div key={step.id} style={{display:'grid',gap:6}}>
                          <label htmlFor={fieldId}>{step[locale] ?? step.en}</label>
                          <select id={fieldId} className="input-field" value={answer?.state??''} onChange={event=>updateIntakeAnswer(dispatchId,step.id,{state:event.target.value as LabIntakeAnswer['state']})}>
                            <option value="" disabled>{t('lab.intake.select')}</option>
                            <option value="DONE">{t('lab.intake.done')}</option><option value="NOT_DONE">{t('lab.intake.notDone')}</option><option value="NOT_APPLICABLE">{t('lab.intake.na')}</option>
                          </select>
                          {answer&&answer.state!=='DONE'&&<><label htmlFor={fieldId+'-note'}>{t('lab.intake.reason')}</label><textarea id={fieldId+'-note'} className="input-field" rows={2} maxLength={1000} value={answer.note??''} onChange={event=>updateIntakeAnswer(dispatchId,step.id,{note:event.target.value})}/></>}
                        </div>;
                      })}
                    </fieldset>
                    <button className="btn btn-primary" type="button" disabled={updating||!receiptNotes[item.pendingReceiptTransferId]?.trim()||!intakeSubmission(item.pendingReceiptTransferId).success} onClick={()=>void confirmReceipt(item)}>{copy.sample.confirm}</button>
                  </div>}
                </section>):<EmptyState title={copy.sample.empty}/>}

              </div>
            )}

            {/* TIMELINE TAB */}
            {activeTab === 'timeline' && (
              <div>
                <div style={{ marginBottom: '14px', fontSize: '13px', color: 'var(--color-text-dim)' }}>
                  {copy.loading.timelineIntro}{' '}
                  <strong style={{ color: 'var(--color-text-main)' }}>{analysisData.analysisNumber}</strong>.
                </div>
                {timelineLoading ? (
                  <LoadingState message={copy.loading.timelineLoading} />
                ) : (
                  <TimelineView items={timelineItems} />
                )}
              </div>
            )}
          </div>

          {/* Contextual Right Inspector */}
          <RecordInspector
            title={copy.details}
            isOpen={inspectorOpen}
            onClose={() => {
              setInspectorOpen(false);
              inspectorTrigger.current?.focus();
            }}
            rows={[
              { label: copy.record.identifier, value: analysisData.analysisNumber, copyable: true },
              { label: copy.record.requester, value: analysisData.requesterName || '—' },
              { label: copy.record.status, value: <StatusBadge status={analysisData.status} /> },
              { label: copy.record.origin, value: analysisData.requestingUnitName || '—' },
              { label: copy.record.laboratory, value: analysisData.unitName || '—' },
              { label: copy.record.analyst, value: analysisData.analystName || '—' },
              { label: copy.record.evidence, value: evidenceItems.map(item => item.evidenceNumber).join(', ') || '—' },
              { label: copy.record.created, value: formatTime(analysisData.createdAt) },
              { label: copy.record.updated, value: formatTime(analysisData.updatedAt || analysisData.createdAt) },
            ]}
          />
        </div>
      </div>
    </AppShell>
  );
}
