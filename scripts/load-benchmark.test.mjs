import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, writeFile, chmod, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  aggregateRepeats,
  classifyBenchmarkFailure,
  computePgDelta,
  inspectRegistryPersonsPayload,
  parseConfig,
  summarize,
  validateIsolatedDatabaseUrl,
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
  assert.equal(defaults.repeats, 3);
  assert.equal(defaults.stageSeconds, 20);
  assert.equal(defaults.warmupSeconds, 5);
  assert.deepEqual(defaults.stages, [20, 50, 100, 200]);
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
    () => parseConfig({ ...baseEnv, CYRIS_LOAD_CONTAINERS: 'cyris-bench-pg;rm -rf /' }),
    /Invalid container name in CYRIS_LOAD_CONTAINERS/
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
  assert.equal(agg.repeats.length, 3);
  assert.equal('_samples' in agg.repeats[0], false);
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
  assert.equal(classifyBenchmarkFailure(403, b('private scope')), 'http_other');
  const samples = [
    {route:'registry-persons',status:200,ms:10,bytes:100},
    {route:'registry-persons',status:503,ms:2,bytes:40,failureCategory:'admission_503'},
    {route:'registry-persons',status:503,ms:3,bytes:40,failureCategory:'secret fixture marker'},
    {route:'my-work',status:503,ms:8,bytes:30,failureCategory:'database_timeout_503'},
    {route:'my-work',status:0,ms:100,bytes:0,failureCategory:'transport'},
  ];
  const result = summarize(samples,1);
  assert.equal(result.errors,4);
  assert.equal(result.success,1);
  assert.equal(result.p95Ms,10);
  assert.deepEqual(result.failureCategories,{admission_503:1,unclassified_503:1,database_timeout_503:1,transport:1});
  assert.equal(Object.values(result.failureCategories).reduce((a,b)=>a+b,0),result.errors);
  assert.ok(!JSON.stringify(result).includes('secret fixture marker'));
  const routeNames=['registry-persons','my-work'];
  const repeat={elapsedSeconds:1,overall:result,routes:Object.fromEntries(routeNames.map(name=>[name,summarize(samples.filter(s=>s.route===name),1)])),drain:{drainSeconds:3,drained:true},_samples:samples};
  const aggregate=aggregateRepeats(20,[repeat,repeat],routeNames);
  assert.equal(aggregate.overall.errors,8);
  assert.equal(aggregate.overall.failureCategories.admission_503,2);
  assert.equal(aggregate.routes['my-work'].failureCategories.transport,2);
});
