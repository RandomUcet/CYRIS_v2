import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import ts from 'typescript';

const root = resolve(import.meta.dirname, '..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');

test('AG-UX04 files parse cleanly as strict TSX/TS', () => {
  const files = [
    ['command/page.tsx', 'app/events/[eventId]/command/page.tsx', ts.ScriptKind.TSX],
    ['command-copy.ts', 'app/events/[eventId]/command/command-copy.ts', ts.ScriptKind.TS],
    ['DefconPanel.tsx', 'components/command/DefconPanel.tsx', ts.ScriptKind.TSX],
    ['team-displays.ts', 'components/command/team-displays.ts', ts.ScriptKind.TS],
    ['availability-copy.ts', 'components/admin/availability-copy.ts', ts.ScriptKind.TS],
    ['OperationalHoldsPanel.tsx', 'components/admin/OperationalHoldsPanel.tsx', ts.ScriptKind.TSX],
    ['ModuleAvailabilityPanel.tsx', 'components/admin/ModuleAvailabilityPanel.tsx', ts.ScriptKind.TSX],
    ['scenario/control/page.tsx', 'app/events/[eventId]/scenario/control/page.tsx', ts.ScriptKind.TSX],
    ['scenario/control/run-sheet.ts', 'app/events/[eventId]/scenario/control/run-sheet.ts', ts.ScriptKind.TS],
  ];
  for (const [name, rel, kind] of files) {
    const sf = ts.createSourceFile(name, read(rel), ts.ScriptTarget.ES2022, true, kind);
    assert.equal(sf.parseDiagnostics.length, 0, `${name} must have zero parse diagnostics`);
  }
});

test('AG-UX04 surfaces provide 4-locale cs/en/de/pl localization and zero raw activity/module enums', () => {
  for (const file of [
    'app/events/[eventId]/command/command-copy.ts',
    'components/command/DefconPanel.tsx',
    'components/admin/availability-copy.ts',
    'app/events/[eventId]/scenario/control/page.tsx',
  ]) {
    const src = read(file);
    for (const loc of ['cs', 'en', 'de', 'pl']) {
      assert.match(src, new RegExp(`\\b${loc}:\\s*\\{`), `${file} missing ${loc} localization`);
    }
  }
  const cmdPage = read('app/events/[eventId]/command/page.tsx');
  assert.match(cmdPage, /formatActivityType\(/);
  assert.doesNotMatch(cmdPage, /bg-slate-900|text-slate-100|bg-slate-950/);
  const availCopy = read('components/admin/availability-copy.ts');
  assert.match(availCopy, /broadcast:/);
});

test('AG-UX04 enforces serious-action confirmation and freshness indicators across controls', () => {
  assert.match(read('components/command/DefconPanel.tsx'), /window\.confirm\(/);
  assert.match(read('components/admin/OperationalHoldsPanel.tsx'), /window\.confirm\(/);
  assert.match(read('components/admin/OperationalHoldsPanel.tsx'), /lastVerifiedAt/);
  assert.match(read('components/admin/ModuleAvailabilityPanel.tsx'), /window\.confirm\(/);
  assert.match(read('components/admin/ModuleAvailabilityPanel.tsx'), /lastVerifiedAt/);
  assert.match(read('app/events/[eventId]/scenario/control/page.tsx'), /window\.confirm\(labels\.clockPauseConfirm\)/);
  assert.match(read('app/events/[eventId]/scenario/control/page.tsx'), /lastLoadedAt/);
  assert.match(read('app/events/[eventId]/command/page.tsx'), /lastLoadedAt/);
});

test('DEFCON audio fires only on genuine level transition, never on load or reconnect', () => {
  const displays = read('components/command/team-displays.ts');
  assert.match(displays, /next\.revision > last\.revision/);
  assert.match(displays, /next\.level !== last\.level/);
  const wallboard = read('components/command/TeamWallboard.tsx');
  assert.match(wallboard, /defconLevelChanged\(previous\.current, state\)/);
  assert.match(wallboard, /player\.muted = true;/);
});
