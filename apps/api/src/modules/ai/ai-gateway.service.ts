import { HttpException, Injectable, Logger } from '@nestjs/common';
import { eq, and, desc } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { IntegrationSecretService } from '../integrations/integration-secret.service.js';
import {
  integrations,
  aiRuns,
  IntegrationCategory,
  AIRunStatus,
} from '@cyris/db';
import {
  AICapability,
  type AICapabilityValue,
  type IntelligenceStatusResponse,
} from '@cyris/contracts';
import { generateId } from '@cyris/shared';
import {
  type AIProvider,
  type AIMessage,
  type AIGenerateOptions,
  type AIGenerateResult,
  type AIEmbeddingOptions,
  type AIEmbeddingResult,
} from './providers/ai-provider.interface.js';
import { OpenAICompatibleProvider } from './providers/openai-compatible.provider.js';

import { InferenceError } from './structured-output.js';
import { AIAdmissionService, inferenceTimeoutMs } from './ai-admission.service.js';

export interface ExecuteAIOperationParams {
  userId?: string | null;
  eventId?: string | null;
  capability?: AICapabilityValue;
  operationType: 'WRITING_ASSIST' | 'CASE_SUMMARY' | 'CATCH_ME_UP' | 'TIMELINE_EXPLAIN' | 'SUPPORT_REPLY' | 'SUPPORT_HANDOVER' | 'SCENARIO_DATA' | 'EXERCISE_ARCHITECT' | 'EXERCISE_ADVISOR' | 'LEGAL_RESEARCH' | 'SYSTEM_DIAGNOSTICS';
  promptTemplateVersion?: string;
  contextResourceIds?: string[];
  /** Internal server-derived scope; never supplied by the browser. */
  exclusiveScope?: string;
  /**
   * Internal server-only opt-in for worker-managed bounded parallel scenario
   * pages. Only honored for SCENARIO_DATA with an explicit per-slot exclusiveScope;
   * global concurrency, support-lane reservation, and backpressure still apply.
   */
  allowParallelBatchSlot?: boolean;
  messages: AIMessage[];
  options?: AIGenerateOptions;
}

export interface ExecuteAIOperationResult {
  text: string;
  model: string;
  durationMs: number;
  runId: string;
  admissionMs?: number;
  providerMs?: number;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}

@Injectable()
export class AIGatewayService {
  private readonly logger = new Logger(AIGatewayService.name);
  private readonly providerCache = new Map<
    string,
    {
      updatedAtMs: number;
      cachedAtMs: number;
      provider: OpenAICompatibleProvider;
      timeoutMs: number;
      model: string;
    }
  >();

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly integrationSecretService: IntegrationSecretService,
    private readonly admission: AIAdmissionService
  ) {}

  regularLaneCapacity(): number {
    return this.admission.regularCapacity;
  }

  /**
   * Retrieves the currently active and enabled AI provider instance.
   * Returns null if no active provider is configured.
   */
  async getActiveProvider(systemProfile?: 'DGX_SPARK'): Promise<{
    provider: AIProvider;
    integrationId: string;
    timeoutMs: number;
    model: string;
  } | null> {
    const db = this.databaseService.client;
    const [activeRow] = await db
      .select()
      .from(integrations)
      .where(
        and(
          eq(integrations.category, IntegrationCategory.AI_PROVIDER),
          eq(integrations.enabled, true),
          systemProfile ? eq(integrations.systemProfile, systemProfile) : undefined
        )
      )
      .orderBy(desc(integrations.updatedAt))
      .limit(1);

    if (!activeRow) {
      return null;
    }

    const updatedAtMs = activeRow.updatedAt ? activeRow.updatedAt.getTime() : 0;
    const nowMs = Date.now();
    const cached = this.providerCache.get(activeRow.id);
    if (cached && cached.updatedAtMs === updatedAtMs && nowMs - cached.cachedAtMs < 15_000) {
      return {
        provider: cached.provider,
        integrationId: activeRow.id,
        timeoutMs: cached.timeoutMs,
        model: cached.model,
      };
    }

    const config = (activeRow.config as Record<string, unknown>) || {};
    const apiKey = await this.integrationSecretService.getSecret(activeRow.id, 'API_KEY');
    const chatModel = String(config.chatModel || 'default-chat-model');
    const timeoutMs = inferenceTimeoutMs(Number(config.timeoutSeconds || 60) * 1000);

    const provider = new OpenAICompatibleProvider({
      id: activeRow.id,
      name: activeRow.name,
      endpoint: String(config.endpoint || 'http://localhost:8000/v1'),
      chatModel,
      embeddingEndpoint: config.embeddingEndpoint
        ? String(config.embeddingEndpoint)
        : undefined,
      embeddingModel: config.embeddingModel ? String(config.embeddingModel) : undefined,
      apiKey,
      timeoutSeconds: Number(config.timeoutSeconds || 60),
      tlsVerify: config.tlsVerify !== false,
    });

    if (this.providerCache.size >= 16) {
      const oldestKey = this.providerCache.keys().next().value;
      if (oldestKey) this.providerCache.delete(oldestKey);
    }
    this.providerCache.set(activeRow.id, { updatedAtMs, cachedAtMs: nowMs, provider, timeoutMs, model: chatModel });

    return {
      provider,
      integrationId: activeRow.id,
      timeoutMs,
      model: chatModel,
    };
  }

  admissionSnapshot(){return this.admission.snapshot();}

  detailedAdmissionSnapshot(){return this.admission.detailedSnapshot();}

  async embed(
    input: string | string[],
    options?: AIEmbeddingOptions
  ): Promise<AIEmbeddingResult> {
    const active = await this.getActiveProvider();
    if (!active) {
      throw new Error(
        'No Intelligence provider configured or enabled. CYRIS Intelligence actions are currently offline.'
      );
    }
    if (!active.provider.embed) {
      throw new Error('Configured AI Provider does not support embeddings.');
    }
    if (!active.provider.getCapabilities().includes(AICapability.EMBED)) {
      throw new Error('Configured AI Provider does not have embedding capability enabled.');
    }
    const timeoutMs = inferenceTimeoutMs(options?.timeoutMs ?? active.timeoutMs);
    const embed = active.provider.embed.bind(active.provider);
    return this.admission.run('regular', null, timeoutMs, () => embed(input, { ...options, timeoutMs }));
  }

  /**
   * Returns high-level Intelligence readiness and configuration status.
   */
  async getStatus(systemProfile?: 'DGX_SPARK'): Promise<IntelligenceStatusResponse> {
    const db = this.databaseService.client;
    const [activeRow] = await db
      .select()
      .from(integrations)
      .where(and(eq(integrations.category, IntegrationCategory.AI_PROVIDER),
        systemProfile ? eq(integrations.systemProfile, systemProfile) : undefined))
      .orderBy(desc(integrations.enabled), desc(integrations.updatedAt))
      .limit(1);

    if (!activeRow) {
      return {
        configured: false,
        enabled: false,
        status: 'NOT_CONFIGURED',
        capabilities: [],
      };
    }

    const config = (activeRow.config as Record<string, unknown>) || {};
    const chatModel = config.chatModel ? String(config.chatModel) : undefined;
    const capabilities: string[] = [AICapability.CHAT, AICapability.STREAM];
    if (config.embeddingModel) {
      capabilities.push(AICapability.EMBED);
    }

    return {
      configured: true,
      enabled: activeRow.enabled,
      status: activeRow.status,
      providerName: activeRow.name,
      chatModel,
      capabilities,
    };
  }

  /**
   * Executes an AI operation through the central gateway.
   * Handles provider resolution, execution, error containment, and auditable ai_runs recording.
   */
  async execute(params: ExecuteAIOperationParams): Promise<ExecuteAIOperationResult> {
    const startedAt = new Date();
    const runId = generateId();
    const active = await this.getActiveProvider(['SCENARIO_DATA','EXERCISE_ARCHITECT','EXERCISE_ADVISOR','LEGAL_RESEARCH','SYSTEM_DIAGNOSTICS'].includes(params.operationType) ? 'DGX_SPARK' : undefined);

    if (!active) {
      throw new Error(
        'No Intelligence provider configured or enabled. CYRIS Intelligence actions are currently offline.'
      );
    }

    const { provider, integrationId, model } = active;
    const requiredCap = params.capability || AICapability.CHAT;
    const caps = provider.getCapabilities();

    if (!caps.includes(requiredCap)) {
      throw new Error(
        `Configured AI Provider does not support required capability "${requiredCap}".`
      );
    }

    let status: (typeof AIRunStatus)[keyof typeof AIRunStatus] = AIRunStatus.SUCCESS;
    let errorCategory: string | null = null;
    let result: AIGenerateResult | null = null;
    const admissionStarted=performance.now();
    let admissionMs:number|null=null,providerMs:number|null=null;

    try {
      const support = params.operationType === 'SUPPORT_REPLY' || params.operationType === 'SUPPORT_HANDOVER';
      const background = params.operationType === 'SCENARIO_DATA';
      const lane = support ? 'support' : background ? 'background' : 'regular';
      const timeoutMs = inferenceTimeoutMs(params.options?.timeoutMs ?? active.timeoutMs);
      const allowParallelBatchSlot = Boolean(
        params.allowParallelBatchSlot &&
        background &&
        params.exclusiveScope
      );
      result = await this.admission.run(lane, params.userId, timeoutMs,
        async () => {
          admissionMs=Math.round(performance.now()-admissionStarted);
          const started=performance.now();
          try{return await provider.generate(params.messages, { ...params.options, timeoutMs });}
          finally{providerMs=Math.round(performance.now()-started);}
        }, params.exclusiveScope, true, allowParallelBatchSlot);
      return {
        text: result.text,
        model: result.model,
        durationMs: result.durationMs,
        runId,
        admissionMs: admissionMs ?? undefined,
        providerMs: providerMs ?? undefined,
        usage: result.usage,
      };
    } catch (err: unknown) {
      status = AIRunStatus.FAILED;
      if (err instanceof HttpException) {
        errorCategory = err.getStatus() === 429 ? 'CAPACITY' : 'ADMISSION_UNAVAILABLE';
        throw err;
      }
      const msg = err instanceof Error ? err.message : String(err);
      if(err instanceof InferenceError){
        errorCategory=err.category;
        if(err.category==='TIMEOUT')status=AIRunStatus.TIMED_OUT;
        throw err;
      }
      if (msg.toLowerCase().includes('timeout') || msg.toLowerCase().includes('aborted')) {
        status = AIRunStatus.TIMED_OUT;
        errorCategory = 'TIMEOUT';
      } else if (msg.includes('401') || msg.includes('403') || msg.includes('Authentication')) {
        errorCategory = 'AUTH_FAILED';
      } else if (msg.includes('ECONNREFUSED') || msg.includes('Connection refused') || msg.includes('fetch failed') || msg.includes('ENOTFOUND')) {
        errorCategory = 'UNREACHABLE';
      } else {
        errorCategory = 'PROVIDER_ERROR';
      }
      throw new InferenceError(errorCategory as ConstructorParameters<typeof InferenceError>[0]);
    } finally {
      const completedAt = new Date();
      const durationMs = completedAt.getTime() - startedAt.getTime();

      // Persist provenance metadata into ai_runs
      // CRITICAL: NEVER persist secrets, raw unbounded prompts, or full completions
      try {
        const db = this.databaseService.client;
        await db.insert(aiRuns).values({
          id: runId,
          userId: params.userId ?? null,
          eventId: params.eventId ?? null,
          providerId: integrationId,
          capability: requiredCap,
          operationType: params.operationType,
          model,
          promptTemplateVersion: params.promptTemplateVersion ?? '1.0',
          contextResourceIds: params.contextResourceIds ?? [],
          startedAt,
          completedAt,
          durationMs,
          status,
          usageMetadata: { ...result?.usage, admissionMs: admissionMs??Math.round(performance.now()-admissionStarted), providerMs },
          errorCategory,
        });
      } catch (logErr) {
        this.logger.error(`Failed to record ai_runs provenance: ${logErr}`);
      }
    }
  }
}
