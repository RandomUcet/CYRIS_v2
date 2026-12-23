'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { AppShell } from '@/components/layout/AppShell';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import { useUnsavedDraft } from '@/hooks/useUnsavedDraft';
import { RecordHeader } from '@/components/common/RecordHeader';
import { RecordTabs } from '@/components/common/RecordTabs';
import { RecordInspector } from '@/components/common/RecordInspector';
import { RecordIdentifier, StatusBadge, PriorityBadge } from '@/components/common/Badges';
import { TimelineView } from '@/components/common/TimelineView';
import { RelationshipGraph } from '@/components/common/RelationshipGraph';
import type { CaseWorkspaceLink } from '@cyris/contracts';
import { getRelationshipsCopy, relationshipTypeLabel } from '@/lib/investigation-copy';
import { relationshipRecordHref } from '@/lib/relationship-routing';
import { caseListHref, evidenceHrefFromCase } from '@/lib/case-list-location';
import { DataTable, Column } from '@/components/common/DataTable';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { CaseLegalNotes } from '@/components/legal/CaseLegalNotes';
import {
  Briefcase,
  AlertTriangle,
  FolderOpen,
  Share2,
  Clock,
  User,
  Shield,
  Layers,
  Edit2,
  Plus,
  ArrowRight,
  FileText,
  Activity,
  CheckCircle2,
  Printer,
  X,
  Sparkles,
} from 'lucide-react';
import { SummarizeCaseModal } from '@/components/intelligence/SummarizeCaseModal';
import { WritingAssistModal } from '@/components/intelligence/WritingAssistModal';

export default function CaseDetailPage() {
  const params = useParams();
  const router = useRouter();
  const eventId = params.eventId as string;
  const caseId = params.caseId as string;
  const searchParams = useSearchParams();
  const returnHref = caseListHref(eventId, searchParams);
  const { hasPermission, viewAs } = useAuth();
  const { formatTime, locale } = usePreferences();
  const cs = locale === 'cs';
  const tr = (c: string, e: string, d: string, p: string) =>
    locale === 'cs' ? c : locale === 'de' ? d : locale === 'pl' ? p : e;
  const caseListLabel = { cs: 'Případy', en: 'Cases', de: 'Fälle', pl: 'Sprawy' }[locale];
  const returnLabel = { cs: 'Zpět na případy', en: 'Back to Cases', de: 'Zurück zu den Fällen', pl: 'Wróć do spraw' }[locale];
  const relationshipCopy = getRelationshipsCopy(locale);

  const [activeTab, setActiveTab] = useState<'overview' | 'timeline' | 'evidence' | 'relations'>('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [caseData, setCaseData] = useState<any>(null);
  const [timelineItems, setTimelineItems] = useState<any[]>([]);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [timelineError, setTimelineError] = useState<string | null>(null);

  // Inspector toggle
  const [inspectorOpen, setInspectorOpen] = useState(false);
  useEffect(() => {
    // At narrow widths RecordInspector is a modal overlay; don't cover the case on entry.
    setInspectorOpen(window.matchMedia('(min-width: 1025px)').matches);
  }, []);

  // Edit Case Modal
  const [showEditModal, setShowEditModal] = useState(false);
  const [editStatus, setEditStatus] = useState('OPEN');
  const [editPriority, setEditPriority] = useState('MEDIUM');
  const [editDescription, setEditDescription] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const draftRestoredRef = useRef(false);

  const isCaseDraftDirty = Boolean(
    caseData &&
      (editStatus !== (caseData.status || 'OPEN') ||
        editPriority !== (caseData.priority || 'MEDIUM') ||
        editDescription !== (caseData.summary || ''))
  );

  const { hasRestoredDraft: hasCaseDraft, clearDraft: clearCaseDraft } = useUnsavedDraft({
    storageKey: `case-edit:${eventId}:${caseId}`,
    value: { status: editStatus, priority: editPriority, description: editDescription },
    isDirty: isCaseDraftDirty,
    onRestore: (saved: { status?: string; priority?: string; description?: string }) => {
      draftRestoredRef.current = true;
      if (saved.status) setEditStatus(saved.status);
      if (saved.priority) setEditPriority(saved.priority);
      if (typeof saved.description === 'string') setEditDescription(saved.description);
    },
  });

  // Add Relationship Modal
  const [showRelModal, setShowRelModal] = useState(false);
  const [targetResourceId, setTargetResourceId] = useState('');
  const [relType, setRelType] = useState('RELATED_TO');
  const [addingRel, setAddingRel] = useState(false);
  const [relError, setRelError] = useState<string | null>(null);
  const [unitNames, setUnitNames] = useState<Record<string, string>>({});
  const [memberNames, setMemberNames] = useState<Record<string, string>>({});
  const [relSourceKind, setRelSourceKind] = useState<'registry' | 'operational'>('registry');
  const [registrySearchQuery, setRegistrySearchQuery] = useState('');
  const [registrySearchResults, setRegistrySearchResults] = useState<Array<{ id: string; label: string; type: string; identifier: string | null }>>([]);
  const [registrySearchLoading, setRegistrySearchLoading] = useState(false);
  const [registrySearchError, setRegistrySearchError] = useState<string | null>(null);
  const [selectedRegistryLabel, setSelectedRegistryLabel] = useState('');
  const [relationshipCandidates, setRelationshipCandidates] = useState<Array<{ id: string; label: string; type: string }>>([]);

  // CYRIS Intelligence Modals
  const [showSummarizeModal, setShowSummarizeModal] = useState(false);
  const [showWritingAssistModal, setShowWritingAssistModal] = useState(false);

  const canUpdate = !viewAs && hasPermission('case.update', eventId);
  const canLink = !viewAs && hasPermission('registry.relationship.manage', eventId);

  useDialogAccessibility(showEditModal || showRelModal, () => {
    if (!savingEdit && !addingRel) {
      setShowEditModal(false);
      setShowRelModal(false);
      setEditError(null);
      setRelError(null);
    }
  });

  useEffect(() => {
    if (!eventId) return;
    let active = true;
    void Promise.all([
      apiClient.getUnits(eventId).catch(() => null),
      apiClient.getMemberships(eventId).catch(() => null),
    ]).then(([unitsRes, membersRes]) => {
      if (!active) return;
      if (unitsRes?.ok && Array.isArray(unitsRes.data)) {
        const map: Record<string, string> = {};
        for (const u of unitsRes.data as any[]) {
          if (u?.id && u?.name) map[u.id] = u.name;
        }
        setUnitNames(map);
      }
      if (membersRes?.ok && Array.isArray(membersRes.data)) {
        const map: Record<string, string> = {};
        for (const m of membersRes.data as any[]) {
          const uid = m?.userId || m?.user?.id;
          const label = m?.user?.displayName || m?.displayName || m?.user?.email;
          if (uid && label) map[uid] = label;
        }
        setMemberNames(map);
      }
    });
    return () => { active = false; };
  }, [eventId]);

  const fetchCaseDetails = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getCaseWorkspace(eventId, caseId);
      if (res.ok && res.data) {
        const workspace = res.data;
        setCaseData({
          ...workspace.case,
          evidence: workspace.related?.evidence ?? [],
          incident: workspace.related?.incidents?.[0] ?? null,
          incidents: workspace.related?.incidents ?? [],
          entities: workspace.related?.entities ?? [],
          tasks: workspace.related?.tasks ?? [],
          labAnalyses: workspace.related?.labAnalyses ?? [],
          forensicAnalyses: workspace.related?.forensicAnalyses ?? [],
          relationshipGraph: workspace.relationshipGraph,
          allowedTransitions: workspace.allowedTransitions ?? [],
          recentActivity: workspace.recentActivity ?? [],
        });
        if (!draftRestoredRef.current) {
          setEditStatus(workspace.case.status || 'OPEN');
          setEditPriority(workspace.case.priority || 'MEDIUM');
          setEditDescription(workspace.case.summary || '');
        }
      } else {
        setError(res.error || 'Failed to load case');
      }
    } catch (err: any) {
      setError(err.message || 'Network error');
    } finally {
      setLoading(false);
    }
  };

  const fetchTimeline = async () => {
    setTimelineLoading(true);
    setTimelineError(null);
    try {
      const res = await apiClient.getCaseTimeline(caseId);
      if (res.ok && res.data) {
        setTimelineItems(Array.isArray(res.data) ? res.data : (res.data.items ?? []));
      } else if (res.status === 403) {
        setTimelineItems([]);
        setTimelineError(tr(
          'Nemáte oprávnění zobrazit časovou osu tohoto případu.',
          'You do not have permission to view this case timeline.',
          'Sie haben keine Berechtigung, die Zeitachse dieses Falls anzuzeigen.',
          'Nie masz uprawnień do przeglądania osi czasu tej sprawy.',
        ));
      } else {
        setTimelineItems([]);
        setTimelineError(res.error || 'Timeline could not be loaded.');
      }
    } catch (err: any) {
      setTimelineItems([]);
      setTimelineError(err.message || 'Timeline could not be loaded.');
    } finally {
      setTimelineLoading(false);
    }
  };

  useEffect(() => {
    if (eventId && caseId) {
      fetchCaseDetails();
    }
  }, [eventId, caseId]);

  useEffect(() => {
    if (caseId && (activeTab === 'timeline' || activeTab === 'overview')) {
      fetchTimeline();
    }
  }, [caseId, activeTab]);

  useEffect(() => {
    if (!showRelModal || !eventId) return;
    Promise.all([
      apiClient.getIncidents(eventId),
      apiClient.getEvidence(eventId),
    ]).then((results) => {
      const [incidents, evidence] = results;
      const candidates: Array<{ id: string; label: string; type: string }> = [];
      const add = (result: any, type: string, identifier: string, title: string) => {
        if (!result.ok || !Array.isArray(result.data)) return;
        result.data.forEach((item: any) => candidates.push({
          id: item.id,
          type,
          label: `${item[identifier] ? `${item[identifier]} — ` : ''}${item[title] || item.displayName || item.name || item.label}`,
        }));
      };
      add(incidents, 'Incident', 'incidentNumber', 'title');
      add(evidence, 'Evidence', 'evidenceNumber', 'title');
      setRelationshipCandidates(candidates);
    }).catch(() => setRelationshipCandidates([]));
  }, [showRelModal, eventId]);

  useEffect(() => {
    if (!showRelModal || relSourceKind !== 'registry' || !eventId) return;
    const trimmed = registrySearchQuery.trim();
    setRegistrySearchError(null);
    if (trimmed.length < 2) {
      setRegistrySearchResults([]);
      setRegistrySearchLoading(false);
      return;
    }
    const controller = new AbortController();
    setRegistrySearchLoading(true);
    const timer = window.setTimeout(() => {
      void apiClient
        .searchRegistryRecords(eventId, trimmed, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return;
          if (res.ok && res.data) {
            setRegistrySearchResults(
              res.data
                .filter((item) => item.eventId === eventId)
                .map((item) => ({
                  id: item.id,
                  label: item.label,
                  type: item.entityType,
                  identifier: item.identifier,
                }))
            );
          } else {
            setRegistrySearchResults([]);
            setRegistrySearchError(res.error || 'Registry search failed');
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setRegistrySearchResults([]);
            setRegistrySearchError('Registry search failed');
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setRegistrySearchLoading(false);
        });
    }, 220);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [showRelModal, relSourceKind, eventId, registrySearchQuery]);

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canUpdate || savingEdit) return;
    setSavingEdit(true);
    setEditError(null);
    try {
      const res = await apiClient.updateCase(eventId, caseId, {
        status: editStatus,
        priority: editPriority,
        summary: editDescription,
      });
      if (res.ok) {
        draftRestoredRef.current = false;
        clearCaseDraft();
        setShowEditModal(false);
        setEditError(null);
        fetchCaseDetails();
      } else {
        setEditError(res.error || (cs ? 'Úpravu případu se nepodařilo uložit.' : 'Update failed.'));
      }
    } catch (err: any) {
      setEditError(err.message || (cs ? 'Chyba sítě.' : 'Update failed.'));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleAddRelationship = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canLink || !targetResourceId.trim() || addingRel) return;
    setAddingRel(true);
    setRelError(null);
    try {
      const res = await apiClient.createRelationship(caseId, {
        targetResourceId: targetResourceId.trim(),
        relationshipType: relType,
      });
      if (res.ok) {
        setShowRelModal(false);
        setTargetResourceId('');
        setRegistrySearchQuery('');
        setRegistrySearchResults([]);
        setSelectedRegistryLabel('');
        setRelError(null);
        fetchCaseDetails();
      } else {
        setRelError(res.error || (cs ? 'Vazbu se nepodařilo vytvořit.' : 'Failed to create relationship.'));
      }
    } catch (err: any) {
      setRelError(err.message || (cs ? 'Chyba sítě.' : 'Failed to create relationship.'));
    } finally {
      setAddingRel(false);
    }
  };

  if (loading) {
    return (
      <AppShell
        breadcrumbs={[
          { label: tr('Operace', 'Operations', 'Einsatzbereich', 'Operacje'), href: `/events/${eventId}/overview` },
          { label: caseListLabel, href: returnHref },
          { label: tr('Načítání…', 'Loading...', 'Wird geladen...', 'Wczytywanie...') },
        ]}
      >
        <div style={{ padding: '40px' }}>
          <LoadingState message={tr('Načítám pracovní prostor případu…', 'Retrieving operational case workspace...', 'Fallbereich wird geladen...', 'Wczytywanie przestrzeni sprawy...')} />
        </div>
      </AppShell>
    );
  }

  if (error || !caseData) {
    return (
      <AppShell
        breadcrumbs={[
          { label: tr('Operace', 'Operations', 'Einsatzbereich', 'Operacje'), href: `/events/${eventId}/overview` },
          { label: caseListLabel, href: returnHref },
          { label: tr('Chyba', 'Error', 'Fehler', 'Błąd') },
        ]}
      >
        <div style={{ padding: '40px' }}>
          <ErrorState message={error || tr('Případ nenalezen', 'Case not found', 'Fall nicht gefunden', 'Nie znaleziono sprawy')} onRetry={fetchCaseDetails} />
        </div>
      </AppShell>
    );
  }

  const linkedIncident = caseData.incident;
  const linkedEvidence = caseData.evidence || [];
  const linkedLabAnalyses: any[] = caseData.labAnalyses || [];
  const linkedForensicAnalyses: any[] = caseData.forensicAnalyses || [];
  const resultsForEvidence = (evId: string) => {
    const out: Array<{ id: string; kind: 'lab' | 'forensics'; number: string; status: string; receiptStatus?: string | null; revId?: string | null; revNum?: number | null; unit?: string | null }> = [];
    for (const r of linkedLabAnalyses) {
      if (Array.isArray(r.evidenceIds) && r.evidenceIds.includes(evId)) {
        out.push({ id: r.id, kind: 'lab', number: r.analysisNumber, status: r.status, receiptStatus: r.receiptStatus, revId: r.latestRevisionId, revNum: r.latestRevisionNumber, unit: r.assignedUnitName });
      }
    }
    for (const r of linkedForensicAnalyses) {
      if (Array.isArray(r.evidenceIds) && r.evidenceIds.includes(evId)) {
        out.push({ id: r.id, kind: 'forensics', number: r.analysisNumber, status: r.status, receiptStatus: r.receiptStatus, revId: r.latestRevisionId, revNum: r.latestRevisionNumber, unit: r.assignedUnitName });
      }
    }
    return out;
  };
  const receiptChipText = (rs?: string | null) =>
    rs === 'AWAITING_RECEIPT' ? tr('Čeká na převzetí', 'Awaiting receipt', 'Wartet auf Übernahme', 'Oczekuje na odbiór')
    : rs === 'ACKNOWLEDGED' ? tr('Převzato', 'Acknowledged', 'Übernommen', 'Odebrano')
    : rs === 'LEGACY_UNTRACKED' ? tr('Převzetí neevidováno', 'Not recorded', 'Nicht erfasst', 'Niezaewidencjonowano')
    : null;
  const relationships: CaseWorkspaceLink[] | undefined = caseData.relationshipGraph;
  const specialistLinks = (relationships ?? []).filter((rel) =>
    ['lab_analysis', 'forensic_analysis', 'court_case', 'medical_encounter'].includes(
      rel.target.type.toLowerCase()
    )
  );
  const owningUnitLabel =
    caseData.owningUnitName ||
    (caseData.owningUnitId ? unitNames[caseData.owningUnitId] : undefined) ||
    tr('Vyšetřovací tým', 'Investigation unit', 'Ermittlungsteam', 'Zespół dochodzeniowy');
  const leadUserLabel =
    caseData.leadUserDisplayName ||
    (caseData.leadUserId ? memberNames[caseData.leadUserId] : undefined) ||
    tr('Nepřiděleno', 'Unassigned', 'Nicht zugewiesen', 'Nieprzypisano');

  const evidenceColumns: Column<any>[] = [
    {
      header: tr('Identifikátor', 'Identifier', 'Kennung', 'Identyfikator'),
      accessor: (item) => <RecordIdentifier id={item.evidenceNumber || item.id} prefix="" />,
      width: '130px',
    },
    {
      header: tr('Název a popis', 'Title & Summary', 'Titel & Zusammenfassung', 'Tytuł i opis'),
      accessor: (item) => {
        const resLinks = resultsForEvidence(item.id);
        return (
          <div style={{ display: 'grid', gap: '4px' }}>
            <span style={{ fontWeight: 600, color: 'var(--color-text-main)' }}>{item.title}</span>
            {item.summary && (
              <div style={{ fontSize: '11px', color: 'var(--color-text-dim)' }}>{item.summary}</div>
            )}
            {resLinks.length > 0 && (
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '2px' }}>
                {resLinks.map((rl) => {
                  const chip = receiptChipText(rl.receiptStatus);
                  const href = `/events/${eventId}/${rl.kind}/${rl.id}${rl.revId ? `?revision=${rl.revId}` : ''}`;
                  return (
                    <Link
                      key={`${rl.kind}:${rl.id}`}
                      href={href}
                      onClick={(e) => e.stopPropagation()}
                      style={{
                        fontSize: '11px',
                        fontWeight: 600,
                        padding: '1px 7px',
                        borderRadius: '3px',
                        border: `1px solid ${rl.receiptStatus === 'AWAITING_RECEIPT' ? 'var(--accent-primary)' : 'var(--border-default)'}`,
                        background: rl.receiptStatus === 'AWAITING_RECEIPT' ? 'var(--accent-subtle)' : 'var(--bg-surface)',
                        color: rl.receiptStatus === 'AWAITING_RECEIPT' ? 'var(--accent-primary)' : 'var(--text-primary)',
                        textDecoration: 'none',
                      }}
                    >
                      {rl.number}{rl.revNum ? ` v${rl.revNum}` : ''}{chip ? ` · ${chip}` : ` · ${rl.status}`}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        );
      },
    },
    {
      header: tr('Typ', 'Type', 'Typ', 'Typ'),
      accessor: (item) => <span className="badge badge-neutral">{item.type}</span>,
      width: '110px',
    },
    {
      header: tr('Stav', 'Status', 'Status', 'Status'),
      accessor: (item) => <StatusBadge status={item.status} />,
      width: '110px',
    },
    {
      header: tr('Akce', 'Actions', 'Aktionen', 'Akcje'),
      accessor: (item) => (
        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }} onClick={(e) => e.stopPropagation()}>
          <Link
            href={`/events/${eventId}/evidence/${item.id}`}
            className="btn btn-secondary"
            style={{ padding: '3px 8px', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
          >
            {tr('Otevřít', 'Inspect', 'Prüfen', 'Otwórz')} <ArrowRight size={12} />
          </Link>
          <Link
            href={`/events/${eventId}/lab?evidenceId=${item.id}`}
            className="btn btn-ghost"
            style={{ padding: '3px 6px', fontSize: '11px' }}
            title={tr('Odeslat do laboratoře', 'Send to lab', 'An Labor senden', 'Wyślij do lab.')}
          >
            {tr('Lab', 'Lab', 'Labor', 'Lab')}
          </Link>
          <Link
            href={`/events/${eventId}/forensics?evidenceId=${item.id}`}
            className="btn btn-ghost"
            style={{ padding: '3px 6px', fontSize: '11px' }}
            title={tr('Odeslat digitální forenzice', 'Send to forensics', 'An Forensik senden', 'Wyślij do krym.')}
          >
            {tr('Forenzika', 'Forensics', 'Forensik', 'Krym.')}
          </Link>
        </div>
      ),
      width: '210px',
    },
  ];

  return (
    <AppShell
      breadcrumbs={[
        { label: tr('Operace', 'Operations', 'Einsatzbereich', 'Operacje'), href: `/events/${eventId}/overview` },
        { label: caseListLabel, href: returnHref },
        { label: caseData.caseNumber || caseData.id },
      ]}
    >
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        {/* Record Header */}
        <RecordHeader
          identifier={caseData.caseNumber || caseData.id}
          title={caseData.title}
          status={<StatusBadge status={caseData.status} />}
          priority={<PriorityBadge priority={caseData.priority} />}
          owningUnit={owningUnitLabel}
          lead={leadUserLabel}
          actions={
            <div style={{ display: 'flex', gap: '8px' }}>
              <Link href={returnHref} className="btn btn-ghost" style={{ fontSize: '12px' }}>
                {returnLabel}
              </Link>
              <Link
                href={`/events/${eventId}/cases/${caseId}/print`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary"
                style={{ fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
              >
                <Printer size={13} />
                {locale === 'cs' ? 'Tisk / PDF' : locale === 'de' ? 'Druck / PDF' : locale === 'pl' ? 'Druk / PDF' : 'Print / PDF'}
              </Link>
              <button
                onClick={() => setInspectorOpen(!inspectorOpen)}
                className={`btn ${inspectorOpen ? 'btn-secondary' : 'btn-ghost'}`}
                style={{ fontSize: '12px' }}
                title={tr('Přepnout boční panel', 'Toggle Context Inspector', 'Detailansicht umschalten', 'Przełącz panel szczegółów')}
              >
                <Layers size={13} style={{ marginRight: '4px' }} />
                {inspectorOpen
                  ? tr('Skrýt detail', 'Hide Inspector', 'Details ausblenden', 'Ukryj szczegóły')
                  : tr('Zobrazit detail', 'Show Inspector', 'Details einblenden', 'Pokaż szczegóły')}
              </button>
              <button
                type="button"
                onClick={() => setShowSummarizeModal(true)}
                className="btn btn-secondary"
                style={{ fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                title={tr('Shrnout fakta případu, souvislosti a nálezy pomocí CYRIS Intelligence', 'Synthesize case facts, correlations, and lab findings using CYRIS Intelligence', 'Fallfakten und Befunde mit CYRIS Intelligence zusammenfassen', 'Podsumuj fakty i ustalenia sprawy za pomocą CYRIS Intelligence')}
              >
                <FileText size={13} style={{ color: 'var(--color-accent)' }} />
                {tr('Shrnout případ', 'Summarize Case', 'Fall zusammenfassen', 'Podsumuj sprawę')}
              </button>
              {canUpdate && (
                <button
                  onClick={() => setShowEditModal(true)}
                  className="btn btn-secondary"
                  style={{ fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                >
                  <Edit2 size={13} />
                  {tr('Upravit případ', 'Modify Case', 'Fall bearbeiten', 'Edytuj sprawę')}
                </button>
              )}
            </div>
          }
        />

        {/* Local Navigation Tabs */}
        <RecordTabs
          tabs={[
            { id: 'overview', label: tr('Přehled', 'Overview', 'Übersicht', 'Przegląd'), icon: <Briefcase size={14} /> },
            { id: 'timeline', label: tr('Časová osa', 'Timeline', 'Zeitachse', 'Oś czasu'), count: timelineItems.length, icon: <Clock size={14} /> },
            { id: 'evidence', label: tr('Důkazy', 'Evidence', 'Beweismittel', 'Dowody'), count: linkedEvidence.length, icon: <FolderOpen size={14} /> },
            { id: 'relations', label: relationshipCopy.breadcrumbPage, count: relationships?.length, icon: <Share2 size={14} /> },
          ]}
          activeTab={activeTab}
          onChange={(tab) => setActiveTab(tab as any)}
        />

        {/* Workbench Body with Adaptive Inspector */}
        <div style={{ flex: 1, display: 'flex', position: 'relative', overflow: 'hidden' }}>
          {/* Main Workspace Area */}
          <div
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: '20px 24px',
            }}
          >
            {hasCaseDraft && canUpdate && !showEditModal && (
              <div className="draft-notice" role="status">
                <span>
                  {locale === 'cs'
                    ? 'Byly obnoveny neuložené úpravy tohoto případu.'
                    : locale === 'de'
                      ? 'Nicht gespeicherte Falländerungen wurden wiederhergestellt.'
                      : locale === 'pl'
                        ? 'Przywrócono niezapisane zmiany w tej sprawie.'
                        : 'Unsaved edits were restored for this case.'}
                </span>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ minHeight: '26px', fontSize: '11px', padding: '2px 8px' }}
                    onClick={() => setShowEditModal(true)}
                  >
                    {locale === 'cs' ? 'Otevřít koncept' : locale === 'de' ? 'Entwurf öffnen' : locale === 'pl' ? 'Otwórz szkic' : 'Open draft'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ minHeight: '26px', fontSize: '11px', padding: '2px 8px' }}
                    onClick={() => {
                      draftRestoredRef.current = false;
                      clearCaseDraft();
                      setEditStatus(caseData.status || 'OPEN');
                      setEditPriority(caseData.priority || 'MEDIUM');
                      setEditDescription(caseData.summary || '');
                    }}
                  >
                    {locale === 'cs' ? 'Zahodit koncept' : locale === 'de' ? 'Verwerfen' : locale === 'pl' ? 'Odrzuć' : 'Discard draft'}
                  </button>
                </div>
              </div>
            )}
            {/* OVERVIEW TAB */}
            {activeTab === 'overview' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '28px', maxWidth: '960px' }}>
                <CaseLegalNotes eventId={eventId} targetType="INVESTIGATION_CASE" targetId={caseId} />

                {/* Summary & Operational Context */}
                <div>
                  <div className="cyris-section-header">
                    <span className="cyris-section-title">
                      <span className="cyris-signal-marker" />
                      {tr('Shrnutí a operační kontext', 'Summary & Operational Context', 'Zusammenfassung & Einsatzkontext', 'Podsumowanie i kontekst operacyjny')}
                    </span>
                  </div>
                  <div
                    style={{
                      fontSize: '13px',
                      color: 'var(--text-primary)',
                      lineHeight: '1.6',
                      whiteSpace: 'pre-wrap',
                    }}
                  >
                    {caseData.summary || tr('K tomuto případu není uveden operační popis.', 'No operational summary provided for this case.', 'Keine operative Zusammenfassung für diesen Fall angegeben.', 'Brak opisu operacyjnego dla tej sprawy.')}
                  </div>
                </div>

                {/* Operational Assignments */}
                <div>
                  <div className="cyris-section-header">
                    <span className="cyris-section-title">
                      <span className="cyris-signal-marker" />
                      {tr('Operační přiřazení', 'Operational Assignments', 'Zuständigkeiten', 'Przydziały operacyjne')}
                    </span>
                  </div>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                      gap: '16px',
                      fontSize: '12px',
                    }}
                  >
                    <div>
                      <div style={{ color: 'var(--text-muted)', marginBottom: '2px', fontSize: '11px' }}>
                        {cs ? 'Vedoucí vyšetřování' : 'Investigative Lead'}
                      </div>
                      <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                        {leadUserLabel}
                      </div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--text-muted)', marginBottom: '2px', fontSize: '11px' }}>
                        {cs ? 'Odpovědná jednotka' : 'Owning Unit'}
                      </div>
                      <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                        {owningUnitLabel}
                      </div>
                    </div>
                    {caseData.classification && (
                      <div>
                        <div style={{ color: 'var(--text-muted)', marginBottom: '2px', fontSize: '11px' }}>
                          {cs ? 'Klasifikace' : 'Classification'}
                        </div>
                        <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                          {caseData.classification}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Connected Trigger Incident */}
                {linkedIncident && (
                  <div>
                    <div className="cyris-section-header">
                      <span className="cyris-section-title">
                        <span className="cyris-signal-marker" />
                        Connected Trigger Incident
                      </span>
                      <Link
                        href={`/events/${eventId}/incidents/${linkedIncident.id}`}
                        style={{
                          fontSize: '11px',
                          color: 'var(--text-muted)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                        }}
                      >
                        View Incident <ArrowRight size={11} />
                      </Link>
                    </div>
                    <div className="workspace-sheet">
                      <div className="workspace-row">
                        <div style={{ minWidth: '90px' }}>
                          <RecordIdentifier id={linkedIncident.incidentNumber || linkedIncident.id} prefix="" />
                        </div>
                        <div style={{ flex: 1, fontWeight: 600, color: 'var(--text-primary)' }}>
                          {linkedIncident.title}
                        </div>
                        <StatusBadge status={linkedIncident.status} />
                      </div>
                    </div>
                  </div>
                )}

                {/* Secured Evidence Items */}
                <div>
                  <div className="cyris-section-header">
                    <span className="cyris-section-title">
                      <span className="cyris-signal-marker" />
                      {tr('Zajištěné důkazy', 'Secured Evidence Items', 'Gesicherte Beweismittel', 'Zabezpieczone dowody')} ({linkedEvidence.length})
                    </span>
                    <button
                      onClick={() => setActiveTab('evidence')}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'var(--text-muted)',
                        fontSize: '11px',
                        cursor: 'pointer',
                      }}
                    >
                      {tr('Všechny položky →', 'All Items →', 'Alle Einträge →', 'Wszystkie pozycje →')}
                    </button>
                  </div>
                  <div className="workspace-sheet">
                    {linkedEvidence.length === 0 ? (
                      <div style={{ padding: '14px', fontSize: '12px', color: 'var(--text-dim)' }}>
                        {tr('K tomuto případu nejsou připojeny žádné fyzické ani digitální důkazy.', 'No physical or digital evidence attached to this case.', 'Diesem Fall sind keine physischen oder digitalen Beweismittel zugeordnet.', 'Do tej sprawy nie dołączono żadnych dowodów fizycznych ani cyfrowych.')}
                      </div>
                    ) : (
                      linkedEvidence.slice(0, 5).map((e: any) => {
                        const resLinks = resultsForEvidence(e.id);
                        return (
                          <div key={e.id} className="workspace-row" style={{ flexWrap: 'wrap' }}>
                            <div style={{ minWidth: '90px' }}>
                              <RecordIdentifier id={e.evidenceNumber || e.id} prefix="" />
                            </div>
                            <div style={{ flex: 1, fontSize: '12px', color: 'var(--text-primary)', fontWeight: 500, display: 'grid', gap: '3px' }}>
                              <Link href={evidenceHrefFromCase(eventId, e.id, caseId, searchParams)} style={{ color: 'inherit', textDecoration: 'none' }}>
                                {e.title}
                              </Link>
                              {resLinks.length > 0 && (
                                <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
                                  {resLinks.map((rl) => {
                                    const chip = receiptChipText(rl.receiptStatus);
                                    return (
                                      <Link
                                        key={`${rl.kind}:${rl.id}`}
                                        href={`/events/${eventId}/${rl.kind}/${rl.id}${rl.revId ? `?revision=${rl.revId}` : ''}`}
                                        style={{
                                          fontSize: '11px',
                                          fontWeight: 600,
                                          padding: '1px 6px',
                                          borderRadius: '3px',
                                          border: `1px solid ${rl.receiptStatus === 'AWAITING_RECEIPT' ? 'var(--accent-primary)' : 'var(--border-default)'}`,
                                          background: rl.receiptStatus === 'AWAITING_RECEIPT' ? 'var(--accent-subtle)' : 'var(--bg-surface)',
                                          color: rl.receiptStatus === 'AWAITING_RECEIPT' ? 'var(--accent-primary)' : 'var(--text-primary)',
                                          textDecoration: 'none',
                                        }}
                                      >
                                        {rl.number}{rl.revNum ? ` v${rl.revNum}` : ''}{chip ? ` · ${chip}` : ` · ${rl.status}`}
                                      </Link>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                            <StatusBadge status={e.status} />
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                <div>
                  <div className="cyris-section-header">
                    <span className="cyris-section-title">
                      <span className="cyris-signal-marker" />
                      {tr('Navázané odborné a soudní záznamy', 'Related Specialist & Court Records', 'Verknüpfte Fach- & Gerichtsakten', 'Powiązane akta specjalistyczne i sądowe')} ({specialistLinks.length})
                    </span>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <Link href={`/events/${eventId}/forensics`} className="btn btn-secondary">
                        {tr('Digitální forenzika', 'Digital Forensics', 'Digitale Forensik', 'Kryminalistyka cyfrowa')}
                      </Link>
                      <Link href={`/events/${eventId}/lab`} className="btn btn-secondary">
                        {tr('Laboratoř', 'Laboratory', 'Labor', 'Laboratorium')}
                      </Link>
                    </div>
                  </div>
                  <div className="workspace-sheet">
                    {specialistLinks.length === 0 ? (
                      <div style={{ padding: '14px', fontSize: '12px', color: 'var(--text-dim)' }}>
                        {tr('Zatím nejsou propojeny žádné forenzní, laboratorní ani soudní záznamy.', 'No forensic, laboratory, medical, or court records linked yet.', 'Noch keine Forensik-, Labor-, Medizin- oder Gerichtsakten verknüpft.', 'Brak powiązanych akt kryminalistycznych, laboratoryjnych, medycznych lub sądowych.')}
                      </div>
                    ) : (
                      specialistLinks.slice(0, 8).map((rel) => {
                        const targetHref = relationshipRecordHref(eventId, rel.target);
                        return (
                          <div key={rel.id} className="workspace-row">
                            <span className="badge badge-neutral">{rel.target.type.toUpperCase()}</span>
                            <div style={{ flex: 1, fontWeight: 500 }}>
                              {rel.target.identifier ? `${rel.target.identifier} · ` : ''}
                              {rel.target.title}
                            </div>
                            {targetHref && (
                              <Link href={targetHref} className="btn btn-secondary">
                                {tr('Otevřít', 'Open', 'Öffnen', 'Otwórz')} <ArrowRight size={12} />
                              </Link>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                <div>
                  <div className="cyris-section-header">
                    <span className="cyris-section-title">
                      <span className="cyris-signal-marker" />
                      {tr('Úkoly případu', 'Case Tasks', 'Fallaufgaben', 'Zadania sprawy')} ({(caseData.tasks || []).length})
                    </span>
                    <Link href={`/events/${eventId}/tasks?sourceResourceId=${caseId}`} className="btn btn-secondary">
                      <Plus size={13} /> {tr('Vytvořit úkol', 'Create Task', 'Aufgabe erstellen', 'Utwórz zadanie')}
                    </Link>
                  </div>
                  <div className="workspace-sheet">
                    {(caseData.tasks || []).length === 0 ? (
                      <div style={{ padding: '14px', fontSize: '12px', color: 'var(--text-dim)' }}>
                        {tr('Z tohoto případu nebyly vytvořeny žádné úkoly.', 'No tasks have been created from this case.', 'Für diesen Fall wurden keine Aufgaben erstellt.', 'Nie utworzono żadnych zadań dla tej sprawy.')}
                      </div>
                    ) : (
                      caseData.tasks.slice(0, 5).map((task: any) => (
                        <div key={task.id} className="workspace-row">
                          <RecordIdentifier id={task.taskNumber || task.id} prefix="" />
                          <div style={{ flex: 1, fontWeight: 500 }}>{task.title}</div>
                          <StatusBadge status={task.status} />
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div>
                  <div className="cyris-section-header">
                    <span className="cyris-section-title">
                      <span className="cyris-signal-marker" />
                      {tr('Související subjekty', 'Related Entities', 'Verknüpfte Einträge', 'Powiązane podmioty')} ({(caseData.entities || []).length})
                    </span>
                  </div>
                  <div className="workspace-sheet">
                    {(caseData.entities || []).length === 0 ? (
                      <div style={{ padding: '14px', fontSize: '12px', color: 'var(--text-dim)' }}>
                        {tr('K tomuto případu nejsou připojeny žádné záznamy z registrů.', 'No registry entities are linked to this case.', 'Diesem Fall sind keine Registereinträge zugeordnet.', 'Do tej sprawy nie przypisano żadnych podmiotów z rejestru.')}
                      </div>
                    ) : (
                      caseData.entities.slice(0, 8).map((entity: any) => (
                        <div key={entity.id} className="workspace-row">
                          <span className="badge badge-neutral">{entity.resourceType}</span>
                          <div style={{ flex: 1, fontWeight: 500 }}>{entity.title}</div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Recent Case Activity */}
                <div>
                  <div className="cyris-section-header">
                    <span className="cyris-section-title">
                      <span className="cyris-signal-marker" />
                      {tr('Nedávná aktivita případu', 'Recent Case Activity', 'Letzte Fallaktivität', 'Ostatnia aktywność w sprawie')}
                    </span>
                    <button
                      onClick={() => setActiveTab('timeline')}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'var(--text-muted)',
                        fontSize: '11px',
                        cursor: 'pointer',
                      }}
                    >
                      {tr('Celá chronologie →', 'Full Chronology →', 'Vollständige Chronik →', 'Pełna chronologia →')}
                    </button>
                  </div>
                  {timelineLoading ? (
                    <div style={{ padding: '14px', fontSize: '12px', color: 'var(--text-dim)' }}>
                      {tr('Načítám časovou osu…', 'Loading activity spine...', 'Aktivitätsverlauf wird geladen...', 'Ładowanie osi aktywności...')}
                    </div>
                  ) : timelineError ? (
                    <ErrorState message={timelineError} onRetry={fetchTimeline} />
                  ) : timelineItems.length === 0 ? (
                    <div style={{ padding: '14px', fontSize: '12px', color: 'var(--text-dim)' }}>
                      {tr('Pro tento případ zatím není zaznamenána žádná aktivita.', 'No activity recorded for this case yet.', 'Für diesen Fall liegt noch keine Aktivität vor.', 'Brak zarejestrowanej aktywności dla tej sprawy.')}
                    </div>
                  ) : (
                    <TimelineView items={timelineItems.slice(0, 4)} />
                  )}
                </div>
              </div>
            )}

            {/* TIMELINE TAB */}
            {activeTab === 'timeline' && (
              <div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '16px',
                  }}
                >
                  <div style={{ fontSize: '13px', color: 'var(--color-text-dim)' }}>
                    Aggregated operational events, evidence custody transfers, and actions recorded for Case{' '}
                    <strong style={{ color: 'var(--color-text-main)' }}>{caseData.caseNumber}</strong>.
                  </div>
                  <button
                    onClick={fetchTimeline}
                    className="btn btn-secondary"
                    style={{ fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                  >
                    Refresh Timeline
                  </button>
                </div>

                {timelineLoading ? (
                  <LoadingState message="Reconstructing case activity spine..." />
                ) : timelineError ? (
                  <ErrorState message={timelineError} onRetry={fetchTimeline} />
                ) : (
                  <TimelineView items={timelineItems} />
                )}
              </div>
            )}

            {/* EVIDENCE TAB */}
            {activeTab === 'evidence' && (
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
                    Physical and digital evidence registered and secured within this investigation.
                  </div>
                  <Link
                    href={`/events/${eventId}/evidence?caseId=${caseId}`}
                    className="btn btn-primary"
                    style={{ fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                  >
                    <Plus size={14} /> Register Evidence
                  </Link>
                </div>

                {linkedEvidence.length === 0 ? (
                  <EmptyState
                    title="No evidence attached"
                    description="No evidence has been linked to this case yet."
                    actionLabel="Register Evidence"
                    onAction={() => router.push(`/events/${eventId}/evidence?caseId=${caseId}`)}
                  />
                ) : (
                  <div
                    style={{
                      background: 'var(--color-bg-surface)',
                      border: '1px solid var(--color-border-subtle)',
                      borderRadius: 'var(--radius-md)',
                      overflow: 'hidden',
                    }}
                  >
                    <DataTable
                      columns={evidenceColumns}
                      data={linkedEvidence}
                      keyExtractor={(item) => item.id}
                      onRowClick={(item) => router.push(evidenceHrefFromCase(eventId, item.id, caseId, searchParams))}
                    />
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
                    {relationshipCopy.subtitle}
                  </div>
                  {canLink && (
                    <button
                      onClick={() => { setRelError(null); setShowRelModal(true); }}
                      className="btn btn-primary"
                      style={{ fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                    >
                      <Plus size={14} /> Add Relationship
                    </button>
                  )}
                </div>

                {relationships?.length ? (
                  <>
                    <ul aria-label={relationshipCopy.listView} style={{ margin: '0 0 14px', paddingInlineStart: '20px', overflowWrap: 'anywhere' }}>
                      {relationships.map(({ id, target, relationshipType }) => {
                        const recordHref = relationshipRecordHref(eventId, target);
                        const href = recordHref && target.type.toLowerCase() === 'evidence'
                          ? evidenceHrefFromCase(eventId, target.id, caseId, searchParams)
                          : recordHref;
                        const title = [target.identifier, target.title].filter(Boolean).join(' · ');
                        return (
                          <li key={id} style={{ marginBottom: '6px' }}>
                            {href ? <Link href={href}>{title}</Link> : <span>{title}</span>}
                            {' · '}{relationshipTypeLabel(locale, relationshipType)}
                          </li>
                        );
                      })}
                    </ul>
                    <RelationshipGraph
                      eventId={eventId}
                      centerResourceId={caseId}
                      relationships={relationships}
                      currentResourceTitle={caseData.title}
                      currentResourceType="CASE"
                      height="540px"
                    />
                  </>
                ) : relationships ? (
                  <EmptyState title={relationshipCopy.emptyTitle} description={relationshipCopy.emptyNone} />
                ) : (
                  <ErrorState message={relationshipCopy.caseLinksUnavailable} onRetry={fetchCaseDetails} />
                )}
              </div>
            )}
          </div>

          {/* Contextual Right Inspector */}
          <RecordInspector
            title={cs ? 'Detail případu' : 'Case Context & Controls'}
            isOpen={inspectorOpen}
            onClose={() => setInspectorOpen(false)}
            rows={[
              { label: cs ? 'Číslo případu' : 'Case Identifier', value: caseData.caseNumber || caseData.id, copyable: true },
              { label: cs ? 'Aktuální stav' : 'Current Status', value: <StatusBadge status={caseData.status} /> },
              { label: cs ? 'Priorita' : 'Priority Level', value: <PriorityBadge priority={caseData.priority} /> },
              { label: cs ? 'Odpovědná jednotka' : 'Owning Unit', value: owningUnitLabel },
              { label: cs ? 'Vedoucí vyšetřování' : 'Lead Investigator', value: leadUserLabel },
              { label: cs ? 'Založeno' : 'Opened At', value: formatTime(caseData.createdAt) },
              { label: cs ? 'Poslední úprava' : 'Last Modified', value: formatTime(caseData.updatedAt || caseData.createdAt) },
            ]}
            actions={
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {canUpdate && (
                  <button
                    onClick={() => { setEditError(null); setShowEditModal(true); }}
                    className="btn btn-secondary"
                    style={{ width: '100%', justifyContent: 'center' }}
                  >
                    {cs ? 'Upravit údaje případu' : 'Edit Case Metadata'}
                  </button>
                )}
                {canLink && (
                  <button
                    onClick={() => { setRelError(null); setShowRelModal(true); }}
                    className="btn btn-secondary"
                    style={{ width: '100%', justifyContent: 'center' }}
                  >
                    {cs ? 'Propojit další záznam' : 'Link Another Resource'}
                  </button>
                )}
              </div>
            }
          />
        </div>

        {/* Modal: Edit Case */}
        {showEditModal && (
          <div
            className="dialog-overlay"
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
              className="dialog-surface"
              role="dialog"
              aria-modal="true"
              aria-label={cs ? 'Upravit případ' : 'Modify Case'}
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
                  <Edit2 size={15} color="var(--color-accent-ops)" />
                  <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-main)' }}>
                    Modify Case {caseData.caseNumber}
                  </span>
                </div>
                <button
                  onClick={() => setShowEditModal(false)}
                  style={{ background: 'none', border: 'none', color: 'var(--color-text-dim)', cursor: 'pointer' }}
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleSaveEdit} className="dialog-body" style={{ padding: '18px' }}>
                {editError && (
                  <div role="alert" style={{ marginBottom: '12px', padding: '8px 10px', borderRadius: 4, border: '1px solid var(--status-danger)', background: 'var(--status-danger-bg)', color: 'var(--status-danger)', fontSize: 12 }}>
                    {editError}
                  </div>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                      Status
                    </label>
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value)}
                      className="select-field"
                      style={{ width: '100%' }}
                    >
                      {(caseData.allowedTransitions?.length
                        ? caseData.allowedTransitions
                        : ['OPEN', 'INVESTIGATING', 'PENDING', 'REFERRED', 'CLOSED', 'ARCHIVED']
                      ).map((status: string) => (
                        <option key={status} value={status}>{status.replace('_', ' ')}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                      Priority
                    </label>
                    <select
                      value={editPriority}
                      onChange={(e) => setEditPriority(e.target.value)}
                      className="select-field"
                      style={{ width: '100%' }}
                    >
                      <option value="LOW">Low</option>
                      <option value="MEDIUM">Medium</option>
                      <option value="HIGH">High</option>
                      <option value="CRITICAL">Critical</option>
                    </select>
                  </div>
                </div>

                <div style={{ marginBottom: '18px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                    <label style={{ fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)' }}>
                      Summary
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowWritingAssistModal(true)}
                      className="btn btn-secondary"
                      style={{ fontSize: '11px', padding: '2px 8px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                    >
                      <Sparkles size={11} style={{ color: 'var(--color-accent)' }} />
                      Assist Writing
                    </button>
                  </div>
                  <textarea
                    rows={4}
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    className="input-field"
                    style={{ width: '100%', resize: 'vertical' }}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setShowEditModal(false)}
                    className="btn btn-secondary"
                    disabled={savingEdit}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={savingEdit}>
                    {savingEdit ? 'Updating...' : 'Save Changes'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal: Add Relationship */}
        {showRelModal && canLink && (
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
              aria-label={cs ? 'Propojit záznam' : 'Establish Graph Link'}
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
                    Establish Graph Link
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
                <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
                  <button
                    type="button"
                    className={`btn ${relSourceKind === 'registry' ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => {
                      setRelSourceKind('registry');
                      setTargetResourceId('');
                      setSelectedRegistryLabel('');
                    }}
                    style={{ fontSize: '12px' }}
                  >
                    Registry Record
                  </button>
                  <button
                    type="button"
                    className={`btn ${relSourceKind === 'operational' ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => {
                      setRelSourceKind('operational');
                      setTargetResourceId('');
                      setSelectedRegistryLabel('');
                    }}
                    style={{ fontSize: '12px' }}
                  >
                    Incident / Evidence
                  </button>
                </div>

                {relSourceKind === 'registry' ? (
                  <div style={{ marginBottom: '14px' }}>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                      Search registry record *
                    </label>
                    {targetResourceId && selectedRegistryLabel ? (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                          padding: '8px 10px',
                          border: '1px solid var(--color-border-subtle)',
                          borderRadius: 'var(--radius-sm)',
                          background: 'var(--color-bg-panel)',
                          fontSize: '12px',
                        }}
                      >
                        <span>{selectedRegistryLabel}</span>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => {
                            setTargetResourceId('');
                            setSelectedRegistryLabel('');
                          }}
                        >
                          Change
                        </button>
                      </div>
                    ) : (
                      <>
                        <input
                          type="text"
                          value={registrySearchQuery}
                          onChange={(e) => setRegistrySearchQuery(e.target.value)}
                          placeholder="Type at least 2 characters (name, plate, identifier)..."
                          className="input-field"
                          style={{ width: '100%' }}
                        />
                        {registrySearchLoading && (
                          <div style={{ fontSize: '11px', color: 'var(--color-text-dim)', marginTop: '4px' }}>
                            Searching registry...
                          </div>
                        )}
                        {registrySearchError && (
                          <div role="alert" style={{ fontSize: '11px', color: 'var(--color-danger)', marginTop: '4px' }}>
                            {registrySearchError}
                          </div>
                        )}
                        {!registrySearchLoading && !registrySearchError && registrySearchQuery.trim().length >= 2 && registrySearchResults.length === 0 && (
                          <div style={{ fontSize: '11px', color: 'var(--color-text-dim)', marginTop: '4px' }}>
                            No matching registry records.
                          </div>
                        )}
                        {registrySearchResults.length > 0 && (
                          <div
                            role="listbox"
                            aria-label="Registry search results"
                            style={{
                              marginTop: '6px',
                              maxHeight: '180px',
                              overflowY: 'auto',
                              border: '1px solid var(--color-border-subtle)',
                              borderRadius: 'var(--radius-sm)',
                              background: 'var(--color-bg-panel)',
                            }}
                          >
                            {registrySearchResults.map((item) => (
                              <button
                                key={item.id}
                                type="button"
                                role="option"
                                aria-selected={false}
                                onClick={() => {
                                  setTargetResourceId(item.id);
                                  setSelectedRegistryLabel(
                                    `${item.type}${item.identifier ? ` · ${item.identifier}` : ''} — ${item.label}`
                                  );
                                  setRegistrySearchResults([]);
                                }}
                                style={{
                                  display: 'block',
                                  width: '100%',
                                  textAlign: 'left',
                                  padding: '8px 10px',
                                  background: 'transparent',
                                  border: 0,
                                  borderBottom: '1px solid var(--color-border-subtle)',
                                  color: 'var(--color-text-main)',
                                  cursor: 'pointer',
                                  fontSize: '12px',
                                }}
                              >
                                <strong>{item.label}</strong>
                                <span style={{ display: 'block', fontSize: '11px', color: 'var(--color-text-dim)' }}>
                                  {item.type}{item.identifier ? ` · ${item.identifier}` : ''}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                ) : (
                  <div style={{ marginBottom: '14px' }}>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                      Related resource *
                    </label>
                    <select
                      required
                      value={targetResourceId}
                      onChange={(e) => setTargetResourceId(e.target.value)}
                      className="select-field"
                      style={{ width: '100%' }}
                    >
                      <option value="">Select a resource</option>
                      {relationshipCandidates.map((candidate) => (
                        <option key={candidate.id} value={candidate.id}>
                          {candidate.type} — {candidate.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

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
                    <option value="INVESTIGATES">{relationshipTypeLabel(locale, 'INVESTIGATES')}</option>
                    <option value="AFFECTS">{relationshipTypeLabel(locale, 'AFFECTS')}</option>
                    <option value="SUSPECT_IN">{relationshipTypeLabel(locale, 'SUSPECT_IN')}</option>
                    <option value="VICTIM_OF">{relationshipTypeLabel(locale, 'VICTIM_OF')}</option>
                    <option value="USED_IN">{relationshipTypeLabel(locale, 'USED_IN')}</option>
                    <option value="COMMUNICATED_WITH">{relationshipTypeLabel(locale, 'COMMUNICATED_WITH')}</option>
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

        {/* CYRIS Intelligence Modals */}
        <SummarizeCaseModal
          isOpen={showSummarizeModal}
          onClose={() => setShowSummarizeModal(false)}
          caseId={caseId}
          caseNumber={caseData.caseNumber || caseData.id}
          onApplySummary={async (newSummary) => {
            setEditDescription(newSummary);
            setCaseData((prev: any) => ({ ...prev, summary: newSummary }));
            try {
              await apiClient.updateCase(eventId, caseId, { summary: newSummary });
            } catch (err) {
              console.error('Failed to persist applied summary:', err);
            }
          }}
        />

        <WritingAssistModal
          isOpen={showWritingAssistModal}
          onClose={() => setShowWritingAssistModal(false)}
          initialText={editDescription}
          onApply={(improved) => setEditDescription(improved)}
          fieldLabel="Case Summary"
          context="case_summary"
        />
      </div>
    </AppShell>
  );
}
