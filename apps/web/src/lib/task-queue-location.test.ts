import { test } from 'node:test';
import assert from 'node:assert/strict';
import { taskQueueReturnHref } from './task-queue-location.js';

test('task details restore only filters from the task queue, not creation or navigation parameters', () => {
  const valid = new URLSearchParams({ from: 'task-queue', tab: 'OPEN', q: '  Převzít & prověřit  ', priority: 'HIGH', sourceResourceId: 'stale', returnTo: 'https://example.invalid' });
  assert.equal(taskQueueReturnHref('demo', valid), '/events/demo/tasks?tab=OPEN&q=P%C5%99evz%C3%ADt+%26+prov%C4%9B%C5%99it&priority=HIGH');
  assert.equal(taskQueueReturnHref('demo', new URLSearchParams({ from: 'my-work', tab: 'OPEN', q: 'x' })), '/events/demo/tasks');
  assert.equal(taskQueueReturnHref('demo', new URLSearchParams({ from: 'task-queue', tab: 'OTHER', priority: 'NONE' })), '/events/demo/tasks');
});
