'use client';

import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { Activity, BookOpen, CheckCircle2, Inbox, Plus, RefreshCw, Send } from 'lucide-react';
import type { CreateSupportRequest, SupportInbox, SupportThread, SupportAssignee } from '@cyris/contracts';
import { AppShell } from '@/components/layout/AppShell';
import { ErrorState, LoadingState } from '@/components/common/StateViews';
import { usePreferences } from '@/contexts/PreferencesContext';
import { useAuth } from '@/contexts/AuthContext';
import { apiClient } from '@/lib/api-client';
import { formatOperationalTime } from '@/lib/i18n';
import { SupportAssist } from './SupportAssist';
import { SupportFaq } from './SupportFaq';
import { getSupportCopy, resolveSupportLocale } from './support-copy';
import styles from './support.module.css';

type View = { kind: 'home' | 'faq' | 'create' } | { kind: 'thread'; id: string };
type Filter = 'ACTIVE' | 'ASSIGNED_TO_ME' | 'UNASSIGNED' | 'ALL' | SupportThread['status'];
type ReplyDraft = { body: string; edit: number };
const emptyReply: ReplyDraft = { body: '', edit: 0 };
const emptyRequest: CreateSupportRequest = { category: 'NAVIGATION', subject: '', body: '' };

function matchesFilter(thread: SupportThread, filter: Filter, userId: string): boolean {
  if (filter === 'ALL') return true;
  if (filter === 'ACTIVE') return thread.status !== 'RESOLVED';
  if (filter === 'UNASSIGNED') return thread.status !== 'RESOLVED' && thread.assignedToUserId == null;
  if (filter === 'ASSIGNED_TO_ME') return thread.status !== 'RESOLVED' && thread.assignedToUserId === userId;
  return thread.status === filter;
}

export default function SupportPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const { currentUser, viewAs } = useAuth();
  if (!currentUser) return <AppShell><LoadingState /></AppShell>;
  const preview = currentUser.viewAs ?? viewAs;
  return (
    <EventSupport
      key={[eventId, currentUser.user.id, preview?.id].join('/')}
      eventId={eventId}
      userId={currentUser.user.id}
      readOnly={Boolean(preview)}
    />
  );
}

function EventSupport({ eventId, userId, readOnly }: { eventId: string; userId: string; readOnly: boolean }) {
  const { locale, timezone, formatTime, formatDate } = usePreferences();
  const loc = resolveSupportLocale(locale);
  const copy = getSupportCopy(loc);
  const assistLang: 'cs' | 'en' = loc === 'cs' ? 'cs' : 'en';

  const [inbox, setInbox] = useState<SupportInbox | null>(null);
  const [loadedQueueKey, setLoadedQueueKey] = useState<string | null>(null);
  const [settledThreadKey, setSettledThreadKey] = useState<string | null>(null);
  const [failedQueueKey, setFailedQueueKey] = useState<string | null>(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const [lastLoadedAt, setLastLoadedAt] = useState<string | null>(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [view, setView] = useState<View>({ kind: 'home' });
  const [page, setPage] = useState(1);
  const selectedId = view.kind === 'thread' ? view.id : undefined;
  const [filter, setFilter] = useState<Filter>('ACTIVE');
  const [category, setCategory] = useState<'ALL' | CreateSupportRequest['category']>('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [newRequest, setNewRequest] = useState(emptyRequest);
  const [drafts, setDrafts] = useState<Record<string, ReplyDraft>>({});
  const [saving, setSaving] = useState(false);
  const [assignees, setAssignees] = useState<SupportAssignee[]>([]);
  const [assigneeState, setAssigneeState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [actionError, setActionError] = useState<{ target: string; message: string } | null>(null);
  const queueSearchField = useRef<HTMLInputElement>(null);
  const replyField = useRef<HTMLTextAreaElement>(null);
  const revisionWriteInFlight = useRef(false);
  const revisionRefresh = useRef<object | null>(null);
  const [checkingRevision, setCheckingRevision] = useState(false);

  const queueKey = JSON.stringify([page, filter, category, searchTerm]);
  const threadKey = JSON.stringify([queueKey, selectedId]);
  const trimmedQueueSearch = searchInput.trim();
  const nextSearchTerm = trimmedQueueSearch.length >= 2 ? trimmedQueueSearch : '';
  const searchPending = searchTerm !== nextSearchTerm;
  const queueCurrent = loadedQueueKey === queueKey && !searchPending;
  const hasQueueRefinements = category !== 'ALL' || searchTerm !== '';
  const loadError = failedQueueKey === queueKey;
  const refresh = () => setRefreshVersion((previous) => previous + 1);

  useEffect(() => {
    if (!searchPending) return;
    const timer = window.setTimeout(() => {
      setPage(1);
      setSearchTerm(nextSearchTerm);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [nextSearchTerm, searchPending]);

  useEffect(() => {
    let active = true;
    let pending = false;
    async function load() {
      if (pending) return;
      pending = true;
      const checking = revisionRefresh.current;
      try {
        const queue = filter === 'ACTIVE' || filter === 'ASSIGNED_TO_ME' || filter === 'UNASSIGNED' ? filter : undefined;
        const response = await apiClient.listSupport(eventId, {
          page,
          threadId: selectedId,
          queue,
          status: filter === 'OPEN' || filter === 'ANSWERED' || filter === 'RESOLVED' ? filter : undefined,
          category: category === 'ALL' ? undefined : category,
          q: searchTerm || undefined,
        });
        if (!active) return;
        setSettledThreadKey(threadKey);
        if (response.ok && response.data) {
          const data = response.data;
          if (data.total !== undefined && data.pageSize && page > 1 && (page - 1) * data.pageSize >= data.total) {
            setPage(Math.max(1, Math.ceil(data.total / data.pageSize)));
          }
          setInbox(data);
          setLoadedQueueKey(queueKey);
          setFailedQueueKey(null);
          setAccessDenied(false);
          setLastLoadedAt(new Date().toISOString());
          const firstWaiting =
            data.canManage && (data.threads.find((thread) => thread.status === 'OPEN') ?? data.threads[0]);
          if (firstWaiting) {
            setView((current) => (current.kind === 'home' ? { kind: 'thread', id: firstWaiting.id } : current));
          }
        } else {
          if ((filter === 'ASSIGNED_TO_ME' || filter === 'UNASSIGNED') && response.status === 403) {
            setInbox(null);
            setView({ kind: 'home' });
            setPage(1);
            setFilter('ACTIVE');
            return;
          }
          setFailedQueueKey(queueKey);
          if ([401, 403, 404].includes(response.status ?? 0)) {
            setAccessDenied(true);
            setInbox(null);
          }
        }
      } catch {
        if (active) {
          setSettledThreadKey(threadKey);
          setFailedQueueKey(queueKey);
        }
      } finally {
        pending = false;
        if (active && checking && checking === revisionRefresh.current) {
          revisionRefresh.current = null;
          setCheckingRevision(false);
        }
      }
    }
    void load();
    const visibleLoad = () => {
      if (!document.hidden) void load();
    };
    const timer = window.setInterval(visibleLoad, 15000);
    document.addEventListener('visibilitychange', visibleLoad);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', visibleLoad);
    };
  }, [eventId, page, filter, category, searchTerm, queueKey, threadKey, selectedId, refreshVersion]);

  useEffect(() => {
    setAssignees([]);
    setAssigneeState('loading');
    if (!inbox?.canManage) return;
    let active = true;
    void apiClient
      .listSupportAssignees(eventId)
      .then((result) => {
        if (!active) return;
        if (result.ok && result.data) {
          setAssignees(result.data);
          setAssigneeState('ready');
        } else {
          setAssigneeState('error');
        }
      })
      .catch(() => {
        if (active) setAssigneeState('error');
      });
    return () => {
      active = false;
    };
  }, [eventId, inbox?.canManage, refreshVersion]);

  const threads = inbox?.threads ?? [];
  const waiting = threads.filter((thread) => thread.status === 'OPEN');
  const waitingSnapshot =
    inbox?.queueRevision ??
    waiting
      .map((thread) => thread.id + ':' + thread.revision)
      .sort()
      .join(',');
  const visible = queueCurrent ? threads.filter((thread) => matchesFilter(thread, filter, userId)) : [];
  const thread = selectedId && inbox?.selectedThread?.id === selectedId ? inbox.selectedThread : undefined;
  const waitingForSelected = Boolean(selectedId && !thread);
  const selectedReadFailed = waitingForSelected && settledThreadKey === threadKey && loadError;
  const reply = thread ? drafts[thread.id] ?? emptyReply : emptyReply;
  const canManage = inbox?.canManage === true;
  const filters: Filter[] = canManage
    ? ['ACTIVE', 'ASSIGNED_TO_ME', 'UNASSIGNED', 'OPEN', 'ANSWERED', 'RESOLVED', 'ALL']
    : ['ACTIVE', 'OPEN', 'ANSWERED', 'RESOLVED', 'ALL'];
  const resolvedCount = !canManage && !loadError ? inbox?.resolvedCount ?? 0 : 0;
  const canWrite = Boolean(inbox) && queueCurrent && !readOnly && !accessDenied && !loadError && !checkingRevision;
  const canRespond = Boolean(thread && canManage && thread.requesterId !== userId);
  const showFaq = view.kind === 'faq' || (view.kind === 'home' && !canManage);

  function navigate(next: View) {
    setView(next);
    setActionError(null);
  }
  function selectFilter(next: Filter) {
    setPage(1);
    setFilter(next);
    if (view.kind !== 'thread' || !thread || matchesFilter(thread, next, userId)) return;
    navigate({ kind: 'home' });
  }
  function clearQueueRefinements() {
    setPage(1);
    setCategory('ALL');
    setSearchInput('');
    setSearchTerm('');
    queueSearchField.current?.focus();
  }
  function changeReply(id: string, body: string) {
    setDrafts((previous) => ({ ...previous, [id]: { body, edit: (previous[id]?.edit ?? 0) + 1 } }));
  }
  async function create(event: FormEvent) {
    event.preventDefault();
    if (!canWrite || saving || newRequest.subject.trim().length < 3 || !newRequest.body.trim()) return;
    setSaving(true);
    setActionError(null);
    try {
      const response = await apiClient.createSupport(eventId, newRequest);
      if (!response.ok || !response.data) throw new Error();
      const id = response.data.id;
      setNewRequest(emptyRequest);
      setView((current) => (current.kind === 'create' ? { kind: 'thread', id } : current));
      setPage(1);
      setFilter('ACTIVE');
      setCategory('ALL');
      setSearchInput('');
      setSearchTerm('');
      refresh();
    } catch {
      setActionError({ target: 'create', message: copy.createError });
    } finally {
      setSaving(false);
    }
  }
  function refreshAfterRevisionWrite() {
    revisionRefresh.current = {};
    setCheckingRevision(true);
    revisionWriteInFlight.current = false;
    setSaving(false);
    refresh();
  }
  async function send(event: FormEvent) {
    event.preventDefault();
    if (!thread || !canWrite || saving || revisionWriteInFlight.current || revisionRefresh.current || !reply.body.trim() || reply.body.length > 4000) return;
    revisionWriteInFlight.current = true;
    const id = thread.id;
    setSaving(true);
    setActionError(null);
    try {
      const response = await apiClient.replySupport(eventId, id, {
        body: reply.body,
        expectedRevision: thread.revision,
      });
      if (response.status === 409) {
        setActionError({ target: id, message: copy.conversationChanged });
        return;
      }
      if (!response.ok) throw new Error();
      setDrafts((previous) =>
        previous[id]?.edit === reply.edit ? { ...previous, [id]: emptyReply } : previous
      );
    } catch {
      setActionError({ target: id, message: copy.replyError });
    } finally {
      refreshAfterRevisionWrite();
    }
  }
  async function resolve() {
    if (!thread || !canWrite || saving || revisionWriteInFlight.current || revisionRefresh.current) return;
    revisionWriteInFlight.current = true;
    setSaving(true);
    setActionError(null);
    try {
      const response = await apiClient.resolveSupport(eventId, thread.id, thread.revision);
      if (response.status === 409) {
        setActionError({ target: thread.id, message: copy.conversationChanged });
        return;
      }
      if (!response.ok) throw new Error();
    } catch {
      setActionError({ target: thread.id, message: copy.resolveError });
    } finally {
      refreshAfterRevisionWrite();
    }
  }
  async function assignThread(assigneeId: string | null) {
    if (!thread || !canManage || !canWrite || saving || revisionWriteInFlight.current || revisionRefresh.current
        || assigneeState !== 'ready' || thread.status === 'RESOLVED') return;
    revisionWriteInFlight.current = true;
    setSaving(true);
    setActionError(null);
    try {
      const result = await apiClient.assignSupport(eventId, thread.id, {
        assignedToUserId: assigneeId,
        expectedRevision: thread.revision,
      });
      if (result.status === 409) {
        setActionError({ target: thread.id, message: copy.assignmentChanged });
      } else if (!result.ok) {
        setActionError({ target: thread.id, message: copy.assignError });
      }
    } catch {
      setActionError({ target: thread.id, message: copy.assignError });
    } finally {
      refreshAfterRevisionWrite();
    }
  }
  const contact = () => navigate({ kind: 'create' });

  return (
    <AppShell
      title={canManage ? copy.titleManage : copy.titleParticipant}
      breadcrumbs={[{ label: copy.breadcrumb }]}
      actions={
        <>
          <button type="button" onClick={refresh}>
            <RefreshCw size={15} aria-hidden="true" />
            {copy.refresh}
          </button>
          {canWrite && view.kind !== 'create' && (
            <button type="button" className="btn-primary" onClick={contact}>
              <Plus size={15} aria-hidden="true" />
              {copy.contactSupport}
            </button>
          )}
        </>
      }
    >
      <div className={'helpdesk ' + styles.workspace}>
        <div className={styles.toolbar}>
          {canManage ? (
            <p className={styles.waitingCount}>
              <Inbox size={17} aria-hidden="true" />
              {copy.waitingReply} <strong>{inbox?.waiting ?? waiting.length}</strong>
            </p>
          ) : (
            lastLoadedAt && (
              <small style={{ color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                {copy.updated} {formatTime(lastLoadedAt)}
              </small>
            )
          )}
          <div className={styles.actions}>
            {canManage && lastLoadedAt && (
              <small style={{ color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                {copy.updated} {formatTime(lastLoadedAt)}
              </small>
            )}
            {!showFaq && (
              <button type="button" className="btn-ghost" onClick={() => navigate({ kind: 'faq' })}>
                <BookOpen size={15} aria-hidden="true" />
                {copy.faqBtn}
              </button>
            )}
            <Link href={'/events/' + eventId + '/service-status'}>
              <Activity size={15} aria-hidden="true" />
              {copy.serviceStatus}
            </Link>
            {canManage && canWrite && (
              <SupportAssist
                key={'handover/' + assistLang + '/' + waitingSnapshot}
                eventId={eventId}
                displayLocale={loc}
                input={{ action: 'HANDOVER', locale: assistLang }}
              />
            )}
          </div>
        </div>
        {readOnly && <p className={styles.note}>{copy.readOnlyPreview}</p>}
        {loadError && !searchPending && !selectedReadFailed && (
          <ErrorState
            message={accessDenied ? copy.accessDenied : copy.refreshFailed}
            onRetry={refresh}
          />
        )}
        <div className={'helpdesk-layout ' + styles.layout}>
          <aside className="helpdesk-inbox" aria-labelledby="support-inbox-heading">
            <div className="helpdesk-inbox-header">
              <h2 id="support-inbox-heading" className={styles.inboxHeading}>
                {canManage ? copy.queueHeading : copy.myRequestsHeading}
              </h2>
            </div>
            {inbox && (
              <>
                <div className="helpdesk-filters" role="group" aria-label={copy.statusFilterAria}>
                  {filters.map((value) => (
                    <button
                      type="button"
                      key={value}
                      aria-pressed={filter === value}
                      onClick={() => selectFilter(value)}
                    >
                      {value === 'ALL' ? copy.allStatuses
                        : value === 'ACTIVE' ? copy.activeRequests
                        : value === 'ASSIGNED_TO_ME' ? copy.assignedToMe
                        : value === 'UNASSIGNED' ? copy.unassignedQueue
                        : copy.statuses[value]}
                      {value === 'RESOLVED' && resolvedCount > 0 && (
                        <span className={styles.resolvedCount}>{resolvedCount}</span>
                      )}
                    </button>
                  ))}
                </div>
                <div className={styles.inboxSearchFilters}>
                  <label>
                    {copy.categoryLabel}
                    <select
                      value={category}
                      onChange={(event) => {
                        setPage(1);
                        setCategory(event.target.value as 'ALL' | CreateSupportRequest['category']);
                      }}
                      aria-label={copy.categoryFilterAria}
                    >
                      <option value="ALL">{copy.allCategories}</option>
                      {(['NAVIGATION', 'TASK', 'TECHNICAL', 'OTHER'] as const).map((value) => (
                        <option key={value} value={value}>
                          {copy.categories[value]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {copy.searchLabel}
                    <input
                      ref={queueSearchField}
                      type="search"
                      value={searchInput}
                      maxLength={80}
                      onChange={(event) => setSearchInput(event.target.value)}
                      placeholder={copy.searchPlaceholder}
                    />
                  </label>
                </div>
                <div className="helpdesk-threads">
                  {visible.map((item) => (
                    <button
                      type="button"
                      key={item.id}
                      aria-current={thread?.id === item.id ? 'true' : undefined}
                      className={'helpdesk-thread' + (thread?.id === item.id ? ' selected' : '')}
                      onClick={() => navigate({ kind: 'thread', id: item.id })}
                    >
                      <strong>{item.subject}</strong>
                      <small>
                        {canManage && item.requesterName + ' · '}
                        {copy.categories[item.category]}
                        {canManage && ' · ' + (item.assignedToName || copy.unassigned)}
                      </small>
                      <span className={styles.threadMeta}>
                        <span className={'support-status ' + item.status.toLowerCase()}>
                          {copy.statuses[item.status]}
                        </span>
                        <time dateTime={item.updatedAt}>
                          {formatTime(item.updatedAt)}
                        </time>
                      </span>
                    </button>
                  ))}
                  {!queueCurrent && (searchPending || !loadError) && <LoadingState />}
                  {queueCurrent && !loadError && !visible.length && (
                    hasQueueRefinements ? (
                      <div className="service-empty">
                        <p>{copy.noFilteredRequests}</p>
                        <button type="button" className="btn btn-secondary" onClick={clearQueueRefinements}>
                          {copy.clearQueueRefinements}
                        </button>
                      </div>
                    ) : (
                      <p className="service-empty">
                        {filter === 'ACTIVE' && resolvedCount > 0 ? copy.noActiveWithResolved : copy.noRequests}
                      </p>
                    )
                  )}
                </div>
                {queueCurrent && Boolean(inbox.pageSize && (inbox.total ?? 0) > inbox.pageSize) && (
                  <nav className={styles.pages} aria-label={copy.pagesAria}>
                    <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                      {copy.prev}
                    </button>
                    <span>
                      {page} / {Math.ceil((inbox.total ?? 0) / (inbox.pageSize ?? 25))}
                    </span>
                    <button
                      disabled={page * (inbox.pageSize ?? 25) >= (inbox.total ?? 0)}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      {copy.next}
                    </button>
                  </nav>
                )}
              </>
            )}
            {!inbox && !loadError && <LoadingState />}
          </aside>

          <section className={'helpdesk-conversation ' + styles.conversation} aria-label={copy.supportAria}>
            {showFaq ? (
              <SupportFaq locale={loc} onContact={canWrite ? contact : undefined} />
            ) : view.kind === 'create' && !readOnly && !accessDenied ? (
              <form className="helpdesk-form" onSubmit={create}>
                <h2>{copy.newRequestTitle}</h2>
                <p className={styles.note}>{copy.privacyNote}</p>
                <label>
                  {copy.categoryLabel}
                  <select
                    disabled={saving}
                    value={newRequest.category}
                    onChange={(e) =>
                      setNewRequest({
                        ...newRequest,
                        category: e.target.value as CreateSupportRequest['category'],
                      })
                    }
                  >
                    {(['NAVIGATION', 'TASK', 'TECHNICAL', 'OTHER'] as const).map((value) => (
                      <option key={value} value={value}>
                        {copy.categories[value]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {copy.subjectLabel}
                  <input
                    autoFocus
                    required
                    minLength={3}
                    maxLength={160}
                    disabled={saving}
                    value={newRequest.subject}
                    onChange={(e) => setNewRequest({ ...newRequest, subject: e.target.value })}
                  />
                </label>
                <label>
                  {copy.howCanWeHelp}
                  <textarea
                    required
                    maxLength={4000}
                    rows={6}
                    disabled={saving}
                    value={newRequest.body}
                    onChange={(e) => setNewRequest({ ...newRequest, body: e.target.value })}
                    placeholder={copy.bodyPlaceholder}
                  />
                </label>
                {actionError?.target === 'create' && (
                  <p className={styles.feedback} role="alert">
                    {actionError.message}
                  </p>
                )}
                <div className={styles.actions}>
                  <button
                    type="submit"
                    className="btn-primary"
                    disabled={
                      !canWrite ||
                      saving ||
                      newRequest.subject.trim().length < 3 ||
                      !newRequest.body.trim()
                    }
                  >
                    <Send size={15} aria-hidden="true" />
                    {copy.sendRequest}
                  </button>
                  <button type="button" onClick={() => navigate({ kind: 'faq' })}>
                    {copy.back}
                  </button>
                </div>
              </form>
            ) : thread ? (
              <>
                <header className="helpdesk-conversation-header">
                  <div>
                    <h2>{thread.subject}</h2>
                    <small>
                      {copy.categories[thread.category]} · {thread.requesterName}
                    </small>
                  </div>
                  <span className={'support-status ' + thread.status.toLowerCase()}>
                    {copy.statuses[thread.status]}
                  </span>
                </header>
                {canManage && (
                  <label className={styles.assignmentControl}>
                    {copy.assignedResponder}
                    <select
                      value={thread.assignedToUserId ?? ''}
                      disabled={
                        !canWrite || saving || thread.status === 'RESOLVED' || assigneeState !== 'ready'
                      }
                      onChange={(event) => void assignThread(event.target.value || null)}
                      aria-label={copy.assignAria}
                    >
                      <option value="">{copy.unassigned}</option>
                      {thread.assignedToUserId &&
                        !assignees.some((member) => member.id === thread.assignedToUserId) && (
                          <option value={thread.assignedToUserId}>
                            {thread.assignedToName || copy.currentAssignment}
                          </option>
                        )}
                      {assignees.map((member) => (
                        <option key={member.id} value={member.id}>
                          {member.displayName} · {member.activeLoad} {copy.activeLoadWord}
                        </option>
                      ))}
                    </select>
                    {assigneeState === 'error' && (
                      <span role="alert" className={styles.feedback}>
                        {copy.respondersUnavailable}
                      </span>
                    )}
                    {!thread.assignedToUserId && <small>{copy.autoRoutedNote}</small>}
                  </label>
                )}
                {canRespond && !thread.assignedToUserId && thread.status !== 'RESOLVED'
                    && assignees.some(member => member.id === userId) && (
                  <button type="button" className="btn btn-primary" disabled={!canWrite || saving || assigneeState !== 'ready'}
                    onClick={() => void assignThread(userId)}>
                    {copy.claimRequest}
                  </button>
                )}
                <div className="helpdesk-messages">
                  {thread.messages.map((message, index) => {
                    const day = formatDate(message.createdAt);
                    const previous = thread.messages[index - 1];
                    const newDay = !previous || formatDate(previous.createdAt) !== day;
                    return (
                      <Fragment key={message.id}>
                        {newDay && <h3 className={styles.messageDay}>{day}</h3>}
                        <article className={'helpdesk-message ' + (message.authorKind === 'EXCON' ? 'excon' : 'participant')}>
                          <div>
                            <strong>
                              {message.authorKind === 'EXCON'
                                ? canManage ? 'EXCON' : copy.supportTeam
                                : thread.requesterName}
                            </strong>
                            <small>
                              <time dateTime={message.createdAt} title={formatTime(message.createdAt)} aria-label={formatTime(message.createdAt)}>
                                {formatOperationalTime(message.createdAt, timezone, locale, {
                                  year: undefined, month: undefined, day: undefined,
                                })}
                              </time>
                            </small>
                          </div>
                          <p>{message.body}</p>
                        </article>
                      </Fragment>
                    );
                  })}
                </div>
                {actionError?.target === thread.id && (
                  <p role="alert" className={styles.feedback}>
                    {actionError.message}
                  </p>
                )}
                {thread.status !== 'RESOLVED' && !readOnly && !accessDenied && (
                  <form className="helpdesk-reply" onSubmit={send}>
                    <label>
                      {canRespond ? copy.replyParticipant : copy.followUp}
                      <textarea
                        ref={replyField}
                        rows={4}
                        required
                        maxLength={4000}
                        value={reply.body}
                        onChange={(e) => changeReply(thread.id, e.target.value)}
                      />
                    </label>
                    {canRespond && canWrite && !saving && (
                      <SupportAssist
                        key={[assistLang, thread.id, thread.revision, reply.edit].join('/')}
                        eventId={eventId}
                        displayLocale={loc}
                        input={{
                          action: 'REPLY',
                          threadId: thread.id,
                          expectedRevision: thread.revision,
                          locale: assistLang,
                        }}
                        hasDraft={Boolean(reply.body)}
                        applyReply={(suggestion) => {
                          changeReply(
                            thread.id,
                            reply.body ? reply.body + '\n\n' + suggestion : suggestion
                          );
                          replyField.current?.focus();
                        }}
                      />
                    )}
                    {reply.body.length > 4000 && (
                      <p role="alert" className={styles.feedback}>
                        {copy.shortenReply}
                      </p>
                    )}
                    <div className={styles.actions}>
                      <button
                        type="submit"
                        className="btn-primary"
                        disabled={!canWrite || saving || !reply.body.trim() || reply.body.length > 4000}
                      >
                        <Send size={15} aria-hidden="true" />
                        {canRespond ? copy.sendReply : copy.sendFollowUp}
                      </button>
                      <button
                        type="button"
                        disabled={!canWrite || saving}
                        onClick={() => void resolve()}
                      >
                        <CheckCircle2 size={15} aria-hidden="true" />
                        {copy.markResolved}
                      </button>
                    </div>
                  </form>
                )}
              </>
            ) : waitingForSelected ? (
              settledThreadKey !== threadKey ? (
                <LoadingState message={copy.loadingConversation} />
              ) : selectedReadFailed ? (
                <ErrorState message={accessDenied ? copy.accessDenied : copy.conversationReadFailed} onRetry={refresh} />
              ) : (
                <p className="helpdesk-empty" role="status">{copy.conversationUnavailable}</p>
              )
            ) : (
              <div className="helpdesk-empty">
                <Inbox size={30} aria-hidden="true" />
                <h2>{copy.selectRequest}</h2>
                <p>{copy.openConversation}</p>
              </div>
            )}
          </section>
        </div>
      </div>
    </AppShell>
  );
}
