import { Injectable, OnModuleDestroy, Logger } from '@nestjs/common';
import { Redis, type RedisOptions } from 'ioredis';
import { Queue, type QueueOptions } from 'bullmq';
import { ConfigService } from '../config/config.service.js';

@Injectable()
export class QueueService implements OnModuleDestroy {
  private readonly logger = new Logger(QueueService.name);
  private readonly redisClient: Redis;
  private readonly redisOptions: RedisOptions;

  constructor(private readonly configService: ConfigService) {
    const redisUrl = this.configService.values.REDIS_URL;
    const url = new URL(redisUrl);

    if(!['redis:','rediss:'].includes(url.protocol))throw new Error('Unsupported Redis protocol');
    const database=url.pathname.replace(/^\//,'')||'0';
    if(!/^\d+$/.test(database)||!Number.isSafeInteger(Number(database)))throw new Error('Invalid Redis database');
    this.redisOptions = {
      host: url.hostname.replace(/^\[|\]$/g,''),
      port: Number(url.port) || 6379,
      username: url.username ? decodeURIComponent(url.username) : undefined,
      password: url.password ? decodeURIComponent(url.password) : undefined,
      db:Number(database),
      ...(url.protocol==='rediss:'?{tls:{}}:{}),
      maxRetriesPerRequest: null, // BullMQ connection policy only
      enableReadyCheck: true,
    };

    // HTTP request-path commands must not inherit BullMQ's unlimited retry policy.
    // Fail quickly while Redis is unavailable; reconnect in the background.
    this.redisClient = new Redis({...this.redisOptions,
      maxRetriesPerRequest:1,enableOfflineQueue:false,connectTimeout:3000,
      commandTimeout:3000,autoResendUnfulfilledCommands:false,
      retryStrategy:attempt=>Math.min(attempt*200,3000),
    });
    this.redisClient.on('error',()=>this.logger.warn('Redis connection unavailable'));
  }

  get client(): Redis {
    return this.redisClient;
  }

  get connectionOptions(): RedisOptions {
    return this.redisOptions;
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
   * Pings the Redis server and measures round-trip latency.
   */
  async verifyConnection(): Promise<{ ok: boolean; latencyMs: number }> {
    const start = Date.now();
    const result = await this.redisClient.ping();
    const latencyMs = Date.now() - start;
    return { ok: result === 'PONG', latencyMs };
  }

  /**
   * Healthcheck helper for readiness endpoints.
   */
  async checkHealth(): Promise<{ status: 'up' | 'down'; latencyMs?: number; error?: string }> {
    try {
      const result = await this.verifyConnection();
      return result.ok ? { status: 'up', latencyMs: result.latencyMs } : { status: 'down', error: 'Unexpected ping response' };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Redis ping failed';
      this.logger.error(`Redis health check failed: ${message}`);
      return { status: 'down', error: 'Redis broker inaccessible' };
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.logger.log('Disconnecting Redis client...');
    // No pending offline commands to flush; bounded shutdown even during outage.
    this.redisClient.disconnect();
  }
}
