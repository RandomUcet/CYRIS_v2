'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  isServiceModule,
  serviceModuleLabels,
  type CreateDisruptionRequest,
  type DisruptionSnapshot,
  type MembershipResponse,
  type RestrictedServiceMode,
  type ServiceModule,
  type UnitResponse,
} from '@cyris/contracts';
import { apiClient } from '@/lib/api-client';
import { usePreferences } from '@/contexts/PreferencesContext';
import { LoadingState } from '@/components/common/StateViews';
import { RecoveryObjectives } from './RecoveryObjectives';
import { getModuleAvailCopy, localizedModuleLabel } from './availability-copy';
import styles from './ModuleAvailability.module.css';

function ruleState(row: DisruptionSnapshot) {
  if (row.restoredAt) return 'restored';
  if (row.active) return 'active';
  return new Date(row.startsAt).getTime() > Date.now() ? 'planned' : 'expired';
}

export function ModuleAvailabilityPanel({ eventId }: { eventId: string }) {
  const { locale, t, formatTime } = usePreferences();
  const copy = getModuleAvailCopy(locale);
  const moduleName = (id: string) => localizedModuleLabel(id, locale);

  const [rules, setRules] = useState<DisruptionSnapshot[] | null>(null);
  const [rulesError, setRulesError] = useState(false);
  const [lastVerifiedAt, setLastVerifiedAt] = useState<string | null>(null);
  const [units, setUnits] = useState<UnitResponse[]>([]);
  const [members, setMembers] = useState<MembershipResponse[]>([]);
  const [rosterError, setRosterError] = useState(false);
  const [version, setVersion] = useState(0);
  const [module, setModule] = useState<ServiceModule>('tasks');
  const [mode, setMode] = useState<RestrictedServiceMode>('READ_ONLY');
  const [scope, setScope] = useState<CreateDisruptionRequest['targetType']>('EVENT');
  const [target, setTarget] = useState('');
  const [reason, setReason] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [restoringId, setRestoringId] = useState('');
  const [restoreReason, setRestoreReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showObjectives, setShowObjectives] = useState(false);
  const refresh = () => setVersion((value) => value + 1);

  useEffect(() => {
    let current = true;
    let pending = false;
    async function loadRules() {
      if (!current || pending || document.hidden) return;
      pending = true;
      try {
        const response = await apiClient.listDisruptions(eventId);
        if (!current) return;
        if (response.ok && response.data) {
          setRules(response.data);
          setRulesError(false);
          setLastVerifiedAt(new Date().toISOString());
        } else {
          setRulesError(true);
        }
      } catch {
        if (current) setRulesError(true);
      } finally {
        pending = false;
      }
    }
    void loadRules();
    const interval = window.setInterval(loadRules, 15000);
    window.addEventListener('focus', loadRules);
    document.addEventListener('visibilitychange', loadRules);
    return () => {
      current = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', loadRules);
      document.removeEventListener('visibilitychange', loadRules);
    };
  }, [eventId, version]);

  useEffect(() => {
    let current = true;
    void Promise.all([apiClient.getUnits(eventId), apiClient.getMemberships(eventId)])
      .then(([teams, people]) => {
        if (!current) return;
        if (teams.ok && teams.data) setUnits(teams.data);
        if (people.ok && people.data) setMembers(people.data);
        setRosterError(!teams.ok || !people.ok);
      })
      .catch(() => {
        if (current) setRosterError(true);
      });
    return () => {
      current = false;
    };
  }, [eventId, version]);

  const scopeNames = {
    EVENT: copy.entireEvent,
    UNIT: copy.team,
    USER: copy.participant,
  };
  const stateNames = {
    active: copy.stateActive,
    planned: copy.statePlanned,
    expired: copy.stateExpired,
    restored: copy.stateRestored,
  };

  function targetName(row: DisruptionSnapshot) {
    if (row.targetType === 'EVENT') return scopeNames.EVENT;
    const name =
      row.targetType === 'UNIT'
        ? units.find((unit) => unit.id === row.targetId)?.name
        : members.find((member) => member.userId === row.targetId)?.user?.displayName;
    return `${scopeNames[row.targetType]} · ${name ?? copy.nameUnavailable}`;
  }

  async function start(event: FormEvent) {
    event.preventDefault();
    if (
      busy ||
      !rules ||
      rulesError ||
      reason.trim().length < 3 ||
      (scope !== 'EVENT' && (!target || rosterError))
    ) {
      return;
    }
    setError('');
    setNotice('');
    const startTime = startsAt ? new Date(startsAt) : new Date();
    const endTime = expiresAt ? new Date(expiresAt) : null;
    if (
      Number.isNaN(startTime.getTime()) ||
      (endTime && (Number.isNaN(endTime.getTime()) || endTime <= startTime))
    ) {
      setError(copy.endAfterStartError);
      return;
    }
    const targetSummary =
      scope === 'EVENT'
        ? scopeNames.EVENT
        : scope === 'UNIT'
          ? (units.find((u) => u.id === target)?.name ?? scopeNames.UNIT)
          : (members.find((m) => m.userId === target)?.user?.displayName ?? scopeNames.USER);
    if (!window.confirm(copy.confirmStart(moduleName(module), targetSummary))) return;

    setBusy(true);
    try {
      const result = await apiClient.startDisruption(eventId, {
        module,
        mode,
        targetType: scope,
        targetId: scope === 'EVENT' ? null : target,
        reason: reason.trim(),
        startsAt: startsAt ? startTime.toISOString() : undefined,
        expiresAt: endTime?.toISOString(),
      });
      if (!result.ok) throw new Error(result.error || copy.saveFailed);
      setNotice(copy.savedNotice);
      setReason('');
      setStartsAt('');
      setExpiresAt('');
      refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : copy.saveFailed);
    } finally {
      setBusy(false);
    }
  }

  async function restore(event: FormEvent, row: DisruptionSnapshot) {
    event.preventDefault();
    if (busy || !rules || rulesError || restoreReason.trim().length < 3) return;
    if (!window.confirm(copy.confirmRestore(moduleName(row.module), targetName(row)))) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiClient.restoreDisruption(eventId, row.id, {
        expectedRevision: row.revision,
        reason: restoreReason.trim(),
      });
      if (!result.ok) throw new Error(result.error || copy.saveFailed);
      setRestoringId('');
      setRestoreReason('');
      setNotice(copy.endedNotice);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : copy.saveFailed);
    } finally {
      setBusy(false);
      refresh();
    }
  }

  function renderRule(row: DisruptionSnapshot) {
    const state = ruleState(row);
    const action = state === 'planned' ? copy.cancelSchedule : copy.restoreAvail;
    return (
      <article key={row.id} className={styles.rule}>
        <div>
          <div className={styles.ruleTitle}>
            <strong>{moduleName(row.module)}</strong>
            <span>{stateNames[state]}</span>
          </div>
          <p>
            {t('serviceStatus.impact.' + row.mode.toLowerCase())} · {targetName(row)}
          </p>
          <small>
            {formatTime(row.startsAt)} —{' '}
            {row.restoredAt || row.expiresAt
              ? formatTime(row.restoredAt ?? row.expiresAt)
              : copy.untilRestored}
          </small>
          <p className={styles.reason}>{row.reason}</p>
        </div>
        {(state === 'active' || state === 'planned') &&
          (restoringId === row.id ? (
            <form className={styles.restore} onSubmit={(event) => void restore(event, row)}>
              <label>
                {copy.reasonForEnding}
                <input
                  autoFocus
                  required
                  minLength={3}
                  maxLength={2000}
                  value={restoreReason}
                  onChange={(event) => setRestoreReason(event.target.value)}
                />
              </label>
              <div className={styles.buttons}>
                <button
                  className="btn btn-primary"
                  disabled={busy || rulesError || restoreReason.trim().length < 3}
                >
                  {action}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busy}
                  onClick={() => setRestoringId('')}
                >
                  {copy.back}
                </button>
              </div>
            </form>
          ) : (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy || rulesError}
              onClick={() => {
                setRestoringId(row.id);
                setRestoreReason('');
                setError('');
                setNotice('');
              }}
            >
              {action}
            </button>
          ))}
      </article>
    );
  }

  const currentRules = (rules ?? []).filter((row) => ['active', 'planned'].includes(ruleState(row)));
  const history = (rules ?? []).filter((row) => ['expired', 'restored'].includes(ruleState(row)));
  const activeRules = currentRules.filter(
    (row) => row.active && isServiceModule(row.module) && row.mode !== 'DEGRADED'
  );

  return (
    <>
      <form className={styles.panel} onSubmit={(event) => void start(event)}>
        <div className={styles.panelMetaRow}>
          <div className={styles.sectionLabel} data-kind="simulation">
            {copy.badge}
          </div>
          {lastVerifiedAt && (
            <small className={styles.verifiedTag}>
              {copy.verifiedAt}: {formatTime(lastVerifiedAt)}
            </small>
          )}
        </div>
        <h2>{copy.title}</h2>
        <p className={styles.explanation}>{copy.explanation}</p>
        <fieldset disabled={busy} className={styles.formGrid}>
          <label>
            {copy.module}
            <select value={module} onChange={(e) => setModule(e.target.value as ServiceModule)}>
              {Object.keys(serviceModuleLabels).map((key) => (
                <option key={key} value={key}>
                  {localizedModuleLabel(key, locale)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {copy.mode}
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as RestrictedServiceMode)}
            >
              <option value="READ_ONLY">{t('serviceStatus.impact.read_only')}</option>
              <option value="UNAVAILABLE">{t('serviceStatus.impact.unavailable')}</option>
            </select>
          </label>
          <label>
            {copy.scope}
            <select
              value={scope}
              onChange={(e) => {
                setScope(e.target.value as CreateDisruptionRequest['targetType']);
                setTarget('');
              }}
            >
              {Object.entries(scopeNames).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {scope !== 'EVENT' && (
            <label>
              {scopeNames[scope]}
              <select required value={target} onChange={(e) => setTarget(e.target.value)}>
                <option value="">
                  {scope === 'UNIT' ? copy.selectTeam : copy.selectParticipant}
                </option>
                {scope === 'UNIT'
                  ? units
                      .filter((unit) => !unit.archivedAt)
                      .map((unit) => (
                        <option key={unit.id} value={unit.id}>
                          {unit.name}
                        </option>
                      ))
                  : members
                      .filter(
                        (member) => member.status === 'ACTIVE' && member.user?.status === 'ACTIVE'
                      )
                      .map((member) => (
                        <option key={member.userId} value={member.userId}>
                          {member.user?.displayName} · {member.user?.email}
                        </option>
                      ))}
              </select>
            </label>
          )}
          <div className={styles.times}>
            <label>
              {copy.starts}
              <input
                type="datetime-local"
                value={startsAt}
                onChange={(e) => setStartsAt(e.target.value)}
              />
              <small>{copy.startsHint}</small>
            </label>
            <label>
              {copy.ends}
              <input
                type="datetime-local"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
              />
              <small>{copy.endsHint}</small>
            </label>
            <small className={styles.full}>
              {copy.tzLabel} · {Intl.DateTimeFormat().resolvedOptions().timeZone}
            </small>
          </div>
          <label className={styles.full}>
            {copy.internalReason}
            <textarea
              rows={2}
              required
              minLength={3}
              maxLength={2000}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
        </fieldset>
        <div className={styles.buttons}>
          <button
            className="btn btn-primary"
            disabled={
              busy ||
              !rules ||
              rulesError ||
              reason.trim().length < 3 ||
              (scope !== 'EVENT' && (!target || rosterError))
            }
          >
            {copy.saveBtn}
          </button>
        </div>
      </form>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      )}
      {(rulesError || rosterError) && (
        <p className={styles.warning} role="alert">
          {rulesError ? copy.loadRulesError : copy.loadRosterError}{' '}
          <button type="button" className="btn btn-secondary" onClick={refresh}>
            {copy.tryAgain}
          </button>
        </p>
      )}
      <section className={styles.panel}>
        <header className={styles.heading}>
          <h2>{copy.activeHeading}</h2>
          <button type="button" className="btn btn-secondary" onClick={refresh}>
            <RefreshCw size={14} />
            {t('action.refresh')}
          </button>
        </header>
        {!rules && !rulesError ? (
          <LoadingState />
        ) : currentRules.length ? (
          currentRules.map(renderRule)
        ) : (
          rules && <p className={styles.muted}>{copy.noActive}</p>
        )}
      </section>
      <details className={styles.panel}>
        <summary>
          {copy.history}
          {history.length ? ` (${history.length})` : ''}
        </summary>
        {history.length ? history.map(renderRule) : <p className={styles.muted}>{copy.noHistory}</p>}
      </details>
      <details
        className={styles.panel}
        onToggle={(event) => setShowObjectives(event.currentTarget.open)}
      >
        <summary>{copy.recoveryObjectives}</summary>
        {showObjectives && (
          <RecoveryObjectives
            eventId={eventId}
            rules={activeRules}
            labelRule={(row) =>
              `${moduleName(row.module)} · ${targetName(row)} · ${formatTime(row.startsAt)}`
            }
            onRestored={refresh}
          />
        )}
      </details>
    </>
  );
}
