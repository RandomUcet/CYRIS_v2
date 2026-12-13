'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import layout from '@/components/admin/AdminWorkspace.module.css';
import { usePreferences } from '@/contexts/PreferencesContext';
import { AppShell } from '@/components/layout/AppShell';
import { useDialogAccessibility } from '@/hooks/useDialogAccessibility';
import { DataTable, Column } from '@/components/common/DataTable';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/contexts/AuthContext';
import { useEvent } from '@/contexts/EventContext';
import { Plus, RefreshCw, X, Sliders, Info, Search } from 'lucide-react';
import { CAPABILITY_CATALOG } from '@cyris/contracts';
import { getAdminUnitsCopy } from './admin-units-copy';

interface UnitItem {
  id: string;
  name: string;
  slug: string;
  description?: string;
  parentUnitId?: string | null;
  kind?: string;
  capabilities?: string[];
  createdAt: string;
}

const CAP_NAME_MAP = new Map<string, string>(CAPABILITY_CATALOG.map((c) => [c.key, c.name]));

export default function AdminUnitsPage() {
  const { currentUser, viewAs } = useAuth();
  const { currentEvent, events, selectEvent } = useEvent();
  const restorePickerFocus = useRef(false);
  useEffect(() => {
    if (!currentEvent?.id && events.length > 0) selectEvent(events[0].id);
  }, [currentEvent?.id, events, selectEvent]);
  const scope = JSON.stringify([
    currentEvent?.id, currentUser?.user.id, viewAs?.id,
    currentUser?.memberships.find(membership => membership.eventId === currentEvent?.id),
    currentUser?.platformPermissions,
  ]);
  return <ScopedUnits key={scope} restorePickerFocus={restorePickerFocus} />;
}

function ScopedUnits({ restorePickerFocus }: { restorePickerFocus: React.MutableRefObject<boolean> }) {
  const { hasPermission, viewAs } = useAuth();
  const { locale, formatTime } = usePreferences();
  const copy = getAdminUnitsCopy(locale);
  const copyRef = useRef(copy);
  copyRef.current = copy;

  const { currentEvent, events, selectEvent, refreshWorkspace } = useEvent();
  const [units, setUnits] = useState<UnitItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastLoadedAt, setLastLoadedAt] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  // Create Unit Modal
  const [showModal, setShowModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    slug: '',
    description: '',
    parentId: '',
    kind: 'TEAM',
  });

  // Unit Capabilities Modal
  const [selectedUnitForCaps, setSelectedUnitForCaps] = useState<UnitItem | null>(null);
  const [selectedCaps, setSelectedCaps] = useState<string[]>([]);
  const [savingCaps, setSavingCaps] = useState(false);
  useDialogAccessibility(showModal || Boolean(selectedUnitForCaps), () => {
    if (!submitting && !savingCaps) {
      setShowModal(false);
      setSelectedUnitForCaps(null);
    }
  });
  const [capsError, setCapsError] = useState<string | null>(null);

  const canManage = !viewAs && !!currentEvent?.id && hasPermission('unit.manage', currentEvent.id);
  const eventId = currentEvent?.id;
  const live = useRef(false);
  const listRequest = useRef<AbortController | null>(null);
  const operationPicker = useRef<HTMLSelectElement>(null);

  const fetchUnits = useCallback(async () => {
    if (!live.current) return;
    listRequest.current?.abort();
    if (!eventId) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    listRequest.current = controller;
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getUnits(eventId, controller.signal);
      if (controller.signal.aborted) return;
      if (res.ok && Array.isArray(res.data)) {
        setUnits(res.data);
        setLastLoadedAt(new Date().toISOString());
      } else {
        setUnits([]);
        setLastLoadedAt(null);
        setSelectedUnitForCaps(null);
        setShowModal(false);
        setError(res.error || copyRef.current.loadError);
      }
    } catch (err: unknown) {
      if (!controller.signal.aborted) {
        setUnits([]);
        setLastLoadedAt(null);
        setSelectedUnitForCaps(null);
        setShowModal(false);
        setError(err instanceof Error ? err.message : copyRef.current.networkError);
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    live.current = true;
    void fetchUnits();
    return () => { live.current = false; listRequest.current?.abort(); };
  }, [fetchUnits]);

  useEffect(() => {
    if (restorePickerFocus.current && operationPicker.current) {
      restorePickerFocus.current = false;
      operationPicker.current.focus();
    }
  }, [restorePickerFocus]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventId || !canManage || loading || error || submitting) return;
    if (!formData.name.trim() || !formData.slug.trim()) {
      setFormError(copy.nameRequiredError);
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      const res = await apiClient.createUnit(eventId, {
        name: formData.name.trim(),
        slug: formData.slug.trim().toLowerCase(),
        description: formData.description.trim() || undefined,
        parentUnitId: formData.parentId.trim() || undefined,
        kind: formData.kind,
      });

      if (!live.current) return;
      if (res.ok) {
        setShowModal(false);
        setFormData({ name: '', slug: '', description: '', parentId: '', kind: 'TEAM' });
        void fetchUnits();
      } else {
        setFormError(res.error || copy.createFailed);
      }
    } catch (err: unknown) {
      if (live.current) setFormError(err instanceof Error ? err.message : copy.createFailed);
    } finally {
      if (live.current) setSubmitting(false);
    }
  };

  const openCapabilitiesModal = (unit: UnitItem) => {
    setSelectedUnitForCaps(unit);
    setSelectedCaps(unit.capabilities ?? []);
    setCapsError(null);
  };

  const handleSaveCapabilities = async () => {
    if (!eventId || !canManage || loading || error || savingCaps || !selectedUnitForCaps) return;

    setSavingCaps(true);
    setCapsError(null);
    try {
      const res = await apiClient.setUnitCapabilities(
        eventId,
        selectedUnitForCaps.id,
        selectedCaps
      );
      if (!live.current) return;
      if (res.ok) {
        setSelectedUnitForCaps(null);
        await fetchUnits();
        if (live.current) await refreshWorkspace();
      } else {
        setCapsError(res.error || copy.updateCapsFailed);
      }
    } catch (err: unknown) {
      if (live.current) setCapsError(err instanceof Error ? err.message : copy.updateCapsFailed);
    } finally {
      if (live.current) setSavingCaps(false);
    }
  };

  const toggleCap = (key: string) => {
    setSelectedCaps((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const filteredUnits = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return units;
    return units.filter((u) =>
      `${u.name} ${u.slug} ${u.description ?? ''}`.toLowerCase().includes(q)
    );
  }, [units, query]);

  const columns: Column<UnitItem>[] = [
    {
      header: copy.colUnit,
      accessor: (item) => (
        <div>
          <strong>{item.name}</strong>
          {item.description && (
            <p style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '2px 0' }}>
              {item.description}
            </p>
          )}
          <details style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            <summary>{copy.technicalCode}</summary>
            <code style={{ overflowWrap: 'anywhere' }}>{item.slug}</code>
          </details>
        </div>
      ),
      sortKey: 'name',
    },
    {
      header: copy.colType,
      accessor: (item) => (
        <div>
          {item.parentUnitId || item.kind === 'SUBTEAM'
            ? copy.subteam
            : copy.team}
          {item.parentUnitId && (
            <small style={{ display: 'block', color: 'var(--text-secondary)' }}>
              {units.find((parent) => parent.id === item.parentUnitId)?.name || '—'}
            </small>
          )}
        </div>
      ),
    },
    {
      header: copy.colCapabilities,
      accessor: (item) => {
        const caps = item.capabilities ?? [];
        return (
          <div className={layout.capabilities}>
            {caps.length === 0 ? (
              <span>{copy.noCapabilities}</span>
            ) : (
              <>
                <strong>{copy.capabilitiesCount(caps.length)}</strong>
                <details>
                  <summary>{copy.viewList}</summary>
                  <ul>
                    {caps.map((c) => (
                      <li key={c}>{CAP_NAME_MAP.get(c) ?? c}</li>
                    ))}
                  </ul>
                </details>
              </>
            )}
          </div>
        );
      },
    },
    {
      header: copy.colActions,
      accessor: (item) =>
        canManage ? (
          <button
            type="button"
            onClick={() => openCapabilitiesModal(item)}
            className="btn btn-secondary"
            style={{ fontSize: '12px', minHeight: '34px', whiteSpace: 'normal' }}
          >
            <Sliders size={12} style={{ color: 'var(--accent-active)' }} />
            {copy.editCapabilities}
          </button>
        ) : null,
      width: '180px',
    },
  ];

  return (
    <AppShell
      breadcrumbs={[
        { label: copy.breadcrumbAdmin, href: '/admin' },
        { label: copy.breadcrumbUnits },
      ]}
    >
      <div className={layout.workspace}>
        <header className={layout.header}>
          <div className={layout.heading}>
            <h1>{copy.title}</h1>
            <p>
              {copy.subtitle} {currentEvent?.name ?? ''}
            </p>
          </div>
          <div className={layout.actions}>
            {lastLoadedAt && (
              <small style={{ color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                {copy.updated}: {formatTime(lastLoadedAt)}
              </small>
            )}
            {events.length > 0 && (
              <select
                ref={operationPicker}
                aria-label={copy.selectEventAria}
                value={eventId || ''}
                onChange={(e) => {
                  restorePickerFocus.current = document.activeElement === e.currentTarget;
                  selectEvent(e.target.value);
                }}
                style={{
                  fontSize: '12px',
                  padding: '6px 8px',
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border-default)',
                  borderRadius: 'var(--radius-xs)',
                  color: 'var(--text-primary)',
                  cursor: 'pointer',
                }}
              >
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.name}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() => void fetchUnits()}
              className="btn btn-secondary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              {copy.refresh}
            </button>
            {canManage && (
              <button
                type="button"
                onClick={() => setShowModal(true)}
                disabled={loading || Boolean(error)}
                className="btn btn-primary"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}
              >
                <Plus size={14} />
                {copy.createUnit}
              </button>
            )}
          </div>
        </header>

        {units.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '4px 10px',
                border: '1px solid var(--border-default)',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-panel)',
                minWidth: 'min(320px, 100%)',
              }}
            >
              <Search size={14} aria-hidden="true" style={{ color: 'var(--text-secondary)' }} />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={copy.searchPlaceholder}
                aria-label={copy.searchAria}
                style={{
                  border: 0,
                  background: 'transparent',
                  color: 'var(--text-primary)',
                  width: '100%',
                  fontSize: '12.5px',
                  outline: 'none',
                }}
              />
            </label>
          </div>
        )}

        {loading ? (
          <LoadingState message={copy.loading} />
        ) : error ? (
          <ErrorState message={error} onRetry={() => void fetchUnits()} />
        ) : units.length === 0 ? (
          <EmptyState
            title={copy.emptyTitle}
            description={copy.emptyDesc}
            action={
              canManage ? (
                <button type="button" onClick={() => setShowModal(true)} className="btn btn-primary">
                  {copy.createUnit}
                </button>
              ) : undefined
            }
          />
        ) : filteredUnits.length === 0 ? (
          <EmptyState
            title={copy.noMatchTitle}
            description={copy.noMatchDesc}
            actionLabel={copy.clearSearch}
            onAction={() => setQuery('')}
          />
        ) : (
          <DataTable columns={columns} data={filteredUnits} keyExtractor={(u) => u.id} />
        )}

        {/* Modal: Create Unit */}
        {showModal && (
          <div className="dialog-overlay dialog-overlay-top" role="presentation">
            <div className="dialog-surface form-dialog-surface" role="dialog" aria-modal="true" aria-label={copy.createDialogAria} style={{ maxWidth: '460px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 16px',
                  background: 'var(--bg-surface)',
                  borderBottom: '1px solid var(--border-default)',
                }}
              >
                <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
                  {copy.createDialogTitle}
                </span>
                <button
                  type="button"
                  aria-label={copy.close}
                  onClick={() => setShowModal(false)}
                  style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
                >
                  <X size={15} />
                </button>
              </div>

              <form onSubmit={handleCreate} style={{ padding: '16px' }}>
                {formError && (
                  <div
                    role="alert"
                    style={{
                      padding: '8px 12px',
                      marginBottom: '12px',
                      background: 'var(--status-danger-bg)',
                      border: '1px solid var(--status-danger)',
                      borderRadius: 'var(--radius-xs)',
                      fontSize: '12px',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {formError}
                  </div>
                )}

                <div style={{ marginBottom: '12px' }}>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    {copy.unitNameLabel}
                  </label>
                  <input
                    type="text"
                    required
                    placeholder={copy.unitNamePlaceholder}
                    value={formData.name}
                    onChange={(e) => {
                      const name = e.target.value;
                      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
                      setFormData({ ...formData, name, slug: formData.slug || slug });
                    }}
                    style={{ width: '100%' }}
                    autoFocus
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '12px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                      {copy.unitTypeLabel}
                    </label>
                    <select
                      value={formData.kind}
                      onChange={(e) => setFormData({ ...formData, kind: e.target.value })}
                      style={{ width: '100%' }}
                    >
                      <option value="TEAM">{copy.team}</option>
                      <option value="SUBTEAM">{copy.subteam}</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                      {copy.parentTeamLabel}
                    </label>
                    <select
                      value={formData.parentId}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          parentId: e.target.value,
                          kind: e.target.value ? 'SUBTEAM' : 'TEAM',
                        })
                      }
                      style={{ width: '100%' }}
                    >
                      <option value="">{copy.parentNone}</option>
                      {units
                        .filter((unit) => !unit.parentUnitId)
                        .map((unit) => (
                          <option key={unit.id} value={unit.id}>
                            {unit.name}
                          </option>
                        ))}
                    </select>
                  </div>
                </div>

                <div style={{ marginBottom: '12px' }}>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    {copy.slugLabel}
                  </label>
                  <input
                    type="text"
                    required
                    placeholder={copy.slugPlaceholder}
                    value={formData.slug}
                    onChange={(e) => setFormData({ ...formData, slug: e.target.value })}
                    style={{ width: '100%' }}
                  />
                </div>

                <div style={{ marginBottom: '16px' }}>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    {copy.scopeLabel}
                  </label>
                  <textarea
                    rows={3}
                    placeholder={copy.scopePlaceholder}
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    style={{ width: '100%', resize: 'vertical' }}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setShowModal(false)}
                    className="btn btn-secondary"
                    disabled={submitting}
                  >
                    {copy.cancel}
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={submitting}>
                    {submitting ? copy.registering : copy.registerUnit}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal: Unit Capabilities Editor */}
        {selectedUnitForCaps && (
          <div className="dialog-overlay dialog-overlay-top" role="presentation">
            <div className="dialog-surface form-dialog-surface" role="dialog" aria-modal="true" aria-label={copy.capsDialogAria} style={{ maxWidth: '560px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '14px 18px',
                  background: 'var(--bg-surface)',
                  borderBottom: '1px solid var(--border-default)',
                }}
              >
                <div>
                  <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {copy.capsDialogTitle}: {selectedUnitForCaps.name}
                  </div>
                  <div style={{ fontSize: '11px', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
                    {selectedUnitForCaps.slug}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={copy.close}
                  onClick={() => setSelectedUnitForCaps(null)}
                  style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
                >
                  <X size={15} />
                </button>
              </div>

              <div
                style={{
                  padding: '10px 18px',
                  background: 'var(--accent-subtle)',
                  borderBottom: '1px solid var(--border-subtle)',
                  display: 'flex',
                  gap: '10px',
                  alignItems: 'flex-start',
                }}
              >
                <Info size={14} style={{ color: 'var(--accent-active)', marginTop: '2px', flexShrink: 0 }} />
                <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  <strong style={{ color: 'var(--text-primary)' }}>{copy.capsInfoStrong}</strong>{' '}
                  {copy.capsInfoBody}
                </div>
              </div>

              {capsError && (
                <div
                  role="alert"
                  style={{
                    padding: '8px 18px',
                    background: 'var(--status-danger-bg)',
                    borderBottom: '1px solid var(--status-danger)',
                    fontSize: '12px',
                    color: 'var(--text-primary)',
                  }}
                >
                  {capsError}
                </div>
              )}

              <div style={{ padding: '14px 18px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {CAPABILITY_CATALOG.map((cap) => {
                  const isChecked = selectedCaps.includes(cap.key);
                  return (
                    <label
                      key={cap.key}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: '10px',
                        padding: '8px 10px',
                        borderRadius: 'var(--radius-xs)',
                        background: isChecked ? 'var(--bg-active)' : 'var(--bg-surface)',
                        border: isChecked ? '1px solid var(--accent-primary)' : '1px solid var(--border-subtle)',
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleCap(cap.key)}
                        style={{ marginTop: '2px' }}
                      />
                      <div style={{ flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)' }}>
                            {cap.name}
                          </span>
                          <span style={{ fontSize: '10px', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
                            {cap.key}
                          </span>
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                          {cap.description}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '12px 18px',
                  background: 'var(--bg-surface)',
                  borderTop: '1px solid var(--border-default)',
                }}
              >
                <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                  {copy.capsSelected(selectedCaps.length)}
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setSelectedUnitForCaps(null)}
                    className="btn btn-secondary"
                    disabled={savingCaps}
                  >
                    {copy.cancel}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveCapabilities()}
                    className="btn btn-primary"
                    disabled={savingCaps}
                  >
                    {savingCaps ? copy.saving : copy.saveCaps}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
