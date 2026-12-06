import {randomUUID} from 'node:crypto';
import {
  CYRIS_LEGAL_CORPUS_TYPESENSE_COLLECTION,
  CYRIS_LEGAL_CORPUS_TYPESENSE_SCHEMA,
  parseCzechLegalCitations,
  tokenizeCzechLegalText,
} from './czech-legal-rag.js';
import type {
  PostgresLegalCorpusRepository,
  PersistentQueryResult,
} from './repository.js';
import {
  LegalDateSchema,
  type LegalCollectionKind,
  type NormalizedLegalProvision,
} from './types.js';

const ALLOWED_COLLECTIONS = new Set<string>([
  'CZ_STATUTE',
  'CZ_JUDIKATURA',
  'EUR_LEX',
]);

const SAFE_SNAPSHOT_ID_RE = /^[a-zA-Z0-9_:-]{6,80}$/;

function assertSafeFilterCollection(collection: string): LegalCollectionKind {
  if (!ALLOWED_COLLECTIONS.has(collection)) {
    throw new Error(`Invalid legal corpus collection for Typesense filter: ${collection}`);
  }
  return collection as LegalCollectionKind;
}

function assertSafeFilterSnapshotId(snapshotId: string): string {
  if (!SAFE_SNAPSHOT_ID_RE.test(snapshotId)) {
    throw new Error(`Invalid snapshotId for Typesense filter: ${snapshotId}`);
  }
  return snapshotId;
}

/** READY requires one affirmative acknowledgement per submitted document. */
function verifyTypesenseImportAcknowledgements(result:unknown,expected:number):void{
  let receipts:unknown[];
  if(typeof result==='string'){
    try{receipts=result.split('\n').map(line=>line.trim()).filter(Boolean).map(line=>JSON.parse(line) as unknown);}
    catch{throw Error('Typesense batch import returned malformed acknowledgement');}
  }else if(Array.isArray(result)){receipts=result;}
  else{throw Error('Typesense batch import returned no valid acknowledgements');}
  // Never expose arbitrary upstream response bodies, which may contain legal text.
  if(receipts.some(item=>!item||typeof item!=='object'||Array.isArray(item)||(item as {success?:unknown}).success!==true))
    throw Error('Typesense batch import reported failed document or invalid acknowledgement');
  if(receipts.length!==expected)
    throw Error('Typesense batch import acknowledgement count differs from submitted documents');
}

/**
 * Minimal structural subset of the `typesense` JS client used by legal corpus indexing/search.
 * Keeps `@cyris/db` free of extra runtime dependencies while accepting the real `Typesense.Client`
 * directly in both `apps/worker` and `apps/api`.
 */
export interface TypesenseLegalCorpusClient {
  health: {
    retrieve(): Promise<{ ok?: boolean }>;
  };
  collections(name?: string): {
    retrieve?(): Promise<unknown>;
    create?(schema: unknown): Promise<unknown>;
    documents?(): {
      import(
        docs: readonly Record<string, unknown>[],
        params?: Record<string, unknown>,
      ): Promise<unknown>;
      delete(params: { filter_by: string }): Promise<unknown>;
      search(params: Record<string, unknown>): Promise<{
        hits?: Array<{ document?: Record<string, unknown>; text_match?: number }>;
        found?: number;
      }>;
    };
  };
}

export interface TypesenseSyncSummary {
  readonly indexed: boolean;
  readonly snapshotId: string | null;
  readonly documentsIndexed: number;
  readonly batches: number;
  readonly durationMs: number;
  readonly error: string | null;
}

export interface HybridLegalSearchResult extends PersistentQueryResult {
  readonly engine: 'TYPESENSE' | 'POSTGRES_FALLBACK';
  readonly degradedReason: string | null;
  readonly latencyMs: number;
}

function isoDateToInt(isoDate: string | null): number {
  if (!isoDate) return 99991231;
  return Number(isoDate.replace(/-/g, ''));
}

export function toTypesenseLegalDocument(
  provision: NormalizedLegalProvision,
  snapshotId: string,
): Record<string, unknown> {
  return {
    id: `${snapshotId}_${provision.id}`,
    provision_id: provision.id,
    collection: provision.collection,
    act: provision.act,
    act_title: provision.actTitle,
    provision: provision.provision,
    heading: provision.heading,
    text: provision.text,
    effective_from_int: isoDateToInt(provision.effectiveFrom),
    effective_to_int: isoDateToInt(provision.effectiveTo),
    repealed: provision.repealed,
    repeal_date_int: provision.repealed
      ? isoDateToInt(provision.repealDate ?? provision.effectiveFrom)
      : 99991231,
    source_url: provision.sourceUrl,
    eli_uri: provision.eliUri,
    sha256: provision.sha256,
    snapshot_id: snapshotId,
  };
}

/**
 * Zero-downtime, bounded-batch Typesense indexer for the active global legal corpus snapshot.
 * - Verifies per-document import responses fail-closed (never ignores `{ success: false }`).
 * - Publishes READY only for the current snapshot generation and index run.
 * - Never issues a broad cross-snapshot deletion during indexing.
 * - Fails gracefully to `UNAVAILABLE` without disturbing PostgreSQL fallback search.
 */
export class LegalCorpusTypesenseIndexer {
  private readonly collectionName: string;

  constructor(
    private readonly repository: PostgresLegalCorpusRepository,
    private readonly typesense: TypesenseLegalCorpusClient | null,
    options?: { readonly collectionName?: string },
  ) {
    this.collectionName =
      options?.collectionName ?? CYRIS_LEGAL_CORPUS_TYPESENSE_COLLECTION;
  }

  async ensureCollection(): Promise<void> {
    if (!this.typesense) {
      throw new Error('Typesense client is not configured');
    }
    const health = await this.typesense.health.retrieve();
    if (!health?.ok) {
      throw new Error('Typesense health check reported unhealthy');
    }

    const colHandle = this.typesense.collections(this.collectionName);
    try {
      if (colHandle.retrieve) {
        await colHandle.retrieve();
        return;
      }
    } catch {
      // Collection does not exist yet -> create below
    }

    const rootCols = this.typesense.collections();
    if (!rootCols.create) {
      throw new Error('Typesense client does not support collection creation');
    }
    await rootCols.create({
      ...CYRIS_LEGAL_CORPUS_TYPESENSE_SCHEMA,
      name: this.collectionName,
    });
  }

  async syncActiveSnapshot(
    collection: LegalCollectionKind = 'CZ_STATUTE',
    options?: { readonly batchSize?: number;readonly leaseOwner?:string;readonly leaseMs?:number },
  ): Promise<TypesenseSyncSummary> {
    const safeCollection = assertSafeFilterCollection(collection);
    const startedAt = Date.now();
    const active = await this.repository.getActiveSnapshot(safeCollection);
    if (!active) {
      return {
        indexed: false,
        snapshotId: null,
        documentsIndexed: 0,
        batches: 0,
        durationMs: Date.now() - startedAt,
        error: `No active ${safeCollection} snapshot to index`,
      };
    }

    const safeSnapshotId = assertSafeFilterSnapshotId(active.id);
    const runId=randomUUID();
    const step=(phase:'BEGIN'|'CHECK'|'READY'|'UNAVAILABLE')=>this.repository.indexSnapshotStep({collection:safeCollection,snapshotId:safeSnapshotId,activatedAt:active.activatedAt,runId,phase,leaseOwner:options?.leaseOwner,leaseMs:options?.leaseMs});
    const superseded=()=>({indexed:false,snapshotId:safeSnapshotId,documentsIndexed:0,batches:0,durationMs:Date.now()-startedAt,error:'Index synchronization superseded or paused'});
    if(!await step('BEGIN'))return superseded();

    if (!this.typesense) {
      if(!await step('UNAVAILABLE'))return superseded();
      return {
        indexed: false,
        snapshotId: safeSnapshotId,
        documentsIndexed: 0,
        batches: 0,
        durationMs: Date.now() - startedAt,
        error: 'Typesense client not configured',
      };
    }

    try {
      await this.ensureCollection();
      const docsHandle = this.typesense.collections(this.collectionName).documents?.();
      if (!docsHandle) {
        throw new Error('Typesense documents API unavailable');
      }

      const batchSize = Math.max(20, Math.min(500, options?.batchSize ?? 200));
      let totalIndexed = 0;
      let batches = 0;

      await this.repository.streamSnapshotProvisions(
        safeSnapshotId,
        batchSize,
        async (rows) => {
          if(!await step('CHECK'))throw new Error('Index synchronization superseded or paused');
          const docs = rows.map((row) =>
            toTypesenseLegalDocument(row, safeSnapshotId),
          );
          const importResult = await docsHandle.import(docs, { action: 'upsert' });
          verifyTypesenseImportAcknowledgements(importResult,docs.length);
          totalIndexed += docs.length;
          batches += 1;
        },
      );

      if(totalIndexed!==active.provisionCount)throw new Error('Indexed provision count differs from active snapshot');
      if(!await step('READY'))return superseded();
      // Obsolete documents are intentionally retained. A delayed broad delete
      // can remove a newer or rolled-back snapshot; generation-specific cleanup
      // needs its own retention protocol.

      return {
        indexed: true,
        snapshotId: safeSnapshotId,
        documentsIndexed: totalIndexed,
        batches,
        durationMs: Date.now() - startedAt,
        error: null,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if(!await step('UNAVAILABLE'))return superseded();
      return {
        indexed: false,
        snapshotId: safeSnapshotId,
        documentsIndexed: 0,
        batches: 0,
        durationMs: Date.now() - startedAt,
        error: msg,
      };
    }
  }
}

/**
 * Search facade querying Typesense when healthy & synchronized with the active snapshot,
 * and seamlessly falling back to authoritative PostgreSQL full-text + Czech citation retrieval
 * whenever Typesense is unavailable, degraded, out of sync, or fails at runtime.
 */
export class HybridLegalCorpusSearchService {
  private readonly collectionName: string;

  constructor(
    private readonly repository: PostgresLegalCorpusRepository,
    private readonly typesense: TypesenseLegalCorpusClient | null,
    options?: { readonly collectionName?: string },
  ) {
    this.collectionName =
      options?.collectionName ?? CYRIS_LEGAL_CORPUS_TYPESENSE_COLLECTION;
  }

  async search(input: {
    readonly question: string;
    readonly decisionDate: string;
    readonly collection?: LegalCollectionKind;
    readonly maxResults?: number;
    readonly maxContextChars?: number;
    readonly includeRepealed?: boolean;
  }): Promise<HybridLegalSearchResult> {
    const startedAt = Date.now();
    const decisionDate = LegalDateSchema.parse(input.decisionDate);
    const collection = assertSafeFilterCollection(input.collection ?? 'CZ_STATUTE');
    const maxResults = Math.max(1, Math.min(10, input.maxResults ?? 5));
    const maxContextChars = Math.max(
      500,
      Math.min(30_000, input.maxContextChars ?? 30_000),
    );

    // Lightweight read-only readiness lookup (ZERO DB writes or full-table scans on search hot path!)
    const readiness = await this.repository.getSearchReadiness(collection);
    const activeId = readiness.activeSnapshotId;

    if (!activeId) {
      return {
        snapshotId: null,
        snapshotActivatedAt: null,
        decisionDate,
        collection,
        provisions: [],
        totalCandidates: 0,
        failClosedReason: `No active global ${collection} corpus snapshot available`,
        engine: 'POSTGRES_FALLBACK',
        degradedReason: 'No active snapshot',
        latencyMs: Date.now() - startedAt,
      };
    }

    if(readiness.scopeDate&&readiness.scopeDate!==decisionDate){
      const bounded=await this.repository.queryEffectiveProvisions({...input,decisionDate,collection,maxResults,maxContextChars});
      return {...bounded,engine:'POSTGRES_FALLBACK',degradedReason:null,latencyMs:Date.now()-startedAt};
    }

    const canUseTypesense = Boolean(
      this.typesense &&
        readiness.searchIndexStatus === 'READY' &&
        readiness.inSyncWithActive &&
        SAFE_SNAPSHOT_ID_RE.test(activeId),
    );

    if (canUseTypesense && this.typesense) {
      try {
        const docsHandle = this.typesense
          .collections(this.collectionName)
          .documents?.();
        if (docsHandle) {
          const dateInt = isoDateToInt(decisionDate);
          const filters = [
            `snapshot_id:=\`${activeId}\``,
            `collection:=\`${collection}\``,
            `effective_from_int:<=${dateInt}`,
            `effective_to_int:>${dateInt}`,
          ];
          if (!input.includeRepealed) {
            // Preserve laws that were effective on historical decisionDate and repealed later!
            filters.push(`(repealed:=false || repeal_date_int:>${dateInt})`);
          }

          // Strip Czech filler/stopwords & include resolved alias act numbers so Typesense matches natural-language questions accurately
          const citations = parseCzechLegalCitations(input.question);
          const exact=citations.some(c=>c.act&&c.provisionNumber)?await this.repository.queryEffectiveProvisions({...input,decisionDate,collection,maxResults,maxContextChars,exactOnly:true}):null;
          // Never combine results from different active snapshots.
          if(exact&&exact.snapshotId!==activeId){
            const current=await this.repository.queryEffectiveProvisions({...input,decisionDate,collection,maxResults,maxContextChars});
            return {...current,engine:'POSTGRES_FALLBACK',degradedReason:'Active snapshot changed during retrieval',latencyMs:Date.now()-startedAt};
          }
          const citationTokens = citations.flatMap((c) => [
            ...(c.act ? [c.act] : []),
            ...(c.provisionNumber ? [c.provisionNumber] : []),
          ]);
          const lexicalTokens = tokenizeCzechLegalText(input.question).slice(0, 12);
          const cleanQuery = [...new Set([...citationTokens, ...lexicalTokens])].join(' ').trim() || input.question;

          const tsResult = await docsHandle.search({
            q: cleanQuery,
            query_by: 'act,provision,heading,text,act_title',
            query_by_weights: '6,6,4,2,2',
            filter_by: filters.join(' && '),
            drop_tokens_threshold: 5,
            per_page: Math.min(20, maxResults * 3),
            include_fields: 'provision_id',
          });

          // Untrusted index results: bound, validate and deduplicate IDs before the SQL read.
          const hitIds = [...new Set((tsResult.hits ?? []).slice(0,20)
            .map((h) => h.document?.['provision_id'])
            .filter((id): id is string => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)))];

          if (hitIds.length > 0) {
            // Re-read authoritative text + SHA-256 directly from PostgreSQL by PK in Typesense rank order
            const authoritative =
              await this.repository.fetchAuthoritativeProvisionsByIds({
                snapshotId: activeId,
                ids: hitIds,
                decisionDate,
                collection,
                includeRepealed: input.includeRepealed,
              });
            const selected: NormalizedLegalProvision[] = [];
            const seen=new Set<string>();
            let chars = 0;
            let usedIndex=false;
            const exactIds=new Set(exact?.provisions.map(p=>p.id)??[]);
            const indexIds=new Set(authoritative.map(p=>p.id));
            for (const prov of [...(exact?.provisions??[]),...authoritative]) {
              if(seen.has(prov.id))continue;
              if (selected.length >= maxResults) break;
              if (chars + prov.text.length > maxContextChars) continue;
              selected.push(prov);
              seen.add(prov.id);
              if(indexIds.has(prov.id))usedIndex=true;
              chars += prov.text.length;
            }
            if (selected.length > 0) {
              return {
                ...(readiness.scopeDate?{scopeDate:readiness.scopeDate}:{}),
                snapshotId: activeId,
                snapshotActivatedAt: readiness.activeSnapshotActivatedAt,
                decisionDate,
                collection,
                provisions: selected,
                totalCandidates: new Set([...hitIds,...exactIds]).size,
                failClosedReason: null,
                engine: usedIndex?'TYPESENSE':'POSTGRES_FALLBACK',
                degradedReason: null,
                latencyMs: Date.now() - startedAt,
              };
            }
          }
        }
      } catch {
        // Client errors can contain the query URL, case terms or credentials. Never persist them.
        try {
          await this.repository.markSearchQueryDegraded(collection,activeId);
        } catch { /* diagnostic write must not block authoritative fallback */ }
        const fallback = await this.repository.queryEffectiveProvisions({
          ...input,
          decisionDate,
          collection,
          maxResults,
          maxContextChars,
        });
        return {
          ...fallback,
          engine: 'POSTGRES_FALLBACK',
          degradedReason: 'Typesense unavailable; served from authoritative PostgreSQL fallback',
          latencyMs: Date.now() - startedAt,
        };
      }
    }

    const fallback = await this.repository.queryEffectiveProvisions({
      ...input,
      decisionDate,
      collection,
      maxResults,
      maxContextChars,
    });

    const degradedReason = !this.typesense
      ? 'Typesense client not configured; served from PostgreSQL fallback'
      : readiness.searchIndexStatus !== 'READY' || !readiness.inSyncWithActive
        ? `Typesense index status=${readiness.searchIndexStatus} (out of sync with active snapshot ${activeId}); served from PostgreSQL fallback`
        : null;

    return {
      ...fallback,
      engine: 'POSTGRES_FALLBACK',
      degradedReason,
      latencyMs: Date.now() - startedAt,
    };
  }
}
