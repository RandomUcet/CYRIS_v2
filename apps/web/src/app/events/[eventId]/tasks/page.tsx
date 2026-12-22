'use client';

import React, { useEffect, useState, useMemo, useRef } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import workStyles from '@/components/common/OperationalWorkspace.module.css';
import styles from './TasksWorkspace.module.css';
import { AppShell } from '@/components/layout/AppShell';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import { RecordIdentifier, StatusBadge, PriorityBadge } from '@/components/common/Badges';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import { useServiceReadOnly } from '@/hooks/useServiceStatus';
import { useAuth } from '@/contexts/AuthContext';
import { useListScrollMemory } from '@/hooks/useListScrollMemory';
import { usePreferences } from '@/contexts/PreferencesContext';
import { TASK_QUICK_FILTERS, TASK_SEARCH_MAX_LENGTH, parseTaskQueuePage, taskQueueParams, type TaskQuickFilter } from '@/lib/task-queue-location';
import { isTaskOverdue } from '@/lib/task-deadline';
import { workspaceLabel } from '@/lib/workspace-navigation';
import { CheckSquare, Plus, RefreshCw, X, AlertTriangle, Search } from 'lucide-react';
import type { OperationalTaskItem, TaskPriority } from '@cyris/contracts';

const TASKS_PAGE_SIZE = 50;
const searchFold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/ł/g,'l');

const TASK_COPY: Record<
  string,
  {
    titleRequired: string;
    createFailed: string;
    creating: string;
    createSubmit: string;
    sourceHint: string;
    sourceDirect: string;
    close: string;
    modalAria: string;
    clearFilters: string;
    overdue: string;
    overdueOnly: string;
    noResults: string;
    medicalLabel: string;
    paginationAria: string;
    showingRange: (start: number, end: number, total: number) => string;
    previous: string;
    next: string;
    reassign: string;
    saveAssignment: string;
    unassignedOption: string;
    assignFailed: string;
    autoAssignLabel: string;
    loadingAssignOptions: string;
    assignOptionsError: string;
    retry: string;
  }
> = {
  cs: {
    titleRequired: 'Název úkolu je povinný.',
    createFailed: 'Úkol se nepodařilo vytvořit.',
    creating: 'Vytvářím…',
    createSubmit: 'Vytvořit úkol',
    sourceHint: 'Pro vazbu s identifikátorem založte úkol přímo z detailu případu nebo incidentu.',
    sourceDirect: 'Zdrojový pokyn',
    close: 'Zavřít',
    modalAria: 'Vytvořit operační úkol',
    clearFilters: 'Vymazat filtry',
    overdue: 'Po termínu',
    overdueOnly: 'Jen po termínu',
    noResults: 'Žádný úkol neodpovídá filtrům',
    medicalLabel: 'Zdravotnický',
    paginationAria: 'Stránkování úkolů',
    showingRange: (s, e, total) => `Zobrazeno ${s}–${e} z ${total}`,
    previous: 'Předchozí',
    next: 'Další',
    reassign: 'Přiřadit',
    saveAssignment: 'Uložit',
    unassignedOption: '— nepřiřazeno —',
    assignFailed: 'Změna přiřazení se nezdařila.',
    autoAssignLabel: 'Automaticky přiřadit nejméně vytíženému členovi týmu',
    loadingAssignOptions: 'Načítám možnosti…',
    assignOptionsError: 'Možnosti přiřazení se nepodařilo načíst.',
    retry: 'Zkusit znovu',
  },
  en: {
    titleRequired: 'Task title is required.',
    createFailed: 'Failed to create task.',
    creating: 'Creating…',
    createSubmit: 'Create task',
    sourceHint: 'Create from a Case or Incident to preserve its human identifier.',
    sourceDirect: 'Operational Brief',
    close: 'Close',
    modalAria: 'Create Operational Task',
    clearFilters: 'Clear filters',
    overdue: 'Overdue',
    overdueOnly: 'Overdue only',
    noResults: 'No task matches the filters',
    medicalLabel: 'Medical',
    paginationAria: 'Tasks pagination',
    showingRange: (s, e, total) => `Showing ${s}–${e} of ${total}`,
    previous: 'Previous',
    next: 'Next',
    reassign: 'Assign',
    saveAssignment: 'Save',
    unassignedOption: '— Unassigned —',
    assignFailed: 'Failed to update assignment.',
    autoAssignLabel: 'Auto-assign to least busy team member',
    loadingAssignOptions: 'Loading options…',
    assignOptionsError: 'Could not load assignment options.',
    retry: 'Retry',
  },
  de: {
    titleRequired: 'Aufgabentitel ist erforderlich.',
    createFailed: 'Aufgabe konnte nicht erstellt werden.',
    creating: 'Wird erstellt…',
    createSubmit: 'Aufgabe erstellen',
    sourceHint: 'Direkt aus einem Fall oder Vorfall erstellen, um die Kennung zu übernehmen.',
    sourceDirect: 'Einsatzlage',
    close: 'Schließen',
    modalAria: 'Operative Aufgabe erstellen',
    clearFilters: 'Filter zurücksetzen',
    overdue: 'Überfällig',
    overdueOnly: 'Nur überfällige',
    noResults: 'Keine Aufgabe entspricht den Filtern',
    medicalLabel: 'Medizinisch',
    paginationAria: 'Aufgaben-Seitennavigation',
    showingRange: (s, e, total) => `${s}–${e} von ${total} angezeigt`,
    previous: 'Zurück',
    next: 'Weiter',
    reassign: 'Zuweisen',
    saveAssignment: 'Speichern',
    unassignedOption: '— Nicht zugewiesen —',
    assignFailed: 'Zuweisung fehlgeschlagen.',
    autoAssignLabel: 'Automatisch dem am wenigsten ausgelasteten Teammitglied zuweisen',
    loadingAssignOptions: 'Optionen werden geladen…',
    assignOptionsError: 'Zuweisungsoptionen konnten nicht geladen werden.',
    retry: 'Erneut versuchen',
  },
  pl: {
    titleRequired: 'Tytuł zadania jest wymagany.',
    createFailed: 'Nie udało się utworzyć zadania.',
    creating: 'Tworzenie…',
    createSubmit: 'Utwórz zadanie',
    sourceHint: 'Utwórz ze sprawy lub incydentu, aby zachować identyfikator.',
    sourceDirect: 'Zlecenie operacyjne',
    close: 'Zamknij',
    modalAria: 'Utwórz zadanie operacyjne',
    clearFilters: 'Wyczyść filtry',
    overdue: 'Po terminie',
    overdueOnly: 'Tylko po terminie',
    noResults: 'Żadne zadanie nie pasuje do filtrów',
    medicalLabel: 'Medyczny',
    paginationAria: 'Stronicowanie zadań',
    showingRange: (s, e, total) => `Wyświetlono ${s}–${e} z ${total}`,
    previous: 'Poprzednia',
    next: 'Następna',
    reassign: 'Przypisz',
    saveAssignment: 'Zapisz',
    unassignedOption: '— Nieprzypisane —',
    assignFailed: 'Nie udało się zmienić przypisania.',
    autoAssignLabel: 'Automatycznie przypisz najmniej obciążonemu członkowi zespołu',
    loadingAssignOptions: 'Ładowanie opcji…',
    assignOptionsError: 'Nie udało się załadować opcji przypisania.',
    retry: 'Spróbuj ponownie',
  },
};

export default function TasksPage() {
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const eventId = params.eventId as string;
  const { user, hasPermission, viewAs } = useAuth();
  const { formatTime, t, locale } = usePreferences();
  const tr = (label: string) => workspaceLabel(locale, label);
  const tc = TASK_COPY[locale] ?? TASK_COPY.en!;

  const [tasks, setTasks] = useState<OperationalTaskItem[]>([]);
  const [units, setUnits] = useState<Array<{ id: string; name: string; kind?: string; parentUnitId?: string | null }>>([]);
  const [memberships, setMemberships] = useState<Array<{ userId: string; user?: { displayName: string }; units?: Array<{ id: string; name: string }> }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { rememberScroll } = useListScrollMemory({
    userId: user?.user.id,
    viewAsId: viewAs?.id,
    eventId,
    listKey: 'tasks',
    query: searchParams.toString(),
    ready: !loading && !error,
  });
  const readOnly = useServiceReadOnly('tasks');

  const initialTabParam = searchParams.get('tab');
  const initialTab: TaskQuickFilter =
    initialTabParam && (TASK_QUICK_FILTERS as readonly string[]).includes(initialTabParam)
      ? (initialTabParam as TaskQuickFilter)
      : 'ALL';

  const [quickFilter, setQuickFilter] = useState<TaskQuickFilter>(initialTab);
  const [search, setSearch] = useState(() => searchParams.get('q') || '');
  const [priorityFilter, setPriorityFilter] = useState(() => searchParams.get('priority') || '');
  const [overdueOnly, setOverdueOnly] = useState(() => searchParams.get('deadline') === 'overdue');
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const update = () => { if (!document.hidden) setNow(Date.now()); };
    update();
    const timer = window.setInterval(update, 30000);
    document.addEventListener('visibilitychange', update);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', update); };
  }, []);
  const [page, setPage] = useState(() => parseTaskQueuePage(searchParams.get('page')));
  const taskLink = (taskId: string) => {
    const query = taskQueueParams({ tab: quickFilter, q: search, priority: priorityFilter, deadline: overdueOnly ? 'overdue' : null, page: String(safeTaskPage) });
    if (query.size) query.set('from', 'task-queue');
    return `/events/${eventId}/tasks/${taskId}` + (query.size ? '?' + query.toString() : '');
  };
  const searchField = useRef<HTMLInputElement>(null);
  const hasFilters = Boolean(search.trim() || priorityFilter || overdueOnly || quickFilter !== 'ALL');
  const clearFilters = () => {
    setSearch(''); setPriorityFilter(''); setOverdueOnly(false); setQuickFilter('ALL'); setPage(1);
    searchField.current?.focus();
  };

  const queueFilterKey = JSON.stringify([quickFilter, search, priorityFilter, overdueOnly]);
  const lastQueueFilterKey = useRef(queueFilterKey);
  useEffect(() => {
    if (lastQueueFilterKey.current !== queueFilterKey) {
      lastQueueFilterKey.current = queueFilterKey;
      setPage(1);
    }
  }, [queueFilterKey]);

  useEffect(() => {
    const next = new URLSearchParams(searchParams.toString());
    if (quickFilter !== 'ALL') next.set('tab', quickFilter);
    else next.delete('tab');
    if (search.trim()) next.set('q', search.trim());
    else next.delete('q');
    if (priorityFilter) next.set('priority', priorityFilter);
    else next.delete('priority');
    if (overdueOnly) next.set('deadline', 'overdue');
    else next.delete('deadline');
    if (page > 1) next.set('page', String(page));
    else next.delete('page');
    const nextQuery = next.toString();
    const currQuery = searchParams.toString();
    if (nextQuery !== currQuery) {
      router.replace(nextQuery ? `/events/${eventId}/tasks?${nextQuery}` : `/events/${eventId}/tasks`, { scroll: false });
    }
  }, [quickFilter, search, priorityFilter, overdueOnly, page, eventId, router, searchParams]);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createSubmitting, setCreateSubmitting] = useState(false);
  useDialogAccessibility(showCreateModal, () => {
    if (!createSubmitting) setShowCreateModal(false);
  });
  const [createError, setCreateError] = useState<string | null>(null);
  const [sourceContext, setSourceContext] = useState<string | null>(null);
  const [createForm, setCreateForm] = useState<{
    title: string;
    description: string;
    priority: TaskPriority;
    owningUnitId?: string;
    assignedUnitId?: string;
    assignedUserId?: string;
    autoAssign?: boolean;
    sourceType?: 'CASE' | 'INCIDENT' | 'MANUAL' | 'INJECT' | 'COURT_CASE' | 'MEDICAL';
    sourceResourceId?: string;
    dueAt?: string;
  }>({
    title: '',
    description: '',
    priority: 'NORMAL',
  });

  const canCreate = !readOnly && !viewAs && hasPermission('task.create', eventId);
  const canAssign = !readOnly && !viewAs && hasPermission('task.assign', eventId);
  const [reassignTaskId, setReassignTaskId] = useState<string | null>(null);
  const [reassignUnitId, setReassignUnitId] = useState('');
  const [reassignUserId, setReassignUserId] = useState('');
  const [reassignOptions, setReassignOptions] = useState<{
    units: Array<{ id: string; name: string }>;
    assignees: Array<{ id: string; displayName: string; unitIds: string[] }>;
    canAssignWithoutUnit: boolean;
  } | null>(null);
  const [reassignBusy, setReassignBusy] = useState(false);
  const [reassignLoading, setReassignLoading] = useState(false);
  const [reassignOptionsError, setReassignOptionsError] = useState<string | null>(null);
  const [reassignError, setReassignError] = useState<string | null>(null);
  const reassignRequestRef = useRef(0);

  const openInlineReassign = async (item: OperationalTaskItem) => {
    const reqId = ++reassignRequestRef.current;
    setReassignError(null);
    setReassignOptionsError(null);
    setReassignTaskId(item.id);
    setReassignUnitId(item.assignedUnitId ?? '');
    setReassignUserId(item.assignedUserId ?? '');
    setReassignOptions(null);
    setReassignLoading(true);
    try {
      const opts = await apiClient.getTaskAssignmentOptions(eventId, item.id);
      if (reqId !== reassignRequestRef.current) return;
      if (opts.ok && opts.data) {
        setReassignOptions({
          units: opts.data.units.map((u) => ({ id: u.id, name: u.name })),
          assignees: opts.data.assignees.map((a) => ({ id: a.id, displayName: a.displayName, unitIds: a.unitIds })),
          canAssignWithoutUnit: opts.data.canAssignWithoutUnit,
        });
      } else {
        setReassignOptionsError(opts.error || tc.assignOptionsError);
      }
    } catch {
      if (reqId === reassignRequestRef.current) setReassignOptionsError(tc.assignOptionsError);
    } finally {
      if (reqId === reassignRequestRef.current) setReassignLoading(false);
    }
  };

  const submitInlineReassign = async (taskId: string) => {
    setReassignBusy(true);
    setReassignError(null);
    const res = await apiClient.assignTask(eventId, taskId, {
      assignedUnitId: reassignUnitId || null,
      assignedUserId: reassignUserId || null,
    });
    setReassignBusy(false);
    if (!res.ok) {
      setReassignError(res.error || tc.assignFailed);
      return;
    }
    setReassignTaskId(null);
    void fetchTasks();
  };

  const fetchTasks = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.listTasks(eventId);
      if (res.ok && res.data) {
        setTasks(res.data.filter(item => item.eventId === eventId));
      } else {
        setError(res.error || t('error.tasksLoad'));
      }
    } catch (err: any) {
      setError(err.message || t('error.network'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (eventId) {
      fetchTasks();
      Promise.all([apiClient.getUnits(eventId), apiClient.getMemberships(eventId)]).then(([unitRes, membershipRes]) => {
        if (unitRes.ok && unitRes.data) setUnits(unitRes.data);
        if (membershipRes.ok && membershipRes.data) setMemberships(membershipRes.data);
      });
    }
  }, [eventId]);

  useEffect(() => {
    const sourceResourceId = searchParams.get('sourceResourceId');
    if (sourceResourceId && canCreate) {
      setCreateForm((current) => ({
        ...current,
        sourceType: 'CASE',
        sourceResourceId,
      }));
      setShowCreateModal(true);
      apiClient.getCaseWorkspace(eventId, sourceResourceId).then((res) => {
        if (res.ok && res.data) {
          setSourceContext(`${res.data.case.caseNumber} — ${res.data.case.title}`);
        }
      });
    }
  }, [searchParams, canCreate, eventId]);

  const filteredTasks = useMemo(() => {
    const terms = searchFold(search).split(/\s+/).filter(Boolean);
    return tasks.filter((item) => {
      if (terms.length) {
        const searchable = searchFold([item.taskNumber, item.title, item.sourceIdentifier, item.assignedUnitName, item.owningUnitName, item.assignedUserDisplayName].filter(Boolean).join(' '));
        if (!terms.every(term => searchable.includes(term))) return false;
      }

      if (priorityFilter && item.priority !== priorityFilter) return false;
      if (overdueOnly && (now === null || !isTaskOverdue(item, now))) return false;

      if (quickFilter === 'MINE') {
        return item.assignedUserId === user?.user?.id;
      }
      if (quickFilter === 'MY_TEAM' || quickFilter === 'MY_SUBTEAM') {
        const myUnitIds = user?.memberships.filter(m => m.eventId === eventId && m.status === 'ACTIVE').flatMap((m) => m.unitIds) || [];
        const eligibleIds =
          quickFilter === 'MY_SUBTEAM'
            ? myUnitIds.filter((id) => units.find((unit) => unit.id === id)?.parentUnitId)
            : myUnitIds.filter((id) => !units.find((unit) => unit.id === id)?.parentUnitId);
        return Boolean(item.assignedUnitId && eligibleIds.includes(item.assignedUnitId));
      }
      if (quickFilter === 'UNASSIGNED') {
        return !item.assignedUnitId && !item.assignedUserId;
      }
      if (quickFilter === 'OPEN') {
        return ['OPEN', 'ACKNOWLEDGED', 'IN_PROGRESS'].includes(item.status);
      }
      if (quickFilter === 'BLOCKED') {
        return item.status === 'BLOCKED';
      }
      if (quickFilter === 'COMPLETED') {
        return item.status === 'COMPLETED';
      }

      return true;
    });
  }, [tasks, search, priorityFilter, overdueOnly, now, quickFilter, user, units, eventId]);

  const totalTaskPages = Math.max(1, Math.ceil(filteredTasks.length / TASKS_PAGE_SIZE));
  const safeTaskPage = Math.min(page, totalTaskPages);
  useEffect(() => {
    if (!loading && !error) setPage(current => Math.min(current, totalTaskPages));
  }, [loading, error, totalTaskPages]);
  const visibleTasks = useMemo(
    () => filteredTasks.slice((safeTaskPage - 1) * TASKS_PAGE_SIZE, safeTaskPage * TASKS_PAGE_SIZE),
    [filteredTasks, safeTaskPage]
  );
  const taskRangeStart = filteredTasks.length === 0 ? 0 : (safeTaskPage - 1) * TASKS_PAGE_SIZE + 1;
  const taskRangeEnd = Math.min(safeTaskPage * TASKS_PAGE_SIZE, filteredTasks.length);

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createForm.title.trim()) {
      setCreateError(tc.titleRequired);
      return;
    }
    setCreateSubmitting(true);
    setCreateError(null);
    try {
      const res = await apiClient.createTask(eventId, {
        title: createForm.title.trim(),
        description: createForm.description.trim() || undefined,
        priority: createForm.priority,
        visibility: 'EVENT',
        owningUnitId: createForm.owningUnitId || undefined,
        assignedUnitId: createForm.assignedUnitId || undefined,
        assignedUserId: createForm.assignedUserId || undefined,
        autoAssign: Boolean(createForm.autoAssign && createForm.assignedUnitId && !createForm.assignedUserId),
        sourceType: createForm.sourceType || 'MANUAL',
        sourceResourceId: createForm.sourceResourceId || undefined,
        dueAt: createForm.dueAt ? new Date(createForm.dueAt).toISOString() : undefined,
      });

      if (res.ok && res.data) {
        setShowCreateModal(false);
        setCreateForm({ title: '', description: '', priority: 'NORMAL' });
        router.push(`/events/${eventId}/tasks/${res.data.id}`);
      } else {
        setCreateError(res.error || tc.createFailed);
      }
    } catch (err: any) {
      setCreateError(err.message);
    } finally {
      setCreateSubmitting(false);
    }
  };

  const deadlineLabel = (item: OperationalTaskItem) => item.dueAt ? (
    <>
      <time dateTime={item.dueAt}>{formatTime(item.dueAt)}</time>
      {now !== null && isTaskOverdue(item, now) && <span className={styles.overdue}>{tc.overdue}</span>}
    </>
  ) : '—';

  return (
    <AppShell
      title={t('nav.tasks')}
      breadcrumbs={[{ label: t('nav.tasks'), href: `/events/${eventId}/tasks` }]}
      actions={
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={fetchTasks}
            className="btn btn-secondary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            {t('action.refresh')}
          </button>
          {canCreate && (
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="btn btn-primary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <Plus size={14} />
              {tr('New Task')}
            </button>
          )}
        </div>
      }
    >
      <div className={workStyles.page} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {/* Quick Filter Bar & Search */}
        <div className={styles.toolbar}>
          <div className={styles.tabs} role="group" aria-label={t('nav.tasks')}>
            <button type="button" onClick={() => setQuickFilter('ALL')} className={styles.tab} aria-pressed={quickFilter === 'ALL'}>
              {t('tasks.all')} ({tasks.length})
            </button>
            <button type="button" onClick={() => setQuickFilter('MINE')} className={styles.tab} aria-pressed={quickFilter === 'MINE'}>
              {tr('Assigned to me')}
            </button>
            <button type="button" onClick={() => setQuickFilter('MY_TEAM')} className={styles.tab} aria-pressed={quickFilter === 'MY_TEAM'}>
              {tr('My Team')}
            </button>
            <button type="button" onClick={() => setQuickFilter('MY_SUBTEAM')} className={styles.tab} aria-pressed={quickFilter === 'MY_SUBTEAM'}>
              {tr('My Subteam')}
            </button>
            <button type="button" onClick={() => setQuickFilter('UNASSIGNED')} className={styles.tab} aria-pressed={quickFilter === 'UNASSIGNED'}>
              {tr('Unassigned')}
            </button>
            <button type="button" onClick={() => setQuickFilter('OPEN')} className={styles.tab} aria-pressed={quickFilter === 'OPEN'}>
              {t('tasks.open')}
            </button>
            <button
              type="button"
              onClick={() => setQuickFilter('BLOCKED')}
              className={`${styles.tab} ${styles.tabBlocked}`}
              aria-pressed={quickFilter === 'BLOCKED'}
            >
              {t('status.blocked')}
            </button>
            <button
              type="button"
              onClick={() => setQuickFilter('COMPLETED')}
              className={`${styles.tab} ${styles.tabDone}`}
              aria-pressed={quickFilter === 'COMPLETED'}
            >
              {t('status.completed')}
            </button>
          </div>

          <div className={styles.filters}>
            <div className={styles.searchWrap}>
              <Search size={13} className={styles.searchIcon} aria-hidden="true" />
              <input
                ref={searchField}
                type="search"
                maxLength={TASK_SEARCH_MAX_LENGTH}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label={t('tasks.searchPlaceholder')}
                placeholder={t('tasks.searchPlaceholder')}
                className={styles.searchInput}
              />
            </div>
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              aria-label={tr('Priority')}
              className={styles.selectControl}
            >
              <option value="">{t('tasks.allPriorities')}</option>
              <option value="LOW">{tr('Low')}</option>
              <option value="NORMAL">{tr('Normal')}</option>
              <option value="HIGH">{tr('High')}</option>
              <option value="CRITICAL">{tr('Critical')}</option>
              <option value="URGENT">{tr('Urgent')}</option>
            </select>
            <button type="button" className={`${styles.tab} ${styles.tabBlocked}`}
              aria-pressed={overdueOnly} onClick={() => setOverdueOnly(value => !value)}>
              {tc.overdueOnly}
            </button>
            {hasFilters && <button type="button" className="btn btn-secondary" onClick={clearFilters}>{tc.clearFilters}</button>}
          </div>
        </div>

        {/* Content Area */}
        {loading || (overdueOnly && now === null) ? (
          <LoadingState message={t('tasks.loading')} />
        ) : error ? (
          <ErrorState message={error} onRetry={fetchTasks} />
        ) : filteredTasks.length === 0 ? (
          <EmptyState title={hasFilters ? tc.noResults : t('empty.tasks')} description={hasFilters ? undefined : t('empty.tasks.desc')} />
        ) : (
          <div className={styles.results}>
            <ul className={styles.mobileTasks} role="list" aria-label={t('nav.tasks')}>
              {visibleTasks.map((item) => (
                <li key={item.id} className={item.status === 'BLOCKED' ? styles.rowBlocked : undefined}>
                  <RecordIdentifier code={item.taskNumber} />
                  <Link href={taskLink(item.id)} onClick={() => rememberScroll()} className={styles.mobileTitle}>
                    {item.title}
                  </Link>
                  <div className={styles.mobileBadges}>
                    <StatusBadge status={item.status} />
                    <PriorityBadge priority={item.priority} />
                  </div>
                  {item.blockedReason && (
                    <div className={styles.blockedNote}>
                      <AlertTriangle size={11} aria-hidden="true" />
                      {item.blockedReason}
                    </div>
                  )}
                  <dl className={styles.mobileMeta}>
                    {(item.sourceIdentifier || item.sourceType) && <div><dt>{tr('Source')}</dt><dd>{item.sourceIdentifier || item.sourceType}</dd></div>}
                    {item.assignedUnitName && <div><dt>{tr('Assigned Unit')}</dt><dd>{item.assignedUnitName}</dd></div>}
                    {item.assignedUserDisplayName && <div><dt>{tr('Assigned User')}</dt><dd>{item.assignedUserDisplayName}</dd></div>}
                    {item.owningUnitName && <div><dt>{tr('Owning Unit')}</dt><dd>{item.owningUnitName}</dd></div>}
                    {item.dueAt && <div><dt>{tr('Due')}</dt><dd>{deadlineLabel(item)}</dd></div>}
                  </dl>
                </li>
              ))}
            </ul>
            <div className={styles.tableScroll} role="region" aria-label={t('nav.tasks')} tabIndex={0}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th style={{ width: '115px' }}>{tr('Identifier')}</th>
                    <th>{tr('Title & Summary')}</th>
                    <th style={{ width: '125px' }}>{tr('Source')}</th>
                    <th style={{ width: '95px' }}>{tr('Priority')}</th>
                    <th style={{ width: '120px' }}>{tr('Status')}</th>
                    <th style={{ width: '150px' }}>{tr('Assigned Unit')}</th>
                    <th style={{ width: '140px' }}>{tr('Assigned User')}</th>
                    <th style={{ width: '140px' }}>{tr('Owning Unit')}</th>
                    <th style={{ width: '120px' }}>{tr('Due')}</th>
                    {canAssign && <th style={{ width: '190px' }}>{tc.reassign}</th>}
                  </tr>
                </thead>
                <tbody>
                  {visibleTasks.map((item) => {
                    const href = taskLink(item.id);
                    const isBlocked = item.status === 'BLOCKED';
                    const isReassigning = reassignTaskId === item.id;
                    return (
                      <tr
                        key={item.id}
                        onClick={() => { if (!isReassigning) { rememberScroll(); router.push(href); } }}
                        className={`${styles.row} ${isBlocked ? styles.rowBlocked : ''}`}
                      >
                        <td>
                          <RecordIdentifier code={item.taskNumber} />
                        </td>
                        <td>
                          <Link href={href} onClick={(e) => { e.stopPropagation(); rememberScroll(); }} className={styles.titleLink}>
                            {item.title}
                          </Link>
                          {item.blockedReason && (
                            <div className={styles.blockedNote}>
                              <AlertTriangle size={11} />
                              {item.blockedReason}
                            </div>
                          )}
                        </td>
                        <td className={styles.monoMeta}>{item.sourceIdentifier || item.sourceType || '—'}</td>
                        <td>
                          <PriorityBadge priority={item.priority} />
                        </td>
                        <td>
                          <StatusBadge status={item.status} />
                        </td>
                        <td className={styles.monoMeta}>
                          {item.assignedUnitName || <span className={styles.muted}>—</span>}
                        </td>
                        <td style={{ fontSize: '12px' }}>
                          {item.assignedUserDisplayName || <span className={styles.muted}>—</span>}
                        </td>
                        <td className={styles.monoMeta}>
                          {item.owningUnitName || <span className={styles.muted}>—</span>}
                        </td>
                        <td className={styles.monoMeta}>{deadlineLabel(item)}</td>
                        {canAssign && (
                          <td onClick={(e) => e.stopPropagation()}>
                            {isReassigning ? (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                {reassignLoading ? (
                                  <span role="status" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{tc.loadingAssignOptions}</span>
                                ) : reassignOptionsError ? (
                                  <div role="alert" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                    <span style={{ color: 'var(--status-danger)', fontSize: 11 }}>{reassignOptionsError}</span>
                                    <div style={{ display: 'flex', gap: 4 }}>
                                      <button type="button" className="btn btn-secondary" onClick={() => void openInlineReassign(item)}>{tc.retry}</button>
                                      <button type="button" className="btn btn-secondary" onClick={() => { reassignRequestRef.current++; setReassignTaskId(null); }}>{tc.close}</button>
                                    </div>
                                  </div>
                                ) : (
                                  <>
                                    <select
                                      aria-label={tr('Assigned Unit')}
                                      value={reassignUnitId}
                                      onChange={(e) => {
                                        const nextUnit = e.target.value;
                                        setReassignUnitId(nextUnit);
                                        const stillEligible = (reassignOptions?.assignees ?? []).some(
                                          (a) => a.id === reassignUserId && (nextUnit ? a.unitIds.includes(nextUnit) : Boolean(reassignOptions?.canAssignWithoutUnit)),
                                        );
                                        if (!stillEligible) setReassignUserId('');
                                      }}
                                      disabled={reassignBusy || !reassignOptions}
                                    >
                                      {reassignOptions?.canAssignWithoutUnit && (
                                        <option value="">{tc.unassignedOption}</option>
                                      )}
                                      {(reassignOptions?.units ?? []).map((u) => (
                                        <option key={u.id} value={u.id}>{u.name}</option>
                                      ))}
                                    </select>
                                    <select
                                      aria-label={tr('Assigned User')}
                                      value={reassignUserId}
                                      onChange={(e) => setReassignUserId(e.target.value)}
                                      disabled={reassignBusy || !reassignOptions || (!reassignUnitId && !reassignOptions.canAssignWithoutUnit)}
                                    >
                                      <option value="">{tc.unassignedOption}</option>
                                      {(reassignOptions?.assignees ?? [])
                                        .filter((a) => reassignUnitId ? a.unitIds.includes(reassignUnitId) : Boolean(reassignOptions?.canAssignWithoutUnit))
                                        .map((a) => (
                                          <option key={a.id} value={a.id}>{a.displayName}</option>
                                        ))}
                                    </select>
                                    {reassignError && <span role="alert" style={{ color: 'var(--status-danger)', fontSize: 11 }}>{reassignError}</span>}
                                    <div style={{ display: 'flex', gap: 4 }}>
                                      <button
                                        type="button"
                                        className="btn btn-primary"
                                        disabled={
                                          reassignBusy ||
                                          !reassignOptions ||
                                          (reassignUnitId === (item.assignedUnitId ?? '') && reassignUserId === (item.assignedUserId ?? ''))
                                        }
                                        onClick={() => void submitInlineReassign(item.id)}
                                      >
                                        {tc.saveAssignment}
                                      </button>
                                      <button type="button" className="btn btn-secondary" disabled={reassignBusy} onClick={() => { reassignRequestRef.current++; setReassignTaskId(null); }}>{tc.close}</button>
                                    </div>
                                  </>
                                )}
                              </div>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-secondary"
                                disabled={['COMPLETED', 'CANCELLED'].includes(item.status)}
                                onClick={() => void openInlineReassign(item)}
                              >
                                {tc.reassign}
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {filteredTasks.length > TASKS_PAGE_SIZE && (
              <nav className="data-table-pagination" aria-label={tc.paginationAria}>
                <span role="status">
                  {tc.showingRange(taskRangeStart, taskRangeEnd, filteredTasks.length)}
                </span>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={safeTaskPage <= 1}
                  onClick={() => setPage(Math.max(1, safeTaskPage - 1))}
                >
                  {tc.previous}
                </button>
                <span>
                  {safeTaskPage} / {totalTaskPages}
                </span>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={safeTaskPage >= totalTaskPages}
                  onClick={() => setPage(Math.min(totalTaskPages, safeTaskPage + 1))}
                >
                  {tc.next}
                </button>
              </nav>
            )}
          </div>
        )}
      </div>

      {/* New Task Modal */}
      {canCreate && showCreateModal && (
        <div
          className="dialog-overlay dialog-overlay-top"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !createSubmitting) setShowCreateModal(false);
          }}
        >
          <form
            onSubmit={handleCreateTask}
            className="dialog-surface form-dialog-surface"
            role="dialog"
            aria-modal="true"
            aria-label={tc.modalAria}
          >
            <div className="dialog-header">
              <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 650, display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                <CheckSquare size={16} color="var(--accent-primary)" />
                {tr('Create Operational Task')}
              </h3>
              <button
                type="button"
                aria-label={tc.close}
                disabled={createSubmitting}
                onClick={() => setShowCreateModal(false)}
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
              >
                <X size={16} />
              </button>
            </div>

            {createError && (
              <div role="alert" className={styles.alertError}>
                {createError}
              </div>
            )}

            <div className="dialog-body form-dialog-body">
              <div>
                <label className={styles.fieldLabel}>{tr('Title')} *</label>
                <input
                  type="text"
                  value={createForm.title}
                  onChange={(e) => setCreateForm({ ...createForm, title: e.target.value })}
                  placeholder={tr('e.g. Secure digital media from workstation')}
                  className={styles.fieldControl}
                  required
                />
              </div>

              <div>
                <label className={styles.fieldLabel}>{tr('Description / Brief')}</label>
                <textarea
                  value={createForm.description}
                  onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })}
                  rows={3}
                  placeholder={tr('Operational context, expected output, safety notes...')}
                  className={styles.fieldControl}
                />
              </div>

              <div className={styles.modalGrid}>
                <div>
                  <label className={styles.fieldLabel}>{tr('Priority')}</label>
                  <select
                    value={createForm.priority}
                    onChange={(e) => setCreateForm({ ...createForm, priority: e.target.value as TaskPriority })}
                    className={styles.fieldControl}
                  >
                    <option value="LOW">{tr('Low')}</option>
                    <option value="NORMAL">{tr('Normal')}</option>
                    <option value="HIGH">{tr('High')}</option>
              <option value="CRITICAL">{tr('Critical')}</option>
                          <option value="URGENT">{tr('Urgent')}</option>
                  </select>
                </div>

                <div>
                  <label className={styles.fieldLabel}>{tr('Due At (Optional)')}</label>
                  <input
                    type="datetime-local"
                    value={createForm.dueAt || ''}
                    onChange={(e) => setCreateForm({ ...createForm, dueAt: e.target.value })}
                    className={styles.fieldControl}
                  />
                </div>
              </div>

              <div className={styles.modalGrid}>
                <div>
                  <label className={styles.fieldLabel}>{tr('Assigned to Team / Subteam')}</label>
                  <select
                    value={createForm.assignedUnitId || ''}
                    onChange={(e) => {
                      const nextUnit = e.target.value || undefined;
                      const keepUser = createForm.assignedUserId && memberships.some(
                        (m) => m.userId === createForm.assignedUserId && (!nextUnit || (m.units ?? []).some((u) => u.id === nextUnit))
                      );
                      setCreateForm({
                        ...createForm,
                        assignedUnitId: nextUnit,
                        assignedUserId: keepUser ? createForm.assignedUserId : undefined,
                        autoAssign: nextUnit ? createForm.autoAssign : false,
                      });
                    }}
                    className={styles.fieldControl}
                  >
                    <option value="">{tr('Unassigned')}</option>
                    {units.map((unit) => (
                      <option key={unit.id} value={unit.id}>
                        {unit.parentUnitId
                          ? `${units.find((parent) => parent.id === unit.parentUnitId)?.name ?? 'Team'} → ${unit.name}`
                          : unit.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={styles.fieldLabel}>{tr('Assigned to User')}</label>
                  <select
                    value={createForm.assignedUserId || ''}
                    onChange={(e) => {
                      const nextUser = e.target.value || undefined;
                      setCreateForm({
                        ...createForm,
                        assignedUserId: nextUser,
                        autoAssign: nextUser ? false : createForm.autoAssign,
                      });
                    }}
                    className={styles.fieldControl}
                  >
                    <option value="">{tr('No individual assignee')}</option>
                    {memberships
                      .filter(
                        (membership) =>
                          membership.user &&
                          (!createForm.assignedUnitId ||
                            (membership.units ?? []).some((u) => u.id === createForm.assignedUnitId))
                      )
                      .map((membership) => (
                        <option key={membership.userId} value={membership.userId}>
                          {membership.user?.displayName}
                        </option>
                      ))}
                  </select>
                </div>
              </div>
              {createForm.assignedUnitId && !createForm.assignedUserId && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-secondary)', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(createForm.autoAssign)}
                    onChange={(e) => setCreateForm({ ...createForm, autoAssign: e.target.checked })}
                  />
                  <span>{tc.autoAssignLabel}</span>
                </label>
              )}

              <div className={styles.modalGrid}>
                <div>
                  <label className={styles.fieldLabel}>{tr('Source Type')}</label>
                  <select
                    value={createForm.sourceType || 'MANUAL'}
                    onChange={(e) => setCreateForm({ ...createForm, sourceType: e.target.value as any })}
                    className={styles.fieldControl}
                  >
                    <option value="MANUAL">{tr('Manual')}</option>
                    <option value="INCIDENT">{tr('Incident')}</option>
                    <option value="CASE">{tr('Case')}</option>
                    <option value="INJECT">{tc.sourceDirect}</option>
                    <option value="COURT_CASE">{tr('Court Case')}</option>
                    <option value="MEDICAL">{tc.medicalLabel}</option>
                  </select>
                </div>
                <div>
                  <label className={styles.fieldLabel}>{tr('Source Resource')}</label>
                  <div className={styles.sourceBox}>{sourceContext || tc.sourceHint}</div>
                </div>
              </div>
            </div>

            <div className="dialog-footer">
              <button
                type="button"
                disabled={createSubmitting}
                onClick={() => setShowCreateModal(false)}
                className="btn btn-secondary"
              >
                {tr('Cancel')}
              </button>
              <button type="submit" disabled={createSubmitting} className="btn btn-primary">
                {createSubmitting ? tc.creating : tc.createSubmit}
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
