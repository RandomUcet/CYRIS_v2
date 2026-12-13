'use client';

import React, { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { useParams } from 'next/navigation';
import type { ActivityEventItem } from '@cyris/contracts';
import { useAuth } from '@/contexts/AuthContext';
import { AppShell } from '@/components/layout/AppShell';
import { TimelineView } from '@/components/common/TimelineView';
import { FilterBar } from '@/components/common/FilterBar';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { usePreferences } from '@/contexts/PreferencesContext';
import { apiClient } from '@/lib/api-client';
import { Clock, RefreshCw } from 'lucide-react';
import { ExplainTimelineModal } from '@/components/intelligence/ExplainTimelineModal';

const TIMELINE_COPY = {
  cs: {
    ops: 'Operace',
    title: 'Časová osa operace',
    subtitle: 'Chronologický přehled operačních kroků, předávání důkazů, laboratorních výsledků a úkolů.',
    refresh: 'Obnovit',
    searchPlaceholder: 'Filtrovat události podle klíčového slova, důvodu, aktéra nebo záznamu…',
    typeLabel: 'Typ aktivity',
    all: 'Všechny aktivity',
    caseCreated: 'Spis založen',
    caseUpdated: 'Spis aktualizován',
    incidentReported: 'Incident nahlášen',
    incidentTriaged: 'Incident zatříděn',
    evidenceCreated: 'Důkaz zajištěn',
    evidenceTransferred: 'Důkaz předán',
    labRequested: 'Laboratorní požadavek',
    labCompleted: 'Laboratorní výsledek',
    labApproved: 'Laboratorní schválení',
    loading: 'Načítání časové osy…',
    emptyTitle: 'Časová osa operace je prázdná',
    emptyDescription: 'Zatím nebyly zaznamenány žádné operační aktivity.',
    loadError: 'Časovou osu se nepodařilo načíst.',
    loadOlder: 'Načíst starší události',
    olderError: 'Starší události se nepodařilo načíst.',
    emptyFiltered: 'Mezi načtenými událostmi není žádná shoda.',
    loadedMatches: 'Shody v načtených událostech',
    moreMatches: 'Ve starších událostech mohou být další shody.',
  },
  en: {
    ops: 'Operations',
    title: 'Operational Timeline',
    subtitle: 'Chronological record of operational actions, custody transfers, laboratory determinations, and taskings.',
    refresh: 'Refresh',
    searchPlaceholder: 'Filter activities by keyword, reason, actor, or affected record…',
    typeLabel: 'Activity Type',
    all: 'All Activities',
    caseCreated: 'Case Created',
    caseUpdated: 'Case Updated',
    incidentReported: 'Incident Reported',
    incidentTriaged: 'Incident Triaged',
    evidenceCreated: 'Evidence Secured',
    evidenceTransferred: 'Evidence Transferred',
    labRequested: 'Lab Requested',
    labCompleted: 'Lab Completed',
    labApproved: 'Lab Approved',
    loading: 'Loading chronological activity log…',
    emptyTitle: 'Operational timeline is empty',
    emptyDescription: 'No operational actions have been logged yet.',
    loadError: 'Failed to load operational timeline.',
    loadOlder: 'Load older activities',
    olderError: 'Older activities could not be loaded.',
    emptyFiltered: 'No matches among loaded activities.',
    loadedMatches: 'Matches in loaded activities',
    moreMatches: 'Older activities may contain more matches.',
  },
  de: {
    ops: 'Einsatz',
    title: 'Einsatz-Zeitachse',
    subtitle: 'Chronologische Übersicht über Einsatzmaßnahmen, Beweismittelübergaben, Laborergebnisse und Aufträge.',
    refresh: 'Aktualisieren',
    searchPlaceholder: 'Aktivitäten nach Stichwort, Grund, Akteur oder Datensatz filtern…',
    typeLabel: 'Aktivitätstyp',
    all: 'Alle Aktivitäten',
    caseCreated: 'Akte erstellt',
    caseUpdated: 'Akte aktualisiert',
    incidentReported: 'Vorfall gemeldet',
    incidentTriaged: 'Vorfall gesichtet',
    evidenceCreated: 'Beweismittel gesichert',
    evidenceTransferred: 'Beweismittel übergeben',
    labRequested: 'Labor angefordert',
    labCompleted: 'Labor abgeschlossen',
    labApproved: 'Labor freigegeben',
    loading: 'Chronologisches Protokoll wird geladen…',
    emptyTitle: 'Einsatz-Zeitachse ist leer',
    emptyDescription: 'Es wurden noch keine Einsatzaktivitäten protokolliert.',
    loadError: 'Zeitachse konnte nicht geladen werden.',
    loadOlder: 'Ältere Aktivitäten laden',
    olderError: 'Ältere Aktivitäten konnten nicht geladen werden.',
    emptyFiltered: 'Keine Treffer unter den geladenen Aktivitäten.',
    loadedMatches: 'Treffer in geladenen Aktivitäten',
    moreMatches: 'Ältere Aktivitäten können weitere Treffer enthalten.',
  },
  pl: {
    ops: 'Operacja',
    title: 'Oś czasu operacji',
    subtitle: 'Chronologiczny rejestr działań operacyjnych, przekazań dowodów, wyników laboratoryjnych i zadań.',
    refresh: 'Odśwież',
    searchPlaceholder: 'Filtruj zdarzenia po słowie kluczowym, powodzie, aktorze lub rekordzie…',
    typeLabel: 'Typ aktywności',
    all: 'Wszystkie aktywności',
    caseCreated: 'Sprawa utworzona',
    caseUpdated: 'Sprawa zaktualizowana',
    incidentReported: 'Incydent zgłoszony',
    incidentTriaged: 'Incydent zakwalifikowany',
    evidenceCreated: 'Dowód zabezpieczony',
    evidenceTransferred: 'Dowód przekazany',
    labRequested: 'Zlecenie laboratoryjne',
    labCompleted: 'Wynik laboratoryjny',
    labApproved: 'Zatwierdzenie laboratoryjne',
    loading: 'Ładowanie chronologicznego rejestru…',
    emptyTitle: 'Oś czasu operacji jest pusta',
    emptyDescription: 'Nie zarejestrowano jeszcze żadnych działań operacyjnych.',
    loadError: 'Nie udało się wczytać osi czasu.',
    loadOlder: 'Wczytaj starsze aktywności',
    olderError: 'Nie udało się wczytać starszych aktywności.',
    emptyFiltered: 'Brak wyników wśród wczytanych aktywności.',
    loadedMatches: 'Wyniki we wczytanych zdarzeniach',
    moreMatches: 'Starsze zdarzenia mogą zawierać kolejne wyniki.',
  },
} as const;

const foldTimelineSearch = (value: string) =>
  value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ł/g, 'l').replace(/ß/g, 'ss');

export default function EventTimelinePage() {
  const { eventId } = useParams<{ eventId: string }>();
  const { currentUser, viewAs } = useAuth();
  return <TimelineWorkspace key={JSON.stringify([eventId, currentUser?.user.id, viewAs?.id])} eventId={eventId} />;
}

function TimelineWorkspace({ eventId }: { eventId: string }) {
  const { locale } = usePreferences();
  const copy = TIMELINE_COPY[locale] ?? TIMELINE_COPY.en;

  const [page, setPage] = useState<{ type: string; items: ActivityEventItem[]; cursor: string | null } | null>(null);
  const [requestState, setRequestState] = useState<'loading' | 'older' | 'ready' | 'error' | 'older-error'>('loading');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [explainActivity, setExplainActivity] = useState<ActivityEventItem | null>(null);
  const request = useRef<AbortController | null>(null);

  const fetchTimeline = useCallback(async (cursor?: string) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setRequestState(cursor ? 'older' : 'loading');
    if (!cursor) {
      setPage(null);
      setExplainActivity(null);
    }
    const fail = (status?: number) => {
      if (!cursor || status === 401 || status === 403 || status === 404) {
        setPage(null);
        setExplainActivity(null);
        setRequestState('error');
      } else {
        setRequestState('older-error');
      }
    };
    try {
      const res = await apiClient.getEventTimeline(eventId, typeFilter || undefined, cursor, controller.signal);
      if (controller.signal.aborted) return;
      const result = res.data;
      if (!res.ok || !result || !Array.isArray(result.items)) {
        fail(res.status);
        return;
      }
      const incoming = result.items.filter(item => item.eventId === eventId);
      const next = result.nextCursor && result.nextCursor !== cursor ? result.nextCursor : null;
      setPage(previous => {
        const earlier = cursor && previous?.type === typeFilter ? previous.items : [];
        const byId = new Map(earlier.map(item => [item.id, item]));
        for (const item of incoming) if (!byId.has(item.id)) byId.set(item.id, item);
        return { type: typeFilter, items: Array.from(byId.values()), cursor: next };
      });
      setRequestState('ready');
    } catch {
      if (!controller.signal.aborted) fail();
    }
  }, [eventId, typeFilter]);

  useEffect(() => {
    if (eventId) void fetchTimeline();
    return () => request.current?.abort();
  }, [eventId, fetchTimeline]);

  const loading = requestState === 'loading' || (page != null && page.type !== typeFilter);
  const scopedPage = page?.type === typeFilter ? page : null;
  const filteredActivities = useMemo(() => {
    const items = scopedPage?.items ?? [];
    const terms = foldTimelineSearch(search).trim().split(/\s+/).filter(Boolean);
    if (!terms.length) return items;
    return items.filter(item => {
      const fields = [item.title, item.summary, item.activityType, item.reason, item.actorUserId, item.resourceId]
        .filter((value): value is string => typeof value === 'string').map(foldTimelineSearch);
      return terms.every(term => fields.some(value => value.includes(term)));
    });
  }, [scopedPage, search]);
  const nextCursor = scopedPage?.cursor;

  return (
    <AppShell
      title={copy.title}
      breadcrumbs={[
        { label: copy.ops },
        { label: copy.title },
      ]}
    >
      <div style={{ padding: '20px clamp(8px, 3vw, 24px)', maxWidth: '1440px', margin: '0 auto', width: '100%' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
            marginBottom: '16px',
            borderBottom: '1px solid var(--border-subtle)',
            paddingBottom: '16px',
          }}
        >
          <div>
            <p
              style={{
                margin: 0,
                fontSize: '13px',
                color: 'var(--text-secondary)',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <Clock size={16} color="var(--accent-primary)" />
              {copy.subtitle}
            </p>
          </div>

          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              onClick={() => void fetchTimeline()}
              disabled={loading || requestState === 'older'}
              className="btn btn-secondary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <RefreshCw size={14} className={loading ? 'spin' : ''} />
              {copy.refresh}
            </button>
          </div>
        </div>

        <FilterBar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder={copy.searchPlaceholder}
          filters={[
            {
              label: copy.typeLabel,
              value: typeFilter,
              options: [
                { label: copy.all, value: '' },
                { label: copy.caseCreated, value: 'case.created' },
                { label: copy.caseUpdated, value: 'case.updated' },
                { label: copy.incidentReported, value: 'incident.reported' },
                { label: copy.incidentTriaged, value: 'incident.triaged' },
                { label: copy.evidenceCreated, value: 'evidence.created' },
                { label: copy.evidenceTransferred, value: 'evidence.transferred' },
                { label: copy.labRequested, value: 'lab.requested' },
                { label: copy.labCompleted, value: 'lab.completed' },
                { label: copy.labApproved, value: 'lab.approved' },
              ],
              onChange: setTypeFilter,
            },
          ]}
          onReset={() => {
            setSearch('');
            setTypeFilter('');
          }}
        />

        {scopedPage && !loading && (
          <p role="status" style={{ color: 'var(--text-secondary)', margin: '0 0 12px' }}>
            {copy.loadedMatches}: {filteredActivities.length} / {scopedPage.items.length}.
            {nextCursor && search.trim() && ' ' + copy.moreMatches}
          </p>
        )}
        {loading ? (
          <LoadingState message={copy.loading} />
        ) : requestState === 'error' ? (
          <ErrorState message={copy.loadError} onRetry={() => void fetchTimeline()} />
        ) : !scopedPage?.items.length && !typeFilter ? (
          <EmptyState
            title={copy.emptyTitle}
            description={copy.emptyDescription}
          />
        ) : (
          <div
            style={{
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-md)',
              padding: 'clamp(8px, 3vw, 24px)',
            }}
          >
            <TimelineView
              items={filteredActivities}
              emptyTitle={copy.emptyFiltered}
              emptyDescription=""
              onExplainActivity={(item) => setExplainActivity(item)}
            />
          </div>
        )}

        {requestState === 'older-error' && <p role="alert">{copy.olderError}</p>}
        {nextCursor && (
          <button type="button" className="btn btn-secondary" style={{ marginTop: 12 }}
            disabled={requestState === 'older'} onClick={() => void fetchTimeline(nextCursor)}>
            {requestState === 'older' ? copy.loading : copy.loadOlder}
          </button>
        )}

        <ExplainTimelineModal
          isOpen={Boolean(scopedPage && explainActivity)}
          onClose={() => setExplainActivity(null)}
          activityId={explainActivity?.id}
          resourceId={explainActivity?.resourceId ?? undefined}
          eventTitle={explainActivity?.title}
        />
      </div>
    </AppShell>
  );
}
