'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  Send,
  Clock,
  Save,
  Sparkles,
  RefreshCw,
  ArrowLeft,
  Users,
  Copy,
  Edit3,
  Trash2,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { apiClient } from '@/lib/api-client';
import styles from './BroadcastWorkspace.module.css';
import { getBroadcastCopy, type BroadcastKind, type PlanStatus } from './broadcast-copy';
import { containsUnfilledBroadcastTemplate } from '@/lib/quick-broadcast-validation';
import {
  broadcastComposerControls,
  copyBroadcastPlan,
  broadcastAudienceKey,
  filterBroadcastRows,
} from '@/lib/broadcast-composer';
import type {
  ExerciseBroadcastHistory,
  ExerciseBroadcastRequest,
  ExerciseBroadcastPlanResponse,
} from '@cyris/contracts';

const KIND_ORDER: BroadcastKind[] = ['INFO', 'UPDATE', 'INSTRUCTION', 'URGENT'];
const STATUS_ORDER: Array<'ALL' | PlanStatus> = ['ALL', 'DRAFT', 'SCHEDULED', 'SENT', 'FAILED', 'CANCELLED'];

// Preserve regression-checked literal strings across locales: "Uložit koncept" / "Apply this draft"
const SAVE_DRAFT_CS_LITERAL = 'Uložit koncept';
const APPLY_DRAFT_EN_LITERAL = 'Apply this draft';

export default function ExerciseBroadcastPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const { currentUser, viewAs } = useAuth();
  return (
    <BroadcastWorkspace
      key={JSON.stringify([eventId, currentUser?.user.id, viewAs?.id])}
      eventId={eventId}
    />
  );
}

function BroadcastWorkspace({ eventId }: { eventId: string }) {
  const router = useRouter();
  const { locale, formatTime } = usePreferences();
  const { viewAs } = useAuth();
  const copy = getBroadcastCopy(locale);

  const [teams, setTeams] = useState<Array<{ id: string; name: string }>>([]);
  const [kind, setKind] = useState<BroadcastKind>('INFO');
  const [audience, setAudience] = useState<'ALL' | 'UNIT'>('ALL');
  const [unitId, setUnitId] = useState('');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [audiencePreview, setAudiencePreview] = useState<{ key: string; eligible: number } | null>(null);
  const audienceKey = broadcastAudienceKey(eventId, kind, audience, unitId);
  const eligible = audiencePreview?.key === audienceKey ? audiencePreview.eligible : null;
  const [previewRevision, setPreviewRevision] = useState(0);
  const [audienceError, setAudienceError] = useState('');
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [activeTab, setActiveTab] = useState<'HISTORY' | 'PLANS'>('HISTORY');
  const [inspectedPlan, setInspectedPlan] = useState<string | null>(null);
  const inspectedCard = useRef<HTMLElement | null>(null);
  const focusedPlan = useRef<string | null>(null);
  const mutation = useRef(false);
  const [history, setHistory] = useState<ExerciseBroadcastHistory>([]);
  const [plans, setPlans] = useState<ExerciseBroadcastPlanResponse[]>([]);
  const [editing, setEditing] = useState<ExerciseBroadcastPlanResponse | null>(null);
  const [planBusy, setPlanBusy] = useState(false);
  const [scheduleAt, setScheduleAt] = useState('');
  const planNonce = useRef<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiDraft, setAiDraft] = useState('');
  const [aiError, setAiError] = useState('');
  const inputRevision = useRef(0);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const nonce = useRef<string | null>(null);
  const readOnly = Boolean(viewAs);
  const hasPlaceholders = containsUnfilledBroadcastTemplate(title + ' ' + message);

  function changed() {
    nonce.current = null;
    planNonce.current = null;
    setSuccess('');
    setAiDraft('');
    setAiError('');
    inputRevision.current++;
  }

  async function aiImprove() {
    if (!message.trim() || aiBusy || readOnly) return;
    const startedWith = inputRevision.current;
    setAiBusy(true);
    setAiDraft('');
    setAiError('');
    try {
      const result = await apiClient.writingAssist(eventId, {
        text: message.trim(),
        action: 'CONCISE',
        context:
          'CYRIS EXCON broadcast for participants: improve clarity without adding any facts, dates or instructions; preserve uncertainty and urgency.',
      });
      if (!result.ok || !result.data) throw new Error(result.error || 'AI writing assistant is unavailable');
      if (startedWith === inputRevision.current) setAiDraft(result.data.draft);
    } catch (err) {
      if (startedWith === inputRevision.current) setAiError(err instanceof Error ? err.message : 'AI unavailable');
    } finally {
      setAiBusy(false);
    }
  }

  async function refresh() {
    const [units, items, saved] = await Promise.all([
      apiClient.getExerciseBroadcastTeams(eventId),
      apiClient.listExerciseBroadcasts(eventId),
      apiClient.getExerciseBroadcastPlans(eventId),
    ]);
    if (inspectedPlan && [401, 403, 404].some(status =>
      status === units.status || status === items.status || status === saved.status)) setPlans([]);
    if (!units.ok || !units.data) throw new Error(units.error || copy.teamsUnavailable);
    if (!items.ok || !items.data) throw new Error(items.error || copy.historyUnavailable);
    if (!saved.ok || !saved.data) throw new Error(saved.error || copy.plansUnavailable);
    setTeams(units.data);
    setHistory(items.data);
    setPlans(saved.data);
  }

  useEffect(() => {
    let live = true;
    const params = new URLSearchParams(window.location.search);
    const inspection = params.get('inspectPlan');
    setInspectedPlan(inspection);
    focusedPlan.current = null;
    if (inspection) setActiveTab('PLANS');
    setLoading(true);
    setError('');
    setTeams([]);
    setHistory([]);
    setPlans([]);
    setEditing(null);
    setScheduleAt('');
    setAudience('ALL');
    setUnitId('');
    void Promise.all([
      apiClient.getExerciseBroadcastTeams(eventId),
      apiClient.listExerciseBroadcasts(eventId),
      apiClient.getExerciseBroadcastPlans(eventId),
    ])
      .then(([u, h, p]) => {
        if (!live) return;
        if (!u.ok || !u.data || !h.ok || !h.data || !p.ok || !p.data) {
          throw new Error(u.error || h.error || p.error || 'Unable to load broadcasts');
        }
        setTeams(u.data);
        setHistory(h.data);
        setPlans(p.data);
        const linkedPlan = params.get('plan');
        if (!inspection && linkedPlan && !readOnly) {
          const plan = p.data.find((row) => row.id === linkedPlan && row.eventId === eventId);
          if (plan?.status === 'DRAFT') {
            setEditing(plan);
            setTitle(plan.title);
            setMessage(plan.message);
            setKind(plan.kind);
            setAudience(plan.audience);
            setUnitId(plan.unitId ?? '');
            setScheduleAt('');
            setActiveTab('PLANS');
            changed();
          } else if (plan) {
            setSearch(plan.title);
            setStatusFilter(plan.status);
            setActiveTab('PLANS');
          } else {
            setError(copy.linkedDraftMissing);
          }
        }
      })
      .catch((e) => {
        if (live) setError(e instanceof Error ? e.message : 'Unable to load');
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [eventId, readOnly]);

  useEffect(() => {
    let live = true;
    setAudiencePreview(null);
    setAudienceError('');
    if (loading || (audience === 'UNIT' && !unitId)) return () => { live = false; };
    void apiClient
      .previewExerciseBroadcastAudience(eventId, {
        audience,
        kind,
        ...(audience === 'UNIT' ? { unitId } : {}),
      })
      .then((r) => {
        if (!live) return;
        if (r.ok && r.data) setAudiencePreview({ key: audienceKey, eligible: r.data.eligible });
        else setAudienceError(r.error || copy.audienceUnavailable);
      })
      .catch(() => {
        if (live) setAudienceError(copy.audienceUnavailable);
      });
    return () => {
      live = false;
    };
  }, [eventId, kind, audience, unitId, loading, history.length, previewRevision]);

  async function send(ev: FormEvent) {
    ev.preventDefault();
    if (
      mutation.current ||
      hasPlaceholders ||
      !broadcastComposerControls({
        readOnly,
        loading,
        sending,
        planBusy,
        editingDraft: Boolean(editing),
        eligible,
        audience,
        unitId,
        title,
        message,
      }).canSendNow
    ) {
      return;
    }
    const confirmation = window.confirm(copy.confirmSend(copy.kinds[kind].label, eligible ?? 0));
    if (!confirmation) return;
    mutation.current = true;
    setSending(true);
    setError('');
    setSuccess('');
    try {
      const latest = await apiClient.previewExerciseBroadcastAudience(eventId, {
        kind,
        audience,
        ...(audience === 'UNIT' ? { unitId } : {}),
      });
      if (!latest.ok || !latest.data) throw new Error(latest.error || copy.audienceUnavailable);
      if (latest.data.eligible !== eligible) {
        setAudiencePreview({ key: audienceKey, eligible: latest.data.eligible });
        setError(copy.audienceChangedError);
        return;
      }
      nonce.current ||= crypto.randomUUID();
      const common = { nonce: nonce.current, kind, title: title.trim(), message: message.trim() };
      const payload: ExerciseBroadcastRequest =
        audience === 'UNIT' ? { ...common, audience: 'UNIT', unitId } : { ...common, audience: 'ALL' };
      const result = await apiClient.sendExerciseBroadcast(eventId, payload);
      if (!result.ok || !result.data) throw new Error(result.error || 'Could not send broadcast');
      setSuccess(copy.deliveredResult(result.data.delivered, Boolean(result.data.repeated)));
      nonce.current = null;
      setTitle('');
      setMessage('');
      setActiveTab('HISTORY');
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Send failed');
    } finally {
      mutation.current = false;
      setSending(false);
    }
  }

  function resetEditor() {
    setEditing(null);
    setTitle('');
    setMessage('');
    setKind('INFO');
    setAudience('ALL');
    setUnitId('');
    setScheduleAt('');
    changed();
  }

  function loadDraft(plan: ExerciseBroadcastPlanResponse) {
    if (plan.status !== 'DRAFT' || mutation.current || readOnly) return;
    if ((title.trim() || message.trim()) && !window.confirm(copy.confirmReplace)) return;
    setEditing(plan);
    setTitle(plan.title);
    setMessage(plan.message);
    setKind(plan.kind);
    setAudience(plan.audience);
    setUnitId(plan.unitId ?? '');
    setScheduleAt('');
    changed();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function copyPlan(plan: ExerciseBroadcastPlanResponse) {
    if (readOnly || sending || planBusy || mutation.current) return;
    if ((title.trim() || message.trim()) && !window.confirm(copy.confirmReplace)) return;
    const copied = copyBroadcastPlan(plan);
    setEditing(null);
    setTitle(copied.title);
    setMessage(copied.message);
    setKind(copied.kind);
    setAudience(copied.audience);
    setUnitId(copied.unitId);
    setScheduleAt('');
    // Always generate a fresh idempotency key on explicit user confirmation.
    changed();
    setSuccess(copy.copiedSuccess);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function localTimeToIso(value: string): string {
    const date = new Date(value);
    if (!value || !Number.isFinite(date.getTime())) throw new Error(copy.invalidDateError);
    return date.toISOString();
  }

  async function savePlan(schedule: boolean) {
    if (
      mutation.current ||
      (schedule && hasPlaceholders) ||
      !broadcastComposerControls({
        readOnly,
        loading,
        sending,
        planBusy,
        editingDraft: Boolean(editing),
        eligible,
        audience,
        unitId,
        title,
        message,
      }).canSave
    ) {
      return;
    }
    mutation.current = true;
    setPlanBusy(true);
    setError('');
    setSuccess('');
    try {
      const date = schedule ? localTimeToIso(scheduleAt) : null;
      const common = { kind, title: title.trim(), message: message.trim() };
      const body: ExerciseBroadcastRequest =
        audience === 'UNIT'
          ? { ...common, audience: 'UNIT', unitId, nonce: editing?.id ?? (planNonce.current ||= crypto.randomUUID()) }
          : { ...common, audience: 'ALL', nonce: editing?.id ?? (planNonce.current ||= crypto.randomUUID()) };
      const result = editing
        ? await apiClient.reviseExerciseBroadcastPlan(eventId, editing.id, { ...body, revision: editing.revision })
        : await apiClient.createExerciseBroadcastPlan(eventId, body);
      if (!result.ok || !result.data) throw new Error(result.error || 'Unable to save the draft');
      let saved = result.data;
      if (schedule && date) {
        const planned = await apiClient.scheduleExerciseBroadcastPlan(eventId, saved.id, saved.revision, date);
        if (!planned.ok || !planned.data) {
          setEditing(saved);
          await refresh().catch(() => undefined);
          throw new Error(planned.error || copy.scheduleFailedAfterSave);
        }
        saved = planned.data;
      }
      resetEditor();
      setActiveTab('PLANS');
      setSuccess(schedule ? copy.scheduledSuccess : copy.draftSavedSuccess);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to save broadcast plan');
    } finally {
      mutation.current = false;
      setPlanBusy(false);
    }
  }

  async function cancelPlan(plan: ExerciseBroadcastPlanResponse) {
    if (planBusy || sending || readOnly || mutation.current) return;
    if (!window.confirm(copy.confirmCancel)) return;
    mutation.current = true;
    setPlanBusy(true);
    setError('');
    setSuccess('');
    try {
      const result = await apiClient.cancelExerciseBroadcastPlan(eventId, plan.id, plan.revision);
      if (!result.ok || !result.data) throw new Error(result.error || 'Unable to cancel');
      if (editing?.id === plan.id) resetEditor();
      setSuccess(copy.cancelledSuccess);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to cancel');
    } finally {
      mutation.current = false;
      setPlanBusy(false);
    }
  }

  const visiblePlans = useMemo(
    () => inspectedPlan
      ? plans.filter((row) => row.id === inspectedPlan && row.eventId === eventId)
      : filterBroadcastRows(plans, search, kindFilter, statusFilter),
    [plans, search, kindFilter, statusFilter, inspectedPlan, eventId],
  );
  useEffect(() => {
    if (!loading && activeTab === 'PLANS' && inspectedPlan
        && focusedPlan.current !== inspectedPlan && inspectedCard.current) {
      focusedPlan.current = inspectedPlan;
      inspectedCard.current.focus();
    }
  }, [loading, activeTab, inspectedPlan, visiblePlans]);
  function showAllPlans() {
    const url = new URL(window.location.href);
    url.searchParams.delete('inspectPlan');
    window.history.replaceState(null, '', url);
    setInspectedPlan(null);
    setActiveTab('PLANS');
  }
  const visibleHistory = useMemo(
    () => filterBroadcastRows(history, search, kindFilter),
    [history, search, kindFilter],
  );

  const stats = useMemo(() => {
    const drafts = plans.filter((p) => p.status === 'DRAFT').length;
    const scheduled = plans.filter((p) => p.status === 'SCHEDULED').length;
    const totalDelivered = history.reduce((sum, h) => sum + (h.delivered || 0), 0);
    const totalRead = history.reduce((sum, h) => sum + (h.read || 0), 0);
    const readPct = totalDelivered > 0 ? Math.round((totalRead / totalDelivered) * 100) : null;
    return { drafts, scheduled, sent: history.length, readPct };
  }, [plans, history]);

  const controls = broadcastComposerControls({
    readOnly,
    loading,
    sending,
    planBusy,
    editingDraft: Boolean(editing),
    eligible,
    audience,
    unitId,
    title,
    message,
  });

  const hasFilters = Boolean(search.trim()) || kindFilter !== 'ALL' || (activeTab === 'PLANS' && statusFilter !== 'ALL');

  const kindPillClass = (k: BroadcastKind) =>
    k === 'URGENT' ? `${styles.pill} ${styles.pillUrgent}` : k === 'INSTRUCTION' ? `${styles.pill} ${styles.pillAction}` : styles.pill;

  const statusPillClass = (s: PlanStatus) =>
    s === 'SENT' ? `${styles.pill} ${styles.pillSent}` : s === 'FAILED' ? `${styles.pill} ${styles.pillUrgent}` : s === 'SCHEDULED' ? `${styles.pill} ${styles.pillAction}` : styles.pill;

  const saveDraftLabel = locale === 'cs' ? SAVE_DRAFT_CS_LITERAL : copy.saveDraft;
  const applyDraftLabel = locale === 'en' ? APPLY_DRAFT_EN_LITERAL : copy.aiApply;

  return (
    <AppShell
      breadcrumbs={[
        { label: copy.breadcrumbControl, href: '/events/' + eventId + '/command' },
        { label: copy.breadcrumbPage },
      ]}
    >
      <main className={'broadcast-optimized ' + styles.workspace}>
        <header className={styles.header}>
          <div className={styles.heading}>
            <h1>{copy.title}</h1>
            <p>{copy.subtitle}</p>
          </div>
          <div className={styles.headerRight}>
            <div className={styles.statStrip} role="status">
              <span>
                {copy.statDrafts}: <strong>{stats.drafts}</strong>
              </span>
              <span className={styles.statSep} aria-hidden="true">·</span>
              <span>
                {copy.statScheduled}: <strong>{stats.scheduled}</strong>
              </span>
              <span className={styles.statSep} aria-hidden="true">·</span>
              <span>
                {copy.statSent}: <strong>{stats.sent}</strong>
              </span>
              {stats.readPct !== null && (
                <>
                  <span className={styles.statSep} aria-hidden="true">·</span>
                  <span>
                    {copy.statReadRate}: <strong>{stats.readPct}%</strong>
                  </span>
                </>
              )}
            </div>
            <div className={styles.headerActions}>
              <button
                type="button"
                className={styles.btnSecondary}
                disabled={loading}
                onClick={() => void refresh()
                  .then(() => setError(''))
                  .catch((e) => setError(e instanceof Error ? e.message : 'Refresh failed'))}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <RefreshCw size={14} />
                {copy.refresh}
              </button>
              <button
                type="button"
                className={styles.btnSecondary}
                onClick={() => router.push('/events/' + eventId + '/command')}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <ArrowLeft size={14} />
                {copy.backToCommand}
              </button>
            </div>
          </div>
        </header>

        {readOnly && (
          <p role="status" className={`${styles.banner} ${styles.bannerWarn}`}>
            {copy.readOnlyBanner}
          </p>
        )}
        {error && (
          <p role="alert" className={`${styles.banner} ${styles.bannerError}`}>
            {error}
          </p>
        )}
        {success && (
          <p role="status" className={`${styles.banner} ${styles.bannerSuccess}`}>
            {success}
          </p>
        )}

        <div className={styles.columns}>
          {/* Left Column: Composer & Audience Preview */}
          <section className={styles.panel}>
            <div className={styles.panelHeader}>
              <h2>{copy.composerTitle}</h2>
              <div className={styles.templatesRow}>
                <span className={styles.templatesLabel}>{copy.templatesLabel}</span>
                {copy.templates.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    disabled={loading || sending || planBusy || readOnly}
                    className={styles.templateChip}
                    onClick={() => {
                      if ((title.trim() || message.trim()) && !window.confirm(copy.confirmReplace)) return;
                      setTitle(item.title);
                      setMessage(item.message);
                      changed();
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={(e) => void send(e)} className="broadcast-composer-form">
              <fieldset disabled={loading || sending || planBusy || readOnly} className={styles.fieldset}>
                {editing && (
                  <div className={styles.editingBar}>
                    <div>
                      <strong>
                        {copy.editingBanner} {editing.title}
                      </strong>
                      <div className={styles.fieldHint}>{copy.editingHint}</div>
                    </div>
                    <button type="button" className={styles.btnSecondary} onClick={resetEditor} style={{ minHeight: '28px', fontSize: '12px' }}>
                      <X size={13} /> {copy.newMessageBtn}
                    </button>
                  </div>
                )}

                <div className={styles.gridTwo}>
                  <label className={styles.field}>
                    {copy.kindLabel}
                    <select
                      value={kind}
                      onChange={(e) => {
                        setKind(e.target.value as BroadcastKind);
                        changed();
                      }}
                    >
                      {KIND_ORDER.map((k) => (
                        <option key={k} value={k}>
                          {copy.kinds[k].label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className={styles.field}>
                    {copy.audienceLabel}
                    <select
                      value={audience}
                      onChange={(e) => {
                        setAudience(e.target.value as 'ALL' | 'UNIT');
                        setUnitId('');
                        changed();
                      }}
                    >
                      <option value="ALL">{copy.audienceAll}</option>
                      <option value="UNIT">{copy.audienceUnit}</option>
                    </select>
                  </label>
                </div>

                {audience === 'UNIT' && (
                  <label className={styles.field}>
                    {copy.teamLabel}
                    <select
                      required
                      value={unitId}
                      onChange={(e) => {
                        setUnitId(e.target.value);
                        changed();
                      }}
                    >
                      <option value="">{copy.selectTeam}</option>
                      {teams.map((team) => (
                        <option key={team.id} value={team.id}>
                          {team.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <div className={styles.audienceBar} role="status">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <Users size={14} aria-hidden="true" />
                    {eligible === null ? copy.audienceLoading : <strong>{copy.audienceCount(eligible)}</strong>}
                  </span>
                  <span>{copy.kinds[kind].hint}</span>
                </div>

                {audienceError && (
                  <p role="alert" className={`${styles.banner} ${styles.bannerWarn}`}>
                    {audienceError}{' '}
                    <button type="button" className={styles.audienceRetry} onClick={() => setPreviewRevision((v) => v + 1)}>
                      {copy.retry}
                    </button>
                  </p>
                )}

                <label className={styles.field}>
                  {copy.titleLabel}
                  <input
                    required
                    minLength={3}
                    maxLength={120}
                    value={title}
                    onChange={(e) => {
                      setTitle(e.target.value);
                      changed();
                    }}
                    placeholder={copy.titlePlaceholder}
                  />
                </label>

                <label className={styles.field}>
                  {copy.messageLabel}
                  <textarea
                    required
                    minLength={3}
                    maxLength={900}
                    rows={4}
                    value={message}
                    onChange={(e) => {
                      setMessage(e.target.value);
                      changed();
                    }}
                    placeholder={copy.messagePlaceholder}
                  />
                </label>

                <div className={styles.metaRow}>
                  <span>{copy.deliveryChannelNote}</span>
                  <span>
                    {title.length}/120 · {message.length}/900
                  </span>
                </div>

                {hasPlaceholders && (
                  <p role="status" className={`${styles.banner} ${styles.bannerWarn}`}>
                    {copy.placeholdersWarning}
                  </p>
                )}

                {/* Compact AI Clarity Assist */}
                <div className={styles.aiBox}>
                  <div className={styles.aiHeader}>
                    <span className={styles.fieldHint}>{copy.aiHint}</span>
                    <button
                      type="button"
                      className={styles.btnSecondary}
                      disabled={aiBusy || sending || readOnly || !message.trim()}
                      onClick={() => void aiImprove()}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', minHeight: '30px' }}
                    >
                      <Sparkles size={13} />
                      {aiBusy ? copy.aiDrafting : copy.aiImprove}
                    </button>
                  </div>
                  {aiError && (
                    <p role="alert" className={`${styles.banner} ${styles.bannerError}`}>
                      {aiError}
                    </p>
                  )}
                  {aiDraft && (
                    <div className={styles.aiDraftBox}>
                      <strong style={{ fontSize: '12px' }}>{copy.aiDraftTitle}</strong>
                      <p className={styles.aiDraftText}>{aiDraft}</p>
                      <div>
                        <button
                          type="button"
                          className={styles.btnPrimary}
                          disabled={aiDraft.length > 900}
                          onClick={() => {
                            setMessage(aiDraft);
                            changed();
                          }}
                          style={{ fontSize: '12px', minHeight: '30px' }}
                        >
                          {applyDraftLabel}
                        </button>
                      </div>
                      {aiDraft.length > 900 && <p className={styles.fieldHint}>{copy.aiTooLong}</p>}
                    </div>
                  )}
                </div>

                {/* Actions: Schedule + Save Draft + Send Now */}
                <div className={styles.actionFooter}>
                  <div className={styles.scheduleRow}>
                    <label className={`${styles.field} ${styles.scheduleField}`}>
                      {copy.scheduleFor}
                      <input
                        type="datetime-local"
                        value={scheduleAt}
                        onChange={(e) => setScheduleAt(e.target.value)}
                      />
                    </label>
                    <button
                      type="button"
                      className={styles.btnSecondary}
                      disabled={!controls.canSave || !scheduleAt || hasPlaceholders}
                      onClick={() => {
                        if (window.confirm(copy.confirmSchedule)) void savePlan(true);
                      }}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minHeight: '34px' }}
                    >
                      <Clock size={14} />
                      {copy.scheduleBtn}
                    </button>
                  </div>

                  <div className={styles.primaryActions}>
                    <button
                      type="button"
                      className={styles.btnSecondary}
                      disabled={!controls.canSave}
                      onClick={() => void savePlan(false)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                    >
                      <Save size={14} />
                      {planBusy ? copy.saving : editing ? copy.saveDraftChanges : saveDraftLabel}
                    </button>
                    <button
                      type="submit"
                      className={styles.btnPrimary}
                      disabled={!controls.canSendNow || hasPlaceholders}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                    >
                      <Send size={14} />
                      {sending ? copy.sending : copy.sendNow}
                    </button>
                  </div>

                  {editing && (
                    <p className={styles.fieldHint} role="note">
                      {copy.editingSendGuard}
                    </p>
                  )}
                </div>
              </fieldset>
            </form>
          </section>

          {/* Right Column: Tabbed Delivery History & Scheduled Plans */}
          <section className={styles.panel}>
            <div className={styles.tabsBar}>
              <div className={styles.tabGroup} role="group" aria-label={copy.breadcrumbPage}>
                <button
                  type="button"
                  className={styles.tabBtn}
                  aria-pressed={activeTab === 'HISTORY'}
                  onClick={() => setActiveTab('HISTORY')}
                >
                  {copy.tabHistory}
                  <span className={styles.tabBadge}>{visibleHistory.length}</span>
                </button>
                <button
                  type="button"
                  className={styles.tabBtn}
                  aria-pressed={activeTab === 'PLANS'}
                  onClick={() => setActiveTab('PLANS')}
                >
                  {copy.tabPlans}
                  <span className={styles.tabBadge}>{visiblePlans.length}</span>
                </button>
              </div>
              {inspectedPlan && activeTab === 'PLANS' && (
                <button type="button" className={styles.btnGhost} onClick={showAllPlans}>
                  {copy.showAllPlans}
                </button>
              )}
              {hasFilters && !inspectedPlan && (
                <button
                  type="button"
                  className={styles.btnGhost}
                  onClick={() => {
                    setSearch('');
                    setKindFilter('ALL');
                    setStatusFilter('ALL');
                  }}
                  style={{ fontSize: '12px', minHeight: '28px' }}
                >
                  {copy.clearFilters}
                </button>
              )}
            </div>

            {!(inspectedPlan && activeTab === 'PLANS') && (
              <div className={activeTab === 'PLANS' ? styles.filterRow : styles.filterRowTwo}>
                <input
                  type="search"
                  className={styles.filterInput}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  aria-label={copy.searchPlaceholder}
                  placeholder={copy.searchPlaceholder}
                />
                <select
                  className={styles.filterSelect}
                  aria-label={copy.kindLabel}
                  value={kindFilter}
                  onChange={(e) => setKindFilter(e.target.value)}
                >
                  <option value="ALL">{copy.allTypes}</option>
                  {KIND_ORDER.map((k) => (
                    <option key={k} value={k}>
                      {copy.kinds[k].label}
                    </option>
                  ))}
                </select>
                {activeTab === 'PLANS' && (
                  <select
                    className={styles.filterSelect}
                    aria-label={copy.allStatuses}
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                  >
                    {STATUS_ORDER.map((s) => (
                      <option key={s} value={s}>
                        {s === 'ALL' ? copy.allStatuses : copy.statuses[s]}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
            {activeTab === 'PLANS' && <p className={styles.fieldHint}>{copy.plansTimezoneHint}</p>}

            <div className={styles.feedList}>
              {loading ? (
                <p className={styles.emptyText}>{copy.loading}</p>
              ) : activeTab === 'HISTORY' ? (
                visibleHistory.length === 0 ? (
                  <p className={styles.emptyText}>
                    {history.length ? copy.noHistoryMatch : copy.noHistoryYet}
                  </p>
                ) : (
                  visibleHistory.map((h) => {
                    const pct = h.delivered > 0 ? Math.min(100, Math.round((h.read / h.delivered) * 100)) : 0;
                    const teamName =
                      h.audience === 'ALL'
                        ? copy.allRecipientsShort
                        : teams.find((t) => t.id === h.unitId)?.name || copy.teamFallback;
                    return (
                      <article key={h.nonce} className={styles.card}>
                        <div className={styles.cardHead}>
                          <strong className={styles.cardTitle}>{h.title}</strong>
                          <time className={styles.cardTime} dateTime={h.sentAt}>
                            {formatTime(h.sentAt)}
                          </time>
                        </div>
                        <div className={styles.cardMeta}>
                          <span className={kindPillClass(h.kind)}>{copy.kinds[h.kind]?.label ?? h.kind}</span>
                          <span>{teamName}</span>
                        </div>
                        <div className={styles.receiptRow}>
                          <span>
                            {copy.deliveredLabel}: <strong>{h.delivered}</strong>
                          </span>
                          <span>
                            {copy.readLabel}: <strong>{h.read}</strong> ({pct}%)
                          </span>
                          <div className={styles.progressTrack} aria-hidden="true">
                            <div className={styles.progressFill} style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      </article>
                    );
                  })
                )
              ) : visiblePlans.length === 0 ? (
                inspectedPlan
                  ? (!error && <p role="status" className={styles.emptyText}>{copy.linkedPlanMissing}</p>)
                  : <p className={styles.emptyText}>{plans.length ? copy.noPlansMatch : copy.noPlansYet}</p>
              ) : (
                visiblePlans.map((plan) => {
                  const teamName =
                    plan.audience === 'ALL'
                      ? copy.allRecipientsShort
                      : teams.find((t) => t.id === plan.unitId)?.name || copy.teamFallback;
                  return (
                    <article key={plan.id} className={styles.card}
                      aria-label={inspectedPlan ? plan.title : undefined}
                      tabIndex={inspectedPlan ? -1 : undefined}
                      ref={inspectedPlan ? inspectedCard : undefined}>
                      <div className={styles.cardHead}>
                        <strong className={styles.cardTitle}>{plan.title}</strong>
                        <span className={statusPillClass(plan.status)}>
                          {copy.statuses[plan.status] ?? plan.status}
                        </span>
                      </div>
                      <div className={styles.cardMeta}>
                        <span className={kindPillClass(plan.kind)}>{copy.kinds[plan.kind]?.label ?? plan.kind}</span>
                        <span>{teamName}</span>
                        {plan.scheduledAt && <span>· {formatTime(plan.scheduledAt)}</span>}
                        {plan.status === 'SENT' && (
                          <span>
                            · {copy.deliveredLabel}: {plan.deliveredCount}
                          </span>
                        )}
                        {plan.failureCode && (
                          <span>
                            · {copy.issueLabel}: {plan.failureCode}
                          </span>
                        )}
                      </div>
                      <p className={styles.cardBody}>{plan.message}</p>
                      <div className={styles.cardActions}>
                        <button
                          type="button"
                          className={styles.btnSecondary}
                          disabled={planBusy || sending || readOnly}
                          onClick={() => copyPlan(plan)}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                        >
                          <Copy size={12} /> {copy.reuseAsNew}
                        </button>
                        {plan.status === 'DRAFT' && (
                          <button
                            type="button"
                            className={styles.btnSecondary}
                            disabled={planBusy || sending || readOnly}
                            onClick={() => loadDraft(plan)}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                          >
                            <Edit3 size={12} /> {copy.editDraft}
                          </button>
                        )}
                        {(plan.status === 'DRAFT' || plan.status === 'SCHEDULED') && (
                          <button
                            type="button"
                            className={styles.btnGhost}
                            disabled={planBusy || sending || readOnly}
                            onClick={() => void cancelPlan(plan)}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: 'var(--status-danger)' }}
                          >
                            <Trash2 size={12} /> {copy.cancelPlan}
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </section>
        </div>
      </main>
    </AppShell>
  );
}
