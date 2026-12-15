'use client';

import React, { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { AppShell } from '@/components/layout/AppShell';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import { ResourcePicker } from '@/components/common/ResourcePicker';
import { RecordHeader } from '@/components/common/RecordHeader';
import { RecordTabs } from '@/components/common/RecordTabs';
import { RecordInspector } from '@/components/common/RecordInspector';
import { RecordIdentifier, StatusBadge, PriorityBadge } from '@/components/common/Badges';
import { TimelineView } from '@/components/common/TimelineView';
import { RelationshipGraph } from '@/components/common/RelationshipGraph';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { TimelineResponseSchema, type ActivityEventItem } from '@cyris/contracts';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { useIncidentView } from '../incident-view';
import { relationshipTypeLabel } from '@/lib/investigation-copy';
import {
  AlertTriangle,
  Briefcase,
  Clock,
  Share2,
  Layers,
  ArrowRight,
  ArrowLeft,
  Edit2,
  X,
  Plus,
} from 'lucide-react';

export default function IncidentDetailPage() {
  const params = useParams();
  const router = useRouter();
  const { formatTime, locale, t } = usePreferences();
  const cs = locale === 'cs';
  const eventId = params.eventId as string;
  const incidentId = params.incidentId as string;
  const { hasPermission, viewAs } = useAuth();
  const { returnView } = useIncidentView();
  const returnQuery = returnView?.incidentId === incidentId ? returnView.query : '';
  const listPath = `/events/${eventId}/incidents${returnQuery ? `?${returnQuery}` : ''}`;
  const returnLink = (
    <Link href={listPath} className="btn btn-ghost" style={{ alignSelf: 'flex-start', margin: '8px 12px' }}>
      <ArrowLeft size={14} aria-hidden="true" />
      {t('incidents.backToList')}
    </Link>
  );


  const [activeTab, setActiveTab] = useState<'overview' | 'timeline' | 'relations'>('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [incidentData, setIncidentData] = useState<any>(null);
  const [timeline, setTimeline] = useState<
    { kind: 'loading' | 'unavailable' | 'denied' } | { kind: 'ready'; items: ActivityEventItem[] }
  >({ kind: 'loading' });
  const [timelineAttempt, setTimelineAttempt] = useState(0);
  const retryTimeline = () => {
    setTimeline({ kind: 'loading' });
    setTimelineAttempt(attempt => attempt + 1);
  };
  const [inspectorOverride, setInspectorOverride] = useState<boolean | null>(null);
  const [desktopInspector, setDesktopInspector] = useState(false);
  const inspectorOpen = inspectorOverride ?? desktopInspector;
  useEffect(() => {
    const query = window.matchMedia('(min-width: 1025px)');
    const update = () => setDesktopInspector(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  // Edit Modal
  const [showEditModal, setShowEditModal] = useState(false);
  const [editStatus, setEditStatus] = useState('REPORTED');
  const [editPriority, setEditPriority] = useState('HIGH');
  const [editSummary, setEditSummary] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Add Relationship Modal
  const [showRelModal, setShowRelModal] = useState(false);
  const [targetResourceId, setTargetResourceId] = useState('');
  const [relType, setRelType] = useState('AFFECTS');
  const [addingRel, setAddingRel] = useState(false);
  const [relError, setRelError] = useState<string | null>(null);

  useDialogAccessibility(showEditModal, () => {
    if (!savingEdit) setShowEditModal(false);
  });
  useDialogAccessibility(showRelModal, () => {
    if (!addingRel) setShowRelModal(false);
  });

  const canUpdate = !viewAs && hasPermission('incident.update', eventId);
  const canLink = !viewAs && hasPermission('registry.relationship.manage', eventId);

  const fetchIncidentDetails = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getIncident(eventId, incidentId);
      if (res.ok && res.data) {
        setIncidentData(res.data);
        setEditStatus(res.data.status || 'REPORTED');
        setEditPriority(res.data.priority || 'HIGH');
        setEditSummary(res.data.summary || '');
      } else {
        setError(res.error || 'Failed to load incident record');
      }
    } catch (err: any) {
      setError(err.message || 'Network error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (eventId && incidentId) {
      fetchIncidentDetails();
    }
  }, [eventId, incidentId]);

  useEffect(() => {
    setTimeline({ kind: 'loading' });
    if (!eventId || !incidentId || activeTab !== 'timeline') return;
    let active = true;
    void apiClient.getResourceTimeline(incidentId).then(response => {
      if (!active) return;
      if ([401, 403, 404].includes(response.status ?? 0)) { setTimeline({ kind: 'denied' }); return; }
      const parsed = TimelineResponseSchema.safeParse(response.data);
      if (!response.ok || !parsed.success) { setTimeline({ kind: 'unavailable' }); return; }
      const items = parsed.data.items.filter(item => item.eventId === eventId);
      setTimeline(items.some(item => !Number.isFinite(Date.parse(item.occurredAt)))
        ? { kind: 'unavailable' } : { kind: 'ready', items });
    }).catch(() => { if (active) setTimeline({ kind: 'unavailable' }); });
    return () => { active = false; };
  }, [eventId, incidentId, activeTab, timelineAttempt]);

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canUpdate || savingEdit) return;
    setSavingEdit(true);
    setEditError(null);
    try {
      const res = await apiClient.updateIncident(eventId, incidentId, {
        status: editStatus,
        priority: editPriority,
        summary: editSummary,
      });

      if (res.ok) {
        setShowEditModal(false);
        fetchIncidentDetails();
      } else {
        setEditError(res.error || (cs ? 'Úpravu se nepodařilo uložit.' : 'Update failed.'));
      }
    } catch (err: any) {
      setEditError(err.message || (cs ? 'Chyba sítě.' : 'Network error.'));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleAddRelationship = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canLink || addingRel) return;
    if (!targetResourceId.trim()) {
      setRelError(cs ? 'Vyberte cílový záznam ze seznamu.' : 'Select a target record from search results.');
      return;
    }
    setAddingRel(true);
    setRelError(null);
    try {
      const res = await apiClient.createRelationship(incidentId, {
        targetResourceId: targetResourceId.trim(),
        relationshipType: relType,
      });
      if (res.ok) {
        setShowRelModal(false);
        setTargetResourceId('');
        fetchIncidentDetails();
      } else {
        setRelError(res.error || (cs ? 'Vazbu se nepodařilo vytvořit.' : 'Failed to create relationship.'));
      }
    } catch (err: any) {
      setRelError(err.message || (cs ? 'Chyba sítě.' : 'Network error.'));
    } finally {
      setAddingRel(false);
    }
  };

  if (loading) {
    return (
      <AppShell
        breadcrumbs={[
          { label: 'Operations', href: `/events/${eventId}/overview` },
          { label: 'Incidents', href: listPath },
          { label: 'Loading...' },
        ]}
      >
        {returnLink}
        <div style={{ padding: '40px' }}>
          <LoadingState message="Accessing incident record..." />
        </div>
      </AppShell>
    );
  }

  if (error || !incidentData) {
    return (
      <AppShell
        breadcrumbs={[
          { label: 'Operations', href: `/events/${eventId}/overview` },
          { label: 'Incidents', href: listPath },
          { label: 'Error' },
        ]}
      >
        {returnLink}
        <div style={{ padding: '40px' }}>
          <ErrorState message={error || 'Incident not found'} onRetry={fetchIncidentDetails} />
        </div>
      </AppShell>
    );
  }

  const linkedCase = incidentData.case;
  const relationships = incidentData.relationships || [];

  return (
    <AppShell
      breadcrumbs={[
        { label: 'Operations', href: `/events/${eventId}/overview` },
        { label: 'Incidents', href: listPath },
        { label: incidentData.incidentNumber || incidentData.id },
      ]}
    >
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        {returnLink}
        {/* Header */}
        <RecordHeader
          identifier={incidentData.incidentNumber || incidentData.id}
          title={incidentData.title}
          status={<StatusBadge status={incidentData.status} />}
          priority={<PriorityBadge priority={incidentData.priority} />}
          classification={<span className="badge badge-neutral">OPERATIONAL ALERT</span>}
          owningUnit={incidentData.owningUnitId ? `Unit: ${incidentData.owningUnitId.slice(0, 8)}` : undefined}
          lead={incidentData.leadUserId ? `Owner: ${incidentData.leadUserId.slice(0, 8)}` : 'SOC Triage Desk'}
          actions={
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                aria-expanded={inspectorOpen}
                onClick={() => setInspectorOverride(!inspectorOpen)}
                className={`btn ${inspectorOpen ? 'btn-secondary' : 'btn-ghost'}`}
                style={{ fontSize: '12px' }}
              >
                <Layers size={13} style={{ marginRight: '4px' }} />
                {inspectorOpen ? (cs ? 'Skrýt detail' : 'Hide details') : (cs ? 'Zobrazit detail' : 'Show details')}
              </button>
              {canUpdate && (
                <button
                  onClick={() => setShowEditModal(true)}
                  className="btn btn-secondary"
                  style={{ fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                >
                  <Edit2 size={13} />
                  Update Triage
                </button>
              )}
            </div>
          }
        />

        {/* Tabs */}
        <RecordTabs
          tabs={[
            { id: 'overview', label: 'Triage Overview', icon: <AlertTriangle size={14} /> },
            { id: 'timeline', label: 'Timeline', count: timeline.kind === 'ready' ? timeline.items.length : undefined, icon: <Clock size={14} /> },
            { id: 'relations', label: 'Affected Resources & Graph', count: relationships.length, icon: <Share2 size={14} /> },
          ]}
          activeTab={activeTab}
          onChange={(tab) => setActiveTab(tab as any)}
        />

        {/* Body */}
        <div style={{ flex: 1, display: 'flex', position: 'relative', overflow: 'hidden' }}>
          <div style={{ flex: 1, overflowY: 'auto', padding: '20px 24px' }}>
            {/* OVERVIEW TAB */}
            {activeTab === 'overview' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                {/* Summary */}
                <div
                  style={{
                    background: 'var(--color-bg-surface)',
                    border: '1px solid var(--color-border-subtle)',
                    borderRadius: 'var(--radius-md)',
                    padding: '16px 20px',
                  }}
                >
                  <div
                    style={{
                      fontSize: '11px',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      color: 'var(--color-text-dim)',
                      letterSpacing: '0.06em',
                      marginBottom: '8px',
                    }}
                  >
                    Incident Summary & Impact
                  </div>
                  <div style={{ fontSize: '13px', color: 'var(--color-text-main)', lineHeight: '1.6' }}>
                    {incidentData.summary || 'No detailed impact summary documented.'}
                  </div>
                </div>

                {/* Linked Case */}
                {linkedCase ? (
                  <div
                    style={{
                      background: 'rgba(2, 132, 199, 0.05)',
                      border: '1px solid var(--color-border-subtle)',
                      borderLeft: '3px solid var(--color-accent-ops)',
                      borderRadius: 'var(--radius-md)',
                      padding: '14px 18px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                        <Briefcase size={14} color="var(--color-accent-ops)" />
                        <span style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-accent-ops)' }}>
                          Escalated Investigation Case
                        </span>
                        <RecordIdentifier id={linkedCase.caseNumber || linkedCase.id} prefix="" />
                        {linkedCase.status ? <StatusBadge status={linkedCase.status} /> : null}
                      </div>
                      <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-main)' }}>
                        {linkedCase.title}
                      </div>
                    </div>
                    <Link
                      href={`/events/${eventId}/cases/${linkedCase.id}`}
                      className="btn btn-secondary"
                      style={{ fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                    >
                      Open Case <ArrowRight size={12} />
                    </Link>
                  </div>
                ) : (
                  <div
                    style={{
                      background: 'var(--color-bg-surface)',
                      border: '1px dashed var(--color-border-subtle)',
                      borderRadius: 'var(--radius-md)',
                      padding: '16px 20px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <div style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>
                      This incident has not yet been elevated or linked to a formal investigation case.
                    </div>
                    <Link
                      href={`/events/${eventId}/cases`}
                      className="btn btn-secondary"
                      style={{ fontSize: '11px' }}
                    >
                      Escalate to New Case
                    </Link>
                  </div>
                )}
              </div>
            )}

            {/* TIMELINE TAB */}
            {activeTab === 'timeline' && (
              <div>
                <div style={{ marginBottom: '14px', fontSize: '13px', color: 'var(--color-text-dim)' }}>
                  Chronological event history for Incident{' '}
                  <strong style={{ color: 'var(--color-text-main)' }}>{incidentData.incidentNumber}</strong>.
                </div>
                {timeline.kind === 'loading' ? (
                  <LoadingState message={cs ? 'Načítám časovou osu incidentu…' : 'Loading the incident timeline…'} />
                ) : timeline.kind === 'ready' ? (
                  <TimelineView items={timeline.items}
                    emptyTitle={cs ? 'Časová osa incidentu je prázdná' : 'No incident timeline events'}
                    emptyDescription={cs ? 'Pro tento incident zatím nejsou zaznamenané dostupné události.' : 'There are no recorded events available for this incident.'} />
                ) : timeline.kind === 'denied' ? (
                  <ErrorState message={cs ? 'Časová osa incidentu není přístupná.' : 'The incident timeline is not accessible.'} />
                ) : (
                  <ErrorState message={cs ? 'Časovou osu incidentu se nepodařilo načíst.' : 'Unable to load the incident timeline.'} onRetry={retryTimeline} />
                )}
              </div>
            )}

            {/* RELATIONS TAB */}
            {activeTab === 'relations' && (
              <div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '14px',
                  }}
                >
                  <div style={{ fontSize: '13px', color: 'var(--color-text-dim)' }}>
                    Affected infrastructure, target systems, and connected resources.
                  </div>
                  {canLink && (
                    <button
                      type="button"
                      onClick={() => {
                        setRelError(null);
                        setShowRelModal(true);
                      }}
                      className="btn btn-primary"
                      style={{ fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                    >
                      <Plus size={14} /> {cs ? 'Propojit záznam' : 'Link resource'}
                    </button>
                  )}
                </div>

                <RelationshipGraph
                  eventId={eventId}
                  centerResourceId={incidentId}
                  relationships={relationships}
                  currentResourceTitle={incidentData.title}
                  currentResourceType="INCIDENT"
                  height="540px"
                />
              </div>
            )}
          </div>

          {/* Contextual Right Inspector */}
          <RecordInspector
            title={cs ? 'Detail incidentu' : 'Incident Triage Inspector'}
            isOpen={inspectorOpen}
            onClose={() => setInspectorOverride(false)}
            rows={[
              { label: cs ? 'Číslo incidentu' : 'Incident Number', value: incidentData.incidentNumber || '—', copyable: Boolean(incidentData.incidentNumber) },
              { label: cs ? 'Stav' : 'Current Status', value: <StatusBadge status={incidentData.status} /> },
              { label: cs ? 'Závažnost' : 'Severity Level', value: <PriorityBadge priority={incidentData.priority} /> },
              { label: cs ? 'Vznik / detekce' : 'Occurred / Detected', value: incidentData.occurredAt ? formatTime(incidentData.occurredAt) : (cs ? 'Nezaznamenáno' : 'Not recorded') },
              { label: cs ? 'Navázaný případ' : 'Connected Case', value: linkedCase?.caseNumber || (cs ? 'Nepropojeno' : 'Unlinked') },
              { label: cs ? 'Vytvořeno' : 'Created At', value: formatTime(incidentData.createdAt) },
            ]}
          />
        </div>

        {/* Modal: Update Triage */}
        {showEditModal && canUpdate && (
          <div
            className="dialog-overlay"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget && !savingEdit) setShowEditModal(false);
            }}
          >
            <div
              className="dialog-surface form-dialog-surface"
              role="dialog"
              aria-modal="true"
              aria-label={cs ? 'Upravit vyhodnocení incidentu' : 'Update Incident Triage'}
              style={{ maxWidth: '480px' }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '14px 18px',
                  background: 'var(--color-bg-panel)',
                  borderBottom: '1px solid var(--color-border-subtle)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Edit2 size={15} color="var(--color-accent-ops)" />
                  <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-main)' }}>
                    Update Incident Triage Status
                  </span>
                </div>
                <button
                  onClick={() => setShowEditModal(false)}
                  style={{ background: 'none', border: 'none', color: 'var(--color-text-dim)', cursor: 'pointer' }}
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleSaveEdit} style={{ padding: '18px' }}>
                {editError && (
                  <div role="alert" style={{ padding: '8px 12px', marginBottom: '12px', background: 'rgba(239,68,68,0.12)', border: '1px solid var(--status-danger)', borderRadius: 'var(--radius-sm)', fontSize: '12px', color: 'var(--status-danger)' }}>
                    {editError}
                  </div>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                      Status
                    </label>
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value)}
                      className="select-field"
                      style={{ width: '100%' }}
                    >
                      <option value="REPORTED">Reported</option>
                      <option value="TRIAGED">Triaged</option>
                      <option value="CONTAINED">Contained</option>
                      <option value="RESOLVED">Resolved</option>
                      <option value="CLOSED">Closed</option>
                    </select>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                      Severity
                    </label>
                    <select
                      value={editPriority}
                      onChange={(e) => setEditPriority(e.target.value)}
                      className="select-field"
                      style={{ width: '100%' }}
                    >
                      <option value="LOW">Low</option>
                      <option value="MEDIUM">Medium</option>
                      <option value="HIGH">High</option>
                      <option value="CRITICAL">Critical</option>
                    </select>
                  </div>
                </div>

                <div style={{ marginBottom: '18px' }}>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-dim)', marginBottom: '6px' }}>
                    Updated Impact Summary
                  </label>
                  <textarea
                    rows={4}
                    value={editSummary}
                    onChange={(e) => setEditSummary(e.target.value)}
                    className="input-field"
                    style={{ width: '100%', resize: 'vertical' }}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setShowEditModal(false)}
                    className="btn btn-secondary"
                    disabled={savingEdit}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={savingEdit}>
                    {savingEdit ? 'Saving...' : 'Save Triage'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal: Add Relationship */}
        {showRelModal && canLink && (
          <div
            className="dialog-overlay"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget && !addingRel) setShowRelModal(false);
            }}
          >
            <div
              className="dialog-surface form-dialog-surface"
              role="dialog"
              aria-modal="true"
              aria-label={cs ? 'Propojit dotčený záznam' : 'Link Affected Resource'}
              style={{ maxWidth: '480px' }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '14px 18px',
                  background: 'var(--bg-inset)',
                  borderBottom: '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Share2 size={15} color="var(--accent-primary)" />
                  <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {cs ? 'Propojit dotčený záznam' : 'Link Affected Resource'}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={addingRel}
                  aria-label={cs ? 'Zavřít' : 'Close'}
                  onClick={() => setShowRelModal(false)}
                  style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleAddRelationship} style={{ padding: '18px' }}>
                {relError && (
                  <div role="alert" style={{ padding: '8px 12px', marginBottom: '12px', background: 'rgba(239,68,68,0.12)', border: '1px solid var(--status-danger)', borderRadius: 'var(--radius-sm)', fontSize: '12px', color: 'var(--status-danger)' }}>
                    {relError}
                  </div>
                )}

                <div style={{ marginBottom: '14px' }}>
                  <ResourcePicker
                    eventId={eventId}
                    value={targetResourceId}
                    onChange={(val) => setTargetResourceId(val)}
                    label={cs ? 'Cílový záznam *' : 'Target record *'}
                    placeholder={cs ? 'Vyhledejte osobu, organizaci, zařízení, případ nebo důkaz…' : 'Search person, organisation, device, case or evidence…'}
                    disabled={addingRel}
                  />
                </div>

                <div style={{ marginBottom: '18px' }}>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                    {cs ? 'Typ vazby' : 'Relationship type'}
                  </label>
                  <select
                    value={relType}
                    onChange={(e) => setRelType(e.target.value)}
                    className="select-field"
                    style={{ width: '100%' }}
                    disabled={addingRel}
                  >
                    <option value="AFFECTS">{relationshipTypeLabel(locale, 'AFFECTS')}</option>
                    <option value="TARGETS">{relationshipTypeLabel(locale, 'TARGETS')}</option>
                    <option value="ORIGINATED_FROM">{relationshipTypeLabel(locale, 'ORIGINATED_FROM')}</option>
                    <option value="RELATED_TO">{relationshipTypeLabel(locale, 'RELATED_TO')}</option>
                  </select>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setShowRelModal(false)}
                    className="btn btn-secondary"
                    disabled={addingRel}
                  >
                    {cs ? 'Zrušit' : 'Cancel'}
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={addingRel || !targetResourceId.trim()}>
                    {addingRel ? (cs ? 'Propojuji…' : 'Linking…') : (cs ? 'Vytvořit vazbu' : 'Connect link')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
