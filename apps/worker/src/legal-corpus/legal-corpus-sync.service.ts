import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Client as TypesenseClient } from 'typesense';
import { loadConfig } from '@cyris/config';
import type { LegalCorpusFailureCode } from '@cyris/contracts';
import {
  CYRIS_CORE_STATUTES,
  EsbirkaParseError,
  EsbirkaSparqlAdapter,
  getDbClient,
  LegalCorpusTypesenseIndexer,
  LegalCorpusPromotionFenceError,
  OfficialSourcePolicyError,
  PostgresLegalCorpusRepository,
  streamEsbirkaOpenDataActCatalog,
  type CorpusAdminDiagnostics,
  type CyrisDatabase,
  type LegalCollectionKind,
  type LegalCorpusSourceProvider,
  type PersistentPromotionResult,
  type PersistentRollbackResult,
  type SyncJobMode,
  type TypesenseLegalCorpusClient,
  type TypesenseSyncSummary,
} from '@cyris/db';
import { DrainableWork } from '../drainable-work.js';
import {fetchOfficialActCatalog,planAutomaticExpansion,AUTOMATIC_ACT_LIMIT,type OfficialCatalog} from './automatic-catalog.js';

export const LEGAL_CORPUS_SYNC_OPTIONS = Symbol('LEGAL_CORPUS_SYNC_OPTIONS');

export interface LegalCorpusSyncWorkerOptions {
  readonly db?: CyrisDatabase;
  readonly provider?: LegalCorpusSourceProvider;
  readonly typesenseClient?: TypesenseLegalCorpusClient | null;
  readonly workerId?: string;
  readonly leaseMs?: number;
  readonly coreActs?: readonly string[];
  /** Optional inter-act pacing delay in ms to prevent starving live CYRIS / DGX Spark workloads. */
  readonly pacingDelayMs?: number;
  /** Maximum additional acts to expand per FULL_CORPUS incremental wave. */
  readonly maxExpansionActsPerWave?: number;
  readonly typesenseCollectionName?: string;
  readonly catalogLoader?: (signal:AbortSignal)=>Promise<OfficialCatalog>;
}

export interface LegalCorpusSyncRunResult {
  readonly status:
    | 'PROMOTED'
    | 'UNCHANGED'
    | 'PAUSED'
    | 'SKIPPED_LOCKED'
    | 'SKIPPED_NO_REQUEST'
    | 'LEASE_LOST'
    | 'SOURCE_UNAVAILABLE'
    | 'PARTIAL_FAILED'
    | 'REJECTED';
  readonly jobId: string | null;
  readonly resumed: boolean;
  readonly mode: SyncJobMode;
  readonly promotion: PersistentPromotionResult | null;
  readonly typesenseSync: TypesenseSyncSummary | null;
  readonly completedActs: readonly string[];
  readonly failedActs: Record<string, string>;
  readonly durationMs: number;
  readonly peakHeapMb: number;
  readonly message: string;
}

function classifyActFailure(error: unknown): LegalCorpusFailureCode {
  if (error instanceof OfficialSourcePolicyError) {
    if (error.code === 'PAYLOAD_TOO_LARGE' || error.code === 'DECOMPRESSION_LIMIT_EXCEEDED') return 'SOURCE_LIMIT';
    if (error.code === 'HTTP_STATUS_ERROR') return 'SOURCE_UNAVAILABLE';
    return 'SOURCE_RESPONSE';
  }
  if (error instanceof Error && ['AbortError', 'TimeoutError'].includes(error.name)) return 'SOURCE_UNAVAILABLE';
  return error instanceof EsbirkaParseError ? 'SOURCE_RESPONSE' : 'PROCESSING_FAILED';
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Background worker service responsible for automated, bounded, crash-resumable
 * synchronization of the central versioned Czech legal corpus (`legal_corpus_*` tables)
 * and zero-downtime Typesense index refresh with safe PostgreSQL fallback.
 */
@Injectable()
export class LegalCorpusSyncWorkerService {
  private readonly logger = new Logger('LegalCorpusSyncWorker');
  private readonly work = new DrainableWork<LegalCorpusSyncRunResult | null>();
  private readonly workerId: string;
  private readonly leaseMs: number;
  private readonly coreActs: readonly string[];
  private readonly pacingDelayMs: number;
  private readonly maxExpansionActsPerWave: number;
  private readonly typesenseCollectionName?: string;
  private readonly customDb?: CyrisDatabase;
  private readonly customProvider?: LegalCorpusSourceProvider;
  private readonly customTypesense?: TypesenseLegalCorpusClient | null;
  private readonly catalogLoader:(signal:AbortSignal)=>Promise<OfficialCatalog>;
  private stopping = false;
  private abortController: AbortController | null = null;

  constructor(
    @Optional()
    @Inject(LEGAL_CORPUS_SYNC_OPTIONS)
    options?: LegalCorpusSyncWorkerOptions,
  ) {
    this.customDb = options?.db;
    this.customProvider = options?.provider;
    this.customTypesense = options?.typesenseClient;
    this.workerId =
      options?.workerId ??
      `worker-${process.pid}-${randomUUID().slice(0, 8)}`;
    this.leaseMs = options?.leaseMs ?? 120_000;
    this.coreActs = options?.coreActs ?? CYRIS_CORE_STATUTES;
    this.pacingDelayMs = options?.pacingDelayMs ?? 150;
    this.maxExpansionActsPerWave = options?.maxExpansionActsPerWave ?? 25;
    this.typesenseCollectionName = options?.typesenseCollectionName;
    this.catalogLoader=options?.catalogLoader??(signal=>fetchOfficialActCatalog({signal}));
  }

  private getRepository(): PostgresLegalCorpusRepository {
    if (this.customDb) {
      return new PostgresLegalCorpusRepository(this.customDb);
    }
    const config = loadConfig();
    return new PostgresLegalCorpusRepository(
      getDbClient({ url: config.DATABASE_URL }),
    );
  }

  private getProvider(): LegalCorpusSourceProvider {
    if (this.customProvider) return this.customProvider;
    return new EsbirkaSparqlAdapter();
  }

  private getTypesenseClient(): TypesenseLegalCorpusClient | null {
    if (this.customTypesense !== undefined) return this.customTypesense;
    try {
      const config = loadConfig();
      return new TypesenseClient({
        nodes: [
          {
            host: config.TYPESENSE_HOST,
            port: config.TYPESENSE_PORT,
            protocol: 'http',
          },
        ],
        apiKey: config.TYPESENSE_API_KEY,
        connectionTimeoutSeconds: 5,
      }) as unknown as TypesenseLegalCorpusClient;
    } catch {
      return null;
    }
  }

  /**
   * Periodic worker tick (guarded by DrainableWork):
   * 1. Bootstraps core Czech statutes automatically if no active corpus exists yet.
   * 2. Repairs Typesense index (under distributed lease) if out of sync OR degraded/unavailable.
   * 3. Runs bounded refresh if active corpus exceeds `maxAgeHours` (default 24h).
   */
  async tick(options?: {
    readonly maxAgeHours?: number;
    readonly expansionCatalogPath?: string;
    readonly onlyQueued?: boolean;
  }): Promise<LegalCorpusSyncRunResult | null> {
    if (this.stopping) return null;
    return this.work.run(async () => {
      const repo = this.getRepository();
      if(await repo.hasQueuedDatedBootstrap())return this.executeSync({onlyQueued:true});
      if(options?.onlyQueued)return null;
      const diag = await repo.getDiagnostics('CZ_STATUTE', {
        maxAgeHours: options?.maxAgeHours ?? 24,
      });

      if (diag.paused) {
        return {
          status: 'PAUSED',
          jobId: diag.importProgress?.jobId ?? null,
          resumed: false,
          mode: 'CORE_BOOTSTRAP',
          promotion: null,
          typesenseSync: null,
          completedActs: [],
          failedActs: {},
          durationMs: 0,
          peakHeapMb: Number((process.memoryUsage().heapUsed / 1_048_576).toFixed(2)),
          message: `Sync paused: ${diag.pauseReason ?? 'operator request'}`,
        };
      }

      // The scheduler can repair the index for a dated snapshot without treating
      // its one-date coverage as authority to refresh or expand the corpus.
      if(diag.activeSnapshot?.scopeDate){
        await this.repairSearchIndex(repo,diag);
        return null;
      }

      const covered=await repo.getCoveredActs('CZ_STATUTE');
      const coreReady=this.coreActs.every(act=>covered.includes(act));
      const existing=[...new Set([...this.coreActs,...covered])].sort();
      // Never replace an expanded snapshot with the core-only subset.
      if(existing.length>AUTOMATIC_ACT_LIMIT){
        await repo.recordAutomaticCatalogProgress({state:'CAPACITY_LIMIT',supportedActs:null,rawRecords:null,sha256:null});
        return null;
      }
      if(!coreReady){
        return this.executeSync({mode:diag.activeSnapshot?'INCREMENTAL':'CORE_BOOTSTRAP',acts:existing});
      }
      // Expansion is not a refresh of existing statutes. A due full refresh
      // takes precedence, including over a resumed expansion, so continuous
      // catalog growth cannot indefinitely postpone checking current law.
      const lastFullRefresh=diag.lastFullRefreshAt?Date.parse(diag.lastFullRefreshAt):0;
      const refreshDue=!lastFullRefresh||Date.now()-lastFullRefresh>=(options?.maxAgeHours??24)*3600000;
      if(refreshDue){
        return this.executeSync({mode:'INCREMENTAL',acts:existing});
      }
      // An interrupted expansion must resume its exact persisted request, even if the catalog changes.
      const pending=await repo.getPendingExpansionActs('CZ_STATUTE');
      if(pending&&pending.length<=5&&pending.every(act=>!existing.includes(act))&&existing.length+pending.length<=AUTOMATIC_ACT_LIMIT){
        return this.executeSync({mode:'FULL_CORPUS',acts:pending,appendToActive:true});
      }
      await this.repairSearchIndex(repo,diag);
      // Automatic discovery does not require the administrator to supply a local file.
      // Keep local-file ingestion for explicitly configured offline mirrors.
      if(options?.expansionCatalogPath)return this.executeCatalogExpansionWave(options.expansionCatalogPath);
      if(existing.length<AUTOMATIC_ACT_LIMIT){
        const controller=new AbortController();
        this.abortController=controller;
        let catalog:OfficialCatalog|null=null;
        try{
          catalog=await this.catalogLoader(controller.signal);
        }catch{
          if(!controller.signal.aborted)await repo.recordAutomaticCatalogProgress({state:'SOURCE_UNAVAILABLE',supportedActs:null,rawRecords:null,sha256:null});
        }finally{if(this.abortController===controller)this.abortController=null;}
        if(this.stopping||controller.signal.aborted)return null;
        if(catalog){
          const plan=planAutomaticExpansion(this.coreActs,covered,catalog.acts);
          const progress={supportedActs:catalog.acts.length,rawRecords:catalog.rawRecords,sha256:catalog.sha256};
          if(plan.newActs.length){
            const result=await this.executeSync({mode:'FULL_CORPUS',acts:plan.newActs,appendToActive:true});
            await repo.recordAutomaticCatalogProgress({...progress,state:result.status==='PROMOTED'||result.status==='UNCHANGED'?'PARTIAL':'IMPORT_PENDING'});
            return result;
          }
          await repo.recordAutomaticCatalogProgress({...progress,state:plan.capacityLimited?'CAPACITY_LIMIT':'CATALOG_COVERED'});
        }
      }else{
        await repo.recordAutomaticCatalogProgress({state:'CAPACITY_LIMIT',supportedActs:null,rawRecords:null,sha256:null});
      }
      return null;
    }, null);
  }

  private async repairSearchIndex(repo:PostgresLegalCorpusRepository,diag:CorpusAdminDiagnostics):Promise<void>{
    if(!diag.activeSnapshot||(diag.searchIndex.inSyncWithActive&&diag.searchIndex.status==='READY'))return;
    const lease=await repo.acquireSyncLease('CZ_STATUTE',this.workerId,this.leaseMs);
    if(!lease.acquired)return;
    try{
      const indexer=new LegalCorpusTypesenseIndexer(repo,this.getTypesenseClient(),{collectionName:this.typesenseCollectionName});
      await indexer.syncActiveSnapshot('CZ_STATUTE',{leaseOwner:this.workerId,leaseMs:this.leaseMs});
    }finally{await repo.releaseSyncLease('CZ_STATUTE',this.workerId);}
  }

  /**
   * Streams `002PravniAkt.json.gz` (or `.json`) with bounded memory to discover
   * the next wave of Czech statutes beyond already-covered acts and runs a bounded sync wave.
   */
  async runCatalogExpansionWave(
    catalogFilePath: string,
    options?: {
      readonly skipItems?: number;
      readonly maxNewActs?: number;
    },
  ): Promise<LegalCorpusSyncRunResult> {
    const res = await this.work.run(
      () => this.executeCatalogExpansionWave(catalogFilePath, options),
      null,
    );
    return (
      res ?? {
        status: 'PAUSED',
        jobId: null,
        resumed: false,
        mode: 'FULL_CORPUS',
        promotion: null,
        typesenseSync: null,
        completedActs: [],
        failedActs: {},
        durationMs: 0,
        peakHeapMb: Number((process.memoryUsage().heapUsed / 1_048_576).toFixed(2)),
        message: 'Worker is stopping',
      }
    );
  }

  private async executeCatalogExpansionWave(
    catalogFilePath: string,
    options?: {
      readonly skipItems?: number;
      readonly maxNewActs?: number;
    },
  ): Promise<LegalCorpusSyncRunResult> {
    const repo = this.getRepository();
    const existingCovered=await repo.getCoveredActs('CZ_STATUTE');
    const discovered=new Set<string>();
    const controller=new AbortController();
    this.abortController=controller;
    try{
      const summary=await streamEsbirkaOpenDataActCatalog(catalogFilePath,batch=>{
        for(const entry of batch){
          if(entry.versionCount||entry.latestVersionIri)discovered.add(entry.act);
          if(discovered.size>100_000)throw Error('Catalog act limit exceeded');
        }
      },{batchSize:200,skipItems:options?.skipItems??0,maxInputBytes:24*1024*1024,maxDecompressedBytes:256*1024*1024,signal:controller.signal});
      if(!summary.completed||!discovered.size)throw Error('Incomplete or empty offline catalog');
    }finally{if(this.abortController===controller)this.abortController=null;}
    const plan=planAutomaticExpansion(this.coreActs,existingCovered,[...discovered]);
    const acts=[...new Set([...this.coreActs,...existingCovered,...plan.newActs.slice(0,Math.max(1,Math.min(5,options?.maxNewActs??this.maxExpansionActsPerWave)))])];
    if(acts.length>AUTOMATIC_ACT_LIMIT)throw Error('Automatic corpus capacity limit reached');
    return this.executeSync({mode:'FULL_CORPUS',acts});
  }

  /**
   * Public entrypoint guarded by DrainableWork so `stop()` drains cleanly before closing DB.
   */
  async runSync(input?: {
    readonly collection?: LegalCollectionKind;
    readonly mode?: Exclude<SyncJobMode,'DATED_BOOTSTRAP'>;
    readonly acts?: readonly string[];
    readonly versionDates?: readonly string[];
    readonly forceNewJob?: boolean;
  }): Promise<LegalCorpusSyncRunResult> {
    const res = await this.work.run(() => this.executeSync(input), null);
    return (
      res ?? {
        status: 'PAUSED',
        jobId: null,
        resumed: false,
        mode: input?.mode ?? 'CORE_BOOTSTRAP',
        promotion: null,
        typesenseSync: null,
        completedActs: [],
        failedActs: {},
        durationMs: 0,
        peakHeapMb: Number((process.memoryUsage().heapUsed / 1_048_576).toFixed(2)),
        message: 'Worker is stopping',
      }
    );
  }

  private async executeSync(input?: {
    readonly collection?: LegalCollectionKind;
    readonly mode?: Exclude<SyncJobMode,'DATED_BOOTSTRAP'>;
    readonly acts?: readonly string[];
    readonly versionDates?: readonly string[];
    readonly forceNewJob?: boolean;
    readonly appendToActive?:boolean;
    readonly onlyQueued?:boolean;
  }): Promise<LegalCorpusSyncRunResult> {
    const startedAt = Date.now();
    const collection: LegalCollectionKind = input?.collection ?? 'CZ_STATUTE';
    const regularMode = input?.mode ?? 'CORE_BOOTSTRAP';
    let mode: SyncJobMode = regularMode;
    let requestedActs = [...new Set(input?.acts ?? this.coreActs)].sort();

    const repo = this.getRepository();
    const provider = this.getProvider();
    let peakHeapBytes = process.memoryUsage().heapUsed;
    const sampleHeap = () => {
      const used = process.memoryUsage().heapUsed;
      if (used > peakHeapBytes) peakHeapBytes = used;
    };

    const lease = await repo.acquireSyncLease(
      collection,
      this.workerId,
      this.leaseMs,
    );
    if (!lease.acquired) {
      return {
        status: lease.reason === 'PAUSED' ? 'PAUSED' : 'SKIPPED_LOCKED',
        jobId: null,
        resumed: false,
        mode,
        promotion: null,
        typesenseSync: null,
        completedActs: [],
        failedActs: {},
        durationMs: Date.now() - startedAt,
        peakHeapMb: Number((peakHeapBytes / 1_048_576).toFixed(2)),
        message:
          lease.reason === 'PAUSED'
            ? 'Legal corpus synchronization is paused'
            : `Sync lease currently held by ${lease.holder ?? 'another worker'}`,
      };
    }

    const controller = new AbortController();
    this.abortController = controller;
    let lastError: string | null = null;
    let preservePromotionMetrics = false;
    let scopedJob: Awaited<ReturnType<PostgresLegalCorpusRepository['claimDatedBootstrap']>>=null;

    try {
      // Recheck the queued request after acquiring the collection lease to close the scheduling race.
      if(collection==='CZ_STATUTE')scopedJob=await repo.claimDatedBootstrap(this.workerId);
      if(input?.onlyQueued&&!scopedJob){
        return {status:'SKIPPED_NO_REQUEST',jobId:null,resumed:false,mode,promotion:null,typesenseSync:null,completedActs:[],
          failedActs:{},durationMs:Date.now()-startedAt,peakHeapMb:Number((peakHeapBytes/1_048_576).toFixed(2)),message:'No dated bootstrap remains queued'};
      }
      const scopeDate=scopedJob?.job.scopeDate??null;
      if(scopedJob){
        mode='DATED_BOOTSTRAP';
        requestedActs=scopedJob.job.requestedActsJson;
        if(!scopeDate||provider.channel!==scopedJob.job.channel)throw Error('Dated bootstrap source or scope mismatch');
      }
      const append=!scopedJob&&input?.appendToActive;
      const appendBase=append?await repo.getActiveSnapshot(collection):null;
      if(append&&!appendBase)throw Error('Delta import requires an active base snapshot');
      if(appendBase){
        const covered=await repo.getCoveredActs(collection);
        if(requestedActs.some(act=>covered.includes(act))||covered.length+requestedActs.length>AUTOMATIC_ACT_LIMIT)throw Error('Delta request no longer fits active corpus coverage');
      }
      // 1. Official source availability check BEFORE mutating anything
      const sourceStatus = await provider.checkAvailability();
      await repo.recordSourceStatuses(
        collection,
        [sourceStatus],
        sourceStatus.available ? null : sourceStatus.message,
      );

      if (!sourceStatus.available) {
        lastError = `Official source unavailable: ${sourceStatus.message}`;
        if(scopedJob)await repo.failDatedBootstrap(scopedJob.job.id,this.workerId,'Official source unavailable for dated bootstrap');
        return {
          status: 'SOURCE_UNAVAILABLE',
          jobId: scopedJob?.job.id??null,
          resumed: scopedJob?.resumed??false,
          mode,
          promotion: null,
          typesenseSync: null,
          completedActs: [],
          failedActs: {},
          durationMs: Date.now() - startedAt,
          peakHeapMb: Number((peakHeapBytes / 1_048_576).toFixed(2)),
          message: lastError,
        };
      }

      // 2. Start or resume persisted checkpoint job
      const { job, resumed } = scopedJob??await repo.startOrResumeSyncJob({
        collection,
        channel: provider.channel,
        mode:regularMode,
        requestedActs,
        forceNew: input?.forceNewJob,
        leaseOwner:this.workerId,
      });

      const completed = new Set<string>(job.completedActsJson ?? []);
      const failedActs: Record<string, string> = { ...(job.failedActsJson ?? {}) };

      // 3. Bounded per-act streaming/staging loop with lease fencing & pause/shutdown checks
      for (let idx = 0; idx < requestedActs.length; idx++) {
        const act = requestedActs[idx]!;
        if (completed.has(act)) continue;

        if (this.stopping || controller.signal.aborted) {
          await repo.pauseOwnedSyncJob({collection,leaseOwner:this.workerId,jobId:job.id,reason:'Worker graceful shutdown requested',cursor:{lastActIndex:idx,act}});
          return {
            status: 'PAUSED',
            jobId: job.id,
            resumed,
            mode,
            promotion: null,
            typesenseSync: null,
            completedActs: [...completed],
            failedActs,
            durationMs: Date.now() - startedAt,
            peakHeapMb: Number((peakHeapBytes / 1_048_576).toFixed(2)),
            message: 'Sync paused cleanly for worker shutdown; checkpoint saved',
          };
        }

        if (await repo.isSyncPaused(collection)) {
          await repo.pauseOwnedSyncJob({collection,leaseOwner:this.workerId,jobId:job.id,reason:'Paused by operator',cursor:{lastActIndex:idx,act}});
          return {
            status: 'PAUSED',
            jobId: job.id,
            resumed,
            mode,
            promotion: null,
            typesenseSync: null,
            completedActs: [...completed],
            failedActs,
            durationMs: Date.now() - startedAt,
            peakHeapMb: Number((peakHeapBytes / 1_048_576).toFixed(2)),
            message: 'Sync paused by operator mid-run; checkpoint saved',
          };
        }

        const renewed = await repo.renewSyncLease(
          collection,
          this.workerId,
          this.leaseMs,
        );
        if (!renewed) {
          lastError = `Lost distributed sync lease for ${collection} before act ${act}; aborting fail-closed`;
          return {
            status: 'LEASE_LOST',
            jobId: job.id,
            resumed,
            mode,
            promotion: null,
            typesenseSync: null,
            completedActs: [...completed],
            failedActs,
            durationMs: Date.now() - startedAt,
            peakHeapMb: Number((peakHeapBytes / 1_048_576).toFixed(2)),
            message: lastError,
          };
        }

        try {
          const request = {
            acts: [act],
            ...(scopeDate?{effectiveOn:scopeDate}:{versionDates:input?.versionDates}),
          };
          const batch = await provider.fetchNormalizedBatch(request);
          sampleHeap();
          if(!batch.provisions.length||batch.provisions.some(p=>p.act!==act||p.collection!==collection))throw Error('Missing or mismatched official act content');

          if(this.stopping||controller.signal.aborted)throw new LegalCorpusPromotionFenceError('PAUSED');
          await repo.saveStagedActBatch({
            jobId: job.id,
            fence:{collection,leaseOwner:this.workerId},
            act,
            batchIndex: 0,
            rawSha256: batch.rawSha256,
            rawByteLength: batch.rawByteLength,
            provisions: batch.provisions,
            warnings: batch.warnings,
            markActCompleted: true,
            cursor: { lastCompletedAct: act, nextIndex: idx + 1 },
          });
          completed.add(act);
          delete failedActs[act];
        } catch (err) {
          // A late fetch must not write failure/checkpoint state belonging to a newer worker.
          if(err instanceof LegalCorpusPromotionFenceError||this.stopping||controller.signal.aborted||!await repo.renewSyncLease(collection,this.workerId,this.leaseMs)||await repo.isSyncPaused(collection)){
            const status=err instanceof LegalCorpusPromotionFenceError?err.reason:(this.stopping||controller.signal.aborted||await repo.isSyncPaused(collection)?'PAUSED':'LEASE_LOST');
            lastError=status==='PAUSED'?'Sync paused before staging commit':'Sync lease lost before staging commit';
            if(status==='PAUSED')await repo.pauseOwnedSyncJob({collection,leaseOwner:this.workerId,jobId:job.id,reason:lastError,cursor:{lastActIndex:idx,act}});
            return {status,jobId:job.id,resumed,mode,promotion:null,typesenseSync:null,completedActs:[...completed],failedActs,durationMs:Date.now()-startedAt,peakHeapMb:Number((peakHeapBytes/1_048_576).toFixed(2)),message:lastError};
          }
          const errMsg = err instanceof Error ? err.message : String(err);
          failedActs[act] = errMsg;
          try{
            await repo.failStagedAct({
              jobId:job.id,collection,leaseOwner:this.workerId,act,error:errMsg,
              cursor:{failedAct:act,failedIndex:idx,failureCode:classifyActFailure(err)},
            });
          }catch(fenceError){
            if(!(fenceError instanceof LegalCorpusPromotionFenceError))throw fenceError;
            lastError=fenceError.message;
            return {status:fenceError.reason,jobId:job.id,resumed,mode,promotion:null,typesenseSync:null,completedActs:[...completed],failedActs,durationMs:Date.now()-startedAt,peakHeapMb:Number((peakHeapBytes/1_048_576).toFixed(2)),message:lastError};
          }
          lastError = `Sync interrupted at act ${act}: ${errMsg}`;
          return {
            status: 'PARTIAL_FAILED',
            jobId: job.id,
            resumed,
            mode,
            promotion: null,
            typesenseSync: null,
            completedActs: [...completed],
            failedActs,
            durationMs: Date.now() - startedAt,
            peakHeapMb: Number((peakHeapBytes / 1_048_576).toFixed(2)),
            message: lastError,
          };
        }

        if (this.pacingDelayMs > 0 && idx < requestedActs.length - 1) {
          await sleepAbortable(this.pacingDelayMs, controller.signal);
        }
      }

      // Re-verify lease ownership immediately BEFORE atomic snapshot promotion (fencing!)
      const stillOwnsLease = await repo.renewSyncLease(
        collection,
        this.workerId,
        this.leaseMs,
      );
      if (!stillOwnsLease) {
        lastError = `Lost distributed sync lease for ${collection} before promotion; refusing split-brain promotion`;
        return {
          status: 'LEASE_LOST',
          jobId: job.id,
          resumed,
          mode,
          promotion: null,
          typesenseSync: null,
          completedActs: [...completed],
          failedActs,
          durationMs: Date.now() - startedAt,
          peakHeapMb: Number((peakHeapBytes / 1_048_576).toFixed(2)),
          message: lastError,
        };
      }

      // 4. Fail-closed validation & atomic promotion in PostgreSQL
      sampleHeap();
      let promotion:PersistentPromotionResult;
      try {
        promotion = await repo.validateAndPromoteJobSnapshot({
        jobId: job.id,
        collection,
        leaseOwner:this.workerId,
        appendToSnapshotId:appendBase?.id,
        channel: provider.channel,
        sourceEndpoint: provider.allowedHosts[0]
          ? `https://${provider.allowedHosts[0]}`
          : 'offline',
        metrics: {
          syncDurationMs: Date.now() - startedAt,
          peakHeapMb: Number((peakHeapBytes / 1_048_576).toFixed(2)),
          resumed,
          mode,
        },
      });
      } catch(error) {
        if(!(error instanceof LegalCorpusPromotionFenceError))throw error;
        if(error.reason==='PAUSED')await repo.pauseOwnedSyncJob({collection,leaseOwner:this.workerId,jobId:job.id,reason:error.message});
        lastError=error.message;
        return {status:error.reason,jobId:job.id,resumed,mode,promotion:null,typesenseSync:null,completedActs:[...completed],failedActs,durationMs:Date.now()-startedAt,peakHeapMb:Number((peakHeapBytes/1_048_576).toFixed(2)),message:error.message};
      }
      preservePromotionMetrics = promotion.status !== 'REJECTED';

      if (promotion.status === 'REJECTED') {
        lastError = `Snapshot validation failed: ${promotion.validationErrors.join('; ')}`;
        return {
          status: 'REJECTED',
          jobId: job.id,
          resumed,
          mode,
          promotion,
          typesenseSync: null,
          completedActs: [...completed],
          failedActs,
          durationMs: Date.now() - startedAt,
          peakHeapMb: Number((peakHeapBytes / 1_048_576).toFixed(2)),
          message: lastError,
        };
      }

      // Reclaim at most 25 duplicate old staging payloads per successful sync.
      // Maintenance cannot turn a successfully committed import into a failed one.
      try {
        if(await repo.renewSyncLease(collection,this.workerId,this.leaseMs)){
          const reclaimed=await repo.reclaimCompletedStagingPayloads(collection,this.workerId);
          if(reclaimed>0)this.logger.log(`Reclaimed ${reclaimed} completed legal staging payloads`);
        }
      }catch{
        this.logger.warn('Legal staging maintenance deferred; active corpus is unchanged');
      }

      // 5. Zero-downtime Typesense index sync (non-fatal on Typesense outage -> PG fallback stays active)
      const indexer = new LegalCorpusTypesenseIndexer(
        repo,
        this.getTypesenseClient(),
        { collectionName: this.typesenseCollectionName },
      );
      const typesenseSync = await indexer.syncActiveSnapshot(collection,{leaseOwner:this.workerId,leaseMs:this.leaseMs});
      sampleHeap();

      return {
        status: promotion.status,
        jobId: job.id,
        resumed,
        mode,
        promotion,
        typesenseSync,
        completedActs: [...completed],
        failedActs,
        durationMs: Date.now() - startedAt,
        peakHeapMb: Number((peakHeapBytes / 1_048_576).toFixed(2)),
        message:
          promotion.status === 'PROMOTED'
            ? `Promoted snapshot ${promotion.snapshotId} (${promotion.provisionCount} provisions across ${promotion.actCount} acts)`
            : `Corpus unchanged (active snapshot ${promotion.snapshotId})`,
      };
    } catch (unexpectedErr) {
      if(unexpectedErr instanceof LegalCorpusPromotionFenceError){
        lastError=unexpectedErr.message;
        return {status:unexpectedErr.reason,jobId:null,resumed:false,mode,promotion:null,typesenseSync:null,completedActs:[],failedActs:{},durationMs:Date.now()-startedAt,peakHeapMb:Number((peakHeapBytes/1_048_576).toFixed(2)),message:lastError};
      }
      lastError =
        unexpectedErr instanceof Error
          ? unexpectedErr.message
          : String(unexpectedErr);
      if(scopedJob){
        try{await repo.failDatedBootstrap(scopedJob.job.id,this.workerId,'Dated bootstrap could not complete');}
        catch(error){if(!(error instanceof LegalCorpusPromotionFenceError))throw error;}
      }
      throw unexpectedErr;
    } finally {
      if (this.abortController === controller) {
        this.abortController = null;
      }
      await repo.releaseSyncLease(collection, this.workerId, {
        lastError,
        activeJobId: null,
        ...(preservePromotionMetrics
          ? {}
          : {
              metrics: {
                lastRunDurationMs: Date.now() - startedAt,
                peakHeapMb: Number((peakHeapBytes / 1_048_576).toFixed(2)),
              },
            }),
      });
    }
  }

  async pause(
    reason: string,
    collection: LegalCollectionKind = 'CZ_STATUTE',
  ): Promise<void> {
    await this.getRepository().pauseSync(collection, reason);
  }

  async resume(collection: LegalCollectionKind = 'CZ_STATUTE'): Promise<void> {
    await this.getRepository().resumeSync(collection);
  }

  async rollback(
    collection: LegalCollectionKind = 'CZ_STATUTE',
  ): Promise<{
    readonly rollback: PersistentRollbackResult;
    readonly typesenseSync: TypesenseSyncSummary;
  }> {
    let result: {
      readonly rollback: PersistentRollbackResult;
      readonly typesenseSync: TypesenseSyncSummary;
    } | null = null;

    await this.work.run(async () => {
      const repo = this.getRepository();
      const lease = await repo.acquireSyncLease(
        collection,
        this.workerId,
        this.leaseMs,
      );
      if (!lease.acquired) {
        throw new Error(
          `Cannot rollback ${collection}: sync lease unavailable (${lease.reason})`,
        );
      }
      try {
        const rollback = await repo.rollbackActiveSnapshot(collection);
        const indexer = new LegalCorpusTypesenseIndexer(
          repo,
          this.getTypesenseClient(),
          { collectionName: this.typesenseCollectionName },
        );
        const typesenseSync = await indexer.syncActiveSnapshot(collection,{leaseOwner:this.workerId,leaseMs:this.leaseMs});
        result = { rollback, typesenseSync };
      } finally {
        await repo.releaseSyncLease(collection, this.workerId);
      }
      return null;
    }, null);

    if (!result) {
      throw new Error('Worker is stopping; rollback aborted');
    }
    return result;
  }

  async getDiagnostics(
    collection: LegalCollectionKind = 'CZ_STATUTE',
  ): Promise<CorpusAdminDiagnostics> {
    return this.getRepository().getDiagnostics(collection);
  }

  async stop(): Promise<void> {
    this.stopping = true;
    this.abortController?.abort();
    await this.work.close();
  }
}
