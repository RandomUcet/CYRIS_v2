// Executed from stdin in the isolated API image before the worker/API start.
// Reuse the ordinary seeder's strict loopback guards without host publications.
import { spawn } from 'node:child_process';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { connect, createServer } from 'node:net';
import { join } from 'node:path';
import { EnvSchema } from '@cyris/config';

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

// getDbClient validates the complete application config even with an explicit
// database URL. Pass the ephemeral stack values, not the runner environment.
const seedEnv = {
  PATH: process.env.PATH,
  NODE_ENV: 'development',
  CYRIS_LOAD_BENCHMARK_ISOLATED: 'true',
  POSTGRES_DB: 'cyris_load_benchmark',
  POSTGRES_USER: 'benchmark',
  POSTGRES_PASSWORD: pg.password,
  TYPESENSE_HOST: 'typesense',
  TYPESENSE_PORT: '8108',
  TYPESENSE_API_KEY: process.env.TYPESENSE_API_KEY,
  S3_ENDPOINT: 'http://storage:9000',
  S3_ACCESS_KEY: process.env.S3_ACCESS_KEY,
  S3_SECRET_KEY: process.env.S3_SECRET_KEY,
  CYRIS_MASTER_KEY: process.env.CYRIS_MASTER_KEY,
  SMTP_MODE: 'disabled',
  SMTP_NOTIFICATIONS_ENABLED: 'false',
  REDIS_URL: 'redis://127.0.0.1:6389/14',
};
pg.hostname = '127.0.0.1';
pg.port = '5449';
seedEnv.DATABASE_URL = pg.href;
if (!EnvSchema.safeParse(seedEnv).success) throw Error('Isolated seeder configuration rejected');
console.error('seed: config accepted');

const folder = '/tmp/cyris-load-seed-result';
await mkdir(folder, { mode: 0o700 });
const fixturePath = join(folder, 'fixture.json');
try {
  await relay(5449, 'postgres', 5432);
  await relay(6389, 'redis', 6379);
  console.error('seed: loopback listeners ready');
  const child = spawn(process.execPath, ['dist/scripts/seed-load-benchmark.js'], {
    env: { ...seedEnv, CYRIS_LOAD_FIXTURE_PATH: fixturePath },
    stdio: 'ignore',
  });
  const result = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
  if (result !== 0) throw Error('The ordinary isolated fixture seeder failed');
  console.error('seed: ordinary seeder finished');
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
  console.error('seed: private fixture verified');
  // The runner copies the closed file directly from the stopped seed container.

} finally {
  for (const socket of sockets) socket.destroy();
  await Promise.all(servers.map(server => new Promise(resolve => server.close(resolve))));
}
