import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('registry workspace uses server-side bounded pagination and search across pages', () => {
  const page = readFileSync(new URL('../app/events/[eventId]/registry/page.tsx', import.meta.url), 'utf8');
  assert.ok(page.includes('REGISTRY_PAGE_SIZE = DEFAULT_REGISTRY_PAGE_LIMIT'));
  assert.ok(page.includes('apiClient.getPersons(eventId, listQuery, controller.signal)'));
  assert.ok(page.includes('apiClient.getLicences(eventId, listQuery, controller.signal)'));
  assert.ok(page.includes('res.data.items'));
  assert.ok(page.includes('res.data.total'));
  assert.ok(page.includes('res.data.hasMore'));
  assert.ok(page.includes('data-table-pagination'));
  assert.ok(page.includes('totalResults={!loading && !error && loadedScope === queryScope ? totalCount : undefined}'));
});

test('case graph link modal uses canonical bounded registry search instead of unbounded list dumps', () => {
  const page = readFileSync(new URL('../app/events/[eventId]/cases/[caseId]/page.tsx', import.meta.url), 'utf8');
  assert.ok(page.includes('.searchRegistryRecords(eventId, trimmed, controller.signal)'));
  assert.ok(!page.includes('apiClient.getPersons(eventId)'));
  assert.ok(!page.includes('apiClient.getOrganisations(eventId)'));
});

test('medical handoff keeps every authorized destination reachable through server search and paging', () => {
  const page = readFileSync(new URL('../app/events/[eventId]/medical/[encounterId]/page.tsx', import.meta.url), 'utf8');
  assert.ok(page.includes('apiClient.getMedicalTransferDestinations(eventId,encounterId,{limit:transferPageSize,offset:transferOffset,q:transferLocationQuery||undefined},controller.signal)'));
  assert.ok(page.includes('page.hasMore?page.nextOffset:null'));
  assert.ok(page.includes('changeDestinationPage(transferNextOffset)'));
  assert.ok(page.includes('changeDestinationPage(0,transferLocationSearch.trim())'));
  assert.ok(page.includes('controller.abort()'));
  assert.ok(page.includes('transferLocations.some(loc=>loc.id===transferForm.locationId)'));
  assert.ok(page.includes('targetLocationId: transferForm.locationId'));
  assert.ok(page.includes('receivingUnitId: transferForm.receivingUnitId || undefined'));
  assert.ok(!page.includes('pages < 25'));
});
