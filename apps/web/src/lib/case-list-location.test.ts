import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CASE_LIST_SEARCH_MAX, caseHrefFromEvidence, caseHrefFromList, caseListHref, caseListParams, evidenceHrefFromCase } from './case-list-location.js';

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

test('evidence preserves validated filters only when returning to its source case', () => {
  const cleanSource = '/events/isolated/cases/case-001';
  const empty = new URLSearchParams('q=ignore&status=OPEN');
  assert.equal(evidenceHrefFromCase('isolated', 'ev-001', 'case-001', empty), '/events/isolated/evidence/ev-001');
  const source = new URLSearchParams('from=case-list&q=Řádná+věc&priority=HIGH&status=INVALID&next=https://example.invalid');
  const evidence = new URL(evidenceHrefFromCase('isolated', 'ev-001', 'case-001', source), 'https://example.invalid');
  assert.deepEqual([...evidence.searchParams], [['q','Řádná věc'],['priority','HIGH'],['from','case-list'],['sourceCase','case-001']]);
  assert.equal(caseHrefFromEvidence('isolated', 'case-001', evidence.searchParams), cleanSource + '?q=%C5%98%C3%A1dn%C3%A1+v%C4%9Bc&priority=HIGH&from=case-list');
  assert.equal(caseHrefFromEvidence('isolated', 'case-002', evidence.searchParams), '/events/isolated/cases/case-002');
});
