'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, usePathname } from 'next/navigation';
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
import styles from './observations.module.css';

const observationRecordRoutes: Record<EvaluationObservationRecordType, string> = {
  evidence: 'evidence',
  incident: 'incidents',
  operational_task: 'tasks',
  case: 'cases',
};

const observationRecordLabels: Record<EvaluationObservationRecordType, string> = {
  evidence: 'nav.evidence',
  incident: 'nav.incidents',
  operational_task: 'nav.tasks',
  case: 'nav.cases',
};

type ObservationResult = NonNullable<EvaluationObservationItem['result']>;

export default function EvaluationPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const { currentUser, viewAs, loading } = useAuth();
  if (loading) return <AppShell><LoadingState /></AppShell>;
  const scope = JSON.stringify([eventId, currentUser?.user.id, viewAs?.id,
    currentUser?.memberships.find(m => m.eventId === eventId)?.permissions, currentUser?.platformPermissions]);
  return <EvaluationWorkspace key={scope} eventId={eventId} />;
}

function EvaluationWorkspace({ eventId }: { eventId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const { hasPermission, viewAs, previewInvalid } = useAuth();
  const { formatTime, locale, t } = usePreferences();
  const tr = (label: string) => workspaceLabel(locale, label);
  const copy = observationCopy[locale];
  const formId = useId();

  const activeTab = pathname.endsWith('/observations') ? 'OBSERVATIONS' : 'OBJECTIVES';

  const [objectives, setObjectives] = useState<EvaluationObjectiveItem[]>([]);
  const [observations, setObservations] = useState<EvaluationObservationItem[]>([]);
  const [observationPage, setObservationPage] = useState(1);
  const pageSize = 50;
  const latestLoad = useRef(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Fast Live Observation Form State
  const [selectedObjectiveId, setSelectedObjectiveId] = useState('');
  const [selectedCriterionId, setSelectedCriterionId] = useState('');
  const [relatedRecordId, setRelatedRecordId] = useState('');
  const [relatedRecordType, setRelatedRecordType] = useState<EvaluationObservationRecordType>('evidence');
  const [note, setNote] = useState('');
  const [result, setResult] = useState<ObservationResult>('MET');
  const [score, setScore] = useState<number | ''>('');
  const [savingObservation, setSavingObservation] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Modal: Add Objective
  const [showAddObjModal, setShowAddObjModal] = useState(false);
  const [newObjCode, setNewObjCode] = useState('');
  const [newObjTitle, setNewObjTitle] = useState('');
  const [newObjDesc, setNewObjDesc] = useState('');
  const [newObjWeight, setNewObjWeight] = useState('1.0');
  const [submittingObj, setSubmittingObj] = useState(false);
  const [objectiveError, setObjectiveError] = useState('');
  const [lockError, setLockError] = useState('');
  useDialogAccessibility(showAddObjModal, () => { if (!submittingObj) setShowAddObjModal(false); });

  const [locking, setLocking] = useState(false);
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
  const evaluationClosed = objectives.some(o => o.status === 'LOCKED' || o.status === 'PUBLISHED');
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
  useDialogAccessibility(Boolean(criterionObjective), () => {
    if (!criterionSaving) setCriterionObjectiveId('');
  });

  const canManage = !viewAs && hasPermission('evaluation.manage', eventId);
  const canLock = !viewAs && hasPermission('evaluation.lock', eventId);
  const canObserve = !viewAs && !previewInvalid && hasPermission('evaluation.observe', eventId);

  const fetchData = async (page = observationPage) => {
    const loadId = ++latestLoad.current;
    setLoading(true);
    setError(null);
    try {
      const [objsRes, obsRes] = await Promise.all([
        apiClient.listEvaluationObjectives(eventId),
        apiClient.listEvaluationObservations(eventId, { page, limit: pageSize }),
      ]);
      if (loadId !== latestLoad.current) return;
      if (!objsRes.ok || !objsRes.data || !obsRes.ok || !obsRes.data) {
        throw new Error(objsRes.error || obsRes.error || local('Vyhodnocení se nepodařilo načíst.', 'Could not load evaluation.', 'Auswertung konnte nicht geladen werden.', 'Nie udało się wczytać oceny.'));
      }
      setObjectives(objsRes.data);
      setObservations(obsRes.data);
      setObservationPage(page);
    } catch (err) {
      if (loadId === latestLoad.current) setError(err instanceof Error ? err.message : copy.saveError);
    } finally {
      if (loadId === latestLoad.current) setLoading(false);
    }
  };

  useEffect(() => {
    void fetchData(1);
    return () => { latestLoad.current++; };
  }, [eventId]);

  const handleFastObservationSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canObserve || savingObservation || evaluationClosed) return;
    if ((selectedObjectiveId && !selectedObjective) || (selectedCriterionId && !selectedCriterion)) {
      setSaveError(copy.saveError);
      return;
    }
    if (score !== '' && (!Number.isInteger(score) || score < 0 || score > scoreLimit)) {
      setSaveError(local('Zadejte platný počet bodů.', 'Enter a valid score.', 'Geben Sie eine gültige Punktzahl ein.', 'Wpisz prawidłową liczbę punktów.'));
      return;
    }
    if (!note.trim()) {
      setSaveError(copy.missingNote);
      return;
    }

    setSavingObservation(true);
    setSaveSuccess(false);
    setSaveError(null);
    try {
      const res = await apiClient.createEvaluationObservation(eventId, {
        objectiveId: selectedObjectiveId || undefined,
        criterionId: selectedCriterion?.id,
        relatedResourceId: relatedRecordId || undefined,
        observationType: selectedCriterion ? 'CRITERION_EVALUATION' : 'NOTE',
        note: note.trim(),
        result: result || undefined,
        score: score !== '' ? Number(score) : undefined,
      });

      if (res.ok && res.data) {
        const saved = res.data;
        setSaveSuccess(true);
        setNote('');
        setRelatedRecordId('');
        setScore('');
        if (observationPage === 1) setObservations(current => [saved, ...current.filter(({ id }) => id !== saved.id)].slice(0, pageSize));
        await fetchData(1);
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
    if (!canManage || previewInvalid || evaluationClosed || !criterionObjective || criterionSaving) return;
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

  const handleCreateObjective = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || evaluationClosed || submittingObj) return;
    const weight = Number(newObjWeight);
    if (!newObjCode.trim() || !newObjTitle.trim() || !newObjDesc.trim() || !Number.isInteger(weight) || weight < 1 || weight > 2147483647) {
      setObjectiveError(local('Vyplňte kód, název, popis a kladnou celočíselnou váhu.', 'Enter a code, title, description and positive whole-number weight.', 'Geben Sie Code, Titel, Beschreibung und ein positives ganzzahliges Gewicht ein.', 'Wpisz kod, tytuł, opis i dodatnią wagę całkowitą.'));
      return;
    }
    setSubmittingObj(true);
    setObjectiveError('');
    try {
      const res = await apiClient.createEvaluationObjective(eventId, {
        code: newObjCode.trim(), title: newObjTitle.trim(), description: newObjDesc.trim(), weight, status: 'ACTIVE',
      });
      if (!res.ok || !res.data) throw new Error('Objective creation failed');
      setShowAddObjModal(false);
      setNewObjCode('');
      setNewObjTitle('');
      setNewObjDesc('');
      setNewObjWeight('1');
      await fetchData();
    } catch {
      setObjectiveError(local('Cíl se nepodařilo uložit.', 'Could not save the objective.', 'Ziel konnte nicht gespeichert werden.', 'Nie udało się zapisać celu.'));
    } finally {
      setSubmittingObj(false);
    }
  };

  const handleLockEvaluation = async () => {
    if (!canLock || locking || evaluationClosed || loading || error || objectives.length === 0) return;
    if (!confirm(local('Uzamknout vyhodnocení? Další úpravy nebudou možné.', 'Lock evaluation? Further edits will be disabled.', 'Auswertung sperren? Weitere Änderungen sind nicht möglich.', 'Zablokować ocenę? Dalsze zmiany nie będą możliwe.'))) return;
    setLocking(true);
    setLockError('');
    try {
      const res = await apiClient.lockEvaluation(eventId, { reason: 'Exercise evaluation phase locked.' });
      if (!res.ok) throw new Error('Lock failed');
      await fetchData();
    } catch {
      setLockError(local('Vyhodnocení se nepodařilo uzamknout.', 'Could not lock evaluation.', 'Auswertung konnte nicht gesperrt werden.', 'Nie udało się zablokować oceny.'));
    } finally {
      setLocking(false);
    }
  };

  return (
    <AppShell
      title="Exercise Evaluation"
      breadcrumbs={[{ label: 'Evaluation', href: `/events/${eventId}/evaluation` }]}
      actions={
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            onClick={() => void fetchData()}
            className="btn btn-secondary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}
          >
            <RefreshCw size={13} className={loading ? 'spin' : ''} />
            {tr("Refresh")}
          </button>
          <button
            onClick={() => router.push(`/events/${eventId}/evaluation/after-action`)}
            className="btn btn-secondary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}
          >
            <Award size={13} style={{ color: 'var(--color-accent-ops)' }} />
            After Action Review
          </button>
          {canManage && (
            <button
              onClick={() => { setObjectiveError(''); setShowAddObjModal(true); }}
              disabled={evaluationClosed || loading || Boolean(error)}
              className="btn btn-primary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}
            >
              <Plus size={14} />
              New Objective
            </button>
          )}
          {canLock && (
            <button
              onClick={handleLockEvaluation}
              disabled={locking || evaluationClosed || loading || Boolean(error) || objectives.length === 0}
              className="btn btn-ghost"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}
            >
              <Lock size={13} />
              Lock
            </button>
          )}
        </div>
      }
    >
      <div style={{ padding: '24px 32px', display: 'flex', flexDirection: 'column', gap: '20px', maxWidth: '1400px' }}>
        {lockError && <p role="alert">{lockError}</p>}
        {/* Navigation Tabs */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderBottom: '1px solid var(--color-border-subtle)',
            paddingBottom: '8px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', fontSize: '13px' }}>
            <button
              onClick={() => router.push(`/events/${eventId}/evaluation/observations`)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '6px 10px',
                background: 'transparent',
                border: 'none',
                borderBottom: activeTab === 'OBSERVATIONS' ? '2px solid var(--color-accent-ops)' : '2px solid transparent',
                color: activeTab === 'OBSERVATIONS' ? 'var(--color-accent-ops)' : 'var(--color-text-dim)',
                fontWeight: activeTab === 'OBSERVATIONS' ? 700 : 500,
                cursor: 'pointer',
              }}
            >
              <Eye size={14} />
              {local('Průběžná pozorování', 'Live observations', 'Laufende Beobachtungen', 'Bieżące obserwacje')}
            </button>
            <button
              onClick={() => router.push(`/events/${eventId}/evaluation`)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '6px 10px',
                background: 'transparent',
                border: 'none',
                borderBottom: activeTab === 'OBJECTIVES' ? '2px solid var(--color-accent-ops)' : '2px solid transparent',
                color: activeTab === 'OBJECTIVES' ? 'var(--color-accent-ops)' : 'var(--color-text-dim)',
                fontWeight: activeTab === 'OBJECTIVES' ? 700 : 500,
                cursor: 'pointer',
              }}
            >
              <Target size={14} />
              Exercise Objectives ({objectives.length})
            </button>
          </div>

          <div style={{ fontSize: '11px', fontFamily: 'var(--font-mono)', color: 'var(--color-text-dim)' }}>
            Confidential · Evaluator / Exercise Control Access Only
          </div>
        </div>

        {loading ? (
          <LoadingState message={tr("Loading evaluation framework...")} />
        ) : error ? (
          <ErrorState message={error} onRetry={() => void fetchData()} />
        ) : activeTab === 'OBSERVATIONS' ? (
          <div className={canObserve ? styles.withAuthoring : undefined}>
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
                <span style={{ fontSize: '11px', color: 'var(--color-text-dim)', fontWeight: 500 }}>
                  {local('Na stránce', 'On this page', 'Auf dieser Seite', 'Na tej stronie')}: {observations.length}
                </span>
              </div>

              {observations.length === 0 ? (
                <div style={{ padding: '40px 20px', textAlign: 'center', color: 'var(--color-text-dim)', fontSize: '12px' }}>
                  {observationPage > 1 ? local('Na této stránce nejsou další pozorování.', 'No more observations on this page.', 'Keine weiteren Beobachtungen auf dieser Seite.', 'Brak dalszych obserwacji na tej stronie.') : local('Zatím nejsou zaznamenána žádná pozorování.', 'No observations recorded yet.', 'Noch keine Beobachtungen erfasst.', 'Nie zapisano jeszcze obserwacji.')}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  {observations.map((obs) => {
                    const recordType = EvaluationObservationRecordTypes.find((type) => type === obs.relatedResourceType);
                    const recordLabel = [obs.relatedResourceIdentifier, obs.relatedResourceTitle].filter(Boolean).join(' · ');
                    return <div
                      key={obs.id}
                      style={{
                        padding: '14px 16px',
                        borderBottom: '1px solid var(--color-border-subtle)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '11px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ color: 'var(--color-text-dim)', fontFamily: 'var(--font-mono)' }}>
                            {formatTime(obs.observedAt)}
                          </span>
                          {obs.objectiveCode && (
                            <RecordIdentifier id={obs.objectiveCode} prefix="" />
                          )}
                          {obs.targetUnitName && (
                            <span style={{ color: 'var(--color-text-secondary)', fontWeight: 500 }}>
                              Unit: {obs.targetUnitName}
                            </span>
                          )}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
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
                              Score: {obs.score}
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
                          {recordType ? (
                            <Link href={`/events/${eventId}/${observationRecordRoutes[recordType]}/${obs.relatedResourceId}`}>
                              {recordLabel}
                            </Link>
                          ) : <span>{recordLabel}</span>}
                        </div>
                      )}
                    </div>;
                  })}
                </div>
              )}
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '12px 16px' }}>
                <button type="button" className="btn btn-secondary" disabled={observationPage === 1 || savingObservation}
                  onClick={() => void fetchData(observationPage - 1)}>{local('Předchozí', 'Previous', 'Zurück', 'Poprzednia')}</button>
                <span>{local('Strana', 'Page', 'Seite', 'Strona')} {observationPage}</span>
                <button type="button" className="btn btn-secondary" disabled={observations.length < pageSize || savingObservation}
                  onClick={() => void fetchData(observationPage + 1)}>{local('Další', 'Next', 'Weiter', 'Następna')}</button>
              </div>
            </div>

            {/* Right Column: Fast Live Observation Form */}
            {canObserve && <div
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

              {saveSuccess && (
                <div role="status" style={{ marginBottom: '12px', padding: '8px 12px', backgroundColor: 'rgba(34, 197, 94, 0.15)', border: '1px solid rgba(34, 197, 94, 0.3)', borderRadius: 'var(--radius-xs)', color: 'var(--color-status-success)', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <CheckCircle size={13} aria-hidden="true" /> {copy.saved}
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
                    onChange={(e) => { setSelectedObjectiveId(e.target.value); setSelectedCriterionId(''); setScore(''); }}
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
                      onChange={e => { setSelectedCriterionId(e.target.value); setScore(''); }}>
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
                      disabled={savingObservation}
                      type="number"
                      min="0"
                      max={scoreLimit}
                      step={1}
                      value={score}
                      onChange={(e) => setScore(e.target.value ? Number(e.target.value) : '')}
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
          /* OBJECTIVES TAB */
          <div
            style={{
              backgroundColor: 'var(--color-bg-surface)',
              border: '1px solid var(--color-border-subtle)',
              borderRadius: 'var(--radius-sm)',
              overflow: 'hidden',
              boxShadow: 'var(--shadow-sm)',
            }}
          >
            <table style={{ width: '100%', textAlign: 'left', borderCollapse: 'collapse', fontSize: '12px' }}>
              <thead>
                <tr style={{ backgroundColor: 'var(--color-bg-panel)', borderBottom: '1px solid var(--color-border-subtle)', color: 'var(--color-text-dim)', textTransform: 'uppercase', fontFamily: 'var(--font-mono)', fontSize: '11px' }}>
                  <th style={{ padding: '10px 16px', width: '120px' }}>{tr("Code")}</th>
                  <th style={{ padding: '10px 16px' }}>{tr("Title & Description")}</th>
                  <th style={{ padding: '10px 16px', width: '120px' }}>{tr("Category")}</th>
                  <th style={{ padding: '10px 16px', width: '90px' }}>{tr("Weight")}</th>
                  <th style={{ padding: '10px 16px', minWidth: '180px' }}>{local('Kritéria', 'Criteria', 'Kriterien', 'Kryteria')}</th>
                </tr>
              </thead>
              <tbody>
                {objectives.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ padding: '32px', textAlign: 'center', color: 'var(--color-text-dim)' }}>
                      No evaluation objectives registered for this event.
                    </td>
                  </tr>
                ) : (
                  objectives.map((obj) => (
                    <tr key={obj.id} style={{ borderBottom: '1px solid var(--color-border-subtle)' }}>
                      <td style={{ padding: '12px 16px', fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--color-accent-ops)' }}>
                        <RecordIdentifier id={obj.code} prefix="" />
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <div style={{ fontWeight: 600, color: 'var(--color-text-main)' }}>{obj.title}</div>
                        {obj.description && (
                          <div style={{ color: 'var(--color-text-secondary)', fontSize: '11px', marginTop: '2px' }}>{obj.description}</div>
                        )}
                      </td>
                      <td style={{ padding: '12px 16px', fontFamily: 'var(--font-mono)', color: 'var(--color-text-dim)' }}>
                        {obj.category || 'GENERAL'}
                      </td>
                      <td style={{ padding: '12px 16px', fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--color-text-main)' }}>
                        {obj.weight ?? 1.0}
                      </td>
                      <td style={{ padding: '12px 16px', color: 'var(--color-text-dim)' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          {obj.criteria.map(c => (
                            <div key={c.id} style={{ overflowWrap: 'anywhere' }}>
                              <div style={{ color: 'var(--color-text-main)' }}>{c.description}</div>
                              <small>{measurementLabels[c.measurementType]}{c.maximumScore != null ? ` · ${maximumLabel}: ${c.maximumScore}` : ''}</small>
                            </div>
                          ))}
                          {obj.criteria.length === 0 && <span>—</span>}
                          {canManage && !previewInvalid && !evaluationClosed && (
                            <button type="button" className="btn btn-secondary" onClick={() => openCriterion(obj.id)}>
                              <Plus size={12} /> {addCriterionLabel}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {criterionObjective && canManage && !previewInvalid && !evaluationClosed && (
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
      {showAddObjModal && canManage && !evaluationClosed && (
        <div className="modal-backdrop" role="presentation" onClick={() => { if (!submittingObj) setShowAddObjModal(false); }}>
          <div className="modal-dialog" role="dialog" aria-modal="true" aria-label="Add Evaluation Objective" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '480px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
              <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: 'var(--color-text-main)' }}>
                Add Evaluation Objective
              </h3>
              <button className="btn btn-ghost" type="button" onClick={() => setShowAddObjModal(false)}>
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleCreateObjective} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {objectiveError && <p role="alert">{objectiveError}</p>}
              <div>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '4px' }}>
                  Objective Code *
                </label>
                <input
                  type="text"
                  value={newObjCode}
                  maxLength={64}
                  onChange={(e) => setNewObjCode(e.target.value)}
                  placeholder="e.g. OBJ-INC-01"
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
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '4px' }}>
                  Title *
                </label>
                <input
                  type="text"
                  value={newObjTitle}
                  maxLength={255}
                  onChange={(e) => setNewObjTitle(e.target.value)}
                  placeholder="e.g. Timely Initial Incident Assessment"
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
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '4px' }}>
                  {tr("Description")}
                </label>
                <textarea
                  value={newObjDesc}
                  required
                  maxLength={5000}
                  onChange={(e) => setNewObjDesc(e.target.value)}
                  rows={3}
                  placeholder="Details of performance expectations..."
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
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '4px' }}>
                  {tr("Weight")}
                </label>
                <input
                  type="number"
                  step="1"
                  min="1"
                  max="2147483647"
                  required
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

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '8px' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowAddObjModal(false)}>
                  {tr("Cancel")}
                </button>
                <button type="submit" disabled={submittingObj} className="btn btn-primary">
                  {submittingObj ? 'Creating...' : 'Create Objective'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
