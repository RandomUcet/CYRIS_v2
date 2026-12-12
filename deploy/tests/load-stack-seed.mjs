// Executed from stdin in the isolated API image before the worker/API start.
// Reuse the ordinary seeder's strict loopback guards without host publications.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const pg = new URL(process.env.DATABASE_URL);
const redis = new URL(process.env.REDIS_URL);
if (!(
  pg.protocol === 'postgresql:' && pg.username === 'benchmark' &&
  /^[0-9a-f]{48}$/.test(pg.password) && pg.host === 'postgres:5432' &&
  pg.pathname === '/cyris_load_benchmark' && !pg.search && !pg.hash &&
  redis.href === 'redis://redis:6379/14' && process.env.SMTP_MODE === 'disabled' &&
  process.env.SMTP_NOTIFICATIONS_ENABLED === 'false'
)) {
  throw Error('Refusing to seed outside the dedicated Compose topology');
}

const servers = [];
const sockets = new Set();

function relay(port, host, targetPort) {
  return new Promise((resolve, reject) => {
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
    server.listen(port, '127.0.0.1', resolve);
  });
}

const folder = await mkdtemp(join(tmpdir(), 'cyris-load-seed-'));
const fixturePath = join(folder, 'fixture.json');
try {
  await relay(5449, 'postgres', 5432);
  await relay(6389, 'redis', 6379);
  pg.hostname = '127.0.0.1';
  pg.port = '5449';
  const child = spawn(process.execPath, ['dist/scripts/seed-load-benchmark.js'], {
    env: {
      PATH: process.env.PATH,
      NODE_ENV: 'development',
      CYRIS_LOAD_BENCHMARK_ISOLATED: 'true',
      CYRIS_LOAD_FIXTURE_PATH: fixturePath,
      DATABASE_URL: pg.href,
      REDIS_URL: 'redis://127.0.0.1:6389/14',
    },
    stdio: 'ignore',
  });
  const result = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
  if (result !== 0) throw Error('The ordinary isolated fixture seeder failed');
  const fixture = JSON.parse(await readFile(fixturePath, 'utf8'));
  const info = await stat(fixturePath);
  const roles = ['read', 'write', 'worker', 'polling'];
  if (
    (info.mode & 0o777) !== 0o600 || fixture.kind !== 'cyris-isolated-load-v2' ||
    fixture.counts?.users !== 800 || fixture.counts?.tasks !== 1600 ||
    fixture.counts?.persons !== 1500 || fixture.actors?.length !== 800 ||
    roles.some(role => fixture.actors.filter(actor => actor.profile === role).length !== 200)
  ) {
    throw Error('The private fixture did not meet the four-role dataset contract');
  }
  console.log('Private four-role synthetic fixture verified; no tokens exported.');
} finally {
  for (const socket of sockets) socket.destroy();
  await Promise.all(servers.map(server => new Promise(resolve => server.close(resolve))));
  await rm(folder, { recursive: true, force: true });
}
