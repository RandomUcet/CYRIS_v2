import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import ts from 'typescript';

const root = resolve(import.meta.dirname, '..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');

test('AG-UX05 participant workspace files parse cleanly as strict TSX/TS', () => {
  const files = [
    ['work-view-copy.ts', 'lib/work-view-copy.ts', ts.ScriptKind.TS],
    ['my-work-copy.ts', 'app/events/[eventId]/my-work/my-work-copy.ts', ts.ScriptKind.TS],
    ['my-work/page.tsx', 'app/events/[eventId]/my-work/page.tsx', ts.ScriptKind.TSX],
    ['briefings/page.tsx', 'app/events/[eventId]/briefings/page.tsx', ts.ScriptKind.TSX],
    ['briefings/print/page.tsx', 'app/events/[eventId]/briefings/print/page.tsx', ts.ScriptKind.TSX],
    ['support-copy.ts', 'app/events/[eventId]/support/support-copy.ts', ts.ScriptKind.TS],
    ['SupportFaq.tsx', 'app/events/[eventId]/support/SupportFaq.tsx', ts.ScriptKind.TSX],
    ['support/page.tsx', 'app/events/[eventId]/support/page.tsx', ts.ScriptKind.TSX],
  ];
  for (const [name, rel, kind] of files) {
    const sf = ts.createSourceFile(name, read(rel), ts.ScriptTarget.ES2022, true, kind);
    assert.equal(sf.parseDiagnostics.length, 0, `${name} must have zero parse diagnostics`);
  }
});

test('AG-UX05 eliminates exercise/simulation/drill wording from participant-facing UI copy', () => {
  const forbidden = /\b(cvičení|cvičný|simulace|exercise|simulation|drill|übung|ćwiczenie|symulacja)\b/i;
  for (const file of [
    'lib/work-view-copy.ts',
    'app/events/[eventId]/my-work/my-work-copy.ts',
    'app/events/[eventId]/my-work/page.tsx',
    'app/events/[eventId]/briefings/page.tsx',
    'app/events/[eventId]/briefings/print/page.tsx',
    'app/events/[eventId]/support/support-copy.ts',
    'app/events/[eventId]/support/SupportFaq.tsx',
  ]) {
    assert.doesNotMatch(read(file), forbidden, `${file} must not expose exercise/simulation wording to participants`);
  }
});

test('AG-UX05 provides complete 4-locale cs/en/de/pl coverage across participant workspaces', () => {
  for (const file of [
    'lib/work-view-copy.ts',
    'app/events/[eventId]/my-work/my-work-copy.ts',
    'app/events/[eventId]/support/support-copy.ts',
  ]) {
    const src = read(file);
    for (const loc of ['cs', 'en', 'de', 'pl']) {
      assert.match(src, new RegExp(`\\b${loc}:`), `${file} missing ${loc}`);
    }
  }
});

test('AG-UX05 Briefings supports read/acknowledge workflow, preview guard, filters, and print without UUIDs', () => {
  const briefings = read('app/events/[eventId]/briefings/page.tsx');
  assert.match(briefings, /apiClient\.markBriefingRead/);
  assert.match(briefings, /apiClient\.acknowledgeBriefing/);
  assert.match(briefings, /const readOnly = Boolean\(viewAs\)/);
  assert.match(briefings, /lastUpdatedAt/);
  assert.match(briefings, /resourceHref\(/);
  assert.match(briefings, /RecordIdentifier code=\{briefing\.injectNumber\}/);

  const printPage = read('app/events/[eventId]/briefings/print/page.tsx');
  assert.doesNotMatch(printPage, /eventId\.slice/);
});
