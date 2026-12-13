import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../app/events/[eventId]/evidence/page.tsx', import.meta.url), 'utf8');

test('evidence filters derive statuses from contract and share types with creation', () => {
  assert.match(page, /EvidenceStatusSchema\.options\.map/);
  assert.match(page, /FINGERPRINT: \{/);
  assert.equal((page.match(/Object\.entries\(evidenceTypes\)\.map/g) || []).length, 2);
  assert.doesNotMatch(page, /value: '(IN_CUSTODY|IN_LAB|ARCHIVED)'/);
});

test('registration guards deep-link, duplicate submit and pending controls', () => {
  assert.match(page, /requestedCaseId && canCreate/);
  assert.match(page, /showCreateModal && canCreate/);
  assert.match(page, /!canCreate \|\| submittingRef\.current \|\| caseUnverified/);
  assert.match(page, /submittingRef\.current = true/);
  assert.match(page, /finally \{\s*submittingRef\.current = false/);
  for (const id of ['evidence-title', 'evidence-type', 'evidence-case', 'evidence-description']) {
    assert.ok(page.includes('htmlFor="' + id + '"'));
    assert.ok(page.includes('id="' + id + '"'));
  }
});
