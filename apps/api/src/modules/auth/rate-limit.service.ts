import * as crypto from 'node:crypto';
import { Injectable, HttpException, HttpStatus, Logger, ServiceUnavailableException } from '@nestjs/common';
import { QueueService } from '../queue/queue.service.js';

export interface RateLimitOptions {
  maxAttempts: number;
  windowSeconds: number;
}

@Injectable()
export class RateLimitService {
  private readonly logger = new Logger(RateLimitService.name);

  // Defaults: 5 attempts per minute per login identifier, 20 attempts per minute per IP
  private readonly identifierLimits: RateLimitOptions = { maxAttempts: 5, windowSeconds: 60 };
  private readonly ipLimits: RateLimitOptions = { maxAttempts: 20, windowSeconds: 60 };

  constructor(private readonly queueService: QueueService) {}

  private get redis() {
    return this.queueService.client;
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
      this.incrementKey(idKey, this.identifierLimits.windowSeconds),
      this.incrementKey(ipKey, this.ipLimits.windowSeconds),
    ]);

    if (idCount > this.identifierLimits.maxAttempts) {
      this.logger.warn(`Rate limit exceeded for login identifier (hash: ${hashedId.slice(0, 10)}...) (${idCount}/${this.identifierLimits.maxAttempts})`);
      throw new HttpException(
        'Too many login attempts. Please try again later.',
        HttpStatus.TOO_MANY_REQUESTS
      );
    }

    if (ipCount > this.ipLimits.maxAttempts) {
      this.logger.warn(`Rate limit exceeded for source IP '${cleanIp}' (${ipCount}/${this.ipLimits.maxAttempts})`);
      throw new HttpException(
        'Too many requests from this network. Please try again later.',
        HttpStatus.TOO_MANY_REQUESTS
      );
    }
  }

  /** Separate IP-only OIDC budgets; never lock all users of an IdP out
   * because one browser repeatedly starts a flow. */
  async checkOidcRateLimit(ipAddress:string,phase:'authorize'|'callback'):Promise<void>{
    const key=`cyris:ratelimit:oidc:${phase}:${this.hashIdentifier(ipAddress||'unknown')}`;
    const count=await this.incrementKey(key,60);
    if(count>30)throw new HttpException('Too many OIDC requests. Please retry later.',HttpStatus.TOO_MANY_REQUESTS);
  }

  /**
   * Atomically increments a Redis key and ensures TTL expiration is set.
   */
  private async incrementKey(key: string, ttlSeconds: number): Promise<number> {
    try {
      // Fixed window: further attempts never extend the original deadline.
      // Repair a legacy key without TTL atomically; a client crash cannot leave
      // an indefinite account lock between increment and expiration.
      const count=await this.redis.eval(
        "local n=redis.call('INCR',KEYS[1]); if n==1 or redis.call('TTL',KEYS[1])<0 then redis.call('EXPIRE',KEYS[1],ARGV[1]); end; return n",
        1,key,ttlSeconds);
      if(typeof count!=='number'||!Number.isSafeInteger(count)||count<1)throw new Error('Invalid Redis counter');
      return count;
    } catch (err) {
      this.logger.error('Redis rate limit unavailable');
      // Fail closed: an unreachable Redis cluster must not disable brute-force
      // protection. Session issuance requires Redis in this deployment anyway.
      throw new ServiceUnavailableException('Sign-in temporarily unavailable. Please retry when the service is healthy.');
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
