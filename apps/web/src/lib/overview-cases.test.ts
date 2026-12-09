import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectOverviewCases } from './overview-cases.js';

test('overview keeps unresolved cases, promotes urgency and retains recent-first order for ties', () => {
  const cases = [
    { id: 'a', status: 'CLOSED', priority: 'CRITICAL' },
    { id: 'b', status: 'OPEN', priority: 'LOW' },
    { id: 'c', status: 'INVESTIGATING', priority: 'HIGH' },
    { id: 'd', status: 'ARCHIVED', priority: 'HIGH' },
    { id: 'e', status: 'PENDING', priority: 'CRITICAL' },
    { id: 'f', status: 'REFERRED', priority: 'HIGH' },
    { id: 'g', status: 'OPEN', priority: 'MEDIUM' },
    { id: 'h', status: 'OPEN', priority: 'LOW' },
  ] as const;
  assert.deepEqual(selectOverviewCases(cases).map(({ id }) => id), ['e', 'c', 'f', 'g', 'b']);
  assert.deepEqual(cases.map(({ id }) => id), ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
});
