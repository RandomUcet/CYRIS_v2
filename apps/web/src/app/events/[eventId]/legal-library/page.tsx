'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { apiClient } from '@/lib/api-client';
import type {
  LegalSourceInput,
  LegalCorpusCoverageSummary,
  LegalCatalogActItem,
  LegalActVersionItem,
  LegalProvisionRecord,
  LegalUnifiedBrowseResult,
  LegalVersionCompareResult,
  LegalResearchResult,
  LegalResearchNote,
  LegalNoteCitation,
} from '@cyris/contracts';
import { getLegalLibraryCopy, type LegalLibraryCopy } from './legal-library-copy';
import styles from './legal-library.module.css';

const resourceIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function attachedCaseHref(eventId: string, note: LegalResearchNote): string | null {
  if (!note.targetId || !resourceIdPattern.test(note.targetId) || !resourceIdPattern.test(note.id)) return null;
  const area = note.targetType === 'COURT_CASE' ? 'court' :
    note.targetType === 'INVESTIGATION_CASE' ? 'cases' : null;
  return area ? `/events/${encodeURIComponent(eventId)}/${area}/${note.targetId}#legal-note-${note.id}` : null;
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function highlightMatches(text: string, query: string): (string | JSX.Element)[] | string {
  const terms = query
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/^§+/, '').trim())
    .filter((t) => t.length >= 2)
    .slice(0, 6);
  if (terms.length === 0) return text;
  const regex = new RegExp(`(${terms.map(escapeRegExp).join('|')})`, 'gi');
  const parts = text.split(regex);
  if (parts.length <= 1) return text;
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark key={idx} className={styles.highlightMark}>
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

interface ParsedLegalRef {
  kind: 'SECTION' | 'ACT';
  label: string;
  act?: string;
  provision?: string;
}

function extractRelatedRefs(p: LegalProvisionRecord): ParsedLegalRef[] {
  const seen = new Set<string>();
  const refs: ParsedLegalRef[] = [];
  const push = (ref: ParsedLegalRef) => {
    const key = `${ref.kind}:${ref.act ?? ''}:${ref.provision ?? ref.label}`;
    if (seen.has(key) || refs.length >= 10) return;
    seen.add(key);
    refs.push(ref);
  };

  // Explicit cross-references from the official corpus
  for (const raw of p.crossReferenceIds) {
    const actMatch = raw.match(/(\d{1,5}\/\d{4})/);
    if (actMatch && actMatch[1] !== p.act) {
      push({ kind: 'ACT', label: `${actMatch[1]} Sb.`, act: actMatch[1] });
    } else if (raw.trim()) {
      push({ kind: 'SECTION', label: raw.trim(), provision: raw.trim() });
    }
  }

  // In-text Czech statutory citations: "č. 40/2009 Sb." or "141/1961 Sb."
  const actRegex = /\b(\d{1,5}\/\d{4})\s*Sb\./g;
  for (const m of p.text.matchAll(actRegex)) {
    const actNum = m[1];
    if (actNum && actNum !== p.act) {
      push({ kind: 'ACT', label: `${actNum} Sb.`, act: actNum });
    }
  }

  // In-text same-act provision references: "§ 230", "§ 205a"
  const secRegex = /§\s*(\d+[a-z]?)/gi;
  const ownNorm = p.provision.replace(/\s+/g, '').toLowerCase();
  for (const m of p.text.matchAll(secRegex)) {
    const secLabel = `§ ${m[1]}`;
    if (secLabel.replace(/\s+/g, '').toLowerCase() !== ownNorm) {
      push({ kind: 'SECTION', label: secLabel, provision: secLabel });
    }
  }

  return refs;
}

function effectivenessKind(p: LegalProvisionRecord, asOf: string): 'REPEALED' | 'HISTORICAL' | 'FUTURE' | 'EFFECTIVE' {
  if (asOf < p.effectiveFrom) return 'FUTURE';
  if (p.repealed && (!p.repealDate || asOf >= p.repealDate)) return 'REPEALED';
  if (p.effectiveTo !== null && asOf >= p.effectiveTo) return 'HISTORICAL';
  return 'EFFECTIVE';
}

export default function LegalLibraryPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const { currentUser, viewAs, hasPermission, loading } = useAuth();
  const { locale } = usePreferences();
  const copy = useMemo(() => getLegalLibraryCopy(locale), [locale]);

  const canManage = hasPermission('scenario.manage', eventId);
  const canPlatformAdmin = hasPermission('platform.manage');
  const canRead =
    canManage ||
    hasPermission('court.read', eventId) ||
    hasPermission('court.request.read', eventId) ||
    hasPermission('case.read', eventId);

  if (loading) {
    return (
      <AppShell title={copy.title}>
        <p role="status" className={styles.infoBox}>…</p>
      </AppShell>
    );
  }
  if (!canRead) {
    return (
      <AppShell title={copy.title}>
        <p role="alert" className={styles.alertBox}>{copy.accessDenied}</p>
      </AppShell>
    );
  }
  return (
    <LegalWorkspace
      key={JSON.stringify([eventId, currentUser?.user.id, canManage, Boolean(viewAs)])}
      eventId={eventId}
      canManage={canManage && !viewAs}
      canPlatformAdmin={canPlatformAdmin && !viewAs}
      readOnlyPreview={Boolean(viewAs)}
    />
  );
}

function LegalWorkspace({
  eventId,
  canManage,
  canPlatformAdmin,
  readOnlyPreview,
}: {
  eventId: string;
  canManage: boolean;
  canPlatformAdmin: boolean;
  readOnlyPreview: boolean;
}) {
  const { locale } = usePreferences();
  const copy = useMemo(() => getLegalLibraryCopy(locale), [locale]);

  // Coverage & catalog state
  const [coverage, setCoverage] = useState<LegalCorpusCoverageSummary | null>(null);
  const [acts, setActs] = useState<LegalCatalogActItem[]>([]);
  const [catalogFilter, setCatalogFilter] = useState('');
  const [catalogStatus, setCatalogStatus] = useState<'loading' | 'ready' | 'failed' | 'unavailable'>('loading');
  const catalogFilterInput = useRef<HTMLInputElement>(null);
  const [leftTab, setLeftTab] = useState<'catalog' | 'search'>('catalog');
  const [date, setDate] = useState<string>(() => todayIsoDate());
  const [dateInitializedFromScope, setDateInitializedFromScope] = useState(false);

  // Unified search state
  const [searchQuery, setSearchQuery] = useState('');
  const [originFilter, setOriginFilter] = useState<'ALL' | 'OFFICIAL' | 'CURATED'>('ALL');
  const searchKey = JSON.stringify([eventId, searchQuery.trim(), date, originFilter]);
  const [search, setSearch] = useState<
    | { key: string; status: 'pending' | 'failed'; result?: never }
    | { key: string; status: 'ready'; result: LegalUnifiedBrowseResult }
    | null
  >(null);
  const currentSearch = search?.key === searchKey ? search : null;
  const searchLoading = currentSearch?.status === 'pending';
  const browseResult = currentSearch?.result;

  // Center reader & version comparison state
  const [selectedAct, setSelectedAct] = useState<string | null>(null);
  const [actVersions, setActVersions] = useState<LegalActVersionItem[]>([]);
  const [actFilter, setActFilter] = useState('');
  const [readerAttempt, retryReader] = useState(0);
  const readerKey = JSON.stringify([eventId, selectedAct, date, actFilter, readerAttempt]);
  const [reader, setReader] = useState<
    | { key: string; status: 'unavailable' | 'denied'; provisions?: never }
    | { key: string; status: 'ready'; provisions: LegalProvisionRecord[] }
    | null
  >(null);
  const currentReader = reader?.key === readerKey ? reader : null;
  const readerLoading = Boolean(selectedAct && date && !currentReader);
  const actProvisions = useMemo(() => currentReader?.provisions ?? [], [currentReader]);
  const [readerTab, setReaderTab] = useState<'provisions' | 'compare'>('provisions');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [focusedProvisionId, setFocusedProvisionId] = useState<string | null>(null);
  const [jumpSectionInput, setJumpSectionInput] = useState('');

  // Version comparison state
  const [compareProvisionInput, setCompareProvisionInput] = useState<string | null>(null);
  const [compareFromInput, setCompareFromInput] = useState<string | null>(null);
  const [compareToInput, setCompareToInput] = useState<string | null>(null);
  const [compareResult, setCompareResult] = useState<LegalVersionCompareResult | null>(null);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareError, setCompareError] = useState(false);
  const compareAbortRef = useRef<AbortController | null>(null);
  const compareProvision = compareProvisionInput ?? actProvisions[0]?.provision ?? '';
  const compareFromDate = compareFromInput ?? actVersions[1]?.effectiveFrom ?? actVersions[0]?.effectiveFrom ?? '';
  const compareToDate = compareToInput ?? actVersions[0]?.effectiveFrom ?? '';

  function clearComparison() {
    compareAbortRef.current?.abort();
    compareAbortRef.current = null;
    setCompareResult(null);
    setCompareLoading(false);
    setCompareError(false);
  }

  function selectReaderAct(act: string) {
    if (act !== selectedAct) {
      clearComparison();
      setActVersions([]);
      setReader(null);
      setCompareProvisionInput(null);
      setCompareFromInput(null);
      setCompareToInput(null);
      setSelectedAct(act);
    }
    setReaderTab('provisions');
  }

  // Right inspector: pinned sources, AI research, saved notes
  const [inspectorTab, setInspectorTab] = useState<'research' | 'notes'>('research');
  const [pinned, setPinned] = useState<LegalProvisionRecord[]>([]);
  const [autoSources, setAutoSources] = useState(true);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<LegalResearchResult | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState('');

  // Notes & case attachment state
  const [notes, setNotes] = useState<LegalResearchNote[]>([]);
  const [attachableCases, setAttachableCases] = useState<{
    courtCases: Array<{ id: string; number: string; title: string; status: string }>;
    investigationCases: Array<{ id: string; number: string; title: string; status: string }>;
  }>({ courtCases: [], investigationCases: [] });
  const [showNewNoteForm, setShowNewNoteForm] = useState(false);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [noteQuestion, setNoteQuestion] = useState('');
  const [noteCitations, setNoteCitations] = useState<LegalNoteCitation[]>([]);
  const [noteBusy, setNoteBusy] = useState(false);
  const [noteStatus, setNoteStatus] = useState('');
  const [attachPickers, setAttachPickers] = useState<Record<string, string>>({});

  const aliveRef = useRef(true);
  const searchAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      searchAbortRef.current?.abort();
      compareAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    setSearch(previous => previous?.key === searchKey ? previous : null);
    return () => searchAbortRef.current?.abort();
  }, [searchKey]);

  const catalogRequest = useRef(0);
  const loadCatalogAndNotes = useCallback(async () => {
    const request = ++catalogRequest.current;
    const [catalogRes, notesRes, casesRes] = await Promise.all([
      apiClient.listLegalCatalogActs(eventId, catalogFilter),
      apiClient.listLegalResearchNotes(eventId),
      apiClient.listAttachableLegalCases(eventId),
    ]);
    if (!aliveRef.current || request !== catalogRequest.current) return;
    if (catalogRes.ok && catalogRes.data) {
      setActs(catalogRes.data.acts);
      setCatalogStatus('ready');
      setCoverage(catalogRes.data.coverage);
      if (!dateInitializedFromScope && catalogRes.data.coverage.scopeDate) {
        setDate(catalogRes.data.coverage.scopeDate);
        setDateInitializedFromScope(true);
      }
      if (!selectedAct && catalogRes.data.acts.length > 0) {
        setSelectedAct(catalogRes.data.acts[0]!.act);
      }
    } else {
      setActs([]);
      setCoverage(null);
      setCatalogStatus(catalogRes.status === 401 || catalogRes.status === 403 ? 'unavailable' : 'failed');
    }
    if (notesRes.ok && notesRes.data) setNotes(notesRes.data);
    if (casesRes.ok && casesRes.data) setAttachableCases(casesRes.data);
  }, [eventId, catalogFilter, dateInitializedFromScope, selectedAct]);

  useEffect(() => {
    void loadCatalogAndNotes();
  }, [loadCatalogAndNotes]);

  useEffect(() => {
    if (!selectedAct) return;
    let active = true;
    void apiClient.listLegalActVersions(eventId, selectedAct).then(res => {
      if (active && aliveRef.current) setActVersions(res.ok && Array.isArray(res.data?.versions) ? res.data.versions : []);
    }).catch(() => { if (active && aliveRef.current) setActVersions([]); });
    return () => { active = false; };
  }, [eventId, selectedAct]);

  useEffect(() => {
    if (!selectedAct || !date) return;
    let active = true;
    void apiClient.getLegalActProvisions(eventId, selectedAct, date, actFilter).then(res => {
      if (!active || !aliveRef.current) return;
      if (res.ok && res.data?.act === selectedAct && res.data.asOf === date && Array.isArray(res.data.provisions)) {
        const provisions = res.data.provisions.filter(row => row.act === selectedAct);
        setReader({ key: readerKey, status: 'ready', provisions });
      } else {
        const denied = res.status === 401 || res.status === 403 || res.status === 404;
        setReader({ key: readerKey, status: denied ? 'denied' : 'unavailable' });
      }
    }).catch(() => { if (active && aliveRef.current) setReader({ key: readerKey, status: 'unavailable' }); });
    return () => { active = false; };
  }, [eventId, selectedAct, date, actFilter, readerKey]);

  const runUnifiedSearch = async () => {
    if (!date) return;
    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;
    setSearch({ key: searchKey, status: 'pending' });
    try {
      const res = await apiClient.browseLegalLibrary(
        eventId,
        searchQuery.trim(),
        date,
        originFilter,
        controller.signal,
      );
      if (controller.signal.aborted || !aliveRef.current) return;
      if (res.ok && res.data?.asOf === date && Array.isArray(res.data.items) && res.data.coverage) {
        setSearch({ key: searchKey, status: 'ready', result: res.data });
        setCoverage(res.data.coverage);
      } else {
        setSearch({ key: searchKey, status: 'failed' });
      }
    } catch {
      if (!controller.signal.aborted && aliveRef.current) setSearch({ key: searchKey, status: 'failed' });
    }
  };

  const runComparison = async () => {
    const provision = compareProvision.trim();
    if (!selectedAct || !provision || !compareFromDate || !compareToDate) return;
    clearComparison();
    // A submitted comparison belongs to these specific inputs, not to later reader defaults.
    setCompareProvisionInput(provision);
    setCompareFromInput(compareFromDate);
    setCompareToInput(compareToDate);
    const controller = new AbortController();
    compareAbortRef.current = controller;
    setCompareLoading(true);
    try {
      const res = await apiClient.compareLegalProvision(
        eventId, selectedAct, provision, compareFromDate, compareToDate, controller.signal,
      );
      if (controller.signal.aborted || !aliveRef.current) return;
      if (res.ok && res.data) {
        setCompareResult(res.data);
      } else {
        setCompareError(true);
      }
    } catch {
      if (!controller.signal.aborted && aliveRef.current) setCompareError(true);
    } finally {
      if (!controller.signal.aborted && aliveRef.current) setCompareLoading(false);
    }
  };

  const togglePin = (record: LegalProvisionRecord) => {
    setPinned((prev) => {
      if (prev.some((p) => p.id === record.id && p.origin === record.origin)) {
        return prev.filter((p) => !(p.id === record.id && p.origin === record.origin));
      }
      if (prev.length >= 5) return prev;
      return [...prev, record];
    });
    setAutoSources(false);
    setAnswer(null);
  };

  const copyPinpointCitation = async (record: LegalProvisionRecord) => {
    try {
      await navigator.clipboard?.writeText(record.citationLabel);
      setCopiedId(record.id);
      setTimeout(() => {
        if (aliveRef.current) setCopiedId((cur) => (cur === record.id ? null : cur));
      }, 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  const runResearch = async () => {
    if (readOnlyPreview || aiBusy || !date || question.trim().length < 10) return;
    if (!autoSources && pinned.length === 0) return;
    setAiBusy(true);
    setAiError('');
    setAnswer(null);
    const curatedIds = autoSources
      ? []
      : pinned.filter((p) => p.origin === 'EXERCISE_CURATED_OVERRIDE').map((p) => p.id);
    const officialIds = autoSources
      ? []
      : pinned.filter((p) => p.origin === 'OFFICIAL_GLOBAL_CORPUS').map((p) => p.id);
    try {
      const res = await apiClient.researchLegalLibrary(eventId, {
        question,
        asOf: date,
        sourceIds: curatedIds,
        ...(officialIds.length > 0 ? { officialSourceIds: officialIds } : {}),
        autoSources,
        locale,
      });
      if (!aliveRef.current) return;
      if (res.ok && res.data) {
        setAnswer(res.data);
      } else if (res.errorDetails) {
        setAiError(copy.insufficientDateOutsideScope(res.errorDetails.officialScopeDate));
      } else {
        setAiError(res.error || copy.genericError);
      }
    } catch {
      if (aliveRef.current) setAiError(copy.genericError);
    } finally {
      if (aliveRef.current) setAiBusy(false);
    }
  };

  const openNoteFormFromDraft = () => {
    if (!answer) return;
    const summaryLines = [
      ...answer.points.map((p, idx) => `${idx + 1}. ${p.analysis}`),
      ...(answer.missingFacts.length
        ? ['', `${copy.missingFactsHeading}:`, ...answer.missingFacts.map((m) => `- ${m}`)]
        : []),
      ...(answer.limitations.length
        ? ['', `${copy.limitationsHeading}:`, ...answer.limitations.map((l) => `- ${l}`)]
        : []),
    ];
    setNoteTitle(question.trim().slice(0, 140) || `${copy.draftHeading} (${answer.asOf})`);
    setNoteQuestion(question.trim());
    setNoteBody(summaryLines.join('\n'));
    setNoteCitations(
      answer.sources.map((s) => ({
        origin: s.origin,
        sourceId: s.id,
        snapshotId: s.snapshotId,
        act: s.act,
        provision: s.provision,
        heading: s.heading,
        effectiveFrom: s.effectiveFrom,
        effectiveTo: s.effectiveTo,
        sourceUrl: s.sourceUrl,
        sha256: s.sha256,
      })),
    );
    setInspectorTab('notes');
    setShowNewNoteForm(true);
  };

  const openNewManualNoteForm = () => {
    setNoteTitle('');
    setNoteQuestion(question.trim());
    setNoteBody('');
    setNoteCitations(
      pinned.map((p) => ({
        origin: p.origin,
        sourceId: p.id,
        snapshotId: p.snapshotId,
        act: p.act,
        provision: p.provision,
        heading: p.heading,
        effectiveFrom: p.effectiveFrom,
        effectiveTo: p.effectiveTo,
        sourceUrl: p.sourceUrl,
        sha256: p.sha256,
      })),
    );
    setShowNewNoteForm(true);
  };

  const saveNewNote = async () => {
    if (readOnlyPreview || noteBusy || noteTitle.trim().length < 3 || noteBody.trim().length < 10) return;
    setNoteBusy(true);
    setNoteStatus('');
    const res = await apiClient.createLegalResearchNote(eventId, {
      title: noteTitle.trim(),
      question: noteQuestion.trim() || null,
      asOf: date,
      body: noteBody.trim(),
      citations: noteCitations,
    });
    if (!aliveRef.current) return;
    setNoteBusy(false);
    if (res.ok && res.data) {
      setNotes((prev) => [res.data!, ...prev]);
      setShowNewNoteForm(false);
      setNoteTitle('');
      setNoteBody('');
      setNoteStatus(copy.noteSavedStatus);
    } else {
      setNoteStatus(res.error || copy.genericError);
    }
  };

  const handleDeleteNote = async (noteId: string) => {
    if (readOnlyPreview) return;
    const res = await apiClient.deleteLegalResearchNote(eventId, noteId);
    if (aliveRef.current && res.ok) {
      setNotes((prev) => prev.filter((n) => n.id !== noteId));
    }
  };

  const handleAttachNote = async (noteId: string, compositeTarget: string) => {
    if (readOnlyPreview) return;
    const payload = compositeTarget
      ? (() => {
          const [targetType, targetId] = compositeTarget.split(':');
          return {
            targetType: targetType as 'COURT_CASE' | 'INVESTIGATION_CASE',
            targetId: targetId!,
          };
        })()
      : { targetType: null, targetId: null };
    const res = await apiClient.attachLegalResearchNote(eventId, noteId, payload);
    if (!aliveRef.current) return;
    if (res.ok && res.data) {
      setNotes((prev) => prev.map((n) => (n.id === noteId ? res.data! : n)));
      setNoteStatus(copy.noteAttachedStatus);
    } else {
      setNoteStatus(res.error || copy.genericError);
    }
  };

  const selectedActMeta = acts.find((a) => a.act === selectedAct) ?? null;

  const tocGroups = useMemo(() => {
    const groups = new Map<string, LegalProvisionRecord[]>();
    for (const p of actProvisions) {
      const key = p.hierarchyPath?.trim() || copy.tocGeneralSection;
      const list = groups.get(key) ?? [];
      list.push(p);
      groups.set(key, list);
    }
    return [...groups.entries()];
  }, [actProvisions, copy.tocGeneralSection]);

  const jumpToProvisionById = (id: string) => {
    setFocusedProvisionId(id);
    if (typeof document !== 'undefined') {
      const el = document.getElementById(`prov-${id}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleJumpToSection = (rawQuery: string) => {
    const needle = rawQuery.trim().replace(/^§\s*/i, '').toLowerCase();
    if (!needle) return;
    const exact = actProvisions.find(
      (p) =>
        p.provision.replace(/^§\s*/i, '').trim().toLowerCase() === needle ||
        p.provision.toLowerCase().includes(needle),
    );
    if (exact) {
      jumpToProvisionById(exact.id);
    } else {
      setActFilter(rawQuery.trim());
    }
  };

  const handleNavigateRelatedRef = (ref: ParsedLegalRef) => {
    if (ref.kind === 'SECTION' && ref.provision) {
      const target = actProvisions.find(
        (p) => p.provision.replace(/\s+/g, '').toLowerCase() === ref.provision!.replace(/\s+/g, '').toLowerCase(),
      );
      if (target) {
        jumpToProvisionById(target.id);
      } else {
        setActFilter(ref.provision);
      }
      return;
    }
    if (ref.kind === 'ACT' && ref.act) {
      const actInCatalog = acts.find((a) => a.act === ref.act);
      if (actInCatalog) {
        selectReaderAct(actInCatalog.act);
        setActFilter('');
      } else {
        setLeftTab('search');
        setSearchQuery(ref.act);
      }
    }
  };

  return (
    <AppShell title={copy.title}>
      <div className={styles.workspace}>
        {/* Top Corpus Coverage & Status Strip */}
        <section className={styles.coverageBar} aria-label={copy.coverageAvailable}>
          <div className={styles.coverageMetrics}>
            <span className={coverage?.available ? styles.statusBadgeOk : styles.statusBadgeWarn}>
              {coverage ? (coverage.available ? copy.coverageAvailable : copy.coverageEmpty) : copy.coverageUnknown}
            </span>
            {coverage && (
              <>
                <span>
                  {copy.coverageActs}: <strong>{coverage.acts}</strong>
                </span>
                <span>
                  {copy.coverageProvisions}: <strong>{coverage.provisions.toLocaleString(locale)}</strong>
                </span>
                <span>
                  {copy.coverageVersions}: <strong>{coverage.versions}</strong>
                </span>
                {coverage.scopeDate && (
                  <span>
                    {copy.coverageScopeDate}: <strong>{coverage.scopeDate}</strong>
                  </span>
                )}
                <span>
                  {copy.coverageCurated}: <strong>{coverage.curatedCount}</strong>
                </span>
                <span>
                  {coverage.indexInSync && coverage.indexStatus === 'READY'
                    ? copy.coverageEngineTypesense
                    : copy.coverageEnginePostgres}
                </span>
              </>
            )}
          </div>
          <div className={styles.coverageLinks}>
            <Link href={`/events/${eventId}/court`} className={styles.smallBtn}>
              {copy.courtWorkspace}
            </Link>
            {canPlatformAdmin && (
              <Link href="/admin/settings/integrations/ai" className={styles.smallBtn}>
                {copy.corpusControls}
              </Link>
            )}
            <a
              href="https://e-sbirka.gov.cz/"
              target="_blank"
              rel="noreferrer"
              className={styles.smallBtn}
            >
              {copy.esbirkaExternal}
            </a>
          </div>
        </section>

        {coverage && (
          <p role="status" className={styles.scopeNotice}>
            {copy.boundedCoverageNotice(coverage.acts + coverage.curatedActs, coverage.scopeDate)}
          </p>
        )}
        {coverage?.syncStatus?.paused && (
          <p role="status" className={styles.infoBox}>
            {copy.syncPausedNotice}
          </p>
        )}
        {coverage?.syncStatus?.hasError && (
          <p role="alert" className={styles.alertBox}>
            {copy.syncErrorNotice}
          </p>
        )}

        {/* Main 3-Pane Legal Information System Workspace */}
        <div className={styles.panes}>
          {/* LEFT PANE: Legislation Catalog & Unified Search */}
          <section className={styles.pane} aria-label={copy.tabCatalog}>
            <div className={styles.tabRow} role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={leftTab === 'catalog'}
                className={`${styles.tabButton} ${leftTab === 'catalog' ? styles.tabButtonActive : ''}`}
                onClick={() => setLeftTab('catalog')}
              >
                {copy.tabCatalog}{catalogStatus === 'ready' ? ` (${acts.length})` : ''}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={leftTab === 'search'}
                className={`${styles.tabButton} ${leftTab === 'search' ? styles.tabButtonActive : ''}`}
                onClick={() => setLeftTab('search')}
              >
                {copy.tabSearch}
              </button>
            </div>

            <div className={styles.dateRow}>
              <label className={styles.field} style={{ flex: 1 }}>
                {copy.relevantDate}
                <input
                  type="date"
                  min="1900-01-01"
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                    setAnswer(null);
                  }}
                />
              </label>
              {coverage?.scopeDate && date !== coverage.scopeDate && (
                <button
                  type="button"
                  className={styles.smallBtn}
                  onClick={() => setDate(coverage.scopeDate!)}
                >
                  {copy.useScopeDate}
                </button>
              )}
            </div>

            {leftTab === 'catalog' ? (
              <>
                <label className={styles.field}>
                  <input
                    type="search"
                    ref={catalogFilterInput}
                    value={catalogFilter}
                    onChange={(e) => {
                      catalogRequest.current++;
                      setCatalogStatus('loading');
                      setCatalogFilter(e.target.value);
                    }}
                    placeholder={copy.catalogFilterPlaceholder}
                    aria-label={copy.catalogFilterPlaceholder}
                  />
                </label>
                <div className={styles.scrollList}>
                  {catalogStatus === 'loading' ? (
                    <p role="status" className={styles.infoBox}>{copy.catalogLoading}</p>
                  ) : catalogStatus === 'unavailable' ? (
                    <p role="alert" className={styles.alertBox}>{copy.catalogAccessUnavailable}</p>
                  ) : catalogStatus === 'failed' ? (
                    <>
                      <p role="alert" className={styles.alertBox}>{copy.catalogLoadFailed}</p>
                      <button
                        type="button"
                        className={styles.smallBtn}
                        onClick={() => {
                          catalogFilterInput.current?.focus();
                          setCatalogStatus('loading');
                          void loadCatalogAndNotes();
                        }}
                      >
                        {copy.catalogRetry}
                      </button>
                    </>
                  ) : acts.length === 0 ? (
                    <p className={styles.infoBox}>{copy.noCatalogActs}</p>
                  ) : (
                    acts.map((item) => (
                      <button
                        key={item.act}
                        type="button"
                        className={`${styles.actButton} ${selectedAct === item.act ? styles.actButtonActive : ''}`}
                        onClick={() => {
                          selectReaderAct(item.act);
                          setActFilter('');
                        }}
                      >
                        <div className={styles.actHeader}>
                          <span className={styles.actNumber}>{item.act} Sb.</span>
                          <span className={styles.metaRow}>
                            {copy.provisionsCount(item.provisionCount)} · {copy.versionsCount(item.versionCount)}
                          </span>
                        </div>
                        <span className={styles.actTitle}>{item.actTitle}</span>
                        <div className={styles.metaRow}>
                          {item.origins.includes('OFFICIAL_GLOBAL_CORPUS') && (
                            <span className={styles.originOfficial}>{copy.originBadgeOfficial}</span>
                          )}
                          {item.origins.includes('EXERCISE_CURATED_OVERRIDE') && (
                            <span className={styles.originCurated}>{copy.originBadgeCurated}</span>
                          )}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </>
            ) : (
              <>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runUnifiedSearch();
                  }}
                  style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}
                >
                  <label className={styles.field}>
                    <input
                      type="search"
                      maxLength={160}
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={copy.searchPlaceholder}
                      aria-label={copy.searchPlaceholder}
                    />
                  </label>
                  <div className={styles.pillRow} role="group">
                    {(['ALL', 'OFFICIAL', 'CURATED'] as const).map((o) => (
                      <button
                        key={o}
                        type="button"
                        className={`${styles.pill} ${originFilter === o ? styles.pillActive : ''}`}
                        onClick={() => setOriginFilter(o)}
                      >
                        {o === 'ALL'
                          ? copy.originAll
                          : o === 'OFFICIAL'
                            ? copy.originOfficial
                            : copy.originCurated}
                      </button>
                    ))}
                  </div>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={!date || searchLoading}
                  >
                    {searchLoading ? copy.searching : copy.searchButton}
                  </button>
                </form>

                {currentSearch?.status === 'failed' && <p role="alert" className={styles.alertBox}>{copy.genericError}</p>}

                {browseResult && (
                  <div className={styles.scrollList}>
                    {browseResult.insufficientDataReason === 'CORPUS_EMPTY' && (
                      <p className={styles.infoBox}>{copy.insufficientCorpusEmpty}</p>
                    )}
                    {browseResult.insufficientDataReason === 'DATE_OUTSIDE_SCOPE' && (
                      <p className={styles.infoBox}>
                        {copy.insufficientDateOutsideScope(browseResult.coverage.scopeDate ?? date)}
                      </p>
                    )}
                    {browseResult.insufficientDataReason === 'NO_MATCH' && (
                      <p className={styles.infoBox}>{copy.insufficientNoMatch}</p>
                    )}
                    {browseResult.items.map((item) => {
                      const isPinned = pinned.some(
                        (p) => p.id === item.id && p.origin === item.origin,
                      );
                      return (
                        <article key={`${item.origin}:${item.id}`} className={styles.provisionCard}>
                          <div className={styles.provisionHead}>
                            <strong className={styles.provisionTitle}>{item.citationLabel}</strong>
                            <span
                              className={
                                item.origin === 'OFFICIAL_GLOBAL_CORPUS'
                                  ? styles.originOfficial
                                  : styles.originCurated
                              }
                            >
                              {item.origin === 'OFFICIAL_GLOBAL_CORPUS'
                                ? copy.originBadgeOfficial
                                : copy.originBadgeCurated}
                            </span>
                          </div>
                          <span className={styles.actTitle}>
                            {highlightMatches(item.heading, searchQuery)}
                          </span>
                          <div className={styles.metaRow}>
                            <span>{copy.effectiveRange(item.effectiveFrom, item.effectiveTo)}</span>
                          </div>
                          <div className={styles.actionRow}>
                            <button
                              type="button"
                              className={styles.smallBtn}
                              onClick={() => {
                                selectReaderAct(item.act);
                                setActFilter(item.provision);
                              }}
                            >
                              {item.act} Sb.
                            </button>
                            <button
                              type="button"
                              className={`${styles.smallBtn} ${isPinned ? styles.smallBtnActive : ''}`}
                              disabled={!isPinned && pinned.length >= 5}
                              onClick={() => togglePin(item)}
                            >
                              {isPinned ? copy.unpinSource : copy.pinSource}
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </section>

          {/* CENTER PANE: Structured Provision Reader & Historical Version Comparison */}
          <section className={styles.pane} aria-label={copy.readerTabProvisions}>
            {!selectedAct ? (
              <p className={styles.infoBox}>{copy.readerSelectActPrompt}</p>
            ) : (
              <>
                <div className={styles.provisionHead}>
                  <div>
                    <h2 className={styles.provisionTitle}>
                      {selectedAct} Sb. {selectedActMeta ? `· ${selectedActMeta.actTitle}` : ''}
                    </h2>
                    {actVersions.length > 0 && (
                      <div className={styles.pillRow} style={{ marginTop: '0.35rem' }}>
                        <span className={styles.metaRow}>{copy.versionSelectorLabel}:</span>
                        {actVersions.slice(0, 8).map((v, idx) => (
                          <button
                            key={`${v.origin}:${v.effectiveFrom}:${idx}`}
                            type="button"
                            className={`${styles.pill} ${date === v.effectiveFrom ? styles.pillActive : ''}`}
                            onClick={() => setDate(v.effectiveFrom)}
                            title={copy.effectiveRange(v.effectiveFrom, v.effectiveTo)}
                          >
                            {v.effectiveFrom} ({v.provisionCount})
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className={styles.tabRow} role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={readerTab === 'provisions'}
                    className={`${styles.tabButton} ${readerTab === 'provisions' ? styles.tabButtonActive : ''}`}
                    onClick={() => setReaderTab('provisions')}
                  >
                    {copy.readerTabProvisions}{currentReader?.status === 'ready' ? ` (${actProvisions.length})` : ''}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={readerTab === 'compare'}
                    className={`${styles.tabButton} ${readerTab === 'compare' ? styles.tabButtonActive : ''}`}
                    onClick={() => setReaderTab('compare')}
                  >
                    {copy.readerTabCompare}
                  </button>
                </div>

                {readerTab === 'provisions' ? (
                  <>
                    <div className={styles.dateRow}>
                      <label className={styles.field} style={{ flex: 2 }}>
                        <input
                          type="search"
                          value={actFilter}
                          onChange={(e) => setActFilter(e.target.value)}
                          placeholder={copy.filterInActPlaceholder}
                          aria-label={copy.filterInActPlaceholder}
                        />
                      </label>
                      <form
                        style={{ display: 'flex', gap: '0.35rem', flex: 1 }}
                        onSubmit={(e) => {
                          e.preventDefault();
                          handleJumpToSection(jumpSectionInput);
                        }}
                      >
                        <label className={styles.field} style={{ flex: 1 }}>
                          <input
                            type="text"
                            value={jumpSectionInput}
                            onChange={(e) => setJumpSectionInput(e.target.value)}
                            placeholder={copy.jumpToSectionPlaceholder}
                            aria-label={copy.jumpToSectionPlaceholder}
                          />
                        </label>
                      </form>
                    </div>
                    {!readerLoading && actProvisions.length > 1 && (
                      <details className={styles.tocBox} open={actProvisions.length <= 24}>
                        <summary>
                          {copy.tocHeading} ({actProvisions.length})
                        </summary>
                        <div className={styles.tocGroups}>
                          {tocGroups.map(([groupTitle, items]) => (
                            <div key={groupTitle}>
                              <div className={styles.tocGroupTitle}>{groupTitle}</div>
                              <div className={styles.tocChips}>
                                {items.map((p) => (
                                  <button
                                    key={p.id}
                                    type="button"
                                    className={styles.tocChip}
                                    onClick={() => jumpToProvisionById(p.id)}
                                    title={`${p.provision} · ${p.heading}`}
                                  >
                                    {p.provision}
                                  </button>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      </details>
                    )}
                    {readerLoading ? (
                      <p role="status" className={styles.infoBox}>{copy.searching}</p>
                    ) : currentReader?.status === 'unavailable' || currentReader?.status === 'denied' ? (
                      <div role="alert" className={styles.alertBox}>
                        <p>{currentReader.status === 'denied' ? copy.readerDenied : copy.readerUnavailable}</p>
                        {currentReader.status === 'unavailable' && (
                          <button type="button" className="btn btn-secondary" onClick={() => retryReader(value => value + 1)}>
                            {copy.readerRetry}
                          </button>
                        )}
                      </div>
                    ) : actProvisions.length === 0 ? (
                      <p className={styles.infoBox}>{date ? copy.insufficientNoMatch : copy.readerChooseDate}</p>
                    ) : (
                      <div className={styles.scrollList}>
                        {actProvisions.map((p) => {
                          const isPinned = pinned.some(
                            (x) => x.id === p.id && x.origin === p.origin,
                          );
                          const eff = effectivenessKind(p, date);
                          const relatedRefs = extractRelatedRefs(p);
                          return (
                            <article
                              key={`${p.origin}:${p.id}`}
                              id={`prov-${p.id}`}
                              className={`${styles.provisionCard} ${focusedProvisionId === p.id ? styles.provisionFocused : ''}`}
                            >
                              <div className={styles.provisionHead}>
                                <div>
                                  {p.hierarchyPath && (
                                    <div className={styles.hierarchyPath}>{p.hierarchyPath}</div>
                                  )}
                                  <h3 className={styles.provisionTitle}>
                                    {highlightMatches(`${p.provision} · ${p.heading}`, actFilter)}
                                  </h3>
                                </div>
                                <div className={styles.metaRow}>
                                  <span
                                    className={
                                      p.origin === 'OFFICIAL_GLOBAL_CORPUS'
                                        ? styles.originOfficial
                                        : styles.originCurated
                                    }
                                  >
                                    {p.origin === 'OFFICIAL_GLOBAL_CORPUS'
                                      ? copy.originBadgeOfficial
                                      : copy.originBadgeCurated}
                                  </span>
                                  {eff === 'REPEALED' ? (
                                    <span className={styles.repealedTag}>{copy.repealedBadge}</span>
                                  ) : eff === 'HISTORICAL' || eff === 'FUTURE' ? (
                                    <span className={styles.historicalTag}>{eff === 'FUTURE' ? copy.futureBadge : copy.historicalBadge}</span>
                                  ) : (
                                    <span className={styles.effectiveTag}>{copy.effectiveBadge}</span>
                                  )}
                                </div>
                              </div>
                              <div className={styles.metaRow}>
                                <span>{copy.effectiveRange(p.effectiveFrom, p.effectiveTo)}</span>
                                <span>· {p.citationLabel}</span>
                              </div>
                              <p className={styles.provisionBody}>{highlightMatches(p.text, actFilter)}</p>
                              {relatedRefs.length > 0 && (
                                <div className={styles.relatedBox}>
                                  <span>{copy.relatedProvisionsLabel}:</span>
                                  {relatedRefs.map((ref) => (
                                    <button
                                      key={`${ref.kind}:${ref.label}`}
                                      type="button"
                                      className={styles.relatedChip}
                                      onClick={() => handleNavigateRelatedRef(ref)}
                                    >
                                      {ref.label}
                                    </button>
                                  ))}
                                </div>
                              )}
                              <div className={styles.actionRow}>
                                <button
                                  type="button"
                                  className={`${styles.smallBtn} ${isPinned ? styles.smallBtnActive : ''}`}
                                  disabled={!isPinned && pinned.length >= 5}
                                  onClick={() => togglePin(p)}
                                  title={!isPinned && pinned.length >= 5 ? copy.pinLimitReached : undefined}
                                >
                                  {isPinned ? copy.unpinSource : copy.pinSource}
                                </button>
                                <button
                                  type="button"
                                  className={styles.smallBtn}
                                  onClick={() => void copyPinpointCitation(p)}
                                >
                                  {copiedId === p.id ? copy.copiedCitation : copy.copyCitation}
                                </button>
                                <button
                                  type="button"
                                  className={styles.smallBtn}
                                  onClick={() => {
                                    if (p.provision !== compareProvision) clearComparison();
                                    setCompareProvisionInput(p.provision);
                                    setReaderTab('compare');
                                  }}
                                >
                                  {copy.readerTabCompare}
                                </button>
                                <a
                                  href={p.sourceUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className={styles.smallBtn}
                                >
                                  {copy.verifyOfficial}
                                </a>
                              </div>
                              <details className={styles.metaRow}>
                                <summary>{copy.provenanceDetails}</summary>
                                <div>
                                  <div>SHA-256: <code>{p.sha256}</code></div>
                                  {p.eliUri && <div>ELI: <code>{p.eliUri}</code></div>}
                                  {p.amendmentRefs.length > 0 && (
                                    <div>Novely: {p.amendmentRefs.join(', ')}</div>
                                  )}
                                </div>
                              </details>
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                    <div className={styles.formGrid}>
                      <label className={styles.field}>
                        {copy.compareProvisionLabel}
                        <input
                          type="text"
                          value={compareProvision}
                          onChange={(e) => { clearComparison(); setCompareProvisionInput(e.target.value); }}
                          placeholder="§ 205"
                        />
                      </label>
                      <label className={styles.field}>
                        {copy.compareFromDate}
                        <input
                          type="date"
                          value={compareFromDate}
                          onChange={(e) => { clearComparison(); setCompareFromInput(e.target.value); }}
                        />
                      </label>
                      <label className={styles.field}>
                        {copy.compareToDate}
                        <input
                          type="date"
                          value={compareToDate}
                          onChange={(e) => { clearComparison(); setCompareToInput(e.target.value); }}
                        />
                      </label>
                    </div>
                    <div>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={compareLoading || !compareProvision.trim() || !compareFromDate || !compareToDate}
                        onClick={() => void runComparison()}
                      >
                        {compareLoading ? copy.searching : copy.compareRun}
                      </button>
                    </div>
                    {compareError && <p className={styles.alertBox} role="alert">{copy.compareError}</p>}
                    {compareResult && (
                      <>
                        {(compareResult.from || compareResult.to) && (
                          <p className={compareResult.changed ? styles.statusBadgeWarn : styles.statusBadgeOk}>
                            {compareResult.changed ? copy.compareChanged : copy.compareUnchanged}
                          </p>
                        )}
                        <div className={styles.formGrid}>
                          <div className={styles.provisionCard}>
                            <strong>{copy.compareVersionHeader(compareResult.fromDate)}</strong>
                            {compareResult.from ? (
                              <span className={styles.metaRow}>
                                {copy.effectiveRange(
                                  compareResult.from.effectiveFrom,
                                  compareResult.from.effectiveTo,
                                )}
                              </span>
                            ) : (
                              <span className={styles.metaRow}>{copy.compareMissingVersion}</span>
                            )}
                          </div>
                          <div className={styles.provisionCard}>
                            <strong>{copy.compareVersionHeader(compareResult.toDate)}</strong>
                            {compareResult.to ? (
                              <span className={styles.metaRow}>
                                {copy.effectiveRange(
                                  compareResult.to.effectiveFrom,
                                  compareResult.to.effectiveTo,
                                )}
                              </span>
                            ) : (
                              <span className={styles.metaRow}>{copy.compareMissingVersion}</span>
                            )}
                          </div>
                        </div>
                        <div className={styles.diffGrid} aria-label={copy.readerTabCompare}>
                          {compareResult.diffLines.map((line, i) => (
                            <div
                              key={i}
                              className={
                                line.kind === 'removed'
                                  ? styles.diffRemoved
                                  : line.kind === 'added'
                                    ? styles.diffAdded
                                    : styles.diffUnchanged
                              }
                            >
                              {line.kind === 'removed' ? '− ' : line.kind === 'added' ? '+ ' : '  '}
                              {line.text}
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </>
            )}
          </section>

          {/* RIGHT INSPECTOR: Grounded AI Research & Saved Notes / Case Attachment */}
          <aside className={styles.inspectorPane} aria-label={copy.inspectorTabResearch}>
            <div className={styles.tabRow} role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={inspectorTab === 'research'}
                className={`${styles.tabButton} ${inspectorTab === 'research' ? styles.tabButtonActive : ''}`}
                onClick={() => setInspectorTab('research')}
              >
                {copy.inspectorTabResearch}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inspectorTab === 'notes'}
                className={`${styles.tabButton} ${inspectorTab === 'notes' ? styles.tabButtonActive : ''}`}
                onClick={() => setInspectorTab('notes')}
              >
                {copy.inspectorTabNotes} ({notes.length})
              </button>
            </div>

            {inspectorTab === 'research' ? (
              <>
                <p className={styles.infoBox}>{copy.aiNotice}</p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runResearch();
                  }}
                  style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}
                >
                  <label className={styles.checkRow}>
                    <input
                      type="checkbox"
                      checked={autoSources}
                      disabled={aiBusy || readOnlyPreview}
                      onChange={(e) => {
                        setAutoSources(e.target.checked);
                        setAnswer(null);
                      }}
                    />
                    <span>{copy.autoRetrieveToggle}</span>
                  </label>

                  {!autoSources && (
                    <div>
                      <div className={styles.metaRow} style={{ marginBottom: '0.3rem' }}>
                        <strong>{copy.pinnedSourcesLabel(pinned.length)}</strong>
                      </div>
                      {pinned.length === 0 ? (
                        <p className={styles.infoBox}>{copy.noPinnedSourcesHint}</p>
                      ) : (
                        <div className={styles.pillRow}>
                          {pinned.map((p) => (
                            <span key={`${p.origin}:${p.id}`} className={styles.pinnedChip}>
                              <span>{p.citationLabel}</span>
                              <button
                                type="button"
                                aria-label={copy.unpinSource}
                                onClick={() => togglePin(p)}
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <label className={styles.field}>
                    {copy.questionLabel}
                    <textarea
                      rows={4}
                      minLength={10}
                      maxLength={3000}
                      required
                      disabled={aiBusy || readOnlyPreview}
                      value={question}
                      onChange={(e) => {
                        setQuestion(e.target.value);
                        setAnswer(null);
                      }}
                      placeholder={copy.questionPlaceholder}
                    />
                  </label>

                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={
                      readOnlyPreview ||
                      aiBusy ||
                      !date ||
                      question.trim().length < 10 ||
                      (!autoSources && pinned.length === 0)
                    }
                  >
                    {aiBusy
                      ? copy.sparkAnalyzing
                      : autoSources
                        ? copy.runAutoResearch
                        : copy.runPinnedResearch}
                  </button>
                </form>

                {aiError && <p role="alert" className={styles.alertBox}>{aiError}</p>}

                {answer && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                    <div className={styles.provisionHead}>
                      <h3 className={styles.provisionTitle}>{copy.draftHeading}</h3>
                      {answer.citationVerified && (
                        <span className={styles.statusBadgeOk}>{copy.citationVerifiedBadge}</span>
                      )}
                    </div>
                    <div className={styles.metaRow}>
                      <span>
                        {answer.model} · {answer.asOf} · {(answer.durationMs / 1000).toFixed(1)} s
                      </span>
                    </div>
                    {!readOnlyPreview && (
                      <button
                        type="button"
                        className={styles.smallBtn}
                        onClick={openNoteFormFromDraft}
                      >
                        {copy.saveDraftAsNote}
                      </button>
                    )}
                    {answer.points.map((pt, idx) => (
                      <article key={idx} className={styles.noteCard}>
                        <p className={styles.noteBody}>{pt.analysis}</p>
                        {pt.sourceIds.map((sid, j) => {
                          const src = answer.sources.find((s) => s.id === sid);
                          if (!src) return null;
                          return (
                            <details key={`${sid}-${j}`} className={styles.metaRow}>
                              <summary>
                                {src.provision} zák. č. {src.act} Sb. ·{' '}
                                {src.origin === 'OFFICIAL_GLOBAL_CORPUS'
                                  ? copy.originBadgeOfficial
                                  : copy.originBadgeCurated}
                              </summary>
                              <p className={styles.provisionBody}>{src.text}</p>
                              <a href={src.sourceUrl} target="_blank" rel="noreferrer">
                                {copy.verifyOfficial}
                              </a>
                            </details>
                          );
                        })}
                      </article>
                    ))}
                    {answer.missingFacts.length > 0 && (
                      <div>
                        <strong className={styles.metaRow}>{copy.missingFactsHeading}</strong>
                        <ul style={{ margin: '0.25rem 0 0 1rem', fontSize: '0.8rem' }}>
                          {answer.missingFacts.map((m, i) => (
                            <li key={i}>{m}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <div>
                      <strong className={styles.metaRow}>{copy.limitationsHeading}</strong>
                      <ul style={{ margin: '0.25rem 0 0 1rem', fontSize: '0.8rem' }}>
                        {answer.limitations.map((l, i) => (
                          <li key={i}>{l}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <>
                <div className={styles.actionRow}>
                  {!readOnlyPreview && !showNewNoteForm && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={openNewManualNoteForm}
                    >
                      {copy.newNoteToggle}
                    </button>
                  )}
                </div>

                {noteStatus && <p role="status" className={styles.infoBox}>{noteStatus}</p>}

                {showNewNoteForm && (
                  <div className={styles.noteCard}>
                    <label className={styles.field}>
                      {copy.noteTitleLabel}
                      <input
                        type="text"
                        maxLength={200}
                        value={noteTitle}
                        onChange={(e) => setNoteTitle(e.target.value)}
                        placeholder={copy.noteTitlePlaceholder}
                      />
                    </label>
                    <label className={styles.field}>
                      {copy.noteBodyLabel}
                      <textarea
                        rows={5}
                        maxLength={20000}
                        value={noteBody}
                        onChange={(e) => setNoteBody(e.target.value)}
                        placeholder={copy.noteBodyPlaceholder}
                      />
                    </label>
                    <div className={styles.metaRow}>
                      <span>{copy.noteCitationsCount(noteCitations.length)}</span>
                    </div>
                    <div className={styles.actionRow}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={noteBusy || noteTitle.trim().length < 3 || noteBody.trim().length < 10}
                        onClick={() => void saveNewNote()}
                      >
                        {copy.noteSave}
                      </button>
                      <button
                        type="button"
                        className={styles.smallBtn}
                        onClick={() => setShowNewNoteForm(false)}
                      >
                        {copy.noteCancel}
                      </button>
                    </div>
                  </div>
                )}

                <div className={styles.scrollList}>
                  {notes.length === 0 ? (
                    <p className={styles.infoBox}>{copy.notesEmpty}</p>
                  ) : (
                    notes.map((n) => {
                      const hasCases =
                        attachableCases.courtCases.length > 0 ||
                        attachableCases.investigationCases.length > 0;
                      const selectedTarget =
                        attachPickers[n.id] ??
                        (n.targetType && n.targetId ? `${n.targetType}:${n.targetId}` : '');
                      const caseHref = attachedCaseHref(eventId, n);
                      return (
                        <article key={n.id} className={styles.noteCard}>
                          <div className={styles.provisionHead}>
                            <strong className={styles.provisionTitle}>{n.title}</strong>
                            <span className={styles.metaRow}>{n.asOf}</span>
                          </div>
                          <div className={styles.metaRow}>
                            <span>{n.authorName}</span>
                            <span>· {copy.noteCitationsCount(n.citations.length)}</span>
                          </div>
                          <p className={styles.noteBody}>{n.body}</p>
                          {n.citations.length > 0 && (
                            <div className={styles.pillRow}>
                              {n.citations.map((c, idx) => (
                                <a
                                  key={`${c.sourceId}-${idx}`}
                                  href={c.sourceUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className={styles.pinnedChip}
                                >
                                  {c.provision} {c.act} Sb.
                                </a>
                              ))}
                            </div>
                          )}
                          <div className={styles.metaRow}>
                            {n.targetLabel && caseHref ? (
                              <Link href={caseHref} prefetch={false} scroll={false} className={styles.attachedCaseLink}>
                                {copy.noteAttachedTo}: {n.targetLabel}
                                <ArrowRight size={14} aria-hidden="true" />
                              </Link>
                            ) : n.targetLabel ? (
                              <span className={styles.statusBadgeOk}>{copy.noteAttachedTo}: {n.targetLabel}</span>
                            ) : (
                              <span>{copy.noteNotAttached}</span>
                            )}
                          </div>
                          {n.canEdit && !readOnlyPreview && (
                            <div className={styles.actionRow}>
                              {hasCases && (
                                <>
                                  <select
                                    aria-label={copy.noteAttachSelectPlaceholder}
                                    value={selectedTarget}
                                    onChange={(e) =>
                                      setAttachPickers((prev) => ({
                                        ...prev,
                                        [n.id]: e.target.value,
                                      }))
                                    }
                                    className={styles.smallBtn}
                                    style={{ maxWidth: '200px' }}
                                  >
                                    <option value="">{copy.noteAttachSelectPlaceholder}</option>
                                    {attachableCases.courtCases.length > 0 && (
                                      <optgroup label={copy.courtCasesGroup}>
                                        {attachableCases.courtCases.map((c) => (
                                          <option key={c.id} value={`COURT_CASE:${c.id}`}>
                                            {c.number} · {c.title}
                                          </option>
                                        ))}
                                      </optgroup>
                                    )}
                                    {attachableCases.investigationCases.length > 0 && (
                                      <optgroup label={copy.investigationCasesGroup}>
                                        {attachableCases.investigationCases.map((c) => (
                                          <option key={c.id} value={`INVESTIGATION_CASE:${c.id}`}>
                                            {c.number} · {c.title}
                                          </option>
                                        ))}
                                      </optgroup>
                                    )}
                                  </select>
                                  <button
                                    type="button"
                                    className={styles.smallBtn}
                                    onClick={() => void handleAttachNote(n.id, selectedTarget)}
                                  >
                                    {selectedTarget ? copy.noteAttachButton : copy.noteDetachButton}
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                className={styles.smallBtn}
                                onClick={() => void handleDeleteNote(n.id)}
                              >
                                {copy.noteDelete}
                              </button>
                            </div>
                          )}
                        </article>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </aside>
        </div>

        {/* Collapsible Operation Curated Library Administration (SCENARIO_MANAGE only) */}
        {canManage && (
          <details className={styles.adminDrawer}>
            <summary>{copy.adminSectionTitle}</summary>
            <div className={styles.adminGrid}>
              <BulkImportPanel
                eventId={eventId}
                copy={copy}
                disabled={aiBusy}
                onSaved={() => void loadCatalogAndNotes()}
              />
              <SourceEditorPanel
                eventId={eventId}
                copy={copy}
                disabled={aiBusy}
                onSaved={() => void loadCatalogAndNotes()}
              />
            </div>
          </details>
        )}
      </div>
    </AppShell>
  );
}

function SourceEditorPanel({
  eventId,
  copy,
  disabled,
  onSaved,
}: {
  eventId: string;
  copy: LegalLibraryCopy;
  disabled: boolean;
  onSaved: () => void;
}) {
  const empty = { act: '', provision: '', heading: '', text: '', effectiveFrom: '', effectiveTo: '', sourceUrl: '' };
  const [form, setForm] = useState(empty);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

  const save = async () => {
    if (disabled || busy || !checked) return;
    setBusy(true);
    setStatus('');
    const input: LegalSourceInput = { ...form, effectiveTo: form.effectiveTo || null, confirmedSource: true };
    const r = await apiClient.addLegalSource(eventId, input);
    setBusy(false);
    if (r.ok && r.data?.eventId === eventId) {
      setForm(empty);
      setChecked(false);
      setStatus(copy.sourceSaved);
      onSaved();
    } else {
      setStatus(r.error || copy.genericError);
    }
  };

  return (
    <section className={styles.pane}>
      <h3 className={styles.provisionTitle}>{copy.sourceEditorTitle}</h3>
      <p className={styles.metaRow}>{copy.sourceEditorHint}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}
      >
        <div className={styles.formGrid}>
          <label className={styles.field}>
            {copy.actNumber}
            <input
              required
              pattern="[0-9]{1,5}/[0-9]{4}"
              value={form.act}
              disabled={busy || disabled}
              onChange={(e) => {
                setForm((f) => ({ ...f, act: e.target.value }));
                setChecked(false);
              }}
            />
          </label>
          <label className={styles.field}>
            {copy.provisionLabel}
            <input
              required
              maxLength={100}
              value={form.provision}
              disabled={busy || disabled}
              onChange={(e) => {
                setForm((f) => ({ ...f, provision: e.target.value }));
                setChecked(false);
              }}
            />
          </label>
          <label className={styles.field}>
            {copy.effectiveFrom}
            <input
              required
              type="date"
              value={form.effectiveFrom}
              disabled={busy || disabled}
              onChange={(e) => {
                setForm((f) => ({ ...f, effectiveFrom: e.target.value }));
                setChecked(false);
              }}
            />
          </label>
          <label className={styles.field}>
            {copy.effectiveTo}
            <input
              type="date"
              value={form.effectiveTo}
              disabled={busy || disabled}
              onChange={(e) => {
                setForm((f) => ({ ...f, effectiveTo: e.target.value }));
                setChecked(false);
              }}
            />
          </label>
        </div>
        <label className={styles.field}>
          {copy.headingLabel}
          <input
            required
            maxLength={250}
            value={form.heading}
            disabled={busy || disabled}
            onChange={(e) => {
              setForm((f) => ({ ...f, heading: e.target.value }));
              setChecked(false);
            }}
          />
        </label>
        <label className={styles.field}>
          {copy.exactWording}
          <textarea
            required
            rows={4}
            minLength={20}
            maxLength={12000}
            value={form.text}
            disabled={busy || disabled}
            onChange={(e) => {
              setForm((f) => ({ ...f, text: e.target.value }));
              setChecked(false);
            }}
          />
        </label>
        <label className={styles.field}>
          {copy.officialUrl}
          <input
            required
            type="url"
            maxLength={1000}
            value={form.sourceUrl}
            disabled={busy || disabled}
            placeholder="https://e-sbirka.gov.cz/…"
            onChange={(e) => {
              setForm((f) => ({ ...f, sourceUrl: e.target.value }));
              setChecked(false);
            }}
          />
        </label>
        <label className={styles.checkRow}>
          <input
            type="checkbox"
            required
            checked={checked}
            disabled={busy || disabled}
            onChange={(e) => setChecked(e.target.checked)}
          />
          <span>{copy.confirmChecked}</span>
        </label>
        <button type="submit" className="btn btn-primary" disabled={busy || disabled || !checked}>
          {copy.saveSource}
        </button>
        {status && <p role="status" className={styles.infoBox}>{status}</p>}
      </form>
    </section>
  );
}

function BulkImportPanel({
  eventId,
  copy,
  disabled,
  onSaved,
}: {
  eventId: string;
  copy: LegalLibraryCopy;
  disabled: boolean;
  onSaved: () => void;
}) {
  const [sources, setSources] = useState<LegalSourceInput[]>([]);
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState(false);
  const [status, setStatus] = useState('');
  const [progress, setProgress] = useState(0);

  const pick = async (file: File | undefined) => {
    setSources([]);
    setChecked(false);
    setProgress(0);
    setStatus('');
    if (!file) return;
    try {
      if (file.size > 20 * 1024 * 1024) throw Error('File exceeds 20 MB');
      const parsed: unknown = JSON.parse(await file.text());
      if (
        !Array.isArray(parsed) ||
        !parsed.length ||
        parsed.length > 10000 ||
        !parsed.every(
          (x) => x && typeof x === 'object' && typeof (x as { text?: unknown }).text === 'string' && (x as { text: string }).text.length <= 12000,
        )
      ) {
        throw Error(copy.bulkImportHint);
      }
      setSources(parsed as LegalSourceInput[]);
    } catch (cause) {
      setStatus(cause instanceof Error ? cause.message : copy.genericError);
    }
  };

  const run = async () => {
    if (disabled || busy || !checked || !sources.length) return;
    setBusy(true);
    setStatus('');
    setProgress(0);
    let inserted = 0;
    let unchanged = 0;
    let processed = 0;
    try {
      while (processed < sources.length) {
        const batch: LegalSourceInput[] = [];
        let size = 0;
        for (const source of sources.slice(processed, processed + 100)) {
          if (batch.length && size + source.text.length > 350000) break;
          batch.push({ ...source, confirmedSource: true });
          size += source.text.length;
        }
        const res = await apiClient.importLegalSources(eventId, batch);
        if (!res.ok || !res.data) throw Error(res.error || copy.genericError);
        inserted += res.data.inserted;
        unchanged += res.data.unchanged;
        processed += batch.length;
        setProgress(processed);
      }
      setStatus(`${copy.bulkInserted}: ${inserted} · ${copy.bulkUnchanged}: ${unchanged}`);
      onSaved();
    } catch (cause) {
      setStatus(`${processed}/${sources.length} · ${cause instanceof Error ? cause.message : copy.genericError}`);
      onSaved();
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={styles.pane}>
      <h3 className={styles.provisionTitle}>{copy.bulkImportTitle}</h3>
      <p className={styles.metaRow}>{copy.bulkImportHint}</p>
      <label className={styles.field}>
        {copy.bulkDatasetLabel}
        <input
          type="file"
          accept=".json,application/json"
          disabled={busy || disabled}
          onChange={(e) => void pick(e.target.files?.[0])}
        />
      </label>
      {sources.length > 0 && (
        <>
          <p className={styles.metaRow}>
            {progress}/{sources.length}
          </p>
          <label className={styles.checkRow}>
            <input
              type="checkbox"
              checked={checked}
              disabled={busy || disabled}
              onChange={(e) => setChecked(e.target.checked)}
            />
            <span>{copy.bulkConfirm}</span>
          </label>
          <button
            className="btn btn-primary"
            type="button"
            disabled={busy || disabled || !checked}
            onClick={() => void run()}
          >
            {copy.bulkRun}
          </button>
        </>
      )}
      {status && <p role="status" className={styles.infoBox}>{status}</p>}
    </section>
  );
}
