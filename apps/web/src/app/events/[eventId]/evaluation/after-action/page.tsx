'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useParams, useRouter } from 'next/navigation';
import { AppShell } from '@/components/layout/AppShell';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import { RecordIdentifier } from '@/components/common/Badges';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { useEvent } from '@/contexts/EventContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { PrintSheet } from '@/components/print/PrintSheet';
import {
  Award,
  ArrowLeft,
  RefreshCw,
  FileText,
  Globe,
  CheckCircle,
  Printer,
} from 'lucide-react';
import type { AfterActionReviewResponse } from '@cyris/contracts';
import { evaluationObservationTypeLabel, observationCopy } from '../observation-copy';
import { ReviewMetrics } from './review-metrics';
import styles from './review.module.css';

export default function AfterActionPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const { currentUser, viewAs, loading } = useAuth();
  if (loading) return <AppShell><LoadingState /></AppShell>;
  const scope = JSON.stringify([
    eventId,
    currentUser?.user.id,
    viewAs?.id,
    currentUser?.memberships.find((membership) => membership.eventId === eventId)?.permissions,
    currentUser?.platformPermissions,
  ]);
  return <AfterActionWorkspace key={scope} eventId={eventId} />;
}

function AfterActionWorkspace({ eventId }: { eventId: string }) {
  const router = useRouter();
  const { hasPermission,viewAs } = useAuth();
  const { currentEvent } = useEvent();
  const { formatTime,locale,t } = usePreferences();
  const tr=(c:string,e:string,d:string,p:string)=>locale==='cs'?c:locale==='de'?d:locale==='pl'?p:e;
  const statusLabel=(value:string)=>t('status.'+value.toLowerCase());
  const title = tr('Závěrečné vyhodnocení','After Action Review','Abschlussauswertung','Ocena końcowa');

  const [aar, setAar] = useState<AfterActionReviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [publishing, setPublishing] = useState(false);
  const [confirmPublishOpen, setConfirmPublishOpen] = useState(false);
  const [publishMessage, setPublishMessage] = useState<string | null>(null);

  const canPublish = !viewAs&&hasPermission('evaluation.publish',eventId);
  useDialogAccessibility(confirmPublishOpen, () => {
    if (!publishing) setConfirmPublishOpen(false);
  });

  const fetchAar = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getAfterActionReview(eventId);
      if (res.ok && res.data) {
        setAar(res.data);
      } else {
        setError(res.error || 'Failed to compile After Action Review');
      }
    } catch (err: any) {
      setError(err.message || 'Network error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (eventId) {
      fetchAar();
    }
  }, [eventId]);

  const handlePublish = async () => {
    if (!canPublish||publishing||!aar) return;
    setPublishing(true);
    try {
      const res = await apiClient.publishEvaluation(eventId, {
        notes: 'Official After Action Review concluded.',
      });
      if (res.ok) {
        setConfirmPublishOpen(false);
        setPublishMessage(tr('Vyhodnocení zveřejněno.','Review published.','Bericht veröffentlicht.','Ocena opublikowana.'));
        fetchAar();
      }else setError(res.error||tr('Zveřejnění selhalo.','Publication failed.','Veröffentlichung fehlgeschlagen.','Publikacja nie powiodła się.'));
    }catch{setError(tr('Zveřejnění selhalo.','Publication failed.','Veröffentlichung fehlgeschlagen.','Publikacja nie powiodła się.'));} finally {
      setPublishing(false);
    }
  };

  const criterionSummaries = new Map(aar?.criterionSummaries?.map(summary => [summary.criterionId, summary] as const));
  const resultLabels = observationCopy[locale].results;
  const reportSections = aar && (
    <div className={styles.reportBody}>
      {/* Executive Synthesis Summary */}
      <div
        style={{
          backgroundColor: 'var(--color-bg-surface)',
          border: '1px solid var(--color-border-subtle)',
          borderRadius: 'var(--radius-sm)',
          padding: '20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
          boxShadow: 'var(--shadow-sm)',
        }}
      >
        <h3 style={{ margin: 0, fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--color-text-main)', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <FileText size={14} style={{ color: 'var(--color-accent-ops)' }} />
          {tr('Souhrn operace','Operation summary','Einsatzübersicht','Podsumowanie operacji')}
        </h3>
        <p style={{ margin: 0, color: 'var(--color-text-secondary)', fontSize: '13px', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
          {tr('Pozorování','Observations','Beobachtungen','Obserwacje')}: {aar.observationsCount} · {tr('Cíle','Objectives','Ziele','Cele')}: {aar.objectivesCount} · {tr('Aktualizováno','Updated','Aktualisiert','Zaktualizowano')}: {formatTime(aar.generatedAt)}.
        </p>
      </div>

      <ReviewMetrics review={aar} />

      {/* Performance by Objective */}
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
            fontFamily: 'var(--font-mono)',
            fontSize: '12px',
            fontWeight: 700,
            textTransform: 'uppercase',
            color: 'var(--color-text-main)',
          }}
        >
          {tr('Hodnocení cílů','Objective assessment','Zielbewertung','Ocena celów')} ({aar.objectives.length})
        </div>

        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {aar.objectives.map((obj) => (
            <div key={obj.id} style={{ padding: '16px', borderBottom: '1px solid var(--color-border-subtle)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <RecordIdentifier id={obj.code} prefix="" />
                  <span style={{ fontWeight: 600, color: 'var(--color-text-main)', fontSize: '13px' }}>{obj.title}</span>
                </div>
                <span style={{ fontSize: '11px', fontFamily: 'var(--font-mono)', color: 'var(--color-text-dim)' }}>
                  {tr('Váha','Weight','Gewichtung','Waga')}: {obj.weight ?? 1.0}
                </span>
              </div>

              {obj.description && (
                <p style={{ margin: 0, color: 'var(--color-text-secondary)', fontSize: '12px' }}>{obj.description}</p>
              )}

              <div style={{ display: 'flex', alignItems: 'center', gap: '16px', fontSize: '11px', fontFamily: 'var(--font-mono)', color: 'var(--color-text-dim)', paddingTop: '4px' }}>
                <span>{tr('Kritéria','Criteria','Kriterien','Kryteria')}: <strong style={{ color: 'var(--color-text-main)' }}>{obj.criteria.length}</strong></span>
                {aar.criterionSummaries && obj.criteria.length > 0 && (
                  <span>{tr('Kritéria se záznamy','Criteria with records','Kriterien mit Einträgen','Kryteria z zapisami')}: <strong>{obj.criteria.filter(c => criterionSummaries.has(c.id)).length} / {obj.criteria.length}</strong></span>
                )}
                {obj.targetUnitName && (
                  <span>{tr('Tým','Assigned unit','Team','Zespół')}: <strong style={{ color: 'var(--color-text-main)' }}>{obj.targetUnitName}</strong></span>
                )}
              </div>
              {obj.criteria.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {obj.criteria.map(criterion => {
                    const summary = criterionSummaries.get(criterion.id);
                    const outcomes = summary ? [
                      [resultLabels.EXCEEDED, summary.exceeded],
                      [resultLabels.MET, summary.met],
                      [resultLabels.PARTIALLY_MET, summary.partiallyMet],
                      [resultLabels.NOT_MET, summary.notMet],
                      [resultLabels.UNOBSERVED, summary.unobserved],
                    ] as const : [];
                    return <section key={criterion.id} style={{ border: '1px solid var(--color-border-subtle)', borderRadius: 'var(--radius-sm)', padding: '10px', overflowWrap: 'anywhere' }}>
                      <div style={{ fontSize: '13px', fontWeight: 600 }}>{criterion.description}</div>
                      {criterion.maximumScore != null && <small>{tr('Maximum bodů','Maximum score','Maximalpunktzahl','Maksymalna liczba punktów')}: {criterion.maximumScore}</small>}
                      {aar.criterionSummaries && (summary ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '6px', fontSize: '12px' }}>
                          <span>{tr('Pozorování','Observations','Beobachtungen','Obserwacje')}: {summary.observationsCount} · {tr('Bodováno','Scored','Bewertet','Ocenione')}: {summary.scoresRecorded}</span>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 12px' }}>
                            {outcomes.filter(([, count]) => count > 0).map(([label, count]) => <span key={label}>{label}: <strong>{count}</strong></span>)}
                          </div>
                          {summary.observationsCount > outcomes.reduce((total, [, count]) => total + count, 0) && (
                            <span>{tr('Bez výsledku','No result','Ohne Ergebnis','Bez wyniku')}: {summary.observationsCount - outcomes.reduce((total, [, count]) => total + count, 0)}</span>
                          )}
                        </div>
                      ) : <p style={{ margin: '6px 0 0', fontSize: '12px' }}>{tr('Bez zaznamenaných pozorování','No recorded observations','Keine erfassten Beobachtungen','Brak zapisanych obserwacji')}</p>)}
                    </section>;
                  })}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Recent Field Observations */}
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
            fontFamily: 'var(--font-mono)',
            fontSize: '12px',
            fontWeight: 700,
            textTransform: 'uppercase',
            color: 'var(--color-text-main)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span>{tr('Poslední pozorování','Recent observations','Letzte Beobachtungen','Ostatnie obserwacje')} ({aar.recentObservations.length})</span>
          <span style={{ fontSize: '11px', fontWeight: 500, color: 'var(--color-text-dim)' }}>{tr('Celkem','Total','Gesamt','Łącznie')}: {aar.observationsCount}</span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {aar.recentObservations.length === 0 ? (
            <div style={{ padding: '32px', textAlign: 'center', color: 'var(--color-text-dim)', fontSize: '12px' }}>
              {tr('Zatím nejsou zaznamenána žádná pozorování.','No observations recorded yet.','Noch keine Beobachtungen erfasst.','Nie zapisano jeszcze obserwacji.')}
            </div>
          ) : (
            aar.recentObservations.map((obs) => (
              <div
                key={obs.id}
                style={{
                  padding: '12px 16px',
                  borderBottom: '1px solid var(--color-border-subtle)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: '12px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span style={{ color: 'var(--color-text-dim)', fontSize: '11px', fontFamily: 'var(--font-mono)' }}>
                    {formatTime(obs.observedAt)}
                  </span>
                  {obs.targetUnitName && (
                    <span style={{ padding: '2px 6px', borderRadius: '3px', backgroundColor: 'var(--color-bg-panel)', border: '1px solid var(--color-border-subtle)', fontSize: '10px' }}>
                      {obs.targetUnitName}
                    </span>
                  )}
                  <div className={styles.observationText}>
                    <span style={{ color: 'var(--color-text-main)', fontWeight: 500 }}>{obs.note}</span>
                    {obs.criterionDescription && <span className={styles.observationRecord}>{obs.criterionDescription}</span>}
                    {obs.result && <span className={styles.observationRecord}>{resultLabels[obs.result]}</span>}
                    {obs.relatedResourceTitle && <span className={styles.observationRecord}>
                      {observationCopy[locale].relatedRecord} · {[obs.relatedResourceIdentifier, obs.relatedResourceTitle].filter(Boolean).join(' · ')}
                    </span>}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  {obs.score !== null && obs.score !== undefined && (
                    <span style={{ color: 'var(--color-accent-ops)', fontWeight: 700, fontFamily: 'var(--font-mono)', fontSize: '11px' }}>
                      {tr('Body','Score','Punkte','Punkty')}: {obs.score}
                    </span>
                  )}
                  <span style={{ fontSize: '10px', color: 'var(--color-text-dim)', backgroundColor: 'var(--color-bg-panel)', padding: '2px 6px', borderRadius: '3px', border: '1px solid var(--color-border-subtle)', fontFamily: 'var(--font-mono)' }}>
                    {evaluationObservationTypeLabel(locale, obs.observationType)}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );

  return (<>
    <AppShell
      title={title}
      breadcrumbs={[
        { label: tr('Vyhodnocení','Evaluation','Auswertung','Ocena'), href: `/events/${eventId}/evaluation` },
        { label: tr('Závěrečné vyhodnocení','After Action','Abschlussauswertung','Ocena końcowa'), href: `/events/${eventId}/evaluation/after-action` },
      ]}
      actions={
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <button
            onClick={() => router.push(`/events/${eventId}/evaluation`)}
            className="btn btn-secondary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}
          >
            <ArrowLeft size={13} />
            {tr('Průběžné vyhodnocení','Live evaluation','Laufende Auswertung','Ocena bieżąca')}
          </button>
          <button
            onClick={fetchAar}
            className="btn btn-secondary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}
          >
            <RefreshCw size={13} className={loading ? 'spin' : ''} />
            {t('action.refresh')}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            disabled={loading || !!error || !aar}
            className="btn btn-secondary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}
          >
            <Printer size={13} />
            {tr('Tisknout A4', 'Print A4', 'A4 drucken', 'Drukuj A4')}
          </button>
          {canPublish && (
            <button
              type="button"
              onClick={() => setConfirmPublishOpen(true)}
              disabled={publishing||loading||!aar}
              className="btn btn-primary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}
            >
              <Globe size={13} />
              {tr('Zveřejnit výsledky','Publish findings','Ergebnisse veröffentlichen','Opublikuj wyniki')}
            </button>
          )}
        </div>
      }
    >
      <div style={{ padding: '24px 32px', display: 'flex', flexDirection: 'column', gap: '20px', width: '100%', minWidth: 0 }}>
        {/* Banner */}
        <div
          style={{
            backgroundColor: 'var(--color-bg-surface)',
            border: '1px solid var(--color-border-subtle)',
            borderRadius: 'var(--radius-sm)',
            padding: '20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'rgba(245, 158, 11, 0.15)',
                border: '1px solid rgba(245, 158, 11, 0.3)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--color-accent-ops)',
              }}
            >
              <Award size={20} />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '14px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--color-text-main)' }}>
                {tr('Souhrn hodnocení','Evaluator synthesis','Bewertungsübersicht','Podsumowanie oceny')}
              </h2>
              <p style={{ margin: '3px 0 0 0', fontSize: '12px', color: 'var(--color-text-secondary)' }}>
                {tr('Pozorování, bodové hodnocení a podklady.','Observations, scores and supporting records.','Beobachtungen, Bewertungen und Unterlagen.','Obserwacje, wyniki i materiały.')}
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '12px', fontFamily: 'var(--font-mono)' }}>
            <div style={{ backgroundColor: 'var(--color-bg-panel)', padding: '6px 12px', borderRadius: 'var(--radius-xs)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-main)' }}>
              {tr('Stav','Status','Status','Stan')}: <strong>{aar?statusLabel(aar.status):'—'}</strong>
            </div>
          </div>
        </div>

        {publishMessage && (
          <div style={{ padding: '10px 14px', backgroundColor: 'rgba(34, 197, 94, 0.15)', border: '1px solid rgba(34, 197, 94, 0.3)', borderRadius: 'var(--radius-xs)', color: 'var(--color-status-success)', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <CheckCircle size={14} />
            {publishMessage}
          </div>
        )}

        {loading ? (
          <LoadingState message={tr('Načítám vyhodnocení…','Loading review…','Auswertung wird geladen…','Wczytywanie oceny…')} />
        ) : error ? (
          <ErrorState message={error} onRetry={fetchAar} />
        ) : !aar ? (
          <EmptyState title={tr('Vyhodnocení není dostupné','Review unavailable','Auswertung nicht verfügbar','Ocena niedostępna')} description={tr('Zkuste obnovit data.','Try refreshing the data.','Daten erneut laden.','Spróbuj odświeżyć dane.')} />
        ) : reportSections}
      </div>

      {confirmPublishOpen && canPublish && (
        <div className="dialog-overlay" role="presentation">
          <div
            className="dialog-surface"
            role="dialog"
            aria-modal="true"
            aria-labelledby="aar-publish-confirm-title"
            style={{ maxWidth: 440, padding: 20, background: 'var(--color-bg-surface)', border: '1px solid var(--color-border-strong)', borderRadius: 'var(--radius-md)' }}
          >
            <h3 id="aar-publish-confirm-title" style={{ margin: '0 0 8px', fontSize: 15, color: 'var(--color-text-main)' }}>
              {tr('Zveřejnit závěrečné vyhodnocení?', 'Publish the final review?', 'Abschlussbericht veröffentlichen?', 'Opublikować ocenę końcową?')}
            </h3>
            <p style={{ margin: '0 0 16px', fontSize: 13, color: 'var(--color-text-secondary)' }}>
              {tr(
                'Po zveřejnění budou schválená zjištění a vyhodnocení dostupná oprávněným rolím v rámci této operace.',
                'Once published, the after-action findings will be visible to authorized roles in this operation.',
                'Nach der Veröffentlichung sind die Ergebnisse für berechtigte Rollen sichtbar.',
                'Po opublikowaniu wyniki będą widoczne dla uprawnionych ról w tej operacji.'
              )}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn btn-secondary" onClick={() => setConfirmPublishOpen(false)} disabled={publishing}>
                {tr('Zrušit', 'Cancel', 'Abbrechen', 'Anuluj')}
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void handlePublish()} disabled={publishing}>
                {publishing ? tr('Zveřejňuji…', 'Publishing…', 'Wird veröffentlicht…', 'Publikowanie…') : tr('Potvrdit zveřejnění', 'Confirm publish', 'Veröffentlichung bestätigen', 'Potwierdź publikację')}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
    {!loading && !error && aar && typeof document !== 'undefined' && createPortal(
      <div className={styles.printOnly}>
        <PrintSheet
          title={title}
          identifier={currentEvent?.id === eventId ? currentEvent.name : tr('Operace', 'Operation', 'Einsatz', 'Operacja')}
          institution="CYLAB"
          documentStatus={statusLabel(aar.status)}
        >
          {reportSections}
        </PrintSheet>
      </div>,
      document.body,
    )}
  </>);
}
