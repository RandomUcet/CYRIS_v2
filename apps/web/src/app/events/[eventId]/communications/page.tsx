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
  CommunicationFolderCounts,
  CommunicationDirectory,
  CommunicationThreadSummary,
  CommunicationThreadDetail,
  CommunicationRecipientRef,
  OutboundEmailDispatchRecord,
  OutboundReconciliationResolution,
} from '@cyris/contracts';
import { getCommunicationsCopy } from './communications-copy';
import { CommunicationAttachmentPicker } from './attachment-picker';
import styles from './communications.module.css';

export default function CommunicationsPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const { currentUser, viewAs } = useAuth();
  const scope = JSON.stringify([
    eventId,
    currentUser?.user.id,
    viewAs?.id,
    currentUser?.memberships.find((membership) => membership.eventId === eventId),
    currentUser?.platformPermissions,
  ]);
  return <CommunicationsWorkspace key={scope} eventId={eventId} />;
}

function CommunicationsWorkspace({ eventId }: { eventId: string }) {
  const { viewAs } = useAuth();
  const { locale } = usePreferences();
  const tr = (c: string, e: string, d: string, p: string) =>
    locale === 'cs' ? c : locale === 'de' ? d : locale === 'pl' ? p : e;
  const copy = useMemo(() => getCommunicationsCopy(locale), [locale]);
  const readOnlyPreview = Boolean(viewAs);

  const [activeView, setActiveView] = useState<CommunicationFolder | 'OUTBOUND_EMAIL'>('INBOX');
  const activeViewRef = useRef(activeView);
  activeViewRef.current = activeView;
  const [directory, setDirectory] = useState<CommunicationDirectory | null>(null);
  const [directoryState, setDirectoryState] = useState<'pending' | 'ready' | 'failed' | 'unavailable'>('pending');
  const directoryRequest = useRef(0);
  const [threads, setThreads] = useState<CommunicationThreadSummary[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const unreadOnlyRef = useRef(unreadOnly);
  unreadOnlyRef.current = unreadOnly;
  const effectiveUnreadOnly = activeView === 'INBOX' && unreadOnly;
  const [folderCounts, setFolderCounts] = useState<CommunicationFolderCounts>({
    inbox: 0,
    unread: 0,
    sent: 0,
    drafts: 0,
    archived: 0,
  });
  const [page, setPage] = useState(1);
  const [totalThreads, setTotalThreads] = useState(0);
  const [hasMoreThreads, setHasMoreThreads] = useState(false);
  const PAGE_SIZE = 20;
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const lastThreadIdRef = useRef<string | null>(null);
  const threadBtnRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [threadDetail, setThreadDetail] = useState<CommunicationThreadDetail | null>(null);
  const [threadLoad, setThreadLoad] = useState<{ id: string; state: 'loading' | 'retrying' | 'retry' | 'unavailable' } | null>(null);
  const focusAfterRetry = useRef<string | null>(null);
  const retryBtnRef = useRef<HTMLButtonElement | null>(null);
  const selectedLoad = threadLoad?.id === selectedThreadId ? threadLoad.state : null;
  const [composing, setComposing] = useState(false);
  const mobileDetailOpen = Boolean(composing || selectedThreadId);

  // Inline draft editing state
  const [draftEdits, setDraftEdits] = useState<Record<string, { subject: string; body: string }>>({});
  const changeDraftEdit = (key: string, value: { subject?: string; body?: string }) => {
    setDraftEdits((edits) => ({ ...edits, [key]: { ...(edits[key] ?? { subject: '', body: '' }), ...value } }));
  };
  const clearDraftEdit = (key: string) => {
    setDraftEdits((edits) => {
      const next = { ...edits };
      delete next[key];
      return next;
    });
  };

  // Compose state
  const [composeRecipients, setComposeRecipients] = useState<CommunicationRecipientRef[]>([]);
  const [composeLinks, setComposeLinks] = useState<string[]>([]);
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Reply state
  const composeLinkPicker = useRef<HTMLSelectElement>(null);
  const replyLinkPicker = useRef<HTMLSelectElement>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, { body: string; links: string[] }>>({});
  const replyKey = JSON.stringify([eventId, selectedThreadId]);
  const { body: replyBody, links: replyLinks } = replyDrafts[replyKey] ?? { body: '', links: [] };
  const updateReply = (update: (draft: { body: string; links: string[] }) => { body: string; links: string[] }) =>
    setReplyDrafts((drafts) => ({ ...drafts, [replyKey]: update(drafts[replyKey] ?? { body: '', links: [] }) }));

  // Authorized Outbound Email state
  const [dispatches, setDispatches] = useState<OutboundEmailDispatchRecord[]>([]);
  const [outboundState, setOutboundState] = useState<'pending' | 'ready' | 'failed' | 'unavailable'>('pending');
  const outboundRequest = useRef(0);
  const [outboundTarget, setOutboundTarget] = useState('');
  const [outboundSubject, setOutboundSubject] = useState('');
  const [outboundNotice, setOutboundNotice] = useState('');
  const [outboundConfirmed, setOutboundConfirmed] = useState(false);
  const [outboundIdempotencyKey, setOutboundIdempotencyKey] = useState(() =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `outbound-${crypto.randomUUID()}`
      : `outbound-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );
  const [reconcilingId, setReconcilingId] = useState<string | null>(null);
  const [reconcileResolution, setReconcileResolution] =
    useState<OutboundReconciliationResolution>('CONFIRMED_NOT_DELIVERED');
  const [reconcileNote, setReconcileNote] = useState('');
  const [recoveringId, setRecoveringId] = useState<string | null>(null);
  const [recoverOwnerInput, setRecoverOwnerInput] = useState('');
  const [recoverConfirmed, setRecoverConfirmed] = useState(false);
  const [recoverNote, setRecoverNote] = useState('');

  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const loadDirectory = useCallback(async () => {
    const request = ++directoryRequest.current;
    setDirectoryState('pending');
    try {
      const res = await apiClient.getCommunicationDirectory(eventId);
      if (!aliveRef.current || request !== directoryRequest.current) return;
      if (res.ok && res.data) {
        setDirectory(res.data);
        setDirectoryState('ready');
      } else {
        const unavailable = res.status === 401 || res.status === 403 || res.status === 404;
        setDirectoryState(unavailable ? 'unavailable' : 'failed');
        if (unavailable) setDirectory(null);
      }
    } catch {
      if (aliveRef.current && request === directoryRequest.current) {
        setDirectoryState('failed');
      }
    }
  }, [eventId]);

  const freshIdempotencyKey = () =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `outbound-${crypto.randomUUID()}`
      : `outbound-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  const folderRequest = useRef(0);
  const folderKey = JSON.stringify([eventId, activeView, searchQuery, page, effectiveUnreadOnly]);
  const currentFolder = useRef(folderKey);
  currentFolder.current = folderKey;
  const [folderLoad, setFolderLoad] = useState<{ key: string; state: 'pending' | 'ready' | 'failed' | 'unavailable' } | null>(null);
  const folderState = folderLoad?.key === folderKey ? folderLoad.state : 'pending';
  const loadFolder = useCallback(
    async (folder: CommunicationFolder, q: string, targetPage: number, onlyUnread = false) => {
      const effectiveOnlyUnread = folder === 'INBOX' && onlyUnread;
      const key = JSON.stringify([eventId, folder, q, targetPage, effectiveOnlyUnread]);
      if (key !== currentFolder.current) return;
      const request = ++folderRequest.current;
      setFolderLoad(current => current?.key === key && current.state === 'ready' ? current : { key, state: 'pending' });
      const isCurrent = () => aliveRef.current && request === folderRequest.current && key === currentFolder.current;
      const fail = (status?: number) => {
        if (!isCurrent()) return;
        const unavailable = status === 401 || status === 403 || status === 404;
        setFolderLoad({ key, state: unavailable ? 'unavailable' : 'failed' });
        setThreads([]);
        setTotalThreads(0);
        setHasMoreThreads(false);
        if (unavailable) {
          setUnreadCount(0);
          setFolderCounts({ inbox: 0, unread: 0, sent: 0, drafts: 0, archived: 0 });
        }
      };
      try {
        const res = await apiClient.listCommunicationThreads(eventId, folder, q, targetPage, PAGE_SIZE, effectiveOnlyUnread);
        if (!isCurrent()) return;
        if (res.ok && res.data?.page === targetPage && Array.isArray(res.data.items)
            && Number.isSafeInteger(res.data.total) && res.data.total >= 0) {
          const lastPage = Math.max(1, Math.ceil(res.data.total / PAGE_SIZE));
          if (targetPage > lastPage) {
            // Another user or tab can archive results while this page is open.
            // Fetch the last available page without changing the folder or query.
            setFolderLoad({ key, state: 'pending' });
            setPage(lastPage);
            return;
          }
          setThreads(res.data.items);
          setUnreadCount(res.data.unreadCount);
          setFolderCounts(res.data.folderCounts);
          setTotalThreads(res.data.total);
          setHasMoreThreads(res.data.hasMore);
          setFolderLoad({ key, state: 'ready' });
        } else {
          fail(res.status);
        }
      } catch {
        fail();
      }
    },
    [eventId],
  );

  const loadOutbound = useCallback(async () => {
    const request = ++outboundRequest.current;
    setOutboundState('pending');
    try {
      const res = await apiClient.listOutboundEmailDispatches(eventId);
      if (!aliveRef.current || request !== outboundRequest.current) return;
      if (res.ok && res.data) {
        setDispatches(res.data);
        setOutboundState('ready');
      } else {
        const unavailable = res.status === 401 || res.status === 403 || res.status === 404;
        setOutboundState(unavailable ? 'unavailable' : 'failed');
        if (unavailable) setDispatches([]);
      }
    } catch {
      if (aliveRef.current && request === outboundRequest.current) {
        setOutboundState('failed');
      }
    }
  }, [eventId]);

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  useEffect(() => {
    if (activeView === 'OUTBOUND_EMAIL') {
      void loadOutbound();
    } else {
      void loadFolder(activeView, searchQuery, page, effectiveUnreadOnly);
    }
  }, [activeView, searchQuery, page, effectiveUnreadOnly, loadFolder, loadOutbound]);

  const threadRequest = useRef(0);
  const threadEvent = useRef(eventId);
  threadEvent.current = eventId;

  const switchView = (nextView: CommunicationFolder | 'OUTBOUND_EMAIL') => {
    threadRequest.current++;
    focusAfterRetry.current = null;
    setThreadLoad(null);
    setSelectedThreadId(null);
    setThreadDetail(null);
    setComposing(false);
    setErrorMsg('');
    setStatusMsg('');
    setUnreadOnly(false);
    setActiveView(nextView);
    setPage(1);
  };

  const closeDetailToList = () => {
    threadRequest.current++;
    focusAfterRetry.current = null;
    setThreadLoad(null);
    setComposing(false);
    setSelectedThreadId(null);
    setThreadDetail(null);
    setErrorMsg('');
    const restoreId = lastThreadIdRef.current;
    if (restoreId) {
      window.setTimeout(() => {
        threadBtnRefs.current.get(restoreId)?.focus();
      }, 0);
    }
  };

  const openThread = async (threadId: string, retry = false) => {
    if (busy) return;
    const request = ++threadRequest.current;
    const requestView = activeViewRef.current;
    lastThreadIdRef.current = threadId;
    setComposing(false);
    setSelectedThreadId(threadId);
    setThreadDetail(null);
    setThreadLoad({ id: threadId, state: retry ? 'retrying' : 'loading' });
    focusAfterRetry.current = retry ? threadId : null;
    setErrorMsg('');
    try {
      const res = await apiClient.getCommunicationThread(eventId, threadId);
      if (
        !aliveRef.current ||
        request !== threadRequest.current ||
        threadEvent.current !== eventId ||
        activeViewRef.current !== requestView
      ) {
        return;
      }
      if (res.ok && res.data?.threadId === threadId) {
        setThreadLoad(null);
        setThreadDetail(res.data);
        if (requestView !== 'OUTBOUND_EMAIL') {
          void loadFolder(requestView, searchQuery, page, requestView === 'INBOX' && unreadOnlyRef.current);
        }
      } else {
        focusAfterRetry.current = null;
        const transient = !res.ok && (res.status == null || res.status === 408 || res.status === 429 || res.status >= 500);
        setThreadLoad({ id: threadId, state: transient ? 'retry' : 'unavailable' });
        if (transient) {
          window.setTimeout(() => retryBtnRef.current?.focus(), 0);
        }
      }
    } catch {
      if (
        !aliveRef.current ||
        request !== threadRequest.current ||
        threadEvent.current !== eventId ||
        activeViewRef.current !== requestView
      ) {
        return;
      }
      focusAfterRetry.current = null;
      setThreadLoad({ id: threadId, state: 'retry' });
      window.setTimeout(() => retryBtnRef.current?.focus(), 0);
    }
  };

  const displayedThreads = threads;

  const handleThreadKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const list = displayedThreads;
    if (list.length === 0) return;
    let nextIdx: number | null = null;
    if (event.key === 'ArrowDown') nextIdx = Math.min(list.length - 1, idx + 1);
    else if (event.key === 'ArrowUp') nextIdx = Math.max(0, idx - 1);
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = list.length - 1;
    if (nextIdx !== null) {
      event.preventDefault();
      const targetId = list[nextIdx]?.threadId;
      if (targetId) threadBtnRefs.current.get(targetId)?.focus();
    }
  };

  const handleDetailKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape') return;
    const tag = (event.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (selectedThreadId || composing) {
      event.preventDefault();
      closeDetailToList();
    }
  };

  const hasUnsentReply = (threadId: string) => {
    const draft = replyDrafts[JSON.stringify([eventId, threadId])];
    return Boolean(draft && (draft.body.trim().length > 0 || draft.links.length > 0));
  };

  const formatThreadTime = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString(locale, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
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
      return directory?.users.find((u) => u.id === ref.id)?.displayName
        ?? tr('Člen týmu', 'Team member', 'Teammitglied', 'Członek zespołu');
    }
    return directory?.units.find((u) => u.id === ref.id)?.name
      ?? tr('Tým', 'Team', 'Team', 'Zespół');
  };

  const resourceLabel = (id: string): string =>
    directory?.attachableResources.find((r) => r.id === id)?.label
      ?? tr('Přiložený záznam', 'Attached record', 'Angehängter Datensatz', 'Załączony rekord');
  const removeLinkLabel = (id: string) => copy.removeLinkLabel.replace('{record}', () => resourceLabel(id));

  const submitCompose = async (saveAsDraft: boolean) => {
    if (readOnlyPreview || busy || composeRecipients.length === 0 || composeSubject.trim().length < 2 || !composeBody.trim()) {
      return;
    }
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await apiClient.createInternalMessage(eventId, {
        subject: composeSubject.trim(),
        body: composeBody.trim(),
        recipients: composeRecipients,
        linkedResourceIds: composeLinks,
        saveAsDraft,
      });
      if (!aliveRef.current) return;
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
        setPage(1);
        void loadFolder(nextFolder, searchQuery, 1);
      } else {
        setErrorMsg(res.error || copy.genericError);
      }
    } catch {
      if (aliveRef.current) setErrorMsg(copy.genericError);
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  };

  const handleSaveDraftEdit = async (messageId: string, editKey: string) => {
    const edit = draftEdits[editKey];
    if (readOnlyPreview || busy || !edit || edit.subject.trim().length < 2 || !edit.body.trim()) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await apiClient.updateInternalDraft(eventId, messageId, {
        subject: edit.subject.trim(),
        body: edit.body.trim(),
      });
      if (!aliveRef.current) return;
      if (res.ok && res.data) {
        setThreadDetail(res.data);
        clearDraftEdit(editKey);
        setStatusMsg(copy.draftSavedStatus);
        if (activeView !== 'OUTBOUND_EMAIL') void loadFolder(activeView, searchQuery, page, activeView === 'INBOX' && unreadOnlyRef.current);
      } else {
        setErrorMsg(res.error || copy.genericError);
      }
    } catch {
      if (aliveRef.current) setErrorMsg(copy.genericError);
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  };

  const handleSendDraft = async (messageId: string) => {
    if (readOnlyPreview || busy) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await apiClient.sendInternalDraft(eventId, messageId);
      if (!aliveRef.current) return;
      if (res.ok && res.data) {
        setThreadDetail(res.data);
        setStatusMsg(copy.messageSentStatus);
        setActiveView('SENT');
        setPage(1);
        void loadFolder('SENT', searchQuery, 1);
      } else {
        setErrorMsg(res.error || copy.genericError);
      }
    } catch {
      if (aliveRef.current) setErrorMsg(copy.genericError);
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  };

  const handleDeleteDraft = async (messageId: string) => {
    if (readOnlyPreview || busy) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await apiClient.deleteInternalDraft(eventId, messageId);
      if (!aliveRef.current) return;
      if (res.ok) {
        setThreadDetail(null);
        setSelectedThreadId(null);
        void loadFolder('DRAFTS', searchQuery, page);
      } else {
        setErrorMsg(res.error || copy.genericError);
      }
    } catch {
      if (aliveRef.current) setErrorMsg(copy.genericError);
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  };

  const handleReply = async () => {
    if (readOnlyPreview || busy || !threadDetail || threadDetail.threadId !== selectedThreadId || !replyBody.trim()) return;
    const sentKey = replyKey;
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await apiClient.replyInternalThread(eventId, threadDetail.threadId, {
        body: replyBody.trim(),
        linkedResourceIds: replyLinks,
      });
      if (!aliveRef.current) return;
      if (res.ok && res.data) {
        setThreadDetail(res.data);
        setReplyDrafts(({ [sentKey]: _sent, ...remaining }) => remaining);
        setStatusMsg(copy.messageSentStatus);
        if (activeViewRef.current !== 'OUTBOUND_EMAIL') void loadFolder(activeViewRef.current, searchQuery, page, activeViewRef.current === 'INBOX' && unreadOnlyRef.current);
      } else {
        setErrorMsg(res.error || copy.genericError);
      }
    } catch {
      if (aliveRef.current) setErrorMsg(copy.genericError);
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  };

  const handleToggleArchive = async () => {
    if (readOnlyPreview || busy || !threadDetail || threadDetail.threadId !== selectedThreadId) return;
    setBusy(true);
    setErrorMsg('');
    const nextArchived = !threadDetail.archived;
    try {
      const res = await apiClient.archiveInternalThread(eventId, threadDetail.threadId, nextArchived);
      if (!aliveRef.current) return;
      if (res.ok) {
        setThreadDetail((prev) => (prev ? { ...prev, archived: nextArchived } : null));
        if (activeViewRef.current !== 'OUTBOUND_EMAIL') void loadFolder(activeViewRef.current, searchQuery, page, activeViewRef.current === 'INBOX' && unreadOnlyRef.current);
      } else {
        setErrorMsg(res.error || copy.genericError);
      }
    } catch {
      if (aliveRef.current) setErrorMsg(copy.genericError);
    } finally {
      if (aliveRef.current) setBusy(false);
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
      idempotencyKey: outboundIdempotencyKey,
      confirmNoConfidentialData: true,
    });
    if (!aliveRef.current) return;
    setBusy(false);
    if (res.ok && res.data) {
      setDispatches((prev) => [res.data!, ...prev.filter((d) => d.id !== res.data!.id)]);
      setOutboundSubject('');
      setOutboundNotice('');
      setOutboundConfirmed(false);
      setOutboundIdempotencyKey(freshIdempotencyKey());
      setStatusMsg(copy.outboundDispatchedStatus);
    } else {
      setErrorMsg(res.error || copy.genericError);
    }
  };

  const handleReconcileOutbound = async (dispatchId: string) => {
    if (readOnlyPreview || busy || reconcileNote.trim().length < 5) return;
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    const res = await apiClient.reconcileOutboundEmailDispatch(eventId, dispatchId, {
      resolution: reconcileResolution,
      note: reconcileNote.trim(),
    });
    if (!aliveRef.current) return;
    setBusy(false);
    if (res.ok && res.data) {
      setDispatches((prev) => prev.map((d) => (d.id === dispatchId ? res.data! : d)));
      setReconcilingId(null);
      setReconcileNote('');
      setStatusMsg(copy.reconcileSuccessStatus);
    } else {
      setErrorMsg(res.error || copy.genericError);
    }
  };

  const handleRecoverDeadOwner = async (dispatchId: string) => {
    if (readOnlyPreview || busy || !recoverConfirmed || recoverOwnerInput.trim().length < 3 || recoverNote.trim().length < 8) {
      return;
    }
    setBusy(true);
    setErrorMsg('');
    const res = await apiClient.recoverInterruptedOutboundEmailDispatch(eventId, dispatchId, {
      confirmedOwnerId: recoverOwnerInput.trim(),
      confirmProcessTerminated: true,
      note: recoverNote.trim(),
    });
    if (!aliveRef.current) return;
    setBusy(false);
    if (res.ok && res.data) {
      setDispatches((prev) => prev.map((d) => (d.id === dispatchId ? res.data! : d)));
      setRecoveringId(null);
      setRecoverOwnerInput('');
      setRecoverConfirmed(false);
      setRecoverNote('');
      setStatusMsg(copy.recoverDeadOwnerSuccessStatus);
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
        {readOnlyPreview && (
          <p role="status" className={styles.previewNotice}>{copy.readOnlyPreviewNotice}</p>
        )}
        <div className={styles.toolbar}>
          <div className={styles.folderTabs} role="tablist" aria-label={copy.folderTabsAria}>
            {(
              [
                ['INBOX', `${copy.folderInbox}${unreadCount > 0 ? ` (${unreadCount})` : folderCounts.inbox > 0 ? ` (${folderCounts.inbox})` : ''}`],
                ['SENT', `${copy.folderSent}${folderCounts.sent > 0 ? ` (${folderCounts.sent})` : ''}`],
                ['DRAFTS', `${copy.folderDrafts}${folderCounts.drafts > 0 ? ` (${folderCounts.drafts})` : ''}`],
                ['ARCHIVED', `${copy.folderArchived}${folderCounts.archived > 0 ? ` (${folderCounts.archived})` : ''}`],
              ] as const
            ).map(([folder, label]) => (
              <button
                key={folder}
                type="button"
                role="tab"
                aria-selected={activeView === folder}
                className={`${styles.folderBtn} ${activeView === folder ? styles.folderBtnActive : ''}`}
                onClick={() => switchView(folder)}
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
                onClick={() => switchView('OUTBOUND_EMAIL')}
              >
                {copy.tabOutboundEmail}
              </button>
            )}
          </div>
          {!readOnlyPreview && activeView !== 'OUTBOUND_EMAIL' && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => {
                threadRequest.current++;
                focusAfterRetry.current = null;
                setThreadLoad(null);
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
        {directoryState === 'failed' && (
          <div role="alert" className={styles.alertBox}>
            <span>{copy.directoryLoadFailed}</span>
            <button type="button" className={styles.smallBtn} onClick={() => void loadDirectory()}>
              {copy.directoryRetry}
            </button>
          </div>
        )}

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
                    onChange={(e) => {
                      setOutboundTarget(e.target.value);
                      setOutboundIdempotencyKey(freshIdempotencyKey());
                    }}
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
                    onChange={(e) => {
                      setOutboundSubject(e.target.value);
                      setOutboundIdempotencyKey(freshIdempotencyKey());
                    }}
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
                    onChange={(e) => {
                      setOutboundNotice(e.target.value);
                      setOutboundIdempotencyKey(freshIdempotencyKey());
                    }}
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
              {outboundState === 'pending' ? (
                <p role="status" className={styles.infoBox}>{copy.folderLoading}</p>
              ) : outboundState === 'failed' ? (
                <div role="alert" className={styles.alertBox}>
                  <span>{copy.outboundLoadFailed}</span>
                  <button type="button" className={styles.smallBtn} onClick={() => void loadOutbound()}>
                    {copy.outboundRetryLoad}
                  </button>
                </div>
              ) : outboundState === 'unavailable' ? (
                <p role="alert" className={styles.infoBox}>{copy.outboundUnavailable}</p>
              ) : dispatches.length === 0 ? (
                <p className={styles.infoBox}>{copy.outboundEmpty}</p>
              ) : (
                dispatches.map((d) => (
                  <article key={d.id} className={styles.messageCard}>
                    <div className={styles.rowBetween}>
                      <strong className={styles.subject}>{d.subjectSummary}</strong>
                      <span
                        className={
                          d.deliveryState === 'ACCEPTED'
                            ? styles.badgeStatusOk
                            : d.deliveryState === 'FAILED' || d.deliveryState === 'QUARANTINED'
                              ? styles.badgeErr
                              : styles.badgeWarn
                        }
                      >
                        {d.deliveryState === 'ACCEPTED'
                          ? copy.statusAccepted
                          : d.deliveryState === 'FAILED'
                            ? copy.statusFailed
                            : d.deliveryState === 'UNKNOWN'
                              ? copy.statusUnknown
                              : d.deliveryState === 'QUARANTINED'
                                ? copy.statusQuarantined
                                : d.deliveryState === 'SENDING'
                                  ? copy.statusSending
                                  : copy.statusInterrupted}
                      </span>
                    </div>
                    <div className={styles.meta}>
                      {copy.toPrefix}: {d.recipientLabel} · {copy.fromPrefix}: {d.senderName} ·{' '}
                      {copy.attemptsLabel(d.attemptCount)}
                    </div>
                    <p className={styles.messageBody}>{d.noticeText}</p>
                    {d.deliveryState === 'UNKNOWN' && !d.reconciledAt && (
                      <p className={styles.meta}>{copy.outboundUnknownNotice}</p>
                    )}
                    {d.deliveryState === 'QUARANTINED' && !d.reconciledAt && (
                      <p className={styles.meta}>{copy.outboundQuarantinedNotice}</p>
                    )}
                    {d.deliveryState === 'SENDING' && !d.reconciledAt && (
                      <p className={styles.meta}>{copy.outboundSendingNotice}</p>
                    )}
                    {d.deliveryState === 'INTERRUPTED' && !d.reconciledAt && (
                      <p className={styles.meta}>{copy.outboundQueuedNotice}</p>
                    )}
                    {d.reconciledAt && (
                      <div className={styles.infoBox}>
                        <strong>{copy.reconciledBadge}:</strong>{' '}
                        {d.reconciliationResolution === 'CONFIRMED_DELIVERED'
                          ? copy.resolutionDelivered
                          : d.reconciliationResolution === 'CONFIRMED_NOT_DELIVERED'
                            ? copy.resolutionNotDelivered
                            : copy.resolutionDismissed}
                        {d.reconciledByName ? ` · ${d.reconciledByName}` : ''}
                        {d.reconciliationNote ? ` — ${d.reconciliationNote}` : ''}
                      </div>
                    )}
                    {(d.canRetry || d.canReconcile || d.canRecoverDeadOwner) && !readOnlyPreview && (
                      <div className={styles.actionRow}>
                        {d.canRetry && (
                          <button
                            type="button"
                            className={styles.smallBtn}
                            disabled={busy}
                            onClick={() => void handleRetryOutbound(d.id)}
                          >
                            {copy.outboundRetryButton}
                          </button>
                        )}
                        {d.canReconcile && reconcilingId !== d.id && (
                          <button
                            type="button"
                            className={styles.smallBtn}
                            disabled={busy}
                            onClick={() => {
                              setReconcilingId(d.id);
                              setRecoveringId(null);
                              setReconcileResolution('CONFIRMED_NOT_DELIVERED');
                              setReconcileNote('');
                            }}
                          >
                            {copy.reconcileButton}
                          </button>
                        )}
                        {d.canRecoverDeadOwner && recoveringId !== d.id && (
                          <button
                            type="button"
                            className={styles.smallBtn}
                            disabled={busy}
                            onClick={() => {
                              setRecoveringId(d.id);
                              setReconcilingId(null);
                              setRecoverOwnerInput('');
                              setRecoverConfirmed(false);
                              setRecoverNote('');
                            }}
                          >
                            {copy.recoverDeadOwnerButton}
                          </button>
                        )}
                      </div>
                    )}
                    {recoveringId === d.id && d.canRecoverDeadOwner && !readOnlyPreview && (
                      <div className={styles.infoBox} style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                        <label className={styles.field}>
                          {copy.recoverDeadOwnerOwnerLabel} ({d.attemptOwnerId})
                          <input
                            type="text"
                            value={recoverOwnerInput}
                            onChange={(e) => setRecoverOwnerInput(e.target.value)}
                            placeholder={d.attemptOwnerId ?? ''}
                          />
                        </label>
                        <label className={styles.checkRow}>
                          <input
                            type="checkbox"
                            checked={recoverConfirmed}
                            onChange={(e) => setRecoverConfirmed(e.target.checked)}
                          />
                          <span>{copy.recoverDeadOwnerConfirmLabel}</span>
                        </label>
                        <label className={styles.field}>
                          {copy.recoverDeadOwnerNoteLabel}
                          <textarea
                            rows={2}
                            maxLength={1000}
                            value={recoverNote}
                            onChange={(e) => setRecoverNote(e.target.value)}
                          />
                        </label>
                        <div className={styles.actionRow}>
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={
                              busy ||
                              !recoverConfirmed ||
                              recoverOwnerInput.trim() !== (d.attemptOwnerId ?? '') ||
                              recoverNote.trim().length < 8
                            }
                            onClick={() => void handleRecoverDeadOwner(d.id)}
                          >
                            {copy.recoverDeadOwnerSubmitButton}
                          </button>
                          <button
                            type="button"
                            className={styles.smallBtn}
                            onClick={() => setRecoveringId(null)}
                          >
                            {copy.cancelButton}
                          </button>
                        </div>
                      </div>
                    )}
                    {reconcilingId === d.id && !readOnlyPreview && (
                      <div className={styles.infoBox} style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                        <label className={styles.field}>
                          {copy.reconcileResolutionLabel}
                          <select
                            value={reconcileResolution}
                            onChange={(e) =>
                              setReconcileResolution(e.target.value as OutboundReconciliationResolution)
                            }
                          >
                            <option value="CONFIRMED_DELIVERED">{copy.resolutionDelivered}</option>
                            <option value="CONFIRMED_NOT_DELIVERED">{copy.resolutionNotDelivered}</option>
                            <option value="DISMISSED">{copy.resolutionDismissed}</option>
                          </select>
                        </label>
                        <label className={styles.field}>
                          {copy.reconcileNoteLabel}
                          <textarea
                            rows={2}
                            maxLength={1000}
                            value={reconcileNote}
                            onChange={(e) => setReconcileNote(e.target.value)}
                            placeholder={copy.reconcileNotePlaceholder}
                          />
                        </label>
                        <div className={styles.actionRow}>
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={busy || reconcileNote.trim().length < 5}
                            onClick={() => void handleReconcileOutbound(d.id)}
                          >
                            {copy.reconcileConfirmButton}
                          </button>
                          <button
                            type="button"
                            className={styles.smallBtn}
                            onClick={() => setReconcilingId(null)}
                          >
                            {copy.cancelButton}
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                ))
              )}
            </section>
          </div>
        ) : (
          <div className={`${styles.splitGrid} ${mobileDetailOpen ? styles.splitGridDetailOpen : ''}`}>
            {/* Thread list */}
            <section className={`${styles.pane} ${styles.listPane}`} aria-label={copy.threadListAria}>
              <div className={styles.filterRow}>
                <div className={styles.searchWrap}>
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setPage(1);
                    }}
                    placeholder={copy.searchPlaceholder}
                    aria-label={copy.searchPlaceholder}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      className={styles.smallBtn}
                      onClick={() => {
                        setSearchQuery('');
                        setPage(1);
                      }}
                    >
                      {copy.clearSearch}
                    </button>
                  )}
                </div>
                {activeView === 'INBOX' && (
                  <button
                    type="button"
                    className={styles.filterToggle}
                    aria-pressed={unreadOnly}
                    onClick={() => {
                      setUnreadOnly((prev) => !prev);
                      setPage(1);
                    }}
                  >
                    {copy.unreadOnlyFilter}
                  </button>
                )}
              </div>
              <div className={styles.threadList}>
                {folderState === 'pending' ? (
                  <p className={styles.infoBox} role="status">{copy.folderLoading}</p>
                ) : folderState === 'failed' || folderState === 'unavailable' ? (
                  <div className={styles.infoBox}>
                    <p role="alert">{folderState === 'failed' ? copy.folderLoadFailed : copy.folderUnavailable}</p>
                    {folderState === 'failed' && activeView !== 'OUTBOUND_EMAIL' && (
                      <button type="button" className={styles.smallBtn} onClick={() => void loadFolder(activeView, searchQuery, page, effectiveUnreadOnly)}>
                        {copy.folderRetry}
                      </button>
                    )}
                  </div>
                ) : displayedThreads.length === 0 ? (
                  <p className={styles.infoBox}>
                    {activeView === 'INBOX' && unreadOnly ? copy.noUnreadInPage : copy.emptyFolder}
                  </p>
                ) : (
                  displayedThreads.map((t, idx) => {
                    const isSelected = selectedThreadId === t.threadId;
                    const isUnread = t.status !== 'DRAFT' && t.unread;
                    const hasLocalDraft = hasUnsentReply(t.threadId);
                    return (
                      <button
                        key={t.threadId}
                        ref={(el) => {
                          if (el) threadBtnRefs.current.set(t.threadId, el);
                          else threadBtnRefs.current.delete(t.threadId);
                        }}
                        type="button"
                        aria-current={isSelected ? 'true' : undefined}
                        className={`${styles.threadItem} ${isUnread ? styles.threadItemUnread : ''} ${isSelected ? styles.threadItemActive : ''}`}
                        disabled={busy}
                        onKeyDown={(e) => handleThreadKeyDown(e, idx)}
                        onClick={() => void openThread(t.threadId)}
                      >
                        <div className={styles.threadHeadingRow}>
                          <span className={styles.subjectWrap}>
                            {isUnread && <span className={styles.unreadDot} aria-hidden="true" />}
                            <span className={`${styles.subject} ${!isUnread && t.status !== 'DRAFT' ? styles.subjectRead : ''}`}>
                              {t.subject}
                            </span>
                          </span>
                          <span className={styles.timestamp}>{formatThreadTime(t.lastMessageAt)}</span>
                        </div>
                        <div className={styles.rowBetween}>
                          <span className={styles.meta}>
                            {t.senderName} → {t.recipientSummary.join(', ')}
                          </span>
                          <span className={styles.badgeRow}>
                            {t.status === 'DRAFT' ? (
                              <span className={styles.badgeWarn}>{copy.draftBadge}</span>
                            ) : isUnread ? (
                              <span className={styles.badgeOk}>{copy.unreadBadge}</span>
                            ) : null}
                            {hasLocalDraft && (
                              <span className={styles.draftTag}>{copy.unsentDraftTag}</span>
                            )}
                            {t.messageCount > 1 && (
                              <span className={styles.countTag}>{copy.messagesCount(t.messageCount)}</span>
                            )}
                          </span>
                        </div>
                        <div className={styles.preview}>{t.preview}</div>
                      </button>
                    );
                  })
                )}
              </div>
              {folderState === 'ready' && totalThreads > PAGE_SIZE && (
                <div className={styles.rowBetween} style={{ marginTop: '0.5rem' }}>
                  <button
                    type="button"
                    className={styles.smallBtn}
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    {copy.paginationPrev}
                  </button>
                  <span className={styles.meta}>
                    {copy.paginationSummary(page, Math.max(1, Math.ceil(totalThreads / PAGE_SIZE)), totalThreads)}
                  </span>
                  <button
                    type="button"
                    className={styles.smallBtn}
                    disabled={!hasMoreThreads}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    {copy.paginationNext}
                  </button>
                </div>
              )}
            </section>

            {/* Right Pane: Compose or Thread Detail */}
            <section className={`${styles.pane} ${styles.detailPane}`} aria-label={copy.detailPaneAria} onKeyDown={handleDetailKeyDown}>
              {mobileDetailOpen && (
                <button type="button" className={styles.mobileBackBtn} onClick={closeDetailToList}>
                  ← {copy.backToList}
                </button>
              )}
              {composing ? (
                <>
                  <h2 className={styles.subject}>{copy.composeTitle}</h2>
                  <p className={styles.meta}>{copy.teamSnapshotNotice}</p>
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
                    <CommunicationAttachmentPicker
                      resources={directory.attachableResources} selected={composeLinks} copy={copy}
                      selectRef={composeLinkPicker} disabled={busy}
                      onSelect={id => setComposeLinks(prev => prev.includes(id) ? prev : [...prev, id])}
                    />
                  )}
                  {composeLinks.length > 0 && (
                    <div className={styles.chipRow}>
                      {composeLinks.map((id) => (
                        <span key={id} className={styles.chip}>
                          <span>{resourceLabel(id)}</span>
                          <button
                            type="button"
                            aria-label={removeLinkLabel(id)}
                            onClick={() => {
                              setComposeLinks((prev) => prev.filter((x) => x !== id));
                              composeLinkPicker.current?.focus();
                            }}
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
              ) : !threadDetail || threadDetail.threadId !== selectedThreadId ? (
                selectedLoad === 'retry' || selectedLoad === 'retrying' ? (
                  <div className={styles.infoBox}>
                    <p role={selectedLoad === 'retrying' ? 'status' : 'alert'}>{selectedLoad === 'retrying' ? copy.threadLoading : copy.threadRetryMessage}</p>
                    <button
                      type="button"
                      ref={retryBtnRef}
                      className="btn btn-secondary"
                      aria-disabled={selectedLoad === 'retrying'}
                      onClick={() => {
                        if (selectedThreadId && selectedLoad === 'retry') void openThread(selectedThreadId, true);
                      }}
                    >
                      {copy.threadRetry}
                    </button>
                  </div>
                ) : selectedLoad === 'loading' ? (
                  <p className={styles.infoBox} role="status">{copy.threadLoading}</p>
                ) : selectedLoad === 'unavailable' ? (
                  <p className={styles.infoBox} role="alert">{copy.threadUnavailable}</p>
                ) : <p className={styles.infoBox}>{copy.selectThreadPrompt}</p>
              ) : (
                <>
                  <div className={styles.detailHeader}>
                    <h2 className={styles.detailHeading} tabIndex={-1} ref={(heading) => {
                      if (heading && focusAfterRetry.current === threadDetail.threadId) {
                        focusAfterRetry.current = null;
                        heading.focus();
                      }
                    }}>{threadDetail.subject}</h2>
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
                      {m.status === 'DRAFT' && !readOnlyPreview && (() => {
                        const editKey = JSON.stringify([threadDetail.threadId, m.id]);
                        const edit = draftEdits[editKey];
                        return edit ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                            <label className={styles.field}>
                              {copy.subjectLabel}
                              <input
                                type="text"
                                maxLength={200}
                                disabled={busy}
                                value={edit.subject}
                                onChange={(e) => changeDraftEdit(editKey, { subject: e.target.value })}
                              />
                            </label>
                            <label className={styles.field}>
                              {copy.bodyLabel}
                              <textarea
                                rows={4}
                                maxLength={12000}
                                disabled={busy}
                                value={edit.body}
                                onChange={(e) => changeDraftEdit(editKey, { body: e.target.value })}
                              />
                            </label>
                            <div className={styles.actionRow}>
                              <button
                                type="button"
                                className="btn btn-primary"
                                disabled={busy || edit.subject.trim().length < 2 || !edit.body.trim()}
                                onClick={() => void handleSaveDraftEdit(m.id, editKey)}
                              >
                                {copy.draftSaveChangesButton}
                              </button>
                              <button
                                type="button"
                                className={styles.smallBtn}
                                disabled={busy}
                                onClick={() => clearDraftEdit(editKey)}
                              >
                                {copy.cancelButton}
                              </button>
                            </div>
                          </div>
                        ) : (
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
                              onClick={() => changeDraftEdit(editKey, { subject: m.subject, body: m.body })}
                            >
                              {copy.draftEditButton}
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
                        );
                      })()}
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
                          onChange={(e) => {
                            const body = e.target.value;
                            updateReply((draft) => ({ ...draft, body }));
                          }}
                          placeholder={copy.replyPlaceholder}
                        />
                      </label>
                      {directory && directory.attachableResources.length > 0 && (
                        <CommunicationAttachmentPicker key={replyKey}
                          resources={directory.attachableResources} selected={replyLinks} copy={copy}
                          selectRef={replyLinkPicker} disabled={busy}
                          onSelect={id => updateReply(draft => draft.links.includes(id) ? draft : { ...draft, links: [...draft.links, id] })}
                        />
                      )}
                      {replyLinks.length > 0 && (
                        <div className={styles.chipRow}>
                          {replyLinks.map((id) => (
                            <span key={id} className={styles.chip}>
                              <span>{resourceLabel(id)}</span>
                              <button
                                type="button"
                                aria-label={removeLinkLabel(id)}
                                onClick={() => {
                                  updateReply((draft) => ({ ...draft, links: draft.links.filter((x) => x !== id) }));
                                  replyLinkPicker.current?.focus();
                                }}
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
