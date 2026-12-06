import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { eq, sql } from 'drizzle-orm';
import {
  closeDatabaseConnection,
  CYRIS_CORE_STATUTES,
  getDbClient,
  legalCorpusProvisions,
  legalCorpusSnapshots,
  legalCorpusStagedEditions,
  legalCorpusSyncJobs,
  legalCorpusSyncState,
  OFFICIAL_ESBIRKA_OPENDATA_HOSTS,
  OfficialSourcePolicyError,
  parseEsbirkaSparqlResponse,
  PostgresLegalCorpusRepository,
  type LegalCorpusSourceProvider,
  type NormalizedLegalProvision,
  type RawFetchedCorpusBatch,
  type SourceAvailabilityStatus,
  type TypesenseLegalCorpusClient,
} from '@cyris/db';
import { LegalCorpusSyncWorkerService } from './legal-corpus-sync.service.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_PATH = path.resolve(
  __dirname,
  '../../../../apps/api/src/modules/legal-corpus/fixtures/esbirka-sparql-real-samples.json',
);

// These suites delete global corpus tables. Never fall back to a normal runtime DATABASE_URL.
function verifiedIsolatedTestUrl(): string {
  const url=process.env['CYRIS_TEST_DATABASE_URL'];
  if (!url || process.env['CYRIS_TEST_DATABASE_ISOLATED'] !== 'true') return '';
  try {
    const parsed=new URL(url);
    return ['localhost','127.0.0.1','[::1]','::1'].includes(parsed.hostname) ? url : '';
  } catch { return ''; }
}
const TEST_DB_URL=verifiedIsolatedTestUrl();

async function loadRealProvisions(): Promise<readonly NormalizedLegalProvision[]> {
  const raw = JSON.parse(await readFile(FIXTURE_PATH, 'utf8')) as {
    sparql: unknown;
  };
  return parseEsbirkaSparqlResponse(raw.sparql, {
    capturedAt: '2026-12-01T13:00:00.000Z',
  }).provisions;
}

describe(
  'Worker Automatic Legal Corpus Sync — Restart Recovery, Concurrency Lease, Pause/Resume & Outage Resilience',
  { skip: TEST_DB_URL ? false : 'NOT RUN: explicit isolated disposable local database required' },
  () => {
    const db = getDbClient({ url: TEST_DB_URL });
    const repo = new PostgresLegalCorpusRepository(db);

    async function resetLegalCorpusTables() {
      await db
        .delete(legalCorpusSyncState)
        .where(eq(legalCorpusSyncState.collection, 'CZ_STATUTE'));
      await db
        .delete(legalCorpusSyncJobs)
        .where(eq(legalCorpusSyncJobs.collection, 'CZ_STATUTE'));
      await db
        .delete(legalCorpusSnapshots)
        .where(eq(legalCorpusSnapshots.collection, 'CZ_STATUTE'));
    }

    after(async () => {
      try {
        await resetLegalCorpusTables();
      } finally {
        await closeDatabaseConnection();
      }
    });

    it('restarts a date-scoped bootstrap and promotes complete edition staging without widening coverage', async () => {
      await resetLegalCorpusTables();
      const acts=[...CYRIS_CORE_STATUTES].sort();
      const scopeDate='2026-07-01';
      const sourceProvisions=await loadRealProvisions();
      const charter=sourceProvisions.filter(row=>row.act==='2/1993');
      const oldEdition=charter.filter(row=>row.effectiveFrom==='1999-01-01');
      const currentEdition=charter.filter(row=>row.effectiveFrom==='2021-10-01');
      const example=currentEdition[0]!;
      const legacy=await repo.startOrResumeSyncJob({collection:'CZ_STATUTE',channel:'ESBIRKA_SPARQL',mode:'CORE_BOOTSTRAP',requestedActs:acts});
      const enqueue=(date:string)=>db.transaction(tx=>repo.queueDatedBootstrap(tx,date));
      const placements=await Promise.all([enqueue(scopeDate),enqueue(scopeDate)]);
      const first=placements.find(item=>item.status==='QUEUED');
      assert.ok(first&&first.status==='QUEUED');
      assert.notEqual(first.reference,legacy.job.id);
      assert.deepEqual(placements.find(item=>item.status==='ALREADY_QUEUED'),{status:'ALREADY_QUEUED',reference:first.reference,scopeDate});
      assert.equal((await enqueue('2026-07-02')).status,'DIFFERENT_DATE_QUEUED');
      let available=false;
      let failOnce=true;
      const fetched:string[]=[];
      const provider:LegalCorpusSourceProvider={
        channel:'ESBIRKA_SPARQL',collection:'CZ_STATUTE',allowedHosts:OFFICIAL_ESBIRKA_OPENDATA_HOSTS,
        async checkAvailability(){return {channel:this.channel,collection:this.collection,available,checkedAt:new Date().toISOString(),latencyMs:1,endpoint:'https://opendata.eselpoint.gov.cz/sparql',message:'Isolated source fixture'};},
        async fetchNormalizedBatch(request){
          assert.equal((request as typeof request&{effectiveOn?:string}).effectiveOn,scopeDate);
          const [act]=request.acts;
          fetched.push(act!);
          if(failOnce&&act===acts[1]){failOnce=false;throw new Error('Isolated interrupted import');}
          const [number,year]=act!.split('/');
          const provision=act===example.act?example:{
            ...example,id:randomUUID(),act:act!,versionUri:`/eli/cz/sb/${year}/${number}/${example.effectiveFrom}`,provision:'§ 1',
          };
          return {channel:this.channel,collection:this.collection,endpoint:'https://opendata.eselpoint.gov.cz/sparql',fetchedAt:new Date().toISOString(),rawSha256:'c'.repeat(64),rawByteLength:100,warnings:[],provisions:[provision]};
        },
      };
      const makeWorker=(workerId:string)=>new LegalCorpusSyncWorkerService({db,provider,workerId,pacingDelayMs:0,typesenseClient:null});
      const outage=await makeWorker('dated-offline').tick({onlyQueued:true});
      assert.equal(outage?.status,'SOURCE_UNAVAILABLE');
      assert.equal(outage?.jobId,first.reference);
      assert.equal(await makeWorker('dated-idle').tick({onlyQueued:true}),null,'failed jobs wait for explicit retry');

      available=true;
      assert.equal((await enqueue(scopeDate)).status,'QUEUED');
      const interrupted=await makeWorker('dated-interrupted').tick({onlyQueued:true});
      assert.equal(interrupted?.status,'PARTIAL_FAILED');
      assert.deepEqual(interrupted?.completedActs,[acts[0]]);
      assert.equal(await repo.getActiveSnapshot('CZ_STATUTE'),null);
      assert.equal((await repo.acquireSyncLease('CZ_STATUTE','legacy-replica')).acquired,true);
      assert.equal((await enqueue(scopeDate)).status,'ACTIVE_LEASE');
      await repo.releaseSyncLease('CZ_STATUTE','legacy-replica');
      assert.deepEqual(await enqueue(scopeDate),first);

      const resumed=await makeWorker('dated-resumed').tick({onlyQueued:true});
      assert.equal(resumed?.status,'PROMOTED');
      assert.equal(resumed?.jobId,first.reference);
      assert.equal(resumed?.resumed,true);
      assert.deepEqual(fetched,[...acts.slice(0,2),...acts.slice(1)]);
      const active=await repo.getActiveSnapshot('CZ_STATUTE');
      assert.equal(active?.scopeDate,scopeDate);
      assert.equal(active?.actCount,CYRIS_CORE_STATUTES.length);
      assert.equal((await repo.getDiagnostics('CZ_STATUTE')).lastFullRefreshAt,null);
      assert.equal((await repo.getSearchReadiness('CZ_STATUTE')).searchIndexStatus,'UNAVAILABLE');
      const [oldJob]=await db.select().from(legalCorpusSyncJobs).where(eq(legalCorpusSyncJobs.id,legacy.job.id));
      assert.equal(oldJob?.mode,'CORE_BOOTSTRAP');
      assert.equal(oldJob?.scopeDate,null);
      assert.equal((await enqueue(scopeDate)).status,'ACTIVE_SNAPSHOT');

      const query={question:'§ 1 zákona č. 141/1961 Sb.',exactOnly:true};
      const covered=await repo.queryEffectiveProvisions({...query,decisionDate:scopeDate});
      const uncovered=await repo.queryEffectiveProvisions({...query,decisionDate:'2026-07-02'});
      assert.equal(covered.provisions[0]?.act,'141/1961');
      assert.equal(uncovered.scopeDate,scopeDate);
      assert.deepEqual(uncovered.provisions,[]);
      assert.deepEqual(await repo.fetchAuthoritativeProvisionsByIds({collection:'CZ_STATUTE',snapshotId:active!.id,ids:[covered.provisions[0]!.id],decisionDate:'2026-07-02'}),[]);

      let repairedDocuments=0;
      const restoredIndex:TypesenseLegalCorpusClient={
        health:{async retrieve(){return {ok:true};}},
        collections(){return {
          async retrieve(){return {name:'cyris_legal_corpus_v1'};},
          documents(){return {
            async import(documents){repairedDocuments+=documents.length;return documents.map(()=>({success:true}));},
            async delete(){return {num_deleted:0};},
            async search(){throw Error('Index repair must not issue a search query');},
          };},
        };},
      };
      const repaired=new LegalCorpusSyncWorkerService({db,provider,workerId:'dated-index-repair',pacingDelayMs:0,typesenseClient:restoredIndex});
      assert.equal(await repaired.tick(),null);
      assert.equal(repairedDocuments,acts.length);
      const readiness=await repo.getSearchReadiness('CZ_STATUTE');
      assert.equal(readiness.searchIndexStatus,'READY');
      assert.equal(readiness.inSyncWithActive,true);
      assert.equal(readiness.activeSnapshotId,active?.id);
      assert.deepEqual(fetched,[...acts.slice(0,2),...acts.slice(1)],'index repair must not request source content');

      assert.ok(active);
      const collection='CZ_STATUTE';
      const leaseOwner='dated-edition-publisher';
      assert.equal((await repo.acquireSyncLease(collection,leaseOwner)).acquired,true);
      const [historical,current]=[oldEdition,currentEdition].map(provisions=>{
        const {act,versionUri,effectiveFrom,effectiveTo}=provisions[0]!;
        return {act,versionUri,effectiveFrom,effectiveTo};
      });
      const fetchedAt=new Date().toISOString();
      const plan=await repo.prepareEditionStaging({
        baseSnapshotId:active.id,baseActivationId:active.activationId,leaseOwner,
        window:{act:example.act,from:'2021-09-30',through:scopeDate,editions:[historical!,current!],fetchedAt,rawSha256:'1'.repeat(64),rawByteLength:100},
      });
      const batch=(provisions:readonly NormalizedLegalProvision[],hash:string):RawFetchedCorpusBatch=>({
        channel:'ESBIRKA_SPARQL',collection,endpoint:'https://opendata.eselpoint.gov.cz/sparql',fetchedAt,
        rawSha256:hash.repeat(64),rawByteLength:100,provisions,warnings:[],
      });
      const input={planId:plan.id,leaseOwner};
      await repo.stageOfficialEdition({...input,batch:batch(oldEdition,'2')});
      await assert.rejects(repo.promoteEditionStaging(input),/Every planned edition must be verified/);
      assert.deepEqual(await repo.getActiveSnapshot(collection),active);
      await repo.stageOfficialEdition({...input,batch:batch(currentEdition,'3')});
      await assert.rejects(repo.promoteEditionStaging({...input,leaseOwner:'other-worker'}),/lease lost/);
      const checkpoint=await repo.getEditionStagingCheckpoint(plan.id);
      const currentReceipt=checkpoint?.editions.find(edition=>edition.versionUri===current?.versionUri);
      assert.ok(currentReceipt?.normalizedSha256);
      const stagedKey=sql`${legalCorpusStagedEditions.planId}=${plan.id} and ${legalCorpusStagedEditions.versionUri}=${currentReceipt.versionUri}`;
      await db.update(legalCorpusStagedEditions).set({normalizedSha256:'0'.repeat(64)}).where(stagedKey);
      await assert.rejects(repo.promoteEditionStaging(input),/Staged edition failed integrity verification/);
      assert.deepEqual(await repo.getActiveSnapshot(collection),active);
      assert.equal((await db.select({id:legalCorpusSnapshots.id}).from(legalCorpusSnapshots)
        .where(eq(legalCorpusSnapshots.collection,collection))).length,1);
      await db.update(legalCorpusStagedEditions).set({normalizedSha256:currentReceipt.normalizedSha256}).where(stagedKey);

      const result=await repo.promoteEditionStaging(input);
      assert.equal(result.status,'PROMOTED');
      assert.equal(result.previousSnapshotId,active.id);
      assert.equal(result.actCount,acts.length);
      assert.equal(result.versionCount,acts.length+1);
      assert.equal(result.provisionCount,acts.length-1+oldEdition.length+currentEdition.length);
      assert.equal((await repo.getActiveSnapshot(collection))?.scopeDate,scopeDate);
      assert.equal((await repo.getSearchReadiness(collection)).inSyncWithActive,false);
      assert.deepEqual(await repo.promoteEditionStaging(input),{...result,status:'UNCHANGED',previousSnapshotId:result.snapshotId});

      const stored=await repo.readOfficialEditionHeaders({snapshotId:result.snapshotId,act:example.act,from:'2021-09-30',through:scopeDate});
      assert.deepEqual(stored,[historical,current]);
      const readProvisions=(snapshotId:string)=>db.select({id:legalCorpusProvisions.id,hash:legalCorpusProvisions.sha256,act:legalCorpusProvisions.act})
        .from(legalCorpusProvisions).where(eq(legalCorpusProvisions.snapshotId,snapshotId)).orderBy(legalCorpusProvisions.id);
      const preserved=await readProvisions(active.id);
      assert.equal(preserved.length,active.provisionCount);
      const unaffected=(rows:typeof preserved)=>rows.filter(row=>row.act!==example.act);
      assert.deepEqual(unaffected(await readProvisions(result.snapshotId)),unaffected(preserved));
      const postPromotion=await repo.queryEffectiveProvisions({...query,decisionDate:scopeDate});
      assert.equal(postPromotion.provisions[0]?.sha256,covered.provisions[0]?.sha256);
      assert.deepEqual((await repo.queryEffectiveProvisions({question:'2/1993',decisionDate:'2021-09-30'})).provisions,[]);
      await repo.releaseSyncLease(collection,leaseOwner);
      assert.equal(await repaired.tick(),null);
      assert.equal(repairedDocuments,acts.length+result.provisionCount);
      assert.equal((await repo.getSearchReadiness(collection)).inSyncWithActive,true);
      assert.deepEqual(fetched,[...acts.slice(0,2),...acts.slice(1)]);

      assert.equal((await repo.rollbackActiveSnapshot(collection)).activeSnapshotId,active.id);
      const restored=await repo.getActiveSnapshot(collection);
      assert.equal(restored?.normalizedSha256,active.normalizedSha256);
      assert.equal(restored?.scopeDate,scopeDate);
      assert.notEqual(restored?.activationId,active.activationId);
      assert.equal((await repo.acquireSyncLease(collection,leaseOwner)).acquired,true);
      await assert.rejects(repo.promoteEditionStaging(input),/no longer matches the active snapshot activation/);
      await repo.releaseSyncLease(collection,leaseOwner);
    });

    it('recovers from mid-import crash via PostgreSQL checkpoints, blocks duplicate concurrent workers, survives e-Sbírka outage & supports pause/resume/rollback', async () => {
      await resetLegalCorpusTables();
      const allReal = await loadRealProvisions();
      const targetActs = ['2/1993', '273/2008', '40/2009'];

      const fetchLog: string[] = [];
      let failAct40Once = true;
      let upstreamAvailable = true;

      const makeProvider = (delayMs = 0): LegalCorpusSourceProvider => ({
        channel: 'ESBIRKA_SPARQL',
        collection: 'CZ_STATUTE',
        allowedHosts: OFFICIAL_ESBIRKA_OPENDATA_HOSTS,
        async checkAvailability(): Promise<SourceAvailabilityStatus> {
          return {
            channel: 'ESBIRKA_SPARQL',
            collection: 'CZ_STATUTE',
            available: upstreamAvailable,
            checkedAt: new Date().toISOString(),
            latencyMs: 2,
            endpoint: 'https://opendata.eselpoint.gov.cz/sparql',
            message: upstreamAvailable
              ? 'Official e-Sbírka SPARQL reachable'
              : 'Simulated MV ČR e-Sbírka HTTP 503 maintenance window',
          };
        },
        async fetchNormalizedBatch(req): Promise<RawFetchedCorpusBatch> {
          if (delayMs > 0) {
            await new Promise((r) => setTimeout(r, delayMs));
          }
          const act = req.acts[0]!;
          fetchLog.push(act);
          if (act === '40/2009' && failAct40Once) {
            failAct40Once = false;
            throw new OfficialSourcePolicyError('PAYLOAD_TOO_LARGE', 'Fixture source row limit');
          }
          return {
            channel: 'ESBIRKA_SPARQL',
            collection: 'CZ_STATUTE',
            fetchedAt: new Date().toISOString(),
            endpoint: 'https://opendata.eselpoint.gov.cz/sparql',
            rawSha256: 'a'.repeat(64),
            rawByteLength: 4096,
            provisions: allReal.filter((p) => p.act === act),
            warnings: [],
          };
        },
      });

      const mockTypesense: TypesenseLegalCorpusClient = {
        health: { async retrieve() { return { ok: true }; } },
        collections() {
          return {
            async retrieve() { return { name: 'cyris_legal_corpus_v1' }; },
            async create() { return { name: 'cyris_legal_corpus_v1' }; },
            documents() {
              return {
                async import(docs) { return docs.map(()=>({success:true})); },
                async delete() { return { num_deleted: 0 }; },
                async search() { return { found: 0, hits: [] }; },
              };
            },
          };
        },
      };

      // 1. Mid-import interruption on Worker 1 (2/1993 and 273/2008 stage to PG; 40/2009 fails)
      const worker1 = new LegalCorpusSyncWorkerService({
        db,
        provider: makeProvider(),
        typesenseClient: mockTypesense,
        workerId: 'worker-replica-1',
        coreActs: targetActs,
        pacingDelayMs: 0,
      });

      const run1 = await worker1.runSync({ mode: 'CORE_BOOTSTRAP', acts: targetActs });
      assert.equal(run1.status, 'PARTIAL_FAILED');
      assert.deepEqual(run1.completedActs, ['2/1993', '273/2008']);
      assert.ok(run1.failedActs['40/2009']);
      const [failedJob] = await db.select().from(legalCorpusSyncJobs).where(eq(legalCorpusSyncJobs.id, run1.jobId!));
      assert.deepEqual(failedJob?.cursorJson, { failedAct: '40/2009', failedIndex: 2, failureCode: 'SOURCE_LIMIT' });
      assert.equal(await repo.getActiveSnapshot('CZ_STATUTE'), null);

      // 2. Simulate full worker restart (brand new Worker 2 instance) -> resumes from PostgreSQL checkpoint!
      const worker2 = new LegalCorpusSyncWorkerService({
        db,
        provider: makeProvider(),
        typesenseClient: mockTypesense,
        workerId: 'worker-replica-2',
        coreActs: targetActs,
        pacingDelayMs: 0,
      });

      const run2 = await worker2.runSync({ mode: 'CORE_BOOTSTRAP', acts: targetActs });
      assert.equal(run2.status, 'PROMOTED');
      assert.equal(run2.resumed, true);
      assert.equal(run2.jobId, run1.jobId);
      assert.equal(run2.typesenseSync?.indexed, true);
      // 2/1993 and 273/2008 were NOT refetched after restart!
      assert.deepEqual(fetchLog, ['2/1993', '273/2008', '40/2009', '40/2009']);

      const snapV1 = run2.promotion!.snapshotId;

      // 3. Duplicate concurrent worker protection (distributed PostgreSQL lease)
      const slowWorkerA = new LegalCorpusSyncWorkerService({
        db,
        provider: makeProvider(80),
        typesenseClient: mockTypesense,
        workerId: 'concurrent-worker-A',
        coreActs: targetActs,
        pacingDelayMs: 0,
      });
      const slowWorkerB = new LegalCorpusSyncWorkerService({
        db,
        provider: makeProvider(80),
        typesenseClient: mockTypesense,
        workerId: 'concurrent-worker-B',
        coreActs: targetActs,
        pacingDelayMs: 0,
      });

      const [resA, resB] = await Promise.all([
        slowWorkerA.runSync({ mode: 'INCREMENTAL', acts: targetActs, forceNewJob: true }),
        (async () => {
          await new Promise((r) => setTimeout(r, 20));
          return slowWorkerB.runSync({ mode: 'INCREMENTAL', acts: targetActs, forceNewJob: true });
        })(),
      ]);
      const statuses = [resA.status, resB.status].sort();
      assert.deepEqual(statuses, ['SKIPPED_LOCKED', 'UNCHANGED']);

      // 4. Official e-Sbírka unavailable -> active snapshot stays 100% live and honest error recorded
      upstreamAvailable = false;
      const outageRun = await worker2.runSync({ mode: 'INCREMENTAL', acts: targetActs });
      assert.equal(outageRun.status, 'SOURCE_UNAVAILABLE');
      assert.equal((await repo.getActiveSnapshot('CZ_STATUTE'))?.id, snapV1);
      const outageDiag = await worker2.getDiagnostics('CZ_STATUTE');
      assert.equal(outageDiag.activeSnapshot?.id, snapV1);
      assert.equal(outageDiag.sourceStatuses[0]?.available, false);

      // 5. Pause & Resume control
      upstreamAvailable = true;
      await worker2.pause('Scheduled exercise freeze');
      const pausedTick = await worker2.tick({ maxAgeHours: 0 });
      assert.equal(pausedTick?.status, 'PAUSED');

      await worker2.resume();
      const resumedDiag = await worker2.getDiagnostics('CZ_STATUTE');
      assert.equal(resumedDiag.paused, false);

      // 6. Graceful shutdown drains cleanly
      await Promise.all([
        worker1.stop(),
        worker2.stop(),
        slowWorkerA.stop(),
        slowWorkerB.stop(),
      ]);
    });
    it('automatically discovers a fresh catalog after bootstrap and expands without a local file',async()=>{
      await resetLegalCorpusTables();
      const allReal=await loadRealProvisions();
      const core=['2/1993'];
      const catalogActs=['2/1993','273/2008','40/2009'];
      let catalogCalls=0,sourceDown=false;
      const fetched:string[]=[];
      const provider:LegalCorpusSourceProvider={
        channel:'ESBIRKA_SPARQL',collection:'CZ_STATUTE',allowedHosts:OFFICIAL_ESBIRKA_OPENDATA_HOSTS,
        async checkAvailability(){return {channel:'ESBIRKA_SPARQL',collection:'CZ_STATUTE',available:true,checkedAt:new Date().toISOString(),latencyMs:1,endpoint:'https://opendata.eselpoint.gov.cz/sparql',message:'Fixture'};},
        async fetchNormalizedBatch(req){fetched.push(req.acts[0]!);return {channel:'ESBIRKA_SPARQL',collection:'CZ_STATUTE',fetchedAt:new Date().toISOString(),endpoint:'https://opendata.eselpoint.gov.cz/sparql',rawSha256:'a'.repeat(64),rawByteLength:100,provisions:allReal.filter(p=>p.act===req.acts[0]),warnings:[]};},
      };
      const worker=new LegalCorpusSyncWorkerService({db,provider,coreActs:core,typesenseClient:null,pacingDelayMs:0,catalogLoader:async()=>{
        catalogCalls++;
        if(sourceDown)throw Error('Fixture catalog unavailable');
        return {acts:catalogActs,rawRecords:catalogActs.length,sha256:'b'.repeat(64)};
      }});
      try{
        assert.equal((await worker.tick())?.status,'PROMOTED');
        assert.equal(catalogCalls,0);
        assert.equal((await worker.tick())?.status,'PROMOTED','fresh core must not block expansion');
        assert.equal(catalogCalls,1);
        assert.deepEqual(fetched,['2/1993','273/2008','40/2009'],'expansion must not refetch the already verified core');
        assert.deepEqual(await repo.getCoveredActs('CZ_STATUTE'),[...catalogActs].sort());
        const expanded=(await repo.getActiveSnapshot('CZ_STATUTE'))!.id;
        const previous=await repo.getActiveSnapshot('CZ_STATUTE');
        assert.equal(previous?.parentSnapshotId!==null,true);
        assert.equal(previous?.provisionCount,allReal.filter(p=>catalogActs.includes(p.act)).length);
        const [beforeRefresh]=await db.select().from(legalCorpusSyncState).where(eq(legalCorpusSyncState.collection,'CZ_STATUTE'));
        const catalogBefore=beforeRefresh?.metricsJson.automaticCatalog as Record<string,unknown>;
        assert.equal(catalogBefore.supportedActs,3);
        // An append just succeeded, but the existing laws' refresh is overdue.
        // Simulate a stale full refresh timestamp without modifying lastSuccessAt.
        await db.update(legalCorpusSyncState).set({metricsJson:sql`${legalCorpusSyncState.metricsJson} || '{"lastFullRefreshAt":"2000-01-01T00:00:00.000Z"}'::jsonb`}).where(eq(legalCorpusSyncState.collection,'CZ_STATUTE'));
        const beforeCatalogCalls=catalogCalls;
        const beforeFetched=fetched.length;
        const refresh=await worker.tick();
        assert.equal(refresh?.status,'UNCHANGED');
        assert.equal(refresh?.mode,'INCREMENTAL');
        assert.equal(catalogCalls,beforeCatalogCalls,'due refresh precedes discovery');
        assert.deepEqual(fetched.slice(beforeFetched),[...catalogActs].sort());
        const refreshed=await worker.getDiagnostics('CZ_STATUTE');
        assert.ok(refreshed.lastFullRefreshAt&&Date.parse(refreshed.lastFullRefreshAt)>Date.parse('2000-01-01'));
        sourceDown=true;
        await worker.tick();
        const [afterOutage]=await db.select().from(legalCorpusSyncState).where(eq(legalCorpusSyncState.collection,'CZ_STATUTE'));
        const catalogAfter=afterOutage?.metricsJson.automaticCatalog as Record<string,unknown>;
        assert.equal(catalogAfter.state,'SOURCE_UNAVAILABLE');
        assert.equal(catalogAfter.supportedActs,3);
        assert.equal(catalogAfter.sha256,catalogBefore.sha256);
        assert.equal(catalogAfter.lastSuccessfulCatalogAt,catalogBefore.lastSuccessfulCatalogAt);
        assert.equal((await repo.getActiveSnapshot('CZ_STATUTE'))?.id,expanded);
        assert.deepEqual(await repo.getCoveredActs('CZ_STATUTE'),[...catalogActs].sort());
        await worker.pause('Fixture pause');
        const before=catalogCalls;
        assert.equal((await worker.tick())?.status,'PAUSED');
        assert.equal(catalogCalls,before);
      }finally{await worker.stop();}
    });
  },
);
