import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { and, asc, desc, eq, gt, inArray, isNull, lte, notInArray, or, sql } from 'drizzle-orm';
import type { CyrisDatabase } from '../client.js';
import {
  legalCorpusProvisions,
  legalCorpusSnapshots,
  legalCorpusEditionStagingPlans,
  legalCorpusStagedEditions,
  legalCorpusStagedBatches,
  legalCorpusSyncJobs,
  legalCorpusSyncState,
} from '../schema/legal-corpus.js';
import {
  ActNumberSchema,
  CYRIS_CORE_STATUTES,
  LegalDateSchema,
  NormalizedLegalProvisionSchema,
  type LegalCollectionKind,
  type LegalSourceChannel,
  type NormalizedLegalProvision,
  type RawFetchedCorpusBatch,
  type SourceAvailabilityStatus,
} from './types.js';
import {MAX_OFFICIAL_EDITION_HEADERS,planOfficialEditionRefresh,type OfficialEditionHeader,type OfficialEditionWindow} from './edition-refresh.js';
import {MAX_STAGED_EDITIONS_PER_PLAN,MAX_STAGED_PLAN_BYTES,validateStagedEditionBody,type EditionStagingCheckpoint} from './edition-staging.js';
import {MAX_DATED_PROMOTION_PROVISIONS,verifyDatedCoreEditions,type DatedCorpusEdition} from './edition-promotion.js';
import {canonicalProvisionRecord,validateCorpusProvisions} from './staging-store.js';
import {
  isEffectiveOnDecisionDate,
  parseCzechLegalCitations,
  tokenizeCzechLegalText,
} from './czech-legal-rag.js';

export class LegalCorpusPromotionFenceError extends Error {
  constructor(readonly reason:'PAUSED'|'LEASE_LOST'){
    super(reason==='PAUSED'?'Corpus synchronization paused before activation':'Corpus synchronization lease lost before activation');
    this.name='LegalCorpusPromotionFenceError';
  }
}
export type SyncJobMode = 'CORE_BOOTSTRAP' | 'FULL_CORPUS' | 'INCREMENTAL' | 'DATED_BOOTSTRAP';
type CorpusTransaction = Parameters<Parameters<CyrisDatabase['transaction']>[0]>[0];
type CorpusSyncJob = typeof legalCorpusSyncJobs.$inferSelect;
const DATED_BOOTSTRAP_RUNNABLE = ['PENDING', 'RUNNING', 'PAUSED'];
export type SyncJobStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'PAUSED'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED';
export type SearchIndexStatus =
  | 'READY'
  | 'DEGRADED'
  | 'UNAVAILABLE'
  | 'REINDEXING';

export interface SyncLeaseResult {
  readonly acquired: boolean;
  readonly reason: 'ACQUIRED' | 'PAUSED' | 'HELD_BY_OTHER';
  readonly holder: string | null;
  readonly expiresAt: Date | null;
}

export interface PersistentPromotionResult {
  readonly status: 'PROMOTED' | 'UNCHANGED' | 'REJECTED';
  readonly snapshotId: string;
  readonly previousSnapshotId: string | null;
  readonly provisionCount: number;
  readonly actCount: number;
  readonly versionCount: number;
  readonly normalizedSha256: string;
  readonly validationErrors: readonly string[];
}

export interface PersistentRollbackResult {
  readonly rolledBackFrom: string;
  readonly activeSnapshotId: string;
  readonly provisionCount: number;
}

export interface CorpusAdminDiagnostics {
  readonly collection: LegalCollectionKind;
  readonly syncStatus: 'IDLE' | 'RUNNING' | 'PAUSED' | 'FAILED' | 'STALE';
  readonly paused: boolean;
  readonly pauseReason: string | null;
  readonly lease: {
    readonly owner: string | null;
    readonly active: boolean;
    readonly acquiredAt: string | null;
    readonly expiresAt: string | null;
  };
  readonly lastSuccessAt: string | null;
  readonly lastFullRefreshAt: string | null;
  readonly lastAttemptAt: string | null;
  readonly lastError: string | null;
  readonly activeSnapshot: {
    readonly id: string;
    readonly sourceChannel: string;
    readonly rawSha256: string;
    readonly normalizedSha256: string;
    readonly activatedAt: string | null;
    readonly ageHours: number;
    readonly stale: boolean;
    readonly scopeDate: string | null;
  } | null;
  readonly counts: {
    readonly acts: number;
    readonly provisions: number;
    readonly versions: number;
    readonly repealedProvisions: number;
  };
  readonly importProgress: {
    readonly jobId: string;
    readonly mode: SyncJobMode;
    readonly status: SyncJobStatus;
    readonly totalActs: number;
    readonly completedActCount: number;
    readonly percentComplete: number;
    readonly stagedProvisionsCount: number;
    readonly failedActs: Record<string, string>;
    readonly startedAt: string;
    readonly updatedAt: string;
    readonly lastError: string | null;
  } | null;
  readonly coverage: {
    readonly coveredCoreStatutes: readonly string[];
    readonly missingCoreStatutes: readonly string[];
    readonly coreCoveragePercent: number;
    readonly totalCatalogActsKnown: number | null;
    readonly fullCorpusCoveragePercent: number | null;
  };
  readonly sourceStatuses: readonly SourceAvailabilityStatus[];
  readonly searchIndex: {
    readonly status: SearchIndexStatus;
    readonly syncedSnapshotId: string | null;
    readonly inSyncWithActive: boolean;
    readonly lastSyncAt: string | null;
    readonly lastError: string | null;
  };
  readonly storageBytes: {
    readonly snapshotsTable: number;
    readonly provisionsTable: number;
    readonly stagingTable: number;
    readonly totalBytes: number;
  };
}

export interface PersistentQueryResult {
  readonly snapshotId: string | null;
  readonly snapshotActivatedAt: string | null;
  readonly decisionDate: string;
  readonly scopeDate?: string;
  readonly collection: LegalCollectionKind;
  readonly provisions: readonly NormalizedLegalProvision[];
  readonly totalCandidates: number;
  readonly failClosedReason: string | null;
}

function mapProvisionRow(
  row: typeof legalCorpusProvisions.$inferSelect,
): NormalizedLegalProvision {
  return {
    id: row.id,
    collection: row.collection as LegalCollectionKind,
    act: row.act,
    actTitle: row.actTitle,
    provision: row.provision,
    heading: row.heading,
    text: row.text,
    effectiveFrom: row.effectiveFrom,
    effectiveTo: row.effectiveTo,
    sourceInclusiveEffectiveTo: row.sourceInclusiveEffectiveTo,
    sourceUrl: row.sourceUrl,
    eliUri: row.eliUri,
    versionUri: row.versionUri,
    versionType: row.versionType as 'KONSOL' | 'VYHLZNE' | 'OTHER',
    repealed: row.repealed,
    repealDate: row.repealDate,
    amendmentRefs: row.amendmentRefsJson ?? [],
    crossReferenceIds: row.crossReferenceIdsJson ?? [],
    hierarchyPath: row.hierarchyPath,
    sortOrderHex: row.sortOrderHex,
    sha256: row.sha256,
    sourceChannel: row.sourceChannel as LegalSourceChannel,
    capturedAt: row.capturedAt.toISOString(),
    informativeNotice: row.informativeNotice,
    confirmedSource: true,
  };
}

/**
 * Persistent PostgreSQL repository for the central shared versioned Czech legal corpus.
 *
 * Architectural guarantees:
 * - Central global corpus is completely isolated from event-private `legal_library` rows.
 * - Distributed compare-and-swap sync lease prevents duplicate concurrent imports across workers.
 * - Staged batches and job checkpoints persist across worker restarts and mid-import crashes.
 * - Validation runs fail-closed BEFORE atomic `ACTIVE` snapshot promotion; failed updates
 *   NEVER disturb the previously active verified snapshot.
 * - Supports atomic rollback to the verified parent snapshot.
 */
export class PostgresLegalCorpusRepository {
  constructor(private readonly db: CyrisDatabase) {}

  /** Check ownership and pause under the same row lock as snapshot activation.
   * clock_timestamp is deliberately used after acquiring the lock: now() is fixed
   * at transaction start and may hide a lease that expired while waiting. */
  private async lockPromotionFence(tx:Parameters<Parameters<CyrisDatabase['transaction']>[0]>[0],collection:LegalCollectionKind,owner?:string,allowPaused=false){
    const [state]=await tx.select({collection:legalCorpusSyncState.collection,paused:legalCorpusSyncState.paused,owner:legalCorpusSyncState.leaseOwner})
      .from(legalCorpusSyncState).where(eq(legalCorpusSyncState.collection,collection)).for('update');
    if(owner===undefined)return; // Direct offline fixture/import API; worker always supplies its lease.
    if(!state||state.owner!==owner)throw new LegalCorpusPromotionFenceError('LEASE_LOST');
    if(state.paused&&!allowPaused)throw new LegalCorpusPromotionFenceError('PAUSED');
    const [live]=await tx.select({valid:sql<boolean>`coalesce(${legalCorpusSyncState.leaseExpiresAt}>clock_timestamp(),false)`})
      .from(legalCorpusSyncState).where(eq(legalCorpusSyncState.collection,collection));
    if(!live?.valid)throw new LegalCorpusPromotionFenceError('LEASE_LOST');
  }

  /** Caller already holds the collection row lock. Lease ownership alone is not job ownership. */
  private async assertActiveSyncJob(tx:Parameters<Parameters<CyrisDatabase['transaction']>[0]>[0],collection:LegalCollectionKind,jobId:string){
    const [state]=await tx.select({activeJobId:legalCorpusSyncState.activeJobId})
      .from(legalCorpusSyncState).where(eq(legalCorpusSyncState.collection,collection));
    if(state?.activeJobId!==jobId)throw Error('Legal import job is no longer active');
  }

  async ensureSyncState(collection: LegalCollectionKind): Promise<void> {
    await this.db
      .insert(legalCorpusSyncState)
      .values({ collection })
      .onConflictDoNothing({ target: legalCorpusSyncState.collection });
  }

  /** Queue or retry the exact date under the same collection lock used by promotion. */
  async queueDatedBootstrap(tx: CorpusTransaction, inputDate: string) {
    const scopeDate = LegalDateSchema.parse(inputDate);
    const collection = 'CZ_STATUTE';
    await tx.insert(legalCorpusSyncState).values({ collection }).onConflictDoNothing();
    const [state] = await tx.select({
      leaseActive: sql<boolean>`coalesce(${legalCorpusSyncState.leaseExpiresAt}>clock_timestamp(),false)`,
    }).from(legalCorpusSyncState).where(eq(legalCorpusSyncState.collection, collection)).for('update');
    const [active] = await tx.select({id:legalCorpusSnapshots.id}).from(legalCorpusSnapshots)
      .where(and(eq(legalCorpusSnapshots.collection, collection), eq(legalCorpusSnapshots.status, 'ACTIVE'))).limit(1);
    if (active) return { status: 'ACTIVE_SNAPSHOT' } as const;

    const [existing] = await tx.select().from(legalCorpusSyncJobs).where(and(
      eq(legalCorpusSyncJobs.collection, collection), eq(legalCorpusSyncJobs.mode, 'DATED_BOOTSTRAP'),
      inArray(legalCorpusSyncJobs.status, [...DATED_BOOTSTRAP_RUNNABLE, 'FAILED']),
    )).limit(1);
    if (existing && existing.scopeDate === scopeDate && existing.status !== 'FAILED') {
      return { status: 'ALREADY_QUEUED', reference: existing.id, scopeDate } as const;
    }
    if (state?.leaseActive) return { status: 'ACTIVE_LEASE' } as const;
    if (existing && existing.status !== 'FAILED') return { status: 'DIFFERENT_DATE_QUEUED' } as const;
    if (existing?.scopeDate === scopeDate && !existing.targetSnapshotId) {
      await tx.update(legalCorpusSyncJobs).set({ status:'PENDING', lastError:null, completedAt:null, updatedAt:sql`clock_timestamp()` })
        .where(eq(legalCorpusSyncJobs.id, existing.id));
      return { status: 'QUEUED', reference: existing.id, scopeDate } as const;
    }
    if (existing) {
      // Retain the previous staged evidence under its original date and job ID.
      await tx.update(legalCorpusSyncJobs).set({ status:'CANCELLED', updatedAt:sql`clock_timestamp()` })
        .where(eq(legalCorpusSyncJobs.id, existing.id));
    }
    const reference = randomUUID();
    await tx.insert(legalCorpusSyncJobs).values({
      id:reference, collection, channel:'ESBIRKA_SPARQL', mode:'DATED_BOOTSTRAP', status:'PENDING', scopeDate,
      requestedActsJson:[...CYRIS_CORE_STATUTES].sort(), totalActs:CYRIS_CORE_STATUTES.length,
    });
    return { status: 'QUEUED', reference, scopeDate } as const;
  }

  private async findDatedBootstrap(client: Pick<CyrisDatabase,'select'>): Promise<CorpusSyncJob | undefined> {
    const [job] = await client.select().from(legalCorpusSyncJobs).where(and(
      eq(legalCorpusSyncJobs.collection,'CZ_STATUTE'), eq(legalCorpusSyncJobs.mode,'DATED_BOOTSTRAP'),
      inArray(legalCorpusSyncJobs.status,DATED_BOOTSTRAP_RUNNABLE),
    )).limit(1);
    return job;
  }

  async hasQueuedDatedBootstrap(): Promise<boolean> {
    const [queued]=await this.db.select({id:legalCorpusSyncJobs.id}).from(legalCorpusSyncJobs)
      .innerJoin(legalCorpusSyncState,eq(legalCorpusSyncState.collection,legalCorpusSyncJobs.collection)).where(and(
        eq(legalCorpusSyncJobs.collection,'CZ_STATUTE'),eq(legalCorpusSyncJobs.mode,'DATED_BOOTSTRAP'),
        inArray(legalCorpusSyncJobs.status,DATED_BOOTSTRAP_RUNNABLE),eq(legalCorpusSyncState.paused,false),
        or(isNull(legalCorpusSyncState.leaseExpiresAt),lte(legalCorpusSyncState.leaseExpiresAt,sql`clock_timestamp()`)),
      )).limit(1);
    return Boolean(queued);
  }

  async claimDatedBootstrap(leaseOwner: string): Promise<{job:CorpusSyncJob;resumed:boolean}|null> {
    const collection = 'CZ_STATUTE';
    return this.db.transaction(async tx => {
      await this.lockPromotionFence(tx,collection,leaseOwner);
      const job = await this.findDatedBootstrap(tx);
      if (!job) return null;
      const [active] = await tx.select({id:legalCorpusSnapshots.id}).from(legalCorpusSnapshots)
        .where(and(eq(legalCorpusSnapshots.collection, collection), eq(legalCorpusSnapshots.status, 'ACTIVE'))).limit(1);
      if (active) {
        await tx.update(legalCorpusSyncJobs).set({status:'CANCELLED',lastError:'An active snapshot already exists',completedAt:sql`clock_timestamp()`,updatedAt:sql`clock_timestamp()`})
          .where(eq(legalCorpusSyncJobs.id,job.id));
        return null;
      }
      await tx.update(legalCorpusSyncJobs).set({status:'RUNNING',updatedAt:sql`clock_timestamp()`}).where(eq(legalCorpusSyncJobs.id,job.id));
      await tx.update(legalCorpusSyncState).set({activeJobId:job.id,updatedAt:sql`clock_timestamp()`}).where(eq(legalCorpusSyncState.collection,collection));
      await this.lockPromotionFence(tx,collection,leaseOwner);
      return {job,resumed:job.completedActCount>0||job.status!=='PENDING'};
    });
  }

  async failDatedBootstrap(jobId: string, leaseOwner: string, lastError: string): Promise<void> {
    await this.db.transaction(async tx => {
      await this.lockPromotionFence(tx,'CZ_STATUTE',leaseOwner);
      await this.assertActiveSyncJob(tx,'CZ_STATUTE',jobId);
      await tx.update(legalCorpusSyncJobs).set({status:'FAILED',lastError,cursorJson:{},completedAt:sql`clock_timestamp()`,updatedAt:sql`clock_timestamp()`})
        .where(and(eq(legalCorpusSyncJobs.id,jobId),eq(legalCorpusSyncJobs.mode,'DATED_BOOTSTRAP'),eq(legalCorpusSyncJobs.status,'RUNNING')));
      await this.lockPromotionFence(tx,'CZ_STATUTE',leaseOwner);
    });
  }

  /**
   * Atomically acquires the distributed cluster-wide sync lease for `collection`
   * using PostgreSQL server `now()` (immune to clock skew across replicas) and
   * preventing concurrent re-entry by the same or different worker owners.
   */
  async acquireSyncLease(
    collection: LegalCollectionKind,
    leaseOwner: string,
    leaseMs = 120_000,
  ): Promise<SyncLeaseResult> {
    await this.ensureSyncState(collection);
    const boundedLeaseMs = Math.max(5_000, Math.floor(leaseMs));

    const claimed = await this.db
      .update(legalCorpusSyncState)
      .set({
        leaseOwner,
        leaseAcquiredAt: sql`now()`,
        leaseExpiresAt: sql`now() + (${boundedLeaseMs}::int * interval '1 millisecond')`,
        lastAttemptAt: sql`now()`,
        updatedAt: sql`now()`,
      })
      .where(
        and(
          eq(legalCorpusSyncState.collection, collection),
          eq(legalCorpusSyncState.paused, false),
          or(
            isNull(legalCorpusSyncState.leaseOwner),
            lte(legalCorpusSyncState.leaseExpiresAt, sql`now()`),
          ),
        ),
      )
      .returning();

    if (claimed.length > 0) {
      return {
        acquired: true,
        reason: 'ACQUIRED',
        holder: leaseOwner,
        expiresAt: claimed[0]!.leaseExpiresAt ?? null,
      };
    }

    const [current] = await this.db
      .select()
      .from(legalCorpusSyncState)
      .where(eq(legalCorpusSyncState.collection, collection))
      .limit(1);

    if (current?.paused) {
      return {
        acquired: false,
        reason: 'PAUSED',
        holder: current.leaseOwner ?? null,
        expiresAt: current.leaseExpiresAt ?? null,
      };
    }

    return {
      acquired: false,
      reason: 'HELD_BY_OTHER',
      holder: current?.leaseOwner ?? null,
      expiresAt: current?.leaseExpiresAt ?? null,
    };
  }

  async renewSyncLease(
    collection: LegalCollectionKind,
    leaseOwner: string,
    leaseMs = 120_000,
  ): Promise<boolean> {
    const boundedLeaseMs = Math.max(5_000, Math.floor(leaseMs));
    const updated = await this.db
      .update(legalCorpusSyncState)
      .set({
        leaseExpiresAt: sql`now() + (${boundedLeaseMs}::int * interval '1 millisecond')`,
        updatedAt: sql`now()`,
      })
      .where(
        and(
          eq(legalCorpusSyncState.collection, collection),
          eq(legalCorpusSyncState.leaseOwner, leaseOwner),
          gt(legalCorpusSyncState.leaseExpiresAt, sql`now()`),
        ),
      )
      .returning({ collection: legalCorpusSyncState.collection });
    return updated.length > 0;
  }

  async releaseSyncLease(
    collection: LegalCollectionKind,
    leaseOwner: string,
    outcome?: {
      readonly lastError?: string | null;
      readonly activeJobId?: string | null;
      readonly sourceStatuses?: readonly SourceAvailabilityStatus[];
      readonly metrics?: Record<string, unknown>;
    },
  ): Promise<void> {
    const now = new Date();
    await this.db
      .update(legalCorpusSyncState)
      .set({
        leaseOwner: null,
        leaseExpiresAt: null,
        ...(outcome?.lastError !== undefined ? { lastError: outcome.lastError } : {}),
        ...(outcome?.activeJobId !== undefined ? { activeJobId: outcome.activeJobId } : {}),
        ...(outcome?.sourceStatuses !== undefined
          ? { sourceStatusesJson: [...outcome.sourceStatuses] }
          : {}),
        ...(outcome?.metrics !== undefined ? { metricsJson: sql`${legalCorpusSyncState.metricsJson} || ${JSON.stringify(outcome.metrics)}::jsonb` } : {}),
        updatedAt: now,
      })
      .where(
        and(
          eq(legalCorpusSyncState.collection, collection),
          eq(legalCorpusSyncState.leaseOwner, leaseOwner),
        ),
      );
  }

  async pauseSync(
    collection: LegalCollectionKind,
    reason: string,
  ): Promise<void> {
    await this.ensureSyncState(collection);
    await this.db
      .update(legalCorpusSyncState)
      .set({
        paused: true,
        pauseReason: reason.slice(0, 500),
        updatedAt: new Date(),
      })
      .where(eq(legalCorpusSyncState.collection, collection));
  }

  async resumeSync(collection: LegalCollectionKind): Promise<void> {
    await this.ensureSyncState(collection);
    await this.db
      .update(legalCorpusSyncState)
      .set({
        paused: false,
        pauseReason: null,
        updatedAt: new Date(),
      })
      .where(eq(legalCorpusSyncState.collection, collection));
  }

  async isSyncPaused(collection: LegalCollectionKind): Promise<boolean> {
    const [row] = await this.db
      .select({ paused: legalCorpusSyncState.paused })
      .from(legalCorpusSyncState)
      .where(eq(legalCorpusSyncState.collection, collection))
      .limit(1);
    return row?.paused ?? false;
  }

  async recordSourceStatuses(
    collection: LegalCollectionKind,
    statuses: readonly SourceAvailabilityStatus[],
    lastError?: string | null,
  ): Promise<void> {
    await this.ensureSyncState(collection);
    await this.db
      .update(legalCorpusSyncState)
      .set({
        sourceStatusesJson: [...statuses],
        ...(lastError !== undefined ? { lastError } : {}),
        updatedAt: new Date(),
      })
      .where(eq(legalCorpusSyncState.collection, collection));
  }

  async updateSearchIndexState(
    collection: LegalCollectionKind,
    update: {
      readonly status: SearchIndexStatus;
      readonly syncedSnapshotId?: string | null;
      readonly lastError?: string | null;
    },
  ): Promise<void> {
    await this.ensureSyncState(collection);
    const now = new Date();
    await this.db
      .update(legalCorpusSyncState)
      .set({
        searchIndexStatus: update.status,
        ...(update.syncedSnapshotId !== undefined
          ? { searchIndexSyncedSnapshotId: update.syncedSnapshotId }
          : {}),
        ...(update.status === 'READY' ? { searchIndexLastSyncAt: now } : {}),
        ...(update.lastError !== undefined
          ? { searchIndexLastError: update.lastError }
          : {}),
        updatedAt: now,
      })
      .where(eq(legalCorpusSyncState.collection, collection));
  }

  /** Fence index publication against the active generation, current run and worker lease. */
  async indexSnapshotStep(input:{
    collection:LegalCollectionKind;snapshotId:string;activatedAt:Date|null;runId:string;
    phase:'BEGIN'|'CHECK'|'READY'|'UNAVAILABLE';leaseOwner?:string;leaseMs?:number;
  }):Promise<boolean>{
    await this.ensureSyncState(input.collection);
    try{
      return await this.db.transaction(async tx=>{
        await this.lockPromotionFence(tx,input.collection,input.leaseOwner);
        const [active]=await tx.select({id:legalCorpusSnapshots.id,activatedAt:legalCorpusSnapshots.activatedAt})
          .from(legalCorpusSnapshots).where(and(eq(legalCorpusSnapshots.collection,input.collection),eq(legalCorpusSnapshots.status,'ACTIVE'))).limit(1);
        if(!active||active.id!==input.snapshotId||active.activatedAt?.getTime()!==input.activatedAt?.getTime())return false;
        const [state]=await tx.select({run:sql<string|null>`${legalCorpusSyncState.metricsJson}->>'indexRun'`})
          .from(legalCorpusSyncState).where(eq(legalCorpusSyncState.collection,input.collection));
        if(input.phase!=='BEGIN'&&state?.run!==input.runId)return false;
        if(input.leaseOwner){
          const ms=Math.max(5000,Math.floor(input.leaseMs??120000));
          await tx.update(legalCorpusSyncState).set({leaseExpiresAt:sql`clock_timestamp()+(${ms}::int*interval '1 millisecond')`})
            .where(eq(legalCorpusSyncState.collection,input.collection));
        }
        if(input.phase==='CHECK')return true;
        await tx.update(legalCorpusSyncState).set({
          searchIndexStatus:input.phase==='BEGIN'?'REINDEXING':input.phase,
          ...(input.phase==='READY'?{searchIndexSyncedSnapshotId:input.snapshotId,searchIndexLastSyncAt:sql`clock_timestamp()`}:{}),
          searchIndexLastError:input.phase==='UNAVAILABLE'?'Legal index synchronization unavailable; PostgreSQL fallback active':null,
          metricsJson:input.phase==='BEGIN'
            ?sql`${legalCorpusSyncState.metricsJson} || ${JSON.stringify({indexRun:input.runId})}::jsonb`
            :sql`${legalCorpusSyncState.metricsJson}-'indexRun'`,
          updatedAt:sql`clock_timestamp()`,
        }).where(eq(legalCorpusSyncState.collection,input.collection));
        return true;
      });
    }catch(error){
      if(error instanceof LegalCorpusPromotionFenceError)return false;
      throw error;
    }
  }

  /**
   * Reclaim duplicate staging payloads only after successful activation and a
   * seven-day grace period. Retain the job, source hash, counts, warnings and
   * every immutable snapshot/provision for provenance and rollback.
   * No failed, paused, cancelled or active job is eligible.
   */
  async reclaimCompletedStagingPayloads(collection:LegalCollectionKind,leaseOwner:string):Promise<number>{
    return this.db.transaction(async tx=>{
      await this.lockPromotionFence(tx,collection,leaseOwner);
      await tx.execute(sql`set local statement_timeout = '10s'`);
      const result=await tx.execute<{reclaimed:number}>(sql`
        with eligible as (
          select b.id
          from legal_corpus_staged_batches b
          join legal_corpus_sync_jobs j on j.id=b.job_id
          join legal_corpus_snapshots s on s.id=j.target_snapshot_id and s.collection=j.collection
          join legal_corpus_sync_state st on st.collection=j.collection
          where j.collection=${collection} and j.status='COMPLETED'
            and j.completed_at < clock_timestamp()-interval '7 days'
            and j.id is distinct from st.active_job_id
            and j.completed_act_count=j.total_acts and j.total_acts>0
            and s.status in ('ACTIVE','VALIDATED','ROLLED_BACK') and s.provision_count>0
            and b.provisions_json <> '[]'::jsonb
            and jsonb_array_length(b.provisions_json)=b.provision_count
            -- Preserve payloads that differ even in metadata (e.g. unchanged digest replay).
            and not exists (
              select 1 from jsonb_array_elements(b.provisions_json) as staged(item)
              where not exists (
                select 1 from legal_corpus_provisions p
                where p.snapshot_id=s.id and p.id=(staged.item->>'id')::uuid
                  and staged.item=jsonb_build_object(
                    'id',p.id,'collection',p.collection,'act',p.act,'actTitle',p.act_title,
                    'provision',p.provision,'heading',p.heading,'text',p.text,
                    'effectiveFrom',p.effective_from,'effectiveTo',p.effective_to,
                    'sourceInclusiveEffectiveTo',p.source_inclusive_effective_to,
                    'sourceUrl',p.source_url,'eliUri',p.eli_uri,'versionUri',p.version_uri,
                    'versionType',p.version_type,'repealed',p.repealed,'repealDate',p.repeal_date,
                    'amendmentRefs',p.amendment_refs_json,'crossReferenceIds',p.cross_reference_ids_json,
                    'hierarchyPath',p.hierarchy_path,'sortOrderHex',p.sort_order_hex,'sha256',p.sha256,
                    'sourceChannel',p.source_channel,'capturedAt',to_char(p.captured_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                    'informativeNotice',p.informative_notice,'confirmedSource',true
                  )
              )
            )
          order by j.completed_at,b.id
          limit 25 for update of b skip locked
        ), reclaimed as (
          update legal_corpus_staged_batches b set provisions_json='[]'::jsonb
          from eligible e where b.id=e.id returning b.id
        ) select count(*)::int as reclaimed from reclaimed
      `);
      await this.lockPromotionFence(tx,collection,leaseOwner);
      return result[0]?.reclaimed??0;
    });
  }

  /**
   * Starts a new resumable sync job or resumes an unfinished job with matching
   * `(collection, channel, mode, requestedActs)` after a worker restart/crash.
   */
  async startOrResumeSyncJob(input: {
    readonly collection: LegalCollectionKind;
    readonly channel: LegalSourceChannel;
    readonly mode: Exclude<SyncJobMode,'DATED_BOOTSTRAP'>;
    readonly requestedActs: readonly string[];
    readonly forceNew?: boolean;
    readonly leaseOwner?:string;
  }): Promise<{
    readonly job: typeof legalCorpusSyncJobs.$inferSelect;
    readonly resumed: boolean;
  }> {
    const sortedActs = [...new Set(input.requestedActs)].sort();
    await this.ensureSyncState(input.collection);
    return this.db.transaction(async tx=>{
      await this.lockPromotionFence(tx,input.collection,input.leaseOwner);

    if (!input.forceNew) {
      const candidates = await tx
        .select()
        .from(legalCorpusSyncJobs)
        .where(
          and(
            eq(legalCorpusSyncJobs.collection, input.collection),
            eq(legalCorpusSyncJobs.channel, input.channel),
            eq(legalCorpusSyncJobs.mode, input.mode),
            or(
              eq(legalCorpusSyncJobs.status, 'RUNNING'),
              eq(legalCorpusSyncJobs.status, 'FAILED'),
              eq(legalCorpusSyncJobs.status, 'PAUSED'),
            ),
          ),
        )
        .orderBy(desc(legalCorpusSyncJobs.updatedAt))
        .limit(5);

      const match = candidates.find(
        (c) =>
          JSON.stringify([...(c.requestedActsJson ?? [])].sort()) ===
          JSON.stringify(sortedActs),
      );
      if (match) {
        const [resumedRow] = await tx
          .update(legalCorpusSyncJobs)
          .set({ status: 'RUNNING', updatedAt: new Date() })
          .where(eq(legalCorpusSyncJobs.id, match.id))
          .returning();
        await tx
          .update(legalCorpusSyncState)
          .set({ activeJobId: match.id, updatedAt: new Date() })
          .where(eq(legalCorpusSyncState.collection, input.collection));
        await this.lockPromotionFence(tx,input.collection,input.leaseOwner);
        return { job: resumedRow ?? match, resumed: true };
      }
    }

    const jobId = randomUUID();
    const now = new Date();
    const [created] = await tx
      .insert(legalCorpusSyncJobs)
      .values({
        id: jobId,
        collection: input.collection,
        channel: input.channel,
        mode: input.mode,
        status: 'RUNNING',
        requestedActsJson: sortedActs,
        completedActsJson: [],
        failedActsJson: {},
        cursorJson: {},
        totalActs: sortedActs.length,
        completedActCount: 0,
        stagedProvisionsCount: 0,
        startedAt: now,
        updatedAt: now,
      })
      .returning();

    await tx
      .update(legalCorpusSyncState)
      .set({ activeJobId: jobId, updatedAt: now })
      .where(eq(legalCorpusSyncState.collection, input.collection));

    await this.lockPromotionFence(tx,input.collection,input.leaseOwner);
    return { job: created!, resumed: false };
    });
  }

  /**
   * Persists a bounded staged batch for one act inside PostgreSQL and advances
   * the sync job's resumable checkpoint atomically.
   */
  async saveStagedActBatch(input: {
    readonly jobId: string;
    readonly fence?:{collection:LegalCollectionKind;leaseOwner:string};
    readonly act: string;
    readonly batchIndex: number;
    readonly rawSha256: string;
    readonly rawByteLength: number;
    readonly provisions: readonly NormalizedLegalProvision[];
    readonly warnings?: readonly string[];
    readonly markActCompleted?: boolean;
    readonly cursor?: Record<string, unknown>;
  }): Promise<void> {
    await this.db.transaction(async (tx) => {
      if(input.fence){
        await this.lockPromotionFence(tx,input.fence.collection,input.fence.leaseOwner);
        await this.assertActiveSyncJob(tx,input.fence.collection,input.jobId);
      }
      const [job]=await tx.select().from(legalCorpusSyncJobs).where(eq(legalCorpusSyncJobs.id,input.jobId)).for('update');
      if(!job||job.status!=='RUNNING'||!job.requestedActsJson.includes(input.act)||
        (input.fence&&job.collection!==input.fence.collection))throw Error('Staging job is no longer eligible');
      if(job.completedActsJson.includes(input.act))throw Error('Cannot overwrite completed staged act');
      await tx
        .insert(legalCorpusStagedBatches)
        .values({
          id: randomUUID(),
          jobId: input.jobId,
          act: input.act,
          batchIndex: input.batchIndex,
          rawSha256: input.rawSha256,
          rawByteLength: input.rawByteLength,
          provisionCount: input.provisions.length,
          provisionsJson: [...input.provisions],
          warningsJson: [...(input.warnings ?? [])],
        })
        .onConflictDoUpdate({
          target: [
            legalCorpusStagedBatches.jobId,
            legalCorpusStagedBatches.act,
            legalCorpusStagedBatches.batchIndex,
          ],
          set: {
            rawSha256: input.rawSha256,
            rawByteLength: input.rawByteLength,
            provisionCount: input.provisions.length,
            provisionsJson: [...input.provisions],
            warningsJson: [...(input.warnings ?? [])],
          },
        });

      const completedSet = new Set(job.completedActsJson ?? []);
      const failedMap = { ...(job.failedActsJson ?? {}) };
      if (input.markActCompleted) {
        completedSet.add(input.act);
        delete failedMap[input.act];
      }

      const [sumRow] = await tx
        .select({
          total: sql<number>`coalesce(sum(${legalCorpusStagedBatches.provisionCount}), 0)::int`,
        })
        .from(legalCorpusStagedBatches)
        .where(eq(legalCorpusStagedBatches.jobId, input.jobId));

      await tx
        .update(legalCorpusSyncJobs)
        .set({
          completedActsJson: [...completedSet].sort(),
          completedActCount: completedSet.size,
          failedActsJson: failedMap,
          stagedProvisionsCount: sumRow?.total ?? 0,
          ...(input.cursor ? { cursorJson: input.cursor } : {}),
          updatedAt: new Date(),
        })
        .where(eq(legalCorpusSyncJobs.id, input.jobId));
      if(input.fence)await this.lockPromotionFence(tx,input.fence.collection,input.fence.leaseOwner);
    });
  }

  /** Atomically record a fetch failure only for the current lease and unfinished act. */
  async failStagedAct(input:{jobId:string;collection:LegalCollectionKind;leaseOwner:string;act:string;error:string;cursor:Record<string,unknown>}):Promise<void>{
    await this.db.transaction(async tx=>{
      await this.lockPromotionFence(tx,input.collection,input.leaseOwner);
      await this.assertActiveSyncJob(tx,input.collection,input.jobId);
      const [job]=await tx.select().from(legalCorpusSyncJobs).where(eq(legalCorpusSyncJobs.id,input.jobId)).for('update');
      if(!job||job.collection!==input.collection||job.status!=='RUNNING'||!job.requestedActsJson.includes(input.act)||job.completedActsJson.includes(input.act))
        throw Error('Staging job is no longer eligible for failure update');
      await tx.update(legalCorpusSyncJobs).set({
        status:'FAILED',failedActsJson:{...job.failedActsJson,[input.act]:input.error.slice(0,1000)},
        lastError:(input.act+': '+input.error).slice(0,2000),cursorJson:input.cursor,
        completedAt:sql`clock_timestamp()`,updatedAt:sql`clock_timestamp()`,
      }).where(eq(legalCorpusSyncJobs.id,input.jobId));
      await this.lockPromotionFence(tx,input.collection,input.leaseOwner);
    });
  }

  async recordFailedAct(
    jobId: string,
    act: string,
    errorMessage: string,
  ): Promise<void> {
    const [job] = await this.db
      .select()
      .from(legalCorpusSyncJobs)
      .where(eq(legalCorpusSyncJobs.id, jobId))
      .limit(1);
    if (!job) return;
    const failed = { ...(job.failedActsJson ?? {}), [act]: errorMessage.slice(0, 1000) };
    await this.db
      .update(legalCorpusSyncJobs)
      .set({
        failedActsJson: failed,
        lastError: `${act}: ${errorMessage}`.slice(0, 2000),
        updatedAt: new Date(),
      })
      .where(eq(legalCorpusSyncJobs.id, jobId));
  }

  /** Only the live owner of the current unfinished job may persist a pause receipt. */
  async pauseOwnedSyncJob(input:{collection:LegalCollectionKind;leaseOwner:string;jobId:string;reason:string;cursor?:Record<string,unknown>}):Promise<boolean>{
    try{
      return await this.db.transaction(async tx=>{
        await this.lockPromotionFence(tx,input.collection,input.leaseOwner,true);
        const [state]=await tx.select({activeJobId:legalCorpusSyncState.activeJobId}).from(legalCorpusSyncState).where(eq(legalCorpusSyncState.collection,input.collection));
        if(state?.activeJobId!==input.jobId)return false;
        const [job]=await tx.select().from(legalCorpusSyncJobs).where(eq(legalCorpusSyncJobs.id,input.jobId)).for('update');
        if(!job||job.collection!==input.collection||job.status!=='RUNNING')return false;
        await tx.update(legalCorpusSyncJobs).set({status:'PAUSED',lastError:input.reason.slice(0,2000),...(input.cursor?{cursorJson:input.cursor}:{}),updatedAt:sql`clock_timestamp()`}).where(eq(legalCorpusSyncJobs.id,input.jobId));
        await this.lockPromotionFence(tx,input.collection,input.leaseOwner,true);
        return true;
      });
    }catch(error){if(error instanceof LegalCorpusPromotionFenceError)return false;throw error;}
  }

  async markJobStatus(
    jobId: string,
    status: SyncJobStatus,
    details?: {
      readonly lastError?: string | null;
      readonly targetSnapshotId?: string | null;
      readonly cursor?: Record<string, unknown>;
    },
  ): Promise<void> {
    const now = new Date();
    await this.db
      .update(legalCorpusSyncJobs)
      .set({
        status,
        ...(details?.lastError !== undefined ? { lastError: details.lastError } : {}),
        ...(details?.targetSnapshotId !== undefined
          ? { targetSnapshotId: details.targetSnapshotId }
          : {}),
        ...(details?.cursor !== undefined ? { cursorJson: details.cursor } : {}),
        ...(status === 'COMPLETED' || status === 'FAILED' || status === 'CANCELLED'
          ? { completedAt: now }
          : {}),
        updatedAt: now,
      })
      .where(eq(legalCorpusSyncJobs.id, jobId));
  }

  /**
   * Loads staged batches from PostgreSQL for a completed sync job, validates fail-closed,
   * and atomically promotes a new immutable snapshot (inserting provisions in bounded 200-row batches).
   * If the snapshot matches the currently active `normalizedSha256`, returns `UNCHANGED`.
   * If validation fails, records a `REJECTED` audit snapshot and leaves the active snapshot untouched.
   */
  async validateAndPromoteJobSnapshot(input: {
    readonly jobId: string;
    readonly collection: LegalCollectionKind;
    readonly channel: LegalSourceChannel;
    readonly sourceEndpoint: string;
    readonly metrics?: Record<string, unknown>;
    readonly leaseOwner?:string;
    readonly appendToSnapshotId?:string;
  }): Promise<PersistentPromotionResult> {
    // The existing validator materializes all staged rows; enforce a conservative
    // serialized payload cap before allocating that memory.
    const [size]=await this.db.select({bytes:sql<string>`coalesce(sum(octet_length(${legalCorpusStagedBatches.provisionsJson}::text)),0)::text`}).from(legalCorpusStagedBatches).where(eq(legalCorpusStagedBatches.jobId,input.jobId));
    const base=input.appendToSnapshotId?await this.getActiveSnapshot(input.collection):null;
    if(input.appendToSnapshotId&&base?.id!==input.appendToSnapshotId)throw Error('Active corpus changed before delta preparation');
    if(base?.scopeDate)throw Error('Date-scoped snapshots require a version-aware expansion');
    const [job]=await this.db.select().from(legalCorpusSyncJobs).where(eq(legalCorpusSyncJobs.id,input.jobId)).limit(1);
    const scopeDate=job?.scopeDate??null;
    if(Number(size?.bytes??0)>64*1024*1024)throw Error('Staged corpus exceeds bounded promotion memory budget');
    const batches = await this.db
      .select()
      .from(legalCorpusStagedBatches)
      .where(eq(legalCorpusStagedBatches.jobId, input.jobId))
      .orderBy(
        asc(legalCorpusStagedBatches.act),
        asc(legalCorpusStagedBatches.batchIndex),
      );

    const provisions: NormalizedLegalProvision[] = [];
    const rawHashes: string[] = [];
    const warnings: string[] = [];

    for (const batch of batches) {
      rawHashes.push(batch.rawSha256);
      warnings.push(...(batch.warningsJson ?? []));
      if (Array.isArray(batch.provisionsJson)) {
        for (const item of batch.provisionsJson) {
          provisions.push(item as NormalizedLegalProvision);
        }
      }
    }

    if(base){
      const incomingActs=new Set(provisions.map(p=>p.act));
      const requested=new Set(job?.requestedActsJson??[]);
      const completed=new Set(job?.completedActsJson??[]);
      if(!job||job.collection!==input.collection||job.channel!==input.channel||job.mode!=='FULL_CORPUS'||
         !requested.size||requested.size!==incomingActs.size||[...requested].some(act=>!incomingActs.has(act)||!completed.has(act)))
        throw Error('Delta import checkpoint is incomplete or inconsistent');
      return this.promoteDeltaSnapshot({...input,baseId:base.id,provisions,rawSha256:createHash('sha256').update([...rawHashes,base.rawSha256].sort().join('|')).digest('hex'),warnings});
    }
    const rawSha256 = createHash('sha256')
      .update(rawHashes.sort().join('|') || input.jobId)
      .digest('hex');

    return this.promoteProvisionsSnapshot({
      collection: input.collection,
      channel: input.channel,
      sourceEndpoint: input.sourceEndpoint,
      rawSha256,
      provisions,
      warnings,
      metrics: input.metrics,
      preserveExistingActs:true,
      scopeDate,
      // A resumed job may contain older staged data; use the oldest batch timestamp.
      fullRefreshAt:!scopeDate&&batches.length?new Date(Math.min(...batches.map(b=>b.createdAt.getTime()))).toISOString():undefined,
      leaseOwner:input.leaseOwner,
      expectedActiveSnapshotId:input.appendToSnapshotId,
      jobId:input.jobId,
    });
  }

  /**
   * Validates normalized provisions fail-closed and atomically promotes them into
   * PostgreSQL as the sole `ACTIVE` snapshot for `input.collection`.
   */
  async promoteProvisionsSnapshot(input: {
    readonly collection: LegalCollectionKind;
    readonly channel: LegalSourceChannel;
    readonly sourceEndpoint: string;
    readonly rawSha256: string;
    readonly provisions: readonly NormalizedLegalProvision[];
    readonly warnings?: readonly string[];
    readonly metrics?: Record<string, unknown>;
    readonly insertBatchSize?: number;
    readonly preserveExistingActs?:boolean;
    readonly fullRefreshAt?:string;
    readonly leaseOwner?:string;
    readonly expectedActiveSnapshotId?:string;
    readonly jobId?:string;
    readonly scopeDate?:string|null;
  }): Promise<PersistentPromotionResult> {
    await this.ensureSyncState(input.collection);

    const validation = validateCorpusProvisions(input.provisions);
    const collectionErrors = input.provisions
      .filter((p) => p && p.collection !== input.collection)
      .map(
        (p) =>
          `Provision ${p.act} ${p.provision} has collection "${p.collection}" != "${input.collection}"`,
      );
    const allErrors = [...validation.errors, ...collectionErrors];
    if(input.scopeDate){
      if(!input.jobId||!input.leaseOwner)throw Error('Date-scoped activation requires an owned bootstrap job');
      const date=LegalDateSchema.parse(input.scopeDate);
      const editions=new Map<string,string>();
      for(const provision of input.provisions){
        const previous=editions.get(provision.act);
        if(provision.sourceChannel!=='ESBIRKA_SPARQL'||!isEffectiveOnDecisionDate(provision,date,false)||
           (previous!==undefined&&previous!==provision.versionUri)){
          allErrors.push('Date-scoped bootstrap requires one verified effective official edition per core act');
          break;
        }
        editions.set(provision.act,provision.versionUri);
      }
    }
    const now = new Date();
    const entropy = randomBytes(3).toString('hex');
    const snapshotId = `snap_${now.toISOString().replace(/[:.]/g, '-')}_${validation.normalizedSha256.slice(0, 8)}_${entropy}`;

    // The full-import job receipt commits with its snapshot, never in a later transaction.
    const checkJob=async(tx:Parameters<Parameters<CyrisDatabase['transaction']>[0]>[0])=>{
      if(!input.jobId)return;
      const [state]=await tx.select({activeJobId:legalCorpusSyncState.activeJobId}).from(legalCorpusSyncState).where(eq(legalCorpusSyncState.collection,input.collection));
      const [job]=await tx.select().from(legalCorpusSyncJobs).where(eq(legalCorpusSyncJobs.id,input.jobId)).for('update');
      if(!job||job.status!=='RUNNING'||job.collection!==input.collection||job.channel!==input.channel||state?.activeJobId!==job.id)
        throw Error('Full import job is no longer active');
      if(job.scopeDate!==(input.scopeDate??null))throw Error('Snapshot date does not match the owned bootstrap job');
      const acts=new Set(input.provisions.map(p=>p.act));
      if(input.scopeDate&&(acts.size!==CYRIS_CORE_STATUTES.length||CYRIS_CORE_STATUTES.some(act=>!acts.has(act))))
        throw Error('Date-scoped bootstrap requires the complete core act set');
      if(!job.requestedActsJson.length||job.completedActCount!==job.totalActs||
         job.requestedActsJson.length!==acts.size||job.requestedActsJson.some(act=>!acts.has(act)||!job.completedActsJson.includes(act)))
        throw Error('Full import checkpoint is incomplete or inconsistent');
    };
    const finishJob=async(tx:Parameters<Parameters<CyrisDatabase['transaction']>[0]>[0],targetSnapshotId:string,error:string|null)=>{
      if(input.jobId)await tx.update(legalCorpusSyncJobs).set({
        status:error===null?'COMPLETED':'FAILED',targetSnapshotId,lastError:error,
        completedAt:sql`clock_timestamp()`,updatedAt:sql`clock_timestamp()`,
      }).where(eq(legalCorpusSyncJobs.id,input.jobId));
      await this.lockPromotionFence(tx,input.collection,input.leaseOwner);
    };

    if (!validation.valid || collectionErrors.length > 0) {
      let previousActiveId: string | null = null;
      await this.db.transaction(async (tx) => {
        await this.lockPromotionFence(tx,input.collection,input.leaseOwner);
        await checkJob(tx);

        const [active] = await tx
          .select({ id: legalCorpusSnapshots.id })
          .from(legalCorpusSnapshots)
          .where(
            and(
              eq(legalCorpusSnapshots.collection, input.collection),
              eq(legalCorpusSnapshots.status, 'ACTIVE'),
            ),
          )
          .limit(1);
        previousActiveId = active?.id ?? null;
        if(input.expectedActiveSnapshotId&&previousActiveId!==input.expectedActiveSnapshotId)throw Error('Active corpus changed before delta activation');
        if(input.scopeDate&&previousActiveId)throw Error('Date-scoped bootstrap requires an empty corpus');

        await tx.insert(legalCorpusSnapshots).values({
          id: snapshotId,
          collection: input.collection,
          sourceChannel: input.channel,
          sourceEndpoint: input.sourceEndpoint,
          rawSha256: input.rawSha256,
          normalizedSha256: validation.normalizedSha256,
          provisionCount: 0,
          actCount: 0,
          versionCount: 0,
          status: 'REJECTED',
          scopeDate: input.scopeDate,
          parentSnapshotId: previousActiveId,
          warningsJson: [...(input.warnings ?? []), ...allErrors].slice(0, 100),
          metricsJson: input.metrics ?? {},
          createdAt: now,
        });

        await tx
          .update(legalCorpusSyncState)
          .set({
            lastError: allErrors.join('; ').slice(0, 2000),
            updatedAt: now,
          })
          .where(eq(legalCorpusSyncState.collection, input.collection));
        await finishJob(tx,snapshotId,allErrors.join('; ').slice(0,2000));
      });

      return {
        status: 'REJECTED',
        snapshotId,
        previousSnapshotId: previousActiveId,
        provisionCount: 0,
        actCount: 0,
        versionCount: 0,
        normalizedSha256: validation.normalizedSha256,
        validationErrors: allErrors,
      };
    }

    const actCount = new Set(input.provisions.map((p) => p.act)).size;
    const versionCount = new Set(
      input.provisions.map((p) => `${p.act}|${p.versionUri}`),
    ).size;
    const insertBatchSize = Math.max(
      25,
      Math.min(500, input.insertBatchSize ?? 200),
    );

    // Atomic promotion inside a single PostgreSQL transaction serialized via FOR UPDATE on sync_state
    return this.db.transaction(async (tx) => {
      await this.lockPromotionFence(tx,input.collection,input.leaseOwner);
      await checkJob(tx);

      const [active] = await tx
        .select()
        .from(legalCorpusSnapshots)
        .where(
          and(
            eq(legalCorpusSnapshots.collection, input.collection),
            eq(legalCorpusSnapshots.status, 'ACTIVE'),
          ),
        )
        .limit(1);

      if(input.expectedActiveSnapshotId&&active?.id!==input.expectedActiveSnapshotId)throw Error('Active corpus changed before delta activation');
      if(input.scopeDate&&active)throw Error('Date-scoped bootstrap requires an empty corpus');

      // Worker refreshes must not shrink coverage, including when another replica
      // promoted a larger snapshot between planning and acquiring the lease.
      if(active&&input.preserveExistingActs){
        const priorActs=await tx.selectDistinct({act:legalCorpusProvisions.act}).from(legalCorpusProvisions).where(eq(legalCorpusProvisions.snapshotId,active.id));
        const incoming=new Set(input.provisions.map(p=>p.act));
        if(priorActs.some(row=>!incoming.has(row.act)))throw Error('Refusing to shrink active legal corpus coverage');
      }

      // Repeatable idempotent import: identical normalized corpus -> no-op
      if (active && active.normalizedSha256 === validation.normalizedSha256) {
        await tx
          .update(legalCorpusSyncState)
          .set({
            lastSuccessAt: now,
            lastError: null,
            metricsJson:sql`${legalCorpusSyncState.metricsJson} || ${JSON.stringify({...input.metrics,...(input.fullRefreshAt?{lastFullRefreshAt:input.fullRefreshAt}:{})})}::jsonb`,
            updatedAt: now,
          })
          .where(eq(legalCorpusSyncState.collection, input.collection));

        await finishJob(tx,active.id,null);
        return {
          status: 'UNCHANGED',
          snapshotId: active.id,
          previousSnapshotId: active.id,
          provisionCount: active.provisionCount,
          actCount: active.actCount,
          versionCount: active.versionCount,
          normalizedSha256: active.normalizedSha256,
          validationErrors: [],
        } satisfies PersistentPromotionResult;
      }

      await tx.insert(legalCorpusSnapshots).values({
        id: snapshotId,
        collection: input.collection,
        sourceChannel: input.channel,
        sourceEndpoint: input.sourceEndpoint,
        rawSha256: input.rawSha256,
        normalizedSha256: validation.normalizedSha256,
        provisionCount: input.provisions.length,
        actCount,
        versionCount,
        status: 'STAGED',
        scopeDate: input.scopeDate,
        parentSnapshotId: active?.id ?? null,
        warningsJson: [...(input.warnings ?? [])].slice(0, 200),
        metricsJson: input.metrics ?? {},
        createdAt: now,
      });

      for (let i = 0; i < input.provisions.length; i += insertBatchSize) {
        await this.insertSnapshotProvisions(tx,snapshotId,input.provisions.slice(i,i+insertBatchSize));
      }

      if (active) {
        await tx
          .update(legalCorpusSnapshots)
          .set({ status: 'VALIDATED' })
          .where(
            and(
              eq(legalCorpusSnapshots.id, active.id),
              eq(legalCorpusSnapshots.status, 'ACTIVE'),
            ),
          );
      }

      await tx
        .update(legalCorpusSnapshots)
        .set({ status: 'ACTIVE', activatedAt: now })
        .where(eq(legalCorpusSnapshots.id, snapshotId));

      await tx
        .update(legalCorpusSyncState)
        .set({
          lastSuccessAt: now,
          lastError: null,
          metricsJson:sql`${legalCorpusSyncState.metricsJson} || ${JSON.stringify({...input.metrics,...(input.fullRefreshAt?{lastFullRefreshAt:input.fullRefreshAt}:{})})}::jsonb`,
          updatedAt: now,
        })
        .where(eq(legalCorpusSyncState.collection, input.collection));

      await finishJob(tx,snapshotId,null);
      return {
        status: 'PROMOTED',
        snapshotId,
        previousSnapshotId: active?.id ?? null,
        provisionCount: input.provisions.length,
        actCount,
        versionCount,
        normalizedSha256: validation.normalizedSha256,
        validationErrors: [],
      } satisfies PersistentPromotionResult;
    });
  }

  /** Copy immutable prior rows within PostgreSQL, never through application memory. */
  private async promoteDeltaSnapshot(input:{
    jobId:string;collection:LegalCollectionKind;channel:LegalSourceChannel;sourceEndpoint:string;
    baseId:string;provisions:readonly NormalizedLegalProvision[];rawSha256:string;warnings:readonly string[];
    leaseOwner?:string;metrics?:Record<string,unknown>;
  }):Promise<PersistentPromotionResult>{
    const validation=validateCorpusProvisions(input.provisions);
    if(!validation.valid||input.provisions.some(p=>p.collection!==input.collection))throw Error('Delta provision validation failed');
    const acts=[...new Set(input.provisions.map(p=>p.act))];
    const now=new Date();
    const snapshotId='snap_'+now.toISOString().replace(/[:.]/g,'-')+'_'+randomBytes(8).toString('hex');
    return this.db.transaction(async tx=>{
      await this.lockPromotionFence(tx,input.collection,input.leaseOwner);
      const [base]=await tx.select().from(legalCorpusSnapshots).where(and(eq(legalCorpusSnapshots.collection,input.collection),eq(legalCorpusSnapshots.status,'ACTIVE'))).limit(1);
      if(!base||base.id!==input.baseId)throw Error('Active corpus changed before delta activation');
      await this.assertActiveSyncJob(tx,input.collection,input.jobId);
      const [job]=await tx.select().from(legalCorpusSyncJobs).where(eq(legalCorpusSyncJobs.id,input.jobId)).for('update');
      if(!job||job.status!=='RUNNING'||job.collection!==input.collection||job.channel!==input.channel||job.mode!=='FULL_CORPUS'||
         job.completedActCount!==job.totalActs||job.requestedActsJson.length!==acts.length||acts.some(act=>!job.requestedActsJson.includes(act)||!job.completedActsJson.includes(act)))
        throw Error('Delta checkpoint changed before activation');
      const [overlap]=await tx.select({id:legalCorpusProvisions.id}).from(legalCorpusProvisions)
        .where(and(eq(legalCorpusProvisions.snapshotId,base.id),inArray(legalCorpusProvisions.act,acts))).limit(1);
      if(overlap)throw Error('Delta import may not replace already-covered acts');
      await this.verifyStoredSnapshot(tx,base);
      const provisionCount=base.provisionCount+input.provisions.length;
      const actCount=base.actCount+acts.length;
      const versionCount=base.versionCount+new Set(input.provisions.map(p=>p.act+'|'+p.versionUri)).size;
      await tx.insert(legalCorpusSnapshots).values({
        id:snapshotId,collection:input.collection,sourceChannel:input.channel,sourceEndpoint:input.sourceEndpoint,
        rawSha256:input.rawSha256,normalizedSha256:'0'.repeat(64),provisionCount,actCount,versionCount,
        status:'STAGED',parentSnapshotId:base.id,warningsJson:[...input.warnings].slice(0,200),metricsJson:input.metrics??{},createdAt:now,
      });
      await this.copySnapshotProvisions(tx,base.id,snapshotId);
      for(let i=0;i<input.provisions.length;i+=200){
        await this.insertSnapshotProvisions(tx,snapshotId,input.provisions.slice(i,i+200));
      }
      const normalizedSha256=await this.verifyStoredSnapshot(tx,{id:snapshotId,collection:input.collection,provisionCount},true);
      // Recheck the live lease after copying/verification, not just before it.
      await this.lockPromotionFence(tx,input.collection,input.leaseOwner);
      await tx.update(legalCorpusSnapshots).set({status:'VALIDATED'}).where(eq(legalCorpusSnapshots.id,base.id));
      await tx.update(legalCorpusSnapshots).set({status:'ACTIVE',normalizedSha256,activatedAt:sql`clock_timestamp()`}).where(eq(legalCorpusSnapshots.id,snapshotId));
      await tx.update(legalCorpusSyncState).set({
        lastSuccessAt:sql`clock_timestamp()`,lastError:null,updatedAt:sql`clock_timestamp()`,
        ...(input.metrics?{metricsJson:sql`${legalCorpusSyncState.metricsJson} || ${JSON.stringify(input.metrics)}::jsonb`}:{}),
      }).where(eq(legalCorpusSyncState.collection,input.collection));
      await tx.update(legalCorpusSyncJobs).set({status:'COMPLETED',targetSnapshotId:snapshotId,lastError:null,completedAt:sql`clock_timestamp()`,updatedAt:sql`clock_timestamp()`}).where(eq(legalCorpusSyncJobs.id,input.jobId));
      await this.lockPromotionFence(tx,input.collection,input.leaseOwner);
      return {status:'PROMOTED',snapshotId,previousSnapshotId:base.id,provisionCount,actCount,versionCount,normalizedSha256,validationErrors:[]} satisfies PersistentPromotionResult;
    });
  }

  private async copySnapshotProvisions(tx:CorpusTransaction,baseId:string,snapshotId:string,omit?:{act:string;versions:string[]}):Promise<void>{
    await tx.execute(sql`
      insert into legal_corpus_provisions (
        snapshot_id,id,collection,act,act_title,provision,heading,text,effective_from,effective_to,
        source_inclusive_effective_to,source_url,eli_uri,version_uri,version_type,repealed,repeal_date,
        amendment_refs_json,cross_reference_ids_json,hierarchy_path,sort_order_hex,sha256,source_channel,captured_at,informative_notice
      )
      select ${snapshotId},id,collection,act,act_title,provision,heading,text,effective_from,effective_to,
        source_inclusive_effective_to,source_url,eli_uri,version_uri,version_type,repealed,repeal_date,
        amendment_refs_json,cross_reference_ids_json,hierarchy_path,sort_order_hex,sha256,source_channel,captured_at,informative_notice
      from legal_corpus_provisions where snapshot_id=${baseId}
      ${omit?sql`and (act<>${omit.act} or ${notInArray(legalCorpusProvisions.versionUri,omit.versions)})`:sql``}
    `);
  }

  private async insertSnapshotProvisions(tx:CorpusTransaction,snapshotId:string,provisions:readonly NormalizedLegalProvision[]):Promise<void>{
    await tx.insert(legalCorpusProvisions).values(provisions.map(p=>({
      snapshotId,id:p.id,collection:p.collection,act:p.act,actTitle:p.actTitle,provision:p.provision,
      heading:p.heading,text:p.text,effectiveFrom:p.effectiveFrom,effectiveTo:p.effectiveTo,
      sourceInclusiveEffectiveTo:p.sourceInclusiveEffectiveTo,sourceUrl:p.sourceUrl,eliUri:p.eliUri,
      versionUri:p.versionUri,versionType:p.versionType,repealed:p.repealed,repealDate:p.repealDate,
      amendmentRefsJson:[...p.amendmentRefs],crossReferenceIdsJson:[...p.crossReferenceIds],hierarchyPath:p.hierarchyPath,sortOrderHex:p.sortOrderHex,
      sha256:p.sha256,sourceChannel:p.sourceChannel,capturedAt:new Date(p.capturedAt),informativeNotice:p.informativeNotice,
    })));
  }

  /** Verify a persisted snapshot without materializing its provision rows.
   * UUID keyset order matches the canonical lowercase UUID string order.
   * Interval overlap is checked globally in PostgreSQL, including page boundaries.
   * The caller holds the collection promotion lock for the entire transaction.
   */
  private async verifyStoredSnapshot(tx:Parameters<Parameters<CyrisDatabase['transaction']>[0]>[0],snapshot:Pick<typeof legalCorpusSnapshots.$inferSelect,'id'|'collection'|'provisionCount'>&{normalizedSha256?:string},calculateDigest=false):Promise<string>{
    const hash=createHash('sha256').update('[');
    let cursor:string|undefined;
    let count=0;
    for(;;){
      const rows:(typeof legalCorpusProvisions.$inferSelect)[]=await tx.select().from(legalCorpusProvisions)
        .where(and(eq(legalCorpusProvisions.snapshotId,snapshot.id),cursor?gt(legalCorpusProvisions.id,cursor):undefined))
        .orderBy(asc(legalCorpusProvisions.id)).limit(200);
      if(!rows.length)break;
      for(const row of rows){
        const parsed=NormalizedLegalProvisionSchema.safeParse(mapProvisionRow(row));
        if(!parsed.success)throw Error('Stored corpus provision schema invalid');
        const p=parsed.data;
        if(p.collection!==snapshot.collection||createHash('sha256').update(p.text).digest('hex')!==p.sha256)
          throw Error('Stored corpus provision integrity mismatch');
        if(cursor&&cursor.localeCompare(p.id)>=0)throw Error('Stored corpus canonical order mismatch');
        if(count)hash.update(',');
        hash.update(JSON.stringify(canonicalProvisionRecord(p)));
        cursor=p.id;
        count++;
      }
    }
    const digest=hash.update(']').digest('hex');
    if(!count||count!==snapshot.provisionCount||(!calculateDigest&&digest!==snapshot.normalizedSha256))
      throw Error('Stored corpus snapshot count or digest mismatch');
    const overlap=await tx.execute<{overlap:boolean}>(sql`
      select exists(
        select 1 from (
          select effective_to,lead(effective_from) over(partition by collection,act,provision order by effective_from) as next_start
          from legal_corpus_provisions where snapshot_id=${snapshot.id}
        ) as intervals where next_start is not null and (effective_to is null or effective_to>next_start)
      ) as overlap
    `);
    if(overlap[0]?.overlap!==false)throw Error('Stored corpus effective intervals overlap or cannot be verified');
    return digest;
  }

  /**
   * Atomically rolls back the active snapshot for `collection` to its verified
   * `parentSnapshotId` inside a single serialized PostgreSQL transaction (FOR UPDATE).
   */
  async rollbackActiveSnapshot(
    collection: LegalCollectionKind,
  ): Promise<PersistentRollbackResult> {
    await this.ensureSyncState(collection);
    const now = new Date();

    return this.db.transaction(async (tx) => {
      await tx
        .select({ collection: legalCorpusSyncState.collection })
        .from(legalCorpusSyncState)
        .where(eq(legalCorpusSyncState.collection, collection))
        .for('update');

      const [active] = await tx
        .select()
        .from(legalCorpusSnapshots)
        .where(
          and(
            eq(legalCorpusSnapshots.collection, collection),
            eq(legalCorpusSnapshots.status, 'ACTIVE'),
          ),
        )
        .limit(1);

      if (!active) {
        throw new Error(`No ACTIVE legal corpus snapshot exists for ${collection}`);
      }
      if (!active.parentSnapshotId) {
        throw new Error(
          `Active snapshot ${active.id} has no parent snapshot available for rollback`,
        );
      }

      const [parent] = await tx
        .select()
        .from(legalCorpusSnapshots)
        .where(eq(legalCorpusSnapshots.id, active.parentSnapshotId))
        .limit(1);

      if (!parent || parent.collection !== collection) {
        throw new Error(
          `Rollback target snapshot ${active.parentSnapshotId} not found for ${collection}`,
        );
      }

      await this.verifyStoredSnapshot(tx,parent);

      await tx
        .update(legalCorpusSnapshots)
        .set({ status: 'ROLLED_BACK', rolledBackAt: now })
        .where(
          and(
            eq(legalCorpusSnapshots.id, active.id),
            eq(legalCorpusSnapshots.status, 'ACTIVE'),
          ),
        );

      await tx
        .update(legalCorpusSnapshots)
        .set({ status: 'ACTIVE', activatedAt: now, activationId: randomUUID() })
        .where(eq(legalCorpusSnapshots.id, parent.id));

      await tx
        .update(legalCorpusSyncState)
        .set({
          searchIndexStatus: 'DEGRADED',
          metricsJson:sql`${legalCorpusSyncState.metricsJson}-'lastFullRefreshAt'`,
          updatedAt: now,
        })
        .where(eq(legalCorpusSyncState.collection, collection));

      return {
        rolledBackFrom: active.id,
        activeSnapshotId: parent.id,
        provisionCount: parent.provisionCount,
      };
    });
  }

  /** Resume the most recent unfinished expansion without rediscovering a different wave. */
  async getPendingExpansionActs(collection:LegalCollectionKind):Promise<string[]|null>{
    const [job]=await this.db.select({acts:legalCorpusSyncJobs.requestedActsJson}).from(legalCorpusSyncJobs)
      .where(and(eq(legalCorpusSyncJobs.collection,collection),eq(legalCorpusSyncJobs.mode,'FULL_CORPUS'),
        inArray(legalCorpusSyncJobs.status,['RUNNING','FAILED','PAUSED'])))
      .orderBy(desc(legalCorpusSyncJobs.updatedAt)).limit(1);
    return job?.acts??null;
  }

  async recordAutomaticCatalogProgress(progress:{state:'PARTIAL'|'IMPORT_PENDING'|'CAPACITY_LIMIT'|'CATALOG_COVERED'|'SOURCE_UNAVAILABLE';supportedActs:number|null;rawRecords:number|null;sha256:string|null}):Promise<void>{
    await this.ensureSyncState('CZ_STATUTE');
    const checkedAt=new Date().toISOString();
    // An outage or capacity stop must not erase the last successfully observed denominator.
    const payload={state:progress.state,checkedAt,...(progress.supportedActs!==null&&progress.rawRecords!==null&&progress.sha256!==null?{supportedActs:progress.supportedActs,rawRecords:progress.rawRecords,sha256:progress.sha256,lastSuccessfulCatalogAt:checkedAt}:{})};
    await this.db.update(legalCorpusSyncState).set({
      metricsJson:sql`${legalCorpusSyncState.metricsJson} || jsonb_build_object('automaticCatalog',coalesce(${legalCorpusSyncState.metricsJson}->'automaticCatalog','{}'::jsonb) || ${JSON.stringify(payload)}::jsonb)`,
    }).where(eq(legalCorpusSyncState.collection,'CZ_STATUTE'));
  }

  async getActiveSnapshot(collection: LegalCollectionKind) {
    const [active] = await this.db
      .select()
      .from(legalCorpusSnapshots)
      .where(
        and(
          eq(legalCorpusSnapshots.collection, collection),
          eq(legalCorpusSnapshots.status, 'ACTIVE'),
        ),
      )
      .limit(1);
    return active ?? null;
  }

  /** Read headers from the pinned immutable snapshot without loading any provision text. */
  async readOfficialEditionHeaders(input:{
    readonly snapshotId:string;
    readonly act:string;
    readonly from:string;
    readonly through:string;
  }):Promise<readonly OfficialEditionHeader[]>{
    const act=ActNumberSchema.parse(input.act);
    const from=LegalDateSchema.parse(input.from);
    const through=LegalDateSchema.parse(input.through);
    if(from>through)throw Error('Edition window starts after its end date');

    const rows=await this.db.selectDistinct({
      versionUri:legalCorpusProvisions.versionUri,effectiveFrom:legalCorpusProvisions.effectiveFrom,effectiveTo:legalCorpusProvisions.effectiveTo,
    }).from(legalCorpusProvisions).innerJoin(legalCorpusSnapshots,eq(legalCorpusSnapshots.id,legalCorpusProvisions.snapshotId)).where(and(
      eq(legalCorpusProvisions.snapshotId,input.snapshotId),eq(legalCorpusProvisions.collection,'CZ_STATUTE'),
      eq(legalCorpusProvisions.act,act),eq(legalCorpusProvisions.versionType,'KONSOL'),eq(legalCorpusProvisions.sourceChannel,'ESBIRKA_SPARQL'),
      inArray(legalCorpusSnapshots.status,['ACTIVE','VALIDATED','ROLLED_BACK']),lte(legalCorpusProvisions.effectiveFrom,through),
      or(isNull(legalCorpusProvisions.effectiveTo),gt(legalCorpusProvisions.effectiveTo,from)),
    )).orderBy(asc(legalCorpusProvisions.effectiveFrom),asc(legalCorpusProvisions.versionUri)).limit(MAX_OFFICIAL_EDITION_HEADERS+1);
    if(rows.length>MAX_OFFICIAL_EDITION_HEADERS)throw Error('Stored edition window exceeds the bounded header count');
    if(new Set(rows.map(row=>row.versionUri)).size!==rows.length)throw Error('Stored statutory edition intervals are inconsistent');
    return rows.map(row=>({act,...row}));
  }

  /** Freeze the plan before downloading any edition bodies. The caller owns the sync lease. */
  async prepareEditionStaging(input:{
    readonly baseSnapshotId:string;
    readonly baseActivationId:string;
    readonly window:OfficialEditionWindow;
    readonly leaseOwner:string;
  }):Promise<{id:string;resumed:boolean}>{
    const {baseSnapshotId,baseActivationId,window,leaseOwner}=input;
    const {act,from,through,rawSha256}=window;
    if(!/^[a-f0-9]{64}$/.test(rawSha256)||window.editions.length>MAX_OFFICIAL_EDITION_HEADERS){
      throw Error('Edition staging requires the bounded official header window and checksum');
    }
    const officialWindow={...window,editions:window.editions.map(edition=>({...edition}))};
    const known=await this.readOfficialEditionHeaders({snapshotId:baseSnapshotId,act,from,through});
    const plan=planOfficialEditionRefresh(officialWindow,known);
    if(plan.status!=='READY'||plan.candidates.length===0||plan.candidates.length>MAX_STAGED_EDITIONS_PER_PLAN){
      throw Error('A verified edition staging plan must contain between one and four edition keys');
    }
    const [number,year]=ActNumberSchema.parse(act).split('/');
    for(const {edition} of plan.candidates){
      if(edition.act!==act||edition.versionUri!==`/eli/cz/sb/${year}/${number}/${edition.effectiveFrom}`||
         !LegalDateSchema.safeParse(edition.effectiveFrom).success||edition.effectiveFrom>through||
         (edition.effectiveTo!==null&&(!LegalDateSchema.safeParse(edition.effectiveTo).success||
          edition.effectiveTo<=edition.effectiveFrom||edition.effectiveTo<=from))){
        throw Error('Planned edition does not match the official act or date window');
      }
    }
    const keys=plan.candidates.map(({edition,reason})=>[edition.versionUri,edition.effectiveFrom,edition.effectiveTo,reason]);
    const requestSha256=createHash('sha256').update(JSON.stringify([baseSnapshotId,baseActivationId,act,from,through,rawSha256,keys])).digest('hex');

    return this.db.transaction(async tx=>{
      await this.lockPromotionFence(tx,'CZ_STATUTE',leaseOwner);
      await this.assertEditionStagingBase(tx,baseSnapshotId,baseActivationId);
      const [previous]=await tx.select().from(legalCorpusEditionStagingPlans).where(eq(legalCorpusEditionStagingPlans.collection,'CZ_STATUTE')).limit(1);
      if(previous?.requestSha256===requestSha256)return {id:previous.id,resumed:true};
      if(previous?.baseSnapshotId===baseSnapshotId&&previous.baseActivationId===baseActivationId){
        throw Error('A different edition staging plan already exists for this active snapshot');
      }
      // Staged candidates from a superseded activation cannot be published. Keep their base snapshot intact.
      if(previous)await tx.delete(legalCorpusEditionStagingPlans).where(eq(legalCorpusEditionStagingPlans.id,previous.id));
      const id=randomUUID();
      await tx.insert(legalCorpusEditionStagingPlans).values({id,collection:'CZ_STATUTE',baseSnapshotId,baseActivationId,act,from,through,headerSha256:rawSha256,requestSha256});
      await tx.insert(legalCorpusStagedEditions).values(plan.candidates.map(({edition,reason})=>({
        planId:id,versionUri:edition.versionUri,effectiveFrom:edition.effectiveFrom,effectiveTo:edition.effectiveTo,reason,
      })));
      await this.lockPromotionFence(tx,'CZ_STATUTE',leaseOwner);
      return {id,resumed:false};
    });
  }

  /** Persist one verified edition without adding it to the active or searchable corpus. */
  async stageOfficialEdition(input:{planId:string;leaseOwner:string;batch:RawFetchedCorpusBatch}):Promise<'STAGED'|'ALREADY_STAGED'>{
    const body=validateStagedEditionBody(input.batch);
    return this.db.transaction(async tx=>{
      await this.lockPromotionFence(tx,'CZ_STATUTE',input.leaseOwner);
      const [plan]=await tx.select().from(legalCorpusEditionStagingPlans).where(eq(legalCorpusEditionStagingPlans.id,input.planId)).limit(1);
      if(!plan)throw Error('Edition staging plan no longer exists');
      await this.assertEditionStagingBase(tx,plan.baseSnapshotId,plan.baseActivationId);
      const key=and(eq(legalCorpusStagedEditions.planId,plan.id),eq(legalCorpusStagedEditions.versionUri,body.versionUri));
      const [edition]=await tx.select({
        effectiveFrom:legalCorpusStagedEditions.effectiveFrom,effectiveTo:legalCorpusStagedEditions.effectiveTo,
        verifiedAt:legalCorpusStagedEditions.verifiedAt,rawSha256:legalCorpusStagedEditions.rawSha256,
        normalizedSha256:legalCorpusStagedEditions.normalizedSha256,
      }).from(legalCorpusStagedEditions).where(key).limit(1);
      if(!edition||plan.act!==body.act||edition.effectiveFrom!==body.effectiveFrom||edition.effectiveTo!==body.effectiveTo){
        throw Error('Retrieved edition does not match the frozen staging plan');
      }
      if(edition.verifiedAt){
        if(edition.rawSha256===body.rawSha256&&edition.normalizedSha256===body.normalizedSha256)return 'ALREADY_STAGED';
        throw Error('A different body is already staged for this edition');
      }
      const [total]=await tx.select({bytes:sql<number>`coalesce(sum(${legalCorpusStagedEditions.payloadBytes}),0)::int`})
        .from(legalCorpusStagedEditions).where(eq(legalCorpusStagedEditions.planId,plan.id));
      if((total?.bytes??0)+body.payloadBytes>MAX_STAGED_PLAN_BYTES)throw Error('Edition staging plan exceeds its payload limit');
      await tx.update(legalCorpusStagedEditions).set({
        rawSha256:body.rawSha256,normalizedSha256:body.normalizedSha256,provisionCount:body.provisions.length,
        payloadBytes:body.payloadBytes,provisionsJson:body.provisions,verifiedAt:sql`clock_timestamp()`,
      }).where(key);
      await this.lockPromotionFence(tx,'CZ_STATUTE',input.leaseOwner);
      return 'STAGED';
    });
  }

  async getEditionStagingCheckpoint(planId?:string):Promise<EditionStagingCheckpoint|null>{
    const rows=await this.db.select({
      id:legalCorpusEditionStagingPlans.id,baseSnapshotId:legalCorpusEditionStagingPlans.baseSnapshotId,
      baseActivationId:legalCorpusEditionStagingPlans.baseActivationId,act:legalCorpusEditionStagingPlans.act,
      from:legalCorpusEditionStagingPlans.from,through:legalCorpusEditionStagingPlans.through,headerSha256:legalCorpusEditionStagingPlans.headerSha256,
      baseIsActive:sql<boolean>`(${legalCorpusSnapshots.status}='ACTIVE' and ${legalCorpusSnapshots.activationId}=${legalCorpusEditionStagingPlans.baseActivationId})`,
      reason:legalCorpusStagedEditions.reason,versionUri:legalCorpusStagedEditions.versionUri,effectiveFrom:legalCorpusStagedEditions.effectiveFrom,
      effectiveTo:legalCorpusStagedEditions.effectiveTo,rawSha256:legalCorpusStagedEditions.rawSha256,normalizedSha256:legalCorpusStagedEditions.normalizedSha256,
      provisionCount:legalCorpusStagedEditions.provisionCount,verifiedAt:legalCorpusStagedEditions.verifiedAt,
    }).from(legalCorpusEditionStagingPlans)
      .innerJoin(legalCorpusSnapshots,eq(legalCorpusSnapshots.id,legalCorpusEditionStagingPlans.baseSnapshotId))
      .innerJoin(legalCorpusStagedEditions,eq(legalCorpusStagedEditions.planId,legalCorpusEditionStagingPlans.id))
      .where(planId?eq(legalCorpusEditionStagingPlans.id,planId):eq(legalCorpusEditionStagingPlans.collection,'CZ_STATUTE'))
      .orderBy(asc(legalCorpusStagedEditions.effectiveFrom),asc(legalCorpusStagedEditions.versionUri)).limit(MAX_STAGED_EDITIONS_PER_PLAN+1);
    if(rows.length>MAX_STAGED_EDITIONS_PER_PLAN)throw Error('Stored edition staging checkpoint exceeds the key limit');
    const first=rows[0];
    if(!first)return null;
    const editions=rows.map(({act,reason,versionUri,effectiveFrom,effectiveTo,rawSha256,normalizedSha256,provisionCount,verifiedAt})=>({
      act,reason,versionUri,effectiveFrom,effectiveTo,rawSha256,normalizedSha256,provisionCount,verifiedAt:verifiedAt?.toISOString()??null,
    }));
    const {id,baseSnapshotId,baseActivationId,act,from,through,headerSha256,baseIsActive}=first;
    return {id,baseSnapshotId,baseActivationId,act,from,through,headerSha256,editions,baseIsActive,complete:editions.every(edition=>edition.verifiedAt!==null)};
  }

  private async assertEditionStagingBase(tx:CorpusTransaction,snapshotId:string,activationId:string):Promise<void>{
    const [active]=await tx.select({id:legalCorpusSnapshots.id}).from(legalCorpusSnapshots).where(and(
      eq(legalCorpusSnapshots.collection,'CZ_STATUTE'),eq(legalCorpusSnapshots.status,'ACTIVE'),
      eq(legalCorpusSnapshots.id,snapshotId),eq(legalCorpusSnapshots.activationId,activationId),
    )).limit(1);
    if(!active)throw Error('Edition staging no longer matches the active snapshot activation');
  }

  /** Activate complete one-act staging while retaining the verified date of the current scoped snapshot. */
  async promoteEditionStaging(input:{planId:string;leaseOwner:string}):Promise<PersistentPromotionResult>{
    const collection='CZ_STATUTE';
    return this.db.transaction(async tx=>{
      await this.lockPromotionFence(tx,collection,input.leaseOwner);
      const [base]=await tx.select().from(legalCorpusSnapshots).where(and(
        eq(legalCorpusSnapshots.collection,collection),eq(legalCorpusSnapshots.status,'ACTIVE'),
      )).limit(1);
      if(!base?.scopeDate)throw Error('Edition promotion requires an active date-scoped corpus');
      const unchanged:PersistentPromotionResult={status:'UNCHANGED',snapshotId:base.id,previousSnapshotId:base.id,provisionCount:base.provisionCount,
        actCount:base.actCount,versionCount:base.versionCount,normalizedSha256:base.normalizedSha256,validationErrors:[]};
      if(base.metricsJson.editionStagingPlanId===input.planId)return unchanged;

      const [plan]=await tx.select().from(legalCorpusEditionStagingPlans).where(eq(legalCorpusEditionStagingPlans.id,input.planId)).limit(1);
      if(!plan)throw Error('Edition staging plan no longer exists');
      await this.assertEditionStagingBase(tx,plan.baseSnapshotId,plan.baseActivationId);
      if(!CYRIS_CORE_STATUTES.some(act=>act===plan.act))throw Error('Edition promotion is limited to the original core acts');
      const editions=await tx.select({
        versionUri:legalCorpusStagedEditions.versionUri,effectiveFrom:legalCorpusStagedEditions.effectiveFrom,
        effectiveTo:legalCorpusStagedEditions.effectiveTo,rawSha256:legalCorpusStagedEditions.rawSha256,
        normalizedSha256:legalCorpusStagedEditions.normalizedSha256,provisionCount:legalCorpusStagedEditions.provisionCount,
        verifiedAt:legalCorpusStagedEditions.verifiedAt,
      }).from(legalCorpusStagedEditions).where(eq(legalCorpusStagedEditions.planId,plan.id))
        .orderBy(asc(legalCorpusStagedEditions.effectiveFrom),asc(legalCorpusStagedEditions.versionUri)).limit(MAX_STAGED_EDITIONS_PER_PLAN+1);
      if(!editions.length||editions.length>MAX_STAGED_EDITIONS_PER_PLAN||editions.some(edition=>edition.verifiedAt===null)){
        throw Error('Every planned edition must be verified before activation');
      }
      const stagedCount=editions.reduce((sum,edition)=>sum+(edition.provisionCount??0),0);
      if(base.provisionCount+stagedCount>MAX_DATED_PROMOTION_PROVISIONS)throw Error('Dated edition promotion exceeds the provision limit');
      await this.verifyStoredSnapshot(tx,base);
      verifyDatedCoreEditions(await this.readDatedEditionHeaders(tx,base.id),base.scopeDate);

      const snapshotId=`snap_${new Date().toISOString().replace(/[:.]/g,'-')}_${randomBytes(8).toString('hex')}`;
      const rawSha256=createHash('sha256').update(JSON.stringify([base.rawSha256,plan.headerSha256,...editions.map(edition=>edition.rawSha256)])).digest('hex');
      const metricsJson={...base.metricsJson,editionStagingPlanId:plan.id,editionStagingHeaderSha256:plan.headerSha256};
      await tx.insert(legalCorpusSnapshots).values({
        id:snapshotId,collection,sourceChannel:base.sourceChannel,sourceEndpoint:base.sourceEndpoint,scopeDate:base.scopeDate,
        parentSnapshotId:base.id,status:'STAGED',rawSha256,normalizedSha256:'0'.repeat(64),metricsJson,warningsJson:base.warningsJson,
      });
      await this.copySnapshotProvisions(tx,base.id,snapshotId,{act:plan.act,versions:editions.map(edition=>edition.versionUri)});
      for(const edition of editions){
        const [row]=await tx.select({provisions:legalCorpusStagedEditions.provisionsJson}).from(legalCorpusStagedEditions).where(and(
          eq(legalCorpusStagedEditions.planId,plan.id),eq(legalCorpusStagedEditions.versionUri,edition.versionUri),
        )).limit(1);
        if(!row?.provisions||row.provisions.length!==edition.provisionCount)throw Error('Staged edition provision count changed before activation');
        const provisions=row.provisions.map(provision=>NormalizedLegalProvisionSchema.parse(provision));
        const validation=validateCorpusProvisions(provisions);
        if(!validation.valid||validation.normalizedSha256!==edition.normalizedSha256||provisions.some(provision=>
          provision.collection!==collection||provision.sourceChannel!=='ESBIRKA_SPARQL'||provision.versionType!=='KONSOL'||
          provision.act!==plan.act||provision.versionUri!==edition.versionUri||provision.effectiveFrom!==edition.effectiveFrom||provision.effectiveTo!==edition.effectiveTo,
        ))throw Error('Staged edition failed integrity verification before activation');
        for(let i=0;i<provisions.length;i+=200)await this.insertSnapshotProvisions(tx,snapshotId,provisions.slice(i,i+200));
      }

      const headers=await this.readDatedEditionHeaders(tx,snapshotId);
      verifyDatedCoreEditions(headers,base.scopeDate);
      const [counts]=await tx.select({provisions:sql<number>`count(*)::int`}).from(legalCorpusProvisions)
        .where(eq(legalCorpusProvisions.snapshotId,snapshotId));
      const provisionCount=counts?.provisions??0;
      const normalizedSha256=await this.verifyStoredSnapshot(tx,{id:snapshotId,collection,provisionCount},true);
      await this.lockPromotionFence(tx,collection,input.leaseOwner);
      if(normalizedSha256===base.normalizedSha256){
        await tx.delete(legalCorpusSnapshots).where(eq(legalCorpusSnapshots.id,snapshotId));
        return unchanged;
      }

      await tx.update(legalCorpusSnapshots).set({status:'VALIDATED'}).where(eq(legalCorpusSnapshots.id,base.id));
      await tx.update(legalCorpusSnapshots).set({status:'ACTIVE',normalizedSha256,provisionCount,
        actCount:CYRIS_CORE_STATUTES.length,versionCount:headers.length,activatedAt:sql`clock_timestamp()`,
      }).where(eq(legalCorpusSnapshots.id,snapshotId));
      await tx.update(legalCorpusSyncState).set({lastSuccessAt:sql`clock_timestamp()`,lastError:null,searchIndexStatus:'DEGRADED',updatedAt:sql`clock_timestamp()`})
        .where(eq(legalCorpusSyncState.collection,collection));
      await this.lockPromotionFence(tx,collection,input.leaseOwner);
      return {status:'PROMOTED',snapshotId,previousSnapshotId:base.id,provisionCount,actCount:CYRIS_CORE_STATUTES.length,
        versionCount:headers.length,normalizedSha256,validationErrors:[]};
    });
  }

  private async readDatedEditionHeaders(tx:CorpusTransaction,snapshotId:string):Promise<readonly DatedCorpusEdition[]>{
    const limit=MAX_OFFICIAL_EDITION_HEADERS*CYRIS_CORE_STATUTES.length;
    const headers=await tx.selectDistinct({
      act:legalCorpusProvisions.act,versionUri:legalCorpusProvisions.versionUri,effectiveFrom:legalCorpusProvisions.effectiveFrom,
      effectiveTo:legalCorpusProvisions.effectiveTo,versionType:legalCorpusProvisions.versionType,sourceChannel:legalCorpusProvisions.sourceChannel,
      repealed:legalCorpusProvisions.repealed,repealDate:legalCorpusProvisions.repealDate,
    }).from(legalCorpusProvisions).where(eq(legalCorpusProvisions.snapshotId,snapshotId))
      .orderBy(asc(legalCorpusProvisions.act),asc(legalCorpusProvisions.effectiveFrom),asc(legalCorpusProvisions.versionUri)).limit(limit+1);
    if(headers.length>limit)throw Error('Dated snapshot exceeds its edition-header limit');
    return headers;
  }

  /**
   * Authoritatively fetches specific provision IDs from an immutable snapshot by primary key
   * while enforcing decision-date effectiveness and SHA-256 text integrity.
   */
  async fetchAuthoritativeProvisionsByIds(input: {
    readonly snapshotId: string;
    readonly ids: readonly string[];
    readonly decisionDate: string;
    readonly collection: LegalCollectionKind;
    readonly includeRepealed?: boolean;
  }): Promise<readonly NormalizedLegalProvision[]> {
    if (input.ids.length === 0) return [];
    const decisionDate = LegalDateSchema.parse(input.decisionDate);
    const rows = await this.db
      .select()
      .from(legalCorpusProvisions)
      .where(
        and(
          eq(legalCorpusProvisions.snapshotId, input.snapshotId),
          eq(legalCorpusProvisions.collection, input.collection),
          inArray(legalCorpusProvisions.id, [...input.ids]),
          sql`exists (select 1 from ${legalCorpusSnapshots}
            where ${legalCorpusSnapshots.id}=${legalCorpusProvisions.snapshotId}
              and (${legalCorpusSnapshots.scopeDate} is null or ${legalCorpusSnapshots.scopeDate}=${decisionDate}::date))`,
        ),
      );

    const byId = new Map<string, NormalizedLegalProvision>();
    for (const row of rows) {
      const mapped = mapProvisionRow(row);
      const digest = createHash('sha256').update(mapped.text).digest('hex');
      if (digest !== mapped.sha256) continue;
      if (!isEffectiveOnDecisionDate(mapped, decisionDate, input.includeRepealed ?? false)) {
        continue;
      }
      byId.set(mapped.id, mapped);
    }

    // Preserve Typesense ranking order
    const ordered: NormalizedLegalProvision[] = [];
    for (const id of input.ids) {
      const hit = byId.get(id);
      if (hit) ordered.push(hit);
    }
    return ordered;
  }

  /** A delayed query failure must not downgrade an index already repaired for another snapshot. */
  async markSearchQueryDegraded(collection:LegalCollectionKind, snapshotId:string):Promise<void>{
    await this.db.update(legalCorpusSyncState).set({
      searchIndexStatus:'DEGRADED',
      searchIndexLastError:'Legal corpus index query failed',
      updatedAt:new Date(),
    }).where(and(
      eq(legalCorpusSyncState.collection,collection),
      eq(legalCorpusSyncState.searchIndexStatus,'READY'),
      eq(legalCorpusSyncState.searchIndexSyncedSnapshotId,snapshotId),
    ));
  }

  /**
   * Lightweight read-only lookup for hot-path hybrid search routing.
   * Performs ZERO DB writes, ZERO table-size scans, and ZERO full-snapshot counts.
   */
  async getSearchReadiness(collection: LegalCollectionKind): Promise<{
    readonly activeSnapshotId: string | null;
    readonly activeSnapshotActivatedAt: string | null;
    readonly searchIndexStatus: SearchIndexStatus;
    readonly inSyncWithActive: boolean;
    readonly scopeDate: string | null;
  }> {
    const [active, stateRows] = await Promise.all([
      this.getActiveSnapshot(collection),
      this.db
        .select({
          searchIndexStatus: legalCorpusSyncState.searchIndexStatus,
          syncedSnapshotId: legalCorpusSyncState.searchIndexSyncedSnapshotId,
        })
        .from(legalCorpusSyncState)
        .where(eq(legalCorpusSyncState.collection, collection))
        .limit(1),
    ]);
    const state = stateRows[0];
    return {
      activeSnapshotId: active?.id ?? null,
      activeSnapshotActivatedAt: active?.activatedAt?.toISOString() ?? null,
      scopeDate: active?.scopeDate ?? null,
      searchIndexStatus: (state?.searchIndexStatus ?? 'UNAVAILABLE') as SearchIndexStatus,
      inSyncWithActive: Boolean(active && state?.syncedSnapshotId === active.id),
    };
  }

  /**
   * Returns all distinct Czech act numbers present in the active snapshot (for incremental expansion).
   */
  async getCoveredActs(collection: LegalCollectionKind): Promise<readonly string[]> {
    const active = await this.getActiveSnapshot(collection);
    if (!active) return [];
    const rows = await this.db
      .selectDistinct({ act: legalCorpusProvisions.act })
      .from(legalCorpusProvisions)
      .where(eq(legalCorpusProvisions.snapshotId, active.id));
    return rows.map((r) => r.act).sort();
  }

  /**
   * Lists distinct acts in the active snapshot with edition & provision counts for the legal browser.
   */
  async listCatalogActs(
    collection: LegalCollectionKind = 'CZ_STATUTE',
    q = '',
  ): Promise<{
    snapshotId: string | null;
    scopeDate: string | null;
    acts: Array<{
      act: string;
      actTitle: string;
      provisionCount: number;
      versionCount: number;
      effectiveFromMin: string;
      effectiveToMax: string | null;
      repealedCount: number;
    }>;
  }> {
    const active = await this.getActiveSnapshot(collection);
    if (!active) return { snapshotId: null, scopeDate: null, acts: [] };
    const terms = q.trim().split(/\s+/).filter(Boolean).slice(0, 6);
    const termFilters = terms.map(
      (t) =>
        sql`strpos(lower(concat_ws(' ', ${legalCorpusProvisions.act}, ${legalCorpusProvisions.actTitle})), lower(${t})) > 0`,
    );
    const rows = await this.db
      .select({
        act: legalCorpusProvisions.act,
        actTitle: sql<string>`max(${legalCorpusProvisions.actTitle})`,
        provisionCount: sql<number>`count(*)::int`,
        versionCount: sql<number>`count(distinct ${legalCorpusProvisions.effectiveFrom})::int`,
        effectiveFromMin: sql<string>`min(${legalCorpusProvisions.effectiveFrom})::text`,
        effectiveToMax: sql<string | null>`max(${legalCorpusProvisions.effectiveTo})::text`,
        repealedCount: sql<number>`count(*) filter (where ${legalCorpusProvisions.repealed})::int`,
      })
      .from(legalCorpusProvisions)
      .where(
        and(
          eq(legalCorpusProvisions.snapshotId, active.id),
          eq(legalCorpusProvisions.collection, collection),
          ...termFilters,
        ),
      )
      .groupBy(legalCorpusProvisions.act)
      .orderBy(asc(legalCorpusProvisions.act))
      .limit(200);
    return {
      snapshotId: active.id,
      scopeDate: active.scopeDate ?? null,
      acts: rows.map((r) => ({
        act: r.act,
        actTitle: r.actTitle,
        provisionCount: Number(r.provisionCount),
        versionCount: Number(r.versionCount),
        effectiveFromMin: r.effectiveFromMin,
        effectiveToMax: r.effectiveToMax ?? null,
        repealedCount: Number(r.repealedCount),
      })),
    };
  }

  /**
   * Lists distinct historical versions/effective periods stored for one act in a snapshot.
   */
  async listActVersions(
    snapshotId: string,
    act: string,
    collection: LegalCollectionKind = 'CZ_STATUTE',
  ): Promise<
    Array<{
      versionUri: string;
      effectiveFrom: string;
      effectiveTo: string | null;
      versionType: string;
      repealed: boolean;
      repealDate: string | null;
      provisionCount: number;
    }>
  > {
    const rows = await this.db
      .select({
        versionUri: legalCorpusProvisions.versionUri,
        effectiveFrom: sql<string>`${legalCorpusProvisions.effectiveFrom}::text`,
        effectiveTo: sql<string | null>`${legalCorpusProvisions.effectiveTo}::text`,
        versionType: legalCorpusProvisions.versionType,
        repealed: sql<boolean>`bool_and(${legalCorpusProvisions.repealed})`,
        repealDate: sql<string | null>`max(${legalCorpusProvisions.repealDate})::text`,
        provisionCount: sql<number>`count(*)::int`,
      })
      .from(legalCorpusProvisions)
      .where(
        and(
          eq(legalCorpusProvisions.snapshotId, snapshotId),
          eq(legalCorpusProvisions.collection, collection),
          eq(legalCorpusProvisions.act, act),
        ),
      )
      .groupBy(
        legalCorpusProvisions.versionUri,
        legalCorpusProvisions.effectiveFrom,
        legalCorpusProvisions.effectiveTo,
        legalCorpusProvisions.versionType,
      )
      .orderBy(desc(legalCorpusProvisions.effectiveFrom), asc(legalCorpusProvisions.versionUri))
      .limit(100);
    return rows.map((r) => ({
      versionUri: r.versionUri,
      effectiveFrom: r.effectiveFrom,
      effectiveTo: r.effectiveTo ?? null,
      versionType: r.versionType,
      repealed: Boolean(r.repealed),
      repealDate: r.repealDate ?? null,
      provisionCount: Number(r.provisionCount),
    }));
  }

  /**
   * Reads SHA-256-verified provisions of an act effective on a specific date, ordered structurally.
   */
  async getActProvisions(input: {
    readonly snapshotId: string;
    readonly act: string;
    readonly asOf: string;
    readonly collection?: LegalCollectionKind;
    readonly q?: string;
    readonly limit?: number;
  }): Promise<{
    provisions: NormalizedLegalProvision[];
    hasMore: boolean;
  }> {
    const decisionDate = LegalDateSchema.parse(input.asOf);
    const collection = input.collection ?? 'CZ_STATUTE';
    const maxLimit = Math.max(1, Math.min(250, input.limit ?? 150));
    const terms = (input.q ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 6);
    const termFilters = terms.map(
      (t) =>
        sql`strpos(lower(concat_ws(' ', ${legalCorpusProvisions.provision}, ${legalCorpusProvisions.heading}, ${legalCorpusProvisions.text}, coalesce(${legalCorpusProvisions.hierarchyPath}, ''))), lower(${t})) > 0`,
    );
    const rows = await this.db
      .select()
      .from(legalCorpusProvisions)
      .where(
        and(
          eq(legalCorpusProvisions.snapshotId, input.snapshotId),
          eq(legalCorpusProvisions.collection, collection),
          eq(legalCorpusProvisions.act, input.act),
          lte(legalCorpusProvisions.effectiveFrom, decisionDate),
          or(
            isNull(legalCorpusProvisions.effectiveTo),
            gt(legalCorpusProvisions.effectiveTo, decisionDate),
          ),
          ...termFilters,
        ),
      )
      .orderBy(
        sql`coalesce(${legalCorpusProvisions.sortOrderHex}, '') asc`,
        asc(legalCorpusProvisions.provision),
        asc(legalCorpusProvisions.id),
      )
      .limit(maxLimit + 1);

    const hasMore = rows.length > maxLimit;
    const verified: NormalizedLegalProvision[] = [];
    for (const row of rows.slice(0, maxLimit)) {
      const mapped = mapProvisionRow(row);
      const digest = createHash('sha256').update(mapped.text).digest('hex');
      if (digest !== mapped.sha256) continue;
      verified.push(mapped);
    }
    return { provisions: verified, hasMore };
  }

  /**
   * Fetches two authoritative SHA-256-verified historical versions of one provision for comparison.
   */
  async getProvisionAtDates(input: {
    readonly snapshotId: string;
    readonly act: string;
    readonly provision: string;
    readonly fromDate: string;
    readonly toDate: string;
    readonly collection?: LegalCollectionKind;
  }): Promise<{
    from: NormalizedLegalProvision | null;
    to: NormalizedLegalProvision | null;
  }> {
    const fromDate = LegalDateSchema.parse(input.fromDate);
    const toDate = LegalDateSchema.parse(input.toDate);
    const collection = input.collection ?? 'CZ_STATUTE';
    const rows = await this.db
      .select()
      .from(legalCorpusProvisions)
      .where(
        and(
          eq(legalCorpusProvisions.snapshotId, input.snapshotId),
          eq(legalCorpusProvisions.collection, collection),
          eq(legalCorpusProvisions.act, input.act),
          eq(legalCorpusProvisions.provision, input.provision),
        ),
      )
      .orderBy(desc(legalCorpusProvisions.effectiveFrom))
      .limit(50);

    const verified = rows
      .map((row) => mapProvisionRow(row))
      .filter((m) => createHash('sha256').update(m.text).digest('hex') === m.sha256);

    const pick = (d: string) =>
      verified.find((v) => isEffectiveOnDecisionDate(v, d, true)) ?? null;
    return { from: pick(fromDate), to: pick(toDate) };
  }

  /**
   * Streams provisions of a snapshot in bounded keyset-paginated pages (O(N), no OFFSET drift)
   * without loading the full legal corpus into RAM.
   */
  async streamSnapshotProvisions(
    snapshotId: string,
    pageSize: number,
    onPage: (rows: readonly NormalizedLegalProvision[], pageIndex: number) => Promise<void>,
  ): Promise<number> {
    const limit = Math.max(10, Math.min(1000, pageSize));
    let lastAct: string | null = null;
    let lastId: string | null = null;
    let pageIndex = 0;
    let total = 0;

    while (true) {
      const cursorFilter =
        lastAct !== null && lastId !== null
          ? sql`(${legalCorpusProvisions.act}, ${legalCorpusProvisions.id}) > (${lastAct}, ${lastId}::uuid)`
          : undefined;

      const rows: (typeof legalCorpusProvisions.$inferSelect)[] = await this.db
        .select()
        .from(legalCorpusProvisions)
        .where(
          cursorFilter
            ? and(eq(legalCorpusProvisions.snapshotId, snapshotId), cursorFilter)
            : eq(legalCorpusProvisions.snapshotId, snapshotId),
        )
        .orderBy(asc(legalCorpusProvisions.act), asc(legalCorpusProvisions.id))
        .limit(limit);

      if (rows.length === 0) break;
      await onPage(rows.map(mapProvisionRow), pageIndex);
      total += rows.length;
      const tail = rows[rows.length - 1]!;
      lastAct = tail.act;
      lastId = tail.id;
      pageIndex += 1;
      if (rows.length < limit) break;
    }

    return total;
  }

  /**
   * Authoritative PostgreSQL decision-date query & full-text fallback search
   * over the active global snapshot (used directly when Typesense is unavailable).
   */
  async queryEffectiveProvisions(input: {
    readonly question: string;
    readonly decisionDate: string;
    readonly collection?: LegalCollectionKind;
    readonly maxResults?: number;
    readonly maxContextChars?: number;
    readonly includeRepealed?: boolean;
    /** Internal hybrid retrieval lane: return only explicit act+provision matches. */
    readonly exactOnly?: boolean;
  }): Promise<PersistentQueryResult> {
    const decisionDate = LegalDateSchema.parse(input.decisionDate);
    const collection: LegalCollectionKind = input.collection ?? 'CZ_STATUTE';
    const maxResults = Math.max(1, Math.min(10, input.maxResults ?? 5));
    const maxContextChars = Math.max(
      500,
      Math.min(30_000, input.maxContextChars ?? 30_000),
    );

    const active = await this.getActiveSnapshot(collection);
    if (!active) {
      return {
        snapshotId: null,
        snapshotActivatedAt: null,
        decisionDate,
        collection,
        provisions: [],
        totalCandidates: 0,
        failClosedReason: `No active global ${collection} corpus snapshot in PostgreSQL`,
      };
    }

    const coverage=active.scopeDate?{scopeDate:active.scopeDate}:{};
    if(active.scopeDate&&active.scopeDate!==decisionDate){
      return {
        ...coverage,
        snapshotId:active.id,snapshotActivatedAt:active.activatedAt?.toISOString()??null,decisionDate,collection,
        provisions:[],totalCandidates:0,failClosedReason:'The requested date is outside verified official corpus coverage',
      };
    }

    const parsedCitations = parseCzechLegalCitations(input.question);
    const queryTerms = [...new Set(tokenizeCzechLegalText(input.question))].slice(
      0,
      20,
    );

    if (parsedCitations.length === 0 && queryTerms.length === 0) {
      return {
        ...coverage,
        snapshotId: active.id,
        snapshotActivatedAt: active.activatedAt?.toISOString() ?? null,
        decisionDate,
        collection,
        provisions: [],
        totalCandidates: 0,
        failClosedReason:
          'Query lacks a specific legal term, statute number, or provision citation',
      };
    }

    const effectiveFilter = and(
      eq(legalCorpusProvisions.snapshotId, active.id),
      eq(legalCorpusProvisions.collection, collection),
      lte(legalCorpusProvisions.effectiveFrom, decisionDate),
      or(
        isNull(legalCorpusProvisions.effectiveTo),
        gt(legalCorpusProvisions.effectiveTo, decisionDate),
      ),
      ...(input.includeRepealed
        ? []
        : [
            or(
              eq(legalCorpusProvisions.repealed, false),
              gt(legalCorpusProvisions.repealDate, decisionDate),
            ),
          ]),
    );

    // Reserve a separate bounded lane for explicit act+provision references.
    // Lexical candidates sorted by act must never crowd out an exact citation.
    const exactConditions = [];
    const indexedConditions = [];
    for (const cit of parsedCitations) {
      if (cit.act && cit.provisionNumber) {
        const kind=cit.provisionKind==='PARAGRAF'?'§':cit.provisionKind==='CLANEK'?'[čc]l[.]?':'(?:§|[čc]l[.]?)';
        // Parser-derived numbers only; the regex is a SQL parameter, not SQL text.
        if(/^[0-9]+[a-z]{0,2}$/.test(cit.provisionNumber)){
          exactConditions.push(and(eq(legalCorpusProvisions.act,cit.act),
            sql`${legalCorpusProvisions.provision} ~* ${kind+'[[:space:]]*'+cit.provisionNumber+'(?![0-9a-z])'}`));
        }
      } else if (cit.act) {
        indexedConditions.push(eq(legalCorpusProvisions.act, cit.act));
      }
    }
    const rawWords = (
      input.question.toLocaleLowerCase('cs').match(/[\p{L}]{4,}/gu) ?? []
    ).slice(0, 6);
    const tsTerms = [
      ...new Set([
        ...parsedCitations.flatMap((c) => (c.provisionNumber ? [c.provisionNumber] : [])),
        ...rawWords,
        ...queryTerms.filter((t) => /^[a-z0-9]+$/i.test(t)),
      ]),
    ]
      .map((t) => t.replace(/[^a-z0-9\p{L}]/gu, ''))
      .filter((t) => t.length >= 2)
      .slice(0, 8);

    if (tsTerms.length > 0) {
      const orTsQuery = tsTerms.join(' | ');
      indexedConditions.push(
        sql`to_tsvector('simple', ${legalCorpusProvisions.act} || ' ' || ${legalCorpusProvisions.provision} || ' ' || ${legalCorpusProvisions.heading} || ' ' || ${legalCorpusProvisions.text}) @@ to_tsquery('simple', ${orTsQuery})`,
      );
    }

    const exactRows=exactConditions.length?await this.db.select().from(legalCorpusProvisions)
      .where(and(effectiveFilter,or(...exactConditions)))
      .orderBy(asc(legalCorpusProvisions.act),asc(legalCorpusProvisions.provision),asc(legalCorpusProvisions.id)).limit(120):[];
    const exactIds=new Set(exactRows.map(row=>row.id));
    const remaining=120-exactRows.length;
    const lexicalRows =
      !input.exactOnly && indexedConditions.length > 0 && remaining>0
        ? await this.db
            .select()
            .from(legalCorpusProvisions)
            .where(and(effectiveFilter, or(...indexedConditions),exactIds.size?notInArray(legalCorpusProvisions.id,[...exactIds]):undefined))
            .orderBy(
              asc(legalCorpusProvisions.act),
              asc(legalCorpusProvisions.provision),
              asc(legalCorpusProvisions.id),
            )
            .limit(remaining)
        : [];
    let candidateRows=[...exactRows,...lexicalRows];

    // Pass 2 (SECONDARY FALLBACK ONLY if GIN/btree returned 0 rows — e.g. inflected Czech stem)
    if (!input.exactOnly && candidateRows.length === 0 && queryTerms.length > 0) {
      const substringConditions = queryTerms.slice(0, 6).map((term) =>
        sql`strpos(lower(${legalCorpusProvisions.act} || ' ' || ${legalCorpusProvisions.provision} || ' ' || ${legalCorpusProvisions.heading} || ' ' || ${legalCorpusProvisions.text}), ${term}) > 0`,
      );
      candidateRows = await this.db
        .select()
        .from(legalCorpusProvisions)
        .where(and(effectiveFilter, or(...substringConditions)))
        .orderBy(
          asc(legalCorpusProvisions.act),
          asc(legalCorpusProvisions.provision),
          asc(legalCorpusProvisions.id),
        )
        .limit(120);
    }

    if (candidateRows.length === 0) {
      return {
        ...coverage,
        snapshotId: active.id,
        snapshotActivatedAt: active.activatedAt?.toISOString() ?? null,
        decisionDate,
        collection,
        provisions: [],
        totalCandidates: 0,
        failClosedReason: `Zero matching effective ${collection} provisions found on ${decisionDate}`,
      };
    }

    // Re-score deterministically with full Czech morphological & citation matcher + SHA-256 verification
    const scored: Array<{ readonly provision: NormalizedLegalProvision; readonly score: number }> = [];
    for (const row of candidateRows) {
      const prov = mapProvisionRow(row);
      const digest = createHash('sha256').update(prov.text).digest('hex');
      if (digest !== prov.sha256) {
        continue;
      }
      if (!isEffectiveOnDecisionDate(prov, decisionDate, input.includeRepealed ?? false)) {
        continue;
      }

      let score = 0;
      const provMatch = prov.provision.match(/(§|[čc]l\.?)\s*(\d+[a-z]{0,2})/i);
      const provKind = provMatch?.[1] === '§' ? 'PARAGRAF' : provMatch?.[1] ? 'CLANEK' : null;
      const provNum = provMatch?.[2]?.toLowerCase() ?? null;

      for (const cit of parsedCitations) {
        const numMatches =
          cit.provisionNumber !== null &&
          provNum === cit.provisionNumber &&
          (cit.provisionKind === null || provKind === cit.provisionKind);

        if (cit.act === prov.act && numMatches) {
          score += 30;
          if (cit.subsection && prov.text.includes(`(${cit.subsection})`)) score += 3;
        } else if (cit.act === null && numMatches) {
          score += 18;
          if (cit.subsection && prov.text.includes(`(${cit.subsection})`)) score += 3;
        } else if (cit.act === prov.act && cit.provisionNumber === null) {
          score += 8;
        }
      }

      const headingTokens = new Set(tokenizeCzechLegalText(`${prov.actTitle} ${prov.heading}`));
      const bodyTokens = new Set(
        tokenizeCzechLegalText(`${prov.act} ${prov.provision} ${prov.text}`),
      );
      for (const term of queryTerms) {
        if (headingTokens.has(term)) score += 4;
        else if (bodyTokens.has(term)) score += /^\d/.test(term) ? 5 : 2;
      }

      if (score > 0) {
        scored.push({ provision: prov, score });
      }
    }

    scored.sort((a, b) => {
      const exactDifference=Number(exactIds.has(b.provision.id))-Number(exactIds.has(a.provision.id));
      if(exactDifference)return exactDifference;
      if (b.score !== a.score) return b.score - a.score;
      if (a.provision.act !== b.provision.act) {
        return a.provision.act.localeCompare(b.provision.act);
      }
      return a.provision.provision.localeCompare(b.provision.provision);
    });

    const selected: NormalizedLegalProvision[] = [];
    let chars = 0;
    for (const item of scored) {
      if (selected.length >= maxResults) break;
      if (chars + item.provision.text.length > maxContextChars) continue;
      selected.push(item.provision);
      chars += item.provision.text.length;
    }

    return {
      ...coverage,
      snapshotId: active.id,
      snapshotActivatedAt: active.activatedAt?.toISOString() ?? null,
      decisionDate,
      collection,
      provisions: selected,
      totalCandidates: candidateRows.length,
      failClosedReason:
        selected.length === 0
          ? `Zero matching effective ${collection} provisions within context budget on ${decisionDate}`
          : null,
    };
  }

  /**
   * Produces the full measurable operational & administrative diagnostics snapshot
   * for future CYRIS admin UI, health monitoring, and release verification.
   */
  async getDiagnostics(
    collection: LegalCollectionKind = 'CZ_STATUTE',
    options?: {
      readonly maxAgeHours?: number;
      readonly totalCatalogActsKnown?: number | null;
      readonly now?: Date;
    },
  ): Promise<CorpusAdminDiagnostics> {
    await this.ensureSyncState(collection);
    const now = options?.now ?? new Date();
    const maxAgeHours = options?.maxAgeHours ?? 72;

    const [state] = await this.db
      .select()
      .from(legalCorpusSyncState)
      .where(eq(legalCorpusSyncState.collection, collection))
      .limit(1);

    const active = await this.getActiveSnapshot(collection);

    const [latestJob] = await this.db
      .select()
      .from(legalCorpusSyncJobs)
      .where(eq(legalCorpusSyncJobs.collection, collection))
      .orderBy(desc(legalCorpusSyncJobs.updatedAt))
      .limit(1);

    let coveredActs: string[] = [];
    let repealedProvisions = 0;
    if (active) {
      const actRows = await this.db
        .selectDistinct({ act: legalCorpusProvisions.act })
        .from(legalCorpusProvisions)
        .where(eq(legalCorpusProvisions.snapshotId, active.id));
      coveredActs = actRows.map((r) => r.act).sort();

      const [repRow] = await this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(legalCorpusProvisions)
        .where(
          and(
            eq(legalCorpusProvisions.snapshotId, active.id),
            eq(legalCorpusProvisions.repealed, true),
          ),
        );
      repealedProvisions = repRow?.count ?? 0;
    }

    const coveredSet = new Set(coveredActs);
    const coveredCore = CYRIS_CORE_STATUTES.filter((a) => coveredSet.has(a));
    const missingCore = CYRIS_CORE_STATUTES.filter((a) => !coveredSet.has(a));
    const coreCoveragePercent = Math.round(
      (coveredCore.length / CYRIS_CORE_STATUTES.length) * 100,
    );

    const refTime = active?.activatedAt ?? active?.createdAt ?? null;
    const ageHours = refTime
      ? Number((Math.max(0, now.getTime() - refTime.getTime()) / 3_600_000).toFixed(2))
      : null;
    const stale = ageHours === null || ageHours > maxAgeHours;

    const leaseActive = Boolean(
      state?.leaseOwner &&
        state?.leaseExpiresAt &&
        state.leaseExpiresAt.getTime() > now.getTime(),
    );

    let syncStatus: CorpusAdminDiagnostics['syncStatus'] = 'IDLE';
    if (state?.paused) syncStatus = 'PAUSED';
    else if (leaseActive || latestJob?.status === 'RUNNING') syncStatus = 'RUNNING';
    else if (state?.lastError || latestJob?.status === 'FAILED') syncStatus = 'FAILED';
    else if (stale) syncStatus = 'STALE';

    // Measure actual PostgreSQL table disk footprints
    const sizeRows = await this.db.execute(sql`
      SELECT
        pg_total_relation_size('legal_corpus_snapshots')::bigint AS snapshots_bytes,
        pg_total_relation_size('legal_corpus_provisions')::bigint AS provisions_bytes,
        pg_total_relation_size('legal_corpus_staged_batches')::bigint AS staging_bytes
    `);
    const sizeRec = (sizeRows[0] ?? {}) as Record<string, unknown>;
    const snapshotsTable = Number(sizeRec['snapshots_bytes'] ?? 0);
    const provisionsTable = Number(sizeRec['provisions_bytes'] ?? 0);
    const stagingTable = Number(sizeRec['staging_bytes'] ?? 0);

    const catalogTotal = options?.totalCatalogActsKnown ?? null;
    const fullCorpusCoveragePercent =
      catalogTotal && catalogTotal > 0
        ? Number(((coveredActs.length / catalogTotal) * 100).toFixed(2))
        : null;

    return {
      collection,
      syncStatus,
      paused: state?.paused ?? false,
      pauseReason: state?.pauseReason ?? null,
      lease: {
        owner: state?.leaseOwner ?? null,
        active: leaseActive,
        acquiredAt: state?.leaseAcquiredAt?.toISOString() ?? null,
        expiresAt: state?.leaseExpiresAt?.toISOString() ?? null,
      },
      lastSuccessAt: state?.lastSuccessAt?.toISOString() ?? null,
      lastFullRefreshAt:typeof state?.metricsJson?.lastFullRefreshAt==='string'&&Number.isFinite(Date.parse(state.metricsJson.lastFullRefreshAt))?state.metricsJson.lastFullRefreshAt:null,
      lastAttemptAt: state?.lastAttemptAt?.toISOString() ?? null,
      lastError: state?.lastError ?? null,
      activeSnapshot: active
        ? {
            id: active.id,
            sourceChannel: active.sourceChannel,
            rawSha256: active.rawSha256,
            normalizedSha256: active.normalizedSha256,
            activatedAt: active.activatedAt?.toISOString() ?? null,
            ageHours: ageHours ?? 0,
            stale,
            scopeDate: active.scopeDate,
          }
        : null,
      counts: {
        acts: active?.actCount ?? 0,
        provisions: active?.provisionCount ?? 0,
        versions: active?.versionCount ?? 0,
        repealedProvisions,
      },
      importProgress: latestJob
        ? {
            jobId: latestJob.id,
            mode: latestJob.mode as SyncJobMode,
            status: latestJob.status as SyncJobStatus,
            totalActs: latestJob.totalActs,
            completedActCount: latestJob.completedActCount,
            percentComplete:
              latestJob.totalActs > 0
                ? Math.min(
                    100,
                    Math.round((latestJob.completedActCount / latestJob.totalActs) * 100),
                  )
                : latestJob.status === 'COMPLETED'
                  ? 100
                  : 0,
            stagedProvisionsCount: latestJob.stagedProvisionsCount,
            failedActs: latestJob.failedActsJson ?? {},
            startedAt: latestJob.startedAt.toISOString(),
            updatedAt: latestJob.updatedAt.toISOString(),
            lastError: latestJob.lastError ?? null,
          }
        : null,
      coverage: {
        coveredCoreStatutes: coveredCore,
        missingCoreStatutes: missingCore,
        coreCoveragePercent,
        totalCatalogActsKnown: catalogTotal,
        fullCorpusCoveragePercent,
      },
      sourceStatuses: (state?.sourceStatusesJson ?? []) as SourceAvailabilityStatus[],
      searchIndex: {
        status: (state?.searchIndexStatus ?? 'UNAVAILABLE') as SearchIndexStatus,
        syncedSnapshotId: state?.searchIndexSyncedSnapshotId ?? null,
        inSyncWithActive: Boolean(
          active && state?.searchIndexSyncedSnapshotId === active.id,
        ),
        lastSyncAt: state?.searchIndexLastSyncAt?.toISOString() ?? null,
        lastError: state?.searchIndexLastError ?? null,
      },
      storageBytes: {
        snapshotsTable,
        provisionsTable,
        stagingTable,
        totalBytes: snapshotsTable + provisionsTable + stagingTable,
      },
    };
  }
}
