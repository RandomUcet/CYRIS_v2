import { createHash, timingSafeEqual } from 'node:crypto';
import {
  BadGatewayException,
  BadRequestException,
  GatewayTimeoutException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
  type OnModuleDestroy,
} from '@nestjs/common';
import { Agent, fetch as undiciFetch, type Response as UndiciResponse } from 'undici';
import { isLocalOrPrivateSparkEndpoint } from '@cyris/config';
import { ConfigService } from '../config/config.service.js';
import { AIAdmissionService, type AIAdmissionDetailedSnapshot } from './ai-admission.service.js';

const MAX_CHAT_MESSAGES = 8;
const MAX_MESSAGE_CHARS = 12_000;
const MAX_TOTAL_CHAT_CHARS = 16_000;
const MAX_EMBEDDING_INPUT_CHARS = 4_000;
const MAX_CHAT_RESPONSE_BYTES = 256 * 1024;
const MAX_EMBEDDING_RESPONSE_BYTES = 512 * 1024;
const MAX_PROBE_RESPONSE_BYTES = 64 * 1024;
const HEALTH_PROBE_TIMEOUT_MS = 3_000;
const ALLOWED_ROLES = new Set(['system', 'user', 'assistant']);

interface ValidatedChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface ValidatedChatRequest {
  model: string;
  messages: ValidatedChatMessage[];
  maxTokens?: number;
  temperature?: number;
}

interface ValidatedEmbeddingRequest {
  model: string;
  input: string;
}

export interface CylabSparkHealthResponse {
  status: 'ok' | 'degraded' | 'maintenance';
  cyris_admission_connected: boolean;
  maintenance: boolean;
  degraded: boolean;
  cyris_support_waiting: number;
  cyris_regular_waiting: number;
  cyris_interactive_pressure: boolean;
  spark_chat_ready: boolean;
  spark_embedding_ready: boolean;
  chat_model: string;
  embedding_model: string;
}

export interface CylabSparkBrokerOptions {
  enabled: boolean;
  token: string;
  maintenance: boolean;
  chatUrl: string;
  embeddingUrl: string;
  chatModel: string;
  embeddingModel: string;
  maxTokens: number;
  timeoutMs: number;
}

function sha256Digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

function normalizeBaseUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/\/+$/, '');
}

function validateChatRequest(body: unknown): ValidatedChatRequest {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new BadRequestException('Invalid chat completion request payload');
  }
  const raw = body as Record<string, unknown>;
  const model = typeof raw.model === 'string' ? raw.model.trim() : '';
  if (!model || model.length > 160) {
    throw new BadRequestException('Invalid model field');
  }
  if (!Array.isArray(raw.messages) || raw.messages.length === 0 || raw.messages.length > MAX_CHAT_MESSAGES) {
    throw new BadRequestException(`messages must contain between 1 and ${MAX_CHAT_MESSAGES} entries`);
  }
  const messages: ValidatedChatMessage[] = [];
  let totalChars = 0;
  for (const entry of raw.messages) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new BadRequestException('Invalid chat message entry');
    }
    const row = entry as Record<string, unknown>;
    const role = row.role;
    const content = row.content;
    if (typeof role !== 'string' || !ALLOWED_ROLES.has(role)) {
      throw new BadRequestException('Unsupported chat message role');
    }
    if (typeof content !== 'string' || content.length === 0 || content.length > MAX_MESSAGE_CHARS) {
      throw new BadRequestException(`Chat message content must be 1..${MAX_MESSAGE_CHARS} characters`);
    }
    totalChars += content.length;
    if (totalChars > MAX_TOTAL_CHAT_CHARS) {
      throw new BadRequestException(`Total message length exceeds budget (${MAX_TOTAL_CHAT_CHARS} chars)`);
    }
    messages.push({ role: role as ValidatedChatMessage['role'], content });
  }

  let maxTokens: number | undefined;
  if (raw.max_tokens !== undefined) {
    if (typeof raw.max_tokens !== 'number' || !Number.isInteger(raw.max_tokens) || raw.max_tokens < 1 || raw.max_tokens > 1024) {
      throw new BadRequestException('max_tokens must be an integer between 1 and 1024');
    }
    maxTokens = raw.max_tokens;
  }

  let temperature: number | undefined;
  if (raw.temperature !== undefined) {
    if (typeof raw.temperature !== 'number' || !Number.isFinite(raw.temperature) || raw.temperature < 0 || raw.temperature > 1) {
      throw new BadRequestException('temperature must be a finite number between 0 and 1');
    }
    temperature = raw.temperature;
  }

  return { model, messages, maxTokens, temperature };
}

function validateEmbeddingRequest(body: unknown): ValidatedEmbeddingRequest {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new BadRequestException('Invalid embedding request payload');
  }
  const raw = body as Record<string, unknown>;
  const model = typeof raw.model === 'string' ? raw.model.trim() : '';
  if (!model || model.length > 160) {
    throw new BadRequestException('Invalid embedding model field');
  }
  if (typeof raw.input !== 'string' || raw.input.length === 0 || raw.input.length > MAX_EMBEDDING_INPUT_CHARS) {
    throw new BadRequestException(`Embedding input must be 1..${MAX_EMBEDDING_INPUT_CHARS} characters`);
  }
  return { model, input: raw.input };
}

async function readBoundedJson(response: UndiciResponse, maxBytes: number): Promise<Record<string, unknown>> {
  const reader = response.body?.getReader();
  if (!reader) {
    throw new BadGatewayException('Upstream Spark response has no body');
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new BadGatewayException('Upstream Spark response exceeded safety size limit');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const raw = Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength))).toString('utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new BadGatewayException('Upstream Spark returned malformed JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new BadGatewayException('Upstream Spark returned a non-object JSON payload');
  }
  return parsed as Record<string, unknown>;
}

/**
 * Isolated low-priority Spark admission broker for CYLAB Discord.
 *
 * Security & operational boundaries:
 * - Injects ONLY ConfigService and AIAdmissionService (zero database, exercise, or case access).
 * - Authenticates strictly via an independent bearer token (never CYRIS user sessions or master key).
 * - Admits all CYLAB inference through CYRIS's shared Redis AIAdmissionService in the `background`
 *   lane with an exclusive service scope (`cylab-discord-spark`) and zero wait-queue consumption,
 *   guaranteeing CYRIS `support` (EXCON) and `regular` workloads retain strict priority.
 * - Pins targets to configured private/local Spark endpoints with redirects disabled and no cloud fallback.
 */
@Injectable()
export class CylabSparkBrokerService implements OnModuleDestroy {
  private readonly logger = new Logger(CylabSparkBrokerService.name);
  private readonly directDispatcher = new Agent({ connect: { timeout: 3_000 } });
  private readonly opts: CylabSparkBrokerOptions;
  private readonly expectedTokenDigest: Buffer | null;

  constructor(
    config: ConfigService,
    private readonly admission: AIAdmissionService,
  ) {
    const v = config.values;
    const enabled = Boolean(v.CYRIS_CYLAB_SPARK_ENABLED);
    const token = (v.CYRIS_CYLAB_SPARK_TOKEN ?? '').trim();
    const chatUrl = normalizeBaseUrl(v.CYRIS_CYLAB_SPARK_CHAT_URL ?? 'http://10.15.69.2:8000/v1');
    const embeddingUrl = normalizeBaseUrl(v.CYRIS_CYLAB_SPARK_EMBEDDING_URL ?? 'http://10.15.69.2:8001/v1');

    this.opts = {
      enabled,
      token,
      maintenance: Boolean(v.CYRIS_CYLAB_SPARK_MAINTENANCE),
      chatUrl,
      embeddingUrl,
      chatModel: (v.CYRIS_CYLAB_SPARK_CHAT_MODEL ?? 'nvidia/Qwen3.8-27B-NVFP4').trim(),
      embeddingModel: (v.CYRIS_CYLAB_SPARK_EMBEDDING_MODEL ?? 'Qwen/Qwen3-Embedding-8B').trim(),
      maxTokens: Math.max(64, Math.min(1024, Number(v.CYRIS_CYLAB_SPARK_MAX_TOKENS ?? 600))),
      timeoutMs: Math.max(3_000, Math.min(60_000, Number(v.CYRIS_CYLAB_SPARK_TIMEOUT_MS ?? 25_000))),
    };
    this.expectedTokenDigest = token.length >= 24 ? sha256Digest(token) : null;
  }

  onModuleDestroy(): void {
    void this.directDispatcher.close().catch(() => undefined);
  }

  assertAuthenticated(authorizationHeader: string | string[] | undefined): void {
    if (!this.opts.enabled || !this.expectedTokenDigest) {
      throw new ServiceUnavailableException('CYLAB Spark admission broker is disabled');
    }
    if (typeof authorizationHeader !== 'string') {
      throw new UnauthorizedException('Missing CYLAB Spark bearer token');
    }
    const match = /^Bearer\s+([^\s]+)$/i.exec(authorizationHeader.trim());
    if (!match || !match[1]) {
      throw new UnauthorizedException('Malformed CYLAB Spark bearer token');
    }
    const providedDigest = sha256Digest(match[1]);
    if (!timingSafeEqual(providedDigest, this.expectedTokenDigest)) {
      throw new UnauthorizedException('Invalid CYLAB Spark service token');
    }
  }

  private assertPinnedEndpoints(): void {
    if (
      !isLocalOrPrivateSparkEndpoint(this.opts.chatUrl) ||
      !isLocalOrPrivateSparkEndpoint(this.opts.embeddingUrl)
    ) {
      throw new ServiceUnavailableException('Configured Spark endpoints failed private-network validation');
    }
  }

  private assertOperational(): void {
    if (!this.opts.enabled || !this.expectedTokenDigest) {
      throw new ServiceUnavailableException('CYLAB Spark admission broker is disabled');
    }
    if (this.opts.maintenance) {
      throw new ServiceUnavailableException('CYLAB Spark broker is in maintenance mode');
    }
    this.assertPinnedEndpoints();
  }

  private async probeSparkModel(baseUrl: string, expectedModel: string): Promise<boolean> {
    if (!isLocalOrPrivateSparkEndpoint(baseUrl)) return false;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), HEALTH_PROBE_TIMEOUT_MS);
    try {
      const response = await undiciFetch(`${baseUrl}/models`, {
        method: 'GET',
        redirect: 'error',
        signal: controller.signal,
        dispatcher: this.directDispatcher,
      });
      if (!response.ok) return false;
      const payload = await readBoundedJson(response, MAX_PROBE_RESPONSE_BYTES);
      const rows = payload.data;
      if (!Array.isArray(rows)) return false;
      return rows.some(
        (entry) =>
          Boolean(entry) &&
          typeof entry === 'object' &&
          !Array.isArray(entry) &&
          (entry as Record<string, unknown>).id === expectedModel,
      );
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  async health(): Promise<CylabSparkHealthResponse> {
    if (!this.opts.enabled || !this.expectedTokenDigest) {
      throw new ServiceUnavailableException('CYLAB Spark admission broker is disabled');
    }

    const [snapshot, sparkChatReady, sparkEmbeddingReady] = await Promise.all([
      this.admission.detailedSnapshot(),
      this.opts.maintenance ? Promise.resolve(false) : this.probeSparkModel(this.opts.chatUrl, this.opts.chatModel),
      this.opts.maintenance
        ? Promise.resolve(false)
        : this.probeSparkModel(this.opts.embeddingUrl, this.opts.embeddingModel),
    ]);

    const admissionConnected = snapshot !== null;
    const waitingSupport = snapshot?.waitingSupport ?? 0;
    const waitingRegular = snapshot?.waitingRegular ?? 0;
    const interactivePressure = snapshot?.interactivePressure ?? false;

    if (this.opts.maintenance) {
      return {
        status: 'maintenance',
        cyris_admission_connected: admissionConnected,
        maintenance: true,
        degraded: false,
        cyris_support_waiting: waitingSupport,
        cyris_regular_waiting: waitingRegular,
        cyris_interactive_pressure: interactivePressure,
        spark_chat_ready: false,
        spark_embedding_ready: false,
        chat_model: this.opts.chatModel,
        embedding_model: this.opts.embeddingModel,
      };
    }

    const endpointsValid =
      isLocalOrPrivateSparkEndpoint(this.opts.chatUrl) &&
      isLocalOrPrivateSparkEndpoint(this.opts.embeddingUrl);
    const degraded = !admissionConnected || !endpointsValid || !sparkChatReady || !sparkEmbeddingReady;

    return {
      status: degraded ? 'degraded' : 'ok',
      cyris_admission_connected: admissionConnected,
      maintenance: false,
      degraded,
      cyris_support_waiting: waitingSupport,
      cyris_regular_waiting: waitingRegular,
      cyris_interactive_pressure: interactivePressure,
      spark_chat_ready: sparkChatReady,
      spark_embedding_ready: sparkEmbeddingReady,
      chat_model: this.opts.chatModel,
      embedding_model: this.opts.embeddingModel,
    };
  }

  private assertCyrisPriorityHeadroom(snapshot: AIAdmissionDetailedSnapshot | null): void {
    if (!snapshot) {
      throw new ServiceUnavailableException('CYRIS Redis AI admission is unavailable');
    }
    if (snapshot.waitingSupport > 0 || snapshot.waitingRegular > 0 || snapshot.interactivePressure) {
      throw new HttpException(
        'Spark capacity is reserved for active CYRIS/EXCON workloads',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (snapshot.limit <= 1 && snapshot.active > 0) {
      throw new HttpException(
        'Spark single-slot capacity is currently busy',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async runUnderSharedAdmission<T>(
    clientSignal: AbortSignal | undefined,
    work: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    if (clientSignal?.aborted) {
      throw new HttpException('Client disconnected before Spark admission', 499);
    }

    const snapshot = await this.admission.detailedSnapshot();
    this.assertCyrisPriorityHeadroom(snapshot);

    return this.admission.run(
      'background',
      'cylab-discord',
      this.opts.timeoutMs,
      async () => {
        const controller = new AbortController();
        let timedOut = false;
        const onClientAbort = () => controller.abort();
        if (clientSignal) {
          if (clientSignal.aborted) {
            throw new HttpException('Client disconnected', 499);
          }
          clientSignal.addEventListener('abort', onClientAbort, { once: true });
        }
        const timer = setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, this.opts.timeoutMs);

        try {
          return await work(controller.signal);
        } catch (err) {
          if (timedOut) {
            throw new GatewayTimeoutException('Spark upstream request timed out');
          }
          if (clientSignal?.aborted) {
            throw new HttpException('Client disconnected during Spark inference', 499);
          }
          if (err instanceof HttpException) throw err;
          this.logger.warn(`CYLAB Spark upstream error: ${err instanceof Error ? err.name : 'unknown'}`);
          throw new BadGatewayException('Spark upstream inference failed');
        } finally {
          clearTimeout(timer);
          clientSignal?.removeEventListener('abort', onClientAbort);
        }
      },
      'cylab-discord-spark',
      false, // Never consume CYRIS wait-queue slots.
      false,
    );
  }

  async chatCompletions(
    body: unknown,
    clientSignal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    this.assertOperational();

    const req = validateChatRequest(body);
    if (req.model !== this.opts.chatModel) {
      throw new BadRequestException(`Unsupported model; only ${this.opts.chatModel} is permitted`);
    }
    const maxTokens = req.maxTokens ?? Math.min(320, this.opts.maxTokens);
    if (maxTokens > this.opts.maxTokens) {
      throw new BadRequestException(`max_tokens exceeds CYLAB broker budget (${this.opts.maxTokens})`);
    }

    const upstreamBody = {
      model: this.opts.chatModel,
      messages: req.messages.map((m) => ({ role: m.role, content: m.content })),
      max_tokens: maxTokens,
      temperature: req.temperature ?? 0.2,
      stream: false,
      chat_template_kwargs: { enable_thinking: false },
    };

    return this.runUnderSharedAdmission(clientSignal, async (signal) => {
      const response = await undiciFetch(`${this.opts.chatUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(upstreamBody),
        redirect: 'error',
        signal,
        dispatcher: this.directDispatcher,
      });

      if (response.status === 429) {
        throw new HttpException('Spark backend is busy', HttpStatus.TOO_MANY_REQUESTS);
      }
      if (response.status === 503) {
        throw new ServiceUnavailableException('Spark chat backend is unavailable');
      }
      if (!response.ok) {
        throw new BadGatewayException(`Spark chat backend returned HTTP ${response.status}`);
      }

      const data = await readBoundedJson(response, MAX_CHAT_RESPONSE_BYTES);
      const choices = data.choices;
      if (!Array.isArray(choices) || choices.length === 0) {
        throw new BadGatewayException('Spark chat backend returned no choices');
      }
      const first = choices[0] as Record<string, unknown> | undefined;
      const message = first?.message as Record<string, unknown> | undefined;
      if (!message || typeof message.content !== 'string') {
        throw new BadGatewayException('Spark chat backend returned invalid message content');
      }

      return {
        id: typeof data.id === 'string' ? data.id : 'cylab-spark',
        model: this.opts.chatModel,
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content: message.content },
            finish_reason: typeof first?.finish_reason === 'string' ? first.finish_reason : 'stop',
          },
        ],
        ...(data.usage && typeof data.usage === 'object' ? { usage: data.usage } : {}),
      };
    });
  }

  async embeddings(
    body: unknown,
    clientSignal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    this.assertOperational();

    const req = validateEmbeddingRequest(body);
    if (req.model !== this.opts.embeddingModel) {
      throw new BadRequestException(`Unsupported model; only ${this.opts.embeddingModel} is permitted`);
    }

    const upstreamBody = {
      model: this.opts.embeddingModel,
      input: req.input,
    };

    return this.runUnderSharedAdmission(clientSignal, async (signal) => {
      const response = await undiciFetch(`${this.opts.embeddingUrl}/embeddings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(upstreamBody),
        redirect: 'error',
        signal,
        dispatcher: this.directDispatcher,
      });

      if (response.status === 429) {
        throw new HttpException('Spark embedding backend is busy', HttpStatus.TOO_MANY_REQUESTS);
      }
      if (response.status === 503) {
        throw new ServiceUnavailableException('Spark embedding backend is unavailable');
      }
      if (!response.ok) {
        throw new BadGatewayException(`Spark embedding backend returned HTTP ${response.status}`);
      }

      const data = await readBoundedJson(response, MAX_EMBEDDING_RESPONSE_BYTES);
      const rows = data.data;
      if (!Array.isArray(rows) || rows.length === 0) {
        throw new BadGatewayException('Spark embedding backend returned no vectors');
      }
      const first = rows[0] as Record<string, unknown> | undefined;
      const vector = first?.embedding;
      if (
        !Array.isArray(vector) ||
        vector.length === 0 ||
        !vector.every((v) => typeof v === 'number' && Number.isFinite(v))
      ) {
        throw new BadGatewayException('Spark embedding backend returned an invalid embedding vector');
      }

      return {
        model: this.opts.embeddingModel,
        data: [{ index: 0, embedding: vector }],
      };
    });
  }
}
