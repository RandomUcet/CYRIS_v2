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
    CYRIS_LOAD_PROFILE: 'mixed',
    CYRIS_LOAD_STAGES: '8',
    CYRIS_LOAD_REPEATS: '1',
    CYRIS_LOAD_STAGE_SECONDS: '20',
    CYRIS_LOAD_WARMUP_SECONDS: '0',
    CYRIS_LOAD_MAX_WRITES_PER_PHASE: '40',
    CYRIS_LOAD_FIXTURE_PATH: resolve('fixture.json'),
    CYRIS_LOAD_RESULT_PATH: resolve('result.json'),
    CYRIS_LOAD_REVISION: process.argv[2],
    DATABASE_URL: pg.href,
  });
  const result = report.results[0];
  const { requests, errors, p95Ms } = result.overall;
  if (![requests, errors, p95Ms].every(n => Number.isFinite(n) && n >= 0)) {
    throw Error('Invalid diagnostic metrics');
  }
  console.log(`diagnostic: 8 simulated actors; requests=${requests}; errors=${errors}; p95_ms=${p95Ms}`);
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
