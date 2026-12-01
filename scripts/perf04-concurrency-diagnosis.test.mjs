import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, writeFile, chmod, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FAILURE_CATEGORIES,
  aggregateRepeats,
  classifyAdmissionShedSubtype,
  classifyBenchmarkFailure,
  computePgDelta,
  computeRuntimeDelta,
  inspectRegistryPersonsPayload,
  parseConfig,
  parseRedisInfo,
  summarizePgActivitySamples,
  summarizeRedisTelemetry,
  summarizeRuntimeSamples,
  summarizeSamples,
  validateIsolatedDatabaseUrl,
  validateIsolatedRedisUrl,
} from './perf04-concurrency-diagnosis.mjs';

const execFileAsync = promisify(execFile);
const scriptPath = resolve(
  fileURLToPath(new URL('./perf04-concurrency-diagnosis.mjs', import.meta.url))
);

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

test('refuses fixture file with group/other permissions', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cyris-perf04-guard-'));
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

test('refuses invalid or expiring fixture payload even with 0600 permissions', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cyris-perf04-guard-'));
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

test('refuses non-dedicated DATABASE_URL and REDIS_URL', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cyris-perf04-guard-'));
  try {
    const fixture = join(dir, 'fixture.json');
    await writeFile(fixture, '{}', { mode: 0o600 });
    await chmod(fixture, 0o600);

    const dbRes = await runScript({
      CYRIS_LOAD_BENCHMARK_ISOLATED: 'true',
      CYRIS_LOAD_FIXTURE_PATH: fixture,
      CYRIS_LOAD_RESULT_PATH: join(dir, 'result-db.json'),
      DATABASE_URL: 'postgresql://cyris:cyris@127.0.0.1:5432/cyris',
    });
    assert.notEqual(dbRes.code, 0);
    assert.match(dbRes.stderr, /Refusing non-dedicated benchmark database URL/);

    const redisRes = await runScript({
      CYRIS_LOAD_BENCHMARK_ISOLATED: 'true',
      CYRIS_LOAD_FIXTURE_PATH: fixture,
      CYRIS_LOAD_RESULT_PATH: join(dir, 'result-redis.json'),
      REDIS_URL: 'redis://127.0.0.1:6379/0',
    });
    assert.notEqual(redisRes.code, 0);
    assert.match(redisRes.stderr, /Refusing non-dedicated benchmark Redis URL/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }

  assert.throws(
    () => validateIsolatedDatabaseUrl('postgresql://bench:bench@127.0.0.1:5449/other'),
    /Refusing non-dedicated benchmark database URL/
  );
  assert.equal(
    validateIsolatedDatabaseUrl('postgresql://bench:bench@127.0.0.1:5449/cyris_load_benchmark'),
    'postgresql://bench:bench@127.0.0.1:5449/cyris_load_benchmark'
  );
  assert.throws(
    () => validateIsolatedRedisUrl('redis://127.0.0.1:6389/0'),
    /Refusing non-dedicated benchmark Redis URL/
  );
  assert.equal(
    validateIsolatedRedisUrl('redis://127.0.0.1:6389/14'),
    'redis://127.0.0.1:6389/14'
  );
});

test('validates defaults and guardrails in parseConfig', () => {
  const baseEnv = {
    CYRIS_LOAD_BENCHMARK_ISOLATED: 'true',
    CYRIS_LOAD_FIXTURE_PATH: '/tmp/fixture.json',
    CYRIS_LOAD_RESULT_PATH: '/tmp/result.json',
    CYRIS_LOAD_RUN_KIND: 'warm',
  };

  const defaults = parseConfig(baseEnv);
  assert.deepEqual(defaults.stages, [50, 100, 200]);
  assert.equal(defaults.repeats, 3);
  assert.equal(defaults.stageSeconds, 20);
  assert.equal(defaults.warmupSeconds, 5);
  assert.equal(defaults.sampleIntervalMs, 1000);
  assert.equal(defaults.label, 'default');

  assert.throws(
    () => parseConfig({ ...baseEnv, CYRIS_LOAD_RUN_KIND: 'production' }),
    /CYRIS_LOAD_RUN_KIND must be cold, warm, sensitivity, or unspecified when set/
  );
  assert.throws(
    () => parseConfig({ ...baseEnv, CYRIS_LOAD_STAGES: '50,50,100' }),
    /CYRIS_LOAD_STAGES must be comma-separated unique integers between 1 and 200/
  );
  assert.throws(
    () => parseConfig({ ...baseEnv, CYRIS_LOAD_CONTAINERS: 'pg;whoami' }),
    /Invalid container name in CYRIS_LOAD_CONTAINERS/
  );
  assert.throws(
    () => parseConfig({ ...baseEnv, CYRIS_LOAD_LABEL: 'bad label!' }),
    /Invalid CYRIS_LOAD_LABEL/
  );
});

test('maintains exact PR #114 failure category parity and prevents body or token leakage', () => {
  assert.deepEqual(FAILURE_CATEGORIES, [
    'admission_503',
    'database_timeout_503',
    'auth_unavailable_503',
    'unclassified_503',
    'http_other',
    'transport',
  ]);

  const jsonBody = (message) =>
    Buffer.from(
      JSON.stringify({
        message,
        token: 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789',
        privateDetail: 'sensitive-fixture-marker',
      })
    );

  assert.equal(classifyBenchmarkFailure(200, jsonBody('Server overloaded; retry shortly')), null);
  assert.equal(
    classifyBenchmarkFailure(503, jsonBody('Server overloaded; retry shortly')),
    'admission_503'
  );
  assert.equal(
    classifyBenchmarkFailure(503, jsonBody('Database query timed out; retry shortly')),
    'database_timeout_503'
  );
  assert.equal(
    classifyBenchmarkFailure(
      503,
      jsonBody('Authentication service temporarily unavailable. Please retry shortly.')
    ),
    'auth_unavailable_503'
  );
  assert.equal(classifyBenchmarkFailure(503, jsonBody('unexpected internal error')), 'unclassified_503');
  assert.equal(classifyBenchmarkFailure(503, Buffer.from('<html>503</html>')), 'unclassified_503');
  assert.equal(classifyBenchmarkFailure(503, Buffer.alloc(16385)), 'unclassified_503');
  assert.equal(classifyBenchmarkFailure(503, null), 'unclassified_503');
  assert.equal(classifyBenchmarkFailure(0, null), 'transport');
  assert.equal(classifyBenchmarkFailure(403, jsonBody('forbidden scope')), 'http_other');
  assert.equal(classifyBenchmarkFailure(500, jsonBody('internal server error')), 'http_other');

  const samples = [
    { route: 'my-work', status: 200, ms: 42, bytes: 2104, failureCategory: null },
    { route: 'my-work', status: 503, ms: 2.1, bytes: 96, failureCategory: 'admission_503' },
    { route: 'my-work', status: 503, ms: 1508.4, bytes: 96, failureCategory: 'admission_503' },
    {
      route: 'registry-persons',
      status: 503,
      ms: 15012,
      bytes: 98,
      failureCategory: 'database_timeout_503',
    },
    {
      route: 'event-detail',
      status: 503,
      ms: 2005,
      bytes: 112,
      failureCategory: 'auth_unavailable_503',
    },
    {
      route: 'event-detail',
      status: 503,
      ms: 5,
      bytes: 50,
      failureCategory: 'sensitive-fixture-marker',
    },
    { route: 'event-detail', status: 0, ms: 10000, bytes: 0, failureCategory: 'transport' },
  ];

  const summary = summarizeSamples(samples, 10, 1500);
  assert.equal(summary.requests, 7);
  assert.equal(summary.success, 1);
  assert.equal(summary.errors, 6);
  assert.equal(summary.p95Ms, 42);
  assert.deepEqual(summary.failureCategories, {
    admission_503: 2,
    database_timeout_503: 1,
    auth_unavailable_503: 1,
    unclassified_503: 1,
    transport: 1,
  });
  assert.equal(
    Object.values(summary.failureCategories).reduce((a, b) => a + b, 0),
    summary.errors
  );
  assert.equal(summary.admissionBreakdown.total, 2);
  assert.equal(summary.admissionBreakdown.queueFullInferred, 1);
  assert.equal(summary.admissionBreakdown.queueTimeoutInferred, 1);
  assert.equal(summary.admissionBreakdown.queueWaitThresholdMs, 1275);
  assert.equal(summary.admissionBreakdown.latencyMs.min, 2.1);
  assert.equal(summary.admissionBreakdown.latencyMs.max, 1508.4);

  const serialized = JSON.stringify(summary);
  assert.ok(!serialized.includes('sensitive-fixture-marker'));
  assert.ok(!serialized.includes('abcdef0123456789'));
});

test('classifies admission queue_full vs queue_timeout based on runtime maxQueueWaitMs', () => {
  assert.equal(classifyAdmissionShedSubtype('admission_503', 3.4, 1500), 'queue_full_inferred');
  assert.equal(classifyAdmissionShedSubtype('admission_503', 1200, 1500), 'queue_full_inferred');
  assert.equal(classifyAdmissionShedSubtype('admission_503', 1275, 1500), 'queue_timeout_inferred');
  assert.equal(classifyAdmissionShedSubtype('admission_503', 1510, 1500), 'queue_timeout_inferred');
  assert.equal(classifyAdmissionShedSubtype('admission_503', 1510, 2500), 'queue_full_inferred');
  assert.equal(classifyAdmissionShedSubtype('admission_503', 2505, 2500), 'queue_timeout_inferred');
  assert.equal(classifyAdmissionShedSubtype('database_timeout_503', 15000, 1500), null);
});

test('computes /health/ready runtime counter deltas and live saturation summaries', () => {
  const before = {
    http: {
      inFlightTotal: 0,
      peakInFlight: 10,
      queued: 0,
      peakQueued: 0,
      shedOverloadTotal: 5,
      shedQueueFullTotal: 4,
      shedQueueTimeoutTotal: 1,
      abortedInQueueTotal: 0,
      disconnectedInFlightTotal: 0,
      completedTotal: 100,
      maxConcurrent: 32,
      maxQueued: 48,
      maxQueueWaitMs: 1500,
    },
    db: {
      poolMax: 20,
      statementTimeoutMs: 15000,
      inFlightQueries: 0,
      peakInFlightQueries: 12,
      inFlightTransactions: 0,
      totalQueries: 1500,
      abortedBeforeStartTotal: 0,
      cancelledReadsTotal: 0,
      timedOutQueriesTotal: 0,
    },
    redis: {
      sessionUnavailableTotal: 0,
    },
  };
  const after = {
    http: {
      ...before.http,
      peakInFlight: 32,
      peakQueued: 48,
      shedOverloadTotal: 505,
      shedQueueFullTotal: 484,
      shedQueueTimeoutTotal: 21,
      abortedInQueueTotal: 2,
      disconnectedInFlightTotal: 1,
      completedTotal: 3400,
    },
    db: {
      ...before.db,
      peakInFlightQueries: 20,
      totalQueries: 51500,
      cancelledReadsTotal: 1,
      timedOutQueriesTotal: 3,
    },
    redis: {
      sessionUnavailableTotal: 2,
    },
  };

  const delta = computeRuntimeDelta(before, after);
  assert.equal(delta.http.completedDelta, 3300);
  assert.equal(delta.http.shedOverloadDelta, 500);
  assert.equal(delta.http.shedQueueFullDelta, 480);
  assert.equal(delta.http.shedQueueTimeoutDelta, 20);
  assert.equal(delta.http.abortedInQueueDelta, 2);
  assert.equal(delta.http.disconnectedInFlightDelta, 1);
  assert.equal(delta.db.totalQueriesDelta, 50000);
  assert.equal(delta.db.timedOutQueriesDelta, 3);
  assert.equal(delta.db.cancelledReadsDelta, 1);
  assert.equal(delta.redis.sessionUnavailableDelta, 2);

  // Also verify graceful null when a18c4af6 does not expose split queue counters
  const beforeA18 = {
    ...before,
    http: { ...before.http, shedQueueFullTotal: undefined, shedQueueTimeoutTotal: undefined },
  };
  const afterA18 = {
    ...after,
    http: { ...after.http, shedQueueFullTotal: undefined, shedQueueTimeoutTotal: undefined },
  };
  const deltaA18 = computeRuntimeDelta(beforeA18, afterA18);
  assert.equal(deltaA18.http.shedOverloadDelta, 500);
  assert.equal(deltaA18.http.shedQueueFullDelta, null);
  assert.equal(deltaA18.http.shedQueueTimeoutDelta, null);

  const live = summarizeRuntimeSamples([
    {
      probeMs: 2.0,
      runtime: {
        http: { inFlightTotal: 32, queued: 48, maxConcurrent: 32, maxQueued: 48 },
        db: { inFlightQueries: 20, inFlightTransactions: 0, poolMax: 20 },
      },
    },
    {
      probeMs: 4.0,
      runtime: {
        http: { inFlightTotal: 30, queued: 20, maxConcurrent: 32, maxQueued: 48 },
        db: { inFlightQueries: 16, inFlightTransactions: 1, poolMax: 20 },
      },
    },
  ]);
  assert.equal(live.samples, 2);
  assert.equal(live.http.inFlightPeak, 32);
  assert.equal(live.http.queuedPeak, 48);
  assert.equal(live.http.atMaxConcurrentPct, 50);
  assert.equal(live.http.atMaxQueuedPct, 50);
  assert.equal(live.db.inFlightQueriesPeak, 20);
  assert.equal(live.db.atPoolMaxPct, 50);
  assert.equal(live.db.inFlightTransactionsPeak, 1);
  assert.equal(live.healthProbeLatencyMs.max, 4);
});

test('summarizes pg_stat_activity wait events and connection pool saturation', () => {
  const samples = [
    [
      { state: 'active', wait_event_type: null, wait_event: null, query_age_ms: 12.5 },
      { state: 'active', wait_event_type: 'LWLock', wait_event: 'BufferMapping', query_age_ms: 4.1 },
      { state: 'active', wait_event_type: 'Client', wait_event: 'ClientWrite', query_age_ms: 1.2 },
      { state: 'idle', wait_event_type: 'Client', wait_event: 'ClientRead', query_age_ms: 0 },
    ],
    [
      { state: 'active', wait_event_type: null, wait_event: null, query_age_ms: 28.4 },
      { state: 'active', wait_event_type: 'Lock', wait_event: 'relation', query_age_ms: 5.0 },
      { state: 'idle in transaction', wait_event_type: 'Client', wait_event: 'ClientRead', query_age_ms: 0 },
      { state: 'idle', wait_event_type: 'Client', wait_event: 'ClientRead', query_age_ms: 0 },
    ],
  ];

  const summary = summarizePgActivitySamples(samples, 4);
  assert.equal(summary.samples, 2);
  assert.equal(summary.connectionsPeak, 4);
  assert.equal(summary.atPoolMaxConnectionsPct, 100);
  assert.equal(summary.activePeak, 3);
  assert.equal(summary.activeMean, 2.5);
  assert.equal(summary.idleInTxPeak, 1);
  assert.equal(summary.maxQueryAgeMs, 28.4);
  assert.deepEqual(summary.activeWaitEventTypes, {
    CPU_Running: 2,
    LWLock: 1,
    Client: 1,
    Lock: 1,
  });
  assert.equal(summary.topWaitEvents.CPU_Running, 2);
  assert.equal(summary.topWaitEvents['LWLock:BufferMapping'], 1);
});

test('parses Redis INFO and aggregates multi-repeat attribution cleanly', () => {
  const infoBefore = parseRedisInfo(
    '# Stats\ntotal_commands_processed:1000\ninstantaneous_ops_per_sec:120\n# Memory\nused_memory_human:1.50M\n'
  );
  const infoAfter = parseRedisInfo(
    '# Stats\ntotal_commands_processed:4500\ninstantaneous_ops_per_sec:240\n# Memory\nused_memory_human:1.55M\n'
  );
  const redisSummary = summarizeRedisTelemetry(infoBefore, infoAfter, [
    { pingMs: 0.4, instantaneousOpsPerSec: 210, connectedClients: 4 },
    { pingMs: 0.9, instantaneousOpsPerSec: 260, connectedClients: 5 },
  ]);
  assert.equal(redisSummary.commandsProcessedDelta, 3500);
  assert.equal(redisSummary.instantaneousOpsPerSecPeak, 260);
  assert.equal(redisSummary.pingLatencyMs.max, 0.9);
  assert.equal(redisSummary.connectedClientsPeak, 5);
  assert.equal(redisSummary.usedMemoryHumanEnd, '1.55M');

  const routes = ['my-work', 'registry-persons', 'event-detail'];
  const makeRepeat = (repeat) => {
    const samples = [
      { route: 'my-work', status: 200, ms: 100, bytes: 2104, failureCategory: null },
      { route: 'registry-persons', status: 503, ms: 2.5, bytes: 96, failureCategory: 'admission_503' },
      { route: 'event-detail', status: 200, ms: 60, bytes: 316, failureCategory: null },
    ];
    return {
      repeat,
      elapsedSeconds: 10,
      overall: summarizeSamples(samples, 10, 1500),
      routes: Object.fromEntries(
        routes.map((r) => [
          r,
          summarizeSamples(
            samples.filter((s) => s.route === r),
            10,
            1500
          ),
        ])
      ),
      runtimeDelta: {
        http: { shedOverloadDelta: 1, shedQueueFullDelta: null, shedQueueTimeoutDelta: null },
        db: { timedOutQueriesDelta: 0, cancelledReadsDelta: 0 },
        redis: { sessionUnavailableDelta: 0 },
      },
      runtimeLive: {
        http: { inFlightPeak: 32, queuedPeak: 48 },
        db: { inFlightQueriesPeak: 19 },
      },
      pgActivity: { activePeak: 14, connectionsPeak: 20 },
      drain: { drainSeconds: 3.01, drained: true, remainingActiveQueries: 0, healthOk: true },
      _samples: samples,
    };
  };

  const agg = aggregateRepeats(200, [makeRepeat(1), makeRepeat(2)], routes, 1500);
  assert.equal(agg.overall.errors, 2);
  assert.equal(agg.attribution.runtimeShedOverloadDeltaTotal, 2);
  assert.equal(agg.attribution.admissionBreakdown.queueFullInferred, 2);
  assert.equal(agg.attribution.admissionBreakdown.queueTimeoutInferred, 0);
  assert.equal(agg.attribution.runtimeDbTimedOutQueriesTotal, 0);
  assert.equal(agg.attribution.runtimeRedisSessionUnavailableTotal, 0);
  assert.equal(agg.attribution.pgActivePeak, 14);
  assert.equal(agg.attribution.pgConnectionsPeak, 20);
  assert.equal('_samples' in agg.repeats[0], false);

  assert.equal(inspectRegistryPersonsPayload({ items: [{ id: '1' }], total: 10, hasMore: false }).shape, 'paginated');
  const pgDelta = computePgDelta(
    { database: { xact_commit: 10, xact_rollback: 0, blks_read: 0, blks_hit: 100, tup_returned: 50, tup_fetched: 10 }, tables: {} },
    { database: { xact_commit: 25, xact_rollback: 0, blks_read: 0, blks_hit: 200, tup_returned: 150, tup_fetched: 20 }, tables: {} }
  );
  assert.equal(pgDelta.database.xactCommit, 15);
  assert.equal(pgDelta.database.cacheHitPct, 100);
});
