'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { AppShell } from '@/components/layout/AppShell';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { apiClient } from '@/lib/api-client';
import type {
  CommunicationFolder,
  CommunicationDirectory,
  CommunicationThreadSummary,
  CommunicationThreadDetail,
  CommunicationRecipientRef,
  OutboundEmailDispatchRecord,
} from '@cyris/contracts';
import { getCommunicationsCopy } from './communications-copy';
import styles from './communications.module.css';

export default function CommunicationsPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const { viewAs } = useAuth();
  const { locale } = usePreferences();
  const copy = useMemo(() => getCommunicationsCopy(locale), [locale]);
  const readOnlyPreview = Boolean(viewAs);

  const [activeView, setActiveView] = useState<CommunicationFolder | 'OUTBOUND_EMAIL'>('INBOX');
  const [directory, setDirectory] = useState<CommunicationDirectory | null>(null);
  const [threads, setThreads] = useState<CommunicationThreadSummary[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [threadDetail, setThreadDetail] = useState<CommunicationThreadDetail | null>(null);
  const [composing, setComposing] = useState(false);

  // Compose state
  const [composeRecipients, setComposeRecipients] = useState<CommunicationRecipientRef[]>([]);
  const [composeLinks, setComposeLinks] = useState<string[]>([]);
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Reply state
  const [replyBody, setReplyBody] = useState('');
  const [replyLinks, setReplyLinks] = useState<string[]>([]);

  // Authorized Outbound Email state
  const [dispatches, setDispatches] = useState<OutboundEmailDispatchRecord[]>([]);
  const [outboundTarget, setOutboundTarget] = useState('');
  const [outboundSubject, setOutboundSubject] = useState('');
  const [outboundNotice, setOutboundNotice] = useState('');
  const [outboundConfirmed, setOutboundConfirmed] = useState(false);

  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const loadDirectory = useCallback(async () => {
    const res = await apiClient.getCommunicationDirectory(eventId);
    if (aliveRef.current && res.ok && res.data) setDirectory(res.data);
  }, [eventId]);

  const loadFolder = useCallback(
    async (folder: CommunicationFolder, q: string) => {
      const res = await apiClient.listCommunicationThreads(eventId, folder, q);
      if (!aliveRef.current) return;
      if (res.ok && res.data) {
        setThreads(res.data.items);
        setUnreadCount(res.data.unreadCount);
      }
    },
    [eventId],
  );

  const loadOutbound = useCallback(async () => {
    const res = await apiClient.listOutboundEmailDispatches(eventId);
    if (aliveRef.current && res.ok && res.data) setDispatches(res.data);
  }, [eventId]);

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  useEffect(() => {
    if (activeView === 'OUTBOUND_EMAIL') {
      void loadOutbound();
    } else {
      void loadFolder(activeView, searchQuery);
    }
  }, [activeView, searchQuery, loadFolder, loadOutbound]);

  const openThread = async (threadId: string) => {
    setComposing(false);
    setSelectedThreadId(threadId);
    setErrorMsg('');
    const res = await apiClient.getCommunicationThread(eventId, threadId);
    if (!aliveRef.current) return;
    if (res.ok && res.data) {
      setThreadDetail(res.data);
      if (activeView !== 'OUTBOUND_EMAIL') {
        void loadFolder(activeView, searchQuery);
      }
    } else {
      setErrorMsg(res.error || copy.genericError);
    }
  };

  const addRecipient = (composite: string) => {
    if (!composite) return;
    const [type, id] = composite.split(':');
    if ((type !== 'USER' && type !== 'UNIT') || !id) return;
    setComposeRecipients((prev) =>
      prev.some((r) => r.type === type && r.id === id) ? prev : [...prev, { type, id }],
    );
  };

  const recipientLabel = (ref: CommunicationRecipientRef): string => {
    if (ref.type === 'USER') {
      return directory?.users.find((u) => u.id === ref.id)?.displayName ?? ref.id.slice(0, 8);
    }
    return directory?.units.find((u) => u.id === ref.id)?.name ?? ref.id.slice(0, 8);
  };

  const resourceLabel = (id: string): string =>
    directory?.attachableResources.find((r) => r.id === id)?.label ?? id.slice(0, 8);

  const submitCompose = async (saveAsDraft: boolean) => {
    if (readOnlyPreview || busy || composeRecipients.length === 0 || composeSubject.trim().length < 2 || !composeBody.trim()) {
      return;
    }
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    const res = await apiClient.createInternalMessage(eventId, {
      subject: composeSubject.trim(),
      body: composeBody.trim(),
      recipients: composeRecipients,
      linkedResourceIds: composeLinks,
      saveAsDraft,
    });
    if (!aliveRef.current) return;
    setBusy(false);
    if (res.ok && res.data) {
      setComposeRecipients([]);
      setComposeLinks([]);
      setComposeSubject('');
      setComposeBody('');
      setComposing(false);
      setThreadDetail(res.data);
      setSelectedThreadId(res.data.threadId);
      setStatusMsg(saveAsDraft ? copy.draftSavedStatus : copy.messageSentStatus);
      const nextFolder: CommunicationFolder = saveAsDraft ? 'DRAFTS' : 'SENT';
      setActiveView(nextFolder);
      void loadFolder(nextFolder, searchQuery);
    } else {
      setErrorMsg(res.error || copy.genericError);
    }
  };

  const handleSendDraft = async (messageId: string) => {
    if (readOnlyPreview || busy) return;
    setBusy(true);
    setErrorMsg('');
    const res = await apiClient.sendInternalDraft(eventId, messageId);
    if (!aliveRef.current) return;
    setBusy(false);
    if (res.ok && res.data) {
      setThreadDetail(res.data);
      setStatusMsg(copy.messageSentStatus);
      setActiveView('SENT');
      void loadFolder('SENT', searchQuery);
    } else {
      setErrorMsg(res.error || copy.genericError);
    }
  };

  const handleDeleteDraft = async (messageId: string) => {
    if (readOnlyPreview || busy) return;
    setBusy(true);
    const res = await apiClient.deleteInternalDraft(eventId, messageId);
    if (!aliveRef.current) return;
    setBusy(false);
    if (res.ok) {
      setThreadDetail(null);
      setSelectedThreadId(null);
      void loadFolder('DRAFTS', searchQuery);
    }
  };

  const handleReply = async () => {
    if (readOnlyPreview || busy || !threadDetail || !replyBody.trim()) return;
    setBusy(true);
    setErrorMsg('');
    const res = await apiClient.replyInternalThread(eventId, threadDetail.threadId, {
      body: replyBody.trim(),
      linkedResourceIds: replyLinks,
    });
    if (!aliveRef.current) return;
    setBusy(false);
    if (res.ok && res.data) {
      setThreadDetail(res.data);
      setReplyBody('');
      setReplyLinks([]);
      setStatusMsg(copy.messageSentStatus);
      if (activeView !== 'OUTBOUND_EMAIL') void loadFolder(activeView, searchQuery);
    } else {
      setErrorMsg(res.error || copy.genericError);
    }
  };

  const handleToggleArchive = async () => {
    if (readOnlyPreview || busy || !threadDetail) return;
    setBusy(true);
    const nextArchived = !threadDetail.archived;
    const res = await apiClient.archiveInternalThread(eventId, threadDetail.threadId, nextArchived);
    if (!aliveRef.current) return;
    setBusy(false);
    if (res.ok) {
      setThreadDetail((prev) => (prev ? { ...prev, archived: nextArchived } : null));
      if (activeView !== 'OUTBOUND_EMAIL') void loadFolder(activeView, searchQuery);
    }
  };

  const handleSendOutbound = async () => {
    if (readOnlyPreview || busy || !outboundTarget || !outboundConfirmed) return;
    const [recipientType, recipientId] = outboundTarget.split(':');
    if ((recipientType !== 'USER' && recipientType !== 'UNIT') || !recipientId) return;
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    const res = await apiClient.sendOutboundEmailDispatch(eventId, {
      recipientType,
      recipientId,
      subjectSummary: outboundSubject.trim(),
      noticeText: outboundNotice.trim(),
      confirmNoConfidentialData: true,
    });
    if (!aliveRef.current) return;
    setBusy(false);
    if (res.ok && res.data) {
      setDispatches((prev) => [res.data!, ...prev]);
      setOutboundSubject('');
      setOutboundNotice('');
      setOutboundConfirmed(false);
      setStatusMsg(copy.outboundDispatchedStatus);
    } else {
      setErrorMsg(res.error || copy.genericError);
    }
  };

  const handleRetryOutbound = async (dispatchId: string) => {
    if (readOnlyPreview || busy) return;
    setBusy(true);
    setErrorMsg('');
    const res = await apiClient.retryOutboundEmailDispatch(eventId, dispatchId);
    if (!aliveRef.current) return;
    setBusy(false);
    if (res.ok && res.data) {
      setDispatches((prev) => prev.map((d) => (d.id === dispatchId ? res.data! : d)));
    } else {
      setErrorMsg(res.error || copy.genericError);
    }
  };

  return (
    <AppShell title={copy.title}>
      <div className={styles.workspace}>
        <div className={styles.toolbar}>
          <div className={styles.folderTabs} role="tablist">
            {(
              [
                ['INBOX', `${copy.folderInbox}${unreadCount > 0 ? ` (${unreadCount})` : ''}`],
                ['SENT', copy.folderSent],
                ['DRAFTS', copy.folderDrafts],
                ['ARCHIVED', copy.folderArchived],
              ] as const
            ).map(([folder, label]) => (
              <button
                key={folder}
                type="button"
                role="tab"
                aria-selected={activeView === folder}
                className={`${styles.folderBtn} ${activeView === folder ? styles.folderBtnActive : ''}`}
                onClick={() => {
                  setActiveView(folder);
                  setComposing(false);
                }}
              >
                {label}
              </button>
            ))}
            {directory?.canSendOutboundEmail && (
              <button
                type="button"
                role="tab"
                aria-selected={activeView === 'OUTBOUND_EMAIL'}
                className={`${styles.folderBtn} ${activeView === 'OUTBOUND_EMAIL' ? styles.folderBtnActive : ''}`}
                onClick={() => {
                  setActiveView('OUTBOUND_EMAIL');
                  setComposing(false);
                }}
              >
                {copy.tabOutboundEmail}
              </button>
            )}
          </div>
          {!readOnlyPreview && activeView !== 'OUTBOUND_EMAIL' && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setComposing(true);
                setSelectedThreadId(null);
                setThreadDetail(null);
              }}
            >
              {copy.composeButton}
            </button>
          )}
        </div>

        {statusMsg && <p role="status" className={styles.infoBox}>{statusMsg}</p>}
        {errorMsg && <p role="alert" className={styles.alertBox}>{errorMsg}</p>}

        {activeView === 'OUTBOUND_EMAIL' && directory?.canSendOutboundEmail ? (
          <div className={styles.outboundGrid}>
            <section className={styles.pane} aria-label={copy.outboundTitle}>
              <h2 className={styles.subject}>{copy.outboundTitle}</h2>
              <p className={styles.infoBox}>{copy.outboundPolicyNotice}</p>
              {!directory.smtpAvailable && (
                <p className={styles.alertBox}>{copy.outboundSmtpDisabled}</p>
              )}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSendOutbound();
                }}
                style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}
              >
                <label className={styles.field}>
                  {copy.outboundRecipientLabel}
                  <select
                    required
                    value={outboundTarget}
                    disabled={busy || readOnlyPreview}
                    onChange={(e) => setOutboundTarget(e.target.value)}
                  >
                    <option value="">{copy.addRecipientPlaceholder}</option>
                    <optgroup label={copy.unitsGroup}>
                      {directory.units.map((u) => (
                        <option key={u.id} value={`UNIT:${u.id}`}>
                          {u.name} ({u.memberCount})
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label={copy.usersGroup}>
                      {directory.users.map((u) => (
                        <option key={u.id} value={`USER:${u.id}`}>
                          {u.displayName}
                          {u.unitNames.length ? ` · ${u.unitNames.join(', ')}` : ''}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </label>
                <label className={styles.field}>
                  {copy.outboundSubjectLabel}
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={160}
                    value={outboundSubject}
                    disabled={busy || readOnlyPreview}
                    onChange={(e) => setOutboundSubject(e.target.value)}
                  />
                </label>
                <label className={styles.field}>
                  {copy.outboundNoticeLabel}
                  <textarea
                    rows={4}
                    required
                    minLength={10}
                    maxLength={2000}
                    value={outboundNotice}
                    disabled={busy || readOnlyPreview}
                    onChange={(e) => setOutboundNotice(e.target.value)}
                  />
                </label>
                <label className={styles.checkRow}>
                  <input
                    type="checkbox"
                    required
                    checked={outboundConfirmed}
                    disabled={busy || readOnlyPreview}
                    onChange={(e) => setOutboundConfirmed(e.target.checked)}
                  />
                  <span>{copy.outboundConfirmNoConfidential}</span>
                </label>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={
                    busy ||
                    readOnlyPreview ||
                    !outboundTarget ||
                    !outboundConfirmed ||
                    outboundSubject.trim().length < 3 ||
                    outboundNotice.trim().length < 10
                  }
                >
                  {copy.outboundSendButton}
                </button>
              </form>
            </section>

            <section className={styles.pane} aria-label={copy.outboundHistoryTitle}>
              <h2 className={styles.subject}>{copy.outboundHistoryTitle}</h2>
              {dispatches.length === 0 ? (
                <p className={styles.infoBox}>{copy.outboundEmpty}</p>
              ) : (
                dispatches.map((d) => (
                  <article key={d.id} className={styles.messageCard}>
                    <div className={styles.rowBetween}>
                      <strong className={styles.subject}>{d.subjectSummary}</strong>
                      <span
                        className={
                          d.status === 'ACCEPTED'
                            ? styles.badgeOk
                            : d.status === 'FAILED'
                              ? styles.badgeErr
                              : styles.badgeWarn
                        }
                      >
                        {d.status === 'ACCEPTED'
                          ? copy.statusAccepted
                          : d.status === 'FAILED'
                            ? copy.statusFailed
                            : d.status === 'UNKNOWN'
                              ? copy.statusUnknown
                              : copy.statusQueued}
                      </span>
                    </div>
                    <div className={styles.meta}>
                      {copy.toPrefix}: {d.recipientLabel} · {copy.fromPrefix}: {d.senderName} ·{' '}
                      {copy.attemptsLabel(d.attemptCount)}
                    </div>
                    <p className={styles.messageBody}>{d.noticeText}</p>
                    {d.status === 'UNKNOWN' && (
                      <p className={styles.meta}>{copy.outboundUnknownNotice}</p>
                    )}
                    {d.canRetry && !readOnlyPreview && (
                      <div className={styles.actionRow}>
                        <button
                          type="button"
                          className={styles.smallBtn}
                          disabled={busy}
                          onClick={() => void handleRetryOutbound(d.id)}
                        >
                          {copy.outboundRetryButton}
                        </button>
                      </div>
                    )}
                  </article>
                ))
              )}
            </section>
          </div>
        ) : (
          <div className={styles.splitGrid}>
            {/* Thread list */}
            <section className={styles.pane} aria-label={copy.title}>
              <label className={styles.field}>
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={copy.searchPlaceholder}
                  aria-label={copy.searchPlaceholder}
                />
              </label>
              <div className={styles.threadList}>
                {threads.length === 0 ? (
                  <p className={styles.infoBox}>{copy.emptyFolder}</p>
                ) : (
                  threads.map((t) => (
                    <button
                      key={t.threadId}
                      type="button"
                      className={`${styles.threadItem} ${selectedThreadId === t.threadId ? styles.threadItemActive : ''}`}
                      onClick={() => void openThread(t.threadId)}
                    >
                      <div className={styles.rowBetween}>
                        <span className={styles.subject}>{t.subject}</span>
                        {t.status === 'DRAFT' ? (
                          <span className={styles.badgeWarn}>{copy.draftBadge}</span>
                        ) : t.unread ? (
                          <span className={styles.badgeOk}>{copy.unreadBadge}</span>
                        ) : null}
                      </div>
                      <div className={styles.meta}>
                        {t.senderName} → {t.recipientSummary.join(', ')}
                      </div>
                      <div className={styles.preview}>{t.preview}</div>
                    </button>
                  ))
                )}
              </div>
            </section>

            {/* Right Pane: Compose or Thread Detail */}
            <section className={styles.pane}>
              {composing ? (
                <>
                  <h2 className={styles.subject}>{copy.composeTitle}</h2>
                  <label className={styles.field}>
                    {copy.recipientsLabel}
                    <select
                      value=""
                      onChange={(e) => {
                        addRecipient(e.target.value);
                        e.target.value = '';
                      }}
                    >
                      <option value="">{copy.addRecipientPlaceholder}</option>
                      {directory && directory.units.length > 0 && (
                        <optgroup label={copy.unitsGroup}>
                          {directory.units.map((u) => (
                            <option key={u.id} value={`UNIT:${u.id}`}>
                              {u.name} ({u.memberCount})
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {directory && directory.users.length > 0 && (
                        <optgroup label={copy.usersGroup}>
                          {directory.users.map((u) => (
                            <option key={u.id} value={`USER:${u.id}`}>
                              {u.displayName}
                              {u.unitNames.length ? ` · ${u.unitNames.join(', ')}` : ''}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  </label>
                  {composeRecipients.length > 0 && (
                    <div className={styles.chipRow}>
                      {composeRecipients.map((r) => (
                        <span key={`${r.type}:${r.id}`} className={styles.chip}>
                          <span>{recipientLabel(r)}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setComposeRecipients((prev) =>
                                prev.filter((x) => !(x.type === r.type && x.id === r.id)),
                              )
                            }
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  <label className={styles.field}>
                    {copy.subjectLabel}
                    <input
                      type="text"
                      maxLength={200}
                      value={composeSubject}
                      onChange={(e) => setComposeSubject(e.target.value)}
                      placeholder={copy.subjectPlaceholder}
                    />
                  </label>
                  <label className={styles.field}>
                    {copy.bodyLabel}
                    <textarea
                      rows={6}
                      maxLength={12000}
                      value={composeBody}
                      onChange={(e) => setComposeBody(e.target.value)}
                      placeholder={copy.bodyPlaceholder}
                    />
                  </label>
                  {directory && directory.attachableResources.length > 0 && (
                    <label className={styles.field}>
                      {copy.linkedRecordsLabel}
                      <select
                        value=""
                        onChange={(e) => {
                          const id = e.target.value;
                          if (id) setComposeLinks((prev) => (prev.includes(id) ? prev : [...prev, id]));
                          e.target.value = '';
                        }}
                      >
                        <option value="">{copy.addLinkPlaceholder}</option>
                        {directory.attachableResources.map((r) => (
                          <option key={r.id} value={r.id}>
                            [{r.resourceType}] {r.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {composeLinks.length > 0 && (
                    <div className={styles.chipRow}>
                      {composeLinks.map((id) => (
                        <span key={id} className={styles.chip}>
                          <span>{resourceLabel(id)}</span>
                          <button
                            type="button"
                            onClick={() => setComposeLinks((prev) => prev.filter((x) => x !== id))}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  <div className={styles.actionRow}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busy || composeRecipients.length === 0 || composeSubject.trim().length < 2 || !composeBody.trim()}
                      onClick={() => void submitCompose(false)}
                    >
                      {copy.sendButton}
                    </button>
                    <button
                      type="button"
                      className={styles.smallBtn}
                      disabled={busy || composeRecipients.length === 0 || composeSubject.trim().length < 2 || !composeBody.trim()}
                      onClick={() => void submitCompose(true)}
                    >
                      {copy.saveDraftButton}
                    </button>
                    <button
                      type="button"
                      className={styles.smallBtn}
                      onClick={() => setComposing(false)}
                    >
                      {copy.cancelButton}
                    </button>
                  </div>
                </>
              ) : !threadDetail ? (
                <p className={styles.infoBox}>{copy.selectThreadPrompt}</p>
              ) : (
                <>
                  <div className={styles.rowBetween}>
                    <h2 className={styles.subject}>{threadDetail.subject}</h2>
                    {!readOnlyPreview && (
                      <button
                        type="button"
                        className={styles.smallBtn}
                        disabled={busy}
                        onClick={() => void handleToggleArchive()}
                      >
                        {threadDetail.archived ? copy.unarchiveButton : copy.archiveButton}
                      </button>
                    )}
                  </div>
                  {threadDetail.messages.map((m) => (
                    <article key={m.id} className={styles.messageCard}>
                      <div className={styles.rowBetween}>
                        <span className={styles.meta}>
                          <strong>{m.senderName}</strong> →{' '}
                          {m.recipients.map((r) => r.label).join(', ')}
                        </span>
                        <span className={styles.meta}>
                          {m.status === 'DRAFT' ? copy.draftBadge : new Date(m.sentAt ?? m.createdAt).toLocaleString(locale)}
                        </span>
                      </div>
                      <p className={styles.messageBody}>{m.body}</p>
                      {m.links.length > 0 && (
                        <div className={styles.chipRow}>
                          {m.links.map((lnk) =>
                            lnk.accessible && lnk.href ? (
                              <Link key={lnk.resourceId} href={lnk.href} className={styles.chip}>
                                {lnk.label} ↗
                              </Link>
                            ) : (
                              <span key={lnk.resourceId} className={styles.restrictedChip}>
                                {copy.restrictedRecordLabel}
                              </span>
                            ),
                          )}
                        </div>
                      )}
                      {m.status === 'DRAFT' && !readOnlyPreview && (
                        <div className={styles.actionRow}>
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={busy}
                            onClick={() => void handleSendDraft(m.id)}
                          >
                            {copy.sendDraftButton}
                          </button>
                          <button
                            type="button"
                            className={styles.smallBtn}
                            disabled={busy}
                            onClick={() => void handleDeleteDraft(m.id)}
                          >
                            {copy.deleteDraftButton}
                          </button>
                        </div>
                      )}
                    </article>
                  ))}

                  {!readOnlyPreview && threadDetail.messages.some((m) => m.status === 'SENT') && (
                    <div className={styles.messageCard}>
                      <label className={styles.field}>
                        {copy.replyLabel}
                        <textarea
                          rows={3}
                          maxLength={12000}
                          value={replyBody}
                          onChange={(e) => setReplyBody(e.target.value)}
                          placeholder={copy.replyPlaceholder}
                        />
                      </label>
                      {directory && directory.attachableResources.length > 0 && (
                        <label className={styles.field}>
                          <select
                            value=""
                            onChange={(e) => {
                              const id = e.target.value;
                              if (id) setReplyLinks((prev) => (prev.includes(id) ? prev : [...prev, id]));
                              e.target.value = '';
                            }}
                          >
                            <option value="">{copy.addLinkPlaceholder}</option>
                            {directory.attachableResources.map((r) => (
                              <option key={r.id} value={r.id}>
                                [{r.resourceType}] {r.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      {replyLinks.length > 0 && (
                        <div className={styles.chipRow}>
                          {replyLinks.map((id) => (
                            <span key={id} className={styles.chip}>
                              <span>{resourceLabel(id)}</span>
                              <button
                                type="button"
                                onClick={() => setReplyLinks((prev) => prev.filter((x) => x !== id))}
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                      <div>
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={busy || !replyBody.trim()}
                          onClick={() => void handleReply()}
                        >
                          {copy.replySendButton}
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </section>
          </div>
        )}
      </div>
    </AppShell>
  );
}
