import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_REGISTRY_PAGE_LIMIT,
  MAX_REGISTRY_PAGE_LIMIT,
  MAX_REGISTRY_PAGE_OFFSET,
  RegistryListQuerySchema,
} from './registry.js';

test('RegistryListQuerySchema applies bounded defaults for legacy clients omitting pagination', () => {
  assert.deepEqual(RegistryListQuerySchema.parse({}), {
    limit: DEFAULT_REGISTRY_PAGE_LIMIT,
    offset: 0,
  });
});

test('RegistryListQuerySchema parses valid query strings and trims search terms', () => {
  assert.deepEqual(
    RegistryListQuerySchema.parse({
      limit: '100',
      offset: '250',
      q: '  Novák  ',
      provenance: 'SYNTHETIC',
    }),
    {
      limit: 100,
      offset: 250,
      q: 'Novák',
      provenance: 'SYNTHETIC',
    }
  );
  assert.deepEqual(
    RegistryListQuerySchema.parse({
      limit: String(MAX_REGISTRY_PAGE_LIMIT),
      offset: String(MAX_REGISTRY_PAGE_OFFSET),
      q: '   ',
      provenance: '',
    }),
    {
      limit: MAX_REGISTRY_PAGE_LIMIT,
      offset: MAX_REGISTRY_PAGE_OFFSET,
      q: undefined,
      provenance: undefined,
    }
  );
});

test('RegistryListQuerySchema rejects out-of-range, negative, non-integer, and malformed parameters', () => {
  for (const invalid of [
    { limit: '0' },
    { limit: 0 },
    { limit: '-1' },
    { limit: String(MAX_REGISTRY_PAGE_LIMIT + 1) },
    { limit: '9999' },
    { limit: 'abc' },
    { limit: '12.5' },
    { limit: '' },
    { limit: ['10', '20'] },
    { offset: '-1' },
    { offset: -1 },
    { offset: String(MAX_REGISTRY_PAGE_OFFSET + 1) },
    { offset: 'abc' },
    { offset: '1.5' },
    { offset: '' },
    { provenance: 'BOGUS' },
    { q: 'x'.repeat(121) },
  ]) {
    assert.equal(
      RegistryListQuerySchema.safeParse(invalid).success,
      false,
      `Expected invalid query to fail: ${JSON.stringify(invalid)}`
    );
  }
});
