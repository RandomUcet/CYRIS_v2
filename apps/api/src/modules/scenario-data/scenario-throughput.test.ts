import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { HttpException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { closeDatabaseConnection, events, getDbClient, persons, scenarioDataBatches, users } from '@cyris/db';
import { generateId } from '@cyris/shared';
import {
  DEFAULT_KIND_PAGE_SIZES,
  MIN_ADAPTIVE_PAGE_SIZE,
  adaptiveMaxTokens,
  parseAndSalvageScenarioPage,
  planNextStageWave,
  resolveWaveConcurrency,
  shrinkAdaptivePageSize,
  splitBalancedChunks,
} from './scenario-generation-planner.js';
import { emptyWorld, fullName, localWorld, nameKey } from './world.js';
import { InferenceError } from '../ai/structured-output.js';
import { AIAdmissionService } from '../ai/ai-admission.service.js';
import type { ConfigService } from '../config/config.service.js';
import { ScenarioDataService } from './scenario-data.service.js';
import { ScenarioGenerationService } from './scenario-generation.service.js';
import { IdentifierAllocatorService } from '../resources/identifier-allocator.service.js';
import { ResourceService } from '../resources/resource.service.js';
import { SearchIndexerService } from '../search/search-indexer.service.js';
import { AuditService } from '../audit/audit.service.js';
import { requireVerifiedIsolatedDatabase, skipWithoutVerifiedDatabase } from '../../regression/isolated-postgres-harness.js';

const SMALL_COUNTS = { persons: 40, organisations: 6, locations: 12, vehicles: 20, devices: 25, weapons: 5 };

test('splitBalancedChunks avoids tiny 1-record tail pages', () => {
  assert.deepEqual(splitBalancedChunks(25, 25), [25]);
  assert.deepEqual(splitBalancedChunks(25, 24), [13, 12]);
  assert.deepEqual(splitBalancedChunks(40, 20), [20, 20]);
  assert.deepEqual(splitBalancedChunks(13, 12), [7, 6]);
  assert.deepEqual(splitBalancedChunks(0, 20), []);
});

test('planNextStageWave respects dependency stages and bounds concurrency strictly', () => {
  const world = emptyWorld();

  // Stage 0: locations only
  const wave0 = planNextStageWave(SMALL_COUNTS, world, { maxConcurrency: 3, maxPageSize: 25 });
  assert.equal(wave0.length, 1);
  assert.deepEqual(wave0[0], { kind: 'locations', start: 0, count: 12, slotIndex: 0 });

  // Complete Stage 0 -> Stage 1 should schedule organisations, vehicles, devices concurrently
  const seeded = localWorld(2027, SMALL_COUNTS, new Set());
  world.locations.push(...seeded.locations);
  const wave1 = planNextStageWave(SMALL_COUNTS, world, { maxConcurrency: 3, maxPageSize: 25 });
  assert.equal(wave1.length, 3);
  assert.deepEqual(
    wave1.map((t) => ({ kind: t.kind, start: t.start, count: t.count })),
    [
      { kind: 'organisations', start: 0, count: 6 },
      { kind: 'vehicles', start: 0, count: 20 },
      { kind: 'devices', start: 0, count: 25 },
    ],
  );

  // Complete Stage 1 -> Stage 2 should split 40 persons into 2 disjoint parallel pages of 20
  world.organisations.push(...seeded.organisations);
  world.vehicles.push(...seeded.vehicles);
  world.devices.push(...seeded.devices);
  const wave2 = planNextStageWave(SMALL_COUNTS, world, { maxConcurrency: 3, maxPageSize: 25 });
  assert.equal(wave2.length, 2);
  assert.deepEqual(
    wave2.map((t) => ({ kind: t.kind, start: t.start, count: t.count })),
    [
      { kind: 'persons', start: 0, count: 20 },
      { kind: 'persons', start: 20, count: 20 },
    ],
  );

  // Complete Stage 2 -> Stage 3 should schedule weapons
  world.persons.push(...seeded.persons);
  const wave3 = planNextStageWave(SMALL_COUNTS, world, { maxConcurrency: 3, maxPageSize: 25 });
  assert.equal(wave3.length, 1);
  assert.deepEqual(wave3[0], { kind: 'weapons', start: 0, count: 5, slotIndex: 0 });

  // Adaptive cap shrinks page sizes cleanly
  const shrunk = planNextStageWave(SMALL_COUNTS, { ...world, persons: [] }, { maxConcurrency: 4, maxPageSize: 25, adaptivePageSize: 10 });
  assert.equal(shrunk.length, 4);
  assert.ok(shrunk.every((t) => t.count === 10));
});

test('resolveWaveConcurrency and adaptive sizing stay strictly bounded', () => {
  assert.equal(resolveWaveConcurrency(1, 4), 1);
  assert.equal(resolveWaveConcurrency(3, 4), 3);
  assert.equal(resolveWaveConcurrency(10, 8), 4);
  assert.equal(shrinkAdaptivePageSize(20), 10);
  assert.equal(shrinkAdaptivePageSize(10), MIN_ADAPTIVE_PAGE_SIZE);
  assert.equal(shrinkAdaptivePageSize(6), MIN_ADAPTIVE_PAGE_SIZE);
  assert.ok(adaptiveMaxTokens('persons', DEFAULT_KIND_PAGE_SIZES.persons) <= 4096);
  assert.ok(adaptiveMaxTokens('devices', 25) >= 3500);
});

test('parseAndSalvageScenarioPage handles json_object wrapper, malformed entries, out-of-range links, and duplicate name repair', () => {
  const taken = new Set<string>([nameKey('Jan Novák')]);
  const payload = JSON.stringify({
    records: [
      { givenName: 'Jan', familyName: 'Novák', nationality: 'Czech', dateOfBirth: '1985-04-12', description: 'Dispečer depa.', links: [0, 99] },
      { givenName: '', familyName: 'Broken' }, // malformed -> skipped without discarding valid records
      { givenName: 'Eva', familyName: 'Dvořáková', nationality: 'Czech', dateOfBirth: '1991-09-03', description: 'Technička skladu.', links: [0] },
    ],
  });
  const parsed = parseAndSalvageScenarioPage({
    output: `<think>planning</think>\n${payload}`,
    kind: 'persons',
    expectedCount: 3,
    start: 10,
    targets: [{ target: 'organisations', targetIndex: 2, relation: 'EMPLOYED_BY', label: 'Depo s.r.o.' }],
    taken,
    reservePersons: [{ givenName: 'Petr', familyName: 'Svoboda' }],
  });

  assert.equal(parsed.records.length, 2);
  assert.equal(parsed.salvaged, true);
  assert.equal(parsed.repairedNames, 1);
  assert.equal(fullName(parsed.records[0]!), 'Petr Svoboda');
  assert.equal(fullName(parsed.records[1]!), 'Eva Dvořáková');
  assert.deepEqual(parsed.links, [
    { source: 'persons', index: 10, target: 'organisations', targetIndex: 2, relation: 'EMPLOYED_BY' },
    { source: 'persons', index: 11, target: 'organisations', targetIndex: 2, relation: 'EMPLOYED_BY' },
  ]);
  assert.equal(taken.has(nameKey('Petr Svoboda')), true);
  assert.equal(taken.has(nameKey('Eva Dvořáková')), true);
});

const redisUrl = process.env.CYRIS_TEST_REDIS_URL;
const isolatedRedis =
  process.env.CYRIS_TEST_DATABASE_ISOLATED === 'true' &&
  Boolean(redisUrl) &&
  ['127.0.0.1', 'localhost'].includes(new URL(redisUrl!).hostname);

test('AIAdmissionService parallel batch slots respect regularLimit, per-slot uniqueness, and support lane priority', { skip: !isolatedRedis, timeout: 12_000 }, async () => {
  // limit=4 -> regularCapacity=3 (1 slot always reserved for EXCON support!)
  const config = { values: { REDIS_URL: redisUrl, CYRIS_AI_MAX_CONCURRENT: 4, CYRIS_AI_MAX_WAIT_MS: 500, CYRIS_AI_MAX_PENDING: 8 } } as ConfigService;
  const admission = new AIAdmissionService(config);
  assert.equal(admission.regularCapacity, 3);
  const expect429 = (e: unknown) => e instanceof HttpException && e.getStatus() === 429;
  const releases: Array<() => void> = [];
  let active = 0;
  let peak = 0;
  const hold = () =>
    new Promise<void>((resolve) => {
      peak = Math.max(peak, ++active);
      releases.push(() => {
        active--;
        resolve();
      });
    });

  try {
    // Wait for Redis ready and clear any interactive-hold residue from earlier tests
    for (let i = 0; i < 40; i++) {
      if (await admission.snapshot()) break;
      await delay(20);
    }
    await (admission as any).redis.del('cyris:{ai-admission}:interactive-active-until');

    // Idle cluster: same user can occupy up to regularCapacity (3) parallel background scenario slots
    const s0 = admission.run('background', 'excon-1', 5000, hold, 'scenario-draft:batch-1:slot-0', false, true);
    const s1 = admission.run('background', 'excon-1', 5000, hold, 'scenario-draft:batch-1:slot-1', false, true);
    const s2 = admission.run('background', 'excon-1', 5000, hold, 'scenario-draft:batch-1:slot-2', false, true);
    while (releases.length < 3) await delay(5);

    // 4th background slot MUST be rejected (support lane stays reserved!)
    await assert.rejects(
      admission.run('background', 'excon-1', 5000, async () => assert.fail('exceeded regularCapacity'), 'scenario-draft:batch-1:slot-3', false, true),
      expect429,
    );
    // Duplicate slot-0 MUST be rejected
    await assert.rejects(
      admission.run('background', 'excon-2', 5000, async () => assert.fail('duplicate slot'), 'scenario-draft:batch-1:slot-0', false, true),
      expect429,
    );
    // Support lane STILL gets its reserved 4th slot immediately!
    const sup = admission.run('support', 'operator-support', 5000, hold);
    while (releases.length < 4) await delay(5);
    assert.equal(peak, 4);

    releases.splice(0).forEach((r) => r());
    await Promise.all([s0, s1, s2, sup]);
    assert.equal((await admission.snapshot())?.active, 0);
  } finally {
    releases.splice(0).forEach((r) => r());
    admission.onModuleDestroy();
  }
});

test('AIAdmissionService 3-tier fairness: support > interactive regular (LEGAL_RESEARCH) > background (SCENARIO_DATA)', { skip: !isolatedRedis, timeout: 12_000 }, async () => {
  const config = { values: { REDIS_URL: redisUrl, CYRIS_AI_MAX_CONCURRENT: 4, CYRIS_AI_MAX_WAIT_MS: 2500, CYRIS_AI_MAX_PENDING: 12 } } as ConfigService;
  const admission = new AIAdmissionService(config);
  const expect429 = (e: unknown) => e instanceof HttpException && e.getStatus() === 429;
  const releases: Array<() => void> = [];
  const hold = () => new Promise<void>((resolve) => { releases.push(resolve); });
  const order: string[] = [];

  try {
    for (let i = 0; i < 40; i++) {
      if (await admission.snapshot()) break;
      await delay(20);
    }
    await (admission as any).redis.del('cyris:{ai-admission}:interactive-active-until');

    // 1. Trigger interactive activity (e.g. LEGAL_RESEARCH) -> activates interactive headroom reservation
    const legal0 = await admission.run('regular', 'investigator-1', 5000, async () => 'legal-ok');
    assert.equal(legal0, 'legal-ok');
    const pressureSnap = await admission.detailedSnapshot();
    assert.equal(pressureSnap?.interactivePressure, true);

    // 2. Under interactivePressure with limit=4 (regularLimit=3), background SCENARIO_DATA is capped at 2 slots
    //    so 1 slot remains immediately available for LEGAL_RESEARCH + 1 slot for EXCON support!
    const bg0 = admission.run('background', 'excon-1', 5000, hold, 'scenario-draft:b2:slot-0', false, true);
    const bg1 = admission.run('background', 'excon-1', 5000, hold, 'scenario-draft:b2:slot-1', false, true);
    while (releases.length < 2) await delay(5);

    // 3rd background slot cannot steal the interactive headroom slot!
    await assert.rejects(
      admission.run('background', 'excon-1', 5000, async () => assert.fail('stole interactive slot'), 'scenario-draft:b2:slot-2', false, true),
      expect429,
    );

    // Interactive LEGAL_RESEARCH enters immediately (0 wait!) into the reserved interactive slot
    const legal1 = admission.run('regular', 'investigator-2', 5000, hold);
    while (releases.length < 3) await delay(5);

    // 3. Now all 3 regular/background slots are busy. Queue background first, then interactive regular, then support.
    const queuedBg = admission.run('background', 'excon-1', 5000, async () => { order.push('background'); }, 'scenario-draft:b2:slot-3', true, true);
    void queuedBg.catch(() => {});
    for (let i = 0; i < 40 && ((await admission.detailedSnapshot())?.waitingBackground ?? 0) < 1; i++) await delay(15);

    const queuedLegal = admission.run('regular', 'investigator-3', 5000, async () => { order.push('regular'); }, undefined, true);
    void queuedLegal.catch(() => {});
    for (let i = 0; i < 40 && ((await admission.detailedSnapshot())?.waitingRegular ?? 0) < 1; i++) await delay(15);

    // Support enters its reserved 4th slot immediately ahead of both
    await admission.run('support', 'excon-support', 5000, async () => { order.push('support'); }, undefined, true);

    // Release 1 slot -> interactive LEGAL_RESEARCH MUST overtake queued background SCENARIO_DATA!
    releases.shift()!();
    await queuedLegal;
    // Release remaining slots -> queued background completes cleanly
    releases.splice(0).forEach((r) => r());
    await Promise.all([bg0, bg1, legal1, queuedBg]);

    assert.deepEqual(order, ['support', 'regular', 'background']);
    assert.equal((await admission.snapshot())?.active, 0);
  } finally {
    releases.splice(0).forEach((r) => r());
    await (admission as any).redis.del('cyris:{ai-admission}:interactive-active-until').catch(() => {});
    admission.onModuleDestroy();
  }
});

skipWithoutVerifiedDatabase('ScenarioGenerationService completes 108-record DETAILED draft in bounded parallel waves with self-healing shrink and pause/resume', async () => {
  const db = getDbClient({ url: requireVerifiedIsolatedDatabase()! });
  const eventId = generateId();
  const uid = generateId();
  const user = { id: uid } as any;
  const database = { client: db } as any;
  const audit = new AuditService(database);
  const index = new SearchIndexerService(database, {} as any);
  const resource = new ResourceService(database, audit, {} as any, index);

  let inFlight = 0;
  let peakInFlight = 0;
  let totalCalls = 0;
  let injectedTruncateOnce = false;
  let injectedDupOnce = false;

  const ai = {
    regularLaneCapacity: () => 3,
    getStatus: async () => ({ enabled: true }),
    execute: async ({ messages, options }: any) => {
      totalCalls++;
      inFlight++;
      peakInFlight = Math.max(peakInFlight, inFlight);
      try {
        await delay(15);
        assert.equal(options.responseFormat, 'json_object');
        const ctx = JSON.parse(messages[1].content);
        if (ctx.kind === 'persons' && !injectedTruncateOnce && ctx.count > 10) {
          injectedTruncateOnce = true;
          throw new InferenceError('TRUNCATED');
        }
        const records = Array.from({ length: ctx.count }, (_, i) => {
          if (ctx.kind === 'persons') {
            let full = ctx.suggestedNames[i];
            if (!injectedDupOnce && i === 1 && ctx.suggestedNames[0]) {
              injectedDupOnce = true;
              full = ctx.suggestedNames[0]; // deliberate duplicate inside same page
            }
            const [givenName, ...rest] = full.split(' ');
            return {
              ...ctx.example,
              givenName,
              familyName: rest.join(' ') || 'Novák',
              description: `Člen týmu ve scénáři (${ctx.start + i}).`,
              links: ctx.targets.length ? [0] : [],
            };
          }
          return { ...ctx.example, links: ctx.targets.length ? [0] : [] };
        });
        return { text: JSON.stringify({ records }), admissionMs: 1, providerMs: 15 };
      } finally {
        inFlight--;
      }
    },
  };

  const auth = { assertAuthorized: async ({ user: actor }: any) => { if (actor.id !== uid) throw Error('denied'); } };
  const storage = { bucket: 'test', putObject: async () => ({}), getObject: async () => ({ body: new Uint8Array() }), deleteObject: async () => ({}) };
  const svc = new ScenarioDataService(database, resource, ai as any, new IdentifierAllocatorService(database), index, audit, auth as any, storage as any);
  const queue = new ScenarioGenerationService(database, auth as any, svc);

  try {
    await db.insert(users).values({ id: uid, email: `${uid}@example.test`, displayName: 'AI01 Test', status: 'ACTIVE' });
    await db.insert(events).values({ id: eventId, slug: eventId, name: 'AI01 Wave Exercise' });

    const draft = await svc.startDraft(
      eventId,
      { preset: 'SMALL', seed: 4242, brief: 'Regionální logistický uzel při výpadku komunikace', strategy: 'DETAILED', requestId: generateId() },
      user,
    );

    // Wave 0 (locations) via manual tick
    await queue.tick({ autoContinue: false });
    const afterWave0 = await svc.get(eventId, draft.id, user);
    assert.equal(afterWave0.prepared, 12);
    assert.equal(afterWave0.generation?.state, 'QUEUED');

    // Pause -> verify stays PAUSED -> resume with live immediate continuation
    const paused = await queue.pause(eventId, draft.id, user);
    assert.equal(paused.generation?.state, 'PAUSED');
    await queue.tick({ autoContinue: false });
    assert.equal((await svc.get(eventId, draft.id, user)).prepared, 12);

    // Start scheduler before enqueue() so enqueue() exercises immediate zero-gap tick scheduling
    queue.onModuleInit();
    await queue.enqueue(eventId, draft.id, user);
    const deadline = Date.now() + 8000;
    let finalDraft = await svc.get(eventId, draft.id, user);
    while (finalDraft.generation?.state !== 'COMPLETED' && Date.now() < deadline) {
      await delay(25);
      finalDraft = await svc.get(eventId, draft.id, user);
    }
    queue.onModuleDestroy();

    assert.equal(finalDraft.generation?.state, 'COMPLETED');
    assert.equal(finalDraft.prepared, 108);
    assert.ok(peakInFlight >= 2 && peakInFlight <= 3, `expected bounded parallelism 2..3, got ${peakInFlight}`);
    assert.equal(injectedTruncateOnce, true, 'verified adaptive shrink recovery on TRUNCATED');
    assert.equal(injectedDupOnce, true, 'verified duplicate-name repair without wasting page');

    // Check stored metrics & adaptivePageSize in DB (measured metrics exposed, internal lease/page state redacted)
    const [rawBatch] = await db.select().from(scenarioDataBatches).where(eq(scenarioDataBatches.id, draft.id));
    const job = (rawBatch?.configuration as any)?.generationJob;
    assert.ok(job?.metrics?.waves >= 4);
    assert.ok(job?.metrics?.retries >= 1);
    assert.ok(job?.metrics?.repairedNames >= 1);
    assert.equal(job?.adaptivePageSize, 10);
    assert.deepEqual(finalDraft.generation?.metrics, job.metrics);
    assert.ok(!('adaptivePageSize' in (finalDraft.generation ?? {})));
    assert.ok(!('token' in (finalDraft.generation ?? {})));

    // Publish and verify all 40 unique persons & relationships persisted cleanly
    const [published, publishedDup] = await Promise.all([
      svc.publish(eventId, draft.id, user),
      svc.publish(eventId, draft.id, user),
    ]);
    assert.equal(published.status, 'COMPLETED');
    assert.equal(publishedDup.id, published.id);
    assert.equal(published.counts?.persons, 40);
    assert.ok(published.relationshipCount > 0);
    const savedPersons = await db.select({ displayName: persons.displayName }).from(persons).where(eq(persons.generationBatchId, published.id));
    assert.equal(savedPersons.length, 40);
    assert.equal(new Set(savedPersons.map((p) => nameKey(p.displayName))).size, 40);

    await svc.cleanup(eventId, draft.id, user);
  } finally {
    queue.onModuleDestroy();
    await closeDatabaseConnection();
  }
});

skipWithoutVerifiedDatabase('ScenarioGenerationService enforces lease heartbeat fencing, double startDraft idempotency, and mid-run revocation', async () => {
  const db = getDbClient({ url: requireVerifiedIsolatedDatabase()! });
  const eventId = generateId();
  const uid = generateId();
  const user = { id: uid } as any;
  const database = { client: db } as any;
  const audit = new AuditService(database);
  const index = new SearchIndexerService(database, {} as any);
  const resource = new ResourceService(database, audit, {} as any, index);

  let authorized = true;
  let waveCount = 0;
  const ai = {
    regularLaneCapacity: () => 2,
    getStatus: async () => ({ enabled: true }),
    execute: async ({ messages }: any) => {
      waveCount++;
      const ctx = JSON.parse(messages[1].content);
      const records = Array.from({ length: ctx.count }, () => ({ ...ctx.example, links: [] }));
      // Revoke permission when wave 1 starts so committed wave 0 (4 locations) survives and wave 1 halts cleanly!
      if (waveCount === 2) authorized = false;
      return { text: JSON.stringify({ records }), admissionMs: 1, providerMs: 5 };
    },
  };
  const auth = {
    assertAuthorized: async () => {
      if (!authorized) {
        const { ForbiddenException } = await import('@nestjs/common');
        throw new ForbiddenException('revoked');
      }
    },
  };
  const storage = { bucket: 'test', putObject: async () => ({}), getObject: async () => ({ body: new Uint8Array() }), deleteObject: async () => ({}) };
  const svc = new ScenarioDataService(database, resource, ai as any, new IdentifierAllocatorService(database), index, audit, auth as any, storage as any);
  const queue = new ScenarioGenerationService(database, auth as any, svc);

  try {
    await db.insert(users).values({ id: uid, email: `${uid}@example.test`, displayName: 'Fence Test', status: 'ACTIVE' });
    await db.insert(events).values({ id: eventId, slug: eventId, name: 'Fence Exercise' });

    // Double startDraft with identical requestId returns the exact same batch
    const reqId = generateId();
    const input = { preset: 'CUSTOM' as const, counts: { persons: 0, organisations: 4, locations: 4, vehicles: 0, devices: 0, weapons: 0 }, seed: 9191, brief: 'Idempotent brief', strategy: 'DETAILED' as const, requestId: reqId };
    const [d1, d2] = await Promise.all([svc.startDraft(eventId, input, user), svc.startDraft(eventId, input, user)]);
    assert.equal(d1.id, d2.id);

    // Lease heartbeat accepts live token and rejects stale token
    const claim = await queue.claim();
    assert.ok(claim);
    assert.equal(await queue.renewLease(d1.id, 'wrong-token'), false);
    assert.equal(await queue.renewLease(d1.id, claim.job.token!), true);

    // Expire lease in DB -> renewLease refuses to resurrect expired lease
    const [expiredRow] = await db.select().from(scenarioDataBatches).where(eq(scenarioDataBatches.id, d1.id));
    const expJob = { ...(expiredRow!.configuration as any).generationJob, leaseUntil: Date.now() - 1000 };
    await db.update(scenarioDataBatches).set({ configuration: { ...(expiredRow!.configuration as any), generationJob: expJob } }).where(eq(scenarioDataBatches.id, d1.id));
    assert.equal(await queue.renewLease(d1.id, claim.job.token!), false);

    // Re-claim after expiry -> transitions expired row to INTERRUPTED, then enqueue & test mid-run revocation
    assert.equal(await queue.claim(), null);
    const afterExp = await svc.get(eventId, d1.id, user);
    assert.equal(afterExp.generation?.state, 'INTERRUPTED');
    assert.equal(afterExp.generation?.error, 'LEASE_EXPIRED');

    await queue.enqueue(eventId, d1.id, user);
    await queue.tick({ autoContinue: true });
    // After wave 0 commits 4 locations, auth flips to false -> wave 1 halts cleanly with ACCESS_REVOKED
    authorized = true;
    const afterRevoke = await svc.get(eventId, d1.id, user);
    assert.equal(afterRevoke.generation?.state, 'FAILED');
    assert.equal(afterRevoke.generation?.error, 'ACCESS_REVOKED');
    assert.equal(afterRevoke.prepared, 4, 'Committed wave 0 records must survive mid-run revocation');

    await svc.cleanup(eventId, d1.id, user);
  } finally {
    queue.onModuleDestroy();
    await closeDatabaseConnection();
  }
});
