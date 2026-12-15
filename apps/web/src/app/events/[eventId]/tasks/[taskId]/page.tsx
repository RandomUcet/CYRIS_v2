'use client';

import { useEffect, useRef, useState, type MouseEvent } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import type { OperationalTaskDetail, TaskAction, TaskAssignmentOptions } from '@cyris/contracts';
import { AppShell } from '@/components/layout/AppShell';
import { LoadingState, ErrorState } from '@/components/common/StateViews';
import { StatusBadge, PriorityBadge, RecordIdentifier } from '@/components/common/Badges';
import { useServiceReadOnly } from '@/hooks/useServiceStatus';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { apiClient } from '@/lib/api-client';
import { taskQueueReturnHref } from '@/lib/task-queue-location';
import { myWorkHref, readMyWorkLocation } from '@/lib/my-work-location';
import { resolveParticipantLocale } from '../../my-work/my-work-copy';
import taskDetailCopy from './task-detail-copy';
import styles from './TaskDetail.module.css';

const resourceRoutes: Record<string, string> = {
  case: 'cases',
  incident: 'incidents',
  evidence: 'evidence',
  lab_analysis: 'lab',
  forensic_analysis: 'forensics',
  operational_task: 'tasks',
  medical_encounter: 'medical',
  court_case: 'court',
  person: 'registry/persons',
  organisation: 'registry/organisations',
};

export default function TaskPage() {
  const { eventId, taskId } = useParams<{ eventId: string; taskId: string }>();
  const { currentUser, viewAs, loading } = useAuth();
  if (loading) return <AppShell><LoadingState /></AppShell>;
  const membership = currentUser?.memberships.find(info => info.eventId === eventId);
  return <TaskDetail
    key={JSON.stringify([eventId, taskId, currentUser?.user.id, viewAs?.id, membership?.status, membership?.permissions, currentUser?.platformPermissions])}
    eventId={eventId}
    taskId={taskId}
  />;
}

function TaskDetail({ eventId, taskId }: { eventId: string; taskId: string }) {
  const { viewAs, previewInvalid } = useAuth();
  const readOnly = useServiceReadOnly('tasks');
  const { locale, formatTime } = usePreferences();
  const search = useSearchParams();
  const copy = taskDetailCopy[resolveParticipantLocale(locale)];
  const [task, setTask] = useState<OperationalTaskDetail | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [revision, reload] = useState(0);
  const [checkedRevision, setCheckedRevision] = useState(-1);
  const inFlight = useRef(false);
  const [action, setAction] = useState<TaskAction | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionFailed, setActionFailed] = useState(false);
  const [saved, setSaved] = useState(false);
  const [unit, setUnit] = useState('');
  const [person, setPerson] = useState('');
  const originalAssignment = useRef({ unit: '', person: '' });
  const [choices, setChoices] = useState<TaskAssignmentOptions | null>(null);
  const [choicesFailed, setChoicesFailed] = useState(false);
  const [choicesRevision, reloadChoices] = useState(0);
  const root = '/events/' + eventId;
  const fromMyWork = search.get('from') === 'my-work';
  const workHref = fromMyWork ? myWorkHref(eventId, readMyWorkLocation(search)) : root + '/my-work';
  const returnLabel = fromMyWork ? copy.myWork : copy.tasks;
  const checking = revision !== checkedRevision;
  const taskActions = readOnly || viewAs || previewInvalid ? [] : task?.availableActions ?? [];
  const allowed = checking || loadFailed ? [] : taskActions;
  const choosingAssignee = action === 'assign' && allowed.includes('assign');
  const noteDirty = Boolean(action && note.trim());
  const assignmentDirty = action === 'assign' &&
    (unit !== originalAssignment.current.unit || person !== originalAssignment.current.person);
  const dirty = noteDirty || assignmentDirty;
  const unavailableDraft = noteDirty && !checking && action !== null && !allowed.includes(action);
  const canLeave = (event: MouseEvent<HTMLAnchorElement>) => {
    if (busy || (dirty && !window.confirm(copy.confirmLeave))) event.preventDefault();
  };
  useUnsavedChangesGuard(dirty || busy);

  useEffect(() => {
    const controller = new AbortController();
    const fail = (denied: boolean) => {
      setTask(null);
      setLoadFailed(true);
      if (denied) {
        setAction(null);
        setNote('');
        setUnit('');
        setPerson('');
        setChoices(null);
      }
    };
    void apiClient.getTask(eventId, taskId, controller.signal).then(response => {
      if (controller.signal.aborted) return;
      if (response.ok && response.data) {
        setTask(response.data);
        setLoadFailed(false);
      } else {
        fail([401, 403, 404].includes(response.status ?? 0));
      }
      setCheckedRevision(revision);
    }).catch(() => {
      if (controller.signal.aborted) return;
      fail(false);
      setCheckedRevision(revision);
    });
    return () => controller.abort();
  }, [eventId, taskId, revision]);

  useEffect(() => {
    if (!choosingAssignee) return;
    let current = true;
    setChoices(null);
    setChoicesFailed(false);
    void apiClient.getTaskAssignmentOptions(eventId, taskId).then(response => {
      if (!current) return;
      if (response.ok && response.data) setChoices(response.data);
      else setChoicesFailed(true);
    }).catch(() => { if (current) setChoicesFailed(true); });
    return () => { current = false; };
  }, [choosingAssignee, eventId, taskId, choicesRevision]);

  const assignees = choices?.assignees.filter(entry => unit ? entry.unitIds.includes(unit) : choices.canAssignWithoutUnit) ?? [];
  const selectedAssignmentAvailable = Boolean(choices
    && (!unit || choices.units.some(choice => choice.id === unit))
    && (!person || assignees.some(entry => entry.id === person)));
  const assignmentValid = selectedAssignmentAvailable
    && (unit !== (task?.assignedUnitId ?? '') || person !== (task?.assignedUserId ?? ''));

  async function apply(selected: TaskAction) {
    if (!allowed.includes(selected) || inFlight.current || (selected === 'assign' && !assignmentValid)) return;
    inFlight.current = true;
    setBusy(true);
    setActionFailed(false);
    setSaved(false);
    const reason = note.trim();
    try {
      const calls = {
        acknowledge: () => apiClient.acknowledgeTask(eventId, taskId),
        start: () => apiClient.startTask(eventId, taskId),
        complete: () => apiClient.completeTask(eventId, taskId, { completionNote: reason || undefined }),
        block: () => apiClient.blockTask(eventId, taskId, { reason }),
        cancel: () => apiClient.cancelTask(eventId, taskId, { reason }),
        reopen: () => apiClient.reopenTask(eventId, taskId, { reason, newStatus: 'OPEN' }),
        assign: () => apiClient.assignTask(eventId, taskId, { assignedUnitId: unit || null, assignedUserId: person || null }),
      };
      const response = await calls[selected]();
      if (!response.ok || !response.data) throw new Error();
      setTask(response.data);
      setAction(null);
      setNote('');
      setSaved(true);
    } catch {
      setActionFailed(true);
      reload(value => value + 1);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const actionLabel = (key: TaskAction) => key === 'start' && task?.status === 'BLOCKED' ? copy.resume : copy.actions[key];
  const nextAction = (['acknowledge', 'start', 'complete'] as const).find(key => allowed.includes(key));
  const actions = nextAction ? [nextAction, ...allowed.filter(key => key !== nextAction)] : allowed;

  function choose(key: TaskAction) {
    setActionFailed(false);
    setSaved(false);
    setNote('');
    if (key === 'start' || key === 'acknowledge') {
      void apply(key);
      return;
    }
    const assignment = { unit: task?.assignedUnitId ?? '', person: task?.assignedUserId ?? '' };
    originalAssignment.current = assignment;
    setUnit(assignment.unit);
    setPerson(assignment.person);
    setChoices(null);
    setChoicesFailed(false);
    setAction(key);
  }

  const source = task?.sourceResource;
  const sourceRoute = source ? resourceRoutes[source.resourceType] : undefined;
  const crumbs = [{ label: returnLabel }, { label: task?.taskNumber || copy.task }];
  const workLink = (
    <Link className={styles.returnLink} href={workHref} onClick={canLeave}>
      {fromMyWork && <span aria-hidden="true">←</span>} {copy.myWork}
    </Link>
  );
  const tasksLink = (
    <Link className={styles.returnLink} href={taskQueueReturnHref(eventId, search)} onClick={canLeave}>
      {!fromMyWork && <span aria-hidden="true">←</span>} {copy.tasks}
    </Link>
  );

  return (
    <AppShell breadcrumbs={crumbs}>
      <article className={`task-record ${styles.record}`}>
        <div className={styles.returnLinks}>
          {fromMyWork ? <>{workLink}{tasksLink}</> : <>{tasksLink}{workLink}</>}
        </div>
        {!task ? checking ? <LoadingState /> : <ErrorState message={copy.loadError} onRetry={() => reload(value => value + 1)} /> : (
          <>
            <header>
              <div className="task-badges">
                <RecordIdentifier code={task.taskNumber} />
                <StatusBadge status={task.status} />
                <PriorityBadge priority={task.priority} />
              </div>
              <h1>{task.title}</h1>
            </header>
            <div className={styles.actions} aria-busy={busy}>
              {saved && <p role="status">{copy.saved}</p>}
              {checking && <p role="status">{copy.checkingCurrent}</p>}
              {actionFailed && !checking && <p role="alert" className="error-text">{copy.actionError}</p>}
              {unavailableDraft ? (
                <div>
                  <label>{copy.unavailableDraft}<textarea readOnly value={note} /></label>
                  <button type="button" className="btn btn-secondary" onClick={() => {
                    if (!window.confirm(copy.discardDraftConfirm)) return;
                    setAction(null);
                    setNote('');
                  }}>{copy.discardDraft}</button>
                </div>
              ) : action && taskActions.includes(action) ? (
                <form onSubmit={event => { event.preventDefault(); void apply(action); }}>
                  <strong>{actionLabel(action)}</strong>
                  {action === 'assign' ? (
                    <>
                      {!choices && !choicesFailed && <p role="status">{copy.loadingOptions}</p>}
                      {choicesFailed && (
                        <p role="alert" className="error-text">
                          {copy.assignmentError}{' '}
                          <button type="button" className="btn btn-secondary" onClick={() => reloadChoices(value => value + 1)}>{copy.retry}</button>
                        </p>
                      )}
                      <label>{copy.team}
                        <select disabled={!choosingAssignee || !choices || busy} value={unit} onChange={event => { setUnit(event.target.value); setPerson(''); }}>
                          <option value="">—</option>
                          {choices?.units.map(choice => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
                        </select>
                      </label>
                      <label>{copy.assignee}
                        <select disabled={!choosingAssignee || !choices || busy || (!unit && !choices.canAssignWithoutUnit)} value={person} onChange={event => setPerson(event.target.value)}>
                          <option value="">—</option>
                          {assignees.map(entry => <option key={entry.id} value={entry.id}>{entry.displayName}</option>)}
                        </select>
                      </label>
                    </>
                  ) : (
                    <label>{action === 'complete' ? copy.completionNote : copy.reason}
                      <textarea
                        required={action !== 'complete'}
                        maxLength={action === 'complete' ? 5000 : 2000}
                        value={note}
                        readOnly={busy || checking}
                        onChange={event => setNote(event.target.value)}
                      />
                    </label>
                  )}
                  <div className="task-controls">
                    <button className="btn btn-primary" disabled={busy || checking || (action === 'assign' ? !assignmentValid : action !== 'complete' && !note.trim())}>{copy.confirm}</button>
                    <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => {
                      if (dirty && !window.confirm(copy.confirmLeave)) return;
                      setAction(null);
                      setNote('');
                    }}>{copy.back}</button>
                  </div>
                </form>
              ) : (
                <div className="task-controls">
                  {actions.map(key => (
                    <button key={key} type="button" disabled={busy} className={key === nextAction ? 'btn btn-primary' : 'btn btn-secondary'} onClick={() => choose(key)}>
                      {actionLabel(key)}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {task.description && <p className="task-note">{task.description}</p>}
            {task.completionNote && <section><strong>{copy.result}</strong><p className="task-note">{task.completionNote}</p></section>}
            {task.blockedReason && <section><strong>{task.status === 'CANCELLED' ? copy.cancellationReason : copy.blockReason}</strong><p className="task-note">{task.blockedReason}</p></section>}
            <dl className={styles.metadata}>
              <dt>{copy.assignee}</dt><dd>{task.assignedUserDisplayName || '—'}</dd>
              <dt>{copy.assignedTeam}</dt><dd>{task.assignedUnitName || '—'}</dd>
              {task.owningUnitName && <><dt>{copy.requestingTeam}</dt><dd>{task.owningUnitName}</dd></>}
              {task.dueAt && <><dt>{copy.due}</dt><dd><time dateTime={task.dueAt}>{formatTime(task.dueAt)}</time></dd></>}
              {source && sourceRoute && (
                <><dt>{copy.source}</dt><dd>
                  <Link onClick={canLeave} href={root + '/' + sourceRoute + '/' + source.id}>{source.title || source.identifier || copy.openRecord}</Link>
                </dd></>
              )}
            </dl>
            <details>
              <summary>{copy.history}</summary>
              <dl className={styles.history}>
                {([[copy.created, task.createdAt], [copy.acknowledged, task.acknowledgedAt], [copy.started, task.startedAt], [copy.completed, task.completedAt]] as const).map(([label, date]) => date && (
                  <div key={label} className="task-time"><dt>{label}</dt><dd><time dateTime={date}>{formatTime(date)}</time></dd></div>
                ))}
              </dl>
            </details>
          </>
        )}
      </article>
    </AppShell>
  );
}
