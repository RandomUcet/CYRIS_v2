'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type {
  ScenarioDataRequest,
  ScenarioDataPreview,
  ScenarioDataCounts,
  ScenarioDataBatchResponse,
  ScenarioQualityReport,
} from '@cyris/contracts';
import { AppShell } from '@/components/layout/AppShell';
import { apiClient } from '@/lib/api-client';
import { createDraftPollHealth, draftProgress, estimateRemainingSeconds, formatElapsed, scenarioBatchHistoryStatus, scenarioHistoryMatches } from '@/lib/scenario-draft-progress';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import styles from './scenario-data.module.css';
import { ScenarioBatchMediaManager } from './ScenarioBatchMediaManager';
import { ScenarioDraftMediaManager } from './ScenarioDraftMediaManager';
import { getScenarioCopy, plannedWaveSummary, resolveLocale, type KindKey } from './scenario-data-copy';

const limitByKind: Record<KindKey, number> = {
  persons: 5000,
  organisations: 500,
  locations: 1000,
  vehicles: 2500,
  devices: 5000,
  weapons: 1000,
};

const presets: Record<'SMALL' | 'STANDARD' | 'LARGE', ScenarioDataCounts> = {
  SMALL: { persons: 40, organisations: 6, locations: 12, vehicles: 20, devices: 25, weapons: 5 },
  STANDARD: { persons: 250, organisations: 35, locations: 60, vehicles: 120, devices: 180, weapons: 40 },
  LARGE: { persons: 800, organisations: 100, locations: 150, vehicles: 350, devices: 500, weapons: 100 },
};

const keys = Object.keys(presets.SMALL) as KindKey[];
const total = (counts: ScenarioDataCounts) => keys.reduce((n, k) => n + counts[k], 0);
const freshSeed = () => crypto.getRandomValues(new Int32Array(1))[0]!;
type Batch = ScenarioDataBatchResponse;
type OutputTab = 'preview' | 'preflight' | 'media';

function badgeClassForState(state: string): string {
  if (state === 'COMPLETED') return styles.badgeOk;
  if (state === 'RUNNING' || state === 'QUEUED') return styles.badgeInfo;
  if (state === 'PAUSED' || state === 'INTERRUPTED') return styles.badgeWarn;
  if (state === 'FAILED') return styles.badgeDanger;
  return styles.badge;
}

function badgeClassForCheck(status: string): string {
  if (status === 'PASS') return styles.badgeOk;
  if (status === 'WARN') return styles.badgeWarn;
  return styles.badgeDanger;
}

export default function ScenarioDataPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const { currentUser, viewAs, loading, hasPermission } = useAuth();
  const { locale } = usePreferences();
  const copy = getScenarioCopy(locale);
  if (loading) return <AppShell><p role="status">…</p></AppShell>;
  if (viewAs || !hasPermission('scenario.manage', eventId)) {
    return <AppShell><p role="alert">{copy.permissionDenied}</p></AppShell>;
  }
  return <ScenarioDataWorkspace key={eventId+':'+currentUser?.user.id} eventId={eventId} />;
}

function ScenarioDataWorkspace({ eventId }: { eventId: string }) {
  const { locale, t, formatDate, formatTime } = usePreferences();
  const activeLocale = resolveLocale(locale);
  const copy = getScenarioCopy(activeLocale);

  const kindName = (kind: KindKey) => copy.kinds[kind];
  const statusName = (status: string) => copy.batchStatus[status] ?? status;
  const jobStateName = (state: string) => copy.jobState[state] ?? state;
  const checkStatusName = (status: string) => copy.checkStatus[status] ?? status;

  const [mode, setMode] = useState<'LOCAL' | 'SPARK'>('LOCAL');
  const [sparkStrategy, setSparkStrategy] = useState<'FAST' | 'DETAILED'>('FAST');
  const [brief, setBrief] = useState('');
  const [blueprintLoading, setBlueprintLoading] = useState(false);
  const [blueprintRevision, setBlueprintRevision] = useState<number | null>(null);
  const [preset, setPreset] = useState<ScenarioDataRequest['preset']>('SMALL');
  const [counts, setCounts] = useState<ScenarioDataCounts>(presets.SMALL);
  const [seed, setSeed] = useState<number | null>(null);
  const [preview, setPreview] = useState<ScenarioDataPreview | null>(null);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [draft, setDraft] = useState<Batch | null>(null);
  const [outputTab, setOutputTab] = useState<OutputTab>('preview');
  const [detail, setDetail] = useState<Batch | null>(null);
  const [mediaBatch, setMediaBatch] = useState<Batch | null>(null);
  const [quality, setQuality] = useState<ScenarioQualityReport | null>(null);
  const [qualityBusy, setQualityBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [historyError, setHistoryError] = useState(false);
  const [lastHistoryRefresh, setLastHistoryRefresh] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyFilter, setHistoryFilter] = useState('ALL');
  const [historyQuery, setHistoryQuery] = useState('');
  const historySearch = useRef<HTMLInputElement>(null);
  const [generating, setGenerating] = useState(false);
  const [staleDraftId, setStaleDraftId] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);

  const operation = useRef(false);
  const historyRequest = useRef(0);
  const pendingSubmission = useRef<{ key: string; id: string } | null>(null);
  const historyFlight = useRef(false);
  const startedAt = useRef(0);
  const alive = useRef(true);
  const scope = useRef(eventId);

  const load = async (silent = false) => {
    if (silent && historyFlight.current) return;
    historyFlight.current = true;
    const request = ++historyRequest.current;
    if (!silent) setHistoryLoading(true);
    try {
      const r = await apiClient.getScenarioDataBatches(eventId);
      if (!alive.current || request !== historyRequest.current) return;
      if (!r.ok || !r.data) throw Error(copy.historyUnavailable);
      setBatches(r.data.filter(batch => batch.eventId === eventId));
      setLastHistoryRefresh(new Date().toISOString());
      setHistoryError(false);
    } catch {
      if (alive.current && request === historyRequest.current) setHistoryError(true);
    } finally {
      if (alive.current && request === historyRequest.current) {
        setHistoryLoading(false);
        historyFlight.current = false;
      }
    }
  };

  useEffect(() => {
    alive.current = true;
    scope.current = eventId;
    setSeed(freshSeed());
    setDetail(null);
    setMediaBatch(null);
    setQuality(null);
    setDraft(null);
    setOutputTab('preview');
    setPreview(null);
    setBatches([]);
    setHistoryError(false);
    setLastHistoryRefresh(null);
    setBusy(false);
    setMessage('');
    setBlueprintRevision(null);
    setBlueprintLoading(false);
    void load();
    return () => {
      alive.current = false;
      historyRequest.current++;
      scope.current = '';
    };
  }, [eventId]);

  useEffect(() => {
    const refreshVisibleHistory = () => {
      if (!document.hidden) void load(true);
    };
    document.addEventListener('visibilitychange', refreshVisibleHistory);
    const timer = window.setInterval(refreshVisibleHistory, 8000);
    return () => {
      document.removeEventListener('visibilitychange', refreshVisibleHistory);
      window.clearInterval(timer);
    };
  }, [eventId]);

  useEffect(() => {
    if (!generating) return;
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - startedAt.current) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [generating]);

  function configure() {
    setQuality(null);
    setPreview(null);
    setDraft(null);
    setOutputTab('preview');
    pendingSubmission.current = null;
    setMessage('');
  }

  async function importBlueprint() {
    if (blueprintLoading || operation.current) return;
    setBlueprintLoading(true);
    setMessage('');
    try {
      const result = await apiClient.getExerciseBlueprint(eventId);
      if (!alive.current || scope.current !== eventId) return;
      const blueprint = result.data?.current;
      if (!result.ok || !blueprint || blueprint.eventId !== eventId) {
        throw Error(result.error || copy.blueprintMissing);
      }
      if (brief.trim() && !window.confirm(copy.blueprintConfirm)) return;
      configure();
      const title = blueprint.title.slice(0, 160);
      const objective = blueprint.objectives.trim().slice(0, 300);
      const body = blueprint.brief.trim().slice(0, 1200 - title.length - objective.length - 20);
      setBrief([title, body, objective].filter(Boolean).join('\n\n').slice(0, 1200));
      setBlueprintRevision(blueprint.revision);
    } catch (err) {
      if (alive.current && scope.current === eventId) {
        setMessage(err instanceof Error ? err.message : copy.blueprintUnavailable);
      }
    } finally {
      if (alive.current && scope.current === eventId) setBlueprintLoading(false);
    }
  }

  async function action(fn: () => Promise<void>) {
    if (operation.current || !alive.current) return;
    operation.current = true;
    setMessage('');
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      if (scope.current === eventId) setMessage(e instanceof Error ? e.message : copy.requestFailed);
    } finally {
      operation.current = false;
      if (alive.current && scope.current === eventId) {
        setBusy(false);
        void load();
      }
    }
  }

  const payload: ScenarioDataRequest = { preset, seed: seed ?? 0, ...(preset === 'CUSTOM' && { counts }) };

  async function generateDraft(existing?: Batch) {
    setQuality(null);
    startedAt.current = Date.now();
    setElapsed(0);
    setGenerating(true);
    try {
      let current = existing;
      if (!current) {
        setDraft(null);
        setPreview(null);
        setOutputTab('preview');
        const input = { ...payload, brief, strategy: sparkStrategy };
        const key = JSON.stringify(input);
        if (pendingSubmission.current?.key !== key) pendingSubmission.current = { key, id: crypto.randomUUID() };
        const r = await apiClient.startScenarioDraft(eventId, { ...input, requestId:pendingSubmission.current.id });
        if (!alive.current || scope.current !== eventId) return;
        if (!r.ok || !r.data) throw Error(r.error ?? copy.sparkUnavailable);
        current = r.data;
        if (current.eventId !== eventId || current.status !== 'DRAFT') throw Error(copy.draftUnavailable);
        setDraft(current);
        pendingSubmission.current = null;
        setMessage(copy.jobSavedNotice);
        return;
      }
      const queued = await apiClient.queueScenarioDraft(eventId,current.id);
      if (!alive.current || scope.current !== eventId) return;
      if (!queued.ok || !queued.data) throw Error(queued.error || copy.queueFailed);
      setDraft(queued.data);
      setMessage(copy.jobSavedNotice);
    } finally {
      if (alive.current) {
        setElapsed(Math.floor((Date.now() - startedAt.current) / 1000));
        setGenerating(false);
      }
    }
  }

  async function openDraftById(batchId: string) {
    await action(async () => {
      const r = await apiClient.getScenarioDataBatch(eventId, batchId);
      if (!r.ok || !r.data) throw Error(r.error ?? copy.draftUnavailable);
      if (!alive.current || scope.current !== eventId || r.data.eventId !== eventId) return;
      setQuality(null);
      setPreview(null);
      setMode('SPARK');
      setSparkStrategy(r.data.strategy ?? 'DETAILED');
      setBrief(r.data.brief ?? '');
      setPreset(r.data.preset);
      setCounts(r.data.configuration);
      setSeed(r.data.seed);
      setDraft(r.data);
      setOutputTab('preview');
    });
  }

  async function runPreview() {
    if (mode === 'SPARK') {
      await generateDraft();
    } else {
      const r = await apiClient.previewScenarioData(eventId, payload);
      if (!r.ok || !r.data) throw Error(r.error ?? copy.previewFailed);
      if (alive.current && scope.current === eventId) {
        setPreview(r.data);
        setOutputTab('preview');
      }
    }
  }

  async function inspectQuality() {
    if (!draft || operation.current || qualityBusy) return;
    setQualityBusy(true);
    setQuality(null);
    setOutputTab('preflight');
    try {
      const result = await apiClient.getScenarioDraftQuality(eventId, draft.id);
      if (!result.ok || !result.data) throw new Error(result.error || copy.preflightFailed);
      if (scope.current === eventId) setQuality(result.data);
    } catch (error) {
      if (scope.current === eventId) setMessage(error instanceof Error ? error.message : copy.preflightFailed);
    } finally {
      if (scope.current === eventId) setQualityBusy(false);
    }
  }

  async function publish() {
    if (!window.confirm(copy.publishConfirm)) return;
    const r = draft
      ? await apiClient.publishScenarioDraft(eventId, draft.id)
      : await apiClient.generateScenarioData(eventId, { ...payload, previewToken: preview?.previewToken });
    if (!r.ok || !r.data) throw Error(r.error ?? copy.generationFailed);
    if (scope.current !== eventId) return;
    setMessage(`${r.data.identifier} · ${copy.publishedNoticeSuffix}`);
    setMediaBatch(r.data);
    setPreview(null);
    setDraft(null);
    setOutputTab('preview');
    setSeed(freshSeed());
  }

  const view = draft ?? preview;
  const progress = draft ? draftProgress(draft.prepared ?? 0, total(draft.configuration)) : null;
  const historyQueryTrimmed = historyQuery.trim();
  const hasHistoryFilters = historyFilter !== 'ALL' || historyQueryTrimmed !== '';
  const history = batches.filter(
    batch =>
      (historyFilter === 'ALL' || scenarioBatchHistoryStatus(batch) === historyFilter) &&
      scenarioHistoryMatches(batch, historyQueryTrimmed),
  );
  const activeJob = draft?.generation?.state === 'QUEUED' || draft?.generation?.state === 'RUNNING';
  const jobUpdatedAt = draft?.generation?.updatedAt;
  const activeBatches = batches.filter(b => b.generation?.state === 'QUEUED' || b.generation?.state === 'RUNNING');
  const complete = draft?.status === 'DRAFT' && draft.prepared === total(draft.configuration) && !activeJob;

  useEffect(() => {
    if (!draft || !activeJob) return;
    const id = draft.id;
    let cancelled = false;
    let flight = false;
    const health = createDraftPollHealth();
    setStaleDraftId(null);
    const poll = async () => {
      if (cancelled || flight || document.hidden) return;
      flight = true;
      try {
        const r = await apiClient.getScenarioDataBatch(eventId, id);
        if (cancelled) return;
        if (r.ok && r.data?.eventId === eventId && r.data.id === id) {
          health.recordSuccess();
          setStaleDraftId(null);
          const next = r.data;
          setDraft(old=>old?.id===id?next:old);
          if (!['QUEUED', 'RUNNING'].includes(next.generation?.state ?? '')) void load();
        } else if (health.recordFailure()) {
          setStaleDraftId(id);
        }
      } catch {
        if (!cancelled && health.recordFailure()) setStaleDraftId(id);
      } finally {
        flight = false;
      }
    };
    void poll();
    const onVisibilityChange = () => { if (!document.hidden) void poll(); };
    document.addEventListener('visibilitychange', onVisibilityChange);
    const timer = window.setInterval(() => void poll(), 2500);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.clearInterval(timer);
    };
  }, [eventId, draft?.id, activeJob]);

  const planCounts = preset === 'CUSTOM' ? counts : presets[preset as keyof typeof presets];
  const wavePlan = plannedWaveSummary(planCounts, sparkStrategy);
  const countsValid =
    keys.every(k => Number.isInteger(counts[k]) && counts[k] >= 0 && counts[k] <= limitByKind[k]) &&
    total(counts) <= 12000 &&
    total(counts) > 0;
  const seedValid = seed !== null && Number.isInteger(seed) && seed >= -2147483648 && seed <= 2147483647;

  const availableTabs: OutputTab[] = draft?.status === 'DRAFT' ? ['preview', 'preflight', 'media'] : ['preview'];

  function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, current: OutputTab) {
    const idx = availableTabs.indexOf(current);
    if (idx < 0 || availableTabs.length <= 1) return;
    let nextIdx = idx;
    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % availableTabs.length;
    else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + availableTabs.length) % availableTabs.length;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = availableTabs.length - 1;
    else return;
    event.preventDefault();
    const nextTab = availableTabs[nextIdx]!;
    setOutputTab(nextTab);
    document.getElementById(`scenario-tab-${nextTab}`)?.focus();
  }

  return (
    <AppShell
      breadcrumbs={[
        { label: copy.breadcrumbOperations, href: `/events/${eventId}/overview` },
        { label: copy.breadcrumbScenarioData },
      ]}
    >
      <div className={styles.page}>
        <header className={styles.header}>
          <div className={styles.headerTitle}>
            <h1>{t('admin.dashboard.dataPreparation')}</h1>
            <p>{t('data.workspace.subtitle')}</p>
          </div>
          <div className={styles.headerMeta}>
            {activeBatches.map(b => (
              <button
                key={b.id}
                type="button"
                className={styles.activeJobPill}
                title={copy.activeJobsHelp}
                onClick={() => void openDraftById(b.id)}
              >
                <span className={styles.activeJobDot} aria-hidden="true" />
                <span>
                  {b.identifier} · {jobStateName(b.generation?.state ?? 'RUNNING')} · {b.prepared ?? 0}/{total(b.configuration)}
                </span>
              </button>
            ))}
            <span className={styles.statPill}>
              <strong>{total(counts).toLocaleString(activeLocale)}</strong>
              <span>{copy.recordsUnit}</span>
            </span>
            <Link href={`/events/${eventId}/registry`} className={styles.headerLink}>
              {copy.openRegistry}
            </Link>
          </div>
        </header>

        {message && (
          <p className={styles.noticeBar} role="status">
            {message}
          </p>
        )}

        <div className={styles.workbench}>
          {/* Left column: Compact Dataset Configuration */}
          <section className={styles.panel} aria-label={copy.datasetHeading}>
            <div className={styles.panelHead}>
              <h2>{copy.datasetHeading}</h2>
              {busy && <span className={styles.badgeInfo} role="status">{copy.working}</span>}
            </div>

            <fieldset className={styles.fieldset} disabled={busy || qualityBusy}>
              <div className={styles.generatorModes} role="group" aria-label={copy.generationModeAria}>
                <button
                  type="button"
                  aria-pressed={mode === 'LOCAL'}
                  className={mode === 'LOCAL' ? styles.selectedMode : styles.generatorMode}
                  onClick={() => { configure(); setMode('LOCAL'); }}
                >
                  <strong>{copy.localTitle}</strong>
                  <small>{copy.localSubtitle}</small>
                </button>
                <button
                  type="button"
                  aria-pressed={mode==='SPARK'}
                  className={mode === 'SPARK' ? styles.selectedMode : styles.generatorMode}
                  onClick={() => { configure(); setMode('SPARK'); }}
                >
                  <strong>DGX Spark · AI</strong>
                  <small>{copy.sparkSubtitle}</small>
                </button>
              </div>

              <div className={mode === 'SPARK' ? styles.fieldRow : undefined}>
                {mode === 'SPARK' && (
                  <label className={styles.field}>
                    {copy.sparkModeLabel}
                    <select
                      value={sparkStrategy}
                      onChange={e => { configure(); setSparkStrategy(e.target.value as 'FAST' | 'DETAILED'); }}
                    >
                      <option value="FAST">{copy.strategyFastOption}</option>
                      <option value="DETAILED">{copy.strategyDetailedOption}</option>
                    </select>
                  </label>
                )}

                <label className={styles.field}>
                  {copy.sizeLabel}
                  <select
                    value={preset}
                    onChange={e => {
                      configure();
                      const p = e.target.value as typeof preset;
                      setPreset(p);
                      if (p !== 'CUSTOM') setCounts(presets[p]);
                    }}
                  >
                    <option value="SMALL">{copy.presets.SMALL} · {total(presets.SMALL).toLocaleString(activeLocale)}</option>
                    <option value="STANDARD">{copy.presets.STANDARD} · {total(presets.STANDARD).toLocaleString(activeLocale)}</option>
                    <option value="LARGE">{copy.presets.LARGE} · {total(presets.LARGE).toLocaleString(activeLocale)}</option>
                    <option value="CUSTOM">{copy.customCountsOption}</option>
                  </select>
                </label>
              </div>

              {preset === 'CUSTOM' && (
                <div className={styles.counts}>
                  {keys.map(k => (
                    <label key={k} className={styles.field}>
                      {kindName(k)}
                      <input
                        type="number"
                        min={0}
                        max={limitByKind[k]}
                        value={counts[k]}
                        onChange={e => { configure(); setCounts({ ...counts, [k]: Number(e.target.value) }); }}
                      />
                    </label>
                  ))}
                </div>
              )}

              {mode === 'SPARK' && (
                <div className={styles.field}>
                  <div className={styles.briefTop}>
                    <label htmlFor="scenario-brief-input">{copy.briefLabel}</label>
                    <div className={styles.briefActions}>
                      <button
                        type="button"
                        className={styles.ghostBtn}
                        disabled={blueprintLoading || busy}
                        onClick={() => void importBlueprint()}
                      >
                        {blueprintLoading ? copy.loadingBlueprint : copy.useBlueprint}
                      </button>
                      <span className={styles.charCount}>
                        {brief.length.toLocaleString(activeLocale)} / 1 200
                      </span>
                    </div>
                  </div>
                  <textarea
                    id="scenario-brief-input"
                    value={brief}
                    maxLength={1200}
                    rows={3}
                    placeholder={copy.briefPlaceholder}
                    onChange={e => { configure(); setBrief(e.target.value); }}
                  />
                  {blueprintRevision !== null && (
                    <span className={styles.planLine}>
                      {copy.blueprintCopiedPrefix} {blueprintRevision} · {copy.blueprintEditableSuffix}
                    </span>
                  )}
                </div>
              )}

              {mode === 'SPARK' && (
                <p className={styles.sparkNote} role="status">
                  {copy.sparkGuide || 'Attach images directly to records inside the draft'}
                </p>
              )}

              {preset === 'CUSTOM' && !countsValid && <p className={styles.alertBox} role="alert">{copy.countsInvalid}</p>}
              {!seedValid && <p className={styles.alertBox} role="alert">{copy.seedInvalid}</p>}

              <div className={styles.configFooter}>
                <details className={styles.seedDetails}>
                  <summary>{copy.seedAdvanced}</summary>
                  <div className={styles.seedControls}>
                    <label className={styles.field}>
                      {copy.seedLabel}
                      <input
                        type="number"
                        value={seed ?? ''}
                        onChange={e => { configure(); setSeed(Number(e.target.value)); }}
                      />
                    </label>
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      onClick={() => { configure(); setSeed(freshSeed()); }}
                    >
                      {copy.newSeed}
                    </button>
                  </div>
                </details>

                {mode === 'SPARK' && (preset !== 'CUSTOM' || countsValid) && (
                  <p className={styles.planLine}>
                    {copy.plannedRequestsLabel}: <strong>{wavePlan.calls}</strong>
                    {sparkStrategy === 'DETAILED' && wavePlan.stages > 1 && ` (${wavePlan.stages} ${copy.plannedWavesUnit})`}
                    {' · '}{copy.notAnEta}
                  </p>
                )}
              </div>

              <div className={styles.ctaRow}>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={!seedValid || (preset === 'CUSTOM' && !countsValid) || (mode === 'SPARK' && !brief.trim())}
                  onClick={() => void action(runPreview)}
                >
                  {mode === 'LOCAL' ? copy.previewAction : copy.prepareSparkAction}
                </button>
              </div>
            </fieldset>
          </section>

          {/* Right column: Active Output Workbench + Compact History */}
          <div className={styles.rightColumn}>
            <section className={styles.panel} aria-label={copy.workbenchAria} aria-live="polite">
              {(draft || generating || preview) && (
                <div className={styles.statusRail}>
                  <div className={styles.statusTop}>
                    <div className={styles.statusIdentity}>
                      <strong>{draft ? draft.identifier : generating ? copy.creatingDraft : copy.tabPreview}</strong>
                      {draft && (
                        <span className={styles.badge}>
                          {draft.source === 'SPARK' ? copy.sourceSpark : copy.sourceLocal}
                          {draft.strategy ? ` · ${draft.strategy === 'FAST' ? copy.strategyFastBadge : copy.strategyDetailedBadge}` : ''}
                        </span>
                      )}
                      {draft?.generation?.phase && (
                        <span className={styles.badge}>
                          {copy.phaseLabel}: {copy.phases[draft.generation.phase] ?? draft.generation.phase}
                        </span>
                      )}
                      {draft?.generation && (
                        <span className={badgeClassForState(draft.generation.state)} role="status">
                          {jobStateName(draft.generation.state)}
                          {draft.generation.pauseRequested ? ` · ${copy.pauseRequestedNote}` : ''}
                        </span>
                      )}
                      {preview && !draft && (
                        <span className={styles.badgeOk}>
                          {total(preview.counts).toLocaleString(activeLocale)} {copy.recordsUnit} · {preview.estimatedRelationships} {copy.linksUnit}
                        </span>
                      )}
                    </div>

                    <div className={styles.statusActions}>
                      {activeJob && draft && (
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          disabled={busy || draft.generation?.pauseRequested}
                          onClick={() =>
                            void action(async () => {
                              const r = await apiClient.pauseScenarioDraft(eventId,draft.id);
                              if (!r.ok || !r.data) throw Error(r.error || copy.pauseFailed);
                              if (alive.current) setDraft(r.data);
                            })
                          }
                        >
                          {copy.pauseAction}
                        </button>
                      )}
                      {!busy && !activeJob && draft?.status === 'DRAFT' && !complete && (
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          disabled={qualityBusy}
                          onClick={() => void action(() => generateDraft(draft))}
                        >
                          {copy.resumeAction}
                        </button>
                      )}
                      {(complete || (preview && !draft)) && (
                        <button
                          type="button"
                          className={styles.primaryBtn}
                          disabled={busy || qualityBusy}
                          onClick={() => void action(publish)}
                        >
                          {copy.publishAction}
                        </button>
                      )}
                    </div>
                  </div>

                  {(draft || generating) && (
                    <>
                      <div className={styles.progressRow}>
                        <progress
                          aria-label={copy.progressAria}
                          max={progress?.expected || 1}
                          value={progress?.prepared ?? 0}
                        />
                        <span className={styles.progressPct}>
                          {progress
                            ? `${progress.prepared}/${progress.expected} · ${progress.percent}%`
                            : copy.waitingDraft}
                        </span>
                      </div>
                      <div className={styles.metaRow}>
                        <span>
                          {(draft?.strategy ?? sparkStrategy) === 'FAST'
                            ? copy.fastProgressNote
                            : copy.detailedProgressNote}
                        </span>
                        {draft?.generation && (() => {
                          const lastProg = draft.generation.lastProgressAt ?? draft.generation.updatedAt;
                          const eta = estimateRemainingSeconds({
                            activeJob,
                            strategy: draft.strategy ?? sparkStrategy,
                            prepared: progress?.prepared ?? draft.prepared ?? 0,
                            expected: progress?.expected ?? total(draft.configuration),
                            completedWaves: draft.generation.completedWaves,
                            metrics: draft.generation.metrics,
                          });
                          return (
                            <>
                              <span>{copy.attemptsLabel}: {draft.generation.attempts}</span>
                              <span>
                                {copy.lastProgressLabel}: {new Date(lastProg).toLocaleTimeString(activeLocale)}
                              </span>
                              {eta !== null && (
                                <span>{copy.etaLabel}: ~{formatElapsed(eta)}</span>
                              )}
                            </>
                          );
                        })()}
                        {generating && (
                          <span>{copy.elapsedAttempt}: {formatElapsed(elapsed)} · {copy.submittingJob}</span>
                        )}
                      </div>
                      {draft?.generation?.metrics && (() => {
                        const m = draft.generation.metrics;
                        const seconds = (ms: number) => (ms / 1000).toLocaleString(activeLocale, { maximumFractionDigits: 1 }) + ' s';
                        return (
                          <details className={styles.seedDetails}>
                            <summary>{copy.metricsDetailsSummary}</summary>
                            <div className={styles.metaRow}>
                              <span>{copy.generationWaves}: {m.waves}</span>
                              <span>{copy.generationCalls}: {m.inferenceCalls}</span>
                              <span>{copy.generationRetries}: {m.retries}</span>
                            </div>
                            <div className={styles.metaRow}>
                              <strong>{copy.measuredWork}:</strong>
                              <span>{copy.generationQueue}: {seconds(m.queueWaitMs)}</span>
                              <span>{copy.generationAdmission}: {seconds(m.admissionMs)}</span>
                              <span>{copy.generationInference}: {seconds(m.inferenceMs)}</span>
                              <span>{copy.generationProcessing}: {seconds(m.validationMs + m.dbWriteMs)}</span>
                            </div>
                          </details>
                        );
                      })()}
                      {(generating || activeJob) && (draft?.strategy ?? sparkStrategy) === 'FAST' && (
                        <div className={styles.metaRow}><span>{copy.fastZeroNormal}</span></div>
                      )}
                      {jobUpdatedAt && Number.isFinite(Date.parse(jobUpdatedAt)) && (
                        <div className={styles.metaRow}>
                          <span>{copy.lastJobUpdate}:</span>
                          <time dateTime={jobUpdatedAt}>{formatDate(jobUpdatedAt)} · {formatTime(jobUpdatedAt)}</time>
                        </div>
                      )}
                      {activeJob && draft && staleDraftId === draft.id && (
                        <p className={styles.alertBox} role="status">{copy.progressStale}</p>
                      )}
                      {draft?.generation?.error && (
                        <p className={styles.alertBox} role="alert">
                          <strong>{copy.generationErrors[draft.generation.error] ?? draft.generation.error}</strong>
                          {copy.errorHints[draft.generation.error] ? ` — ${copy.errorHints[draft.generation.error]}` : ''}
                        </p>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* Compact keyboard-navigable sub-tabs for Preview / Preflight / Draft images */}
              <div className={styles.tabList} role="tablist" aria-label={copy.workbenchAria}>
                <button
                  id="scenario-tab-preview"
                  type="button"
                  role="tab"
                  aria-selected={outputTab === 'preview'}
                  tabIndex={outputTab === 'preview' ? 0 : -1}
                  className={outputTab === 'preview' ? styles.tabActive : styles.tab}
                  onClick={() => setOutputTab('preview')}
                  onKeyDown={e => onTabKeyDown(e, 'preview')}
                >
                  {copy.tabPreview}
                </button>
                {draft?.status === 'DRAFT' && (
                  <>
                    <button
                      id="scenario-tab-preflight"
                      type="button"
                      role="tab"
                      aria-selected={outputTab === 'preflight'}
                      tabIndex={outputTab === 'preflight' ? 0 : -1}
                      className={outputTab === 'preflight' ? styles.tabActive : styles.tab}
                      onClick={() => setOutputTab('preflight')}
                      onKeyDown={e => onTabKeyDown(e, 'preflight')}
                    >
                      {copy.tabPreflight}
                      {quality && quality.batchId === draft.id ? ` (${quality.score}/100)` : ''}
                    </button>
                    <button
                      id="scenario-tab-media"
                      type="button"
                      role="tab"
                      aria-selected={outputTab === 'media'}
                      tabIndex={outputTab === 'media' ? 0 : -1}
                      className={outputTab === 'media' ? styles.tabActive : styles.tab}
                      onClick={() => setOutputTab('media')}
                      onKeyDown={e => onTabKeyDown(e, 'media')}
                    >
                      {copy.tabDraftImages}
                    </button>
                  </>
                )}
              </div>

              {outputTab === 'preview' && (
                <div role="tabpanel" aria-labelledby="scenario-tab-preview">
                  {!view && <p className={styles.emptyText}>{copy.emptyPreview}</p>}
                  {view?.personDetails && view.personDetails.length > 0 && (
                    <div className={styles.sampleGrid}>
                      {view.personDetails.map(p => (
                        <article key={p.name} className={styles.personCard}>
                          <div className={styles.personCardHead}>
                            <strong>{p.name}</strong>
                            <small>{copy.bornLabel} {p.dateOfBirth}</small>
                          </div>
                          <p>{p.description}</p>
                        </article>
                      ))}
                    </div>
                  )}
                  {view?.samples && keys.some(k => k !== 'persons' && view.samples?.[k]?.length) && (
                    <div className={styles.entitySamples}>
                      {keys
                        .filter(k => k !== 'persons' && view.samples?.[k]?.length)
                        .map(k => (
                          <p key={k} className={styles.entitySampleRow}>
                            <b>{kindName(k)}</b> · {view.samples?.[k]?.join(' · ')}
                          </p>
                        ))}
                    </div>
                  )}
                </div>
              )}

              {outputTab === 'preflight' && draft?.status === 'DRAFT' && (
                <div role="tabpanel" aria-labelledby="scenario-tab-preflight" className={styles.preflightBox}>
                  <div className={styles.preflightHead}>
                    <p>{copy.preflightDescription || 'The score is advisory'}</p>
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      disabled={busy || qualityBusy}
                      onClick={() => void inspectQuality()}
                    >
                      {qualityBusy ? copy.checkingPreflight : (copy.runPreflight || 'Run preflight')}
                    </button>
                  </div>
                  {quality && quality.batchId === draft.id && (
                    <div role="status" className={styles.preflightBox}>
                      <div className={styles.metaRow}>
                        <span className={quality.ready ? styles.badgeOk : styles.badgeWarn}>
                          {copy.advisoryScore}: {quality.score}/100 · {quality.ready ? copy.structurallyReady : copy.resolveFailures}
                        </span>
                        <span>
                          {quality.preparedRecords}/{quality.expectedRecords} {copy.recordsUnit} · {quality.relationships} {copy.linksUnit} · {quality.images} {copy.imagesUnit}
                        </span>
                      </div>
                      <ul className={styles.preflightChecks}>
                        {quality.checks.map(check => (
                          <li key={check.code}>
                            <span className={badgeClassForCheck(check.status)}>{checkStatusName(check.status)}</span>
                            <span>{check.message}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {outputTab === 'media' && draft?.status === 'DRAFT' && (
                <div role="tabpanel" aria-labelledby="scenario-tab-media">
                  <ScenarioDraftMediaManager key={draft.id} eventId={eventId} batch={draft} />
                </div>
              )}
            </section>

            {/* Compact History Section */}
            <section id="generation-history" className={styles.panel} aria-label={copy.historyHeading}>
              <div className={styles.panelHead}>
                <div className={styles.statusIdentity}>
                  <h2>{copy.historyHeading}</h2>
                  <span className={styles.badge}>{history.length}</span>
                </div>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={historyLoading}
                  onClick={() => void load()}
                >
                  {copy.refreshHistory}
                </button>
              </div>

              <div className={styles.historyToolbar}>
                <input
                  type="search"
                  ref={historySearch}
                  className={styles.historySearch}
                  aria-label={copy.findDataset}
                  value={historyQuery}
                  onChange={e => setHistoryQuery(e.target.value)}
                  placeholder={copy.findPlaceholder}
                />
                <select
                  className={styles.historySelect}
                  aria-label={copy.statusFilterLabel}
                  value={historyFilter}
                  onChange={e => setHistoryFilter(e.target.value)}
                >
                  <option value="ALL">{copy.allStatuses}</option>
                  {['DRAFT', 'GENERATING', 'COMPLETED', 'FAILED', 'CLEANED'].map(status => (
                    <option key={status} value={status}>{statusName(status)}</option>
                  ))}
                </select>
                {hasHistoryFilters && (
                  <button
                    type="button"
                    className={styles.ghostBtn}
                    onClick={() => {
                      setHistoryQuery('');
                      setHistoryFilter('ALL');
                      historySearch.current?.focus();
                    }}
                  >
                    {copy.clearHistoryFilters}
                  </button>
                )}
              </div>

              {historyError && (
                <p className={styles.alertBox} role="alert">
                  {lastHistoryRefresh ? (
                    <>
                      {copy.historyStale}{' '}
                      <time dateTime={lastHistoryRefresh}>{formatDate(lastHistoryRefresh)} · {formatTime(lastHistoryRefresh)}</time>
                    </>
                  ) : copy.historyUnavailable}
                </p>
              )}
              {historyLoading && <p className={styles.emptyText} role="status">{copy.loadingHistory}</p>}
              {!historyLoading && !historyError && history.length === 0 && (
                <p className={styles.emptyText}>{batches.length && hasHistoryFilters ? copy.noFilterMatches : copy.noDatasetsYet}</p>
              )}

              <div className={styles.batchList}>
                {history.map(b => {
                  const isOpened = draft?.id === b.id;
                  const isBusyJob = ['QUEUED', 'RUNNING'].includes(b.generation?.state ?? '');
                  return (
                    <div
                      key={b.id}
                      className={isOpened ? `${styles.batchRow} ${styles.batchRowActive}` : styles.batchRow}
                    >
                      <div className={styles.batchMain}>
                        <div className={styles.batchTopLine}>
                          <span className={styles.batchCode}>{b.identifier}</span>
                          <span className={styles.badge}>{b.source === 'SPARK' ? copy.sourceSpark : copy.sourceLocal}</span>
                          <span className={badgeClassForState(b.status)}>{statusName(b.status)}</span>
                          {b.status === 'DRAFT' && b.generation && (
                            <span className={badgeClassForState(b.generation.state)}>
                              {jobStateName(b.generation.state)}
                              {b.generation.error ? ` · ${copy.generationErrors[b.generation.error] ?? b.generation.error}` : ''}
                            </span>
                          )}
                          {b.status === 'DRAFT' && (
                            <span className={styles.batchMetaLine}>
                              {b.prepared ?? 0}/{total(b.configuration)}
                            </span>
                          )}
                        </div>
                        <div className={styles.batchMetaLine}>
                          {total(b.configuration).toLocaleString(activeLocale)} {copy.recordsUnit}
                          {' · '}{copy.seedPrefix} {b.seed}
                          {b.brief && ` · ${b.brief.length > 90 ? b.brief.slice(0, 90) + '…' : b.brief}`}
                        </div>
                      </div>

                      <div className={styles.batchActions}>
                        <button
                          type="button"
                          className={styles.ghostBtn}
                          aria-expanded={detail?.id === b.id}
                          onClick={() => setDetail(detail?.id === b.id ? null : b)}
                        >
                          {detail?.id === b.id ? copy.hideDetailAction : copy.inspectAction}
                        </button>
                        {b.status === 'COMPLETED' && (
                          <button
                            type="button"
                            className={styles.secondaryBtn}
                            disabled={busy}
                            aria-expanded={mediaBatch?.id === b.id}
                            onClick={() => setMediaBatch(current => (current?.id === b.id ? null : b))}
                          >
                            {mediaBatch?.id === b.id ? copy.closeImagesAction : copy.manageImagesAction}
                          </button>
                        )}
                        {b.status === 'DRAFT' && (
                          <button
                            type="button"
                            className={styles.secondaryBtn}
                            disabled={busy || qualityBusy}
                            onClick={() => void openDraftById(b.id)}
                          >
                            {copy.openDraftAction}
                          </button>
                        )}
                        {['DRAFT', 'COMPLETED'].includes(b.status) && (
                          <button
                            type="button"
                            className={styles.dangerBtn}
                            disabled={busy || qualityBusy || isBusyJob}
                            onClick={() =>
                              void action(async () => {
                                if (!window.confirm(`${copy.removeConfirmPrefix} ${b.identifier} ${copy.removeConfirmSuffix}`)) return;
                                const r = await apiClient.cleanupScenarioData(eventId, b.id);
                                if (!r.ok) throw Error(r.error ?? copy.removalFailed);
                                if (!alive.current || scope.current !== eventId) return;
                                if (draft?.id === b.id) {
                                  setDraft(null);
                                  setQuality(null);
                                  setOutputTab('preview');
                                }
                                if (mediaBatch?.id === b.id) setMediaBatch(null);
                                if (detail?.id === b.id) setDetail(null);
                              })
                            }
                          >
                            {b.status === 'DRAFT' ? copy.discardAction : copy.cleanupAction}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {mediaBatch && mediaBatch.eventId === eventId && mediaBatch.status === 'COMPLETED' && (
                <ScenarioBatchMediaManager eventId={eventId} batch={mediaBatch} />
              )}

              {detail && (
                <aside className={styles.detailDrawer}>
                  <h3>{detail.identifier}</h3>
                  <p>
                    {copy.presets[detail.preset] ?? detail.preset}
                    {' · '}{copy.generatorLabel} v{detail.generatorVersion}
                    {' · '}{detail.relationshipCount} {copy.linksUnit}
                    {' · '}{new Date(detail.createdAt).toLocaleString(activeLocale)}
                  </p>
                  <p>{keys.map(k => `${detail.configuration[k]} ${kindName(k)}`).join(' · ')}</p>
                  {detail.brief && (
                    <details>
                      <summary>{copy.fullBriefSummary}</summary>
                      <p className={styles.briefPre}>{detail.brief}</p>
                    </details>
                  )}
                </aside>
              )}
            </section>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
