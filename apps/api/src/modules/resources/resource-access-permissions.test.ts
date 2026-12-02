import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Permissions } from '@cyris/shared';
import { ResourceAccessService } from './resource-access.service.js';

test('AG-PERF06: canAccessResource delegates to canonical canAccessResourcePermissions and TasksService.availableActions batches permissions', () => {
  const accessSrc = readFileSync(new URL('./resource-access.service.ts', import.meta.url), 'utf8');
  assert.match(
    accessSrc,
    /canAccessResource\([\s\S]*?this\.canAccessResourcePermissions\(user, resourceId, \[permission\], txClient\)/,
    'canAccessResource must delegate directly to canAccessResourcePermissions to preserve a single ACL evaluation path'
  );

  const tasksSrc = readFileSync(new URL('../tasks/tasks.service.ts', import.meta.url), 'utf8');
  assert.match(
    tasksSrc,
    /canAccessResourcePermissions\(/,
    'TasksService.availableActions must evaluate task action permissions via single-resource batching'
  );
});

test('AG-PERF06: canAccessResourcePermissions denies inactive users and returns empty set for empty permission list', async () => {
  const service = new ResourceAccessService({ client: {} } as any, {} as any);

  const inactive = await service.canAccessResourcePermissions(
    { id: 'u1', status: 'SUSPENDED' } as any,
    'r1',
    [Permissions.TASK_READ, Permissions.TASK_WORK]
  );
  assert.equal(inactive.size, 0);

  const emptyPerms = await service.canAccessResourcePermissions(
    { id: 'u1', status: 'ACTIVE' } as any,
    'r1',
    []
  );
  assert.equal(emptyPerms.size, 0);
});
