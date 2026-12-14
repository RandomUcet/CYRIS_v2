'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { RefreshCw, ShieldAlert } from 'lucide-react';
import {
  serviceModuleLabels,
  type CreateOperationalHold,
  type MembershipResponse,
  type OperationalHold,
  type UnitResponse,
} from '@cyris/contracts';
import { apiClient } from '@/lib/api-client';
import { usePreferences } from '@/contexts/PreferencesContext';
import { broadcastOperationalHoldUpdate } from '@/components/layout/EventOperationalHoldNotice';
import { getHoldsCopy, localizedModuleLabel } from './availability-copy';
import styles from './ModuleAvailability.module.css';

function toLocalDateTimeInput(date: Date): string {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}

export function OperationalHoldsPanel({ eventId }: { eventId: string }) {
  const { locale, formatTime } = usePreferences();
  const copy = getHoldsCopy(locale);
  const copyRef = useRef(copy);
  copyRef.current = copy;

  const [holds, setHolds] = useState<OperationalHold[]>([]);
  const [listReady, setListReady] = useState(false);
  const [listError, setListError] = useState('');
  const [lastVerifiedAt, setLastVerifiedAt] = useState<string | null>(null);
  const [rosterReady, setRosterReady] = useState(false);
  const [units, setUnits] = useState<UnitResponse[]>([]);
  const [members, setMembers] = useState<MembershipResponse[]>([]);
  const [targetType, setTargetType] = useState<CreateOperationalHold['targetType']>('EVENT');
  const [targetId, setTargetId] = useState('');
  const [module, setModule] = useState<CreateOperationalHold['module']>('ALL');
  const [reason, setReason] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [restoreReason, setRestoreReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const refresh = () => setRevision((v) => v + 1);

  useEffect(() => {
    let active = true;
    let pending = false;
    const load = async () => {
      if (!active || pending || document.hidden) return;
      pending = true;
      try {
        const list = await apiClient.listOperationalHolds(eventId);
        if (!active) return;
        if (list.ok && list.data) {
          setHolds(list.data);
          setListReady(true);
          setListError('');
          setLastVerifiedAt(new Date().toISOString());
        } else {
          setListReady(false);
          setListError(list.error ?? copyRef.current.loadError);
        }
      } catch {
        if (active) {
          setListReady(false);
          setListError(copyRef.current.loadError);
        }
      } finally {
        pending = false;
      }
    };
    void Promise.all([apiClient.getUnits(eventId), apiClient.getMemberships(eventId)])
      .then(([teams, people]) => {
        if (!active) return;
        if (teams.ok && teams.data) setUnits(teams.data);
        if (people.ok && people.data) setMembers(people.data);
        setRosterReady(Boolean(teams.ok && teams.data && people.ok && people.data));
      })
      .catch(() => {
        if (active) setRosterReady(false);
      });
    void load();
    const timer = window.setInterval(load, 15000);
    document.addEventListener('visibilitychange', load);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, [eventId, revision]);

  async function createHold(event: FormEvent) {
    event.preventDefault();
    if (
      busy ||
      !listReady ||
      !confirmed ||
      reason.trim().length < 5 ||
      (targetType !== 'EVENT' && (!targetId || !rosterReady))
    ) {
      return;
    }
    const end = expiresAt ? new Date(expiresAt) : null;
    if (end && (!Number.isFinite(end.getTime()) || end <= new Date())) {
      setError(copy.endFutureError);
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiClient.createOperationalHold(eventId, {
        targetType,
        targetId: targetType === 'EVENT' ? null : targetId,
        module,
        reason: reason.trim(),
        expiresAt: end?.toISOString(),
      });
      if (!result.ok) throw new Error(result.error ?? copy.loadError);
      setReason('');
      setExpiresAt('');
      setConfirmed(false);
      setNotice(copy.activatedNotice);
      refresh();
      window.dispatchEvent(new Event('cyris:operational-hold-updated'));
      broadcastOperationalHoldUpdate(eventId);
    } catch (e) {
      setError(e instanceof Error ? e.message : copy.loadError);
    } finally {
      setBusy(false);
    }
  }

  async function resumeHold(hold: OperationalHold) {
    if (busy || !listReady || restoreReason.trim().length < 5) return;
    if (!window.confirm(copy.confirmRestore)) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiClient.restoreOperationalHold(eventId, hold.id, {
        expectedRevision: hold.revision,
        reason: restoreReason.trim(),
      });
      if (!result.ok) throw new Error(result.error ?? copy.loadError);
      setRestoring(null);
      setRestoreReason('');
      setNotice(copy.endedNotice);
      refresh();
      window.dispatchEvent(new Event('cyris:operational-hold-updated'));
      broadcastOperationalHoldUpdate(eventId);
    } catch (e) {
      setError(e instanceof Error ? e.message : copy.loadError);
    } finally {
      setBusy(false);
    }
  }

  const setPresetMinutes = (minutes: number | null) => {
    setConfirmed(false);
    if (minutes === null) {
      setExpiresAt('');
      return;
    }
    setExpiresAt(toLocalDateTimeInput(new Date(Date.now() + minutes * 60_000)));
  };

  const relevant = holds.filter(
    (h) => !h.restoredAt && (!h.expiresAt || Date.parse(h.expiresAt) > Date.now())
  );
  const history = holds.filter(
    (h) => Boolean(h.restoredAt) || Boolean(h.expiresAt && Date.parse(h.expiresAt) <= Date.now())
  );
  const targetName = (hold: OperationalHold) =>
    hold.targetType === 'EVENT'
      ? copy.entireOp
      : hold.targetType === 'UNIT'
        ? (units.find((u) => u.id === hold.targetId)?.name ?? copy.team)
        : (members.find((m) => m.userId === hold.targetId)?.user?.displayName ?? copy.participant);

  return (
    <section className={styles.panel + ' ' + styles.realHold} aria-labelledby="holds-title">
      <div className={styles.panelMetaRow}>
        <div className={styles.sectionLabel} data-kind="real">
          {copy.badge}
        </div>
        {lastVerifiedAt && (
          <small className={styles.verifiedTag}>
            {copy.verifiedAt}: {formatTime(lastVerifiedAt)}
          </small>
        )}
      </div>
      <header className={styles.heading}>
        <h2 id="holds-title">
          <ShieldAlert size={18} aria-hidden /> {copy.title}
        </h2>
        <button type="button" className="btn btn-secondary" onClick={refresh} disabled={busy}>
          <RefreshCw size={14} />
          {copy.refresh}
        </button>
      </header>
      <p className={styles.explanation}>{copy.intro}</p>
      <form onSubmit={(event) => void createHold(event)}>
        <fieldset disabled={busy || !listReady} className={styles.formGrid}>
          <label>
            {copy.scope}
            <select
              value={targetType}
              onChange={(e) => {
                setTargetType(e.target.value as CreateOperationalHold['targetType']);
                setTargetId('');
                setConfirmed(false);
              }}
            >
              <option value="EVENT">{copy.entireOp}</option>
              <option value="UNIT">{copy.team}</option>
              <option value="USER">{copy.participant}</option>
            </select>
          </label>
          {targetType !== 'EVENT' && (
            <label>
              {copy.target}
              <select
                required
                value={targetId}
                onChange={(e) => {
                  setTargetId(e.target.value);
                  setConfirmed(false);
                }}
              >
                <option value="">{copy.select}</option>
                {targetType === 'UNIT'
                  ? units
                      .filter((u) => !u.archivedAt)
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name}
                        </option>
                      ))
                  : members
                      .filter((m) => m.status === 'ACTIVE' && m.user?.status === 'ACTIVE')
                      .map((m) => (
                        <option key={m.userId} value={m.userId}>
                          {m.user?.displayName}
                        </option>
                      ))}
              </select>
            </label>
          )}
          <label>
            {copy.feature}
            <select
              value={module}
              onChange={(e) => {
                setModule(e.target.value as CreateOperationalHold['module']);
                setConfirmed(false);
              }}
            >
              <option value="ALL">{copy.allWrites}</option>
              {Object.keys(serviceModuleLabels).map((id) => (
                <option key={id} value={id}>
                  {localizedModuleLabel(id, locale)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {copy.autoEnd}
            <input
              type="datetime-local"
              value={expiresAt}
              onChange={(e) => {
                setExpiresAt(e.target.value);
                setConfirmed(false);
              }}
            />
            <div className={styles.presetRow}>
              {[15, 30, 60].map((min) => (
                <button
                  key={min}
                  type="button"
                  className={styles.presetBtn}
                  onClick={() => setPresetMinutes(min)}
                >
                  +{min} min
                </button>
              ))}
              {expiresAt && (
                <button
                  type="button"
                  className={styles.presetBtn}
                  onClick={() => setPresetMinutes(null)}
                >
                  {copy.presetClear}
                </button>
              )}
            </div>
          </label>
          <label className={styles.full}>
            {copy.reasonLabel}
            <textarea
              rows={2}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setConfirmed(false);
              }}
              minLength={5}
              maxLength={1000}
              required
              placeholder={copy.reasonPlaceholder}
            />
          </label>
          <label className={styles.full + ' ' + styles.checkboxRow}>
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              required
            />
            <span>{copy.confirmReal}</span>
          </label>
        </fieldset>
        <button
          className="btn btn-primary"
          type="submit"
          disabled={
            busy ||
            !listReady ||
            !confirmed ||
            reason.trim().length < 5 ||
            (targetType !== 'EVENT' && (!targetId || !rosterReady))
          }
        >
          {copy.activateBtn}
        </button>
      </form>
      {listError && (
        <p role="alert" className={styles.warning}>
          {listError}
        </p>
      )}
      {error && (
        <p role="alert" className={styles.warning}>
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className={styles.notice}>
          {notice}
        </p>
      )}
      <h3 className={styles.subHeading}>{copy.currentHolds}</h3>
      {!listReady && <p role="status">{copy.notVerified}</p>}
      {listReady && !relevant.length && <p className={styles.muted}>{copy.noActiveHolds}</p>}
      {relevant.map((row) => (
        <article className={styles.rule} key={row.id}>
          <div>
            <strong>
              {row.module === 'ALL'
                ? localizedModuleLabel('all', locale)
                : localizedModuleLabel(row.module, locale)}
            </strong>
            <p>
              {targetName(row)} · {row.active ? copy.active : copy.scheduled}
            </p>
            <small>
              {formatTime(row.startsAt)} —{' '}
              {row.expiresAt ? formatTime(row.expiresAt) : copy.untilManual}
            </small>
            <p className={styles.reason}>{row.reason}</p>
          </div>
          {restoring === row.id ? (
            <div className={styles.restore}>
              <label>
                {copy.restoreReason}
                <input
                  minLength={5}
                  maxLength={1000}
                  value={restoreReason}
                  onChange={(e) => setRestoreReason(e.target.value)}
                />
              </label>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || !listReady || restoreReason.trim().length < 5}
                onClick={() => void resumeHold(row)}
              >
                {copy.resumeBtn}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setRestoring(null)}
                disabled={busy}
              >
                {copy.cancel}
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy || !listReady}
              onClick={() => {
                setRestoring(row.id);
                setRestoreReason('');
              }}
            >
              {copy.endPauseBtn}
            </button>
          )}
        </article>
      ))}
      {listReady && history.length > 0 && (
        <details style={{ marginTop: '14px' }}>
          <summary style={{ cursor: 'pointer', fontSize: '12px', fontWeight: 600 }}>
            {copy.historyHeading} ({history.length})
          </summary>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '10px' }}>
            {history.map((row) => (
              <article className={styles.rule} key={`hist-${row.id}`}>
                <div>
                  <strong>
                    {row.module === 'ALL'
                      ? localizedModuleLabel('all', locale)
                      : localizedModuleLabel(row.module, locale)}
                  </strong>
                  <p>
                    {targetName(row)} · {row.restoredAt ? copy.restoredStatus : copy.expiredStatus}
                  </p>
                  <small>
                    {formatTime(row.startsAt)} —{' '}
                    {row.expiresAt ? formatTime(row.expiresAt) : copy.untilManual}
                    {row.restoredAt ? ` · ${copy.restoredAtLabel}: ${formatTime(row.restoredAt)}` : ''}
                  </small>
                  <p className={styles.reason}>{row.reason}</p>
                </div>
              </article>
            ))}
          </div>
        </details>
      )}
      <p className={styles.muted}>{copy.footerNote}</p>
    </section>
  );
}
