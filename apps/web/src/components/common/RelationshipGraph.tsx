'use client';

import React, { useEffect, useRef, useState, useMemo } from 'react';
import type cytoscape from 'cytoscape';
import { ZoomIn, ZoomOut, Maximize2, Filter, ExternalLink } from 'lucide-react';
import { useRouter } from 'next/navigation';
import {usePreferences} from '@/contexts/PreferencesContext';
import {relationshipRecordHref} from '@/lib/relationship-routing';
import {networkPositions} from '@/lib/relationship-layout';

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
  focusResourceId?:string;
  onExploreNode?:(node:GraphNode)=>void;
}

const TYPE_COLORS: Record<string, string> = {
  person: '#38bdf8',
  organisation: '#818cf8',
  vehicle: '#fbbf24',
  device: '#a3e635',
  location: '#34d399',
  incident: '#f87171',
  case: '#fb923c',
  evidence: '#10b981',
  lab_analysis: '#c084fc',
};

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
}: RelationshipGraphProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cyRef = useRef<cytoscape.Core | null>(null);
  const router = useRouter();
  const {locale}=usePreferences();
  const cs=locale==='cs';

  const [activeEdgeFilter, setActiveEdgeFilter] = useState<string>('');
  const [inspectedNode, setInspectedNode] = useState<GraphNode | null>(null);
  const [showEdgeLabels,setShowEdgeLabels]=useState(false);
  const showEdgeLabelsRef = useRef(showEdgeLabels);
  showEdgeLabelsRef.current = showEdgeLabels;
  const selectedNodeIdRef = useRef(selectedNodeId);
  selectedNodeIdRef.current = selectedNodeId;
  const callbacks=useRef({onSelectNode,onNodeSelect});
  useEffect(()=>{callbacks.current={onSelectNode,onNodeSelect};},[onSelectNode,onNodeSelect]);

  const { nodes, edges } = useMemo(() => {
    if (propNodes && propEdges) {
      return { nodes: propNodes, edges: propEdges };
    }
    const nMap = new Map<string, GraphNode>();
    const eList: GraphEdge[] = [];

    if (centerResourceId) {
      nMap.set(centerResourceId, {
        id: centerResourceId,
        label: currentResourceTitle || centerResourceId.slice(0, 8),
        type: (currentResourceType || 'resource').toLowerCase(),
        subtitle: currentResourceType,
      });
    }

    if (relationships) {
      for (const rel of relationships) {
        const sId = rel.sourceResourceId || rel.sourceId;
        const tId = rel.targetResourceId || rel.targetId;
        if (!sId || !tId) continue;

        const srcIdentity = rel.source;
        if (!nMap.has(sId) || (!nMap.get(sId)?.subtitle && srcIdentity?.identifier)) {
          const label =
            sId === centerResourceId && currentResourceTitle
              ? currentResourceTitle
              : srcIdentity?.title
              ? `${srcIdentity.identifier ? srcIdentity.identifier + ' • ' : ''}${srcIdentity.title}`
              : srcIdentity?.identifier || (sId === centerResourceId && currentResourceTitle ? currentResourceTitle : sId.slice(0, 8));
          const type =
            sId === centerResourceId && currentResourceType
              ? currentResourceType.toLowerCase()
              : srcIdentity?.type?.toLowerCase() || 'resource';
          nMap.set(sId, {
            id: sId,
            label,
            subtitle: srcIdentity?.identifier || (sId === centerResourceId ? currentResourceType : undefined),
            type,
          });
        }

        const tgtIdentity = rel.target;
        if (!nMap.has(tId) || (!nMap.get(tId)?.subtitle && tgtIdentity?.identifier)) {
          const label =
            tId === centerResourceId && currentResourceTitle
              ? currentResourceTitle
              : tgtIdentity?.title
              ? `${tgtIdentity.identifier ? tgtIdentity.identifier + ' • ' : ''}${tgtIdentity.title}`
              : tgtIdentity?.identifier || (tId === centerResourceId && currentResourceTitle ? currentResourceTitle : tId.slice(0, 8));
          const type =
            tId === centerResourceId && currentResourceType
              ? currentResourceType.toLowerCase()
              : tgtIdentity?.type?.toLowerCase() || 'resource';
          nMap.set(tId, {
            id: tId,
            label,
            subtitle: tgtIdentity?.identifier || (tId === centerResourceId ? currentResourceType : undefined),
            type,
          });
        }

        eList.push({
          id: rel.id || `${sId}-${tId}-${rel.relationshipType}`,
          source: sId,
          target: tId,
          label: rel.relationshipType || 'RELATED_TO',
        });
      }
    }

    return { nodes: Array.from(nMap.values()), edges: eList };
  }, [propNodes, propEdges, relationships, centerResourceId, currentResourceTitle, currentResourceType]);

  const availableEdgeTypes = useMemo(() => {
    return Array.from(new Set(edges.map((e) => e.label))).filter(Boolean);
  }, [edges]);

  const filteredEdges = useMemo(() => {
    if (!activeEdgeFilter) return edges;
    return edges.filter((e) => e.label === activeEdgeFilter);
  }, [edges, activeEdgeFilter]);

  // Cytoscape initialization and updates (dynamically loaded into an async chunk)
  useEffect(() => {
    if (!containerRef.current) return;

    let cancelled = false;
    let instance: cytoscape.Core | null = null;
    setInspectedNode(null);
    const positions = networkPositions(nodes, filteredEdges, focusResourceId ?? centerResourceId);
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const cyElements: cytoscape.ElementDefinition[] = [
      ...nodes.map((n) => ({
        position: positions.get(n.id),
        data: {
          id: n.id,
          label: n.label,
          type: n.type,
          color: TYPE_COLORS[n.type] || '#94a3b8',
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
        style: [
          {
            selector: 'node',
            style: {
              'background-color': '#151a24',
              'border-width': 2,
              'border-color': 'data(color)',
              label: 'data(label)',
              'font-family': 'Inter, sans-serif',
              'font-size': '11px',
              'font-weight': 600,
              color: '#e2e8f0',
              'text-valign': 'bottom',
              'text-margin-y': 6,
              'text-wrap': 'ellipsis',
              'text-max-width': '125px',
              width: 32,
              height: 32,
              'text-background-color': '#090c10',
              'text-background-opacity': 0.8,
              'text-background-padding': '2px',
              'text-background-shape': 'roundrectangle',
            },
          },
          {
            selector: 'node:selected',
            style: {
              'border-width': 4,
              'border-color': '#38bdf8',
              'background-color': '#222b3d',
              width: 38,
              height: 38,
            },
          },
          {
            selector: 'edge',
            style: {
              width: 1.5,
              'line-color': '#374258',
              'target-arrow-color': '#374258',
              'target-arrow-shape': 'triangle',
              'curve-style': 'bezier',
              'arrow-scale': 0.8,
              label: showEdgeLabelsRef.current ? 'data(label)' : '',
              'font-family': 'JetBrains Mono, monospace',
              'font-size': '9px',
              color: '#94a3b8',
              'text-background-color': '#0f131a',
              'text-background-opacity': 0.9,
              'text-background-padding': '2px',
              'text-background-shape': 'roundrectangle',
            },
          },
          {
            selector: 'edge:selected',
            style: {
              label: 'data(label)',
              width: 2.5,
              'line-color': '#38bdf8',
              'target-arrow-color': '#38bdf8',
            },
          },
        ],
        layout: {
          name: 'preset',
          fit: true,
          padding: 65,
          animate: false,
        },
      });

      cy.on('tap', 'node', (evt) => {
        const nodeData = evt.target.data();
        const match = nodeMap.get(nodeData.id) || null;
        setInspectedNode(match);
        callbacks.current.onSelectNode?.(match);
        callbacks.current.onNodeSelect?.(match);
      });

      cy.on('tap', (evt) => {
        if (evt.target === cy) {
          setInspectedNode(null);
          callbacks.current.onSelectNode?.(null);
          callbacks.current.onNodeSelect?.(null);
        }
      });

      if (selectedNodeIdRef.current) {
        cy.getElementById(selectedNodeIdRef.current).select();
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
  }, [nodes, filteredEdges, centerResourceId, focusResourceId]);

  useEffect(()=>{const cy=cyRef.current;if(cy)cy.edges().style('label',showEdgeLabels?'data(label)':'');},[showEdgeLabels,nodes,filteredEdges,centerResourceId,focusResourceId]);

  // Synchronize external selection
  useEffect(() => {
    if (!cyRef.current) return;
    if (selectedNodeId) {
      cyRef.current.$('node:selected').unselect();
      cyRef.current.getElementById(selectedNodeId).select();
    } else {
      cyRef.current.$('node:selected').unselect();
    }
  }, [selectedNodeId]);

  const handleFit = () => {
    cyRef.current?.fit(undefined, 30);
  };

  const handleZoomIn = () => {
    if (!cyRef.current) return;
    cyRef.current.zoom(cyRef.current.zoom() * 1.25);
  };

  const handleZoomOut = () => {
    if (!cyRef.current) return;
    cyRef.current.zoom(cyRef.current.zoom() * 0.8);
  };

  const recordHref = inspectedNode && eventId ? relationshipRecordHref(eventId, inspectedNode) : null;
  const handleOpenRecord=()=>{if(recordHref)router.push(recordHref);};

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height,
        background: 'var(--bg-panel)',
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
          zIndex: 10,
          display: 'flex',
          gap: '6px',
          alignItems: 'center',
          background: 'var(--bg-surface)',
          padding: '4px 8px',
          borderRadius: 'var(--radius-sm)',
          border: '1px solid var(--border-default)',
        }}
      >
        <button type="button" onClick={handleFit} className="btn-ghost" title={cs ? "Přizpůsobit zobrazení" : "Fit to viewport"} aria-label={cs ? "Přizpůsobit zobrazení" : "Fit to viewport"} style={{ padding: '4px' }}>
          <Maximize2 size={14} />
        </button>
        <button type="button" onClick={handleZoomIn} className="btn-ghost" title={cs ? "Přiblížit" : "Zoom in"} aria-label={cs ? "Přiblížit" : "Zoom in"} style={{ padding: '4px' }}>
          <ZoomIn size={14} />
        </button>
        <button type="button" onClick={handleZoomOut} className="btn-ghost" title={cs ? "Oddálit" : "Zoom out"} aria-label={cs ? "Oddálit" : "Zoom out"} style={{ padding: '4px' }}>
          <ZoomOut size={14} />
        </button>

        <button type="button" className="btn-ghost" aria-pressed={showEdgeLabels} onClick={()=>setShowEdgeLabels(v=>!v)}>{cs?'Popisky vazeb':'Edge labels'}</button>
        {showTypeFilter && availableEdgeTypes.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', borderLeft: '1px solid var(--border-default)', paddingLeft: '8px', marginLeft: '4px' }}>
            <Filter size={12} style={{ color: 'var(--text-muted)' }} />
            <select
              value={activeEdgeFilter}
              onChange={(e) => setActiveEdgeFilter(e.target.value)}
              style={{ height: '24px', fontSize: '11px', padding: '1px 6px' }}
            >
              <option value="">{cs ? "Všechny typy vazeb" : "All relationships"}</option>
              {availableEdgeTypes.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Legend */}
      <div
        style={{
          position: 'absolute',
          bottom: '10px',
          left: '10px',
          zIndex: 10,
          display: 'flex',
          gap: '10px',
          alignItems: 'center',
          background: 'var(--bg-surface)',
          maxWidth:'calc(100% - 20px)',
          padding: '4px 10px',
          borderRadius: 'var(--radius-sm)',
          border: '1px solid var(--border-subtle)',
          fontSize: '11px',
          flexWrap: 'wrap',
        }}
      >
        <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>{cs ? "Entity:" : "Entities:"}</span>
        {Object.entries(TYPE_COLORS).map(([type, color]) => (
          <div key={type} style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: color }} />
            <span style={{ color: 'var(--text-secondary)' }}>{type.replace(/_/g, ' ')}</span>
          </div>
        ))}
      </div>

      {/* Inspected Node Drawer/Card */}
      {inspectedNode && (
        <div
          style={{
            position: 'absolute',
            top: '10px',
            right: '10px',
            width: '240px',
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-strong)',
            borderRadius: 'var(--radius-sm)',
            padding: '12px',
            zIndex: 10,
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.4)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div>
              <div style={{ fontSize: '11px', textTransform: 'uppercase', color: TYPE_COLORS[inspectedNode.type] || 'var(--text-muted)', fontWeight: 600 }}>
                {inspectedNode.type}
              </div>
              <div style={{ fontWeight: 600, fontSize: '13px', color: 'var(--text-primary)' }}>
                {inspectedNode.label}
              </div>
            </div>
          </div>

          {inspectedNode.subtitle && (
            <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
              {inspectedNode.subtitle}
            </div>
          )}

          <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
            UUID: <code>{inspectedNode.id.slice(0, 13)}…</code>
          </div>

          {onExploreNode&&<button type="button" className="btn-secondary" onClick={()=>onExploreNode(inspectedNode)}>{cs?'Zaměřit tento záznam':'Focus this record'}</button>}
          {recordHref ? <button
            type="button"
            className="btn-primary"
            onClick={handleOpenRecord}
            style={{ width: '100%', fontSize: '11px', padding: '4px 8px', marginTop: '4px' }}
          >
            <ExternalLink size={12} /> {cs ? "Otevřít záznam" : "Open record"}
          </button> : <small style={{color:'var(--text-muted)'}}>{cs ? 'Pro tento typ záznamu není dostupný odkaz.' : 'No linked page for this record type.'}</small>}
        </div>
      )}

      {/* Canvas Element */}
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
    </div>
  );
}
