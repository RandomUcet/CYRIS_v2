import test from 'node:test';
import assert from 'node:assert/strict';
import { labSearchTerms, matchesLabSearch } from './lab-queue-search.js';

const row = { analysisNumber: 'LAB-41/27', analysisType: 'Měření vzorku', purpose: 'Kontrola Łódź' };
const matches = (query: string) => matchesLabSearch(row, labSearchTerms(query));

test('lab queue combines all terms across number, type and purpose without diacritics', () => {
  for (const query of ['lodz   lab-41 mereni', 'MĚŘENÍ /27', 'kontrola vzorku', '   ']) assert.equal(matches(query), true, query);
  for (const query of ['lab-42', 'lodz chybi', 'měření laboratorní']) assert.equal(matches(query), false, query);
  assert.equal(matchesLabSearch({ purpose: null, analysisType: 'Měření' }, labSearchTerms('mereni')), true);
  assert.equal(matchesLabSearch({}, labSearchTerms('mereni')), false);
});
