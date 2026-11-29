import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { HttpException, ServiceUnavailableException } from '@nestjs/common';
import { RateLimitService, FIXED_WINDOW_INCREMENT_LUA } from './rate-limit.service.js';
import type { QueueService } from '../queue/queue.service.js';
import { readFileSync } from 'node:fs';

describe('Login protections', () => {
  it('fails closed when Redis cannot enforce attempts', async () => {
    const queue = { client: { async eval() { throw new Error('Redis unavailable'); } } };
    const limiter = new RateLimitService(queue as unknown as QueueService);
    await assert.rejects(limiter.checkLoginRateLimit('user@example.test', '127.0.0.1'),
      ServiceUnavailableException);
  });
  it('fails closed for invalid Redis counter results', async () => {
    const queue = { client: { async eval() { return null; } } };
    const limiter = new RateLimitService(queue as unknown as QueueService);
    await assert.rejects(limiter.checkLoginRateLimit('example', '127.0.0.1'), ServiceUnavailableException);
  });
  it('rejects repeated attempts and applies separate OIDC budgets', async () => {
    const counters=new Map<string,number>();
    const queue={client:{async eval(script:string,keys:number,key:string,seconds:number){
      assert.equal(keys,1);assert.equal(seconds,60);
      assert.equal(script,FIXED_WINDOW_INCREMENT_LUA);
      const n=(counters.get(key)??0)+1;counters.set(key,n);return n;
    }}};
    const limiter=new RateLimitService(queue as unknown as QueueService);
    for(let i=0;i<5;i++)await limiter.checkLoginRateLimit('synthetic@example.invalid','127.0.0.1');
    await assert.rejects(limiter.checkLoginRateLimit('synthetic@example.invalid','127.0.0.1'),(err:unknown)=>err instanceof HttpException&&err.getStatus()===429);
    for(let i=0;i<30;i++)await limiter.checkOidcRateLimit('127.0.0.1','authorize');
    await assert.rejects(limiter.checkOidcRateLimit('127.0.0.1','authorize'),(err:unknown)=>err instanceof HttpException&&err.getStatus()===429);
    await limiter.checkOidcRateLimit('127.0.0.1','callback');
  });
  it('never trusts a caller-provided forwarded IP for login controls', () => {
    const source = readFileSync(new URL('./auth.controller.ts', import.meta.url), 'utf8');
    assert.ok(!source.includes("const clientIp = (req.headers['x-forwarded-for']"));
    assert.equal((source.match(/const clientIp = req.ip \|\| 'unknown';/g) ?? []).length, 3);
  });
});
