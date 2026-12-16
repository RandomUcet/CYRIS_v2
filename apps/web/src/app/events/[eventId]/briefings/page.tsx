'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { AppShell } from '@/components/layout/AppShell';
import { RecordIdentifier } from '@/components/common/Badges';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { useEvent } from '@/contexts/EventContext';
import { useServiceReadOnly } from '@/hooks/useServiceStatus';
import { canReleaseNow, term } from '../scenario/control/run-sheet';
import { usePreferences } from '@/contexts/PreferencesContext';
import { arePayloadsStructurallyEqual, startScopedPoller, type ScopedPoller } from '@/lib/runtime-polling';
import { RefreshCw, ExternalLink, Printer, Plus, X } from 'lucide-react';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import { useUnsavedDraft } from '@/hooks/useUnsavedDraft';
import {
  ParticipantBriefingsListResponseSchema,
  type CreateScenarioInjectInput,
  type ParticipantBriefingsListResponse,
  type ParticipantBriefing,
  type ScenarioInjectResponse,
} from '@cyris/contracts';
import styles from './Briefings.module.css';

type ReceiptKind = 'read' | 'acknowledge';

type BriefingFilter = 'all' | 'unread' | 'ack_pending' | 'acknowledged';

type DeliveryMode = 'IMMEDIATE' | 'SCHEDULED' | 'QUEUE';

type BriefingDraft = {
  title: string;
  content: string;
  priority: 'LOW' | 'NORMAL' | 'HIGH' | 'CRITICAL';
  targetType: 'EVENT' | 'UNIT';
  targetUnitId: string;
  requiresAcknowledgement: boolean;
  deliveryMode: DeliveryMode;
  scheduledAt: string;
};

const EMPTY_BRIEFING_DRAFT: BriefingDraft = {
  title: '',
  content: '',
  priority: 'NORMAL',
  targetType: 'EVENT',
  targetUnitId: '',
  requiresAcknowledgement: false,
  deliveryMode: 'IMMEDIATE',
  scheduledAt: '',
};

function normalizeBriefingSearch(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ł/g, 'l').replace(/ß/g, 'ss');
}

// The organizer queue handles messages without additional scenario effects.
function isSimpleDispatch(inject: ScenarioInjectResponse) {
  return Boolean(inject.participantTitle && inject.participantContent) &&
    ['MANUAL', 'SCHEDULED_TIME'].includes(inject.triggerType) &&
    inject.dependencies.length === 0 && inject.conditions.length === 0 && inject.actions.length === 0 &&
    inject.targets.length > 0;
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
  const { currentUser, viewAs, loading } = useAuth();
  if (loading) return <AppShell><LoadingState /></AppShell>;
  const scope = JSON.stringify([eventId, currentUser?.user.id, viewAs?.id,
    currentUser?.memberships.find(m => m.eventId === eventId)?.permissions, currentUser?.platformPermissions]);
  return <ScopedBriefings key={scope} eventId={eventId} />;
}

function ScopedBriefings({ eventId }: { eventId: string }) {
  const { locale, t, formatTime } = usePreferences();
  const linkedDelivery = useSearchParams().get('delivery');
  const linkedHeading = useRef<HTMLHeadingElement>(null);
  const lastFocusedDelivery = useRef<string | null>(null);
  const { currentUser, viewAs, hasPermission, previewInvalid } = useAuth();
  const { currentEvent } = useEvent();
  const scenarioReadOnly = useServiceReadOnly('scenario');
  const readOnly = Boolean(viewAs) || previewInvalid;
  const event = currentEvent?.id === eventId ? currentEvent : null;
  const writable = !readOnly && !scenarioReadOnly && event?.status !== 'CLOSED' && event?.status !== 'ARCHIVED';
  const canReadDispatches = !readOnly && hasPermission('scenario.read', eventId);
  const canCreateBriefing = writable && hasPermission('scenario.manage', eventId);
  const canPublishBriefing = writable && hasPermission('scenario.release', eventId);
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
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createStatus, setCreateStatus] = useState<string | null>(null);
  const [teams, setTeams] = useState<Array<{ id: string; name: string }>>([]);
  const [draft, setDraft] = useState<BriefingDraft>(EMPTY_BRIEFING_DRAFT);
  const [dispatches, setDispatches] = useState<ScenarioInjectResponse[] | null>(null);
  const [dispatchError, setDispatchError] = useState('');
  const [dispatchLoading, setDispatchLoading] = useState(false);
  const [dispatchBusy, setDispatchBusy] = useState(false);
  const [showDispatchHistory, setShowDispatchHistory] = useState(false);
  const dispatchRequest = useRef(0);
  const dispatchLock = useRef(false);
  const loadDispatches = useCallback(async () => {
    const request = ++dispatchRequest.current;
    if (!canReadDispatches) {
      setDispatches(null);
      setDispatchError('');
      setDispatchLoading(false);
      return;
    }
    setDispatchLoading(true);
    setDispatchError('');
    try {
      const result = await apiClient.listScenarioInjects(eventId);
      if (request !== dispatchRequest.current) return;
      if (!result.ok || !Array.isArray(result.data)) throw new Error('Dispatch list unavailable');
      setDispatches(result.data.filter(inject => inject.eventId === eventId && isSimpleDispatch(inject)));
    } catch {
      if (request === dispatchRequest.current) {
        setDispatches(null);
        setDispatchError(trRef.current('Frontu zpráv se nepodařilo načíst.', 'Could not load the message queue.', 'Nachrichtenwarteschlange konnte nicht geladen werden.', 'Nie udało się wczytać kolejki wiadomości.'));
      }
    } finally {
      if (request === dispatchRequest.current) setDispatchLoading(false);
    }
  }, [eventId, canReadDispatches]);

  useEffect(() => {
    void loadDispatches();
    return () => { dispatchRequest.current++; };
  }, [loadDispatches]);

  const { hasRestoredDraft, clearDraft } = useUnsavedDraft<BriefingDraft>({
    storageKey: canCreateBriefing && currentUser?.user.id ? `briefing-create:${eventId}:${currentUser.user.id}` : '',
    value: draft,
    isDirty: Boolean(draft.title.trim() || draft.content.trim()),
    onRestore: (saved) => {
      const legacy = saved as Partial<BriefingDraft> & { publishNow?: boolean };
      const restoredMode: DeliveryMode =
        legacy.deliveryMode ?? (legacy.publishNow === false ? 'QUEUE' : 'IMMEDIATE');
      setDraft({ ...EMPTY_BRIEFING_DRAFT, ...saved, deliveryMode: restoredMode });
    },
  });

  useDialogAccessibility(createOpen, () => {
    if (!creating) setCreateOpen(false);
  });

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

  useEffect(() => {
    if (!createOpen || !canCreateBriefing) return;
    let cancelled = false;
    void apiClient.getEventUnits(eventId).then((res) => {
      if (!cancelled && res.ok && Array.isArray(res.data)) {
        setTeams(
          res.data
            .filter((unit): unit is { id: string; name: string } => Boolean(unit?.id && unit?.name))
            .map((unit) => ({ id: unit.id, name: unit.name }))
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [createOpen, canCreateBriefing, eventId]);

  const handleCreateBriefing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreateBriefing || creating) return;
    const title = draft.title.trim();
    const content = draft.content.trim();
    if (!title || !content) {
      setCreateError(
        tr(
          'Vyplňte název i obsah briefingu.',
          'Please enter both briefing title and message.',
          'Bitte Titel und Inhalt des Briefings ausfüllen.',
          'Proszę podać tytuł i treść odprawy.'
        )
      );
      return;
    }
    if (draft.targetType === 'UNIT' && !draft.targetUnitId) {
      setCreateError(
        tr(
          'Vyberte cílový tým.',
          'Please select a target team.',
          'Bitte ein Zielteam auswählen.',
          'Proszę wybrać zespół docelowy.'
        )
      );
      return;
    }

    const effectiveMode: DeliveryMode = !canPublishBriefing ? 'QUEUE' : draft.deliveryMode;
    let scheduledIso: string | undefined;
    if (effectiveMode === 'SCHEDULED') {
      const parsedMs = Date.parse(draft.scheduledAt);
      if (!draft.scheduledAt || !Number.isFinite(parsedMs)) {
        setCreateError(
          tr(
            'Vyberte platný čas plánovaného doručení.',
            'Please choose a valid scheduled delivery time.',
            'Bitte eine gültige geplante Zustellzeit angeben.',
            'Proszę wybrać prawidłowy czas zaplanowanego dostarczenia.'
          )
        );
        return;
      }
      scheduledIso = new Date(parsedMs).toISOString();
    }

    setCreating(true);
    setCreateError(null);
    setActionError(null);
    setCreateStatus(null);
    try {
      const payload: CreateScenarioInjectInput = {
        title,
        controllerSummary: content,
        participantTitle: title,
        participantContent: content,
        priority: draft.priority,
        triggerType: effectiveMode === 'SCHEDULED' ? 'SCHEDULED_TIME' : 'MANUAL',
        releasePolicy: effectiveMode === 'SCHEDULED' ? 'AUTO_RELEASE' : 'MANUAL_CONFIRMATION',
        conditionLogic: 'ALL',
        scheduledAt: scheduledIso ?? null,
        requiresAcknowledgement: draft.requiresAcknowledgement,
        dependencies: [],
        conditions: [],
        actions: [],
        targets:
          draft.targetType === 'UNIT'
            ? [{ targetType: 'UNIT', targetUnitId: draft.targetUnitId }]
            : [{ targetType: 'EVENT' }],
      };
      const created = await apiClient.createScenarioInject(eventId, payload);
      if (!mountedRef.current) return;
      if (!created.ok || !created.data) {
        setCreateError(
          created.error ||
            tr(
              'Briefing se nepodařilo vytvořit.',
              'Could not create briefing.',
              'Briefing konnte nicht erstellt werden.',
              'Nie udało się utworzyć odprawy.'
            )
        );
        return;
      }

      // Creation has committed. Do not retain a create draft or create a
      // second inject if the subsequent release request fails or is ambiguous.
      clearDraft();
      setDraft(EMPTY_BRIEFING_DRAFT);
      setCreateOpen(false);
      if (effectiveMode === 'IMMEDIATE') {
        const released = await apiClient.releaseScenarioInject(eventId, created.data.id).catch(() => null);
        if (!mountedRef.current) return;
        if (!released?.ok) {
          setActionError(
            tr(
              `Briefing ${created.data.injectNumber} byl připraven, ale rozeslání selhalo: ${released?.error || ''}`,
              `Briefing ${created.data.injectNumber} was saved, but release failed: ${released?.error || ''}`,
              `Briefing ${created.data.injectNumber} wurde vorbereitet, aber die Freigabe schlug fehl: ${released?.error || ''}`,
              `Odprawa ${created.data.injectNumber} została zapisana, ale wysyłka nie powiodła się: ${released?.error || ''}`
            ).trim()
          );
          await Promise.all([loadBriefings(true), loadDispatches()]);
          return;
        }
        setCreateStatus(
          tr(
            `Briefing ${created.data.injectNumber} byl vytvořen a doručen vybraným příjemcům.`,
            `Briefing ${created.data.injectNumber} was created and delivered to the selected recipients.`,
            `Briefing ${created.data.injectNumber} wurde erstellt und an die ausgewählten Empfänger zugestellt.`,
            `Odprawa ${created.data.injectNumber} została utworzona i dostarczona wybranym odbiorcom.`
          )
        );
      } else if (effectiveMode === 'SCHEDULED') {
        setCreateStatus(
          tr(
            `Briefing ${created.data.injectNumber} byl naplánován k automatickému doručení (${formatTime(scheduledIso!)}).`,
            `Briefing ${created.data.injectNumber} is scheduled for automatic delivery (${formatTime(scheduledIso!)}).`,
            `Briefing ${created.data.injectNumber} ist zur automatischen Zustellung geplant (${formatTime(scheduledIso!)}).`,
            `Odprawa ${created.data.injectNumber} została zaplanowana do automatycznego dostarczenia (${formatTime(scheduledIso!)}).`
          )
        );
      } else {
        setCreateStatus(
          tr(
            `Briefing ${created.data.injectNumber} byl připraven k rozeslání ve scénáři.`,
            `Briefing ${created.data.injectNumber} is queued ready for release in Scenario Studio.`,
            `Briefing ${created.data.injectNumber} steht im Szenario-Studio zur Freigabe bereit.`,
            `Odprawa ${created.data.injectNumber} jest gotowa do publikacji w studiu scenariuszy.`
          )
        );
      }
      await Promise.all([loadBriefings(true), loadDispatches()]);
    } catch {
      if (mountedRef.current) {
        setCreateError(
          tr(
            'Chyba spojení při vytváření briefingu.',
            'Connection error while creating briefing.',
            'Verbindungsfehler beim Erstellen des Briefings.',
            'Błąd połączenia podczas tworzenia odprawy.'
          )
        );
      }
    } finally {
      if (mountedRef.current) setCreating(false);
    }
  };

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

  const runDispatchAction = async (item: ScenarioInjectResponse, kind: 'release' | 'cancel') => {
    if (!canReadDispatches || dispatchLoading || dispatchLock.current || item.designReadOnly ||
        (kind === 'release' ? !canPublishBriefing : !canCreateBriefing)) return;
    const prompt = kind === 'release'
      ? tr('Doručit zprávu vybraným příjemcům?', 'Deliver the message to the selected audience?', 'Nachricht an die ausgewählten Empfänger zustellen?', 'Dostarczyć wiadomość wybranym odbiorcom?')
      : tr('Zrušit dosud nedoručenou zprávu?', 'Cancel this undelivered message?', 'Noch nicht zugestellte Nachricht abbrechen?', 'Anulować niedostarczoną wiadomość?');
    if (!window.confirm(item.injectNumber + ' — ' + item.title + '\n' + prompt)) return;
    dispatchLock.current = true;
    setDispatchBusy(true);
    setActionError(null);
    try {
      const fresh = await apiClient.getScenarioInject(eventId, item.id);
      if (!mountedRef.current) return;
      const inject = fresh.data;
      if (!fresh.ok || !inject || inject.eventId !== eventId || !isSimpleDispatch(inject) || inject.designReadOnly ||
          inject.updatedAt !== item.updatedAt || ['RELEASED', 'CANCELLED'].includes(inject.status) ||
          (kind === 'release' && !canReleaseNow(inject))) {
        throw new Error('Dispatch changed');
      }
      const result = kind === 'release'
        ? await apiClient.releaseScenarioInject(eventId, inject.id)
        : await apiClient.cancelScenarioInject(eventId, inject.id);
      if (!result.ok) throw new Error('Dispatch action failed');
      if (mountedRef.current) setCreateStatus(inject.injectNumber + ' · ' +
        (kind === 'release'
          ? tr('Doručeno', 'Delivered', 'Zugestellt', 'Dostarczono')
          : tr('Zrušeno', 'Cancelled', 'Abgebrochen', 'Anulowano')));
    } catch {
      if (mountedRef.current) setActionError(tr(
        'Akci nelze potvrdit. Zkontrolujte aktuální stav před dalším pokusem.',
        'Could not confirm the action. Check the current status before retrying.',
        'Aktion konnte nicht bestätigt werden. Prüfen Sie vor einem erneuten Versuch den aktuellen Status.',
        'Nie udało się potwierdzić akcji. Przed ponowną próbą sprawdź aktualny stan.'));
    } finally {
      if (mountedRef.current) {
        await Promise.all([loadDispatches(), loadBriefings(true)]);
        if (mountedRef.current) setDispatchBusy(false);
      }
      dispatchLock.current = false;
    }
  };

  const visibleDispatches = (dispatches ?? []).filter(item =>
    showDispatchHistory || !['RELEASED', 'CANCELLED'].includes(item.status));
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
          {canCreateBriefing && (
            <button
              type="button"
              onClick={() => {
                setCreateError(null);
                setCreateOpen(true);
              }}
              className="btn btn-primary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}
            >
              <Plus size={13} />
              {tr('Nový briefing', 'New briefing', 'Neues Briefing', 'Nowa odprawa')}
            </button>
          )}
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
            onClick={() => void Promise.all([loadBriefings(), loadDispatches()])}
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

        {createStatus && <p role="status" className={styles.previewNote}>{createStatus}</p>}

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

        {canReadDispatches && (
          <section className={styles.card} aria-label={tr('Fronta zpráv režie', 'Controller message queue', 'Nachrichtenwarteschlange der Leitung', 'Kolejka wiadomości kierownictwa')}>
            <div className={styles.cardTop}>
              <h2 className={styles.cardTitle}>{tr('Fronta zpráv režie', 'Controller message queue', 'Nachrichtenwarteschlange der Leitung', 'Kolejka wiadomości kierownictwa')}</h2>
              <div className={styles.cardActions}>
                <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input type="checkbox" checked={showDispatchHistory} onChange={e => setShowDispatchHistory(e.target.checked)} />
                  {tr('Včetně historie', 'Include history', 'Mit Verlauf', 'Z historią')}
                </label>
                <Link className="btn btn-secondary" href={`/events/${eventId}/scenario/control`}>
                  {tr('Řízení scénáře', 'Scenario control', 'Szenariosteuerung', 'Sterowanie scenariuszem')}
                </Link>
              </div>
            </div>
            <p className={styles.cardBody}>{tr(
              'Jednoduché scénářové zprávy bez dalších akcí. Složitější vstupy upravujte v řízení scénáře.',
              'Simple scenario messages without additional effects. Manage complex injects in Scenario Control.',
              'Einfache Szenarionachrichten ohne zusätzliche Aktionen. Komplexe Einspielungen werden in der Szenariosteuerung verwaltet.',
              'Proste wiadomości scenariusza bez dodatkowych akcji. Złożone zdarzenia obsługuj w sterowaniu scenariuszem.')}</p>
            {dispatchLoading ? <p role="status">{tr('Načítám…', 'Loading…', 'Wird geladen…', 'Wczytywanie…')}</p> : dispatchError ? (
              <div role="alert" className={styles.alertBox}>
                <span>{dispatchError}</span>
                <button type="button" className="btn btn-secondary" disabled={dispatchBusy}
                  onClick={() => void loadDispatches()}>{tr('Zkusit znovu načíst frontu', 'Retry message queue', 'Nachrichtenwarteschlange erneut laden', 'Ponownie wczytaj kolejkę')}</button>
              </div>
            ) : visibleDispatches.length === 0 ? (
              <p className={styles.cardBody}>{tr('Žádné zprávy v tomto pohledu.', 'No messages in this view.', 'Keine Nachrichten in dieser Ansicht.', 'Brak wiadomości w tym widoku.')}</p>
            ) : visibleDispatches.map(item => {
              const terminal = ['RELEASED', 'CANCELLED'].includes(item.status);
              const audience = item.targets.map(target => target.targetType === 'EVENT'
                ? term('EVENT', (c, e) => tr(c, e, e, e), locale)
                : target.targetType === 'UNIT'
                  ? target.unitName || term('UNIT', (c, e) => tr(c, e, e, e), locale)
                  : target.userFullName || term('USER', (c, e) => tr(c, e, e, e), locale)).join(', ');
              return <div key={item.id} className={styles.resources}>
                <div className={styles.cardTop}>
                  <div className={styles.metaRow}>
                    <RecordIdentifier id={item.injectNumber} prefix="" />
                    <strong style={{ overflowWrap: 'anywhere' }}>{item.participantTitle || item.title}</strong>
                    <span className={styles.time}>{term(item.status, (c, e) => tr(c, e, e, e), locale)}</span>
                  </div>
                  <div className={styles.cardActions}>
                    {!terminal && !item.designReadOnly && canPublishBriefing && canReleaseNow(item) && (
                      <button type="button" className="btn btn-primary" disabled={dispatchBusy}
                        onClick={() => void runDispatchAction(item, 'release')}>{tr('Doručit', 'Deliver', 'Zustellen', 'Dostarcz')}</button>
                    )}
                    {!terminal && !item.designReadOnly && canCreateBriefing && (
                      <button type="button" className="btn btn-secondary" disabled={dispatchBusy}
                        onClick={() => void runDispatchAction(item, 'cancel')}>{tr('Zrušit', 'Cancel', 'Abbrechen', 'Anuluj')}</button>
                    )}
                  </div>
                </div>
                <div className={styles.time}>{audience}{item.scheduledAt ? ' · ' + tr('Scénářový čas', 'Scenario time', 'Szenariozeit', 'Czas scenariusza') + ': ' + formatTime(item.scheduledAt) : ''}</div>
                <details><summary style={{ fontSize: 12, cursor: 'pointer' }}>{tr('Obsah zprávy', 'Message content', 'Nachrichteninhalt', 'Treść wiadomości')}</summary><p className={styles.cardBody}>{item.participantContent}</p></details>
              </div>;
            })}
          </section>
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
      {createOpen && canCreateBriefing && (
        <div
          className="dialog-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget && !creating) setCreateOpen(false);
          }}
        >
          <div
            className="dialog-surface form-dialog-surface"
            role="dialog"
            aria-modal="true"
            aria-labelledby="briefing-create-title"
          >
            <form onSubmit={(e) => void handleCreateBriefing(e)}>
              <div className="dialog-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                <h2 id="briefing-create-title" style={{ margin: 0, fontSize: '15px', fontWeight: 700 }}>
                  {tr('Nový operativní briefing', 'New operational briefing', 'Neues operatives Briefing', 'Nowa odprawa operacyjna')}
                </h2>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => !creating && setCreateOpen(false)}
                  aria-label={tr('Zavřít', 'Close', 'Schließen', 'Zamknij')}
                  style={{ padding: '4px', minHeight: '28px' }}
                >
                  <X size={15} />
                </button>
              </div>
              <div className="dialog-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {hasRestoredDraft && (
                  <div className="draft-notice" role="status">
                    <span>
                      {tr(
                        'Obnoven rozpracovaný koncept briefingu.',
                        'Restored unsaved briefing draft.',
                        'Nicht gespeicherter Briefing-Entwurf wiederhergestellt.',
                        'Przywrócono niezapisany szkic odprawy.'
                      )}
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => {
                        clearDraft();
                        setDraft(EMPTY_BRIEFING_DRAFT);
                      }}
                      style={{ minHeight: '26px', fontSize: '11px', padding: '2px 8px' }}
                    >
                      {tr('Zahodit koncept', 'Discard draft', 'Entwurf verwerfen', 'Odrzuć szkic')}
                    </button>
                  </div>
                )}

                {createError && <p role="alert" className={styles.alertBox}>{createError}</p>}

                <div>
                  <label className="field-label" htmlFor="briefing-title-input">
                    {tr('Název briefingu', 'Briefing title', 'Briefing-Titel', 'Tytuł odprawy')}
                  </label>
                  <input
                    id="briefing-title-input"
                    type="text"
                    required
                    maxLength={255}
                    disabled={creating}
                    value={draft.title}
                    onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
                    placeholder={tr(
                      'Např. Zvýšená pohotovost perimetru',
                      'e.g. Elevated perimeter posture',
                      'z. B. Erhöhte Perimeter-Bereitschaft',
                      'np. Podwyższona gotowość obwodowa'
                    )}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' }}>
                  <div>
                    <label className="field-label" htmlFor="briefing-priority-select">
                      {tr('Priorita', 'Priority', 'Priorität', 'Priorytet')}
                    </label>
                    <select
                      id="briefing-priority-select"
                      disabled={creating}
                      value={draft.priority}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          priority: e.target.value as BriefingDraft['priority'],
                        }))
                      }
                    >
                      <option value="LOW">{tr('Nízká', 'Low', 'Niedrig', 'Niski')}</option>
                      <option value="NORMAL">{tr('Běžná', 'Normal', 'Normal', 'Normalny')}</option>
                      <option value="HIGH">{tr('Vysoká', 'High', 'Hoch', 'Wysoki')}</option>
                      <option value="CRITICAL">{tr('Kritická', 'Critical', 'Kritisch', 'Krytyczny')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="field-label" htmlFor="briefing-target-select">
                      {tr('Příjemci', 'Recipients', 'Empfänger', 'Odbiorcy')}
                    </label>
                    <select
                      id="briefing-target-select"
                      disabled={creating}
                      value={draft.targetType === 'EVENT' ? 'EVENT' : draft.targetUnitId}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === 'EVENT') {
                          setDraft((prev) => ({ ...prev, targetType: 'EVENT', targetUnitId: '' }));
                        } else {
                          setDraft((prev) => ({ ...prev, targetType: 'UNIT', targetUnitId: val }));
                        }
                      }}
                    >
                      <option value="EVENT">
                        {tr('Všechny zapojené týmy', 'All active teams', 'Alle aktiven Teams', 'Wszystkie aktywne zespoły')}
                      </option>
                      {teams.map((team) => (
                        <option key={team.id} value={team.id}>
                          {team.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="field-label" htmlFor="briefing-content-input">
                    {tr('Instrukce / obsah', 'Instructions / message', 'Anweisungen / Inhalt', 'Instrukcje / treść')}
                  </label>
                  <textarea
                    id="briefing-content-input"
                    rows={5}
                    required
                    disabled={creating}
                    value={draft.content}
                    onChange={(e) => setDraft((prev) => ({ ...prev, content: e.target.value }))}
                    placeholder={tr(
                      'Zadejte přesný text briefingu pro určené týmy…',
                      'Enter briefing instructions for the targeted teams…',
                      'Briefing-Anweisungen für die ausgewählten Teams eingeben…',
                      'Wprowadź instrukcje odprawy dla wybranych zespołów…'
                    )}
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '4px' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '12px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      disabled={creating}
                      checked={draft.requiresAcknowledgement}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, requiresAcknowledgement: e.target.checked }))
                      }
                    />
                    <span>
                      {tr(
                        'Vyžadovat potvrzení přijetí od týmů',
                        'Require receipt acknowledgement from teams',
                        'Empfangsbestätigung der Teams anfordern',
                        'Wymagaj potwierdzenia odbioru od zespołów'
                      )}
                    </span>
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' }}>
                    <div>
                      <label className="field-label" htmlFor="briefing-delivery-mode">
                        {tr('Způsob doručení', 'Delivery mode', 'Zustellmodus', 'Tryb dostarczenia')}
                      </label>
                      <select
                        id="briefing-delivery-mode"
                        disabled={creating}
                        value={!canPublishBriefing ? 'QUEUE' : draft.deliveryMode}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            deliveryMode: e.target.value as DeliveryMode,
                          }))
                        }
                      >
                        {canPublishBriefing && (
                          <option value="IMMEDIATE">
                            {tr('Doručit ihned', 'Deliver immediately', 'Sofort zustellen', 'Dostarcz natychmiast')}
                          </option>
                        )}
                        {canPublishBriefing && <option value="SCHEDULED">
                          {tr('Naplánovat podle času scénáře', 'Schedule at scenario time', 'Zur Szenariozeit planen', 'Zaplanuj w czasie scenariusza')}
                        </option>}
                        <option value="QUEUE">
                          {tr('Uložit do fronty scénáře', 'Queue in Scenario Studio', 'Im Szenario-Studio einreihen', 'Zapisz w scenariuszu')}
                        </option>
                      </select>
                    </div>
                    {canPublishBriefing && draft.deliveryMode === 'SCHEDULED' && (
                      <div>
                        <label className="field-label" htmlFor="briefing-scheduled-at">
                          {tr('Čas doručení', 'Scheduled time', 'Geplante Zeit', 'Zaplanowany czas')}
                        </label>
                        <input
                          id="briefing-scheduled-at"
                          type="datetime-local"
                          required
                          disabled={creating}
                          value={draft.scheduledAt}
                          onChange={(e) =>
                            setDraft((prev) => ({ ...prev, scheduledAt: e.target.value }))
                          }
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <div className="dialog-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={creating}
                  onClick={() => setCreateOpen(false)}
                >
                  {t('action.cancel')}
                </button>
                <button type="submit" className="btn btn-primary" disabled={creating}>
                  {creating
                    ? tr('Odesílám…', 'Sending…', 'Wird gesendet…', 'Wysyłanie…')
                    : draft.deliveryMode === 'IMMEDIATE' && canPublishBriefing
                      ? tr('Vytvořit a doručit', 'Create & deliver', 'Erstellen & zustellen', 'Utwórz i dostarcz')
                      : canPublishBriefing && draft.deliveryMode === 'SCHEDULED'
                        ? tr('Naplánovat briefing', 'Schedule briefing', 'Briefing planen', 'Zaplanuj odprawę')
                        : tr('Uložit do fronty scénáře', 'Queue in Scenario Studio', 'Im Szenario-Studio einreihen', 'Zapisz w scenariuszu')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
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
