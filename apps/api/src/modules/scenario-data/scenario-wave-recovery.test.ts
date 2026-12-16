import 'reflect-metadata';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { eq } from 'drizzle-orm';
import {
  aiRuns, closeDatabaseConnection, eventMemberships, events, integrations,
  roleAssignments, rolePermissions, roles, scenarioDataBatches, users,
} from '@cyris/db';
import { generateId, Permissions, PermissionScopes } from '@cyris/shared';
import { requireVerifiedIsolatedDatabase } from '../../regression/isolated-postgres-harness.js';
import { AIAdmissionService } from '../ai/ai-admission.service.js';
import { AIGatewayService } from '../ai/ai-gateway.service.js';
import { AuditService } from '../audit/audit.service.js';
import { AuthorizationService } from '../authorization/authorization.service.js';
import type { ConfigService } from '../config/config.service.js';
import { DatabaseService } from '../database/database.service.js';
import type { IntegrationSecretService } from '../integrations/integration-secret.service.js';
import { IdentifierAllocatorService } from '../resources/identifier-allocator.service.js';
import { ResourceService } from '../resources/resource.service.js';
import { SearchIndexerService } from '../search/search-indexer.service.js';
import { ScenarioDataService } from './scenario-data.service.js';
import { ScenarioGenerationService } from './scenario-generation.service.js';
import type { GenerationJob } from './scenario-generation-state.js';

const databaseUrl = requireVerifiedIsolatedDatabase();
const redisUrl = URL.canParse(process.env.CYRIS_TEST_REDIS_URL ?? '')
  ? new URL(process.env.CYRIS_TEST_REDIS_URL!) : null;
const isolatedRedis = redisUrl && ['127.0.0.1', 'localhost', '[::1]'].includes(redisUrl.hostname);

test('a failed detailed wave retains retry diagnostics and resumes at its adapted page size', {
  skip: databaseUrl && isolatedRedis ? false : 'Requires isolated local PostgreSQL and Redis',
  timeout: 8_000,
}, async t => {
  const previousCap = process.env.CYRIS_SCENARIO_MAX_PAGE_SIZE;
  process.env.CYRIS_SCENARIO_MAX_PAGE_SIZE = '24';
  t.after(() => {
    if (previousCap === undefined) delete process.env.CYRIS_SCENARIO_MAX_PAGE_SIZE;
    else process.env.CYRIS_SCENARIO_MAX_PAGE_SIZE = previousCap;
  });

  const requestedPageSizes: number[] = [];
  let restored = false;
  const provider = createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/v1/chat/completions') {
      res.writeHead(404).end();
      return;
    }
    const body: Buffer[] = [];
    for await (const chunk of req) body.push(chunk);
    const request = JSON.parse(Buffer.concat(body).toString());
    const { kind, count, start, example } = JSON.parse(request.messages[1].content);
    if (request.response_format?.type !== 'json_object' || kind !== 'locations') {
      res.writeHead(400).end();
      return;
    }
    requestedPageSizes.push(count);
    const truncated = !restored || count > 9;
    const content = truncated ? '{"records":[' : JSON.stringify({
      records: Array.from({ length: count }, (_, index) => ({
        ...example,
        name: `Fictional civic courtyard ${start + index + 1}`,
      })),
    });
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
      choices: [{ finish_reason: truncated ? 'length' : 'stop', message: { content } }],
    }));
  });

  const settings = { values: {
    DATABASE_URL: databaseUrl, REDIS_URL: redisUrl?.href, CYRIS_AI_MAX_CONCURRENT: 2,
  } } as ConfigService;
  const database = new DatabaseService(settings);
  const db = database.client;
  const admission = new AIAdmissionService(settings);
  const secrets = { getSecret: async () => null } as unknown as IntegrationSecretService;
  const ai = new AIGatewayService(database, secrets, admission);
  const auth = new AuthorizationService(database);
  const audit = new AuditService(database);
  const index = new SearchIndexerService(database, {} as never);
  const resource = new ResourceService(database, audit, {} as never, index);
  const data = new ScenarioDataService(database, resource, ai, new IdentifierAllocatorService(database), index, audit, auth, {} as never);
  const queue = new ScenarioGenerationService(database, auth, data);
  const eventId = generateId();
  const user = { id: generateId(), email: `${eventId}@example.test`, displayName: 'Courtyard exercise planner', status: 'ACTIVE' };
  const profileFilter = eq(integrations.systemProfile, 'DGX_SPARK');
  let profile: typeof integrations.$inferSelect | undefined;

  try {
    [profile] = await db.select().from(integrations).where(profileFilter);
    assert.ok(profile, 'Apply managed Spark database migrations first');
    provider.listen(0, '127.0.0.1');
    await once(provider, 'listening');
    const address = provider.address();
    assert.ok(address && typeof address !== 'string');
    await db.update(integrations).set({
      enabled: true,
      status: 'OPERATIONAL',
      config: { endpoint: `http://127.0.0.1:${address.port}/v1`, chatModel: 'civic-records-fixture', tlsVerify: true },
    }).where(profileFilter);
    for (let attempt = 0; attempt < 20 && !(await admission.snapshot()); attempt++) await delay(25);
    assert.equal((await admission.snapshot())?.active, 0);

    await db.insert(events).values({ id: eventId, slug: eventId, name: 'Fictional courtyard readiness' });
    await db.insert(users).values(user);
    const [membership] = await db.insert(eventMemberships).values({ eventId, userId: user.id }).returning();
    const [role] = await db.insert(roles).values({ eventId, name: 'Scenario author', slug: 'fixture-scenario-author' }).returning();
    await db.insert(rolePermissions).values({ roleId: role!.id, permissionKey: Permissions.SCENARIO_MANAGE, scope: PermissionScopes.EVENT });
    await db.insert(roleAssignments).values({ roleId: role!.id, membershipId: membership!.id });
    const draft = await data.startDraft(eventId, {
      requestId: generateId(), preset: 'CUSTOM', seed: 125, strategy: 'DETAILED',
      brief: 'Prepare fictional public courtyard locations for a community continuity exercise.',
      counts: { persons: 0, organisations: 0, locations: 18, vehicles: 0, devices: 0, weapons: 0 },
    }, user);
    const storedJob = async () => {
      const [row] = await db.select({ config: scenarioDataBatches.configuration }).from(scenarioDataBatches)
        .where(eq(scenarioDataBatches.id, draft.id));
      return (row?.config as { generationJob: GenerationJob }).generationJob;
    };

    await queue.tick({ autoContinue: false });
    const failed = await data.get(eventId, draft.id, user);
    const failedJob = await storedJob();
    assert.equal(failed.generation?.state, 'FAILED');
    assert.equal(failed.generation.error, 'TRUNCATED');
    assert.equal(failed.prepared, 0);
    assert.deepEqual(failed.generation.metrics, failedJob.metrics);
    assert.ok(!('adaptivePageSize' in failed.generation));
    assert.ok(!('token' in failed.generation));

    restored = true;
    assert.equal((await queue.enqueue(eventId, draft.id, user)).generation?.state, 'QUEUED');
    await queue.tick({ autoContinue: false });
    await queue.tick({ autoContinue: false });
    const completed = await data.get(eventId, draft.id, user);
    assert.equal(completed.generation?.state, 'COMPLETED');
    assert.equal(completed.prepared, 18);

    const finalJob = await storedJob();
    const runs = await db.select({ category: aiRuns.errorCategory }).from(aiRuns).where(eq(aiRuns.eventId, eventId));
    assert.deepEqual({
      requestedPageSizes,
      failedPageSize: failedJob.adaptivePageSize,
      failedCalls: failedJob.metrics?.inferenceCalls,
      failedWaves: failedJob.metrics?.waves,
      failedRetries: failedJob.metrics?.retries,
      finalCalls: finalJob.metrics?.inferenceCalls,
      finalWaves: finalJob.metrics?.waves,
      finalRetries: finalJob.metrics?.retries,
      truncatedRuns: runs.filter(run => run.category === 'TRUNCATED').length,
      successfulRuns: runs.filter(run => run.category === null).length,
    }, {
      requestedPageSizes: [18, 9, 9, 9],
      failedPageSize: 9, failedCalls: 2, failedWaves: 1, failedRetries: 1,
      finalCalls: 4, finalWaves: 3, finalRetries: 1,
      truncatedRuns: 2, successfulRuns: 2,
    });
  } finally {
    admission.onModuleDestroy();
    await new Promise<void>(resolve => {
      provider.close(() => resolve());
      provider.closeAllConnections();
    });
    try {
      if (profile) {
        await db.update(integrations).set({ enabled: profile.enabled, status: profile.status, config: profile.config }).where(profileFilter);
      }
      await db.delete(aiRuns).where(eq(aiRuns.eventId, eventId));
      await db.delete(events).where(eq(events.id, eventId));
      await db.delete(users).where(eq(users.id, user.id));
    } finally {
      await closeDatabaseConnection();
    }
  }
});
