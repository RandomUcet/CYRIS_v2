'use client';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import type { CourtRequestItem } from '@cyris/contracts';
import { usePreferences } from '@/contexts/PreferencesContext';
import { ct } from '@/app/events/[eventId]/court/court-i18n';
import { buildCourtResourceHref, formatHumanLabel } from '@/app/events/[eventId]/court/court-workspace-model';
import { legalRequestLabel } from '@/lib/legal-request-labels';

type DeliveredResource = {
  id: string;
  type: string;
  identifier: string;
  title: string;
  href?: string;
  linkedRevisionId?: string | null;
  linkedRevisionNumber?: number | null;
  linkedRevisionStatus?: 'ACTIVE' | 'SUPERSEDED' | 'REVOKED' | null;
  currentActiveRevisionNumber?: number | null;
  currentHref?: string | null;
};
export type InboxRequest = Omit<CourtRequestItem, 'history'> & {
  linkedResource?: DeliveredResource | null;
  requestedFromUnitName?: string | null;
  requestedByDisplayName?: string | null;
  respondedByDisplayName?: string | null;
  history: Array<CourtRequestItem['history'][number] & {
    linkedResource?: DeliveredResource | null;
    actorDisplayName?: string | null;
  }>;
};

function DeliveredRecord({eventId, record}: {eventId: string; record?: DeliveredResource | null}) {
  const {locale} = usePreferences();
  const {viewAs} = useAuth();
  const newTab = locale === 'cs' ? 'Nová karta' : locale === 'de' ? 'Neuer Tab' : locale === 'pl' ? 'Nowa karta' : 'New tab';
  const revokedLabel = locale === 'cs' ? 'Schválení odvoláno' : locale === 'de' ? 'Freigabe widerrufen' : locale === 'pl' ? 'Zatwierdzenie cofnięte' : 'Approval revoked';
  const supersededLabel = locale === 'cs' ? 'Novější verze' : locale === 'de' ? 'Neuere Version' : locale === 'pl' ? 'Nowsza wersja' : 'Newer version';
  if (!record || !['document','evidence','lab_analysis','forensic_analysis','medical_encounter'].includes(record.type)) return null;
  const href = record.href || buildCourtResourceHref(eventId, record.type, record.id);
  const revTag = record.linkedRevisionNumber ? ` (v${record.linkedRevisionNumber})` : '';
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
      <Link className="btn btn-secondary btn-sm"
        style={{justifySelf: 'start', maxWidth: '100%', whiteSpace: 'normal'}}
        target={viewAs ? undefined : '_blank'} rel="noopener noreferrer" title={viewAs ? undefined : newTab}
        href={href}>
        {ct(locale, 'requests.linkedRecord')}: {formatHumanLabel(record.identifier, record.title, record.type)}{revTag}
        {!viewAs && <ArrowUpRight size={14} aria-hidden="true"/>}
      </Link>
      {record.linkedRevisionStatus === 'REVOKED' && (
        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--status-danger)' }}>{revokedLabel}</span>
      )}
      {record.linkedRevisionStatus === 'SUPERSEDED' && record.currentHref && record.currentActiveRevisionNumber && (
        <Link className="btn btn-secondary btn-sm" href={record.currentHref}>
          {supersededLabel} (v{record.currentActiveRevisionNumber})
        </Link>
      )}
      {record.linkedRevisionStatus === 'REVOKED' && record.currentHref && record.currentActiveRevisionNumber && (
        <Link className="btn btn-secondary btn-sm" href={record.currentHref}>
          {supersededLabel} (v{record.currentActiveRevisionNumber})
        </Link>
      )}
    </div>
  );
}

export function RequestDeliveryHistory({eventId, request}: {eventId: string; request: InboxRequest}) {
  const {locale, formatTime} = usePreferences();
  const parties = [request.requestedFromUnitName, request.requestedByDisplayName].filter(Boolean).join(' · ');
  return (
    <>
      {parties && <small>{parties}</small>}
      {request.response && (
        <div style={{padding: 8, borderLeft: '3px solid var(--border-focus)', overflowWrap: 'anywhere'}}>
          <strong>{ct(locale, 'requests.response')}{request.respondedByDisplayName ? ' · ' + request.respondedByDisplayName : ''}</strong>
          <p style={{whiteSpace: 'pre-wrap'}}>{request.response}</p>
          <DeliveredRecord eventId={eventId} record={request.linkedResource}/>
        </div>
      )}
      {request.history.length > 0 && (
        <details>
          <summary>{ct(locale, 'requests.history')} ({request.history.length})</summary>
          <ol style={{display: 'grid', gap: 10, paddingLeft: 20, overflowWrap: 'anywhere'}}>
            {request.history.map(update => (
              <li key={update.id}>
                <strong>{legalRequestLabel(locale, update.status)}</strong>
                {' · '}{formatTime(update.createdAt)}{update.actorDisplayName ? ' · ' + update.actorDisplayName : ''}
                <p style={{whiteSpace: 'pre-wrap'}}>{update.response}</p>
                <DeliveredRecord eventId={eventId} record={update.linkedResource}/>
              </li>
            ))}
          </ol>
        </details>
      )}
    </>
  );
}
