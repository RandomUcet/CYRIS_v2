'use client';

import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { useParams } from 'next/navigation';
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
  },
} as const;

export default function EventTimelinePage() {
  const params = useParams();
  const eventId = params.eventId as string;
  const { locale } = usePreferences();
  const copy = TIMELINE_COPY[locale] ?? TIMELINE_COPY.en;

  const [activities, setActivities] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [explainActivity, setExplainActivity] = useState<any | null>(null);

  const fetchTimeline = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getEventTimeline(eventId, typeFilter || undefined);
      if (res.ok && res.data) {
        setActivities(Array.isArray(res.data) ? res.data : []);
      } else {
        setError(res.error || copy.loadError);
      }
    } catch (err: any) {
      setError(err.message || copy.loadError);
    } finally {
      setLoading(false);
    }
  }, [eventId, typeFilter, copy.loadError]);

  useEffect(() => {
    if (eventId) {
      void fetchTimeline();
    }
  }, [eventId, fetchTimeline]);

  const filteredActivities = useMemo(() => {
    return activities.filter((item) => {
      if (!search) return true;
      const s = search.toLowerCase();
      return (
        item.title?.toLowerCase().includes(s) ||
        item.summary?.toLowerCase().includes(s) ||
        item.type?.toLowerCase().includes(s) ||
        item.reason?.toLowerCase().includes(s) ||
        item.resourceId?.toLowerCase().includes(s)
      );
    });
  }, [activities, search]);

  return (
    <AppShell
      title={copy.title}
      breadcrumbs={[
        { label: copy.ops },
        { label: copy.title },
      ]}
    >
      <div style={{ padding: '20px 24px', maxWidth: '1440px', margin: '0 auto', width: '100%' }}>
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
            <h1
              style={{
                margin: 0,
                fontSize: '20px',
                fontWeight: 700,
                color: 'var(--text-primary)',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                letterSpacing: '-0.01em',
              }}
            >
              <Clock size={20} color="var(--accent-primary)" />
              {copy.title}
            </h1>
            <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: 'var(--text-secondary)' }}>
              {copy.subtitle}
            </p>
          </div>

          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              onClick={() => void fetchTimeline()}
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
          totalResults={filteredActivities.length}
        />

        {loading ? (
          <LoadingState message={copy.loading} />
        ) : error ? (
          <ErrorState message={error} onRetry={fetchTimeline} />
        ) : activities.length === 0 ? (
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
              padding: '24px 20px',
            }}
          >
            <TimelineView
              items={filteredActivities}
              onExplainActivity={(item) => setExplainActivity(item)}
            />
          </div>
        )}

        <ExplainTimelineModal
          isOpen={Boolean(explainActivity)}
          onClose={() => setExplainActivity(null)}
          activityId={explainActivity?.id}
          resourceId={explainActivity?.resourceId}
          eventTitle={explainActivity?.title}
        />
      </div>
    </AppShell>
  );
}
