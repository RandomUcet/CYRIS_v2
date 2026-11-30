import 'reflect-metadata';
import { randomUUID, randomBytes } from 'node:crypto';
import { writeFile, access } from 'node:fs/promises';
import { Redis } from 'ioredis';
import { getDbClient, closeDatabaseConnection, sql } from '@cyris/db';

const COUNT = 200;
const TASKS = 1000;
const PERSONS = 1500;

async function main() {
  const output = process.env.CYRIS_LOAD_FIXTURE_PATH;
  const dbUrl = process.env.DATABASE_URL;
  const redisUrl = process.env.REDIS_URL;

  if (
    process.env.CYRIS_LOAD_BENCHMARK_ISOLATED !== 'true' ||
    process.env.NODE_ENV !== 'development' ||
    !output ||
    !dbUrl ||
    !redisUrl
  ) {
    throw Error('Explicit isolated development benchmark configuration required');
  }

  const pg = new URL(dbUrl);
  const redisAddress = new URL(redisUrl);
  if (
    !['postgres:', 'postgresql:'].includes(pg.protocol) ||
    pg.hostname !== '127.0.0.1' ||
    pg.port !== '5449' ||
    pg.pathname !== '/cyris_load_benchmark' ||
    redisAddress.protocol !== 'redis:' ||
    redisAddress.hostname !== '127.0.0.1' ||
    redisAddress.port !== '6389' ||
    redisAddress.pathname !== '/14'
  ) {
    throw Error('Refusing non-dedicated benchmark database or Redis');
  }

  try {
    await access(output);
    throw Error('Fixture already exists; use a new dedicated environment');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }

  const db = getDbClient({ url: dbUrl });
  const redis = new Redis(redisUrl, {
    commandTimeout: 3000,
    connectTimeout: 3000,
    maxRetriesPerRequest: 1,
  });
  redis.on('error', () => undefined);

  try {
    if ((await redis.dbsize()) !== 0) {
      throw Error('Dedicated Redis database must be empty');
    }
    if (
      (await db.execute(sql`SELECT id FROM users LIMIT 1`)).length ||
      (await db.execute(sql`SELECT id FROM events LIMIT 1`)).length
    ) {
      throw Error('Dedicated benchmark database must be empty after migration');
    }

    const eventId = randomUUID();
    const foreignEventId = randomUUID();
    const roleId = randomUUID();
    const actors = Array.from({ length: COUNT }, (_, i) => ({
      id: randomUUID(),
      membership: randomUUID(),
      email: `load-${i}@benchmark.invalid`,
      token: randomBytes(32).toString('hex'),
    }));
    const eventName = 'CYRIS isolated load benchmark';

    await db.transaction(async (tx) => {
      await tx.execute(sql`
        INSERT INTO events(id, slug, name, status, default_locale)
        VALUES
          (${eventId}, 'load-benchmark', ${eventName}, 'ACTIVE', 'en'),
          (${foreignEventId}, 'load-benchmark-foreign', 'Synthetic foreign exercise', 'ACTIVE', 'en')
      `);
      await tx.execute(sql`
        INSERT INTO roles(id, event_id, name, slug)
        VALUES (${roleId}, ${eventId}, 'Synthetic read-only participant', 'load-reader')
      `);
      for (const permission of ['event.read', 'task.read', 'registry.read']) {
        await tx.execute(sql`
          INSERT INTO role_permissions(id, role_id, permission_key, scope)
          VALUES (gen_random_uuid(), ${roleId}, ${permission}, 'EVENT')
        `);
      }
      for (const actor of actors) {
        await tx.execute(sql`
          INSERT INTO users(id, email, display_name)
          VALUES (${actor.id}, ${actor.email}, 'Synthetic load participant')
        `);
        await tx.execute(sql`
          INSERT INTO event_memberships(id, event_id, user_id)
          VALUES (${actor.membership}, ${eventId}, ${actor.id})
        `);
        await tx.execute(sql`
          INSERT INTO role_assignments(id, role_id, membership_id)
          VALUES (gen_random_uuid(), ${roleId}, ${actor.membership})
        `);
      }
      for (let i = 0; i < TASKS; i++) {
        const id = randomUUID();
        const actor = actors[i % COUNT]!;
        await tx.execute(sql`
          INSERT INTO resources(id, event_id, resource_type, visibility, owner_user_id)
          VALUES (${id}, ${eventId}, 'operational_task', 'EVENT', ${actor.id})
        `);
        await tx.execute(sql`
          INSERT INTO operational_tasks(id, event_id, task_number, title, status, source_type, assigned_user_id, created_by_user_id)
          VALUES (${id}, ${eventId}, ${'LOAD-' + i}, 'Synthetic task', 'OPEN', 'MANUAL', ${actor.id}, ${actor.id})
        `);
      }
      for (let i = 0; i < PERSONS; i++) {
        const id = randomUUID();
        await tx.execute(sql`
          INSERT INTO resources(id, event_id, resource_type, visibility, owner_user_id)
          VALUES (${id}, ${eventId}, 'person', ${i % 5 === 0 ? 'RESTRICTED' : 'EVENT'}, ${actors[i % COUNT]!.id})
        `);
        await tx.execute(sql`
          INSERT INTO persons(id, identifier, display_name)
          VALUES (${id}, ${'LOAD-P-' + i}, ${'Synthetic person ' + i})
        `);
      }
    });

    await db.execute(sql`ANALYZE`);

    const ttl = 7200;
    const now = new Date();
    const expiry = new Date(now.getTime() + ttl * 1000);
    // Seed opaque sessions only in the empty, dedicated Redis instance. No
    // production credentials or login-rate-limit bypass is exposed by the API.
    for (const actor of actors) {
      const result = await redis
        .multi()
        .set(
          'cyris:session:' + actor.token,
          JSON.stringify({
            id: actor.token,
            userId: actor.id,
            createdAt: now.toISOString(),
            expiresAt: expiry.toISOString(),
          }),
          'EX',
          ttl
        )
        .sadd('cyris:user_sessions:' + actor.id, actor.token)
        .expire('cyris:user_sessions:' + actor.id, ttl)
        .exec();
      if (!result || result.some(([error]) => error)) {
        throw Error('Fixture session creation failed');
      }
    }

    await writeFile(
      output,
      JSON.stringify({
        kind: 'cyris-isolated-load-v1',
        eventId,
        eventName,
        foreignEventId,
        expiresAt: expiry.toISOString(),
        counts: { users: COUNT, tasks: TASKS, persons: PERSONS },
        actors: actors.map(({ id, token }) => ({ id, token })),
      }),
      { mode: 0o600, flag: 'wx' }
    );
    console.log('Created isolated benchmark fixture: 200 users, 1000 tasks, 1500 people.');
  } finally {
    redis.disconnect();
    await closeDatabaseConnection();
  }
}

main().catch(() => {
  console.error(
    'Benchmark fixture failed; inspect dedicated environment and recreate it before retrying. No cleanup or production operation was attempted.'
  );
  process.exitCode = 1;
});
