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
  const containers = parseContainersEnv(env.CYRIS_LOAD_CONTAINERS);
  const gitRevision = env.CYRIS_LOAD_REVISION ?? 'unspecified';

  return {
    base: DEFAULT_BASE,
    fixturePath,
    outputPath,
    runKind,
    gitRevision,
    repeats,
    stageSeconds,
    warmupSeconds,
    stages,
    drainTimeoutSeconds,
    thinkMs,
    requestTimeoutMs,
    databaseUrl,
    apiPid,
    containers,
  };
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
export function classifyBenchmarkFailure(status, body) {
  if (status === 200) return null;
  if (status === 0) return 'transport';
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

export function summarize(samples, seconds) {
  const successful = samples.filter((x) => x.status === 200);
  const latencies = successful.map((x) => x.ms).sort((a, b) => a - b);
  const statuses = {};
  const failureCategories = {};
  const knownCategories = new Set(['admission_503','database_timeout_503','auth_unavailable_503','unclassified_503','transport','http_other']);
  for (const x of samples) {
    statuses[x.status] = (statuses[x.status] ?? 0) + 1;
    if (x.status !== 200) {
      // Only fixed enum-like categories can reach reports.
      const category = knownCategories.has(x.failureCategory) ? x.failureCategory : classifyBenchmarkFailure(x.status, null);
      failureCategories[category] = (failureCategories[category] ?? 0) + 1;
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

export function aggregateRepeats(users, repeatRecords, routeNames) {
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
  const drainSecondsList = repeatRecords.map((entry) => entry.drain.drainSeconds);
  const drain = {
    totalSeconds: round2(drainSecondsList.reduce((sum, item) => sum + item, 0)),
    maxSeconds: drainSecondsList.length ? round2(Math.max(...drainSecondsList)) : 0,
    perRepeatSeconds: drainSecondsList,
    allDrained: repeatRecords.every((entry) => entry.drain.drained),
  };
  const repeats = repeatRecords.map(({ _samples, ...publicRecord }) => publicRecord);

  return {
    users,
    repeatCount: repeatRecords.length,
    totalElapsedSeconds,
    overall,
    routes,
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

async function drainBetweenPhases({ base, sql, timeoutSeconds, minSettleMs = 2000 }) {
  const start = performance.now();
  const deadline = start + timeoutSeconds * 1000;
  await delay(minSettleMs);

  let consecutiveIdle = 0;
  let lastActive = null;
  let lastHealthOk = false;

  while (performance.now() <= deadline) {
    lastHealthOk = await checkHealth(base);
    if (sql) {
      try {
        lastActive = await readActiveQueries(sql);
      } catch {
        lastActive = -1;
      }
      if (lastHealthOk && lastActive === 0) {
        consecutiveIdle += 1;
        if (consecutiveIdle >= 2) {
          return {
            drainSeconds: round2((performance.now() - start) / 1000),
            drained: true,
            remainingActiveQueries: 0,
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
        healthOk: true,
      };
    }
    await delay(1000);
  }

  return {
    drainSeconds: round2((performance.now() - start) / 1000),
    drained: false,
    remainingActiveQueries: lastActive,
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

export async function runBenchmark(env = process.env) {
  const config = parseConfig(env);
  if ((await stat(config.fixturePath)).mode & 0o077) {
    throw Error('Fixture permissions must exclude group/other access');
  }
  const fixture = JSON.parse(await readFile(config.fixturePath, 'utf8'));
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (
    fixture.kind !== 'cyris-isolated-load-v1' ||
    !uuid.test(fixture.eventId) ||
    !uuid.test(fixture.foreignEventId) ||
    fixture.eventName !== 'CYRIS isolated load benchmark' ||
    !Array.isArray(fixture.actors) ||
    fixture.actors.length !== 200 ||
    fixture.actors.some((x) => !uuid.test(x.id) || !/^[0-9a-f]{64}$/.test(x.token)) ||
    new Set(fixture.actors.map((x) => x.id)).size !== 200 ||
    new Set(fixture.actors.map((x) => x.token)).size !== 200 ||
    !(Date.parse(fixture.expiresAt) > Date.now() + 600000)
  ) {
    throw Error('Invalid or expiring synthetic fixture');
  }

  try {
    await access(config.outputPath);
    throw Error('Result output file already exists');
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }

  const event = '/events/' + fixture.eventId;
  const routes = [
    { name: 'my-work', path: event + '/tasks/my-work?kind=TASK&view=personal' },
    { name: 'registry-persons', path: event + '/registry/persons' },
    { name: 'event-detail', path: event },
  ];

  async function request(path, actor) {
    const start = performance.now();
    try {
      const response = await fetch(config.base + path, {
        headers: { Authorization: 'Bearer ' + actor.token },
        signal: AbortSignal.timeout(config.requestTimeoutMs),
        redirect: 'error',
      });
      const body = await response.arrayBuffer();
      const failureCategory = classifyBenchmarkFailure(response.status, body);
      return { ms: performance.now() - start, status: response.status, bytes: body.byteLength, failureCategory, body };
    } catch {
      return { ms: performance.now() - start, status: 0, bytes: 0, failureCategory: 'transport', body: null };
    }
  }

  const preflight = await request(event, fixture.actors[0]);
  if (preflight.status !== 200) throw Error('Synthetic event preflight failed');
  const decoded = JSON.parse(Buffer.from(preflight.body).toString());
  if ((decoded.data ?? decoded).name !== fixture.eventName) {
    throw Error('Target is not the expected synthetic exercise');
  }

  const denied = await request('/events/' + fixture.foreignEventId + '/tasks/my-work', fixture.actors[0]);
  if (![403, 404].includes(denied.status)) throw Error('Cross-exercise denial preflight failed');

  let registryPersonsPreflight = null;
  for (const route of routes) {
    const r = await request(route.path, fixture.actors[0]);
    if (r.status !== 200) throw Error('Read route preflight failed: ' + route.name);
    if (route.name === 'registry-persons') {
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

  const sql = openPgClient(config.databaseUrl);
  try {
    async function phase(users, seconds) {
      const start = performance.now();
      const deadline = start + seconds * 1000;
      const samples = [];
      await Promise.all(
        fixture.actors.slice(0, users).map(async (actor, index) => {
          let iteration = index;
          await delay((index % 20) * 20);
          while (performance.now() < deadline) {
            const route = routes[iteration++ % routes.length];
            const { body, ...measurement } = await request(route.path, actor);
            samples.push({ ...measurement, route: route.name });
            if (config.thinkMs > 0) await delay(config.thinkMs);
          }
        })
      );
      const elapsed = (performance.now() - start) / 1000;
      return {
        elapsedSeconds: round2(elapsed),
        samples,
        overall: summarize(samples, elapsed),
        routes: Object.fromEntries(
          routes.map((r) => [r.name, summarize(samples.filter((s) => s.route === r.name), elapsed)])
        ),
      };
    }

    const loadAvgBefore = loadavg().map(round2);
    const procStart = await sampleApiProcess(config.apiPid);
    const containersStart = await sampleContainers(config.containers);
    const runPgBefore = await readPgStats(sql);

    const results = [];
    const allApiProcessSamples = procStart ? [procStart] : [];

    for (const users of config.stages) {
      const repeatRecords = [];
      for (let repeat = 1; repeat <= config.repeats; repeat++) {
        const repeatPgBefore = await readPgStats(sql);
        const repeatLoadBefore = loadavg().map(round2);
        const procBefore = await sampleApiProcess(config.apiPid);

        if (config.warmupSeconds > 0) {
          await phase(users, config.warmupSeconds);
        }

        const liveProcSamples = [];
        let samplerTimer = null;
        if (config.apiPid) {
          const tick = async () => {
            const sample = await sampleApiProcess(config.apiPid);
            if (sample) {
              liveProcSamples.push(sample);
              allApiProcessSamples.push(sample);
            }
          };
          await tick();
          samplerTimer = setInterval(() => {
            void tick();
          }, 5000);
        }

        let measured;
        try {
          measured = await phase(users, config.stageSeconds);
        } finally {
          if (samplerTimer) clearInterval(samplerTimer);
        }

        const procEnd = await sampleApiProcess(config.apiPid);
        if (procEnd) {
          liveProcSamples.push(procEnd);
          allApiProcessSamples.push(procEnd);
        }
        const containersAfterPhase = await sampleContainers(config.containers);
        const repeatLoadAfter = loadavg().map(round2);

        const drain = await drainBetweenPhases({
          base: config.base,
          sql,
          timeoutSeconds: config.drainTimeoutSeconds,
        });
        const repeatPgAfter = await readPgStats(sql);
        const pgDelta = computePgDelta(repeatPgBefore, repeatPgAfter);

        repeatRecords.push({
          repeat,
          elapsedSeconds: measured.elapsedSeconds,
          overall: measured.overall,
          routes: measured.routes,
          drain,
          loadAvg: { before: repeatLoadBefore, after: repeatLoadAfter },
          process: {
            before: procBefore,
            during: summarizeProcessSamples(liveProcSamples),
            end: procEnd,
          },
          containers: containersAfterPhase,
          pgDelta,
          _samples: measured.samples,
        });

        console.log(
          JSON.stringify({
            users,
            repeat,
            repeats: config.repeats,
            ...measured.overall,
            drainSeconds: drain.drainSeconds,
            drained: drain.drained,
          })
        );
      }

      results.push(
        aggregateRepeats(
          users,
          repeatRecords,
          routes.map((r) => r.name)
        )
      );
    }

    const runPgAfter = await readPgStats(sql);
    const procEnd = await sampleApiProcess(config.apiPid);
    if (procEnd) allApiProcessSamples.push(procEnd);
    const containersEnd = await sampleContainers(config.containers);
    const loadAvgAfter = loadavg().map(round2);

    const report = {
      schema: 'cyris-load-result-v2',
      createdAt: new Date().toISOString(),
      runKind: config.runKind,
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
        requestTimeoutMs: config.requestTimeoutMs,
        drainTimeoutSeconds: config.drainTimeoutSeconds,
        pgTelemetryEnabled: Boolean(sql),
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
        containers: {
          start: containersStart,
          end: containersEnd,
        },
      },
      pgDelta: computePgDelta(runPgBefore, runPgAfter),
      model: `closed-loop GET requests, ${config.thinkMs}ms think time, ${config.warmupSeconds}s warmup, ${config.stageSeconds}s measurement x ${config.repeats} repeat(s) per stage with inter-repeat drain; successful-response latency only`,
      results,
    };

    await writeFile(config.outputPath, JSON.stringify(report, null, 2) + '\n', {
      mode: 0o600,
      flag: 'wx',
    });

    if (results.some((r) => r.overall.errors > 0 || r.overall.requests === 0)) {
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
