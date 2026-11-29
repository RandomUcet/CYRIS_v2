import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as zlib from 'node:zlib';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import { eq, inArray, sql } from 'drizzle-orm';
import { HeadBucketCommand, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import {
  getDbClient,
  closeDatabaseConnection,
  outboxEvents,
  OutboxStatus,
  events,
  users,
  resources,
  persons,
  documents,
  operationalTasks,
  medicalEncounters,
  technicalIndicators,
  scenarioInjects,
  scenarioInjectActions,
  operationalHolds,
  releaseScenarioInject,
  reconcileScenario,
  defaultSearchProjectionRegistry,
} from '@cyris/db';
import { generateId } from '@cyris/shared';
import { OutboxProcessorService } from './outbox-processor.service.js';

const gunzipAsync = promisify(zlib.gunzip);

const testDbUrl = process.env.CYRIS_TEST_DATABASE_URL;
const hasIsolatedDb =
  process.env.CYRIS_TEST_DATABASE_ISOLATED === 'true' &&
  Boolean(testDbUrl) &&
  (() => {
    try {
      return ['localhost', '127.0.0.1', '::1'].includes(new URL(testDbUrl!).hostname);
    } catch {
      return false;
    }
  })();

const dbSkipReason =
  !hasIsolatedDb &&
  'NOT RUN: CYRIS_TEST_DATABASE_URL and CYRIS_TEST_DATABASE_ISOLATED=true for an isolated local disposable database are required';

function createMockTypesense(handlers?: {
  onUpsert?: (doc: Record<string, unknown>) => Promise<void> | void;
  onDelete?: (docId: string) => Promise<void> | void;
}) {
  const upserted: Record<string, unknown>[] = [];
  const deleted: string[] = [];

  const client = {
    collections: () => ({
      retrieve: async () => ({ name: 'cyris_global_search' }),
      create: async () => ({ name: 'cyris_global_search' }),
      documents: (docId?: string) => ({
        upsert: async (doc: Record<string, unknown>) => {
          if (handlers?.onUpsert) {
            await handlers.onUpsert(doc);
          }
          upserted.push(doc);
          return doc;
        },
        delete: async () => {
          if (handlers?.onDelete && docId) {
            await handlers.onDelete(docId);
          }
          if (docId) deleted.push(docId);
          return { id: docId };
        },
      }),
    }),
  };

  return { client: client as any, upserted, deleted };
}

function createMockS3(handlers?: {
  onSend?: (command: unknown) => Promise<unknown>;
}) {
  const sent: unknown[] = [];
  const s3Client = {
    send: async (command: unknown) => {
      sent.push(command);
      if (handlers?.onSend) {
        return handlers.onSend(command);
      }
      return {};
    },
  };
  return { s3Client: s3Client as any, sent };
}

test('SearchProjectionRegistry resolves canonical types for aliases', () => {
  assert.equal(defaultSearchProjectionRegistry.resolveCanonicalType('task'), 'operational_task');
  assert.equal(defaultSearchProjectionRegistry.resolveCanonicalType('TASK'), 'operational_task');
  assert.equal(defaultSearchProjectionRegistry.resolveCanonicalType('operational_task'), 'operational_task');
  assert.equal(defaultSearchProjectionRegistry.resolveCanonicalType('medical'), 'medical_encounter');
  assert.equal(defaultSearchProjectionRegistry.resolveCanonicalType('indicator'), 'technical_indicator');
  assert.equal(defaultSearchProjectionRegistry.resolveCanonicalType('document'), 'document');
  assert.equal(defaultSearchProjectionRegistry.resolveCanonicalType('unknown_type'), 'unknown_type');
});

test(
  'outbox processor concurrency, backoff/dead-letter, lease recovery, audit/doc/search idempotency, and scenario sync',
  { skip: dbSkipReason },
  async (t) => {
    const db = getDbClient({ url: testDbUrl! });
    const createdOutboxIds: string[] = [];
    const createdEventIds: string[] = [];
    const createdUserIds: string[] = [];

    // Ensure clean outbox state for deterministic batch tests in the isolated DB.
    await db.execute(sql`DELETE FROM outbox_events`);

    const cleanupOutbox = async () => {
      if (createdOutboxIds.length > 0) {
        await db.delete(outboxEvents).where(inArray(outboxEvents.id, createdOutboxIds)).catch(() => undefined);
        createdOutboxIds.length = 0;
      }
      await db.execute(sql`DELETE FROM outbox_events`).catch(() => undefined);
    };

    try {
      await t.test('1. Two concurrent workers claim disjoint rows via FOR UPDATE SKIP LOCKED with zero duplicates', async () => {
        await cleanupOutbox();
        const total = 40;
        const ids: string[] = [];
        const baseTime = new Date(Date.now() - 60_000);

        for (let i = 0; i < total; i++) {
          const id = generateId();
          ids.push(id);
          createdOutboxIds.push(id);
          await db.insert(outboxEvents).values({
            id,
            eventType: 'search.delete',
            status: OutboxStatus.PENDING,
            payload: { type: 'document', id: `doc-${i}` },
            createdAt: new Date(baseTime.getTime() + i * 10),
          });
        }

        const workerADeleted: string[] = [];
        const workerBDeleted: string[] = [];

        const tsA = createMockTypesense({
          onDelete: async (docId) => {
            await new Promise((r) => setTimeout(r, 5));
            workerADeleted.push(docId);
          },
        });
        const tsB = createMockTypesense({
          onDelete: async (docId) => {
            await new Promise((r) => setTimeout(r, 5));
            workerBDeleted.push(docId);
          },
        });

        const workerA = new OutboxProcessorService({
          db,
          typesenseClient: tsA.client,
          s3Client: createMockS3().s3Client,
          leaseMs: 30_000,
        });
        const workerB = new OutboxProcessorService({
          db,
          typesenseClient: tsB.client,
          s3Client: createMockS3().s3Client,
          leaseMs: 30_000,
        });

        const [countA, countB] = await Promise.all([
          workerA.processPendingOutbox(20),
          workerB.processPendingOutbox(20),
        ]);

        assert.equal(countA + countB, total);
        assert.ok(countA > 0 && countB > 0, `Expected both workers to claim rows, got A=${countA}, B=${countB}`);

        const combined = [...workerADeleted, ...workerBDeleted];
        assert.equal(combined.length, total);
        assert.equal(new Set(combined).size, total, 'Zero duplicate deliveries across concurrent workers');

        const overlap = workerADeleted.filter((id) => workerBDeleted.includes(id));
        assert.deepEqual(overlap, []);

        const rows = await db.select().from(outboxEvents).where(inArray(outboxEvents.id, ids));
        assert.equal(rows.length, total);
        for (const row of rows) {
          assert.equal(row.status, OutboxStatus.PROCESSED);
          assert.ok(row.processedAt);
        }
      });

      await t.test('2. 55 poison-pill rows backoff, record last_error, transition to FAILED at maxRetries, and never starve healthy rows', async () => {
        await cleanupOutbox();
        const poisonCount = 55;
        const healthyCount = 10;
        const poisonIds: string[] = [];
        const healthyIds: string[] = [];
        const baseTime = new Date(Date.now() - 120_000);

        for (let i = 0; i < poisonCount; i++) {
          const id = generateId();
          poisonIds.push(id);
          createdOutboxIds.push(id);
          await db.insert(outboxEvents).values({
            id,
            eventType: 'search.delete',
            status: OutboxStatus.PENDING,
            payload: { type: 'document', id: `poison-${i}` },
            createdAt: new Date(baseTime.getTime() + i),
          });
        }

        for (let i = 0; i < healthyCount; i++) {
          const id = generateId();
          healthyIds.push(id);
          createdOutboxIds.push(id);
          await db.insert(outboxEvents).values({
            id,
            eventType: 'search.delete',
            status: OutboxStatus.PENDING,
            payload: { type: 'document', id: `healthy-${i}` },
            createdAt: new Date(baseTime.getTime() + 10_000 + i),
          });
        }

        const hugeErrorMessage = `Typesense 503 upstream failure Bearer secret_token_123 ${'X'.repeat(3000)}`;
        const mockTs = createMockTypesense({
          onDelete: async (docId) => {
            if (docId.includes('poison-')) {
              throw new Error(hugeErrorMessage);
            }
          },
        });

        const processor = new OutboxProcessorService({
          db,
          typesenseClient: mockTs.client,
          s3Client: createMockS3().s3Client,
          maxRetries: 3,
          baseBackoffMs: 400,
          maxBackoffMs: 600,
          leaseMs: 30_000,
        });

        // Tick 1: claims first 50 poison pills -> all fail and enter backoff (processed_at in future)
        const tick1 = await processor.processPendingOutbox(50);
        assert.equal(tick1, 0);

        // Tick 2 (immediately, while first 50 poison pills are backed off): claims remaining 5 poison pills + all 10 healthy rows!
        const tick2 = await processor.processPendingOutbox(50);
        assert.equal(tick2, healthyCount, 'Healthy rows queued behind 55 poison pills must process immediately without starvation');

        const healthyRows = await db.select().from(outboxEvents).where(inArray(outboxEvents.id, healthyIds));
        assert.ok(healthyRows.every((r) => r.status === OutboxStatus.PROCESSED));

        // Drain retries until all 55 poison pills reach FAILED at maxRetries = 3
        for (let round = 0; round < 10; round++) {
          await new Promise((r) => setTimeout(r, 650));
          await processor.processPendingOutbox(100);
          const poisonState = await db.select().from(outboxEvents).where(inArray(outboxEvents.id, poisonIds));
          if (poisonState.every((r) => r.status === OutboxStatus.FAILED)) {
            break;
          }
        }

        const finalPoisonRows = await db.select().from(outboxEvents).where(inArray(outboxEvents.id, poisonIds));
        for (const row of finalPoisonRows) {
          assert.equal(row.status, OutboxStatus.FAILED);
          assert.equal(row.retryCount, 3);
          assert.ok(row.lastError && row.lastError.length <= 2000, 'lastError must be truncated to <= 2000 chars');
          assert.ok(!row.lastError.includes('secret_token_123'), 'Bearer tokens must be redacted in lastError');
          assert.ok(row.processedAt);
        }

        // Subsequent poll must return 0 (FAILED rows are never re-claimed)
        assert.equal(await processor.processPendingOutbox(50), 0);
      });

      await t.test('3. Abandoned PROCESSING rows with expired lease are reclaimed and processed or dead-lettered', async () => {
        await cleanupOutbox();
        const recoverableId = generateId();
        const exhaustedId = generateId();
        const activeLeaseId = generateId();
        createdOutboxIds.push(recoverableId, exhaustedId, activeLeaseId);

        const expiredAt = new Date(Date.now() - 5_000);
        const futureLease = new Date(Date.now() + 300_000);

        await db.insert(outboxEvents).values([
          {
            id: recoverableId,
            eventType: 'search.delete',
            status: OutboxStatus.PROCESSING,
            retryCount: 0,
            payload: { type: 'document', id: 'recovered-doc' },
            processedAt: expiredAt,
          },
          {
            id: exhaustedId,
            eventType: 'search.delete',
            status: OutboxStatus.PROCESSING,
            retryCount: 2,
            payload: { type: 'document', id: 'exhausted-doc' },
            processedAt: expiredAt,
          },
          {
            id: activeLeaseId,
            eventType: 'search.delete',
            status: OutboxStatus.PROCESSING,
            retryCount: 0,
            payload: { type: 'document', id: 'active-lease-doc' },
            processedAt: futureLease,
          },
        ]);

        const mockTs = createMockTypesense();
        const processor = new OutboxProcessorService({
          db,
          typesenseClient: mockTs.client,
          s3Client: createMockS3().s3Client,
          maxRetries: 3,
          baseBackoffMs: 0,
          maxBackoffMs: 0,
          leaseMs: 30_000,
        });

        const processed = await processor.processPendingOutbox(50);
        assert.equal(processed, 1);
        assert.deepEqual(mockTs.deleted, ['document:recovered-doc']);

        const [recovered] = await db.select().from(outboxEvents).where(eq(outboxEvents.id, recoverableId));
        const [exhausted] = await db.select().from(outboxEvents).where(eq(outboxEvents.id, exhaustedId));
        const [active] = await db.select().from(outboxEvents).where(eq(outboxEvents.id, activeLeaseId));

        assert.equal(recovered!.status, OutboxStatus.PROCESSED);
        assert.equal(recovered!.retryCount, 1);
        assert.equal(exhausted!.status, OutboxStatus.FAILED);
        assert.equal(exhausted!.retryCount, 3);
        assert.equal(exhausted!.lastError, 'Recovered abandoned processing lease');
        assert.equal(active!.status, OutboxStatus.PROCESSING);
        assert.equal(active!.retryCount, 0);
      });

      await t.test('Expired worker cannot complete or fail a reclaimed generation',async()=>{
        for(const lateFailure of [false,true]){
          await cleanupOutbox();
          const id=generateId();createdOutboxIds.push(id);
          await db.insert(outboxEvents).values({id,eventType:'search.delete',status:OutboxStatus.PENDING,payload:{type:'document',id:'fenced-fixture'}});
          let enteredA!:()=>void,releaseA!:()=>void,enteredB!:()=>void,releaseB!:()=>void;
          const aEntered=new Promise<void>(r=>{enteredA=r;}),aRelease=new Promise<void>(r=>{releaseA=r;});
          const bEntered=new Promise<void>(r=>{enteredB=r;}),bRelease=new Promise<void>(r=>{releaseB=r;});
          const a=new OutboxProcessorService({db,s3Client:createMockS3().s3Client,typesenseClient:createMockTypesense({onDelete:async()=>{enteredA();await aRelease;if(lateFailure)throw Error('late old owner');}}).client,baseBackoffMs:0,leaseMs:30000});
          const b=new OutboxProcessorService({db,s3Client:createMockS3().s3Client,typesenseClient:createMockTypesense({onDelete:async()=>{enteredB();await bRelease;}}).client,baseBackoffMs:0,leaseMs:30000});
          const first=a.processPendingOutbox(1);
          await aEntered;
          // Deterministically expire A's lease without sleeping.
          await db.update(outboxEvents).set({processedAt:new Date(Date.now()-1000)}).where(eq(outboxEvents.id,id));
          const second=b.processPendingOutbox(1);
          try{
            await bEntered;releaseA();
            assert.equal(await first,0);
            const [current]=await db.select().from(outboxEvents).where(eq(outboxEvents.id,id));
            assert.equal(current?.status,OutboxStatus.PROCESSING);
            assert.equal(current?.retryCount,1);
          }finally{releaseA();releaseB();await Promise.allSettled([first,second]);}
          assert.equal(await second,1);
          const [done]=await db.select().from(outboxEvents).where(eq(outboxEvents.id,id));
          assert.equal(done?.status,OutboxStatus.PROCESSED);
          assert.equal(done?.retryCount,1);
        }
      });

      await t.test('4. audit.archival retries on S3 failure, uses deterministic S3 key, caches ensureAuditBucket, and gzips async', async () => {
        await cleanupOutbox();
        const auditId1 = generateId();
        const auditId2 = generateId();
        createdOutboxIds.push(auditId1, auditId2);

        const anchor = new Date('2026-05-10T12:00:00.000Z');
        await db.insert(outboxEvents).values([
          {
            id: auditId1,
            eventType: 'audit.archival',
            status: OutboxStatus.PENDING,
            payload: { action: 'test.one', id: auditId1 },
            createdAt: anchor,
          },
          {
            id: auditId2,
            eventType: 'audit.archival',
            status: OutboxStatus.PENDING,
            payload: { action: 'test.two', id: auditId2 },
            createdAt: new Date(anchor.getTime() + 1000),
          },
        ]);

        let putAttempts = 0;
        let headBucketCalls = 0;
        const uploadedKeys: string[] = [];
        let uploadedBody: Buffer | null = null;

        const { s3Client } = createMockS3({
          onSend: async (command) => {
            if (command instanceof HeadBucketCommand) {
              headBucketCalls++;
              return {};
            }
            if (command instanceof PutObjectCommand) {
              putAttempts++;
              uploadedKeys.push(command.input.Key!);
              if (putAttempts === 1) {
                throw new Error('Transient S3 503 SlowDown');
              }
              uploadedBody = Buffer.from(command.input.Body as Uint8Array);
              return {};
            }
            return {};
          },
        });

        const processor = new OutboxProcessorService({
          db,
          s3Client,
          typesenseClient: createMockTypesense().client,
          maxRetries: 3,
          baseBackoffMs: 0,
          maxBackoffMs: 0,
        });

        // Attempt 1 fails -> retries recorded, NOT silently swallowed!
        assert.equal(await processor.processPendingOutbox(50), 0);
        assert.equal(headBucketCalls, 2, 'First batch checks both buckets once');

        const afterFail = await db.select().from(outboxEvents).where(inArray(outboxEvents.id, [auditId1, auditId2]));
        for (const row of afterFail) {
          assert.equal(row.status, OutboxStatus.PENDING);
          assert.equal(row.retryCount, 1);
          assert.match(row.lastError ?? '', /SlowDown/);
        }

        // Attempt 2 succeeds -> deterministic key matches Attempt 1, and HeadBucket is cached (0 new calls!)
        assert.equal(await processor.processPendingOutbox(50), 2);
        assert.equal(headBucketCalls, 2, 'ensureAuditBucket must be cached after first verification');
        assert.equal(uploadedKeys.length, 2);
        assert.equal(uploadedKeys[0], uploadedKeys[1], 'Retries must overwrite the same deterministic S3 key');
        assert.match(uploadedKeys[0]!, /^audit\/2026\/05\/10\/[0-9a-f]{32}\.ndjson\.gz$/);

        assert.ok(uploadedBody);
        const decompressed = (await gunzipAsync(uploadedBody!)).toString('utf-8').trim().split('\n');
        assert.equal(decompressed.length, 2);
      });

      await t.test('5. document.extract_text enforces byte cap and distinguishes transient S3 errors from permanent errors', async () => {
        await cleanupOutbox();
        const eventId = generateId();
        const userId = generateId();
        const transientDocId = generateId();
        const oversizeDocId = generateId();
        const corruptPdfDocId = generateId();
        createdEventIds.push(eventId);
        createdUserIds.push(userId);

        await db.insert(users).values({ id: userId, email: `doc-${userId}@test.invalid`, displayName: 'Doc Tester' });
        await db.insert(events).values({ id: eventId, slug: `doc-${eventId.slice(0, 8)}`, name: 'Doc Event', status: 'ACTIVE' });

        for (const [docId, mime, key] of [
          [transientDocId, 'text/plain', 'docs/transient.txt'],
          [oversizeDocId, 'text/plain', 'docs/oversize.txt'],
          [corruptPdfDocId, 'application/pdf', 'docs/corrupt.pdf'],
        ] as const) {
          await db.insert(resources).values({ id: docId, eventId, resourceType: 'document', visibility: 'EVENT', ownerUserId: userId });
          await db.insert(documents).values({
            id: docId,
            eventId,
            documentNumber: `DOC-${docId.slice(0, 6)}`,
            title: key,
            documentType: 'REPORT',
            status: 'ACTIVE',
            originalFilename: key,
            mimeType: mime,
            byteSize: 100,
            objectKey: key,
            sha256: '0'.repeat(64),
            uploadedByUserId: userId,
            textExtractionStatus: 'PENDING',
          });
        }

        const outboxTransientId = generateId();
        const outboxOversizeId = generateId();
        const outboxCorruptId = generateId();
        createdOutboxIds.push(outboxTransientId, outboxOversizeId, outboxCorruptId);

        await db.insert(outboxEvents).values([
          {
            id: outboxTransientId,
            eventType: 'document.extract_text',
            status: OutboxStatus.PENDING,
            payload: { documentId: transientDocId, objectKey: 'docs/transient.txt', mimeType: 'text/plain' },
          },
          {
            id: outboxOversizeId,
            eventType: 'document.extract_text',
            status: OutboxStatus.PENDING,
            payload: { documentId: oversizeDocId, objectKey: 'docs/oversize.txt', mimeType: 'text/plain' },
          },
          {
            id: outboxCorruptId,
            eventType: 'document.extract_text',
            status: OutboxStatus.PENDING,
            payload: { documentId: corruptPdfDocId, objectKey: 'docs/corrupt.pdf', mimeType: 'application/pdf' },
          },
        ]);

        let transientAttempts = 0;
        const { s3Client } = createMockS3({
          onSend: async (command) => {
            if (command instanceof GetObjectCommand) {
              if (command.input.Key === 'docs/transient.txt') {
                transientAttempts++;
                if (transientAttempts === 1) {
                  const err = Object.assign(new Error('S3 connection reset'), {
                    name: 'ServiceUnavailable',
                    $metadata: { httpStatusCode: 503 },
                  });
                  throw err;
                }
                return { ContentLength: 11, Body: Readable.from([Buffer.from('Hello CYRIS')]) };
              }
              if (command.input.Key === 'docs/oversize.txt') {
                // Streaming body exceeding maxExtractBytes = 64
                return { Body: Readable.from([Buffer.alloc(40, 65), Buffer.alloc(40, 66)]) };
              }
              if (command.input.Key === 'docs/corrupt.pdf') {
                return { ContentLength: 16, Body: Readable.from([Buffer.from('NOT-A-VALID-PDF!')]) };
              }
            }
            return {};
          },
        });

        const processor = new OutboxProcessorService({
          db,
          s3Client,
          typesenseClient: createMockTypesense().client,
          maxRetries: 3,
          baseBackoffMs: 0,
          maxBackoffMs: 0,
          maxExtractBytes: 64,
        });

        // Tick 1: oversize & corrupt finish permanently (2 PROCESSED), transient fails and schedules retry (stays PENDING!)
        const tick1 = await processor.processPendingOutbox(50);
        assert.equal(tick1, 2);

        const [docTransient1] = await db.select().from(documents).where(eq(documents.id, transientDocId));
        const [docOversize] = await db.select().from(documents).where(eq(documents.id, oversizeDocId));
        const [docCorrupt] = await db.select().from(documents).where(eq(documents.id, corruptPdfDocId));
        const [obTransient1] = await db.select().from(outboxEvents).where(eq(outboxEvents.id, outboxTransientId));

        assert.equal(docTransient1!.textExtractionStatus, 'PENDING', 'Transient S3 error must NOT mark document FAILED on retryable attempt');
        assert.equal(obTransient1!.status, OutboxStatus.PENDING);
        assert.equal(obTransient1!.retryCount, 1);
        assert.equal(docOversize!.textExtractionStatus, 'FAILED');
        assert.equal(docCorrupt!.textExtractionStatus, 'FAILED');

        // Tick 2: transient doc succeeds on retry (plus 2 enqueued search.upsert events from tick 1!)
        await processor.processPendingOutbox(50);
        const [docTransient2] = await db.select().from(documents).where(eq(documents.id, transientDocId));
        assert.equal(docTransient2!.textExtractionStatus, 'COMPLETED');
        assert.equal(docTransient2!.extractedText, 'Hello CYRIS');
      });

      await t.test('6. Canonical alias deletion, deduplicated SearchProjectionRegistry reindex, and bounded streamDocumentBatches', async () => {
        await cleanupOutbox();
        const eventId = generateId();
        const userId = generateId();
        createdEventIds.push(eventId);
        createdUserIds.push(userId);

        await db.insert(users).values({ id: userId, email: `search-${userId}@test.invalid`, displayName: 'Search Tester' });
        await db.insert(events).values({ id: eventId, slug: `search-${eventId.slice(0, 8)}`, name: 'Search Event', status: 'ACTIVE' });

        const visibleTaskId = generateId();
        const hiddenTaskId = generateId();
        const medicalId = generateId();
        const indicatorId = generateId();

        await db.insert(resources).values([
          { id: visibleTaskId, eventId, resourceType: 'operational_task', visibility: 'EVENT', ownerUserId: userId },
          { id: hiddenTaskId, eventId, resourceType: 'operational_task', visibility: 'RESTRICTED', ownerUserId: userId },
          { id: medicalId, eventId, resourceType: 'medical_encounter', visibility: 'EVENT', ownerUserId: userId },
          { id: indicatorId, eventId, resourceType: 'technical_indicator', visibility: 'EVENT', ownerUserId: userId },
        ]);

        await db.insert(operationalTasks).values([
          { id: visibleTaskId, eventId, taskNumber: 'TSK-1', title: 'Visible Task', status: 'OPEN', priority: 'MEDIUM', sourceType: 'MANUAL', createdByUserId: userId },
          { id: hiddenTaskId, eventId, taskNumber: 'TSK-2', title: 'Hidden Task', status: 'OPEN', priority: 'MEDIUM', sourceType: 'MANUAL', createdByUserId: userId },
        ]);
        await db.insert(medicalEncounters).values({
          id: medicalId, eventId, medicalNumber: 'MED-1', triageCategory: 'RED', status: 'ACTIVE',
        });
        await db.insert(technicalIndicators).values({
          id: indicatorId, eventId, indicatorType: 'IP', value: '192.0.2.1', normalizedValue: '192.0.2.1', verificationState: 'VERIFIED',
        });

        // Deduplicated listAllDocuments (1 event + 1 visible task + 1 medical + 1 indicator = 4 unique docs, zero duplicates!)
        const allDocs = await defaultSearchProjectionRegistry.listAllDocuments(db, eventId);
        const ids = allDocs.map((d) => d.id);
        assert.equal(ids.length, 4);
        assert.equal(new Set(ids).size, 4, 'Aliased providers must not produce duplicate documents');
        assert.ok(ids.includes(`operational_task:${visibleTaskId}`));
        assert.ok(!ids.includes(`operational_task:${hiddenTaskId}`));
        assert.ok(ids.includes(`medical_encounter:${medicalId}`));
        assert.ok(ids.includes(`technical_indicator:${indicatorId}`));

        // Bounded streamDocumentBatches yields batches <= batchSize
        const streamedIds: string[] = [];
        const batchSizes: number[] = [];
        for await (const batch of defaultSearchProjectionRegistry.streamDocumentBatches(db, { eventId, batchSize: 2 })) {
          assert.ok(batch.length <= 2);
          batchSizes.push(batch.length);
          streamedIds.push(...batch.map((d) => d.id));
        }
        assert.deepEqual(batchSizes, [2, 2]);
        assert.deepEqual(streamedIds.sort(), ids.sort());

        // Outbox canonical alias resolution on search.delete & hidden search.upsert + intentional scenario/unknown handling
        await db.insert(outboxEvents).values([
          { id: generateId(), eventType: 'search.delete', status: OutboxStatus.PENDING, payload: { type: 'task', id: 't-1' } },
          { id: generateId(), eventType: 'search.delete', status: OutboxStatus.PENDING, payload: { type: 'medical', id: 'm-1' } },
          { id: generateId(), eventType: 'search.delete', status: OutboxStatus.PENDING, payload: { type: 'indicator', id: 'i-1' } },
          { id: generateId(), eventType: 'search.upsert', status: OutboxStatus.PENDING, payload: { type: 'task', id: hiddenTaskId } },
          { id: generateId(), eventType: 'scenario.inject.released', status: OutboxStatus.PENDING, payload: { eventId, injectId: 'inj-1', injectNumber: 'INJ-01' } },
          { id: generateId(), eventType: 'custom.unknown.event', status: OutboxStatus.PENDING, payload: { foo: 'bar' } },
        ]);

        const mockTs = createMockTypesense();
        const processor = new OutboxProcessorService({
          db,
          typesenseClient: mockTs.client,
          s3Client: createMockS3().s3Client,
        });

        const count = await processor.processPendingOutbox(50);
        assert.equal(count, 6);
        assert.deepEqual(mockTs.deleted.sort(), [
          'medical_encounter:m-1',
          `operational_task:${hiddenTaskId}`,
          'operational_task:t-1',
          'technical_indicator:i-1',
        ]);
      });

      await t.test('7. CHANGE_RESOURCE_VISIBILITY emits search.upsert outbox event and reconcileScenario skips archived/held events', async () => {
        await cleanupOutbox();
        const activeEventId = generateId();
        const archivedEventId = generateId();
        const heldEventId = generateId();
        const userId = generateId();
        createdEventIds.push(activeEventId, archivedEventId, heldEventId);
        createdUserIds.push(userId);

        await db.insert(users).values({ id: userId, email: `scen-${userId}@test.invalid`, displayName: 'Scenario Tester' });
        await db.insert(events).values([
          { id: activeEventId, slug: `scen-act-${activeEventId.slice(0, 8)}`, name: 'Active Scenario', status: 'ACTIVE' },
          { id: archivedEventId, slug: `scen-arc-${archivedEventId.slice(0, 8)}`, name: 'Archived Scenario', status: 'ARCHIVED' },
          { id: heldEventId, slug: `scen-hld-${heldEventId.slice(0, 8)}`, name: 'Held Scenario', status: 'ACTIVE' },
        ]);

        // Hidden person resource that will be disclosed by CHANGE_RESOURCE_VISIBILITY
        const personId = generateId();
        await db.insert(resources).values({
          id: personId,
          eventId: activeEventId,
          resourceType: 'person',
          visibility: 'SCENARIO',
          ownerUserId: userId,
        });
        await db.insert(persons).values({ id: personId, displayName: 'Disclosed Person', status: 'ACTIVE' });

        const injectId = generateId();
        await db.insert(scenarioInjects).values({
          id: injectId,
          eventId: activeEventId,
          injectNumber: 'INJ-VIS-1',
          title: 'Disclose Person',
          controllerSummary: 'Controller summary for visibility test',
          participantTitle: 'New Intel',
          participantContent: 'Person disclosed',
          status: 'READY',
          triggerType: 'MANUAL',
          releasePolicy: 'MANUAL_CONFIRMATION',
        });
        await db.insert(scenarioInjectActions).values({
          eventId: activeEventId,
          injectId,
          actionType: 'CHANGE_RESOURCE_VISIBILITY',
          resourceId: personId,
          newVisibility: 'EVENT',
        });

        await releaseScenarioInject(db, activeEventId, injectId, 'MANUAL', userId);

        const [updatedRes] = await db.select().from(resources).where(eq(resources.id, personId));
        assert.equal(updatedRes!.visibility, 'EVENT');

        const upsertRows = await db
          .select()
          .from(outboxEvents)
          .where(eq(outboxEvents.eventType, 'search.upsert'));
        const matchingUpsert = upsertRows.find((r) => {
          const p = r.payload as { type?: string; id?: string };
          return p.type === 'person' && p.id === personId;
        });
        assert.ok(matchingUpsert, 'CHANGE_RESOURCE_VISIBILITY must atomically emit a search.upsert outbox event');

        // Verify reconcileScenario skips archived and held events before locking injects
        const archivedInjectId = generateId();
        const heldInjectId = generateId();
        await db.insert(scenarioInjects).values([
          {
            id: archivedInjectId,
            eventId: archivedEventId,
            injectNumber: 'INJ-ARC-1',
            title: 'Archived Inject',
            controllerSummary: 'Archived summary',
            participantContent: 'Should be skipped',
            status: 'SCHEDULED',
            triggerType: 'SCHEDULED_TIME',
            scheduledAt: new Date(0),
            releasePolicy: 'AUTO_RELEASE',
          },
          {
            id: heldInjectId,
            eventId: heldEventId,
            injectNumber: 'INJ-HLD-1',
            title: 'Held Inject',
            controllerSummary: 'Held summary',
            participantContent: 'Should be skipped',
            status: 'SCHEDULED',
            triggerType: 'SCHEDULED_TIME',
            scheduledAt: new Date(0),
            releasePolicy: 'AUTO_RELEASE',
          },
        ]);
        await db.insert(operationalHolds).values({
          id: generateId(),
          eventId: heldEventId,
          targetType: 'EVENT',
          module: 'scenario',
          reason: 'Operator pause',
          startsAt: new Date(Date.now() - 60_000),
          createdByUserId: userId,
        });

        assert.equal(await reconcileScenario(db, archivedEventId), 0, 'Archived event must be skipped by reconcileScenario');
        assert.equal(await reconcileScenario(db, heldEventId), 0, 'Held event must be skipped by reconcileScenario');

        const [archAfter] = await db.select().from(scenarioInjects).where(eq(scenarioInjects.id, archivedInjectId));
        const [heldAfter] = await db.select().from(scenarioInjects).where(eq(scenarioInjects.id, heldInjectId));
        assert.equal(archAfter!.status, 'SCHEDULED');
        assert.equal(heldAfter!.status, 'SCHEDULED');
      });
    } finally {
      await cleanupOutbox();
      if (createdEventIds.length > 0) {
        await db.delete(events).where(inArray(events.id, createdEventIds)).catch(() => undefined);
      }
      if (createdUserIds.length > 0) {
        await db.delete(users).where(inArray(users.id, createdUserIds)).catch(() => undefined);
      }
      await closeDatabaseConnection();
    }
  }
);
