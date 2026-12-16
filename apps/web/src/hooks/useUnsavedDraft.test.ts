import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildDraftStorageKey,
  clearDraftEntry,
  readDraftEntry,
  syncDraftEntry,
  type DraftStorage,
} from './useUnsavedDraft.js';

function memoryStorage(): DraftStorage {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

test('syncDraftEntry stores dirty drafts, clears clean ones, and restores structured payloads', () => {
  const storage = memoryStorage();
  const key = 'incident-triage:ev1:inc1';

  syncDraftEntry(storage, key, { status: 'ACTIVE', description: 'Lateral movement detected' }, true);
  assert.deepEqual(readDraftEntry(storage, key), {
    status: 'ACTIVE',
    description: 'Lateral movement detected',
  });

  syncDraftEntry(storage, key, { status: 'NEW', description: '' }, false);
  assert.equal(readDraftEntry(storage, key), null);
});

test('readDraftEntry ignores corrupt JSON and clearDraftEntry removes persisted draft', () => {
  const storage = memoryStorage();
  const key = 'lab-create:ev1';

  storage.setItem(buildDraftStorageKey(key), '{not-valid-json');
  assert.equal(readDraftEntry(storage, key), null);

  syncDraftEntry(storage, key, { analysisType: 'GC-MS', purpose: 'Unknown residue' }, true);
  assert.ok(readDraftEntry(storage, key));
  clearDraftEntry(storage, key);
  assert.equal(readDraftEntry(storage, key), null);
});
