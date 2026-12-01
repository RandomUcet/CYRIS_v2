'use client';

import React, { useEffect, useRef, useState, useMemo } from 'react';
import type cytoscape from 'cytoscape';
import { ZoomIn, ZoomOut, Maximize2, RotateCcw, Filter, ExternalLink, Crosshair, Tag } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { usePreferences } from '@/contexts/PreferencesContext';
import { relationshipRecordHref } from '@/lib/relationship-routing';
import { networkPositions } from '@/lib/relationship-layout';
import {
  ENTITY_TYPE_COLORS,
  entityTypeLabel,
  getRelationshipsCopy,
  normalizeEntityType,
  relationshipTypeLabel,
} from '@/lib/investigation-copy';

export interface GraphNode {
  id: string;
  label: string;
  type: string;
  subtitle?: string;
  route?: string;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  rawLabel?: string;
}

export interface RelationshipGraphProps {
  nodes?: GraphNode[];
  edges?: GraphEdge[];
  relationships?: any[];
  centerResourceId?: string;
  currentResourceTitle?: string;
  currentResourceType?: string;
  selectedNodeId?: string | null;
  onSelectNode?: (node: GraphNode | null) => void;
  onNodeSelect?: (node: any) => void;
  height?: string;
  eventId?: string;
  /** Disable redundant in-graph type filter when workspace already provides filtering. */
  showTypeFilter?: boolean;
  focusResourceId?: string;
  onExploreNode?: (node: GraphNode) => void;
  /** When true, parent renders a docked inspector side panel instead of the floating card. */
  hideFloatingInspector?: boolean;
  /** Optional interactive entity-type filter callback for legend chips. */
  activeEntityType?: string;
  onEntityTypeToggle?: (entityType: string) => void;
}

export function RelationshipGraph({
  nodes: propNodes,
  edges: propEdges,
  relationships,
  centerResourceId,
  currentResourceTitle,
  currentResourceType,
  selectedNodeId,
  onSelectNode,
  onNodeSelect,
  height = '500px',
  eventId,
  showTypeFilter = true,
  focusResourceId,
  onExploreNode,
  hideFloatingInspector = false,
  activeEntityType = 'ALL',
  onEntityTypeToggle,
}: RelationshipGraphProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cyRef = useRef<cytoscape.Core | null>(null);
  const router = useRouter();
  const { locale } = usePreferences();
  const copy = getRelationshipsCopy(locale);
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>('light');

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const read = () => {
      const attr = document.documentElement.getAttribute('data-theme');
      setResolvedTheme(attr === 'dark' ? 'dark' : 'light');
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);

  const [activeEdgeFilter, setActiveEdgeFilter] = useState<string>('');
  const [inspectedNode, setInspectedNode] = useState<GraphNode | null>(null);
  const [showEdgeLabels, setShowEdgeLabels] = useState(false);
  const [highlightNeighbors, setHighlightNeighbors] = useState(true);
  const [zoomPct, setZoomPct] = useState(100);
  const showEdgeLabelsRef = useRef(showEdgeLabels);
  showEdgeLabelsRef.current = showEdgeLabels;
  const highlightNeighborsRef = useRef(highlightNeighbors);
  highlightNeighborsRef.current = highlightNeighbors;
  const selectedNodeIdRef = useRef(selectedNodeId);
  selectedNodeIdRef.current = selectedNodeId;
  const callbacks = useRef({ onSelectNode, onNodeSelect });
  useEffect(() => {
    callbacks.current = { onSelectNode, onNodeSelect };
  }, [onSelectNode, onNodeSelect]);

  const { nodes, edges } = useMemo(() => {
    if (propNodes && propEdges) {
      return {
        nodes: propNodes.map((n) => ({ ...n, type: normalizeEntityType(n.type) })),
        edges: propEdges.map((e) => ({
          ...e,
          rawLabel: e.rawLabel || e.label,
          label: relationshipTypeLabel(locale, e.rawLabel || e.label),
        })),
      };
    }
    const nMap = new Map<string, GraphNode>();
    const eList: GraphEdge[] = [];

    if (centerResourceId) {
      nMap.set(centerResourceId, {
        id: centerResourceId,
        label: currentResourceTitle || entityTypeLabel(locale, currentResourceType),
        type: normalizeEntityType(currentResourceType),
        subtitle: currentResourceType ? entityTypeLabel(locale, currentResourceType) : undefined,
      });
    }

    if (relationships) {
      for (const rel of relationships) {
        const sId = rel.sourceResourceId || rel.sourceId;
        const tId = rel.targetResourceId || rel.targetId;
        if (!sId || !tId) continue;

        const srcIdentity = rel.source;
        if (!nMap.has(sId) || (!nMap.get(sId)?.subtitle && srcIdentity?.identifier)) {
          const type =
            sId === centerResourceId && currentResourceType
              ? normalizeEntityType(currentResourceType)
              : normalizeEntityType(srcIdentity?.type);
          const label =
            sId === centerResourceId && currentResourceTitle
              ? currentResourceTitle
              : srcIdentity?.title
              ? `${srcIdentity.identifier ? srcIdentity.identifier + ' · ' : ''}${srcIdentity.title}`
              : srcIdentity?.identifier || entityTypeLabel(locale, type);
          nMap.set(sId, {
            id: sId,
            label,
            subtitle: srcIdentity?.identifier || undefined,
            type,
          });
        }

        const tgtIdentity = rel.target;
        if (!nMap.has(tId) || (!nMap.get(tId)?.subtitle && tgtIdentity?.identifier)) {
          const type =
            tId === centerResourceId && currentResourceType
              ? normalizeEntityType(currentResourceType)
              : normalizeEntityType(tgtIdentity?.type);
          const label =
            tId === centerResourceId && currentResourceTitle
              ? currentResourceTitle
              : tgtIdentity?.title
              ? `${tgtIdentity.identifier ? tgtIdentity.identifier + ' · ' : ''}${tgtIdentity.title}`
              : tgtIdentity?.identifier || entityTypeLabel(locale, type);
          nMap.set(tId, {
            id: tId,
            label,
            subtitle: tgtIdentity?.identifier || undefined,
            type,
          });
        }

        const rawRelType = rel.relationshipType || 'RELATED_TO';
        eList.push({
          id: rel.id || `${sId}-${tId}-${rawRelType}`,
          source: sId,
          target: tId,
          rawLabel: rawRelType,
          label: relationshipTypeLabel(locale, rawRelType),
        });
      }
    }

    return { nodes: Array.from(nMap.values()), edges: eList };
  }, [propNodes, propEdges, relationships, centerResourceId, currentResourceTitle, currentResourceType, locale]);

  const availableEdgeTypes = useMemo(() => {
    return Array.from(new Set(edges.map((e) => e.rawLabel || e.label))).filter(Boolean);
  }, [edges]);

  const filteredEdges = useMemo(() => {
    if (!activeEdgeFilter) return edges;
    return edges.filter((e) => (e.rawLabel || e.label) === activeEdgeFilter);
  }, [edges, activeEdgeFilter]);

  const entityTypeCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const node of nodes) {
      counts.set(node.type, (counts.get(node.type) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [nodes]);

  const applyNeighborEmphasis = (cy: cytoscape.Core, activeId: string | null) => {
    cy.elements().removeClass('faded neighbor-focus');
    if (!activeId || !highlightNeighborsRef.current) return;
    const target = cy.getElementById(activeId);
    if (!target || target.empty()) return;
    const hood = target.closedNeighborhood();
    cy.elements().difference(hood).addClass('faded');
    hood.addClass('neighbor-focus');
  };

  // Cytoscape initialization and updates (dynamically loaded into an async chunk)
  useEffect(() => {
    if (!containerRef.current) return;

    let cancelled = false;
    let instance: cytoscape.Core | null = null;
    const isDark = resolvedTheme === 'dark';
    const nodeFill = isDark ? '#151c28' : '#ffffff';
    const nodeSelectedFill = isDark ? '#1e293b' : '#e0f2fe';
    const nodeText = isDark ? '#e2e8f0' : '#0f172a';
    const labelBg = isDark ? '#0b1018' : '#f8fafc';
    const edgeColor = isDark ? '#475569' : '#94a3b8';
    const edgeText = isDark ? '#cbd5e1' : '#334155';
    const edgeBg = isDark ? '#0f172a' : '#ffffff';
    const accentColor = isDark ? '#38bdf8' : '#0284c7';

    const positions = networkPositions(nodes, filteredEdges, focusResourceId ?? centerResourceId);
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const cyElements: cytoscape.ElementDefinition[] = [
      ...nodes.map((n) => ({
        position: positions.get(n.id),
        data: {
          id: n.id,
          label: n.label,
          type: n.type,
          color: ENTITY_TYPE_COLORS[n.type] || ENTITY_TYPE_COLORS.resource,
          subtitle: n.subtitle || '',
          route: n.route || '',
        },
      })),
      ...filteredEdges.map((e) => ({
        data: {
          id: e.id,
          source: e.source,
          target: e.target,
          label: e.label,
        },
      })),
    ];

    void import('cytoscape').then(({ default: cytoscapeLib }) => {
      if (cancelled || !containerRef.current) return;

      const cy = cytoscapeLib({
        container: containerRef.current,
        elements: cyElements,
        boxSelectionEnabled: false,
        autounselectify: false,
        minZoom: 0.2,
        maxZoom: 3.5,
        style: [
          {
            selector: 'node',
            style: {
              'background-color': nodeFill,
              'border-width': 2.5,
              'border-color': 'data(color)',
              label: 'data(label)',
              'font-family': 'Inter, system-ui, sans-serif',
              'font-size': '11px',
              'font-weight': 600,
              color: nodeText,
              'text-valign': 'bottom',
              'text-margin-y': 6,
              'text-wrap': 'ellipsis',
              'text-max-width': '135px',
              width: 30,
              height: 30,
              'text-background-color': labelBg,
              'text-background-opacity': 0.88,
              'text-background-padding': '2px',
              'text-background-shape': 'roundrectangle',
            },
          },
          {
            selector: 'node:selected',
            style: {
              'border-width': 4,
              'border-color': accentColor,
              'background-color': nodeSelectedFill,
              width: 38,
              height: 38,
            },
          },
          {
            selector: 'edge',
            style: {
              width: 1.5,
              'line-color': edgeColor,
              'target-arrow-color': edgeColor,
              'target-arrow-shape': 'triangle',
              'curve-style': 'bezier',
              'arrow-scale': 0.85,
              label: showEdgeLabelsRef.current ? 'data(label)' : '',
              'font-family': 'Inter, system-ui, sans-serif',
              'font-size': '9px',
              color: edgeText,
              'text-background-color': edgeBg,
              'text-background-opacity': 0.92,
              'text-background-padding': '2px',
              'text-background-shape': 'roundrectangle',
            },
          },
          {
            selector: 'edge:selected',
            style: {
              label: 'data(label)',
              width: 2.5,
              'line-color': accentColor,
              'target-arrow-color': accentColor,
            },
          },
          {
            selector: '.faded',
            style: {
              opacity: 0.2,
            },
          },
          {
            selector: 'edge.neighbor-focus',
            style: {
              width: 2.2,
              'line-color': accentColor,
              'target-arrow-color': accentColor,
              label: 'data(label)',
            },
          },
        ],
        layout: {
          name: 'preset',
          fit: true,
          padding: 55,
          animate: false,
        },
      });

      const updateZoomReadout = () => setZoomPct(Math.round(cy.zoom() * 100));
      updateZoomReadout();
      cy.on('zoom', updateZoomReadout);

      cy.on('tap', 'node', (evt) => {
        const nodeData = evt.target.data();
        const match = nodeMap.get(nodeData.id) || null;
        setInspectedNode(match);
        applyNeighborEmphasis(cy, match?.id ?? null);
        callbacks.current.onSelectNode?.(match);
        callbacks.current.onNodeSelect?.(match);
      });

      cy.on('tap', (evt) => {
        if (evt.target === cy) {
          setInspectedNode(null);
          applyNeighborEmphasis(cy, null);
          callbacks.current.onSelectNode?.(null);
          callbacks.current.onNodeSelect?.(null);
        }
      });

      const initialSelected = selectedNodeIdRef.current;
      if (initialSelected) {
        const target = cy.getElementById(initialSelected);
        if (!target.empty()) {
          target.select();
          setInspectedNode(nodeMap.get(initialSelected) || null);
          applyNeighborEmphasis(cy, initialSelected);
        }
      } else {
        setInspectedNode(null);
      }

      instance = cy;
      cyRef.current = cy;
    });

    return () => {
      cancelled = true;
      if (instance) {
        instance.destroy();
        if (cyRef.current === instance) cyRef.current = null;
      }
    };
  }, [nodes, filteredEdges, centerResourceId, focusResourceId, resolvedTheme]);

  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.edges().not('.neighbor-focus').style('label', showEdgeLabels ? 'data(label)' : '');
  }, [showEdgeLabels, nodes, filteredEdges, centerResourceId, focusResourceId]);

  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    applyNeighborEmphasis(cy, selectedNodeId ?? inspectedNode?.id ?? null);
  }, [highlightNeighbors]);

  // Synchronize external selection
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.$('node:selected').unselect();
    if (selectedNodeId) {
      const target = cy.getElementById(selectedNodeId);
      if (!target.empty()) {
        target.select();
        const match = nodes.find((n) => n.id === selectedNodeId) || null;
        setInspectedNode(match);
        applyNeighborEmphasis(cy, selectedNodeId);
        return;
      }
    }
    setInspectedNode(null);
    applyNeighborEmphasis(cy, null);
  }, [selectedNodeId, nodes]);

  const handleFit = () => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.fit(undefined, 40);
    setZoomPct(Math.round(cy.zoom() * 100));
  };

  const handleResetView = () => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.elements().removeClass('faded neighbor-focus');
    cy.$(':selected').unselect();
    setInspectedNode(null);
    callbacks.current.onSelectNode?.(null);
    callbacks.current.onNodeSelect?.(null);
    cy.fit(undefined, 40);
    setZoomPct(Math.round(cy.zoom() * 100));
  };

  const handleZoomIn = () => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.zoom({ level: Math.min(3.5, cy.zoom() * 1.25), renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 } });
    setZoomPct(Math.round(cy.zoom() * 100));
  };

  const handleZoomOut = () => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.zoom({ level: Math.max(0.2, cy.zoom() * 0.8), renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 } });
    setZoomPct(Math.round(cy.zoom() * 100));
  };

  const recordHref = inspectedNode && eventId ? relationshipRecordHref(eventId, inspectedNode) : null;
  const handleOpenRecord = () => {
    if (recordHref) router.push(recordHref);
  };

  const inspectedLinkCount = useMemo(() => {
    if (!inspectedNode) return 0;
    return filteredEdges.filter((e) => e.source === inspectedNode.id || e.target === inspectedNode.id).length;
  }, [inspectedNode, filteredEdges]);

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height,
        background: 'var(--bg-inset, var(--bg-panel))',
        border: '1px solid var(--border-default)',
        borderRadius: 'var(--radius-sm)',
        overflow: 'hidden',
      }}
    >
      {/* Controls Bar */}
      <div
        style={{
          position: 'absolute',
          top: '10px',
          left: '10px',
          right: '10px',
          zIndex: 10,
          display: 'flex',
          gap: '4px',
          alignItems: 'center',
          flexWrap: 'wrap',
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            gap: '4px',
            alignItems: 'center',
            flexWrap: 'wrap',
            background: 'var(--bg-panel)',
            padding: '4px 6px',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-default)',
            boxShadow: '0 2px 8px rgba(0, 0, 0, 0.08)',
            pointerEvents: 'auto',
          }}
        >
          <button type="button" onClick={handleFit} className="btn btn-ghost" title={copy.fitView} aria-label={copy.fitView} style={{ padding: '4px 6px', minHeight: '28px' }}>
            <Maximize2 size={14} />
          </button>
          <button type="button" onClick={handleZoomIn} className="btn btn-ghost" title={copy.zoomIn} aria-label={copy.zoomIn} style={{ padding: '4px 6px', minHeight: '28px' }}>
            <ZoomIn size={14} />
          </button>
          <span style={{ fontSize: '11px', fontVariantNumeric: 'tabular-nums', color: 'var(--text-secondary)', minWidth: '38px', textAlign: 'center' }} aria-label="Zoom">
            {zoomPct}%
          </span>
          <button type="button" onClick={handleZoomOut} className="btn btn-ghost" title={copy.zoomOut} aria-label={copy.zoomOut} style={{ padding: '4px 6px', minHeight: '28px' }}>
            <ZoomOut size={14} />
          </button>
          <button type="button" onClick={handleResetView} className="btn btn-ghost" title={copy.resetView} aria-label={copy.resetView} style={{ padding: '4px 6px', minHeight: '28px' }}>
            <RotateCcw size={13} />
          </button>

          <span style={{ width: '1px', height: '16px', background: 'var(--border-subtle)', margin: '0 2px' }} aria-hidden="true" />

          <button
            type="button"
            className="btn btn-ghost"
            aria-pressed={showEdgeLabels}
            onClick={() => setShowEdgeLabels((v) => !v)}
            style={{
              padding: '3px 8px',
              minHeight: '28px',
              fontSize: '11px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              background: showEdgeLabels ? 'var(--bg-active)' : undefined,
              color: showEdgeLabels ? 'var(--accent-primary)' : undefined,
            }}
          >
            <Tag size={12} />
            {copy.edgeLabels}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            aria-pressed={highlightNeighbors}
            onClick={() => setHighlightNeighbors((v) => !v)}
            style={{
              padding: '3px 8px',
              minHeight: '28px',
              fontSize: '11px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              background: highlightNeighbors ? 'var(--bg-active)' : undefined,
              color: highlightNeighbors ? 'var(--accent-primary)' : undefined,
            }}
          >
            <Crosshair size={12} />
            {copy.highlightNeighbors}
          </button>

          {showTypeFilter && availableEdgeTypes.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', borderLeft: '1px solid var(--border-subtle)', paddingLeft: '6px', marginLeft: '2px' }}>
              <Filter size={12} style={{ color: 'var(--text-muted)' }} />
              <select
                value={activeEdgeFilter}
                onChange={(e) => setActiveEdgeFilter(e.target.value)}
                aria-label={copy.relationFilter}
                style={{ height: '26px', fontSize: '11px', padding: '1px 6px' }}
              >
                <option value="">{copy.allRelations}</option>
                {availableEdgeTypes.map((t) => (
                  <option key={t} value={t}>{relationshipTypeLabel(locale, t)}</option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {/* Interactive Entity Legend */}
      {entityTypeCounts.length > 0 && (
        <div
          style={{
            position: 'absolute',
            bottom: '10px',
            left: '10px',
            zIndex: 10,
            display: 'flex',
            gap: '6px',
            alignItems: 'center',
            background: 'var(--bg-panel)',
            maxWidth: 'calc(100% - 20px)',
            padding: '4px 8px',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-default)',
            fontSize: '11px',
            flexWrap: 'wrap',
          }}
        >
          <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>{copy.entitiesLegend}:</span>
          {entityTypeCounts.map(([type, count]) => {
            const color = ENTITY_TYPE_COLORS[type] || ENTITY_TYPE_COLORS.resource;
            const isActive = activeEntityType === type;
            if (onEntityTypeToggle) {
              return (
                <button
                  key={type}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => onEntityTypeToggle(isActive ? 'ALL' : type)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '2px 6px',
                    borderRadius: '999px',
                    border: isActive ? `1px solid ${color}` : '1px solid transparent',
                    background: isActive ? 'var(--bg-active)' : 'transparent',
                    color: 'var(--text-primary)',
                    fontSize: '11px',
                    cursor: 'pointer',
                  }}
                >
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: color, flexShrink: 0 }} />
                  <span>{entityTypeLabel(locale, type)}</span>
                  <span style={{ color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>{count}</span>
                </button>
              );
            }
            return (
              <div key={type} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: color }} />
                <span style={{ color: 'var(--text-secondary)' }}>
                  {entityTypeLabel(locale, type)} ({count})
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Floating Inspected Node Card (used in embedded detail views when docked panel is not present) */}
      {!hideFloatingInspector && inspectedNode && (
        <div
          style={{
            position: 'absolute',
            top: '10px',
            right: '10px',
            width: '250px',
            background: 'var(--bg-panel)',
            border: '1px solid var(--border-strong)',
            borderRadius: 'var(--radius-sm)',
            padding: '12px',
            zIndex: 10,
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.22)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: '11px',
                  fontWeight: 600,
                  color: ENTITY_TYPE_COLORS[inspectedNode.type] || 'var(--text-muted)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                }}
              >
                <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: ENTITY_TYPE_COLORS[inspectedNode.type] || ENTITY_TYPE_COLORS.resource }} />
                {entityTypeLabel(locale, inspectedNode.type)}
              </div>
              <div style={{ fontWeight: 650, fontSize: '13px', color: 'var(--text-primary)', overflowWrap: 'anywhere', marginTop: '2px' }}>
                {inspectedNode.label}
              </div>
            </div>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
              {copy.linksBadge(inspectedLinkCount)}
            </span>
          </div>

          {inspectedNode.subtitle && (
            <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
              {inspectedNode.subtitle}
            </div>
          )}

          {onExploreNode && (
            <button type="button" className="btn btn-secondary" onClick={() => onExploreNode(inspectedNode)} style={{ width: '100%', fontSize: '12px', padding: '5px 8px' }}>
              {copy.exploreConnections}
            </button>
          )}
          {recordHref ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleOpenRecord}
              style={{ width: '100%', fontSize: '12px', padding: '5px 8px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px' }}
            >
              <ExternalLink size={12} /> {copy.openRecord}
            </button>
          ) : (
            <small style={{ color: 'var(--text-muted)', fontSize: '11px' }}>{copy.noLinkedPage}</small>
          )}
        </div>
      )}

      {/* Canvas Element */}
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
    </div>
  );
}
