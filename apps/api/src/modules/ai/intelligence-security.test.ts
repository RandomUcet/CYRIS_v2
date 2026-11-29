import 'reflect-metadata';
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import * as net from 'node:net';
import {
  Controller,
  ForbiddenException,
  Get,
  HttpException,
  HttpStatus,
  Module,
  Query,
  ServiceUnavailableException,
} from '@nestjs/common';
import { APP_FILTER, NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { inArray } from 'drizzle-orm';
import { Redis } from 'ioredis';
import {
  closeDatabaseConnection,
  eventMemberships,
  events,
  getDbClient,
  roleAssignments,
  rolePermissions,
  roles,
  users,
} from '@cyris/db';
import { Permissions, PermissionScopes } from '@cyris/shared';
import { DocumentQueryFiltersSchema } from '@cyris/contracts';
import { ZodExceptionFilter } from '../../common/filters/zod-exception.filter.js';
import { IntelligenceController } from './intelligence.controller.js';
import {
  WRITING_ASSIST_RATE_LIMIT,
  WritingAssistService,
} from './services/writing-assist.service.js';
import type { AIGatewayService } from './ai-gateway.service.js';
import type { CaseSummarizationService } from './services/case-summarization.service.js';
import type { CatchMeUpService } from './services/catch-me-up.service.js';
import type { TimelineExplainService } from './services/timeline-explain.service.js';
import { AuthorizationService } from '../authorization/authorization.service.js';
import { RateLimitService } from '../auth/rate-limit.service.js';
import {
  buildBullMqRedisOptions,
  buildInteractiveRedisOptions,
  parseRedisConnectionOptions,
  QueueService,
} from '../queue/queue.service.js';
import type { ConfigService } from '../config/config.service.js';
import type { DatabaseService } from '../database/database.service.js';

function getLocalDatabaseUrl(): string | null {
  const url = process.env.CYRIS_TEST_DATABASE_URL || process.env.DATABASE_URL;
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (!['localhost', '127.0.0.1', '::1'].includes(parsed.hostname)) return null;
    return url;
  } catch {
    return null;
  }
}

async function waitForRedisReady(client: Redis): Promise<void> {
  if (client.status === 'ready') return;
  await new Promise<void>((resolve, reject) => {
    const onReady = () => {
      client.off('error', onError);
      resolve();
    };
    const onError = (err: Error) => {
      client.off('ready', onReady);
      reject(err);
    };
    client.once('ready', onReady);
    client.once('error', onError);
  });
}

describe('Redis Connection Options & RateLimitService Security', () => {
  it('parses username, URL-decoded password, db index, TLS, and separates BullMQ vs fail-fast interactive options', () => {
    const parsed = parseRedisConnectionOptions('rediss://alice:p%40ss%3Aword@redis.internal:6380/5');
    assert.equal(parsed.host, 'redis.internal');
    assert.equal(parsed.port, 6380);
    assert.equal(parsed.username, 'alice');
    assert.equal(parsed.password, 'p@ss:word');
    assert.equal(parsed.db, 5);
    assert.deepEqual(parsed.tls, {});

    const bullOpts = buildBullMqRedisOptions('redis://localhost:6379/12');
    assert.equal(bullOpts.maxRetriesPerRequest, null);
    assert.equal(bullOpts.db, 12);

    const interactiveOpts = buildInteractiveRedisOptions('redis://localhost:6379/12');
    assert.equal(interactiveOpts.maxRetriesPerRequest, 1);
    assert.equal(interactiveOpts.commandTimeout, 2000);
    assert.equal(interactiveOpts.connectTimeout, 2000);
    assert.notEqual(interactiveOpts.enableOfflineQueue, false);
    assert.equal(interactiveOpts.db, 12);
  });

  it('allows immediate startup commands on QueueService.interactiveClient without waiting for ready event', async () => {
    const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379/12';
    const queueService = new QueueService({
      values: { REDIS_URL: redisUrl },
    } as unknown as ConfigService);

    try {
      // Immediately execute commands right after construction (no waitForRedisReady)
      const ping = await queueService.verifyConnection();
      assert.equal(ping.ok, true);

      const limiter = new RateLimitService(queueService);
      const bucket = `test-boot-${randomUUID().slice(0, 8)}`;
      await limiter.enforceLimit({
        bucket,
        subject: `boot-user-${randomUUID()}`,
        maxAttempts: 5,
        windowSeconds: 30,
      });

      const keys = await queueService.interactiveClient.keys(`cyris:ratelimit:${bucket}:*`);
      if (keys.length > 0) {
        await queueService.interactiveClient.del(...keys);
      }
    } finally {
      await queueService.onModuleDestroy();
    }
  });

  it('preserves fixed-window TTL on retries in real Redis (does not reset TTL)', async () => {
    const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379/12';
    const redis = new Redis(buildInteractiveRedisOptions(redisUrl));
    const bucket = `test-fixed-win-${randomUUID().slice(0, 8)}`;
    const subject = `user-${randomUUID()}`;

    try {
      await waitForRedisReady(redis);
      const queue = { client: redis, interactiveClient: redis } as unknown as QueueService;
      const limiter = new RateLimitService(queue);

      await limiter.enforceLimit({ bucket, subject, maxAttempts: 5, windowSeconds: 30 });
      const keys = await redis.keys(`cyris:ratelimit:${bucket}:*`);
      assert.equal(keys.length, 1);
      const key = keys[0]!;

      const firstPttl = await redis.pttl(key);
      assert.ok(firstPttl > 25_000 && firstPttl <= 30_000, `Unexpected initial pttl: ${firstPttl}`);

      await new Promise((resolve) => setTimeout(resolve, 1100));

      await limiter.enforceLimit({ bucket, subject, maxAttempts: 5, windowSeconds: 30 });
      const secondPttl = await redis.pttl(key);
      assert.ok(
        secondPttl < firstPttl - 800,
        `Fixed window TTL should decrease, not reset (first=${firstPttl}, second=${secondPttl})`
      );

      await redis.del(key);
    } finally {
      await redis.quit().catch(() => redis.disconnect());
    }
  });

  it('fails closed quickly with HTTP 503 when interactive Redis is unreachable or hangs', async () => {
    // 1. Dead port with exact production buildInteractiveRedisOptions
    const badRedis = new Redis(buildInteractiveRedisOptions('redis://127.0.0.1:1'));
    badRedis.on('error', () => undefined);

    try {
      const queue = { client: badRedis, interactiveClient: badRedis } as unknown as QueueService;
      const limiter = new RateLimitService(queue);
      const started = Date.now();
      await assert.rejects(
        limiter.enforceLimit({
          bucket: 'dead-port-check',
          subject: 'user-1',
          maxAttempts: 5,
          windowSeconds: 60,
        }),
        ServiceUnavailableException
      );
      const elapsedMs = Date.now() - started;
      assert.ok(elapsedMs < 2500, `Expected dead-port fail-fast (<2500ms), took ${elapsedMs}ms`);
    } finally {
      badRedis.disconnect();
    }

    // 2. Hanging TCP server (accepts socket, never replies) bounded by commandTimeout: 2000ms
    const sockets = new Set<net.Socket>();
    const blackhole = net.createServer((socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
    });
    await new Promise<void>((resolve) => blackhole.listen(0, '127.0.0.1', resolve));
    const port = (blackhole.address() as net.AddressInfo).port;
    const hangingRedis = new Redis(buildInteractiveRedisOptions(`redis://127.0.0.1:${port}`));
    hangingRedis.on('error', () => undefined);

    try {
      const queue = {
        client: hangingRedis,
        interactiveClient: hangingRedis,
      } as unknown as QueueService;
      const limiter = new RateLimitService(queue);
      const started = Date.now();
      await assert.rejects(
        limiter.enforceLimit({
          bucket: 'hang-timeout-check',
          subject: 'user-1',
          maxAttempts: 5,
          windowSeconds: 60,
        }),
        ServiceUnavailableException
      );
      const elapsedMs = Date.now() - started;
      assert.ok(elapsedMs < 2500, `Expected hanging-socket timeout (<2500ms), took ${elapsedMs}ms`);
    } finally {
      hangingRedis.disconnect();
      for (const s of sockets) s.destroy();
      await new Promise<void>((resolve) => blackhole.close(() => resolve()));
    }
  });
});

describe('ZodExceptionFilter HTTP 400 Handling', () => {
  it('converts ZodError into clean HTTP 400 JSON without stack traces inside a live NestJS/Fastify app', async () => {
    @Controller('test-zod')
    class TestZodController {
      @Get('query')
      testQuery(@Query() query: unknown) {
        return DocumentQueryFiltersSchema.parse(query);
      }

      @Get('forbidden')
      testForbidden() {
        throw new ForbiddenException('Denied by policy');
      }
    }

    @Module({
      controllers: [TestZodController],
      providers: [{ provide: APP_FILTER, useClass: ZodExceptionFilter }],
    })
    class TestZodModule {}

    const app: NestFastifyApplication = await NestFactory.create<NestFastifyApplication>(
      TestZodModule,
      new FastifyAdapter({ logger: false }),
      { logger: false }
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();

    try {
      const badRes = await app.inject({
        method: 'GET',
        url: '/test-zod/query?page=not-a-number&limit=9999',
      });
      assert.equal(badRes.statusCode, 400);
      const body = badRes.json() as {
        statusCode: number;
        error: string;
        message: string;
        issues: Array<{ path: string; message: string }>;
        stack?: string;
      };
      assert.equal(body.statusCode, 400);
      assert.equal(body.error, 'Bad Request');
      assert.equal(body.message, 'Validation failed');
      assert.ok(Array.isArray(body.issues) && body.issues.length >= 2);
      assert.equal(body.stack, undefined);
      assert.ok(!JSON.stringify(body).includes('node_modules'));

      // Non-Zod HttpException remains untouched (403)
      const forbiddenRes = await app.inject({
        method: 'GET',
        url: '/test-zod/forbidden',
      });
      assert.equal(forbiddenRes.statusCode, 403);
    } finally {
      await app.close();
    }
  });
});

const dbUrl = getLocalDatabaseUrl();
const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379/12';

describe('Intelligence Endpoints Authorization & Rate Limiting (PostgreSQL + Redis)', { skip: !dbUrl }, () => {
  const db = getDbClient({ url: dbUrl! });
  const redis = new Redis(buildInteractiveRedisOptions(redisUrl));
  const createdEventIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdRoleIds: string[] = [];

  after(async () => {
    try {
      if (createdEventIds.length > 0) {
        await db.delete(events).where(inArray(events.id, createdEventIds)).catch(() => undefined);
      }
      if (createdRoleIds.length > 0) {
        await db.delete(roles).where(inArray(roles.id, createdRoleIds)).catch(() => undefined);
      }
      if (createdUserIds.length > 0) {
        await db.delete(users).where(inArray(users.id, createdUserIds)).catch(() => undefined);
      }
    } finally {
      await redis.quit().catch(() => redis.disconnect());
      await closeDatabaseConnection();
    }
  });

  it('denies non-members/cross-event/inactive users (403), allows active participants & platform admins, and enforces per-user writing-assist rate limits', async () => {
    await waitForRedisReady(redis);
    const eventA = randomUUID();
    const eventB = randomUUID();
    createdEventIds.push(eventA, eventB);

    await db.insert(events).values([
      { id: eventA, name: 'AI Exercise A', slug: `ai-sec-a-${eventA.slice(0, 8)}` },
      { id: eventB, name: 'AI Exercise B', slug: `ai-sec-b-${eventB.slice(0, 8)}` },
    ]);

    const mkUser = (label: string, status = 'ACTIVE') => {
      const id = randomUUID();
      createdUserIds.push(id);
      return { id, email: `${id}@example.test`, displayName: label, status };
    };

    const activeMemberA = mkUser('Active Member A');
    const secondMemberA = mkUser('Second Member A');
    const inactiveMemberA = mkUser('Inactive Member A');
    const disabledMemberA = mkUser('Disabled Member A', 'DISABLED');
    const memberB = mkUser('Cross-Event Member B');
    const nonMember = mkUser('Outsider');
    const platformAdmin = mkUser('Platform Admin');

    await db.insert(users).values([
      activeMemberA,
      secondMemberA,
      inactiveMemberA,
      disabledMemberA,
      memberB,
      nonMember,
      platformAdmin,
    ]);

    await db.insert(eventMemberships).values([
      { eventId: eventA, userId: activeMemberA.id, status: 'ACTIVE' },
      { eventId: eventA, userId: secondMemberA.id, status: 'ACTIVE' },
      { eventId: eventA, userId: inactiveMemberA.id, status: 'INACTIVE' },
      { eventId: eventA, userId: disabledMemberA.id, status: 'ACTIVE' },
      { eventId: eventB, userId: memberB.id, status: 'ACTIVE' },
    ]);

    const platformRole = randomUUID();
    createdRoleIds.push(platformRole);
    await db.insert(roles).values({
      id: platformRole,
      eventId: null,
      slug: `ai-plat-adm-${platformRole.slice(0, 6)}`,
      name: 'Platform Admin',
    });
    await db.insert(rolePermissions).values({
      roleId: platformRole,
      permissionKey: Permissions.PLATFORM_MANAGE,
      scope: PermissionScopes.PLATFORM,
    });
    await db.insert(roleAssignments).values({
      roleId: platformRole,
      userId: platformAdmin.id,
    });

    let aiExecuteCount = 0;
    const mockAiGateway = {
      async getStatus() {
        return {
          configured: true,
          enabled: true,
          status: 'OPERATIONAL',
          providerName: 'Test Provider',
          chatModel: 'test-model',
          capabilities: ['CHAT'],
        };
      },
      async execute() {
        aiExecuteCount++;
        return {
          text: 'Drafted operational text.',
          model: 'test-model',
          durationMs: 5,
          runId: randomUUID(),
        };
      },
    } as unknown as AIGatewayService;

    const databaseService = { client: db } as unknown as DatabaseService;
    const authzService = new AuthorizationService(databaseService);
    const queueService = { client: redis, interactiveClient: redis } as unknown as QueueService;
    const rateLimitService = new RateLimitService(queueService);
    const writingAssistService = new WritingAssistService(
      mockAiGateway,
      databaseService,
      authzService,
      rateLimitService
    );
    const controller = new IntelligenceController(
      mockAiGateway,
      writingAssistService,
      null as unknown as CaseSummarizationService,
      null as unknown as CatchMeUpService,
      null as unknown as TimelineExplainService
    );

    const validPayload = {
      text: 'Suspected USB device found near workstation.',
      action: 'IMPROVE',
      context: 'incident note',
    };

    // 1. Non-member, cross-event, inactive, and disabled users denied (403) on status & writing-assist
    for (const deniedUser of [nonMember, memberB, inactiveMemberA, disabledMemberA]) {
      await assert.rejects(controller.getStatus(eventA, deniedUser), ForbiddenException);
      await assert.rejects(
        controller.assistWriting(eventA, validPayload, deniedUser),
        ForbiddenException
      );
    }
    assert.equal(aiExecuteCount, 0, 'AI gateway must never be called for unauthorized users');

    // 2. Authorized active participant allowed on status & writing-assist
    const statusForMember = await controller.getStatus(eventA, activeMemberA);
    assert.equal(statusForMember.status, 'OPERATIONAL');

    const draft = await controller.assistWriting(eventA, validPayload, activeMemberA);
    assert.equal(draft.status, 'DRAFT');
    assert.equal(draft.draft, 'Drafted operational text.');
    assert.equal(aiExecuteCount, 1);

    // 3. Platform admin (no event membership) allowed on status & writing-assist
    const statusForAdmin = await controller.getStatus(eventA, platformAdmin);
    assert.equal(statusForAdmin.status, 'OPERATIONAL');
    const adminDraft = await controller.assistWriting(eventA, validPayload, platformAdmin);
    assert.equal(adminDraft.status, 'DRAFT');

    // 4. Invalid payload from authorized member throws ZodError (handled as 400 by ZodExceptionFilter)
    await assert.rejects(
      controller.assistWriting(eventA, { text: '', action: 'UNKNOWN' }, activeMemberA),
      (err: unknown) =>
        Boolean(err && typeof err === 'object' && (err as { name?: string }).name === 'ZodError')
    );

    // 5. Per-user rate limit enforced on writing-assist (activeMemberA already used 1 of 20)
    const callsBeforeLimit = WRITING_ASSIST_RATE_LIMIT.maxAttempts - 1;
    for (let i = 0; i < callsBeforeLimit; i++) {
      await controller.assistWriting(eventA, validPayload, activeMemberA);
    }
    const callsSoFar = aiExecuteCount;
    await assert.rejects(
      controller.assistWriting(eventA, validPayload, activeMemberA),
      (err: unknown) => err instanceof HttpException && err.getStatus() === HttpStatus.TOO_MANY_REQUESTS
    );
    assert.equal(aiExecuteCount, callsSoFar, 'Rate-limited request must not reach AI gateway');

    // Different user in the same event is NOT blocked
    const peerDraft = await controller.assistWriting(eventA, validPayload, secondMemberA);
    assert.equal(peerDraft.status, 'DRAFT');
  });
});
