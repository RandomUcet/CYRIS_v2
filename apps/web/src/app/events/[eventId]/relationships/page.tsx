'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { SearchResultItem } from '@cyris/contracts';
import {
  RefreshCw,
  Search,
  Plus,
  X,
  Network,
  List,
  Crosshair,
  ExternalLink,
  ArrowUpRight,
  ArrowDownLeft,
  Layers,
  Link2,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { RelationshipGraph, type GraphNode } from '@/components/common/RelationshipGraph';
import { RelationshipComposer } from '@/components/common/RelationshipComposer';
import { LoadingState, EmptyState, ErrorState } from '@/components/common/StateViews';
import { RecordIdentifier } from '@/components/common/Badges';
import { apiClient } from '@/lib/api-client';
import {
  filterRelationships,
  filterRelationshipsByCluster,
  filterRelationshipsByEntityType,
  nodeConnections,
  relatedNodeCount,
  relationshipComponents,
  relationshipEndpoint,
  relationshipGraphAllowed,
  relationshipNeighborhood,
  type RelationshipEndpointSummary,
} from '@/lib/relationship-filter';
import { relationshipRecordHref } from '@/lib/relationship-routing';
import {
  ENTITY_TYPE_COLORS,
  entityTypeLabel,
  getRelationshipsCopy,
  normalizeEntityType,
  relationshipTypeLabel,
} from '@/lib/investigation-copy';
import { usePreferences } from '@/contexts/PreferencesContext';
import { useAuth } from '@/contexts/AuthContext';
import styles from './RelationshipsWorkspace.module.css';

type RelationshipRecord = {
  id?: string;
  relationshipType?: string;
  sourceId?: string;
  targetId?: string;
  sourceResourceId?: string;
  targetResourceId?: string;
  source?: unknown;
  target?: unknown;
};

export default function DedicatedRelationshipsPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const { currentUser, viewAs } = useAuth();
  return (
    <Suspense fallback={null}>
      <RelationshipsWorkspace
        key={JSON.stringify([eventId, currentUser?.user.id, viewAs?.id])}
        eventId={eventId}
      />
    </Suspense>
  );
}

function RelationshipsWorkspace({ eventId }: { eventId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { locale } = usePreferences();
  const { isPlatformAdmin, hasPermission, viewAs } = useAuth();
  const copy = getRelationshipsCopy(locale);

  const [relationships, setRelationships] = useState<RelationshipRecord[]>([]);
  const [loadedEvent, setLoadedEvent] = useState('');
  const [relationFilter, setRelationFilter] = useState(() => searchParams.get('rel') || 'ALL');
  const [entityFilter, setEntityFilter] = useState(() => searchParams.get('entity') || 'ALL');
  const [clusterMode, setClusterMode] = useState(() => searchParams.get('cluster') || 'ALL');
  const [search, setSearch] = useState(() => searchParams.get('q') ?? '');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [mode, setMode] = useState<'GRAPH' | 'LIST'>(() => (searchParams.get('mode') === 'LIST' ? 'LIST' : 'GRAPH'));
  const [focus, setFocus] = useState<{ id: string; title: string } | null>(null);
  const [pendingFocusId, setPendingFocusId] = useState(() => searchParams.get('focus') ?? '');
  const [hops, setHops] = useState<1 | 2>(() => (searchParams.get('hops') === '2' ? 2 : 1));
  const [page, setPage] = useState(1);
  const [selectedEntity, setSelectedEntity] = useState<RelationshipEndpointSummary | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerSource, setComposerSource] = useState<SearchResultItem | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState('');
  const inspector = useRef<HTMLElement>(null);
  const inspectorHeading = useRef<HTMLHeadingElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const detailOpener = useRef<HTMLElement | null>(null);
  const focusInspector = useRef(false);

  useEffect(() => {
    if (!selectedEntity || !focusInspector.current) return;
    focusInspector.current = false;
    inspectorHeading.current?.focus();
  }, [selectedEntity]);

  function inspectRecord(record: RelationshipEndpointSummary) {
    // At this breakpoint the inspector is below the graph or table, not alongside it.
    if (window.matchMedia('(max-width: 1040px)').matches) {
      const active = document.activeElement;
      if (!inspector.current?.contains(active)) {
        detailOpener.current = active instanceof HTMLElement && active !== document.body ? active : null;
      }
      focusInspector.current = true;
    }
    setSelectedEntity({ ...record });
  }

  function closeInspector() {
    setSelectedEntity(null);
    const opener = detailOpener.current;
    detailOpener.current = null;
    if (window.matchMedia('(max-width: 1040px)').matches) {
      (opener?.isConnected && opener.getClientRects().length ? opener : searchInput.current)?.focus();
    }
  }

  const canCreate = !viewAs && (isPlatformAdmin || hasPermission('registry.relationship.manage', eventId));

  async function handleRemoveRelationship(relationshipId: string) {
    if (!canCreate || !relationshipId || removingId) return;
    setRemovingId(relationshipId);
    setRemoveError('');
    try {
      const res = await apiClient.removeRelationship(eventId, relationshipId);
      if (!res.ok) {
        setRemoveError(res.error || copy.removeFailed);
        return;
      }
      setConfirmRemoveId(null);
      setRevision((n) => n + 1);
    } catch {
      setRemoveError(copy.removeFailed);
    } finally {
      setRemovingId(null);
    }
  }

  function renderDeleteControl(relationshipId?: string) {
    if (!canCreate || !relationshipId) return null;
    if (confirmRemoveId === relationshipId) {
      return (
        <span className={styles.rowActions}>
          <button
            type="button"
            className={styles.rowActionDangerBtn}
            disabled={removingId === relationshipId}
            onClick={() => void handleRemoveRelationship(relationshipId)}
          >
            {removingId === relationshipId ? copy.removing : copy.confirmRemove}
          </button>
          <button
            type="button"
            className={styles.rowActionBtn}
            disabled={removingId === relationshipId}
            onClick={() => setConfirmRemoveId(null)}
          >
            {copy.cancel}
          </button>
        </span>
      );
    }
    return (
      <button
        type="button"
        className={styles.rowActionBtn}
        onClick={() => {
          setRemoveError('');
          setConfirmRemoveId(relationshipId);
        }}
      >
        {copy.removeRelation}
      </button>
    );
  }

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setError('');
    setLoading(true);
    setRelationships([]);
    void (async () => {
      try {
        const response = await apiClient.getEventRelationships(eventId, controller.signal);
        if (!active) return;
        if (response.ok && Array.isArray(response.data)) {
          setRelationships(response.data);
          setLoadedEvent(eventId);
        } else {
          setError(response.error || 'Unable to load relationship graph');
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
      controller.abort();
    };
  }, [eventId, revision]);

  const records = loadedEvent === eventId ? relationships : [];

  // Index endpoints across all loaded records for fast lookup when selecting a node
  const endpointIndex = useMemo(() => {
    const map = new Map<string, RelationshipEndpointSummary>();
    for (const row of records) {
      for (const side of ['source', 'target'] as const) {
        const ep = relationshipEndpoint(row, side);
        if (!ep) continue;
        const normalized: RelationshipEndpointSummary = { ...ep, type: normalizeEntityType(ep.type) };
        if (!map.has(ep.id) || (!map.get(ep.id)?.identifier && normalized.identifier)) {
          map.set(ep.id, normalized);
        }
      }
    }
    return map;
  }, [records]);

  const relationTypes = useMemo(
    () =>
      Array.from(
        new Set(records.map((r) => r.relationshipType).filter((t): t is string => typeof t === 'string' && t.length > 0)),
      ).sort(),
    [records],
  );

  const entityTypes = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ep of endpointIndex.values()) {
      counts.set(ep.type, (counts.get(ep.type) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [endpointIndex]);

  const allClusters = useMemo(() => relationshipComponents(records), [records]);
  const isolatedClusterCount = useMemo(() => allClusters.filter((c) => c.isolatedPair).length, [allClusters]);

  const neighborhood = useMemo(
    () => relationshipNeighborhood(records, focus?.id ?? '', hops),
    [records, focus, hops],
  );

  const clusterScoped = useMemo(
    () => (focus ? neighborhood : filterRelationshipsByCluster(neighborhood, allClusters, clusterMode)),
    [neighborhood, allClusters, clusterMode, focus],
  );

  const entityScoped = useMemo(
    () => filterRelationshipsByEntityType(clusterScoped, entityFilter),
    [clusterScoped, entityFilter],
  );

  const visible = useMemo(
    () => filterRelationships(entityScoped, relationFilter, search),
    [entityScoped, relationFilter, search],
  );

  const connected = useMemo(() => relatedNodeCount(visible), [visible]);
  const graphAllowed = relationshipGraphAllowed(visible);
  const pageSize = 40;
  const pages = Math.max(1, Math.ceil(visible.length / pageSize));
  const currentPage = Math.min(page, pages);
  const pageRows = visible.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  useEffect(() => setPage(1), [relationFilter, entityFilter, clusterMode, search, focus, hops]);

  const hasActiveFilters =
    relationFilter !== 'ALL' || entityFilter !== 'ALL' || clusterMode !== 'ALL' || Boolean(search.trim()) || Boolean(focus);

  const clearAllFilters = () => {
    setRelationFilter('ALL');
    setEntityFilter('ALL');
    setClusterMode('ALL');
    setSearch('');
    setFocus(null);
    setPendingFocusId('');
  };

  useEffect(() => {
    if (!pendingFocusId || focus || endpointIndex.size === 0) return;
    const known = endpointIndex.get(pendingFocusId);
    if (known) {
      setFocus({ id: known.id, title: known.title });
      setSelectedEntity(known);
      setPendingFocusId('');
    }
  }, [pendingFocusId, focus, endpointIndex]);

  useEffect(() => {
    const next = new URLSearchParams();
    if (search.trim()) next.set('q', search.trim());
    if (relationFilter !== 'ALL') next.set('rel', relationFilter);
    if (entityFilter !== 'ALL') next.set('entity', entityFilter);
    if (clusterMode !== 'ALL') next.set('cluster', clusterMode);
    if (mode !== 'GRAPH') next.set('mode', mode);
    const activeFocusId = focus?.id || pendingFocusId;
    if (activeFocusId) next.set('focus', activeFocusId);
    if (hops !== 1) next.set('hops', String(hops));
    const qs = next.toString();
    const current = searchParams.toString();
    if (qs !== current) {
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    }
    // Sync filter state outward into the URL without re-running on query updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, relationFilter, entityFilter, clusterMode, mode, focus?.id, pendingFocusId, hops, pathname, router]);

  function focusRecord(endpoint: { id: string; title: string }) {
    setFocus(endpoint);
    setPendingFocusId('');
    setClusterMode('ALL');
    setPage(1);
    const known = endpointIndex.get(endpoint.id);
    if (known) inspectRecord(known);
  }

  function startLinkFromSelected(entity: RelationshipEndpointSummary) {
    setComposerSource({
      id: entity.id,
      canonicalId: entity.id,
      type: entity.type,
      title: entity.title,
      subtitle: entity.identifier || undefined,
      eventId,
      highlights: [],
      tags: [],
    });
    setComposerOpen(true);
  }

  function handleGraphSelectNode(node: GraphNode | null) {
    if (!node) {
      setSelectedEntity(null);
      return;
    }
    const known = endpointIndex.get(node.id);
    inspectRecord(
      known ?? {
        id: node.id,
        title: node.label,
        identifier: node.subtitle || '',
        type: normalizeEntityType(node.type),
      },
    );
  }

  const selectedConnections = useMemo(
    () => (selectedEntity ? nodeConnections(records, selectedEntity.id) : { outgoing: [], incoming: [] }),
    [records, selectedEntity],
  );

  const selectedHref = selectedEntity ? relationshipRecordHref(eventId, selectedEntity) : null;

  function renderEndpoint(row: RelationshipRecord, side: 'source' | 'target') {
    const endpoint = relationshipEndpoint(row, side);
    if (!endpoint) return <span>—</span>;
    const normType = normalizeEntityType(endpoint.type);
    const color = ENTITY_TYPE_COLORS[normType] || ENTITY_TYPE_COLORS.resource;
    const summary: RelationshipEndpointSummary = { ...endpoint, type: normType };
    return (
      <div className={styles.endpointCell}>
        <button type="button" className={styles.endpointBtn} onClick={() => inspectRecord(summary)}>
          <span className={styles.dot} style={{ background: color }} aria-hidden="true" />
          <span>{endpoint.title}</span>
        </button>
        <span className={styles.endpointMeta}>
          {entityTypeLabel(locale, normType)}
          {endpoint.identifier ? ` · ${endpoint.identifier}` : ''}
        </span>
      </div>
    );
  }

  return (
    <AppShell
      breadcrumbs={[{ label: copy.breadcrumbSection }, { label: copy.breadcrumbPage }]}
    >
      <div className={styles.page}>
        <header className={styles.header}>
          <div className={styles.heading}>
            <div className={styles.titleRow}>
              <h1>{copy.title}</h1>
            </div>
            <p className={styles.subtitle}>{copy.subtitle}</p>
          </div>
          <div className={styles.headerMeta}>
            <div className={styles.statStrip} role="status">
              <span>
                {copy.visibleLinks}: <strong>{visible.length}</strong>
              </span>
              <span className={styles.statSep} aria-hidden="true">·</span>
              <span>
                {copy.connectedRecords}: <strong>{connected}</strong>
              </span>
              <span className={styles.statSep} aria-hidden="true">·</span>
              <span>
                {copy.clustersCount}: <strong>{allClusters.length}</strong>
              </span>
              {isolatedClusterCount > 0 && (
                <>
                  <span className={styles.statSep} aria-hidden="true">·</span>
                  <span>
                    {copy.isolatedCount}: <strong>{isolatedClusterCount}</strong>
                  </span>
                </>
              )}
            </div>
            <div className={styles.headerActions}>
              {canCreate && (
                <button
                  type="button"
                  className={composerOpen ? 'btn btn-secondary' : 'btn btn-primary'}
                  onClick={() => {
                    if (!composerOpen) setComposerSource(null);
                    setComposerOpen((v) => !v);
                  }}
                  aria-expanded={composerOpen}
                >
                  {composerOpen ? <X size={14} /> : <Plus size={14} />}
                  {composerOpen ? copy.closeComposer : copy.newLink}
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setRevision((n) => n + 1)}
                disabled={loading}
              >
                <RefreshCw size={14} />
                {copy.refresh}
              </button>
            </div>
          </div>
        </header>

        <RelationshipComposer
          eventId={eventId}
          controlledOpen={composerOpen}
          initialSource={composerSource}
          onOpenChange={(nextOpen) => {
            setComposerOpen(nextOpen);
            if (!nextOpen) setComposerSource(null);
          }}
          onCreated={() => setRevision((v) => v + 1)}
        />

        {/* Compact Filter & Cluster Bar */}
        <div className={styles.toolbar}>
          <div className={styles.searchField}>
            <Search size={14} className={styles.searchIcon} aria-hidden="true" />
            <input
              ref={searchInput}
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label={copy.searchLabel}
              placeholder={copy.searchPlaceholder}
              maxLength={100}
            />
          </div>

          <select
            className={styles.selectControl}
            aria-label={copy.relationFilter}
            value={relationFilter}
            onChange={(e) => setRelationFilter(e.target.value)}
            disabled={loading || !relationTypes.length}
          >
            <option value="ALL">
              {copy.allRelations} ({records.length})
            </option>
            {relationTypes.map((type) => (
              <option key={type} value={type}>
                {relationshipTypeLabel(locale, type)}
              </option>
            ))}
          </select>

          <select
            className={styles.selectControl}
            aria-label={copy.entityFilter}
            value={entityFilter}
            onChange={(e) => setEntityFilter(e.target.value)}
            disabled={loading || !entityTypes.length}
          >
            <option value="ALL">{copy.allEntities}</option>
            {entityTypes.map(([type, count]) => (
              <option key={type} value={type}>
                {entityTypeLabel(locale, type)} ({count})
              </option>
            ))}
          </select>

          <select
            className={styles.selectControl}
            aria-label={copy.clusterFilter}
            value={clusterMode}
            onChange={(e) => {
              setFocus(null);
              setClusterMode(e.target.value);
            }}
            disabled={loading || !allClusters.length}
          >
            <option value="ALL">{copy.allClusters}</option>
            {allClusters.some((c) => !c.isolatedPair) && (
              <option value="MULTI">{copy.multiNodeClusters}</option>
            )}
            {isolatedClusterCount > 0 && (
              <option value="ISOLATED">
                {copy.isolatedLinks} ({isolatedClusterCount})
              </option>
            )}
            {allClusters.slice(0, 20).map((cluster) => (
              <option key={cluster.id} value={cluster.id}>
                {copy.clusterOption(cluster.index, cluster.hubTitle, cluster.nodeIds.length, cluster.edgeCount)}
              </option>
            ))}
          </select>

          {hasActiveFilters && (
            <button type="button" className="btn btn-ghost" onClick={clearAllFilters} style={{ minHeight: '32px', fontSize: '12px' }}>
              {copy.clearFilters}
            </button>
          )}

          <div className={styles.viewSwitch} role="group" aria-label={copy.viewAria}>
            <button
              type="button"
              className={styles.viewBtn}
              aria-pressed={mode === 'GRAPH'}
              onClick={() => setMode('GRAPH')}
            >
              <Network size={13} />
              {copy.graphView}
            </button>
            <button
              type="button"
              className={styles.viewBtn}
              aria-pressed={mode === 'LIST'}
              onClick={() => setMode('LIST')}
            >
              <List size={13} />
              {copy.listView}
            </button>
          </div>
        </div>

        {/* Focused Neighborhood Banner */}
        {focus && (
          <div className={styles.focusBar} role="region" aria-label={copy.focusLabel}>
            <div className={styles.focusInfo}>
              <Crosshair size={14} aria-hidden="true" />
              <span>
                {copy.focusLabel}: <strong>{focus.title}</strong>
              </span>
            </div>
            <div className={styles.focusControls}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}>
                {copy.depthLabel}
                <select value={hops} onChange={(e) => setHops(e.target.value === '2' ? 2 : 1)}>
                  <option value={1}>{copy.directLinks}</option>
                  <option value={2}>{copy.twoHops}</option>
                </select>
              </label>
              <button type="button" className="btn btn-secondary" onClick={() => { setFocus(null); setPendingFocusId(''); }} style={{ minHeight: '30px', fontSize: '12px' }}>
                {copy.wholeNetwork}
              </button>
            </div>
          </div>
        )}

        {mode === 'GRAPH' && !graphAllowed && !loading && !error && (
          <p role="status" className={styles.notice}>
            {copy.largeNetworkNotice}
          </p>
        )}

        {/* Main Split Workspace: Graph/Table + Docked Entity Inspector */}
        <div className={styles.workspace}>
          <div className={styles.stage}>
            {loading ? (
              <LoadingState message={copy.loading} />
            ) : error ? (
              <ErrorState message={error} onRetry={() => setRevision((n) => n + 1)} />
            ) : visible.length === 0 ? (
              <EmptyState
                title={copy.emptyTitle}
                description={hasActiveFilters ? copy.emptyFiltered : copy.emptyNone}
                actionLabel={hasActiveFilters ? copy.clearFilters : undefined}
                onAction={hasActiveFilters ? clearAllFilters : undefined}
              />
            ) : mode === 'GRAPH' && graphAllowed ? (
              <RelationshipGraph
                eventId={eventId}
                relationships={visible}
                selectedNodeId={selectedEntity?.id ?? null}
                onSelectNode={handleGraphSelectNode}
                focusResourceId={focus?.id}
                onExploreNode={(node) => focusRecord({ id: node.id, title: node.label })}
                showTypeFilter={false}
                hideFloatingInspector={true}
                activeEntityType={entityFilter}
                onEntityTypeToggle={(nextType) => setEntityFilter(nextType)}
                height="100%"
              />
            ) : (
              <div className={styles.tableWrap}>
                <div className={styles.tableScroll}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>{copy.sourceCol}</th>
                        <th>{copy.relationCol}</th>
                        <th>{copy.targetCol}</th>
                        <th>{copy.actionsCol}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pageRows.map((row, idx) => {
                        const src = relationshipEndpoint(row, 'source');
                        const tgt = relationshipEndpoint(row, 'target');
                        return (
                          <tr key={row.id || String((currentPage - 1) * pageSize + idx)}>
                            <td>{renderEndpoint(row, 'source')}</td>
                            <td>
                              <span className={styles.relBadge}>
                                {relationshipTypeLabel(locale, row.relationshipType)} →
                              </span>
                            </td>
                            <td>{renderEndpoint(row, 'target')}</td>
                            <td>
                              <div className={styles.rowActions}>
                                {src && (
                                  <button
                                    type="button"
                                    className={styles.rowActionBtn}
                                    onClick={() => focusRecord({ id: src.id, title: src.title })}
                                  >
                                    {copy.exploreConnections}
                                  </button>
                                )}
                                {tgt && (
                                  <button
                                    type="button"
                                    className={styles.rowActionBtn}
                                    onClick={() =>
                                      inspectRecord({ ...tgt, type: normalizeEntityType(tgt.type) })
                                    }
                                  >
                                    {copy.inspect}
                                  </button>
                                )}
                                {renderDeleteControl(row.id)}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <nav className={styles.pagination} aria-label={copy.paginationAria}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={currentPage <= 1}
                    onClick={() => setPage(currentPage - 1)}
                  >
                    {copy.previous}
                  </button>
                  <span>
                    {currentPage} / {pages}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={currentPage >= pages}
                    onClick={() => setPage(currentPage + 1)}
                  >
                    {copy.next}
                  </button>
                </nav>
              </div>
            )}
          </div>

          {/* Docked Entity Detail & Cluster Navigator Inspector */}
          <aside ref={inspector} className={styles.inspector} aria-label={copy.inspectorTitle}>
            <div className={styles.inspectorHead}>
              <h2 ref={inspectorHeading} tabIndex={-1}>{copy.inspectorTitle}</h2>
              {selectedEntity && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={closeInspector}
                  aria-label={copy.closeInspector}
                  style={{ padding: '2px 5px', minHeight: '24px' }}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div className={styles.inspectorBody}>
              {selectedEntity ? (
                <>
                  <div>
                    <div className={styles.typePill}>
                      <span
                        className={styles.dot}
                        style={{
                          background: ENTITY_TYPE_COLORS[selectedEntity.type] || ENTITY_TYPE_COLORS.resource,
                        }}
                      />
                      {entityTypeLabel(locale, selectedEntity.type)}
                    </div>
                    <h3 className={styles.selectedTitle}>{selectedEntity.title}</h3>
                    {selectedEntity.identifier && (
                      <div style={{ marginTop: 4 }}>
                        <RecordIdentifier id={selectedEntity.identifier} prefix="" />
                      </div>
                    )}
                  </div>

                  <div className={styles.inspectorActions}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => focusRecord({ id: selectedEntity.id, title: selectedEntity.title })}
                    >
                      <Crosshair size={13} />
                      {copy.exploreConnections}
                    </button>
                    {canCreate && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => startLinkFromSelected(selectedEntity)}
                      >
                        <Link2 size={13} />
                        {copy.linkFromSelected}
                      </button>
                    )}
                    {selectedHref ? (
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => router.push(selectedHref)}
                      >
                        <ExternalLink size={13} />
                        {copy.openRecord}
                      </button>
                    ) : (
                      <div className={styles.unavailableNotice} role="status">{copy.noLinkedPage}</div>
                    )}
                  </div>

                  {removeError && (
                    <p role="alert" className={styles.removeErrorText}>
                      {removeError}
                    </p>
                  )}

                  {/* Outgoing Connections */}
                  <div className={styles.connSection}>
                    <div className={styles.connHeading}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <ArrowUpRight size={12} /> {copy.outgoingLinks}
                      </span>
                      <span>{selectedConnections.outgoing.length}</span>
                    </div>
                    {selectedConnections.outgoing.length === 0 ? (
                      <p className={styles.emptyHint}>{copy.noLinksInDirection}</p>
                    ) : (
                      <ul className={styles.connList}>
                        {selectedConnections.outgoing.map((entry) => {
                          const normType = normalizeEntityType(entry.other.type);
                          return (
                            <li key={entry.edgeId} className={styles.connItem}>
                              <button
                                type="button"
                                className={styles.connSelectBtn}
                                onClick={() => inspectRecord({ ...entry.other, type: normType })}
                              >
                                <strong>{entry.other.title}</strong>
                                <span>
                                  → {relationshipTypeLabel(locale, entry.relationshipType)} ·{' '}
                                  {entityTypeLabel(locale, normType)}
                                  {entry.other.identifier ? ` · ${entry.other.identifier}` : ''}
                                </span>
                              </button>
                              {renderDeleteControl(entry.edgeId)}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>

                  {/* Incoming Connections */}
                  <div className={styles.connSection}>
                    <div className={styles.connHeading}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <ArrowDownLeft size={12} /> {copy.incomingLinks}
                      </span>
                      <span>{selectedConnections.incoming.length}</span>
                    </div>
                    {selectedConnections.incoming.length === 0 ? (
                      <p className={styles.emptyHint}>{copy.noLinksInDirection}</p>
                    ) : (
                      <ul className={styles.connList}>
                        {selectedConnections.incoming.map((entry) => {
                          const normType = normalizeEntityType(entry.other.type);
                          return (
                            <li key={entry.edgeId} className={styles.connItem}>
                              <button
                                type="button"
                                className={styles.connSelectBtn}
                                onClick={() => inspectRecord({ ...entry.other, type: normType })}
                              >
                                <strong>{entry.other.title}</strong>
                                <span>
                                  ← {relationshipTypeLabel(locale, entry.relationshipType)} ·{' '}
                                  {entityTypeLabel(locale, normType)}
                                  {entry.other.identifier ? ` · ${entry.other.identifier}` : ''}
                                </span>
                              </button>
                              {renderDeleteControl(entry.edgeId)}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <strong style={{ fontSize: '13px', color: 'var(--text-primary)' }}>
                      {copy.inspectorEmptyTitle}
                    </strong>
                    <p className={styles.emptyHint} style={{ marginTop: '4px' }}>
                      {copy.inspectorEmptyHint}
                    </p>
                  </div>

                  {allClusters.length > 0 && (
                    <div className={styles.connSection}>
                      <div className={styles.connHeading}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          <Layers size={12} /> {copy.keyHubsTitle}
                        </span>
                        <span>{allClusters.length}</span>
                      </div>
                      {allClusters.slice(0, 8).map((cluster) => (
                        <button
                          key={cluster.id}
                          type="button"
                          className={styles.hubCard}
                          onClick={() => {
                            const ep = endpointIndex.get(cluster.hubId);
                            if (ep) inspectRecord(ep);
                            if (allClusters.length > 1) setClusterMode(cluster.id);
                          }}
                        >
                          <span className={styles.hubCardMain}>
                            <strong>{cluster.hubTitle}</strong>
                            <span>
                              {entityTypeLabel(locale, cluster.hubType)} ·{' '}
                              {cluster.isolatedPair ? copy.isolatedPairsTitle : `${cluster.nodeIds.length} ${copy.connectedRecords.toLowerCase()}`}
                            </span>
                          </span>
                          <span className={styles.hubBadge}>{copy.linksBadge(cluster.edgeCount)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </aside>
        </div>
      </div>
    </AppShell>
  );
}
