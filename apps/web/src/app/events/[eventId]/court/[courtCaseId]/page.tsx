'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { AppShell } from '@/components/layout/AppShell';
import { ResourcePicker } from '@/components/common/ResourcePicker';
import { CourtRequestsPanel } from '@/components/court/CourtRequestsPanel';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import { RecordHeader } from '@/components/common/RecordHeader';
import { RecordTabs, TabItem } from '@/components/common/RecordTabs';
import { RecordIdentifier, StatusBadge } from '@/components/common/Badges';
import { CourtCaseTimeline } from '@/components/court/CourtCaseTimeline';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { myWorkDetailReturnHref, myWorkReturnLabel } from '@/lib/my-work-location';
import { resolveParticipantLocale } from '../../my-work/my-work-copy';
import { CaseLegalNotes } from '@/components/legal/CaseLegalNotes';
import {
  Award,
  ArrowLeft,
  Users,
  AlertTriangle,
  Folder,
  Clock,
  FileText,
  Plus,
  X,
  Play,
  Check,
  Ban,
  Briefcase,
  Gavel,
  Download,
  Lock,
  ExternalLink,
} from 'lucide-react';
import type {
  CourtCaseDetailDto,
  CourtPartyRole,
  CourtCaseStatus,
  HearingStatus,
  CreateCourtDecisionRequest,
  ChargeStatusValue,
  UnitResponse,
  MembershipResponse,
} from '@cyris/contracts';
import { ct, type CourtMessageKey } from '../court-i18n';
import { courtApi } from '../court-api';
import {
  buildCourtResourceHref,
  buildSanitizedCourtExport,
  isCompleteCourtReport,
  formatHumanLabel,
  resolveCourtRoleProfile,
  type CourtDisclosureView,
} from '../court-workspace-model';

type DecisionKind = CreateCourtDecisionRequest['decisionType'];
const DECISION_OPTIONS: DecisionKind[] = [
  'VERDICT_CONVICTION',
  'VERDICT_ACQUITTAL',
  'DISMISSAL',
  'INTERLOCUTORY_ORDER',
  'SENTENCE',
];
const CHARGE_DISPOSITIONS: ChargeStatusValue[] = ['ADMITTED', 'DISMISSED', 'CONVICTED', 'ACQUITTED'];

export default function CourtCaseDetailPage() {
  const params = useParams();
  const eventId = params.eventId as string;
  const courtCaseId = params.courtCaseId as string;
  const { currentUser, viewAs } = useAuth();
  const scope = [eventId, courtCaseId, currentUser?.user.id, viewAs?.id].join(':');
  return <CourtCaseWorkspace key={scope} eventId={eventId} courtCaseId={courtCaseId} />;
}

function CourtCaseWorkspace({ eventId, courtCaseId }: { eventId: string; courtCaseId: string }) {
  const searchParams = useSearchParams();
  const workReturnHref = myWorkDetailReturnHref(eventId, searchParams);
  const requestId = searchParams.get('tab') === 'requests' ? searchParams.get('request') : null;
  const { hasPermission, viewAs } = useAuth();
  const { formatTime, formatDate, locale } = usePreferences();
  const workReturnLabel = myWorkReturnLabel[resolveParticipantLocale(locale)];
  const tr = (key: CourtMessageKey) => ct(locale, key);

  const [selectedTab, setActiveTab] = useState<
    | 'overview'
    | 'parties'
    | 'charges'
    | 'exhibits'
    | 'hearings'
    | 'filings'
    | 'decisions'
    | 'disclosures'
    | 'requests'
    | 'timeline'
  >(searchParams.get('tab') === 'requests' ? 'requests' : 'overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);

  const [courtCase, setCourtCase] = useState<CourtCaseDetailDto | null>(null);
  const [disclosureList, setDisclosureList] = useState<
    { kind: 'loading' | 'unavailable' | 'denied' } | { kind: 'ready'; rows: CourtDisclosureView[] }
  >({ kind: 'loading' });
  const disclosureRequest = useRef(0);
  const disclosures = disclosureList.kind === 'ready' ? disclosureList.rows : [];
  const [units, setUnits] = useState<UnitResponse[]>([]);
  const [memberships, setMemberships] = useState<MembershipResponse[]>([]);

  const [actionLoading, setActionLoading] = useState(false);

  // Modals state
  const [showPartyModal, setShowPartyModal] = useState(false);
  const [partyForm, setPartyForm] = useState<{ personId: string; role: CourtPartyRole; representationNotes: string }>({
    personId: '',
    role: 'ACCUSED',
    representationNotes: '',
  });

  const [showChargeModal, setShowChargeModal] = useState(false);
  const [chargeForm, setChargeForm] = useState({ code: '', title: '', description: '' });
  const [chargeError, setChargeError] = useState('');

  const [showExhibitModal, setShowExhibitModal] = useState(false);
  const [exhibitForm, setExhibitForm] = useState({ evidenceId: '', documentId: '' });
  const [exhibitError, setExhibitError] = useState('');

  const [decideExhibitTarget, setDecideExhibitTarget] = useState<{
    exhibitId: string;
    exhibitNumber: string;
    status: 'ADMITTED' | 'EXCLUDED';
  } | null>(null);
  const [decideExhibitReason, setDecideExhibitReason] = useState('');

  const [showHearingModal, setShowHearingModal] = useState(false);
  const [hearingForm, setHearingForm] = useState({ title: 'Preliminary Hearing', scheduledAt: '' });
  const [hearingError, setHearingError] = useState('');

  const [showFilingModal, setShowFilingModal] = useState(false);
  const [filingForm, setFilingForm] = useState({ documentId: '', filingType: 'MOTION' });
  const [filingError, setFilingError] = useState('');

  const [showDecisionModal, setShowDecisionModal] = useState(false);
  const [decisionError, setDecisionError] = useState('');
  const [decisionForm, setDecisionForm] = useState<{
    decisionType: DecisionKind | '';
    summary: string;
    reasoning: string;
  }>({
    decisionType: '',
    summary: '',
    reasoning: '',
  });

  const [showDisclosureModal, setShowDisclosureModal] = useState(false);
  const [disclosureError, setDisclosureError] = useState('');
  const [disclosureForm, setDisclosureForm] = useState<{
    resourceType: 'evidence' | 'document' | 'lab_analysis' | 'forensic_analysis';
    resourceId: string;
    principalType: 'UNIT' | 'USER';
    principalId: string;
    reason: string;
  }>({
    resourceType: 'evidence',
    resourceId: '',
    principalType: 'UNIT',
    principalId: '',
    reason: '',
  });

  const [revokeDisclosureTarget, setRevokeDisclosureTarget] = useState<CourtDisclosureView | null>(null);
  const [revokeDisclosureReason, setRevokeDisclosureReason] = useState('');
  const [revokeDisclosureError, setRevokeDisclosureError] = useState('');

  const [modalSubmitting, setModalSubmitting] = useState(false);
  const anyModalOpen =
    showPartyModal ||
    showChargeModal ||
    showExhibitModal ||
    Boolean(decideExhibitTarget) ||
    showHearingModal ||
    showFilingModal ||
    showDecisionModal ||
    showDisclosureModal ||
    Boolean(revokeDisclosureTarget);

  useDialogAccessibility(anyModalOpen, () => {
    if (!modalSubmitting) {
      setShowPartyModal(false);
      setShowChargeModal(false);
      setShowExhibitModal(false);
      setDecideExhibitTarget(null);
      setShowHearingModal(false);
      setShowFilingModal(false);
      setShowDecisionModal(false);
      setShowDisclosureModal(false);
      setRevokeDisclosureTarget(null);
      setRevokeDisclosureReason('');
      setRevokeDisclosureError('');
    }
  });

  // Permissions & Role Profile
  const canUpdateCourt = !viewAs && hasPermission('court.update', eventId);
  const canAssignParty = !viewAs && hasPermission('court.assign', eventId);
  const canManageCharges = !viewAs && hasPermission('court.charge.manage', eventId);
  const canSubmitExhibit = !viewAs && hasPermission('court.exhibit.submit', eventId);
  const canDecideExhibit = !viewAs && hasPermission('court.exhibit.decide', eventId);
  const canManageHearing = !viewAs && hasPermission('court.hearing.manage', eventId);
  const canCreateFiling = !viewAs && hasPermission('court.filing.create', eventId);
  const canCreateDecision = !viewAs && hasPermission('court.decision.create', eventId);
  const canReadRequests = hasPermission('court.request.read', eventId);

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

  const fetchDisclosures = async () => {
    const request = ++disclosureRequest.current;
    setDisclosureList({ kind: 'loading' });
    const result = await courtApi.listDisclosures(eventId, courtCaseId);
    if (request !== disclosureRequest.current) return;
    if (result.ok && Array.isArray(result.data)) {
      setDisclosureList({ kind: 'ready', rows: result.data });
    } else {
      setDisclosureList({ kind: [401, 403, 404].includes(result.status ?? 0) ? 'denied' : 'unavailable' });
    }
  };

  const fetchCourtCaseDetails = async () => {
    setLoading(true);
    setError(null);
    try {
      const [caseRes] = await Promise.all([
        apiClient.getCourtCase(eventId, courtCaseId),
        fetchDisclosures(),
      ]);
      if (caseRes.ok && caseRes.data) {
        setCourtCase(caseRes.data);
      } else {
        setError(caseRes.error || 'Failed to load court matter details');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (eventId && courtCaseId) {
      void fetchCourtCaseDetails();
    }
  }, [eventId, courtCaseId]);

  useEffect(() => {
    if (!showDisclosureModal) return;
    let active = true;
    void Promise.all([
      apiClient.getUnits(eventId),
      hasPermission('membership.read', eventId)
        ? apiClient.getMemberships(eventId)
        : Promise.resolve({ ok: false, data: [] as MembershipResponse[] }),
    ]).then(([uRes, mRes]) => {
      if (!active) return;
      if (uRes.ok && uRes.data) setUnits(uRes.data.filter((u) => !u.archivedAt));
      if (mRes.ok && mRes.data) setMemberships(mRes.data.filter((m) => m.status === 'ACTIVE'));
    });
    return () => {
      active = false;
    };
  }, [showDisclosureModal, eventId]);

  const handleUpdateStatus = async (status: CourtCaseStatus) => {
    setActionLoading(true);
    setBannerError(null);
    setBannerNotice(null);
    try {
      const res = await apiClient.updateCourtCase(eventId, courtCaseId, { status });
      if (res.ok && res.data) {
        setCourtCase(res.data);
      } else {
        setBannerError(res.error || 'Failed to update matter status');
      }
    } catch (err: unknown) {
      setBannerError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setActionLoading(false);
    }
  };

  const handleExportJson = async () => {
    setBannerError(null);
    const res = await courtApi.getPrintableReport(eventId, courtCaseId);
    if (!res.ok || !isCompleteCourtReport(res.data,eventId,courtCaseId)) {
      setBannerError(tr([401,403,404].includes(res.status ?? 0) ? 'print.unavailable' : 'print.failed'));
      return;
    }
    const payload = buildSanitizedCourtExport(res.data);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${res.data.courtCase.courtCaseNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}-docket.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAddParty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canAssignParty || modalSubmitting || !partyForm.personId.trim()) return;
    setModalSubmitting(true);
    setBannerError(null);
    try {
      const res = await apiClient.addCourtParty(eventId, courtCaseId, {
        partyResourceId: partyForm.personId.trim(),
        partyRole: partyForm.role,
        notes: partyForm.representationNotes.trim() || undefined,
      });
      if (res.ok) {
        setShowPartyModal(false);
        setPartyForm({ personId: '', role: 'ACCUSED', representationNotes: '' });
        void fetchCourtCaseDetails();
      } else {
        setBannerError(res.error || 'Failed to add party');
      }
    } catch (err: unknown) {
      setBannerError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setModalSubmitting(false);
    }
  };

  const handleAddCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageCharges || modalSubmitting) return;
    if (!chargeForm.title.trim() || !chargeForm.description.trim()) {
      setChargeError('Enter both charge title and factual basis.');
      return;
    }
    setChargeError('');
    setModalSubmitting(true);
    try {
      const res = await apiClient.addCourtCharge(eventId, courtCaseId, {
        code: chargeForm.code.trim() || undefined,
        title: chargeForm.title.trim(),
        description: chargeForm.description.trim(),
      });
      if (res.ok) {
        setShowChargeModal(false);
        setChargeForm({ code: '', title: '', description: '' });
        void fetchCourtCaseDetails();
      } else {
        setChargeError(res.error || 'Could not file the charge.');
      }
    } catch {
      setChargeError('Could not file the charge.');
    } finally {
      setModalSubmitting(false);
    }
  };

  const handleUpdateChargeStatus = async (chargeId: string, status: ChargeStatusValue) => {
    setBannerError(null);
    const res = await courtApi.updateChargeStatus(eventId, courtCaseId, chargeId, { status });
    if (res.ok) {
      void fetchCourtCaseDetails();
    } else {
      setBannerError(res.error || 'Could not update charge disposition');
    }
  };

  const handleSubmitExhibit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!exhibitForm.evidenceId.trim()) {
      setExhibitError('Select an authorized evidence item.');
      return;
    }
    setExhibitError('');
    setModalSubmitting(true);
    try {
      const res = await apiClient.submitCourtExhibit(eventId, courtCaseId, {
        evidenceId: exhibitForm.evidenceId.trim(),
        documentId: exhibitForm.documentId.trim() || undefined,
      });
      if (res.ok) {
        setShowExhibitModal(false);
        setExhibitForm({ evidenceId: '', documentId: '' });
        void fetchCourtCaseDetails();
      } else {
        setExhibitError(res.error || 'Failed to submit exhibit');
      }
    } catch (err: unknown) {
      setExhibitError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setModalSubmitting(false);
    }
  };

  const handleConfirmDecideExhibit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decideExhibitTarget || !decideExhibitReason.trim()) return;
    setModalSubmitting(true);
    setBannerError(null);
    try {
      const res = await apiClient.decideCourtExhibit(eventId, courtCaseId, decideExhibitTarget.exhibitId, {
        status: decideExhibitTarget.status,
        decisionReason: decideExhibitReason.trim(),
      });
      if (res.ok) {
        setDecideExhibitTarget(null);
        setDecideExhibitReason('');
        void fetchCourtCaseDetails();
      } else {
        setBannerError(res.error || 'Failed to decide exhibit');
      }
    } catch (err: unknown) {
      setBannerError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setModalSubmitting(false);
    }
  };

  const handleScheduleHearing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hearingForm.title.trim() || !hearingForm.scheduledAt) {
      setHearingError('Title and scheduled time are required.');
      return;
    }
    setHearingError('');
    setModalSubmitting(true);
    try {
      const res = await apiClient.createCourtHearing(eventId, courtCaseId, {
        title: hearingForm.title.trim(),
        scheduledAt: new Date(hearingForm.scheduledAt).toISOString(),
      });
      if (res.ok) {
        setShowHearingModal(false);
        setHearingForm({ title: 'Preliminary Hearing', scheduledAt: '' });
        void fetchCourtCaseDetails();
      } else {
        setHearingError(res.error || 'Failed to schedule hearing');
      }
    } catch (err: unknown) {
      setHearingError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setModalSubmitting(false);
    }
  };

  const handleUpdateHearingStatus = async (hearingId: string, status: HearingStatus) => {
    setBannerError(null);
    try {
      const res = await apiClient.updateCourtHearingStatus(eventId, courtCaseId, hearingId, { status });
      if (res.ok) {
        void fetchCourtCaseDetails();
      } else {
        setBannerError(res.error || 'Failed to update hearing status');
      }
    } catch (err: unknown) {
      setBannerError(err instanceof Error ? err.message : 'Action failed');
    }
  };

  const handleCreateFiling = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!filingForm.documentId.trim()) {
      setFilingError('Select a shared document to file.');
      return;
    }
    setFilingError('');
    setModalSubmitting(true);
    try {
      const res = await apiClient.createCourtFiling(eventId, courtCaseId, {
        documentId: filingForm.documentId.trim(),
        filingType: filingForm.filingType,
      });
      if (res.ok) {
        setShowFilingModal(false);
        setFilingForm({
          documentId: '',
          filingType: roleProfile.allowedFilingTypes[0] || 'MOTION',
        });
        void fetchCourtCaseDetails();
      } else {
        setFilingError(res.error || 'Failed to record filing');
      }
    } catch (err: unknown) {
      setFilingError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setModalSubmitting(false);
    }
  };

  const handleCreateDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreateDecision || modalSubmitting) return;
    if (!decisionForm.decisionType || !decisionForm.summary.trim()) {
      setDecisionError('Choose a decision type and enter the ruling.');
      return;
    }
    setDecisionError('');
    setModalSubmitting(true);
    try {
      const res = await apiClient.createCourtDecision(eventId, courtCaseId, {
        decisionType: decisionForm.decisionType,
        summary: decisionForm.summary.trim(),
        reasoning: decisionForm.reasoning.trim() || undefined,
      });
      if (res.ok) {
        setShowDecisionModal(false);
        setDecisionForm({ decisionType: '', summary: '', reasoning: '' });
        void fetchCourtCaseDetails();
      } else {
        setDecisionError(res.error || 'Could not issue the decision.');
      }
    } catch {
      setDecisionError('Could not issue the decision.');
    } finally {
      setModalSubmitting(false);
    }
  };

  const handleGrantDisclosure = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roleProfile.canGrantDisclosure || modalSubmitting) return;
    if (!disclosureForm.resourceId || !disclosureForm.principalId || disclosureForm.reason.trim().length < 5) {
      setDisclosureError('Select a record, recipient, and enter a reason (min 5 chars).');
      return;
    }
    setDisclosureError('');
    setModalSubmitting(true);
    try {
      const res = await courtApi.grantDisclosure(eventId, courtCaseId, {
        resourceId: disclosureForm.resourceId,
        principalType: disclosureForm.principalType,
        principalId: disclosureForm.principalId,
        reason: disclosureForm.reason.trim(),
      });
      if (res.ok) {
        setShowDisclosureModal(false);
        setDisclosureForm({
          resourceType: 'evidence',
          resourceId: '',
          principalType: 'UNIT',
          principalId: '',
          reason: '',
        });
        setBannerNotice(tr('disclosures.granted'));
        void fetchCourtCaseDetails();
      } else {
        setDisclosureError(res.error || 'Disclosure failed');
      }
    } catch (err: unknown) {
      setDisclosureError(err instanceof Error ? err.message : 'Disclosure failed');
    } finally {
      setModalSubmitting(false);
    }
  };

  const handleRevokeDisclosure = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revokeDisclosureTarget || modalSubmitting) return;
    const trimmedReason = revokeDisclosureReason.trim();
    if (trimmedReason.length < 5 || trimmedReason.length > 1000) {
      setRevokeDisclosureError(tr('disclosures.revokeReasonValidation'));
      return;
    }
    setRevokeDisclosureError('');
    setModalSubmitting(true);
    try {
      const res = await courtApi.revokeDisclosure(eventId, courtCaseId, revokeDisclosureTarget.id, {
        reason: trimmedReason,
      });
      if (res.ok) {
        setRevokeDisclosureTarget(null);
        setRevokeDisclosureReason('');
        setRevokeDisclosureError('');
        setBannerNotice(tr('disclosures.revoked'));
        void fetchCourtCaseDetails();
      } else {
        setRevokeDisclosureError(res.error || 'Revocation failed');
      }
    } catch (err: unknown) {
      setRevokeDisclosureError(err instanceof Error ? err.message : 'Revocation failed');
    } finally {
      setModalSubmitting(false);
    }
  };

  if (loading) {
    return (
      <AppShell
        breadcrumbs={[
          { label: tr('breadcrumb.event'), href: `/events/${eventId}/overview` },
          { label: tr('breadcrumb.court'), href: `/events/${eventId}/court` },
        ]}
      >
        <LoadingState message={tr('docket.loading')} />
      </AppShell>
    );
  }

  if (error || !courtCase) {
    return (
      <AppShell
        breadcrumbs={[
          { label: tr('breadcrumb.event'), href: `/events/${eventId}/overview` },
          { label: tr('breadcrumb.court'), href: `/events/${eventId}/court` },
        ]}
      >
        <ErrorState message={error || 'Legal matter record not found'} onRetry={fetchCourtCaseDetails} />
      </AppShell>
    );
  }

  const isClosed = courtCase.status === 'CLOSED';
  const activeTab = selectedTab === 'requests' && !canReadRequests ? 'overview' : selectedTab;
  const tabs: TabItem[] = [
    { id: 'overview', label: tr('tab.overview'), icon: <Award size={14} /> },
    { id: 'parties', label: tr('tab.parties'), count: courtCase.parties?.length || 0, icon: <Users size={14} /> },
    { id: 'charges', label: tr('tab.charges'), count: courtCase.charges?.length || 0, icon: <AlertTriangle size={14} /> },
    { id: 'exhibits', label: tr('tab.exhibits'), count: courtCase.exhibits?.length || 0, icon: <Folder size={14} /> },
    { id: 'hearings', label: tr('tab.hearings'), count: courtCase.hearings?.length || 0, icon: <Clock size={14} /> },
    { id: 'filings', label: tr('tab.filings'), count: courtCase.filings?.length || 0, icon: <FileText size={14} /> },
    { id: 'decisions', label: tr('tab.decisions'), count: courtCase.decisions?.length || 0, icon: <Gavel size={14} /> },
    { id: 'disclosures', label: tr('tab.disclosures'), count: disclosureList.kind === 'ready' ? disclosures.length : undefined, icon: <Lock size={14} /> },
    ...(canReadRequests ? [{ id: 'requests', label: tr('tab.requests'), icon: <FileText size={14} /> }] : []),
    { id: 'timeline', label: tr('tab.timeline'), icon: <Clock size={14} /> },
  ];

  const material = tabs.filter(t => ['exhibits', 'filings', 'disclosures'].includes(t.id));
  const processTabs = tabs.filter(t => ['parties', 'charges', 'hearings', 'decisions'].includes(t.id));
  const sections: TabItem[] = [
    ...tabs.filter(t => t.id === 'overview'),
    { id: 'material', label: tr('nav.material') },
    { id: 'process', label: tr('nav.process') },
    ...tabs.filter(t => t.id === 'requests' || t.id === 'timeline'),
  ];
  const section = material.some(t => t.id === activeTab) ? 'material'
    : processTabs.some(t => t.id === activeTab) ? 'process' : activeTab;
  const pending = courtCase.exhibits?.filter(e => e.status === 'SUBMITTED').length ?? 0;
  const hearing = courtCase.hearings?.find(h => h.status === 'IN_SESSION')
    ?? courtCase.hearings?.filter(h => h.status === 'SCHEDULED')
      .sort((a,b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt))[0];
  const admitted = courtCase.exhibits?.filter(e => e.status === 'ADMITTED').length ?? 0;
  const selectTab = (next: string) => setActiveTab(next as typeof activeTab);

  return (
    <AppShell
      breadcrumbs={[
        { label: tr('breadcrumb.event'), href: `/events/${eventId}/overview` },
        { label: tr('breadcrumb.court'), href: `/events/${eventId}/court` },
        { label: courtCase.courtCaseNumber, href: `/events/${eventId}/court/${courtCase.id}` },
      ]}
    >
      <div className="workspace-container">
        <RecordHeader
          identifier={courtCase.courtCaseNumber}
          title={courtCase.title}
          status={courtCase.status}
          owningUnit={tr(roleProfile.labelKey)}
          lead={courtCase.originatingCaseNumber ?? null}
          leadLabel={tr('docket.colOrigin')}
          dates={[
            { label: tr('docket.colOpened'), value: formatDate(courtCase.openedAt) },
            ...(courtCase.closedAt ? [{ label: tr('status.CLOSED'), value: formatDate(courtCase.closedAt) }] : []),
          ]}
          actions={
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {workReturnHref && (
                <Link className="btn btn-secondary" href={workReturnHref}>
                  <ArrowLeft size={14} aria-hidden="true" /> {workReturnLabel}
                </Link>
              )}
              <Link className="btn btn-secondary" href={`/events/${eventId}/court`}>
                <ArrowLeft size={14} aria-hidden="true" /> {tr('docket.back')}
              </Link>
              <details>
                <summary className="btn btn-secondary" style={{cursor:'pointer'}}>{tr('nav.outputs')}</summary>
                <div style={{display:'flex',gap:6,flexWrap:'wrap',marginTop:6}}>
              <Link
                className="btn btn-secondary"
                href={`/events/${eventId}/court/${courtCaseId}/print`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <FileText size={14} /> {tr('action.print')}
              </Link>
              <button type="button" className="btn btn-secondary" onClick={() => void handleExportJson()}>
                <Download size={14} /> {tr('action.exportJson')}
              </button>
                </div>
              </details>
            </div>
          }
        />

        {bannerError && (
          <div
            role="alert"
            style={{
              padding: '10px 14px',
              marginBottom: '12px',
              borderRadius: '4px',
              background: 'rgba(239, 68, 68, 0.1)',
              border: '1px solid var(--color-danger)',
              color: 'var(--color-danger)',
              fontSize: '13px',
            }}
          >
            {bannerError}
          </div>
        )}
        {bannerNotice && (
          <div
            role="status"
            style={{
              padding: '10px 14px',
              marginBottom: '12px',
              borderRadius: '4px',
              border: '1px solid var(--border-default)',
              fontSize: '13px',
            }}
          >
            {bannerNotice}
          </div>
        )}

        <RecordTabs tabs={sections} activeTab={section} onChange={next => {
          if (next === section) return;
          if (next === 'material') setActiveTab('exhibits');
          else if (next === 'process') setActiveTab(isClosed || courtCase.status === 'DECIDED' || courtCase.status === 'DELIBERATION'
            ? 'decisions' : courtCase.status === 'ACTIVE' ? 'hearings' : 'parties');
          else selectTab(next);
        }} />
        {(section === 'material' || section === 'process') && (
          <RecordTabs tabs={section === 'material' ? material : processTabs}
            ariaLabel={tr(section === 'material' ? 'nav.material' : 'nav.process')}
            activeTab={activeTab} onChange={selectTab} />
        )}

        <div style={{ marginTop: '16px' }}>
          {activeTab === 'requests' && canReadRequests && (
            <CourtRequestsPanel key={courtCaseId} eventId={eventId} courtCaseId={courtCaseId} requestedId={requestId} />
          )}

          {/* OVERVIEW */}
          {activeTab === 'overview' && (
            <>
            <div style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap',marginBottom:12}}>
              {canDecideExhibit && !isClosed && pending > 0 && (
                <button type="button" className="btn btn-primary" onClick={() => setActiveTab('exhibits')}>
                  {tr('nav.review')} ({pending})
                </button>
              )}
              {canCreateDecision && courtCase.status === 'DELIBERATION' && (
                <button type="button" className="btn btn-primary" onClick={() => setActiveTab('decisions')}>
                  {tr('tab.decisions')}
                </button>
              )}
              {courtCase.status === 'PREPARATION' && canUpdateCourt && (
                <button
                  className="btn btn-primary"
                  onClick={() => handleUpdateStatus('FILED')}
                  disabled={actionLoading}
                >
                  <FileText size={14} style={{ marginRight: '6px' }} />
                  {tr('action.fileCase')}
                </button>
              )}
              {courtCase.status === 'FILED' && canUpdateCourt && (
                <button
                  className="btn btn-primary"
                  onClick={() => handleUpdateStatus('ACTIVE')}
                  disabled={actionLoading}
                >
                  <Play size={14} style={{ marginRight: '6px' }} />
                  {tr('action.openProceeding')}
                </button>
              )}
              {courtCase.status === 'ACTIVE' && canUpdateCourt && (
                <button
                  className="btn btn-secondary"
                  onClick={() => handleUpdateStatus('DELIBERATION')}
                  disabled={actionLoading}
                >
                  <Clock size={14} style={{ marginRight: '6px' }} />
                  {tr('action.beginDeliberation')}
                </button>
              )}
              {courtCase.status === 'DECIDED' && canUpdateCourt && (
                <button
                  className="btn btn-secondary"
                  onClick={() => handleUpdateStatus('CLOSED')}
                  disabled={actionLoading}
                >
                  {tr('action.closeCase')}
                </button>
              )}
              {isClosed && canUpdateCourt && (
                <button
                  className="btn btn-secondary"
                  onClick={() => handleUpdateStatus('ACTIVE')}
                  disabled={actionLoading}
                >
                  {tr('action.reopenCase')}
                </button>
              )}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: '16px' }}>
              <div className="card" style={{ padding: '20px' }}>
                <h3 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--color-text-bright)', marginBottom: '12px' }}>
                  {tr('overview.summaryTitle')}
                </h3>
                <p style={{ fontSize: '14px', color: 'var(--color-text-dim)', lineHeight: 1.6 }}>
                  {courtCase.summary || tr('overview.noSummary')}
                </p>

                {courtCase.originatingCaseId && (
                  <div style={{ marginTop: '20px', padding: '12px', background: 'var(--color-bg-surface)', borderRadius: '4px' }}>
                    <div style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>{tr('docket.colOrigin')}:</div>
                    <Link
                      href={`/events/${eventId}/cases/${courtCase.originatingCaseId}`}
                      className="btn btn-secondary btn-sm"
                      style={{ marginTop: '6px' }}
                    >
                      <Briefcase size={13} style={{ marginRight: '6px' }} />
                      {tr('action.openInvestigation')} {courtCase.originatingCaseNumber}
                    </Link>
                  </div>
                )}
              </div>

              {!isClosed && (hearing || (canManageHearing && courtCase.status === 'ACTIVE')) && (
                <div className="card" style={{padding:20,overflowWrap:'anywhere'}}>
                  <h3 style={{fontSize:15,marginBottom:10}}>{tr('hearings.title')}</h3>
                  {hearing && <>
                    <strong>{hearing.title}</strong>
                    <p style={{marginBlock:8}}>{formatTime(hearing.scheduledAt)} {hearing.locationName}</p>
                    <StatusBadge status={hearing.status} />
                  </>}
                  <div style={{marginTop:10}}>
                    <button className="btn btn-secondary" type="button" onClick={() => {
                      if (hearing) setActiveTab('hearings');
                      else { setHearingError(''); setShowHearingModal(true); }
                    }}>{tr(hearing ? 'nav.openHearings' : 'hearings.schedule')}</button>
                  </div>
                </div>
              )}
            </div>
            <CaseLegalNotes eventId={eventId} targetType="COURT_CASE" targetId={courtCaseId} />
            </>
          )}

          {/* PARTIES */}
          {activeTab === 'parties' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <h3 style={{ fontSize: '16px', fontWeight: 600, color: 'var(--color-text-bright)' }}>{tr('parties.title')}</h3>
                  <p style={{ fontSize: '13px', color: 'var(--color-text-dim)' }}>{tr('parties.subtitle')}</p>
                </div>
                {canAssignParty && !isClosed && (
                  <button className="btn btn-primary" onClick={() => setShowPartyModal(true)}>
                    <Plus size={14} style={{ marginRight: '6px' }} />
                    {tr('parties.add')}
                  </button>
                )}
              </div>

              {courtCase.parties && courtCase.parties.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {courtCase.parties.map((p) => (
                    <div
                      key={p.id}
                      className="card"
                      style={{ padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <Users size={16} style={{ color: 'var(--color-accent-ops)' }} />
                        <div>
                          <div style={{ fontWeight: 600, color: 'var(--color-text-bright)' }}>
                            {formatHumanLabel(null, p.partyName, tr('parties.unnamed'))}
                          </div>
                          {p.notes && (
                            <div style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>{p.notes}</div>
                          )}
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className="badge badge-neutral" style={{ fontSize: '11px', fontWeight: 600 }}>
                          {p.partyRole}
                        </span>
                        {p.partyType && p.partyResourceId && (
                          <Link
                            href={buildCourtResourceHref(eventId, p.partyType, p.partyResourceId)}
                            className="btn btn-secondary btn-sm"
                            aria-label={`${tr('action.openRecord')}: ${formatHumanLabel(null, p.partyName, tr('parties.unnamed'))}`}
                          >
                            <ExternalLink size={12} aria-hidden="true" />
                          </Link>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState title={tr('parties.empty')} description={tr('parties.subtitle')} />
              )}
            </div>
          )}

          {/* CHARGES */}
          {activeTab === 'charges' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <h3 style={{ fontSize: '16px', fontWeight: 600, color: 'var(--color-text-bright)' }}>{tr('charges.title')}</h3>
                  <p style={{ fontSize: '13px', color: 'var(--color-text-dim)' }}>{tr('charges.subtitle')}</p>
                </div>
                {canManageCharges && !isClosed && (
                  <button className="btn btn-primary" onClick={() => { setChargeError(''); setShowChargeModal(true); }}>
                    <Plus size={14} style={{ marginRight: '6px' }} />
                    {tr('charges.add')}
                  </button>
                )}
              </div>

              {courtCase.charges && courtCase.charges.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {courtCase.charges.map((ch) => (
                    <div
                      key={ch.id}
                      className="card"
                      style={{ padding: '14px 16px', borderLeft: '3px solid var(--color-warning)' }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <div>
                          {ch.code && (
                            <span className="badge badge-neutral" style={{ fontSize: '11px', marginRight: '8px' }}>
                              {ch.code}
                            </span>
                          )}
                          <span style={{ fontWeight: 600, color: 'var(--color-text-bright)', fontSize: '15px' }}>
                            {ch.title}
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <StatusBadge status={ch.status} />
                          {roleProfile.canUpdateChargeDisposition && !isClosed && (
                            <select
                              aria-label={`Disposition for ${ch.title}`}
                              className="field-input"
                              style={{ width: 'auto', padding: '3px 8px', fontSize: '12px' }}
                              value={ch.status}
                              onChange={(e) => void handleUpdateChargeStatus(ch.id, e.target.value as ChargeStatusValue)}
                            >
                              <option value="FILED" disabled>FILED</option>
                              {CHARGE_DISPOSITIONS.map((status) => (
                                <option key={status} value={status}>
                                  {status}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      </div>
                      {ch.description && (
                        <div style={{ fontSize: '13px', color: 'var(--color-text-dim)', marginTop: '6px' }}>
                          {ch.description}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState title={tr('charges.empty')} description={tr('charges.subtitle')} />
              )}
            </div>
          )}

          {/* EXHIBITS */}
          {activeTab === 'exhibits' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <h3 style={{ fontSize: '16px', fontWeight: 600, color: 'var(--color-text-bright)' }}>{tr('exhibits.title')}</h3>
                  <p style={{ fontSize: '13px', color: 'var(--color-text-dim)' }}>{tr('nav.admitted')}: {admitted} / {courtCase.exhibits?.length ?? 0}</p>
                </div>
                {canSubmitExhibit && !isClosed && (
                  <button className="btn btn-primary" onClick={() => { setExhibitError(''); setShowExhibitModal(true); }}>
                    <Plus size={14} style={{ marginRight: '6px' }} />
                    {tr('exhibits.submit')}
                  </button>
                )}
              </div>

              {courtCase.exhibits && courtCase.exhibits.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {[...courtCase.exhibits].sort((a,b) => canDecideExhibit && !isClosed
                    ? Number(b.status === 'SUBMITTED') - Number(a.status === 'SUBMITTED') : 0).map((ex) => (
                    <div key={ex.id} className="card" style={{ padding: '14px 16px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <Folder size={16} style={{ color: 'var(--color-accent-ops)' }} />
                          <div>
                            <div style={{ fontWeight: 600, color: 'var(--color-text-bright)' }}>
                              <RecordIdentifier value={ex.exhibitNumber} />{' '}
                              {ex.evidenceNumber && <RecordIdentifier value={ex.evidenceNumber} />}{' '}
                              {ex.evidenceDescription || ex.exhibitNumber}
                            </div>
                            <div style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>
                              {formatTime(ex.proposedAt)} · {tr('exhibits.custodyTransfers')}: {ex.chainOfCustodyCount}
                              {ex.documentTitle ? ` · ${ex.documentTitle}` : ''}
                              {ex.decisionReason ? ` · ${ex.decisionReason}` : ''}
                            </div>
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <StatusBadge status={ex.status} />
                          <Link
                            href={buildCourtResourceHref(eventId, 'evidence', ex.evidenceId)}
                            className="btn btn-secondary btn-sm"
                          >
                            <ExternalLink size={12} style={{ marginRight: '4px' }} />
                            {tr('action.openEvidence')}
                          </Link>
                          {ex.documentId && (
                            <Link
                              href={buildCourtResourceHref(eventId, 'document', ex.documentId)}
                              className="btn btn-secondary btn-sm"
                            >
                              <ExternalLink size={12} style={{ marginRight: '4px' }} />
                              {tr('action.openDocument')}
                            </Link>
                          )}

                          {canDecideExhibit && !isClosed && ex.status === 'SUBMITTED' && (
                            <div style={{ display: 'flex', gap: '6px' }}>
                              <button
                                className="btn btn-secondary btn-sm"
                                onClick={() => {
                                  setDecideExhibitReason('');
                                  setDecideExhibitTarget({
                                    exhibitId: ex.id,
                                    exhibitNumber: ex.exhibitNumber,
                                    status: 'ADMITTED',
                                  });
                                }}
                                style={{ color: 'var(--color-success)' }}
                              >
                                <Check size={13} style={{ marginRight: '4px' }} /> {tr('exhibits.admit')}
                              </button>
                              <button
                                className="btn btn-secondary btn-sm"
                                onClick={() => {
                                  setDecideExhibitReason('');
                                  setDecideExhibitTarget({
                                    exhibitId: ex.id,
                                    exhibitNumber: ex.exhibitNumber,
                                    status: 'EXCLUDED',
                                  });
                                }}
                                style={{ color: 'var(--color-danger)' }}
                              >
                                <Ban size={13} style={{ marginRight: '4px' }} /> {tr('exhibits.exclude')}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState title={tr('exhibits.empty')} description={tr('exhibits.subtitle')} />
              )}
            </div>
          )}

          {/* HEARINGS */}
          {activeTab === 'hearings' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <h3 style={{ fontSize: '16px', fontWeight: 600, color: 'var(--color-text-bright)' }}>{tr('hearings.title')}</h3>
                  <p style={{ fontSize: '13px', color: 'var(--color-text-dim)' }}>{tr('hearings.subtitle')}</p>
                </div>
                {canManageHearing && !isClosed && (
                  <button className="btn btn-primary" onClick={() => { setHearingError(''); setShowHearingModal(true); }}>
                    <Plus size={14} style={{ marginRight: '6px' }} />
                    {tr('hearings.schedule')}
                  </button>
                )}
              </div>

              {courtCase.hearings && courtCase.hearings.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {courtCase.hearings.map((h) => (
                    <div key={h.id} className="card" style={{ padding: '14px 16px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <div>
                          <div style={{ fontWeight: 600, color: 'var(--color-text-bright)' }}>{h.title}</div>
                          <div style={{ fontSize: '12px', color: 'var(--color-text-dim)', marginTop: '2px' }}>
                            {formatTime(h.scheduledAt)}
                            {h.locationName ? ` · ${h.locationName}` : ''}
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <StatusBadge status={h.status} />
                          {canManageHearing && !isClosed && (
                            <div style={{ display: 'flex', gap: '6px' }}>
                              {h.status === 'SCHEDULED' && (
                                <button
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => handleUpdateHearingStatus(h.id, 'IN_SESSION')}
                                >
                                  <Play size={13} style={{ marginRight: '4px' }} /> {tr('hearings.start')}
                                </button>
                              )}
                              {h.status === 'IN_SESSION' && (
                                <button
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => handleUpdateHearingStatus(h.id, 'COMPLETED')}
                                >
                                  <Check size={13} style={{ marginRight: '4px' }} /> {tr('hearings.conclude')}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState title={tr('hearings.empty')} description={tr('hearings.subtitle')} />
              )}
            </div>
          )}

          {/* FILINGS */}
          {activeTab === 'filings' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <h3 style={{ fontSize: '16px', fontWeight: 600, color: 'var(--color-text-bright)' }}>{tr('filings.title')}</h3>
                  <p style={{ fontSize: '13px', color: 'var(--color-text-dim)' }}>{tr('filings.subtitle')}</p>
                </div>
                {canCreateFiling && !isClosed && (
                  <button
                    className="btn btn-primary"
                    onClick={() => {
                      setFilingError('');
                      setFilingForm({
                        documentId: '',
                        filingType: roleProfile.allowedFilingTypes[0] || 'MOTION',
                      });
                      setShowFilingModal(true);
                    }}
                  >
                    <Plus size={14} style={{ marginRight: '6px' }} />
                    {tr('filings.add')}
                  </button>
                )}
              </div>

              {courtCase.filings && courtCase.filings.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {courtCase.filings.map((fil) => (
                    <div key={fil.id} className="card" style={{ padding: '14px 16px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <div>
                          <div style={{ fontWeight: 600, color: 'var(--color-text-bright)' }}>
                            {formatHumanLabel(fil.documentNumber, fil.documentTitle, fil.filingType)}
                          </div>
                          <div style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>
                            {fil.filingType} · {formatTime(fil.filedAt)}
                          </div>
                        </div>
                        <Link href={buildCourtResourceHref(eventId, 'document', fil.documentId)} className="btn btn-secondary btn-sm">
                          <ExternalLink size={12} style={{ marginRight: '4px' }} />
                          {tr('action.openDocument')}
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState title={tr('filings.empty')} description={tr('filings.subtitle')} />
              )}
            </div>
          )}

          {/* DECISIONS */}
          {activeTab === 'decisions' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <h3 style={{ fontSize: '16px', fontWeight: 600, color: 'var(--color-text-bright)' }}>{tr('decisions.title')}</h3>
                  <p style={{ fontSize: '13px', color: 'var(--color-text-dim)' }}>{tr('decisions.subtitle')}</p>
                </div>
                {canCreateDecision && !isClosed && (
                  <button className="btn btn-primary" onClick={() => { setDecisionError(''); setShowDecisionModal(true); }}>
                    <Plus size={14} style={{ marginRight: '6px' }} />
                    {tr('decisions.issue')}
                  </button>
                )}
              </div>

              {courtCase.decisions && courtCase.decisions.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {courtCase.decisions.map((dec) => {
                    const key = `decisions.${dec.decisionType}` as CourtMessageKey;
                    const label = DECISION_OPTIONS.includes(dec.decisionType as DecisionKind) ? tr(key) : dec.decisionType;
                    return (
                      <div
                        key={dec.id}
                        className="card"
                        style={{ padding: '16px', borderLeft: '3px solid var(--color-success)' }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span className="badge badge-success" style={{ fontWeight: 600 }}>
                            {label}
                          </span>
                          <span style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>
                            {formatTime(dec.decidedAt)}
                          </span>
                        </div>
                        <h4 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--color-text-bright)', marginTop: '8px' }}>
                          {dec.summary}
                        </h4>
                        {dec.reasoning && (
                          <div style={{ fontSize: '13px', color: 'var(--color-text-dim)', marginTop: '6px' }}>
                            {dec.reasoning}
                          </div>
                        )}
                        {dec.documentId && (
                          <div style={{ marginTop: '10px' }}>
                            <Link
                              href={buildCourtResourceHref(eventId, 'document', dec.documentId)}
                              className="btn btn-secondary btn-sm"
                            >
                              <ExternalLink size={12} style={{ marginRight: '4px' }} />
                              {tr('action.openDocument')}
                            </Link>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <EmptyState title={tr('decisions.empty')} description={tr('decisions.subtitle')} />
              )}
            </div>
          )}

          {/* CONTROLLED DISCLOSURES */}
          {activeTab === 'disclosures' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <h3 style={{ fontSize: '16px', fontWeight: 600, color: 'var(--color-text-bright)' }}>
                    {tr('disclosures.title')}
                  </h3>
                  <p style={{ fontSize: '13px', color: 'var(--color-text-dim)' }}>{tr('disclosures.subtitle')}</p>
                </div>
                {roleProfile.canGrantDisclosure && !isClosed && (
                  <button
                    className="btn btn-primary"
                    onClick={() => {
                      setDisclosureError('');
                      setShowDisclosureModal(true);
                    }}
                  >
                    <Lock size={14} style={{ marginRight: '6px' }} />
                    {tr('disclosures.grant')}
                  </button>
                )}
              </div>

              {disclosureList.kind === 'loading' ? (
                <LoadingState message={tr('disclosures.loading')} />
              ) : disclosureList.kind === 'denied' ? (
                <ErrorState message={tr('disclosures.denied')} />
              ) : disclosureList.kind === 'unavailable' ? (
                <ErrorState message={tr('disclosures.unavailable')} onRetry={() => void fetchDisclosures()} />
              ) : disclosures.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {disclosures.map((d) => (
                    <div key={d.id} className="card" style={{ padding: '14px 16px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                        <div style={{ flex: '1 1 320px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontWeight: 600, color: 'var(--color-text-bright)' }}>
                            <RecordIdentifier value={d.targetIdentifier} />
                            <span>{d.targetTitle} → {d.principalLabel}</span>
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                padding: '2px 8px',
                                borderRadius: '999px',
                                fontSize: '11px',
                                fontWeight: 600,
                                border: `1px solid ${d.active ? 'var(--status-success)' : 'var(--color-border)'}`,
                                color: d.active ? 'var(--status-success)' : 'var(--color-text-dim)',
                              }}
                            >
                              {d.status === 'HISTORICAL' ? tr('disclosures.statusHistorical') : d.active ? tr('disclosures.statusActive') : tr('disclosures.statusRevoked')}
                            </span>
                          </div>
                          <div style={{ fontSize: '12px', color: 'var(--color-text-dim)', marginTop: '4px' }}>
                            {d.actorDisplayName}
                            {d.actorRoles.length > 0 ? ` (${d.actorRoles.join(', ')})` : ''} · {formatTime(d.disclosedAt)}
                          </div>
                          <div style={{ fontSize: '13px', marginTop: '6px' }}>{d.reason}</div>
                          {!d.active && (d.revokedAt || d.revocationReason) && (
                            <div
                              style={{
                                marginTop: '8px',
                                paddingTop: '8px',
                                borderTop: '1px solid var(--color-border-subtle)',
                                fontSize: '12px',
                                color: 'var(--color-text-dim)',
                              }}
                            >
                              <div>
                                <strong>{tr('disclosures.revokedBy')}:</strong>{' '}
                                {d.revokedByDisplayName || '—'}
                                {d.revokedActorRoles.length > 0 ? ` (${d.revokedActorRoles.join(', ')})` : ''}
                                {d.revokedAt ? ` · ${formatTime(d.revokedAt)}` : ''}
                              </div>
                              {d.revocationReason && (
                                <div style={{ marginTop: '4px', color: 'var(--color-text)' }}>
                                  <strong>{tr('disclosures.revokeReason')}:</strong> {d.revocationReason}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <Link href={d.targetHref} className="btn btn-secondary btn-sm">
                            <ExternalLink size={12} style={{ marginRight: '4px' }} />
                            {tr('action.openRecord')}
                          </Link>
                          {d.active && d.canRevoke && !isClosed && !viewAs && (
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => {
                                setRevokeDisclosureTarget(d);
                                setRevokeDisclosureReason('');
                                setRevokeDisclosureError('');
                              }}
                            >
                              <Ban size={12} style={{ marginRight: '4px' }} />
                              {tr('disclosures.revoke')}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState title={tr('disclosures.empty')} description={tr('disclosures.subtitle')} />
              )}
            </div>
          )}

          {activeTab === 'timeline' && <CourtCaseTimeline eventId={eventId} courtCaseId={courtCaseId} />}
        </div>

        {/* Modal: Add Party */}
        {showPartyModal && canAssignParty && (
          <div className="modal-backdrop" role="presentation">
            <div className="modal-dialog" role="dialog" aria-modal="true" aria-label={tr('parties.add')} style={{ maxWidth: '480px' }}>
              <div className="modal-header">
                <h3 className="modal-title">{tr('parties.add')}</h3>
                <button className="btn btn-ghost btn-sm" onClick={() => setShowPartyModal(false)} style={{ padding: '4px' }}>
                  <X size={16} />
                </button>
              </div>
              <form onSubmit={handleAddParty}>
                <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <ResourcePicker
                    eventId={eventId}
                    value={partyForm.personId}
                    onChange={(value) => setPartyForm((current) => ({ ...current, personId: value }))}
                    types="person"
                    label={tr('tab.parties')}
                    required
                  />
                  <div>
                    <label className="field-label">Role *</label>
                    <select
                      className="field-input"
                      value={partyForm.role}
                      onChange={(e) => setPartyForm({ ...partyForm, role: e.target.value as CourtPartyRole })}
                    >
                      <option value="ACCUSED">ACCUSED</option>
                      <option value="PROSECUTION">PROSECUTION</option>
                      <option value="DEFENCE">DEFENCE</option>
                      <option value="WITNESS">WITNESS</option>
                      <option value="EXPERT">EXPERT</option>
                      <option value="OTHER">OTHER</option>
                    </select>
                  </div>
                  <div>
                    <label className="field-label">{tr('docket.summaryLabel')}</label>
                    <input
                      type="text"
                      className="field-input"
                      value={partyForm.representationNotes}
                      onChange={(e) => setPartyForm({ ...partyForm, representationNotes: e.target.value })}
                    />
                  </div>
                </div>
                <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setShowPartyModal(false)}>
                    {tr('action.cancel')}
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={modalSubmitting}>
                    {modalSubmitting ? tr('action.saving') : tr('parties.add')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal: Add Charge */}
        {showChargeModal && canManageCharges && (
          <div className="modal-backdrop" role="presentation">
            <div className="modal-dialog" role="dialog" aria-modal="true" aria-label={tr('charges.add')} style={{ maxWidth: '480px' }}>
              <div className="modal-header">
                <h3 className="modal-title">{tr('charges.add')}</h3>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={modalSubmitting}
                  aria-label={tr('action.close')}
                  onClick={() => setShowChargeModal(false)}
                >
                  <X size={16} />
                </button>
              </div>
              <form onSubmit={handleAddCharge} aria-busy={modalSubmitting}>
                <div className="modal-body" style={{ display: 'grid', gap: '12px' }}>
                  <div>
                    <label htmlFor="court-charge-title" className="field-label">{tr('charges.fieldTitle')} *</label>
                    <input
                      id="court-charge-title"
                      className="field-input"
                      value={chargeForm.title}
                      onChange={(e) => setChargeForm({ ...chargeForm, title: e.target.value })}
                      maxLength={255}
                      disabled={modalSubmitting}
                      required
                    />
                  </div>
                  <div>
                    <label htmlFor="court-charge-description" className="field-label">{tr('charges.fieldDesc')} *</label>
                    <textarea
                      id="court-charge-description"
                      className="field-input"
                      rows={3}
                      value={chargeForm.description}
                      onChange={(e) => setChargeForm({ ...chargeForm, description: e.target.value })}
                      maxLength={3000}
                      disabled={modalSubmitting}
                      required
                    />
                  </div>
                  <div>
                    <label htmlFor="court-charge-code" className="field-label">{tr('charges.fieldCode')}</label>
                    <input
                      id="court-charge-code"
                      className="field-input"
                      value={chargeForm.code}
                      onChange={(e) => setChargeForm({ ...chargeForm, code: e.target.value })}
                      maxLength={64}
                      disabled={modalSubmitting}
                    />
                  </div>
                  {chargeError && <p role="alert" style={{ color: 'var(--status-danger)' }}>{chargeError}</p>}
                </div>
                <div className="modal-footer">
                  <button type="button" className="btn btn-secondary" disabled={modalSubmitting} onClick={() => setShowChargeModal(false)}>
                    {tr('action.cancel')}
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={modalSubmitting}>
                    {modalSubmitting ? tr('action.saving') : tr('charges.add')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal: Submit Exhibit (UUID-free ResourcePickers for both evidence and optional document) */}
        {showExhibitModal && canSubmitExhibit && (
          <div className="modal-backdrop" role="presentation">
            <div className="modal-dialog" role="dialog" aria-modal="true" aria-label={tr('exhibits.submit')} style={{ maxWidth: '480px' }}>
              <div className="modal-header">
                <h3 className="modal-title">{tr('exhibits.submit')}</h3>
                <button className="btn btn-ghost btn-sm" onClick={() => setShowExhibitModal(false)} style={{ padding: '4px' }}>
                  <X size={16} />
                </button>
              </div>
              <form onSubmit={handleSubmitExhibit}>
                <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <ResourcePicker
                    eventId={eventId}
                    value={exhibitForm.evidenceId}
                    onChange={(value) => setExhibitForm((current) => ({ ...current, evidenceId: value }))}
                    types="evidence"
                    label={tr('tab.exhibits')}
                    required
                  />
                  <ResourcePicker
                    eventId={eventId}
                    value={exhibitForm.documentId}
                    onChange={(value) => setExhibitForm((current) => ({ ...current, documentId: value }))}
                    types="document"
                    label={tr('exhibits.docOptional')}
                  />
                  {exhibitError && <p role="alert" style={{ color: 'var(--status-danger)' }}>{exhibitError}</p>}
                </div>
                <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setShowExhibitModal(false)}>
                    {tr('action.cancel')}
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={modalSubmitting}>
                    {modalSubmitting ? tr('action.saving') : tr('exhibits.submit')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal: Decide Exhibit (replaces browser prompt) */}
        {decideExhibitTarget && canDecideExhibit && (
          <div className="modal-backdrop" role="presentation">
            <div className="modal-dialog" role="dialog" aria-modal="true" aria-label={tr('exhibits.decideTitle')} style={{ maxWidth: '480px' }}>
              <div className="modal-header">
                <h3 className="modal-title">
                  {tr('exhibits.decideTitle')} · {decideExhibitTarget.exhibitNumber} ({decideExhibitTarget.status})
                </h3>
                <button className="btn btn-ghost btn-sm" onClick={() => setDecideExhibitTarget(null)} style={{ padding: '4px' }}>
                  <X size={16} />
                </button>
              </div>
              <form onSubmit={handleConfirmDecideExhibit}>
                <div className="modal-body" style={{ display: 'grid', gap: '12px' }}>
                  <div>
                    <label htmlFor="exhibit-decision-reason" className="field-label">
                      {tr('exhibits.reasonLabel')} *
                    </label>
                    <textarea
                      id="exhibit-decision-reason"
                      className="field-input"
                      rows={3}
                      maxLength={2000}
                      value={decideExhibitReason}
                      onChange={(e) => setDecideExhibitReason(e.target.value)}
                      required
                    />
                  </div>
                </div>
                <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setDecideExhibitTarget(null)}>
                    {tr('action.cancel')}
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={modalSubmitting || !decideExhibitReason.trim()}>
                    {modalSubmitting ? tr('action.saving') : decideExhibitTarget.status}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal: Schedule Hearing */}
        {showHearingModal && canManageHearing && (
          <div className="modal-backdrop" role="presentation">
            <div className="modal-dialog" role="dialog" aria-modal="true" aria-label={tr('hearings.schedule')} style={{ maxWidth: '480px' }}>
              <div className="modal-header">
                <h3 className="modal-title">{tr('hearings.schedule')}</h3>
                <button className="btn btn-ghost btn-sm" onClick={() => setShowHearingModal(false)} style={{ padding: '4px' }}>
                  <X size={16} />
                </button>
              </div>
              <form onSubmit={handleScheduleHearing}>
                <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div>
                    <label className="field-label">{tr('docket.caseTitleLabel')} *</label>
                    <input
                      type="text"
                      className="field-input"
                      value={hearingForm.title}
                      onChange={(e) => setHearingForm({ ...hearingForm, title: e.target.value })}
                      required
                    />
                  </div>
                  <div>
                    <label className="field-label">{tr('hearings.scheduledAt')} *</label>
                    <input
                      type="datetime-local"
                      className="field-input"
                      value={hearingForm.scheduledAt}
                      onChange={(e) => setHearingForm({ ...hearingForm, scheduledAt: e.target.value })}
                      required
                    />
                  </div>
                  {hearingError && <p role="alert" style={{ color: 'var(--status-danger)' }}>{hearingError}</p>}
                </div>
                <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setShowHearingModal(false)}>
                    {tr('action.cancel')}
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={modalSubmitting}>
                    {modalSubmitting ? tr('action.saving') : tr('hearings.schedule')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal: Record Filing (role-separated canonical filing types) */}
        {showFilingModal && canCreateFiling && (
          <div className="modal-backdrop" role="presentation">
            <div className="modal-dialog" role="dialog" aria-modal="true" aria-label={tr('filings.add')} style={{ maxWidth: '480px' }}>
              <div className="modal-header">
                <h3 className="modal-title">{tr('filings.add')}</h3>
                <button className="btn btn-ghost btn-sm" onClick={() => setShowFilingModal(false)} style={{ padding: '4px' }}>
                  <X size={16} />
                </button>
              </div>
              <form onSubmit={handleCreateFiling}>
                <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <ResourcePicker
                    eventId={eventId}
                    value={filingForm.documentId}
                    onChange={(value) => setFilingForm((current) => ({ ...current, documentId: value }))}
                    types="document"
                    label={tr('tab.filings')}
                    required
                  />
                  <div>
                    <label className="field-label">{tr('filings.typeLabel')} *</label>
                    <select
                      className="field-input"
                      value={filingForm.filingType}
                      onChange={(e) => setFilingForm({ ...filingForm, filingType: e.target.value })}
                      required
                    >
                      {roleProfile.allowedFilingTypes.map((ft) => (
                        <option key={ft} value={ft}>
                          {tr(`filingType.${ft}` as CourtMessageKey)}
                        </option>
                      ))}
                    </select>
                  </div>
                  {filingError && <p role="alert" style={{ color: 'var(--status-danger)' }}>{filingError}</p>}
                </div>
                <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setShowFilingModal(false)}>
                    {tr('action.cancel')}
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={modalSubmitting}>
                    {modalSubmitting ? tr('action.saving') : tr('filings.add')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal: Issue Judicial Decision */}
        {showDecisionModal && canCreateDecision && (
          <div className="modal-backdrop" role="presentation">
            <div className="modal-dialog" role="dialog" aria-modal="true" aria-label={tr('decisions.modalTitle')} style={{ maxWidth: '520px' }}>
              <div className="modal-header">
                <h3 className="modal-title">{tr('decisions.modalTitle')}</h3>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={modalSubmitting}
                  aria-label={tr('action.close')}
                  onClick={() => setShowDecisionModal(false)}
                >
                  <X size={16} />
                </button>
              </div>
              <form onSubmit={handleCreateDecision} aria-busy={modalSubmitting}>
                <div className="modal-body" style={{ display: 'grid', gap: '12px' }}>
                  <div>
                    <label htmlFor="court-decision-type" className="field-label">{tr('decisions.title')} *</label>
                    <select
                      id="court-decision-type"
                      className="field-input"
                      value={decisionForm.decisionType}
                      onChange={(e) => setDecisionForm({ ...decisionForm, decisionType: e.target.value as DecisionKind | '' })}
                      disabled={modalSubmitting}
                      required
                    >
                      <option value="">—</option>
                      {DECISION_OPTIONS.map((kind) => (
                        <option key={kind} value={kind}>
                          {tr(`decisions.${kind}` as CourtMessageKey)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="court-decision-ruling" className="field-label">{tr('overview.summaryTitle')} *</label>
                    <textarea
                      id="court-decision-ruling"
                      className="field-input"
                      rows={2}
                      value={decisionForm.summary}
                      onChange={(e) => setDecisionForm({ ...decisionForm, summary: e.target.value })}
                      maxLength={3000}
                      disabled={modalSubmitting}
                      required
                    />
                  </div>
                  <div>
                    <label htmlFor="court-decision-reasoning" className="field-label">{tr('exhibits.reasonLabel')}</label>
                    <textarea
                      id="court-decision-reasoning"
                      className="field-input"
                      rows={4}
                      value={decisionForm.reasoning}
                      onChange={(e) => setDecisionForm({ ...decisionForm, reasoning: e.target.value })}
                      maxLength={10000}
                      disabled={modalSubmitting}
                    />
                  </div>
                  {decisionError && <p role="alert" style={{ color: 'var(--status-danger)' }}>{decisionError}</p>}
                </div>
                <div className="modal-footer">
                  <button type="button" className="btn btn-secondary" disabled={modalSubmitting} onClick={() => setShowDecisionModal(false)}>
                    {tr('action.cancel')}
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={modalSubmitting}>
                    {modalSubmitting ? tr('action.saving') : tr('decisions.issue')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal: Controlled Disclosure */}
        {showDisclosureModal && roleProfile.canGrantDisclosure && (
          <div className="modal-backdrop" role="presentation">
            <div className="modal-dialog" role="dialog" aria-modal="true" aria-label={tr('disclosures.grant')} style={{ maxWidth: '520px' }}>
              <div className="modal-header">
                <h3 className="modal-title">{tr('disclosures.grant')}</h3>
                <button type="button" className="btn btn-ghost btn-sm" disabled={modalSubmitting} onClick={() => setShowDisclosureModal(false)}>
                  <X size={16} />
                </button>
              </div>
              <form onSubmit={handleGrantDisclosure} aria-busy={modalSubmitting}>
                <div className="modal-body" style={{ display: 'grid', gap: '12px' }}>
                  <div>
                    <label className="field-label">{tr('disclosures.resourceType')} *</label>
                    <select
                      className="field-input"
                      value={disclosureForm.resourceType}
                      onChange={(e) =>
                        setDisclosureForm({
                          ...disclosureForm,
                          resourceType: e.target.value as typeof disclosureForm.resourceType,
                          resourceId: '',
                        })
                      }
                    >
                      <option value="evidence">{tr('resourceType.evidence')}</option>
                      <option value="document">{tr('resourceType.document')}</option>
                      <option value="lab_analysis">{tr('resourceType.lab_analysis')}</option>
                      <option value="forensic_analysis">{tr('resourceType.forensic_analysis')}</option>
                    </select>
                  </div>
                  <ResourcePicker
                    eventId={eventId}
                    value={disclosureForm.resourceId}
                    onChange={(value) => setDisclosureForm((cur) => ({ ...cur, resourceId: value }))}
                    types={disclosureForm.resourceType}
                    label={tr('requests.linkedRecord')}
                    required
                  />
                  <div>
                    <label className="field-label">{tr('disclosures.recipientType')} *</label>
                    <select
                      className="field-input"
                      value={disclosureForm.principalType}
                      onChange={(e) =>
                        setDisclosureForm({
                          ...disclosureForm,
                          principalType: e.target.value as 'UNIT' | 'USER',
                          principalId: '',
                        })
                      }
                    >
                      <option value="UNIT">{tr('disclosures.recipientTeam')}</option>
                      {memberships.length > 0 && <option value="USER">{tr('disclosures.recipientUser')}</option>}
                    </select>
                  </div>
                  <div>
                    <label className="field-label">
                      {disclosureForm.principalType === 'UNIT' ? tr('disclosures.recipientTeam') : tr('disclosures.recipientUser')} *
                    </label>
                    <select
                      className="field-input"
                      value={disclosureForm.principalId}
                      onChange={(e) => setDisclosureForm({ ...disclosureForm, principalId: e.target.value })}
                      required
                    >
                      <option value="">—</option>
                      {disclosureForm.principalType === 'UNIT'
                        ? units.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name}
                            </option>
                          ))
                        : memberships.map((m) => (
                            <option key={m.userId} value={m.userId}>
                              {m.user?.displayName || m.user?.email || tr('disclosures.unnamedParticipant')}
                            </option>
                          ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="disclosure-reason" className="field-label">{tr('disclosures.reason')} *</label>
                    <textarea
                      id="disclosure-reason"
                      className="field-input"
                      rows={3}
                      minLength={5}
                      maxLength={1000}
                      value={disclosureForm.reason}
                      onChange={(e) => setDisclosureForm({ ...disclosureForm, reason: e.target.value })}
                      required
                    />
                  </div>
                  {disclosureError && <p role="alert" style={{ color: 'var(--status-danger)' }}>{disclosureError}</p>}
                </div>
                <div className="modal-footer">
                  <button type="button" className="btn btn-secondary" disabled={modalSubmitting} onClick={() => setShowDisclosureModal(false)}>
                    {tr('action.cancel')}
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={modalSubmitting}>
                    {modalSubmitting ? tr('action.saving') : tr('disclosures.grant')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal: Revoke Individual Controlled Disclosure */}
        {revokeDisclosureTarget && !viewAs && (
          <div className="modal-backdrop" role="presentation">
            <div className="modal-dialog" role="dialog" aria-modal="true" aria-label={tr('disclosures.revokeConfirmTitle')} aria-describedby="revoke-disclosure-desc" style={{ maxWidth: '520px' }}>
              <div className="modal-header">
                <h3 id="revoke-disclosure-title" className="modal-title">
                  {tr('disclosures.revokeConfirmTitle')}
                </h3>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-label={tr('action.cancel')}
                  disabled={modalSubmitting}
                  onClick={() => {
                    setRevokeDisclosureTarget(null);
                    setRevokeDisclosureReason('');
                    setRevokeDisclosureError('');
                  }}
                >
                  <X size={16} />
                </button>
              </div>
              <form onSubmit={handleRevokeDisclosure} aria-busy={modalSubmitting}>
                <div className="modal-body" style={{ display: 'grid', gap: '12px' }}>
                  <p id="revoke-disclosure-desc" style={{ fontSize: '13px', color: 'var(--color-text-dim)', margin: 0 }}>
                    {tr('disclosures.revokeConfirmDescription')}
                  </p>
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: '6px',
                      background: 'var(--color-surface-elevated)',
                      border: '1px solid var(--color-border-subtle)',
                      fontSize: '13px',
                      display: 'grid',
                      gap: '4px',
                    }}
                  >
                    <div>
                      <strong>{tr('disclosures.revokeTarget')}:</strong>{' '}
                      <RecordIdentifier value={revokeDisclosureTarget.targetIdentifier} /> {revokeDisclosureTarget.targetTitle}
                    </div>
                    <div>
                      <strong>{tr('disclosures.revokeRecipient')}:</strong> {revokeDisclosureTarget.principalLabel}
                    </div>
                  </div>
                  <div>
                    <label htmlFor="revoke-disclosure-reason" className="field-label">
                      {tr('disclosures.revokeReason')} *
                    </label>
                    <textarea
                      id="revoke-disclosure-reason"
                      className="field-input"
                      rows={3}
                      minLength={5}
                      maxLength={1000}
                      value={revokeDisclosureReason}
                      onChange={(e) => setRevokeDisclosureReason(e.target.value)}
                      aria-describedby="revoke-disclosure-reason-hint"
                      required
                    />
                    <div
                      id="revoke-disclosure-reason-hint"
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: '11px',
                        color: 'var(--color-text-dim)',
                        marginTop: '4px',
                      }}
                    >
                      <span>{tr('disclosures.revokeReasonHint')}</span>
                      <span>{revokeDisclosureReason.trim().length}/1000</span>
                    </div>
                  </div>
                  {revokeDisclosureError && (
                    <p role="alert" style={{ color: 'var(--status-danger)', margin: 0, fontSize: '13px' }}>
                      {revokeDisclosureError}
                    </p>
                  )}
                </div>
                <div className="modal-footer">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={modalSubmitting}
                    onClick={() => {
                      setRevokeDisclosureTarget(null);
                      setRevokeDisclosureReason('');
                      setRevokeDisclosureError('');
                    }}
                  >
                    {tr('action.cancel')}
                  </button>
                  <button type="submit" className="btn btn-danger" disabled={modalSubmitting}>
                    {modalSubmitting ? tr('action.saving') : tr('disclosures.revokeConfirmAction')}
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
