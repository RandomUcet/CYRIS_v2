/**
 * AG-AI01 Reproducible Local Controlled-Provider Benchmark (108, 500, 1,000 records)
 *
 * IMPORTANT:
 * Uses a local HTTP OpenAI-compatible mock Spark provider with deterministic
 * synthetic latency + optional fault injection, exercising the FULL real stack:
 * OpenAICompatibleProvider -> AIGatewayService -> Redis AIAdmissionService ->
 * ScenarioDataService -> ScenarioGenerationService -> PostgreSQL (JSONB + publish).
 *
 * Results represent LOCAL SYNTHETIC CONTROLLED-PROVIDER measurements, NEVER
 * physical DGX Spark GPU throughput. See docs/v2/ai01-spark-throughput.md for
 * the physical DGX Spark verification runbook.
 *
 * Usage (against an isolated local PostgreSQL + Redis database):
 *   CYRIS_TEST_DATABASE_ISOLATED=true \
 *   CYRIS_TEST_DATABASE_URL="postgresql://cyris:cyris_dev_secret_change_in_prod@127.0.0.1:5432/cyris_w3_ai01" \
 *   CYRIS_TEST_REDIS_URL="redis://127.0.0.1:6379" \
 *   TSX_TSCONFIG_PATH="$PWD/tsconfig.tests.json" \
 *   pnpm exec tsx src/modules/scenario-data/scenario-throughput.benchmark.ts
 */
import 'reflect-metadata';
import http from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { eq } from 'drizzle-orm';
import {
  closeDatabaseConnection,
  events,
  getDbClient,
  integrations,
  IntegrationCategory,
  scenarioDataBatches,
  users,
} from '@cyris/db';
import { generateId } from '@cyris/shared';
import type { ScenarioDataCounts } from '@cyris/contracts';
import { AIAdmissionService } from '../ai/ai-admission.service.js';
import { AIGatewayService } from '../ai/ai-gateway.service.js';
import type { ConfigService } from '../config/config.service.js';
import { ScenarioDataService } from './scenario-data.service.js';
import { ScenarioGenerationService } from './scenario-generation.service.js';
import { IdentifierAllocatorService } from '../resources/identifier-allocator.service.js';
import { ResourceService } from '../resources/resource.service.js';
import { SearchIndexerService } from '../search/search-indexer.service.js';
import { AuditService } from '../audit/audit.service.js';

type DatasetScale = { label: string; total: number; counts: ScenarioDataCounts };

const SCALES: DatasetScale[] = [
  { label: '108 (SMALL)', total: 108, counts: { persons: 40, organisations: 6, locations: 12, vehicles: 20, devices: 25, weapons: 5 } },
  { label: '500 (CUSTOM)', total: 500, counts: { persons: 200, organisations: 30, locations: 50, vehicles: 90, devices: 100, weapons: 30 } },
  { label: '1000 (CUSTOM)', total: 1000, counts: { persons: 400, organisations: 60, locations: 100, vehicles: 180, devices: 200, weapons: 60 } },
];

// Controlled synthetic latency model (1/200th time scale of a typical Spark call):
// TTFT 40ms + 10ms/record (~160ms for 12 records, ~240ms for 20 records, ~290ms for 25 records).
const MOCK_TTFT_MS = Number(process.env.BENCH_TTFT_MS ?? 40);
const MOCK_PER_RECORD_MS = Number(process.env.BENCH_PER_RECORD_MS ?? 10);
const BASELINE_POLL_INTERVAL_MS = Number(process.env.BENCH_BASELINE_POLL_MS ?? 300); // 1/10th of real 3000ms interval for fast runnable local benchmark

type ProviderStats = {
  calls: number;
  latenciesMs: number[];
  inFlight: number;
  peakInFlight: number;
  injectedDups: number;
  injectedTruncations: number;
};

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]!);
}

async function startControlledSparkServer(faultRate: { duplicateEveryN?: number; truncateOnce?: boolean }) {
  const stats: ProviderStats = {
    calls: 0,
    latenciesMs: [],
    inFlight: 0,
    peakInFlight: 0,
    injectedDups: 0,
    injectedTruncations: 0,
  };
  let truncatedAlready = false;

  const server = http.createServer(async (req, res) => {
    if (req.method !== 'POST' || !req.url?.endsWith('/chat/completions')) {
      res.writeHead(404).end();
      return;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    let userMsg: Record<string, any> = {};
    try { userMsg = JSON.parse(body.messages[1].content); } catch { userMsg = {}; }
    const isInteractive = !userMsg.kind && !userMsg.recordCounts;
    const isFast = Boolean(userMsg.scenario && userMsg.recordCounts);
    const count = isInteractive ? 2 : isFast ? 1 : Number(userMsg.count ?? 12);

    stats.calls++;
    stats.inFlight++;
    stats.peakInFlight = Math.max(stats.peakInFlight, stats.inFlight);
    const t0 = performance.now();

    try {
      // Simulate modest queueing jitter when concurrent + TTFT + per-record token generation
      const contentionFactor = 1 + Math.max(0, stats.inFlight - 1) * 0.08;
      const simulatedMs = Math.round((MOCK_TTFT_MS + count * MOCK_PER_RECORD_MS) * contentionFactor);
      await delay(simulatedMs);

      if (!isFast && faultRate.truncateOnce && !truncatedAlready && userMsg.kind === 'persons' && count > 12) {
        truncatedAlready = true;
        stats.injectedTruncations++;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          choices: [{ finish_reason: 'length', message: { content: '{"records":[' } }],
          usage: { prompt_tokens: 420, completion_tokens: body.max_tokens ?? 2048, total_tokens: 2468 },
        }));
        return;
      }

      let content: string;
      if (isInteractive) {
        content = JSON.stringify({ summary: 'Synthetic interactive legal/support response' });
      } else if (isFast) {
        content = JSON.stringify({
          setting: 'Simulovaný regionální dopravní uzel během výpadku',
          activities: ['předání směny', 'evidence zásilek', 'kontrola skladů'],
          roles: ['dispečer provozu', 'vedoucí skladu', 'servisní technik'],
          sites: ['překladiště sever', 'hlavní sklad', 'dispečink'],
          organisations: ['regionální dopravce', 'správa terminálu', 'servisní středisko'],
          equipment: ['přeprava dokumentace', 'evidence čárových kódů', 'služební výjezdy'],
        });
      } else {
        const injectDup =
          userMsg.kind === 'persons' &&
          faultRate.duplicateEveryN &&
          stats.calls % faultRate.duplicateEveryN === 0 &&
          count >= 2;
        if (injectDup) stats.injectedDups++;

        const records = Array.from({ length: count }, (_, i) => {
          if (userMsg.kind === 'persons') {
            const full = injectDup && i === 1 ? userMsg.suggestedNames[0] : userMsg.suggestedNames[i];
            const parts = String(full).split(' ');
            return {
              ...userMsg.example,
              givenName: parts[0],
              familyName: parts.slice(1).join(' ') || 'Novák',
              description: `Syntetický záznam scénáře pro cvičení (${userMsg.start + i}).`,
              links: userMsg.targets.length ? [i % userMsg.targets.length] : [],
            };
          }
          return {
            ...userMsg.example,
            description: `Syntetický záznam (${userMsg.kind} #${userMsg.start + i}).`,
            links: userMsg.targets.length ? [i % userMsg.targets.length] : [],
          };
        });
        const useWrapper = body.response_format?.type === 'json_object';
        content = JSON.stringify(useWrapper ? { records } : records);
      }

      const elapsed = performance.now() - t0;
      stats.latenciesMs.push(elapsed);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        choices: [{ finish_reason: 'stop', message: { content } }],
        usage: { prompt_tokens: 380, completion_tokens: count * 95, total_tokens: 380 + count * 95 },
      }));
    } finally {
      stats.inFlight--;
    }
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  return {
    endpoint: `http://127.0.0.1:${addr.port}/v1`,
    stats,
    resetStats: () => {
      stats.calls = 0;
      stats.latenciesMs = [];
      stats.inFlight = 0;
      stats.peakInFlight = 0;
      stats.injectedDups = 0;
      stats.injectedTruncations = 0;
      truncatedAlready = false;
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

type BenchResult = {
  scale: string;
  mode: string;
  records: number;
  wallMs: number;
  publishMs: number;
  recordsPerMin: number;
  calls: number;
  waves: number;
  retries: number;
  repairedNames: number;
  peakConcurrency: number;
  p50CallMs: number;
  p95CallMs: number;
  queueWaitMs: number;
  admissionMs: number;
  inferenceMs: number;
  validationMs: number;
  dbWriteMs: number;
  peakRssMb: number;
  errors: number;
  projected3000msPollAddedSec?: number;
};

async function run() {
  const dbUrl = process.env.CYRIS_TEST_DATABASE_URL;
  const redisUrl = process.env.CYRIS_TEST_REDIS_URL ?? 'redis://127.0.0.1:6379';
  if (process.env.CYRIS_TEST_DATABASE_ISOLATED !== 'true' || !dbUrl) {
    throw new Error('Set CYRIS_TEST_DATABASE_ISOLATED=true and CYRIS_TEST_DATABASE_URL pointing to an isolated local DB.');
  }

  const db = getDbClient({ url: dbUrl });
  const faultMode = process.env.BENCH_FAULTS === 'true';
  const spark = await startControlledSparkServer(faultMode ? { duplicateEveryN: 4, truncateOnce: true } : {});
  const integrationId = generateId();
  const eventId = generateId();
  const uid = generateId();
  const user = { id: uid } as any;

  const database = { client: db } as any;
  const config = {
    values: {
      REDIS_URL: redisUrl,
      CYRIS_AI_MAX_CONCURRENT: 4,
      CYRIS_AI_MAX_WAIT_MS: 8000,
      CYRIS_AI_MAX_PENDING: 16,
    },
  } as ConfigService;
  const admission = new AIAdmissionService(config);
  const secrets = { getSecret: async () => 'synthetic-local-key' } as any;
  const ai = new AIGatewayService(database, secrets, admission);
  const audit = new AuditService(database);
  const index = new SearchIndexerService(database, {} as any);
  const resource = new ResourceService(database, audit, {} as any, index);
  const auth = { assertAuthorized: async () => undefined } as any;
  const storage = { bucket: 'bench', putObject: async () => ({}), getObject: async () => ({ body: new Uint8Array() }), deleteObject: async () => ({}) } as any;
  const svc = new ScenarioDataService(database, resource, ai, new IdentifierAllocatorService(database), index, audit, auth, storage);
  const queue = new ScenarioGenerationService(database, auth, svc);

  const results: BenchResult[] = [];

  try {
    // Wait for Redis ready
    for (let i = 0; i < 40; i++) {
      if (await admission.snapshot()) break;
      await delay(25);
    }

    await db.insert(users).values({ id: uid, email: `bench-${uid}@example.test`, displayName: 'Bench User', status: 'ACTIVE' });
    await db.insert(events).values({ id: eventId, slug: `bench-${eventId}`, name: 'AG-AI01 Benchmark Exercise' });
    await db.insert(integrations).values({
      id: integrationId,
      name: 'Local Synthetic Spark Mock',
      category: IntegrationCategory.AI_PROVIDER,
      providerType: 'OPENAI_COMPATIBLE',
      systemProfile: 'DGX_SPARK',
      enabled: true,
      status: 'OPERATIONAL',
      config: { endpoint: spark.endpoint, chatModel: 'synthetic-spark-mock', timeoutSeconds: 60, tlsVerify: true },
    });

    const activeScales = process.env.BENCH_ONLY_SMALL === 'true' ? SCALES.slice(0, 1) : SCALES;
    for (const scale of activeScales) {
      // 1. BASELINE SIMULATION: Exact 62d937d behavior (manual serial 12-record pages via advance(), 1 page per poll tick)
      spark.resetStats();
      const baseDraft = await svc.startDraft(
        eventId,
        { preset: 'CUSTOM', counts: scale.counts, seed: 1000 + scale.total, brief: 'Benchmark regionální uzel', strategy: 'DETAILED' },
        user,
      );
      let basePrepared = 0;
      let basePages = 0;
      let baseQueueWaitMs = 0;
      let baseErrors = 0;
      const baseStart = performance.now();
      while (basePrepared < scale.total) {
        if (basePages > 0) {
          // Simulate 1-page-per-tick polling delay (1/10th scaled for fast local run; exact 3000ms extra is reported separately)
          const qStart = performance.now();
          await delay(BASELINE_POLL_INTERVAL_MS);
          baseQueueWaitMs += Math.round(performance.now() - qStart);
        }
        try {
          const res = await svc.advance(eventId, baseDraft.id, basePrepared, user);
          basePrepared = res.prepared ?? basePrepared;
          basePages++;
        } catch {
          baseErrors++;
        }
      }
      const baseWallMs = Math.round(performance.now() - baseStart);
      const basePubStart = performance.now();
      await svc.publish(eventId, baseDraft.id, user);
      const basePubMs = Math.round(performance.now() - basePubStart);
      await svc.cleanup(eventId, baseDraft.id, user);

      const extraRealPollSec = Number((((basePages - 1) * (3000 - BASELINE_POLL_INTERVAL_MS)) / 1000).toFixed(1));
      results.push({
        scale: scale.label,
        mode: 'BASELINE (12/page, serial)',
        records: scale.total,
        wallMs: baseWallMs,
        publishMs: basePubMs,
        recordsPerMin: Math.round((scale.total / Math.max(1, baseWallMs)) * 60_000),
        calls: spark.stats.calls,
        waves: basePages,
        retries: baseErrors,
        repairedNames: spark.stats.injectedDups,
        peakConcurrency: spark.stats.peakInFlight,
        p50CallMs: percentile(spark.stats.latenciesMs, 50),
        p95CallMs: percentile(spark.stats.latenciesMs, 95),
        queueWaitMs: baseQueueWaitMs,
        admissionMs: 0,
        inferenceMs: Math.round(spark.stats.latenciesMs.reduce((a, b) => a + b, 0)),
        validationMs: 0,
        dbWriteMs: Math.max(0, baseWallMs - baseQueueWaitMs - Math.round(spark.stats.latenciesMs.reduce((a, b) => a + b, 0))),
        peakRssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
        errors: baseErrors,
        projected3000msPollAddedSec: extraRealPollSec,
      });

      // 2. OPTIMIZED AG-AI01 (DETAILED wave engine: adaptive 20-25/page, bounded concurrency=3, immediate 10ms continuation)
      spark.resetStats();
      const optDraft = await svc.startDraft(
        eventId,
        { preset: 'CUSTOM', counts: scale.counts, seed: 2000 + scale.total, brief: 'Benchmark regionální uzel', strategy: 'DETAILED', requestId: generateId() },
        user,
      );
      const optStart = performance.now();
      queue.onModuleInit();
      queue.scheduleImmediateTick(0);
      let optState = await svc.get(eventId, optDraft.id, user);
      while (optState.generation?.state !== 'COMPLETED' && optState.generation?.state !== 'FAILED') {
        await delay(15);
        optState = await svc.get(eventId, optDraft.id, user);
      }
      queue.onModuleDestroy();
      const optWallMs = Math.round(performance.now() - optStart);
      if (optState.generation?.state !== 'COMPLETED') {
        throw new Error(`Optimized draft failed for ${scale.label}: ${optState.generation?.error}`);
      }
      const [rawOpt] = await db.select().from(scenarioDataBatches).where(eq(scenarioDataBatches.id, optDraft.id));
      const m = (rawOpt?.configuration as any)?.generationJob?.metrics;

      const optPubStart = performance.now();
      await svc.publish(eventId, optDraft.id, user);
      const optPubMs = Math.round(performance.now() - optPubStart);
      await svc.cleanup(eventId, optDraft.id, user);

      results.push({
        scale: scale.label,
        mode: 'OPTIMIZED AG-AI01 (DETAILED)',
        records: scale.total,
        wallMs: optWallMs,
        publishMs: optPubMs,
        recordsPerMin: Math.round((scale.total / Math.max(1, optWallMs)) * 60_000),
        calls: m?.inferenceCalls ?? spark.stats.calls,
        waves: m?.waves ?? 0,
        retries: m?.retries ?? 0,
        repairedNames: m?.repairedNames ?? 0,
        peakConcurrency: spark.stats.peakInFlight,
        p50CallMs: percentile(spark.stats.latenciesMs, 50),
        p95CallMs: percentile(spark.stats.latenciesMs, 95),
        queueWaitMs: m?.queueWaitMs ?? 0,
        admissionMs: m?.admissionMs ?? 0,
        inferenceMs: m?.inferenceMs ?? 0,
        validationMs: m?.validationMs ?? 0,
        dbWriteMs: m?.dbWriteMs ?? 0,
        peakRssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
        errors: 0,
      });

      // 3. FAST HYBRID (1 Spark blueprint call + deterministic world synthesis + publish)
      spark.resetStats();
      const fastQueue = new ScenarioGenerationService(database, auth, svc);
      const fastDraft = await svc.startDraft(
        eventId,
        { preset: 'CUSTOM', counts: scale.counts, seed: 3000 + scale.total, brief: 'Benchmark regionální uzel', strategy: 'FAST', requestId: generateId() },
        user,
      );
      const fastStart = performance.now();
      await fastQueue.tick({ autoContinue: false });
      const fastWallMs = Math.round(performance.now() - fastStart);
      const [rawFast] = await db.select().from(scenarioDataBatches).where(eq(scenarioDataBatches.id, fastDraft.id));
      const fm = (rawFast?.configuration as any)?.generationJob?.metrics;
      const fastPubStart = performance.now();
      await svc.publish(eventId, fastDraft.id, user);
      const fastPubMs = Math.round(performance.now() - fastPubStart);
      await svc.cleanup(eventId, fastDraft.id, user);

      results.push({
        scale: scale.label,
        mode: 'OPTIMIZED AG-AI01 (FAST)',
        records: scale.total,
        wallMs: fastWallMs,
        publishMs: fastPubMs,
        recordsPerMin: Math.round((scale.total / Math.max(1, fastWallMs)) * 60_000),
        calls: fm?.inferenceCalls ?? spark.stats.calls,
        waves: fm?.waves ?? 1,
        retries: 0,
        repairedNames: 0,
        peakConcurrency: spark.stats.peakInFlight,
        p50CallMs: percentile(spark.stats.latenciesMs, 50),
        p95CallMs: percentile(spark.stats.latenciesMs, 95),
        queueWaitMs: fm?.queueWaitMs ?? 0,
        admissionMs: fm?.admissionMs ?? 0,
        inferenceMs: fm?.inferenceMs ?? 0,
        validationMs: fm?.validationMs ?? 0,
        dbWriteMs: fm?.dbWriteMs ?? 0,
        peakRssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
        errors: 0,
      });
    }

    console.log('\n=== AG-AI01 LOCAL SYNTHETIC CONTROLLED-PROVIDER BENCHMARK ===');
    console.log(`Config: TTFT=${MOCK_TTFT_MS}ms, perRecord=${MOCK_PER_RECORD_MS}ms, baselinePoll=${BASELINE_POLL_INTERVAL_MS}ms (real prod baseline=3000ms), CYRIS_AI_MAX_CONCURRENT=4 (regularLimit=3)`);
    console.log(JSON.stringify(results, null, 2));

    if (process.env.BENCH_MIXED === 'true') {
      // 4. MIXED-WORKLOAD ADMISSION FAIRNESS BENCHMARK:
      // 108-record SCENARIO_DATA DETAILED generation running concurrently with
      // 6 interactive LEGAL_RESEARCH queries + 2 EXCON SUPPORT_REPLY calls.
      spark.resetStats();
      await (admission as any).redis.del('cyris:{ai-admission}:interactive-active-until');
      const mixedDraft = await svc.startDraft(
        eventId,
        { preset: 'CUSTOM', counts: SCALES[0]!.counts, seed: 4040, brief: 'Smíšený provoz Spark', strategy: 'DETAILED', requestId: generateId() },
        user,
      );
      const mixedQueue = new ScenarioGenerationService(database, auth, svc);
      const legalAdmissionMs: number[] = [];
      const supportAdmissionMs: number[] = [];
      let legalErrors = 0;
      let supportErrors = 0;

      const mixedStart = performance.now();
      mixedQueue.onModuleInit();
      mixedQueue.scheduleImmediateTick(0);

      const interactiveWork = Promise.all([
        ...Array.from({ length: 6 }, async (_, idx) => {
          await delay(80 + idx * 140);
          try {
            const res = await ai.execute({
              eventId,
              userId: null,
              operationType: 'LEGAL_RESEARCH',
              promptTemplateVersion: 'legal-bench-v1',
              messages: [
                { role: 'system', content: 'Return JSON summary.' },
                { role: 'user', content: `Legal query #${idx}` },
              ],
              options: { maxTokens: 256, timeoutMs: 10_000 },
            });
            legalAdmissionMs.push(res.admissionMs ?? 0);
          } catch {
            legalErrors++;
          }
        }),
        ...Array.from({ length: 2 }, async (_, idx) => {
          await delay(150 + idx * 350);
          try {
            const res = await ai.execute({
              eventId,
              userId: null,
              operationType: 'SUPPORT_REPLY',
              promptTemplateVersion: 'support-bench-v1',
              messages: [
                { role: 'system', content: 'Return JSON summary.' },
                { role: 'user', content: `Support query #${idx}` },
              ],
              options: { maxTokens: 256, timeoutMs: 10_000 },
            });
            supportAdmissionMs.push(res.admissionMs ?? 0);
          } catch {
            supportErrors++;
          }
        }),
      ]);

      let mixedState = await svc.get(eventId, mixedDraft.id, user);
      while (mixedState.generation?.state !== 'COMPLETED' && mixedState.generation?.state !== 'FAILED') {
        await delay(15);
        mixedState = await svc.get(eventId, mixedDraft.id, user);
      }
      await interactiveWork;
      mixedQueue.onModuleDestroy();
      const mixedWallMs = Math.round(performance.now() - mixedStart);
      await svc.cleanup(eventId, mixedDraft.id, user);

      console.log('\n=== MIXED-WORKLOAD ADMISSION FAIRNESS (SCENARIO_DATA + LEGAL_RESEARCH + SUPPORT_REPLY) ===');
      console.log(JSON.stringify({
        scenarioState: mixedState.generation?.state,
        scenarioPrepared: mixedState.prepared,
        totalWallMs: mixedWallMs,
        peakTotalConcurrency: spark.stats.peakInFlight,
        legalResearch: {
          count: 6,
          errors: legalErrors,
          p50AdmissionMs: percentile(legalAdmissionMs, 50),
          p95AdmissionMs: percentile(legalAdmissionMs, 95),
          maxAdmissionMs: Math.max(0, ...legalAdmissionMs),
        },
        supportReply: {
          count: 2,
          errors: supportErrors,
          p50AdmissionMs: percentile(supportAdmissionMs, 50),
          p95AdmissionMs: percentile(supportAdmissionMs, 95),
          maxAdmissionMs: Math.max(0, ...supportAdmissionMs),
        },
      }, null, 2));
    }
  } finally {
    queue.onModuleDestroy();
    admission.onModuleDestroy();
    await spark.close();
    await closeDatabaseConnection();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
