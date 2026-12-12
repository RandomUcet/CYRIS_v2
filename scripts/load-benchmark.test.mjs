import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { access, mkdtemp, writeFile, chmod, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BENCHMARK_PROFILES,
  aggregateRepeats,
  classifyAdmissionShedSubtype,
  classifyBenchmarkFailure,
  computeOutboxDelta,
  computePgDelta,
  computeRuntimeCounterDelta,
  inspectRegistryPersonsPayload,
  planBenchmarkRequest,
  parseConfig,
  runBenchmark,
  selectBenchmarkActors,
  summarize,
  summarizeCoreReadiness,
  validateIsolatedDatabaseUrl,
  validateBenchmarkFixture,
} from './load-benchmark.mjs';

const execFileAsync = promisify(execFile);
const scriptPath = resolve(fileURLToPath(new URL('./load-benchmark.mjs', import.meta.url)));

async function runScript(env) {
  try {
    await execFileAsync(process.execPath, [scriptPath], {
      env: { PATH: process.env.PATH ?? '', ...env },
      timeout: 5000,
    });
    return { code: 0, stderr: '' };
  } catch (err) {
    return { code: err.code ?? 1, stderr: String(err.stderr ?? err.message ?? '') };
  }
}

test('refuses to run without CYRIS_LOAD_BENCHMARK_ISOLATED=true', async () => {
  const res = await runScript({
    CYRIS_LOAD_FIXTURE_PATH: '/tmp/nonexistent-fixture.json',
    CYRIS_LOAD_RESULT_PATH: '/tmp/nonexistent-result.json',
  });
  assert.notEqual(res.code, 0);
  assert.match(res.stderr, /Explicit isolated benchmark fixture and output required/);
});

test('acceptance benchmark mode is explicit and rejects ambiguous configuration', () => {
  const env = {
    CYRIS_LOAD_BENCHMARK_ISOLATED: 'true',
    CYRIS_LOAD_FIXTURE_PATH: '/tmp/fixture.json',
    CYRIS_LOAD_RESULT_PATH: '/tmp/result.json',
  };
  assert.equal(parseConfig(env).requireReady, false);
  assert.equal(parseConfig({ ...env, CYRIS_LOAD_REQUIRE_READY: 'true' }).requireReady, true);
  assert.throws(() => parseConfig({ ...env, CYRIS_LOAD_REQUIRE_READY: '1' }), /must be true or false/);
});

test('outbox drain may require isolated SQL without attributing CPU to a worker PID', () => {
  const ENV = {
    CYRIS_LOAD_BENCHMARK_ISOLATED: 'true',
    CYRIS_LOAD_FIXTURE_PATH: '/tmp/fixture.json',
    CYRIS_LOAD_RESULT_PATH: '/tmp/result.json',
  };
  const db = 'postgresql://benchmark@127.0.0.1:5449/cyris_load_benchmark';
  assert.equal(parseConfig({ ...ENV, DATABASE_URL: db }).requireOutboxDrain, false);
  assert.throws(() => parseConfig({ ...ENV, CYRIS_LOAD_REQUIRE_OUTBOX_DRAIN: 'true' }), /needs isolated DATABASE_URL/);
  assert.throws(() => parseConfig({ ...ENV, CYRIS_LOAD_REQUIRE_OUTBOX_DRAIN: 'yes' }), /must be true or false/);
  const twoProcesses = parseConfig({ ...ENV, DATABASE_URL: db, CYRIS_LOAD_REQUIRE_OUTBOX_DRAIN: 'true' });
  assert.equal(twoProcesses.requireOutboxDrain, true);
  assert.equal(twoProcesses.workerPid, null);
  assert.equal(parseConfig({ ...ENV, DATABASE_URL: db, CYRIS_LOAD_WORKER_PID: '4321' }).requireOutboxDrain, true);
});

test('benchmark readiness distinguishes core outage, optional mail, and an unverifiable report', () => {
  const up = { status: 'up' };
  const body = { status: 'ok', dependencies: { postgres: up, redis: up, typesense: up, storage: up, mail: { status: 'down' } } };
  assert.deepEqual(summarizeCoreReadiness(200, body), { ready: true, unhealthy: [] });
  assert.equal(summarizeCoreReadiness(503, body).ready, false);
  assert.equal(summarizeCoreReadiness(200, { ...body, status: 'down' }).ready, false);
  assert.deepEqual(summarizeCoreReadiness(200, { ...body, dependencies: { ...body.dependencies, storage: undefined } }), { ready: false, unhealthy: ['storage'] });
  assert.equal(summarizeCoreReadiness(200, null).ready, false);
});

test('refuses invalid CYRIS_LOAD_RUN_KIND value', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cyris-load-guard-'));
  try {
    const fixture = join(dir, 'fixture.json');
    await writeFile(fixture, '{}', { mode: 0o600 });
    await chmod(fixture, 0o600);
    const res = await runScript({
      CYRIS_LOAD_BENCHMARK_ISOLATED: 'true',
      CYRIS_LOAD_FIXTURE_PATH: fixture,
      CYRIS_LOAD_RESULT_PATH: join(dir, 'result.json'),
      CYRIS_LOAD_RUN_KIND: 'production',
    });
    assert.notEqual(res.code, 0);
    assert.match(res.stderr, /CYRIS_LOAD_RUN_KIND must be cold or warm when set/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('refuses fixture file with group/other permissions', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cyris-load-guard-'));
  try {
    const fixture = join(dir, 'fixture.json');
    await writeFile(fixture, '{}', { mode: 0o644 });
    await chmod(fixture, 0o644);
    const res = await runScript({
      CYRIS_LOAD_BENCHMARK_ISOLATED: 'true',
      CYRIS_LOAD_FIXTURE_PATH: fixture,
      CYRIS_LOAD_RESULT_PATH: join(dir, 'result.json'),
      CYRIS_LOAD_RUN_KIND: 'cold',
    });
    assert.notEqual(res.code, 0);
    assert.match(res.stderr, /Fixture permissions must exclude group\/other access/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('refuses invalid or expiring synthetic fixture payload even with 0600 permissions', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cyris-load-guard-'));
  try {
    const fixture = join(dir, 'fixture.json');
    await writeFile(
      fixture,
      JSON.stringify({
        kind: 'cyris-isolated-load-v1',
        eventId: '00000000-0000-0000-0000-000000000001',
        foreignEventId: '00000000-0000-0000-0000-000000000002',
        eventName: 'CYRIS isolated load benchmark',
        expiresAt: new Date(Date.now() - 1000).toISOString(),
        actors: [],
      }),
      { mode: 0o600 }
    );
    await chmod(fixture, 0o600);
    const res = await runScript({
      CYRIS_LOAD_BENCHMARK_ISOLATED: 'true',
      CYRIS_LOAD_FIXTURE_PATH: fixture,
      CYRIS_LOAD_RESULT_PATH: join(dir, 'result.json'),
      CYRIS_LOAD_RUN_KIND: 'warm',
    });
    assert.notEqual(res.code, 0);
    assert.match(res.stderr, /Invalid or expiring synthetic fixture/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('refuses non-dedicated DATABASE_URL in CLI and validator', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cyris-load-guard-'));
  try {
    const fixture = join(dir, 'fixture.json');
    await writeFile(fixture, '{}', { mode: 0o600 });
    await chmod(fixture, 0o600);
    const res = await runScript({
      CYRIS_LOAD_BENCHMARK_ISOLATED: 'true',
      CYRIS_LOAD_FIXTURE_PATH: fixture,
      CYRIS_LOAD_RESULT_PATH: join(dir, 'result.json'),
      CYRIS_LOAD_RUN_KIND: 'warm',
      DATABASE_URL: 'postgresql://cyris:cyris@127.0.0.1:5432/cyris',
    });
    assert.notEqual(res.code, 0);
    assert.match(res.stderr, /Refusing non-dedicated benchmark database URL/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }

  assert.throws(
    () => validateIsolatedDatabaseUrl('postgresql://cyris:cyris@db.internal:5449/cyris_load_benchmark'),
    /Refusing non-dedicated benchmark database URL/
  );
  assert.throws(
    () => validateIsolatedDatabaseUrl('postgresql://cyris:cyris@127.0.0.1:5449/other_db'),
    /Refusing non-dedicated benchmark database URL/
  );
  assert.equal(
    validateIsolatedDatabaseUrl('postgresql://bench:bench@127.0.0.1:5449/cyris_load_benchmark'),
    'postgresql://bench:bench@127.0.0.1:5449/cyris_load_benchmark'
  );
});

test('validates repeat, stage, drain, PID, and container config guardrails', () => {
  const baseEnv = {
    CYRIS_LOAD_BENCHMARK_ISOLATED: 'true',
    CYRIS_LOAD_FIXTURE_PATH: '/tmp/fixture.json',
    CYRIS_LOAD_RESULT_PATH: '/tmp/result.json',
    CYRIS_LOAD_RUN_KIND: 'warm',
  };

  const defaults = parseConfig(baseEnv);
  assert.equal(defaults.profile, 'mixed');
  assert.equal(defaults.base, 'http://127.0.0.1:4400');
  assert.equal(defaults.repeats, 3);
  assert.equal(defaults.stageSeconds, 20);
  assert.equal(defaults.warmupSeconds, 5);
  assert.deepEqual(defaults.stages, [20, 50, 100, 200]);
  assert.equal(defaults.pollIntervalMs, 15000);
  assert.equal(defaults.writeIntervalMs, 1000);
  assert.equal(defaults.maxWritesPerPhase, 2500);
  assert.equal(defaults.maxQueueWaitMs, 1500);
  assert.equal(defaults.drainTimeoutSeconds, 300);

  assert.throws(
    () => parseConfig({ ...baseEnv, CYRIS_LOAD_REPEATS: '0' }),
    /CYRIS_LOAD_REPEATS must be an integer between 1 and 10/
  );
  assert.throws(
    () => parseConfig({ ...baseEnv, CYRIS_LOAD_REPEATS: '15' }),
    /CYRIS_LOAD_REPEATS must be an integer between 1 and 10/
  );
  assert.throws(
    () => parseConfig({ ...baseEnv, CYRIS_LOAD_STAGE_SECONDS: '2' }),
    /CYRIS_LOAD_STAGE_SECONDS must be an integer between 5 and 120/
  );
  assert.throws(
    () => parseConfig({ ...baseEnv, CYRIS_LOAD_STAGES: '20,20,50' }),
    /CYRIS_LOAD_STAGES must be comma-separated unique integers between 1 and 200/
  );
  assert.throws(
    () => parseConfig({ ...baseEnv, CYRIS_LOAD_STAGES: '20,250' }),
    /CYRIS_LOAD_STAGES must be comma-separated unique integers between 1 and 200/
  );
  assert.throws(
    () => parseConfig({ ...baseEnv, CYRIS_LOAD_DRAIN_TIMEOUT_SECONDS: '1' }),
    /CYRIS_LOAD_DRAIN_TIMEOUT_SECONDS must be an integer between 5 and 600/
  );
  assert.throws(
    () => parseConfig({ ...baseEnv, CYRIS_LOAD_API_PID: 'abc' }),
    /CYRIS_LOAD_API_PID must be a positive integer when set/
  );
  assert.throws(
    () => parseConfig({ ...baseEnv, CYRIS_LOAD_PROFILE: 'admin' }),
    /CYRIS_LOAD_PROFILE must be mixed, read, write, worker, or polling/
  );
  assert.throws(
    () => parseConfig({ ...baseEnv, CYRIS_LOAD_BASE_URL: 'https://api.example.test' }),
    /Refusing non-loopback benchmark API URL/
  );
  assert.throws(
    () => parseConfig({ ...baseEnv, CYRIS_LOAD_POLL_INTERVAL_MS: '999999' }),
    /CYRIS_LOAD_POLL_INTERVAL_MS must be an integer between 1000 and 60000/
  );
  assert.throws(
    () => parseConfig({ ...baseEnv, CYRIS_LOAD_MAX_WRITES_PER_PHASE: '0' }),
    /CYRIS_LOAD_MAX_WRITES_PER_PHASE must be an integer between 1 and 5000/
  );
  assert.throws(
    () => parseConfig({ ...baseEnv, CYRIS_LOAD_WORKER_PID: 'abc' }),
    /CYRIS_LOAD_WORKER_PID must be a positive integer when set/
  );
  assert.throws(
    () =>
      parseConfig({
        ...baseEnv,
        CYRIS_LOAD_WORKER_PID: '123',
      }),
    /CYRIS_LOAD_WORKER_PID requires isolated DATABASE_URL telemetry/
  );
  assert.throws(
    () => parseConfig({ ...baseEnv, CYRIS_LOAD_CONTAINERS: 'cyris-bench-pg;rm -rf /' }),
    /Invalid container name in CYRIS_LOAD_CONTAINERS/
  );
});

function fixtureForProfileTests() {
  const uuid = (value) => {
    const hex = value.toString(16).padStart(32, '0');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  };
  const actors = Array.from({ length: 800 }, (_, index) => {
    const profileIndex = index % BENCHMARK_PROFILES.length;
    const actorNumber = index + 1;
    return {
      id: uuid(actorNumber),
      token: actorNumber.toString(16).padStart(64, '0'),
      profile: BENCHMARK_PROFILES[profileIndex],
      taskIds: [uuid(10000 + index * 2), uuid(10001 + index * 2)],
    };
  });
  return {
    kind: 'cyris-isolated-load-v2',
    eventId: uuid(9001),
    foreignEventId: uuid(9002),
    eventName: 'CYRIS isolated load benchmark',
    expiresAt: new Date(Date.now() + 3600000).toISOString(),
    counts: { users: 800, tasks: 1600, persons: 1500 },
    actors,
  };
}

test('a degraded core blocks benchmark traffic and leaves no result artifact', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'cyris-load-readiness-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const fixture = join(dir, 'fixture.json');
  const result = join(dir, 'result.json');
  await writeFile(fixture, JSON.stringify(fixtureForProfileTests()), { mode: 0o600 });
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({
    status: 'down',
    dependencies: { storage: { status: 'down' } },
  }, { status: 503 }));
  await assert.rejects(runBenchmark({
    CYRIS_LOAD_BENCHMARK_ISOLATED: 'true',
    CYRIS_LOAD_REQUIRE_READY: 'true',
    CYRIS_LOAD_FIXTURE_PATH: fixture,
    CYRIS_LOAD_RESULT_PATH: result,
  }), /benchmark traffic was not started/);
  assert.deepEqual(fetch.mock.calls.map((call) => call.arguments[0]), ['http://127.0.0.1:4400/health/ready']);
  await assert.rejects(access(result), { code: 'ENOENT' });
});

test('validates deterministic mixed-role fixture and refuses invalid or shared write targets', () => {
  const fixture = fixtureForProfileTests();
  assert.equal(validateBenchmarkFixture(fixture), fixture);
  assert.deepEqual(
    BENCHMARK_PROFILES.map(
      (profile) => fixture.actors.filter((actor) => actor.profile === profile).length
    ),
    [200, 200, 200, 200]
  );
  assert.deepEqual(
    BENCHMARK_PROFILES.map(
      (profile) => selectBenchmarkActors(fixture.actors, profile, 200).length
    ),
    [200, 200, 200, 200]
  );
  const mixed = selectBenchmarkActors(fixture.actors, 'mixed', 50);
  assert.deepEqual(
    BENCHMARK_PROFILES.map((profile) => mixed.filter((actor) => actor.profile === profile).length),
    [13, 13, 12, 12]
  );
  assert.throws(() => selectBenchmarkActors(fixture.actors, 'write', 201), /Insufficient synthetic actors/);
  assert.throws(
    () => validateBenchmarkFixture({ ...fixture, actors: fixture.actors.slice(0, 200) }),
    /Invalid or expiring synthetic fixture/
  );
  const duplicateTarget = fixtureForProfileTests();
  duplicateTarget.actors[1].taskIds[0] = duplicateTarget.actors[0].taskIds[0];
  assert.throws(() => validateBenchmarkFixture(duplicateTarget), /Invalid or expiring synthetic fixture/);
});

test('mixed benchmark remains balanced for a valid profile-grouped fixture', () => {
  const fixture = fixtureForProfileTests();
  const grouped = BENCHMARK_PROFILES.flatMap((profile) =>
    fixture.actors.filter((actor) => actor.profile === profile)
  );
  assert.equal(validateBenchmarkFixture({...fixture, actors: grouped}).actors, grouped);
  for (const [users, expected] of [[50, [13,13,12,12]], [100,[25,25,25,25]], [200,[50,50,50,50]]]) {
    const selected = selectBenchmarkActors(grouped, 'mixed', users);
    assert.deepEqual(BENCHMARK_PROFILES.map((profile) => selected.filter((actor) => actor.profile === profile).length), expected);
    assert.deepEqual(selected, selectBenchmarkActors(fixture.actors, 'mixed', users));
    assert.equal(new Set(selected.map((actor) => actor.id)).size, users);
  }
  assert.throws(() => selectBenchmarkActors(grouped.filter((actor) => actor.profile !== 'worker'), 'mixed', 100),
    /Insufficient synthetic actors/);
});

test('plans read, update, outbox-worker, and polling requests only inside the synthetic event', () => {
  const fixture = fixtureForProfileTests();
  const reader = fixture.actors.find((actor) => actor.profile === 'read');
  const writer = fixture.actors.find((actor) => actor.profile === 'write');
  const worker = fixture.actors.find((actor) => actor.profile === 'worker');
  const poller = fixture.actors.find((actor) => actor.profile === 'polling');
  const eventPath = `/events/${fixture.eventId}`;
  assert.equal(
    planBenchmarkRequest({ profile: 'read', actor: reader, eventPath, iteration: 1 }).route,
    'registry-persons'
  );
  const write = planBenchmarkRequest({ profile: 'write', actor: writer, eventPath, iteration: 1 });
  assert.equal(write.method, 'PATCH');
  assert.ok(write.path.endsWith(`/tasks/${writer.taskIds[1]}`));
  assert.equal(JSON.parse(write.body).title.includes(writer.id), true);
  const outbox = planBenchmarkRequest({ profile: 'mixed', actor: worker, eventPath, iteration: 0 });
  assert.equal(outbox.route, 'outbox-trigger');
  assert.ok(outbox.path.endsWith(`/tasks/${worker.taskIds[0]}`));
  const polling = planBenchmarkRequest({ profile: 'polling', actor: poller, eventPath, iteration: 0 });
  assert.equal(polling.method, 'GET');
  assert.equal(polling.route, 'my-work-poll');
  assert.throws(
    () => planBenchmarkRequest({ profile: 'write', actor: { ...writer, taskIds: ['../../unsafe'] }, eventPath, iteration: 0 }),
    /invalid assigned task/
  );
});

test('inspectRegistryPersonsPayload supports both legacy array and paginated shapes', () => {
  assert.deepEqual(inspectRegistryPersonsPayload([{ id: '1' }, { id: '2' }]), {
    shape: 'array',
    itemCount: 2,
    total: 2,
    hasMore: false,
  });
  assert.deepEqual(
    inspectRegistryPersonsPayload({ items: [{ id: '1' }], total: 1200, hasMore: true }),
    {
      shape: 'paginated',
      itemCount: 1,
      total: 1200,
      hasMore: true,
    }
  );
  assert.deepEqual(
    inspectRegistryPersonsPayload({ data: { items: [{ id: '1' }, { id: '2' }], total: 50, hasMore: false } }),
    {
      shape: 'paginated',
      itemCount: 2,
      total: 50,
      hasMore: false,
    }
  );
  assert.equal(inspectRegistryPersonsPayload({ unexpected: true }), null);
});

test('aggregateRepeats computes per-repeat medians, means, pooled totals, and drain totals', () => {
  const routes = ['my-work', 'registry-persons', 'event-detail'];
  const makeRepeat = (repeat, latencyBase, drainSeconds) => {
    const samples = [
      { route: 'my-work', status: 200, ms: latencyBase, bytes: 1000 },
      { route: 'registry-persons', status: 200, ms: latencyBase + 10, bytes: 2000 },
      { route: 'event-detail', status: 200, ms: latencyBase + 5, bytes: 500 },
    ];
    return {
      repeat,
      elapsedSeconds: 10,
      overall: summarize(samples, 10),
      routes: Object.fromEntries(
        routes.map((r) => [r, summarize(samples.filter((s) => s.route === r), 10)])
      ),
      drain: { drainSeconds, drained: true, remainingActiveQueries: 0, healthOk: true },
      _samples: samples,
    };
  };

  const agg = aggregateRepeats(
    20,
    [makeRepeat(1, 100, 2.5), makeRepeat(2, 200, 3.5), makeRepeat(3, 150, 4.0)],
    routes
  );

  assert.equal(agg.users, 20);
  assert.equal(agg.repeatCount, 3);
  assert.equal(agg.overall.requests, 9);
  assert.equal(agg.overall.success, 9);
  assert.equal(agg.overall.errors, 0);
  assert.equal(agg.overall.p50Ms, 155);
  assert.equal(agg.overall.repeatStats.p50Ms.mean, 155);
  assert.equal(agg.routes['registry-persons'].meanResponseBytes, 2000);
  assert.equal(agg.drain.totalSeconds, 10);
  assert.equal(agg.drain.maxSeconds, 4);
  assert.equal(agg.drain.allDrained, true);
  assert.equal(agg.drain.allOutboxDrained, null);
  assert.equal(agg.repeats.length, 3);
  assert.equal('_samples' in agg.repeats[0], false);

  const undrainedRepeat = makeRepeat(1, 100, 1);
  undrainedRepeat.drain.drained = false;
  undrainedRepeat.drain.outboxDrained = false;
  const undrained = aggregateRepeats(20, [undrainedRepeat], routes);
  assert.equal(undrained.drain.allDrained, false);
  assert.equal(undrained.drain.allOutboxDrained, false);
});

test('computePgDelta calculates database and table deltas accurately', () => {
  const before = {
    database: {
      xact_commit: 100,
      xact_rollback: 2,
      blks_read: 10,
      blks_hit: 990,
      tup_returned: 5000,
      tup_fetched: 1000,
    },
    tables: {
      operational_tasks: { seq_scan: 1, seq_tup_read: 1000, idx_scan: 10, idx_tup_fetch: 50 },
      role_assignments: { seq_scan: 20, seq_tup_read: 4000, idx_scan: 0, idx_tup_fetch: 0 },
    },
  };
  const after = {
    database: {
      xact_commit: 350,
      xact_rollback: 3,
      blks_read: 20,
      blks_hit: 1980,
      tup_returned: 15000,
      tup_fetched: 3000,
    },
    tables: {
      operational_tasks: { seq_scan: 1, seq_tup_read: 1000, idx_scan: 110, idx_tup_fetch: 550 },
      role_assignments: { seq_scan: 120, seq_tup_read: 24000, idx_scan: 0, idx_tup_fetch: 0 },
    },
  };

  const delta = computePgDelta(before, after);
  assert.equal(delta.database.xactCommit, 250);
  assert.equal(delta.database.xactRollback, 1);
  assert.equal(delta.database.blksRead, 10);
  assert.equal(delta.database.blksHit, 990);
  assert.equal(delta.database.cacheHitPct, 99);
  assert.deepEqual(delta.tables.operational_tasks, {
    seqScan: 0,
    seqTupRead: 0,
    idxScan: 100,
    idxTupFetch: 500,
  });
  assert.deepEqual(delta.tables.role_assignments, {
    seqScan: 100,
    seqTupRead: 20000,
    idxScan: 0,
    idxTupFetch: 0,
  });
});

test('classifies known overload failures without leaking bodies or changing success semantics', () => {
  const b = message => Buffer.from(JSON.stringify({message, privateDetail:'secret fixture marker'}));
  assert.equal(classifyBenchmarkFailure(200, b('Server overloaded; retry shortly')), null);
  assert.equal(classifyBenchmarkFailure(503, b('Server overloaded; retry shortly')), 'admission_503');
  assert.equal(classifyBenchmarkFailure(503, b('Database query timed out; retry shortly')), 'database_timeout_503');
  assert.equal(classifyBenchmarkFailure(503, b('Authentication service temporarily unavailable. Please retry shortly.')), 'auth_unavailable_503');
  assert.equal(classifyBenchmarkFailure(503, b('other sensitive error')), 'unclassified_503');
  assert.equal(classifyBenchmarkFailure(503, Buffer.from('<html>Gateway error</html>')), 'unclassified_503');
  assert.equal(classifyBenchmarkFailure(503, Buffer.alloc(16385)), 'unclassified_503');
  assert.equal(classifyBenchmarkFailure(503, null), 'unclassified_503');
  assert.equal(classifyBenchmarkFailure(0, null), 'transport');
  assert.equal(classifyBenchmarkFailure(0, null, 'TimeoutError'), 'timeout');
  assert.equal(classifyBenchmarkFailure(403, b('private scope')), 'http_other');
  assert.equal(classifyAdmissionShedSubtype('admission_503', 3, 1500), 'queue_full');
  assert.equal(classifyAdmissionShedSubtype('admission_503', 1275, 1500), 'queue_timeout');
  assert.equal(classifyAdmissionShedSubtype('admission_503', 1, 1500), 'queue_full');
  assert.equal(classifyAdmissionShedSubtype('http_other', 1, 1500), null);
  assert.equal(classifyAdmissionShedSubtype('admission_503', NaN, 1500), 'unknown');
  const samples = [
    {route:'registry-persons',status:200,ms:10,bytes:100},
    {route:'registry-persons',status:503,ms:2,bytes:40,failureCategory:'admission_503',admissionSubtype:'queue_full'},
    {route:'registry-persons',status:503,ms:3,bytes:40,failureCategory:'secret fixture marker'},
    {route:'my-work',status:503,ms:8,bytes:30,failureCategory:'database_timeout_503'},
    {route:'my-work',status:0,ms:100,bytes:0,failureCategory:'transport'},
  ];
  samples[0].profile = 'read';
  samples[1].profile = 'write';
  const result = summarize(samples,1);
  assert.equal(result.errors,4);
  assert.equal(result.success,1);
  assert.equal(result.p95Ms,10);
  assert.deepEqual(result.failureCategories,{admission_503:1,unclassified_503:1,database_timeout_503:1,transport:1});
  assert.deepEqual(result.admissionShedTypes,{queue_full:1,queue_timeout:0,unknown:0});
  assert.equal(Object.values(result.failureCategories).reduce((a,b)=>a+b,0),result.errors);
  assert.ok(!JSON.stringify(result).includes('secret fixture marker'));
  const routeNames=['registry-persons','my-work'];
  const repeat={elapsedSeconds:1,overall:result,routes:Object.fromEntries(routeNames.map(name=>[name,summarize(samples.filter(s=>s.route===name),1)])),drain:{drainSeconds:3,drained:true},_samples:samples};
  const aggregate=aggregateRepeats(20,[repeat,repeat],routeNames);
  assert.equal(aggregate.overall.errors,8);
  assert.equal(aggregate.overall.failureCategories.admission_503,2);
  assert.equal(aggregate.routes['my-work'].failureCategories.transport,2);
  assert.equal(aggregate.profiles.read.requests,2);
  assert.equal(aggregate.profiles.write.admissionShedTypes.queue_full,2);
});

test('computes outbox and runtime saturation deltas without exposing arbitrary data', () => {
  assert.deepEqual(
    computeOutboxDelta(
      { byStatus: { PENDING: 2, PROCESSED: 3 }, byEventType: { 'search.upsert': 5 }, pending: 2, failed: 0, processed: 3 },
      { byStatus: { PENDING: 1, PROCESSED: 5 }, byEventType: { 'search.upsert': 6 }, pending: 1, failed: 0, processed: 5 }
    ),
    {
      statusDelta: { PENDING: -1, PROCESSED: 2 },
      eventTypeDelta: { 'search.upsert': 1 },
      pendingBefore: 2,
      pendingAfter: 1,
      failedBefore: 0,
      failedAfter: 0,
      processedBefore: 3,
      processedAfter: 5,
    }
  );
  assert.deepEqual(
    computeRuntimeCounterDelta(
      { http: { shedOverloadTotal: 4, maxConcurrent: 32, shedQueueFullTotal: 0 }, db: { timedOutQueriesTotal: 1 }, redis: { sessionUnavailableTotal: 0 } },
      { http: { shedOverloadTotal: 9, maxConcurrent: 32, shedQueueFullTotal: 3 }, db: { timedOutQueriesTotal: 1 }, redis: { sessionUnavailableTotal: 2 } }
    ),
    {
      'http.shedOverloadTotal': 5,
      'http.shedQueueFullTotal': 3,
      'db.timedOutQueriesTotal': 0,
      'redis.sessionUnavailableTotal': 2,
    }
  );
});
