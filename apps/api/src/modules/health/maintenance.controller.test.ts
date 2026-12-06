import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MaintenanceActionSchema, MaintenanceController } from './maintenance.controller.js';
import { HealthService } from './health.service.js';

test('maintenance accepts exact fixed action IDs without recipient or message arguments', () => {
  for (const input of [
    { action: 'API_STATUS; id' },
    { action: 'DEPENDENCY_CHECK', args: ['--help'] },
    { action: 'SMTP_TEST_SEND', to: 'someone@example.org' },
    { action: 'SMTP_TEST_SEND', text: 'Message' },
    { command: 'id' },
    { action: 'restart' },
  ]) assert.equal(MaintenanceActionSchema.safeParse(input).success, false);
  for (const action of ['API_STATUS', 'SMTP_VERIFY', 'SMTP_TEST_SEND', 'SMTP_QUEUE']) {
    assert.equal(MaintenanceActionSchema.safeParse({ action }).success, true);
  }
});

test('maintenance rejects preview before audit or checks', async () => {
  const unexpected = () => { throw new Error('Unexpected audit or send'); };
  const controller = new MaintenanceController({} as any, { record: unexpected } as any, { sendTestMessage: unexpected } as any, {} as any, {} as any);
  await assert.rejects(controller.check({ action: 'SMTP_TEST_SEND' }, { id: 'user' } as any, { viewAs: {} } as any), /preview mode/);
});

test('SMTP test send follows audit and a platform-wide rate limit', async () => {
  const calls: string[] = [];
  let rateLimitReached = false;
  const controller = new MaintenanceController(
    {} as any,
    { record: async (record: { metadata: { check: string } }) => {
      assert.deepEqual(record.metadata, { check: 'SMTP_TEST_SEND' });
      calls.push('audit');
    } } as any,
    { sendTestMessage: async () => { calls.push('send'); return { status: 'accepted' }; } } as any,
    { enforceLimit: async (rule: unknown) => {
      assert.deepEqual(rule, { bucket: 'smtp-test-send', subject: 'platform', maxAttempts: 1, windowSeconds: 60 });
      calls.push('limit');
      if (rateLimitReached) throw new Error('Rate limited');
      rateLimitReached = true;
    } } as any,
    {} as any,
  );

  const request = { id: 'request' } as any;
  assert.deepEqual(
    await controller.check({ action: 'SMTP_TEST_SEND' }, { id: 'admin-a' } as any, request),
    { action: 'SMTP_TEST_SEND', status: 'accepted' },
  );
  await assert.rejects(
    controller.check({ action: 'SMTP_TEST_SEND' }, { id: 'admin-b' } as any, request),
    /Rate limited/,
  );
  assert.deepEqual(calls, ['audit', 'limit', 'send', 'audit', 'limit']);
});

test('dependency maintenance succeeds with disabled SMTP and omits the unused dependency', async () => {
  const core = { checkHealth: async () => ({ status: 'up', latencyMs: 1 }) } as any;
  const mail = { checkHealth: async () => undefined } as any;
  const health = new HealthService(core, core, core, core, mail);
  const controller = new MaintenanceController(health, { record: async () => {} } as any, mail, {} as any, {} as any);

  const readiness = await health.getReadiness();
  assert.equal(readiness.isHealthy, true);
  assert.equal(Object.hasOwn(readiness.response.dependencies, 'mail'), false);

  const maintenance = await controller.check({ action: 'DEPENDENCY_CHECK' }, { id: 'admin' } as any, {} as any);
  assert.equal(maintenance.status, 'ok');
  assert.ok('dependencies' in maintenance && maintenance.dependencies);
  assert.deepEqual(Object.keys(maintenance.dependencies).sort(), ['postgres', 'redis', 'storage', 'typesense']);
});

test('email queue maintenance returns aggregate status without opening SMTP', async () => {
  const counts = { enabled: true, queued: 2, checking: 0, sending: 1, accepted: 4, failed: 1, skipped: 3, unknown: 1 };
  const checks: string[] = [];
  const controller = new MaintenanceController(
    {} as any,
    { record: async (record: { metadata: { check: string } }) => checks.push(record.metadata.check) } as any,
    {} as any,
    {} as any,
    { getStatus: async () => counts } as any,
  );
  const result = await controller.check({ action: 'SMTP_QUEUE' }, { id: 'admin' } as any, {} as any);
  assert.deepEqual(result, { action: 'SMTP_QUEUE', ...counts });
  assert.deepEqual(checks, ['SMTP_QUEUE']);
});
