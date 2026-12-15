import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isTaskOverdue } from './task-deadline.js';
import { taskQueueReturnHref } from './task-queue-location.js';

test('task details restore only filters from the task queue, not creation or navigation parameters', () => {
  const valid = new URLSearchParams({ from: 'task-queue', tab: 'OPEN', q: '  Převzít & prověřit  ', priority: 'HIGH', deadline: 'overdue', sourceResourceId: 'stale', returnTo: 'https://example.invalid' });
  assert.equal(taskQueueReturnHref('demo', valid), '/events/demo/tasks?tab=OPEN&q=P%C5%99evz%C3%ADt+%26+prov%C4%9B%C5%99it&priority=HIGH&deadline=overdue');
  assert.equal(taskQueueReturnHref('demo', new URLSearchParams({ from: 'my-work', tab: 'OPEN', q: 'x' })), '/events/demo/tasks');
  assert.equal(taskQueueReturnHref('demo', new URLSearchParams({ from: 'task-queue', tab: 'OTHER', priority: 'NONE', deadline: 'not-a-filter' })), '/events/demo/tasks');
});

test('overdue includes blocked tasks and excludes terminal or unset deadlines', () => {
  const cutoff='2026-12-15T04:30:00Z', now=Date.parse(cutoff), past='2026-12-15T04:29:59Z';
  assert.equal(isTaskOverdue({ status:'BLOCKED', dueAt:past },now),true);
  assert.equal(isTaskOverdue({ status:'OPEN', dueAt:cutoff },now),false);
  assert.equal(isTaskOverdue({ status:'OPEN', dueAt:'2026-12-15T05:30:01+01:00' },now),false);
  assert.equal(isTaskOverdue({ status:'COMPLETED', dueAt:past },now),false);
  assert.equal(isTaskOverdue({ status:'CANCELLED', dueAt:past },now),false);
  assert.equal(isTaskOverdue({ status:'OPEN', dueAt:'invalid' },now),false);
});
