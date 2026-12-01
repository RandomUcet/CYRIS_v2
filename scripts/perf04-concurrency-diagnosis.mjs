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
const DEFAULT_STAGES = [50, 100, 200];
const ADMISSION_TIMEOUT_RATIO = 0.85;

export const FAILURE_CATEGORIES = Object.freeze([
  'admission_503',
  'database_timeout_503',
  'auth_unavailable_503',
  'unclassified_503',
  'http_other',
  'transport',
]);

const KNOWN_FAILURE_CATEGORIES = new Set(FAILURE_CATEGORIES);

const KEY_TABLES = [
  'operational_tasks',
  'role_assignments',
  'roles',
  'role_permissions',
  'event_memberships',
  'membership_unit_assignments',
  'resources',
  'resource_access_control',
  'resource_assignments',
  'persons',
  'users',
  'events',
  'exercise_disruptions',
  'preview_team_accounts',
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
  if (raw === undefined || raw === '') return [...DEFAULT_STAGES];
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

export function validateIsolatedRedisUrl(raw) {
  if (raw === undefined || raw === '') return null;
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw Error('Refusing non-dedicated benchmark Redis URL');
  }
  if (
    parsed.protocol !== 'redis:' ||
    parsed.hostname !== '127.0.0.1' ||
    parsed.port !== '6389' ||
    parsed.pathname !== '/14'
  ) {
    throw Error('Refusing non-dedicated benchmark Redis URL');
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
  if (!['cold', 'warm', 'sensitivity', 'unspecified'].includes(runKind)) {
    throw Error('CYRIS_LOAD_RUN_KIND must be cold, warm, sensitivity, or unspecified when set');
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
  const sampleIntervalMs = parseIntEnv(
    env.CYRIS_LOAD_SAMPLE_INTERVAL_MS,
    'CYRIS_LOAD_SAMPLE_INTERVAL_MS',
    1000,
    250,
    5000
  );
  const databaseUrl = validateIsolatedDatabaseUrl(env.DATABASE_URL);
  const redisUrl = validateIsolatedRedisUrl(env.REDIS_URL);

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
  const label = env.CYRIS_LOAD_LABEL ?? 'default';
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,63}$/.test(label)) {
    throw Error('Invalid CYRIS_LOAD_LABEL');
  }

  return {
    base: DEFAULT_BASE,
    fixturePath,
    outputPath,
    runKind,
    label,
    gitRevision,
    repeats,
    stageSeconds,
    warmupSeconds,
    stages,
    drainTimeoutSeconds,
    thinkMs,
    requestTimeoutMs,
    sampleIntervalMs,
    databaseUrl,
    redisUrl,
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
  const valid = values
    .filter((value) => typeof value === 'number' && Number.isFinite(value))
    .sort((a, b) => a - b);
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

/**
 * Exact parity with PR #114 (`scripts/load-benchmark.mjs`) failure classifier.
 * Classifies known 503 JSON bodies into fixed enum strings without retaining
 * raw response content, headers, or actor identities.
 */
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
    if (message === 'Authentication service temporarily unavailable. Please retry shortly.') {
      return 'auth_unavailable_503';
    }
  } catch {
    // Non-JSON or unexpected gateway 503 remains unclassified_503.
  }
  return 'unclassified_503';
}

/**
 * Distinguishes admission queue_full (immediate synchronous shed in tryAcquireImmediate,
 * typically <25ms) from admission queue_timeout (waited maxQueueWaitMs in FIFO queue)
 * when the runtime emits the shared 'Server overloaded; retry shortly' body.
 */
export function classifyAdmissionShedSubtype(failureCategory, ms, maxQueueWaitMs = 1500) {
  if (failureCategory !== 'admission_503') return null;
  const effectiveWait =
    typeof maxQueueWaitMs === 'number' && Number.isFinite(maxQueueWaitMs) && maxQueueWaitMs > 0
      ? maxQueueWaitMs
      : 1500;
  const threshold = effectiveWait * ADMISSION_TIMEOUT_RATIO;
  if (typeof ms === 'number' && Number.isFinite(ms) && ms >= threshold) {
    return 'queue_timeout_inferred';
  }
  return 'queue_full_inferred';
}

export function summarizeSamples(samples, seconds, maxQueueWaitMs = 1500) {
  const successful = samples.filter((x) => x.status === 200);
  const latencies = successful.map((x) => x.ms).sort((a, b) => a - b);
  const statuses = {};
  const failureCategories = {};
  const admissionLatencies = [];
  let queueFullInferred = 0;
  let queueTimeoutInferred = 0;

  for (const x of samples) {
    statuses[x.status] = (statuses[x.status] ?? 0) + 1;
    if (x.status !== 200) {
      const category = KNOWN_FAILURE_CATEGORIES.has(x.failureCategory)
        ? x.failureCategory
        : classifyBenchmarkFailure(x.status, null);
      failureCategories[category] = (failureCategories[category] ?? 0) + 1;

      if (category === 'admission_503') {
        if (typeof x.ms === 'number' && Number.isFinite(x.ms)) {
          admissionLatencies.push(x.ms);
        }
        const subtype = classifyAdmissionShedSubtype(category, x.ms, maxQueueWaitMs);
        if (subtype === 'queue_timeout_inferred') {
          queueTimeoutInferred += 1;
        } else {
          queueFullInferred += 1;
        }
      }
    }
  }

  admissionLatencies.sort((a, b) => a - b);
  const totalBytes = samples.reduce((sum, x) => sum + x.bytes, 0);
  const successBytes = successful.reduce((sum, x) => sum + x.bytes, 0);
  const effectiveWait =
    typeof maxQueueWaitMs === 'number' && Number.isFinite(maxQueueWaitMs) && maxQueueWaitMs > 0
      ? maxQueueWaitMs
      : 1500;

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
    admissionBreakdown: {
      total: queueFullInferred + queueTimeoutInferred,
      queueFullInferred,
      queueTimeoutInferred,
      queueWaitThresholdMs: round2(effectiveWait * ADMISSION_TIMEOUT_RATIO),
      latencyMs: admissionLatencies.length
        ? {
            min: round2(admissionLatencies[0]),
            p50: percentile(admissionLatencies, 0.5),
            p95: percentile(admissionLatencies, 0.95),
            p99: percentile(admissionLatencies, 0.99),
            max: round2(admissionLatencies[admissionLatencies.length - 1]),
          }
        : null,
    },
    bytes: totalBytes,
    meanResponseBytes: successful.length ? Math.round(successBytes / successful.length) : 0,
  };
}

function deltaOrNull(afterVal, beforeVal) {
  if (typeof afterVal !== 'number' || typeof beforeVal !== 'number') return null;
  if (!Number.isFinite(afterVal) || !Number.isFinite(beforeVal)) return null;
  return afterVal - beforeVal;
}

/**
 * Computes exact counter deltas between two GET /health/ready runtime snapshots.
 * Supports both a18c4af6 (combined shedOverloadTotal) and future runtimes that
 * also expose shedQueueFullTotal / shedQueueTimeoutTotal separately.
 */
export function computeRuntimeDelta(before, after) {
  if (!before || !after) return null;
  const bh = before.http ?? null;
  const ah = after.http ?? null;
  const bd = before.db ?? null;
  const ad = after.db ?? null;
  const br = before.redis ?? null;
  const ar = after.redis ?? null;

  return {
    http:
      bh && ah
        ? {
            completedDelta: deltaOrNull(ah.completedTotal, bh.completedTotal),
            shedOverloadDelta: deltaOrNull(ah.shedOverloadTotal, bh.shedOverloadTotal),
            shedQueueFullDelta: deltaOrNull(ah.shedQueueFullTotal, bh.shedQueueFullTotal),
            shedQueueTimeoutDelta: deltaOrNull(ah.shedQueueTimeoutTotal, bh.shedQueueTimeoutTotal),
            abortedInQueueDelta: deltaOrNull(ah.abortedInQueueTotal, bh.abortedInQueueTotal),
            disconnectedInFlightDelta: deltaOrNull(
              ah.disconnectedInFlightTotal,
              bh.disconnectedInFlightTotal
            ),
            peakInFlightCumulative: ah.peakInFlight ?? null,
            peakQueuedCumulative: ah.peakQueued ?? null,
            config: {
              maxConcurrent: ah.maxConcurrent ?? null,
              maxQueued: ah.maxQueued ?? null,
              maxQueueWaitMs: ah.maxQueueWaitMs ?? null,
            },
          }
        : null,
    db:
      bd && ad
        ? {
            poolMax: ad.poolMax ?? null,
            statementTimeoutMs: ad.statementTimeoutMs ?? null,
            totalQueriesDelta: deltaOrNull(ad.totalQueries, bd.totalQueries),
            timedOutQueriesDelta: deltaOrNull(ad.timedOutQueriesTotal, bd.timedOutQueriesTotal),
            cancelledReadsDelta: deltaOrNull(ad.cancelledReadsTotal, bd.cancelledReadsTotal),
            abortedBeforeStartDelta: deltaOrNull(
              ad.abortedBeforeStartTotal,
              bd.abortedBeforeStartTotal
            ),
            peakInFlightQueriesCumulative: ad.peakInFlightQueries ?? null,
          }
        : null,
    redis:
      br && ar
        ? {
            sessionUnavailableDelta: deltaOrNull(
              ar.sessionUnavailableTotal,
              br.sessionUnavailableTotal
            ),
          }
        : null,
  };
}

export function summarizeRuntimeSamples(samples) {
  const valid = samples.filter((s) => s && s.runtime);
  if (!valid.length) return null;

  const httpInFlight = [];
  const httpQueued = [];
  let atMaxConcurrent = 0;
  let atMaxQueued = 0;
  const dbInFlight = [];
  const dbInFlightTx = [];
  let atPoolMax = 0;
  const probeLatencies = [];

  for (const entry of valid) {
    if (typeof entry.probeMs === 'number' && Number.isFinite(entry.probeMs)) {
      probeLatencies.push(entry.probeMs);
    }
    const h = entry.runtime.http;
    if (h) {
      httpInFlight.push(Number(h.inFlightTotal ?? 0));
      httpQueued.push(Number(h.queued ?? 0));
      if (h.maxConcurrent > 0 && Number(h.inFlightTotal ?? 0) >= h.maxConcurrent) {
        atMaxConcurrent += 1;
      }
      if (h.maxQueued > 0 && Number(h.queued ?? 0) >= h.maxQueued) {
        atMaxQueued += 1;
      }
    }
    const d = entry.runtime.db;
    if (d) {
      dbInFlight.push(Number(d.inFlightQueries ?? 0));
      dbInFlightTx.push(Number(d.inFlightTransactions ?? 0));
      if (d.poolMax > 0 && Number(d.inFlightQueries ?? 0) >= d.poolMax) {
        atPoolMax += 1;
      }
    }
  }

  probeLatencies.sort((a, b) => a - b);
  const mean = (arr) => (arr.length ? round2(arr.reduce((a, b) => a + b, 0) / arr.length) : null);
  const max = (arr) => (arr.length ? Math.max(...arr) : null);

  return {
    samples: valid.length,
    http: httpInFlight.length
      ? {
          inFlightPeak: max(httpInFlight),
          inFlightMean: mean(httpInFlight),
          queuedPeak: max(httpQueued),
          queuedMean: mean(httpQueued),
          atMaxConcurrentPct: round2((atMaxConcurrent / httpInFlight.length) * 100),
          atMaxQueuedPct: round2((atMaxQueued / httpInFlight.length) * 100),
        }
      : null,
    db: dbInFlight.length
      ? {
          inFlightQueriesPeak: max(dbInFlight),
          inFlightQueriesMean: mean(dbInFlight),
          inFlightTransactionsPeak: max(dbInFlightTx),
          atPoolMaxPct: round2((atPoolMax / dbInFlight.length) * 100),
        }
      : null,
    healthProbeLatencyMs: probeLatencies.length
      ? {
          p50: percentile(probeLatencies, 0.5),
          p95: percentile(probeLatencies, 0.95),
          max: round2(probeLatencies[probeLatencies.length - 1]),
        }
      : null,
  };
}

export function summarizePgActivitySamples(samples, poolMax = 20) {
  const valid = samples.filter((s) => Array.isArray(s));
  if (!valid.length) return null;

  const connCounts = [];
  const activeCounts = [];
  const idleCounts = [];
  const idleInTxCounts = [];
  let atPoolMax = 0;
  let maxQueryAgeMs = 0;
  const activeWaitEventTypes = {};
  const activeWaitEvents = {};

  for (const rows of valid) {
    connCounts.push(rows.length);
    if (poolMax > 0 && rows.length >= poolMax) atPoolMax += 1;

    let active = 0;
    let idle = 0;
    let idleInTx = 0;
    for (const row of rows) {
      if (row.state === 'active') {
        active += 1;
        const wet = row.wait_event_type || 'CPU_Running';
        activeWaitEventTypes[wet] = (activeWaitEventTypes[wet] ?? 0) + 1;
        const we = row.wait_event_type ? `${row.wait_event_type}:${row.wait_event ?? 'unknown'}` : 'CPU_Running';
        activeWaitEvents[we] = (activeWaitEvents[we] ?? 0) + 1;
        const age = Number(row.query_age_ms ?? 0);
        if (Number.isFinite(age) && age > maxQueryAgeMs) {
          maxQueryAgeMs = age;
        }
      } else if (row.state === 'idle') {
        idle += 1;
      } else if (row.state && String(row.state).startsWith('idle in transaction')) {
        idleInTx += 1;
      }
    }
    activeCounts.push(active);
    idleCounts.push(idle);
    idleInTxCounts.push(idleInTx);
  }

  const mean = (arr) => round2(arr.reduce((a, b) => a + b, 0) / arr.length);
  const topWaitEvents = Object.fromEntries(
    Object.entries(activeWaitEvents)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
  );

  return {
    samples: valid.length,
    connectionsPeak: Math.max(...connCounts),
    connectionsMean: mean(connCounts),
    activePeak: Math.max(...activeCounts),
    activeMean: mean(activeCounts),
    idlePeak: Math.max(...idleCounts),
    idleInTxPeak: Math.max(...idleInTxCounts),
    atPoolMaxConnectionsPct: round2((atPoolMax / valid.length) * 100),
    maxQueryAgeMs: round2(maxQueryAgeMs),
    activeWaitEventTypes,
    topWaitEvents,
  };
}

export function parseRedisInfo(raw) {
  const out = {};
  if (!raw || typeof raw !== 'string') return out;
  for (const line of raw.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    out[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  return out;
}

export function summarizeRedisTelemetry(before, after, liveSamples) {
  if (!before && !after && (!liveSamples || !liveSamples.length)) return null;
  const commandsDelta =
    before && after
      ? Number(after.total_commands_processed ?? 0) - Number(before.total_commands_processed ?? 0)
      : null;
  const opsSamples = (liveSamples ?? [])
    .map((s) => s.instantaneousOpsPerSec)
    .filter((v) => typeof v === 'number' && Number.isFinite(v));
  const pingSamples = (liveSamples ?? [])
    .map((s) => s.pingMs)
    .filter((v) => typeof v === 'number' && Number.isFinite(v))
    .sort((a, b) => a - b);
  const clientSamples = (liveSamples ?? [])
    .map((s) => s.connectedClients)
    .filter((v) => typeof v === 'number' && Number.isFinite(v));

  return {
    commandsProcessedDelta: commandsDelta,
    instantaneousOpsPerSecPeak: opsSamples.length ? Math.max(...opsSamples) : null,
    instantaneousOpsPerSecMean: opsSamples.length
      ? round2(opsSamples.reduce((a, b) => a + b, 0) / opsSamples.length)
      : null,
    pingLatencyMs: pingSamples.length
      ? {
          p50: percentile(pingSamples, 0.5),
          p95: percentile(pingSamples, 0.95),
          max: round2(pingSamples[pingSamples.length - 1]),
        }
      : null,
    connectedClientsPeak: clientSamples.length ? Math.max(...clientSamples) : null,
    usedMemoryHumanEnd: after?.used_memory_human ?? null,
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

function aggregateSummaryBucket(summaries, pooledSamples, totalElapsedSeconds, maxQueueWaitMs) {
  const pooled = summarizeSamples(pooledSamples, totalElapsedSeconds, maxQueueWaitMs);
  const rps = summarizeNumbers(
    summaries.map((s) => s.requestsPerSecond),
    2
  );
  const okRps = summarizeNumbers(
    summaries.map((s) => s.successPerSecond),
    2
  );
  const errRate = summarizeNumbers(
    summaries.map((s) => s.errorRate),
    4
  );
  const p50 = summarizeNumbers(
    summaries.map((s) => s.p50Ms),
    2
  );
  const p95 = summarizeNumbers(
    summaries.map((s) => s.p95Ms),
    2
  );
  const p99 = summarizeNumbers(
    summaries.map((s) => s.p99Ms),
    2
  );
  const meanBytes = summarizeNumbers(
    summaries.map((s) => s.meanResponseBytes),
    0
  );

  return {
    requests: pooled.requests,
    success: pooled.success,
    errors: pooled.errors,
    errorRate: pooled.errorRate,
    statuses: pooled.statuses,
    failureCategories: pooled.failureCategories,
    admissionBreakdown: pooled.admissionBreakdown,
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

export function aggregateRepeats(users, repeatRecords, routeNames, maxQueueWaitMs = 1500) {
  const totalElapsedSeconds = round2(
    repeatRecords.reduce((sum, entry) => sum + entry.elapsedSeconds, 0)
  );
  const allSamples = repeatRecords.flatMap((entry) => entry._samples);
  const overall = aggregateSummaryBucket(
    repeatRecords.map((entry) => entry.overall),
    allSamples,
    totalElapsedSeconds,
    maxQueueWaitMs
  );
  const routes = Object.fromEntries(
    routeNames.map((routeName) => [
      routeName,
      aggregateSummaryBucket(
        repeatRecords.map((entry) => entry.routes[routeName]),
        allSamples.filter((sample) => sample.route === routeName),
        totalElapsedSeconds,
        maxQueueWaitMs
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

  const sumMetric = (getter) => {
    const vals = repeatRecords
      .map(getter)
      .filter((v) => typeof v === 'number' && Number.isFinite(v));
    return vals.length ? vals.reduce((a, b) => a + b, 0) : null;
  };

  const attribution = {
    clientFailureCategories: overall.failureCategories,
    admissionBreakdown: overall.admissionBreakdown,
    runtimeShedOverloadDeltaTotal: sumMetric((r) => r.runtimeDelta?.http?.shedOverloadDelta),
    runtimeShedQueueFullDeltaTotal: sumMetric((r) => r.runtimeDelta?.http?.shedQueueFullDelta),
    runtimeShedQueueTimeoutDeltaTotal: sumMetric((r) => r.runtimeDelta?.http?.shedQueueTimeoutDelta),
    runtimeDbTimedOutQueriesTotal: sumMetric((r) => r.runtimeDelta?.db?.timedOutQueriesDelta),
    runtimeDbCancelledReadsTotal: sumMetric((r) => r.runtimeDelta?.db?.cancelledReadsDelta),
    runtimeRedisSessionUnavailableTotal: sumMetric(
      (r) => r.runtimeDelta?.redis?.sessionUnavailableDelta
    ),
    pgActivePeak: repeatRecords.some((r) => r.pgActivity?.activePeak != null)
      ? Math.max(...repeatRecords.map((r) => r.pgActivity?.activePeak ?? 0))
      : null,
    pgConnectionsPeak: repeatRecords.some((r) => r.pgActivity?.connectionsPeak != null)
      ? Math.max(...repeatRecords.map((r) => r.pgActivity?.connectionsPeak ?? 0))
      : null,
    httpInFlightPeak: repeatRecords.some((r) => r.runtimeLive?.http?.inFlightPeak != null)
      ? Math.max(...repeatRecords.map((r) => r.runtimeLive?.http?.inFlightPeak ?? 0))
      : null,
    httpQueuedPeak: repeatRecords.some((r) => r.runtimeLive?.http?.queuedPeak != null)
      ? Math.max(...repeatRecords.map((r) => r.runtimeLive?.http?.queuedPeak ?? 0))
      : null,
    dbInFlightQueriesPeak: repeatRecords.some((r) => r.runtimeLive?.db?.inFlightQueriesPeak != null)
      ? Math.max(...repeatRecords.map((r) => r.runtimeLive?.db?.inFlightQueriesPeak ?? 0))
      : null,
  };

  const repeats = repeatRecords.map(({ _samples, ...publicRecord }) => publicRecord);

  return {
    users,
    repeatCount: repeatRecords.length,
    totalElapsedSeconds,
    overall,
    routes,
    attribution,
    drain,
    repeats,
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

function openRedisClient(redisUrl) {
  if (!redisUrl) return null;
  const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
  const { Redis } = require('ioredis');
  const client = new Redis(redisUrl, {
    commandTimeout: 3000,
    connectTimeout: 3000,
    maxRetriesPerRequest: 1,
  });
  client.on('error', () => undefined);
  return client;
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

async function readPgActivitySnapshot(sql) {
  if (!sql) return null;
  const rows = await sql`
    SELECT
      state,
      wait_event_type,
      wait_event,
      CASE
        WHEN state = 'active' AND query_start IS NOT NULL
          THEN EXTRACT(EPOCH FROM (clock_timestamp() - query_start)) * 1000.0
        ELSE 0
      END AS query_age_ms
    FROM pg_stat_activity
    WHERE datname = 'cyris_load_benchmark'
      AND pid <> pg_backend_pid()
  `;
  return rows.map((row) => ({
    state: row.state ?? 'unknown',
    wait_event_type: row.wait_event_type ?? null,
    wait_event: row.wait_event ?? null,
    query_age_ms: Number(row.query_age_ms ?? 0),
  }));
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

async function readRedisInfoSnapshot(redis) {
  if (!redis) return null;
  try {
    const [statsRaw, memRaw, clientsRaw] = await Promise.all([
      redis.info('stats'),
      redis.info('memory'),
      redis.info('clients'),
    ]);
    return {
      ...parseRedisInfo(statsRaw),
      ...parseRedisInfo(memRaw),
      ...parseRedisInfo(clientsRaw),
    };
  } catch {
    return null;
  }
}

async function sampleRedisLive(redis) {
  if (!redis) return null;
  try {
    const start = performance.now();
    await redis.ping();
    const pingMs = performance.now() - start;
    const [statsRaw, clientsRaw] = await Promise.all([
      redis.info('stats'),
      redis.info('clients'),
    ]);
    const stats = parseRedisInfo(statsRaw);
    const clients = parseRedisInfo(clientsRaw);
    return {
      pingMs: round2(pingMs),
      instantaneousOpsPerSec: Number.parseInt(stats.instantaneous_ops_per_sec ?? '0', 10) || 0,
      connectedClients: Number.parseInt(clients.connected_clients ?? '0', 10) || 0,
    };
  } catch {
    return null;
  }
}

async function readReadyDiagnostics(base) {
  const start = performance.now();
  try {
    const response = await fetch(base + '/health/ready', {
      signal: AbortSignal.timeout(5000),
      redirect: 'error',
    });
    const probeMs = performance.now() - start;
    const text = await response.text();
    const parsed = JSON.parse(text);
    return {
      status: response.status,
      probeMs: round2(probeMs),
      runtime: parsed?.runtime ?? null,
    };
  } catch {
    return null;
  }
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
  const cpuVals = valid.map((s) => s.cpuPct);
  const rssVals = valid.map((s) => s.rssMiB);
  return {
    samples: valid.length,
    cpuPctPeak: round2(Math.max(...cpuVals)),
    cpuPctMean: round2(cpuVals.reduce((sum, v) => sum + v, 0) / cpuVals.length),
    rssMiBPeak: round2(Math.max(...rssVals)),
    rssMiBEnd: valid[valid.length - 1].rssMiB,
  };
}

export async function runDiagnosis(env = process.env) {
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
      return {
        ms: performance.now() - start,
        status: response.status,
        bytes: body.byteLength,
        failureCategory,
        body,
      };
    } catch {
      return {
        ms: performance.now() - start,
        status: 0,
        bytes: 0,
        failureCategory: 'transport',
        body: null,
      };
    }
  }

  const preflight = await request(event, fixture.actors[0]);
  if (preflight.status !== 200) throw Error('Synthetic event preflight failed');
  const decoded = JSON.parse(Buffer.from(preflight.body).toString());
  if ((decoded.data ?? decoded).name !== fixture.eventName) {
    throw Error('Target is not the expected synthetic exercise');
  }

  const denied = await request(
    '/events/' + fixture.foreignEventId + '/tasks/my-work',
    fixture.actors[0]
  );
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

  const initialReady = await readReadyDiagnostics(config.base);
  const runtimeHttpConfig = initialReady?.runtime?.http
    ? {
        maxConcurrent: initialReady.runtime.http.maxConcurrent,
        maxQueued: initialReady.runtime.http.maxQueued,
        maxQueueWaitMs: initialReady.runtime.http.maxQueueWaitMs,
      }
    : { maxConcurrent: 32, maxQueued: 48, maxQueueWaitMs: 1500 };
  const runtimeDbConfig = initialReady?.runtime?.db
    ? {
        poolMax: initialReady.runtime.db.poolMax,
        statementTimeoutMs: initialReady.runtime.db.statementTimeoutMs,
      }
    : { poolMax: 20, statementTimeoutMs: 15000 };

  const sql = openPgClient(config.databaseUrl);
  const redis = openRedisClient(config.redisUrl);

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
        overall: summarizeSamples(samples, elapsed, runtimeHttpConfig.maxQueueWaitMs),
        routes: Object.fromEntries(
          routes.map((r) => [
            r.name,
            summarizeSamples(
              samples.filter((s) => s.route === r.name),
              elapsed,
              runtimeHttpConfig.maxQueueWaitMs
            ),
          ])
        ),
      };
    }

    const loadAvgBefore = loadavg().map(round2);
    const procStart = await sampleApiProcess(config.apiPid);
    const containersStart = await sampleContainers(config.containers);
    const runPgBefore = await readPgStats(sql);
    const runReadyBefore = await readReadyDiagnostics(config.base);

    const results = [];
    const allApiProcessSamples = procStart ? [procStart] : [];

    for (const users of config.stages) {
      const repeatRecords = [];
      for (let repeat = 1; repeat <= config.repeats; repeat++) {
        const repeatLoadBefore = loadavg().map(round2);
        const procBefore = await sampleApiProcess(config.apiPid);

        if (config.warmupSeconds > 0) {
          await phase(users, config.warmupSeconds);
        }

        // Snapshot counters strictly after warmup so deltas match the measured window 1:1.
        const [readyBefore, pgBefore, redisBefore] = await Promise.all([
          readReadyDiagnostics(config.base),
          readPgStats(sql),
          readRedisInfoSnapshot(redis),
        ]);

        const liveProcSamples = [];
        const liveRuntimeSamples = [];
        const livePgActivitySamples = [];
        const liveRedisSamples = [];
        let midStageContainers = null;
        let tickInFlight = false;
        let midStageTimer = null;

        const tick = async () => {
          if (tickInFlight) return;
          tickInFlight = true;
          try {
            const [procSample, readySample, pgActSample, redisSample] = await Promise.all([
              sampleApiProcess(config.apiPid),
              readReadyDiagnostics(config.base),
              readPgActivitySnapshot(sql),
              sampleRedisLive(redis),
            ]);
            if (procSample) {
              liveProcSamples.push(procSample);
              allApiProcessSamples.push(procSample);
            }
            if (readySample) liveRuntimeSamples.push(readySample);
            if (pgActSample) livePgActivitySamples.push(pgActSample);
            if (redisSample) liveRedisSamples.push(redisSample);
          } finally {
            tickInFlight = false;
          }
        };

        const samplerTimer = setInterval(() => {
          void tick();
        }, config.sampleIntervalMs);

        if (config.containers.length && config.stageSeconds >= 6) {
          midStageTimer = setTimeout(() => {
            void sampleContainers(config.containers).then((snap) => {
              midStageContainers = snap;
            });
          }, Math.floor((config.stageSeconds * 1000) / 2));
        }

        let measured;
        try {
          measured = await phase(users, config.stageSeconds);
        } finally {
          clearInterval(samplerTimer);
          if (midStageTimer) clearTimeout(midStageTimer);
        }

        const [readyAfter, pgAfter, redisAfter, procEnd, containersAfterPhase] = await Promise.all([
          readReadyDiagnostics(config.base),
          readPgStats(sql),
          readRedisInfoSnapshot(redis),
          sampleApiProcess(config.apiPid),
          sampleContainers(config.containers),
        ]);
        if (procEnd) {
          liveProcSamples.push(procEnd);
          allApiProcessSamples.push(procEnd);
        }
        const repeatLoadAfter = loadavg().map(round2);

        const drain = await drainBetweenPhases({
          base: config.base,
          sql,
          timeoutSeconds: config.drainTimeoutSeconds,
        });

        const runtimeDelta = computeRuntimeDelta(readyBefore?.runtime, readyAfter?.runtime);
        const runtimeLive = summarizeRuntimeSamples(liveRuntimeSamples);
        const pgActivity = summarizePgActivitySamples(
          livePgActivitySamples,
          runtimeDbConfig.poolMax
        );
        const pgDelta = computePgDelta(pgBefore, pgAfter);
        const redisTelemetry = summarizeRedisTelemetry(redisBefore, redisAfter, liveRedisSamples);

        repeatRecords.push({
          repeat,
          elapsedSeconds: measured.elapsedSeconds,
          overall: measured.overall,
          routes: measured.routes,
          runtimeDelta,
          runtimeLive,
          pgActivity,
          pgDelta,
          redis: redisTelemetry,
          drain,
          loadAvg: { before: repeatLoadBefore, after: repeatLoadAfter },
          process: {
            before: procBefore,
            during: summarizeProcessSamples(liveProcSamples),
            end: procEnd,
          },
          containers: {
            during: midStageContainers,
            after: containersAfterPhase,
          },
          _samples: measured.samples,
        });

        console.log(
          JSON.stringify({
            label: config.label,
            users,
            repeat,
            repeats: config.repeats,
            requests: measured.overall.requests,
            success: measured.overall.success,
            errors: measured.overall.errors,
            errorRate: measured.overall.errorRate,
            okRps: measured.overall.successPerSecond,
            p50Ms: measured.overall.p50Ms,
            p95Ms: measured.overall.p95Ms,
            p99Ms: measured.overall.p99Ms,
            failureCategories: measured.overall.failureCategories,
            admissionBreakdown: measured.overall.admissionBreakdown,
            runtimeShedDelta: runtimeDelta?.http?.shedOverloadDelta ?? null,
            pgActivePeak: pgActivity?.activePeak ?? null,
            drainSeconds: drain.drainSeconds,
          })
        );
      }

      results.push(
        aggregateRepeats(
          users,
          repeatRecords,
          routes.map((r) => r.name),
          runtimeHttpConfig.maxQueueWaitMs
        )
      );
    }

    const [runPgAfter, runReadyAfter, procEnd, containersEnd] = await Promise.all([
      readPgStats(sql),
      readReadyDiagnostics(config.base),
      sampleApiProcess(config.apiPid),
      sampleContainers(config.containers),
    ]);
    if (procEnd) allApiProcessSamples.push(procEnd);
    const loadAvgAfter = loadavg().map(round2);

    const report = {
      schema: 'cyris-perf04-diagnosis-v1',
      createdAt: new Date().toISOString(),
      label: config.label,
      runKind: config.runKind,
      gitRevision: config.gitRevision,
      dataset: fixture.counts,
      preflight: {
        registryPersons: registryPersonsPreflight,
      },
      runtimeConfig: {
        http: runtimeHttpConfig,
        db: runtimeDbConfig,
      },
      config: {
        stages: config.stages,
        repeats: config.repeats,
        warmupSeconds: config.warmupSeconds,
        stageSeconds: config.stageSeconds,
        thinkMs: config.thinkMs,
        requestTimeoutMs: config.requestTimeoutMs,
        drainTimeoutSeconds: config.drainTimeoutSeconds,
        sampleIntervalMs: config.sampleIntervalMs,
        pgTelemetryEnabled: Boolean(sql),
        redisTelemetryEnabled: Boolean(redis),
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
      runRuntimeDelta: computeRuntimeDelta(runReadyBefore?.runtime, runReadyAfter?.runtime),
      pgDelta: computePgDelta(runPgBefore, runPgAfter),
      model: `closed-loop GET requests, ${config.thinkMs}ms think time, ${config.warmupSeconds}s warmup, ${config.stageSeconds}s measurement x ${config.repeats} repeat(s) per stage with 1s live /health/ready + pg_stat_activity + Redis sampling and inter-repeat PG drain; successful-response latency only`,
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
    if (redis) {
      redis.disconnect();
    }
    if (sql) {
      await sql.end({ timeout: 5 });
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await runDiagnosis(process.env);
}
