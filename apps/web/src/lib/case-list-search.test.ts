import test from 'node:test';
import assert from 'node:assert/strict';
import { caseSearchTerms, matchesCaseSearch } from './case-list-search.js';

const record = { caseNumber: 'CS-41/27', title: 'Případ Řehoř', summary: 'Łódź, převzetí dokumentace' };
const matches = (query: string) => matchesCaseSearch(record, caseSearchTerms(query));

test('case search folds Czech and Polish letters and matches terms across visible fields', () => {
  for (const q of ['rehor', 'PŘÍPAD', 'lodz', 'preVZETI cs-41', '  CS-41/27   Řehoř ']) {
    assert.equal(matches(q), true, q);
  }
  for (const q of ['CS-42', 'rehor chybny', 'CS-4127', 'undefined']) {
    assert.equal(matches(q), false, q);
  }
});

test('missing summary or identifier and blank queries remain safe', () => {
  assert.equal(matches('   '), true);
  assert.equal(matchesCaseSearch({ title: 'Title', summary: null }, ['nothing']), false);
  assert.equal(matchesCaseSearch({ title: 'Title' }, ['title']), true);
});
