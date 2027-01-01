'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { FileSearch, Plus, RefreshCw, ExternalLink } from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { ResourcePicker } from '@/components/common/ResourcePicker';
import type { CourtRequestItem, CreateCourtRequest, UnitResponse } from '@cyris/contracts';
import { legalRequestLabel,legalAttachmentType } from '@/lib/legal-request-labels';
import { requestOverdue, legalRequestQueue, legalRequestCounts } from '@/lib/legal-request-queue';
import { ct } from '@/app/events/[eventId]/court/court-i18n';
import {
  buildCourtResourceHref,
  defaultLinkTypeForRequestKind,
  formatHumanLabel,
  type CourtLinkableResourceType,
} from '@/app/events/[eventId]/court/court-workspace-model';
import styles from './CourtRequestsPanel.module.css';

interface LinkedResourceMeta {
  id: string;
  type: string;
  identifier: string;
  title: string;
  href: string;
  linkedRevisionNumber?: number | null;
  linkedRevisionStatus?: 'ACTIVE' | 'SUPERSEDED' | 'REVOKED' | null;
  currentActiveRevisionNumber?: number | null;
  currentHref?: string | null;
}

interface EnrichedCourtRequest extends CourtRequestItem {
  linkedResource?: LinkedResourceMeta | null;
  requestedFromUnitName?: string | null;
  requestedByDisplayName?: string | null;
  respondedByDisplayName?: string | null;
  history: Array<
    CourtRequestItem['history'][number] & {
      linkedResource?: LinkedResourceMeta | null;
      actorDisplayName?: string | null;
    }
  >;
}

const kinds: CreateCourtRequest['kind'][] = [
  'EVIDENCE',
  'DOCUMENT',
  'FORENSIC_REPORT',
  'LAB_REPORT',
  'MEDICAL_REPORT',
  'EXPERT_OPINION',
  'OTHER',
];

const LINK_TYPE_OPTIONS: Array<{ value: CourtLinkableResourceType; label: Record<string, string> }> = [
  { value: 'document', label: { cs: 'Dokument / zpráva', en: 'Document / report', de: 'Dokument / Bericht', pl: 'Dokument / raport' } },
  { value: 'evidence', label: { cs: 'Důkaz', en: 'Evidence', de: 'Beweismittel', pl: 'Dowód' } },
  { value: 'lab_analysis', label: { cs: 'Schválená laboratorní zpráva', en: 'Approved lab report', de: 'Freigegebener Laborbericht', pl: 'Zatwierdzony raport lab.' } },
  { value: 'forensic_analysis', label: { cs: 'Schválená forenzní zpráva', en: 'Approved forensic report', de: 'Freigegebener Forensikbericht', pl: 'Zatwierdzony raport krym.' } },
  { value: 'medical_encounter', label: { cs: 'Lékařský záznam', en: 'Medical record', de: 'Medizinischer Bericht', pl: 'Dokumentacja medyczna' } },
];

export function CourtRequestsPanel({ eventId, courtCaseId,onChanged,requestedId,composeOnly = false }: { eventId: string; courtCaseId: string; composeOnly?: boolean; onChanged?:()=>void; requestedId?: string | null }) {
  const { hasPermission, viewAs } = useAuth();
  const { locale, formatTime } = usePreferences();
  const tr = (key: Parameters<typeof ct>[1]) => ct(locale, key);
  const mayCreate = !viewAs && hasPermission('court.request.create', eventId);
  const mayRespond = !viewAs && hasPermission('court.request.respond', eventId);
  const [requests, setRequests] = useState<EnrichedCourtRequest[]>([]);
  const [units, setUnits] = useState<UnitResponse[]>([]);
  const [kind, setKind] = useState<CreateCourtRequest['kind']>('EVIDENCE');
  const [writing, setWriting] = useState(false);
  const composing = mayCreate && (composeOnly || writing);
  const [subject, setSubject] = useState('');
  const [details, setDetails] = useState('');
  const [unitId, setUnitId] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [activeReply, setActiveReply] = useState<string | null>(null);
  const [replyRevision, setReplyRevision] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [now, setNow] = useState(() => Date.now());
  const mutation = useRef(false);
  const linkedRequestRef = useRef<HTMLElement>(null);
  const focusedRequest = useRef<string | null>(null);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const [replyStatus, setReplyStatus] = useState<'IN_PROGRESS' | 'FULFILLED' | 'DECLINED'>('FULFILLED');
  const [replyText, setReplyText] = useState('');
  const [linkedId, setLinkedId] = useState('');
  const [linkedType, setLinkedType] = useState<CourtLinkableResourceType>('document');
  const [loading, setLoading] = useState(true);
  const [listFailed, setListFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void Promise.all([composeOnly ? Promise.resolve({ok:true, data:[]}) : apiClient.listCourtRequests(eventId, courtCaseId), apiClient.getUnits(eventId)])
      .then(([items, teams]) => {
        if (!active) return;
        if (!items.ok || !Array.isArray(items.data)) throw new Error('Unable to load requests');
        setListFailed(false);
        setRequests(
          ((items.data ?? []) as EnrichedCourtRequest[]).filter(
            (row) => row.eventId === eventId && row.courtCaseId === courtCaseId
          )
        );
        setNow(Date.now());
        if (teams.ok && teams.data) setUnits(teams.data);
        setError('');
      })
      .catch(() => {
        if (!active) return;
        setListFailed(true);
        setRequests([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [eventId, courtCaseId, refresh, composeOnly]);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (mutation.current || busy || !mayCreate || loading) return;
    mutation.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiClient.createCourtRequest(eventId, courtCaseId, {
        kind,
        subject: subject.trim(),
        details: details.trim(),
        requestedFromUnitId: unitId || undefined,
        dueAt: dueAt ? new Date(dueAt).toISOString() : undefined,
      });
      if (!result.ok) throw new Error(result.error || 'Request failed');
      setWriting(false);
      setSubject('');
      setDetails('');
      setUnitId('');
      setDueAt('');
      setNotice(tr('requests.filed'));
      setRefresh((x) => x + 1);onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error');
    } finally {
      mutation.current = false;
      setBusy(false);
    }
  }

  async function respond(request: EnrichedCourtRequest) {
    if (mutation.current || busy || loading || !mayRespond || request.canRespond===false || replyRevision === null) return;
    if (request.revision !== replyRevision) {
      setError(tr('requests.revisionChanged'));
      return;
    }
    mutation.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiClient.replyCourtRequest(eventId, courtCaseId, request.id, {
        expectedRevision: replyRevision,
        status: replyStatus,
        response: replyText.trim(),
        linkedResourceId: linkedId || undefined,
      });
      if (!result.ok) throw new Error(result.error || 'Reply failed');
      setActiveReply(null);
      setReplyText('');
      setLinkedId('');
      setNotice(tr('requests.recorded'));
      setRefresh((x) => x + 1);onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error');
    } finally {
      mutation.current = false;
      setBusy(false);
    }
  }

  const renderLinkedBadge = (
    linkedResource: LinkedResourceMeta | null | undefined,
    fallbackId: string | null | undefined
  ) => {
    if (!linkedResource && !fallbackId) return null;
    if (linkedResource) {
      const targetHref = linkedResource.href || buildCourtResourceHref(eventId, linkedResource.type, linkedResource.id);
      const isReport = linkedResource.type === 'lab_analysis' || linkedResource.type === 'forensic_analysis';
      const [basePath, queryStr = ''] = targetHref.split('?');
      const printHref = `${basePath}/print${queryStr ? `?${queryStr}` : ''}`;
      const revTag = linkedResource.linkedRevisionNumber ? ` (v${linkedResource.linkedRevisionNumber})` : '';
      const revokedLabel = locale === 'cs' ? 'Schválení odvoláno' : locale === 'de' ? 'Freigabe widerrufen' : locale === 'pl' ? 'Zatwierdzenie cofnięte' : 'Approval revoked';
      const newerLabel = locale === 'cs' ? 'Novější verze' : locale === 'de' ? 'Neuere Version' : locale === 'pl' ? 'Nowsza wersja' : 'Newer version';
      return (
        <div style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <Link
            href={targetHref}
            className="btn btn-secondary btn-sm"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
          >
            <ExternalLink size={12} aria-hidden />
            {tr('requests.linkedRecord')}: {formatHumanLabel(linkedResource.identifier, linkedResource.title, linkedResource.type)}{revTag}
          </Link>
          {linkedResource.linkedRevisionStatus === 'REVOKED' && (
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--status-danger)' }}>{revokedLabel}</span>
          )}
          {isReport && linkedResource.linkedRevisionStatus !== 'REVOKED' && (
            <Link
              href={printHref}
              target={viewAs ? undefined : '_blank'}
              rel={viewAs ? undefined : 'noopener noreferrer'}
              className="btn btn-secondary btn-sm"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              <ExternalLink size={12} aria-hidden />
              {tr('requests.printReport')}
            </Link>
          )}
          {(linkedResource.linkedRevisionStatus === 'SUPERSEDED' || linkedResource.linkedRevisionStatus === 'REVOKED') &&
            linkedResource.currentHref &&
            linkedResource.currentActiveRevisionNumber && (
              <Link href={linkedResource.currentHref} className="btn btn-secondary btn-sm">
                {newerLabel} (v{linkedResource.currentActiveRevisionNumber})
              </Link>
            )}
        </div>
      );
    }
    return (
      <small style={{ display: 'block', marginTop: 4 }}>
        {tr('requests.linkedRecord')}: {tr('action.openRecord')}
      </small>
    );
  };

  const counts = legalRequestCounts(requests, now);
  const filtered = legalRequestQueue(requests, { status: statusFilter, kind: 'ALL', query: '', deadline: 'ALL' }, now);
  const linkedRequest = !loading && !listFailed && requestedId ? requests.find(row => row.id === requestedId) : undefined;
  const visible = linkedRequest && statusFilter === 'ALL'
    ? [linkedRequest, ...filtered.filter(row => row.id !== linkedRequest.id)]
    : filtered;
  const linkedIdToFocus = linkedRequest?.id;
  useEffect(() => {
    if (!requestedId) focusedRequest.current = null;
    if (!linkedIdToFocus || focusedRequest.current === linkedIdToFocus || !linkedRequestRef.current) return;
    linkedRequestRef.current.focus();
    focusedRequest.current = linkedIdToFocus;
  }, [requestedId, linkedIdToFocus, composing]);

  return (
    <section className={styles.workspace} aria-label={tr('requests.title')}>
      {!composeOnly && <header className={styles.header}>
        <div>
          <h2>
            <FileSearch size={19} aria-hidden /> {tr('requests.title')}
          </h2>

        </div>
        {mayCreate && <button type="button" className={writing ? 'btn btn-secondary' : 'btn btn-primary'}
          disabled={busy} aria-expanded={writing} onClick={() => setWriting(v => !v)}>
          {!writing && <Plus size={15} aria-hidden />}{tr(writing ? 'action.close' : 'requests.new')}
        </button>}
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setRefresh((n) => n + 1)}>
          <RefreshCw size={15} aria-hidden /> {tr('docket.refresh')}
        </button>
      </header>}
      {composing && (
        <form className={styles.form} onSubmit={(e) => void create(e)}>
          <h3>
            <Plus size={16} aria-hidden /> {tr('requests.new')}
          </h3>
          <div className={styles.fields}>
            <label>
              {tr('requests.kind')}
              <select value={kind} onChange={(e) => setKind(e.target.value as CreateCourtRequest['kind'])}>
                {kinds.map((value) => (
                  <option value={value} key={value}>
                    {legalRequestLabel(locale,value)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {tr('requests.team')}
              <select value={unitId} onChange={(e) => setUnitId(e.target.value)}>
                <option value="">{tr('requests.allTeams')}</option>
                {units
                  .filter((x) => !x.archivedAt)
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className={styles.wide}>
              {tr('requests.subject')}
              <input
                required
                minLength={4}
                maxLength={255}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              />
            </label>
            <label className={styles.wide}>
              {tr('requests.details')}
              <textarea
                required
                minLength={10}
                maxLength={5000}
                rows={3}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
              />
            </label>
            <label>
              {tr('requests.deadline')}
              <input type="datetime-local" value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
            </label>
          </div>
          <button
            className="btn btn-primary"
            disabled={busy || loading || subject.trim().length < 4 || details.trim().length < 10}
          >
            {busy ? tr('action.saving') : tr('requests.submit')}
          </button>
        </form>
      )}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className={styles.note} role="status">
          {notice}
        </p>
      )}
      {!loading && listFailed && <p className={styles.error} role="alert">{tr('requests.loadFailed')}</p>}
      {!composeOnly && !composing && <>
      {!loading && !listFailed && requestedId && !linkedRequest && <p className={styles.note} role="status">{tr('requests.linkUnavailable')}</p>}
      {!listFailed && <div className={styles.queueTools}>
        <span>
          {tr('requests.pending')}: {counts.pending} · {tr('requests.overdue')}: {counts.overdue}
        </span>
        <label>
          {tr('docket.colStatus')}{' '}
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            {['ALL', 'PENDING', 'OPEN', 'IN_PROGRESS', 'FULFILLED', 'DECLINED', 'CANCELLED'].map((value) => (
              <option key={value} value={value}>
                {value === 'ALL' ? tr('docket.allStatuses') : legalRequestLabel(locale,value)}
              </option>
            ))}
          </select>
        </label>
      </div>}
      {loading ? (
        <p>{tr('docket.loading')}</p>
      ) : listFailed ? null : visible.length === 0 ? (
        <p className={styles.note}>{tr('docket.emptyFiltered')}</p>
      ) : (
        <div className={styles.requests}>
          {visible.map((req) => (
            <article className={styles.request} key={req.id}
              ref={req.id === linkedIdToFocus ? linkedRequestRef : undefined}
              tabIndex={req.id === linkedIdToFocus ? -1 : undefined}
              aria-label={req.id === linkedIdToFocus ? req.subject : undefined}>
              {req.id === linkedIdToFocus && <p className={styles.note}>{tr('requests.openedFromInbox')}</p>}
              <details open={req.id === linkedIdToFocus || req.id === activeReply || undefined}>
              <summary style={{cursor: 'pointer'}}>
              <span className={styles.row} style={{display:"inline-flex",width:"calc(100% - 24px)",verticalAlign:"top"}}>
                <span>
                  <strong>{req.subject}</strong>
                  <span style={{display: 'block'}} className={styles.sub}>
                    {legalRequestLabel(locale,req.kind)} · {formatTime(req.createdAt)}
                    {req.requestedFromUnitName ? ` · → ${req.requestedFromUnitName}` : ''}
                    {req.requestedByDisplayName ? ` · ${req.requestedByDisplayName}` : ''}
                  </span>
                </span>
                <span className={styles.status}>{legalRequestLabel(locale,req.status)}</span>
              </span>
              {req.dueAt && (
                <span className={styles.sub}>
                  {tr('requests.deadline')}: {formatTime(req.dueAt)}
                  {requestOverdue(req, now) ? ` · ${tr('requests.overdue')}` : ''}
                </span>
              )}
              </summary>
              <p className={styles.description}>{req.details}</p>
              {req.response && (
                <div className={styles.response}>
                  <strong>
                    {tr('requests.response')}
                    {req.respondedByDisplayName ? ` (${req.respondedByDisplayName})` : ''}
                  </strong>
                  <p>{req.response}</p>
                  {renderLinkedBadge(req.linkedResource, req.linkedResourceId)}
                </div>
              )}
              {req.history.length > 0 && (
                <details className={styles.response}>
                  <summary style={{ cursor: 'pointer', fontWeight: 650 }}>
                    {tr('requests.history')} ({req.history.length})
                  </summary>
                  <ol style={{ listStyle: 'decimal', paddingLeft: 20, display: 'grid', gap: 12, marginTop: 10 }}>
                    {req.history.map((update) => (
                      <li key={update.id} style={{ overflowWrap: 'anywhere' }}>
                        <strong>
                          {legalRequestLabel(locale,update.status)} · {formatTime(update.createdAt)}
                          {update.actorDisplayName ? ` · ${update.actorDisplayName}` : ''}
                        </strong>
                        <p style={{ whiteSpace: 'pre-wrap' }}>{update.response}</p>
                        {renderLinkedBadge(update.linkedResource, update.linkedResourceId)}
                      </li>
                    ))}
                  </ol>
                </details>
              )}
              {mayRespond && req.canRespond!==false &&
                ['OPEN', 'IN_PROGRESS'].includes(req.status) &&
                (activeReply === req.id ? (
                  <form
                    className={styles.form}
                    onSubmit={(e) => {
                      e.preventDefault();
                      void respond(req);
                    }}
                  >
                    {replyRevision !== req.revision && (
                      <p role="alert" className={styles.error}>
                        {tr('requests.revisionConflictInline')}
                      </p>
                    )}
                    <label>
                      {tr('docket.colStatus')}
                      <select
                        value={replyStatus}
                        onChange={(e) => setReplyStatus(e.target.value as typeof replyStatus)}
                      >
                        <option value="IN_PROGRESS">{legalRequestLabel(locale,'IN_PROGRESS')}</option>
                        <option value="FULFILLED">{legalRequestLabel(locale,'FULFILLED')}</option>
                        <option value="DECLINED">{legalRequestLabel(locale,'DECLINED')}</option>
                      </select>
                    </label>
                    <label>
                      {tr('requests.response')}
                      <textarea
                        required
                        minLength={5}
                        rows={4}
                        maxLength={8000}
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                      />
                    </label>
                    <label>
                      {tr('disclosures.resourceType')}
                      <select
                        value={linkedType}
                        disabled={busy||Boolean(legalAttachmentType(req.kind))}
                        onChange={(e) => {
                          setLinkedType(e.target.value as CourtLinkableResourceType);
                          setLinkedId('');
                        }}
                      >
                        {LINK_TYPE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label[locale] ?? opt.label.en}
                          </option>
                        ))}
                      </select>
                    </label>
                    <ResourcePicker
                      eventId={eventId}
                      value={linkedId}
                      onChange={setLinkedId}
                      label={tr('requests.linkedRecord')}
                      courtRequestKind={legalAttachmentType(req.kind) ? req.kind : undefined}
                      types={linkedType}
                      disabled={busy||loading}
                    />
                    {(req.kind === 'LAB_REPORT' || req.kind === 'FORENSIC_REPORT') && (
                      <p className={styles.sub} style={{ margin: 0 }}>
                        {tr('requests.approvedReportHint')}
                      </p>
                    )}
                    <div className={styles.actions}>
                      <button type="button" className="btn btn-secondary" onClick={() => setActiveReply(null)}>
                        {tr('action.cancel')}
                      </button>
                      <button
                        className="btn btn-primary"
                        disabled={busy || loading || replyRevision !== req.revision || replyText.trim().length < 5}
                      >
                        {tr('requests.respond')}
                      </button>
                    </div>
                  </form>
                ) : (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => {
                      setActiveReply(req.id);
                      setReplyRevision(req.revision);
                      setReplyText('');
                      setLinkedId('');
                      setLinkedType(defaultLinkTypeForRequestKind(req.kind));
                      setReplyStatus('FULFILLED');
                    }}
                  >
                    {tr('requests.respond')}
                  </button>
                ))}
              </details>
            </article>
          ))}
        </div>
      )}
      </>}
    </section>
  );
}
