import { Injectable, OnModuleDestroy, Logger } from '@nestjs/common';
import { Redis, type RedisOptions } from 'ioredis';
import { Queue, type QueueOptions } from 'bullmq';
import { ConfigService } from '../config/config.service.js';

export const INTERACTIVE_REDIS_COMMAND_TIMEOUT_MS = 2000;
export const INTERACTIVE_REDIS_CONNECT_TIMEOUT_MS = 2000;

/**
 * Parses a REDIS_URL (redis:// or rediss://) into base ioredis connection options,
 * properly decoding URL-encoded credentials, database index, and TLS transport.
 */
export function parseRedisConnectionOptions(redisUrl: string): RedisOptions {
  const url = new URL(redisUrl);
  if (!['redis:', 'rediss:'].includes(url.protocol)) throw new Error('Unsupported Redis protocol');
  const database = url.pathname.replace(/^\//, '') || '0';
  if (!/^\d+$/.test(database) || !Number.isSafeInteger(Number(database))) throw new Error('Invalid Redis database');
  const options: RedisOptions = {
    host: url.hostname.replace(/^\[|\]$/g, ''),
    port: Number(url.port) || 6379,
  };

  if (url.username) {
    options.username = decodeURIComponent(url.username);
  }
  if (url.password) {
    options.password = decodeURIComponent(url.password);
  }

  options.db = Number(database);

  if (url.protocol === 'rediss:') {
    options.tls = {};
  }

  return options;
}

/**
 * BullMQ requires maxRetriesPerRequest: null for blocking worker/queue operations.
 */
export function buildBullMqRedisOptions(redisUrl: string): RedisOptions {
  return {
    ...parseRedisConnectionOptions(redisUrl),
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  };
}

/**
 * Interactive request-path Redis options (sessions, rate limiting, readiness checks).
 * Keeps default offline queue enabled so early boot and transient reconnect commands
 * succeed cleanly, while bounding failure latency via maxRetriesPerRequest + timeouts.
 */
export function buildInteractiveRedisOptions(redisUrl: string): RedisOptions {
  return {
    ...parseRedisConnectionOptions(redisUrl),
    maxRetriesPerRequest: 1,
    commandTimeout: INTERACTIVE_REDIS_COMMAND_TIMEOUT_MS,
    connectTimeout: INTERACTIVE_REDIS_CONNECT_TIMEOUT_MS,
    enableReadyCheck: true,
    autoResendUnfulfilledCommands: false,
    retryStrategy: attempt => Math.min(attempt * 200, 3000),
  };
}

@Injectable()
export class QueueService implements OnModuleDestroy {
  private readonly logger = new Logger(QueueService.name);
  private readonly interactiveRedisClient: Redis;
  private readonly redisOptions: RedisOptions;
  private readonly interactiveRedisOptions: RedisOptions;

  constructor(private readonly configService: ConfigService) {
    const redisUrl = this.configService.values.REDIS_URL;

    this.redisOptions = buildBullMqRedisOptions(redisUrl);
    this.interactiveRedisOptions = buildInteractiveRedisOptions(redisUrl);

    this.interactiveRedisClient = new Redis(this.interactiveRedisOptions);

    this.interactiveRedisClient.on('error', () => this.logger.warn('Redis connection unavailable'));
  }

  get client(): Redis {
    // Legacy request-path callers (OIDC, preview, admin) also need bounded waits.
    return this.interactiveRedisClient;
  }

  /**
   * Fail-fast Redis client for synchronous HTTP request-path operations
   * (session validation, rate limiting, health checks).
   */
  get interactiveClient(): Redis {
    return this.interactiveRedisClient;
  }

  get connectionOptions(): RedisOptions {
    return this.redisOptions;
  }

  get interactiveConnectionOptions(): RedisOptions {
    return this.interactiveRedisOptions;
  }

  /**
   * Factory to create typed BullMQ Queue instances configured for CYRIS infrastructure.
   */
  createQueue<DataType = unknown, ResultType = unknown>(
    name: string,
    options?: Partial<QueueOptions>
  ): Queue<DataType, ResultType> {
    return new Queue<DataType, ResultType>(name, {
      connection: this.redisOptions,
      ...options,
    });
  }

  /**
   * Pings the Redis server using the fail-fast interactive client and measures round-trip latency.
   */
  async verifyConnection(): Promise<{ ok: boolean; latencyMs: number }> {
    const start = Date.now();
    const result = await this.interactiveRedisClient.ping();
    const latencyMs = Date.now() - start;
    return { ok: result === 'PONG', latencyMs };
  }

  /**
   * Healthcheck helper for readiness endpoints.
   */
  async checkHealth(): Promise<{ status: 'up' | 'down'; latencyMs?: number; error?: string }> {
    try {
      const result = await this.verifyConnection();
      return result.ok
        ? { status: 'up', latencyMs: result.latencyMs }
        : { status: 'down', error: 'Unexpected ping response' };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Redis ping failed';
      this.logger.error(`Redis health check failed: ${message}`);
      return { status: 'down', error: 'Redis broker inaccessible' };
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.logger.log('Disconnecting Redis clients...');
    this.interactiveRedisClient.disconnect();
  }
}
