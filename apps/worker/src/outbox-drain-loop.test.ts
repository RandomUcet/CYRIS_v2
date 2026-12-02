import test from 'node:test';
import assert from 'node:assert/strict';
import { runBoundedOutboxDrain } from './worker.service.js';

test('runBoundedOutboxDrain continues draining full batches until partial batch', async () => {
  const batches = [50, 50, 23, 50];
  let calls = 0;
  const total = await runBoundedOutboxDrain(
    async () => batches[calls++] ?? 0,
    () => false,
    { batchSize: 50, maxRounds: 10 }
  );
  assert.equal(calls, 3);
  assert.equal(total, 123);
});

test('runBoundedOutboxDrain respects maxRounds cap under sustained backlog', async () => {
  let calls = 0;
  const total = await runBoundedOutboxDrain(
    async (size) => {
      calls += 1;
      return size;
    },
    () => false,
    { batchSize: 50, maxRounds: 4 }
  );
  assert.equal(calls, 4);
  assert.equal(total, 200);
});

test('runBoundedOutboxDrain halts immediately when stopping becomes true', async () => {
  let calls = 0;
  let stopping = false;
  const total = await runBoundedOutboxDrain(
    async (size) => {
      calls += 1;
      if (calls === 2) stopping = true;
      return size;
    },
    () => stopping,
    { batchSize: 50, maxRounds: 10 }
  );
  assert.equal(calls, 2);
  assert.equal(total, 100);
});
