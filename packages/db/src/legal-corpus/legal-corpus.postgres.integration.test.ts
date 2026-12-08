import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { and, eq, inArray, sql } from 'drizzle-orm';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import * as schema from '../schema/index.js';
import {
  legalCorpusSnapshots,
  legalCorpusProvisions,
  legalCorpusSyncJobs,
  legalCorpusStagedBatches,
  legalCorpusSyncState,
} from '../schema/legal-corpus.js';
import {
  HybridLegalCorpusSearchService,
  canonicalProvisionRecord,
  validateCorpusProvisions,
  LegalCorpusTypesenseIndexer,
  LegalCorpusPromotionFenceError,
  OfficialSourcePolicyError,
  parseEsbirkaSparqlResponse,
  PostgresLegalCorpusRepository,
  streamEsbirkaOpenDataActCatalog,
  streamEsbirkaPolozky,
  type NormalizedLegalProvision,
  type OfficialEditionWindow,
  type RawFetchedCorpusBatch,
  type TypesenseLegalCorpusClient,
} from './index.js';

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

describe('Streaming Bounded Open Data Parser (Multi-Item Backpressure & Low RAM)', () => {
  it('streams a 2,000-act gzipped 002PravniAkt archive in bounded batches with cursor resume', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'cyris-ai04-stream-'));
    try {
      const items = Array.from({ length: 2000 }, (_, i) => ({
        typ: 'právní-akt',
        iri: `esel-esb:eli/cz/sb/${1990 + (i % 36)}/${i + 1}`,
        'akt-citace': `${i + 1}/${1990 + (i % 36)} Sb.`,
        'akt-název-vyhlášený': `Zákon č. ${i + 1}/${1990 + (i % 36)} Sb. o testovacím korpusu`,
        'právní-akt-znění': [{ iri: `esel-esb:eli/cz/sb/${1990 + (i % 36)}/${i + 1}/2025-01-01` }],
        'právní-akt-znění-poslední': {
          iri: `esel-esb:eli/cz/sb/${1990 + (i % 36)}/${i + 1}/2025-01-01`,
        },
      }));
      const rawJson = JSON.stringify({ položky: items });
      const gzBytes = gzipSync(Buffer.from(rawJson, 'utf8'));
      const expectedSha = createHash('sha256').update(gzBytes).digest('hex');
      const gzPath = path.join(dir, '002PravniAkt.json.gz');
      await writeFile(gzPath, gzBytes);

      const seenActs: string[] = [];
      let batchCount = 0;
      const summary = await streamEsbirkaOpenDataActCatalog(
        gzPath,
        (batch) => {
          batchCount += 1;
          assert.ok(batch.length <= 200, 'Batch size must stay bounded <= 200');
          for (const entry of batch) seenActs.push(entry.act);
        },
        { batchSize: 200 },
      );

      assert.equal(summary.completed, true);
      assert.equal(summary.totalItemsSeen, 2000);
      assert.equal(summary.itemsYielded, 2000);
      assert.equal(summary.rawSha256, expectedSha);
      assert.equal(batchCount, 10);
      assert.equal(seenActs.length, 2000);

      // Verify skipItems crash-resume cursor skips first 1,500 items cleanly
      const resumedActs: string[] = [];
      const resumed = await streamEsbirkaOpenDataActCatalog(
        gzPath,
        (batch) => {
          for (const entry of batch) resumedActs.push(entry.act);
        },
        { batchSize: 200, skipItems: 1500 },
      );
      assert.equal(resumed.completed, true);
      assert.equal(resumed.itemsYielded, 500);
      assert.deepEqual(resumedActs, seenActs.slice(1500));

      // Verify corrupted gzip fails closed
      const badPath = path.join(dir, 'corrupt.json.gz');
      await writeFile(badPath, Buffer.from('not-a-gzip-file'));
      await assert.rejects(
        () => streamEsbirkaPolozky(badPath, () => undefined, { gzip: true }),
        (err: unknown) =>
          err instanceof OfficialSourcePolicyError && err.code === 'CORRUPTED_GZIP',
      );

      // P0-1 regression: UTF-8 multi-byte Czech diacritics ("položky", "§", "č/ř/š/ě/ž") split at 1-byte chunks NEVER corrupt!
      const { Readable } = await import('node:stream');
      const utf8Payload = Buffer.from(
        JSON.stringify({
          položky: [
            {
              iri: 'esel-esb:eli/cz/sb/2009/40',
              'akt-citace': '40/2009 Sb.',
              'akt-název-vyhlášený': 'Trestní zákoník — § 205 Krádež (č/ř/š/ě/ž/ů)',
            },
          ],
        }),
        'utf8',
      );
      async function* oneByteChunks() {
        for (let i = 0; i < utf8Payload.byteLength; i++) {
          yield utf8Payload.subarray(i, i + 1);
        }
      }
      const decodedObjects: Record<string, unknown>[] = [];
      const oneByteSummary = await streamEsbirkaPolozky(
        Readable.from(oneByteChunks()),
        (batch) => {
          decodedObjects.push(...batch);
        },
        { gzip: false, batchSize: 10 },
      );
      assert.equal(oneByteSummary.completed, true);
      assert.equal(decodedObjects.length, 1);
      assert.equal(
        decodedObjects[0]?.['akt-název-vyhlášený'],
        'Trestní zákoník — § 205 Krádež (č/ř/š/ě/ž/ů)',
      );

      // P1-9 regression: small <64 KiB compressed gzip bomb inflating >1 MiB with >40x ratio fails closed!
      const bombPath = path.join(dir, 'small-bomb.json.gz');
      const bombGz = gzipSync(
        Buffer.concat([
          Buffer.from('{"položky":[', 'utf8'),
          Buffer.alloc(2 * 1024 * 1024, 0x20),
          Buffer.from(']}', 'utf8'),
        ]),
      );
      assert.ok(bombGz.byteLength < 65_536, 'Compressed bomb must be < 64 KiB');
      await writeFile(bombPath, bombGz);
      await assert.rejects(
        () => streamEsbirkaPolozky(bombPath, () => undefined, { gzip: true }),
        (err: unknown) =>
          err instanceof OfficialSourcePolicyError &&
          err.code === 'DECOMPRESSION_LIMIT_EXCEEDED',
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe(
  'PostgreSQL Persistent Legal Corpus, Rollback & Typesense Fallback Integration',
  { skip: TEST_DB_URL ? false : 'NOT RUN: explicit isolated disposable local database required' },
  () => {
    const client = postgres(TEST_DB_URL, { max: 4, prepare: false });
    const db = drizzle(client, { schema });
    const repo = new PostgresLegalCorpusRepository(db);
    const createdSnapshotIds: string[] = [];
    const createdJobIds: string[] = [];

    after(async () => {
      try {
        await db
          .delete(legalCorpusSyncState)
          .where(eq(legalCorpusSyncState.collection, 'CZ_STATUTE'));
        if (createdJobIds.length > 0) {
          await db
            .delete(legalCorpusSyncJobs)
            .where(inArray(legalCorpusSyncJobs.id, createdJobIds));
        }
        if (createdSnapshotIds.length > 0) {
          await db
            .delete(legalCorpusSnapshots)
            .where(inArray(legalCorpusSnapshots.id, createdSnapshotIds));
        }
      } finally {
        await client.end();
      }
    });

    it('resumes edition-keyed staging after lease takeover with the searchable snapshot pinned', async () => {
      await db.delete(legalCorpusSyncState).where(eq(legalCorpusSyncState.collection,'CZ_STATUTE'));
      await db.delete(legalCorpusSnapshots).where(eq(legalCorpusSnapshots.collection,'CZ_STATUTE'));
      const charter=(await loadRealProvisions()).filter(provision=>provision.act==='2/1993');
      const oldEdition=charter.filter(provision=>provision.effectiveFrom==='1999-01-01');
      const activeEdition=charter.filter(provision=>provision.effectiveFrom==='2021-10-01');
      const collection='CZ_STATUTE';
      const channel='ESBIRKA_SPARQL';
      const sourceEndpoint='https://opendata.eselpoint.gov.cz/sparql';
      const promote=(provisions:readonly NormalizedLegalProvision[])=>repo.promoteProvisionsSnapshot({collection,channel,sourceEndpoint,rawSha256:'0'.repeat(64),provisions});
      const baseline=await promote(activeEdition);
      createdSnapshotIds.push(baseline.snapshotId);
      const base=await repo.getActiveSnapshot(collection);
      assert.equal(base?.id,baseline.snapshotId);

      const editions=[oldEdition[0]!,activeEdition[0]!].map(({act,versionUri,effectiveFrom,effectiveTo})=>({act,versionUri,effectiveFrom,effectiveTo}));
      const window:OfficialEditionWindow={act:'2/1993',from:'2021-09-30',through:'2021-10-01',editions,
        fetchedAt:'2026-12-06T00:00:00.000Z',rawSha256:'1'.repeat(64),rawByteLength:100};
      const batch=(provisions:readonly NormalizedLegalProvision[],hash:string):RawFetchedCorpusBatch=>({
        channel,collection,endpoint:sourceEndpoint,rawSha256:hash.repeat(64),fetchedAt:window.fetchedAt,rawByteLength:100,provisions,warnings:[],
      });
      const historical=batch(oldEdition,'2');
      const checked=batch(activeEdition,'3');
      const firstOwner='edition-worker-one',secondOwner='edition-worker-two';
      assert.equal((await repo.acquireSyncLease(collection,firstOwner)).acquired,true);
      const parameters={baseSnapshotId:base!.id,baseActivationId:base!.activationId,window,leaseOwner:firstOwner};
      const first=await repo.prepareEditionStaging(parameters);
      assert.equal(first.resumed,false);
      assert.deepEqual((await repo.getEditionStagingCheckpoint(first.id))?.editions.map(edition=>edition.reason),['MISSING_EDITION','CHECK_CONTENT']);
      await assert.rejects(repo.stageOfficialEdition({planId:first.id,leaseOwner:firstOwner,batch:batch(charter,'4')}),/one official edition/);
      assert.equal(await repo.stageOfficialEdition({planId:first.id,leaseOwner:firstOwner,batch:historical}),'STAGED');
      assert.equal(await repo.stageOfficialEdition({planId:first.id,leaseOwner:firstOwner,batch:historical}),'ALREADY_STAGED');
      await assert.rejects(repo.stageOfficialEdition({planId:first.id,leaseOwner:firstOwner,batch:batch(oldEdition,'5')}),/different body/);
      assert.equal((await repo.getEditionStagingCheckpoint(first.id))?.complete,false);

      await db.update(legalCorpusSyncState).set({leaseExpiresAt:sql`clock_timestamp()-interval '1 second'`}).where(eq(legalCorpusSyncState.collection,collection));
      assert.equal((await repo.acquireSyncLease(collection,secondOwner)).acquired,true);
      await assert.rejects(repo.stageOfficialEdition({planId:first.id,leaseOwner:firstOwner,batch:checked}),
        (error:unknown)=>error instanceof LegalCorpusPromotionFenceError&&error.reason==='LEASE_LOST');
      const discovered=await repo.getEditionStagingCheckpoint();
      assert.equal(discovered?.id,first.id);
      assert.deepEqual(discovered?.editions.filter(edition=>edition.verifiedAt===null).map(edition=>edition.versionUri),[editions[1]!.versionUri]);
      const resumed=await repo.prepareEditionStaging({...parameters,leaseOwner:secondOwner});
      assert.deepEqual(resumed,{id:first.id,resumed:true});
      assert.deepEqual((await repo.getEditionStagingCheckpoint(resumed.id))?.editions.map(edition=>edition.rawSha256),[historical.rawSha256,null]);
      assert.equal(await repo.stageOfficialEdition({planId:resumed.id,leaseOwner:secondOwner,batch:checked}),'STAGED');
      assert.equal((await repo.getEditionStagingCheckpoint(resumed.id))?.complete,true);
      assert.equal((await repo.getEditionStagingCheckpoint(resumed.id))?.baseIsActive,true);
      assert.deepEqual(await repo.getActiveSnapshot(collection),base);
      const uncovered=await repo.queryEffectiveProvisions({question:'Listina základních práv 2/1993',decisionDate:'2021-09-30'});
      assert.equal(uncovered.snapshotId,base!.id);
      assert.deepEqual(uncovered.provisions,[],'verified staging rows must remain outside legal retrieval');
      await repo.releaseSyncLease(collection,secondOwner);

      const other=await promote(charter);
      createdSnapshotIds.push(other.snapshotId);
      assert.equal((await repo.rollbackActiveSnapshot(collection)).activeSnapshotId,base!.id);
      const reactivated=await repo.getActiveSnapshot(collection);
      assert.equal(reactivated?.id,base!.id);
      assert.notEqual(reactivated?.activationId,base!.activationId);
      assert.equal((await repo.getEditionStagingCheckpoint(resumed.id))?.baseIsActive,false);
      const thirdOwner='edition-worker-three';
      assert.equal((await repo.acquireSyncLease(collection,thirdOwner)).acquired,true);
      await assert.rejects(repo.stageOfficialEdition({planId:resumed.id,leaseOwner:thirdOwner,batch:checked}),/no longer matches the active snapshot activation/);
      await assert.rejects(repo.prepareEditionStaging({...parameters,leaseOwner:thirdOwner}),/no longer matches the active snapshot activation/);
      const fresh=await repo.prepareEditionStaging({...parameters,baseActivationId:reactivated!.activationId,leaseOwner:thirdOwner});
      assert.notEqual(fresh.id,resumed.id);
      assert.equal(await repo.getEditionStagingCheckpoint(resumed.id),null);
      assert.equal((await repo.getEditionStagingCheckpoint(fresh.id))?.complete,false);
      await repo.releaseSyncLease(collection,thirdOwner);
    });

    it('promotes versioned snapshots atomically, supports idempotency, historical queries, corruption rejection, rollback & Typesense fallback', async () => {
      // Ensure clean slate for CZ_STATUTE in test DB
      await db
        .delete(legalCorpusSyncState)
        .where(eq(legalCorpusSyncState.collection, 'CZ_STATUTE'));
      await db
        .delete(legalCorpusSnapshots)
        .where(eq(legalCorpusSnapshots.collection, 'CZ_STATUTE'));

      const realProvisions = await loadRealProvisions();
      const v1Subset = realProvisions.filter((p) => p.act === '2/1993' || p.act === '40/2009');

      // 1. Promote v1 snapshot
      const p1 = await repo.promoteProvisionsSnapshot({
        collection: 'CZ_STATUTE',
        channel: 'ESBIRKA_SPARQL',
        sourceEndpoint: 'https://opendata.eselpoint.gov.cz/sparql',
        rawSha256: '1'.repeat(64),
        provisions: v1Subset,
      });
      createdSnapshotIds.push(p1.snapshotId);
      assert.equal(p1.status, 'PROMOTED');
      assert.equal(p1.provisionCount, v1Subset.length);
      assert.equal(p1.actCount, 2);
      const charterScope={snapshotId:p1.snapshotId,act:'2/1993',from:'2021-09-30',through:'2021-10-01'};
      const charterHeaders=[
        {act:'2/1993',versionUri:'/eli/cz/sb/1993/2/1999-01-01',effectiveFrom:'1999-01-01',effectiveTo:'2021-10-01'},
        {act:'2/1993',versionUri:'/eli/cz/sb/1993/2/2021-10-01',effectiveFrom:'2021-10-01',effectiveTo:null},
      ];
      assert.deepEqual(await repo.readOfficialEditionHeaders(charterScope),charterHeaders);
      assert.deepEqual(await repo.readOfficialEditionHeaders({...charterScope,from:'2021-10-01'}),charterHeaders.slice(1));

      // A stale or paused worker must not activate even a fully valid snapshot.
      const fenced={collection:'CZ_STATUTE' as const,channel:'ESBIRKA_SPARQL' as const,sourceEndpoint:'https://opendata.eselpoint.gov.cz/sparql',rawSha256:'7'.repeat(64),provisions:realProvisions,leaseOwner:'fixture-owner'};
      assert.equal((await repo.acquireSyncLease('CZ_STATUTE','fixture-owner')).acquired,true);
      const fence=(reason:string)=>(err:unknown)=>err instanceof LegalCorpusPromotionFenceError&&err.reason===reason;
      await assert.rejects(repo.promoteProvisionsSnapshot({...fenced,leaseOwner:'stale-owner'}),fence('LEASE_LOST'));
      await repo.pauseSync('CZ_STATUTE','Fixture pause before activation');
      await assert.rejects(repo.promoteProvisionsSnapshot(fenced),fence('PAUSED'));
      await repo.resumeSync('CZ_STATUTE');
      await db.update(legalCorpusSyncState).set({leaseExpiresAt:sql`clock_timestamp()-interval '1 second'`}).where(eq(legalCorpusSyncState.collection,'CZ_STATUTE'));
      await assert.rejects(repo.promoteProvisionsSnapshot(fenced),fence('LEASE_LOST'));
      await repo.releaseSyncLease('CZ_STATUTE','fixture-owner');
      assert.equal((await repo.getActiveSnapshot('CZ_STATUTE'))?.id,p1.snapshotId);
      assert.equal((await db.select().from(legalCorpusSnapshots).where(eq(legalCorpusSnapshots.collection,'CZ_STATUTE'))).length,1);

      // 2. Repeatable idempotent replay -> UNCHANGED
      const replay = await repo.promoteProvisionsSnapshot({
        collection: 'CZ_STATUTE',
        channel: 'ESBIRKA_SPARQL',
        sourceEndpoint: 'https://opendata.eselpoint.gov.cz/sparql',
        rawSha256: '1'.repeat(64),
        provisions: v1Subset,
      });
      assert.equal(replay.status, 'UNCHANGED');
      assert.equal(replay.snapshotId, p1.snapshotId);

      // 3. Historical vs amended decision-date retrieval directly in PostgreSQL
      const q2010 = await repo.queryEffectiveProvisions({
        question: 'Jaká je hranice škody nikoli nepatrné podle § 138 trestního zákoníku?',
        decisionDate: '2010-06-15',
      });
      assert.equal(q2010.failClosedReason, null);
      assert.equal(q2010.provisions[0]?.act, '40/2009');
      assert.ok(q2010.provisions[0]?.text.includes('5 000'));

      const q2025LastDay = await repo.queryEffectiveProvisions({
        question: '§ 138 zák. č. 40/2009 Sb.',
        decisionDate: '2025-02-10',
      });
      assert.equal(q2025LastDay.failClosedReason, null);
      assert.ok(q2025LastDay.provisions[0]?.text.includes('10 000'));

      const qCharterBefore = await repo.queryEffectiveProvisions({
        question: 'čl. 6 LZPS právo na život',
        decisionDate: '2021-09-30',
      });
      assert.ok(!qCharterBefore.provisions[0]?.text.includes('i se zbraní'));

      const qCharterAfter = await repo.queryEffectiveProvisions({
        question: 'čl. 6 LZPS právo bránit život se zbraní',
        decisionDate: '2021-10-01',
      });
      assert.ok(qCharterAfter.provisions[0]?.text.includes('i se zbraní'));

      // 4. Corrupted snapshot (tampered SHA-256) is REJECTED and leaves v1 ACTIVE
      const corrupted = v1Subset.map((p, idx) =>
        idx === 0 ? { ...p, text: `${p.text} CORRUPTED` } : p,
      );
      const rejected = await repo.promoteProvisionsSnapshot({
        collection: 'CZ_STATUTE',
        channel: 'ESBIRKA_SPARQL',
        sourceEndpoint: 'https://opendata.eselpoint.gov.cz/sparql',
        rawSha256: '2'.repeat(64),
        provisions: corrupted,
      });
      createdSnapshotIds.push(rejected.snapshotId);
      assert.equal(rejected.status, 'REJECTED');
      assert.ok(rejected.validationErrors.some((e) => e.includes('SHA-256')));
      assert.equal((await repo.getActiveSnapshot('CZ_STATUTE'))?.id, p1.snapshotId);

      // 5. Promote v2 (including 273/2008 + a repealed provision)
      const repealedText =
        '(1) Zrušené přechodné ustanovení platné pouze do 30. června 2002.';
      const repealedProv: NormalizedLegalProvision = {
        ...v1Subset[0]!,
        id: '11111111-1111-5111-8111-111111111111',
        act: '1/1995',
        actTitle: 'Zákon č. 1/1995 Sb.',
        provision: '§ 1',
        heading: 'Zrušené ustanovení',
        text: repealedText,
        effectiveFrom: '1995-01-01',
        effectiveTo: '2002-07-01',
        sourceInclusiveEffectiveTo: '2002-06-30',
        sourceUrl: 'https://e-sbirka.gov.cz/sb/1995/1/1995-01-01',
        eliUri: '/eli/cz/sb/1995/1/1995-01-01/dokument/norma/par_1',
        versionUri: '/eli/cz/sb/1995/1/1995-01-01',
        repealed: true,
        repealDate: '2002-07-01',
        sha256: createHash('sha256').update(repealedText).digest('hex'),
      };
      const v2Full = [...realProvisions, repealedProv];
      const p2 = await repo.promoteProvisionsSnapshot({
        collection: 'CZ_STATUTE',
        channel: 'ESBIRKA_SPARQL',
        sourceEndpoint: 'https://opendata.eselpoint.gov.cz/sparql',
        rawSha256: '3'.repeat(64),
        provisions: v2Full,
      });
      createdSnapshotIds.push(p2.snapshotId);
      assert.equal(p2.status, 'PROMOTED');
      assert.equal(p2.previousSnapshotId, p1.snapshotId);
      assert.deepEqual(await repo.readOfficialEditionHeaders(charterScope),charterHeaders,'a pinned predecessor remains readable after newer activation');

      // Repealed act is accessible on historical date 1998-05-01, excluded on 2025-01-15
      const repHistorical = await repo.queryEffectiveProvisions({
        question: '§ 1 zák. č. 1/1995 Sb.',
        decisionDate: '1998-05-01',
      });
      assert.equal(repHistorical.provisions[0]?.act, '1/1995');

      const repAfter = await repo.queryEffectiveProvisions({
        question: '§ 1 zák. č. 1/1995 Sb.',
        decisionDate: '2025-01-15',
      });
      assert.equal(repAfter.provisions.length, 0);

      // 6. Typesense indexing + outage automatic fallback to PostgreSQL
      const indexedDocs: Record<string, unknown>[] = [];
      let typesenseDown = false;
      const mockTypesense: TypesenseLegalCorpusClient = {
        health: {
          async retrieve() {
            if (typesenseDown) throw new Error('ECONNREFUSED Typesense offline');
            return { ok: true };
          },
        },
        collections() {
          return {
            async retrieve() {
              return { name: 'cyris_legal_corpus_v1' };
            },
            async create() {
              return { name: 'cyris_legal_corpus_v1' };
            },
            documents() {
              return {
                async import(docs) {
                  if (typesenseDown) throw new Error('ECONNREFUSED');
                  indexedDocs.push(...docs);
                  return docs.map(()=>({success:true}));
                },
                async delete() {
                  return { num_deleted: 0 };
                },
                async search() {
                  if (typesenseDown) throw new Error('ECONNREFUSED Typesense offline');
                  const par205 = v2Full.find(
                    (p) => p.act === '40/2009' && p.provision === '§ 205',
                  )!;
                  return {
                    found: 1,
                    hits: [{ document: { provision_id: par205.id } }],
                  };
                },
              };
            },
          };
        },
      };

      const indexer = new LegalCorpusTypesenseIndexer(repo, mockTypesense);
      const tsSync = await indexer.syncActiveSnapshot('CZ_STATUTE');
      assert.equal(tsSync.indexed, true);
      assert.equal(tsSync.documentsIndexed, v2Full.length);
      assert.equal(indexedDocs.length, v2Full.length);

      const hybrid = new HybridLegalCorpusSearchService(repo, mockTypesense);
      const viaTypesense = await hybrid.search({
        question: '§ 205 40/2009 Sb. krádež',
        decisionDate: '2025-01-15',
      });
      assert.equal(viaTypesense.engine, 'TYPESENSE');
      assert.equal(viaTypesense.provisions[0]?.provision, '§ 205');

      // Simulate Typesense outage -> seamless fallback to PostgreSQL!
      typesenseDown = true;
      const viaFallback = await hybrid.search({
        question: '§ 205 40/2009 Sb. krádež',
        decisionDate: '2025-01-15',
      });
      assert.equal(viaFallback.engine, 'POSTGRES_FALLBACK');
      assert.ok(viaFallback.degradedReason?.includes('Typesense unavailable'));
      assert.equal(viaFallback.provisions[0]?.provision, '§ 205');

      // 7. Diagnostics report reflects storage bytes, counts, coverage & degraded search index
      const diag = await repo.getDiagnostics('CZ_STATUTE', {
        totalCatalogActsKnown: 46116,
      });
      assert.equal(diag.activeSnapshot?.id, p2.snapshotId);
      assert.equal(diag.counts.provisions, v2Full.length);
      assert.equal(diag.counts.repealedProvisions, 1);
      assert.equal(diag.searchIndex.status, 'DEGRADED');
      assert.ok(diag.storageBytes.totalBytes > 0);
      assert.ok(diag.coverage.coveredCoreStatutes.includes('40/2009'));
      assert.ok(diag.coverage.coveredCoreStatutes.includes('2/1993'));
      assert.ok(diag.coverage.coveredCoreStatutes.includes('273/2008'));

      // 8. P0-2 regression: Typesense per-document import failure fails closed and never deletes live docs
      let deleteCalledOnFailedImport = false;
      const failingImportTypesense: TypesenseLegalCorpusClient = {
        health: { async retrieve() { return { ok: true }; } },
        collections() {
          return {
            async retrieve() { return { name: 'cyris_legal_corpus_v1' }; },
            documents() {
              return {
                async import() {
                  return JSON.stringify({ success: false, error: 'Schema mismatch' });
                },
                async delete() {
                  deleteCalledOnFailedImport = true;
                  return { num_deleted: 0 };
                },
                async search() { return { found: 0, hits: [] }; },
              };
            },
          };
        },
      };
      const failingIndexer = new LegalCorpusTypesenseIndexer(repo, failingImportTypesense);
      const failedSync = await failingIndexer.syncActiveSnapshot('CZ_STATUTE');
      assert.equal(failedSync.indexed, false);
      assert.ok(failedSync.error?.includes('failed document'));
      assert.equal(deleteCalledOnFailedImport, false);

      // Empty, truncated, malformed, missing and nonaffirmative acknowledgements
      // must never publish READY even when the submitted row count is correct.
      for(const response of [undefined,[],[{success:true}], [{success:1}], '{}','not-json']){
        const incomplete:TypesenseLegalCorpusClient={
          health:{async retrieve(){return {ok:true};}},
          collections(){return {async retrieve(){return {name:'fixture'};},documents(){return {
            async import(){return response;},async delete(){throw Error('Unsafe deletion');},async search(){return {found:0,hits:[]};},
          };}};},
        };
        const result=await new LegalCorpusTypesenseIndexer(repo,incomplete).syncActiveSnapshot('CZ_STATUTE');
        assert.equal(result.indexed,false);
        assert.match(result.error??'',/acknowledgement|failed document/);
        assert.notEqual((await repo.getSearchReadiness('CZ_STATUTE')).searchIndexStatus,'READY');
      }

      // A newer indexing run for the same snapshot wins even if the old
      // external HTTP import returns late. No run may broadly delete documents.
      typesenseDown=false;
      let lateDelete=false;
      let newerReady=false;
      const lateClient:TypesenseLegalCorpusClient={
        health:{async retrieve(){return {ok:true};}},
        collections(){return {
          async retrieve(){return {name:'fixture'};},
          documents(){return {
            async import(){
              if(!newerReady){
                newerReady=true;
                const newer=await indexer.syncActiveSnapshot('CZ_STATUTE');
                assert.equal(newer.indexed,true);
              }
              return JSON.stringify({success:false,error:'late old response'});
            },
            async delete(){lateDelete=true;return {};},
            async search(){return {found:0,hits:[]};},
          };},
        };},
      };
      const late=await new LegalCorpusTypesenseIndexer(repo,lateClient).syncActiveSnapshot('CZ_STATUTE');
      assert.equal(late.indexed,false);
      assert.equal(lateDelete,false);
      assert.equal((await repo.getSearchReadiness('CZ_STATUTE')).searchIndexStatus,'READY');
      assert.equal((await repo.getSearchReadiness('CZ_STATUTE')).activeSnapshotId,p2.snapshotId);

      // Lease loss during a network call must also prevent READY publication.
      const owner='index-fence-fixture';
      assert.equal((await repo.acquireSyncLease('CZ_STATUTE',owner)).acquired,true);
      const lostLeaseClient:TypesenseLegalCorpusClient={
        health:{async retrieve(){return {ok:true};}},
        collections(){return {
          async retrieve(){return {name:'fixture'};},
          documents(){return {
            async import(docs){await db.update(legalCorpusSyncState).set({leaseExpiresAt:sql`clock_timestamp()-interval '1 second'`}).where(eq(legalCorpusSyncState.collection,'CZ_STATUTE'));return docs.map(()=>({success:true}));},
            async delete(){lateDelete=true;return {};},
            async search(){return {found:0,hits:[]};},
          };},
        };},
      };
      try{
        const lost=await new LegalCorpusTypesenseIndexer(repo,lostLeaseClient).syncActiveSnapshot('CZ_STATUTE',{leaseOwner:owner});
        assert.equal(lost.indexed,false);
        assert.equal((await repo.getSearchReadiness('CZ_STATUTE')).searchIndexStatus,'REINDEXING');
        assert.equal(lateDelete,false);
      }finally{await repo.releaseSyncLease('CZ_STATUTE',owner);}

      // 9. Safe atomic rollback from v2 back to v1
      const rb = await repo.rollbackActiveSnapshot('CZ_STATUTE');
      assert.equal(rb.rolledBackFrom, p2.snapshotId);
      assert.equal(rb.activeSnapshotId, p1.snapshotId);
      assert.equal((await repo.getActiveSnapshot('CZ_STATUTE'))?.id, p1.snapshotId);
    });

    it('verifies a multi-page rollback target using the unchanged canonical digest and rejects late-page corruption',async()=>{
      const [seed]=await loadRealProvisions();
      assert.ok(seed);
      const rows:NormalizedLegalProvision[]=Array.from({length:405},(_,i)=>({
        ...seed,id:'22222222-2222-5222-8222-'+(i+1).toString(16).padStart(12,'0'),
        provision:'§ '+(i+1),heading:'Synthetic bounded verification fixture '+(i+1),
      }));
      const base={collection:'CZ_STATUTE' as const,channel:'ESBIRKA_SPARQL' as const,sourceEndpoint:'https://opendata.eselpoint.gov.cz/sparql',rawSha256:'8'.repeat(64)};
      const parent=await repo.promoteProvisionsSnapshot({...base,provisions:rows});
      createdSnapshotIds.push(parent.snapshotId);
      assert.equal(parent.status,'PROMOTED');
      const next=await repo.promoteProvisionsSnapshot({...base,provisions:rows.slice(0,200)});
      createdSnapshotIds.push(next.snapshotId);
      assert.equal(next.status,'PROMOTED');
      const last=rows[404]!;
      const filter=and(eq(legalCorpusProvisions.snapshotId,parent.snapshotId),eq(legalCorpusProvisions.id,last.id));
      await db.update(legalCorpusProvisions).set({text:last.text+' corrupted fixture'}).where(filter);
      await assert.rejects(repo.rollbackActiveSnapshot('CZ_STATUTE'),/integrity mismatch/);
      assert.equal((await repo.getActiveSnapshot('CZ_STATUTE'))?.id,next.snapshotId);
      await db.update(legalCorpusProvisions).set({text:last.text}).where(filter);
      // A maliciously recomputed digest must not hide overlapping validity windows.
      const first=rows[0]!;
      const overlap={...last,provision:first.provision,effectiveFrom:'2020-01-01',effectiveTo:null,sourceInclusiveEffectiveTo:null};
      const firstOpen={...first,effectiveFrom:'2019-01-01',effectiveTo:null,sourceInclusiveEffectiveTo:null};
      const firstFilter=and(eq(legalCorpusProvisions.snapshotId,parent.snapshotId),eq(legalCorpusProvisions.id,first.id));
      await db.update(legalCorpusProvisions).set({effectiveFrom:firstOpen.effectiveFrom,effectiveTo:null,sourceInclusiveEffectiveTo:null}).where(firstFilter);
      await db.update(legalCorpusProvisions).set({provision:overlap.provision,effectiveFrom:overlap.effectiveFrom,effectiveTo:null,sourceInclusiveEffectiveTo:null}).where(filter);
      const altered=[firstOpen,...rows.slice(1,404),overlap];
      const forgedDigest=createHash('sha256').update(JSON.stringify(altered.map(canonicalProvisionRecord))).digest('hex');
      await db.update(legalCorpusSnapshots).set({normalizedSha256:forgedDigest}).where(eq(legalCorpusSnapshots.id,parent.snapshotId));
      await assert.rejects(repo.rollbackActiveSnapshot('CZ_STATUTE'),/effective intervals overlap/);
      assert.equal((await repo.getActiveSnapshot('CZ_STATUTE'))?.id,next.snapshotId);
      await db.update(legalCorpusProvisions).set({provision:last.provision,effectiveFrom:last.effectiveFrom,effectiveTo:last.effectiveTo,sourceInclusiveEffectiveTo:last.sourceInclusiveEffectiveTo}).where(filter);
      await db.update(legalCorpusProvisions).set({effectiveFrom:first.effectiveFrom,effectiveTo:first.effectiveTo,sourceInclusiveEffectiveTo:first.sourceInclusiveEffectiveTo}).where(firstFilter);
      await db.update(legalCorpusSnapshots).set({normalizedSha256:parent.normalizedSha256}).where(eq(legalCorpusSnapshots.id,parent.snapshotId));
      const restored=await repo.rollbackActiveSnapshot('CZ_STATUTE');
      assert.equal(restored.activeSnapshotId,parent.snapshotId);
      assert.equal(restored.provisionCount,405);

      // Append a genuinely different fixture act; no prior provision is restaged.
      const all=await loadRealProvisions();
      const different=all.find(p=>p.act!==seed.act);
      assert.ok(different);
      const delta=all.filter(p=>p.act===different.act);
      const {job}=await repo.startOrResumeSyncJob({collection:'CZ_STATUTE',channel:'ESBIRKA_SPARQL',mode:'FULL_CORPUS',requestedActs:[different.act],forceNew:true});
      createdJobIds.push(job.id);
      await repo.saveStagedActBatch({jobId:job.id,act:different.act,batchIndex:0,rawSha256:'9'.repeat(64),rawByteLength:100,provisions:delta,markActCompleted:true});
      const owner='delta-fixture-owner';
      assert.equal((await repo.acquireSyncLease('CZ_STATUTE',owner)).acquired,true);
      try{
        const args={jobId:job.id,collection:'CZ_STATUTE' as const,channel:'ESBIRKA_SPARQL' as const,sourceEndpoint:base.sourceEndpoint,appendToSnapshotId:parent.snapshotId,leaseOwner:owner};
        await assert.rejects(repo.validateAndPromoteJobSnapshot({...args,leaseOwner:'wrong-owner'}),e=>e instanceof LegalCorpusPromotionFenceError&&e.reason==='LEASE_LOST');
        assert.equal((await repo.getActiveSnapshot('CZ_STATUTE'))?.id,parent.snapshotId);
        const replacement=await repo.startOrResumeSyncJob({collection:'CZ_STATUTE',channel:'ESBIRKA_SPARQL',mode:'INCREMENTAL',requestedActs:[different.act],forceNew:true,leaseOwner:owner});
        createdJobIds.push(replacement.job.id);
        await assert.rejects(repo.validateAndPromoteJobSnapshot(args),/no longer active/);
        assert.equal((await repo.getActiveSnapshot('CZ_STATUTE'))?.id,parent.snapshotId);
        const reopened=await repo.startOrResumeSyncJob({collection:'CZ_STATUTE',channel:'ESBIRKA_SPARQL',mode:'FULL_CORPUS',requestedActs:[different.act],leaseOwner:owner});
        assert.equal(reopened.job.id,job.id);
        const appended=await repo.validateAndPromoteJobSnapshot(args);
        createdSnapshotIds.push(appended.snapshotId);
        assert.equal(appended.status,'PROMOTED');
        assert.equal(appended.provisionCount,405+delta.length);
        assert.equal(appended.normalizedSha256,validateCorpusProvisions([...rows,...delta]).normalizedSha256);
        const [finished]=await db.select().from(legalCorpusSyncJobs).where(eq(legalCorpusSyncJobs.id,job.id));
        assert.equal(finished?.status,'COMPLETED');
        assert.equal(finished?.targetSnapshotId,appended.snapshotId);
        assert.equal((await repo.getActiveSnapshot('CZ_STATUTE'))?.id,appended.snapshotId);
        await assert.rejects(repo.validateAndPromoteJobSnapshot(args),/Active corpus changed/);
        const back=await repo.rollbackActiveSnapshot('CZ_STATUTE');
        assert.equal(back.activeSnapshotId,parent.snapshotId);
        // Old completed payload is duplicated exactly by its retained rollback snapshot.
        const old=sql`clock_timestamp()-interval '8 days'`;
        const stage=async(status:'COMPLETED'|'FAILED',provisions:readonly NormalizedLegalProvision[],age:boolean)=>{
          const {job:other}=await repo.startOrResumeSyncJob({collection:'CZ_STATUTE',channel:'ESBIRKA_SPARQL',mode:'FULL_CORPUS',requestedActs:[different.act],forceNew:true});
          createdJobIds.push(other.id);
          await repo.saveStagedActBatch({jobId:other.id,act:different.act,batchIndex:0,rawSha256:'9'.repeat(64),rawByteLength:100,provisions,markActCompleted:true});
          await db.update(legalCorpusSyncJobs).set({status,targetSnapshotId:appended.snapshotId,completedAt:age?old:sql`clock_timestamp()`}).where(eq(legalCorpusSyncJobs.id,other.id));
          return other.id;
        };
        const failed=await stage('FAILED',delta,true);
        const recent=await stage('COMPLETED',delta,false);
        const changed=await stage('COMPLETED',delta.map(p=>({...p,actTitle:p.actTitle+' fixture'})),true);
        await db.update(legalCorpusSyncJobs).set({completedAt:old}).where(eq(legalCorpusSyncJobs.id,job.id));
        await db.update(legalCorpusSyncState).set({activeJobId:job.id}).where(eq(legalCorpusSyncState.collection,'CZ_STATUTE'));
        assert.equal(await repo.reclaimCompletedStagingPayloads('CZ_STATUTE',owner),0);
        await db.update(legalCorpusSyncState).set({activeJobId:null}).where(eq(legalCorpusSyncState.collection,'CZ_STATUTE'));
        await assert.rejects(repo.reclaimCompletedStagingPayloads('CZ_STATUTE','wrong-owner'),e=>e instanceof LegalCorpusPromotionFenceError&&e.reason==='LEASE_LOST');
        assert.equal(await repo.reclaimCompletedStagingPayloads('CZ_STATUTE',owner),1);
        assert.equal(await repo.reclaimCompletedStagingPayloads('CZ_STATUTE',owner),0);
        const staged=await db.select().from(legalCorpusStagedBatches).where(inArray(legalCorpusStagedBatches.jobId,[job.id,failed,recent,changed]));
        const cleared=staged.find(b=>b.jobId===job.id);
        assert.deepEqual(cleared?.provisionsJson,[]);
        assert.equal(cleared?.rawSha256,'9'.repeat(64));
        assert.equal(cleared?.provisionCount,delta.length);
        for(const other of [failed,recent,changed])assert.equal(staged.find(b=>b.jobId===other)?.provisionsJson.length,delta.length);
        assert.equal((await repo.getActiveSnapshot('CZ_STATUTE'))?.id,parent.snapshotId);
        assert.equal((await db.select().from(legalCorpusProvisions).where(eq(legalCorpusProvisions.snapshotId,appended.snapshotId))).length,405+delta.length);
      }finally{await repo.releaseSyncLease('CZ_STATUTE',owner);}
    });

    it('never crowds out a date-effective explicit citation behind more than 120 lexical matches',async()=>{
      const real=await loadRealProvisions();
      const target=real.find(p=>p.act==='40/2009'&&p.provision==='§ 205'&&p.effectiveFrom<='2025-01-15'&&(!p.effectiveTo||p.effectiveTo>'2025-01-15'));
      assert.ok(target);
      // Earlier-sorting synthetic acts deliberately share the exact same search words.
      const distractors:NormalizedLegalProvision[]=Array.from({length:135},(_,i)=>({
        ...target,id:'33333333-3333-5333-8333-'+(i+1).toString(16).padStart(12,'0'),
        act:'1/1990',actTitle:'Synthetic lexical distractor',provision:'§ '+(1000+i),
      }));
      const prefix:NormalizedLegalProvision={...target,id:'44444444-4444-5444-8444-444444444444',provision:'§ 2050'};
      const created=await repo.promoteProvisionsSnapshot({
        collection:'CZ_STATUTE',channel:'ESBIRKA_SPARQL',sourceEndpoint:'https://opendata.eselpoint.gov.cz/sparql',
        rawSha256:'c'.repeat(64),provisions:[...distractors,prefix,target],
      });
      createdSnapshotIds.push(created.snapshotId);
      assert.equal(created.status,'PROMOTED');
      const result=await repo.queryEffectiveProvisions({question:'§ 205 zákona č. 40/2009 Sb. krádež',decisionDate:'2025-01-15',maxResults:1});
      assert.equal(result.provisions[0]?.id,target.id);
      assert.ok(result.totalCandidates<=120);
      const prefixResult=await repo.queryEffectiveProvisions({question:'§ 2050 zákona č. 40/2009 Sb. krádež',decisionDate:'2025-01-15',maxResults:1});
      assert.equal(prefixResult.provisions[0]?.id,prefix.id);
      // A healthy but incomplete index returns only a misleading nearby provision.
      await repo.updateSearchIndexState('CZ_STATUTE',{status:'READY',syncedSnapshotId:created.snapshotId});
      let searches=0;
      const incompleteIndex:TypesenseLegalCorpusClient={
        health:{async retrieve(){return {ok:true};}},
        collections(){return {
          documents(){return {
            async import(docs){return docs.map(()=>({success:true}));},
            async delete(){return {};},
            async search(){searches++;return {found:1,hits:[{document:{provision_id:prefix.id}}]};},
          };},
        };},
      };
      const hybrid=new HybridLegalCorpusSearchService(repo,incompleteIndex);
      const exact=await hybrid.search({question:'§ 205 zákona č. 40/2009 Sb. krádež',decisionDate:'2025-01-15',maxResults:1});
      assert.equal(searches,1);
      assert.equal(exact.provisions[0]?.id,target.id);
      assert.equal(exact.engine,'POSTGRES_FALLBACK');
      assert.equal(exact.degradedReason,null);
      const combined=await hybrid.search({question:'§ 205 zákona č. 40/2009 Sb. krádež',decisionDate:'2025-01-15',maxResults:2,maxContextChars:30000});
      assert.deepEqual(combined.provisions.map(p=>p.id),[target.id,prefix.id]);
      assert.equal(combined.engine,'TYPESENSE');
      assert.ok(combined.provisions.reduce((n,p)=>n+p.text.length,0)<=30000);
    });

    it('rejects late staging and failure writes after lease transfer or pause',async()=>{
      const [seed]=await loadRealProvisions();
      assert.ok(seed);
      const {job}=await repo.startOrResumeSyncJob({collection:'CZ_STATUTE',channel:'ESBIRKA_SPARQL',mode:'FULL_CORPUS',requestedActs:[seed.act],forceNew:true});
      createdJobIds.push(job.id);
      const old='staging-old-owner',current='staging-new-owner';
      const stage={jobId:job.id,act:seed.act,batchIndex:0,rawSha256:'d'.repeat(64),rawByteLength:100,provisions:[seed],markActCompleted:true};
      const fail={jobId:job.id,collection:'CZ_STATUTE' as const,leaseOwner:old,act:seed.act,error:'late error',cursor:{}};
      assert.equal((await repo.acquireSyncLease('CZ_STATUTE',old)).acquired,true);
      await db.update(legalCorpusSyncState).set({leaseExpiresAt:sql`clock_timestamp()-interval '1 second'`}).where(eq(legalCorpusSyncState.collection,'CZ_STATUTE'));
      assert.equal((await repo.acquireSyncLease('CZ_STATUTE',current)).acquired,true);
      try{
        const reason=(expected:string)=>(e:unknown)=>e instanceof LegalCorpusPromotionFenceError&&e.reason===expected;
        const request={collection:'CZ_STATUTE' as const,channel:'ESBIRKA_SPARQL' as const,mode:'FULL_CORPUS' as const,requestedActs:[seed.act]};
        await assert.rejects(repo.startOrResumeSyncJob({...request,leaseOwner:old}),reason('LEASE_LOST'));
        await assert.rejects(repo.startOrResumeSyncJob({...request,leaseOwner:old,forceNew:true}),reason('LEASE_LOST'));
        const resumed=await repo.startOrResumeSyncJob({...request,leaseOwner:current});
        assert.equal(resumed.job.id,job.id);
        assert.equal(resumed.resumed,true);
        await assert.rejects(repo.saveStagedActBatch({...stage,fence:{collection:'CZ_STATUTE',leaseOwner:old}}),reason('LEASE_LOST'));
        await assert.rejects(repo.failStagedAct(fail),reason('LEASE_LOST'));
        assert.equal(await repo.pauseOwnedSyncJob({collection:'CZ_STATUTE',leaseOwner:old,jobId:job.id,reason:'late shutdown'}),false);
        await repo.pauseSync('CZ_STATUTE','Fixture mid-fetch pause');
        await assert.rejects(repo.startOrResumeSyncJob({...request,leaseOwner:current}),reason('PAUSED'));
        await assert.rejects(repo.startOrResumeSyncJob({...request,leaseOwner:current,forceNew:true}),reason('PAUSED'));
        await assert.rejects(repo.saveStagedActBatch({...stage,fence:{collection:'CZ_STATUTE',leaseOwner:current}}),reason('PAUSED'));
        await assert.rejects(repo.failStagedAct({...fail,leaseOwner:current}),reason('PAUSED'));
        assert.equal((await db.select().from(legalCorpusStagedBatches).where(eq(legalCorpusStagedBatches.jobId,job.id))).length,0);
        assert.equal(await repo.pauseOwnedSyncJob({collection:'CZ_STATUTE',leaseOwner:current,jobId:job.id,reason:'operator pause',cursor:{fixture:true}}),true);
        assert.equal(await repo.pauseOwnedSyncJob({collection:'CZ_STATUTE',leaseOwner:current,jobId:job.id,reason:'duplicate pause'}),false);
        const [pausedJob]=await db.select().from(legalCorpusSyncJobs).where(eq(legalCorpusSyncJobs.id,job.id));
        assert.equal(pausedJob?.status,'PAUSED');
        assert.equal(pausedJob?.lastError,'operator pause');
        assert.deepEqual(pausedJob?.cursorJson,{fixture:true});
        await repo.resumeSync('CZ_STATUTE');
        const reopened=await repo.startOrResumeSyncJob({...request,leaseOwner:current});
        assert.equal(reopened.job.id,job.id);
        const replacement=await repo.startOrResumeSyncJob({...request,mode:'INCREMENTAL',forceNew:true,leaseOwner:current});
        createdJobIds.push(replacement.job.id);
        await assert.rejects(repo.saveStagedActBatch({...stage,fence:{collection:'CZ_STATUTE',leaseOwner:current}}),/no longer active/);
        await assert.rejects(repo.failStagedAct({...fail,leaseOwner:current}),/no longer active/);
        assert.equal((await db.select().from(legalCorpusStagedBatches).where(eq(legalCorpusStagedBatches.jobId,job.id))).length,0);
        const restored=await repo.startOrResumeSyncJob({...request,leaseOwner:current});
        assert.equal(restored.job.id,job.id);
        await repo.saveStagedActBatch({...stage,fence:{collection:'CZ_STATUTE',leaseOwner:current}});
        await assert.rejects(repo.saveStagedActBatch({...stage,rawSha256:'e'.repeat(64),fence:{collection:'CZ_STATUTE',leaseOwner:current}}),/overwrite completed/);
        await assert.rejects(repo.failStagedAct({...fail,leaseOwner:current}),/no longer eligible/);
        const [saved]=await db.select().from(legalCorpusStagedBatches).where(eq(legalCorpusStagedBatches.jobId,job.id));
        assert.equal(saved?.rawSha256,stage.rawSha256);
        const [checkpoint]=await db.select().from(legalCorpusSyncJobs).where(eq(legalCorpusSyncJobs.id,job.id));
        assert.equal(checkpoint?.status,'RUNNING');
        assert.equal(checkpoint?.completedActCount,1);
        assert.deepEqual(checkpoint?.failedActsJson,{});
      }finally{await repo.resumeSync('CZ_STATUTE');await repo.releaseSyncLease('CZ_STATUTE',current);}
    });

    it('commits full-import terminal receipts with activation, unchanged and rejection',async()=>{
      const [seed]=await loadRealProvisions();
      assert.ok(seed);
      const collection='CZ_STATUTE' as const,channel='ESBIRKA_SPARQL' as const;
      const sourceEndpoint='https://opendata.eselpoint.gov.cz/sparql';
      const baseline=await repo.promoteProvisionsSnapshot({collection,channel,sourceEndpoint,rawSha256:'a'.repeat(64),provisions:[seed]});
      createdSnapshotIds.push(baseline.snapshotId);
      assert.equal(baseline.status,'PROMOTED');
      const owner='terminal-fixture-owner';
      assert.equal((await repo.acquireSyncLease(collection,owner)).acquired,true);
      try{
        const create=async(provision:NormalizedLegalProvision,complete=true)=>{
          const {job}=await repo.startOrResumeSyncJob({collection,channel,mode:'INCREMENTAL',requestedActs:[seed.act],forceNew:true,leaseOwner:owner});
          createdJobIds.push(job.id);
          await repo.saveStagedActBatch({jobId:job.id,act:seed.act,batchIndex:0,rawSha256:'b'.repeat(64),rawByteLength:100,provisions:[provision],markActCompleted:complete,fence:{collection,leaseOwner:owner}});
          return {jobId:job.id,collection,channel,sourceEndpoint,leaseOwner:owner};
        };
        const incomplete=await create(seed,false);
        await assert.rejects(repo.validateAndPromoteJobSnapshot(incomplete),/checkpoint is incomplete/);
        const unchanged=await create(seed);
        await assert.rejects(repo.validateAndPromoteJobSnapshot(incomplete),/no longer active/);
        const same=await repo.validateAndPromoteJobSnapshot(unchanged);
        assert.equal(same.status,'UNCHANGED');
        const [sameJob]=await db.select().from(legalCorpusSyncJobs).where(eq(legalCorpusSyncJobs.id,unchanged.jobId));
        assert.equal(sameJob?.status,'COMPLETED');
        assert.equal(sameJob?.targetSnapshotId,baseline.snapshotId);
        await assert.rejects(repo.validateAndPromoteJobSnapshot(unchanged),/no longer active/);
        const invalid=await create({...seed,sha256:'0'.repeat(64)});
        const rejected=await repo.validateAndPromoteJobSnapshot(invalid);
        createdSnapshotIds.push(rejected.snapshotId);
        assert.equal(rejected.status,'REJECTED');
        const [badJob]=await db.select().from(legalCorpusSyncJobs).where(eq(legalCorpusSyncJobs.id,invalid.jobId));
        assert.equal(badJob?.status,'FAILED');
        assert.equal(badJob?.targetSnapshotId,rejected.snapshotId);
        assert.equal((await repo.getActiveSnapshot(collection))?.id,baseline.snapshotId);
        const changed=await create({...seed,heading:seed.heading+' fixture'});
        const promoted=await repo.validateAndPromoteJobSnapshot(changed);
        createdSnapshotIds.push(promoted.snapshotId);
        assert.equal(promoted.status,'PROMOTED');
        const [done]=await db.select().from(legalCorpusSyncJobs).where(eq(legalCorpusSyncJobs.id,changed.jobId));
        assert.equal(done?.status,'COMPLETED');
        assert.equal(done?.targetSnapshotId,promoted.snapshotId);
        assert.equal((await repo.getActiveSnapshot(collection))?.id,promoted.snapshotId);
      }finally{await repo.releaseSyncLease(collection,owner);}
    });
  },
);
