'use client';

import React, { useEffect, useState, useTransition, useRef } from 'react';
import { useRouter } from 'next/navigation';
import layout from '@/components/admin/AdminWorkspace.module.css';
import { AppShell } from '@/components/layout/AppShell';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import { DataTable, Column } from '@/components/common/DataTable';
import { StatusBadge } from '@/components/common/Badges';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { useEvent } from '@/contexts/EventContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import {
  Calendar,
  Plus,
  RefreshCw,
  X,
  Copy,
  Archive,
  ArrowRight,
  Edit2,
  Sliders,
  CheckCircle2,
  AlertTriangle,
  Globe,
  Clock,
  Building2,
  BarChart3,
  Radio,
  Shield,
  Database,
  MoreHorizontal,
} from 'lucide-react';
import { CAPABILITY_CATALOG } from '@cyris/contracts';
import { COMMON_TIMEZONES, SUPPORTED_LOCALES } from '@/lib/i18n';
import styles from './events.module.css';

function EventTemplateAction({ eventId, onApplied }: { eventId: string; onApplied: () => void }) {
  const { locale } = usePreferences();
  const cs = locale === 'cs';
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const initialize = async () => {
    setSaving(true);
    setMessage('');
    setFailed(false);
    try {
      const response = await apiClient.initializeTeamTemplates(eventId);
      if (!response.ok || !response.data) throw new Error(response.error);
      const { rolesCreated, unitsCreated } = response.data;
      setMessage(rolesCreated || unitsCreated
        ? (cs ? `Přidáno · týmy +${unitsCreated}, role +${rolesCreated}` : `Added · teams +${unitsCreated}, roles +${rolesCreated}`)
        : (cs ? 'Všechny týmy a role už jsou připravené.' : 'All teams and roles are already in place.'));
      if (unitsCreated) onApplied();
    } catch (err) {
      setFailed(true);
      setMessage((err instanceof Error && err.message) || (cs ? 'Týmy a role se nepodařilo doplnit.' : 'Unable to add the exercise teams and roles.'));
    } finally {
      setSaving(false);
    }
  };
  return <div style={{ marginBottom: '12px' }}>
    <button type="button" className="btn btn-secondary" disabled={saving} onClick={initialize}>
      {saving ? (cs ? 'Doplňuji…' : 'Adding…') : (cs ? 'Doplnit týmy a role' : 'Add missing teams and roles')}
    </button>
    {message && <p role={failed ? 'alert' : 'status'}>{message}</p>}
  </div>;
}

interface EventItem {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  status: 'DRAFT' | 'PREPARATION' | 'ACTIVE' | 'CLOSED' | 'ARCHIVED' | string;
  defaultLocale: string;
  defaultTimezone: string;
  startsAt?: string | null;
  endsAt?: string | null;
  archivedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

const LIFECYCLE_OPTIONS: Array<{ value: string; label: string; description: string }> = [
  { value: 'DRAFT', label: 'Draft', description: 'Early planning phase. Not visible to regular participants.' },
  { value: 'PREPARATION', label: 'Preparation', description: 'Fully administrable structure & injects. Excluded from active operations.' },
  { value: 'ACTIVE', label: 'Active', description: 'Live exercise operation. Visible and accessible to authorized participants.' },
  { value: 'CLOSED', label: 'Closed', description: 'Operational exercise concluded. Read-mostly evaluation & reporting.' },
  { value: 'ARCHIVED', label: 'Archived', description: 'Historical record. Preserved for after-action review.' },
];

const EVENT_ACTION_COPY: Record<string,{more:string; archiveQuestion:string; archiveHelp:string; archiveFailure:string; archiving:string; messages:string}> = {
  cs: {more:'Další akce',archiveQuestion:'Archivovat operaci',archiveHelp:'Operace přejde do historického režimu pouze pro čtení.',archiveFailure:'Operaci se nepodařilo archivovat.',archiving:'Archivuji…',messages:'Zprávy'},
  en: {more:'More actions',archiveQuestion:'Archive operation',archiveHelp:'The operation will move to read-only historical status.',archiveFailure:'Unable to archive the operation.',archiving:'Archiving…',messages:'Messages'},
  de: {more:'Weitere Aktionen',archiveQuestion:'Operation archivieren',archiveHelp:'Die Operation wird schreibgeschützt archiviert.',archiveFailure:'Die Operation konnte nicht archiviert werden.',archiving:'Wird archiviert…',messages:'Nachrichten'},
  pl: {more:'Więcej działań',archiveQuestion:'Archiwizuj operację',archiveHelp:'Operacja przejdzie do archiwum tylko do odczytu.',archiveFailure:'Nie udało się zarchiwizować operacji.',archiving:'Archiwizowanie…',messages:'Wiadomości'},
};

function foldOperationSearch(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ł/g, 'l').trim();
}

export default function AdminEventsPage() {
  const router = useRouter();
  const { hasPermission, isPlatformAdmin } = useAuth();
  const { selectEvent, currentEvent } = useEvent();
  const { formatDate, formatTime, t, locale } = usePreferences();
  const cs = locale === 'cs';

  const copy = EVENT_ACTION_COPY[locale] ?? EVENT_ACTION_COPY.en!;
  const [expandedActions,setExpandedActions] = useState<string|null>(null);
  const [archivingEvent,setArchivingEvent] = useState<EventItem|null>(null);
  const [archiveSubmitting,setArchiveSubmitting] = useState(false);
  const [archiveError,setArchiveError] = useState<string|null>(null);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const searchField = useRef<HTMLInputElement>(null);
  const query = foldOperationSearch(search);
  const hasFilters = search.length > 0 || statusFilter !== 'ALL';
  const filteredEvents = events.filter((item) =>
    (statusFilter === 'ALL' || item.status === statusFilter) &&
    (!query || [item.name, item.slug, item.description ?? ''].some((value) => foldOperationSearch(value).includes(query)))
  );
  const eventRequest=useRef(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createForm, setCreateForm] = useState({
    name: '',
    slug: '',
    description: '',
    status: 'PREPARATION',
    defaultLocale: 'cs',
    defaultTimezone: 'Europe/Prague',
    startsAt: '',
    endsAt: '',
  });

  // Edit Modal
  const [editingEvent, setEditingEvent] = useState<EventItem | null>(null);
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({
    name: '',
    description: '',
    status: '',
    defaultLocale: 'cs',
    defaultTimezone: 'Europe/Prague',
    startsAt: '',
    endsAt: '',
  });

  // Duplicate Modal
  const [duplicatingEvent, setDuplicatingEvent] = useState<EventItem | null>(null);
  const [dupSubmitting, setDupSubmitting] = useState(false);
  const [dupError, setDupError] = useState<string | null>(null);
  const [dupForm, setDupForm] = useState({
    name: '',
    slug: '',
    description: '',
    startsAt: '',
    endsAt: '',
  });

  // Quick Units & Capabilities Modal
  const [inspectingEvent, setInspectingEvent] = useState<EventItem | null>(null);
  const [eventUnits, setEventUnits] = useState<any[]>([]);
  const [unitsLoading, setUnitsLoading] = useState(false);
  const [unitsError, setUnitsError] = useState('');
  const [unitsRevision, setUnitsRevision] = useState(0);
  const [editingUnitCaps, setEditingUnitCaps] = useState<any | null>(null);
  const [selectedCaps, setSelectedCaps] = useState<string[]>([]);
  const [savingCaps, setSavingCaps] = useState(false);
  const [capsLoading,setCapsLoading]=useState(false),[capsError,setCapsError]=useState(''),[capsLoadedKey,setCapsLoadedKey]=useState('');
  const capsRequest=useRef(0);
  const capsKey=inspectingEvent&&editingUnitCaps?inspectingEvent.id+':'+editingUnitCaps.id:'';
  useDialogAccessibility(showCreateModal || Boolean(editingEvent) || Boolean(duplicatingEvent) || Boolean(inspectingEvent) || Boolean(archivingEvent), () => { if (!createSubmitting && !editSubmitting && !dupSubmitting && !savingCaps && !archiveSubmitting) { setShowCreateModal(false); setEditingEvent(null); setDuplicatingEvent(null); setInspectingEvent(null); setArchivingEvent(null); } });

  const canManage = hasPermission('event.create') || hasPermission('platform.manage');

  const fetchEvents = async () => {
    const request=++eventRequest.current;
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getEvents();
      if(request!==eventRequest.current)return;
      if (res.ok && res.data) {
        setEvents(res.data as EventItem[]);
      } else {
        setError('Failed to load exercise editions');
      }
    } catch (err: any) {
      if(request===eventRequest.current)setError(err.message || 'Network error');
    } finally {
      if(request===eventRequest.current)setLoading(false);
    }
  };

  useEffect(() => {
    void fetchEvents();
    return()=>{eventRequest.current++;};
  }, []);

  // Handle Create Event
  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createForm.name.trim() || !createForm.slug.trim()) {
      setCreateError('Name and slug are required');
      return;
    }

    setCreateSubmitting(true);
    setCreateError(null);
    try {
      const res = await apiClient.createEvent({
        name: createForm.name.trim(),
        slug: createForm.slug.trim().toLowerCase(),
        description: createForm.description.trim() || undefined,
        status: createForm.status,
        defaultLocale: createForm.defaultLocale,
        defaultTimezone: createForm.defaultTimezone,
        startsAt: createForm.startsAt ? new Date(createForm.startsAt).toISOString() : undefined,
        endsAt: createForm.endsAt ? new Date(createForm.endsAt).toISOString() : undefined,
      });

      if (res.ok) {
        setShowCreateModal(false);
        setCreateForm({
          name: '',
          slug: '',
          description: '',
          status: 'PREPARATION',
          defaultLocale: 'cs',
          defaultTimezone: 'Europe/Prague',
          startsAt: '',
          endsAt: '',
        });
        void fetchEvents();
      } else {
        setCreateError(res.error || 'Failed to create event');
      }
    } catch (err: any) {
      setCreateError(err.message);
    } finally {
      setCreateSubmitting(false);
    }
  };

  // Open Edit Modal
  const openEditModal = (event: EventItem) => {
    setEditingEvent(event);
    setEditError(null);
    setEditForm({
      name: event.name,
      description: event.description || '',
      status: event.status,
      defaultLocale: event.defaultLocale || 'cs',
      defaultTimezone: event.defaultTimezone || 'Europe/Prague',
      startsAt: event.startsAt ? event.startsAt.slice(0, 16) : '',
      endsAt: event.endsAt ? event.endsAt.slice(0, 16) : '',
    });
  };

  // Handle Update Event
  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEvent) return;

    setEditSubmitting(true);
    setEditError(null);
    try {
      const res = await apiClient.updateEvent(editingEvent.id, {
        name: editForm.name.trim(),
        description: editForm.description.trim() || null,
        status: editForm.status,
        defaultLocale: editForm.defaultLocale,
        defaultTimezone: editForm.defaultTimezone,
        startsAt: editForm.startsAt ? new Date(editForm.startsAt).toISOString() : null,
        endsAt: editForm.endsAt ? new Date(editForm.endsAt).toISOString() : null,
      });

      if (res.ok) {
        setEditingEvent(null);
        void fetchEvents();
      } else {
        setEditError(res.error || 'Failed to update event');
      }
    } catch (err: any) {
      setEditError(err.message);
    } finally {
      setEditSubmitting(false);
    }
  };

  // Open Duplicate Modal
  const openDuplicateModal = (event: EventItem) => {
    setDuplicatingEvent(event);
    setDupError(null);
    const yearMatch = event.name.match(/\d{4}/);
    let nextName = `${event.name} (Copy)`;
    let nextSlug = `${event.slug}-copy`;
    if (yearMatch) {
      const currentYear = parseInt(yearMatch[0], 10);
      const nextYear = currentYear + 1;
      nextName = event.name.replace(yearMatch[0], String(nextYear));
      nextSlug = event.slug.replace(yearMatch[0], String(nextYear));
    }
    setDupForm({
      name: nextName,
      slug: nextSlug,
      description: event.description || '',
      startsAt: '',
      endsAt: '',
    });
  };

  // Handle Duplicate Event
  const handleDuplicate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!duplicatingEvent) return;

    setDupSubmitting(true);
    setDupError(null);
    try {
      const res = await apiClient.duplicateEvent(duplicatingEvent.id, {
        name: dupForm.name.trim(),
        slug: dupForm.slug.trim().toLowerCase(),
        description: dupForm.description.trim() || undefined,
        startsAt: dupForm.startsAt ? new Date(dupForm.startsAt).toISOString() : undefined,
        endsAt: dupForm.endsAt ? new Date(dupForm.endsAt).toISOString() : undefined,
      });

      if (res.ok) {
        setDuplicatingEvent(null);
        void fetchEvents();
      } else {
        setDupError(res.error || 'Failed to duplicate event');
      }
    } catch (err: any) {
      setDupError(err.message);
    } finally {
      setDupSubmitting(false);
    }
  };

  const openArchiveDialog = (event: EventItem) => {
    setArchiveError(null);
    setArchivingEvent(event);
  };
  const handleArchive = async () => {
    if (!archivingEvent || archiveSubmitting || !canManage || archivingEvent.status === 'ARCHIVED') return;
    setArchiveSubmitting(true);
    setArchiveError(null);
    try {
      const res = await apiClient.archiveEvent(archivingEvent.id);
      if (!res.ok) throw new Error(res.error || copy.archiveFailure);
      setArchivingEvent(null);
      void fetchEvents();
    } catch (err) {
      setArchiveError(err instanceof Error && err.message ? err.message : copy.archiveFailure);
    } finally {
      setArchiveSubmitting(false);
    }
  };

  // Handle Enter Event Context
  const handleEnterEvent = (event: EventItem) => {
    selectEvent(event.id);
    router.push(`/events/${event.id}/overview`);
  };

  // Open Units & Capabilities Inspector
  const openUnitsInspector = (event: EventItem) => {
    setInspectingEvent(event);
    setEventUnits([]);
    setUnitsLoading(true);
    setUnitsError('');
    setEditingUnitCaps(null);
  };
  const inspectedId = inspectingEvent?.id;
  useEffect(() => {
    if (!inspectedId) return;
    let current = true;
    setUnitsError('');
    setUnitsLoading(true);
    apiClient.getEventUnits(inspectedId).then(result => {
      if (!current) return;
      if (result.ok && result.data) setEventUnits(result.data);
      else setUnitsError(result.error || (cs ? 'Týmy se nepodařilo načíst.' : 'Unable to load teams.'));
    }).catch(() => {
      if (current) setUnitsError(cs ? 'Týmy se nepodařilo načíst.' : 'Unable to load teams.');
    }).finally(() => { if (current) setUnitsLoading(false); });
    return () => { current = false; };
  }, [inspectedId, unitsRevision, cs]);

  // Never carry selection from one team into another. A failed load cannot be saved.
  const openUnitCapsEditor=(unit:any)=>{
    capsRequest.current++;setSelectedCaps([]);setCapsLoadedKey('');setCapsError('');setCapsLoading(true);setEditingUnitCaps(unit);
  };
  useEffect(()=>{
    if(!capsKey||!inspectingEvent||!editingUnitCaps)return;
    const request=++capsRequest.current;
    setCapsLoading(true);setCapsError('');setCapsLoadedKey('');setSelectedCaps([]);
    void apiClient.getUnitCapabilities(inspectingEvent.id,editingUnitCaps.id).then(res=>{
      if(request!==capsRequest.current)return;
      if(!res.ok||!res.data)throw new Error(res.error||(cs?'Oprávnění týmu nelze načíst.':'Unable to load team capabilities.'));
      setSelectedCaps(res.data.map((c:any)=>c.capabilityKey));setCapsLoadedKey(capsKey);
    }).catch(err=>{if(request===capsRequest.current)setCapsError(err instanceof Error?err.message:'Unable to load capabilities');})
      .finally(()=>{if(request===capsRequest.current)setCapsLoading(false);});
    return()=>{capsRequest.current++;};
  },[capsKey,cs]);
  const closeCaps=()=>{if(savingCaps)return;capsRequest.current++;setEditingUnitCaps(null);setCapsLoadedKey('');setSelectedCaps([]);setCapsError('');setCapsLoading(false);};
  const handleSaveUnitCaps=async()=>{
    if(!inspectingEvent||!editingUnitCaps||savingCaps||capsLoading||capsLoadedKey!==capsKey)return;
    const request=++capsRequest.current;
    setSavingCaps(true);setCapsError('');
    try{
      const res=await apiClient.setUnitCapabilities(inspectingEvent.id,editingUnitCaps.id,selectedCaps);
      if(request!==capsRequest.current)return;
      if(!res.ok)throw new Error(res.error||(cs?'Uložení se nezdařilo.':'Unable to save capabilities.'));
      setEditingUnitCaps(null);setCapsLoadedKey('');setSelectedCaps([]);setUnitsRevision(n=>n+1);
    }catch(err){if(request===capsRequest.current)setCapsError(err instanceof Error?err.message:'Unable to save capabilities');}
    finally{setSavingCaps(false);}
  };

  const columns: Column<EventItem>[] = [
    {
      header: t('field.name'),
      accessor: (item) => (
        <div>
          <div className={styles.operationName} style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            {item.name}
            {currentEvent?.id === item.id && (
              <span
                style={{
                  fontSize: '9px',
                  fontWeight: 700,
                  padding: '1px 5px',
                  borderRadius: 'var(--radius-xs)',
                  background: 'var(--accent-subtle)',
                  color: 'var(--accent-active)',
                  border: '1px solid var(--accent-primary)',
                }}
              >
                {t('events.selected')}
              </span>
            )}
          </div>
          <div className={styles.slug}>{item.slug}</div>
          {item.description && (
            <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '2px' }}>{item.description}</div>
          )}
        </div>
      ),
      sortKey: 'name',
    },
    {
      header: t('field.status'),
      accessor: (item) => <StatusBadge status={item.status} />,
      sortKey: 'status',
      width: '120px',
    },
    {
      key: 'localeTimezone',
      header: t('field.localeTimezone'),
      accessor: (item) => (
        <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            <Globe size={11} color="var(--text-muted)" />
            <span style={{ textTransform: 'uppercase', fontWeight: 600 }}>{item.defaultLocale}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px' }}>
            <Clock size={11} color="var(--text-muted)" />
            <span>{item.defaultTimezone}</span>
          </div>
        </div>
      ),
      width: '160px',
    },
    {
      key: 'schedule',
      header: t('field.schedule'),
      accessor: (item) => (
        <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
          {item.startsAt ? (
            <div>
              <span>{formatDate(item.startsAt)}</span>
              {item.endsAt && (
                <span style={{ color: 'var(--text-muted)' }}> → {formatDate(item.endsAt)}</span>
              )}
            </div>
          ) : (
            <span style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>{t('empty.unscheduled')}</span>
          )}
        </div>
      ),
      width: '180px',
    },
    {
      key: 'actions',
      header: t('field.actions'),
      accessor: (item) => {
        const canExcon = isPlatformAdmin || hasPermission('scenario.manage', item.id);
        const canBroadcast = canExcon && item.status !== 'CLOSED' && item.status !== 'ARCHIVED';
        const hasSecondary = canBroadcast || isPlatformAdmin || canManage;
        const expanded = expandedActions === item.id;
        const triggerId = 'event-actions-' + item.id;
        return (
        <div className={styles.rowActions}><div className={styles.actionGroup}>
          <button
            onClick={() => handleEnterEvent(item)}
            className="btn btn-secondary"
            title={t('events.enterHint')}
            style={{ fontSize: '11px', padding: '3px 8px' }}
          >
            <ArrowRight size={12} color="var(--accent-active)" />
            {t('action.enter')}
          </button>
          {canExcon && <button type="button" className="btn btn-secondary"
            title={t('events.exconHint')}
            onClick={() => router.push('/events/' + item.id + '/excon')}
            style={{fontSize:'11px',padding:'3px 7px'}}>
            <BarChart3 size={12}/> EXCON
          </button>}
          {hasSecondary && <button type="button" id={triggerId} className="btn btn-ghost"
            aria-expanded={expanded} aria-controls={triggerId+'-panel'} aria-label={copy.more+' · '+item.name}
            onClick={()=>setExpandedActions(expanded?null:item.id)}><MoreHorizontal size={16} aria-hidden="true"/>{copy.more}</button>}
          </div>
          {hasSecondary && <div id={triggerId+'-panel'} className={styles.secondaryActions} hidden={!expanded}
            onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();setExpandedActions(null);document.getElementById(triggerId)?.focus();}}}
            onClick={e=>{if(e.target instanceof Element && e.target.closest('button')){setExpandedActions(null);document.getElementById(triggerId)?.focus();}}}>
          {canBroadcast && <button className="btn btn-secondary"
            title={t('events.broadcastHint')}
            onClick={() => router.push('/events/' + item.id + '/broadcast')}
            style={{fontSize:'11px',padding:'3px 7px'}}>
            <Radio size={12}/> {copy.messages}
          </button>}
          {isPlatformAdmin && <button className="btn btn-secondary"
            title={t('events.reportHint')}
            onClick={() => router.push('/admin/events/' + item.id + '/report')}
            style={{fontSize:'11px',padding:'3px 7px'}}>
            <BarChart3 size={12}/> {t('events.report')}
          </button>}
          {isPlatformAdmin&&<button type="button" className="btn btn-secondary" title={t('events.dataHint')} onClick={()=>router.push('/admin/events/'+item.id+'/data')} style={{fontSize:'11px',padding:'3px 7px'}}><Database size={12}/> {t('events.data')}</button>}
          {canManage && (
            <>
              <button
                onClick={() => openEditModal(item)}
                className="btn btn-secondary"
                title={t('events.edit')} aria-label={t('events.edit')}
                style={{ fontSize: '11px', padding: '3px 7px' }}
              >
                <Edit2 size={12} aria-hidden="true" /> {t('action.edit')}
              </button>
              <button
                onClick={() => openUnitsInspector(item)}
                className="btn btn-secondary"
                title={t('events.teamsHint')}
                style={{ fontSize: '11px', padding: '3px 7px' }}
              >
                <Building2 size={12} />
                {t('events.teams')}
              </button>
              <button
                onClick={() => openDuplicateModal(item)}
                className="btn btn-secondary"
                title={t('events.duplicate')} aria-label={t('events.duplicate')}
                style={{ fontSize: '11px', padding: '3px 7px' }}
              >
                <Copy size={12} aria-hidden="true" /> {t('action.duplicate')}
              </button>
              {item.status !== 'ARCHIVED' && (
                <button
                  onClick={() => openArchiveDialog(item)}
                  className="btn btn-ghost"
                  title={t('events.archive')} aria-label={t('events.archive')}
                  style={{ fontSize: '11px', padding: '3px 6px', color: 'var(--text-muted)' }}
                >
                  <Archive size={12} aria-hidden="true" /> {t('action.archive')}
                </button>
              )}
            </>
          )}
        </div>}</div>
      );},
      width: '240px',
    },
  ];

  return (
    <AppShell
      breadcrumbs={[
        { label: t('nav.administration'), href: '/admin' },
        { label: t('page.events.title') },
      ]}
    >
      <div className={layout.workspace}>
        <header className={layout.header}>
          <div className={layout.heading}>
            <h1>{t('nav.events')}</h1>
            <p>{t('page.events.subtitle')}</p>
          </div>
          <div className={layout.actions}>
            <button
              onClick={fetchEvents}
              className="btn btn-secondary"
              title={t('action.refresh')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <RefreshCw size={14} className={loading ? 'spin' : ''} />
              {t('action.refresh')}
            </button>
            {canManage && (
              <button
                onClick={() => setShowCreateModal(true)}
                className="btn btn-primary"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <Plus size={15} />
                {t('events.create')}
              </button>
            )}
          </div>
        </header>

        {!loading && !error && events.length > 0 && (
          <section className={styles.filters} aria-label={t('events.filters')}>
            <label className={styles.searchFilter}>
              <span>{t('events.search')}</span>
              <input ref={searchField} className="field-input" type="search" value={search}
                onChange={(e) => setSearch(e.target.value)} placeholder={t('events.searchHint')} />
            </label>
            <label>
              <span>{t('field.status')}</span>
              <select className="field-input" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="ALL">{t('events.allStatuses')}</option>
                {LIFECYCLE_OPTIONS.map(({ value }) => (
                  <option key={value} value={value}>{t('status.' + value.toLowerCase())}</option>
                ))}
              </select>
            </label>
            <div className={styles.filterActions}>
              {hasFilters && (
                <button className="btn btn-secondary" type="button" onClick={() => {
                  setSearch('');
                  setStatusFilter('ALL');
                  searchField.current?.focus();
                }}>{t('events.clear')}</button>
              )}
              <span role="status" className={styles.resultCount}>
                {t('events.count', { shown: filteredEvents.length, total: events.length })}
              </span>
            </div>
          </section>
        )}
        {/* Content */}
        {loading ? (
          <LoadingState message={t('events.loading')} />
        ) : error ? (
          <ErrorState message={error} onRetry={fetchEvents} />
        ) : events.length === 0 ? (
          <EmptyState
            title={t('events.none')}
            description={t('events.noneHelp')}
            actionLabel={canManage ? t('events.create') : undefined}
            onAction={canManage ? () => setShowCreateModal(true) : undefined}
          />
        ) : (
          <div className={styles.operationTable}>
            <DataTable
              columns={columns}
              data={filteredEvents}
              keyExtractor={(item) => item.id}
              pageSize={20} pageResetKey={JSON.stringify([search,statusFilter])}
              emptyTitle={t('events.noMatch')}
            />
          </div>
        )}

        {archivingEvent && <div className="dialog-overlay dialog-overlay-top" role="presentation">
          <div className="dialog-surface form-dialog-surface" role="dialog" aria-modal="true" aria-labelledby="archive-operation-heading" style={{maxWidth:'460px'}}>
            <div className={styles.archiveBody}>
              <h2 id="archive-operation-heading">{copy.archiveQuestion}</h2>
              <strong>{archivingEvent.name}</strong>
              <p>{copy.archiveHelp}</p>
              {archiveError && <p className={styles.capsError} role="alert">{archiveError}</p>}
              <div className={styles.archiveActions}>
                <button type="button" className="btn btn-secondary" disabled={archiveSubmitting} onClick={()=>setArchivingEvent(null)}>{t('action.cancel')}</button>
                <button type="button" className="btn btn-primary" disabled={archiveSubmitting || !canManage} onClick={()=>void handleArchive()}>{archiveSubmitting?copy.archiving:t('action.archive')}</button>
              </div>
            </div>
          </div>
        </div>}

        {/* Modal: Create Event */}
        {showCreateModal && (
          <div className="dialog-overlay dialog-overlay-top" role="presentation">
            <div className="dialog-surface form-dialog-surface" role="dialog" aria-modal="true" aria-label={t('events.create')} style={{ maxWidth: '540px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 18px',
                  background: 'var(--bg-panel)',
                  borderBottom: '1px solid var(--border-default)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Calendar size={16} color="var(--accent-primary)" />
                  <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {t('events.create')}
                  </span>
                </div>
                <button
                  type="button" disabled={createSubmitting} aria-label={t('action.close')}
                  onClick={() => setShowCreateModal(false)}
                  style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleCreate} style={{ padding: '18px' }}>
                {createError && (
                  <div
                    style={{
                      padding: '8px 12px',
                      marginBottom: '14px',
                      background: 'var(--status-danger-bg)',
                      border: '1px solid var(--status-danger)',
                      borderRadius: 'var(--radius-xs)',
                      fontSize: '12px',
                      color: 'var(--status-danger)',
                    }}
                  >
                    {createError}
                  </div>
                )}

                <div style={{ marginBottom: '14px' }}>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    {t('events.name')}
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Český Cybertron 2029"
                    value={createForm.name}
                    onChange={(e) => {
                      const name = e.target.value;
                      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
                      setCreateForm({ ...createForm, name, slug: createForm.slug || slug });
                    }}
                    style={{ width: '100%' }}
                    autoFocus
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                      {t('events.code')}
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. czech-cybertron-2029"
                      value={createForm.slug}
                      onChange={(e) => setCreateForm({ ...createForm, slug: e.target.value })}
                      style={{ width: '100%', fontFamily: 'var(--font-mono)' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                      {t('events.initialStatus')}
                    </label>
                    <select
                      value={createForm.status}
                      onChange={(e) => setCreateForm({ ...createForm, status: e.target.value })}
                      style={{ width: '100%' }}
                    >
                      <option value="DRAFT">{t('status.draft')}</option>
                      <option value="PREPARATION">{t('status.preparation')}</option>
                      <option value="ACTIVE">{t('status.active')}</option>
                    </select>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                      {t('events.language')}
                    </label>
                    <select
                      value={createForm.defaultLocale}
                      onChange={(e) => setCreateForm({ ...createForm, defaultLocale: e.target.value })}
                      style={{ width: '100%' }}
                    >
                      {SUPPORTED_LOCALES.map((l) => (
                        <option key={l.code} value={l.code}>
                          {l.flag} {l.name} ({l.code})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                      {t('events.timezone')}
                    </label>
                    <select
                      value={createForm.defaultTimezone}
                      onChange={(e) => setCreateForm({ ...createForm, defaultTimezone: e.target.value })}
                      style={{ width: '100%' }}
                    >
                      {COMMON_TIMEZONES.map((tz) => (
                        <option key={tz.value} value={tz.value}>
                          {tz.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                      {t('events.start')}
                    </label>
                    <input
                      type="datetime-local"
                      value={createForm.startsAt}
                      onChange={(e) => setCreateForm({ ...createForm, startsAt: e.target.value })}
                      style={{ width: '100%' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                      {t('events.end')}
                    </label>
                    <input
                      type="datetime-local"
                      value={createForm.endsAt}
                      onChange={(e) => setCreateForm({ ...createForm, endsAt: e.target.value })}
                      style={{ width: '100%' }}
                    />
                  </div>
                </div>

                <div style={{ marginBottom: '16px' }}>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    {t('field.description')}
                  </label>
                  <textarea
                    rows={2}
                    placeholder={t('events.descriptionHint')}
                    value={createForm.description}
                    onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })}
                    style={{ width: '100%', resize: 'vertical' }}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(false)}
                    className="btn btn-secondary"
                    disabled={createSubmitting}
                  >
                    {t('action.cancel')}
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={createSubmitting}>
                    {createSubmitting ? t('events.creating') : t('events.create')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal: Edit Event & Lifecycle Transition */}
        {editingEvent && (
          <div className="dialog-overlay dialog-overlay-top" role="presentation">
            <div className="dialog-surface form-dialog-surface" role="dialog" aria-modal="true" aria-label={t('events.editLifecycle')} style={{ maxWidth: '540px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 18px',
                  background: 'var(--bg-panel)',
                  borderBottom: '1px solid var(--border-default)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Edit2 size={16} color="var(--accent-primary)" />
                  <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>
                    Edit Edition Metadata & Lifecycle — {editingEvent.slug}
                  </span>
                </div>
                <button
                  type="button" disabled={editSubmitting} aria-label={t('action.close')}
                  onClick={() => setEditingEvent(null)}
                  style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleUpdate} style={{ padding: '18px' }}>
                {editError && (
                  <div
                    style={{
                      padding: '8px 12px',
                      marginBottom: '14px',
                      background: 'var(--status-danger-bg)',
                      border: '1px solid var(--status-danger)',
                      borderRadius: 'var(--radius-xs)',
                      fontSize: '12px',
                      color: 'var(--status-danger)',
                    }}
                  >
                    {editError}
                  </div>
                )}

                <div style={{ marginBottom: '14px' }}>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    {t('events.name')}
                  </label>
                  <input
                    type="text"
                    required
                    value={editForm.name}
                    onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                    style={{ width: '100%' }}
                  />
                </div>

                <div style={{ marginBottom: '14px' }}>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    {t('events.lifecycle')}
                  </label>
                  <select
                    value={editForm.status}
                    onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                    style={{ width: '100%' }}
                  >
                    {LIFECYCLE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {t('status.'+opt.value.toLowerCase())} — {t('events.lifecycle.'+opt.value)}
                      </option>
                    ))}
                  </select>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                      {t('events.language')}
                    </label>
                    <select
                      value={editForm.defaultLocale}
                      onChange={(e) => setEditForm({ ...editForm, defaultLocale: e.target.value })}
                      style={{ width: '100%' }}
                    >
                      {SUPPORTED_LOCALES.map((l) => (
                        <option key={l.code} value={l.code}>
                          {l.flag} {l.name} ({l.code})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                      {t('events.timezone')}
                    </label>
                    <select
                      value={editForm.defaultTimezone}
                      onChange={(e) => setEditForm({ ...editForm, defaultTimezone: e.target.value })}
                      style={{ width: '100%' }}
                    >
                      {COMMON_TIMEZONES.map((tz) => (
                        <option key={tz.value} value={tz.value}>
                          {tz.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                      {t('events.start')}
                    </label>
                    <input
                      type="datetime-local"
                      value={editForm.startsAt}
                      onChange={(e) => setEditForm({ ...editForm, startsAt: e.target.value })}
                      style={{ width: '100%' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                      {t('events.end')}
                    </label>
                    <input
                      type="datetime-local"
                      value={editForm.endsAt}
                      onChange={(e) => setEditForm({ ...editForm, endsAt: e.target.value })}
                      style={{ width: '100%' }}
                    />
                  </div>
                </div>

                <div style={{ marginBottom: '16px' }}>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    {t('field.description')}
                  </label>
                  <textarea
                    rows={2}
                    value={editForm.description}
                    onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                    style={{ width: '100%', resize: 'vertical' }}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setEditingEvent(null)}
                    className="btn btn-secondary"
                    disabled={editSubmitting}
                  >
                    {t('action.cancel')}
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={editSubmitting}>
                    {editSubmitting ? t('ai.settings.saving') : t('action.save')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal: Duplicate Event as Starting Point */}
        {duplicatingEvent && (
          <div className="dialog-overlay dialog-overlay-top" role="presentation">
            <div className="dialog-surface form-dialog-surface" role="dialog" aria-modal="true" aria-label={t('events.duplicate')} style={{ maxWidth: '520px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 18px',
                  background: 'var(--bg-panel)',
                  borderBottom: '1px solid var(--border-default)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Copy size={16} color="var(--accent-primary)" />
                  <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {t('events.duplicateTemplate')}
                  </span>
                </div>
                <button
                  type="button" disabled={dupSubmitting} aria-label={t('action.close')}
                  onClick={() => setDuplicatingEvent(null)}
                  style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleDuplicate} style={{ padding: '18px' }}>
                <div
                  style={{
                    padding: '8px 12px',
                    marginBottom: '14px',
                    background: 'var(--accent-subtle)',
                    border: '1px solid var(--accent-primary)',
                    borderRadius: 'var(--radius-xs)',
                    fontSize: '11px',
                    color: 'var(--text-primary)',
                  }}
                >
                  Cloning <strong>{duplicatingEvent.name}</strong> will replicate its organizational unit hierarchy, capabilities, and event roles into a fresh <strong>DRAFT</strong> edition without operational records.
                </div>

                {dupError && (
                  <div
                    style={{
                      padding: '8px 12px',
                      marginBottom: '14px',
                      background: 'var(--status-danger-bg)',
                      border: '1px solid var(--status-danger)',
                      borderRadius: 'var(--radius-xs)',
                      fontSize: '12px',
                      color: 'var(--status-danger)',
                    }}
                  >
                    {dupError}
                  </div>
                )}

                <div style={{ marginBottom: '14px' }}>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    {t('events.name')}
                  </label>
                  <input
                    type="text"
                    required
                    value={dupForm.name}
                    onChange={(e) => setDupForm({ ...dupForm, name: e.target.value })}
                    style={{ width: '100%' }}
                    autoFocus
                  />
                </div>

                <div style={{ marginBottom: '14px' }}>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    {t('events.code')}
                  </label>
                  <input
                    type="text"
                    required
                    value={dupForm.slug}
                    onChange={(e) => setDupForm({ ...dupForm, slug: e.target.value })}
                    style={{ width: '100%', fontFamily: 'var(--font-mono)' }}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                      {t('events.start')}
                    </label>
                    <input
                      type="datetime-local"
                      value={dupForm.startsAt}
                      onChange={(e) => setDupForm({ ...dupForm, startsAt: e.target.value })}
                      style={{ width: '100%' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                      {t('events.end')}
                    </label>
                    <input
                      type="datetime-local"
                      value={dupForm.endsAt}
                      onChange={(e) => setDupForm({ ...dupForm, endsAt: e.target.value })}
                      style={{ width: '100%' }}
                    />
                  </div>
                </div>

                <div style={{ marginBottom: '16px' }}>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    {t('field.description')}
                  </label>
                  <textarea
                    rows={2}
                    value={dupForm.description}
                    onChange={(e) => setDupForm({ ...dupForm, description: e.target.value })}
                    style={{ width: '100%', resize: 'vertical' }}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setDuplicatingEvent(null)}
                    className="btn btn-secondary"
                    disabled={dupSubmitting}
                  >
                    {t('action.cancel')}
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={dupSubmitting}>
                    {dupSubmitting ? t('events.duplicating') : t('events.duplicate')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal: Event Units & Capabilities Inspector */}
        {inspectingEvent && (
          <div className="dialog-overlay dialog-overlay-top" role="presentation">
            <div className="dialog-surface form-dialog-surface" role="dialog" aria-modal="true" aria-label={t('events.inspect')} style={{ maxWidth: '680px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 18px',
                  background: 'var(--bg-panel)',
                  borderBottom: '1px solid var(--border-default)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Building2 size={16} color="var(--accent-primary)" />
                  <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {t('events.teams')} · {inspectingEvent.name}
                  </span>
                </div>
                <button
                  onClick={() => {capsRequest.current++;setInspectingEvent(null);}} disabled={savingCaps} aria-label={t('action.close')}
                  style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
                >
                  <X size={16} />
                </button>
              </div>

              <div style={{ padding: '16px', overflowY: 'auto', flex: 1 }}>
                {isPlatformAdmin && !editingUnitCaps && <EventTemplateAction key={inspectingEvent.id}
                  eventId={inspectingEvent.id} onApplied={() => setUnitsRevision(value => value + 1)} />}
                {unitsLoading ? (
                  <LoadingState message={cs ? 'Načítám týmy…' : 'Loading teams…'} />
                ) : unitsError ? (
                  <ErrorState message={unitsError} onRetry={() => setUnitsRevision(value => value + 1)} />
                ) : editingUnitCaps ? (
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                      <div>
                        <span style={{ fontWeight: 600, fontSize: '13px' }}>{cs?'Moduly týmu':'Team capabilities'}: {editingUnitCaps.name}</span>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{cs?'Vyberte operační moduly pro tento tým.':'Select the operational modules assigned to this unit.'}</div>
                      </div>
                      <button
                        onClick={closeCaps} disabled={savingCaps}
                        className="btn btn-secondary"
                        style={{ fontSize: '11px', padding: '3px 8px' }}
                      >
                        {cs?'Zpět na týmy':'Back to teams'}
                      </button>
                    </div>

                    {capsError&&<p role="alert" className={styles.capsError}>{capsError}</p>}
                    {capsLoading?<LoadingState message={cs?'Načítám moduly…':'Loading capabilities…'}/>:capsLoadedKey!==capsKey?<button type="button" className="btn btn-secondary" onClick={()=>{setEditingUnitCaps(null);setUnitsRevision(n=>n+1);}}>{cs?'Zpět a zkusit znovu':'Back and retry'}</button>:<div className={styles.capGrid}>
                      {CAPABILITY_CATALOG.map((cap) => {
                        const isChecked = selectedCaps.includes(cap.key);
                        return (
                          <label
                            key={cap.key}
                            style={{
                              display: 'flex',
                              alignItems: 'flex-start',
                              gap: '8px',
                              padding: '8px 10px',
                              background: isChecked ? 'var(--accent-subtle)' : 'var(--bg-panel)',
                              border: `1px solid ${isChecked ? 'var(--accent-primary)' : 'var(--border-default)'}`,
                              borderRadius: 'var(--radius-xs)',
                              cursor: 'pointer',
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked} disabled={savingCaps}
                              onChange={e=>setSelectedCaps(previous=>e.target.checked?[...new Set([...previous,cap.key])]:previous.filter(c=>c!==cap.key))}
                              style={{ marginTop: '2px' }}
                            />
                            <div>
                              <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)' }}>{cap.name}</div>
                              <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{cap.description}</div>
                            </div>
                          </label>
                        );
                      })}
                    </div>}

                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                      <button onClick={closeCaps} className="btn btn-secondary" disabled={savingCaps}>
                        {cs?'Zrušit':'Cancel'}
                      </button>
                      <button onClick={handleSaveUnitCaps} className="btn btn-primary" disabled={savingCaps||capsLoading||capsLoadedKey!==capsKey}>
                        {savingCaps ? (cs?'Ukládám…':'Saving…') : (cs?'Uložit moduly':'Apply capabilities')}
                      </button>
                    </div>
                  </div>
                ) : eventUnits.length === 0 ? (
                  <EmptyState
                    title={cs ? 'Cvičení zatím nemá týmy' : 'This exercise has no teams yet'}
                  />
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {eventUnits.map((u: any) => (
                      <div
                        key={u.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '10px 14px',
                          background: 'var(--bg-panel)',
                          border: '1px solid var(--border-default)',
                          borderRadius: 'var(--radius-xs)',
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '12px' }}>{u.name}</div>
                          <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                            slug: {u.slug} • kind: {u.kind}
                          </div>
                          {u.capabilities && u.capabilities.length > 0 && (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '6px' }}>
                              {u.capabilities.map((c: string) => (
                                <span
                                  key={c}
                                  style={{
                                    fontSize: '9px',
                                    fontWeight: 600,
                                    padding: '1px 6px',
                                    borderRadius: 'var(--radius-xs)',
                                    background: 'var(--bg-surface)',
                                    border: '1px solid var(--border-strong)',
                                    color: 'var(--text-secondary)',
                                  }}
                                >
                                  {c}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <button
                          onClick={() => openUnitCapsEditor(u)}
                          className="btn btn-secondary"
                          style={{ fontSize: '11px', display: 'flex', alignItems: 'center', gap: '4px' }}
                        >
                          <Sliders size={12} />
                          {cs?'Moduly':'Capabilities'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div
                style={{
                  padding: '10px 18px',
                  background: 'var(--bg-panel)',
                  borderTop: '1px solid var(--border-default)',
                  display: 'flex',
                  justifyContent: 'flex-end',
                }}
              >
                <button onClick={() => {capsRequest.current++;setInspectingEvent(null);}} disabled={savingCaps} className="btn btn-secondary">
                  {t('action.close')}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
