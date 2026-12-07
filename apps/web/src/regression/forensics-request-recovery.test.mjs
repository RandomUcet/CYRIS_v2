import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../app/events/[eventId]/forensics/page.tsx', import.meta.url), 'utf8');

test('forensic request distinguishes failed team lookup from empty eligible team list', () => {
  assert.ok(source.includes('if(!r.ok||!r.data){setUnitsError(true);return;}'));
  assert.ok(source.includes('!unitsLoading&&unitsError'));
  assert.ok(source.includes('!unitsLoading&&!unitsError&&!units.length'));
  assert.ok(source.includes('setUnitsAttempt(n=>n+1)'));
  assert.ok(source.includes('[showCreateModal,canRequest,eventId,unitsAttempt]'));
  assert.ok(source.includes('if(!canRequest||submitting||unitsLoading||unitsError||!units.some'));
});
test('request controls have associated labels and all four locale branches', () => {
  for (const id of ['type','priority','purpose','method']) {
    assert.ok(source.includes('htmlFor="forensic-request-'+id+'"'));
    assert.ok(source.includes('id="forensic-request-'+id+'"'));
  }
  assert.ok(source.includes("locale==='cs'?cz:locale==='de'?de:locale==='pl'?pl:en"));
  for (const label of ['Odeslat žádost','Anfrage senden','Wyślij wniosek']) assert.ok(source.includes(label));
});
