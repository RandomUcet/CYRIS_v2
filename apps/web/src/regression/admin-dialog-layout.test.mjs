import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('administration forms are viewport-bounded and keyboard accessible', () => {
  const expected = [
    ['../app/admin/events/page.tsx', 5],
    ['../app/admin/settings/identity/page.tsx', 1],
  ];
  for (const [path, count] of expected) {
    const src = readFileSync(new URL(path, import.meta.url), 'utf8');
    assert.ok(src.includes('useDialogAccessibility('), 'Missing keyboard trap: ' + path);
    const surfaces = (src.match(/className="dialog-surface form-dialog-surface" role="dialog"/g) ?? []).length;
    assert.equal(surfaces, count, 'Missing accessible dialog surfaces: ' + path);
    assert.equal((src.match(/className="dialog-overlay dialog-overlay-top"/g) ?? []).length, count);
  }
  // In 2.7.4 unit creation & editing moved from modals to dedicated pages (/admin/units/new & /admin/units/[unitId]).
  const unitsList = readFileSync(new URL('../app/admin/units/page.tsx', import.meta.url), 'utf8');
  assert.ok(unitsList.includes('href="/admin/units/new"'));
  assert.ok(unitsList.includes('href={`/admin/units/${u.id}`}'));
});

test('operation archive has named modal, cancel, busy guard and explicit confirmation', () => {
  const src = readFileSync(new URL('../app/admin/events/page.tsx', import.meta.url), 'utf8');
  assert.match(src, /role="dialog" aria-modal="true" aria-labelledby="archive-operation-heading"/);
  assert.match(src, /id="archive-operation-heading"/);
  assert.match(src, /onClick=\{\(\)=>setArchivingEvent\(null\)\}/);
  assert.match(src, /disabled=\{archiveSubmitting \|\| !canManage\}/);
  assert.match(src, /onClick=\{\(\)=>void handleArchive\(\)\}/);
  assert.doesNotMatch(src, /window\.confirm\(/);
});
