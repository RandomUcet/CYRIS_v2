import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import * as http from 'node:http';
import * as net from 'node:net';
import { describe, it, after } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import {
  Body,
  type CanActivate,
  Controller,
  type ExecutionContext,
  ForbiddenException,
  Get,
  HttpStatus,
  Inject,
  Injectable,
  Module,
  Post,
  Query,
  Res,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR, NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { FastifyReply } from 'fastify';
import { eq, sql } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { DocumentQueryFiltersSchema } from '@cyris/contracts';
import {
  closeDatabaseConnection,
  getDatabasePoolMetrics,
  getDbClient,
  isSafeCancellableReadSql,
  resetDatabasePoolMetrics,
  users,
  type CyrisDatabase,
} from '@cyris/db';
import { permitsWriteOrigin } from '../../http-origin-policy.js';
import { ZodExceptionFilter } from '../filters/zod-exception.filter.js';
import { AuthGuard } from '../../modules/auth/guards/auth.guard.js';
import { SessionService } from '../../modules/auth/session.service.js';
import { ViewAsService } from '../../modules/auth/view-as.service.js';
import { buildInteractiveRedisOptions, QueueService } from '../../modules/queue/queue.service.js';
import type { DatabaseService } from '../../modules/database/database.service.js';
import {
  HttpAdmissionController,
  HttpLifecycleInterceptor,
  OverloadExceptionFilter,
  getCurrentReadAbortSignal,
  getOverloadDiagnosticsSnapshot,
  getRequestContext,
  isHealthProbePath,
  registerHttpLifecycleHooks,
  resetRedisSessionUnavailableCount,
  runInNonCancellableTransactionContext,
  type HttpAdmissionConfig,
} from './index.js';

const TRUSTED_ORIGIN = 'https://cyris.example.test';
const DATABASE_URL = process.env.CYRIS_TEST_DATABASE_URL || process.env.DATABASE_URL;
const REDIS_URL = process.env.CYRIS_TEST_REDIS_URL || process.env.REDIS_URL || 'redis://localhost:6379/7';

function isLocalIsolatedDb(): boolean {
  if (process.env.CYRIS_TEST_DATABASE_ISOLATED !== 'true' || !DATABASE_URL) return false;
  try {
    const parsed = new URL(DATABASE_URL);
    return ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname);
  } catch {
    return false;
  }
}

const DB_TOKEN = Symbol('TEST_DB');
const STATS_TOKEN = Symbol('TEST_STATS');
const AUTH_GUARD_TOKEN = Symbol('TEST_AUTH_GUARD');

@Injectable()
class BoundAuthGuard implements CanActivate {
  constructor(@Inject(AUTH_GUARD_TOKEN) private readonly inner: AuthGuard) {}

  canActivate(context: ExecutionContext): Promise<boolean> {
    return this.inner.canActivate(context);
  }
}

interface ControllerStats {
  slowReadStarts: number;
  slowReadCompletions: number;
  slowReadAborts: number;
  mutationStarts: number;
  mutationCommits: number;
  mutationStartedWaiters: Array<() => void>;
  slowReadStartedWaiters: Array<() => void>;
}

function createStats(): ControllerStats {
  return {
    slowReadStarts: 0,
    slowReadCompletions: 0,
    slowReadAborts: 0,
    mutationStarts: 0,
    mutationCommits: 0,
    mutationStartedWaiters: [],
    slowReadStartedWaiters: [],
  };
}

@Controller()
class OverloadTestController {
  constructor(
    @Inject(DB_TOKEN) private readonly db: CyrisDatabase,
    @Inject(STATS_TOKEN) private readonly stats: ControllerStats
  ) {}

  @Get('health')
  health() {
    return { status: 'ok', service: 'cyris-api-test', timestamp: new Date().toISOString() };
  }

  @Get('health/ready')
  async ready() {
    await this.db.execute(sql`SELECT 1 as ok`);
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      runtime: getOverloadDiagnosticsSnapshot(),
    };
  }

  @Get('test/fast-read')
  async fastRead() {
    const ctx = getRequestContext();
    await this.db.execute(sql`SELECT 1 as alive`);
    return {
      ok: true,
      hasContext: Boolean(ctx),
      isReadOnly: ctx?.isReadOnly ?? false,
    };
  }

  @Get('test/slow-read')
  async slowRead(@Query('delaySec') delaySecRaw?: string) {
    const delaySec = Math.max(0.05, Math.min(5, Number(delaySecRaw ?? '0.5') || 0.5));
    this.stats.slowReadStarts += 1;
    while (this.stats.slowReadStartedWaiters.length > 0) {
      this.stats.slowReadStartedWaiters.shift()!();
    }

    try {
      await this.db.execute(sql`SELECT pg_sleep(${delaySec}) as slept`);
      this.stats.slowReadCompletions += 1;
      return { ok: true, delaySec };
    } catch (err) {
      this.stats.slowReadAborts += 1;
      throw err;
    }
  }

  @Get('test/zod-error')
  zodError(@Query('limit') limitRaw?: string) {
    return DocumentQueryFiltersSchema.parse({ limit: limitRaw });
  }

  @Get('test/forbidden')
  forbidden() {
    throw new ForbiddenException('Access denied');
  }

  @UseGuards(BoundAuthGuard)
  @Get('test/protected')
  protectedRoute() {
    return { authenticated: true };
  }

  @Post('test/mutation-commit')
  async mutationCommit(
    @Body() body: { userId: string; email: string; initialName: string; committedName: string; sleepSec?: number },
    @Res({ passthrough: true }) _reply: FastifyReply
  ) {
    this.stats.mutationStarts += 1;
    const sleepSec = Math.max(0.05, Math.min(2, body.sleepSec ?? 0.35));

    await this.db.transaction(async (tx) => {
      await tx.insert(users).values({
        id: body.userId,
        email: body.email,
        displayName: body.initialName,
        status: 'ACTIVE',
      });

      while (this.stats.mutationStartedWaiters.length > 0) {
        this.stats.mutationStartedWaiters.shift()!();
      }

      // Hold the transaction open while the client forcibly drops the TCP socket.
      await tx.execute(sql`SELECT pg_sleep(${sleepSec})`);

      await tx
        .update(users)
        .set({ displayName: body.committedName })
        .where(eq(users.id, body.userId));
    });

    this.stats.mutationCommits += 1;
    return { committed: true, userId: body.userId };
  }
}

interface TestServerHarness {
  app: NestFastifyApplication;
  baseUrl: string;
  admission: HttpAdmissionController;
  stats: ControllerStats;
  db: CyrisDatabase;
  redis: Redis;
  sessionService: SessionService;
  close: () => Promise<void>;
}

async function createTestHarness(options: {
  admissionConfig: Partial<HttpAdmissionConfig>;
  statementTimeoutMs?: number;
  redisUrl?: string;
  redisClient?: Redis;
}): Promise<TestServerHarness> {
  await closeDatabaseConnection();
  resetRedisSessionUnavailableCount();

  const db = getDbClient({
    url: DATABASE_URL!,
    max: 20,
    statementTimeoutMs: options.statementTimeoutMs ?? 15_000,
    getReadAbortSignal: getCurrentReadAbortSignal,
    runInTransactionContext: runInNonCancellableTransactionContext,
  });
  resetDatabasePoolMetrics();

  const redis =
    options.redisClient ?? new Redis(buildInteractiveRedisOptions(options.redisUrl ?? REDIS_URL));
  redis.on('error', () => undefined);

  const queueStub = {
    client: redis,
    interactiveClient: redis,
  } as unknown as QueueService;
  const dbServiceStub = { client: db } as unknown as DatabaseService;
  const sessionService = new SessionService(queueStub, dbServiceStub);
  const viewAsStub = { async apply() {} } as unknown as ViewAsService;
  const stats = createStats();

  @Module({
    controllers: [OverloadTestController],
    providers: [
      { provide: DB_TOKEN, useValue: db },
      { provide: STATS_TOKEN, useValue: stats },
      { provide: SessionService, useValue: sessionService },
      { provide: ViewAsService, useValue: viewAsStub },
      { provide: AUTH_GUARD_TOKEN, useValue: new AuthGuard(sessionService, viewAsStub) },
      BoundAuthGuard,
      { provide: APP_FILTER, useClass: ZodExceptionFilter },
      { provide: APP_FILTER, useClass: OverloadExceptionFilter },
      { provide: APP_INTERCEPTOR, useClass: HttpLifecycleInterceptor },
    ],
  })
  class TestAppModule {}

  const app = await NestFactory.create<NestFastifyApplication>(
    TestAppModule,
    new FastifyAdapter({ logger: false }),
    { logger: false }
  );

  const fastifyInstance = app.getHttpAdapter().getInstance();

  // Exact production hook ordering: #95 origin guard FIRST, lifecycle/admission hooks SECOND.
  fastifyInstance.addHook('onRequest', async (request, reply) => {
    if (!permitsWriteOrigin(request.method, request.headers, TRUSTED_ORIGIN)) {
      return reply.code(403).send({ statusCode: 403, message: 'Request origin is not allowed' });
    }
  });

  const admission = registerHttpLifecycleHooks(fastifyInstance, {
    admissionConfig: options.admissionConfig,
  });

  await app.listen(0, '127.0.0.1');
  const addr = fastifyInstance.server.address() as net.AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    app,
    baseUrl,
    admission,
    stats,
    db,
    redis,
    sessionService,
    close: async () => {
      await app.close();
      if (!options.redisClient) {
        redis.disconnect();
      }
      await closeDatabaseConnection();
    },
  };
}

async function waitUntil(predicate: () => boolean, timeoutMs = 4000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await delay(10);
  }
  assert.fail(`Condition not satisfied within ${timeoutMs}ms`);
}

describe('AG-PERF-03 Overload & SQL Read-Cancel Guard Unit Tests', () => {
  it('only classifies pure SELECT / read-only CTE SQL statements as cancellable', () => {
    assert.equal(isSafeCancellableReadSql('SELECT * FROM users WHERE id = $1'), true);
    assert.equal(isSafeCancellableReadSql('  /* trace */ -- comment\nSELECT 1'), true);
    assert.equal(isSafeCancellableReadSql('WITH active AS (SELECT id, created_at, updated_at FROM users) SELECT * FROM active'), true);

    assert.equal(isSafeCancellableReadSql('INSERT INTO users (id) VALUES ($1)'), false);
    assert.equal(isSafeCancellableReadSql('UPDATE users SET display_name = $1'), false);
    assert.equal(isSafeCancellableReadSql('DELETE FROM users WHERE id = $1'), false);
    assert.equal(isSafeCancellableReadSql('WITH moved AS (DELETE FROM tasks RETURNING *) SELECT * FROM moved'), false);
    assert.equal(isSafeCancellableReadSql('WITH ins AS (INSERT INTO audit_events VALUES ($1) RETURNING id) SELECT * FROM ins'), false);
    assert.equal(isSafeCancellableReadSql('TRUNCATE TABLE tasks'), false);
    assert.equal(isSafeCancellableReadSql('LOCK TABLE users IN ACCESS EXCLUSIVE MODE'), false);
  });

  it('exempts exact /health and /health/ready paths only', () => {
    assert.equal(isHealthProbePath('/health'), true);
    assert.equal(isHealthProbePath('/health/'), true);
    assert.equal(isHealthProbePath('/health?check=1'), true);
    assert.equal(isHealthProbePath('/health/ready'), true);
    assert.equal(isHealthProbePath('/health/ready?verbose=1'), true);
    assert.equal(isHealthProbePath('/health/other'), false);
    assert.equal(isHealthProbePath('/admin/health'), false);
    assert.equal(isHealthProbePath('/events'), false);
  });

  it('enforces bounded concurrency, FIFO promotion, immediate queue-abort, and queue_timeout shedding', async () => {
    const controller = new HttpAdmissionController({
      maxConcurrent: 1,
      maxQueued: 2,
      maxQueueWaitMs: 120,
      retryAfterSeconds: 2,
    });

    const s1 = new AbortController();
    const a1 = await controller.acquire(true, s1.signal);
    assert.equal(a1.status, 'admitted');

    // Queue waiter 2 (will be aborted before slot opens)
    const s2 = new AbortController();
    const p2 = controller.acquire(true, s2.signal);

    // Queue waiter 3 (will be promoted FIFO once a1 releases)
    const s3 = new AbortController();
    const p3 = controller.acquire(false, s3.signal);

    // Waiter 4 exceeds maxQueued=2 -> immediate queue_full 503 shed
    const s4 = new AbortController();
    const a4 = await controller.acquire(true, s4.signal);
    assert.equal(a4.status, 'shed');
    assert.equal(a4.reason, 'queue_full');
    assert.equal(a4.retryAfterSeconds, 2);
    assert.equal(controller.getMetrics().shedQueueFullTotal, 1);
    assert.equal(controller.getMetrics().shedQueueTimeoutTotal, 0);

    // Abort waiter 2 while queued -> immediately dequeued
    s2.abort();
    const a2 = await p2;
    assert.equal(a2.status, 'aborted');

    // Release a1 -> waiter 3 promoted immediately
    a1.release();
    const a3 = await p3;
    assert.equal(a3.status, 'admitted');
    assert.equal(controller.getMetrics().inFlightMutations, 1);

    // Queue waiter 5 -> expires after maxQueueWaitMs=120 -> queue_timeout 503 shed
    const s5 = new AbortController();
    const a5 = await controller.acquire(true, s5.signal);
    assert.equal(a5.status, 'shed');
    assert.equal(a5.reason, 'queue_timeout');

    a3.release();
    const finalMetrics = controller.getMetrics();
    assert.equal(finalMetrics.inFlightTotal, 0);
    assert.equal(finalMetrics.queued, 0);
    assert.equal(finalMetrics.abortedInQueueTotal, 1);
    assert.equal(finalMetrics.shedOverloadTotal, 2);
    assert.equal(finalMetrics.shedQueueFullTotal, 1);
    assert.equal(finalMetrics.shedQueueTimeoutTotal, 1);
    assert.equal(finalMetrics.completedTotal, 2);

    controller.resetCounters();
    const resetMetrics = controller.getMetrics();
    assert.equal(resetMetrics.shedOverloadTotal, 0);
    assert.equal(resetMetrics.shedQueueFullTotal, 0);
    assert.equal(resetMetrics.shedQueueTimeoutTotal, 0);
    assert.equal(resetMetrics.abortedInQueueTotal, 0);
    assert.equal(resetMetrics.completedTotal, 0);
  });
});

describe('AG-PERF-03 Overload / Queue Resilience & HTTP Lifecycle', { skip: !isLocalIsolatedDb() }, () => {
  const createdUserIds: string[] = [];
  const createdSessionTokens: string[] = [];

  after(async () => {
    try {
      const cleanupDb = getDbClient({ url: DATABASE_URL!, max: 2 });
      for (const id of createdUserIds) {
        await cleanupDb.delete(users).where(eq(users.id, id));
      }
    } finally {
      await closeDatabaseConnection();
    }
    if (createdSessionTokens.length > 0) {
      const cleanupRedis = new Redis(buildInteractiveRedisOptions(REDIS_URL));
      cleanupRedis.on('error', () => undefined);
      try {
        for (const token of createdSessionTokens) {
          await cleanupRedis.del(`cyris:session:${token}`);
        }
      } finally {
        cleanupRedis.disconnect();
      }
    }
  });

  it('cancels queued reads immediately on client disconnect and cancels active PG read queries cleanly', async (t) => {
    const harness = await createTestHarness({
      admissionConfig: {
        maxConcurrent: 2,
        maxQueued: 8,
        maxQueueWaitMs: 4000,
        retryAfterSeconds: 2,
      },
    });

    const testBodyStart = Date.now();
    try {
      // 1. Occupy both active slots with slow PostgreSQL reads
      const activeAbort1 = new AbortController();
      const active1Promise = fetch(`${harness.baseUrl}/test/slow-read?delaySec=2.5`, {
        signal: activeAbort1.signal,
      }).catch((err) => ({ aborted: true, err }));

      const active2Promise = fetch(`${harness.baseUrl}/test/slow-read?delaySec=0.45`);

      await waitUntil(() => harness.stats.slowReadStarts === 2);
      assert.equal(harness.admission.getMetrics().inFlightTotal, 2);

      // 2. Queue 4 additional reads behind the active slots
      const queuedControllers = Array.from({ length: 4 }, () => new AbortController());
      const queuedPromises = queuedControllers.map((ctrl) =>
        fetch(`${harness.baseUrl}/test/slow-read?delaySec=0.5`, { signal: ctrl.signal }).catch(
          (err) => ({ aborted: true, err })
        )
      );

      await waitUntil(() => harness.admission.getMetrics().queued === 4);

      // 3. Disconnect all 4 queued clients BEFORE they are admitted
      const queueAbortStart = Date.now();
      for (const ctrl of queuedControllers) {
        ctrl.abort();
      }
      await Promise.all(queuedPromises);
      await waitUntil(() => harness.admission.getMetrics().queued === 0);
      const queueAbortElapsedMs = Date.now() - queueAbortStart;

      const afterQueueAbort = harness.admission.getMetrics();
      assert.equal(afterQueueAbort.queued, 0, 'Queued requests must be dequeued immediately on disconnect');
      assert.equal(afterQueueAbort.abortedInQueueTotal, 4, 'All 4 disconnected queued requests recorded');
      assert.equal(
        harness.stats.slowReadStarts,
        2,
        'NONE of the 4 disconnected queued requests may execute controller or DB queries'
      );
      assert.ok(queueAbortElapsedMs < 500, `Queued disconnect cleanup took ${queueAbortElapsedMs}ms`);

      // 4. Disconnect active read #1 mid-pg_sleep(2.5) and verify PostgreSQL cancels it promptly
      const activeAbortStart = Date.now();
      activeAbort1.abort();
      await active1Promise;

      await waitUntil(() => getDatabasePoolMetrics().cancelledReadsTotal >= 1, 2000);
      const activeCancelElapsedMs = Date.now() - activeAbortStart;

      assert.ok(
        activeCancelElapsedMs < 1200,
        `Active PG read (2500ms sleep) should cancel fast on disconnect, took ${activeCancelElapsedMs}ms`
      );

      // 5. Healthy active read #2 completes normally with HTTP 200
      const active2Res = await active2Promise;
      assert.equal(active2Res.status, 200);
      assert.equal(harness.stats.slowReadCompletions, 1);
      assert.equal(harness.stats.slowReadStarts, 2, 'Still zero zombie queued starts');

      // 6. Verify clean recovery to zero in-flight / zero queued
      await waitUntil(
        () =>
          harness.admission.getMetrics().inFlightTotal === 0 &&
          getDatabasePoolMetrics().inFlightQueries === 0
      );

      const postMetrics = harness.admission.getMetrics();
      const dbMetrics = getDatabasePoolMetrics();
      assert.equal(postMetrics.inFlightTotal, 0);
      assert.equal(postMetrics.queued, 0);
      assert.ok(postMetrics.disconnectedInFlightTotal >= 1);
      assert.equal(dbMetrics.inFlightQueries, 0);
      assert.ok(dbMetrics.cancelledReadsTotal >= 1);

      const recoveryStart = Date.now();
      const recoveryRes = await fetch(`${harness.baseUrl}/test/fast-read`);
      const recoveryLatencyMs = Date.now() - recoveryStart;
      assert.equal(recoveryRes.status, 200);
      const recoveryBody = (await recoveryRes.json()) as { ok: boolean; hasContext: boolean };
      assert.equal(recoveryBody.ok, true);
      assert.equal(recoveryBody.hasContext, true);
      assert.ok(recoveryLatencyMs < 300, `Post-disconnect recovery latency was ${recoveryLatencyMs}ms`);
      t.diagnostic(
        `disconnect test: queueAbortMs=${queueAbortElapsedMs} activeCancelMs=${activeCancelElapsedMs} recoveryMs=${recoveryLatencyMs} bodyMs=${Date.now() - testBodyStart}`
      );
    } finally {
      const closeStart = Date.now();
      await harness.close();
      t.diagnostic(`disconnect test closeMs=${Date.now() - closeStart}`);
    }
  });

  it('sheds excess load with honest HTTP 503 + Retry-After under saturation while keeping /health live', async () => {
    const harness = await createTestHarness({
      admissionConfig: {
        maxConcurrent: 4,
        maxQueued: 4,
        maxQueueWaitMs: 350,
        retryAfterSeconds: 2,
      },
    });

    try {
      const burstStart = Date.now();
      const burstPromises = Array.from({ length: 32 }, () =>
        fetch(`${harness.baseUrl}/test/slow-read?delaySec=0.6`)
      );

      // Probe /health and /health/ready right in the middle of peak saturation!
      await waitUntil(() => harness.admission.getMetrics().inFlightTotal === 4);
      const [healthRes, readyRes] = await Promise.all([
        fetch(`${harness.baseUrl}/health`),
        fetch(`${harness.baseUrl}/health/ready`),
      ]);

      assert.equal(healthRes.status, 200, '/health must NEVER be shed during overload');
      assert.equal(readyRes.status, 200, '/health/ready must NEVER be shed during overload');
      const readyBody = (await readyRes.json()) as {
        status: string;
        runtime: { http: { inFlightTotal: number; maxConcurrent: number }; db: { poolMax: number } };
      };
      assert.equal(readyBody.status, 'ok');
      assert.equal(readyBody.runtime.http.maxConcurrent, 4);
      assert.equal(readyBody.runtime.db.poolMax, 20);

      const responses = await Promise.all(burstPromises);
      const burstElapsedMs = Date.now() - burstStart;

      const statusCounts = new Map<number, number>();
      let retryAfterHeaderCount = 0;

      for (const res of responses) {
        statusCounts.set(res.status, (statusCounts.get(res.status) ?? 0) + 1);
        if (res.status === 503) {
          assert.equal(res.headers.get('retry-after'), '2');
          retryAfterHeaderCount += 1;
          const body = (await res.json()) as { statusCode: number; error: string; message: string };
          assert.equal(body.statusCode, 503);
          assert.equal(body.error, 'Service Unavailable');
          assert.match(body.message, /overloaded/i);
        }
      }

      const okCount = statusCounts.get(200) ?? 0;
      const shedCount = statusCounts.get(503) ?? 0;
      const error500Count = statusCounts.get(500) ?? 0;

      assert.equal(okCount, 4, `Expected 4 admitted 200s, got ${okCount}`);
      assert.equal(shedCount, 28, `Expected 28 honest 503s, got ${shedCount}`);
      assert.equal(retryAfterHeaderCount, 28);
      assert.equal(error500Count, 0, 'Zero HTTP 500s allowed under saturation');
      assert.ok(burstElapsedMs < 2000, `Bounded burst must fail fast (<2000ms), took ${burstElapsedMs}ms`);

      await waitUntil(
        () =>
          harness.admission.getMetrics().inFlightTotal === 0 &&
          harness.admission.getMetrics().queued === 0 &&
          getDatabasePoolMetrics().inFlightQueries === 0
      );

      const metrics = harness.admission.getMetrics();
      assert.equal(metrics.peakInFlight, 4);
      assert.equal(metrics.shedOverloadTotal, 28);
      assert.equal(metrics.inFlightTotal, 0);
      assert.equal(metrics.queued, 0);

      // Immediate recovery check
      const afterRes = await fetch(`${harness.baseUrl}/test/fast-read`);
      assert.equal(afterRes.status, 200);
    } finally {
      await harness.close();
    }
  });

  it('maps bounded PostgreSQL statement_timeout to honest HTTP 503 while preserving Zod 400 and 403 errors', async () => {
    const harness = await createTestHarness({
      admissionConfig: { maxConcurrent: 8, maxQueued: 8, maxQueueWaitMs: 1500 },
      statementTimeoutMs: 400,
    });

    try {
      // 1. Runaway SQL query exceeding 400ms statement_timeout returns honest HTTP 503 + Retry-After
      const started = Date.now();
      const timeoutRes = await fetch(`${harness.baseUrl}/test/slow-read?delaySec=2.0`);
      const elapsedMs = Date.now() - started;

      assert.equal(timeoutRes.status, 503);
      assert.equal(timeoutRes.headers.get('retry-after'), '2');
      assert.ok(elapsedMs < 1500, `Expected bounded statement_timeout (~400ms), took ${elapsedMs}ms`);
      const timeoutBody = (await timeoutRes.json()) as { statusCode: number; error: string };
      assert.equal(timeoutBody.statusCode, 503);
      assert.equal(timeoutBody.error, 'Service Unavailable');
      assert.equal(getDatabasePoolMetrics().timedOutQueriesTotal, 1);

      // 2. ZodError still maps to 400 Bad Request via ZodExceptionFilter (not shadowed!)
      const zodRes = await fetch(`${harness.baseUrl}/test/zod-error?limit=not-a-number`);
      assert.equal(zodRes.status, 400);
      const zodBody = (await zodRes.json()) as { statusCode: number; message: string; issues: unknown[] };
      assert.equal(zodBody.statusCode, 400);
      assert.equal(zodBody.message, 'Validation failed');
      assert.ok(Array.isArray(zodBody.issues) && zodBody.issues.length > 0);

      // 3. Security 403 Forbidden is never swallowed
      const forbiddenRes = await fetch(`${harness.baseUrl}/test/forbidden`);
      assert.equal(forbiddenRes.status, 403);

      await waitUntil(
        () =>
          harness.admission.getMetrics().inFlightTotal === 0 &&
          getDatabasePoolMetrics().inFlightQueries === 0
      );
    } finally {
      await harness.close();
    }
  });

  it('fails closed with honest HTTP 503 (never 500 or fail-open) on Redis timeout/outage while keeping valid/invalid 401 intact', async () => {
    // Part A: Healthy Redis verifies valid session (200) and invalid/missing tokens (401)
    const userId = randomUUID();
    createdUserIds.push(userId);
    const healthyHarness = await createTestHarness({
      admissionConfig: { maxConcurrent: 8, maxQueued: 8, maxQueueWaitMs: 1500 },
      redisUrl: REDIS_URL,
    });

    let validToken: string;
    try {
      await healthyHarness.db.insert(users).values({
        id: userId,
        email: `overload-auth-${userId}@test.invalid`,
        displayName: 'Overload Auth Test',
        status: 'ACTIVE',
      });
      validToken = await healthyHarness.sessionService.createSession(userId, 120);
      createdSessionTokens.push(validToken);

      const okRes = await fetch(`${healthyHarness.baseUrl}/test/protected`, {
        headers: { Authorization: `Bearer ${validToken}` },
      });
      assert.equal(okRes.status, 200, `Expected 200 on protected route, got ${okRes.status}: ${await okRes.text()}`);

      const missingRes = await fetch(`${healthyHarness.baseUrl}/test/protected`);
      assert.equal(missingRes.status, 401);

      const invalidRes = await fetch(`${healthyHarness.baseUrl}/test/protected`, {
        headers: { Authorization: 'Bearer nonexistent-token-value' },
      });
      assert.equal(invalidRes.status, 401);
    } finally {
      await healthyHarness.close();
    }

    // Part B: Hanging TCP Redis blackhole (accepts connection, never replies -> 2000ms commandTimeout)
    const openSockets = new Set<net.Socket>();
    const blackhole = net.createServer((socket) => {
      openSockets.add(socket);
      socket.on('close', () => openSockets.delete(socket));
    });
    await new Promise<void>((resolve) => blackhole.listen(0, '127.0.0.1', resolve));
    const blackholePort = (blackhole.address() as net.AddressInfo).port;
    const hangingRedis = new Redis(buildInteractiveRedisOptions(`redis://127.0.0.1:${blackholePort}`));
    hangingRedis.on('error', () => undefined);

    const blackholeHarness = await createTestHarness({
      admissionConfig: { maxConcurrent: 8, maxQueued: 8, maxQueueWaitMs: 1500 },
      redisClient: hangingRedis,
    });

    try {
      const started = Date.now();
      const timeoutRes = await fetch(`${blackholeHarness.baseUrl}/test/protected`, {
        headers: { Authorization: `Bearer ${validToken}` },
      });
      const elapsedMs = Date.now() - started;

      assert.equal(
        timeoutRes.status,
        HttpStatus.SERVICE_UNAVAILABLE,
        `Hanging Redis must fail closed with honest 503 (never 500 or 200), got ${timeoutRes.status}`
      );
      assert.ok(
        elapsedMs >= 1500 && elapsedMs < 3500,
        `Expected fail-closed timeout bounded near 2000ms, took ${elapsedMs}ms`
      );
      assert.ok(
        getOverloadDiagnosticsSnapshot().redis.sessionUnavailableTotal >= 1,
        'Redis session unavailability counter should increment'
      );
    } finally {
      hangingRedis.disconnect();
      for (const s of openSockets) s.destroy();
      await new Promise<void>((resolve) => blackhole.close(() => resolve()));
      await blackholeHarness.close();
    }

    // Part C: Unreachable dead-port Redis fails closed fast with ServiceUnavailableException (503)
    const deadRedis = new Redis(buildInteractiveRedisOptions('redis://127.0.0.1:1'));
    deadRedis.on('error', () => undefined);
    const deadHarness = await createTestHarness({
      admissionConfig: { maxConcurrent: 8, maxQueued: 8, maxQueueWaitMs: 1500 },
      redisClient: deadRedis,
    });

    try {
      const started = Date.now();
      const deadRes = await fetch(`${deadHarness.baseUrl}/test/protected`, {
        headers: { Authorization: `Bearer ${validToken}` },
      });
      const elapsedMs = Date.now() - started;
      assert.equal(deadRes.status, 503);
      assert.ok(elapsedMs < 2500, `Dead Redis must fail fast (<2500ms), took ${elapsedMs}ms`);

      await assert.rejects(
        deadHarness.sessionService.createSession(userId, 60),
        ServiceUnavailableException
      );
      await assert.rejects(
        deadHarness.sessionService.revokeSession(validToken),
        ServiceUnavailableException
      );
    } finally {
      deadRedis.disconnect();
      await deadHarness.close();
    }
  });

  it('never terminates an active POST mutation mid-commit when the client drops the socket', async () => {
    const harness = await createTestHarness({
      admissionConfig: { maxConcurrent: 4, maxQueued: 4, maxQueueWaitMs: 1500 },
    });

    const userId = randomUUID();
    createdUserIds.push(userId);
    const email = `mutation-safe-${userId}@test.invalid`;

    try {
      const mutationEntered = new Promise<void>((resolve) => {
        harness.stats.mutationStartedWaiters.push(resolve);
      });

      const payload = JSON.stringify({
        userId,
        email,
        initialName: 'In-Flight Before Commit',
        committedName: 'Committed Intact After Client Drop',
        sleepSec: 0.35,
      });

      const url = new URL(`${harness.baseUrl}/test/mutation-commit`);
      const req = http.request({
        hostname: url.hostname,
        port: Number(url.port),
        path: url.pathname,
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(payload),
          origin: TRUSTED_ORIGIN,
        },
      });
      req.on('error', () => undefined);
      req.write(payload);
      req.end();

      // Wait until the server has entered db.transaction and inserted the row
      await mutationEntered;
      assert.equal(harness.admission.getMetrics().inFlightMutations, 1);

      // Forcibly destroy the client TCP socket mid-transaction BEFORE commit!
      req.destroy();

      // Wait until the server commits the transaction and cleanly releases the admission slot
      await waitUntil(() => harness.stats.mutationCommits === 1, 3000);
      await waitUntil(
        () =>
          harness.admission.getMetrics().inFlightTotal === 0 &&
          harness.admission.getMetrics().inFlightMutations === 0 &&
          getDatabasePoolMetrics().inFlightTransactions === 0 &&
          getDatabasePoolMetrics().inFlightQueries === 0,
        2000
      );

      // Verify in PostgreSQL that the full transaction committed atomically!
      const [row] = await harness.db.select().from(users).where(eq(users.id, userId)).limit(1);
      assert.ok(row, 'Committed user row MUST exist in PostgreSQL despite mid-flight client disconnect');
      assert.equal(
        row.displayName,
        'Committed Intact After Client Drop',
        'Post-sleep UPDATE inside the transaction MUST have committed intact'
      );
      assert.equal(
        getDatabasePoolMetrics().cancelledReadsTotal,
        0,
        'Active mutation transaction must NEVER trigger read query cancellation'
      );
    } finally {
      await harness.close();
    }
  });

  it('preserves #95 write-origin policy (403) even when admission slots are saturated, and recovers cleanly', async () => {
    const harness = await createTestHarness({
      admissionConfig: { maxConcurrent: 2, maxQueued: 0, maxQueueWaitMs: 300 },
    });

    try {
      // Saturate both admission slots (maxQueued=0 so normal excess requests would be shed with 503)
      const slow1 = fetch(`${harness.baseUrl}/test/slow-read?delaySec=0.45`);
      const slow2 = fetch(`${harness.baseUrl}/test/slow-read?delaySec=0.45`);
      await waitUntil(() => harness.stats.slowReadStarts === 2);

      // Normal excess read IS shed with 503
      const shedRead = await fetch(`${harness.baseUrl}/test/fast-read`);
      assert.equal(shedRead.status, 503);

      // Cross-origin POST MUST STILL BE REJECTED WITH 403 (never masked by 503!)
      const evilOriginRes = await fetch(`${harness.baseUrl}/test/mutation-commit`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'https://evil.example.invalid',
        },
        body: JSON.stringify({ userId: randomUUID(), email: 'x@test.invalid', initialName: 'a', committedName: 'b' }),
      });
      assert.equal(evilOriginRes.status, 403, 'Cross-origin write must return 403 even under overload');

      const crossSiteRes = await fetch(`${harness.baseUrl}/test/mutation-commit`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'sec-fetch-site': 'cross-site',
        },
        body: JSON.stringify({ userId: randomUUID(), email: 'x@test.invalid', initialName: 'a', committedName: 'b' }),
      });
      assert.equal(crossSiteRes.status, 403, 'Cross-site write must return 403 even under overload');
      assert.equal(harness.stats.mutationStarts, 0, 'Rejected cross-origin writes must never enter controller');

      const [r1, r2] = await Promise.all([slow1, slow2]);
      assert.equal(r1.status, 200);
      assert.equal(r2.status, 200);

      // Clean automatic recovery: zero stuck counters and 10 consecutive healthy reads
      await waitUntil(
        () =>
          harness.admission.getMetrics().inFlightTotal === 0 &&
          harness.admission.getMetrics().queued === 0 &&
          getDatabasePoolMetrics().inFlightQueries === 0
      );

      for (let i = 0; i < 10; i++) {
        const res = await fetch(`${harness.baseUrl}/test/fast-read`);
        assert.equal(res.status, 200);
      }

      const finalHttp = harness.admission.getMetrics();
      const finalDb = getDatabasePoolMetrics();
      assert.equal(finalHttp.inFlightTotal, 0);
      assert.equal(finalHttp.inFlightReads, 0);
      assert.equal(finalHttp.inFlightMutations, 0);
      assert.equal(finalHttp.queued, 0);
      assert.equal(finalDb.inFlightQueries, 0);
      assert.equal(finalDb.inFlightTransactions, 0);
    } finally {
      await harness.close();
    }
  });
});
