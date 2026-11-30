import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('registry workspace uses server-side bounded pagination and search across pages', () => {
  const page = readFileSync(new URL('../app/events/[eventId]/registry/page.tsx', import.meta.url), 'utf8');
  assert.ok(page.includes('REGISTRY_PAGE_SIZE = 50'));
  assert.ok(page.includes('apiClient.getPersons(eventId, listQuery, controller.signal)'));
  assert.ok(page.includes('apiClient.getLicences(eventId, listQuery, controller.signal)'));
  assert.ok(page.includes('res.data.items'));
  assert.ok(page.includes('res.data.total'));
  assert.ok(page.includes('res.data.hasMore'));
  assert.ok(page.includes('data-table-pagination'));
  assert.ok(page.includes('totalResults={totalCount}'));
});

test('case graph link modal uses canonical bounded registry search instead of unbounded list dumps', () => {
  const page = readFileSync(new URL('../app/events/[eventId]/cases/[caseId]/page.tsx', import.meta.url), 'utf8');
  assert.ok(page.includes('.searchRegistryRecords(eventId, trimmed, controller.signal)'));
  assert.ok(!page.includes('apiClient.getPersons(eventId)'));
  assert.ok(!page.includes('apiClient.getOrganisations(eventId)'));
});

test('medical handoff destination loader paginates without silent truncation while preserving getLocations(eventId)', () => {
  const page = readFileSync(new URL('../app/events/[eventId]/medical/[encounterId]/page.tsx', import.meta.url), 'utf8');
  assert.ok(page.includes('apiClient.getLocations(eventId)'));
  assert.ok(page.includes('loc.data.items'));
  assert.ok(page.includes('loc.data.hasMore'));
  assert.ok(page.includes('nextPage.data.items'));
});
