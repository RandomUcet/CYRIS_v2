import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('AG-UX09: Medical removes hardcoded dark Tailwind table/toolbar and preserves role & triage controls', () => {
  const med = readFileSync(new URL('../app/events/[eventId]/medical/page.tsx', import.meta.url), 'utf8');
  assert.ok(!med.includes('bg-slate-900'), 'medical/page.tsx must not hardcode dark bg-slate-900');
  assert.ok(!med.includes('bg-slate-950'), 'medical/page.tsx must not hardcode dark bg-slate-950');
  assert.ok(med.includes('getMedicalDomainCopy('), 'medical/page.tsx must use 4-locale domain copy');
  assert.ok(med.includes("hasPermission('medical.create', eventId)"), 'medical.create guard must remain intact');
});

test('AG-UX09: Justice, Evidence and Laboratory preserve strict role separation and localize 4 locales without raw enum leaks', () => {
  const court = readFileSync(new URL('../app/events/[eventId]/court/page.tsx', import.meta.url), 'utf8');
  const evidence = readFileSync(new URL('../app/events/[eventId]/evidence/page.tsx', import.meta.url), 'utf8');
  const lab = readFileSync(new URL('../app/events/[eventId]/lab/page.tsx', import.meta.url), 'utf8');
  const copy = readFileSync(new URL('../lib/domain-workspaces-copy.ts', import.meta.url), 'utf8');

  assert.ok(court.includes('resolveCourtRoleProfile('), 'court role separation must remain intact');
  assert.ok(court.includes("tr('role.boundaryNote')"), 'court role boundary notice must remain intact');
  assert.ok(evidence.includes('evCopy.types[item.evidenceType]'), 'evidence type column must render localized label');
  assert.ok(lab.includes("hasPermission('lab.request', eventId)"), 'lab.request permission gate must remain intact');
  assert.ok(lab.includes('getLabDomainCopy('), 'lab/page.tsx must use 4-locale domain copy');

  for (const loc of ['cs:', 'en:', 'de:', 'pl:']) {
    assert.ok(copy.includes(loc), `Missing locale ${loc} in domain-workspaces-copy.ts`);
  }
});
