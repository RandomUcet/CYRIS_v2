import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CASE_LIST_SEARCH_MAX, caseHrefFromList, caseListHref, caseListParams } from './case-list-location.js';

test('case details return to the same event with only the case list filters', () => {
  const opened = new URL(caseHrefFromList('isolated', 'case-001', {
    q: '  Řehoř & Łódź ', status: 'OPEN', priority: 'HIGH',
  }), 'http://localhost');
  assert.equal(opened.pathname, '/events/isolated/cases/case-001');
  opened.searchParams.set('returnTo', 'https://example.invalid');
  opened.searchParams.set('noteId', 'only-for-the-detail');
  assert.equal(caseListHref('isolated', opened.searchParams), '/events/isolated/cases?q=%C5%98eho%C5%99+%26+%C5%81%C3%B3d%C5%BA&status=OPEN&priority=HIGH');
  assert.equal(caseListHref('isolated', new URLSearchParams('q=ignore&status=OPEN&from=activity')), '/events/isolated/cases');
  assert.equal(caseListHref('isolated', new URLSearchParams('from=case-list&status=UNKNOWN&priority=INVALID')), '/events/isolated/cases');
  assert.equal(caseListParams({ q: 'x'.repeat(500) }).get('q')?.length, CASE_LIST_SEARCH_MAX);
  assert.equal(caseHrefFromList('isolated', 'case-001', {}), '/events/isolated/cases/case-001');
});
