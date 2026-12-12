import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import ts from 'typescript';

const root = resolve(import.meta.dirname, '..');
const pageSource = readFileSync(resolve(root, 'app/events/[eventId]/excon/page.tsx'), 'utf8');
const copySource = readFileSync(resolve(root, 'app/events/[eventId]/excon/excon-ops-copy.ts'), 'utf8');
const timelineSource = readFileSync(resolve(root, 'components/excon/ExconScenarioTimeline.tsx'), 'utf8');
const jobsSource = readFileSync(resolve(root, 'components/excon/ExconGenerationJobs.tsx'), 'utf8');

test('EXCON operations center files parse cleanly as strict TSX/TS', () => {
  for (const [name, src, kind] of [
    ['excon/page.tsx', pageSource, ts.ScriptKind.TSX],
    ['excon-ops-copy.ts', copySource, ts.ScriptKind.TS],
    ['ExconScenarioTimeline.tsx', timelineSource, ts.ScriptKind.TSX],
    ['ExconGenerationJobs.tsx', jobsSource, ts.ScriptKind.TSX],
  ]) {
    const sf = ts.createSourceFile(name, src, ts.ScriptTarget.ES2022, true, kind);
    assert.equal(sf.parseDiagnostics.length, 0, `${name} must have zero parse diagnostics`);
  }
});

test('EXCON operations center provides complete cs/en/de/pl localization and enum formatters', () => {
  for (const locale of ['cs', 'en', 'de', 'pl']) {
    assert.match(copySource, new RegExp(`\\b${locale}:\\s*\\{`), `missing ${locale} copy block`);
  }
  for (const fn of [
    'formatPriority',
    'formatInjectStatus',
    'formatBroadcastKind',
    'formatPhaseStatus',
    'formatHoldModule',
  ]) {
    assert.match(copySource, new RegExp(`export function ${fn}\\b`), `missing ${fn}`);
  }
  assert.match(pageSource, /formatPriority\(/);
  assert.match(pageSource, /formatInjectStatus\(/);
  assert.match(pageSource, /formatBroadcastKind\(/);
  assert.match(pageSource, /formatHoldModule\(/);
  assert.match(timelineSource, /formatPhaseStatus\(/);
});

test('EXCON operations center separates real platform infrastructure from exercise holds/DEFCON', () => {
  assert.match(pageSource, /apiClient\.getReadiness\(controller\.signal\)/);
  assert.match(pageSource, /href="\/admin\/health"/);
  assert.match(pageSource, /data-infra=\{infraState\}/);
  assert.match(copySource, /separate from exercise holds and DEFCON/);
  assert.match(copySource, /odděleno od cvičných blokací a DEFCON/);
});

test('EXCON operations center keeps compact keyboard-accessible feed tabs and smoke invariants', () => {
  assert.match(pageSource, /role="tablist"/);
  assert.match(pageSource, /role="tab"/);
  assert.match(pageSource, /role="tabpanel"/);
  assert.match(pageSource, /ArrowRight/);
  assert.match(pageSource, /ArrowLeft/);
  assert.match(pageSource, /t\('control\.defcon'\)/);
  assert.match(copySource, /This overview requires exercise scenario management rights/);
});

test('EXCON refresh callback avoids locale-triggered duplicate fetches and honors document.hidden', () => {
  assert.match(pageSource, /copyRef\.current/);
  assert.match(pageSource, /\[eventId, authLoading, allowed\]/);
  assert.match(pageSource, /if \(!document\.hidden\) \{\s+void refresh\(\);\s+void checkInfra\(\);/);
});
