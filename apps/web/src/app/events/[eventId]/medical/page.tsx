'use client';
import workStyles from '@/components/common/OperationalWorkspace.module.css';
import medStyles from './MedicalWorkspace.module.css';

import React, { useEffect, useState, useMemo } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { AppShell } from '@/components/layout/AppShell';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import { RecordIdentifier, StatusBadge } from '@/components/common/Badges';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { useEvent } from '@/contexts/EventContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { workspaceLabel } from '@/lib/workspace-navigation';
import { getMedicalDomainCopy } from '@/lib/domain-workspaces-copy';
import { Heart, Plus, RefreshCw, Search, X, ArrowRight, Printer } from 'lucide-react';
import type { MedicalEncounterItem, MedicalTriageCategory } from '@cyris/contracts';
import { TriageBadge } from '@/components/medical/TriageBadge';
import { filterMedicalRunSheet, parseMedicalRunSheetView, readMedicalRunSheet, MEDICAL_RUN_SHEET_ERROR } from '@/lib/medical-run-sheet';
import { useMedicalRunSheetView } from './medical-run-sheet-view';
import { canSubmitMedicalIntake, medicalTeamScope, type IntakeTeam } from './medical-intake';

const TRIAGE_DOTS: Record<string, string> = {
  IMMEDIATE: '#dc2626',
  DELAYED: '#d97706',
  MINOR: '#16a34a',
  EXPECTANT: '#475569',
  UNKNOWN: '#94a3b8',
};

export default function MedicalPage() {
  const {eventId}=useParams<{eventId:string}>();
  const {currentUser,viewAs,loading,hasPermission,isPlatformAdmin}=useAuth();
  if(loading)return <AppShell><LoadingState/></AppShell>;
  const canCreate=!viewAs&&(isPlatformAdmin||hasPermission('medical.create',eventId));
  return <MedicalWorkspace key={JSON.stringify([eventId,currentUser?.user.id,viewAs?.id,currentUser?.memberships.find(m=>m.eventId===eventId),canCreate])} eventId={eventId} canCreate={canCreate}/>;
}

function MedicalWorkspace({eventId,canCreate}:{eventId:string;canCreate:boolean}) {
  const { formatTime, t, locale } = usePreferences();
  const tr = (label: string) => workspaceLabel(locale, label);
  const copy = getMedicalDomainCopy(locale);
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialView = parseMedicalRunSheetView(searchParams.get('view'));
  const { workspace, loadingWorkspace, refreshWorkspace } = useEvent();
  const scope=medicalTeamScope(eventId,workspace);
  const alive=React.useRef(false),requestSequence=React.useRef(0);

  const [encounters, setEncounters] = useState<MedicalEncounterItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<'denied' | 'unavailable' | null>(null);

  // Filters
  const [activeTab, setActiveTab] = useState<'active' | 'triage' | 'transfers' | 'all'>(
    initialView,
  );
  const { origin, rememberOrigin } = useMedicalRunSheetView();
  const [search, setSearch] = useState(() => origin?.view === initialView ? origin.search : '');
  const [triageFilter, setTriageFilter] = useState(() => origin?.view === initialView ? origin.triage : '');
  const rememberRunSheet = (encounterId: string) => rememberOrigin({ encounterId, view: activeTab, search, triage: triageFilter });
  const searchInput = React.useRef<HTMLInputElement>(null);

  useEffect(() => {
    const view = searchParams.get('view');
    if (view === 'triage') setActiveTab('triage');
    else if (view === 'transfers') setActiveTab('transfers');
    else if (view === 'all') setActiveTab('all');
    else setActiveTab('active');
  }, [searchParams]);

  // Create Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  useDialogAccessibility(showCreateModal, () => {
    if (!submitting) setShowCreateModal(false);
  });
  const [createError, setCreateError] = useState<string | null>(null);
  const [formData, setFormData] = useState<{
    chiefComplaint: string;
    mechanismOfInjury: string;
    assessmentSummary: string;
    triageCategory?: MedicalTriageCategory;
    incidentId?: string;
    locationId?: string;
    assignedUnitId?: string;
  }>({
    chiefComplaint: '',
    mechanismOfInjury: '',
    assessmentSummary: '',
    triageCategory: 'UNKNOWN',
  });

  const [medicalTeams, setMedicalTeams] = useState<IntakeTeam[]>([]);
  const [teamsLoading, setTeamsLoading] = useState(false);
  const [teamsError, setTeamsError] = useState(false);
  const [resolvedScope,setResolvedScope]=useState<string|null>(null);
  const [teamAttempt,setTeamAttempt]=useState(0);
  const teamsReady=scope!==null&&scope===resolvedScope&&!teamsLoading&&!teamsError;
  const retryTeams=()=>{
    setResolvedScope(null);
    setTeamsError(false);
    if(scope===null)void refreshWorkspace();
    setTeamAttempt(n=>n+1);
  };
  useEffect(() => {
    if (!showCreateModal || !eventId || !canCreate) return;
    let active = true;
    setResolvedScope(null);
    setMedicalTeams([]);
    setTeamsError(false);
    if(scope===null){
      setTeamsLoading(loadingWorkspace);
      setTeamsError(!loadingWorkspace);
      return;
    }
    setTeamsLoading(true);
    void apiClient
      .getUnits(eventId)
      .then((res) => {
        if (!active) return;
        if (!res.ok || !Array.isArray(res.data)) {
          setTeamsError(true);
          return;
        }
        const assigned = new Set<string>(JSON.parse(scope));
        const eligible = res.data.filter(
          (unit: { id: string; archivedAt?: string | null; capabilities?: string[] }) =>
            assigned.has(unit.id) && !unit.archivedAt && unit.capabilities?.includes('medical_operations'),
        );
        setMedicalTeams(eligible);
        setResolvedScope(scope);
        setFormData((prev) => {
          if (eligible.length <= 1) {
            return prev.assignedUnitId ? { ...prev, assignedUnitId: undefined } : prev;
          }
          if (prev.assignedUnitId && !eligible.some((u: { id: string }) => u.id === prev.assignedUnitId)) {
            return { ...prev, assignedUnitId: undefined };
          }
          return prev;
        });
      })
      .catch(() => {
        if (active) setTeamsError(true);
      })
      .finally(() => {
        if (active) setTeamsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [showCreateModal, eventId, scope, loadingWorkspace, canCreate, teamAttempt]);

  const openCreateModal=()=>{
    setResolvedScope(null);
    setTeamsError(false);
    setTeamsLoading(true);
    setShowCreateModal(true);
  };
  const intakeAllowed=canSubmitMedicalIntake({canCreate,submitting,teamsReady,teams:medicalTeams,selected:formData.assignedUnitId});

  const fetchEncounters = async () => {
    const sequence=++requestSequence.current;
    setLoading(true);
    setError(null);
    setEncounters([]);
    try {
      const res = await apiClient.listMedicalEncounters(eventId);
      if(!alive.current||sequence!==requestSequence.current)return;
      const result = readMedicalRunSheet(eventId, res);
      if (result.kind === 'ready') setEncounters(result.items);
      else setError(result.kind);
    } catch {
      if(alive.current&&sequence===requestSequence.current)setError('unavailable');
    } finally {
      if(alive.current&&sequence===requestSequence.current)setLoading(false);
    }
  };

  useEffect(() => {
    alive.current=true;
    if(eventId)void fetchEncounters();
    return()=>{alive.current=false;requestSequence.current++;};
  }, [eventId]);

  const filteredEncounters = useMemo(
    () =>
      filterMedicalRunSheet(encounters, {
        view: activeTab,
        search,
        triage: triageFilter,
      }),
    [encounters, search, triageFilter, activeTab],
  );

  const filtersExcludeRows = filteredEncounters.length === 0 && Boolean(search.trim() || triageFilter)
    && filterMedicalRunSheet(encounters, {view: activeTab}).length > 0;

  const triageCounts = useMemo(() => {
    const counts: Record<string, number> = { IMMEDIATE: 0, DELAYED: 0, MINOR: 0, EXPECTANT: 0, UNKNOWN: 0 };
    for (const enc of encounters) {
      const cat = enc.triageCategory || 'UNKNOWN';
      counts[cat] = (counts[cat] ?? 0) + 1;
    }
    return counts;
  }, [encounters]);

  const printQuery = new URLSearchParams({ view: activeTab });
  if (search.trim()) printQuery.set('search', search.trim());
  if (triageFilter) printQuery.set('triage', triageFilter);
  const printHref = `/events/${eventId}/medical/print?${printQuery.toString()}`;

  const handleCreateEncounter = async (e: React.FormEvent) => {
    e.preventDefault();
    if(!intakeAllowed)return;
    setSubmitting(true);
    setCreateError(null);
    try {
      const res = await apiClient.createMedicalEncounter(eventId, {
        chiefComplaint: formData.chiefComplaint.trim() || undefined,
        mechanismOfInjury: formData.mechanismOfInjury.trim() || undefined,
        assessmentSummary: formData.assessmentSummary.trim() || undefined,
        triageCategory: formData.triageCategory || 'UNKNOWN',
        incidentId: formData.incidentId || undefined,
        locationId: formData.locationId || undefined,
        assignedUnitId: medicalTeams.length > 1 ? formData.assignedUnitId : undefined,
        visibility: 'UNIT',
      });

      if(!alive.current)return;
      if (res.ok && res.data) {
        setShowCreateModal(false);
        setFormData({
          chiefComplaint: '',
          mechanismOfInjury: '',
          assessmentSummary: '',
          triageCategory: 'UNKNOWN',
        });
        router.push(`/events/${eventId}/medical/${res.data.id}`);
      } else {
        setCreateError(res.error || t('error.medicalCreate'));
      }
    } catch {
      if(alive.current)setCreateError(t('error.network'));
    } finally {
      if(alive.current)setSubmitting(false);
    }
  };

  return (
    <AppShell
      title={t('page.medical.title')}
      breadcrumbs={[{ label: t('nav.medical'), href: `/events/${eventId}/medical` }]}
      actions={
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={loading || Boolean(error)}
            onClick={() => window.open(printHref, '_blank', 'noopener,noreferrer')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          >
            <Printer size={14} />
            {copy.printRunSheet}
          </button>
          <button
            type="button"
            onClick={fetchEncounters}
            className="btn btn-secondary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            {t('action.refresh')}
          </button>
          {canCreate && (
            <button
              type="button"
              onClick={openCreateModal}
              className="btn btn-primary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <Plus size={14} />
              {t('medical.receive')}
            </button>
          )}
        </div>
      }
    >
      <div className={`medical-workspace ${workStyles.page} ${workStyles.medical}`} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {/* Navigation Tabs & Filters */}
        <div className={workStyles.medicalToolbar}>
          <div className={workStyles.views} role="group" aria-label={copy.agendaAria}>
            <button
              type="button"
              onClick={() => router.push(`/events/${eventId}/medical`)}
              className={workStyles.view}
              aria-pressed={activeTab === 'active'}
            >
              {t('medical.active')}
            </button>
            <button
              type="button"
              onClick={() => router.push(`/events/${eventId}/medical?view=triage`)}
              className={workStyles.view}
              aria-pressed={activeTab === 'triage'}
            >
              {t('medical.triageQueue')}
            </button>
            <button
              type="button"
              onClick={() => router.push(`/events/${eventId}/medical?view=transfers`)}
              className={workStyles.view}
              aria-pressed={activeTab === 'transfers'}
            >
              {t('medical.transfers')}
            </button>
            <button
              type="button"
              onClick={() => router.push(`/events/${eventId}/medical?view=all`)}
              className={workStyles.view}
              aria-pressed={activeTab === 'all'}
            >
              {t('medical.allRecords')}{!loading && !error ? ` (${encounters.length})` : ''}
            </button>
          </div>

          <div className={workStyles.medicalFilters}>
            <div className={medStyles.searchWrap}>
              <Search size={13} className={medStyles.searchIcon} aria-hidden="true" />
              <input
                type="search"
                ref={searchInput}
                aria-label={copy.searchAria}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('medical.searchPlaceholder')}
                className={medStyles.searchInput}
              />
            </div>
            <select
              aria-label={copy.triageFilterAria}
              value={triageFilter}
              onChange={(e) => setTriageFilter(e.target.value)}
              className={medStyles.filterSelect}
            >
              <option value="">{t('medical.allTriage')}</option>
              <option value="IMMEDIATE">{t('triage.immediate')}</option>
              <option value="DELAYED">{t('triage.delayed')}</option>
              <option value="MINOR">{t('triage.minor')}</option>
              <option value="EXPECTANT">{t('triage.expectant')}</option>
              <option value="UNKNOWN">{t('triage.unknown')}</option>
            </select>
          </div>
        </div>

        {/* Clickable Triage Quick-Summary Bar */}
        {encounters.length > 0 && (
          <div className={medStyles.triageStrip} role="group" aria-label={copy.triageFilterAria}>
            {(
              [
                ['IMMEDIATE', copy.triageImmediate],
                ['DELAYED', copy.triageDelayed],
                ['MINOR', copy.triageMinor],
                ['EXPECTANT', copy.triageExpectant],
                ['UNKNOWN', copy.triageUnknown],
              ] as const
            )
              .filter(([code]) => (triageCounts[code] ?? 0) > 0 || triageFilter === code)
              .map(([code, label]) => (
                <button
                  key={code}
                  type="button"
                  className={medStyles.triageChip}
                  aria-pressed={triageFilter === code}
                  onClick={() => setTriageFilter(triageFilter === code ? '' : code)}
                >
                  <span className={medStyles.dot} style={{ background: TRIAGE_DOTS[code] }} aria-hidden="true" />
                  <span>{label}</span>
                  <strong>{triageCounts[code] ?? 0}</strong>
                </button>
              ))}
          </div>
        )}

        {/* Casualty Run-Sheet Table */}
        {loading ? (
          <LoadingState message={t('medical.loading')} />
        ) : error ? (
          <ErrorState message={MEDICAL_RUN_SHEET_ERROR[locale][error]} onRetry={error === 'unavailable' ? fetchEncounters : undefined} />
        ) : filteredEncounters.length === 0 ? (
          filtersExcludeRows ? <EmptyState
            title={locale === 'cs' ? 'Žádné odpovídající zdravotnické záznamy'
              : locale === 'de' ? 'Keine passenden Sanitätsakten'
              : locale === 'pl' ? 'Brak pasujących kart medycznych' : 'No matching medical records'}
            description={locale === 'cs' ? 'Upravte hledání nebo filtr třídění.'
              : locale === 'de' ? 'Passen Sie die Suche oder den Triagefilter an.'
              : locale === 'pl' ? 'Zmień wyszukiwanie lub filtr triażu.' : 'Adjust the search or triage filter.'}
            actionLabel={locale === 'cs' ? 'Zrušit filtry' : locale === 'de' ? 'Filter zurücksetzen'
              : locale === 'pl' ? 'Wyczyść filtry' : 'Clear filters'}
            onAction={() => {setSearch(''); setTriageFilter(''); searchInput.current?.focus();}}
          /> : <EmptyState title={t('empty.medical')} description={t('empty.medical.desc')} />
        ) : (
          <div className={medStyles.tableContainer} role="region" aria-label={copy.tableRegionAria} tabIndex={0}>
            <table className={medStyles.table}>
              <thead>
                <tr>
                  <th style={{ width: '120px' }}>{copy.colIdentifier}</th>
                  <th style={{ width: '180px' }}>{copy.colCasualty}</th>
                  <th>{copy.colComplaint}</th>
                  <th style={{ width: '140px' }}>{copy.colTriage}</th>
                  <th style={{ width: '125px' }}>{copy.colStatus}</th>
                  <th style={{ width: '140px' }}>{copy.colDisposition}</th>
                  <th style={{ width: '110px' }}>{copy.colOpened}</th>
                  <th style={{ width: '40px' }} />
                </tr>
              </thead>
              <tbody>
                {filteredEncounters.map((enc) => {
                  const isDeceased = enc.status === 'DECEASED';
                  return (
                    <tr
                      key={enc.id}
                      onClick={() => { rememberRunSheet(enc.id); router.push(`/events/${eventId}/medical/${enc.id}`); }}
                      className={`${medStyles.row} ${isDeceased ? medStyles.rowDeceased : ''}`}
                    >
                      <td>
                        <Link
                          href={`/events/${eventId}/medical/${enc.id}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            if (!(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) rememberRunSheet(enc.id);
                          }}
                          className={medStyles.idLink}
                          aria-label={`${copy.openRecordAria} ${enc.medicalNumber}`}
                        >
                          <RecordIdentifier code={enc.medicalNumber} />
                        </Link>
                      </td>
                      <td style={{ fontWeight: 600 }}>
                        {enc.personDisplayName || <span className={medStyles.muted}>{copy.unknownCasualty}</span>}
                      </td>
                      <td>
                        <div>{enc.chiefComplaint || copy.noComplaint}</div>
                        {enc.mechanismOfInjury && (
                          <div className={medStyles.subLine}>
                            {copy.mechanismPrefix} {enc.mechanismOfInjury}
                          </div>
                        )}
                      </td>
                      <td>
                        <TriageBadge category={enc.triageCategory} />
                      </td>
                      <td>
                        <StatusBadge status={enc.status} />
                      </td>
                      <td className={medStyles.monoMeta}>{enc.disposition || copy.sceneFallback}</td>
                      <td className={medStyles.monoMeta}>{formatTime(enc.openedAt)}</td>
                      <td style={{ textAlign: 'right', color: 'var(--text-muted)' }}>
                        <ArrowRight size={14} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Receive Casualty Modal */}
      {showCreateModal && canCreate && (
        <div
          className="dialog-overlay medical-dialog-overlay"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !submitting) setShowCreateModal(false);
          }}
        >
          <form
            onSubmit={handleCreateEncounter}
            className={`dialog-surface medical-dialog-surface ${workStyles.medicalDialog}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="medical-encounter-dialog-title"
          >
            <div className="dialog-header medical-dialog-header">
              <h3 id="medical-encounter-dialog-title" style={{ margin: 0, fontSize: '14px', fontWeight: 650, display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                <Heart size={16} />
                {t('medical.receive')}
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                disabled={submitting}
                className="medical-dialog-dismiss"
                aria-label={copy.closeFormAria}
              >
                <X size={16} />
              </button>
            </div>

            {createError && (
              <div className="medical-dialog-error" role="alert">
                {createError}
              </div>
            )}

            <div className="dialog-body medical-dialog-body">
              {medicalTeams.length > 1 && (
                <div>
                  <label htmlFor="new-medical-team" className={medStyles.modalFieldLabel}>
                    {copy.teamLabel}
                  </label>
                  <select
                    id="new-medical-team" required disabled={submitting||!teamsReady}
                    value={formData.assignedUnitId || ''}
                    onChange={(e) => setFormData((prev) => ({ ...prev, assignedUnitId: e.target.value || undefined }))}
                    className="medical-dialog-control"
                  >
                    <option value="">{copy.selectTeam}</option>
                    {medicalTeams.map((team) => (
                      <option key={team.id} value={team.id}>
                        {team.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {teamsError && (
                <div className="medical-dialog-error" role="alert">
                  <p>{copy.loadTeamsError}</p>
                  <button type="button" className="btn btn-secondary btn-sm" disabled={submitting} onClick={retryTeams}>
                    {locale==='cs'?'Zkusit znovu':locale==='de'?'Erneut versuchen':locale==='pl'?'Spróbuj ponownie':'Retry'}
                  </button>
                </div>
              )}
              {!teamsReady&&!teamsError && <p role="status">{copy.loadingTeams}</p>}
              <div>
                <label htmlFor="medical-new-complaint" className={medStyles.modalFieldLabel}>
                  {tr('Chief Complaint')}
                </label>
                <input
                  id="medical-new-complaint"
                  type="text"
                  disabled={submitting}
                  value={formData.chiefComplaint}
                  onChange={(e) => setFormData({ ...formData, chiefComplaint: e.target.value })}
                  placeholder={tr('e.g. Acute respiratory distress, chemical vapor exposure')}
                  className="medical-dialog-control"
                />
              </div>

              <div>
                <label htmlFor="medical-new-mechanism" className={medStyles.modalFieldLabel}>
                  {tr('Mechanism of Injury')}
                </label>
                <input
                  id="medical-new-mechanism"
                  type="text"
                  disabled={submitting}
                  value={formData.mechanismOfInjury}
                  onChange={(e) => setFormData({ ...formData, mechanismOfInjury: e.target.value })}
                  placeholder={tr('e.g. Inhalation near ventilation shaft, chemical leak')}
                  className="medical-dialog-control"
                />
              </div>

              <div>
                <label htmlFor="medical-new-triage" className={medStyles.modalFieldLabel}>
                  {tr('Initial Triage Category')}
                </label>
                <select
                  id="medical-new-triage"
                  disabled={submitting}
                  value={formData.triageCategory}
                  onChange={(e) => setFormData({ ...formData, triageCategory: e.target.value as MedicalTriageCategory })}
                  className="medical-dialog-control"
                >
                  <option value="IMMEDIATE">{tr('IMMEDIATE (Red - Life-threatening)')}</option>
                  <option value="DELAYED">{tr('DELAYED (Yellow - Serious but stable)')}</option>
                  <option value="MINOR">{tr('MINOR (Green - Walking wounded)')}</option>
                  <option value="EXPECTANT">{tr('EXPECTANT (Black - Severe/Non-viable)')}</option>
                  <option value="UNKNOWN">{tr('UNKNOWN (Pending initial assessment)')}</option>
                </select>
              </div>

              <div>
                <label htmlFor="medical-new-assessment" className={medStyles.modalFieldLabel}>
                  {tr('Assessment Summary')}
                </label>
                <textarea
                  id="medical-new-assessment"
                  disabled={submitting}
                  value={formData.assessmentSummary}
                  onChange={(e) => setFormData({ ...formData, assessmentSummary: e.target.value })}
                  rows={3}
                  placeholder={tr('Initial airway, breathing, circulation, skin condition, responsiveness...')}
                  className="medical-dialog-control"
                />
              </div>
            </div>

            <div className="dialog-footer medical-dialog-footer">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowCreateModal(false)}
                className="btn btn-secondary"
              >
                {tr('Cancel')}
              </button>
              <button type="submit" disabled={!intakeAllowed} className="btn btn-primary">
                {submitting ? t('action.save') : t('medical.receive')}
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
