import * as crypto from 'node:crypto';
import {
  Injectable,
  HttpException,
  HttpStatus,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { QueueService } from '../queue/queue.service.js';

export interface RateLimitOptions {
  maxAttempts: number;
  windowSeconds: number;
}

export interface EnforceRateLimitParams extends RateLimitOptions {
  bucket: string;
  subject: string;
  message?: string;
  unavailableMessage?: string;
}

/**
 * Atomic fixed-window counter: sets TTL ONLY on initial creation (count == 1)
 * so repeated retries never slide/reset the window. If a legacy key lacks a TTL
 * (ttl < 0), sets the window expiration to prevent permanent key leaks.
 */
export const FIXED_WINDOW_INCREMENT_LUA = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
else
  local ttl = redis.call('TTL', KEYS[1])
  if ttl < 0 then
    redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
  end
end
return count
`;

@Injectable()
export class RateLimitService {
  private readonly logger = new Logger(RateLimitService.name);

  // Defaults: 5 attempts per minute per login identifier, 20 attempts per minute per IP
  private readonly identifierLimits: RateLimitOptions = { maxAttempts: 5, windowSeconds: 60 };
  private readonly ipLimits: RateLimitOptions = { maxAttempts: 20, windowSeconds: 60 };

  constructor(private readonly queueService: QueueService) {}

  private get redis() {
    return this.queueService.interactiveClient ?? this.queueService.client;
  }

  private hashIdentifier(identifier: string): string {
    const normalized = identifier.trim().toLowerCase();
    return crypto.createHash('sha256').update(normalized).digest('hex');
  }

  /**
   * Checks and enforces rate limits for a login attempt.
   * Increments both identifier-based and IP-based counters in Redis.
   */
  async checkLoginRateLimit(identifier: string, ipAddress: string): Promise<void> {
    const hashedId = this.hashIdentifier(identifier);
    const cleanIp = (ipAddress || 'unknown').replace(/[^a-zA-Z0-9_.:-]/g, '');

    const idKey = `cyris:ratelimit:id:${hashedId}`;
    const ipKey = `cyris:ratelimit:ip:${cleanIp}`;

    const [idCount, ipCount] = await Promise.all([
      this.incrementKey(
        idKey,
        this.identifierLimits.windowSeconds,
        'Sign-in temporarily unavailable. Please retry when the service is healthy.'
      ),
      this.incrementKey(
        ipKey,
        this.ipLimits.windowSeconds,
        'Sign-in temporarily unavailable. Please retry when the service is healthy.'
      ),
    ]);

    if (idCount > this.identifierLimits.maxAttempts) {
      this.logger.warn(
        `Rate limit exceeded for login identifier (hash: ${hashedId.slice(0, 10)}...) (${idCount}/${this.identifierLimits.maxAttempts})`
      );
      throw new HttpException(
        'Too many login attempts. Please try again later.',
        HttpStatus.TOO_MANY_REQUESTS
      );
    }

    if (ipCount > this.ipLimits.maxAttempts) {
      this.logger.warn(
        `Rate limit exceeded for source IP '${cleanIp}' (${ipCount}/${this.ipLimits.maxAttempts})`
      );
      throw new HttpException(
        'Too many requests from this network. Please try again later.',
        HttpStatus.TOO_MANY_REQUESTS
      );
    }
  }

  /** Separate IP-only OIDC budgets; never lock all users of an IdP out. */
  async checkOidcRateLimit(ipAddress:string, phase:'authorize'|'callback'):Promise<void> {
    await this.enforceLimit({bucket:'oidc:'+phase,subject:ipAddress||'unknown',maxAttempts:30,windowSeconds:60,
      message:'Too many OIDC requests. Please retry later.',
      unavailableMessage:'Sign-in temporarily unavailable. Please retry when the service is healthy.'});
  }

  /**
   * Enforces a fixed-window rate limit for an arbitrary operational bucket
   * (e.g., document uploads, AI writing-assist). Fails closed (503) if Redis is unavailable.
   */
  async enforceLimit(params: EnforceRateLimitParams): Promise<void> {
    const safeBucket = params.bucket.replace(/[^a-zA-Z0-9._:-]/g, '_');
    const hashedSubject = this.hashIdentifier(params.subject);
    const key = `cyris:ratelimit:${safeBucket}:${hashedSubject}`;

    const count = await this.incrementKey(
      key,
      params.windowSeconds,
      params.unavailableMessage ?? 'Rate limiting temporarily unavailable. Please retry shortly.'
    );

    if (count > params.maxAttempts) {
      this.logger.warn(
        `Rate limit exceeded for bucket '${safeBucket}' subject (hash: ${hashedSubject.slice(0, 10)}...) (${count}/${params.maxAttempts})`
      );
      throw new HttpException(
        params.message ?? 'Too many requests. Please try again later.',
        HttpStatus.TOO_MANY_REQUESTS
      );
    }
  }

  /**
   * Atomically increments a Redis fixed-window key via Lua script.
   * Sets expiration ONLY when count == 1 (preserving the fixed window).
   * Fails closed with HTTP 503 if Redis errors, times out, or returns an invalid count.
   */
  private async incrementKey(
    key: string,
    ttlSeconds: number,
    unavailableMessage: string
  ): Promise<number> {
    try {
      const raw = await this.redis.eval(FIXED_WINDOW_INCREMENT_LUA, 1, key, ttlSeconds);
      const count = raw;
      if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 1) {
        throw new Error('Redis rate-limit atomic increment failed');
      }
      return count;
    } catch (err) {
      this.logger.error('Redis rate limit unavailable');
      // Fail closed: an unreachable or timed-out Redis instance must not bypass rate limits.
      throw new ServiceUnavailableException(unavailableMessage);
    }
  }

  /**
   * Resets rate limit counters upon successful login.
   */
  async resetLoginRateLimit(identifier: string): Promise<void> {
    const hashedId = this.hashIdentifier(identifier);
    const idKey = `cyris:ratelimit:id:${hashedId}`;
    try {
      await this.redis.del(idKey);
    } catch (err) {
      this.logger.error('Redis rate-limit reset unavailable');
    }
  }
}
