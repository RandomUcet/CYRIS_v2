// Fixed, internal-only diagnostic. Run only inside the draft's isolated API container.
import { connect, createServer } from 'node:net';
import { resolve } from 'node:path';
import { runBenchmark } from './load-benchmark.mjs';

const pg = new URL(process.env.DATABASE_URL);
if (
  pg.protocol !== 'postgresql:' || pg.username !== 'benchmark' ||
  !/^[0-9a-f]{48}$/.test(pg.password) || pg.host !== 'postgres:5432' ||
  pg.pathname !== '/cyris_load_benchmark' || pg.search || pg.hash ||
  process.env.SMTP_MODE !== 'disabled' || process.env.SMTP_NOTIFICATIONS_ENABLED !== 'false' ||
  process.env.REDIS_URL !== 'redis://redis:6379/14' ||
  !/^[0-9a-f]{40}$/.test(process.argv[2] ?? '')
) {
  throw Error('Refusing to run outside the isolated diagnostic topology');
}

const servers = [];
const sockets = new Set();
function relay(port, host, targetPort) {
  return new Promise((ok, reject) => {
    const server = createServer(client => {
      const target = connect(targetPort, host);
      for (const [stream, peer] of [[client, target], [target, client]]) {
        sockets.add(stream);
        stream.on('error', () => peer.destroy());
        stream.once('close', () => { sockets.delete(stream); peer.destroy(); });
      }
      client.pipe(target);
      target.pipe(client);
    });
    servers.push(server);
    server.once('error', reject);
    server.listen(port, '127.0.0.1', ok);
  });
}
try {
  await relay(4400, '127.0.0.1', 4000);
  await relay(5449, 'postgres', 5432);
  pg.hostname = '127.0.0.1';
  pg.port = '5449';
  const report = await runBenchmark({
    CYRIS_LOAD_BENCHMARK_ISOLATED: 'true',
    CYRIS_LOAD_REQUIRE_READY: 'true',
    CYRIS_LOAD_REQUIRE_OUTBOX_DRAIN: 'true',
    CYRIS_LOAD_DRAIN_TIMEOUT_SECONDS: '60',
    CYRIS_LOAD_RUN_KIND: 'warm',
    CYRIS_LOAD_PROFILE: 'mixed',
    CYRIS_LOAD_STAGES: '100',
    CYRIS_LOAD_REPEATS: '2',
    CYRIS_LOAD_STAGE_SECONDS: '90',
    CYRIS_LOAD_WARMUP_SECONDS: '5',
    CYRIS_LOAD_MAX_WRITES_PER_PHASE: '5000',
    CYRIS_LOAD_FIXTURE_PATH: resolve('fixture.json'),
    CYRIS_LOAD_RESULT_PATH: resolve('result.json'),
    CYRIS_LOAD_REVISION: process.argv[2],
    DATABASE_URL: pg.href,
  });
  const stage = report.results[0];
  const roles = ['read', 'write', 'worker', 'polling'];
  if (stage?.users !== 100 || stage.repeats?.length !== 2) throw Error('Incomplete stage results');
  for (const result of stage.repeats) {
    const { requests, errors, p95Ms } = result.overall;
    const queue = result.outboxDelta;
    const capUsed = Number(Boolean(result.writeBudget.measurement.capReached));
    if (![requests, errors, p95Ms].every(n => Number.isFinite(n) && n >= 0)) throw Error('Invalid stage metrics');
    console.log(`measurement: 100 actors; repeat=${result.repeat}; requests=${requests}; errors=${errors}; p95_ms=${p95Ms}; capped=${capUsed}`);
    if (
      result.elapsedSeconds < 90 || requests < 1 || errors || capUsed ||
      !roles.every(role => result.actorCounts[role] === 25 && result.profiles[role].requests > 0) ||
      !result.drain.drained || !result.drain.outboxDrained ||
      !queue || queue.pendingAfter !== 0 || queue.failedAfter !== 0 ||
      queue.processedAfter <= queue.processedBefore ||
      result.runtimeDiagnostics.after?.readiness.ready !== true
    ) {
      process.exitCode = 1;
    }
  }
  if (!process.exitCode) console.log('measurement: both repeats verified');
} catch (error) {
  // Only fixed stage markers are exposed. Never publish exception payloads.
  const reason = error instanceof Error ? error.message : '';
  const category = reason.includes('core') || reason.includes('Core') ? 'core readiness'
    : reason.includes('preflight') ? 'synthetic journey preflight' : 'benchmark harness';
  console.error(`diagnostic failure: ${category}`);
  process.exitCode = 1;
} finally {
  for (const socket of sockets) socket.destroy();
  await Promise.all(servers.map(server => new Promise(ok => server.close(ok))));
}
