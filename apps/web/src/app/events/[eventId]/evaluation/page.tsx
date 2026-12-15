'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, usePathname } from 'next/navigation';
import { AppShell } from '@/components/layout/AppShell';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import { RecordIdentifier } from '@/components/common/Badges';
import { ResourcePicker } from '@/components/common/ResourcePicker';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { workspaceLabel } from '@/lib/workspace-navigation';
import {
  Target,
  Eye,
  Plus,
  RefreshCw,
  Lock,
  Award,
  CheckCircle,
  X,
} from 'lucide-react';
import {
  EvaluationObservationRecordTypes,
  type EvaluationObservationRecordType,
  type EvaluationObjectiveItem,
  type EvaluationCriterionItem,
  type EvaluationObservationItem,
} from '@cyris/contracts';
import { observationCopy } from './observation-copy';
import { observationRecordHref } from './observation-record-href';
import { objectiveCopy } from './objective-copy';
import { lockCopy } from './lock-copy';
import styles from './observations.module.css';

const observationRecordLabels: Record<EvaluationObservationRecordType, string> = {
  evidence: 'nav.evidence',
  incident: 'nav.incidents',
  operational_task: 'nav.tasks',
  case: 'nav.cases',
};

type ObservationResult = NonNullable<EvaluationObservationItem['result']>;
const OBSERVATION_WINDOW = 50;
const foldObservation = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export default function EvaluationPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const { currentUser, viewAs, loading } = useAuth();
  if (loading) return <AppShell><LoadingState /></AppShell>;
  const scope = JSON.stringify([
    eventId,
    currentUser?.user.id,
    viewAs?.id,
    currentUser?.memberships.find(membership => membership.eventId === eventId),
    currentUser?.platformPermissions,
  ]);
  return <EvaluationWorkspace key={scope} eventId={eventId} />;
}

function EvaluationWorkspace({ eventId }: { eventId: string }) {
  const pathname = usePathname();
  const { hasPermission, viewAs, previewInvalid } = useAuth();
  const { formatTime, locale, t } = usePreferences();
  const tr = (label: string) => workspaceLabel(locale, label);
  const copy = observationCopy[locale];
  const formId = useId();
  const objective = objectiveCopy[locale];
  const lock = lockCopy[locale];

  const activeTab = pathname.endsWith('/observations') ? 'OBSERVATIONS' : 'OBJECTIVES';

  const [objectives, setObjectives] = useState<EvaluationObjectiveItem[]>([]);
  const [observations, setObservations] = useState<EvaluationObservationItem[]>([]);
  const [observationPage, setObservationPage] = useState(1);
  const requestedObservationPage = useRef(1);
  const pagerFocus = useRef(false);
  const observationPager = useRef<HTMLElement>(null);
  const [observationResult, setObservationResult] = useState<ObservationResult | ''>('');
  const [observationSearch, setObservationSearch] = useState('');
  const observationSearchInput = useRef<HTMLInputElement>(null);
  const searchTerms = foldObservation(observationSearch.trim()).split(/\s+/).filter(Boolean);
  const matchesSearch = (item: EvaluationObservationItem) => {
    const searchable = foldObservation([item.note, item.relatedResourceIdentifier, item.relatedResourceTitle].filter(Boolean).join(' '));
    return searchTerms.every(term => searchable.includes(term));
  };
  const visibleObservations = observations.filter(item =>
    (!observationResult || item.result === observationResult) && matchesSearch(item));
  const resetObservationFilters = () => {
    setObservationSearch('');
    setObservationResult('');
    observationSearchInput.current?.focus();
  };
  const limitedObservations = observations.length >= OBSERVATION_WINDOW;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<'unavailable' | 'forbidden' | null>(null);
  const loadRequest = useRef<AbortController | null>(null);
  const ready = !loading && !loadError;

  // Fast Live Observation Form State
  const [selectedObjectiveId, setSelectedObjectiveId] = useState('');
  const [selectedCriterionId, setSelectedCriterionId] = useState('');
  const [relatedRecordId, setRelatedRecordId] = useState('');
  const [relatedRecordType, setRelatedRecordType] = useState<EvaluationObservationRecordType>('evidence');
  const [note, setNote] = useState('');
  const [result, setResult] = useState<ObservationResult>('MET');
  const [score, setScore] = useState<number | ''>('');
  const [scoreInvalid, setScoreInvalid] = useState(false);
  const scoreField = useRef<HTMLInputElement>(null);
  const [savingObservation, setSavingObservation] = useState(false);
  const [savedObservationId, setSavedObservationId] = useState<string | null>(null);
  const savedObservation = observations.find(item => item.id === savedObservationId);
  const savedOutsideFilter = !!(savedObservation && !visibleObservations.includes(savedObservation));
  const savedObservationRow = useRef<HTMLDivElement>(null);
  const focusSavedObservation = useRef(false);

  useEffect(() => {
    if (!focusSavedObservation.current) return;
    focusSavedObservation.current = false;
    savedObservationRow.current?.focus();
  }, [observationResult, observationSearch]);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Modal: Add Objective
  const [showAddObjModal, setShowAddObjModal] = useState(false);
  const [newObjCode, setNewObjCode] = useState('');
  const [newObjTitle, setNewObjTitle] = useState('');
  const [newObjDesc, setNewObjDesc] = useState('');
  const [newObjWeight, setNewObjWeight] = useState('1.0');
  const [submittingObj, setSubmittingObj] = useState(false);
  const [objectiveError, setObjectiveError] = useState<string | null>(null);
  const restoreObjectiveFocus = useRef(false);
  const newObjectiveButton = useRef<HTMLButtonElement>(null);
  const refreshEvaluationButton = useRef<HTMLButtonElement>(null);

  const [locking, setLocking] = useState(false);
  const [showLockDialog, setShowLockDialog] = useState(false);
  const [lockOutcome, setLockOutcome] = useState<'unknown' | 'rejected' | null>(null);
  const lockInFlight = useRef(false);
  const restoreLockFocus = useRef(false);
  const finalPhase = objectives.some(item => item.status === 'PUBLISHED') ? 'published'
    : objectives.some(item => item.status === 'LOCKED') ? 'locked' : null;

  const local = (cs: string, en: string, de: string, pl: string) => locale === 'cs' ? cs : locale === 'de' ? de : locale === 'pl' ? pl : en;
  const [criterionObjectiveId, setCriterionObjectiveId] = useState('');
  const [criterionDescription, setCriterionDescription] = useState('');
  const [criterionType, setCriterionType] = useState<EvaluationCriterionItem['measurementType']>('SCORE');
  const [criterionMaximum, setCriterionMaximum] = useState('');
  const [criterionSaving, setCriterionSaving] = useState(false);
  const [criterionError, setCriterionError] = useState('');
  const criterionObjective = objectives.find(o => o.id === criterionObjectiveId);
  const selectedObjective = objectives.find(o => o.id === selectedObjectiveId);
  const selectedCriterion = selectedObjective?.criteria.find(c => c.id === selectedCriterionId);
  const evaluationClosed = Boolean(finalPhase);
  const measurementLabels: Record<EvaluationCriterionItem['measurementType'], string> = {
    OBSERVATION: local('Pozorování', 'Observation', 'Beobachtung', 'Obserwacja'),
    BOOLEAN: local('Ano / ne', 'Yes / no', 'Ja / nein', 'Tak / nie'),
    SCALE: local('Stupnice', 'Scale', 'Skala', 'Skala'),
    SCORE: local('Body', 'Score', 'Punkte', 'Punkty'),
  };
  const criterionLabel = local('Kritérium', 'Criterion', 'Kriterium', 'Kryterium');
  const maximumLabel = local('Maximum bodů', 'Maximum score', 'Maximalpunktzahl', 'Maksymalna liczba punktów');
  const addCriterionLabel = local('Přidat kritérium', 'Add criterion', 'Kriterium hinzufügen', 'Dodaj kryterium');
  const scoreLimit = selectedCriterion?.maximumScore ?? 100;

  const local = (cs: string, en: string, de: string, pl: string) => locale === 'cs' ? cs : locale === 'de' ? de : locale === 'pl' ? pl : en;
  const [criterionObjectiveId, setCriterionObjectiveId] = useState('');
  const [criterionDescription, setCriterionDescription] = useState('');
  const [criterionType, setCriterionType] = useState<EvaluationCriterionItem['measurementType']>('SCORE');
  const [criterionMaximum, setCriterionMaximum] = useState('');
  const [criterionSaving, setCriterionSaving] = useState(false);
  const [criterionError, setCriterionError] = useState('');
  const criterionObjective = objectives.find(o => o.id === criterionObjectiveId);
  const selectedObjective = objectives.find(o => o.id === selectedObjectiveId);
  const selectedCriterion = selectedObjective?.criteria.find(c => c.id === selectedCriterionId);
  const measurementLabels: Record<EvaluationCriterionItem['measurementType'], string> = {
    OBSERVATION: local('Pozorování', 'Observation', 'Beobachtung', 'Obserwacja'),
    BOOLEAN: local('Ano / ne', 'Yes / no', 'Ja / nein', 'Tak / nie'),
    SCALE: local('Stupnice', 'Scale', 'Skala', 'Skala'),
    SCORE: local('Body', 'Score', 'Punkte', 'Punkty'),
  };
  const criterionLabel = local('Kritérium', 'Criterion', 'Kriterium', 'Kryterium');
  const maximumLabel = local('Maximum bodů', 'Maximum score', 'Maximalpunktzahl', 'Maksymalna liczba punktów');
  const addCriterionLabel = local('Přidat kritérium', 'Add criterion', 'Kriterium hinzufügen', 'Dodaj kryterium');
  const scoreLimit = selectedCriterion?.maximumScore ?? 100;

  const canManage = !viewAs && hasPermission('evaluation.manage', eventId);

  const canLock = !viewAs && hasPermission('evaluation.lock', eventId) && !previewInvalid;
  const lockEligible = canLock && ready && objectives.length > 0 && !finalPhase;
  useDialogAccessibility(showLockDialog && canLock, () => {
    if (!lockInFlight.current) setShowLockDialog(false);
  });
  const canObserve = !viewAs && !previewInvalid && hasPermission('evaluation.observe', eventId);
  const authoringReady = ready && !finalPhase && !locking && lockOutcome !== 'unknown';
  const canAddObjective = canManage && authoringReady;
  const canAddObservation = canObserve && authoringReady;
  useDialogAccessibility(Boolean(criterionObjective) && canAddObjective, () => {
    if (!criterionSaving) setCriterionObjectiveId('');
  });
  useDialogAccessibility(showAddObjModal && canAddObjective, () => { if (!submittingObj) setShowAddObjModal(false); });
  useDialogAccessibility(Boolean(criterionObjective && canAddObjective), () => {
    if (!criterionSaving) setCriterionObjectiveId('');
  });

  const fetchData = useCallback(async (page = requestedObservationPage.current) => {
    requestedObservationPage.current = page;
    loadRequest.current?.abort();
    const controller = new AbortController();
    loadRequest.current = controller;
    setLoading(true);
    setLoadError(null);
    const fail = (status?: number) => {
      setObjectives([]);
      setObservations([]);
      setLoadError(status === 401 || status === 403 || status === 404 ? 'forbidden' : 'unavailable');
    };
    try {
      const [objsRes, obsRes] = await Promise.all([
        apiClient.listEvaluationObjectives(eventId, undefined, controller.signal),
        apiClient.listEvaluationObservations(eventId, { limit: OBSERVATION_WINDOW, page }, controller.signal),
      ]);
      if (controller.signal.aborted) return;
      if (!objsRes.ok || !Array.isArray(objsRes.data) || !obsRes.ok || !Array.isArray(obsRes.data)) {
        const denied = [objsRes.status, obsRes.status].find(status => status === 401 || status === 403 || status === 404);
        fail(denied);
        return;
      }
      const nextObjectives = objsRes.data;
      setObjectives(nextObjectives);
      setObservations(obsRes.data);
      setObservationPage(page);
      setSelectedObjectiveId(current => nextObjectives.some(objective => objective.id === current) ? current : '');
      return nextObjectives;
    } catch {
      if (!controller.signal.aborted) fail();
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    void fetchData();
    return () => loadRequest.current?.abort();
  }, [fetchData]);

  useEffect(() => {
    if (loading || !pagerFocus.current || !observationPager.current) return;
    pagerFocus.current = false;
    observationPager.current.focus();
  }, [loading]);

  const openObservationPage = (page: number) => {
    if (loading || savingObservation || page < 1) return;
    pagerFocus.current = true;
    void fetchData(page);
  };

  const handleFastObservationSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canAddObservation || savingObservation) return;
    if ((selectedObjectiveId && !selectedObjective) || (selectedCriterionId && !selectedCriterion)) {
      setSaveError(copy.saveError);
      return;
    }
    if (!note.trim()) {
      setSaveError(copy.missingNote);
      return;
    }

    if (selectedCriterionId && !selectedCriterion) {
      setSaveError(local('Vyberte znovu dostupné kritérium.', 'Select an available criterion again.', 'Wählen Sie erneut ein verfügbares Kriterium.', 'Wybierz ponownie dostępne kryterium.'));
      return;
    }
    if (score !== '' && (!Number.isInteger(score) || score < 0 || score > scoreLimit)) {
      setScoreInvalid(true);
      scoreField.current?.focus();
      return;
    }

    setSavingObservation(true);
    setSavedObservationId(null);
    setSaveError(null);
    try {
      const res = await apiClient.createEvaluationObservation(eventId, {
        objectiveId: selectedObjectiveId || undefined,
        criterionId: selectedCriterion?.id,
        relatedResourceId: relatedRecordId || undefined,
        observationType: selectedCriterion ? 'CRITERION_EVALUATION' : 'NOTE',
        note: note.trim(),
        result: result || undefined,
        score: score === '' ? undefined : score,
      });

      if (res.ok && res.data) {
        const saved = res.data;
        setSavedObservationId(saved.id);
        setNote('');
        setRelatedRecordId('');
        setScore('');
        if (observationPage === 1) {
          setObservations((current) => [saved, ...current.filter(({ id }) => id !== saved.id)].slice(0, OBSERVATION_WINDOW));
        } else {
          await fetchData(1);
        }
      } else {
        setSaveError(res.status === 404 && relatedRecordId ? copy.recordUnavailable : copy.saveError);
      }
    } catch {
      setSaveError(copy.saveError);
    } finally {
      setSavingObservation(false);
    }
  };

  const openCriterion = (objectiveId: string) => {
    setCriterionDescription('');
    setCriterionType('SCORE');
    setCriterionMaximum('');
    setCriterionError('');
    setCriterionObjectiveId(objectiveId);
  };

  const handleCreateCriterion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canAddObjective || !criterionObjective || criterionSaving) return;
    const description = criterionDescription.trim();
    const maximum = criterionMaximum === '' ? undefined : Number(criterionMaximum);
    if (!description || (maximum !== undefined && (!Number.isInteger(maximum) || maximum < 1 || maximum > 2147483647))) {
      setCriterionError(local('Zkontrolujte popis a maximální počet bodů.', 'Check the description and maximum score.', 'Prüfen Sie Beschreibung und Maximalpunktzahl.', 'Sprawdź opis i maksymalną liczbę punktów.'));
      return;
    }
    const objectiveId = criterionObjective.id;
    setCriterionSaving(true);
    setCriterionError('');
    try {
      const response = await apiClient.createEvaluationCriterion(eventId, objectiveId, {
        description,
        measurementType: criterionType,
        maximumScore: maximum,
        sequence: Math.max(-1, ...criterionObjective.criteria.map(c => c.sequence)) + 1,
      });
      if (!response.ok || !response.data) throw new Error('Criterion creation failed');
      const saved = response.data;
      setObjectives(current => current.map(o => o.id === objectiveId
        ? { ...o, criteria: [...o.criteria.filter(c => c.id !== saved.id), saved].sort((a, b) => a.sequence - b.sequence) }
        : o));
      setCriterionObjectiveId('');
    } catch {
      setCriterionError(local('Kritérium se nepodařilo uložit.', 'Could not save the criterion.', 'Kriterium konnte nicht gespeichert werden.', 'Nie udało się zapisać kryterium.'));
    } finally {
      setCriterionSaving(false);
    }
  };

  useEffect(() => {
    if (loading || !restoreObjectiveFocus.current) return;
    restoreObjectiveFocus.current = false;
    if (document.activeElement === document.body) {
      (newObjectiveButton.current ?? refreshEvaluationButton.current)?.focus();
    }
  }, [loading]);

  const openCriterion = (objectiveId: string) => {
    setCriterionDescription('');
    setCriterionType('SCORE');
    setCriterionMaximum('');
    setCriterionError('');
    setCriterionObjectiveId(objectiveId);
  };

  const handleCreateCriterion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canAddObjective || !criterionObjective || criterionSaving) return;
    const description = criterionDescription.trim();
    const scored = criterionType === 'SCORE' || criterionType === 'SCALE';
    const maximum = !scored || criterionMaximum === '' ? undefined : Number(criterionMaximum);
    if (!description || (maximum !== undefined && (!Number.isInteger(maximum) || maximum < 1 || maximum > 2147483647))) {
      setCriterionError(local('Zkontrolujte popis a maximální počet bodů.', 'Check the description and maximum score.', 'Prüfen Sie Beschreibung und Maximalpunktzahl.', 'Sprawdź opis i maksymalną liczbę punktów.'));
      return;
    }
    const objectiveId = criterionObjective.id;
    setCriterionSaving(true);
    setCriterionError('');
    try {
      const response = await apiClient.createEvaluationCriterion(eventId, objectiveId, {
        description,
        measurementType: criterionType,
        maximumScore: maximum,
        sequence: Math.max(-1, ...criterionObjective.criteria.map(c => c.sequence)) + 1,
      });
      if (!response.ok || !response.data) throw new Error('Criterion creation failed');
      const saved = response.data;
      setObjectives(current => current.map(o => o.id === objectiveId
        ? { ...o, criteria: [...o.criteria.filter(c => c.id !== saved.id), saved].sort((a, b) => a.sequence - b.sequence) }
        : o));
      setCriterionObjectiveId('');
    } catch {
      setCriterionError(local('Kritérium se nepodařilo uložit.', 'Could not save the criterion.', 'Kriterium konnte nicht gespeichert werden.', 'Nie udało się zapisać kryterium.'));
    } finally {
      setCriterionSaving(false);
    }
  };

  const handleCreateObjective = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canAddObjective || submittingObj) return;
    if (!newObjCode.trim() || !newObjTitle.trim() || !newObjDesc.trim()) {
      setObjectiveError(objective.required);
      return;
    }
    const weight = Number(newObjWeight);
    if (!Number.isInteger(weight) || weight < 1 || weight > 10) {
      setObjectiveError(objective.weightHint);
      return;
    }

    setObjectiveError(null);
    setSubmittingObj(true);
    try {
      const res = await apiClient.createEvaluationObjective(eventId, {
        code: newObjCode.trim(),
        title: newObjTitle.trim(),
        description: newObjDesc.trim(),
        weight,
        status: 'ACTIVE',
      });

      if (res.ok && res.data) {
        restoreObjectiveFocus.current = true;
        setShowAddObjModal(false);
        setNewObjCode('');
        setNewObjTitle('');
        setNewObjDesc('');
        fetchData();
      } else {
        setObjectiveError(!res.status || res.status >= 500 ? objective.unconfirmed : objective.rejected);
      }
    } catch {
      setObjectiveError(objective.unconfirmed);
    } finally {
      setSubmittingObj(false);
    }
  };

  const handleRefresh = async () => {
    if (lockInFlight.current) return;
    if (await fetchData()) setLockOutcome(null);
  };

  useEffect(() => {
    if (!restoreLockFocus.current || locking || loading) return;
    restoreLockFocus.current = false;
    if (document.activeElement === document.body) refreshEvaluationButton.current?.focus();
  }, [locking, loading]);

  const handleLockEvaluation = async () => {
    if (!showLockDialog || !lockEligible || lockOutcome === 'unknown' || lockInFlight.current) return;
    lockInFlight.current = true;
    setLocking(true);
    setLockOutcome(null);
    let response: Awaited<ReturnType<typeof apiClient.lockEvaluation>> | undefined;
    try {
      response = await apiClient.lockEvaluation(eventId, { reason: 'Exercise evaluation phase locked.' });
    } catch {
      // A transport failure does not determine whether the write reached the server.
    }
    restoreLockFocus.current = true;
    setShowLockDialog(false);
    try {
      const current = await fetchData();
      const confirmed = current?.some(item => item.status === 'LOCKED' || item.status === 'PUBLISHED');
      if (!confirmed) {
        const rejected = !response?.ok && !!response?.status && response.status >= 400 && response.status < 500;
        setLockOutcome(rejected ? 'rejected' : 'unknown');
      }
    } finally {
      lockInFlight.current = false;
      setLocking(false);
    }
  };

  return (
    <AppShell
      title="Exercise Evaluation"
      breadcrumbs={[{ label: 'Evaluation', href: `/events/${eventId}/evaluation` }]}
      actions={
        <div className={styles.actions}>
          <button
            ref={refreshEvaluationButton}
            onClick={handleRefresh}
            disabled={loading || locking}
            className="btn btn-secondary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}
          >
            <RefreshCw size={13} className={loading ? 'spin' : ''} />
            {tr("Refresh")}
          </button>
          <Link href={`/events/${eventId}/evaluation/after-action`} className="btn btn-secondary">
            <Award size={13} aria-hidden="true" style={{ color: 'var(--color-accent-ops)' }} />
            {copy.afterAction}
          </Link>
          {canAddObjective && (
            <button
              ref={newObjectiveButton}
              onClick={() => { setObjectiveError(null); setShowAddObjModal(true); }}
              className="btn btn-primary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}
            >
              <Plus size={14} />
              {objective.open}
            </button>
          )}
          {lockEligible && (
            <button
              onClick={() => { setLockOutcome(null); setShowLockDialog(true); }}
              disabled={locking || lockOutcome === 'unknown'}
              className="btn btn-ghost"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}
            >
              <Lock size={13} />
              {lock.action}
            </button>
          )}
        </div>
      }
    >
      <div className={styles.workspace}>
        {ready && finalPhase && (
          <p role="status" style={{ margin: 0, color: 'var(--color-text-secondary)' }}>{lock[finalPhase]}</p>
        )}
        {canLock && lockOutcome && (
          <p role="alert" style={{ margin: 0, color: 'var(--color-text-secondary)' }}>{lock[lockOutcome]}</p>
        )}
        <div className={styles.navigationRow}>
          <nav aria-label={copy.navigation} className={styles.navigation}>
            <Link href={`/events/${eventId}/evaluation/observations`}
              aria-current={activeTab === 'OBSERVATIONS' ? 'page' : undefined}>
              <Eye size={14} aria-hidden="true" />
              <span>{copy.observations}{ready && observationPage === 1 && !limitedObservations ? ` (${observations.length})` : ''}</span>
            </Link>
            <Link href={`/events/${eventId}/evaluation`}
              aria-current={activeTab === 'OBJECTIVES' ? 'page' : undefined}>
              <Target size={14} aria-hidden="true" />
              <span>{copy.objectives}{ready ? ` (${objectives.length})` : ''}</span>
            </Link>
          </nav>
          <p className={styles.confidential}>{copy.confidential}</p>
        </div>

        {loading ? (
          <LoadingState message={tr("Loading evaluation framework...")} />
        ) : loadError ? (
          <ErrorState message={loadError === 'forbidden' ? copy.workspaceForbidden : copy.workspaceUnavailable} onRetry={handleRefresh} />
        ) : activeTab === 'OBSERVATIONS' ? (
          <div className={canAddObservation ? styles.withAuthoring : undefined}>
            {/* Left Column: Observations Log */}
            <div
              style={{
                backgroundColor: 'var(--color-bg-surface)',
                border: '1px solid var(--color-border-subtle)',
                borderRadius: 'var(--radius-sm)',
                overflow: 'hidden',
                boxShadow: 'var(--shadow-sm)',
              }}
            >
              <div
                style={{
                  padding: '12px 16px',
                  backgroundColor: 'var(--color-bg-panel)',
                  borderBottom: '1px solid var(--color-border-subtle)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: '12px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                  color: 'var(--color-text-main)',
                }}
              >
                <span>{tr("Recorded Live Observations")}</span>
                <span role="status" style={{ fontSize: '11px', color: 'var(--color-text-dim)', fontWeight: 500 }}>
                  {copy.shown}: {visibleObservations.length} / {observations.length}
                </span>
              </div>

              {observations.length > 0 && (
                <div className={styles.logFilters}>
                  <label>
                    <span>{copy.searchObservations}</span>
                    <input type="search" className="field-input" ref={observationSearchInput}
                      value={observationSearch} onChange={event => setObservationSearch(event.target.value)} />
                  </label>
                  <label>
                    <span>{copy.filterAssessment}</span>
                    <select className="field-input" value={observationResult}
                      onChange={event => setObservationResult(event.target.value as ObservationResult | '')}>
                      <option value="">{copy.allAssessments}</option>
                      {Object.entries(copy.results).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </label>
                  {(limitedObservations || observationPage > 1) && <p>{local(
                    'Hledání a filtry platí pro tuto stránku.',
                    'Search and filters apply to this page.',
                    'Suche und Filter gelten für diese Seite.',
                    'Wyszukiwanie i filtry dotyczą tej strony.',
                  )}</p>}
                </div>
              )}
              {observations.length === 0 ? (
                <div style={{ padding: '40px 20px', textAlign: 'center', color: 'var(--color-text-dim)', fontSize: '12px' }}>
                  {observationPage > 1 ? local('Na této stránce nejsou další pozorování.', 'No more observations on this page.', 'Keine weiteren Beobachtungen auf dieser Seite.', 'Brak dalszych obserwacji na tej stronie.') : canAddObservation ? copy.emptyWithAuthoring : copy.emptyReadOnly}
                </div>
              ) : visibleObservations.length === 0 ? (
                <div className={styles.logNoMatch}>
                  <p>{searchTerms.length ? copy.noSearchMatch : copy.noAssessmentMatch}</p>
                  <button type="button" className="btn btn-ghost" onClick={resetObservationFilters}>{copy.resetObservationFilters}</button>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  {visibleObservations.map((obs) => {
                    const recordHref = observationRecordHref(eventId, obs.relatedResourceType, obs.relatedResourceId);
                    const recordLabel = [obs.relatedResourceIdentifier, obs.relatedResourceTitle].filter(Boolean).join(' · ');
                    return <div
                      key={obs.id}
                      ref={obs.id === savedObservationId ? savedObservationRow : undefined}
                      tabIndex={obs.id === savedObservationId ? -1 : undefined}
                      style={{
                        padding: '14px 16px',
                        borderBottom: '1px solid var(--color-border-subtle)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                      }}
                    >
                      <div className={styles.recordMetadata}>
                        <div>
                          <span style={{ color: 'var(--color-text-dim)', fontFamily: 'var(--font-mono)' }}>
                            {formatTime(obs.observedAt)}
                          </span>
                          {obs.objectiveCode && (
                            <RecordIdentifier id={obs.objectiveCode} prefix="" />
                          )}
                          {obs.targetUnitName && (
                            <span style={{ color: 'var(--color-text-secondary)', fontWeight: 500 }}>
                              {copy.unit}: {obs.targetUnitName}
                            </span>
                          )}
                        </div>
                        <div>
                          {obs.result && (
                            <span
                              style={{
                                padding: '1px 6px',
                                borderRadius: '3px',
                                backgroundColor: 'var(--color-bg-panel)',
                                border: '1px solid var(--color-border-subtle)',
                                fontSize: '10px',
                                fontFamily: 'var(--font-mono)',
                                color: 'var(--color-text-main)',
                              }}
                            >
                              {copy.results[obs.result]}
                            </span>
                          )}
                          {obs.score !== null && obs.score !== undefined && (
                            <span
                              style={{
                                padding: '1px 6px',
                                borderRadius: '3px',
                                backgroundColor: 'rgba(245, 158, 11, 0.15)',
                                color: 'var(--color-accent-ops)',
                                fontWeight: 700,
                                fontSize: '10px',
                                fontFamily: 'var(--font-mono)',
                              }}
                            >
                              {copy.scoreLabel}: {obs.score}
                            </span>
                          )}
                        </div>
                      </div>

                      {obs.criterionDescription && <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>{criterionLabel}: {obs.criterionDescription}</div>}
                      <p style={{ margin: 0, fontSize: '13px', color: 'var(--color-text-main)', lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>
                        {obs.note}
                      </p>

                      {obs.relatedResourceId && recordLabel && (
                        <div className={styles.recordReference}>
                          <span>{copy.relatedRecord}</span>
                          {recordHref ? (
                            <Link href={recordHref}>
                              {recordLabel}
                            </Link>
                          ) : <span>{recordLabel}</span>}
                        </div>
                      )}
                    </div>;
                  })}
                </div>
              )}
              {(observationPage > 1 || limitedObservations) && (
                <nav ref={observationPager} tabIndex={-1}
                  aria-label={local('Stránky pozorování', 'Observation pages', 'Beobachtungsseiten', 'Strony obserwacji')}
                  className={styles.logFilters} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                  <button type="button" className="btn btn-secondary" disabled={observationPage === 1 || savingObservation}
                    onClick={() => openObservationPage(observationPage - 1)}>{local('Předchozí', 'Previous', 'Zurück', 'Poprzednia')}</button>
                  <span>{local('Stránka', 'Page', 'Seite', 'Strona')} {observationPage}</span>
                  <button type="button" className="btn btn-secondary" disabled={!limitedObservations || savingObservation}
                    onClick={() => openObservationPage(observationPage + 1)}>{local('Další', 'Next', 'Weiter', 'Następna')}</button>
                </nav>
              )}
            </div>

            {/* Right Column: Fast Live Observation Form */}
            {canAddObservation && <div
              style={{
                backgroundColor: 'var(--color-bg-surface)',
                border: '1px solid var(--color-border-subtle)',
                borderRadius: 'var(--radius-sm)',
                padding: '16px',
                boxShadow: 'var(--shadow-sm)',
                height: 'fit-content',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', borderBottom: '1px solid var(--color-border-subtle)', paddingBottom: '10px', marginBottom: '14px' }}>
                <Eye size={15} style={{ color: 'var(--color-accent-ops)' }} />
                <h3 style={{ margin: 0, fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--color-text-main)' }}>
                  {copy.heading}
                </h3>
              </div>

              {savedObservation && (
                <div style={{ marginBottom: '12px', padding: '8px 12px', backgroundColor: 'rgba(34, 197, 94, 0.15)', border: '1px solid rgba(34, 197, 94, 0.3)', borderRadius: 'var(--radius-xs)', color: 'var(--color-status-success)', fontSize: '12px' }}>
                  <div role="status" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <CheckCircle size={13} aria-hidden="true" /> {savedOutsideFilter ? copy.savedOutsideFilter : copy.saved}
                  </div>
                  {savedOutsideFilter && <button type="button" className="btn btn-secondary" style={{ marginTop: '8px' }}
                    onClick={() => {
                      focusSavedObservation.current = true;
                      if (savedObservation && !matchesSearch(savedObservation)) setObservationSearch('');
                      setObservationResult(savedObservation.result ?? '');
                    }}>
                    {copy.showSaved}
                  </button>}
                </div>
              )}

              {saveError && (
                <div role="alert" style={{ marginBottom: '12px', padding: '8px 12px', backgroundColor: 'rgba(239, 68, 68, 0.15)', border: '1px solid rgba(239, 68, 68, 0.3)', borderRadius: 'var(--radius-xs)', color: 'var(--color-danger)', fontSize: '12px' }}>
                  {saveError}
                </div>
              )}

              <form onSubmit={handleFastObservationSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '12px' }}>
                <div>
                  <label htmlFor={`${formId}-objective`} className="field-label">
                    {copy.objective}
                  </label>
                  <select
                    id={`${formId}-objective`}
                    disabled={savingObservation}
                    value={selectedObjectiveId}
                    onChange={(e) => { setSelectedObjectiveId(e.target.value); setSelectedCriterionId(''); setScore(''); setScoreInvalid(false); }}
                    style={{
                      width: '100%',
                      padding: '6px 8px',
                      backgroundColor: 'var(--color-bg-panel)',
                      border: '1px solid var(--color-border-subtle)',
                      borderRadius: 'var(--radius-xs)',
                      color: 'var(--color-text-main)',
                      fontSize: '12px',
                    }}
                  >
                    <option value="">{copy.general}</option>
                    {objectives.map((obj) => (
                      <option key={obj.id} value={obj.id}>
                        {obj.code} — {obj.title}
                      </option>
                    ))}
                  </select>
                </div>

                {selectedObjective && selectedObjective.criteria.length > 0 && (
                  <div>
                    <label htmlFor={`${formId}-criterion`} className="field-label">{criterionLabel}</label>
                    <select id={`${formId}-criterion`} className="field-input" value={selectedCriterionId}
                      disabled={savingObservation || evaluationClosed}
                      onChange={e => { setSelectedCriterionId(e.target.value); setScore(''); setScoreInvalid(false); }}>
                      <option value="">{copy.general}</option>
                      {selectedObjective.criteria.map(c => (
                        <option key={c.id} value={c.id}>{c.description} · {measurementLabels[c.measurementType]}</option>
                      ))}
                    </select>
                    {selectedCriterion?.maximumScore != null && <small>{maximumLabel}: {scoreLimit}</small>}
                  </div>
                )}
                <div>
                  <label htmlFor={`${formId}-record-type`} className="field-label">{copy.recordType}</label>
                  <select
                    id={`${formId}-record-type`}
                    className="field-input"
                    value={relatedRecordType}
                    disabled={savingObservation}
                    onChange={(event) => {
                      setRelatedRecordType(event.target.value as EvaluationObservationRecordType);
                      setRelatedRecordId('');
                    }}
                  >
                    {EvaluationObservationRecordTypes.map((type) => (
                      <option key={type} value={type}>{t(observationRecordLabels[type])}</option>
                    ))}
                  </select>
                </div>
                <ResourcePicker
                  eventId={eventId}
                  types={relatedRecordType}
                  value={relatedRecordId}
                  onChange={setRelatedRecordId}
                  label={copy.optionalRecord}
                  disabled={savingObservation}
                />

                <div>
                  <label htmlFor={`${formId}-note`} className="field-label">
                    {copy.note} <span aria-hidden="true" style={{ color: 'var(--color-danger)' }}>*</span>
                  </label>
                  <textarea
                    id={`${formId}-note`}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    rows={4}
                    maxLength={10000}
                    disabled={savingObservation}
                    style={{
                      width: '100%',
                      padding: '6px 8px',
                      backgroundColor: 'var(--color-bg-panel)',
                      border: '1px solid var(--color-border-subtle)',
                      borderRadius: 'var(--radius-xs)',
                      color: 'var(--color-text-main)',
                      fontSize: '12px',
                      lineHeight: 1.4,
                    }}
                    required
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <div>
                    <label htmlFor={`${formId}-result`} className="field-label">
                      {copy.result}
                    </label>
                    <select
                      id={`${formId}-result`}
                      disabled={savingObservation}
                      value={result}
                      onChange={(e) => setResult(e.target.value as ObservationResult)}
                      style={{
                        width: '100%',
                        padding: '6px 8px',
                        backgroundColor: 'var(--color-bg-panel)',
                        border: '1px solid var(--color-border-subtle)',
                        borderRadius: 'var(--radius-xs)',
                        color: 'var(--color-text-main)',
                        fontSize: '11px',
                      }}
                    >
                      {Object.entries(copy.results).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor={`${formId}-score`} className="field-label">
                      {copy.score}
                    </label>
                    <input
                      id={`${formId}-score`}
                      ref={scoreField}
                      disabled={savingObservation}
                      type="number"
                      min="0"
                      max={scoreLimit}
                      step="1"
                      value={score}
                      aria-invalid={scoreInvalid || undefined}
                      aria-describedby={`${formId}-score-hint${scoreInvalid ? ' ' + formId + '-score-error' : ''}`}
                      onInvalid={(event) => {
                        event.preventDefault();
                        setScoreInvalid(true);
                        scoreField.current?.focus();
                      }}
                      onChange={(event) => {
                        setScore(event.target.value === '' ? '' : event.target.valueAsNumber);
                        setScoreInvalid(false);
                      }}
                      style={{
                        width: '100%',
                        padding: '6px 8px',
                        backgroundColor: 'var(--color-bg-panel)',
                        border: '1px solid var(--color-border-subtle)',
                        borderRadius: 'var(--radius-xs)',
                        color: 'var(--color-text-main)',
                        fontFamily: 'var(--font-mono)',
                        fontSize: '11px',
                      }}
                    />
                    <p id={`${formId}-score-hint`}>{copy.scoreHint.replace('100', String(scoreLimit))}</p>
                    {scoreInvalid && (
                      <p id={`${formId}-score-error`} role="alert" style={{ color: 'var(--color-danger)' }}>
                        {copy.scoreError.replace('100', String(scoreLimit))}
                      </p>
                    )}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={savingObservation || evaluationClosed}
                  className="btn btn-primary"
                  style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px', marginTop: '6px' }}
                >
                  <CheckCircle size={14} />
                  {savingObservation ? copy.saving : copy.save}
                </button>
              </form>
            </div>}
          </div>
        ) : (
          <div className={styles.objectivesPanel}>
            {objectives.length === 0 ? (
              <p className={styles.noObjectives}>{objective.empty}</p>
            ) : (
              <table className={styles.objectivesTable} role="table" aria-label={copy.objectives}>
                <thead role="rowgroup">
                  <tr role="row">
                    <th scope="col" role="columnheader">{objective.code}</th>
                    <th scope="col" role="columnheader">{objective.titleAndDescription}</th>
                    <th scope="col" role="columnheader">{objective.category}</th>
                    <th scope="col" role="columnheader">{objective.weight}</th>
                    <th scope="col" role="columnheader">{objective.criteria}</th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {objectives.map((obj) => (
                    <tr role="row" key={obj.id}>
                      <td role="cell" className={styles.objectiveCode}>
                        <span className={styles.objectiveIdentifier}>{obj.code}</span>
                      </td>
                      <td role="cell" className={styles.objectiveName}>
                        <strong>{obj.title}</strong>
                        {obj.description && <div className={styles.objectiveDescription}>{obj.description}</div>}
                      </td>
                      <td role="cell">
                        <span className={styles.mobileObjectiveLabel} aria-hidden="true">{objective.category}</span>
                        <span>{!obj.category || obj.category === 'GENERAL' ? objective.general : obj.category}</span>
                      </td>
                      <td role="cell">
                        <span className={styles.mobileObjectiveLabel} aria-hidden="true">{objective.weight}</span>
                        <span>{obj.weight ?? 1}</span>
                      </td>
                      <td role="cell">
                        <span className={styles.mobileObjectiveLabel} aria-hidden="true">{objective.criteria}</span>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          {(obj.criteria ?? []).map(c => (
                            <div key={c.id} style={{ overflowWrap: 'anywhere' }}>
                              <div style={{ color: 'var(--color-text-main)' }}>{c.description}</div>
                              <small>{measurementLabels[c.measurementType]}{c.maximumScore != null ? ` · ${maximumLabel}: ${c.maximumScore}` : ''}</small>
                            </div>
                          ))}
                          {(!obj.criteria || obj.criteria.length === 0) && <span>0</span>}
                          {canAddObjective && (
                            <button type="button" className="btn btn-secondary" onClick={() => openCriterion(obj.id)}>
                              <Plus size={12} /> {addCriterionLabel}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>

      {criterionObjective && canAddObjective && (
        <div className="modal-backdrop" role="presentation" onClick={() => { if (!criterionSaving) setCriterionObjectiveId(''); }}>
          <div className="modal-dialog" role="dialog" aria-modal="true" aria-label={addCriterionLabel}
            style={{ maxWidth: '480px' }} onClick={e => e.stopPropagation()}>
            <h3>{addCriterionLabel}</h3>
            <p>{criterionObjective.code} — {criterionObjective.title}</p>
            <form onSubmit={handleCreateCriterion} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {criterionError && <p role="alert">{criterionError}</p>}
              <label className="field-label" htmlFor={`${formId}-criterion-description`}>{criterionLabel}</label>
              <textarea className="field-input" id={`${formId}-criterion-description`} required rows={3}
                maxLength={2000} disabled={criterionSaving} value={criterionDescription}
                onChange={e => setCriterionDescription(e.target.value)} />
              <label className="field-label" htmlFor={`${formId}-criterion-type`}>{local('Způsob hodnocení', 'Measurement type', 'Messverfahren', 'Typ pomiaru')}</label>
              <select className="field-input" id={`${formId}-criterion-type`} disabled={criterionSaving} value={criterionType}
                onChange={e => { setCriterionType(e.target.value as EvaluationCriterionItem['measurementType']); setCriterionMaximum(''); }}>
                {Object.entries(measurementLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              {(criterionType === 'SCORE' || criterionType === 'SCALE') && <>
                <label className="field-label" htmlFor={`${formId}-criterion-maximum`}>{maximumLabel}</label>
                <input className="field-input" id={`${formId}-criterion-maximum`} type="number" min={1} max={2147483647} step={1}
                  disabled={criterionSaving} value={criterionMaximum} onChange={e => setCriterionMaximum(e.target.value)} />
              </>}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="button" className="btn btn-secondary" disabled={criterionSaving} onClick={() => setCriterionObjectiveId('')}>{tr('Cancel')}</button>
                <button type="submit" className="btn btn-primary" disabled={criterionSaving}>{criterionSaving ? copy.saving : addCriterionLabel}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showLockDialog && canLock && (
        <div className="modal-backdrop" role="presentation" onClick={() => { if (!lockInFlight.current) setShowLockDialog(false); }}>
          <div className="modal-dialog" role="dialog" aria-modal="true" aria-labelledby={`${formId}-lock-heading`}
            aria-describedby={`${formId}-lock-description`} onClick={event => event.stopPropagation()} style={{ maxWidth: '440px' }}>
            <h3 id={`${formId}-lock-heading`} style={{ margin: '0 0 8px', fontSize: '15px' }}>{lock.heading}</h3>
            <p id={`${formId}-lock-description`} style={{ margin: '0 0 16px', color: 'var(--color-text-secondary)' }}>{lock.explanation}</p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', gap: '8px' }}>
              <button type="button" className="btn btn-secondary" disabled={locking} onClick={() => setShowLockDialog(false)}>{lock.cancel}</button>
              <button type="button" className="btn btn-primary" disabled={locking || !lockEligible} onClick={() => void handleLockEvaluation()}>
                {locking ? lock.pending : lock.confirm}
              </button>
            </div>
          </div>
        </div>
      )}
      {criterionObjective && canAddObjective && (
        <div className="modal-backdrop" role="presentation" onClick={() => { if (!criterionSaving) setCriterionObjectiveId(''); }}>
          <div className="modal-dialog" role="dialog" aria-modal="true" aria-label={addCriterionLabel}
            style={{ maxWidth: '480px' }} onClick={e => e.stopPropagation()}>
            <h3>{addCriterionLabel}</h3>
            <p>{criterionObjective.code} — {criterionObjective.title}</p>
            <form onSubmit={handleCreateCriterion} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {criterionError && <p role="alert">{criterionError}</p>}
              <label className="field-label" htmlFor={`${formId}-criterion-description`}>{criterionLabel}</label>
              <textarea className="field-input" id={`${formId}-criterion-description`} required rows={3}
                maxLength={2000} disabled={criterionSaving} value={criterionDescription}
                onChange={e => setCriterionDescription(e.target.value)} />
              <label className="field-label" htmlFor={`${formId}-criterion-type`}>{local('Způsob hodnocení', 'Measurement type', 'Messverfahren', 'Typ pomiaru')}</label>
              <select className="field-input" id={`${formId}-criterion-type`} disabled={criterionSaving} value={criterionType}
                onChange={e => { setCriterionType(e.target.value as EvaluationCriterionItem['measurementType']); setCriterionMaximum(''); }}>
                {Object.entries(measurementLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              {(criterionType === 'SCORE' || criterionType === 'SCALE') && <>
                <label className="field-label" htmlFor={`${formId}-criterion-maximum`}>{maximumLabel}</label>
                <input className="field-input" id={`${formId}-criterion-maximum`} type="number" min={1} max={2147483647} step={1}
                  disabled={criterionSaving} value={criterionMaximum} onChange={e => setCriterionMaximum(e.target.value)} />
              </>}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="button" className="btn btn-secondary" disabled={criterionSaving} onClick={() => setCriterionObjectiveId('')}>{tr('Cancel')}</button>
                <button type="submit" className="btn btn-primary" disabled={criterionSaving}>{criterionSaving ? copy.saving : addCriterionLabel}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* New Objective Modal */}
      {showAddObjModal && canAddObjective && (
        <div className="modal-backdrop" role="presentation" onClick={() => { if (!submittingObj) setShowAddObjModal(false); }}>
          <div className="modal-dialog" role="dialog" aria-modal="true" aria-labelledby={`${formId}-obj-heading`} onClick={(e) => e.stopPropagation()} style={{ maxWidth: '480px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
              <h3 id={`${formId}-obj-heading`} style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: 'var(--color-text-main)' }}>
                {objective.title}
              </h3>
              <button className="btn btn-ghost" type="button" aria-label={objective.close} disabled={submittingObj} onClick={() => { if (!submittingObj) setShowAddObjModal(false); }}>
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleCreateObjective} aria-busy={submittingObj} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <label htmlFor={`${formId}-obj-code`} style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '4px' }}>
                  {objective.code} *
                </label>
                <input
                  type="text"
                  id={`${formId}-obj-code`}
                  disabled={submittingObj}
                  value={newObjCode}
                  maxLength={64}
                  onChange={(e) => setNewObjCode(e.target.value)}
                  placeholder="OBJ-01"
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    backgroundColor: 'var(--color-bg-panel)',
                    border: '1px solid var(--color-border-subtle)',
                    borderRadius: 'var(--radius-xs)',
                    color: 'var(--color-text-main)',
                    fontFamily: 'var(--font-mono)',
                    fontSize: '12px',
                  }}
                  required
                />
              </div>

              <div>
                <label htmlFor={`${formId}-obj-name`} style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '4px' }}>
                  {objective.name} *
                </label>
                <input
                  type="text"
                  id={`${formId}-obj-name`}
                  disabled={submittingObj}
                  value={newObjTitle}
                  maxLength={255}
                  onChange={(e) => setNewObjTitle(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    backgroundColor: 'var(--color-bg-panel)',
                    border: '1px solid var(--color-border-subtle)',
                    borderRadius: 'var(--radius-xs)',
                    color: 'var(--color-text-main)',
                    fontSize: '12px',
                  }}
                  required
                />
              </div>

              <div>
                <label htmlFor={`${formId}-obj-description`} style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '4px' }}>
                  {objective.description} *
                </label>
                <textarea
                  id={`${formId}-obj-description`}
                  disabled={submittingObj}
                  value={newObjDesc}
                  required
                  maxLength={5000}
                  onChange={(e) => setNewObjDesc(e.target.value)}
                  rows={3}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    backgroundColor: 'var(--color-bg-panel)',
                    border: '1px solid var(--color-border-subtle)',
                    borderRadius: 'var(--radius-xs)',
                    color: 'var(--color-text-main)',
                    fontSize: '12px',
                  }}
                />
              </div>

              <div>
                <label htmlFor={`${formId}-obj-weight`} style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '4px' }}>
                  {objective.weight}
                </label>
                <input
                  type="number"
                  id={`${formId}-obj-weight`}
                  disabled={submittingObj}
                  aria-describedby={`${formId}-obj-weight-hint`}
                  required
                  step="1"
                  min="1"
                  max="10"
                  value={newObjWeight}
                  onChange={(e) => setNewObjWeight(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    backgroundColor: 'var(--color-bg-panel)',
                    border: '1px solid var(--color-border-subtle)',
                    borderRadius: 'var(--radius-xs)',
                    color: 'var(--color-text-main)',
                    fontFamily: 'var(--font-mono)',
                    fontSize: '12px',
                  }}
                />
              </div>

              <p id={`${formId}-obj-weight-hint`} style={{ margin: 0 }}>{objective.weightHint}</p>
              {objectiveError && <p role="alert" style={{ margin: 0, color: 'var(--color-danger)' }}>{objectiveError}</p>}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '8px' }}>
                <button type="button" className="btn btn-secondary" disabled={submittingObj} onClick={() => { if (!submittingObj) setShowAddObjModal(false); }}>
                  {tr("Cancel")}
                </button>
                <button type="submit" disabled={submittingObj} className="btn btn-primary">
                  {submittingObj ? objective.pending : objective.create}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
