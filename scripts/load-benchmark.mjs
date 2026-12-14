import { access, readFile, stat, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { arch, cpus, loadavg, platform, totalmem } from 'node:os';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const DEFAULT_BASE = 'http://127.0.0.1:4400';
export const BENCHMARK_PROFILES = ['read', 'write', 'worker', 'polling'];
const KEY_TABLES = [
  'operational_tasks',
  'role_assignments',
  'roles',
  'role_permissions',
  'event_memberships',
  'resources',
  'persons',
  'users',
];

function round2(value) {
  return Math.round(value * 100) / 100;
}

function round4(value) {
  return Math.round(value * 10000) / 10000;
}

export function parseIntEnv(raw, name, defaultValue, min, max) {
  if (raw === undefined || raw === '') return defaultValue;
  if (!/^-?\d+$/.test(String(raw).trim())) {
    throw Error(`${name} must be an integer between ${min} and ${max}`);
  }
  const value = Number.parseInt(String(raw).trim(), 10);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw Error(`${name} must be an integer between ${min} and ${max}`);
  }
  return value;
}

export function parseStagesEnv(raw) {
  if (raw === undefined || raw === '') return [20, 50, 100, 200];
  const parts = String(raw)
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (!parts.length) {
    throw Error('CYRIS_LOAD_STAGES must be comma-separated unique integers between 1 and 200');
  }
  const stages = parts.map((part) => {
    if (!/^\d+$/.test(part)) {
      throw Error('CYRIS_LOAD_STAGES must be comma-separated unique integers between 1 and 200');
    }
    const n = Number.parseInt(part, 10);
    if (!Number.isInteger(n) || n < 1 || n > 200) {
      throw Error('CYRIS_LOAD_STAGES must be comma-separated unique integers between 1 and 200');
    }
    return n;
  });
  if (new Set(stages).size !== stages.length) {
    throw Error('CYRIS_LOAD_STAGES must be comma-separated unique integers between 1 and 200');
  }
  return stages;
}

export function validateIsolatedDatabaseUrl(raw) {
  if (raw === undefined || raw === '') return null;
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw Error('Refusing non-dedicated benchmark database URL');
  }
  if (
    !['postgres:', 'postgresql:'].includes(parsed.protocol) ||
    parsed.hostname !== '127.0.0.1' ||
    parsed.port !== '5449' ||
    parsed.pathname !== '/cyris_load_benchmark'
  ) {
    throw Error('Refusing non-dedicated benchmark database URL');
  }
  return raw;
}

export function parseContainersEnv(raw) {
  if (raw === undefined || raw === '') return [];
  const names = String(raw)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  for (const name of names) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(name)) {
      throw Error('Invalid container name in CYRIS_LOAD_CONTAINERS');
    }
  }
  return names;
}

export function parseConfig(env) {
  const fixturePath = env.CYRIS_LOAD_FIXTURE_PATH;
  const outputPath = env.CYRIS_LOAD_RESULT_PATH;
  const runKind = env.CYRIS_LOAD_RUN_KIND ?? 'unspecified';
  if (env.CYRIS_LOAD_BENCHMARK_ISOLATED !== 'true' || !fixturePath || !outputPath) {
    throw Error('Explicit isolated benchmark fixture and output required');
  }
  if (!['cold', 'warm', 'unspecified'].includes(runKind)) {
    throw Error('CYRIS_LOAD_RUN_KIND must be cold or warm when set');
  }
  const readySetting = env.CYRIS_LOAD_REQUIRE_READY ?? 'false';
  if (!['true', 'false'].includes(readySetting)) {
    throw Error('CYRIS_LOAD_REQUIRE_READY must be true or false');
  }
  const requireReady = readySetting === 'true';
  const profile = env.CYRIS_LOAD_PROFILE ?? 'mixed';
  if (!['mixed', ...BENCHMARK_PROFILES].includes(profile)) {
    throw Error('CYRIS_LOAD_PROFILE must be mixed, read, write, worker, or polling');
  }
  if (env.CYRIS_LOAD_BASE_URL && env.CYRIS_LOAD_BASE_URL !== DEFAULT_BASE) {
    throw Error('Refusing non-loopback benchmark API URL');
  }
  const repeats = parseIntEnv(env.CYRIS_LOAD_REPEATS, 'CYRIS_LOAD_REPEATS', 3, 1, 10);
  const stageSeconds = parseIntEnv(env.CYRIS_LOAD_STAGE_SECONDS, 'CYRIS_LOAD_STAGE_SECONDS', 20, 5, 120);
  const warmupSeconds = parseIntEnv(env.CYRIS_LOAD_WARMUP_SECONDS, 'CYRIS_LOAD_WARMUP_SECONDS', 5, 0, 60);
  const stages = parseStagesEnv(env.CYRIS_LOAD_STAGES);
  const drainTimeoutSeconds = parseIntEnv(
    env.CYRIS_LOAD_DRAIN_TIMEOUT_SECONDS,
    'CYRIS_LOAD_DRAIN_TIMEOUT_SECONDS',
    300,
    5,
    600
  );
  const thinkMs = parseIntEnv(env.CYRIS_LOAD_THINK_MS, 'CYRIS_LOAD_THINK_MS', 500, 0, 5000);
  const requestTimeoutMs = parseIntEnv(
    env.CYRIS_LOAD_REQUEST_TIMEOUT_MS,
    'CYRIS_LOAD_REQUEST_TIMEOUT_MS',
    10000,
    1000,
    60000
  );
  const pollIntervalMs = parseIntEnv(
    env.CYRIS_LOAD_POLL_INTERVAL_MS,
    'CYRIS_LOAD_POLL_INTERVAL_MS',
    15000,
    1000,
    60000
  );
  const writeIntervalMs = parseIntEnv(
    env.CYRIS_LOAD_WRITE_INTERVAL_MS,
    'CYRIS_LOAD_WRITE_INTERVAL_MS',
    1000,
    100,
    10000
  );
  const maxWritesPerPhase = parseIntEnv(
    env.CYRIS_LOAD_MAX_WRITES_PER_PHASE,
    'CYRIS_LOAD_MAX_WRITES_PER_PHASE',
    2500,
    1,
    5000
  );
  const maxQueueWaitMs = parseIntEnv(
    env.CYRIS_HTTP_MAX_QUEUE_WAIT_MS,
    'CYRIS_HTTP_MAX_QUEUE_WAIT_MS',
    1500,
    50,
    15000
  );
  const databaseUrl = validateIsolatedDatabaseUrl(env.DATABASE_URL);
  let apiPid = null;
  if (env.CYRIS_LOAD_API_PID !== undefined && env.CYRIS_LOAD_API_PID !== '') {
    if (!/^\d+$/.test(String(env.CYRIS_LOAD_API_PID).trim())) {
      throw Error('CYRIS_LOAD_API_PID must be a positive integer when set');
    }
    apiPid = Number.parseInt(String(env.CYRIS_LOAD_API_PID).trim(), 10);
    if (!Number.isInteger(apiPid) || apiPid <= 0) {
      throw Error('CYRIS_LOAD_API_PID must be a positive integer when set');
    }
  }
  let workerPid = null;
  if (env.CYRIS_LOAD_WORKER_PID !== undefined && env.CYRIS_LOAD_WORKER_PID !== '') {
    if (!/^\d+$/.test(String(env.CYRIS_LOAD_WORKER_PID).trim())) {
      throw Error('CYRIS_LOAD_WORKER_PID must be a positive integer when set');
    }
    workerPid = Number.parseInt(String(env.CYRIS_LOAD_WORKER_PID).trim(), 10);
    if (!Number.isInteger(workerPid) || workerPid <= 0) {
      throw Error('CYRIS_LOAD_WORKER_PID must be a positive integer when set');
    }
  }
  if (workerPid && !databaseUrl) {
    throw Error('CYRIS_LOAD_WORKER_PID requires isolated DATABASE_URL telemetry');
  }
  const drainSetting = env.CYRIS_LOAD_REQUIRE_OUTBOX_DRAIN ?? 'false';
  if (!['true', 'false'].includes(drainSetting)) {
    throw Error('CYRIS_LOAD_REQUIRE_OUTBOX_DRAIN must be true or false');
  }
  const requireOutboxDrain = drainSetting === 'true' || Boolean(workerPid);
  if (requireOutboxDrain && !databaseUrl) {
    throw Error('Required outbox drain needs isolated DATABASE_URL telemetry');
  }
  const containers = parseContainersEnv(env.CYRIS_LOAD_CONTAINERS);
  const gitRevision = env.CYRIS_LOAD_REVISION ?? 'unspecified';

  return {
    base: DEFAULT_BASE,
    fixturePath,
    outputPath,
    runKind,
    requireReady,
    requireOutboxDrain,
    profile,
    gitRevision,
    repeats,
    stageSeconds,
    warmupSeconds,
    stages,
    drainTimeoutSeconds,
    thinkMs,
    requestTimeoutMs,
    pollIntervalMs,
    writeIntervalMs,
    maxWritesPerPhase,
    maxQueueWaitMs,
    databaseUrl,
    apiPid,
    workerPid,
    containers,
  };
}

export function selectBenchmarkActors(actors, profile, users) {
  if (!Number.isInteger(users) || users < 1 || users > 200) {
    throw Error('Insufficient synthetic actors for requested benchmark profile');
  }
  if (profile !== 'mixed') {
    const selected = actors.filter((actor) => actor.profile === profile);
    if (selected.length < users) throw Error('Insufficient synthetic actors for requested benchmark profile');
    return selected.slice(0, users);
  }
  // Preserve the canonical seeder's round-robin workload even if a valid
  // fixture is reordered or grouped by profile when restored.
  const groups = new Map(BENCHMARK_PROFILES.map((key) => [
    key, actors.filter((actor) => actor.profile === key),
  ]));
  const selected = [];
  for (let i = 0; i < users; i++) {
    const actor = groups.get(BENCHMARK_PROFILES[i % BENCHMARK_PROFILES.length])[
      Math.floor(i / BENCHMARK_PROFILES.length)
    ];
    if (!actor) throw Error('Insufficient synthetic actors for requested benchmark profile');
    selected.push(actor);
  }
  return selected;
}

export function planBenchmarkRequest({ profile, actor, eventPath, iteration }) {
  const workload = profile === 'mixed' ? actor.profile : profile;
  if (!BENCHMARK_PROFILES.includes(workload)) {
    throw Error('Invalid synthetic actor profile');
  }
  if (workload === 'read') {
    const routes = [
      { route: 'my-work', path: `${eventPath}/tasks/my-work?kind=TASK&view=personal` },
      { route: 'registry-persons', path: `${eventPath}/registry/persons` },
      { route: 'event-detail', path: eventPath },
    ];
    return { ...routes[iteration % routes.length], method: 'GET', body: null, profile: workload };
  }
  if (workload === 'polling') {
    return {
      route: 'my-work-poll',
      path: `${eventPath}/tasks/my-work?kind=TASK&view=personal`,
      method: 'GET',
      body: null,
      profile: workload,
    };
  }
  if (!Array.isArray(actor.taskIds) || actor.taskIds.length === 0) {
    throw Error('Synthetic write actor has no assigned task');
  }
  const target = actor.taskIds[iteration % actor.taskIds.length];
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(target)) {
    throw Error('Synthetic write actor has an invalid assigned task');
  }
  const title = `CYRIS load ${workload} ${actor.id} ${iteration}`;
  return {
    route: workload === 'worker' ? 'outbox-trigger' : 'task-update',
    path: `${eventPath}/tasks/${target}`,
    method: 'PATCH',
    body: JSON.stringify({ title }),
    profile: workload,
  };
}

export function validateBenchmarkFixture(fixture, now = Date.now()) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const expectedActors = BENCHMARK_PROFILES.length * 200;
  if (
    !fixture ||
    typeof fixture !== 'object' ||
    Array.isArray(fixture) ||
    fixture.kind !== 'cyris-isolated-load-v2' ||
    !uuid.test(fixture.eventId) ||
    !uuid.test(fixture.foreignEventId) ||
    fixture.eventName !== 'CYRIS isolated load benchmark' ||
    !Array.isArray(fixture.actors) ||
    fixture.actors.length !== expectedActors ||
    fixture.actors.some(
      (actor) =>
        !actor ||
        typeof actor !== 'object' ||
        !uuid.test(actor.id) ||
        !/^[0-9a-f]{64}$/.test(actor.token) ||
        !BENCHMARK_PROFILES.includes(actor.profile) ||
        !Array.isArray(actor.taskIds) ||
        actor.taskIds.length !== 2 ||
        actor.taskIds.some((id) => !uuid.test(id))
    ) ||
    new Set(fixture.actors.map((actor) => actor.id)).size !== expectedActors ||
    new Set(fixture.actors.map((actor) => actor.token)).size !== expectedActors ||
    new Set(fixture.actors.flatMap((actor) => actor.taskIds)).size !== expectedActors * 2 ||
    BENCHMARK_PROFILES.some(
      (profile) => fixture.actors.filter((actor) => actor.profile === profile).length !== 200
    ) ||
    fixture.counts?.users !== expectedActors ||
    fixture.counts?.tasks !== expectedActors * 2 ||
    fixture.counts?.persons !== 1500 ||
    !(Date.parse(fixture.expiresAt) > now + 600000)
  ) {
    throw Error('Invalid or expiring synthetic fixture');
  }
  return fixture;
}

export function inspectRegistryPersonsPayload(payload) {
  const unwrapped =
    payload && typeof payload === 'object' && !Array.isArray(payload) && 'data' in payload
      ? payload.data
      : payload;
  if (Array.isArray(unwrapped)) {
    return {
      shape: 'array',
      itemCount: unwrapped.length,
      total: unwrapped.length,
      hasMore: false,
    };
  }
  if (unwrapped && typeof unwrapped === 'object' && Array.isArray(unwrapped.items)) {
    return {
      shape: 'paginated',
      itemCount: unwrapped.items.length,
      total: typeof unwrapped.total === 'number' ? unwrapped.total : null,
      hasMore: typeof unwrapped.hasMore === 'boolean' ? unwrapped.hasMore : null,
    };
  }
  return null;
}

export function percentile(sorted, p) {
  return sorted.length ? round2(sorted[Math.ceil(sorted.length * p) - 1]) : null;
}

export function summarizeNumbers(values, precision = 2) {
  const valid = values.filter((value) => typeof value === 'number' && Number.isFinite(value)).sort((a, b) => a - b);
  if (!valid.length) {
    return { median: null, mean: null, min: null, max: null };
  }
  const factor = 10 ** precision;
  const r = (value) => Math.round(value * factor) / factor;
  const mid = Math.floor(valid.length / 2);
  const med = valid.length % 2 === 1 ? valid[mid] : (valid[mid - 1] + valid[mid]) / 2;
  const avg = valid.reduce((sum, item) => sum + item, 0) / valid.length;
  return {
    median: r(med),
    mean: r(avg),
    min: r(valid[0]),
    max: r(valid[valid.length - 1]),
  };
}

/** Classify known 503 bodies without retaining raw response content or identities.
 * Unknown/changed formats are intentionally not guessed. The HTTP status still
 * determines success, and no retry is introduced into the measured workload. */
export function classifyBenchmarkFailure(status, body, transportErrorName) {
  if (status === 200) return null;
  if (status === 0) return transportErrorName === 'TimeoutError' ? 'timeout' : 'transport';
  if (status !== 503) return 'http_other';
  if (!body || body.byteLength > 16384) return 'unclassified_503';
  try {
    const raw = JSON.parse(Buffer.from(body).toString('utf8'));
    const message = raw?.message;
    if (message === 'Server overloaded; retry shortly') return 'admission_503';
    if (message === 'Database query timed out; retry shortly') return 'database_timeout_503';
    if (message === 'Authentication service temporarily unavailable. Please retry shortly.') return 'auth_unavailable_503';
  } catch {
    // Invalid JSON or an unexpected gateway response is still a failure.
  }
  return 'unclassified_503';
}

export function classifyAdmissionShedSubtype(failureCategory, elapsedMs, maxQueueWaitMs) {
  if (failureCategory !== 'admission_503') return null;
  if (!Number.isFinite(elapsedMs) || !Number.isFinite(maxQueueWaitMs) || maxQueueWaitMs < 50) {
    return 'unknown';
  }
  return elapsedMs >= maxQueueWaitMs * 0.85 ? 'queue_timeout' : 'queue_full';
}

export function summarize(samples, seconds) {
  const successful = samples.filter((x) => x.status === 200);
  const latencies = successful.map((x) => x.ms).sort((a, b) => a - b);
  const statuses = {};
  const failureCategories = {};
  const admissionShedTypes = { queue_full: 0, queue_timeout: 0, unknown: 0 };
  const knownCategories = new Set(['admission_503','database_timeout_503','auth_unavailable_503','unclassified_503','transport','timeout','http_other']);
  for (const x of samples) {
    statuses[x.status] = (statuses[x.status] ?? 0) + 1;
    if (x.status !== 200) {
      // Only fixed enum-like categories can reach reports.
      const category = knownCategories.has(x.failureCategory) ? x.failureCategory : classifyBenchmarkFailure(x.status, null);
      failureCategories[category] = (failureCategories[category] ?? 0) + 1;
      if (category === 'admission_503') {
        const subtype = ['queue_full', 'queue_timeout'].includes(x.admissionSubtype)
          ? x.admissionSubtype
          : 'unknown';
        admissionShedTypes[subtype] += 1;
      }
    }
  }
  const totalBytes = samples.reduce((sum, x) => sum + x.bytes, 0);
  const successBytes = successful.reduce((sum, x) => sum + x.bytes, 0);
  return {
    requests: samples.length,
    success: successful.length,
    errors: samples.length - successful.length,
    errorRate: samples.length ? round4((samples.length - successful.length) / samples.length) : null,
    requestsPerSecond: seconds > 0 ? round2(samples.length / seconds) : 0,
    successPerSecond: seconds > 0 ? round2(successful.length / seconds) : 0,
    p50Ms: percentile(latencies, 0.5),
    p95Ms: percentile(latencies, 0.95),
    p99Ms: percentile(latencies, 0.99),
    statuses,
    failureCategories,
    admissionShedTypes,
    bytes: totalBytes,
    meanResponseBytes: successful.length ? Math.round(successBytes / successful.length) : 0,
  };
}

function aggregateSummaryBucket(summaries, pooledSamples, totalElapsedSeconds) {
  const pooled = summarize(pooledSamples, totalElapsedSeconds);
  const rps = summarizeNumbers(summaries.map((s) => s.requestsPerSecond), 2);
  const okRps = summarizeNumbers(summaries.map((s) => s.successPerSecond), 2);
  const errRate = summarizeNumbers(summaries.map((s) => s.errorRate), 4);
  const p50 = summarizeNumbers(summaries.map((s) => s.p50Ms), 2);
  const p95 = summarizeNumbers(summaries.map((s) => s.p95Ms), 2);
  const p99 = summarizeNumbers(summaries.map((s) => s.p99Ms), 2);
  const meanBytes = summarizeNumbers(summaries.map((s) => s.meanResponseBytes), 0);

  return {
    requests: pooled.requests,
    success: pooled.success,
    errors: pooled.errors,
    errorRate: pooled.errorRate,
    statuses: pooled.statuses,
    failureCategories: pooled.failureCategories,
    admissionShedTypes: pooled.admissionShedTypes,
    bytes: pooled.bytes,
    meanResponseBytes: pooled.meanResponseBytes,
    requestsPerSecond: pooled.requestsPerSecond,
    successPerSecond: pooled.successPerSecond,
    p50Ms: p50.median,
    p95Ms: p95.median,
    p99Ms: p99.median,
    pooledLatencyMs: {
      p50Ms: pooled.p50Ms,
      p95Ms: pooled.p95Ms,
      p99Ms: pooled.p99Ms,
    },
    repeatStats: {
      requestsPerSecond: rps,
      successPerSecond: okRps,
      errorRate: errRate,
      p50Ms: p50,
      p95Ms: p95,
      p99Ms: p99,
      meanResponseBytes: meanBytes,
    },
  };
}

export function aggregateRepeats(users, repeatRecords, routeNames, profileNames = BENCHMARK_PROFILES) {
  const totalElapsedSeconds = round2(
    repeatRecords.reduce((sum, entry) => sum + entry.elapsedSeconds, 0)
  );
  const allSamples = repeatRecords.flatMap((entry) => entry._samples);
  const overall = aggregateSummaryBucket(
    repeatRecords.map((entry) => entry.overall),
    allSamples,
    totalElapsedSeconds
  );
  const routes = Object.fromEntries(
    routeNames.map((routeName) => [
      routeName,
      aggregateSummaryBucket(
        repeatRecords.map((entry) => entry.routes[routeName]),
        allSamples.filter((sample) => sample.route === routeName),
        totalElapsedSeconds
      ),
    ])
  );
  const profiles = Object.fromEntries(
    profileNames.map((profileName) => [
      profileName,
      aggregateSummaryBucket(
        repeatRecords.map((entry) => entry.profiles?.[profileName] ?? summarize([], entry.elapsedSeconds)),
        allSamples.filter((sample) => sample.profile === profileName),
        totalElapsedSeconds
      ),
    ])
  );
  const drainSecondsList = repeatRecords.map((entry) => entry.drain.drainSeconds);
  const outboxDrainStates = repeatRecords.map((entry) => entry.drain.outboxDrained ?? null);
  const drain = {
    totalSeconds: round2(drainSecondsList.reduce((sum, item) => sum + item, 0)),
    maxSeconds: drainSecondsList.length ? round2(Math.max(...drainSecondsList)) : 0,
    perRepeatSeconds: drainSecondsList,
    allDrained: repeatRecords.every((entry) => entry.drain.drained),
    allOutboxDrained: outboxDrainStates.every((state) => state === null)
      ? null
      : outboxDrainStates.every((state) => state === true),
  };
  const repeats = repeatRecords.map(({ _samples, ...publicRecord }) => publicRecord);

  return {
    users,
    repeatCount: repeatRecords.length,
    totalElapsedSeconds,
    overall,
    routes,
    profiles,
    drain,
    repeats,
  };
}

export function computePgDelta(before, after) {
  if (!before || !after) return null;
  const xactCommit = Number(after.database.xact_commit) - Number(before.database.xact_commit);
  const xactRollback = Number(after.database.xact_rollback) - Number(before.database.xact_rollback);
  const blksRead = Number(after.database.blks_read) - Number(before.database.blks_read);
  const blksHit = Number(after.database.blks_hit) - Number(before.database.blks_hit);
  const tupReturned = Number(after.database.tup_returned) - Number(before.database.tup_returned);
  const tupFetched = Number(after.database.tup_fetched) - Number(before.database.tup_fetched);
  const totalBlocks = blksRead + blksHit;
  const cacheHitPct = totalBlocks > 0 ? round2((blksHit / totalBlocks) * 100) : null;

  const tables = {};
  const allTableNames = new Set([
    ...KEY_TABLES,
    ...Object.keys(before.tables),
    ...Object.keys(after.tables),
  ]);
  for (const name of [...allTableNames].sort()) {
    const b = before.tables[name] ?? { seq_scan: 0, seq_tup_read: 0, idx_scan: 0, idx_tup_fetch: 0 };
    const a = after.tables[name] ?? { seq_scan: 0, seq_tup_read: 0, idx_scan: 0, idx_tup_fetch: 0 };
    const delta = {
      seqScan: Number(a.seq_scan) - Number(b.seq_scan),
      seqTupRead: Number(a.seq_tup_read) - Number(b.seq_tup_read),
      idxScan: Number(a.idx_scan) - Number(b.idx_scan),
      idxTupFetch: Number(a.idx_tup_fetch) - Number(b.idx_tup_fetch),
    };
    if (KEY_TABLES.includes(name) || delta.seqScan > 0 || delta.idxScan > 0) {
      tables[name] = delta;
    }
  }

  return {
    database: {
      xactCommit,
      xactRollback,
      blksRead,
      blksHit,
      tupReturned,
      tupFetched,
      cacheHitPct,
    },
    tables,
  };
}

function openPgClient(databaseUrl) {
  if (!databaseUrl) return null;
  const require = createRequire(new URL('../packages/db/package.json', import.meta.url));
  const postgres = require('postgres');
  return postgres(databaseUrl, {
    max: 1,
    connect_timeout: 5,
    idle_timeout: 10,
  });
}

async function readActiveQueries(sql) {
  if (!sql) return null;
  const rows = await sql`
    SELECT count(*)::int AS active
    FROM pg_stat_activity
    WHERE datname = 'cyris_load_benchmark'
      AND state = 'active'
      AND pid <> pg_backend_pid()
  `;
  return Number(rows[0]?.active ?? 0);
}

async function readPgStats(sql) {
  if (!sql) return null;
  const [dbRow] = await sql`
    SELECT xact_commit, xact_rollback, blks_read, blks_hit, tup_returned, tup_fetched
    FROM pg_stat_database
    WHERE datname = 'cyris_load_benchmark'
  `;
  const tableRows = await sql`
    SELECT relname, seq_scan, seq_tup_read, idx_scan, idx_tup_fetch
    FROM pg_stat_user_tables
    ORDER BY relname
  `;
  const tables = {};
  for (const row of tableRows) {
    tables[row.relname] = {
      seq_scan: Number(row.seq_scan ?? 0),
      seq_tup_read: Number(row.seq_tup_read ?? 0),
      idx_scan: Number(row.idx_scan ?? 0),
      idx_tup_fetch: Number(row.idx_tup_fetch ?? 0),
    };
  }
  return {
    database: {
      xact_commit: Number(dbRow?.xact_commit ?? 0),
      xact_rollback: Number(dbRow?.xact_rollback ?? 0),
      blks_read: Number(dbRow?.blks_read ?? 0),
      blks_hit: Number(dbRow?.blks_hit ?? 0),
      tup_returned: Number(dbRow?.tup_returned ?? 0),
      tup_fetched: Number(dbRow?.tup_fetched ?? 0),
    },
    tables,
  };
}

async function readOutboxStats(sql) {
  if (!sql) return null;
  const rows = await sql`
    SELECT status, event_type, count(*)::int AS count
    FROM outbox_events
    GROUP BY status, event_type
  `;
  const byStatus = {};
  const byEventType = {};
  for (const row of rows) {
    const count = Number(row.count ?? 0);
    byStatus[row.status] = (byStatus[row.status] ?? 0) + count;
    byEventType[row.event_type] = (byEventType[row.event_type] ?? 0) + count;
  }
  return {
    byStatus,
    byEventType,
    pending: (byStatus.PENDING ?? 0) + (byStatus.PROCESSING ?? 0),
    failed: byStatus.FAILED ?? 0,
    processed: byStatus.PROCESSED ?? 0,
  };
}

export function computeOutboxDelta(before, after) {
  if (!before || !after) return null;
  const deltaMap = (left, right) =>
    Object.fromEntries(
      [...new Set([...Object.keys(left), ...Object.keys(right)])]
        .sort()
        .map((key) => [key, (right[key] ?? 0) - (left[key] ?? 0)])
    );
  return {
    statusDelta: deltaMap(before.byStatus, after.byStatus),
    eventTypeDelta: deltaMap(before.byEventType, after.byEventType),
    pendingBefore: before.pending,
    pendingAfter: after.pending,
    failedBefore: before.failed,
    failedAfter: after.failed,
    processedBefore: before.processed,
    processedAfter: after.processed,
  };
}

const CORE_READINESS_SERVICES = ['postgres', 'redis', 'typesense', 'storage'];

export function summarizeCoreReadiness(status, body) {
  const unhealthy = CORE_READINESS_SERVICES.filter((name) => body?.dependencies?.[name]?.status !== 'up');
  return {
    ready: status === 200 && body?.status === 'ok' && unhealthy.length === 0,
    unhealthy,
  };
}

async function readRuntimeDiagnostics(base) {
  try {
    const response = await fetch(base + '/health/ready', {
      signal: AbortSignal.timeout(5000),
      redirect: 'error',
    });
    const body = await response.json();
    const runtime = body?.runtime;
    return {
      status: response.status,
      readiness: summarizeCoreReadiness(response.status, body),
      runtime: runtime && typeof runtime === 'object' ? {
        http: runtime.http ?? null,
        db: runtime.db ?? null,
        redis: runtime.redis ?? null,
      } : null,
    };
  } catch {
    return null;
  }
}

export function computeRuntimeCounterDelta(before, after) {
  if (!before || !after) return null;
  const paths = [
    ['http', 'shedOverloadTotal'],
    ['http', 'shedQueueFullTotal'],
    ['http', 'shedQueueTimeoutTotal'],
    ['db', 'timedOutQueriesTotal'],
    ['redis', 'sessionUnavailableTotal'],
  ];
  const delta = {};
  for (const [group, key] of paths) {
    const left = before[group]?.[key];
    const right = after[group]?.[key];
    if (Number.isFinite(left) && Number.isFinite(right)) {
      delta[`${group}.${key}`] = right - left;
    }
  }
  return delta;
}

async function sampleApiProcess(pid) {
  if (!pid) return null;
  try {
    const { stdout } = await execFileAsync('ps', ['-o', '%cpu=,rss=', '-p', String(pid)], {
      timeout: 3000,
    });
    const line = stdout.trim();
    if (!line) return null;
    const [cpuStr, rssStr] = line.split(/\s+/);
    const cpuPct = Number.parseFloat(cpuStr);
    const rssKb = Number.parseFloat(rssStr);
    if (!Number.isFinite(cpuPct) || !Number.isFinite(rssKb)) return null;
    return {
      cpuPct: round2(cpuPct),
      rssMiB: round2(rssKb / 1024),
    };
  } catch {
    return null;
  }
}

async function sampleContainers(names) {
  if (!names.length) return null;
  try {
    const { stdout } = await execFileAsync(
      'docker',
      ['stats', '--no-stream', '--format', '{{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}', ...names],
      { timeout: 10000 }
    );
    const result = {};
    for (const line of stdout.trim().split('\n')) {
      if (!line.trim()) continue;
      const [name, cpuPerc, memUsage] = line.split('\t');
      if (name) {
        result[name] = {
          cpuPct: Number.parseFloat(String(cpuPerc ?? '').replace('%', '')) || 0,
          memUsage: String(memUsage ?? '').trim(),
        };
      }
    }
    return result;
  } catch {
    return null;
  }
}

async function checkHealth(base) {
  try {
    const response = await fetch(base + '/health', {
      signal: AbortSignal.timeout(5000),
      redirect: 'error',
    });
    await response.arrayBuffer();
    return response.status === 200;
  } catch {
    return false;
  }
}

async function drainBetweenPhases({
  base,
  sql,
  timeoutSeconds,
  waitForOutbox = false,
  minSettleMs = 2000,
}) {
  const start = performance.now();
  const deadline = start + timeoutSeconds * 1000;
  await delay(minSettleMs);

  let consecutiveIdle = 0;
  let lastActive = null;
  let lastOutboxPending = null;
  let lastHealthOk = false;

  while (performance.now() <= deadline) {
    lastHealthOk = await checkHealth(base);
    if (sql) {
      try {
        lastActive = await readActiveQueries(sql);
      } catch {
        lastActive = -1;
      }
      if (waitForOutbox) {
        try {
          lastOutboxPending = (await readOutboxStats(sql))?.pending ?? -1;
        } catch {
          lastOutboxPending = -1;
        }
      }
      const outboxIdle = !waitForOutbox || lastOutboxPending === 0;
      if (lastHealthOk && lastActive === 0 && outboxIdle) {
        consecutiveIdle += 1;
        if (consecutiveIdle >= 2) {
          return {
            drainSeconds: round2((performance.now() - start) / 1000),
            drained: true,
            remainingActiveQueries: 0,
            remainingOutbox: lastOutboxPending,
            outboxDrained: waitForOutbox ? true : null,
            healthOk: true,
          };
        }
      } else {
        consecutiveIdle = 0;
      }
    } else if (lastHealthOk) {
      return {
        drainSeconds: round2((performance.now() - start) / 1000),
        drained: true,
        remainingActiveQueries: null,
        remainingOutbox: null,
        outboxDrained: null,
        healthOk: true,
      };
    }
    await delay(1000);
  }

  return {
    drainSeconds: round2((performance.now() - start) / 1000),
    drained: false,
    remainingActiveQueries: lastActive,
    remainingOutbox: lastOutboxPending,
    outboxDrained: waitForOutbox ? lastOutboxPending === 0 : null,
    healthOk: lastHealthOk,
  };
}

function summarizeProcessSamples(samples) {
  const valid = samples.filter(Boolean);
  if (!valid.length) return null;
  const cpusVals = valid.map((s) => s.cpuPct);
  const rssVals = valid.map((s) => s.rssMiB);
  return {
    samples: valid.length,
    cpuPctPeak: round2(Math.max(...cpusVals)),
    cpuPctMean: round2(cpusVals.reduce((sum, v) => sum + v, 0) / cpusVals.length),
    rssMiBPeak: round2(Math.max(...rssVals)),
    rssMiBEnd: valid[valid.length - 1].rssMiB,
  };
}

function summarizeRuntimeSamples(samples) {
  const valid = samples.filter((sample) => sample?.runtime);
  if (!valid.length) return null;
  const max = (values) => {
    const finite = values.filter(Number.isFinite);
    return finite.length ? Math.max(...finite) : null;
  };
  return {
    samples: valid.length,
    httpInFlightPeak: max(valid.map((sample) => sample.runtime.http?.inFlightTotal)),
    httpQueuedPeak: max(valid.map((sample) => sample.runtime.http?.queued)),
    dbInFlightQueriesPeak: max(valid.map((sample) => sample.runtime.db?.inFlightQueries)),
    dbPeakInFlightQueries: max(valid.map((sample) => sample.runtime.db?.peakInFlightQueries)),
  };
}

function summarizeContainerSamples(samples, names) {
  const valid = samples.filter(Boolean);
  if (!valid.length) return null;
  return Object.fromEntries(
    names.map((name) => {
      const entries = valid.map((sample) => sample[name]).filter(Boolean);
      return [
        name,
        {
          samples: entries.length,
          cpuPctPeak: entries.length ? round2(Math.max(...entries.map((entry) => entry.cpuPct))) : null,
          cpuPctMean: entries.length
            ? round2(entries.reduce((sum, entry) => sum + entry.cpuPct, 0) / entries.length)
            : null,
          memUsageEnd: entries.at(-1)?.memUsage ?? null,
        },
      ];
    })
  );
}

export async function runBenchmark(env = process.env) {
  const config = parseConfig(env);
  if ((await stat(config.fixturePath)).mode & 0o077) {
    throw Error('Fixture permissions must exclude group/other access');
  }
  const fixture = validateBenchmarkFixture(JSON.parse(await readFile(config.fixturePath, 'utf8')));

  try {
    await access(config.outputPath);
    throw Error('Result output file already exists');
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }

  if (config.requireReady) {
    const readiness = await readRuntimeDiagnostics(config.base);
    if (readiness?.readiness.ready !== true) {
      throw Error('Core services were not ready for preflight; benchmark traffic was not started');
    }
  }

  const event = '/events/' + fixture.eventId;
  const routeNames = [
    'my-work',
    'registry-persons',
    'event-detail',
    'task-update',
    'outbox-trigger',
    'my-work-poll',
  ];

  async function request(workload, actor) {
    const start = performance.now();
    try {
      const response = await fetch(config.base + workload.path, {
        method: workload.method,
        headers: {
          Authorization: 'Bearer ' + actor.token,
          ...(workload.body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(workload.body ? { body: workload.body } : {}),
        signal: AbortSignal.timeout(config.requestTimeoutMs),
        redirect: 'error',
      });
      const body = await response.arrayBuffer();
      const failureCategory = classifyBenchmarkFailure(response.status, body);
      const ms = performance.now() - start;
      return {
        ms,
        status: response.status,
        bytes: body.byteLength,
        failureCategory,
        admissionSubtype: classifyAdmissionShedSubtype(failureCategory, ms, config.maxQueueWaitMs),
        body,
      };
    } catch (error) {
      const failureCategory = classifyBenchmarkFailure(0, null, error?.name);
      return {
        ms: performance.now() - start,
        status: 0,
        bytes: 0,
        failureCategory,
        admissionSubtype: null,
        body: null,
      };
    }
  }

  const readers = selectBenchmarkActors(fixture.actors, 'read', 1);
  const preflight = await request({ path: event, method: 'GET', body: null }, readers[0]);
  if (preflight.status !== 200) throw Error('Synthetic event preflight failed');
  const decoded = JSON.parse(Buffer.from(preflight.body).toString());
  if ((decoded.data ?? decoded).name !== fixture.eventName) {
    throw Error('Target is not the expected synthetic exercise');
  }

  const denied = await request(
    { path: '/events/' + fixture.foreignEventId + '/tasks/my-work', method: 'GET', body: null },
    readers[0]
  );
  if (![403, 404].includes(denied.status)) throw Error('Cross-exercise denial preflight failed');

  let registryPersonsPreflight = null;
  for (const workload of [
    planBenchmarkRequest({ profile: 'read', actor: readers[0], eventPath: event, iteration: 0 }),
    planBenchmarkRequest({ profile: 'read', actor: readers[0], eventPath: event, iteration: 1 }),
    planBenchmarkRequest({ profile: 'read', actor: readers[0], eventPath: event, iteration: 2 }),
  ]) {
    const r = await request(workload, readers[0]);
    if (r.status !== 200) throw Error('Read route preflight failed: ' + workload.route);
    if (workload.route === 'registry-persons') {
      let parsed;
      try {
        parsed = JSON.parse(Buffer.from(r.body).toString());
      } catch {
        throw Error('Read route preflight failed: registry-persons returned non-JSON');
      }
      const inspection = inspectRegistryPersonsPayload(parsed);
      if (!inspection || inspection.itemCount <= 0) {
        throw Error('Read route preflight failed: registry-persons returned unexpected payload shape');
      }
      registryPersonsPreflight = { ...inspection, bytes: r.bytes };
    }
  }
  const writers = selectBenchmarkActors(fixture.actors, 'write', 1);
  const updatePreflight = planBenchmarkRequest({
    profile: 'write',
    actor: writers[0],
    eventPath: event,
    iteration: 0,
  });
  if ((await request(updatePreflight, writers[0])).status !== 200) {
    throw Error('Synthetic task update preflight failed');
  }
  const workers = selectBenchmarkActors(fixture.actors, 'worker', 1);
  const workerPreflight = planBenchmarkRequest({
    profile: 'worker',
    actor: workers[0],
    eventPath: event,
    iteration: 0,
  });
  if ((await request(workerPreflight, workers[0])).status !== 200) {
    throw Error('Synthetic worker/outbox preflight failed');
  }
  if (![403, 404].includes((await request(updatePreflight, readers[0])).status)) {
    throw Error('Read-only actor write denial preflight failed');
  }
  const pollers = selectBenchmarkActors(fixture.actors, 'polling', 1);
  if (
    (await request(
      planBenchmarkRequest({
        profile: 'polling',
        actor: pollers[0],
        eventPath: event,
        iteration: 0,
      }),
      pollers[0]
    )).status !== 200
  ) {
    throw Error('Synthetic polling preflight failed');
  }

  const sql = openPgClient(config.databaseUrl);
  try {
    async function phase(users, seconds, writeBudget) {
      const start = performance.now();
      const deadline = start + seconds * 1000;
      const samples = [];
      const actors = selectBenchmarkActors(fixture.actors, config.profile, users);
      const actorCounts = Object.fromEntries(BENCHMARK_PROFILES.map((profile) => [
        profile, actors.filter((actor) => actor.profile === profile).length,
      ]));
      await Promise.all(
        actors.map(async (actor, index) => {
          let iteration = index;
          await delay(
            actor.profile === 'polling' || config.profile === 'polling'
              ? (index % 10) * 150
              : (index % 20) * 20
          );
          while (performance.now() < deadline) {
            const workload = planBenchmarkRequest({
              profile: config.profile,
              actor,
              eventPath: event,
              iteration,
            });
            iteration += 1;
            if (writeBudget && ['write', 'worker'].includes(workload.profile)) {
              if (writeBudget.writes >= config.maxWritesPerPhase) {
                writeBudget.capReached = true;
                await delay(Math.max(0, deadline - performance.now()));
                break;
              }
              writeBudget.writes += 1;
            }
            const { body, ...measurement } = await request(workload, actor);
            samples.push({ ...measurement, route: workload.route, profile: workload.profile });
            const intervalMs =
              workload.profile === 'polling'
                ? config.pollIntervalMs
                : workload.profile === 'write' || workload.profile === 'worker'
                  ? config.writeIntervalMs
                  : config.thinkMs;
            if (intervalMs > 0) await delay(intervalMs);
          }
        })
      );
      const elapsed = (performance.now() - start) / 1000;
      const profiles = Object.fromEntries(
        BENCHMARK_PROFILES.map((profile) => [
          profile,
          summarize(samples.filter((sample) => sample.profile === profile), elapsed),
        ])
      );
      return {
        elapsedSeconds: round2(elapsed),
        actorCounts,
        samples,
        overall: summarize(samples, elapsed),
        profiles,
        routes: Object.fromEntries(
          routeNames.map((name) => [
            name,
            summarize(samples.filter((sample) => sample.route === name), elapsed),
          ])
        ),
      };
    }

    const loadAvgBefore = loadavg().map(round2);
    const procStart = await sampleApiProcess(config.apiPid);
    const workerProcStart = await sampleApiProcess(config.workerPid);
    const containersStart = await sampleContainers(config.containers);
    const runPgBefore = await readPgStats(sql);
    const runOutboxBefore = await readOutboxStats(sql);
    const runRuntimeBefore = await readRuntimeDiagnostics(config.base);
    if (config.requireReady && runRuntimeBefore?.readiness.ready !== true) {
      throw Error('Core services were not ready before measurement; benchmark stages were not started');
    }

    const results = [];
    const allApiProcessSamples = procStart ? [procStart] : [];
    const allWorkerProcessSamples = workerProcStart ? [workerProcStart] : [];

    for (const users of config.stages) {
      const repeatRecords = [];
      for (let repeat = 1; repeat <= config.repeats; repeat++) {
        const repeatPgBefore = await readPgStats(sql);
        const repeatOutboxBefore = await readOutboxStats(sql);
        const repeatLoadBefore = loadavg().map(round2);
        const procBefore = await sampleApiProcess(config.apiPid);
        const workerProcBefore = await sampleApiProcess(config.workerPid);

        const warmupWriteBudget = { writes: 0, capReached: false };
        if (config.warmupSeconds > 0) {
          await phase(users, config.warmupSeconds, warmupWriteBudget);
        }

        const repeatRuntimeBefore = await readRuntimeDiagnostics(config.base);
        if (config.requireReady && repeatRuntimeBefore?.readiness.ready !== true) {
          throw Error('Core services were not ready for the next measurement');
        }
        const measuredOutboxBefore = await readOutboxStats(sql);
        const measuredWriteBudget = { writes: 0, capReached: false };
        const liveProcSamples = [];
        const liveWorkerProcSamples = [];
        const liveRuntimeSamples = [];
        const liveActiveQuerySamples = [];
        const liveContainerSamples = [];
        let samplerTimer = null;
        if (config.apiPid || config.workerPid || config.containers.length || sql) {
          const tick = async () => {
            const [apiSample, workerSample, runtimeSample, activeQueries, containerSample] = await Promise.all([
              sampleApiProcess(config.apiPid),
              sampleApiProcess(config.workerPid),
              readRuntimeDiagnostics(config.base),
              sql ? readActiveQueries(sql).catch(() => null) : Promise.resolve(null),
              sampleContainers(config.containers),
            ]);
            if (apiSample) {
              liveProcSamples.push(apiSample);
              allApiProcessSamples.push(apiSample);
            }
            if (workerSample) {
              liveWorkerProcSamples.push(workerSample);
              allWorkerProcessSamples.push(workerSample);
            }
            if (runtimeSample) liveRuntimeSamples.push(runtimeSample);
            if (activeQueries !== null) liveActiveQuerySamples.push(activeQueries);
            if (containerSample) liveContainerSamples.push(containerSample);
          };
          await tick();
          samplerTimer = setInterval(() => {
            void tick();
          }, 5000);
        }

        let measured;
        try {
          measured = await phase(users, config.stageSeconds, measuredWriteBudget);
        } finally {
          if (samplerTimer) clearInterval(samplerTimer);
        }

        const procEnd = await sampleApiProcess(config.apiPid);
        const workerProcEnd = await sampleApiProcess(config.workerPid);
        if (procEnd) {
          liveProcSamples.push(procEnd);
          allApiProcessSamples.push(procEnd);
        }
        if (workerProcEnd) {
          liveWorkerProcSamples.push(workerProcEnd);
          allWorkerProcessSamples.push(workerProcEnd);
        }
        const repeatRuntimeAfter = await readRuntimeDiagnostics(config.base);
        const measuredOutboxAfter = await readOutboxStats(sql);
        const containersAfterPhase = await sampleContainers(config.containers);
        const repeatLoadAfter = loadavg().map(round2);

        const drain = await drainBetweenPhases({
          base: config.base,
          sql,
          timeoutSeconds: config.drainTimeoutSeconds,
          waitForOutbox: config.requireOutboxDrain,
        });
        const repeatPgAfter = await readPgStats(sql);
        const repeatOutboxAfter = await readOutboxStats(sql);
        const pgDelta = computePgDelta(repeatPgBefore, repeatPgAfter);
        const outboxDelta = computeOutboxDelta(repeatOutboxBefore, repeatOutboxAfter);

        repeatRecords.push({
          repeat,
          elapsedSeconds: measured.elapsedSeconds,
          actorCounts: measured.actorCounts,
          writeBudget: {
            warmup: warmupWriteBudget,
            measurement: measuredWriteBudget,
            maxWritesPerPhase: config.maxWritesPerPhase,
          },
          overall: measured.overall,
          profiles: measured.profiles,
          routes: measured.routes,
          drain,
          loadAvg: { before: repeatLoadBefore, after: repeatLoadAfter },
          process: {
            before: procBefore,
            during: summarizeProcessSamples(liveProcSamples),
            end: procEnd,
          },
          workerProcess: {
            before: workerProcBefore,
            during: summarizeProcessSamples(liveWorkerProcSamples),
            end: workerProcEnd,
            configured: Boolean(config.workerPid),
          },
          containers: containersAfterPhase,
          pgDelta,
          outboxDelta,
          runtimeDiagnostics: {
            before: repeatRuntimeBefore,
            during: summarizeRuntimeSamples(liveRuntimeSamples),
            after: repeatRuntimeAfter,
            counterDelta: computeRuntimeCounterDelta(repeatRuntimeBefore?.runtime, repeatRuntimeAfter?.runtime),
          },
          saturation: {
            postgresActiveQueriesPeak: liveActiveQuerySamples.length
              ? Math.max(...liveActiveQuerySamples)
              : null,
            containers: summarizeContainerSamples(liveContainerSamples, config.containers),
            samplingIntervalMs: 5000,
          },
          measuredOutboxDelta: computeOutboxDelta(measuredOutboxBefore, measuredOutboxAfter),
          _samples: measured.samples,
        });

        console.log(
          JSON.stringify({
            users,
            repeat,
            repeats: config.repeats,
            ...measured.overall,
            profiles: measured.profiles,
            actorCounts: measured.actorCounts,
            outboxDelta: computeOutboxDelta(measuredOutboxBefore, measuredOutboxAfter),
            writeBudget: measuredWriteBudget,
            drainSeconds: drain.drainSeconds,
            drained: drain.drained,
          })
        );
      }

      results.push(
        aggregateRepeats(
          users,
          repeatRecords,
          routeNames
        )
      );
    }

    const runPgAfter = await readPgStats(sql);
    const runOutboxAfter = await readOutboxStats(sql);
    const runRuntimeAfter = await readRuntimeDiagnostics(config.base);
    const procEnd = await sampleApiProcess(config.apiPid);
    const workerProcEnd = await sampleApiProcess(config.workerPid);
    if (procEnd) allApiProcessSamples.push(procEnd);
    if (workerProcEnd) allWorkerProcessSamples.push(workerProcEnd);
    const containersEnd = await sampleContainers(config.containers);
    const loadAvgAfter = loadavg().map(round2);

    const report = {
      schema: 'cyris-load-result-v3',
      createdAt: new Date().toISOString(),
      runKind: config.runKind,
      profile: config.profile,
      gitRevision: config.gitRevision,
      dataset: fixture.counts,
      preflight: {
        registryPersons: registryPersonsPreflight,
      },
      config: {
        stages: config.stages,
        repeats: config.repeats,
        warmupSeconds: config.warmupSeconds,
        stageSeconds: config.stageSeconds,
        thinkMs: config.thinkMs,
        pollIntervalMs: config.pollIntervalMs,
        writeIntervalMs: config.writeIntervalMs,
        maxWritesPerPhase: config.maxWritesPerPhase,
        maxQueueWaitMs: config.maxQueueWaitMs,
        requestTimeoutMs: config.requestTimeoutMs,
        drainTimeoutSeconds: config.drainTimeoutSeconds,
        pgTelemetryEnabled: Boolean(sql),
        requireReady: config.requireReady,
        requireOutboxDrain: config.requireOutboxDrain,
      },
      hardware: {
        platform: platform(),
        arch: arch(),
        cpus: cpus().length,
        cpuModel: cpus()[0]?.model,
        totalRamBytes: totalmem(),
      },
      loadAvg: {
        before: loadAvgBefore,
        after: loadAvgAfter,
      },
      resources: {
        apiProcess: {
          start: procStart,
          overall: summarizeProcessSamples(allApiProcessSamples),
          end: procEnd,
        },
        workerProcess: {
          start: workerProcStart,
          overall: summarizeProcessSamples(allWorkerProcessSamples),
          end: workerProcEnd,
          configured: Boolean(config.workerPid),
        },
        containers: {
          start: containersStart,
          end: containersEnd,
        },
      },
      pgDelta: computePgDelta(runPgBefore, runPgAfter),
      outboxDelta: computeOutboxDelta(runOutboxBefore, runOutboxAfter),
      runtimeDiagnostics: {
        before: runRuntimeBefore,
        after: runRuntimeAfter,
        counterDelta: computeRuntimeCounterDelta(runRuntimeBefore?.runtime, runRuntimeAfter?.runtime),
      },
      model: `synthetic ${config.profile} workload; successful-response latency only; queue_full/queue_timeout are latency-based admission shed estimates; ${config.warmupSeconds}s warmup, ${config.stageSeconds}s measurement x ${config.repeats} repeat(s) per stage with inter-repeat PostgreSQL drain`,
      results,
    };

    await writeFile(config.outputPath, JSON.stringify(report, null, 2) + '\n', {
      mode: 0o600,
      flag: 'wx',
    });

    if (config.requireReady && runRuntimeAfter?.readiness.ready !== true) {
      console.error('Core readiness could not be confirmed after measurement; results are diagnostic only');
      process.exitCode = 1;
    }
    if (
      results.some(
        (result) =>
          result.overall.errors > 0 ||
          result.overall.requests === 0 ||
          !result.drain.allDrained ||
          result.drain.allOutboxDrained === false
      )
    ) {
      process.exitCode = 1;
    }
    return report;
  } finally {
    if (sql) {
      await sql.end({ timeout: 5 });
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await runBenchmark(process.env);
}
