'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { AppShell } from '@/components/layout/AppShell';
import { RecordIdentifier } from '@/components/common/Badges';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { arePayloadsStructurallyEqual, startScopedPoller, type ScopedPoller } from '@/lib/runtime-polling';
import { RefreshCw, ExternalLink, Printer } from 'lucide-react';
import {
  ParticipantBriefingsListResponseSchema,
  type ParticipantBriefingsListResponse,
  type ParticipantBriefing,
} from '@cyris/contracts';
import styles from './Briefings.module.css';

type ReceiptKind = 'read' | 'acknowledge';

type BriefingFilter = 'all' | 'unread' | 'ack_pending' | 'acknowledged';

function normalizeBriefingSearch(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ł/g, 'l').replace(/ß/g, 'ss');
}


function resourceHref(eventId: string, resourceType: string, resourceId: string): string {
  const t = resourceType.toLowerCase();
  if (t === 'evidence') return `/events/${eventId}/evidence/${resourceId}`;
  if (t === 'case') return `/events/${eventId}/cases/${resourceId}`;
  if (t === 'incident') return `/events/${eventId}/incidents/${resourceId}`;
  if (t === 'document') return `/events/${eventId}/documents?document=${encodeURIComponent(resourceId)}`;
  if (t === 'task') return `/events/${eventId}/tasks/${resourceId}`;
  return `/events/${eventId}/registry`;
}

export default function BriefingsPage() {
  const params = useParams();
  const eventId = params.eventId as string;
  const { currentUser, viewAs } = useAuth();
  const scope = JSON.stringify([
    eventId, currentUser?.user.id, viewAs?.id,
    currentUser?.memberships.find(membership => membership.eventId === eventId),
    currentUser?.platformPermissions,
  ]);
  return <ScopedBriefings key={scope} eventId={eventId} />;
}

function ScopedBriefings({ eventId }: { eventId: string }) {
  const { locale, t, formatTime } = usePreferences();
  const linkedDelivery = useSearchParams().get('delivery');
  const linkedHeading = useRef<HTMLHeadingElement>(null);
  const lastFocusedDelivery = useRef<string | null>(null);
  const { viewAs } = useAuth();
  const readOnly = Boolean(viewAs);
  const tr = useCallback(
    (c: string, e: string, d: string, p: string) =>
      locale === 'cs' ? c : locale === 'de' ? d : locale === 'pl' ? p : e,
    [locale]
  );
  const trRef = useRef(tr);
  trRef.current = tr;

  const [briefingsData, setBriefingsData] = useState<ParticipantBriefingsListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const accessDeniedRef = useRef(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const actionLock = useRef(false);
  const [action, setAction] = useState<{ deliveryId: string; kind: ReceiptKind } | null>(null);
  const [confirmedReceipts, setConfirmedReceipts] = useState<ReadonlyMap<string, ReceiptKind>>(() => new Map());
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [filter, setFilter] = useState<BriefingFilter>('all');
  const [query, setQuery] = useState('');

  const pollerRef = useRef<ScopedPoller | null>(null);
  const mountedRef = useRef(true);

  const fetchBriefings = useCallback(
    async (signal: AbortSignal, quiet: boolean): Promise<boolean> => {
      if (!quiet) setLoading(true);
      const unavailable = () => trRef.current(
        'Briefingy se nepodařilo načíst',
        'Failed to load operational briefings',
        'Briefings konnten nicht geladen werden',
        'Nie udało się wczytać odpraw'
      );
      try {
        const res = await apiClient.getParticipantBriefings(eventId, signal);
        if (signal.aborted) return false;
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          setBriefingsData(null);
          setConfirmedReceipts(new Map());
          setLastUpdatedAt(null);
          setActionError(null);
          accessDeniedRef.current = true;
          setAccessDenied(true);
          setLoadError(null);
          return false;
        }
        const parsed = res.ok ? ParticipantBriefingsListResponseSchema.safeParse(res.data) : null;
        if (parsed?.success) {
          const nextData = parsed.data;
          const rows = [...nextData.newBriefings, ...nextData.earlierBriefings];
          const validScope = rows.every(briefing => briefing.eventId === eventId)
            && new Set(rows.map(briefing => briefing.deliveryId)).size === rows.length;
          if (validScope) {
            setBriefingsData((prev) => (arePayloadsStructurallyEqual(prev, nextData) ? prev : nextData));
            setConfirmedReceipts(previous => {
              if (!previous.size) return previous;
              const next = new Map(previous);
              for (const briefing of rows) {
                const pending = next.get(briefing.deliveryId);
                if ((pending === 'read' && briefing.readAt) || (pending === 'acknowledge' && briefing.acknowledgedAt)) {
                  next.delete(briefing.deliveryId);
                }
              }
              return next.size === previous.size ? previous : next;
            });
            setLastUpdatedAt(new Date().toISOString());
            accessDeniedRef.current = false;
            setAccessDenied(false);
            setLoadError(null);
            return true;
          }
        }
        setLoadError(unavailable());
        return false;
      } catch {
        if (!signal.aborted) setLoadError(unavailable());
        return false;
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    },
    [eventId]
  );

  useEffect(() => {
    mountedRef.current = true;
    setBriefingsData(null);
    setLoading(true);
    setLoadError(null);
    let initialLoad = true;

    const poller = startScopedPoller({
      intervalMs: 10000,
      focusCooldownMs: 3000,
      fetcher: async (signal) => {
        const quiet = !initialLoad;
        initialLoad = false;
        return fetchBriefings(signal, quiet);
      },
    });
    pollerRef.current = poller;

    return () => {
      mountedRef.current = false;
      poller.stop();
      if (pollerRef.current === poller) pollerRef.current = null;
    };
  }, [fetchBriefings]);

  const loadBriefings = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    await pollerRef.current?.trigger({ force: true });
    if (mountedRef.current && !quiet) setLoading(false);
  }, []);

  const runBriefingAction = async (deliveryId: string, kind: ReceiptKind) => {
    const confirmed = confirmedReceipts.get(deliveryId);
    if (readOnly || loading || loadError || accessDenied || actionLock.current || confirmed === kind || confirmed === 'acknowledge') return;
    actionLock.current = true;
    setAction({ deliveryId, kind });
    setActionError(null);
    const fallback = kind === 'read'
      ? tr('Označení přečtení se nezdařilo', 'Failed to mark briefing as read', 'Lesebestätigung fehlgeschlagen', 'Nie udało się oznaczyć jako przeczytane')
      : tr('Potvrzení přijetí se nezdařilo', 'Failed to acknowledge briefing', 'Empfangsbestätigung fehlgeschlagen', 'Nie udało się potwierdzić odbioru');
    try {
      const result = kind === 'read'
        ? await apiClient.markBriefingRead(eventId, deliveryId)
        : await apiClient.acknowledgeBriefing(eventId, deliveryId);
      if (!mountedRef.current || accessDeniedRef.current) return;
      if (result.ok) {
        // The API has saved the receipt. Don't make the user repeat it if the list refresh fails.
        setConfirmedReceipts(previous => new Map(previous).set(deliveryId, kind));
        await loadBriefings(true);
      } else setActionError(result.error ? fallback + ': ' + result.error : fallback);
    } catch {
      if (mountedRef.current && !accessDeniedRef.current) setActionError(fallback);
    } finally {
      actionLock.current = false;
      if (mountedRef.current) setAction(null);
    }
  };

  const listedNew = briefingsData?.newBriefings ?? [];
  const rawNew = listedNew.filter(b => !confirmedReceipts.has(b.deliveryId));
  const rawEarlier = [
    ...listedNew.filter(b => confirmedReceipts.has(b.deliveryId)),
    ...(briefingsData?.earlierBriefings ?? []),
  ];
  const isAcknowledged = (b: ParticipantBriefing) =>
    Boolean(b.acknowledgedAt) || confirmedReceipts.get(b.deliveryId) === 'acknowledge';
  const allCount = rawNew.length + rawEarlier.length;
  const ackPendingCount = [...rawNew, ...rawEarlier].filter(
    (b) => b.requiresAcknowledgement && !isAcknowledged(b)
  ).length;
  const ackDoneCount = [...rawNew, ...rawEarlier].filter(isAcknowledged).length;

  const searchTerms = normalizeBriefingSearch(query).trim().split(/\s+/).filter(Boolean);
  const matches = (b: ParticipantBriefing, isNew: boolean) => {
    if (filter === 'unread' && !isNew) return false;
    if (filter === 'ack_pending' && !(b.requiresAcknowledgement && !isAcknowledged(b))) return false;
    if (filter === 'acknowledged' && !isAcknowledged(b)) return false;
    if (!searchTerms.length) return true;
    const searchable = normalizeBriefingSearch(`${b.injectNumber} ${b.title} ${b.content ?? ''}`);
    return searchTerms.every(term => searchable.includes(term));
  };

  const newBriefings = rawNew.filter((b) => matches(b, true));
  const earlierBriefings = rawEarlier.filter((b) => matches(b, false));
  const noVisibleBriefings = newBriefings.length === 0 && earlierBriefings.length === 0;
  const linkedVisible = linkedDelivery !== null && [...newBriefings, ...earlierBriefings].some(b => b.deliveryId === linkedDelivery);
  const linkedUnavailable = linkedDelivery !== null && briefingsData !== null && !accessDenied && !loadError && !loading
    && ![...rawNew, ...rawEarlier].some(b => b.deliveryId === linkedDelivery);
  useEffect(() => {
    if (linkedDelivery === null) lastFocusedDelivery.current = null;
    if (!linkedVisible || loadError || loading || lastFocusedDelivery.current === linkedDelivery || !linkedHeading.current) return;
    linkedHeading.current.focus();
    lastFocusedDelivery.current = linkedDelivery;
  }, [linkedDelivery, linkedVisible, loadError, loading]);


  return (
    <AppShell
      breadcrumbs={[
        {
          label: tr('Operace', 'Operations', 'Einsatz', 'Operacja'),
          href: `/events/${eventId}/my-work`,
        },
        { label: tr('Briefingy', 'Briefings', 'Briefings', 'Odprawy') },
      ]}
      title={tr('Briefingy', 'Operational briefings', 'Operative Briefings', 'Odprawy operacyjne')}
      actions={
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Link
            href={`/events/${eventId}/briefings/print`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-secondary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}
          >
            <Printer size={13} /> {tr('Tisk / PDF', 'Print / PDF', 'Druck / PDF', 'Druk / PDF')}
          </Link>
          <button
            type="button"
            onClick={() => void loadBriefings()}
            className="btn btn-secondary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            {t('action.refresh')}
          </button>
        </div>
      }
    >
      <div className={styles.page}>
        {readOnly && (
          <p role="status" className={styles.previewNote}>
            {tr(
              'Náhled pouze pro čtení. Označení přečtení a potvrzení přijetí jsou zakázány.',
              'Read-only preview. Marking read and acknowledging receipt are disabled.',
              'Schreibgeschützte Vorschau. Lese- und Empfangsbestätigungen sind deaktiviert.',
              'Podgląd tylko do odczytu. Oznaczanie przeczytania i potwierdzanie odbioru są wyłączone.'
            )}
          </p>
        )}

        {actionError && <p role="alert" className={styles.alertBox}>{actionError}</p>}

        {linkedUnavailable && <p role="status" className={styles.previewNote}>
          {tr(
            'Briefing z odkazu není v tomto přehledu dostupný.',
            'The linked briefing is not available in this list.',
            'Das verlinkte Briefing ist in dieser Übersicht nicht verfügbar.',
            'Odprawa z odnośnika nie jest dostępna na tej liście.'
          )}
        </p>}

        {loadError && briefingsData && (
          <div role="alert" className={styles.alertBox}>
            <span>
              {tr(
                'Aktualizace se nezdařila:',
                'Could not update briefings:',
                'Aktualisierung fehlgeschlagen:',
                'Aktualizacja nie powiodła się:'
              )}{' '}
              {loadError}{' '}
              {noVisibleBriefings
                ? tr(
                    'Teď nelze ověřit, zda jsou v tomto zobrazení nové briefingy.',
                    'New briefings for this view cannot be checked right now.',
                    'Neue Briefings für diese Ansicht können gerade nicht geprüft werden.',
                    'Nie można teraz sprawdzić, czy w tym widoku są nowe odprawy.'
                  )
                : tr(
                    'Zobrazeny jsou briefingy z posledního úspěšného načtení.',
                    'Showing briefings from the last successful refresh.',
                    'Angezeigt werden Briefings der letzten erfolgreichen Aktualisierung.',
                    'Wyświetlono odprawy z ostatniego udanego odświeżenia.'
                  )}
            </span>
            <button type="button" onClick={() => void loadBriefings()} disabled={loading} className="btn btn-secondary">
              {tr('Zkusit znovu', 'Retry', 'Erneut versuchen', 'Spróbuj ponownie')}
            </button>
          </div>
        )}

        {allCount > 0 && (
          <div className={styles.toolbar}>
            <div
              className={styles.filters}
              role="group"
              aria-label={tr('Filtr briefingů', 'Filter briefings', 'Briefings filtern', 'Filtruj odprawy')}
            >
              <button
                type="button"
                className={styles.filterBtn}
                aria-pressed={filter === 'all'}
                onClick={() => setFilter('all')}
              >
                {tr('Vše', 'All', 'Alle', 'Wszystkie')} ({allCount})
              </button>
              <button
                type="button"
                className={styles.filterBtn}
                aria-pressed={filter === 'unread'}
                onClick={() => setFilter('unread')}
              >
                {tr('Nepřečtené', 'Unread', 'Ungelesen', 'Nieprzeczytane')} ({rawNew.length})
              </button>
              <button
                type="button"
                className={styles.filterBtn}
                aria-pressed={filter === 'ack_pending'}
                onClick={() => setFilter('ack_pending')}
              >
                {tr('Čeká na potvrzení', 'Needs acknowledgement', 'Bestätigung offen', 'Do potwierdzenia')} ({ackPendingCount})
              </button>
              <button
                type="button"
                className={styles.filterBtn}
                aria-pressed={filter === 'acknowledged'}
                onClick={() => setFilter('acknowledged')}
              >
                {tr('Potvrzené', 'Acknowledged', 'Bestätigt', 'Potwierdzone')} ({ackDoneCount})
              </button>
            </div>
            <div className={styles.searchGroup}>
              <input
                type="search"
                className={styles.searchInput}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label={tr('Hledat v briefinzích', 'Search briefings', 'Briefings durchsuchen', 'Szukaj w odprawach')}
                placeholder={tr('Hledat podle kódu nebo textu…', 'Search by code or text…', 'Nach Code oder Text suchen…', 'Szukaj po kodzie lub treści…')}
              />
              {lastUpdatedAt && (
                <span className={styles.freshMeta}>
                  {tr('Aktualizováno', 'Updated', 'Aktualisiert', 'Zaktualizowano')}:{' '}
                  <time dateTime={lastUpdatedAt}>{formatTime(lastUpdatedAt)}</time>
                </span>
              )}
            </div>
          </div>
        )}

        {loading && !briefingsData ? (
          <LoadingState
            message={tr(
              'Načítám briefingy…',
              'Loading briefings…',
              'Briefings werden geladen…',
              'Wczytywanie odpraw…'
            )}
          />
        ) : accessDenied ? (
          <ErrorState message={tr(
            'Briefingy této operace pro vás nejsou dostupné.',
            'Briefings for this operation are not available to you.',
            'Die Briefings für diesen Einsatz stehen Ihnen nicht zur Verfügung.',
            'Odprawy tej operacji nie są dla Ciebie dostępne.'
          )} />
        ) : loadError && !briefingsData ? (
          <ErrorState message={loadError} onRetry={() => void loadBriefings()} />
        ) : loadError && noVisibleBriefings ? null : allCount === 0 ? (
          <EmptyState
            title={tr('Žádné briefingy', 'No briefings', 'Keine Briefings', 'Brak odpraw')}
            description={tr(
              'Vašemu týmu zatím nebyly doručeny žádné briefingy.',
              'No briefings have been delivered to your unit yet.',
              'Ihr Team hat noch keine Briefings erhalten.',
              'Twój zespół nie otrzymał jeszcze odpraw.'
            )}
          />
        ) : noVisibleBriefings ? (
          <EmptyState
            title={tr('Žádné odpovídající briefingy', 'No matching briefings', 'Keine passenden Briefings', 'Brak pasujących odpraw')}
            description={tr('Zkuste upravit filtr nebo hledaný výraz.', 'Try adjusting the filter or search query.', 'Passen Sie Filter oder Suchbegriff an.', 'Zmień filtr lub wyszukiwaną frazę.')}
            actionLabel={searchTerms.length
              ? tr('Vymazat hledání', 'Clear search', 'Suche löschen', 'Wyczyść wyszukiwanie')
              : tr('Zrušit filtr', 'Clear filter', 'Filter zurücksetzen', 'Wyczyść filtr')}
            onAction={() => {
              if (searchTerms.length) setQuery('');
              else setFilter('all');
            }}
          />
        ) : (
          <>
            {newBriefings.length > 0 && (
              <section className={styles.section}>
                <div className={styles.sectionHeader}>
                  <span className={styles.dotNew} aria-hidden="true" />
                  <span>
                    {tr('Nové a nepřečtené', 'New / unread', 'Neu / ungelesen', 'Nowe / nieprzeczytane')}{' '}
                    ({newBriefings.length})
                  </span>
                </div>
                {newBriefings.map((b) => (
                  <BriefingItemCard
                    key={b.deliveryId}
                    briefing={b}
                    linkedHeading={b.deliveryId === linkedDelivery ? linkedHeading : undefined}
                    eventId={eventId}
                    isNew
                    readOnly={readOnly}
                    acknowledged={isAcknowledged(b)}
                    actionsDisabled={loading || loadError !== null || action !== null}
                    activeAction={action?.deliveryId === b.deliveryId ? action.kind : null}
                    onMarkRead={() => void runBriefingAction(b.deliveryId, 'read')}
                    onAcknowledge={() => void runBriefingAction(b.deliveryId, 'acknowledge')}
                  />
                ))}
              </section>
            )}

            {earlierBriefings.length > 0 && (
              <section className={styles.section}>
                <div className={styles.sectionHeader}>
                  <span className={styles.dotEarlier} aria-hidden="true" />
                  <span>
                    {tr('Dříve doručené', 'Earlier deliveries', 'Frühere Zustellungen', 'Wcześniejsze dostawy')}{' '}
                    ({earlierBriefings.length})
                  </span>
                </div>
                {earlierBriefings.map((b) => (
                  <BriefingItemCard
                    key={b.deliveryId}
                    briefing={b}
                    linkedHeading={b.deliveryId === linkedDelivery ? linkedHeading : undefined}
                    eventId={eventId}
                    isNew={false}
                    readOnly={readOnly}
                    acknowledged={isAcknowledged(b)}
                    actionsDisabled={loading || loadError !== null || action !== null}
                    activeAction={action?.deliveryId === b.deliveryId ? action.kind : null}
                    onMarkRead={() => void runBriefingAction(b.deliveryId, 'read')}
                    onAcknowledge={() => void runBriefingAction(b.deliveryId, 'acknowledge')}
                  />
                ))}
              </section>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}

function BriefingItemCard({
  briefing,
  linkedHeading,
  eventId,
  isNew,
  readOnly,
  acknowledged,
  actionsDisabled,
  activeAction,
  onMarkRead,
  onAcknowledge,
}: {
  briefing: ParticipantBriefing;
  linkedHeading?: React.Ref<HTMLHeadingElement>;
  eventId: string;
  isNew: boolean;
  readOnly: boolean;
  acknowledged: boolean;
  actionsDisabled: boolean;
  activeAction: ReceiptKind | null;
  onMarkRead: () => void;
  onAcknowledge: () => void;
}) {
  const { formatTime, locale } = usePreferences();
  const tr = (c: string, e: string, d: string, p: string) =>
    locale === 'cs' ? c : locale === 'de' ? d : locale === 'pl' ? p : e;
  const timeStr = formatTime(briefing.deliveredAt);

  return (
    <article className={styles.card} data-new={isNew} data-linked={Boolean(linkedHeading)}>
      <div className={styles.cardTop}>
        <div className={styles.metaRow}>
          <span className={styles.time}>{timeStr}</span>
          <RecordIdentifier code={briefing.injectNumber} />
          {isNew && (
            <span className={styles.pillNew}>{tr('NOVÉ', 'NEW', 'NEU', 'NOWE')}</span>
          )}
          {briefing.requiresAcknowledgement && (
            <span className={acknowledged ? styles.pillAckDone : styles.pillAckPending}>
              {acknowledged
                ? tr('POTVRZENO', 'ACKNOWLEDGED', 'BESTÄTIGT', 'POTWIERDZONE')
                : tr(
                    'VYŽADUJE POTVRZENÍ',
                    'ACKNOWLEDGEMENT REQUIRED',
                    'BESTÄTIGUNG ERFORDERLICH',
                    'WYMAGA POTWIERDZENIA'
                  )}
            </span>
          )}
        </div>

        {!readOnly && (
          <div className={styles.cardActions}>
            {briefing.requiresAcknowledgement && !acknowledged && (
              <button
                type="button"
                disabled={actionsDisabled}
                onClick={onAcknowledge}
                className="btn btn-primary"
              >
                {activeAction === 'acknowledge'
                  ? tr('Potvrzuji…', 'Acknowledging…', 'Bestätigen…', 'Potwierdzanie…')
                  : tr('Potvrdit přijetí', 'Acknowledge receipt', 'Empfang bestätigen', 'Potwierdź odbiór')}
              </button>
            )}

            {isNew && (
              <button
                type="button"
                disabled={actionsDisabled}
                onClick={onMarkRead}
                className="btn btn-secondary"
              >
                {activeAction === 'read'
                  ? tr('Označuji…', 'Marking read…', 'Wird markiert…', 'Oznaczanie…')
                  : tr('Označit za přečtené', 'Mark read', 'Als gelesen markieren', 'Oznacz jako przeczytane')}
              </button>
            )}
          </div>
        )}
      </div>

      <h3 className={styles.cardTitle} ref={linkedHeading} tabIndex={linkedHeading ? -1 : undefined}>{briefing.title}</h3>
      {linkedHeading && <p className={styles.linkedNote}>{tr(
        'Otevřeno z oznámení', 'Opened from a notification', 'Aus einer Benachrichtigung geöffnet', 'Otwarto z powiadomienia'
      )}</p>}

      {briefing.content && <p className={styles.cardBody}>{briefing.content}</p>}

      {briefing.disclosedResources && briefing.disclosedResources.length > 0 && (
        <div className={styles.resources}>
          <span className={styles.resourcesLabel}>
            {tr(
              'Zpřístupněné důkazy a podklady',
              'Disclosed evidence and resources',
              'Freigegebene Beweise und Unterlagen',
              'Udostępnione dowody i materiały'
            )}
          </span>
          <div className={styles.resourceLinks}>
            {briefing.disclosedResources.map((res) => (
              <Link
                key={res.resourceId}
                href={resourceHref(eventId, res.resourceType, res.resourceId)}
                className={styles.resourceLink}
              >
                <ExternalLink size={11} aria-hidden="true" />{' '}
                {res.identifier ??
                  tr(
                    'Zpřístupněný záznam',
                    'Disclosed record',
                    'Freigegebener Datensatz',
                    'Udostępniony zapis'
                  )}
              </Link>
            ))}
          </div>
        </div>
      )}
    </article>
  );
}
