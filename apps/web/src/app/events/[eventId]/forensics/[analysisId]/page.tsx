'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { myWorkDetailReturnHref, myWorkReturnLabel } from '@/lib/my-work-location';
import { resolveParticipantLocale } from '../../my-work/my-work-copy';
import { relationshipRecordHref } from '@/lib/relationship-routing';
import { AppShell } from '@/components/layout/AppShell';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { buildForensicReportPatch, blocksForensicChildMutation } from './forensic-draft';
import { RecordHeader } from '@/components/common/RecordHeader';
import { AnalysisReceiptBar } from '@/components/analysis/AnalysisReceiptBar';
import {ActionFeedback,type ActionMessage} from '@/components/common/ActionFeedback';
import { RecordTabs, TabItem } from '@/components/common/RecordTabs';
import { RecordInspector } from '@/components/common/RecordInspector';
import { RecordIdentifier, StatusBadge, PriorityBadge } from '@/components/common/Badges';
import { TimelineView } from '@/components/common/TimelineView';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import {
  Cpu,
  CheckCircle2,
  Clock,
  Layers,
  ArrowRight,
  HardDrive,
  Hash,
  FileText,
  AlertTriangle,
  Play,
  Check,
  Award,
  Plus,
  X,
  Share2,
  Shield,
  Download,
} from 'lucide-react';
import {
  BuiltinForensicIntakeChecklistSubmissionSchema,
  TeamChecklistSubmissionSchema,
  type ChecklistAnswerState,
  type ForensicAnalysisDetailDto,
  type ForensicFindingDto,
  type ForensicAcquisitionDto,
  type ResolvedTeamChecklist,
  type TechnicalIndicatorDto,
  type ForensicFindingType,
  type VerificationState,
} from '@cyris/contracts';

export default function ForensicAnalysisDetailPage() {
  const {eventId,analysisId}=useParams<{eventId:string;analysisId:string}>();
  const {currentUser,viewAs,loading}=useAuth();
  if(loading)return <AppShell><LoadingState/></AppShell>;
  return <ForensicWorkspace key={JSON.stringify([eventId,analysisId,currentUser?.user.id,viewAs?.id,currentUser?.memberships.find(m=>m.eventId===eventId)?.permissions])} eventId={eventId} analysisId={analysisId}/>;
}
function ForensicWorkspace({eventId,analysisId}:{eventId:string;analysisId:string}){
  const router=useRouter();
  const {viewAs,hasPermission}=useAuth();
  const { formatTime, locale, t } = usePreferences();
  const detailSearchParams = useSearchParams();
  const revisionId = detailSearchParams.get('revision') || undefined;
  const workReturnHref = myWorkDetailReturnHref(eventId, detailSearchParams);
  const workReturnLabel = myWorkReturnLabel[resolveParticipantLocale(locale)];
  const cs=locale==='cs';
  const tr=(cz:string,en:string,de=en,pl=en)=>cs?cz:locale==='de'?de:locale==='pl'?pl:en;

  const [activeTab, setActiveTab] = useState<'overview' | 'evidence' | 'findings' | 'indicators' | 'acquisitions' | 'documents' | 'timeline' | 'relations'>('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [analysis, setAnalysis] = useState<ForensicAnalysisDetailDto | null>(null);
  const [timelineItems, setTimelineItems] = useState<any[]>([]);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [relationships, setRelationships] = useState<any[]>([]);

  // Workflow Editor State
  const [methodology, setMethodology] = useState('');
  const [findingsText, setFindingsText] = useState('');
  const [conclusion, setConclusion] = useState('');
  const conclusionInput = useRef<HTMLTextAreaElement>(null);
  const focusConclusion = useRef(false);
  useEffect(() => {
    if (activeTab === 'overview' && focusConclusion.current && conclusionInput.current) {
      focusConclusion.current = false;
      conclusionInput.current.focus();
    }
  }, [activeTab]);
  const [savingOverview, setSavingOverview] = useState(false);
  const [actionMessage,setActionMessage]=useState<ActionMessage|null>(null);
  const fail=(message:string)=>setActionMessage({kind:'error',message});
  const [actionLoading, setActionLoading] = useState(false);
  const [handoffOpen,setHandoffOpen]=useState(false);
  const [handoffLoading,setHandoffLoading]=useState(false);
  const [handoffSaving,setHandoffSaving]=useState(false);
  const [handoffError,setHandoffError]=useState<string|null>(null);
  const [handoffCandidates,setHandoffCandidates]=useState<Array<{id:string;displayName:string}>>([]);
  const [handoffTarget,setHandoffTarget]=useState('');
  const [handoffReason,setHandoffReason]=useState('');

  const [activeIntakeChecklist, setActiveIntakeChecklist] = useState<ResolvedTeamChecklist | null>(null);
  const [intakeAnswers, setIntakeAnswers] = useState<Record<string, { state: ChecklistAnswerState; note: string }>>({});
  const [intakeLoading, setIntakeLoading] = useState(false);

  // Modal: Add Finding
  const [showFindingModal, setShowFindingModal] = useState(false);
  const [findingForm, setFindingForm] = useState<{
    findingType: string;
    title: string;
    description: string;
    confidence: 'CONFIRMED' | 'PROBABLE' | 'SUSPECTED' | 'UNVERIFIED';
  }>({
    findingType: 'ARTIFACT',
    title: '',
    description: '',
    confidence: 'CONFIRMED',
  });
  const [findingSubmitting, setFindingSubmitting] = useState(false);
  const [findingError, setFindingError] = useState<string | null>(null);

  // Modal: Add Acquisition
  const [showAcquisitionModal, setShowAcquisitionModal] = useState(false);
  const [acquisitionForm, setAcquisitionForm] = useState<{
    acquisitionType: 'PHYSICAL' | 'LOGICAL' | 'TARGETED' | 'MEMORY_DUMP' | 'TRIAGE';
    source: string;
    toolName: string;
    toolVersion: string;
    hashAlgorithm: string;
    sourceHash: string;
    imageHash: string;
    storageReference: string;
    notes: string;
  }>({
    acquisitionType: 'PHYSICAL',
    source: '',
    toolName: '',
    toolVersion: '',
    hashAlgorithm: 'SHA256',
    sourceHash: '',
    imageHash: '',
    storageReference: '',
    notes: '',
  });
  const [acqSubmitting, setAcqSubmitting] = useState(false);
  const [acqError, setAcqError] = useState<string | null>(null);
  useDialogAccessibility(showFindingModal || showAcquisitionModal, () => { if (!findingSubmitting && !acqSubmitting) { setShowFindingModal(false); setShowAcquisitionModal(false); setFindingError(null); setAcqError(null); } });

  // Permissions
  const canLink = !viewAs && hasPermission('registry.relationship.manage', eventId);
  const canAccept=!viewAs&&!!analysis?.actions?.accept;
  const canWorkStatus=!viewAs&&!!analysis?.actions?.work;
  const canWork=!viewAs&&!!analysis?.actions?.work&&['ACCEPTED','IN_PROGRESS'].includes(analysis?.status??'');
  const canComplete=!viewAs&&!!analysis?.actions?.complete;
  const canApprove=!viewAs&&!!analysis?.actions?.approve;
  const canReassign=!viewAs&&!!analysis?.actions?.reassign;
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [rejectNote, setRejectNote] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);
  const reportDirty=!!analysis&&canWork&&(methodology!==(analysis.methodology??'')||findingsText!==(analysis.findings??'')||conclusion!==(analysis.conclusion??''));
  useUnsavedChangesGuard(reportDirty);
  const handoffBlocked=reportDirty||savingOverview||actionLoading||findingSubmitting||acqSubmitting;
  const mutationBusy=savingOverview||actionLoading||handoffSaving||findingSubmitting||acqSubmitting;
  const childMutationBlocked=blocksForensicChildMutation(canWork,reportDirty,mutationBusy);
  const openReportDraft=()=>setActiveTab('overview');

  async function openHandoff(){
    if(!canReassign||handoffBlocked||handoffLoading)return;
    setHandoffOpen(true);setHandoffLoading(true);setHandoffError(null);setHandoffCandidates([]);setHandoffTarget('');setHandoffReason('');
    try{
      const res=await apiClient.listForensicReassignmentCandidates(eventId,analysisId);
      if(!res.ok||!res.data)throw new Error(res.error||tr('Nelze načíst analytiky.','Unable to load examiners.'));
      setHandoffCandidates(res.data);
    }catch(err){setHandoffError(err instanceof Error?err.message:tr('Chyba připojení.','Connection error.'));}
    finally{setHandoffLoading(false);}
  }

  async function submitHandoff(e:React.FormEvent){
    e.preventDefault();
    if(!analysis||!canReassign||handoffBlocked||handoffSaving||!handoffCandidates.some(c=>c.id===handoffTarget)||!handoffReason.trim())return;
    setHandoffSaving(true);setHandoffError(null);
    try{
      const res=await apiClient.reassignForensicAnalysis(eventId,analysisId,{assignedToUserId:handoffTarget,expectedUpdatedAt:analysis.updatedAt,reason:handoffReason.trim()});
      if(!res.ok||!res.data)throw new Error(res.error||tr('Předání se nezdařilo.','Handover failed.'));
      setAnalysis(res.data);setMethodology(res.data.methodology??'');setFindingsText(res.data.findings??'');setConclusion(res.data.conclusion??'');setHandoffOpen(false);
    }catch(err){setHandoffError(err instanceof Error?err.message:tr('Chyba připojení.','Connection error.'));}
    finally{setHandoffSaving(false);}
  }

  const fetchReqSeq = useRef(0);
  const fetchAnalysisDetails = async () => {
    const seq = ++fetchReqSeq.current;
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getForensicAnalysis(eventId, analysisId, revisionId);
      if (seq !== fetchReqSeq.current) return;
      if (res.ok && res.data) {
        setAnalysis(res.data);
        setMethodology(res.data.methodology || '');
        setFindingsText(res.data.findings || '');
        setConclusion(res.data.conclusion || '');
      } else {
        setError(res.error || 'Failed to load forensic analysis');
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
      console.error('Failed to load forensics timeline', err);
    } finally {
      setTimelineLoading(false);
    }
  };

  const fetchRelationships = async () => {
    try {
      const res = await apiClient.getRelationships(analysisId);
      if (res.ok && res.data) {
        setRelationships(Array.isArray(res.data) ? res.data : []);
      }
    } catch (err) {
      console.error('Failed to load relationships', err);
    }
  };

  useEffect(() => {
    if (eventId && analysisId) {
      fetchAnalysisDetails();
    }
  }, [eventId, analysisId, revisionId]);

  useEffect(() => {
    if (
      !analysis ||
      analysis.intakeChecklistSnapshot ||
      !['REQUESTED', 'ACCEPTED'].includes(analysis.status) ||
      (!canAccept && !canWork)
    ) {
      setActiveIntakeChecklist(null);
      return;
    }
    const controller = new AbortController();
    setIntakeLoading(true);
    void apiClient
      .getActiveTeamChecklist(
        eventId,
        {
          kind: 'FORENSIC_INTAKE',
          evidenceType: 'DIGITAL',
          ...(analysis.assignedUnitId ? { unitId: analysis.assignedUnitId } : {}),
        },
        controller.signal
      )
      .then((res) => {
        if (!controller.signal.aborted && res.ok && res.data) {
          setActiveIntakeChecklist(res.data);
          setIntakeAnswers({});
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setActiveIntakeChecklist(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setIntakeLoading(false);
      });
    return () => controller.abort();
  }, [eventId, analysis?.id, analysis?.status, analysis?.assignedUnitId, Boolean(analysis?.intakeChecklistSnapshot), canAccept, canWork]);

  useEffect(() => {
    if (analysisId && activeTab === 'timeline') {
      fetchTimeline();
    } else if (analysisId && activeTab === 'relations') {
      fetchRelationships();
    }
  }, [analysisId, activeTab]);

  const buildIntakePayload = () => {
    if (!activeIntakeChecklist || analysis?.intakeChecklistSnapshot) return { payload: undefined };
    const touched = Object.keys(intakeAnswers).length > 0;
    if (!touched) return { payload: undefined };
    const steps = activeIntakeChecklist.items;
    if (
      steps.some(
        (step) =>
          !intakeAnswers[step.id]?.state ||
          (intakeAnswers[step.id]!.state !== 'DONE' && !intakeAnswers[step.id]!.note.trim())
      )
    ) {
      return {
        error: tr(
          'Dokončete všechny kroky kontrolního seznamu a doplňte důvod u nesplněných položek.',
          'Complete all intake checklist steps and provide notes for incomplete items.',
          'Schließen Sie alle Punkte der Aufnahmeliste ab und begründen Sie Abweichungen.',
          'Uzupełnij wszystkie punkty listy kontrolnej i podaj uzasadnienie dla wyjątków.'
        ),
      };
    }
    const answers = steps.map((step) => ({
      id: step.id,
      state: intakeAnswers[step.id]!.state,
      ...(intakeAnswers[step.id]?.note.trim() ? { note: intakeAnswers[step.id]!.note.trim() } : {}),
    }));
    const parsed =
      activeIntakeChecklist.source === 'TEMPLATE' && activeIntakeChecklist.templateId
        ? TeamChecklistSubmissionSchema.safeParse({
            version: activeIntakeChecklist.versionCode,
            templateId: activeIntakeChecklist.templateId,
            answers,
          })
        : BuiltinForensicIntakeChecklistSubmissionSchema.safeParse({
            version: 'forensic-intake-v1',
            answers,
          });
    if (!parsed.success) {
      return {
        error: tr(
          'Vyplněný kontrolní seznam není platný.',
          'Intake checklist submission is invalid.',
          'Die Eingaben zur Checkliste sind ungültig.',
          'Wypełniona lista kontrolna jest nieprawidłowa.'
        ),
      };
    }
    return { payload: parsed.data };
  };

  const handleUpdateStatus = async (status: string, requireChecklist = false, extraNotes?: string) => {
    if(mutationBusy)return;
    if(status==='COMPLETED'&&!conclusion.trim()){
      if (activeTab === 'overview') conclusionInput.current?.focus();
      else { focusConclusion.current = true; setActiveTab('overview'); }
      fail(tr('Před dokončením vyplňte závěr protokolu.','Enter the report conclusion before completing.','Geben Sie vor dem Abschluss die Schlussfolgerung ein.','Przed zakończeniem wpisz wnioski do protokołu.'));
      return;
    }
    const intakeCheck = buildIntakePayload();
    if (intakeCheck.error) {
      if (activeTab !== 'overview') setActiveTab('overview');
      fail(intakeCheck.error);
      return;
    }
    if (requireChecklist && !intakeCheck.payload) {
      fail(
        tr(
          'Vyberte stav všech kroků kontrolního seznamu před odesláním.',
          'Select a status for all intake checklist items before submitting.',
          'Bitte bewerten Sie alle Checklistenschritte vor dem Absenden.',
          'Wypełnij wszystkie kroki listy kontrolnej przed wysłaniem.'
        )
      );
      return;
    }
    setActionMessage(null);setActionLoading(true);
    try {
      const res = await apiClient.updateForensicStatus(eventId, analysisId, {
        status: status as any,
        ...(extraNotes?.trim() ? { notes: extraNotes.trim() } : {}),
        ...(status==='COMPLETED'&&canWork?{methodology,findings:findingsText,conclusion}:{}),
        ...(intakeCheck.payload && (status === 'ACCEPTED' || status === 'IN_PROGRESS')
          ? { intakeChecklist: intakeCheck.payload }
          : {}),
      });
      if (res.ok && res.data) {
        setAnalysis(res.data);
        setIntakeAnswers({});
        setShowRejectBox(false);
        setRejectNote('');
        setConfirmCancel(false);
        setActionMessage({kind:'success',message:tr('Stav analýzy byl změněn.','Analysis status updated.','Analysestatus aktualisiert.','Zaktualizowano stan analizy.')});
      } else {
        fail(res.error || tr('Změna stavu se nezdařila.','Transition failed.'));
      }
    } catch (err: any) {
      fail(err.message || tr('Akce se nezdařila.','Action failed.'));
    } finally {
      setActionLoading(false);
    }
  };

  const handleSaveOverview = async (e: React.FormEvent) => {
    e.preventDefault();
    if(!canWork||mutationBusy||!analysis||!reportDirty)return;
    const patch=buildForensicReportPatch(analysis,{methodology,findings:findingsText,conclusion});
    setActionMessage(null);setSavingOverview(true);
    try {
      const res = await apiClient.updateForensicAnalysis(eventId, analysisId, {
        ...patch,
      });
      if (res.ok && res.data) {
        setAnalysis(res.data);
        setMethodology(res.data.methodology??'');setFindingsText(res.data.findings??'');setConclusion(res.data.conclusion??'');
        setActionMessage({kind:'success',message:tr('Rozpracovaný protokol byl uložen.','Analysis notes saved successfully.','Der Berichtsentwurf wurde gespeichert.','Zapisano wersję roboczą raportu.')});
      } else {
        fail(res.error || tr('Protokol se nepodařilo uložit.','Failed to save notes.'));
      }
    } catch (err: any) {
      fail(err.message || tr('Chyba připojení.','Network error.'));
    } finally {
      setSavingOverview(false);
    }
  };

  const handleCreateFinding = async (e: React.FormEvent) => {
    e.preventDefault();
    if(childMutationBlocked)return;
    if (!findingForm.title.trim() || !findingForm.description.trim()) {
      setFindingError(tr('Název a popis zjištění jsou povinné.', 'Title and description are required.'));
      return;
    }
    setFindingSubmitting(true);
    setFindingError(null);
    try {
      const res = await apiClient.createForensicFinding(eventId, analysisId, {
        findingType: findingForm.findingType,
        title: findingForm.title.trim(),
        description: findingForm.description.trim(),
        confidence: findingForm.confidence,
      });
      if (res.ok) {
        setShowFindingModal(false);
        setFindingError(null);
        setFindingForm({
          findingType: 'ARTIFACT',
          title: '',
          description: '',
          confidence: 'CONFIRMED',
        });
        await fetchAnalysisDetails();
      } else {
        setFindingError(res.error || tr('Zjištění se nepodařilo uložit.', 'Failed to add finding.'));
      }
    } catch (err: any) {
      setFindingError(err.message || tr('Chyba připojení.', 'Network error.'));
    } finally {
      setFindingSubmitting(false);
    }
  };

  const handleCreateAcquisition = async (e: React.FormEvent) => {
    e.preventDefault();
    if(childMutationBlocked)return;
    setAcqSubmitting(true);
    setAcqError(null);
    try {
      const res = await apiClient.createForensicAcquisition(eventId, analysisId, {
        acquisitionType: acquisitionForm.acquisitionType,
        evidenceId: acquisitionForm.source.startsWith('evidence:')?acquisitionForm.source.slice(9):undefined,
        deviceId: acquisitionForm.source.startsWith('device:')?acquisitionForm.source.slice(7):undefined,
        toolName: acquisitionForm.toolName || undefined,
        toolVersion: acquisitionForm.toolVersion || undefined,
        hashAlgorithm: acquisitionForm.hashAlgorithm,
        sourceHash: acquisitionForm.sourceHash || undefined,
        imageHash: acquisitionForm.imageHash || undefined,
        storageReference: acquisitionForm.storageReference || undefined,
        notes: acquisitionForm.notes || undefined,
      });
      if (res.ok) {
        setShowAcquisitionModal(false);
        setAcqError(null);
        setAcquisitionForm(form=>({...form,source:''}));
        await fetchAnalysisDetails();
      } else {
        setAcqError(res.error || tr('Záznam akvizice se nepodařilo uložit.', 'Failed to add acquisition record.'));
      }
    } catch (err: any) {
      setAcqError(err.message || tr('Chyba připojení.', 'Network error.'));
    } finally {
      setAcqSubmitting(false);
    }
  };

  if (loading) {
    return (
      <AppShell
        breadcrumbs={[
          { label: 'Event', href: `/events/${eventId}/overview` },
          { label: 'Forensics', href: `/events/${eventId}/forensics` },
        ]}
      >
        <LoadingState message={tr('Načítám forenzní analýzu…','Loading forensic analysis details…','Forensische Analyse wird geladen…','Wczytywanie analizy kryminalistycznej…')} />
      </AppShell>
    );
  }

  if (error || !analysis) {
    return (
      <AppShell
        breadcrumbs={[
          { label: 'Event', href: `/events/${eventId}/overview` },
          { label: 'Forensics', href: `/events/${eventId}/forensics` },
        ]}
      >
        <ErrorState message={error || 'Analysis record not found'} onRetry={fetchAnalysisDetails} />
      </AppShell>
    );
  }

  const tabs: TabItem[] = [
    { id: 'overview', label: tr('Přehled','Overview','Übersicht','Przegląd'), icon: <Cpu size={14} /> },
    {
      id: 'evidence',
      label: tr('Důkazy a zařízení','Evidence & Devices','Beweismittel und Geräte','Dowody i urządzenia'),
      count: (analysis.evidenceLinks?.length || 0) + (analysis.deviceLinks?.length || 0),
      icon: <HardDrive size={14} />,
    },
    {
      id: 'findings',
      label: tr('Zjištění','Findings','Befunde','Ustalenia'),
      count: analysis.findingsList?.length || 0,
      icon: <CheckCircle2 size={14} />,
    },
    {
      id: 'acquisitions',
      label: tr('Forenzní kopie a kontrolní součty','Acquisitions / Hashes','Sicherungen und Prüfsummen','Kopie i sumy kontrolne'),
      count: analysis.acquisitions?.length || 0,
      icon: <Shield size={14} />,
    },
    { id: 'documents', label: tr('Dokumenty','Documents','Dokumente','Dokumenty'), icon: <FileText size={14} /> },
    { id: 'timeline', label: tr('Časová osa','Timeline','Zeitachse','Oś czasu'), icon: <Clock size={14} /> },
    { id: 'relations', label: tr('Vazby','Relations','Verknüpfungen','Powiązania'), count: relationships.length, icon: <Share2 size={14} /> },
  ];

  return (
    <AppShell
      breadcrumbs={[
        { label: 'Event', href: `/events/${eventId}/overview` },
        { label: 'Forensics', href: `/events/${eventId}/forensics` },
        { label: analysis.analysisNumber, href: `/events/${eventId}/forensics/${analysis.id}` },
      ]}
    >
      <div className="workspace-container">
        {/* Record Header */}
        <RecordHeader
          identifier={analysis.analysisNumber}
          title={analysis.purpose || `${analysis.analysisType.replace(/_/g, ' ')} Analysis`}
          status={analysis.status}
          priority={analysis.priority}
          owningUnit={analysis.unitName??'Digital Forensics'}
          lead={analysis.analystName??tr('Nepřiděleno','Unassigned','Nicht zugewiesen','Nieprzypisano')}
          leadLabel={tr('Analytik','Examiner','Analyst','Analityk')}
          dates={[
            { label: tr('Vyžádáno','Requested','Angefordert','Zlecono'), value: formatTime(analysis.requestedAt) },
            ...(analysis.startedAt
              ? [{ label: tr('Zahájeno','Started','Begonnen','Rozpoczęto'), value: formatTime(analysis.startedAt) }]
              : []),
            ...(analysis.completedAt
              ? [{ label: tr('Dokončeno','Completed','Abgeschlossen','Zakończono'), value: formatTime(analysis.completedAt) }]
              : []),
          ]}
          actions={
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {/* Use a document navigation for dirty drafts so the existing unload guard applies. */}
              {workReturnHref && (reportDirty
                ? <a className="btn btn-secondary" href={workReturnHref}>{workReturnLabel}</a>
                : <Link className="btn btn-secondary" href={workReturnHref}>{workReturnLabel}</Link>
              )}
              {analysis.reportAvailable && analysis.selectedRevision?.status !== 'REVOKED' && (
                <Link
                  className="btn btn-secondary"
                  href={`/events/${eventId}/forensics/${analysisId}/print${analysis.selectedRevision ? `?revision=${analysis.selectedRevision.id}` : ''}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {tr('Vytisknout forenzní zprávu','Print forensic report','Forensikbericht drucken','Drukuj raport kryminalistyczny')}
                </Link>
              )}
              {analysis.status === 'REQUESTED' && canAccept && (
                <>
                  <button
                    className="btn btn-primary"
                    onClick={() => handleUpdateStatus('ACCEPTED')}
                    disabled={mutationBusy}
                  >
                    <Check size={14} style={{ marginRight: '6px' }} />
                    {tr('Převzít žádanku','Accept Analysis Request','Analyseanfrage übernehmen','Przyjmij zlecenie analizy')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setShowRejectBox((v) => !v)}
                    disabled={mutationBusy}
                  >
                    {tr('Odmítnout','Reject','Ablehnen','Odrzuć')}
                  </button>
                </>
              )}
              {analysis.status === 'ACCEPTED' && canWork && (
                <button
                  className="btn btn-primary"
                  onClick={() => handleUpdateStatus('IN_PROGRESS')}
                  disabled={mutationBusy}
                >
                  <Play size={14} style={{ marginRight: '6px' }} />
                  {tr('Zahájit analýzu','Start Examination','Untersuchung beginnen','Rozpocznij analizę')}
                </button>
              )}
              {analysis.status === 'IN_PROGRESS' && canComplete && (
                <button
                  className="btn btn-primary"
                  onClick={() => handleUpdateStatus('COMPLETED')}
                  disabled={mutationBusy}
                >
                  <CheckCircle2 size={14} style={{ marginRight: '6px' }} />
                  {tr('Dokončit analýzu','Complete Analysis','Analyse abschließen','Zakończ analizę')}
                </button>
              )}
              {analysis.status === 'COMPLETED' && canApprove && (
                <>
                  <button
                    className="btn btn-primary"
                    onClick={() => handleUpdateStatus('APPROVED')}
                    disabled={mutationBusy}
                    style={{ background: 'var(--color-success)', borderColor: 'var(--color-success)' }}
                  >
                    <Award size={14} style={{ marginRight: '6px' }} />
                    {tr('Schválit protokol','Approve Forensic Report','Forensikbericht freigeben','Zatwierdź raport')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => handleUpdateStatus('IN_PROGRESS')}
                    disabled={mutationBusy}
                  >
                    {tr('Vrátit k přepracování','Return for revision','Zur Überarbeitung zurückgeben','Zwróć do poprawy')}
                  </button>
                </>
              )}
              {['REQUESTED', 'ACCEPTED', 'IN_PROGRESS'].includes(analysis.status) && canWorkStatus && (
                confirmCancel ? (
                  <>
                    <button
                      type="button"
                      className="btn btn-danger"
                      disabled={mutationBusy}
                      onClick={() => void handleUpdateStatus('CANCELLED')}
                    >
                      {tr('Potvrdit zrušení','Confirm cancellation','Abbruch bestätigen','Potwierdź anulowanie')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={mutationBusy}
                      onClick={() => setConfirmCancel(false)}
                    >
                      {tr('Ponechat','Keep','Behalten','Zachowaj')}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={mutationBusy}
                    onClick={() => setConfirmCancel(true)}
                  >
                    {tr('Zrušit žádanku','Cancel request','Anfrage abbrechen','Anuluj zlecenie')}
                  </button>
                )
              )}
            </div>
          }
        />

        <div style={{ margin: '10px 0' }}>
          <AnalysisReceiptBar
            eventId={eventId}
            basePath={`/events/${eventId}/forensics/${analysisId}`}
            receiptState={analysis.receiptState}
            currentRevision={analysis.currentRevision}
            selectedRevision={analysis.selectedRevision}
            revisions={analysis.revisions}
            canAcknowledgeReceipt={analysis.canAcknowledgeReceipt}
            canRevokeApproval={analysis.canRevokeApproval}
            requesterUnavailable={analysis.requesterUnavailable}
            sourceCases={analysis.sourceCases}
            readOnly={Boolean(viewAs)}
            onAcknowledge={(expectedRevisionId) =>
              apiClient.acknowledgeForensicReceipt(eventId, analysisId, expectedRevisionId)
            }
            onRevokeApproval={(reason) =>
              apiClient.revokeForensicApproval(eventId, analysisId, reason)
            }
            onReloadCurrent={() => void fetchAnalysisDetails()}
          />
        </div>

        {showRejectBox && analysis.status === 'REQUESTED' && canAccept && (
          <section className="card" style={{ padding: 14, marginBottom: 14, display: 'grid', gap: 8 }}>
            <label htmlFor="forensic-reject-reason" className="field-label">
              {tr('Důvod odmítnutí žádanky','Rejection reason (optional)','Ablehnungsgrund (optional)','Powód odrzucenia (opcjonalnie)')}
            </label>
            <textarea
              id="forensic-reject-reason"
              className="field-input"
              rows={2}
              maxLength={2000}
              value={rejectNote}
              onChange={(e) => setRejectNote(e.target.value)}
            />
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-danger" disabled={mutationBusy} onClick={() => void handleUpdateStatus('REJECTED', false, rejectNote)}>
                {tr('Potvrdit odmítnutí','Confirm rejection','Ablehnung bestätigen','Potwierdź odrzucenie')}
              </button>
              <button type="button" className="btn btn-secondary" disabled={mutationBusy} onClick={() => setShowRejectBox(false)}>
                {tr('Zrušit','Cancel','Abbrechen','Anuluj')}
              </button>
            </div>
          </section>
        )}

        <ActionFeedback message={actionMessage} busy={actionLoading||savingOverview} onDismiss={()=>setActionMessage(null)}/>
        {canReassign&&<section className="card" style={{padding:16,marginBottom:16}} aria-label={tr('Předání analýzy','Analysis handover')}>
          <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,flexWrap:'wrap'}}>
            <div><strong>{tr('Odpovědný analytik','Assigned examiner')}</strong><div style={{fontSize:13,color:'var(--color-text-dim)'}}>{analysis.analystName??tr('Nepřiděleno','Unassigned')} · {analysis.unitName??tr('Forenzní pracoviště','Forensic unit')}</div></div>
            {!handoffOpen&&<button type="button" className="btn btn-secondary" disabled={handoffBlocked} onClick={openHandoff}>{tr('Předat analýzu','Hand over analysis')}</button>}
          </div>
          {reportDirty&&<p style={{fontSize:13}}>{tr('Před předáním nejprve uložte rozepsaný protokol.','Save your report draft before handing over the analysis.')}</p>}
          {handoffOpen&&<form onSubmit={submitHandoff} style={{display:'grid',gap:12,marginTop:12}}>
            <p style={{margin:0,fontSize:13}}>{tr('Předáním uvnitř týmu zůstávají zachovány stav, uložené nálezy a protokol. Nový analytik obdrží oznámení.','Handover within the team preserves status, saved findings and report. The new examiner receives a notification.')}</p>
            {handoffLoading?<p role="status">{tr('Načítám dostupné analytiky…','Loading eligible examiners…')}</p>:<>
              <label className="field-label" htmlFor="handoff-examiner">{tr('Nový analytik','New examiner')}</label>
              <select id="handoff-examiner" className="field-input" value={handoffTarget} onChange={e=>setHandoffTarget(e.target.value)} required disabled={handoffSaving||!handoffCandidates.length}>
                <option value="">{tr('Vyberte analytika','Select examiner')}</option>{handoffCandidates.map(c=><option key={c.id} value={c.id}>{c.displayName}</option>)}
              </select>
              {!handoffCandidates.length&&!handoffError&&<p>{tr('V týmu není jiný oprávněný analytik.','No other eligible examiner in this team.')}</p>}
              <label className="field-label" htmlFor="handoff-reason">{tr('Důvod předání','Reason for handover')}</label>
              <textarea id="handoff-reason" className="field-input" rows={2} maxLength={1000} required value={handoffReason} onChange={e=>setHandoffReason(e.target.value)} disabled={handoffSaving}/>
            </>}
            {handoffError&&<p role="alert" style={{color:'var(--color-danger)'}}>{handoffError}</p>}
            <div style={{display:'flex',justifyContent:'flex-end',gap:8,flexWrap:'wrap'}}>
              <button type="button" className="btn btn-secondary" disabled={handoffSaving||handoffLoading} onClick={()=>setHandoffOpen(false)}>{tr('Zrušit','Cancel')}</button>
              <button type="submit" className="btn btn-primary" disabled={handoffLoading||handoffSaving||handoffBlocked||!handoffTarget||!handoffReason.trim()}>{handoffSaving?tr('Předávám…','Handing over…'):tr('Potvrdit předání','Confirm handover')}</button>
            </div>
          </form>}
        </section>}

        {/* Record Tabs */}
        <RecordTabs
          ariaLabel={tr('Části analýzy','Record sections','Analysebereiche','Sekcje analizy')}
          tabs={tabs}
          activeTab={activeTab}
          onChange={(t) => setActiveTab(t as any)}
        />

        {reportDirty&&(activeTab==='findings'||activeTab==='acquisitions')&&<div role="status" className="card" style={{padding:12,marginTop:12,display:'flex',alignItems:'center',gap:12,flexWrap:'wrap'}}>
          <span>{locale==='cs'?'Nejprve uložte rozepsaný protokol. Přidání záznamu obnovuje detail analýzy.':locale==='de'?'Speichern Sie zuerst den Berichtsentwurf. Neue Einträge laden die Analysedetails neu.':locale==='pl'?'Najpierw zapisz wersję roboczą raportu. Dodanie wpisu odświeża szczegóły analizy.':'Save the report draft before adding a record. Adding a record refreshes analysis details.'}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={openReportDraft}>{locale==='cs'?'Přejít k protokolu':locale==='de'?'Zum Bericht':locale==='pl'?'Przejdź do raportu':'Open report'}</button>
        </div>}

        {/* Tab Content */}
        <div style={{ marginTop: '16px' }}>
          {/* TAB 1: OVERVIEW */}
          {activeTab === 'overview' && (
            <div className="forensic-overview-grid">
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div className="card" style={{ padding: '20px' }}>
                  <h3 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--color-text-bright)', marginBottom: '12px' }}>
                    {tr('Forenzní protokol','Forensic Examination Summary','Forensischer Bericht','Raport kryminalistyczny')}
                  </h3>
                  <div style={{ marginBottom: '16px' }}>
                    <div style={{ fontSize: '12px', color: 'var(--color-text-dim)', marginBottom: '4px' }}>
                      {tr('Účel a zadání','Purpose & Tasking','Zweck und Auftrag','Cel i zakres zlecenia')}
                    </div>
                    <div style={{ fontSize: '14px', color: 'var(--color-text-bright)' }}>
                      {analysis.purpose || tr('Bez zadání','None provided','Kein Auftrag angegeben','Nie podano zlecenia')}
                    </div>
                  </div>

                  {analysis.reportAvailable && (
                    <div
                      role="status"
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px 16px',
                        padding: '12px 16px',
                        marginBottom: '14px',
                        border: '1px solid var(--status-success, #16a34a)',
                        borderLeft: '3px solid var(--status-success, #16a34a)',
                        borderRadius: 'var(--radius-sm)',
                        background: 'var(--color-bg-surface)',
                      }}
                    >
                      <div style={{ display: 'grid', gap: 2, fontSize: 12, color: 'var(--color-text-secondary)' }}>
                        <strong style={{ fontSize: 13, color: 'var(--color-text-main)' }}>
                          {tr('Schválená forenzní zpráva', 'Approved forensic report', 'Freigegebener Forensikbericht', 'Zatwierdzony raport kryminalistyczny')}
                        </strong>
                        <span>
                          {analysis.approvedAt ? `${tr('Schváleno', 'Approved', 'Freigegeben', 'Zatwierdzono')}: ${formatTime(analysis.approvedAt)}` : ''}
                          {analysis.analystName ? ` · ${analysis.analystName}` : ''}
                          {analysis.unitName ? ` · ${analysis.unitName}` : ''}
                        </span>
                      </div>
                      <Link
                        className="btn btn-secondary btn-sm"
                        href={'/events/' + eventId + '/forensics/' + analysisId + '/print'}
                        target={viewAs ? undefined : '_blank'}
                        rel={viewAs ? undefined : 'noopener noreferrer'}
                      >
                        {tr('Vytisknout forenzní zprávu', 'Print forensic report', 'Forensikbericht drucken', 'Drukuj raport kryminalistyczny')}
                      </Link>
                    </div>
                  )}

                  {!canWork && !analysis.reportAvailable && !canComplete && !canApprove && (
                    <div
                      role="status"
                      style={{
                        padding: '14px 16px',
                        marginBottom: '14px',
                        border: '1px solid var(--color-border-subtle)',
                        borderLeft: '3px solid var(--accent-primary, #E15C19)',
                        borderRadius: 'var(--radius-sm)',
                        background: 'var(--color-bg-panel)',
                        fontSize: 13,
                        color: 'var(--color-text-secondary)',
                        lineHeight: 1.5,
                      }}
                    >
                      {tr(
                        'Forenzní zpráva se zpracovává nebo čeká na schválení. Po schválení se zde zobrazí výsledný protokol.',
                        'The forensic report is still being prepared or awaiting approval. Approved findings will appear here once certified.',
                        'Der Forensikbericht befindet sich noch in Bearbeitung oder wartet auf Freigabe. Nach der Freigabe erscheint das Ergebnis hier.',
                        'Raport kryminalistyczny jest nadal opracowywany lub czeka na zatwierdzenie. Po zatwierdzeniu wyniki pojawią się tutaj.'
                      )}
                    </div>
                  )}
                  {(['REQUESTED', 'ASSIGNED'].includes(analysis.status) && !analysis.intakeChecklistSnapshot) ? null : (
                  <form onSubmit={handleSaveOverview}>
                    {!canWork&&<p role="status" style={{fontSize:13,color:'var(--color-text-dim)',marginBottom:14}}>{tr('Report je v tomto stavu nebo pro vaši roli pouze ke čtení.','Report is read-only in this state or for your role.','Der Bericht ist in diesem Status oder für Ihre Rolle schreibgeschützt.','W tym stanie lub dla Twojej roli raport jest dostępny tylko do odczytu.')}</p>}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                      <div>
                        <label className="forensic-report-label" htmlFor="forensic-methodology">{tr('Metodika a nástroje','Methodology & Toolchain','Methodik und Werkzeuge','Metodologia i narzędzia')}</label>
                        <textarea
                          id="forensic-methodology" className="field-input forensic-report-field"
                          rows={5}
                          value={methodology}
                          onChange={(e) => setMethodology(e.target.value)}
                          placeholder={tr('Jak jste postupovali a jaké nástroje jste použili?','Describe the method and tools used.','Beschreiben Sie das Vorgehen und die verwendeten Werkzeuge.','Opisz zastosowaną metodę i narzędzia.')}
                          disabled={!canWork||mutationBusy}
                        />
                      </div>

                      <div>
                        <label className="forensic-report-label" htmlFor="forensic-findings">{tr('Zjištění','Technical Findings & Artifacts Summary','Technische Befunde','Ustalenia techniczne')}</label>
                        <textarea
                          id="forensic-findings" className="field-input forensic-report-field"
                          rows={6}
                          value={findingsText}
                          onChange={(e) => setFindingsText(e.target.value)}
                          placeholder={tr('Co jste zjistili a o které podklady se zjištění opírá?','Summarize the findings and their supporting material.','Fassen Sie die Befunde und ihre Grundlagen zusammen.','Podsumuj ustalenia i materiały, na których się opierają.')}
                          disabled={!canWork||mutationBusy}
                        />
                      </div>

                      <div>
                        <label className="forensic-report-label" htmlFor="forensic-conclusion">{tr('Závěr protokolu','Forensic Conclusion / Opinion','Schlussfolgerung des Berichts','Wnioski z analizy')}</label>
                        <textarea
                          id="forensic-conclusion" ref={conclusionInput} className="field-input forensic-report-field"
                          rows={5}
                          value={conclusion}
                          onChange={(e) => setConclusion(e.target.value)}
                          placeholder={tr('Co lze uzavřít a s jakou jistotou?','Summarize your conclusion and any uncertainty.','Fassen Sie die Schlussfolgerung und verbleibende Unsicherheiten zusammen.','Podsumuj wnioski i pozostałe niepewności.')}
                          disabled={!canWork||mutationBusy}
                        />
                      </div>

                      {canWork && (
                        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                          <button type="submit" className="btn btn-secondary" disabled={!canWork||mutationBusy||!reportDirty}>
                            {savingOverview ? tr('Ukládám…','Saving…','Wird gespeichert…','Zapisywanie…') : tr('Uložit rozpracovaný protokol','Save Overview Notes','Berichtsentwurf speichern','Zapisz wersję roboczą raportu')}
                          </button>
                        </div>
                      )}
                    </div>
                  </form>
                  )}
                </div>

                {analysis.intakeChecklistSnapshot ? (
                  <div className="card" style={{ padding: '20px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                      <h3 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--color-text-bright)', margin: 0 }}>
                        {tr('Záznam vstupní forenzní kontroly', 'Recorded Forensic Intake Checklist', 'Erfasste forensische Aufnahmeliste', 'Zapisana lista przyjęcia kryminalistycznego')}
                      </h3>
                      <span className="badge badge-neutral">
                        {analysis.intakeChecklistSnapshot.templateTitle} · {analysis.intakeChecklistSnapshot.version}
                      </span>
                    </div>
                    <p style={{ margin: '0 0 12px', fontSize: '12px', color: 'var(--color-text-dim)' }}>
                      {tr('Zapsáno:', 'Recorded:', 'Erfasst:', 'Zapisano:')} {formatTime(analysis.intakeChecklistSnapshot.recordedAt)}
                    </p>
                    <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }}>
                      {analysis.intakeChecklistSnapshot.answers.map((ans) => (
                        <li
                          key={ans.id}
                          style={{
                            padding: '8px 10px',
                            borderRadius: 4,
                            border: '1px solid var(--color-border-subtle)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'flex-start',
                            gap: 10,
                            flexWrap: 'wrap',
                          }}
                        >
                          <div style={{ flex: 1 }}>
                            <div style={{ fontSize: 13, fontWeight: 500 }}>
                              {(ans as Record<string, string | undefined>)[locale] ?? ans.en ?? ans.cs}
                            </div>
                            {ans.note && (
                              <div style={{ fontSize: 12, color: 'var(--color-text-dim)', marginTop: 2 }}>
                                {ans.note}
                              </div>
                            )}
                          </div>
                          <span className={`badge ${ans.state === 'DONE' ? 'badge-success' : 'badge-warning'}`}>
                            {ans.state === 'DONE'
                              ? t('lab.intake.done')
                              : ans.state === 'NOT_APPLICABLE'
                                ? t('lab.intake.na')
                                : t('lab.intake.notDone')}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  (canAccept || canWork) &&
                  ['REQUESTED', 'ACCEPTED'].includes(analysis.status) &&
                  (intakeLoading || activeIntakeChecklist) && (
                    <div className="card" style={{ padding: '20px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                        <h3 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--color-text-bright)', margin: 0 }}>
                          {activeIntakeChecklist?.source === 'TEMPLATE'
                            ? `${activeIntakeChecklist.title} · ${activeIntakeChecklist.versionCode}`
                            : tr('Vstupní kontrolní seznam forenzního pracoviště · v1', 'Forensic Intake Checklist · v1', 'Forensik-Aufnahme-Checkliste · v1', 'Lista kontrolna przyjęcia kryminalistycznego · v1')}
                        </h3>
                      </div>
                      {intakeLoading || !activeIntakeChecklist ? (
                        <p role="status" style={{ fontSize: 13 }}>{tr('Načítám kontrolní seznam…', 'Loading checklist…', 'Checkliste wird geladen…', 'Wczytywanie listy kontrolnej…')}</p>
                      ) : (
                        <div style={{ display: 'grid', gap: 10 }}>
                          {activeIntakeChecklist.items.map((item) => {
                            const ans = intakeAnswers[item.id];
                            return (
                              <div key={item.id} style={{ display: 'grid', gap: 6, padding: '8px 0', borderBottom: '1px solid var(--color-border-subtle)' }}>
                                <label htmlFor={`forensic-intake-${item.id}`} style={{ fontSize: 13, fontWeight: 500 }}>
                                  {(item as Record<string, string | undefined>)[locale] ?? item.en}
                                </label>
                                <select
                                  id={`forensic-intake-${item.id}`}
                                  className="select-field"
                                  disabled={mutationBusy}
                                  value={ans?.state ?? ''}
                                  onChange={(e) => {
                                    const state = e.target.value as ChecklistAnswerState;
                                    setIntakeAnswers((old) => ({
                                      ...old,
                                      [item.id]: { state, note: old[item.id]?.note ?? '' },
                                    }));
                                  }}
                                >
                                  <option value="" disabled>{t('lab.intake.select')}</option>
                                  <option value="DONE">{t('lab.intake.done')}</option>
                                  <option value="NOT_DONE">{t('lab.intake.notDone')}</option>
                                  <option value="NOT_APPLICABLE">{t('lab.intake.na')}</option>
                                </select>
                                {ans?.state && ans.state !== 'DONE' && (
                                  <input
                                    className="input-field"
                                    required
                                    maxLength={1000}
                                    aria-label={`${t('lab.intake.reason')}: ${(item as Record<string, string | undefined>)[locale] ?? item.en}`}
                                    placeholder={t('lab.intake.reason')}
                                    value={ans.note}
                                    disabled={mutationBusy}
                                    onChange={(e) => {
                                      const note = e.target.value;
                                      setIntakeAnswers((old) => ({
                                        ...old,
                                        [item.id]: { state: old[item.id]!.state, note },
                                      }));
                                    }}
                                  />
                                )}
                              </div>
                            );
                          })}
                          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
                            {analysis.status === 'REQUESTED' && canAccept && (
                              <button
                                type="button"
                                className="btn btn-primary"
                                disabled={mutationBusy}
                                onClick={() => void handleUpdateStatus('ACCEPTED', true)}
                              >
                                {tr('Potvrdit kontrolu a převzít žádanku', 'Record Checklist & Accept', 'Checkliste erfassen & übernehmen', 'Zapisz listę i przyjmij zlecenie')}
                              </button>
                            )}
                            {analysis.status === 'ACCEPTED' && canWork && (
                              <button
                                type="button"
                                className="btn btn-primary"
                                disabled={mutationBusy}
                                onClick={() => void handleUpdateStatus('IN_PROGRESS', true)}
                              >
                                {tr('Potvrdit kontrolu a zahájit analýzu', 'Record Checklist & Start Examination', 'Checkliste erfassen & Untersuchung starten', 'Zapisz listę i rozpocznij analizę')}
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )
                )}
              </div>

              {/* Sidebar Inspector */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div className="card" style={{ padding: '16px' }}>
                  <h4 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-bright)', marginBottom: '12px' }}>
                    {tr('Údaje o analýze','Analysis Metadata','Analysedaten','Dane analizy')}
                  </h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--color-text-dim)' }}>{tr('Typ:','Type:','Typ:','Rodzaj:')}</span>
                      <span style={{ fontWeight: 500 }}>{analysis.analysisType}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--color-text-dim)' }}>{tr('Stav:','Status:','Status:','Status:')}</span>
                      <StatusBadge status={analysis.status} />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--color-text-dim)' }}>{tr('Priorita:','Priority:','Priorität:','Priorytet:')}</span>
                      <PriorityBadge priority={analysis.priority} />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--color-text-dim)' }}>{tr('Počet zjištění:','Findings count:','Anzahl der Befunde:','Liczba ustaleń:')}</span>
                      <span style={{ fontWeight: 500 }}>{analysis.findingsList?.length || 0}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--color-text-dim)' }}>{tr('Forenzní kopie:','Acquisitions:','Sicherungen:','Kopie:')}</span>
                      <span style={{ fontWeight: 500 }}>{analysis.acquisitions?.length || 0}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: EVIDENCE & DEVICES */}
          {activeTab === 'evidence' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="card" style={{ padding: '20px' }}>
                <h3 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--color-text-bright)', marginBottom: '12px' }}>
                  Target Evidence Items
                </h3>
                {analysis.evidenceLinks && analysis.evidenceLinks.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {analysis.evidenceLinks.map((ev) => (
                      <div
                        key={ev.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '10px 14px',
                          borderRadius: '4px',
                          background: 'var(--color-bg-surface)',
                          border: '1px solid var(--color-border-subtle)',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <HardDrive size={16} style={{ color: 'var(--color-accent-ops)' }} />
                          <div>
                            <div style={{ fontWeight: 500 }}>
                              <RecordIdentifier value={ev.evidenceNumber} /> {ev.title||ev.description}
                            </div>
                            <div style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>
                              Status: {ev.status}
                            </div>
                          </div>
                        </div>
                        {ev.canOpen!==false?<Link href={`/events/${eventId}/evidence/${ev.id}`} className="btn btn-secondary btn-sm">
                          {tr('Otevřít důkaz','View Evidence')}
                        </Link>:<span style={{fontSize:12,color:'var(--text-dim)'}}>{tr('Předaný vstup · omezený přehled','Submitted input · limited manifest')}</span>}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div style={{ fontSize: '13px', color: 'var(--color-text-dim)' }}>
                    No target evidence items directly linked.
                  </div>
                )}
              </div>

              <div className="card" style={{ padding: '20px' }}>
                <h3 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--color-text-bright)', marginBottom: '12px' }}>
                  Target Devices
                </h3>
                {analysis.deviceLinks && analysis.deviceLinks.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {analysis.deviceLinks.map((dev) => (
                      <div
                        key={dev.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '10px 14px',
                          borderRadius: '4px',
                          background: 'var(--color-bg-surface)',
                          border: '1px solid var(--color-border-subtle)',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <Cpu size={16} style={{ color: 'var(--color-accent-ops)' }} />
                          <div>
                            <div style={{ fontWeight: 500 }}>
                              {dev.canOpen !== false ? (
                                <Link href={`/events/${eventId}/registry/devices/${dev.id}`} style={{ color: 'var(--accent-primary)' }}>
                                  {dev.name}
                                </Link>
                              ) : dev.name}
                            </div>
                            <div style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>
                              Type: {dev.deviceType}
                            </div>
                            {dev.canOpen===false&&<div style={{fontSize:12,color:'var(--text-dim)'}}>{tr('Předaný vstup · omezený přehled','Submitted input · limited manifest')}</div>}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div style={{ fontSize: '13px', color: 'var(--color-text-dim)' }}>
                    No target devices directly linked.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: FINDINGS */}
          {activeTab === 'findings' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <h3 style={{ fontSize: '16px', fontWeight: 600, color: 'var(--color-text-bright)' }}>
                    Structured Forensic Findings
                  </h3>
                  <p style={{ fontSize: '13px', color: 'var(--color-text-dim)' }}>
                    Individually verified digital artifacts, signatures, and timeline correlations.
                  </p>
                </div>
                {analysis.status !== 'APPROVED' && (
                  <button className="btn btn-primary" disabled={childMutationBlocked} onClick={() => setShowFindingModal(true)}>
                    <Plus size={14} style={{ marginRight: '6px' }} />
                    Add Finding
                  </button>
                )}
              </div>

              {analysis.findingsList && analysis.findingsList.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {analysis.findingsList.map((f) => (
                    <div
                      key={f.id}
                      className="card"
                      style={{ padding: '16px', borderLeft: '3px solid var(--color-accent-ops)' }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                            <span className="badge badge-info" style={{ fontSize: '11px' }}>
                              {f.findingType}
                            </span>
                            <StatusBadge status={f.confidence} />
                          </div>
                          <h4 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--color-text-bright)' }}>
                            {f.title}
                          </h4>
                        </div>
                        <span style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>
                          {formatTime(f.createdAt)}
                        </span>
                      </div>
                      <div
                        style={{
                          fontSize: '13px',
                          color: 'var(--color-text-dim)',
                          marginTop: '8px',
                          whiteSpace: 'pre-wrap',
                        }}
                      >
                        {f.description}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  title="No Structured Findings Recorded"
                  description="Examiners can record granular findings, file correlations, and persistence mechanisms."
                  action={
                    analysis.status !== 'APPROVED' ? (
                      <button className="btn btn-primary btn-sm" disabled={childMutationBlocked} onClick={() => setShowFindingModal(true)}>
                        <Plus size={14} style={{ marginRight: '6px' }} />
                        Add Finding
                      </button>
                    ) : undefined
                  }
                />
              )}
            </div>
          )}

          {/* TAB 4: ACQUISITIONS & HASHES */}
          {activeTab === 'acquisitions' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <h3 style={{ fontSize: '16px', fontWeight: 600, color: 'var(--color-text-bright)' }}>
                    Forensic Acquisitions & Hash Verification
                  </h3>
                  <p style={{ fontSize: '13px', color: 'var(--color-text-dim)' }}>
                    Cryptographic image verification, tool versions, and external storage pointers.
                  </p>
                </div>
                {analysis.status !== 'APPROVED' && (
                  <button className="btn btn-primary" disabled={childMutationBlocked} onClick={() => setShowAcquisitionModal(true)}>
                    <Plus size={14} style={{ marginRight: '6px' }} />
                    Record Acquisition
                  </button>
                )}
              </div>

              {analysis.acquisitions && analysis.acquisitions.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {analysis.acquisitions.map((acq) => (
                    <div key={acq.id} className="card" style={{ padding: '16px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                        <div style={{ fontWeight: 600, color: 'var(--color-text-bright)' }}>
                          {acq.acquisitionType} Acquisition ({acq.toolName} {acq.toolVersion})
                        </div>
                        <span style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>
                          Started: {formatTime(acq.startedAt)}
                        </span>
                      </div>

                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                          gap: '12px',
                          background: 'var(--color-bg-surface)',
                          padding: '12px',
                          borderRadius: '4px',
                          fontFamily: 'monospace',
                          fontSize: '12px',
                        }}
                      >
                        <div>
                          <div style={{ color: 'var(--color-text-dim)', fontSize: '11px' }}>
                            SOURCE HASH ({acq.hashAlgorithm})
                          </div>
                          <div style={{ wordBreak: 'break-all', color: 'var(--color-text-bright)' }}>
                            {acq.sourceHash || 'N/A'}
                          </div>
                        </div>
                        <div>
                          <div style={{ color: 'var(--color-text-dim)', fontSize: '11px' }}>
                            IMAGE HASH ({acq.hashAlgorithm})
                          </div>
                          <div
                            style={{
                              wordBreak: 'break-all',
                              color:
                                acq.sourceHash && acq.imageHash && acq.sourceHash === acq.imageHash
                                  ? 'var(--color-success)'
                                  : 'var(--color-text-bright)',
                            }}
                          >
                            {acq.imageHash || 'N/A'}
                          </div>
                        </div>
                      </div>

                      {acq.storageReference && (
                        <div style={{ marginTop: '10px', fontSize: '12px', color: 'var(--color-text-dim)' }}>
                          <strong>Storage Reference:</strong> {acq.storageReference}
                        </div>
                      )}
                      {acq.notes && (
                        <div style={{ marginTop: '6px', fontSize: '12px', color: 'var(--color-text-dim)' }}>
                          <strong>Notes:</strong> {acq.notes}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  title="No Forensic Acquisitions Recorded"
                  description="Record physical or logical image hashes, external storage references, and acquisition tools."
                  action={
                    <button className="btn btn-primary btn-sm" disabled={childMutationBlocked} onClick={() => setShowAcquisitionModal(true)}>
                      <Plus size={14} style={{ marginRight: '6px' }} />
                      Record Acquisition
                    </button>
                  }
                />
              )}
            </div>
          )}

          {/* TAB 5: DOCUMENTS */}
          {activeTab === 'documents' && (
            <div className="card" style={{ padding: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                <h3 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--color-text-bright)' }}>
                  Forensic Documents & Reports
                </h3>
                <Link href={`/events/${eventId}/documents`} className="btn btn-secondary btn-sm">
                  Document Registry
                </Link>
              </div>
              <p style={{ fontSize: '13px', color: 'var(--color-text-dim)' }}>
                Official forensic reports, memory dumps analyses, and executive summaries stored in the unified document domain.
              </p>
            </div>
          )}

          {/* TAB 6: TIMELINE */}
          {activeTab === 'timeline' && (
            <div className="card" style={{ padding: '20px' }}>
              <h3 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--color-text-bright)', marginBottom: '14px' }}>
                Forensic Examination Timeline
              </h3>
              {timelineLoading ? (
                <LoadingState message="Loading timeline events..." />
              ) : timelineItems.length > 0 ? (
                <TimelineView items={timelineItems} />
              ) : (
                <EmptyState
                  title="No Timeline Events"
                  description="Timeline entries are recorded automatically as examinations progress."
                />
              )}
            </div>
          )}

          {/* TAB 7: RELATIONS */}
          {activeTab === 'relations' && (
            <div className="card" style={{ padding: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', gap: '8px', flexWrap: 'wrap' }}>
                <h3 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--color-text-bright)', margin: 0 }}>
                  {tr('Propojené záznamy', 'Connected Resources', 'Verknüpfte Datensätze', 'Powiązane zasoby')}
                </h3>
                {canLink && (
                  <Link href={`/events/${eventId}/relationships`} className="btn btn-secondary">
                    {tr('Otevřít vazby operace', 'Open relationships workspace', 'Beziehungen öffnen', 'Otwórz powiązania')}
                  </Link>
                )}
              </div>
              {relationships.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {relationships.map((rel: any) => {
                    const isOutgoing = rel.sourceResourceId === analysisId;
                    const peer = isOutgoing ? rel.target : rel.source;
                    const peerId = isOutgoing ? rel.targetResourceId : rel.sourceResourceId;
                    const peerType = peer?.resourceType ?? (isOutgoing ? rel.targetResourceType : rel.sourceResourceType) ?? 'resource';
                    const peerLabel = peer?.identifier && peer?.title
                      ? `${peer.identifier} — ${peer.title}`
                      : peer?.title || peer?.identifier || peerType;
                    const peerHref = relationshipRecordHref(eventId, { id: peerId, type: peerType });
                    return (
                      <div
                        key={rel.id}
                        style={{
                          padding: '10px 14px',
                          background: 'var(--color-bg-surface)',
                          borderRadius: '4px',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '12px',
                          flexWrap: 'wrap',
                        }}
                      >
                        <span style={{ fontWeight: 500 }}>{rel.relationshipType}</span>
                        {peerHref ? (
                          <Link href={peerHref} style={{ color: 'var(--accent-primary)', fontSize: '13px', fontWeight: 500 }}>
                            {peerLabel}
                          </Link>
                        ) : (
                          <span style={{ color: 'var(--color-text-dim)', fontSize: '12px' }}>
                            {peerLabel}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <EmptyState
                  title={tr('Žádné přímé vazby', 'No Direct Relationships', 'Keine direkten Beziehungen', 'Brak bezpośrednich powiązań')}
                  description={tr('Propojte tuto analýzu v přehledu vazeb s důkazy, zařízeními nebo případy.', 'Use Relationships to correlate this forensic examination with evidence, devices, or cases.', 'Verknüpfen Sie diese Analyse unter Beziehungen mit Beweismitteln oder Fällen.', 'Użyj modułu powiązań, aby połączyć analizę z dowodami lub sprawami.')}
                />
              )}
            </div>
          )}
        </div>

        {/* Modal: Add Finding */}
        {showFindingModal && (
          <div className="modal-backdrop" role="presentation">
            <div className="modal-dialog" role="dialog" aria-modal="true" aria-label="Record Forensic Finding" style={{ maxWidth: '540px' }}>
              <div className="modal-header">
                <h3 className="modal-title">Record Forensic Finding</h3>
                <button
                  className="btn btn-ghost btn-sm"
                  type="button" disabled={findingSubmitting}
                  aria-label={tr('Zavřít','Close')}
                  onClick={() => setShowFindingModal(false)}
                  style={{ padding: '4px' }}
                >
                  <X size={16} />
                </button>
              </div>
              <form onSubmit={handleCreateFinding}>
                <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {findingError && (
                    <div role="alert" style={{ padding: '8px 10px', borderRadius: 4, border: '1px solid var(--status-danger)', background: 'var(--status-danger-bg)', color: 'var(--status-danger)', fontSize: 12 }}>
                      {findingError}
                    </div>
                  )}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <div>
                      <label className="field-label">Finding Type *</label>
                      <select
                        className="field-input"
                        value={findingForm.findingType}
                        onChange={(e) =>
                          setFindingForm({ ...findingForm, findingType: e.target.value })
                        }
                      >
                        <option value="ARTIFACT">Digital Artifact</option>
                        <option value="COMMUNICATION">Network Communication</option>
                        <option value="MALWARE">Malware</option>
                        <option value="EXFILTRATION">Exfiltration Activity</option>
                        <option value="SYSTEM_LOG">System Log</option>
                        <option value="DELETED_FILE">Deleted File</option>
                        <option value="TIMELINE_EVENT">Timeline Event</option>
                        <option value="OTHER">Other</option>
                      </select>
                    </div>

                    <div>
                      <label className="field-label">Confidence</label>
                      <select
                        className="field-input"
                        value={findingForm.confidence}
                        onChange={(e) =>
                          setFindingForm({
                            ...findingForm,
                            confidence: e.target.value as any,
                          })
                        }
                      >
                        <option value="CONFIRMED">Confirmed</option>
                        <option value="PROBABLE">Probable</option>
                        <option value="SUSPECTED">Suspected</option>
                        <option value="UNVERIFIED">Unverified</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="field-label">Finding Title *</label>
                    <input
                      type="text"
                      className="field-input"
                      placeholder="e.g. Scheduled Task 'WindowsUpdateHealth' executing rundll32.exe"
                      value={findingForm.title}
                      onChange={(e) => setFindingForm({ ...findingForm, title: e.target.value })}
                      required
                    />
                  </div>

                  <div>
                    <label className="field-label">Description & Technical Details *</label>
                    <textarea
                      className="field-input"
                      rows={4}
                      placeholder="Detailed location, registry key, process ancestry, or decoded command line..."
                      value={findingForm.description}
                      onChange={(e) => setFindingForm({ ...findingForm, description: e.target.value })}
                      required
                    />
                  </div>
                </div>

                <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setShowFindingModal(false)}
                    disabled={findingSubmitting}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={childMutationBlocked}>
                    {findingSubmitting ? 'Recording...' : 'Record Finding'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal: Add Acquisition */}
        {showAcquisitionModal && (
          <div className="modal-backdrop" role="presentation">
            <div className="modal-dialog" role="dialog" aria-modal="true" aria-label="Record Forensic Acquisition" style={{ maxWidth: '560px' }}>
              <div className="modal-header">
                <h3 className="modal-title">Record Forensic Acquisition</h3>
                <button
                  className="btn btn-ghost btn-sm"
                  type="button" disabled={acqSubmitting}
                  aria-label={tr('Zavřít','Close')}
                  onClick={() => setShowAcquisitionModal(false)}
                  style={{ padding: '4px' }}
                >
                  <X size={16} />
                </button>
              </div>
              <form onSubmit={handleCreateAcquisition}>
                <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {acqError && (
                    <div role="alert" style={{ padding: '8px 10px', borderRadius: 4, border: '1px solid var(--status-danger)', background: 'var(--status-danger-bg)', color: 'var(--status-danger)', fontSize: 12 }}>
                      {acqError}
                    </div>
                  )}
                  <label htmlFor="acquisition-source" className="forensic-report-label">{tr('Zdroj akvizice','Acquisition source')}</label>
                  <select id="acquisition-source" className="field-input forensic-report-field" style={{minHeight:36}} value={acquisitionForm.source} onChange={e=>setAcquisitionForm(form=>({...form,source:e.target.value}))}>
                    <option value="">{tr('Bez konkrétního vstupu','No specific input')}</option>
                    {(analysis.evidenceLinks??[]).map(ev=><option key={'evidence:'+ev.id} value={'evidence:'+ev.id}>{ev.evidenceNumber} · {ev.title||ev.description}</option>)}
                    {(analysis.deviceLinks??[]).map(dev=><option key={'device:'+dev.id} value={'device:'+dev.id}>{dev.name} · {dev.deviceType}</option>)}
                  </select>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <div>
                      <label className="field-label">Acquisition Type</label>
                      <select
                        className="field-input"
                        value={acquisitionForm.acquisitionType}
                        onChange={(e) => setAcquisitionForm({ ...acquisitionForm, acquisitionType: e.target.value as any })}
                      >
                        <option value="PHYSICAL">Physical Image</option>
                        <option value="LOGICAL">Logical Image</option>
                        <option value="TARGETED">Targeted Triage</option>
                        <option value="MEMORY_DUMP">Memory Dump</option>
                      </select>
                    </div>

                    <div>
                      <label className="field-label">Hash Algorithm</label>
                      <select
                        className="field-input"
                        value={acquisitionForm.hashAlgorithm}
                        onChange={(e) => setAcquisitionForm({ ...acquisitionForm, hashAlgorithm: e.target.value })}
                      >
                        <option value="SHA256">SHA-256</option>
                        <option value="SHA1">SHA-1</option>
                        <option value="MD5">MD5</option>
                      </select>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <div>
                      <label className="field-label">Tool Name</label>
                      <input
                        type="text"
                        className="field-input"
                        value={acquisitionForm.toolName}
                        onChange={(e) => setAcquisitionForm({ ...acquisitionForm, toolName: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="field-label">Tool Version</label>
                      <input
                        type="text"
                        className="field-input"
                        value={acquisitionForm.toolVersion}
                        onChange={(e) => setAcquisitionForm({ ...acquisitionForm, toolVersion: e.target.value })}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="field-label">Source Hash</label>
                    <input
                      type="text"
                      className="field-input"
                      placeholder="e.g. 8f4e2b..."
                      value={acquisitionForm.sourceHash}
                      onChange={(e) => setAcquisitionForm({ ...acquisitionForm, sourceHash: e.target.value })}
                    />
                  </div>

                  <div>
                    <label className="field-label">Acquired Image Hash (Verification)</label>
                    <input
                      type="text"
                      className="field-input"
                      placeholder="e.g. 8f4e2b..."
                      value={acquisitionForm.imageHash}
                      onChange={(e) => setAcquisitionForm({ ...acquisitionForm, imageHash: e.target.value })}
                    />
                  </div>

                  <div>
                    <label className="field-label">Storage Reference</label>
                    <input
                      type="text"
                      className="field-input"
                      placeholder="e.g. NAS-VOL1:/forensic_images/E-0001_raw.dd"
                      value={acquisitionForm.storageReference}
                      onChange={(e) => setAcquisitionForm({ ...acquisitionForm, storageReference: e.target.value })}
                    />
                  </div>

                  <div>
                    <label className="field-label">Notes</label>
                    <input
                      type="text"
                      className="field-input"
                      placeholder="Write-blocker model, sector count, transfer errors..."
                      value={acquisitionForm.notes}
                      onChange={(e) => setAcquisitionForm({ ...acquisitionForm, notes: e.target.value })}
                    />
                  </div>
                </div>

                <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setShowAcquisitionModal(false)}
                    disabled={acqSubmitting}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={childMutationBlocked}>
                    {acqSubmitting ? 'Saving...' : 'Save Acquisition Record'}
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
