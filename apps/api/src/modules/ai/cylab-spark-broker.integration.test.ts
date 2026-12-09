import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { HttpException } from '@nestjs/common';
import { Redis } from 'ioredis';
import { EnvSchema, getSanitizedConfig, isLocalOrPrivateSparkEndpoint } from '@cyris/config';
import type { ConfigService } from '../config/config.service.js';
import { AIAdmissionService } from './ai-admission.service.js';
import { CylabSparkBrokerService } from './cylab-spark-broker.service.js';
import { CylabSparkBrokerController } from './cylab-spark-broker.controller.js';

const redisUrl = process.env.CYRIS_TEST_REDIS_URL;
const isolated =
  process.env.CYRIS_TEST_DATABASE_ISOLATED === 'true' &&
  Boolean(redisUrl) &&
  ['127.0.0.1', 'localhost'].includes(new URL(redisUrl!).hostname);

const TEST_TOKEN = 'cylab-isolated-service-token-32chars-min';
const CHAT_MODEL = 'nvidia/Qwen3.8-27B-NVFP4';
const EMBEDDING_MODEL = 'Qwen/Qwen3-Embedding-8B';

const expectStatus = (status: number) => (err: unknown) =>
  err instanceof HttpException && err.getStatus() === status;

async function startMockSparkServer(
  handler: (req: IncomingMessage, res: ServerResponse, body: string) => void | Promise<void>,
): Promise<{ url: string; close: () => Promise<void> }> {
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      void Promise.resolve(handler(req, res, Buffer.concat(chunks).toString('utf8'))).catch(() => {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}/v1`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function makeBrokerConfig(overrides: Record<string, unknown> = {}): ConfigService {
  return {
    values: {
      REDIS_URL: redisUrl ?? 'redis://127.0.0.1:6379',
      CYRIS_AI_MAX_CONCURRENT: 2,
      CYRIS_AI_MAX_WAIT_MS: 4_000,
      CYRIS_AI_MAX_PENDING: 16,
      CYRIS_CYLAB_SPARK_ENABLED: true,
      CYRIS_CYLAB_SPARK_TOKEN: TEST_TOKEN,
      CYRIS_CYLAB_SPARK_MAINTENANCE: false,
      CYRIS_CYLAB_SPARK_CHAT_URL: 'http://127.0.0.1:8000/v1',
      CYRIS_CYLAB_SPARK_EMBEDDING_URL: 'http://127.0.0.1:8001/v1',
      CYRIS_CYLAB_SPARK_CHAT_MODEL: CHAT_MODEL,
      CYRIS_CYLAB_SPARK_EMBEDDING_MODEL: EMBEDDING_MODEL,
      CYRIS_CYLAB_SPARK_MAX_TOKENS: 600,
      CYRIS_CYLAB_SPARK_TIMEOUT_MS: 5_000,
      ...overrides,
    },
  } as unknown as ConfigService;
}

async function clearAdmissionKeys(): Promise<void> {
  if (!isolated || !redisUrl) return;
  const redis = new Redis(redisUrl, { maxRetriesPerRequest: 1 });
  try {
    const keys = await redis.keys('cyris:{ai-admission}:*');
    if (keys.length > 0) await redis.del(...keys);
  } finally {
    await redis.quit().catch(() => redis.disconnect());
  }
}

test('config schema enforces independent CYLAB token, private-LAN Spark endpoints, and redaction', () => {
  const baseEnv = {
    DATABASE_URL: 'postgresql://cyris:secret@localhost:5432/cyris',
    POSTGRES_PASSWORD: 'secret',
    TYPESENSE_API_KEY: 'typesense-key',
    S3_ACCESS_KEY: 'minio-access',
    S3_SECRET_KEY: 'minio-secret',
    CYRIS_MASTER_KEY: 'a'.repeat(64),
  };

  // Disabled by default with zero breaking changes.
  const disabled = EnvSchema.parse(baseEnv);
  assert.equal(disabled.CYRIS_CYLAB_SPARK_ENABLED, false);
  assert.equal(disabled.CYRIS_CYLAB_SPARK_MAINTENANCE, false);

  // Rejects enabled broker without independent token.
  assert.equal(
    EnvSchema.safeParse({ ...baseEnv, CYRIS_CYLAB_SPARK_ENABLED: 'true' }).success,
    false,
  );

  // Rejects reusing CYRIS_MASTER_KEY as CYLAB service token.
  assert.equal(
    EnvSchema.safeParse({
      ...baseEnv,
      CYRIS_CYLAB_SPARK_ENABLED: 'true',
      CYRIS_CYLAB_SPARK_TOKEN: baseEnv.CYRIS_MASTER_KEY,
    }).success,
    false,
  );

  // Rejects public cloud endpoints (no cloud fallback).
  assert.equal(isLocalOrPrivateSparkEndpoint('https://api.openai.com/v1'), false);
  assert.equal(isLocalOrPrivateSparkEndpoint('http://10.15.69.2:8000/v1'), true);
  assert.equal(
    EnvSchema.safeParse({
      ...baseEnv,
      CYRIS_CYLAB_SPARK_ENABLED: 'true',
      CYRIS_CYLAB_SPARK_TOKEN: TEST_TOKEN,
      CYRIS_CYLAB_SPARK_CHAT_URL: 'https://api.openai.com/v1',
    }).success,
    false,
  );

  // Accepts private LAN Spark + independent token and redacts secret in sanitized dump.
  const enabled = EnvSchema.parse({
    ...baseEnv,
    CYRIS_CYLAB_SPARK_ENABLED: 'true',
    CYRIS_CYLAB_SPARK_TOKEN: TEST_TOKEN,
    CYRIS_CYLAB_SPARK_CHAT_URL: 'http://10.15.69.2:8000/v1',
    CYRIS_CYLAB_SPARK_EMBEDDING_URL: 'http://10.15.69.2:8001/v1',
  });
  assert.equal(enabled.CYRIS_CYLAB_SPARK_ENABLED, true);
  const sanitized = getSanitizedConfig(enabled);
  assert.equal(sanitized.CYRIS_CYLAB_SPARK_TOKEN, '***REDACTED***');
});

test('independent bearer auth rejects missing, invalid, CYRIS JWT tokens and disabled broker', async () => {
  const stubAdmission = { detailedSnapshot: async () => null } as unknown as AIAdmissionService;

  const disabledService = new CylabSparkBrokerService(
    makeBrokerConfig({ CYRIS_CYLAB_SPARK_ENABLED: false }),
    stubAdmission,
  );
  const disabledController = new CylabSparkBrokerController(disabledService);
  try {
    await assert.rejects(
      disabledController.health({ headers: { authorization: `Bearer ${TEST_TOKEN}` } } as never),
      expectStatus(503),
    );
  } finally {
    disabledService.onModuleDestroy();
  }

  const enabledService = new CylabSparkBrokerService(makeBrokerConfig(), stubAdmission);
  try {
    assert.throws(() => enabledService.assertAuthenticated(undefined), expectStatus(401));
    assert.throws(() => enabledService.assertAuthenticated('Basic dXNlcjpwYXNz'), expectStatus(401));
    assert.throws(
      () => enabledService.assertAuthenticated('Bearer eyJhbGciOiJIUzI1NiJ9.cyris-admin-jwt.sig'),
      expectStatus(401),
    );
    assert.doesNotThrow(() => enabledService.assertAuthenticated(`Bearer ${TEST_TOKEN}`));
  } finally {
    enabledService.onModuleDestroy();
  }
});

test('real Redis admission: busy CYLAB burst cannot starve priority CYRIS support or regular workloads', { skip: !isolated, timeout: 15_000 }, async () => {
  await clearAdmissionKeys();

  let releaseSpark!: () => void;
  let sparkEntered!: () => void;
  let holdNextSparkCall = true;
  let sparkActive = 0;
  let sparkPeak = 0;
  let sparkCalls = 0;
  let sparkGate = new Promise<void>((resolve) => { releaseSpark = resolve; });
  let sparkStarted = new Promise<void>((resolve) => { sparkEntered = resolve; });
  let receivedPayload: Record<string, unknown> | null = null;

  const mockSpark = await startMockSparkServer(async (req, res, body) => {
    if (req.url === '/v1/models') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: CHAT_MODEL }, { id: EMBEDDING_MODEL }] }));
      return;
    }
    if (req.url === '/v1/chat/completions') {
      sparkCalls++;
      sparkPeak = Math.max(sparkPeak, ++sparkActive);
      receivedPayload = JSON.parse(body) as Record<string, unknown>;
      try {
        if (holdNextSparkCall) {
          sparkEntered();
          await sparkGate;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id: 'cmpl-test',
            choices: [{ index: 0, message: { role: 'assistant', content: '{"summary":"OK"}' }, finish_reason: 'stop' }],
          }),
        );
      } finally {
        sparkActive--;
      }
      return;
    }
    if (req.url === '/v1/embeddings') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: [{ index: 0, embedding: [0.1, 0.2, 0.3] }] }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  const config = makeBrokerConfig({
    CYRIS_AI_MAX_CONCURRENT: 2,
    CYRIS_CYLAB_SPARK_CHAT_URL: mockSpark.url,
    CYRIS_CYLAB_SPARK_EMBEDDING_URL: mockSpark.url,
  });
  const admission = new AIAdmissionService(config);
  const broker = new CylabSparkBrokerService(config, admission);

  try {
    // Wait for Redis connection readiness.
    for (let i = 0; i < 40; i++) {
      if (await admission.snapshot()) break;
      await delay(25);
    }

    // 1. Real dependency health reports ok when Redis + both Spark models are ready.
    const healthOk = await broker.health();
    assert.equal(healthOk.status, 'ok');
    assert.equal(healthOk.cyris_admission_connected, true);
    assert.equal(healthOk.spark_chat_ready, true);
    assert.equal(healthOk.spark_embedding_ready, true);
    assert.equal(healthOk.maintenance, false);
    assert.equal(healthOk.degraded, false);

    // 2. Launch a burst of 8 concurrent CYLAB chat requests while Spark is slow.
    const chatRequest = {
      model: CHAT_MODEL,
      messages: [
        { role: 'system', content: 'Return JSON only.' },
        { role: 'user', content: 'Shrň novou CVE.' },
      ],
      max_tokens: 240,
      temperature: 0.2,
    };
    const firstCylab = broker.chatCompletions(chatRequest);
    await sparkStarted;

    const burstResults = await Promise.allSettled(
      Array.from({ length: 7 }, () => broker.chatCompletions(chatRequest)),
    );
    assert.equal(
      burstResults.filter((r) => r.status === 'rejected' && expectStatus(429)(r.reason)).length,
      7,
      'Excess concurrent CYLAB calls must fail fast with 429',
    );
    assert.equal(sparkPeak, 1, 'CYLAB must never occupy more than one shared slot');

    // 3. While CYLAB holds slot 1, priority CYRIS EXCON (`support`) acquires slot 2 IMMEDIATELY.
    const exconStartedAt = performance.now();
    const exconResult = await admission.run('support', 'excon-operator', 2_000, async () => 'excon-ok');
    const exconElapsedMs = performance.now() - exconStartedAt;
    assert.equal(exconResult, 'excon-ok');
    assert.ok(exconElapsedMs < 500, `EXCON support call must not wait on CYLAB (took ${exconElapsedMs}ms)`);

    // 4. While CYLAB holds slot 1, a CYRIS `regular` interactive request waits for slot 1 and overtakes new CYLAB work.
    let regularFinished = false;
    const regularPromise = admission.run(
      'regular',
      'cyris-analyst',
      2_000,
      async () => {
        regularFinished = true;
        return 'regular-ok';
      },
      undefined,
      true,
    );

    // Wait until regular enters wait-regular / interactive-pressure.
    for (let i = 0; i < 40; i++) {
      const snap = await admission.detailedSnapshot();
      if (snap && (snap.waitingRegular > 0 || snap.interactivePressure)) break;
      await delay(15);
    }

    // Release the held CYLAB call; CYRIS regular immediately takes the freed slot.
    holdNextSparkCall = false;
    releaseSpark();
    const [cylabRes, regularRes] = await Promise.all([firstCylab, regularPromise]);
    assert.equal(regularRes, 'regular-ok');
    assert.equal(regularFinished, true);
    assert.equal(
      ((cylabRes.choices as Array<{ message: { content: string } }>)[0]!).message.content,
      '{"summary":"OK"}',
    );
    assert.deepEqual((receivedPayload as Record<string, unknown> | null)?.chat_template_kwargs, {
      enable_thinking: false,
    });

    // 5. During CYRIS interactive pressure window, new CYLAB calls yield immediately with HTTP 429.
    await assert.rejects(broker.chatCompletions(chatRequest), expectStatus(429));

    // 6. Once CYRIS interactive pressure clears, CYLAB embeddings & chat resume cleanly.
    await clearAdmissionKeys();
    const embedRes = await broker.embeddings({ model: EMBEDDING_MODEL, input: 'síťová bezpečnost' });
    assert.deepEqual((embedRes.data as Array<{ embedding: number[] }>)[0]!.embedding, [0.1, 0.2, 0.3]);
    assert.equal((await admission.snapshot())?.active, 0);
  } finally {
    releaseSpark();
    broker.onModuleDestroy();
    admission.onModuleDestroy();
    await mockSpark.close();
    await clearAdmissionKeys();
  }
});

test('broker enforces allowlist, budgets, maintenance/degraded states, no redirects, and abort lease release', { skip: !isolated, timeout: 15_000 }, async () => {
  await clearAdmissionKeys();

  let mode: 'ok' | 'wrong-model' | 'redirect' | 'hang' = 'wrong-model';
  let hangAborted = false;

  const mockSpark = await startMockSparkServer(async (req, res) => {
    if (req.url === '/v1/models') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      const models = mode === 'wrong-model' ? [{ id: 'some-other-model' }] : [{ id: CHAT_MODEL }, { id: EMBEDDING_MODEL }];
      res.end(JSON.stringify({ data: models }));
      return;
    }
    if (mode === 'redirect') {
      res.writeHead(302, { Location: 'http://127.0.0.1:9/evil' });
      res.end();
      return;
    }
    if (mode === 'hang') {
      req.on('close', () => {
        hangAborted = true;
      });
      return; // Intentionally never respond until aborted.
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content: '{}' } }] }));
  });

  const config = makeBrokerConfig({
    CYRIS_AI_MAX_CONCURRENT: 2,
    CYRIS_CYLAB_SPARK_CHAT_URL: mockSpark.url,
    CYRIS_CYLAB_SPARK_EMBEDDING_URL: mockSpark.url,
    CYRIS_CYLAB_SPARK_MAX_TOKENS: 400,
    CYRIS_CYLAB_SPARK_TIMEOUT_MS: 3_000,
  });
  const admission = new AIAdmissionService(config);
  const broker = new CylabSparkBrokerService(config, admission);
  const maintenanceBroker = new CylabSparkBrokerService(
    makeBrokerConfig({
      CYRIS_CYLAB_SPARK_MAINTENANCE: true,
      CYRIS_CYLAB_SPARK_CHAT_URL: mockSpark.url,
      CYRIS_CYLAB_SPARK_EMBEDDING_URL: mockSpark.url,
    }),
    admission,
  );

  try {
    for (let i = 0; i < 40; i++) {
      if (await admission.snapshot()) break;
      await delay(25);
    }

    // Wrong model reported by Spark -> health is degraded (never lies about readiness).
    const degraded = await broker.health();
    assert.equal(degraded.status, 'degraded');
    assert.equal(degraded.degraded, true);
    assert.equal(degraded.spark_chat_ready, false);

    // Maintenance mode reports maintenance=true and blocks inference with 503.
    const maint = await maintenanceBroker.health();
    assert.equal(maint.status, 'maintenance');
    assert.equal(maint.maintenance, true);
    await assert.rejects(
      maintenanceBroker.chatCompletions({ model: CHAT_MODEL, messages: [{ role: 'user', content: 'hi' }] }),
      expectStatus(503),
    );

    // Allowlist & budget rejection (400).
    await assert.rejects(
      broker.chatCompletions({ model: 'gpt-4o', messages: [{ role: 'user', content: 'hi' }] }),
      expectStatus(400),
    );
    await assert.rejects(
      broker.chatCompletions({
        model: CHAT_MODEL,
        messages: [{ role: 'user', content: 'hi' }],
        max_tokens: 900,
      }),
      expectStatus(400),
    );
    await assert.rejects(
      broker.chatCompletions({
        model: CHAT_MODEL,
        messages: [{ role: 'user', content: 'x'.repeat(12_001) }],
      }),
      expectStatus(400),
    );
    await assert.rejects(
      broker.embeddings({ model: 'text-embedding-3-large', input: 'test' }),
      expectStatus(400),
    );

    // Redirects are rejected (502), never followed.
    mode = 'redirect';
    await assert.rejects(
      broker.chatCompletions({ model: CHAT_MODEL, messages: [{ role: 'user', content: 'hi' }] }),
      expectStatus(502),
    );

    // Client disconnect aborts upstream fetch and releases Redis admission lease immediately.
    mode = 'hang';
    const clientAbort = new AbortController();
    const hanging = broker.chatCompletions(
      { model: CHAT_MODEL, messages: [{ role: 'user', content: 'hi' }] },
      clientAbort.signal,
    );
    await delay(100);
    clientAbort.abort();
    await assert.rejects(hanging, expectStatus(499));
    await delay(50);
    assert.equal(hangAborted, true, 'Client disconnect must abort upstream Spark HTTP request');
    assert.equal((await admission.snapshot())?.active, 0, 'Aborted call must release Redis lease');
  } finally {
    maintenanceBroker.onModuleDestroy();
    broker.onModuleDestroy();
    admission.onModuleDestroy();
    await mockSpark.close();
    await clearAdmissionKeys();
  }
});
