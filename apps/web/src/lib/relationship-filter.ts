/** Search/filters apply only to relationship records already visible to this user. */
export interface RelationshipFilterRecord {
  id?: string;
  relationshipType?: string;
  sourceId?: string;
  targetId?: string;
  sourceResourceId?: string;
  targetResourceId?: string;
  source?: unknown;
  target?: unknown;
}
type Identity = { title?: unknown; label?: unknown; identifier?: unknown; type?: unknown };
const normalize=(value:string)=>value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
function searchableIdentity(raw: unknown): string {
  if (!raw || typeof raw !== 'object') return '';
  const identity = raw as Identity;
  return [identity.title, identity.label, identity.identifier, identity.type]
    .filter((value): value is string => typeof value === 'string').join(' ');
}
export function filterRelationships<T extends RelationshipFilterRecord>(
  records: readonly T[], relationType: string, search: string,
): T[] {
  const terms = normalize(search).split(/\s+/).filter(Boolean);
  return records.filter(row => {
    if (relationType !== 'ALL' && row.relationshipType !== relationType) return false;
    if (!terms.length) return true;
    const haystack = [
      row.id, row.relationshipType, row.sourceResourceId, row.targetResourceId,
      row.sourceId, row.targetId,
      searchableIdentity(row.source), searchableIdentity(row.target),
    ].filter((part): part is string => typeof part === 'string').join(' ');
    const normalized=normalize(haystack);
    return terms.every(term=>normalized.includes(term));
  });
}
export function relatedNodeCount(records: readonly RelationshipFilterRecord[]): number {
  const ids = new Set<string>();
  for (const row of records) {
    const source = row.sourceResourceId || row.sourceId;
    const target = row.targetResourceId || row.targetId;
    if (source) ids.add(source);
    if (target) ids.add(target);
  }
  return ids.size;
}

export function relationshipEndpoint(row:RelationshipFilterRecord,side:'source'|'target') {
  const id=side==='source'?(row.sourceResourceId||row.sourceId):(row.targetResourceId||row.targetId);
  if(!id)return null;
  const raw=row[side];
  const identity=raw&&typeof raw==='object'?raw as Identity:{};
  const text=(value:unknown)=>typeof value==='string'?value:'';
  const identifier=text(identity.identifier);
  const title=text(identity.title)||text(identity.label)||identifier||id.slice(0,8);
  return {id,title,identifier,type:text(identity.type)||'resource'};
}

/** Traverse only edges already authorized and loaded for the exercise.
 * Treat edges as undirected for discovery; preserve direction in the result. */
export function relationshipNeighborhood<T extends RelationshipFilterRecord>(rows:readonly T[],focus:string,hops:1|2):T[] {
  if(!focus)return [...rows];
  const adjacency=new Map<string,Array<{index:number;other:string}>>();
  const add=(id:string,other:string,index:number)=>{
    const list=adjacency.get(id)??[];
    list.push({index,other});adjacency.set(id,list);
  };
  rows.forEach((row,index)=>{
    const a=row.sourceResourceId||row.sourceId,b=row.targetResourceId||row.targetId;
    if(a&&b){add(a,b,index);add(b,a,index);}
  });
  const included=new Set<number>(),seen=new Set([focus]);
  let frontier=[focus];
  for(let step=0;step<hops;step++){
    const next:string[]=[];
    for(const id of frontier)for(const edge of adjacency.get(id)??[]){
      included.add(edge.index);
      if(!seen.has(edge.other)){seen.add(edge.other);next.push(edge.other);}
    }
    frontier=next;
  }
  return rows.filter((_,index)=>included.has(index));
}
export function relationshipGraphAllowed(rows:readonly RelationshipFilterRecord[]):boolean {
  return rows.length<=300 && relatedNodeCount(rows)<=200;
}

export interface RelationshipEndpointSummary {
  id: string;
  title: string;
  identifier: string;
  type: string;
}

export interface RelationshipCluster {
  id: string;
  index: number;
  nodeIds: string[];
  edgeCount: number;
  hubId: string;
  hubTitle: string;
  hubType: string;
  isolatedPair: boolean;
}

function normalizeNodeType(raw?: string): string {
  const cleaned = (raw || 'resource').toLowerCase().trim().replace(/[\s-]+/g, '_').replace(/^registry_/, '');
  return cleaned === 'organization' ? 'organisation' : cleaned || 'resource';
}

/** Partition visible relationships into deterministic connected components (clusters). */
export function relationshipComponents(rows: readonly RelationshipFilterRecord[]): RelationshipCluster[] {
  const adjacency = new Map<string, Set<string>>();
  const endpoints = new Map<string, RelationshipEndpointSummary>();
  const edgeIndices = new Map<string, Set<number>>();

  rows.forEach((row, index) => {
    const src = relationshipEndpoint(row, 'source');
    const tgt = relationshipEndpoint(row, 'target');
    if (!src || !tgt) return;
    if (!endpoints.has(src.id) || (!endpoints.get(src.id)?.identifier && src.identifier)) endpoints.set(src.id, src);
    if (!endpoints.has(tgt.id) || (!endpoints.get(tgt.id)?.identifier && tgt.identifier)) endpoints.set(tgt.id, tgt);
    if (!adjacency.has(src.id)) adjacency.set(src.id, new Set());
    if (!adjacency.has(tgt.id)) adjacency.set(tgt.id, new Set());
    if (src.id !== tgt.id) {
      adjacency.get(src.id)!.add(tgt.id);
      adjacency.get(tgt.id)!.add(src.id);
    }
    if (!edgeIndices.has(src.id)) edgeIndices.set(src.id, new Set());
    if (!edgeIndices.has(tgt.id)) edgeIndices.set(tgt.id, new Set());
    edgeIndices.get(src.id)!.add(index);
    edgeIndices.get(tgt.id)!.add(index);
  });

  const visited = new Set<string>();
  const rawClusters: Array<Omit<RelationshipCluster, 'index'>> = [];
  const allIds = [...adjacency.keys()].sort();

  for (const start of allIds) {
    if (visited.has(start)) continue;
    const queue = [start];
    visited.add(start);
    const compEdges = new Set<number>();
    for (let i = 0; i < queue.length; i++) {
      const current = queue[i]!;
      for (const ei of edgeIndices.get(current) ?? []) compEdges.add(ei);
      for (const next of adjacency.get(current) ?? []) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
    queue.sort();
    const hubId = [...queue].sort((a, b) => {
      const degDiff = (adjacency.get(b)?.size ?? 0) - (adjacency.get(a)?.size ?? 0);
      if (degDiff !== 0) return degDiff;
      return (endpoints.get(a)?.title ?? a).localeCompare(endpoints.get(b)?.title ?? b);
    })[0]!;
    const hub = endpoints.get(hubId);
    rawClusters.push({
      id: `cluster:${hubId}`,
      nodeIds: queue,
      edgeCount: compEdges.size,
      hubId,
      hubTitle: hub?.title || hubId.slice(0, 8),
      hubType: normalizeNodeType(hub?.type),
      isolatedPair: queue.length <= 2,
    });
  }

  rawClusters.sort((a, b) => {
    if (b.nodeIds.length !== a.nodeIds.length) return b.nodeIds.length - a.nodeIds.length;
    if (b.edgeCount !== a.edgeCount) return b.edgeCount - a.edgeCount;
    return a.hubTitle.localeCompare(b.hubTitle);
  });

  return rawClusters.map((cluster, idx) => ({ ...cluster, index: idx + 1 }));
}

export function filterRelationshipsByEntityType<T extends RelationshipFilterRecord>(
  records: readonly T[],
  entityType: string,
): T[] {
  if (!entityType || entityType === 'ALL') return [...records];
  const targetType = normalizeNodeType(entityType);
  return records.filter((row) => {
    const src = relationshipEndpoint(row, 'source');
    const tgt = relationshipEndpoint(row, 'target');
    return (
      (src !== null && normalizeNodeType(src.type) === targetType) ||
      (tgt !== null && normalizeNodeType(tgt.type) === targetType)
    );
  });
}

export function filterRelationshipsByCluster<T extends RelationshipFilterRecord>(
  records: readonly T[],
  clusters: readonly RelationshipCluster[],
  clusterMode: string,
): T[] {
  if (!clusterMode || clusterMode === 'ALL') return [...records];
  let allowedNodes: Set<string>;
  if (clusterMode === 'ISOLATED') {
    allowedNodes = new Set(clusters.filter((c) => c.isolatedPair).flatMap((c) => c.nodeIds));
  } else if (clusterMode === 'MULTI') {
    allowedNodes = new Set(clusters.filter((c) => !c.isolatedPair).flatMap((c) => c.nodeIds));
  } else {
    const selected = clusters.find((c) => c.id === clusterMode);
    allowedNodes = new Set(selected?.nodeIds ?? []);
  }
  return records.filter((row) => {
    const srcId = row.sourceResourceId || row.sourceId;
    const tgtId = row.targetResourceId || row.targetId;
    return Boolean(srcId && tgtId && allowedNodes.has(srcId) && allowedNodes.has(tgtId));
  });
}

export interface NodeConnectionEntry {
  edgeId: string;
  relationshipType: string;
  other: RelationshipEndpointSummary;
}

export function nodeConnections(
  records: readonly RelationshipFilterRecord[],
  nodeId: string,
): { outgoing: NodeConnectionEntry[]; incoming: NodeConnectionEntry[] } {
  const outgoing: NodeConnectionEntry[] = [];
  const incoming: NodeConnectionEntry[] = [];
  if (!nodeId) return { outgoing, incoming };
  records.forEach((row, idx) => {
    const src = relationshipEndpoint(row, 'source');
    const tgt = relationshipEndpoint(row, 'target');
    if (!src || !tgt) return;
    const edgeId = row.id || `${src.id}-${tgt.id}-${idx}`;
    const relationshipType = row.relationshipType || 'RELATED_TO';
    if (src.id === nodeId) outgoing.push({ edgeId, relationshipType, other: tgt });
    if (tgt.id === nodeId) incoming.push({ edgeId, relationshipType, other: src });
  });
  return { outgoing, incoming };
}
