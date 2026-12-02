import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import ts from 'typescript';

const root = resolve(import.meta.dirname, '..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');

test('AG-UX06 admin workspace files parse cleanly as strict TSX/TS', () => {
  const files = [
    ['admin-units-copy.ts', 'app/admin/units/admin-units-copy.ts', ts.ScriptKind.TS],
    ['admin/units/page.tsx', 'app/admin/units/page.tsx', ts.ScriptKind.TSX],
    ['admin/roles/page.tsx', 'app/admin/roles/page.tsx', ts.ScriptKind.TSX],
    ['admin-users-copy.ts', 'app/admin/users/admin-users-copy.ts', ts.ScriptKind.TS],
    ['admin/users/page.tsx', 'app/admin/users/page.tsx', ts.ScriptKind.TSX],
  ];
  for (const [name, rel, kind] of files) {
    const sf = ts.createSourceFile(name, read(rel), ts.ScriptTarget.ES2022, true, kind);
    assert.equal(sf.parseDiagnostics.length, 0, `${name} must have zero parse diagnostics`);
  }
});

test('AG-UX06 provides full 4-locale cs/en/de/pl coverage for Units and Users', () => {
  for (const file of [
    'app/admin/units/admin-units-copy.ts',
    'app/admin/users/admin-users-copy.ts',
  ]) {
    const src = read(file);
    for (const loc of ['cs', 'en', 'de', 'pl']) {
      assert.match(src, new RegExp(`\\b${loc}:\\s*\\{`), `${file} missing ${loc}`);
    }
  }
  const units = read('app/admin/units/page.tsx');
  assert.doesNotMatch(units, /Add Organizational Unit|Loading organizational units/);
  assert.match(units, /CAP_NAME_MAP/);
  assert.match(units, /lastLoadedAt/);
});

test('AG-UX06 Roles workspace avoids locale-triggered duplicate fetches and supports scope filtering', () => {
  const roles = read('app/admin/roles/page.tsx');
  assert.match(roles, /tRef\.current/);
  assert.match(roles, /\[currentEvent\?\.id, revision\]/);
  assert.match(roles, /scopeFilter/);
  assert.match(roles, /lastLoadedAt/);
});
